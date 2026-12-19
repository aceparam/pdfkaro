// Flatten PDF: draws one PDF's form fields, and its comments that have their own
// drawing, into the pages as they look when printed, and removes them with the
// form (the owner's decisions of 28 and 29 Nov 2026: forms and comments, as
// printed; links, attachments, layers and transparency left; fields qpdf would
// draw wrongly turned away; comments with no drawing kept with their words;
// signature data removed, keeping only the look).
//
// qpdf does the drawing (`--flatten-annotations=print --generate-appearances`),
// with our own steps around it (design decisions 3 to 9 of add-flatten-pdf):
//
// 1. A plan from every object's dictionary: each page's /Annots read entry by
//    entry and counted against the bounds; kinds this tool flattens left for
//    qpdf, every other kind set aside; every widget qpdf would draw itself
//    judged as qpdf reads it, up its own /Parent chain (fields.ts). Any doubt
//    or bound turns the file away, at read time and again before writing.
// 2. One qpdf call: an update that moves set-aside annotations to a private
//    page key qpdf does not read, puts each annotation in a layer on a wrapper
//    form that carries the layer, and asks for field drawing when a field with a
//    value has none; then the flattening, with no object streams.
// 3. The flattened file is read again and one more update puts the set-aside
//    annotations back, removes stray widgets and popups, removes /AcroForm,
//    /Perms and /DSS from the catalog, replaces every field, widget, signature
//    and removed annotation object by null, and takes the tags' pointers to
//    them out; the final write runs `qpdf --check`.
//
// Errors are fixed sentences; nothing of the file, and nothing qpdf printed,
// goes into one.

import { copyUnitsOf, copyWeigher, daFont, daLimit, drFontCopies, flag, fontDraws, fontPlace, fullNameWork, measureDrawings, reachedFieldsOf, resolverFor, textOf, widgetSettingsReader } from '../fields';
import { readPdf } from '../inspect';
import { outOfMemory } from '../../widget/memory';
import { PackAllowance } from '../pack';
import { pageUpdateWriter, readPages, treeDepthLimit, writePageUpdate, type PagesRead, type PlainSource } from '../pages';
import { freshQpdf, passwordFrom, plainCopy } from '../plain';
import { oneFileLimit, OutputLimit } from '../qpdf';
import { isDict, isRef, type Dict } from '../qpdf-json';
import type { Engine, EngineModule, EngineTools, InspectOutcome, Inspector } from '../types';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf', 'fflate'], job: ['qpdf', 'fflate'] };

type Options = { passwords?: unknown };

// ---------------------------------------------------------------------------
// Bounds (design decision 8; owner question 5).

export const limits = {
  /** The most /Annots entries left for the flattening call on one page: qpdf's time grows with their square. */
  perPage: 1000,
  /** The most /Annots entries left for the flattening call in all, counted on every page that lists them. */
  total: 100_000,
  /** The most set-aside entries in all, counted on every page that lists them. */
  setAside: 100_000,
  /** The longest /DA qpdf may copy into a drawing, in bytes. */
  da: daLimit,
  /** The most field text qpdf may draw, summed over the widgets it draws: each /DA, value and /Opt string. */
  textWork: 32 * 1024 * 1024,
  /** The most /Opt entries, summed over the widgets qpdf draws. */
  options: 1_000_000,
  /** The longest value or /Opt string looked at, in characters. */
  string: 32_767,
  /**
   * The most work qpdf's naming of each drawn form may take: for every flattened page, its flattened /Annots entries
   * times the names in its resources (qpdf scans them all for each new name), summed over pages.
   */
  nameWork: 20_000_000,
  /** The most resource names on flattened pages, summed over pages: qpdf copies a shared /XObject dictionary onto each. */
  resourceNames: 1_000_000,
  /** The most radio-group kids qpdf walks when it sets each drawn button's state: each widget entry's group /Kids, summed. */
  radioWork: 20_000_000,
  /**
   * The most widget entries (counted on every page that lists them) whose fields qpdf redraws over one shared drawing:
   * qpdf's WebAssembly fails at job time from about 200.
   */
  sharedDrawing: 50,
  /**
   * The most work qpdf's flattening call may take naming fields, in name units: for every node /Fields reaches and every
   * widget on a page (each reference once, each direct widget once per page listing), its full name's length plus the
   * steps of its climb (fix-flatten-full-names; set by measurement, design "As built").
   */
  fullNames: 8 * 1024 * 1024,
  /**
   * The most units qpdf may copy while it draws and flattens widgets (fix-flatten-font-lookup, decision 6): for every
   * flattened widget entry, counted on every page that lists it, the full direct size of each copy qpdf makes (its
   * `shallowCopy` copies every direct descendant): the drawing's indirect /Resources, sub-dictionaries made local,
   * every /AcroForm /DR value merged in, arrays appended, and the copies made drawing a field with a /DR font; bytes of
   * strings, names and numbers in units of 32; one more for each /DR type looked at; less 5 units an entry. Set by
   * measurement: at the bound the costliest shape (1,000 widgets, a long name in /DR /Font) takes about 1.18 s, under
   * 5 s at the phone estimate of desktop × 3.5 (design "As built").
   */
  drawingCopies: 80_000,
  /**
   * The most units qpdf may copy putting every page's /Resources onto it (`getAttribute(…, true)`), when indirect or
   * inherited: each copy after the first of the same object, its full direct size less 64 units (fix-flatten-font-lookup,
   * stage 2 round 2). Set by measurement: 1,000 pages sharing a /Resources of 99 counted units each take about 1.1 s,
   * less than the same lists held on every page (design "As built").
   */
  pageCopies: 100_000,
} as const;

export type Limits = { readonly [K in keyof typeof limits]: number };

/** The private page key that holds set-aside annotations while qpdf flattens; qpdf never reads it. */
export const keptKey = '/PDFkaroKept';

/** Annotation kinds this tool flattens (decision 3). Every other kind, known or not, is set aside and kept as it is. */
export const flattenedKinds: ReadonlySet<string> = new Set(
  ['Widget', 'Highlight', 'Underline', 'Squiggly', 'StrikeOut', 'Caret', 'Text', 'FreeText', 'Line', 'Square', 'Circle', 'Polygon', 'PolyLine', 'Ink', 'Stamp', 'Watermark'].map((kind) => `/${kind}`),
);

/** Actions that name fields: with no form left, their field names are removed (decision 6). */
const fieldActions: ReadonlySet<string> = new Set(['/Hide', '/SubmitForm', '/ResetForm', '/ImportData']);

/**
 * Every annotation kind named in the clean-up's null pass (flattened, popup and set-aside kinds of PDF 2.0). An object
 * is a removed annotation only with `/Type /Annot`, or one of these with a `/Rect`; never by any other `/Subtype`, as
 * qpdf's drawn objects are `/Subtype /Form` streams.
 */
const annotationKinds: ReadonlySet<string> = new Set([
  ...flattenedKinds,
  ...['Popup', 'Link', 'FileAttachment', 'Sound', 'Movie', 'Screen', 'PrinterMark', 'TrapNet', '3D', 'Redact', 'RichMedia', 'Projection'].map((kind) => `/${kind}`),
]);

