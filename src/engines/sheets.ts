// The step that puts several pages of a PDF on one sheet, for Pages per sheet
// and Booklet: the pages stay text and drawings, never pictures of themselves.
//
// Each page becomes a drawing the sheet places (a form XObject): its own
// content, with its own resources, clipped to where the page was shown. A page
// with one content stream keeps that stream's data as it is; only its
// dictionary gains the form's entries. A page with several has them decoded,
// joined and packed again, within the content reader's caps and one work
// budget for the job, as a form holds one stream.
//
// What a reader draws over a page, its notes, stamps and form fields, is drawn
// into the sheet from each one's own stored drawing, as it would print: those
// marked to print and not hidden. Nothing of them is left to press or edit,
// and one with no stored drawing is not drawn.
//
// The new file has a new page tree of the sheets only and a catalog made anew
// from a short list of entries that still hold: details, layers, colour
// profiles, language and attached files. Bookmarks, links, the form, tags,
// page labels and scripts are left out. No object of an old page is reachable,
// so none is written, but what a page's own drawing holds outside its crop
// box stays in it, hidden by the clip.
//
// Every place and count a file controls is bounded: decoded bytes by `spend`,
// a page's drawing by the reader's 64 MiB, notes by `annotationLimit`, and the
// update by the shared size limit, each counted before it is kept. Errors are
// fixed sentences; nothing of the file goes into one.

import { decodeContent, maxContentBytes, PageTooLarge, type Spend } from './content';
import { freshQpdf } from './plain';
import { OutputLimit } from './qpdf';
import { isDict, isRef, rawBatches, readRawStreams, type Dict } from './qpdf-json';
import type { PackAllowance } from './pack';
import { pageUpdateWriter, readPages, sizeLimit, writePageUpdate, type PagePlace, type PageRead } from './pages';
import type { EngineTools } from './types';
import { inflateReadable, isZlib, zlibDeflate, type Fflate } from './zlib';

export type Paper = 'a4' | 'letter';

/** Each paper upright, in points. */
const papers: Readonly<Record<Paper, readonly [number, number]>> = { a4: [595.276, 841.89], letter: [612, 792] };

/** A box on a sheet, in points from its bottom left. */
export type Cell = { x: number; y: number; width: number; height: number };

/** A sheet: its size, the boxes pages go in, and which page goes in each box (0 for none). */
export type Plan = { width: number; height: number; cells: readonly Cell[]; sheets: readonly (readonly number[])[] };

/** The most notes and fields listed over every page, each time a page lists one. */
export const annotationLimit = 1_000_000;
/** The most streams one batch of raw data asks for. */
const batchIds = 2000;

/** The job's work budget, in bytes unpacked and packed: as Grayscale PDF's. */
export function contentBudget(plainBytes: number): number {
  return Math.min(2 * 1024 ** 3, 512 * 1024 ** 2 + 200 * plainBytes);
}

/** The limits a job keeps to; tests pass small ones. */
export type SheetLimits = { sizeLimit: typeof sizeLimit; contentBudget: typeof contentBudget; pageBytes: number; annotations: number };
export const sheetLimits: SheetLimits = { sizeLimit, contentBudget, pageBytes: maxContentBytes, annotations: annotationLimit };

// ---------------------------------------------------------------------------
// The plans.

/** The columns and rows for a sheet held upright; one held sideways has them the other way round. */
const upright: Readonly<Record<number, readonly [number, number]>> = { 2: [1, 2], 4: [2, 2], 6: [2, 3], 9: [3, 3] };

/** The space at the sheet's edges and between its pages, in points: about 3.5 mm, so pages do not run together. */
export const gap = 10;

/** A page's size as shown. */
type Shown = { width: number; height: number };

const gridCells = (width: number, height: number, columns: number, rows: number): Cell[] => {
  const w = (width - gap * (columns + 1)) / columns;
  const h = (height - gap * (rows + 1)) / rows;
  const cells: Cell[] = [];
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) cells.push({ x: gap + column * (w + gap), y: height - (row + 1) * (h + gap), width: w, height: h });
  return cells;
};

