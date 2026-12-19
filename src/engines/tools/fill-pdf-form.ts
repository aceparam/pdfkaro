// Fill a form: lists one PDF's form fields as plain inputs and fills the text boxes, check boxes, radio buttons and
// drop-downs it can draw as a reader shows them, keeping the form (the owner's decisions of 1 Dec 2026: a plain list;
// text, ticks and choices; keep the form; Western European letters, plain ASCII where the font draws only that; list
// boxes listed and left for now; qpdf; XFA removed; "Ship now, draw next"; and of 2 Dec 2026: straight quotes refused
// where qpdf would curl them).
//
// qpdf does the drawing (`--generate-appearances`), with our own steps around it (design decisions 3 to 9 of
// add-fill-pdf-form), except for centred, right-aligned, comb and several-line text boxes, which qpdf cannot place
// without font metrics: those widgets are drawn here, measured with their own font (text-box.ts), and set aside from
// qpdf's call like untouched widgets (add-form-box-drawing, decisions 1 to 7):
//
// 1. A plan from every object's dictionary: each page's /Annots read entry by entry and counted against the bounds;
//    each widget's field found up its own /Parent chain (fields.ts); each field judged once, the first reason that
//    applies leaving it as it is; the drawings qpdf would edit read in one capped qpdf call and checked here with the
//    strict tokenizer. The same plan at read time and in the job, so the page and the job agree (`formKey`).
// 2. One qpdf call: an update that sets each changed field's value and each changed button's state, gives each changed
//    text or drop-down widget its own copy of its drawing, sets /NeedAppearances, removes /XFA, and moves every other
//    widget off its page's /Annots into a private page key for this call; then qpdf draws exactly the changed fields.
// 3. The result is read again and one more update puts every page's /Annots back, puts back any button state qpdf
//    changed, and puts /NeedAppearances back as the file had it; the final write runs `qpdf --check`.
//
// Errors are fixed sentences; nothing of the file, its fields or the answers, and nothing qpdf printed, goes into one.

import { editContent, nameValue, type Editor } from '../content';
import {
  cleanLabel,
  copyWeigher,
  daFont,
  daLimit,
  drFontCopies,
  fieldIdentityReader,
  fullNameWork,
  flag,
  fontPlace,
  fontRule,
  fullNameReader,
  nameText,
  noObjects,
  reachedFieldsOf,
  readDrawings,
  resolverFor,
  stateWord,
  textOf,
  widgetSettingsReader,
  type FontPlace,
  type WidgetSettings,
} from '../fields';
import { readPdf } from '../inspect';
import { PackAllowance } from '../pack';
import { pageUpdateWriter, readPages, writePageUpdate, type PagesRead, type PlainSource } from '../pages';
import { freshQpdf, passwordFrom, plainCopy } from '../plain';
import { oneFileLimit, OutputLimit } from '../qpdf';
import { isDict, isRef, type Dict } from '../qpdf-json';
import { codesOf, daParts, fontWidths, layoutAnswer, textPart, type Box, type DaParts, type Shape, type Widths } from '../text-box';
import type { DeclaredOutcome, Engine, EngineModule, EngineTools, FormField, InspectOutcome, Inspector, LeftReason, TurnedAwayReason, WalkedPages } from '../types';
import { acceptedAnswers, AnswerRefused, formKeyOf, type AcceptedAnswer } from '../../widget/form-answers';
import { hasRefusedCharacter, maxAllChoices, maxAlsoOn, maxAnswer, maxChoices, maxFields, maxLabel, withinCodePoints, type FieldCharacterRule } from '../../widget/form-limits';
import { outOfMemory } from '../../widget/memory';
import { characterRules } from '../../widget/option-values';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf', 'fflate'], job: ['qpdf', 'fflate'] };

/** Every ready outcome carries the file's fields, and a file may be turned away for a reason of its own. */
export const outcomes: readonly DeclaredOutcome[] = ['form-fields'];

// ---------------------------------------------------------------------------
// Bounds (design decision 8; owner question 4).

export const limits = {
  /** The most /Annots entries read, counted on every page that lists them, repeats and non-dictionaries included. */
  entries: 100_000,
  /** The most widget entries one field may have, counted on every page that lists them. */
  fieldEntries: 1000,
  /** The most drawing and field text qpdf may redraw, and the most drawing data read: 32 MiB. */
  textWork: 32 * 1024 * 1024,
  /**
   * The most units qpdf may copy while it draws the changed boxes it draws (fix-field-drawing-reads, decision 6): for
   * each one whose font is found only in /AcroForm /DR, the drawing's indirect /Resources and its /Font when indirect,
   * weighed as Flatten PDF weighs them (`copyWeigher`), less 5 units a box. Set by measurement (design "As built").
   */
  drawingCopies: 80_000,
  /**
   * The most UTF-16 units of full field names qpdf's drawing call builds, one for every field it knows (task 2.4's
   * stop): its time and memory follow names × fields. 1 MiB; the real forms measured are far below (design, "As built").
   */
  fullNames: 1024 * 1024,
} as const;

export type Limits = { readonly [K in keyof typeof limits]: number };

/** The private page key that holds each page's own /Annots while qpdf draws; qpdf never reads it. */
export const setAsideKey = '/PDFkaroAll';

/** The one sentence the job throws when its plan no longer gives a form (only a page out of step with its file). */
export const changedSentence = 'The form was read differently from before.';

// ---------------------------------------------------------------------------
// The /Tx check (design decisions 4 and 7).

const delimiters = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20, 0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x25]);

/**
 * Whether the bytes hold `BI` as a word of its own anywhere, as an inline picture starts. Any such word counts, even
 * inside a string, so a drawing whose inline picture this cannot place is left (any doubt counts).
 */
function mayHoldInlinePicture(data: Uint8Array): boolean {
  for (let at = 0; at + 1 < data.length; at += 1) {
    if (data[at] !== 0x42 || data[at + 1] !== 0x49) continue;
    const before = at === 0 || delimiters.has(data[at - 1]!);
    const after = at + 2 >= data.length || delimiters.has(data[at + 2]!) || data[at + 2] === 0x2f;
    if (before && after) return true;
  }
  return false;
}

const drawingOperators: ReadonlySet<string> = new Set(['BMC', 'BDC', 'EMC', 'Tj', 'TJ', "'", '"', 'Do']);

/**
 * Whether a decoded field drawing is one qpdf can redraw with nothing of the old value left: read with certainty by the
 * strict tokenizer, it holds exactly one `/Tx BMC … EMC` with no marked content inside it, and outside it no text
 * shown (`Tj`, `TJ`, `'`, `"`), no `Do` of any kind and no inline picture. Any doubt gives false.
 */
export function drawingTextPart(data: Uint8Array): boolean {
  if (mayHoldInlinePicture(data)) return false;
  let depth = 0;
  let inside = -1;
  let parts = 0;
  const editor: Editor = {
    operators: drawingOperators,
    edit(operator, run, bytes) {
      if (operator === 'BMC' || operator === 'BDC') {
        // Only the one /Tx part: any other marked content outside it can hold the old value (/ActualText) or name a
        // /Properties resource, so it is doubt (stage 2, privacy); and BMC takes exactly one name (stage 2, security).
        if (inside >= 0 || operator === 'BDC') return 'doubt';
        const tag = run.count === 1 && run.last[0]!.kind === 'name' ? nameValue(bytes, run.last[0]!) : undefined;
        if (tag !== '/Tx' || parts > 0) return 'doubt';
        parts += 1;
        inside = depth;
        depth += 1;
        return null;
      }
      if (operator === 'EMC') {
        if (depth === 0 || run.count !== 0) return 'doubt';
        depth -= 1;
        if (depth === inside) inside = -1;
        return null;
      }
      return inside >= 0 ? null : 'doubt';
    },
  };
  const read = editContent(data, editor, 'alone', () => undefined);
  return read.kind === 'unchanged' && parts === 1 && depth === 0 && inside === -1;
}

// ---------------------------------------------------------------------------
// The drawing checks of a box this tool draws (add-form-box-drawing, decisions 2 and 5).

/** How the engine puts its answer into a box's old drawing: in place of its one /Tx part, or after the whole drawing. */
export type DrawnMode = 'part' | 'append';

/**
 * The two marks the engine's editor writes around the /Tx part's inside, so the inside can be cut out and the answer put
 * in its place (content.ts' editor writes no strings). A drawing that holds the marks' common bytes anywhere is left.
 */