/** Why a file is turned away; a fixed code, for tests, never shown. */
export type Doubt =
  | 'catalog'
  | 'per-page'
  | 'total'
  | 'set-aside'
  | 'widget'
  | 'text-work'
  | 'options'
  | 'xfa'
  | 'layer'
  | 'name-work'
  | 'resource-names'
  | 'radio-work'
  | 'full-names'
  | 'drawing-copies'
  | 'page-copies';

/** The one sentence the job throws when the plan turns a file away; the page shows the tool's own notice at read time. */
export const refusedSentence = 'The file cannot be flattened by this tool.';

/** The most Flate data can grow when unpacked (deflate's limit is about 1,032 to 1). */
const flateMostRatio = 1032;

// ---------------------------------------------------------------------------
// The plan (decision 3).

/** A wrapper form for an annotation in a layer (decision 5). */
type Wrapper = { annotation: string; state: string | undefined; original: string; bbox: number[]; oc: unknown };

/** One distinct /Annots array: its entries split into those left for qpdf and those set aside, and what they hold. */
type ArrayRead = {
  rest: unknown[];
  aside: unknown[];
  widgets: unknown[];
  drawn: boolean;
  layered: unknown[];
};

export type FlattenPlan =
  | { kind: 'doubt'; doubt: Doubt }
  /** The estimate of redrawn fields' Flate drawings passes the text work, or one has /DecodeParms: these drawings are measured, then the plan is made again. */
  | { kind: 'measure'; ids: string[] }
  | { kind: 'nothing' }
  | {
      kind: 'flatten';
      /** Each distinct /Annots array by its key (its reference, or `page:` and the page's id when held on the page), with the pages that list it. */
      arrays: Map<string, { ref: string | undefined; pages: string[]; rest: unknown[]; aside: unknown[] }>;
      /** Pages that already hold the private key, which the first update deletes. */
      planted: string[];
      /** Whether the first update asks qpdf to draw fields (`/NeedAppearances`), as a field with a value has no drawing. */
      setNeed: boolean;
      wrappers: Wrapper[];
      /** Widgets qpdf draws itself, and entries left for the flattening, counted per page; for the size budget. */
      drawnWidgets: number;
      flattened: number;
      /** The field-text work counted (at most the text work bound), as the characters were given: the first write's packing grant charges it as qpdf escapes it (`pageUpdateCharge`). */
      textWork: number;
    };

const numbers = (value: unknown, count: number): number[] | undefined =>
  Array.isArray(value) && value.length === count && value.every((n) => typeof n === 'number' && Number.isFinite(n)) ? (value as number[]) : undefined;

/** The original /BBox taken through the original /Matrix: the box qpdf places on the annotation's rectangle. */
function placedBox(bbox: number[], matrix: number[]): number[] {
  const [a, b, c, d, e, f] = matrix as [number, number, number, number, number, number];
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [x, y] of [
    [bbox[0]!, bbox[1]!],
    [bbox[2]!, bbox[1]!],
    [bbox[0]!, bbox[3]!],
    [bbox[2]!, bbox[3]!],
  ] as const) {
    xs.push(a * x + c * y + e);
    ys.push(b * x + d * y + f);
  }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/**
 * The plan for one read of a file: nothing to flatten, a reason to turn it away, or what the first update must do.
 * Pure over the read; every walk is linear (each distinct /Annots array classified once, each widget judged once,
 * /Parent chains memoised), and counting stops at the first bound passed. Exported for the unit test.
 */
