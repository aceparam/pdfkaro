// Interleave two scans: takes one page from each of two PDFs in turn, for a
// stack scanned one side at a time: the fronts in the first file, the backs in
// the second.
//
// A scanner fed the turned-over stack gives the backs last page first, so by
// default the second file is read from its last page to its first; the visitor
// can say it is already in order. When one file has more pages, its remaining
// pages follow at the end, in the order they were being read.
//
// The two are joined as Merge PDF joins them, then put in order as Reorder
// pages does, so the new file keeps what Merge PDF keeps: the first file's
// bookmarks, attached files and details, no password and no restrictions (the
// owner's decisions of 11 Nov 2026). Files are written under made-up paths; a
// file's name is never a path.

import { acceptedValue } from '../../widget/option-values';
import { countJob, inspectPdf } from '../inspect';
import { PackAllowance } from '../pack';
import { freshQpdf, plainCopy, writePages } from '../plain';
import { finished } from '../qpdf';
import type { Engine, EngineModule, Inspector } from '../types';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf'] };

type Options = { passwords?: unknown; second?: unknown };

/** The pages of the joined file (every front, then every back as it is read) in turn; the rest of the longer part at the end. */
export function takingTurns(fronts: number, backs: number): number[] {
  const order: number[] = [];
  for (let page = 1; page <= Math.max(fronts, backs); page++) {
    if (page <= fronts) order.push(page);
    if (page <= backs) order.push(fronts + page);
  }
  return order;
}

/**
 * The two files joined, every front and then every back, and the order that puts them in turn. A step of its own, so the
 * plain copies and the qpdf that joined them are let go before the last write starts another (release-tools: 1.5 GB to
 * at most 1.3 GB on a 110 MB file, 2.2 GB to 1.5 GB on two).
 */
async function joinBoth(
  files: readonly Uint8Array[],
  passwords: readonly (string | undefined)[],
  second: string,
  allowance: PackAllowance,
  onProgress: Parameters<Engine>[2],
  tools: Parameters<Engine>[3],
): Promise<{ joined: Uint8Array; order: number[] }> {
  // Both files' opening counts before qpdf opens either, as Merge PDF (bound-object-streams).
  const openings = [];
  for (const [index, file] of files.entries()) {
    const password = passwords[index];
    openings.push(await countJob(await freshQpdf(tools, file), file, password === undefined ? [] : [`--password=${password}`], tools));
  }
  const copies: { plain: Uint8Array; pages: number }[] = [];
  for (const [index, file] of files.entries()) {
    copies.push(await plainCopy(tools, file, passwords[index], openings[index]));
    onProgress({ stage: 'reading', unit: 'file', done: index + 1, total: files.length });
  }
  const [fronts, backs] = copies as [(typeof copies)[number], (typeof copies)[number]];

  // Joined, then put in order. qpdf's own --collate does both at once, but holds a list of the whole file for each page
  // it takes, and runs out of memory at about 10,000 pages a file (measured).
  onProgress({ stage: 'writing', percent: 0 });
  const qpdf = await freshQpdf(tools, fronts.plain);
  qpdf.write('/backs.pdf', backs.plain);
  const pages = ['--pages', '.', '1-z', '/backs.pdf', second === 'last-first' ? 'z-1' : '1-z', '--'];
  // Every stream in a plain copy is already packed, so this write packs nothing; the grant is its place on record.
  const written = qpdf.call(['/in.pdf', '--remove-unreferenced-resources=no', ...pages, '/joined.pdf'], { pack: allowance.grant(0) });
  if (!finished(written.code)) throw new Error(`qpdf could not join the files (exit ${written.code}).`);
  onProgress({ stage: 'writing', percent: 50 });
  return { joined: qpdf.read('/joined.pdf'), order: takingTurns(fronts.pages, backs.pages) };
}

export const run: Engine<Options> = async (files, options, onProgress, tools) => {
  if (files.length !== 2) throw new Error('Interleave takes two files.');
  const second = acceptedValue('interleave-pdf', 'second', options.second);
  if (second === undefined) throw new Error('The order of the second file is not valid.');
  const given: unknown[] = Array.isArray(options.passwords) ? options.passwords : [];
  const passwords = [0, 1].map((index) => (typeof given[index] === 'string' ? (given[index] as string) : undefined));
  const allowance = new PackAllowance(files[0]!.length + files[1]!.length);
  const { joined, order } = await joinBoth(files, passwords, second, allowance, onProgress, tools);
  // Every page is kept, so no resource is dropped and qpdf parses no drawing (bound-final-check).
  const output = await writePages(tools, joined, order, 'no', allowance);
  onProgress({ stage: 'writing', percent: 100 });
  return [output];
};

export const inspect: Inspector = inspectPdf;
