// Bates numbering: puts a number that goes up by one on every page of one PDF, from the first number the visitor
// types, with whatever letters stand before it: ABC000123, ABC000124 and so on (add-details-tools, design decision 4).
// Drawn by the shared edge step (edge-text.ts), above the page's own content, which stays in place, unchanged. The new
// file has no password and no restrictions, by the owner's decision of 13 Nov 2026 for page tools.

import { acceptedText, acceptedValue, TextRefused } from '../../widget/option-values';
import { stampEdges, type Edge, type Side } from '../edge-text';
import { inspectPdf } from '../inspect';
import type { Engine, EngineModule, Inspector } from '../types';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf', 'pdflib'] };

type Options = { passwords?: unknown; first?: unknown; position?: unknown };

/**
 * The number of page `index` (from 0): the last run of digits in `first` plus `index`, with as many digits as were
 * typed, more once it grows past them (ABC999, ABC1000). Everything before those digits is kept as typed.
 */
export function batesNumber(first: string, index: number): string {
  const digits = /[0-9]+$/.exec(first)?.[0] ?? '';
  // Whole numbers of any length: up to 40 digits may be typed, more than an ordinary number holds exactly.
  return `${first.slice(0, first.length - digits.length)}${(BigInt(digits) + BigInt(index)).toString().padStart(digits.length, '0')}`;
}

export const run: Engine<Options> = async (files, options, onProgress, tools) => {
  const file = files[0];
  if (!file || files.length !== 1) throw new Error('Bates numbering takes one file.');
  // Refused before any work: only a text the field would take, which ends with a digit, and one of the six places.
  const first = acceptedText('bates-numbering', 'first', options.first);
  if (first === undefined) throw new TextRefused();
  const position = acceptedValue('bates-numbering', 'position', options.position);
  if (position === undefined) throw new Error('The place for the numbers is not valid.');
  const [edge, side] = position.split('-') as [Edge, Side];
  return stampEdges(file, options, onProgress, tools, (index) => [{ text: batesNumber(first, index), edge, side }]);
};

export const inspect: Inspector = inspectPdf;