export function plan(read: PagesRead, bounds: Limits = limits, measured?: ReadonlyMap<string, number>): FlattenPlan {
  if (!read.objects) throw new Error('The file was read without its objects.');
  const resolver = resolverFor(read);
  const { resolve, streamDict } = resolver;
  const catalog = resolve(read.trailer?.['/Root']);
  if (!isDict(catalog)) return { kind: 'doubt', doubt: 'catalog' };
  const acroFormValue = resolve(catalog['/AcroForm']);
  const acroForm = isDict(acroFormValue) ? acroFormValue : undefined;

  const hasDrawing = (annotation: Dict) => {
    const ap = resolve(annotation['/AP']);
    return isDict(ap) && ap['/N'] !== undefined;
  };

  // 1. Each distinct /Annots array once, entry by entry; each page then adds its arrays' counts.
  const reads = new Map<string, ArrayRead | Doubt>();
  const arrays = new Map<string, { ref: string | undefined; pages: string[]; rest: unknown[]; aside: unknown[] }>();
  const classify = (entries: unknown[]): ArrayRead | Doubt => {
    const found: ArrayRead = { rest: [], aside: [], widgets: [], drawn: false, layered: [] };
    for (const entry of entries) {
      const annotation = isRef(entry) ? resolve(entry) : entry;
      if (!isDict(annotation)) {
        found.rest.push(entry);
      } else {
        const kind = annotation['/Subtype'];
        let aside: boolean;
        if (kind === '/Popup') {
          const parent = resolve(annotation['/Parent']);
          aside = isDict(parent) && typeof parent['/Subtype'] === 'string' && !flattenedKinds.has(parent['/Subtype']) && parent['/Subtype'] !== '/Popup';
        } else aside = typeof kind !== 'string' || !flattenedKinds.has(kind);
        if (aside) found.aside.push(entry);
        else {
          found.rest.push(entry);
          if (kind === '/Widget') found.widgets.push(entry);
          else if (kind !== '/Popup' && hasDrawing(annotation)) found.drawn = true;
          if (kind !== '/Popup' && annotation['/OC'] !== undefined && hasDrawing(annotation)) found.layered.push(entry);
        }
      }
      if (found.rest.length > bounds.perPage) return 'per-page';
      if (found.aside.length > bounds.setAside) return 'set-aside';
    }
    return found;
  };

  let total = 0;
  let asideTotal = 0;
  let nameWork = 0;
  let resourceNames = 0;
  // Each dictionary's number of keys, read once per dictionary: shared by the names below and the drawing-resource copies
  // of step 3b. It holds only key counts; the names of a resources dictionary are kept apart, in `namesIn`, so one
  // dictionary used as a page's resources and as a drawing's never has two meanings under one key (stage 2, security).
  const keyCounts = new Map<Dict, number>();
  const keysOf = (dict: Dict): number => {
    let count = keyCounts.get(dict);
    if (count === undefined) {
      count = Object.keys(dict).length;
      keyCounts.set(dict, count);
    }
    return count;
  };
  // The names in each resources dictionary, counted once per dictionary (keys of every sub-dictionary added up).
  const namesIn = new Map<Dict, number>();
  const formResourcesValue = acroForm ? resolve(acroForm['/DR']) : undefined;
  const formResources = isDict(formResourcesValue) ? formResourcesValue : undefined;
  const namesOf = (resources: Dict | undefined): number => {
    if (!resources) return 0;
    let count = namesIn.get(resources);
    if (count === undefined) {
      count = 0;
      for (const value of Object.values(resources)) {
        const sub = resolve(value);
        if (isDict(sub)) count += keysOf(sub);
      }
      namesIn.set(resources, count);
    }
    return count;
  };
  const planted: string[] = [];
  const pageArrays: { key: string; read: ArrayRead }[] = [];
  for (const page of read.pages) {
    if (Object.hasOwn(page.dict, keptKey)) planted.push(page.id);
    const value = page.dict['/Annots'];
    const key = isRef(value) ? value : `page:${page.id}`;
    let found = reads.get(key);
    if (found === undefined) {
      const entries = resolve(value);
      found = classify(Array.isArray(entries) ? entries : []);
      reads.set(key, found);
    }
    if (typeof found === 'string') return { kind: 'doubt', doubt: found };
    total += found.rest.length;
    asideTotal += found.aside.length;
    if (total > bounds.total) return { kind: 'doubt', doubt: 'total' };
    if (asideTotal > bounds.setAside) return { kind: 'doubt', doubt: 'set-aside' };
    if (found.rest.length > 0) {
      const names = namesOf(page.resources);
      resourceNames += names;
      // qpdf also copies /AcroForm /DR into the drawing of every widget it flattens, drawn by it or not.
      nameWork += found.rest.length * names + found.widgets.length * namesOf(formResources);
      if (resourceNames > bounds.resourceNames) return { kind: 'doubt', doubt: 'resource-names' };
      if (nameWork > bounds.nameWork) return { kind: 'doubt', doubt: 'name-work' };
    }
    pageArrays.push({ key, read: found });
    const listed = arrays.get(key);
    if (listed) listed.pages.push(page.id);
    else arrays.set(key, { ref: isRef(value) ? value : undefined, pages: [page.id], rest: found.rest, aside: found.aside });
  }

  const anyWidget = pageArrays.some(({ read: found }) => found.widgets.length > 0);
  if (acroForm && acroForm['/XFA'] !== undefined && !anyWidget) return { kind: 'doubt', doubt: 'xfa' };
  if (!anyWidget && !pageArrays.some(({ read: found }) => found.drawn)) return { kind: 'nothing' };

  // 1b. The full names qpdf builds whenever it flattens, with or without widgets or field drawing: every node /Fields
  // reaches and every widget on a page, each name's length plus its climb (fix-flatten-full-names, decision 1). A /Kids
  // tree deeper than the walk goes, or a /Parent chain that loops or is too long, cannot be counted: qpdf would walk and
  // name it all, so it counts as past the bound.
  const { reached, cut } = reachedFieldsOf(resolve, acroForm);
  if (cut) return { kind: 'doubt', doubt: 'full-names' };
  // One set of references, so a widget that is also reached, or listed on many pages, is counted once, as qpdf names it
  // once; each direct widget dictionary is given after it, once per page listing, so none is deduplicated away.
  const namedNodes = new Set<string>(reached);
  for (const { read: found } of pageArrays) for (const widget of found.widgets) if (isRef(widget)) namedNodes.add(widget);
  function* named(): Generator<string | Dict> {
    yield* namedNodes;
    for (const { read: found } of pageArrays) for (const widget of found.widgets) if (isDict(widget)) yield widget;
  }
  if (fullNameWork(resolve, named(), bounds.fullNames) > bounds.fullNames) return { kind: 'doubt', doubt: 'full-names' };

  // 2. Whether qpdf draws text and choice fields itself.
  const settings = widgetSettingsReader(resolve, acroForm);
  const textOrChoice = (ft: unknown) => ft === '/Tx' || ft === '/Ch';
  let setNeed = false;
  const asked = acroForm !== undefined && resolve(acroForm['/NeedAppearances']) === true;
  if (!asked) {
    search: for (const { read: found } of pageArrays) {
      for (const widget of found.widgets) {
        const annotation = resolve(widget);
        if (!isDict(annotation) || hasDrawing(annotation)) continue;
        const own = settings(widget);
        if (!own.readable || !textOrChoice(own.ft)) continue;
        // A choice field's /V may be an array whose items are themselves references.
        const values = (Array.isArray(own.v) ? own.v : [own.v]).map(resolve);
        if (values.some((value) => typeof value === 'string' && value !== 'u:' && value !== 'b:')) {
          setNeed = true;
          break search;
        }
      }
    }
  }
  const generating = asked || setNeed;

  // 3. Each widget judged once; its text work counted for every page that lists it (the nodes /Fields reaches are `reached`, from step 1b).
  // `fromDr`: qpdf draws the field with a font found in /AcroForm /DR, which copies the drawing's resources again (step 3b).
  type Judged = { doubt: boolean; work: number; options: number; drawn: boolean; radio?: number; drawing?: string; fromDr?: boolean };
  const judged = new Map<unknown, Judged>();
  // Flate drawings of redrawn fields not yet measured: when their estimate passes the text work, the caller measures them.
  const unmeasured = new Set<string>();
  // Those of them with /DecodeParms: measured whatever the estimate (decision 8 of fix-field-drawing-reads).
  const mustMeasure = new Set<string>();
  // Each radio group's /V, as the first of its widgets judged gives it.
  const groupValues = new Map<string, string>();
  const judge = (widget: unknown): Judged => {
    const annotation = resolve(widget);
    if (!isDict(annotation)) return { doubt: false, work: 0, options: 0, drawn: false };
    const own = settings(widget);
    const ff = own.ff ?? 0;
    const ffValid = typeof ff === 'number' && Number.isInteger(ff) && ff >= 0 && ff <= 0xffffffff;
    // A widget whose /Parent chain loops or is too deep cannot be read as a reader reads it.
    if (!own.readable) return { doubt: true, work: 0, options: 0, drawn: false };
    if (own.ft === '/Btn') {
      if (!ffValid) return { doubt: true, work: 0, options: 0, drawn: false };
      if ((ff as number) & flag.pushButton) return { doubt: false, work: 0, options: 0, drawn: false };
      const ap0 = resolve(annotation['/AP']);
      const states0 = isDict(ap0) ? resolve(ap0['/N']) : undefined;
      let radio = 0;
      if (generating) {
        // qpdf sets each button's /AS from its field's /V, walking the group's kids: a box shown one way could print
        // the other way, and the walk is counted.
        const v = own.v;
        const radioButton = ((ff as number) & flag.radio) !== 0;
        // A radio group is set once per widget, in page order, so the last one wins: every widget must agree on /V.
        const group = annotation['/Parent'];
        if (radioButton && isRef(group) && typeof v === 'string') {
          const agreed = groupValues.get(group);
          if (agreed !== undefined && agreed !== v) return { doubt: true, work: 0, options: 0, drawn: false };
          groupValues.set(group, v);
        }
        if (typeof v === 'string' && v.startsWith('/') && isDict(states0) && !streamDict(ap0 && (ap0 as Dict)['/N'])) {
          // A radio button shows /V when it is one of its states; a check box shows its first state other than /Off for
          // any /V but /Off (qpdf's rule, its states in qpdf's order).
          const firstOn = Object.keys(states0).find((key) => key !== '/Off');
          const chosen = radioButton ? (Object.hasOwn(states0, v) ? v : '/Off') : v === '/Off' || firstOn === undefined ? '/Off' : firstOn;
          const shown = resolve(annotation['/AS']);
          if (chosen !== (typeof shown === 'string' ? shown : '/Off')) return { doubt: true, work: 0, options: 0, drawn: false };
        }
        const parent = resolve(annotation['/Parent']);
        const kids = isDict(parent) ? resolve(parent['/Kids']) : undefined;
        if (Array.isArray(kids)) radio = kids.length;
      }
      const state = annotation['/AS'] !== undefined ? resolve(annotation['/AS']) : own.v;
      if (typeof state !== 'string' || !state.startsWith('/') || state === '/Off') return { doubt: false, work: 0, options: 0, drawn: false, radio };
      const normal = isDict(ap0) ? ap0['/N'] : undefined;
      if (streamDict(normal)) return { doubt: false, work: 0, options: 0, drawn: false, radio };
      return { doubt: !(isDict(states0) && Object.hasOwn(states0, state)), work: 0, options: 0, drawn: false, radio };
    }
    if (!generating) return { doubt: false, work: 0, options: 0, drawn: false };
    if (!textOrChoice(own.ft)) return { doubt: false, work: 0, options: 0, drawn: false };
    const away: Judged = { doubt: true, work: 0, options: 0, drawn: true };
    if (!isRef(widget) || !reached.has(widget) || !ffValid) return away;
    const flags = ff as number;
    if (flags & flag.password || flags & flag.comb || (own.ft === '/Tx' && flags & flag.multiline)) return away;
    if (own.q !== undefined && own.q !== 0) return away;
    if (own.rv !== undefined || own.formatted) return away;
    const da = textOf(own.da, bounds.da);
    const font = da === undefined ? undefined : daFont(da, bounds.da);
    if (da === undefined || font === undefined) return away;
    // Every string qpdf may draw: the value (one string, or several for a choice) and every /Opt entry.
    const strings: string[] = [];
    let optionCount = 0;
    const take = (value: unknown): boolean => {
      if (value === undefined || value === null) return true;
      const text = textOf(value, bounds.string);
      if (text === undefined) return false;
      strings.push(text);
      return true;
    };
    if (Array.isArray(own.v) && own.ft === '/Ch') {
      for (const value of own.v) if (!take(resolve(value))) return away;
    } else if (!take(own.v)) return away;
    if (own.opt !== undefined) {
      if (!Array.isArray(own.opt)) return away;
      for (const option of own.opt) {
        optionCount++;
        if (optionCount > bounds.options) return { ...away, options: optionCount };
        const pair = resolve(option);
        if (Array.isArray(pair)) {
          if (pair.length !== 2 || !take(resolve(pair[0])) || !take(resolve(pair[1]))) return away;
        } else if (!take(pair)) return away;
      }
    }
    // qpdf reads the drawing it replaces, decoded: the most it can unpack to counts as work.
    let drawingWork = 0;
    const apValue = resolve(annotation['/AP']);
    const normal = isDict(apValue) ? apValue['/N'] : undefined;
    const drawing = isRef(normal) ? normal : undefined;
    // The drawing qpdf replaces, whose own font list it reads first for the field's font; none without /AP /N.
    let drawingDict: Dict | undefined;
    if (normal !== undefined) {
      const dict = streamDict(normal);
      if (!dict) return away;
      drawingDict = dict;
      const length = resolve(dict['/Length']);
      const filter = resolve(dict['/Filter']);
      const filters = filter === undefined ? [] : Array.isArray(filter) ? filter.map(resolve) : [filter];
      if (typeof length !== 'number' || !Number.isFinite(length) || length < 0) return away;
      if (filters.length === 0) drawingWork = length;
      else if (filters.length === 1 && filters[0] === '/FlateDecode' && isRef(normal)) {
        // Measured when asked for (`measureDrawings`); until then, the most Flate can unpack to. A drawing with
        // /DecodeParms is always measured: qpdf's predictors make their row buffers from them before reading any data,
        // so the guess does not bound them (fix-field-drawing-reads, design decision 8).
        const size = measured?.get(normal);
        if (size === undefined) {
          unmeasured.add(normal);
          const parms = resolve(dict['/DecodeParms']);
          if (parms !== undefined && parms !== null) mustMeasure.add(normal);
        }
        drawingWork = size ?? length * flateMostRatio;
      } else return away;
    }
    const work = da.length + strings.reduce((sum, text) => sum + text.length, 0) + drawingWork;
    // The font qpdf draws with: the drawing's own font list first, then /AcroForm /DR (fix-flatten-font-lookup, decision 3).
    const found = fontPlace(font, drawingDict, acroForm, resolver);
    if (strings.some((text) => text !== '') && !fontDraws(found?.dict, strings, resolve)) return away;
    return { doubt: false, work, options: optionCount, drawn: true, drawing, fromDr: found?.fromDr === true };
  };

  // Every widget judged once before the sums, so every drawing to measure is known even if the sums stop early.
  for (const { read: found } of pageArrays) for (const widget of found.widgets) if (!judged.has(widget)) judged.set(widget, judge(widget));
  // One drawing redrawn for many widget entries: qpdf replaces it once per entry and fails (stage 2, round 3).
  const drawingUses = new Map<string, number>();
  for (const { read: found } of pageArrays) {
    for (const widget of found.widgets) {
      const drawing = judged.get(widget)?.drawing;
      if (drawing === undefined) continue;
      const uses = (drawingUses.get(drawing) ?? 0) + 1;
      if (uses > bounds.sharedDrawing) return { kind: 'doubt', doubt: 'widget' };
      drawingUses.set(drawing, uses);
    }
  }
  // 3b. What qpdf copies while it draws and flattens (fix-flatten-font-lookup, decision 6). qpdf 12.2's `shallowCopy()`
  // is a deep copy: it copies every direct descendant and stops only at indirect objects (stage 2 round 2, F2). So each
  // copy is charged its full direct size (`weightOf`, from `copyWeigher` in fields.ts: every dictionary and array, every key's bytes and every leaf, a
  // string's, name's or number's bytes in units of 32, a reference 1), walked iteratively, stopped past the bound and
  // remembered by the object it walked (direct objects form a tree, so every walk stays linear). Per flattened widget
  // entry, counted on every page that lists it, and charged per entry, never memoised:
  // - flattening: the drawing's /Resources, when indirect, is copied; then /AcroForm /DR is merged in: a type the
  //   resources lack gets /DR's value copied; a dictionary type both hold has its own value copied when indirect and
  //   gets /DR's entries (direct ones copied); an array type both hold is scanned and appended; each type looked at
  //   counts one more, so the walk over types is bounded by the charge;
  // - drawing a field with a /DR font (`generateTextAppearance`, before flattening): an indirect /Resources is copied
  //   again, and its /Font copied when indirect (made, 1, when missing): `drFontCopies` in fields.ts;
  // - a text or choice field qpdf draws with no /N stream (no /AP, `/AP << >>`, only /D) gets a new drawing whose
  //   resources start `<< /ProcSet [/PDF /Text] >>`, merged as above. A /Resources that is not a dictionary is merged
  //   with nothing (qpdf's `mergeResources` returns).
  // Each entry's first `copyAllowance` units are not counted: the merge of an ordinary drawing qpdf makes with one /DR
  // font is exactly that, part of the per-widget flattening cost `total` already holds. Comments are not charged: qpdf
  // merges /DR only into widgets. Every page's /Resources, when indirect or inherited, is also copied onto it
  // (`getAttribute(…, true)`); the first copy of each object is in proportion to the file, so every later copy of the
  // same object is charged to `pageCopies`.
  const copyAllowance = 5;
  const weightCap = Math.max(bounds.drawingCopies, bounds.pageCopies) + copyAllowance + 1;
  const weightOf = copyWeigher(weightCap, read.longestNumber);
  const dr: Dict = formResources ?? {};
  const drTypes = Object.keys(dr);
  // The resources qpdf starts a drawing it makes from, once it has drawn the field (its /Font made direct).
  const madeResources: Dict = { '/ProcSet': ['/PDF', '/Text'], '/Font': {} };
  const present = (dict: Dict, key: string): unknown => {
    const value = Object.hasOwn(dict, key) ? resolve(dict[key]) : undefined;
    return value === null ? undefined : value;
  };
  const flattenedDrawing = (annotation: Dict): Dict | undefined => {
    const ap = resolve(annotation['/AP']);
    if (!isDict(ap)) return undefined;
    const normal = ap['/N'];
    const own = streamDict(normal);
    if (own) return own;
    const states = resolve(normal);
    const state = resolve(annotation['/AS']);
    return isDict(states) && typeof state === 'string' && Object.hasOwn(states, state) ? streamDict(states[state]) : undefined;
  };
  let copies = 0;
  for (const { read: found } of pageArrays) {
    for (const widget of found.widgets) {
      const annotation = resolve(widget);
      if (!isDict(annotation)) continue;
      const result = judged.get(widget);
      const drawingDict = flattenedDrawing(annotation);
      let raw: unknown;
      let resources: unknown;
      if (drawingDict) {
        raw = drawingDict['/Resources'];
        resources = resolve(raw);
      } else if (result?.drawn === true) {
        // A text or choice field qpdf draws with no /N stream: qpdf makes a new drawing and merges /DR into it.
        resources = madeResources;
      } else continue;
      if (!isDict(resources)) continue;
      const indirect = isRef(raw);
      let charge = indirect ? weightOf(resources) : 0;
      if (result?.fromDr === true) {
        // Drawing the field with a /DR font: an indirect /Resources copied again, its /Font copied or made.
        charge += drFontCopies(resources, indirect, resolve, weightOf);
      }
      for (const type of drTypes) {
        // The type looked at, its name's bytes: qpdf copies the key into every resources that lack it (stage 2, F5).
        charge += copyUnitsOf(type.length);
        const drValue = resolve(dr[type]);
        const mine = present(resources, type);
        if (mine === undefined) charge += weightOf(drValue);
        else if (isDict(mine) && isDict(drValue)) charge += (isRef(resources[type]) ? weightOf(mine) : 0) + weightOf(drValue);
        else if (Array.isArray(mine) && Array.isArray(drValue)) charge += weightOf(mine) + weightOf(drValue);
        if (copies + (charge - copyAllowance) > bounds.drawingCopies) return { kind: 'doubt', doubt: 'drawing-copies' };
      }
      copies += Math.max(0, charge - copyAllowance);
      if (copies > bounds.drawingCopies) return { kind: 'doubt', doubt: 'drawing-copies' };
    }
  }
  // Page copies (`limits.pageCopies`). qpdf's `flattenAnnotations` takes every page's /Resources with
  // `getAttribute("/Resources", true)`, which copies an indirect or inherited value, whatever its kind, onto the page
  // before a value that is not a dictionary is replaced by `<< >>` (stage 2 round 3, code review); and on every page
  // whose flattened annotations make content it runs `mergeResources("<< /XObject << >> >>")`, which copies the
  // resources' /XObject when it is a reference to a dictionary (round 3, both reviewers). The first copy of each object
  // is in proportion to the file; each later copy is charged its weight beyond `pageAllowance` units: copying a page's
  // ordinary shared resources costs qpdf no more than a file holding them on every page (measured, design "As built").
  const pageAllowance = 64;
  const copiedOnce = new Set<unknown>();
  let pageCopies = 0;
  const chargeCopy = (key: unknown, value: unknown): boolean => {
    if (!copiedOnce.has(key)) {
      copiedOnce.add(key);
      return false;
    }
    pageCopies += Math.max(0, weightOf(value) - pageAllowance);
    return pageCopies > bounds.pageCopies;
  };
  // The page's /Resources as qpdf's `getAttribute` finds it: its own, else up /Parent, a null or missing object
  // counting as none; with where it was found and whether it was inherited. qpdf climbs a tree of any depth; this
  // climbs `treeDepthLimit` levels (so the work is at most pages × that), and a page whose climb is cut there, the next
  // node an unseen dictionary, cannot be counted, so it turns the file away (stage 2 round 4, code review).
  const effectiveResources = (pageDict: Dict): { raw: unknown; holder: Dict; inherited: boolean } | 'cut' | undefined => {
    let node: Dict | undefined = pageDict;
    const seen = new Set<Dict>();
    for (let depth = 0; node && !seen.has(node); depth++) {
      if (depth >= treeDepthLimit) return 'cut';
      seen.add(node);
      if (Object.hasOwn(node, '/Resources')) {
        const raw = node['/Resources'];
        const value = resolve(raw);
        if (value !== null && value !== undefined) return { raw, holder: node, inherited: node !== pageDict };
      }
      const parent = resolve(node['/Parent']);
      node = isDict(parent) ? parent : undefined;
    }
    return undefined;
  };
  for (let at = 0; at < read.pages.length; at++) {
    const found = effectiveResources(read.pages[at]!.dict);
    if (found === 'cut') return { kind: 'doubt', doubt: 'page-copies' };
    if (!found) continue;
    const value = resolve(found.raw);
    if ((found.inherited || isRef(found.raw)) && chargeCopy(isRef(found.raw) ? found.raw : found.holder, value)) return { kind: 'doubt', doubt: 'page-copies' };
    const arrayRead = pageArrays[at]?.read;
    const makesContent = arrayRead !== undefined && (arrayRead.drawn || arrayRead.widgets.length > 0);
    const xobjects = isDict(value) ? value['/XObject'] : undefined;
    if (makesContent && isRef(xobjects) && isDict(resolve(xobjects)) && chargeCopy(xobjects, resolve(xobjects))) return { kind: 'doubt', doubt: 'page-copies' };
  }
  const measureOrDoubt = (doubt: Doubt): FlattenPlan => (doubt === 'text-work' && unmeasured.size > 0 ? { kind: 'measure', ids: [...unmeasured] } : { kind: 'doubt', doubt });
  const arraySums = new Map<ArrayRead, { work: number; options: number; drawn: number; radio: number } | Doubt>();
  let work = 0;
  let radioWork = 0;
  let optionTotal = 0;
  let drawnWidgets = 0;
  for (const { read: found } of pageArrays) {
    let sums = arraySums.get(found);
    if (sums === undefined) {
      const counted = { work: 0, options: 0, drawn: 0, radio: 0 };
      let doubt: Doubt | undefined;
      for (const widget of found.widgets) {
        let result = judged.get(widget);
        if (result === undefined) {
          result = judge(widget);
          judged.set(widget, result);
        }
        if (result.doubt) {
          doubt = result.options > bounds.options ? 'options' : 'widget';
          break;
        }
        counted.work += result.work;
        counted.options += result.options;
        counted.radio += result.radio ?? 0;
        if (result.drawn) counted.drawn++;
        if (counted.radio > bounds.radioWork) {
          doubt = 'radio-work';
          break;
        }
        if (counted.work > bounds.textWork) {
          doubt = 'text-work';
          break;
        }
        if (counted.options > bounds.options) {
          doubt = 'options';
          break;
        }
      }
      sums = doubt ?? counted;
      arraySums.set(found, sums);
    }
    if (typeof sums === 'string') return measureOrDoubt(sums);
    work += sums.work;
    optionTotal += sums.options;
    drawnWidgets += sums.drawn;
    radioWork += sums.radio;
    if (radioWork > bounds.radioWork) return { kind: 'doubt', doubt: 'radio-work' };
    if (work > bounds.textWork) return measureOrDoubt('text-work');
    if (optionTotal > bounds.options) return { kind: 'doubt', doubt: 'options' };
  }

  // 4. A wrapper for each annotation in a layer, once each (decision 5).
  const wrappers: Wrapper[] = [];
  const wrapped = new Set<string>();
  for (const { read: found } of pageArrays) {
    for (const entry of found.layered) {
      if (!isRef(entry)) return { kind: 'doubt', doubt: 'layer' };
      if (wrapped.has(entry)) continue;
      wrapped.add(entry);
      const annotation = resolve(entry) as Dict;
      // A widget qpdf draws again would lose its wrapper, and so its layer.
      if (generating && annotation['/Subtype'] === '/Widget') return { kind: 'doubt', doubt: 'layer' };
      const ap = resolve(annotation['/AP']) as Dict;
      let state: string | undefined;
      let original: unknown = ap['/N'];
      if (!streamDict(original)) {
        const states = resolve(original);
        const as = resolve(annotation['/AS']);
        if (!isDict(states)) return { kind: 'doubt', doubt: 'layer' };
        if (typeof as !== 'string' || !Object.hasOwn(states, as)) continue; // nothing of it is drawn
        state = as;
        original = states[as];
      }
      const dict = streamDict(original);
      if (!dict || !isRef(original)) return { kind: 'doubt', doubt: 'layer' };
      const bbox = numbers(resolve(dict['/BBox']), 4);
      const matrix = dict['/Matrix'] === undefined ? [1, 0, 0, 1, 0, 0] : numbers(resolve(dict['/Matrix']), 6);
      if (!bbox || !matrix) return { kind: 'doubt', doubt: 'layer' };
      let oc: unknown = annotation['/OC'];
      if (dict['/OC'] !== undefined && JSON.stringify(dict['/OC']) !== JSON.stringify(oc)) {
        const ocg = (value: unknown) => isRef(value) && isDict(resolve(value)) && (resolve(value) as Dict)['/Type'] === '/OCG';
        if (!ocg(oc) || !ocg(dict['/OC'])) return { kind: 'doubt', doubt: 'layer' };
        oc = { '/Type': '/OCMD', '/OCGs': [oc, dict['/OC']], '/P': '/AllOn' };
      }
      const box = placedBox(bbox, matrix);
      if (!box.every(Number.isFinite) || !(box[2]! > box[0]!) || !(box[3]! > box[1]!)) return { kind: 'doubt', doubt: 'layer' };
      wrappers.push({ annotation: entry, state, original, bbox: box, oc });
    }
  }

  // A drawing with /DecodeParms not yet measured: the caller measures every unmeasured drawing before qpdf reads any.
  if (mustMeasure.size > 0) return { kind: 'measure', ids: [...unmeasured] };
  return { kind: 'flatten', arrays, planted, setNeed, wrappers, drawnWidgets, flattened: total, textWork: work };
}

