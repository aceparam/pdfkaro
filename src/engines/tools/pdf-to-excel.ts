// PDF to Excel: one PDF in, one .xlsx out, a sheet a page (add-pdf-to-office, design decision 6). Tables go into cells
// as they stand; every other line goes into a row of its own in the first column, so no word is lost. A cell that is
// plainly a number is written as one, with the look it had; everything else is written as text, which Excel never runs:
// no formula is ever written, whatever a PDF's words start with.

import { inspectPdf } from '../inspect';
import { OfficeFile, relations, safe, type Xml } from '../office-write';
import { columnsAligned, layoutOf, mark, textOf, type Line, type Look, type Table } from '../page-layout';
import { eachPage, pageStep, passwordAt } from '../page-text';
import { PartsBudget, readParts } from '../page-parts';
import type { Engine, EngineModule, Inspector } from '../types';
import type { Fflate } from '../zlib';
import { OutputTooLarge } from '../../widget/zip-limits';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf', 'fflate', 'pdfjs'] };

type Options = { passwords?: unknown };

/** The most sheets one workbook is given, and the most looks a workbook can hold (Excel's own limit is 65,490). */
export const limits = { sheets: 2_000, looks: 60_000 };
/** The most letters one Excel cell holds, and the most columns a sheet has. */
const maxCellLetters = 32_767;
const maxColumns = 16_384;
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

/** A number as a cell holds it, and how it is shown. */
export type CellNumber = { value: string; format: string };

const signs: Record<string, string> = { '\u20B9': '\u20B9', $: '$', '\u20AC': '\u20AC', '\u00A3': '\u00A3', '\u00A5': '\u00A5', 'Rs.': 'Rs. ', Rs: 'Rs ' };
/**
 * The number a cell's whole text is, or nothing when it is words: digits with a point, and commas grouped by threes or as
 * in India (1,20,000); a sign, brackets for less than nothing, a currency's mark or a per cent. A code stays text: one
 * with a 0 before it, or longer than the 15 digits Excel keeps.
 */
export function numberIn(text: string): CellNumber | undefined {
  let rest = text.trim();
  if (rest.length === 0 || rest.length > 40) return undefined;
  const bracketed = /^\(.*\)$/.test(rest);
  if (bracketed) rest = rest.slice(1, -1).trim();
  let sign = /^[-\u2212\u2013]/.test(rest);
  if (sign) rest = rest.slice(1).trim();
  const money = /^(?:Rs\.?|[\u20B9$\u20AC\u00A3\u00A5])/.exec(rest)?.[0];
  if (money) rest = rest.slice(money.length).trim();
  if (!sign && /^[-\u2212\u2013]/.test(rest)) {
    sign = true;
    rest = rest.slice(1).trim();
  }
  if (bracketed && sign) return undefined;
  const percent = rest.endsWith('%');
  if (percent) rest = rest.slice(0, -1).trim();
  const plain = /^(\d+)(?:\.(\d+))?$/.exec(rest);
  const grouped = /^(\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.(\d+))?$/.exec(rest);
  const found = plain ?? grouped;
  if (!found || (money && percent)) return undefined;
  const digits = found[1]!.replace(/,/g, '');
  const after = found[2] ?? '';
  if (/^0\d/.test(digits) || digits.replace(/^0+/, '').length + after.length > 15) return undefined;
  const indian = !!grouped && !/^\d{1,3}(?:,\d{3})+$/.test(found[1]!);
  const point = after.length > 0 ? `.${'0'.repeat(after.length)}` : '';
  const mark = money ? `"${signs[money]}"` : '';
  const tail = percent ? '%' : '';
  const less = sign || bracketed;
  const shown = (number: string) => `${mark}${number}${tail}`;
  const usual = shown(`${grouped ? '#,##0' : '0'}${point}`);
  // Excel has no lakh and crore grouping of its own: a part for each size writes it. Only for numbers over nothing, as
  // a format with sizes in it cannot also say how less than nothing looks.
  const format = bracketed ? `${usual};(${usual})` : indian && !sign ? `[>=10000000]${shown(`##\\,##\\,##\\,##0${point}`)};[>=100000]${shown(`##\\,##\\,##0${point}`)};${usual}` : usual;
  // A share of a hundred is kept as the part of one it is, by moving its point, so no sum is done on it.
  const number = percent ? shifted(digits, after) : `${digits}${after ? `.${after}` : ''}`;
  return { value: `${less && !/^[0.]+$/.test(number) ? '-' : ''}${number}`, format };
}
function shifted(digits: string, after: string): string {
  const all = digits.padStart(3, '0');
  return `${all.slice(0, -2).replace(/^0+(?=\d)/, '')}.${all.slice(-2)}${after}`;
}

