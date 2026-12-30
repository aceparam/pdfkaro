// Insert blank pages: puts a blank page after each page the visitor marked, and
// one before page 1 when asked, in one PDF.
//
// Every page of the file is kept as it is and in its order. Each blank page is
// the size of the page before it, turned the same way (the one before page 1
// follows page 1). The blank pages come from a small PDF this engine writes
// itself, holding one page for each different size, and qpdf puts the two
// together, so the file's bookmarks, links, form, attached files, details and
// tags are left as they were (bookmarks point to pages, so they follow them). The new file has no password and no restrictions, as every
// page tool's (the owner's decision of 13 Nov 2026).

import { acceptedValue } from '../../widget/option-values';
import { inspectPdf } from '../inspect';
import { PackAllowance } from '../pack';
import { pdfNumber, readPages, type PagePlace } from '../pages';
import { chosenPages, freshQpdf, passwordFrom, plainCopy, writePages } from '../plain';
import { finished } from '../qpdf';
import { callWithArgumentFile } from '../qpdf-json';
import type { Engine, EngineModule, Inspector } from '../types';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf'] };

type Options = { passwords?: unknown; after?: unknown; first?: unknown };

/** One blank page's own entries: the size a page is shown at before its turn, its turn and its user unit. */
function blankKeys(place: PagePlace): string {
  const [x0, y0, x1, y1] = place.box;
  return `/MediaBox [0 0 ${pdfNumber(x1 - x0)} ${pdfNumber(y1 - y0)}] /Rotate ${place.turn}${place.unit === 1 ? '' : ` /UserUnit ${pdfNumber(place.unit)}`}`;
}

/** A small PDF of empty pages, one for each of `keys`, in order. Every byte is this engine's own. */
export function blankPdf(keys: readonly string[]): Uint8Array {
  const bodies = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${keys.length} /Kids [${keys.map((_, index) => `${index + 3} 0 R`).join(' ')}] >>`,
    ...keys.map((each) => `<< /Type /Page /Parent 2 0 R /Resources << >> ${each} >>`),
  ];
  const parts = ['%PDF-1.7\n'];
  let size = parts[0]!.length;
  let table = `xref\n0 ${bodies.length + 1}\n0000000000 65535 f \n`;
  bodies.forEach((body, index) => {
    table += `${String(size).padStart(10, '0')} 00000 n \n`;
    const text = `${index + 1} 0 obj\n${body}\nendobj\n`;
    parts.push(text);
    size += text.length;
  });
  parts.push(table, `trailer\n<< /Size ${bodies.length + 1} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF\n`);
  return new TextEncoder().encode(parts.join(''));
}

/** The pages to put a blank page after: none, or as every list of chosen pages is checked. */
function blanksAfter(pages: number, after: unknown): number[] {
  if (Array.isArray(after) && after.length === 0) return [];
  return chosenPages(pages, after);
}

/**
 * The new file's pages, named by their numbers in the joined file: the file's own 1 to `pages`, then the blank pages in
 * the order they are met, the one before page 1 first.
 */
export function withBlanks(pages: number, after: readonly number[], first: boolean): number[] {
  const order: number[] = [];
  let blank = pages;
  if (first) order.push(++blank);
  let next = 0;
  for (let page = 1; page <= pages; page++) {
    order.push(page);
    if (after[next] !== page) continue;
    order.push(++blank);
    next += 1;
  }
  return order;
}

/**
 * The file with its blank pages at the end, and the order that puts them in their places. A step of its own, so the
 * plain copy and the qpdf that joined it are let go before the last write starts another (release-tools: 1.5 GB to
 * 1.3 GB on a 110 MB file).
 */
async function joinBlanks(
  file: Uint8Array,
  options: Options,
  first: boolean,
  allowance: PackAllowance,
  onProgress: Parameters<Engine>[2],
  tools: Parameters<Engine>[3],
): Promise<{ joined: Uint8Array; order: number[] }> {
  const { plain, pages } = await plainCopy(tools, file, passwordFrom(options));
  const after = blanksAfter(pages, options.after);
  if (after.length === 0 && !first) throw new Error('No blank pages were asked for.');
  const read = await readPages(tools, plain);
  if (read.pages.length !== pages) throw new Error('The pages could not be read.');
  onProgress({ stage: 'reading', unit: 'file', done: 1, total: 1 });

  // One page in the blank file for each different size, turn and user unit.
  const numbers = new Map<string, number>();
  const blankOf = (page: number): number => {
    const keys = blankKeys(read.pages[page - 1]!.place);
    let number = numbers.get(keys);
    if (number === undefined) {
      number = numbers.size + 1;
      numbers.set(keys, number);
    }
    return number;
  };
  const wanted = [...(first ? [1] : []), ...after].map(blankOf);
  const blanks = blankPdf([...numbers.keys()]);

  // Joined, the blank pages last, then put in order: naming each blank page between runs of the file's own pages would
  // have qpdf hold a list of the whole file for every one.
  onProgress({ stage: 'writing', percent: 0 });
  const qpdf = await freshQpdf(tools, plain);
  qpdf.write('/blank.pdf', blanks);
  // Every stream in a plain copy is already packed, so what this write packs is at most the blank file.
  const written = callWithArgumentFile(qpdf, ['/in.pdf', '--remove-unreferenced-resources=no', '--pages', '.', '1-z', '/blank.pdf', wanted.join(','), '--', '/joined.pdf'], {
    pack: allowance.grant(blanks.length),
  });
  if (!finished(written.code)) throw new Error(`qpdf could not add the blank pages (exit ${written.code}).`);
  onProgress({ stage: 'writing', percent: 50 });
  return { joined: qpdf.read('/joined.pdf'), order: withBlanks(pages, after, first) };
}

export const run: Engine<Options> = async (files, options, onProgress, tools) => {
  const file = files[0];
  if (!file || files.length !== 1) throw new Error('Insert blank pages takes one file.');
  const before = acceptedValue('add-blank-pages', 'first', options.first);
  if (before === undefined) throw new Error('The blank page before page 1 is not valid.');
  const first = before === 'yes';
  onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
  const allowance = new PackAllowance(file.length);
  const { joined, order } = await joinBlanks(file, options, first, allowance, onProgress, tools);
  // Every page is kept, so no resource is dropped and qpdf parses no drawing (bound-final-check).
  const output = await writePages(tools, joined, order, 'no', allowance);
  onProgress({ stage: 'writing', percent: 100 });
  return [output];
};

export const inspect: Inspector = inspectPdf;