/**
 * The plan for the plain copy as read, measuring redrawn fields' Flate drawings when their estimate passes the text
 * work (`plan` asks with `measure`). Every file starts one qpdf here, measuring or not, turned away or not, so the count
 * does not follow the file (owner question 10).
 * Used by the job and by the read alike.
 */
export async function judgeFile(tools: EngineTools, plain: Uint8Array, read: PagesRead, bounds: Limits = limits): Promise<FlattenPlan> {
  const first = plan(read, bounds);
  const sizes = await measureDrawings(tools, plain, first.kind === 'measure' ? first.ids : [], bounds.textWork, resolverFor(read), read.longestNumber);
  if (first.kind !== 'measure') return first;
  if (sizes === 'over') return { kind: 'doubt', doubt: 'text-work' };
  const second = plan(read, bounds, sizes);
  return second.kind === 'measure' ? { kind: 'doubt', doubt: 'text-work' } : second;
}

// ---------------------------------------------------------------------------
// The updates (decisions 4 to 6).

const wrapperData = btoa('q /Fx Do Q');

/** The first update's entries (decisions 4 and 5): set-aside annotations under the private key, wrappers, /NeedAppearances. */
function firstUpdate(read: PagesRead, chosen: Extract<FlattenPlan, { kind: 'flatten' }>, write: (id: string, entry: unknown) => void): void {
  const { resolve } = resolverFor(read);
  const pageDicts = new Map(read.pages.map((page) => [page.id, page.dict]));
  const changedPages = new Map<string, Dict>();
  const pageCopy = (id: string) => {
    let copy = changedPages.get(id);
    if (!copy) {
      copy = { ...pageDicts.get(id)! };
      changedPages.set(id, copy);
    }
    return copy;
  };
  for (const id of chosen.planted) delete pageCopy(id)[keptKey];
  let next = read.max + 1;
  for (const array of chosen.arrays.values()) {
    if (array.aside.length === 0) continue;
    if (array.ref) {
      // A shared array: rewritten once, and one set-aside array shared by its pages.
      write(array.ref, { value: array.rest });
      const asideId = `${next++} 0 R`;
      write(asideId, { value: array.aside });
      for (const id of array.pages) pageCopy(id)[keptKey] = asideId;
    } else {
      const copy = pageCopy(array.pages[0]!);
      copy['/Annots'] = array.rest;
      copy[keptKey] = array.aside;
    }
  }
  for (const [id, dict] of changedPages) write(id, { value: dict });
  for (const wrapper of chosen.wrappers) {
    const id = `${next++} 0 R`;
    write(id, {
      stream: {
        dict: { '/Type': '/XObject', '/Subtype': '/Form', '/BBox': wrapper.bbox, '/Resources': { '/XObject': { '/Fx': wrapper.original } }, '/OC': wrapper.oc },
        data: wrapperData,
      },
    });
    const annotation = { ...(resolve(wrapper.annotation) as Dict) };
    const ap = { ...(resolve(annotation['/AP']) as Dict) };
    ap['/N'] = wrapper.state === undefined ? id : { ...(resolve(ap['/N']) as Dict), [wrapper.state]: id };
    annotation['/AP'] = ap;
    write(wrapper.annotation, { value: annotation });
  }
  if (chosen.setNeed) {
    const catalogRef = read.trailer?.['/Root'];
    const catalog = resolve(catalogRef);
    if (!isRef(catalogRef) || !isDict(catalog)) throw new Error('The file could not be read.');
    const formValue = catalog['/AcroForm'];
    if (isRef(formValue)) write(formValue, { value: { ...(resolve(formValue) as Dict), '/NeedAppearances': true } });
    else write(catalogRef, { value: { ...catalog, '/AcroForm': { ...(formValue as Dict), '/NeedAppearances': true } } });
  }
}

