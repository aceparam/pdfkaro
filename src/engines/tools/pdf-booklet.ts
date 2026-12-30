// Booklet: puts the pages of one PDF two to a side, in the order that reads
// right once the sheets are printed on both sides, stacked and folded in half.
//
// The pages are made up to a multiple of 4 with blank ones at the end, as each
// sheet holds four. Every side is A4 or Letter held sideways, each half taking
// one page, scaled to fit and centred. The placing itself, what is kept and
// what is left out are in src/engines/sheets.ts, shared with Pages per sheet.
// The new file has no password and no restrictions, as every page tool's (the
// owner's decision of 13 Nov 2026).

import { acceptedValue } from '../../widget/option-values';
import { inspectPdf } from '../inspect';
import { PackAllowance } from '../pack';
import { passwordFrom, plainCopy } from '../plain';
import { bookletPlan, sheetLimits, writeSheets, type Paper, type SheetLimits } from '../sheets';
import type { Engine, EngineModule, Inspector } from '../types';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf', 'fflate'] };

type Options = { passwords?: unknown; paper?: unknown };

/** The engine, with the limits given; tests pass small ones. */
export function makeRun(limits: Partial<SheetLimits> = {}): Engine<Options> {
  return async (files, options, onProgress, tools) => {
    const file = files[0];
    if (!file || files.length !== 1) throw new Error('Booklet takes one file.');
    const paper = acceptedValue('pdf-booklet', 'paper', options.paper) as Paper | undefined;
    if (paper === undefined) throw new Error('The paper size is not valid.');
    onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
    const { plain } = await plainCopy(tools, file, passwordFrom(options));
    onProgress({ stage: 'reading', unit: 'file', done: 1, total: 1 });
    const output = await writeSheets(
      tools,
      plain,
      (pages) => bookletPlan(pages.length, paper),
      new PackAllowance(file.length),
      (done, total) => onProgress({ stage: 'working', unit: 'page', done, total, writesAfter: true }),
      // As Resize pages: qpdf's write is reported from 75% and held at 95% until its check is done.
      (percent) => onProgress({ stage: 'writing', percent: Math.min(75 + percent / 5, 95) }),
      { ...sheetLimits, ...limits },
    );
    onProgress({ stage: 'writing', percent: 100 });
    return [output];
  };
}

export const run: Engine<Options> = makeRun();

export const inspect: Inspector = inspectPdf;
