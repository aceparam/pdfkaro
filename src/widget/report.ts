// A report: a text file a job gives whose words the page shows too (add-text-tools, design decision 1). One small set
// of lines, written by engines and read back by the page, so the file and the page can never say different things and
// no message between the worker and the page changes:
//
// - an empty line ends a group;
// - a line ending in a full stop is a sentence;
// - `Label: value` is an entry, its value everything after the first ": ";
// - a line starting with two spaces is one more value of the entry above it;
// - any other line is a heading.
//
// Plain functions with no page and no file access. Engines clean the words they put in (`reportValue`), so a value is
// always one line.

import { markUnnamed } from './marks';

export type ReportRow = { kind: 'heading'; text: string } | { kind: 'sentence'; text: string } | { kind: 'entry'; label: string; values: string[] };

/** What the page shows of a report: its rows, and whether the file holds more than is shown. */
export type ReportView = { rows: ReportRow[]; more: boolean };

/** Said under the rows when the file holds more than they show. A draft for the owner. */
export const reportMoreSentence = 'Only the first part is shown here. The text file has all of it.';

/** The labels of a line only the first file has, and one only the second has: the page strikes the first through and underlines the second. */
export const removedLabel = 'Removed';
export const addedLabel = 'Added';

/** The most values and headings shown on the page, the most letters of one, and the most bytes read for them. */
export const shownRows = 300;
export const shownLetters = 1_000;
const readBytes = 512 * 1024;

/** Words from a file as one line of a report: controls marked, runs of white space made one space, at most `most` letters. */
export function reportValue(text: string, most = Number.POSITIVE_INFINITY): string {
  const cut = text.length > most ? `${text.slice(0, most)}\u2026` : text;
  return markUnnamed(cut.replace(/[\s\u0085]+/g, ' ').trim());
}

/** Writes a report's lines, one value a line, and gives the file's bytes. */
export class ReportWriter {
  private readonly parts: string[] = [];

  /** Starts a group with a heading. A heading never holds ": " or ends in a full stop. */
  heading(text: string): this {
    this.gap().parts.push(text);
    return this;
  }

  /** Starts a group with no heading; nothing when one has just started. */
  gap(): this {
    if (this.parts.length > 0 && this.parts.at(-1) !== '') this.parts.push('');
    return this;
  }

  sentence(text: string): this {
    this.parts.push(text);
    return this;
  }

  entry(label: string, ...values: string[]): this {
    this.parts.push(`${label}: ${values[0] ?? ''}`);
    for (let at = 1; at < values.length; at++) this.parts.push(`  ${values[at]}`);
    return this;
  }

  finish(): Uint8Array {
    this.gap();
    return new TextEncoder().encode(this.parts.join('\n'));
  }
}

/** Reads a report's bytes back for the page: at most the first `most` rows and values. */
export function readReport(bytes: Uint8Array, most = shownRows): ReportView {
  const text = new TextDecoder().decode(bytes.subarray(0, readBytes));
  const lines = text.split('\n');
  let more = bytes.length > readBytes;
  // The last piece is empty after the file's last line end, or a line cut short.
  lines.pop();
  const rows: ReportRow[] = [];
  let shown = 0;
  const short = (words: string) => {
    if (words.length <= shownLetters) return words;
    more = true;
    return `${words.slice(0, shownLetters)}\u2026`;
  };
  for (const line of lines) {
    if (line === '') continue;
    if (shown >= most) return { rows, more: true };
    shown += 1;
    const last = rows.at(-1);
    if (line.startsWith('  ') && last?.kind === 'entry') {
      last.values.push(short(line.slice(2)));
      continue;
    }
    const at = line.indexOf(': ');
    if (at > 0) {
      const label = line.slice(0, at);
      const value = short(line.slice(at + 2));
      // The same label again, as each removed line has: one more value of it.
      if (last?.kind === 'entry' && last.label === label) last.values.push(value);
      else rows.push({ kind: 'entry', label, values: [value] });
    } else rows.push({ kind: line.endsWith('.') ? 'sentence' : 'heading', text: short(line) });
  }
  return { rows, more };
}