const startMark = ' /PDFkaroTxStart Do ';
const endMark = ' /PDFkaroTxEnd Do ';
const markBytes = [...'/PDFkaroTx'].map((character) => character.charCodeAt(0));

/** Whether `data` holds `needle` anywhere, from `from`; gives its position or -1. */
function indexOf(data: Uint8Array, needle: readonly number[], from = 0): number {
  outer: for (let at = from; at + needle.length <= data.length; at++) {
    for (let index = 0; index < needle.length; index++) if (data[at + index] !== needle[index]) continue outer;
    return at;
  }
  return -1;
}

const drawnOperators: ReadonlySet<string> = new Set(['BMC', 'BDC', 'EMC', 'Tj', 'TJ', "'", '"', 'Do', 'q', 'Q', 'BT', 'ET', 'BX', 'EX']);

/**
 * How a decoded drawing of a box this tool draws can take the answer (decision 2), read with certainty by the strict
 * tokenizer: `'part'` when it holds exactly one `/Tx BMC … EMC`, with no marked content inside it, its `q`/`Q` and
 * `BT`/`ET` balanced inside it, no text object open where it starts, and outside it no text shown, no `Do` and no
 * inline picture; `'append'` when it holds no marked content, shows no text or picture, and its `q`/`Q` and `BT`/`ET`
 * balance; undefined for anything else, or any doubt, so the field is left.
 */
export function drawnMode(data: Uint8Array): DrawnMode | undefined {
  if (mayHoldInlinePicture(data) || indexOf(data, markBytes) >= 0) return undefined;
  let depth = 0;
  let inside = -1;
  let parts = 0;
  let marked = false;
  let saved = 0;
  let savedAtPart = 0;
  let text = false;
  const editor: Editor = {
    operators: drawnOperators,
    edit(operator, run, bytes) {
      switch (operator) {
        case 'BMC':
        case 'BDC': {
          // Only the one /Tx part, with exactly one name: any other marked content can hold the old value (/ActualText)
          // or name a /Properties resource (stage 2, privacy and security).
          if (inside >= 0 || operator === 'BDC') return 'doubt';
          marked = true;
          const tag = run.count === 1 && run.last[0]!.kind === 'name' ? nameValue(bytes, run.last[0]!) : undefined;
          if (tag !== '/Tx' || parts > 0 || text) return 'doubt';
          parts += 1;
          inside = depth;
          savedAtPart = saved;
          depth += 1;
          return null;
        }
        case 'EMC':
          if (depth === 0 || run.count !== 0) return 'doubt';
          depth -= 1;
          if (depth === inside) {
            if (saved !== savedAtPart || text) return 'doubt';
            inside = -1;
          }
          return null;
        case 'q':
          saved += 1;
          return null;
        case 'Q':
          if (saved === 0 || (inside >= 0 && saved === savedAtPart)) return 'doubt';
          saved -= 1;
          return null;
        case 'BT':
          if (text) return 'doubt';
          text = true;
          return null;
        case 'ET':
          if (!text) return 'doubt';
          text = false;
          return null;
        case 'BX':
        case 'EX':
          return 'doubt';
        default:
          // Text shown or a Do: only inside the part.
          return inside >= 0 ? null : 'doubt';
      }
    },
  };
  if (editContent(data, editor, 'alone', () => undefined).kind !== 'unchanged' || depth !== 0 || inside !== -1 || text) return undefined;
  if (parts === 1) return 'part';
  return parts === 0 && !marked && saved === 0 ? 'append' : undefined;
}

/**
 * The 73 operators of ISO 32000-2 Table A.1, as content.ts' `operandCounts` holds them (a test keeps the two equal).
 * Written here, not imported, so content-*.js, shared with Grayscale PDF and Repair PDF, is built byte for byte as before.
 */
export const everyOperator: ReadonlySet<string> = new Set(
  'w J j M d ri i gs q Q cm m l c v y h re S s f F f* B B* b b* n W W* BT ET Tc Tw Tz TL Tf Tr Ts Td TD Tm T* Tj TJ \' " d0 d1 CS cs SC SCN sc scn G g RG rg K k sh BI ID EI Do MP DP BMC BDC EMC BX EX'.split(' '),
);
const markSentence = 'A field drawing could not be edited.';

/**
 * A drawing in `'part'` mode with its /Tx part's inside replaced by `inside` (decision 5): every command inside the
 * part removed by the strict editor, marks written after `/Tx BMC` and before its `EMC`, then everything between the
 * marks (only whitespace and comments by then) replaced. Every byte outside the part is kept. `spend` counts the
 * edited copy before it is made.
 */
export function replacePart(data: Uint8Array, inside: string, spend: (bytes: number) => void): Uint8Array {
  let depth = 0;
  let within = -1;
  const editor: Editor = {
    operators: everyOperator,
    edit(operator, run, bytes) {
      if (operator === 'BMC' || operator === 'BDC') {
        const tag = run.count === 1 && run.last[0]!.kind === 'name' ? nameValue(bytes, run.last[0]!) : undefined;
        depth += 1;
        if (within < 0 && operator === 'BMC' && tag === '/Tx') {
          within = depth;
          return { after: startMark };
        }
      } else if (operator === 'EMC') {
        if (depth === within) {
          within = -1;
          depth -= 1;
          return { before: endMark };
        }
        depth -= 1;
      } else if (within >= 0) return run.count > 0 ? { operands: '', operator: '' } : { operator: '' };
      return null;
    },
  };
  const read = editContent(data, editor, 'alone', spend);
  if (read.kind !== 'edited') throw new Error(markSentence);
  const edited = read.data;
  const start = indexOf(edited, [...startMark].map((character) => character.charCodeAt(0)));
  const end = indexOf(edited, [...endMark].map((character) => character.charCodeAt(0)));
  if (start < 0 || end < start || indexOf(edited, markBytes, end + endMark.length) >= 0) throw new Error(markSentence);
  const middle = inside === '' ? ' ' : ` ${inside} `;
  const tail = edited.subarray(end + endMark.length);
  const out = new Uint8Array(start + middle.length + tail.length);
  out.set(edited.subarray(0, start));
  for (let index = 0; index < middle.length; index++) out[start + index] = middle.charCodeAt(index);
  out.set(tail, start + middle.length);
  return out;
}

// ---------------------------------------------------------------------------
// The plan (decisions 3 and 4).

/** One widget of a field as the plan keeps it. */
type WidgetPlan = {
  ref: string;
  annotation: Dict;
  settings: WidgetSettings;
  /** Its /AP /N stream, when it has one (text and drop-down widgets). */
  drawing?: string;
  /** Its one on state (check boxes and radio buttons). */
  onState?: string;
  /** How this tool draws it, when it is one of the four kinds qpdf cannot place (add-form-box-drawing, decision 2). */
  drawn?: DrawnWidget;
  /** Text and drop-down widgets: whether the font is found only in /AcroForm /DR, so qpdf's drawing copies the font list. */
  fromDr?: boolean;
};

/** What drawing one widget needs: where, how, measured with what, and where its font is found. */
type DrawnWidget = {
  shape: Shape;
  box: Box;
  widths: Widths;
  /** The /DA font's value as found (a reference stays a reference), the dictionary it holds, and whether only /AcroForm /DR holds it. */
  font: unknown;
  fontDict: Dict;
  fromDr: boolean;
  /** How the old drawing takes the answer, once `finish` has read it. */
  mode?: DrawnMode;
};

/** One listing of a widget on a page's /Annots. */
type Listing = { page: number; position: number; ref: string; visible: boolean };

/** What the job needs of a field it may fill. */
type Fillable =
  | { kind: 'text'; maxLength: number; characters: FieldCharacterRule; da: string; parts?: DaParts }
  | { kind: 'choice'; stored: string[]; characters: FieldCharacterRule; da: string }
  | { kind: 'check'; on: string }
  | { kind: 'radio'; states: string[] };

/** One listed field. */
export type FieldPlan = {
  /** The field node's reference. */
  key: string;
  widgets: WidgetPlan[];
  listings: Listing[];
  description: FormField;
  fill?: Fillable;
};

/** The plan for one read: a reason to turn the file away, or the listed fields (none for a file with no field to list). */
export type FormPlan =
  | { kind: 'turned-away'; reason: TurnedAwayReason }
  | { kind: 'form'; pages: number; fields: FieldPlan[]; formKey: string; drawingIds: string[] };