/** The depth the tag clean-up follows; past it the pointers are left, as the objects they point to are already null. */
export const tagDepthLimit = 64;

/**
 * The clean-up update's entries (decision 6), from the read of the flattened file: set-aside annotations back, stray
 * widgets and popups out, /AcroForm, /Perms and /DSS out of the catalog, removed objects null, tag pointers out.
 */
function cleanUp(read: PagesRead, write: (id: string, entry: unknown) => void): void {
  const { resolve } = resolverFor(read);
  const objects = read.objects!;
  const catalogRef = read.trailer?.['/Root'];
  const catalog = resolve(catalogRef);
  if (!isRef(catalogRef) || !isDict(catalog)) throw new Error('The flattened file could not be read.');
  let next = read.max + 1;

  // 1. Each page's new annotation list, worked out once for each distinct pair of lists; kept annotations collected.
  const kept = new Set<string>();
  const lists = new Map<string, { list: unknown[]; uses: string[] }>();
  const pageLists = new Map<string, string>();
  const subtypeOf = (entry: unknown) => {
    const annotation = isRef(entry) ? resolve(entry) : entry;
    return isDict(annotation) ? annotation['/Subtype'] : undefined;
  };
  for (const page of read.pages) {
    const annotsValue = page.dict['/Annots'];
    const keptValue = page.dict[keptKey];
    if (annotsValue === undefined && keptValue === undefined) continue;
    const key = `${isRef(annotsValue) ? annotsValue : `page:${page.id}`}|${isRef(keptValue) ? keptValue : `page:${page.id}`}`;
    let found = lists.get(key);
    if (!found) {
      const annots = resolve(annotsValue);
      const aside = resolve(keptValue);
      const joined = [...(Array.isArray(annots) ? annots : []), ...(Array.isArray(aside) ? aside : [])].filter((entry) => subtypeOf(entry) !== '/Widget');
      const parents = new Set(joined.filter((entry) => isRef(entry) && subtypeOf(entry) !== '/Popup') as string[]);
      const list = joined.filter((entry) => {
        if (subtypeOf(entry) !== '/Popup') return true;
        const popup = (isRef(entry) ? resolve(entry) : entry) as Dict;
        return isRef(popup['/Parent']) && parents.has(popup['/Parent']);
      });
      found = { list, uses: [] };
      lists.set(key, found);
      for (const entry of list) if (isRef(entry)) kept.add(entry);
    }
    found.uses.push(page.id);
    pageLists.set(page.id, key);
  }
  const listRefs = new Map<string, string>();
  for (const [key, found] of lists) {
    if (found.uses.length > 1 && found.list.length > 0) {
      const id = `${next++} 0 R`;
      write(id, { value: found.list });
      listRefs.set(key, id);
    }
  }
  // The newest value of each object written here, so a later step edits it rather than the value read.
  const written = new Map<string, unknown>();
  for (const page of read.pages) {
    const key = pageLists.get(page.id);
    if (key === undefined) continue;
    const found = lists.get(key)!;
    const copy: Dict = { ...page.dict };
    delete copy[keptKey];
    if (found.list.length === 0) delete copy['/Annots'];
    else copy['/Annots'] = listRefs.get(key) ?? found.list;
    written.set(page.id, copy);
  }

  // 2. Every field, widget, signature and removed annotation object becomes null, in one pass.
  const nulled = new Set<string>();
  for (const [id, entry] of objects) {
    if (!('value' in entry) || kept.has(id) || id === catalogRef) continue;
    const value = entry.value;
    if (!isDict(value)) continue;
    const subtype = value['/Subtype'];
    const annotation = value['/Type'] === '/Annot' || (typeof subtype === 'string' && annotationKinds.has(subtype) && Object.hasOwn(value, '/Rect'));
    // A field node with no type of its own (a parent field: its name /T as a text string, with /Kids, /Parent or a
    // tooltip /TU) goes too; a structure element has /S, name and number tree nodes have no /T, and a thread's bead,
    // whose /Type is optional, holds /T as a reference to its thread, which is not a field's name.
    const named = typeof value['/T'] === 'string' && !isRef(value['/T']);
    const fieldShaped = Object.hasOwn(value, '/Kids') || Object.hasOwn(value, '/Parent') || Object.hasOwn(value, '/TU');
    const fieldNode = value['/Type'] === undefined && value['/S'] === undefined && named && fieldShaped;
    if (Object.hasOwn(value, '/FT') || subtype === '/Widget' || value['/Type'] === '/Sig' || Object.hasOwn(value, '/ByteRange') || annotation || fieldNode) {
      nulled.add(id);
      write(id, { value: null });
    }
  }

  // 2b. Actions that name fields (hide, submit, reset, import) lose the names: with no form left they act on nothing,
  // and a field's name is a string that nulling objects does not reach. One walk over every kept value, each nested
  // value once (qpdf's JSON is a tree inside each object).
  for (const [id, entry] of objects) {
    if (!('value' in entry) || nulled.has(id)) continue;
    const value = written.get(id) ?? entry.value;
    if (typeof value !== 'object' || value === null) continue;
    const stack: unknown[] = [value];
    let changed = false;
    // Find first; copy only an object that holds such an action.
    while (stack.length > 0) {
      const item = stack.pop();
      if (Array.isArray(item)) {
        for (const each of item) stack.push(each);
      } else if (isDict(item)) {
        if (typeof item['/S'] === 'string' && fieldActions.has(item['/S']) && (Object.hasOwn(item, '/T') || Object.hasOwn(item, '/Fields'))) {
          changed = true;
          break;
        }
        for (const nested of Object.values(item)) if (typeof nested === 'object' && nested !== null) stack.push(nested);
      }
    }
    if (!changed) continue;
    const copy = structuredClone(value);
    const edit: unknown[] = [copy];
    while (edit.length > 0) {
      const item = edit.pop();
      if (Array.isArray(item)) {
        for (const each of item) edit.push(each);
      } else if (isDict(item)) {
        if (typeof item['/S'] === 'string' && fieldActions.has(item['/S'])) {
          delete item['/T'];
          delete item['/Fields'];
        }
        for (const nested of Object.values(item)) if (typeof nested === 'object' && nested !== null) edit.push(nested);
      }
    }
    written.set(id, copy);
  }

  // 3. The catalog without the form or the signature's data.
  const catalogCopy: Dict = { ...((written.get(catalogRef) as Dict | undefined) ?? catalog) };
  delete catalogCopy['/AcroForm'];
  delete catalogCopy['/Perms'];
  delete catalogCopy['/DSS'];

  // 4. The tags: each pointer to a nulled object taken out; a tag left with no kids loses what described them.
  const rootValue = catalog['/StructTreeRoot'];
  // A pointer (/OBJR) stays only when it points at a kept annotation or a stream (a form a tag may name); any other
  // target was removed here or is missing.
  const pointsAtRemoved = (kid: unknown): boolean => {
    const objr = isRef(kid) ? resolve(kid) : kid;
    if (!isDict(objr) || !(objr['/Type'] === '/OBJR' || Object.hasOwn(objr, '/Obj'))) return false;
    const target = objr['/Obj'];
    if (!isRef(target)) return true;
    const entry = objects.get(target);
    if (!entry || nulled.has(target)) return true;
    return !('stream' in entry) && !kept.has(target);
  };
  const visited = new Set<string>();
  const owners: { ref: string | undefined; value: Dict; depth: number }[] = [];
  if (isRef(rootValue)) {
    const root = resolve(rootValue);
    if (isDict(root)) owners.push({ ref: rootValue, value: root, depth: 0 });
    visited.add(rootValue);
  } else if (isDict(rootValue)) owners.push({ ref: undefined, value: rootValue, depth: 0 });
  let rootChanged: Dict | undefined;
  while (owners.length > 0) {
    const owner = owners.pop()!;
    // Each object of the tree is copied once, its direct elements walked inside the copy, and written only if changed.
    const copy = structuredClone(owner.ref !== undefined && written.has(owner.ref) ? (written.get(owner.ref) as Dict) : owner.value);
    let changed = false;
    const inside: { element: Dict; depth: number }[] = [{ element: copy, depth: owner.depth }];
    while (inside.length > 0) {
      const { element, depth } = inside.pop()!;
      const kids = element['/K'];
      const list = Array.isArray(kids) ? kids : kids === undefined ? [] : [kids];
      const remaining = list.filter((kid) => !pointsAtRemoved(kid));
      if (remaining.length !== list.length) {
        // A tag that pointed at something removed loses the words that may describe it, even when it keeps other kids.
        changed = true;
        delete element['/Alt'];
        delete element['/ActualText'];
        delete element['/E'];
        if (remaining.length === 0) delete element['/K'];
        else element['/K'] = Array.isArray(kids) ? remaining : remaining[0];
      }
      if (depth + 1 > tagDepthLimit) continue;
      for (const kid of remaining) {
        if (isRef(kid)) {
          if (visited.has(kid)) continue;
          const value = resolve(kid);
          if (isDict(value) && (Object.hasOwn(value, '/S') || Object.hasOwn(value, '/K'))) {
            visited.add(kid);
            owners.push({ ref: kid, value, depth: depth + 1 });
          }
        } else if (isDict(kid) && (Object.hasOwn(kid, '/S') || Object.hasOwn(kid, '/K'))) inside.push({ element: kid, depth: depth + 1 });
      }
    }
    if (!changed) continue;
    if (owner.ref !== undefined) written.set(owner.ref, copy);
    else rootChanged = copy;
  }
  if (rootChanged) catalogCopy['/StructTreeRoot'] = rootChanged;
  written.set(catalogRef, catalogCopy);
  // Each changed object once.
  for (const [id, value] of written) write(id, { value });
}