/** How much a page is scaled to fit a box, keeping its shape. */
const fit = (page: Shown, cell: Cell) => Math.min(cell.width / page.width, cell.height / page.height);

/**
 * Pages in reading order, `count` a sheet, left to right and top to bottom. Every sheet is held the same way: upright or
 * sideways, whichever the pages cover more of (upright when equal).
 */
export function gridPlan(pages: readonly Shown[], count: number, paper: Paper): Plan {
  const grid = upright[count];
  if (!grid) throw new Error('The number of pages on a sheet is not valid.');
  const [short, long] = papers[paper];
  const covered = (cells: readonly Cell[]) => pages.reduce((sum, page) => sum + fit(page, cells[0]!) ** 2 * page.width * page.height, 0);
  const tall = gridCells(short, long, grid[0], grid[1]);
  const wide = gridCells(long, short, grid[1], grid[0]);
  // A hair more is not worth turning the paper for: only the rounding of equal sums.
  const sideways = covered(wide) > covered(tall) * (1 + 1e-9);
  const sheets: number[][] = [];
  for (let page = 1; page <= pages.length; page += count) sheets.push(Array.from({ length: count }, (_, index) => (page + index <= pages.length ? page + index : 0)));
  return sideways ? { width: long, height: short, cells: wide, sheets } : { width: short, height: long, cells: tall, sheets };
}

/**
 * A booklet's sides, for sheets printed on both sides, stacked and folded once: with N the pages made up to a multiple of
 * 4, sheet s from 0 has N-2s and 2s+1 on its front and 2s+2 and N-2s-1 on its back, left then right.
 */
export function bookletPlan(pages: number, paper: Paper): Plan {
  const [short, long] = papers[paper];
  const all = Math.ceil(pages / 4) * 4;
  const real = (page: number) => (page <= pages ? page : 0);
  const sheets: number[][] = [];
  for (let sheet = 0; sheet < all / 4; sheet++) sheets.push([real(all - 2 * sheet), real(2 * sheet + 1)], [real(2 * sheet + 2), real(all - 2 * sheet - 1)]);
  const half = long / 2;
  return { width: long, height: short, cells: [{ x: 0, y: 0, width: half, height: short }, { x: half, y: 0, width: half, height: short }], sheets };
}

// ---------------------------------------------------------------------------
// Numbers and places.

/** The largest number written into a drawing; only a crafted file has a larger one. */
const largestNumber = 1e12;

/** A number as drawing text: at most 10 significant digits, never an exponent. */
export function numberText(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) > largestNumber) throw new Error('A page could not be placed on its sheet.');
  if (value === 0) return '0';
  const decimals = Math.min(20, Math.max(0, 9 - Math.floor(Math.log10(Math.abs(value)))));
  const text = value.toFixed(decimals);
  const short = text.includes('.') ? text.replace(/\.?0+$/, '') : text;
  return short === '-0' ? '0' : short;
}
const numbers = (...values: number[]) => values.map(numberText).join(' ');

/**
 * The drawing instructions that put a page, as it is shown, in the middle of a box: the box's scale and place, then the
 * page's turn and user unit, then its corner moved to 0, so a page far from 0 loses nothing to rounding.
 */
export function placeText({ turn, box, unit, width, height }: PagePlace, cell: Cell): string {
  const [x0, y0, x1, y1] = box;
  const [w, h] = [x1 - x0, y1 - y0];
  const k = fit({ width, height }, cell);
  const turned =
    turn === 90 ? [0, -unit, unit, 0, 0, unit * w] : turn === 180 ? [-unit, 0, 0, -unit, unit * w, unit * h] : turn === 270 ? [0, unit, -unit, 0, unit * h, 0] : [unit, 0, 0, unit, 0, 0];
  return [
    `${numbers(k, 0, 0, k, cell.x + (cell.width - k * width) / 2, cell.y + (cell.height - k * height) / 2)} cm`,
    `${numbers(...turned)} cm`,
    `${numbers(1, 0, 0, 1, -x0, -y0)} cm`,
    `${numbers(x0, y0, w, h)} re W n`,
  ].join('\n');
}