/** A field left as it is, with its reason. */
const left = (why: LeftReason) => ({ why });

/** The strictest of two character rules. */
const stricter = (a: FieldCharacterRule | undefined, b: FieldCharacterRule): FieldCharacterRule => {
  const order: FieldCharacterRule[] = ['plain-ascii-no-quotes', 'plain-ascii', 'standard-font'];
  return a === undefined ? b : order[Math.min(order.indexOf(a), order.indexOf(b))]!;
};

/** Whether every character of `text` is in the rule's set and none is one the form's words refuse. */
function takes(text: string, rule: FieldCharacterRule): boolean {
  const set = characterRules[rule];
  for (const character of text) if (!set.has(character.codePointAt(0)!)) return false;
  return true;
}

/** A text string from qpdf's JSON, read whole when it is at most `most` code points long; undefined for `b:`, other values or longer. */
function textWithin(value: unknown, most: number): string | undefined {
  if (typeof value !== 'string' || !value.startsWith('u:')) return undefined;
  if (value.length - 2 > 2 * most) return undefined;
  const text = value.slice(2);
  return withinCodePoints(text, most) ? text : undefined;
}

const hiddenFlags = 2 | 32;

/**
 * Lists a read's fields and judges each one, before any drawing is read: everything but the /Tx check, which `finish`
 * runs on the drawings `drawingIds` names. Pure over the read; every walk is linear (each page's /Annots counted
 * against `entries` as it is read, each widget's chain memoised, each field judged once), and counting stops at the
 * first whole-file bound passed. Exported for the unit test.
 */