// ---------------------------------------------------------------------------
// The engine.

/** The size budget of each write (decision 9). */
export function budgetFor(plainBytes: number, chosen: Extract<FlattenPlan, { kind: 'flatten' }>): number {
  return oneFileLimit(plainBytes) + 2048 * chosen.drawnWidgets + 1024 * chosen.flattened + 512 * chosen.wrappers.length;
}

/** The qpdf options of the flattening call (decision 2). Fixed; never text from the file. */
export const flattenFlags = ['--flatten-annotations=print', '--generate-appearances'] as const;

/** The engine, with the bounds and size budget given; tests pass small ones. */
export function makeRun(bounds: Limits = limits, budget: typeof budgetFor = budgetFor): Engine<Options> {
  return async (files, options, onProgress, tools) => {
    const file = files[0];
    if (!file || files.length !== 1) throw new Error('Flatten PDF takes one file.');
    onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
    // The plain copy is handed over in an object and read only through it, so it can be let go once qpdf holds it.
    const source: PlainSource = { plain: (await plainCopy(tools, file, passwordFrom(options))).plain };
    const plainBytes = source.plain!.length;
    // The first read is held in an object so it can be let go before the second read.
    const held: { read?: PagesRead } = { read: await readPages(tools, source.plain!, { objects: true, numbers: true }) };
    const chosen = await judgeFile(tools, source.plain!, held.read!, bounds);
    if (chosen.kind === 'doubt' || chosen.kind === 'measure') throw new Error(refusedSentence);
    if (chosen.kind === 'nothing') return [];
    const limit = budget(plainBytes, chosen);
    // One packing allowance for the job, from the visitor's file (bound-qpdf-packing).
    const allowance = new PackAllowance(file.length);

    // 2. The first update and the flattening, in one call, with no object streams and no check (the last write checks).
    // Each qpdf lives only inside its step, so its memory is let go before the next step makes another.
    const flattened: PlainSource = {
      plain: await flattenStep(tools, source, held, chosen, limit, allowance, (percent) => onProgress({ stage: 'writing', percent: Math.min(percent * 0.45, 45) })),
    };

    // 3. Read again, clean up, write and check. The read is part of writing on the bar (45 to 50), so the line never goes back to reading.
    onProgress({ stage: 'writing', percent: 45 });
    const output = await cleanUpStep(
      tools,
      flattened,
      limit,
      allowance,
      () => onProgress({ stage: 'writing', percent: 50 }),
      (percent) => onProgress({ stage: 'writing', percent: Math.min(50 + percent * 0.4, 90) }),
    );
    onProgress({ stage: 'writing', percent: 100 });
    return [output];
  };
}

