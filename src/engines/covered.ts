// What lies under a box on a page that is replaced (Redact PDF; add-picture-tools, design decision 6).
//
// One drawing, picture or form can be stored once and shown on several pages: the two halves of a scanned spread, a
// letterhead, a stamp. When a box covers part of it on one page, a page without a box that also holds it would carry
// what was covered into the new file, sometimes outside the part of that page anyone sees. So every stream that a box
// touches is listed here, with what it holds and its exact copies, and a kept page that reaches one becomes a picture
// too (`planKept`). A shared logo no box touches is not listed, so pages that only share that stay text.
//
// Where a picture or form sits is worked out from the page's own drawing instructions. Clips are ignored, which only
// ever lists more; whatever cannot be read with certainty lists everything the page has.
//
// Fonts are not listed: a font kept for another page stays whole, as the page says.

import { decodeContent, editContent, kindBit, nameValue, type Editor, type Spend } from './content';
import { isForm, maxNameWork, maxPageAnnotations, refusedTypes, resolverFor, type AllNames, type Objects, type RawReader } from './kept-pages';
import type { PagePlace, PageRead } from './pages';
import { isDict, isRef, rawBatches, type Dict } from './qpdf-json';
import type { Fflate } from './zlib';

/** Left, bottom, right and top, in the page's own units. */
export type Rect = readonly [number, number, number, number];
type Matrix = readonly [number, number, number, number, number, number];

/** The deepest a page's saved states are followed; deeper is in doubt. */
const maxStates = 10_000;
/** Room round a box, in the page's own units, so an edge that only just touches counts. */
const margin = 1;
const idsPerBatch = 20_000;
/** Values looked at while following what boxes touch. An ordinary file needs thousands; past this, every stream counts as covered. */
export const maxCoverSteps = 2_000_000;
class TooManySteps extends Error {}

/** A box, given in hundredths of a point from the top left of the page as shown, in the page's own units. Exported for the unit test. */
export function boxOnPage(place: { left: number; top: number; width: number; height: number }, page: PagePlace): Rect {
  const [x0, y0, x1, y1] = page.box;
  const [left, right] = [place.left / 100 / page.unit, (place.left + place.width) / 100 / page.unit];
  const [top, bottom] = [place.top / 100 / page.unit, (place.top + place.height) / 100 / page.unit];
  if (page.turn === 90) return [x0 + top, y0 + left, x0 + bottom, y0 + right];
  if (page.turn === 180) return [x1 - right, y0 + top, x1 - left, y0 + bottom];
  if (page.turn === 270) return [x1 - bottom, y1 - right, x1 - top, y1 - left];
  return [x0 + left, y1 - bottom, x0 + right, y1 - top];
}

const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
];

/** Whether a rectangle, placed by a matrix, touches any box. Anything that is not a number counts as touching. */
function touches(rect: readonly number[], matrix: Matrix, boxes: readonly Rect[]): boolean {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const x of [rect[0]!, rect[2]!])
    for (const y of [rect[1]!, rect[3]!]) {
      xs.push(matrix[0] * x + matrix[2] * y + matrix[4]);
      ys.push(matrix[1] * x + matrix[3] * y + matrix[5]);
    }
  if (![...xs, ...ys].every(Number.isFinite)) return true;
  const [left, right, bottom, top] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return boxes.some((box) => left <= box[2] + margin && right >= box[0] - margin && bottom <= box[3] + margin && top >= box[1] - margin);
}