export function survey(read: PagesRead, bounds: Limits = limits): FormPlan {
  if (!read.objects) throw new Error('The file was read without its objects.');
  const resolver = resolverFor(read);
  const { resolve, streamDict } = resolver;
  const pages = read.pages.length;
  const catalog = resolve(read.trailer?.['/Root']);
  const acroFormValue = isDict(catalog) ? resolve(catalog['/AcroForm']) : undefined;
  const acroForm = isDict(acroFormValue) ? acroFormValue : undefined;
  const settingsOf = widgetSettingsReader(resolve, acroForm);
  const identityOf = fieldIdentityReader(resolve);
  const fullNameOf = fullNameReader(resolve);

  // 1. Every widget listing, page by page, grouped by field in the order fields first appear.
  type Gathered = { key: string; readable: boolean; below: Set<string>; widgets: Map<string, Dict>; listings: Listing[]; tooMany: boolean; firstVisible: number };
  const gathered = new Map<string, Gathered>();
  let entries = 0;
  let sequence = 0;
  // Every widget on a page, each once: qpdf names each of them, listed in /Fields or not.
  const allWidgets = new Set<string>();
  for (let page = 0; page < read.pages.length; page += 1) {
    const list = resolve(read.pages[page]!.dict['/Annots']);
    if (!Array.isArray(list)) continue;
    entries += list.length;
    if (entries > bounds.entries) return { kind: 'turned-away', reason: 'too-large-to-check' };
    for (let position = 0; position < list.length; position += 1) {
      const entry: unknown = list[position];
      if (!isRef(entry)) continue;
      const annotation = resolve(entry);
      if (!isDict(annotation) || annotation['/Subtype'] !== '/Widget') continue;
      allWidgets.add(entry);
      const identity = identityOf(entry);
      let field = gathered.get(identity.field);
      if (!field) {
        field = { key: identity.field, readable: true, below: new Set(), widgets: new Map(), listings: [], tooMany: false, firstVisible: Infinity };
        gathered.set(identity.field, field);
      }
      if (!identity.readable) field.readable = false;
      if (field.listings.length >= bounds.fieldEntries) {
        field.tooMany = true;
        continue;
      }
      const flags = resolve(annotation['/F']);
      const visible = !(typeof flags === 'number' && Number.isInteger(flags) && (flags & hiddenFlags) !== 0);
      field.listings.push({ page, position, ref: entry, visible });
      if (visible && field.firstVisible === Infinity) field.firstVisible = sequence++;
      if (!field.widgets.has(entry)) {
        field.widgets.set(entry, annotation);
        for (const node of identity.below) field.below.add(node);
      }
    }
  }

  // The names qpdf's drawing call builds, one for every node of /Fields and every widget on a page, counted before any
  // drawing call, so a long name shared by many fields turns the file away here (decision 8).
  // A /Kids tree deeper than the walk goes, or a /Parent chain that loops or is too long, cannot be counted: qpdf would
  // walk and name it all, so it counts as past the bound (stage 1, security).
  const { reached, cut } = reachedFieldsOf(resolve, acroForm);
  if (cut) return { kind: 'turned-away', reason: 'too-large-to-check' };
  for (const node of reached) allWidgets.add(node);
  if (fullNameWork(resolve, allWidgets, bounds.fullNames) > bounds.fullNames) return { kind: 'turned-away', reason: 'too-large-to-check' };

  // 2. Which are listed: a field with a visible box that is not a push button; in the order of their first visible box.
  const listed: Gathered[] = [];
  for (const field of gathered.values()) {
    if (field.firstVisible === Infinity) continue;
    const first = settingsOf([...field.widgets.keys()][0]!);
    const ff = first.ff;
    if (first.readable && first.ft === '/Btn' && typeof ff === 'number' && Number.isInteger(ff) && ff >= 0 && (ff & flag.pushButton) !== 0) continue;
    listed.push(field);
    if (listed.length > maxFields) return { kind: 'turned-away', reason: 'too-many-fields' };
  }
  listed.sort((a, b) => a.firstVisible - b.firstVisible);
  if (listed.length === 0 && acroForm && acroForm['/XFA'] !== undefined) return { kind: 'turned-away', reason: 'xfa-only' };

  // Each font's widths for a rule, worked out once per font object and rule, so reading stays linear (decision 7).
  const widthsMemo = new Map<Dict, Map<FieldCharacterRule, Widths | undefined>>();
  const widthsOf = (font: Dict, rule: FieldCharacterRule): Widths | undefined => {
    let byRule = widthsMemo.get(font);
    if (!byRule) widthsMemo.set(font, (byRule = new Map()));
    if (!byRule.has(rule)) byRule.set(rule, fontWidths(font, characterRules[rule], resolve));
    return byRule.get(rule);
  };

  const calculated = new Set<string>();
  const order = acroForm ? resolve(acroForm['/CO']) : undefined;
  if (Array.isArray(order)) for (const item of order) if (isRef(item)) calculated.add(item);

  // 3. Each listed field judged once.
  const fields: FieldPlan[] = [];
  const drawingIds = new Set<string>();
  for (let index = 0; index < listed.length; index += 1) {
    const field = listed[index]!;
    const node = resolve(field.key);
    const nodeDict = isDict(node) ? node : {};
    const widgets: WidgetPlan[] = [...field.widgets].map(([ref, annotation]) => ({ ref, annotation, settings: settingsOf(ref) }));
    const visiblePages: number[] = [];
    for (const listing of field.listings) if (listing.visible && visiblePages[visiblePages.length - 1] !== listing.page + 1) visiblePages.push(listing.page + 1);
    const firstPage = visiblePages[0]!;
    const later = [...new Set(visiblePages.slice(1))].filter((page) => page > firstPage);
    const labelText = (() => {
      const tooltip = nameText(resolve(nodeDict['/TU']));
      const own = tooltip === undefined ? '' : cleanLabel(tooltip);
      if (own !== '') return own;
      const full = fullNameOf(field.key);
      const named = full === undefined ? '' : cleanLabel(full);
      return named !== '' ? named : `Field ${index + 1}`;
    })();
    const ff0 = widgets[0]!.settings.ff ?? 0;
    const ffValid = typeof ff0 === 'number' && Number.isInteger(ff0) && ff0 >= 0 && ff0 <= 0xffffffff;
    const base = {
      label: labelText,
      page: firstPage,
      ...(later.length > 0 ? { alsoOn: later.slice(0, maxAlsoOn) } : {}),
      ...(later.length > maxAlsoOn ? { alsoOnMore: true as const } : {}),
      ...(ffValid && ((ff0 as number) & flag.required) !== 0 ? { required: true as const } : {}),
    };
    const judged = judge(field, widgets, nodeDict, ffValid);
    if ('why' in judged) fields.push({ key: field.key, widgets, listings: field.listings, description: { ...base, kind: 'left', why: judged.why } });
    else {
      fields.push({ key: field.key, widgets, listings: field.listings, description: { ...base, ...judged.description } as FormField, fill: judged.fill });
      for (const widget of widgets) if (widget.drawing) drawingIds.add(widget.drawing);
    }
  }
  return { kind: 'form', pages, fields, formKey: '', drawingIds: [...drawingIds] };

  /** The first reason a field is left as it is, or what it shows and what the job needs (decision 4's table, in order). */
  function judge(
    field: Gathered,
    widgets: WidgetPlan[],
    node: Dict,
    ffValid: boolean,
  ): { why: LeftReason } | { description: Partial<FormField>; fill: Fillable } {
    if (!field.readable || widgets.some((widget) => !widget.settings.readable)) return left('cannot-check');
    const first = widgets[0]!.settings;
    if (first.ft === '/Sig') return left('signature');
    if (!ffValid) return left('cannot-check');
    if (widgets.some((widget) => widget.settings.ft !== first.ft || widget.settings.ff !== first.ff)) return left('cannot-check');
    const ff = (first.ff ?? 0) as number;
    const nodes = [field.key, ...field.below];
    if (widgets.some((widget) => widget.settings.actions) || nodes.some((ref) => calculated.has(ref))) return left('script');
    const ft = first.ft;
    // List boxes are left for now; the four text kinds qpdf cannot place are drawn here (add-form-box-drawing).
    if (ft === '/Ch' && (ff & flag.combo) === 0) return left('cannot-fill-yet');
    if ((ff & flag.readOnly) !== 0) return left('read-only');
    if (ft !== '/Tx' && ft !== '/Ch' && ft !== '/Btn') return left('cannot-check');
    if (field.tooMany) return left('cannot-check');
    if (widgets.some((widget) => !reached.has(widget.ref))) return left('cannot-check');
    // A value on the widget, or on a node between it and the field, wins in qpdf over the field's own.
    for (const ref of field.below) {
      const each = resolve(ref);
      if (isDict(each) && Object.hasOwn(each, '/V')) return left('cannot-check');
    }
    if (ft === '/Btn') return judgeButton(widgets, node, ff);
    return judgeText(widgets, node, ff);
  }

  function judgeButton(widgets: WidgetPlan[], node: Dict, ff: number): { why: LeftReason } | { description: Partial<FormField>; fill: Fillable } {
    for (const widget of widgets) {
      const ap = resolve(widget.annotation['/AP']);
      const states = isDict(ap) ? resolve(ap['/N']) : undefined;
      if (!isDict(states) || streamDict(ap && (ap as Dict)['/N'])) return left('cannot-check');
      const on = Object.keys(states).filter((state) => state !== '/Off');
      if (on.length !== 1) return left('cannot-check');
      widget.onState = on[0]!;
    }
    const value = widgets[0]!.settings.v;
    if (value !== undefined && value !== null && (typeof value !== 'string' || !value.startsWith('/'))) return left('cannot-check');
    const v = typeof value === 'string' ? value : '/Off';
    // What each box shows must be what its field's value says, so the page shows what a reader shows.
    const shows = (widget: WidgetPlan) => {
      const shown = resolve(widget.annotation['/AS']);
      return typeof shown === 'string' ? shown : '/Off';
    };
    if ((ff & flag.radio) !== 0) {
      const states: string[] = [];
      const words: string[] = [];
      const kidsValue = resolve(node['/Kids']);
      const kids = Array.isArray(kidsValue) ? kidsValue : [];
      const kidIndex = new Map<unknown, number>();
      kids.forEach((kid, at) => {
        if (!kidIndex.has(kid)) kidIndex.set(kid, at);
      });
      const opt = widgets[0]!.settings.opt;
      const optWords = Array.isArray(opt) && opt.length === kids.length && opt.every((item) => nameText(resolve(item)) !== undefined) ? opt : undefined;
      for (const widget of widgets) {
        const state = widget.onState!;
        if (shows(widget) !== (state === v ? state : '/Off')) return left('cannot-check');
        if (states.includes(state)) continue;
        const at = kidIndex.get(widget.ref);
        const raw = optWords && at !== undefined ? nameText(resolve(optWords[at]))! : stateWord(state);
        const word = cleanLabel(raw);
        if (word === '') return left('cannot-check');
        states.push(state);
        words.push(word);
        if (states.length > maxChoices) return left('cannot-check');
      }
      const chosen = states.indexOf(v);
      return { description: { kind: 'radio', choices: words, chosen: chosen >= 0 ? chosen : null }, fill: { kind: 'radio', states } };
    }
    const on = widgets[0]!.onState!;
    if (widgets.some((widget) => widget.onState !== on)) return left('cannot-check');
    if (v !== '/Off' && v !== on) return left('cannot-check');
    const checked = v === on;
    if (widgets.some((widget) => shows(widget) !== (checked ? on : '/Off'))) return left('cannot-check');
    return { description: { kind: 'check', checked }, fill: { kind: 'check', on } };
  }

  function judgeText(widgets: WidgetPlan[], node: Dict, ff: number): { why: LeftReason } | { description: Partial<FormField>; fill: Fillable } {
    const first = widgets[0]!.settings;
    const text = first.ft === '/Tx';
    if (text && ((ff & flag.password) !== 0 || (ff & flag.fileSelect) !== 0 || (ff & flag.richText) !== 0 || widgets.some((widget) => widget.settings.rv !== undefined))) return left('cannot-check');
    if (!text && ((ff & flag.multiSelect) !== 0 || node['/I'] !== undefined)) return left('cannot-check');
    // The /DA, its font and that font's characters, and the drawing, for every widget.
    let characters: FieldCharacterRule | undefined;
    let da: string | undefined;
    const fonts = new Map<WidgetPlan, { place: FontPlace; drawingDict: Dict | undefined }>();
    for (const widget of widgets) {
      const ownDa = textOf(widget.settings.da, daLimit);
      const font = ownDa === undefined ? undefined : daFont(ownDa, daLimit);
      if (ownDa === undefined || font === undefined) return left('cannot-check');
      if (da !== undefined && ownDa !== da) return left('cannot-check');
      da = ownDa;
      const apValue = widget.annotation['/AP'];
      let drawingDict: Dict | undefined;
      if (apValue !== undefined) {
        const ap = resolve(apValue);
        if (!isDict(ap)) return left('cannot-check');
        const normal = ap['/N'];
        drawingDict = streamDict(normal);
        if (!drawingDict || !isRef(normal)) return left('cannot-check');
        const filter = resolve(drawingDict['/Filter']);
        const filters = filter === undefined ? [] : Array.isArray(filter) ? filter.map(resolve) : [filter];
        if (filters.length > 1 || (filters.length === 1 && filters[0] !== '/FlateDecode')) return left('cannot-check');
        widget.drawing = normal;
      }
      // Where qpdf takes the font when it draws; an entry that is there but is not a font leaves the field (fix-flatten-font-lookup, decision 2).
      const place = fontPlace(font, drawingDict, acroForm, resolver);
      const rule = place ? fontRule(place.dict, resolve) : undefined;
      if (place === undefined || rule === undefined) return left('cannot-check');
      characters = stricter(characters, rule);
      fonts.set(widget, { place, drawingDict });
      // Whether qpdf, drawing this box itself, would copy the drawing's font list (fix-field-drawing-reads, decision 6).
      widget.fromDr = place.fromDr;
    }
    const rule = characters!;
    if (text) {
      const own = first.maxLen;
      if (widgets.some((widget) => widget.settings.maxLen !== own)) return left('cannot-check');
      const maxLength = typeof own === 'number' && Number.isInteger(own) && own >= 1 ? Math.min(own, maxAnswer) : maxAnswer;
      const value = first.v;
      let current = '';
      if (value !== undefined && value !== null) {
        // A value holding a line break is refused here too, so a several-line box holding one is left (decision 2).
        const read = textWithin(value, maxLength);
        if (read === undefined || hasRefusedCharacter(read)) return left('cannot-check');
        current = read;
      }
      const drawnParts = judgeDrawn(widgets, ff, own, da!, rule, fonts);
      if (drawnParts === 'left') return left('cannot-check');
      return {
        description: { kind: 'text', value: current, maxLength, characters: rule },
        fill: { kind: 'text', maxLength, characters: rule, da: da!, ...(drawnParts ? { parts: drawnParts } : {}) },
      };
    }
    // A drop-down: every choice a text string whose stored and shown words are the same, in the field's characters.
    const opt = first.opt;
    if (!Array.isArray(opt) || opt.length < 1 || opt.length > maxChoices) return left('cannot-check');
    const stored: string[] = [];
    const words: string[] = [];
    for (const item of opt) {
      const entry = resolve(item);
      let word: string | undefined;
      if (Array.isArray(entry)) {
        if (entry.length !== 2) return left('cannot-check');
        const [exported, shown] = [textWithin(resolve(entry[0]), maxLabel), textWithin(resolve(entry[1]), maxLabel)];
        if (exported === undefined || exported !== shown) return left('cannot-check');
        word = exported;
      } else word = textWithin(entry, maxLabel);
      if (word === undefined || hasRefusedCharacter(word) || !takes(word, rule)) return left('cannot-check');
      const cleaned = cleanLabel(word);
      if (cleaned === '') return left('cannot-check');
      stored.push(word);
      words.push(cleaned);
    }
    const value = first.v;
    let chosen: number | null = null;
    if (value !== undefined && value !== null) {
      if (typeof value !== 'string' || !value.startsWith('u:')) return left('cannot-check');
      const at = value.length - 2 <= 2 * maxLabel ? stored.indexOf(value.slice(2)) : -1;
      chosen = at >= 0 ? at : null;
    }
    return { description: { kind: 'choice', choices: words, chosen }, fill: { kind: 'choice', stored, characters: rule, da: da! } };
  }

  /**
   * Which widgets of a text field this tool draws, and whether it can (add-form-box-drawing, decision 2): a several-line
   * or comb field, or a widget whose /Q is 1 or 2. Any doubt about one leaves the whole field: a /Q other than 0, 1 or
   * 2; a comb with no whole /MaxLen from 1 to `maxAnswer`; a /DA size other than 0 or above 0 to 1,000; a font with no
   * width for some character of the field's rule; a box or /BBox that is not four finite numbers giving a width and
   * height above 0 and at most 14,400, or a box with no drawing turned by /MK /R. Gives the /DA's parts when any widget
   * is drawn, undefined when none is, or 'left'. The old drawings are checked in `finish`.
   */
  function judgeDrawn(
    widgets: WidgetPlan[],
    ff: number,
    maxLen: unknown,
    da: string,
    rule: FieldCharacterRule,
    fonts: ReadonlyMap<WidgetPlan, { place: FontPlace; drawingDict: Dict | undefined }>,
  ): DaParts | undefined | 'left' {
    const lines = (ff & flag.multiline) !== 0;
    const comb = !lines && (ff & flag.comb) !== 0;
    const qOf = (widget: WidgetPlan): 0 | 1 | 2 | undefined => {
      const q = widget.settings.q;
      return q === undefined || q === 0 ? 0 : q === 1 || q === 2 ? q : undefined;
    };
    if (widgets.some((widget) => qOf(widget) === undefined)) return 'left';
    const drawnWidgets = widgets.filter((widget) => lines || comb || qOf(widget) !== 0);
    if (drawnWidgets.length === 0) return undefined;
    if (comb && !(typeof maxLen === 'number' && Number.isInteger(maxLen) && maxLen >= 1 && maxLen <= maxAnswer)) return 'left';
    const parts = daParts(da);
    if (!parts || !(parts.size === 0 || (parts.size > 0 && parts.size <= maxDaSize))) return 'left';
    for (const widget of drawnWidgets) {
      const font = fonts.get(widget)!;
      const { place } = font;
      const widths = widthsOf(place.dict, rule);
      if (!widths) return 'left';
      const area = widget.drawing !== undefined ? boxOf(resolve(font.drawingDict?.['/BBox'])) : boxOf(resolve(widget.annotation['/Rect']));
      if (!area) return 'left';
      if (widget.drawing === undefined) {
        const mk = resolve(widget.annotation['/MK']);
        if (isDict(mk) && Object.hasOwn(mk, '/R') && resolve(mk['/R']) !== 0) return 'left';
        area.x = 0;
        area.y = 0;
      }
      const q = qOf(widget)!;
      const shape: Shape = lines ? { kind: 'lines', q } : comb ? { kind: 'comb', q, cells: maxLen as number } : { kind: 'line', q: q as 1 | 2, inset: insetOf(widget.annotation) };
      widget.drawn = { shape, box: area, widths, font: place.value, fontDict: place.dict, fromDr: place.fromDr };
    }
    return parts;
  }
}