/** A column's letters: 0 is A, 26 is AA. */
export function columnName(index: number): string {
  let name = '';
  for (let at = index + 1; at > 0; at = Math.floor((at - 1) / 26)) name = String.fromCharCode(65 + ((at - 1) % 26)) + name;
  return name;
}

/** The looks a workbook's cells use, each written once. */
class Looks {
  private readonly fonts = new Map<string, number>();
  private readonly fills = new Map<string, number>([['<patternFill patternType="none"/>', 0], ['<patternFill patternType="gray125"/>', 1]]);
  private readonly formats = new Map<string, number>();
  private readonly cells = new Map<string, number>();
  constructor(private readonly most: number) {
    this.fonts.set('<sz val="11"/><name val="Arial"/>', 0);
    this.cells.set('<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>', 0);
  }
  private static place(map: Map<string, number>, key: string): number {
    const found = map.get(key) ?? map.size;
    map.set(key, found);
    return found;
  }
  of(look: Look | undefined, { fill, ruled, align, format, text, wrap }: { fill?: string | undefined; ruled?: boolean; align?: string | undefined; format?: string | undefined; text?: boolean; wrap?: boolean }): number {
    const size = look ? Math.min(72, Math.max(6, Math.round(look.size * 2) / 2)) : 11;
    const font = look ? `${look.bold ? '<b/>' : ''}${look.italic ? '<i/>' : ''}${look.strike ? '<strike/>' : ''}${look.underline ? '<u/>' : ''}<sz val="${size}"/>${look.colour === '000000' ? '' : `<color rgb="FF${look.colour}"/>`}<name val="${safe(look.font)}"/>` : '<sz val="11"/><name val="Arial"/>';
    const fontId = Looks.place(this.fonts, font);
    const behind = fill ?? look?.behind;
    const fillId = behind ? Looks.place(this.fills, `<patternFill patternType="solid"><fgColor rgb="FF${behind}"/><bgColor indexed="64"/></patternFill>`) : 0;
    // 49 is Excel's own number for text: a code such as 007 stays as it is when the cell is changed.
    const numFmtId = text ? 49 : format === undefined || format === '0' ? 0 : 164 + Looks.place(this.formats, format);
    const alignment = align || wrap || ruled ? `<alignment${align ? ` horizontal="${align}"` : ''} vertical="${ruled ? 'center' : 'bottom'}"${wrap ? ' wrapText="1"' : ''}/>` : '';
    const place = Looks.place(
      this.cells,
      `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${ruled ? 1 : 0}" xfId="0"${numFmtId ? ' applyNumberFormat="1"' : ''} applyFont="1"${fillId ? ' applyFill="1"' : ''}${ruled ? ' applyBorder="1"' : ''}${text ? ' quotePrefix="1"' : ''}${alignment ? ` applyAlignment="1">${alignment}</xf>` : '/>'}`,
    );
    if (this.cells.size > this.most) throw new OutputTooLarge();
    return place;
  }
  xml(): string {
    const list = (name: string, items: string[]) => `<${name} count="${items.length}">${items.join('')}</${name}>`;
    const side = (name: string) => `<${name} style="thin"><color rgb="FF808080"/></${name}>`;
    const formats = [...this.formats].map(([code, place]) => `<numFmt numFmtId="${164 + place}" formatCode="${safe(code)}"/>`);
    return `<styleSheet xmlns="${main}">${formats.length > 0 ? list('numFmts', formats) : ''}${list('fonts', [...this.fonts.keys()].map((font) => `<font>${font}</font>`))}${list('fills', [...this.fills.keys()].map((fill) => `<fill>${fill}</fill>`))}${list('borders', ['<border><left/><right/><top/><bottom/><diagonal/></border>', `<border>${['left', 'right', 'top', 'bottom'].map(side).join('')}<diagonal/></border>`])}${list('cellStyleXfs', ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>'])}${list('cellXfs', [...this.cells.keys()])}${list('cellStyles', ['<cellStyle name="Normal" xfId="0" builtinId="0"/>'])}</styleSheet>`;
  }
}