/** Six numbers, or undefined. */
const matrixOf = (value: unknown): number[] | undefined => (Array.isArray(value) && value.length === 6 && value.every((each) => typeof each === 'number' && Number.isFinite(each)) ? (value as number[]) : undefined);
const boxOf = (value: unknown): [number, number, number, number] | undefined => {
  if (!Array.isArray(value) || value.length !== 4 || !value.every((each) => typeof each === 'number' && Number.isFinite(each))) return undefined;
  const [a, b, c, d] = value as [number, number, number, number];
  return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];
};

/**
 * The matrix a reader draws a note's stored drawing with (ISO 32000-1, 12.5.5): the drawing's box, moved by the drawing's
 * own matrix, is fitted to the note's rectangle. Undefined when either has no area.
 */
export function noteMatrix(rect: readonly number[], box: readonly number[], matrix: readonly number[]): number[] | undefined {
  const [a, b, c, d, e, f] = matrix as [number, number, number, number, number, number];
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [x, y] of [[box[0]!, box[1]!], [box[2]!, box[1]!], [box[0]!, box[3]!], [box[2]!, box[3]!]] as const) {
    xs.push(a * x + c * y + e);
    ys.push(b * x + d * y + f);
  }
  const [left, bottom, right, top] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const [width, height] = [rect[2]! - rect[0]!, rect[3]! - rect[1]!];
  if (!(right - left > 0 && top - bottom > 0 && width > 0 && height > 0)) return undefined;
  const [sx, sy] = [width / (right - left), height / (top - bottom)];
  const made = [sx, 0, 0, sy, rect[0]! - sx * left, rect[1]! - sy * bottom];
  return made.every((each) => Number.isFinite(each) && Math.abs(each) <= largestNumber) ? made : undefined;
}

// ---------------------------------------------------------------------------
// Writing.

/** Bytes as base64, in chunks, with what a worker and Node both have. */
function base64(bytes: Uint8Array): string {
  let text = '';
  for (let start = 0; start < bytes.length; start += 0x8000) text += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  return btoa(text);
}

/** The flags of a note or field (ISO 32000-1, table 165). */
const hiddenFlag = 2;
const printFlag = 4;

/**
 * Kinds never drawn: a link and a note's window have no look of their own on paper, and a redaction mark not yet applied
 * would look like a redaction while the text it covers stayed in the file.
 */
const leftOut: ReadonlySet<unknown> = new Set(['/Popup', '/Link', '/Redact']);

/** The catalog's entries that still hold for the sheets; every other one is left out. */
const keptEntries = ['/Version', '/Extensions', '/Metadata', '/Lang', '/OCProperties', '/OutputIntents', '/AF'];

/** One page's drawing: its form's id, and its data when it was joined from several streams or copied. */
type Drawing = { id: string; page: number; streams: readonly string[]; dict: Dict; reuse: boolean };

async function needFflate(tools: EngineTools): Promise<Fflate> {
  if (!tools.fflate) throw new Error('This engine needs fflate.');
  return (await tools.fflate()) as Fflate;
}

/**
 * The plain copy's pages placed on sheets as `planFor` says, as one new file. `onPage` is told each page as it is worked
 * through, `onWriting` qpdf's progress.
 */
