// Header and footer: puts the visitor's own line of text at the top edge, the bottom edge, or both, of every page of
// one PDF, each at the left, the centre or the right (add-details-tools, design decision 3). Drawn by the shared edge
// step (edge-text.ts), above the page's own content, which stays in place, unchanged. The new file has no password and
// no restrictions, by the owner's decision of 13 Nov 2026 for page tools.
//
// The texts are checked against the tool's own lines in option-values.ts before anything else. They never go into an
// error or a progress message.

import { acceptedText, acceptedValue, TextRefused } from '../../widget/option-values';
import { stampEdges, type EdgeLine, type Side } from '../edge-text';
import { inspectPdf } from '../inspect';
import type { Engine, EngineModule, Inspector } from '../types';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf', 'pdflib'] };

type Options = { passwords?: unknown; where?: unknown; header?: unknown; headerPlace?: unknown; footer?: unknown; footerPlace?: unknown };

const id = 'header-footer';

/** The lines the options ask for. Only the parts chosen are read, so an option of a part left out is never drawn. */
export function linesFrom(options: Options): EdgeLine[] {
  const where = acceptedValue(id, 'where', options.where);
  if (where === undefined) throw new Error('The part of the page is not valid.');
  const lines: EdgeLine[] = [];
  for (const [part, edge] of [['header', 'top'], ['footer', 'bottom']] as const) {
    if (where !== part && where !== 'both') continue;
    const text = acceptedText(id, part, options[part]);
    if (text === undefined) throw new TextRefused();
    const side = acceptedValue(id, `${part}Place`, options[`${part}Place`]) as Side | undefined;
    if (side === undefined) throw new Error('The place for the text is not valid.');
    lines.push({ text, edge, side });
  }
  return lines;
}

export const run: Engine<Options> = async (files, options, onProgress, tools) => {
  const file = files[0];
  if (!file || files.length !== 1) throw new Error('Header and footer takes one file.');
  const lines = linesFrom(options);
  return stampEdges(file, options, onProgress, tools, () => lines);
};

export const inspect: Inspector = inspectPdf;
