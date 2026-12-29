// Shared by the tests of Edit metadata, Edit bookmarks, Remove metadata, Header and footer and Bates numbering
// (add-details-tools): running a tool as the page does, and reading a file back with PDF.js, which wrote none of it.

import { PDFDocument } from '@cantoo/pdf-lib';
import { expect } from 'vitest';
import type { Engine, EngineSignal, FormField, InspectOutcome, Inspector } from '../../src/engines/types';
import { isInspectOutcome } from '../../src/workers/messages';
import { declared, splitWalked } from '../../src/workers/worker-core';
import { allTools } from './engine-loads-helpers';
import { makeQpdf, open, qpdfOn } from './stamp-helpers';

type ListingEngine = { inspect: Inspector; run: Engine<never>; outcomes?: readonly string[] };

/** Reads a file as the worker does, its guards included, and gives the boxes. */
export async function boxes(engine: ListingEngine, file: Uint8Array, password?: string): Promise<{ outcome: InspectOutcome; fields: FormField[]; formKey: string }> {
  const given: InspectOutcome = await engine.inspect(file.slice(), password, allTools);
  const { outcome } = splitWalked(given);
  expect(isInspectOutcome(outcome)).toBe(true);
  if (!isInspectOutcome(outcome)) throw new Error('not an outcome');
  expect(declared(engine as never, outcome)).toBe(true);
  return outcome.kind === 'ready' && outcome.fields ? { outcome, fields: outcome.fields, formKey: outcome.formKey } : { outcome, fields: [], formKey: '' };
}

/** Types into boxes, by their labels, and runs the job; `qpdf --check` must pass on the new file. */
export async function answer(engine: ListingEngine, file: Uint8Array, typed: Record<string, string>, password?: string): Promise<Uint8Array> {
  const { fields, formKey } = await boxes(engine, file, password);
  const answers = Object.entries(typed).map(([label, value]) => {
    const at = fields.findIndex((field) => field.label === label);
    if (at < 0) throw new Error(`no box "${label}" in ${fields.map((field) => field.label).join(' | ')}`);
    return [at, value] as const;
  });
  return only(await (engine.run as unknown as Engine<object>)([file.slice()], { answers: answers.map((pair) => [...pair]), fieldCount: fields.length, formKey, passwords: [password] }, () => {}, allTools));
}

/** The one file a job gave, held to `qpdf --check` and to no password. */
export async function only(outputs: readonly Uint8Array[] | null | undefined): Promise<Uint8Array> {
  expect(outputs).toHaveLength(1);
  const output = outputs![0]!;
  const { code, out } = await qpdfOn(output, ['--check']);
  expect(code, out).toBe(0);
  expect(out).toContain('File is not encrypted');
  return output;
}

export async function runOne(engine: { run: unknown }, file: Uint8Array, options: object): Promise<{ output: Uint8Array; progress: EngineSignal[] }> {
  const progress: EngineSignal[] = [];
  const outputs = await (engine.run as Engine<object>)([file.slice()], options, (step) => progress.push(step), allTools);
  return { output: await only(outputs), progress };
}

/** What PDF.js reads as a file's details: the information dictionary, and its own parsing of the XMP record. */
export async function readDetails(file: Uint8Array): Promise<{ info: Record<string, unknown>; xmp: Record<string, unknown> | null }> {
  const doc = await open(file);
  const { info, metadata } = await doc.getMetadata();
  const found = { info: info as Record<string, unknown>, xmp: metadata ? Object.fromEntries(metadata as unknown as Iterable<[string, unknown]>) : null };
  await doc.loadingTask.destroy();
  return found;
}

export type Shown = { title: string; page: number | null; items: Shown[] };
/** The bookmarks as PDF.js reads them: title, the page each opens (from 1), and those inside. */
export async function readOutline(file: Uint8Array): Promise<Shown[]> {
  const doc = await open(file);
  type Item = { title: string; dest: unknown; items: Item[] };
  const shown = async (items: Item[]): Promise<Shown[]> =>
    Promise.all(
      items.map(async ({ title, dest, items: inside }) => {
        const target = typeof dest === 'string' ? await doc.getDestination(dest) : (dest as unknown[] | null);
        const page = target ? (await doc.getPageIndex(target[0] as never)) + 1 : null;
        return { title, page, items: await shown(inside) };
      }),
    );
  const found = await shown(((await doc.getOutline()) as Item[] | null) ?? []);
  await doc.loadingTask.destroy();
  return found;
}

/** Every byte of a file with its streams decoded, as Latin-1, for looking for a marker. */
export async function decodedText(file: Uint8Array): Promise<string> {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', file);
  const { code } = qpdf.call(['--qdf', '--object-streams=disable', '--decode-level=generalized', '/in.pdf', '/out.pdf']);
  if (code !== 0 && code !== 3) throw new Error(`qpdf exit ${code}`);
  return Buffer.from(qpdf.read('/out.pdf')).toString('latin1');
}

/** A PDF of `pages` pages made by pdf-lib, changed by `edit` before it is saved. */
export async function made(pages: number, edit: (doc: PDFDocument) => void | Promise<void> = () => {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  for (let page = 1; page <= pages; page += 1) doc.addPage([300, 400]).drawText(`Page ${page}`, { x: 40, y: 200, size: 18 });
  await edit(doc);
  return doc.save({ useObjectStreams: false });
}