/** Step 2: the first update and qpdf's flattening, on a qpdf made and let go here; the plain copy and the first read are let go once used. */
async function flattenStep(
  tools: EngineTools,
  source: PlainSource,
  held: { read?: PagesRead },
  chosen: Extract<FlattenPlan, { kind: 'flatten' }>,
  limit: number,
  allowance: PackAllowance,
  onWriting: (percent: number) => void,
): Promise<Uint8Array> {
  const flattener = await freshQpdf(tools, source.plain!);
  delete source.plain;
  const first = pageUpdateWriter(flattener, held.read!.max, limit);
  firstUpdate(held.read!, chosen, first.entry);
  first.close();
  delete held.read;
  // qpdf draws new field drawings of unfiltered text here and packs them: charged at four times the field-text work the plan counted, plus 64 B a flattened entry (`pageUpdateCharge`).
  return writePageUpdate(flattener, limit, allowance, onWriting, { flags: flattenFlags, objectStreams: 'disable', intermediate: true, fieldText: { work: chosen.textWork, entries: chosen.flattened } });
}

/** Step 3: the flattened file read again, cleaned up, written with object streams and checked, on qpdfs made and let go here. */
async function cleanUpStep(
  tools: EngineTools,
  flattened: PlainSource,
  limit: number,
  allowance: PackAllowance,
  onRead: () => void,
  onWriting: (percent: number) => void,
): Promise<Uint8Array> {
  const again = await readPages(tools, flattened.plain!, { objects: true });
  onRead();
  const writer = await freshQpdf(tools, flattened.plain!);
  delete flattened.plain;
  const second = pageUpdateWriter(writer, again.max, limit);
  cleanUp(again, second.entry);
  second.close();
  return writePageUpdate(writer, limit, allowance, onWriting);
}