/** The largest page side ISO 32000 allows, in points: the most a drawn box may be wide or high (decision 2). */
const maxBoxSide = 14_400;
/** The largest /DA size a drawn box takes, in points (decision 2). */
const maxDaSize = 1000;

/**
 * How far a one-line box's answer stays from its left and right edges: two border widths, as Acrobat pads, from /BS /W
 * or else /Border's third number, a border of less than 1 pt counted as 1 (so 2 pt by default); a width that is not a
 * number from 0 to 100 counts as 1 (stage 2, UX: a right-aligned answer touched a 1 pt frame).
 */
function insetOf(annotation: Dict): number {
  let width: unknown;
  const style = annotation['/BS'];
  if (isDict(style) && Object.hasOwn(style, '/W')) width = style['/W'];
  else if (Array.isArray(annotation['/Border'])) width = (annotation['/Border'] as unknown[])[2];
  const good = typeof width === 'number' && Number.isFinite(width) && width >= 0 && width <= 100 ? width : 1;
  return 2 * Math.max(1, good);
}

/**
 * A /Rect or /BBox as a box: four finite numbers, each within ±14,400, giving a width and height above 0 and at most
 * 14,400; else undefined. The corners are held too, so no number written from them can pass what the number writer
 * takes (stage 2, code and security: one bound for both).
 */
function boxOf(value: unknown): Box | undefined {
  if (!Array.isArray(value) || value.length !== 4 || !value.every((item) => typeof item === 'number' && Number.isFinite(item) && Math.abs(item) <= maxBoxSide)) return undefined;
  const [a, b, c, d] = value as number[];
  const w = Math.abs(c! - a!);
  const h = Math.abs(d! - b!);
  if (!(w > 0 && h > 0 && w <= maxBoxSide && h <= maxBoxSide)) return undefined;
  return { x: Math.min(a!, c!), y: Math.min(b!, d!), w, h };
}

/**
 * The plan with the drawings read: each text or drop-down field whose drawing cannot be read, or holds anything but one
 * `/Tx` part, is left as it is (all of them with a drawing when the drawings passed the read budget); then the fields
 * whose choices pass `maxAllChoices` over the whole form are left; then the descriptions and the form key.
 */
export function finish(plan: FormPlan, drawings: ReadonlyMap<string, Uint8Array | undefined> | 'over'): FormPlan {
  if (plan.kind !== 'form') return plan;
  const checked = new Map<string, boolean>();
  const drawable = (id: string) => {
    let known = checked.get(id);
    if (known === undefined) {
      const bytes = drawings === 'over' ? undefined : drawings.get(id);
      known = bytes !== undefined && drawingTextPart(bytes);
      checked.set(id, known);
    }
    return known;
  };
  // The drawings of boxes this tool draws, each read once (add-form-box-drawing, decision 2).
  const modes = new Map<string, DrawnMode | undefined>();
  const modeOf = (id: string) => {
    if (!modes.has(id)) {
      const bytes = drawings === 'over' ? undefined : drawings.get(id);
      modes.set(id, bytes === undefined ? undefined : drawnMode(bytes));
    }
    return modes.get(id);
  };
  const takes = (widget: WidgetPlan): boolean => {
    if (widget.drawing === undefined) return true;
    if (!widget.drawn) return drawable(widget.drawing);
    const mode = modeOf(widget.drawing);
    if (mode === undefined) return false;
    widget.drawn.mode = mode;
    return true;
  };
  let choices = 0;
  const fields = plan.fields.map((field): FieldPlan => {
    if (!field.fill) return field;
    const leave = (): FieldPlan => {
      const { label, page, alsoOn, alsoOnMore, required } = field.description;
      return {
        key: field.key,
        widgets: field.widgets,
        listings: field.listings,
        description: { label, page, ...(alsoOn ? { alsoOn } : {}), ...(alsoOnMore ? { alsoOnMore } : {}), ...(required ? { required } : {}), kind: 'left', why: 'cannot-check' },
      };
    };
    if (!field.widgets.every(takes)) return leave();
    if (field.description.kind === 'radio' || field.description.kind === 'choice') {
      if (choices + field.description.choices.length > maxAllChoices) return leave();
      choices += field.description.choices.length;
    }
    return field;
  });
  return { ...plan, fields, formKey: formKeyOf(fields.map((field) => field.description)) };
}