/** Operators that put something of the stream's own on the page: letters, lines, fills, an inline picture. */
const showing = new Set(['Tj', 'TJ', "'", '"', 'S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'sh', 'BI', 'ID', 'EI']);
const read = new Set([...showing, 'q', 'Q', 'cm', 'Do', 'gs', 'scn', 'SCN', 'BDC', 'DP']);

/**
 * Every stream a box touches, by id: of each page in `boxed` (its boxes in its own units), the content streams that
 * show something themselves, and the pictures, forms, patterns and annotation drawings under a box, with what those
 * hold and every exact copy stored apart. A file made to take too long to follow has every stream listed, so each page
 * that holds one becomes a picture.
 */
export async function coveredStreams(...given: Parameters<typeof follow>): Promise<Set<string>> {
  try {
    return await follow(...given);
  } catch (error) {
    if (!(error instanceof TooManySteps)) throw error;
    return new Set([...given[2]].flatMap(([id, entry]) => ('stream' in entry ? [id] : [])));
  }
}

async function follow(
  pages: readonly PageRead[],
  boxed: ReadonlyMap<number, readonly Rect[]>,
  objects: Objects,
  readRaw: RawReader,
  Inflate: Fflate['Inflate'],
  names: AllNames,
  work: number = maxNameWork,
): Promise<Set<string>> {
  const resolve = resolverFor(objects);
  const covered = new Set<string>();
  const pageIds = new Set(pages.map((page) => page.id));
  const seen = new Set<string>();
  let steps = 0;
  const step = (count: number) => {
    steps += count;
    if (steps > maxCoverSteps) throw new TooManySteps();
  };

  /** Forms with no resources of their own, by the resources they were read with. */
  const lent = new Map<string, Set<unknown>>();
  /**
   * Adds what these values are or hold: pictures, forms and patterns, through any dictionaries between. A form counts
   * only what its own drawing names, in its resources or, when it has none, in its page's (`holder`). True when a form
   * that draws with its page's resources cannot be read with certainty.
   */
  const cover = (values: unknown[], holder?: Dict): boolean => {
    let doubt = false;
    const waiting = values.map((value) => ({ value, holder }));
    while (waiting.length > 0) {
      const { value, holder } = waiting.pop()!;
      step(1);
      if (Array.isArray(value)) {
        step(value.length);
        for (const each of value) waiting.push({ value: each, holder });
      } else if (isDict(value)) {
        const entries = Object.entries(value);
        step(entries.length);
        for (const [key, each] of entries) if (key !== '/Font' && key !== '/Parent' && (isRef(each) || typeof each === 'object')) waiting.push({ value: each, holder });
      } else if (isRef(value)) {
        if (pageIds.has(value)) continue;
        const dict = resolve.stream(value);
        const draws = dict !== undefined && (isForm(dict) || dict['/PatternType'] === 1);
        const own = draws ? resolve.value(dict['/Resources']) : undefined;
        if (draws && !isDict(own)) {
          // Read again for each page that lends its resources.
          const held = lent.get(value) ?? new Set();
          if (held.has(holder)) continue;
          lent.set(value, held.add(holder));
        } else if (seen.has(value)) continue;
        seen.add(value);
        const held = dict ?? resolve.value(value);
        if (isDict(held) && refusedTypes.has(held['/Type'] as string)) continue;
        if (draws || dict?.['/Subtype'] === '/Image') covered.add(value);
        if (!draws) {
          waiting.push({ value: held, holder });
          continue;
        }
        const resources = isDict(own) ? own : holder;
        waiting.push({ value: { ...dict, '/Resources': null }, holder: resources });
        const used = names.streams.get(value);
        if (used)
          for (const [category, set] of used.by) {
            step(1 + set.size);
            const listed = category === '/Font' ? undefined : resolve.value(resources?.[category]);
            if (!isDict(listed)) continue;
            for (const name of set) {
              if (!Object.hasOwn(listed, name)) continue;
              // Whatever a drawn stream says it is.
              if (category === '/XObject' && resolve.stream(listed[name])) covered.add(listed[name] as string);
              waiting.push({ value: listed[name], holder: resources });
            }
          }
        else if (isDict(own)) waiting.push({ value: own, holder: own });
        else doubt = true;
      }
    }
    return doubt;
  };
  /** Everything a page can draw with: when its drawing cannot be read with certainty. */
  const coverPage = (page: PageRead) => {
    for (const id of page.contents) covered.add(id);
    cover([page.resources], page.resources);
    const list = resolve.value(page.dict['/Annots']);
    if (Array.isArray(list)) for (const each of list) cover([(resolve.value(each) as Dict | undefined)?.['/AP']], page.resources);
  };

  let used = 0;
  class Spent extends Error {}
  const spend: Spend = (bytes) => {
    used += bytes;
    if (used > work) throw new Spent();
  };

  /** One boxed page's drawing, its streams joined as a reader joins them. False when it is in doubt. */
  const readPage = (page: PageRead, raw: ReadonlyMap<string, Uint8Array>, boxes: readonly Rect[]): boolean => {
    const pieces: Uint8Array[] = [];
    let size = 0;
    for (const id of page.contents) {
      const [bytes, dict] = [raw.get(id), resolve.stream(id)];
      if (!bytes || !dict) return false;
      const decoded = decodeContent(bytes, dict, resolve.value, Inflate, spend);
      if (decoded.kind !== 'decoded') return false;
      pieces.push(decoded.data);
      size += decoded.data.length + 1;
    }
    spend(size);
    const data = new Uint8Array(size).fill(0x0a);
    const starts: number[] = [];
    let end = 0;
    for (const piece of pieces) {
      starts.push(end);
      data.set(piece, end);
      end += piece.length + 1;
    }
    /** Every stream these places in the joined data came from, first to last, shows something of its own. */
    let current = 0;
    const shows = (at: number, to = at) => {
      while (current + 1 < starts.length && starts[current + 1]! <= at) current++;
      while (current > 0 && starts[current]! > at) current--;
      covered.add(page.contents[current]!);
      while (current + 1 < starts.length && starts[current + 1]! <= to) covered.add(page.contents[++current]!);
    };

    const sub = (category: string): Dict => {
      const dict = resolve.value(page.resources?.[category]);
      return isDict(dict) ? dict : {};
    };
    const [xobjects, states, patterns] = [sub('/XObject'), sub('/ExtGState'), sub('/Pattern')];
    const numbers = (value: unknown, count: number): number[] | undefined => {
      const list = resolve.value(value);
      const direct = Array.isArray(list) && list.length === count ? list.map(resolve.value) : [];
      return direct.length === count && direct.every((n) => typeof n === 'number' && Number.isFinite(n)) ? (direct as number[]) : undefined;
    };
    let doubt = false;
    /** The page's names already followed: a page can say one of them a million times. */
    const followed = new Set<string>();
    let ctm: Matrix = [1, 0, 0, 1, 0, 0];
    const saved: Matrix[] = [];
    const editor: Editor = {
      operators: read,
      edit(operator, run, bytes) {
        const last = run.last[run.last.length - 1];
        if (operator === 'q') {
          if (saved.length >= maxStates) return 'doubt';
          saved.push(ctm);
          return null;
        }
        if (operator === 'Q') {
          ctm = saved.pop() ?? ctm;
          return null;
        }
        if (operator === 'cm') {
          // The run keeps its last four operands: the numbers are read from its first byte instead.
          if (run.count !== 6 || run.kinds !== kindBit.number || !last) return 'doubt';
          const found = new TextDecoder('latin1').decode(bytes.subarray(run.start, Math.min(last.end, run.start + 1024))).replace(/%[^\r\n]*/g, ' ').trim().split(/[\0\t\n\f\r ]+/).map(Number);
          if (found.length !== 6 || !found.every(Number.isFinite)) return 'doubt';
          ctm = times(found as unknown as Matrix, ctm);
          return null;
        }
        if (operator === 'Do' || operator === 'gs' || operator === 'scn' || operator === 'SCN') {
          if (last?.kind !== 'name') return operator === 'Do' || operator === 'gs' ? 'doubt' : null;
          const name = nameValue(bytes, last);
          if (name === undefined) return 'doubt';
          const from = operator === 'Do' ? xobjects : operator === 'gs' ? states : patterns;
          if (!Object.hasOwn(from, name)) return null;
          const target = from[name];
          if (operator === 'Do') {
            const dict = resolve.stream(target);
            // Whatever it says it is: a reader may still draw it.
            const known = dict && (isForm(dict) || dict['/Subtype'] === '/Image');
            if (dict && isForm(dict)) {
              const matrix = Object.hasOwn(dict, '/Matrix') ? numbers(dict['/Matrix'], 6) : [1, 0, 0, 1, 0, 0];
              const box = numbers(dict['/BBox'], 4);
              if (matrix && box && !touches(box, times(matrix as unknown as Matrix, ctm), boxes)) return null;
            } else if (known && !touches([0, 0, 1, 1], ctm, boxes)) return null;
            if (dict && !known) covered.add(target as string);
          }
          const key = `${operator === 'Do' ? 'x' : operator === 'gs' ? 'g' : 'p'}${name}`;
          if (followed.has(key)) return null;
          followed.add(key);
          if (cover([target], page.resources)) doubt = true;
          return null;
        }
        // Marked content can hold words of its own, as an alternate text; one that only numbers a tag shows nothing.
        if (operator === 'BDC' || operator === 'DP') {
          if (last?.kind !== 'dictionary') return null;
          const words = new TextDecoder('latin1').decode(bytes.subarray(last.start, last.end)).replaceAll('<<', '');
          if (words.includes('(') || words.includes('<')) shows(last.start, last.end - 1);
          return null;
        }
        shows(run.start, last ? last.end - 1 : run.start);
        return null;
      },
    };
    // An inline picture is a stream's own too, however its bytes are read.
    pieces.forEach((piece, index) => {
      for (let at = 0; at + 1 < piece.length; at++)
        if (piece[at] === 0x42 && piece[at + 1] === 0x49 && (at === 0 || piece[at - 1]! <= 0x20) && (piece[at + 2] ?? 0x20) <= 0x2f) {
          covered.add(page.contents[index]!);
          break;
        }
    });
    if (editContent(data, editor, 'alone', spend).kind !== 'unchanged') return false;

    const list = resolve.value(page.dict['/Annots']);
    if (Array.isArray(list)) {
      if (list.length > maxPageAnnotations) return false;
      for (const each of list) {
        const annotation = resolve.value(each);
        if (!isDict(annotation)) continue;
        const rect = numbers(annotation['/Rect'], 4);
        if ((!rect || touches(rect, [1, 0, 0, 1, 0, 0], boxes)) && cover([annotation['/AP']], page.resources)) doubt = true;
      }
    }
    return !doubt;
  };

  const lengthOf = (id: string) => {
    const length = resolve.value(resolve.stream(id)?.['/Length']);
    return typeof length === 'number' && Number.isFinite(length) && length >= 0 ? length : undefined;
  };
  // One page's streams at a time: at most a hundred pages have a box.
  const list = [...boxed];
  let at = 0;
  for await (const raw of readRaw(list.map(([index]) => [...new Set(pages[index]?.contents ?? [])]))) {
    const [index, boxes] = list[at++]!;
    const page = pages[index];
    if (!page) continue;
    let sure = false;
    try {
      sure = readPage(page, raw, boxes);
    } catch (error) {
      if (!(error instanceof Spent)) throw error;
    }
    if (!sure) coverPage(page);
  }

  // Exact copies: a program that cuts a spread in two often stores the whole of it twice.
  const kindOf = (id: string) => {
    const dict = resolve.stream(id)!;
    return `${lengthOf(id)} ${dict['/Subtype'] === '/Image' ? `${String(resolve.value(dict['/Width']))} ${String(resolve.value(dict['/Height']))}` : ''}`;
  };
  const kinds = new Map<string, { known: string[]; others: string[] }>();
  for (const id of covered) {
    const kind = resolve.stream(id) && kindOf(id);
    if (!kind) continue;
    const held = kinds.get(kind);
    if (held) held.known.push(id);
    else kinds.set(kind, { known: [id], others: [] });
  }
  if (kinds.size > 0) for (const [id, entry] of objects) if ('stream' in entry && !covered.has(id)) kinds.get(kindOf(id))?.others.push(id);
  const compared: string[] = [];
  let bytes = 0;
  for (const { known, others } of kinds.values()) {
    if (others.length === 0) continue;
    const ids = [...known, ...others];
    bytes += (lengthOf(ids[0]!) ?? Infinity) * ids.length;
    // Too much to compare: counted as copies.
    if (bytes > work) {
      for (const id of others) covered.add(id);
      cover([...others]);
    } else compared.push(...ids);
  }
  const marks = new Map<string, string>();
  for await (const raw of readRaw(rawBatches(compared.map((id) => ({ id, length: lengthOf(id) })), undefined, idsPerBatch)))
    for (const [id, data] of raw) {
      // Equal data always gives an equal mark; an unequal pair that happens to match only makes one more picture.
      let mark = 0x811c9dc5;
      for (const byte of data) mark = Math.imul(mark ^ byte, 0x01000193);
      marks.set(id, `${data.length} ${mark >>> 0}`);
    }
  const known = new Set(compared.filter((id) => covered.has(id)).map((id) => marks.get(id)));
  for (const id of compared)
    if (!covered.has(id) && known.has(marks.get(id))) {
      covered.add(id);
      cover([id]);
    }
  return covered;
}
