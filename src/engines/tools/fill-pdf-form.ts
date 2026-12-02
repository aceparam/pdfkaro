// Fill a form: lists one PDF's form fields as plain inputs and fills the one-line text boxes, check boxes, radio
// buttons and drop-downs it can draw as a reader shows them, keeping the form (the owner's decisions of 1 Dec 2026: a
// plain list; text, ticks and choices; keep the form; Western European letters, plain ASCII where the font draws only
// that; several-line, comb, centred, right-aligned and list boxes listed and left for now; qpdf; XFA removed; and of 2
// Dec 2026: straight quotes refused where qpdf would curl them).
//
// qpdf does the drawing (`--generate-appearances`), with our own steps around it (design decisions 3 to 9 of
// add-fill-pdf-form):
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
  daFont,
  daLimit,
  fieldFont,
  fieldIdentityReader,
  fullNameWork,
  flag,
  fontRule,
  fullNameReader,
  nameText,
  reachedFieldsOf,
  readDrawings,
  resolverFor,
  stateWord,
  textOf,
  widgetSettingsReader,
  type WidgetSettings,
} from '../fields';
import { readPdf } from '../inspect';
import { pageUpdateWriter, readPages, writePageUpdate, type PagesRead, type PlainSource } from '../pages';
import { freshQpdf, passwordFrom, plainCopy } from '../plain';
import { oneFileLimit, OutputLimit } from '../qpdf';
import { isDict, isRef, type Dict } from '../qpdf-json';
import type { DeclaredOutcome, Engine, EngineModule, EngineTools, FormField, InspectOutcome, Inspector, LeftReason, TurnedAwayReason } from '../types';
import { acceptedAnswers, AnswerRefused, formKeyOf, type AcceptedAnswer } from '../../widget/form-answers';
import { hasRefusedCharacter, maxAllChoices, maxAlsoOn, maxAnswer, maxChoices, maxFields, maxLabel, withinCodePoints, type FieldCharacterRule } from '../../widget/form-limits';
import { outOfMemory } from '../../widget/memory';
import { characterRules } from '../../widget/option-values';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf'] };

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
        if (inside >= 0) return 'doubt';
        const tag = run.count === 1 && run.last[0]!.kind === 'name' ? nameValue(bytes, run.last[0]!) : undefined;
        if (operator === 'BMC' && tag === '/Tx') {
          if (parts > 0) return 'doubt';
          parts += 1;
          inside = depth;
        }
        depth += 1;
        return null;
      }
      if (operator === 'EMC') {
        if (depth === 0) return 'doubt';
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
};

/** One listing of a widget on a page's /Annots. */
type Listing = { page: number; position: number; ref: string; visible: boolean };

/** What the job needs of a field it may fill. */
type Fillable =
  | { kind: 'text'; maxLength: number; characters: FieldCharacterRule; da: string }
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
  const { resolve, streamDict } = resolverFor(read);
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
    const anyQ = widgets.some((widget) => widget.settings.q !== undefined && widget.settings.q !== 0);
    if (ft === '/Tx' && ((ff & flag.multiline) !== 0 || (ff & flag.comb) !== 0 || anyQ)) return left('cannot-fill-yet');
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
      const fontDict = fieldFont(font, drawingDict, acroForm, resolve);
      const rule = fontDict ? fontRule(fontDict, resolve) : undefined;
      if (rule === undefined) return left('cannot-check');
      characters = stricter(characters, rule);
    }
    const rule = characters!;
    if (text) {
      const own = first.maxLen;
      if (widgets.some((widget) => widget.settings.maxLen !== own)) return left('cannot-check');
      const maxLength = typeof own === 'number' && Number.isInteger(own) && own >= 1 ? Math.min(own, maxAnswer) : maxAnswer;
      const value = first.v;
      let current = '';
      if (value !== undefined && value !== null) {
        const read = textWithin(value, maxLength);
        if (read === undefined || hasRefusedCharacter(read)) return left('cannot-check');
        current = read;
      }
      return { description: { kind: 'text', value: current, maxLength, characters: rule }, fill: { kind: 'text', maxLength, characters: rule, da: da! } };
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
    if (field.widgets.some((widget) => widget.drawing !== undefined && !drawable(widget.drawing))) return leave();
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
  const drawings = await readDrawings(tools, plain, first.kind === 'form' ? first.drawingIds : [], bounds.textWork);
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
  /** The drawing bytes copied. */
  copied: number;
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
      redrawn.add(widget.ref);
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
  return { objects, streams, redrawn, buttonStates, recorded, copied };
}