/** The plan for the plain copy, with its drawings read in the one call every file makes (decision 7). */
export async function formOf(tools: EngineTools, plain: Uint8Array, read: PagesRead, bounds: Limits = limits): Promise<{ plan: FormPlan; drawings: ReadonlyMap<string, Uint8Array | undefined> | 'over' }> {
  const first = survey(read, bounds);
  const drawings = await readDrawings(tools, plain, first.kind === 'form' ? first.drawingIds : [], bounds.textWork, resolverFor(read), read.longestNumber);
  return { plan: finish(first, drawings), drawings };
}

// ---------------------------------------------------------------------------
// The updates (decision 5).

const base64 = (bytes: Uint8Array): string => {
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
};

/** What the first update changes, worked out before anything is written, so its size is known. */
type Changes = {
  /** Each changed object's new value, by reference. */
  objects: Map<string, Dict>;
  /** New drawing streams: each changed widget's own copy, by the id it is written under. */
  streams: Map<string, { dict: Dict; data: Uint8Array }>;
  /** The widgets qpdf redraws: changed text and drop-down widgets. */
  redrawn: Set<string>;
  /** Each button widget's state after the job, by reference: what update 2 makes sure of. */
  buttonStates: Map<string, string | undefined>;
  /** Pages whose /Annots are set aside for the call. */
  recorded: number;
  /** The drawing bytes copied, and drawn by this tool. */
  copied: number;
  /** The widgets this tool draws (add-form-box-drawing). */
  drawnCount: number;
  /** The bytes of the new resources and font objects, as JSON. */
  added: number;
  /** The field-text work counted (at most the text work bound), as the characters were given: the first write's packing grant charges it as qpdf escapes it, with each redrawn box (`pageUpdateCharge`). */
  textWork: number;
};

/** Works out the first update's objects from the plan and the accepted answers. */
function changesFor(read: PagesRead, plan: Extract<FormPlan, { kind: 'form' }>, answers: readonly AcceptedAnswer[], drawings: ReadonlyMap<string, Uint8Array | undefined>, bounds: Limits): Changes {
  const { resolve, streamDict } = resolverFor(read);
  const objects = new Map<string, Dict>();
  const edit = (ref: string): Dict => {
    let copy = objects.get(ref);
    if (!copy) {
      const value = resolve(ref);
      if (!isDict(value)) throw new Error('The form could not be read.');
      copy = { ...value };
      objects.set(ref, copy);
    }
    return copy;
  };
  const streams = new Map<string, { dict: Dict; data: Uint8Array }>();
  const redrawn = new Set<string>();
  let next = read.max + 1;
  let work = 0;
  let copied = 0;
  let drawnCount = 0;
  let added = 0;
  const spend = (bytes: number) => {
    work += bytes;
    if (work > bounds.textWork) throw new OutputLimit();
  };
  // qpdf's copies when it draws a box with a font found only in /AcroForm /DR (decision 6 of fix-field-drawing-reads):
  // the drawing's /Resources again when indirect, and its /Font when indirect. Each box's first `copyAllowance` units
  // are not counted, as in Flatten PDF.
  const copyAllowance = 5;
  const weigh = copyWeigher(bounds.drawingCopies + copyAllowance + 1, read.longestNumber);
  let copies = 0;
  const chargeCopies = (widget: WidgetPlan) => {
    if (!widget.fromDr || widget.drawing === undefined) return;
    const dict = streamDict(widget.drawing);
    const raw = dict ? dict['/Resources'] : undefined;
    const resources = resolve(raw);
    if (!isDict(resources)) return;
    copies += Math.max(0, drFontCopies(resources, isRef(raw), resolve, weigh) - copyAllowance);
    if (copies > bounds.drawingCopies) throw new OutputLimit();
  };
  // New resources objects, one per (source resources, font) pair, and /DR fonts given inline, each written once.
  const resourcesMade = new Map<string, string>();
  const fontsMade = new Map<string, string>();
  const resourcesFor = (widget: WidgetPlan, drawn: DrawnWidget, fontName: string): string | undefined => {
    const dict = widget.drawing !== undefined ? streamDict(widget.drawing) : undefined;
    const source = dict ? dict['/Resources'] : undefined;
    // A reference holding the font already is kept as it is.
    if (!drawn.fromDr && isRef(source)) return undefined;
    // The source keyed by its own id, or by the drawing stream holding it when direct (stage 1 round 2, architect).
    const sourceKey = source === undefined ? 'none' : isRef(source) ? source : widget.drawing!;
    const key = `${sourceKey}|${drawn.fromDr ? fontName : ''}`;
    const known = resourcesMade.get(key);
    if (known) return known;
    const resolved = resolve(source);
    const sourceDict = isDict(resolved) ? resolved : {};
    let made: Dict;
    if (drawn.fromDr) {
      const fontList = resolve(sourceDict['/Font']);
      const fontDict = isDict(fontList) ? fontList : {};
      let font = drawn.font;
      if (!isRef(font)) {
        let id = fontsMade.get(fontName);
        if (!id) {
          id = `${next++} 0 R`;
          fontsMade.set(fontName, id);
          // What is written, counted before it is copied (decision 7; stage 2, security).
          const cost = copyCost(drawn.fontDict, bounds.textWork - work);
          spend(cost);
          objects.set(id, { ...drawn.fontDict });
          added += cost + 64;
        }
        font = id;
      }
      made = { ...sourceDict, '/Font': { ...fontDict, [`/${fontName}`]: font } };
    } else made = { ...sourceDict };
    // The whole new object, values included, counted before it is handed to the writer: one bounded walk that stops once
    // past the room left, so a large shared /Font dictionary copied for many boxes stops the job (stage 2, security).
    const cost = copyCost(made, bounds.textWork - work);
    spend(cost);
    const id = `${next++} 0 R`;
    objects.set(id, made);
    added += cost + 64;
    resourcesMade.set(key, id);
    return id;
  };
  // Every button widget's state as read; changed ones are set below.
  const buttonStates = new Map<string, string | undefined>();
  for (const field of plan.fields) {
    for (const widget of field.widgets) {
      const ap = resolve(widget.annotation['/AP']);
      const states = isDict(ap) ? resolve(ap['/N']) : undefined;
      if (isDict(states) && !streamDict((ap as Dict)['/N'])) {
        const shown = resolve(widget.annotation['/AS']);
        buttonStates.set(widget.ref, typeof shown === 'string' ? shown : undefined);
      }
    }
  }
  for (const [number, value] of answers) {
    const field = plan.fields[number]!;
    const fill = field.fill!;
    if (fill.kind === 'check') {
      const state = value === true ? fill.on : '/Off';
      edit(field.key)['/V'] = state;
      for (const widget of field.widgets) {
        edit(widget.ref)['/AS'] = state;
        buttonStates.set(widget.ref, state);
      }
      continue;
    }
    if (fill.kind === 'radio') {
      const state = fill.states[value as number]!;
      edit(field.key)['/V'] = state;
      for (const widget of field.widgets) {
        const shown = widget.onState === state ? state : '/Off';
        edit(widget.ref)['/AS'] = shown;
        buttonStates.set(widget.ref, shown);
      }
      continue;
    }
    const text = fill.kind === 'text' ? (value as string) : fill.stored[value as number]!;
    edit(field.key)['/V'] = `u:${text}`;
    for (const widget of field.widgets) {
      if (widget.drawn) {
        drawBox(widget, widget.drawn, fill as Extract<Fillable, { kind: 'text' }>, text);
        continue;
      }
      redrawn.add(widget.ref);
      chargeCopies(widget);
      // The text work qpdf does for this widget: its drawing read decoded, its /DA and its value.
      work += fill.da.length + text.length;
      const copy = edit(widget.ref);
      if (widget.drawing !== undefined) {
        const data = drawings.get(widget.drawing);
        const dict = streamDict(widget.drawing);
        if (!data || !dict) throw new Error('The form could not be read.');
        work += data.length;
        copied += data.length;
        const own: Dict = { ...dict };
        delete own['/Filter'];
        delete own['/DecodeParms'];
        delete own['/Length'];
        const id = `${next++} 0 R`;
        streams.set(id, { dict: own, data });
        // Only the new normal drawing: a down (/D) or rollover (/R) drawing would keep the old value beside the new
        // one (stage 2, code), and a reader draws /N for both once they are gone.
        copy['/AP'] = { '/N': id };
      }
      if (work > bounds.textWork) throw new OutputLimit();
    }
  }

  /**
   * One widget this tool draws (decisions 4 to 7): the answer placed and written, into its old drawing's /Tx part, after
   * its whole old drawing inside `q … Q`, or as a new drawing; its own new stream; /AP with only /N. It is not added to
   * the widgets qpdf redraws, so qpdf's call sets it aside like an untouched widget. Everything is counted in the text
   * work before it is made.
   */
  function drawBox(widget: WidgetPlan, drawn: DrawnWidget, fill: Extract<Fillable, { kind: 'text' }>, text: string): void {
    const parts = fill.parts!;
    spend(fill.da.length + text.length);
    const placed = layoutAnswer(drawn.box, drawn.shape, codesOf(text), drawn.widths, parts.size);
    spend(placed.work);
    const part = textPart(parts, placed);
    let data: Uint8Array;
    let dict: Dict;
    if (widget.drawing !== undefined) {
      const old = drawings.get(widget.drawing);
      const own = streamDict(widget.drawing);
      if (!old || !own || !drawn.mode) throw new Error('The form could not be read.');
      spend(old.length);
      if (drawn.mode === 'part') {
        const inside = part === '/Tx BMC EMC' ? '' : part.slice('/Tx BMC '.length, -' EMC'.length);
        data = replacePart(old, inside, spend);
      } else {
        // The old drawing kept byte for byte in its own saved state, the part after it (stage 1 round 2, security).
        const before = 'q\n';
        const after = `\nQ\n${part}`;
        spend(before.length + after.length);
        data = new Uint8Array(before.length + old.length + after.length);
        for (let index = 0; index < before.length; index++) data[index] = before.charCodeAt(index);
        data.set(old, before.length);
        for (let index = 0; index < after.length; index++) data[before.length + old.length + index] = after.charCodeAt(index);
      }
      dict = { ...own };
      delete dict['/Filter'];
      delete dict['/DecodeParms'];
      delete dict['/Length'];
    } else {
      spend(part.length);
      data = new Uint8Array(part.length);
      for (let index = 0; index < part.length; index++) data[index] = part.charCodeAt(index);
      dict = { '/Type': '/XObject', '/Subtype': '/Form', '/BBox': [0, 0, drawn.box.w, drawn.box.h] };
    }
    const resources = resourcesFor(widget, drawn, parts.font);
    if (resources !== undefined) dict['/Resources'] = resources;
    const id = `${next++} 0 R`;
    streams.set(id, { dict, data });
    copied += data.length;
    drawnCount += 1;
    // Only the new normal drawing, as for every changed box.
    edit(widget.ref)['/AP'] = { '/N': id };
  }

  // The form asks qpdf to draw; /XFA, with its copy of the old answers, is removed (owner, "Remove the XFA part").
  const catalogRef = read.trailer?.['/Root'];
  const catalog = resolve(catalogRef);
  if (!isRef(catalogRef) || !isDict(catalog)) throw new Error('The form could not be read.');
  const formValue = catalog['/AcroForm'];
  if (isRef(formValue)) {
    const form = edit(formValue);
    form['/NeedAppearances'] = true;
    delete form['/XFA'];
  } else if (isDict(formValue)) {
    const form: Dict = { ...formValue, '/NeedAppearances': true };
    delete form['/XFA'];
    edit(catalogRef)['/AcroForm'] = form;
  } else throw new Error('The form could not be read.');

  // Each page: our key deleted wherever it is; every page whose /Annots holds anything but first listings of redrawn
  // widgets has, for the call, only those, and its own /Annots under our key.
  const kept = new Set<string>();
  let recorded = 0;
  for (const page of read.pages) {
    const planted = Object.hasOwn(page.dict, setAsideKey);
    const value = page.dict['/Annots'];
    const list = resolve(value);
    const entries = Array.isArray(list) ? list : [];
    const keep: string[] = [];
    for (const entry of entries) {
      if (isRef(entry) && redrawn.has(entry) && !kept.has(entry)) {
        kept.add(entry);
        keep.push(entry);
      }
    }
    const setAside = entries.length > 0 && keep.length !== entries.length;
    if (!planted && !setAside) continue;
    const copy = edit(page.id);
    delete copy[setAsideKey];
    if (setAside) {
      copy['/Annots'] = keep;
      copy[setAsideKey] = value;
      recorded += 1;
    }
  }
  return { objects, streams, redrawn, buttonStates, recorded, copied, drawnCount, added, textWork: work };
}