export async function writeSheets(
  tools: EngineTools,
  plain: Uint8Array,
  planFor: (pages: readonly PagePlace[]) => Plan,
  allowance: PackAllowance,
  onPage: (done: number, total: number) => void,
  onWriting: (percent: number) => void,
  limits: SheetLimits = sheetLimits,
): Promise<Uint8Array> {
  const fflate = await needFflate(tools);
  const read = await readPages(tools, plain, { objects: true });
  const objects = read.objects!;
  const limit = limits.sizeLimit(plain.byteLength, read.pages.length);
  const budget = limits.contentBudget(plain.byteLength);
  let spent = 0;
  const spend: Spend = (bytes) => {
    spent += bytes;
    if (spent > budget) throw new OutputLimit();
  };
  const plan = planFor(read.pages.map((page) => page.place));

  const valueOf = (id: string): unknown => {
    const entry = objects.get(id);
    return entry && 'value' in entry ? entry.value : undefined;
  };
  const resolve = (value: unknown): unknown => (isRef(value) ? valueOf(value) : value);
  const streamDict = (id: unknown): Dict | undefined => {
    const entry = isRef(id) ? objects.get(id) : undefined;
    return entry && 'stream' in entry ? entry.stream.dict : undefined;
  };

  // New objects, each counted before it is kept: `made` holds their text and data together within the size limit.
  let nextId = read.max + 1;
  const newId = () => `${nextId++} 0 R`;
  let made = 0;
  const count = (bytes: number) => {
    made += bytes;
    if (made > limit) throw new OutputLimit();
  };
  const created: [string, unknown][] = [];
  const create = (entry: unknown, id = newId()): string => {
    count(JSON.stringify(entry).length + id.length);
    created.push([id, entry]);
    return id;
  };

  // A page's resources: the object holding them, or, for ones written inside a page or a node of the page tree, one new
  // object for all the pages that share them.
  const holderOf = new Map<Dict, string>();
  for (const [id, entry] of objects) if ('value' in entry && isDict(entry.value)) holderOf.set(entry.value, id);
  const resourcesOf = (page: PageRead): string | undefined => {
    if (!page.resources) return undefined;
    let id = holderOf.get(page.resources);
    if (id === undefined) {
      id = create({ value: page.resources });
      holderOf.set(page.resources, id);
    }
    return id;
  };

  // One form for each different drawing: pages with the same streams, resources and box share it. A lone stream becomes
  // the form itself when no other drawing has taken it and it is not already a drawing or picture of its own; otherwise
  // its data goes into a new one.
  const drawings = new Map<string, Drawing>();
  const taken = new Set<string>();
  const formOf = (page: PageRead, number: number): string | undefined => {
    if (page.contents.length === 0) return undefined;
    // A list of streams many pages share is read again for each of them, so its names count each time.
    count(page.contents.length * 10);
    const resources = resourcesOf(page);
    const group = page.dict['/Group'];
    const grouped = isDict(resolve(group)) ? group : undefined;
    const key = JSON.stringify([page.contents, resources, page.place.box, grouped]);
    const known = drawings.get(key);
    if (known) return known.id;
    const [lone, ...others] = page.contents;
    const own = streamDict(lone);
    const reuse = others.length === 0 && own !== undefined && !taken.has(lone!) && own['/Subtype'] === undefined && own['/Type'] === undefined;
    if (reuse) taken.add(lone!);
    const form: Dict = { '/Type': '/XObject', '/Subtype': '/Form', '/BBox': page.place.box, '/Resources': resources ?? {}, ...(grouped === undefined ? {} : { '/Group': grouped }) };
    const drawing: Drawing = { id: reuse ? lone! : newId(), page: number, streams: page.contents, dict: reuse ? { ...own, ...form } : form, reuse };
    drawings.set(key, drawing);
    if (reuse) create({ stream: { dict: drawing.dict } }, drawing.id);
    return drawing.id;
  };

  // Notes and fields drawn as they print, each from its own stored drawing. A drawing kept without a /Subtype is given one.
  let listed = 0;
  const noted = new Set<string>();
  const notesOf = (page: PageRead): { id: string; matrix: number[]; layer: string | undefined }[] => {
    const notes: { id: string; matrix: number[]; layer: string | undefined }[] = [];
    const list = resolve(page.dict['/Annots']);
    if (!Array.isArray(list)) return notes;
    listed += list.length;
    if (listed > limits.annotations) throw new OutputLimit();
    for (const item of list) {
      const note = resolve(item);
      if (!isDict(note) || leftOut.has(note['/Subtype'])) continue;
      const flags = resolve(note['/F']);
      if (typeof flags !== 'number' || (flags & hiddenFlag) !== 0 || (flags & printFlag) === 0) continue;
      const rect = boxOf(resolve(note['/Rect']));
      const stored = resolve(note['/AP']);
      if (!rect || !isDict(stored)) continue;
      let id = stored['/N'];
      if (streamDict(id) === undefined) {
        // Several drawings, one for each state: the one its state names, as a ticked box has.
        const states = resolve(id);
        const state = resolve(note['/AS']);
        id = isDict(states) && typeof state === 'string' && Object.hasOwn(states, state) ? states[state] : undefined;
      }
      const dict = streamDict(id);
      if (!isRef(id) || !dict || (dict['/Subtype'] !== undefined && dict['/Subtype'] !== '/Form')) continue;
      const box = boxOf(resolve(dict['/BBox']));
      const matrix = box ? noteMatrix(rect, box, matrixOf(resolve(dict['/Matrix'])) ?? [1, 0, 0, 1, 0, 0]) : undefined;
      if (!matrix) continue;
      if (dict['/Subtype'] === undefined && !noted.has(id)) {
        // Page content used as a note's drawing too would change under the page: only a crafted file does that.
        if (taken.has(id)) continue;
        noted.add(id);
        taken.add(id);
        create({ stream: { dict: { ...dict, '/Type': '/XObject', '/Subtype': '/Form' } } }, id);
      }
      notes.push({ id, matrix, layer: isRef(note['/OC']) && isDict(resolve(note['/OC'])) ? note['/OC'] : undefined });
    }
    return notes;
  };

  // The sheets: each a page whose only drawing places its pages' forms and their notes.
  const pagesId = newId();
  const kids: string[] = [];
  const encoder = new TextEncoder();
  for (const sheet of plan.sheets) {
    const xobjects: Dict = {};
    const layers: Dict = {};
    const lines: string[] = [];
    let names = 0;
    sheet.forEach((number, index) => {
      const page = number === 0 ? undefined : read.pages[number - 1];
      if (!page) return;
      const form = formOf(page, number);
      const notes = notesOf(page);
      if (form === undefined && notes.length === 0) return;
      lines.push('q', placeText(page.place, plan.cells[index]!));
      if (form !== undefined) {
        const name = `P${++names}`;
        xobjects[`/${name}`] = form;
        lines.push(`q /${name} Do Q`);
      }
      for (const { id, matrix, layer } of notes) {
        const name = `P${++names}`;
        xobjects[`/${name}`] = id;
        const draw = `q ${numbers(...matrix)} cm /${name} Do Q`;
        if (layer) layers[`/L${names}`] = layer;
        lines.push(layer ? `/OC /L${names} BDC ${draw} EMC` : draw);
        count(draw.length + name.length + id.length);
      }
      lines.push('Q');
    });
    const content = zlibDeflate(encoder.encode(`${lines.join('\n')}\n`), fflate);
    const contentId = create({ stream: { dict: { '/Filter': '/FlateDecode' }, data: base64(content) } });
    kids.push(
      create({
        value: {
          '/Type': '/Page',
          '/Parent': pagesId,
          '/MediaBox': [0, 0, plan.width, plan.height],
          '/Contents': contentId,
          '/Resources': { '/XObject': xobjects, ...(Object.keys(layers).length > 0 ? { '/Properties': layers } : {}) },
        },
      }),
    );
  }
  create({ value: { '/Type': '/Pages', '/Count': kids.length, '/Kids': kids } }, pagesId);

  // The catalog, made anew.
  const catalogId = read.trailer?.['/Root'];
  const old = resolve(catalogId);
  if (!isRef(catalogId) || !isDict(old)) throw new Error('The file has no catalog.');
  const catalog: Dict = { '/Type': '/Catalog', '/Pages': pagesId };
  for (const key of keptEntries) if (Object.hasOwn(old, key)) catalog[key] = old[key];
  const attached = resolve(old['/Names']);
  if (isDict(attached) && Object.hasOwn(attached, '/EmbeddedFiles')) catalog['/Names'] = { '/EmbeddedFiles': attached['/EmbeddedFiles'] };
  create({ value: catalog }, catalogId);

  // The drawings joined from several streams, or copied, in page order. A batch's streams are held only until the last
  // drawing that needs them.
  const joined = [...drawings.values()].filter((drawing) => !drawing.reuse);
  const uses = new Map<string, number>();
  for (const { streams } of joined) for (const id of streams) uses.set(id, (uses.get(id) ?? 0) + 1);
  const total = read.pages.length;
  let shown = 0;
  const reached = (page: number) => {
    while (shown < page) onPage(++shown, total);
  };
  const data = new Map<string, Uint8Array>();
  const held = new Map<string, Uint8Array>();
  let next = 0;
  const lengthOf = (id: string) => {
    const length = resolve(streamDict(id)?.['/Length']);
    return typeof length === 'number' ? length : undefined;
  };
  const joinReady = (last: boolean) => {
    while (next < joined.length && (last || joined[next]!.streams.every((id) => held.has(id)))) {
      const drawing = joined[next++]!;
      const parts: Uint8Array[] = [];
      let size = 0;
      for (const id of drawing.streams) {
        // A stream qpdf did not give is drawn by no reader either.
        const raw = held.get(id);
        const part = raw ? decoded(raw, streamDict(id)!, drawing.page) : new Uint8Array(0);
        size += part.length + 1;
        if (size > limits.pageBytes) throw new PageTooLarge(drawing.page);
        parts.push(part);
        const left = uses.get(id)! - 1;
        uses.set(id, left);
        if (left === 0) held.delete(id);
      }
      const whole = new Uint8Array(size);
      let at = 0;
      for (const part of parts) {
        whole.set(part, at);
        at += part.length;
        // The standard's space between a page's streams.
        whole[at++] = 0x0a;
      }
      spend(whole.length);
      const packed = zlibDeflate(whole, fflate, allowance.deflateGrant(whole.length));
      count(packed.length);
      data.set(drawing.id, packed);
      reached(drawing.page);
    }
  };
  const decoded = (raw: Uint8Array, dict: Dict, page: number): Uint8Array => {
    const answer = decodeContent(raw, dict, resolve, fflate.Inflate, spend);
    if (answer.kind === 'decoded') return answer.data;
    if (answer.kind === 'too-large') throw new PageTooLarge(page);
    // A lone damaged Flate stream: what unpacks is what a reader draws.
    if (dict['/Filter'] === '/FlateDecode' && dict['/DecodeParms'] === undefined && isZlib(raw)) {
      const some = inflateReadable(raw.subarray(2), fflate.Inflate, limits.pageBytes, spend);
      if (some.kind === 'too-large') throw new PageTooLarge(page);
      return some.data;
    }
    if (dict['/Filter'] === undefined) return raw;
    throw new Error("A page's drawing could not be read.");
  };
  const wanted = [...uses.keys()].map((id) => ({ id, length: lengthOf(id) }));
  for await (const batch of readRawStreams(() => freshQpdf(tools, plain), [], rawBatches(wanted, undefined, batchIds))) {
    for (const [id, raw] of batch) held.set(id, raw);
    joinReady(false);
  }
  joinReady(true);
  reached(total);

  const qpdf = await freshQpdf(tools, plain);
  const writer = pageUpdateWriter(qpdf, nextId - 1, limit);
  for (const [id, entry] of created) writer.entry(id, entry);
  qpdf.mkdir('/upd');
  let file = 0;
  for (const { id, dict } of joined) {
    const datafile = `/upd/${file++}`;
    qpdf.write(datafile, data.get(id)!);
    data.delete(id);
    writer.entry(id, { stream: { dict: { ...dict, '/Filter': '/FlateDecode' }, datafile } });
  }
  writer.close();
  return writePageUpdate(qpdf, limit, allowance, onWriting);
}