export const run: Engine<Options> = makeRun();

/** Reads the file, and judges it with the job's own plan, so a file the job would turn away is turned away now. */
export function makeInspect(bounds: Limits = limits): Inspector {
  return async (file, password, tools: EngineTools): Promise<InspectOutcome> => {
    const { outcome, allowance } = await readPdf(file, password, tools);
    if (outcome.kind !== 'ready') return outcome;
    let plainCopied: Uint8Array;
    try {
      plainCopied = (await plainCopy(tools, file, password, allowance)).plain;
    } catch (error) {
      // Past the reading's opening allowance (bound-object-streams): too many parts to check, as the reading says.
      if (error instanceof OutputLimit) return { kind: 'unsupported', reason: 'too-many-parts' };
      // Running out of memory is said as that, not as a damaged file (as Remove a password and Sign PDF do).
      if (outOfMemory(error)) throw error;
      return { kind: 'damaged' };
    }
    try {
      const chosen = await judgeFile(tools, plainCopied, await readPages(tools, plainCopied, { objects: true, numbers: true }), bounds);
      return chosen.kind === 'doubt' || chosen.kind === 'measure' ? { kind: 'unsupported' } : outcome;
    } catch (error) {
      if (outOfMemory(error)) throw error;
      // Dictionaries over the shared caps, or pages that cannot be read: nothing this tool can judge.
      return { kind: 'unsupported' };
    }
  };
}

export const inspect: Inspector = makeInspect();