/**
 * About what a direct value takes as qpdf's JSON, counted without writing it, by one iterative walk that stops as soon
 * as it passes `room` (and gives a number past it): each key its length + 3, each string its length + 3, each
 * reference a fixed 12, each number or other value its text + 1, each array or dictionary 2. References are not
 * followed: only what is copied counts (stage 2, security).
 */
export function copyCost(value: unknown, room: number): number {
  let cost = 0;
  const stack: unknown[] = [value];
  while (stack.length > 0) {
    if (cost > room) return cost;
    const item = stack.pop();
    if (typeof item === 'string') {
      const length = item.length;
      cost += isRef(item) ? 12 : length + 3;
    }
    else if (Array.isArray(item)) {
      cost += 2;
      for (let at = item.length - 1; at >= 0; at--) {
        const each: unknown = item[at];
        if (typeof each === 'number') cost += String(each).length + 1;
        else stack.push(each);
        if (cost > room) return cost;
      }
    } else if (isDict(item)) {
      cost += 2;
      for (const key of Object.keys(item)) {
        cost += key.length + 3;
        stack.push(item[key]);
        if (cost > room) return cost;
      }
    } else cost += String(item).length + 1;
  }
  return cost;
}

/**
 * The size budget of each write (decision 8): the file's own limit, the drawing bytes copied or drawn as base64, 2 KiB
 * a widget qpdf redraws or this tool draws, the new resources objects as written, and 64 bytes a page set aside.
 */
export function budgetFor(plainBytes: number, changes: Pick<Changes, 'copied' | 'redrawn' | 'recorded' | 'drawnCount' | 'added'>): number {
  return oneFileLimit(plainBytes) + Math.ceil((changes.copied * 4) / 3) + 2048 * (changes.redrawn.size + changes.drawnCount) + changes.added + 64 * changes.recorded;
}

/**
 * The second update's entries, from the read of qpdf's result: every page holding our key gets its /Annots back and
 * loses the key; each button widget listed there whose state differs from what the job set or kept is put back,
 * matched by its place in the restored list; /NeedAppearances is put back as the file had it.
 */
function restore(again: PagesRead, originalAnnots: readonly unknown[], buttonStates: ReadonlyMap<string, string | undefined>, need: unknown, write: (id: string, entry: unknown) => void): void {
  const { resolve } = resolverFor(again);
  const written = new Map<string, Dict>();
  for (let index = 0; index < again.pages.length; index += 1) {
    const page = again.pages[index]!;
    if (!Object.hasOwn(page.dict, setAsideKey)) continue;
    const value = page.dict[setAsideKey];
    const copy: Dict = { ...page.dict, '/Annots': value };
    delete copy[setAsideKey];
    written.set(page.id, copy);
    const now = resolve(value);
    const was = originalAnnots[index];
    if (!Array.isArray(now) || !Array.isArray(was) || now.length !== was.length) throw new Error('The form could not be put back together.');
    for (let at = 0; at < now.length; at += 1) {
      const wasRef: unknown = was[at];
      const nowRef: unknown = now[at];
      if (!isRef(wasRef) || !buttonStates.has(wasRef) || !isRef(nowRef)) continue;
      const expected = buttonStates.get(wasRef);
      const widget = written.get(nowRef) ?? resolve(nowRef);
      if (!isDict(widget)) continue;
      const shown = resolve(widget['/AS']);
      if (shown === expected || (expected === undefined && widget['/AS'] === undefined)) continue;
      const fixed: Dict = { ...widget };
      if (expected === undefined) delete fixed['/AS'];
      else fixed['/AS'] = expected;
      written.set(nowRef, fixed);
    }
  }
  const catalogRef = again.trailer?.['/Root'];
  const catalog = resolve(catalogRef);
  if (!isRef(catalogRef) || !isDict(catalog)) throw new Error('The form could not be put back together.');
  const formValue = catalog['/AcroForm'];
  const setNeed = (form: Dict): Dict => {
    const copy = { ...form };
    if (need === undefined) delete copy['/NeedAppearances'];
    else copy['/NeedAppearances'] = need;
    return copy;
  };
  if (isRef(formValue)) {
    const form = written.get(formValue) ?? resolve(formValue);
    if (isDict(form) && (form['/NeedAppearances'] !== need || (need === undefined && Object.hasOwn(form, '/NeedAppearances')))) written.set(formValue, setNeed(form));
  } else if (isDict(formValue)) {
    if (formValue['/NeedAppearances'] !== need || (need === undefined && Object.hasOwn(formValue, '/NeedAppearances'))) written.set(catalogRef, { ...(written.get(catalogRef) ?? catalog), '/AcroForm': setNeed(formValue) });
  }
  for (const [id, value] of written) write(id, { value });
}