/** The size budget of each write (decision 8). */
export function budgetFor(plainBytes: number, changes: Pick<Changes, 'copied' | 'redrawn' | 'recorded'>): number {
  return oneFileLimit(plainBytes) + Math.ceil((changes.copied * 4) / 3) + 2048 * changes.redrawn.size + 64 * changes.recorded;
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
    const output = writePageUpdate(writer, drawn.limit, (percent) => onProgress({ stage: 'writing', percent: Math.min(50 + percent * 0.4, 90) }));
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
};

/** Steps 1 to 3: the plain copy, the read, the plan, the answers checked and the first update drawn by qpdf. */
async function firstStage(tools: EngineTools, file: Uint8Array, options: Options, bounds: Limits, onProgress: Parameters<Engine<Options>>[2]): Promise<FirstStage> {
  onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
  // The plain copy is handed over in an object and read only through it, so it can be let go once qpdf holds it.
  const source: PlainSource = { plain: (await plainCopy(tools, file, passwordFrom(options))).plain };
  const plainBytes = source.plain!.length;
  const held: { read?: PagesRead; drawings?: ReadonlyMap<string, Uint8Array | undefined> | 'over' } = { read: await readPages(tools, source.plain!, { objects: true }) };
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

  // 3. The first update and qpdf's drawing, in one call, with no object streams and no check (the last write checks).
  const drawn: PlainSource = {
    plain: await drawStep(tools, source, held, changes, limit, (percent) => onProgress({ stage: 'writing', percent: Math.min(percent * 0.45, 45) })),
  };
  const originalAnnots = held.read!.pages.map((page) => resolve(page.dict['/Annots']));
  return { source: drawn, originalAnnots, buttonStates: changes.buttonStates, need, limit };
}

/** Step 3: the first update and qpdf's drawing, on a qpdf made and let go here; the plain copy is let go once qpdf holds it. */
async function drawStep(
  tools: EngineTools,
  source: PlainSource,
  held: { read?: PagesRead },
  changes: Changes,
  limit: number,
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
  return writePageUpdate(drawer, limit, onWriting, { flags: drawFlags, objectStreams: 'disable', intermediate: true });
}

export const run: Engine<Options> = makeRun();

/** Reads the file and lists its fields with the job's own plan, so the page and the job agree. */
export function makeInspect(bounds: Limits = limits): Inspector {
  return async (file, password, tools: EngineTools): Promise<InspectOutcome> => {
    const { outcome } = await readPdf(file, password, tools);
    if (outcome.kind !== 'ready') return outcome;
    let plain: Uint8Array;
    try {
      plain = (await plainCopy(tools, file, password)).plain;
    } catch (error) {
      // Running out of memory is said as that, not as a damaged file (as Flatten PDF does).
      if (outOfMemory(error)) throw error;
      return { kind: 'damaged' };
    }
    let read: PagesRead;
    try {
      read = await readPages(tools, plain, { objects: true });
    } catch (error) {
      if (outOfMemory(error)) throw error;
      // Dictionaries over the shared caps, or pages that cannot be read: the drawings call still runs, so how many qpdf
      // instances are started does not follow the file (decision 10).
      await readDrawings(tools, plain, [], bounds.textWork);
      return { kind: 'unsupported', reason: 'too-large-to-check' };
    }
    const { plan } = await formOf(tools, plain, read, bounds);
    if (plan.kind === 'turned-away') return { kind: 'unsupported', reason: plan.reason };
    return { kind: 'ready', pages: plan.pages, fields: plan.fields.map((field) => field.description), formKey: plan.formKey };
  };
}

export const inspect: Inspector = makeInspect();