type Cell = { text: string; look: Look | undefined; fill?: string | undefined; ruled?: boolean; align?: 'left' | 'right' | 'center' | undefined; table: boolean; lines: number };
type Row = { height: number; cells: Map<number, Cell> };

/** One page as a sheet: its tables' cells, and every other line in the first column. */
class Sheet {
  readonly rows: Row[] = [];
  readonly merges: string[] = [];
  readonly widths: number[] = [];
  private bottom = 0;
  private gap(top: number, size: number): void {
    // One empty row where the page leaves clear space.
    if (this.rows.length > 0 && top - this.bottom > 1.2 * size) this.rows.push({ height: 0, cells: new Map() });
  }
  line(line: Line): void {
    const size = line.size;
    this.gap(line.y - size, size);
    const cells = new Map<number, Cell>();
    // Words after a tab go to the next cells.
    for (const [column, part] of cellsOf(line).entries()) if (/\S/.test(part.text)) cells.set(column, { ...part, table: false, lines: 1 });
    this.rows.push({ height: 0, cells });
    this.bottom = line.y + size * 0.3;
  }
  table(table: Table): void {
    this.gap(table.box.y, 9);
    const from = this.rows.length;
    const aligned = columnsAligned(table);
    const columns = Math.min(maxColumns, table.columns.length - 1);
    for (let row = 0; row + 1 < table.rows.length; row++) this.rows.push({ height: table.ruled ? Math.min(400, table.rows[row + 1]! - table.rows[row]!) : 0, cells: new Map() });
    for (let column = 0; column < columns; column++) this.widths[column] = Math.max(this.widths[column] ?? 0, table.columns[column + 1]! - table.columns[column]!);
    for (const cell of table.cells) {
      if (cell.column >= columns) continue;
      const text = cell.lines.map((line) => textOf(line).replace(/\t/g, ' ').trim()).join('\n');
      const look = cell.lines[0]?.runs[0];
      const own = aligned[cell.column]!;
      this.rows[from + cell.row]!.cells.set(cell.column, { text, look, fill: cell.fill, ruled: table.ruled, align: own === 'centre' ? 'center' : own === 'right' ? 'right' : undefined, table: true, lines: cell.lines.length });
      if (cell.rows > 1 || cell.columns > 1) {
        this.merges.push(`${columnName(cell.column)}${from + cell.row + 1}:${columnName(Math.min(columns, cell.column + cell.columns) - 1)}${from + cell.row + cell.rows}`);
        if (table.ruled) for (let y = 0; y < cell.rows; y++) for (let x = 0; x < cell.columns; x++) if (x + y > 0) this.rows[from + cell.row + y]!.cells.set(cell.column + x, { text: '', look: undefined, ruled: true, table: true, lines: 0 });
      }
    }
    this.bottom = table.box.y + table.box.height;
  }
  get words(): boolean {
    return this.rows.some((row) => [...row.cells.values()].some((cell) => /\S/.test(cell.text)));
  }

