// Pages per sheet: puts 2, 4, 6 or 9 pages of one PDF on each sheet of A4 or
// Letter, in reading order, each scaled to fit its box and kept in shape.
//
// Every sheet is held the same way, upright or sideways, whichever the pages
// cover more of. The placing itself, what is kept and what is left out are in
// src/engines/sheets.ts, shared with Booklet. The new file has no password and
// no restrictions, as every page tool's (the owner's decision of 13 Nov 2026).

import { acceptedValue } from '../../widget/option-values';
import { inspectPdf } from '../inspect';
import { PackAllowance } from '../pack';
import { passwordFrom, plainCopy } from '../plain';
import { gridPlan, sheetLimits, writeSheets, type Paper, type SheetLimits } from '../sheets';
import type { Engine, EngineModule, Inspector } from '../types';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf', 'fflate'] };

type Options = { passwords?: unknown; count?: unknown; paper?: unknown };

/** The engine, with the limits given; tests pass small ones. */
export function makeRun(limits: Partial<SheetLimits> = {}): Engine<Options> {
  return async (files, options, onProgress, tools) => {
    const file = files[0];
    if (!file || files.length !== 1) throw new Error('Pages per sheet takes one file.');
    const count = acceptedValue('pages-per-sheet', 'count', options.count);
    const paper = acceptedValue('pages-per-sheet', 'paper', options.paper) as Paper | undefined;
    if (count === undefined || paper === undefined) throw new Error('The choices for the sheets are not valid.');
    onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
    const { plain } = await plainCopy(tools, file, passwordFrom(options));
    onProgress({ stage: 'reading', unit: 'file', done: 1, total: 1 });
    const output = await writeSheets(
      tools,
      plain,
      (pages) => gridPlan(pages, Number(count), paper),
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