// ---------------------------------------------------------------------------
// The engine.

type Options = { passwords?: unknown; answers?: unknown; fieldCount?: unknown; formKey?: unknown };

/** The qpdf option of the drawing call (decision 5). Fixed; never text from the file. */
export const drawFlags = ['--generate-appearances'] as const;

/** The engine, with the bounds given; tests pass small ones. */
export function makeRun(bounds: Limits = limits): Engine<Options> {
  return async (files, options, onProgress, tools) => {
    const file = files[0];
    if (!file || files.length !== 1) throw new Error('Fill a form takes one file.');
    // Steps 1 to 3 in their own function, which gives back only what the second update needs: the first read, its
    // objects, its resolvers, the plan and the drawings go out of scope with it, before the result is read again.
    const drawn = await firstStage(tools, file, options, bounds, onProgress);

    // 4 and 5. Read again, put back, write and check.
    onProgress({ stage: 'writing', percent: 45 });
    const again = await readPages(tools, drawn.source.plain!, { objects: true });
    onProgress({ stage: 'writing', percent: 50 });
    const writer = await freshQpdf(tools, drawn.source.plain!);
    delete drawn.source.plain;
    const second = pageUpdateWriter(writer, again.max, drawn.limit);
    restore(again, drawn.originalAnnots, drawn.buttonStates, drawn.need, second.entry);
    second.close();
    const output = writePageUpdate(writer, drawn.limit, drawn.allowance, (percent) => onProgress({ stage: 'writing', percent: Math.min(50 + percent * 0.4, 90) }));
    onProgress({ stage: 'writing', percent: 100 });
    return [output];
  };
}

/** What the second update needs of the first stage, and nothing more: the drawn file, each page's own /Annots as read, the buttons' states, /NeedAppearances and the size limit. */
type FirstStage = {
  source: PlainSource;
  originalAnnots: unknown[];
  buttonStates: Changes['buttonStates'];
  need: unknown;
  limit: number;
  /** The job's packing allowance, from the visitor's file (bound-qpdf-packing). */
  allowance: PackAllowance;
};

/** Steps 1 to 3: the plain copy, the read, the plan, the answers checked and the first update drawn by qpdf. */
async function firstStage(tools: EngineTools, file: Uint8Array, options: Options, bounds: Limits, onProgress: Parameters<Engine<Options>>[2]): Promise<FirstStage> {
  onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
  // The plain copy is handed over in an object and read only through it, so it can be let go once qpdf holds it.
  const source: PlainSource = { plain: (await plainCopy(tools, file, passwordFrom(options))).plain };
  const plainBytes = source.plain!.length;
  const held: { read?: PagesRead; drawings?: ReadonlyMap<string, Uint8Array | undefined> | 'over' } = { read: await readPages(tools, source.plain!, { objects: true, numbers: true }) };
  // The drawings are held only in `held`, so they can be let go once copied into the first update.
  const formRead: { plan: FormPlan; drawings?: ReadonlyMap<string, Uint8Array | undefined> | 'over' } = await formOf(tools, source.plain!, held.read!, bounds);
  held.drawings = formRead.drawings;
  delete formRead.drawings;
  const plan = formRead.plan;
  if (plan.kind !== 'form') throw new Error(changedSentence);
  const answers = acceptedAnswers(
    plan.fields.map((field) => field.description),
    plan.formKey,
    options,
  );
  if (!answers) throw new AnswerRefused();
  const { resolve } = resolverFor(held.read!);
  const catalog = resolve(held.read!.trailer?.['/Root']);
  const formValue = isDict(catalog) ? resolve(catalog['/AcroForm']) : undefined;
  const need = isDict(formValue) ? resolve(formValue['/NeedAppearances']) : undefined;
  const changes = changesFor(held.read!, plan, answers, held.drawings === 'over' || held.drawings === undefined ? new Map() : held.drawings, bounds);
  const limit = budgetFor(plainBytes, changes);
  const allowance = new PackAllowance(file.length);

  // 3. The first update and qpdf's drawing, in one call, with no object streams and no check (the last write checks).
  const drawn: PlainSource = {
    plain: await drawStep(tools, source, held, changes, limit, allowance, (percent) => onProgress({ stage: 'writing', percent: Math.min(percent * 0.45, 45) })),
  };
  const originalAnnots = held.read!.pages.map((page) => resolve(page.dict['/Annots']));
  return { source: drawn, originalAnnots, buttonStates: changes.buttonStates, need, limit, allowance };
}

/** Step 3: the first update and qpdf's drawing, on a qpdf made and let go here; the plain copy is let go once qpdf holds it. */
async function drawStep(
  tools: EngineTools,
  source: PlainSource,
  held: { read?: PagesRead },
  changes: Changes,
  limit: number,
  allowance: PackAllowance,
  onWriting: (percent: number) => void,
): Promise<Uint8Array> {
  const drawer = await freshQpdf(tools, source.plain!);
  delete source.plain;
  const first = pageUpdateWriter(drawer, held.read!.max, limit);
  for (const [id, value] of changes.objects) first.entry(id, { value });
  for (const [id, { dict, data }] of changes.streams) first.entry(id, { stream: { dict, data: base64(data) } });
  first.close();
  changes.objects.clear();
  changes.streams.clear();
  // qpdf redraws the changed boxes here as unfiltered text and packs them: charged at the field-text work counted.
  return writePageUpdate(drawer, limit, allowance, onWriting, { flags: drawFlags, objectStreams: 'disable', intermediate: true, fieldText: { work: changes.textWork, entries: changes.redrawn.size } });
}

export const run: Engine<Options> = makeRun();

/** Reads the file and lists its fields with the job's own plan, so the page and the job agree. */
export function makeInspect(bounds: Limits = limits): Inspector {
  return async (file, password, tools: EngineTools): Promise<InspectOutcome & WalkedPages> => {
    const { outcome, allowance } = await readPdf(file, password, tools);
    if (outcome.kind !== 'ready') return outcome;
    let plain: Uint8Array;
    try {
      plain = (await plainCopy(tools, file, password, allowance)).plain;
    } catch (error) {
      // Past the reading's opening allowance (bound-object-streams): too many parts to check, as the reading says.
      if (error instanceof OutputLimit) return { kind: 'unsupported', reason: 'too-many-parts' };
      // Running out of memory is said as that, not as a damaged file (as Flatten PDF does).
      if (outOfMemory(error)) throw error;
      return { kind: 'damaged' };
    }
    let read: PagesRead;
    try {
      read = await readPages(tools, plain, { objects: true, numbers: true });
    } catch (error) {
      if (outOfMemory(error)) throw error;
      // Dictionaries over the shared caps, or pages that cannot be read: the drawings call still runs, so how many qpdf
      // instances are started does not follow the file (decision 10).
      await readDrawings(tools, plain, [], bounds.textWork, noObjects);
      return { kind: 'unsupported', reason: 'too-large-to-check' };
    }
    const { plan } = await formOf(tools, plain, read, bounds);
    if (plan.kind === 'turned-away') return { kind: 'unsupported', reason: plan.reason };
    // The walked page ids go on beside the outcome (fix-page-tree-counts), for the worker's comparison with PDF.js.
    return { kind: 'ready', pages: plan.pages, fields: plan.fields.map((field) => field.description), formKey: plan.formKey, walkedPages: outcome.walkedPages };
  };
}

export const inspect: Inspector = makeInspect();