  write(out: Xml, looks: Looks): void {
    out.add(`<worksheet xmlns="${main}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetFormatPr defaultRowHeight="15"/>`);
    if (this.widths.length > 0) {
      // Excel counts a column's width in digits of its usual font, about 5.5 points each here.
      out.add(`<cols>${Array.from(this.widths, (width, index) => `<col min="${index + 1}" max="${index + 1}" width="${Math.min(120, Math.max(6, Math.round((((width ?? 60) * 1.08) / 5.5) * 100) / 100))}" customWidth="1"/>`).join('')}</cols>`);
    }
    out.add('<sheetData>');
    for (const [index, row] of this.rows.entries()) {
      if (row.cells.size === 0) continue;
      out.add(`<row r="${index + 1}"${row.height > 0 ? ` ht="${Math.round(Math.max(row.height, 12) * 100) / 100}" customHeight="1"` : ''}>`);
      for (const [column, cell] of [...row.cells].sort((a, b) => a[0] - b[0])) {
        const place = `r="${columnName(column)}${index + 1}"`;
        if (!/\S/.test(cell.text)) {
          out.add(`<c ${place} s="${looks.of(cell.look, { fill: cell.fill, ...(cell.ruled ? { ruled: true } : {}) })}"/>`);
          continue;
        }
        const number = numberIn(cell.text);
        const common = { fill: cell.fill, ...(cell.ruled ? { ruled: true } : {}) };
        if (number) {
          const style = looks.of(cell.look, { ...common, format: number.format, align: cell.align === 'right' ? undefined : cell.align });
          out.add(`<c ${place} s="${style}"><v>${number.value}</v></c>`);
          continue;
        }
        const text = cell.text.trim();
        // What looks like a number or a formula and is not one is marked as text, so it stays so when the cell is edited.
        const code = /^[=+@-]/.test(text) || /^[\d.,\s]+$/.test(text);
        const style = looks.of(cell.look, { ...common, align: cell.align, text: code, wrap: cell.lines > 1 });
        for (const [part, piece] of pieces(text).entries()) out.add(`<c r="${columnName(column + part)}${index + 1}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${piece.split('\n').map(safe).join('\n')}</t></is></c>`);
      }
      out.add('</row>');
    }
    out.add('</sheetData>');
    if (this.merges.length > 0) out.add(`<mergeCells count="${this.merges.length}">${this.merges.map((merge) => `<mergeCell ref="${merge}"/>`).join('')}</mergeCells>`);
    out.add('<pageMargins left="0.5" right="0.5" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup fitToHeight="0"/></worksheet>');
  }
}
/** A line's pieces between its tabs, each with its first letters' look. */
function cellsOf(line: Line): { text: string; look: Look }[] {
  // A bullet or a number keeps its words in its own cell.
  let joins = mark.test(textOf(line).split('\t', 1)[0]!);
  const out: { text: string; look: Look }[] = [{ text: '', look: line.runs[0]! }];
  for (const run of line.runs) {
    let text = run.text;
    if (joins && text.includes('\t')) {
      text = text.replace('\t', ' ');
      joins = false;
    }
    const parts = text.split('\t');
    for (const [place, part] of parts.entries()) {
      if (place > 0) out.push({ text: '', look: run });
      const last = out.at(-1)!;
      if (!/\S/.test(last.text)) last.look = run;
      last.text += part;
    }
  }
  return out;
}
/** Words in lengths a cell can hold: nearly always one. */
function pieces(text: string): string[] {
  if (text.length <= maxCellLetters) return [text];
  const out: string[] = [];
  for (let at = 0; at < text.length; at += maxCellLetters - 1) out.push(text.slice(at, at + maxCellLetters - 1));
  return out;
}

/** The engine, with the limits given; tests pass small ones. */
export function makeRun(most: Partial<typeof limits> = {}): Engine<Options> {
  const held = { ...limits, ...most };
  return async (files, options, onProgress, tools) => {
    const file = files[0];
    if (!file || files.length !== 1) throw new Error('This tool takes one file.');
    const budget = new PartsBudget();
    const book = new OfficeFile((await tools.fflate!()) as Fflate);
    const looks = new Looks(held.looks);
    const sheets: number[] = [];
    await eachPage(
      file,
      passwordAt(options),
      tools,
      async (doc, page, pages) => {
        onProgress(pageStep(page, pages));
        const layout = layoutOf(await readParts(doc, page, budget), true);
        const sheet = new Sheet();
        for (const item of layout.items) {
          if (item.kind === 'table') sheet.table(item);
          else if (item.kind === 'paragraph') for (const line of item.own) sheet.line(line);
        }
        // Words that stand on their side come last, clear of the rest.
        for (const [index, { line }] of layout.turned.entries()) sheet.line({ ...line, y: 100_000 + index * line.size });
        // A page with no words, a scan or a picture, gives no sheet.
        if (!sheet.words) return;
        if (sheets.length >= held.sheets) throw new OutputTooLarge();
        sheets.push(page);
        const out = book.part();
        sheet.write(out, looks);
        book.put(`xl/worksheets/sheet${sheets.length}.xml`, out, 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml');
      },
      { fonts: { fontExtraProperties: true } },
    );
    if (sheets.length === 0) return [];
    book.put('xl/styles.xml', looks.xml(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml');
    book.put(
      'xl/workbook.xml',
      `<workbook xmlns="${main}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((page, index) => `<sheet name="Page ${page}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('')}</sheets></workbook>`,
    );
    book.put(
      'xl/_rels/workbook.xml.rels',
      relations([...sheets.map((_, index) => ({ id: `rId${index + 1}`, type: 'worksheet', target: `worksheets/sheet${index + 1}.xml` })), { id: `rId${sheets.length + 1}`, type: 'styles', target: 'styles.xml' }]),
    );
    return [book.finish('xl/workbook.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml')];
  };
}

export const run: Engine<Options> = makeRun();
export const inspect: Inspector = inspectPdf;
