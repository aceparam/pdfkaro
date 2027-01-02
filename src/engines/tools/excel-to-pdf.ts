// Excel to PDF (/excel-to-pdf): one .xlsx in, one PDF out, each shown sheet starting a page (add-office-to-pdf, design
// decision 8). Cells are written as the workbook last saved them: no formula is worked out, no macro is run and no
// outside data is asked for. Hidden sheets, rows and columns, notes and values a format hides are left out, and a
// sheet's print area is kept to. Columns are made smaller to fit the page, down to half size; a wider sheet keeps its size and goes on to more pages.
//
// Rows are read one at a time and only cells that are there are kept, so a sheet with one cell in its last corner is as
// quick as any other.

import type { DeclaredOutcome, Engine, EngineModule, Inspector } from '../types';
import { areaOf, cellAt, columnPoints, lastColumn, lastRow, looksOf, type Area, type CellLook } from '../excel-look';
import { cropOf, eachElement, emu, inspectOffice, isOn, openOffice, reading, themeOf, type OfficeFile, type Theme } from '../ooxml';
import { cleanText, PdfWriter, safeLink, type PlacedPicture, type TextStyle } from '../pdf-draw';
import { drawLine, layLines, type Edge, type Line } from '../text-flow';
import { child, childrenOf, numberOf, under, XmlTooLarge, type XmlNode } from '../xml';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['fflate'], job: ['fflate', 'pdflib'] };
export const outcomes: readonly DeclaredOutcome[] = ['office'];
/** A workbook has no pages to draw before the job. */
export const thumbnails = 'none';

/** The most cells read from one workbook, areas joined in one sheet, sheets, and letters in one cell. */
export const maxCells = 2_000_000;
const maxMerges = 100_000;
const maxSheets = 2_000;
const maxCellText = 32_767;
/** The longest name Excel gives a sheet, which a header may repeat. */
const maxSheetName = 31;
/** The most letters one part of a header or footer shows. */
const maxHeaderPart = 300;
/** The tallest a row is made for its words, in points. */
const maxRowHeight = 1500;

/** Paper sizes by Excel's numbers, in points, upright. A4 for any other. */
const papers: Readonly<Record<number, readonly [number, number]>> = { 1: [612, 792], 3: [792, 1224], 5: [612, 1008], 7: [522, 756], 8: [841.9, 1190.6], 9: [595.3, 841.9], 11: [419.5, 595.3], 12: [728.5, 1031.8], 13: [515.9, 728.5] };

type CellWords = { column: number; text: string; look: CellLook; colour: string | undefined; number: boolean; middle: boolean; link?: string | undefined; /** The last of the empty cells its words are centred across with it. */ through?: number; /** Where its words begin and end, at full size, when they may show on another page than its own: they run over empty cells, or it is joined with others. */ words?: { from: number; to: number } };
/** `joined` holds the places in `cells` of those joined with cells to their right. */
type SheetRow = { row: number; height: number; own: boolean; cells: CellWords[]; joined: number[] };
type Mark = { from: { row: number; column: number; x: number; y: number }; to?: { row: number; column: number; x: number; y: number }; width: number; height: number; picture?: PlacedPicture; words?: string };

async function sheetMarks(office: OfficeFile, writer: PdfWriter, sheet: string, id: string | undefined, inView: (mark: Pick<Mark, 'from' | 'to'>) => boolean): Promise<Mark[]> {
  const link = id === undefined ? undefined : office.links(sheet).get(id);
  const root = link && !link.external ? office.tree(link.target) : undefined;
  const marks: Mark[] = [];
  for (const anchor of root?.children ?? []) {
    if (!/Anchor$/.test(anchor.name) || marks.length >= 2_000) continue;
    const corner = (name: string) => {
      const node = child(anchor, name);
      const at = (part: string) => child(node, part)?.text;
      return node && { row: (numberOf(at('row')) ?? 0) + 1, column: (numberOf(at('col')) ?? 0) + 1, x: emu(at('colOff')), y: emu(at('rowOff')) };
    };
    const from = corner('from') ?? { row: 1, column: 1, x: emu(child(anchor, 'pos')?.attributes.x), y: emu(child(anchor, 'pos')?.attributes.y) };
    const size = child(anchor, 'ext')?.attributes;
    const to = corner('to');
    const place = { from, ...(to ? { to } : {}), width: emu(size?.cx), height: emu(size?.cy) };
    // Nothing of a mark is kept, and its picture is not read, when its rows or columns are hidden or not printed.
    if (!inView(place)) continue;
    const shown = (node: XmlNode) => ![...under(node)].some((each) => each.name === 'cNvPr' && /^(?:1|true)$/.test(each.attributes.hidden ?? ''));
    const pic = child(anchor, 'pic');
    const shape = child(anchor, 'sp');
    if (pic && shown(pic)) {
      const fill = child(pic, 'blipFill');
      const picture = await office.picture(writer, link!.target, child(fill, 'blip')?.attributes['r:embed']);
      const crop = cropOf(fill);
      if (picture) marks.push({ ...place, picture: crop ? { ...picture, crop } : picture });
    } else if (shape && shown(shape)) {
      const words = childrenOf(child(shape, 'txBody'), 'p').map((each) => [...under(each)].filter((part) => part.name === 't').map((part) => part.text).join('')).join('\n').trim();
      if (words !== '') marks.push({ ...place, words: words.slice(0, maxCellText) });
    } else if (child(anchor, 'graphicFrame')) writer.leftOut += 1;
  }
  return marks;
}

/** A header or footer's three parts, its codes read: page and sheet names, never dates or file names, which a file does not say. */
function pageWords(source: string, page: number, pages: number, sheet: string): { left: string; centre: string; right: string } {
  const out = { left: '', centre: '', right: '' };
  let part: keyof typeof out = 'centre';
  const text = source.slice(0, 1024);
  for (let at = 0; at < text.length && out[part].length < maxHeaderPart; at++) {
    if (text[at] !== '&') {
      out[part] += text[at];
      continue;
    }
    const code = text[++at] ?? '';
    if (code === 'L') part = 'left';
    else if (code === 'C') part = 'centre';
    else if (code === 'R') part = 'right';
    else if (code === 'P') out[part] += page;
    else if (code === 'N') out[part] += pages;
    else if (code === 'A') out[part] += sheet;
    else if (code === '&') out[part] += '&';
    else if (code === '"') {
      const end = text.indexOf('"', at + 1);
      at = end < 0 ? text.length : end;
    } else if (code === 'K') at += 6;
    else if (/\d/.test(code)) while (/\d/.test(text[at + 1] ?? '')) at++;
  }
  return out;
}

export function makeRun(most?: number): Engine<Record<string, unknown>> {
  return (files, _options, onProgress, tools) =>
    reading(async () => {
      const file = files[0];
      if (!file || files.length !== 1) throw new Error('This tool takes one file.');
      onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
      const office = await openOffice(file, tools);
      if (office?.kind !== 'excel') throw new Error('The file is not an Excel workbook.');
      const { main } = office;
      const book = office.tree(main);
      const part = (kind: string) => office.linked(main, kind);
      const themePart = part('theme');
      const theme = themeOf(themePart ? office.tree(themePart) : undefined);
      const from1904 = /^(?:1|true)$/.test(child(book, 'workbookPr')?.attributes.date1904 ?? '');
      const stylesPart = part('styles');
      const looks = looksOf(stylesPart ? office.tree(stylesPart) : undefined, theme, from1904);
      const strings: string[] = [];
      const stringsPart = part('sharedStrings');
      const stringsText = stringsPart ? office.text(stringsPart) : undefined;
      if (stringsText) eachElement(stringsText, new Set(['si']), office.budget, (node) => void strings.push(wordsOf(node)));

      const writer = await PdfWriter.open(tools, file.length, most);
      const sheets = childrenOf(child(book, 'sheets'), 'sheet').slice(0, maxSheets);
      /** The print areas and titles, by kind and sheet: gone through once, however many sheets ask. */
      const names = new Map<string, string>();
      for (const each of childrenOf(child(book, 'definedNames'), 'definedName')) {
        const { name = '', localSheetId } = each.attributes;
        const key = name.length > 20 ? '' : `${name.toLowerCase()} ${Number(localSheetId)}`;
        if (key.startsWith('_xlnm.print_') && !names.has(key)) names.set(key, each.text);
      }
      let cells = 0;
      let any = false;
      const shown = sheets.map((sheet, index) => ({ sheet, index })).filter(({ sheet }) => !/hidden/i.test(sheet.attributes.state ?? ''));
      const headed: { page: number; pages: number; sheet: Sheet }[] = [];
      const taken = new Set<string>();
      for (const [turn, { sheet, index }] of shown.entries()) {
        onProgress({ stage: 'writing', percent: Math.round((turn / shown.length) * 90) });
        const link = office.links(main).get(sheet.attributes['r:id'] ?? '');
        // One sheet's part named twice would be written twice: only the first is.
        if (!link || link.external || link.kind !== 'worksheet' || taken.has(link.target)) continue;
        taken.add(link.target);
        const text = office.text(link.target);
        if (text === undefined) continue;
        const defined = (name: string) => names.get(`_xlnm.${name} ${index}`) ?? '';
        const made = await readSheet(text, { office, writer, theme, looks, strings, part: link.target, name: (sheet.attributes.name ?? '').slice(0, maxSheetName), areas: areasOf(defined('print_area')), titles: areasOf(defined('print_titles')), room: () => maxCells - cells });
        cells += made.count;
        if (made.rows.every((row) => row.cells.every((cell) => cell.text.trim() === '')) && made.marks.length === 0) continue;
        any = true;
        const first = writer.pages + 1;
        drawSheet(writer, made);
        for (let page = first; page <= writer.pages; page++) headed.push({ page, pages: writer.pages - first + 1, sheet: made });
      }
      if (!any) return [];
      for (const { page, sheet } of headed) {
        if (sheet.header === '' && sheet.footer === '') continue;
        writer.reopen(page);
        for (const [words, y] of [[sheet.header, sheet.margins.header + 8], [sheet.footer, sheet.height - sheet.margins.footer]] as const) {
          const parts = pageWords(words, page, writer.pages, sheet.name);
          const style: TextStyle = { family: 'sans', size: 9, bold: false, italic: false, colour: '000000' };
          for (const [side, source] of Object.entries(parts)) {
            const line = cleanText(source).slice(0, maxHeaderPart);
            const width = writer.width(line, style);
            writer.text(line, side === 'left' ? sheet.margins.left : side === 'right' ? sheet.width - sheet.margins.right - width : (sheet.width - width) / 2, y, style);
          }
        }
      }
      const bytes = await writer.save();
      onProgress({ stage: 'writing', percent: 100 });
      return [bytes];
    });
}

/** A text's words, without the reading aids some languages add. */
function wordsOf(node: XmlNode): string {
  const own = child(node, 't')?.text ?? '';
  return (own + childrenOf(node, 'r').map((each) => child(each, 't')?.text ?? '').join('')).slice(0, maxCellText);
}

/** The areas a print name gives, such as `'My sheet'!$A$1:$C$5,'My sheet'!$E:$F`. Sheet names may hold anything but are always before the last `!`. */
function areasOf(text: string): Area[] {
  const areas: Area[] = [];
  let quoted = false;
  let start = 0;
  const source = text.slice(0, 8192);
  for (let at = 0; at <= source.length; at++) {
    if (source[at] === "'") quoted = !quoted;
    if (at < source.length && (quoted || source[at] !== ',')) continue;
    const piece = source.slice(start, at);
    const area = areaOf(piece.slice(piece.lastIndexOf('!') + 1));
    if (area && areas.length < 100) areas.push(area);
    start = at + 1;
  }
  return areas;
}

type Margins = { top: number; right: number; bottom: number; left: number; header: number; footer: number };
type Sheet = {
  name: string;
  rows: SheetRow[];
  merges: Map<string, Area>;
  covered: (row: number, column: number) => boolean;
  /** Left edge of each column from 1, in points at full size; a hidden one is as wide as its edge. */
  columnX: (column: number) => number;
  rowHeight: (row: number) => number;
  /** The height of the rows from one to just before another, each as tall as the sheet says. */
  gap: (from: number, to: number) => number;
  base: number;
  area: Area;
  titles: Area | undefined;
  marks: Mark[];
  width: number;
  height: number;
  margins: Margins;
  scale: number | undefined;
  fit: { wide: number; tall: number } | undefined;
  lines: boolean;
  centred: boolean;
  header: string;
  footer: string;
  stripes: { area: Area; head: string; band: string | undefined; rows: number }[];
  count: number;
};

type Given = { office: OfficeFile; writer: PdfWriter; theme: Theme; looks: (index: number) => CellLook; strings: readonly string[]; part: string; name: string; areas: Area[]; titles: Area[]; room: () => number };

async function readSheet(text: string, given: Given): Promise<Sheet> {
  const { office, looks, strings, part } = given;
  const found = new Map<string, XmlNode>();
  const settings = new Set(['sheetPr', 'sheetFormatPr', 'cols', 'mergeCells', 'pageMargins', 'pageSetup', 'printOptions', 'headerFooter', 'drawing', 'hyperlinks', 'tableParts']);
  eachElement(text, settings, office.budget, (node) => {
    if (!found.has(node.name)) found.set(node.name, node);
  });
  const format = found.get('sheetFormatPr')?.attributes;
  const base = Math.max(1, Math.min(409, numberOf(format?.defaultRowHeight) ?? 15));
  const usual = format?.defaultColWidth ? columnPoints(numberOf(format.defaultColWidth) ?? 9.14) : 48;
  // Columns with a width of their own, as ranges in order: never one entry for each of 16,384.
  const ranges = childrenOf(found.get('cols'), 'col').slice(0, lastColumn).flatMap((node) => {
    const [min, max] = [Number(node.attributes.min), Math.min(lastColumn, Number(node.attributes.max))];
    if (!(min >= 1 && max >= min)) return [];
    return [{ min, max, width: /^(?:1|true)$/.test(node.attributes.hidden ?? '') ? 0 : node.attributes.width === undefined ? usual : columnPoints(numberOf(node.attributes.width) ?? 9.14) }];
  }).sort((a, b) => a.min - b.min);
  const edges = new Float64Array(lastColumn + 2);
  let range = 0;
  for (let column = 1; column <= lastColumn; column++) {
    while (ranges[range] && ranges[range]!.max < column) range++;
    const own = ranges[range];
    edges[column + 1] = edges[column]! + (own && own.min <= column ? own.width : usual);
  }
  const columnX = (column: number) => edges[Math.max(1, Math.min(lastColumn + 1, column))]!;

  const merges = new Map<string, Area>();
  /** Joined areas by row, for rows that have cells: what each covers is asked for one cell at a time. */
  const list = childrenOf(found.get('mergeCells'), 'mergeCell');
  if (list.length > maxMerges) throw new XmlTooLarge();
  const joined = list.map((each) => areaOf(each.attributes.ref)).filter((each): each is Area => each !== undefined && (each.bottom > each.top || each.right > each.left));
  for (const area of joined) merges.set(`${area.top} ${area.left}`, area);

  const links = new Map<string, string>();
  for (const node of childrenOf(found.get('hyperlinks'), 'hyperlink').slice(0, 100_000)) {
    const target = office.links(part).get(node.attributes['r:id'] ?? '');
    const address = target?.external ? safeLink(target.target) : undefined;
    const at = cellAt(node.attributes.ref?.split(':')[0]);
    if (address && at) links.set(`${at.row} ${at.column}`, address);
  }

  const areas = given.areas;
  const inside = (row: number, column: number) => areas.length === 0 || areas.some((area) => row >= area.top && row <= area.bottom && column >= area.left && column <= area.right);
  const rows: SheetRow[] = [];
  const heights = new Map<number, number>();
  const area: Area = { top: lastRow, left: lastColumn, bottom: 0, right: 0 };
  const noHeight = /^(?:1|true)$/.test(format?.zeroHeight ?? '');
  let count = 0;
  let reached = 0;
  const reach = (row: number, column: number, right = column) => {
    area.top = Math.min(area.top, row);
    area.bottom = Math.max(area.bottom, row);
    area.left = Math.min(area.left, column);
    area.right = Math.max(area.right, right);
  };
  eachElement(text, new Set(['row']), office.budget, (node) => {
    const row = node.attributes.r === undefined ? reached + 1 : Number(node.attributes.r);
    if (!(row > reached && row <= lastRow)) return;
    reached = row;
    const own = numberOf(node.attributes.ht);
    const hidden = /^(?:1|true)$/.test(node.attributes.hidden ?? '') || (noHeight && own === undefined) || own === 0;
    if (own !== undefined || hidden) heights.set(row, hidden ? 0 : Math.max(0, Math.min(409, own!)));
    if (hidden) return;
    const made: SheetRow = { row, height: own ?? base, own: own !== undefined, cells: [], joined: [] };
    let column = 0;
    let ordered = true;
    /** The cell whose words the empty ones after it may take a share of. */
    let across: CellWords | undefined;
    for (const cell of node.children) {
      if (cell.name !== 'c') continue;
      const at = cell.attributes.r === undefined ? undefined : cellAt(cell.attributes.r);
      column = at?.column ?? column + 1;
      if (column > lastColumn || !inside(row, column) || columnX(column + 1) === columnX(column)) continue;
      if (++count > given.room()) throw new XmlTooLarge();
      const look = looks(Number(cell.attributes.s ?? 0) || 0);
      const type = cell.attributes.t ?? 'n';
      const value = child(cell, 'v')?.text ?? '';
      let words = '';
      let colour: string | undefined;
      let isNumber = false;
      if (type === 'inlineStr') words = wordsOf(child(cell, 'is') ?? cell);
      else if (type === 's') words = strings[Number(value)] ?? '';
      else if (type === 'b') words = value === '1' ? 'TRUE' : value === '' ? '' : 'FALSE';
      else if (type === 'n' && value !== '') {
        const number = numberOf(value);
        isNumber = number !== undefined;
        if (number !== undefined) {
          ({ text: words, colour } = look.write(number));
          given.writer.charge(Math.ceil((words.length + look.formatLength) / 4));
        }
      } else words = value.slice(0, maxCellText);
      if (type === 's' || type === 'inlineStr' || type === 'str') {
        const own = words;
        ({ text: words, colour } = look.write(own));
        // Words many cells share are held once, unless a format makes each its own.
        if (words !== own) given.writer.charge(words.length);
      }
      if (words === '' && look.across === 'centerContinuous' && across && (across.through ?? across.column) === column - 1) across.through = column;
      else across = undefined;
      if (words === '' && !look.fill && Object.keys(look.edges).length === 0) continue;
      const link = links.get(`${row} ${column}`);
      if (made.cells.length > 0 && made.cells.at(-1)!.column >= column) ordered = false;
      made.cells.push({ column, text: words, look, colour, number: isNumber, middle: type === 'b' || type === 'e', ...(link ? { link } : {}) });
      if (words !== '' && look.across === 'centerContinuous') across = made.cells.at(-1);
      reach(row, across?.through ?? column);
    }
    if (!ordered) made.cells.sort((a, b) => a.column - b.column);
    for (const [place, cell] of made.cells.entries()) if ((merges.get(`${row} ${cell.column}`)?.right ?? 0) > cell.column) made.joined.push(place);
    if (made.cells.length > 0) rows.push(made);
  });
  for (const each of joined) if (each.top <= area.bottom && each.left <= area.right && each.bottom >= area.top && each.right >= area.left) reach(Math.min(each.bottom, area.bottom + 200), each.left, Math.min(each.right, area.right + 100));

  // Words that run on over empty cells need room past the last cell: what the paper's own width cannot give, more columns do.
  let furthest = 0;
  let nearest = Infinity;
  for (const row of rows) {
    let next: number | undefined;
    for (let place = row.cells.length - 1; place >= 0; place--) {
      const cell = row.cells[place]!;
      if (cell.text === '') continue;
      const { look } = cell;
      const join = merges.get(`${row.row} ${cell.column}`);
      const [x, end] = [columnX(cell.column), columnX((join?.right ?? cell.through ?? cell.column) + 1)];
      const plain = !look.wrap && !look.turn && !cell.text.includes('\n');
      // Joined cells show their words on each page they cross; others where the words run past the cell itself.
      if (join && !plain) cell.words = { from: x, to: end };
      else if (join || (plain && !cell.number && !look.shrink)) {
        given.writer.charge(cell.text.length);
        const wide = Math.min(given.writer.width(cleanText(cell.text), styleOf(cell, 1, false)), join && (cell.number || look.shrink) ? end - x : Infinity);
        const side = sideOf(cell);
        const from = side === 'right' ? end - look.indent * 7 - 2 - wide : side === 'center' ? (x + end - wide) / 2 : x + look.indent * 7 + 2;
        let last = place - 1;
        while (from < x && last >= 0 && row.cells[last]!.text === '') last--;
        given.writer.charge(place - last);
        const before = from < x && last >= 0 ? row.cells[last]! : undefined;
        const edge = before ? columnX((merges.get(`${row.row} ${before.column}`)?.right ?? before.column) + 1) : 0;
        const words = { from: Math.max(from, join ? x : edge), to: Math.min(from + wide + 2, join ? end : next === undefined ? Infinity : columnX(next)) };
        if (join || cell.through || words.from < x || words.to > end) cell.words = words;
        if (!join && (cell.through || words.to > end)) furthest = Math.max(furthest, words.to);
        if (!join && words.from < x) nearest = Math.min(nearest, words.from);
      }
      next = cell.column;
    }
  }
  const sheetScale = Math.max(0.1, (numberOf(found.get('pageSetup')?.attributes.scale) ?? 100) / 100);
  const sheetPaper = papers[Number(found.get('pageSetup')?.attributes.paperSize ?? 9)] ?? papers[9]!;
  const clear = ((found.get('pageSetup')?.attributes.orientation === 'landscape' ? sheetPaper[1] : sheetPaper[0]) - 110) / sheetScale;
  if (areas.length === 0) while (area.left > 1 && columnX(area.left) > nearest) area.left--;
  if (areas.length === 0 && area.bottom > 0 && furthest - columnX(area.left) > clear) while (area.right < lastColumn && columnX(area.right + 1) < furthest && columnX(area.right + 1) - columnX(area.left) < 10_000) area.right++;

  const gap = gapOf(heights, noHeight ? 0 : base);
  const marks = await sheetMarks(office, given.writer, part, found.get('drawing')?.attributes['r:id'], ({ from, to }) => {
    const end = to ?? from;
    const across = (corner: { column: number; x: number }) => Math.min(columnX(corner.column + 1), columnX(corner.column) + corner.x);
    if (to && across(to) <= across(from)) return false;
    if (to && gap(from.row, to.row) <= 0 && !(to.y > 0 && gap(to.row, to.row + 1) > 0)) return false;
    return areas.length === 0 || areas.some((each) => from.row <= each.bottom && end.row >= each.top && from.column <= each.right && end.column >= each.left);
  });
  for (const mark of marks) {
    reach(Math.min(lastRow, mark.from.row), Math.min(lastColumn, mark.from.column));
    if (mark.to && mark.to.row - mark.from.row < 2_000 && mark.to.column - mark.from.column < 200) reach(Math.min(lastRow, mark.to.row), Math.min(lastColumn, mark.to.column));
  }

  const stripes: Sheet['stripes'] = [];
  for (const node of childrenOf(found.get('tableParts'), 'tablePart').slice(0, 1000)) {
    const link = office.links(part).get(node.attributes['r:id'] ?? '');
    const table = link && !link.external ? office.tree(link.target) : undefined;
    const place = areaOf(table?.attributes.ref);
    const style = child(table, 'tableStyleInfo')?.attributes;
    const number = /^TableStyle(Light|Medium|Dark)(\d{1,2})$/.exec(style?.name ?? '');
    if (!place || !number) continue;
    const which = (Number(number[2]) - 1) % 7;
    const colour = given.theme.colours.get(which === 0 ? 'dk1' : `accent${which}`) ?? '4472C4';
    stripes.push({ area: place, head: colour, band: /^(?:1|true)$/.test(style?.showRowStripes ?? '') ? colour : undefined, rows: Number(table!.attributes.headerRowCount ?? 1) });
  }

  const inches = (name: string, other: number) => Math.max(0, Math.min(3, numberOf(found.get('pageMargins')?.attributes[name]) ?? other)) * 72;
  const setup = found.get('pageSetup')?.attributes;
  const paper = papers[Number(setup?.paperSize ?? 9)] ?? papers[9]!;
  const margins: Margins = { top: inches('top', 0.75), right: inches('right', 0.7), bottom: inches('bottom', 0.75), left: inches('left', 0.7), header: inches('header', 0.3), footer: inches('footer', 0.3) };
  const across = columnX(area.right + 1) - columnX(area.left);
  const turned = setup?.orientation === 'landscape' || (setup?.orientation !== 'portrait' && across > paper[0] - margins.left - margins.right);
  const fits = isOn(child(found.get('sheetPr'), 'pageSetUpPr') && { name: '', children: [], text: '', attributes: { val: child(found.get('sheetPr'), 'pageSetUpPr')!.attributes.fitToPage ?? '0' } });
  const titles = given.titles.find((each) => each.left === 1 && each.right === lastColumn && each.bottom - each.top < 20);
  const whole = (value: string | undefined, other: number) => Math.max(0, Math.min(32_767, Math.trunc(numberOf(value) ?? other)));
  const percent = numberOf(setup?.scale);

  /** Whether a joined area covers a place that is not its first: areas are looked up by the rows they cover. */
  const byRow = new Map<number, Area[]>();
  const withCells = rows.map((row) => row.row);
  for (const each of joined) {
    let low = 0;
    let high = withCells.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (withCells[middle]! < each.top) low = middle + 1;
      else high = middle;
    }
    for (let at = low; at < withCells.length && withCells[at]! <= each.bottom; at++) {
      const row = withCells[at]!;
      given.writer.charge(1);
      const known = byRow.get(row);
      if (known) known.push(each);
      else byRow.set(row, [each]);
    }
  }
  for (const each of byRow.values()) each.sort((a, b) => a.left - b.left);
  const covered = (row: number, column: number) => {
    const list = byRow.get(row);
    if (!list) return false;
    let low = 0;
    let high = list.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (list[middle]!.left <= column) low = middle + 1;
      else high = middle;
    }
    const at = list[low - 1];
    return at !== undefined && column <= at.right && !(at.top === row && at.left === column);
  };
  return {
    name: given.name,
    rows,
    merges,
    covered,
    columnX,
    gap,
    rowHeight: (row) => heights.get(row) ?? (noHeight ? 0 : base),
    base: noHeight ? 0 : base,
    area,
    titles,
    marks,
    width: turned ? paper[1] : paper[0],
    height: turned ? paper[0] : paper[1],
    margins,
    scale: percent && !fits ? Math.max(0.1, Math.min(4, percent / 100)) : undefined,
    fit: fits ? { wide: whole(setup?.fitToWidth, 1), tall: whole(setup?.fitToHeight, 1) } : undefined,
    lines: /^(?:1|true)$/.test(found.get('printOptions')?.attributes.gridLines ?? ''),
    centred: /^(?:1|true)$/.test(found.get('printOptions')?.attributes.horizontalCentered ?? ''),
    header: child(found.get('headerFooter'), 'oddHeader')?.text ?? '',
    footer: child(found.get('headerFooter'), 'oddFooter')?.text ?? '',
    stripes,
    count,
  };
}

/** Adds up row heights between two rows: the rows with a height of their own are found by halving, so a long gap is one step. */
function gapOf(heights: ReadonlyMap<number, number>, base: number): (from: number, to: number) => number {
  const rows = [...heights.keys()].sort((a, b) => a - b);
  const more = new Float64Array(rows.length + 1);
  for (const [index, row] of rows.entries()) more[index + 1] = more[index]! + heights.get(row)! - base;
  const before = (row: number) => {
    let [low, high] = [0, rows.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (rows[middle]! < row) low = middle + 1;
      else high = middle;
    }
    return more[low]!;
  };
  return (from, to) => (to <= from ? 0 : (to - from) * base + before(to) - before(from));
}

const styleOf = (cell: CellWords, scale: number, head: boolean): TextStyle => {
  const { font } = cell.look;
  return { family: font.family, size: font.size * scale, bold: font.bold || head, italic: font.italic, colour: head && font.colour === '000000' ? 'FFFFFF' : (cell.colour ?? font.colour), ...(font.underline ? { underline: true } : {}), ...(font.strike ? { strike: true } : {}), ...(cell.link ? { link: cell.link } : {}) };
};

function drawSheet(writer: PdfWriter, sheet: Sheet): void {
  const { area, margins, columnX } = sheet;
  if (area.bottom === 0) return;
  const wide = Math.max(72, sheet.width - margins.left - margins.right);
  const tall = Math.max(72, sheet.height - margins.top - margins.bottom);
  const left = columnX(area.left);
  const across = columnX(area.right + 1) - left;

  // Rows with no height of their own are as tall as their wrapped words need, at full size.
  const heights = new Map<number, number>();
  for (const row of sheet.rows) {
    let height = row.height;
    for (const cell of row.cells) {
      if (cell.text === '' || sheet.covered(row.row, cell.column) || cell.look.turn) continue;
      const join = sheet.merges.get(`${row.row} ${cell.column}`);
      if (join && join.bottom > join.top) continue;
      if (cell.look.wrap || cell.text.includes('\n')) {
        const room = columnX((join?.right ?? cell.column) + 1) - columnX(cell.column) - 4;
        const lines = wrapped(writer, cell, 1, false, room, maxRowHeight);
        height = Math.max(height, Math.min(maxRowHeight, lines.reduce((sum, line) => sum + line.height, 0) + 2));
      } else if (!row.own) height = Math.max(height, Math.min(500, cell.look.font.size * 1.36));
    }
    heights.set(row.row, height);
  }
  const heightOf = (row: number) => heights.get(row) ?? sheet.rowHeight(row);

  // Row places: only rows with something in them, with the room between them in one step.
  const present = [...new Set([...sheet.rows.map((row) => row.row), ...sheet.marks.flatMap((mark) => [mark.from.row, ...(mark.to ? [mark.to.row] : [])]), area.bottom])].filter((row) => row >= 1 && row <= lastRow).sort((a, b) => a - b);
  const tops: { row: number; y: number }[] = [];
  let y = 0;
  let before = Math.min(area.top, present[0] ?? area.top);
  const top = before;
  for (const row of present) {
    y += sheet.gap(before, row);
    tops.push({ row, y });
    y += heightOf(row);
    before = row + 1;
  }
  const down = y;
  const topOf = (row: number): number => {
    let low = 0;
    let high = tops.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (tops[middle]!.row <= row) low = middle + 1;
      else high = middle;
    }
    const at = tops[low - 1];
    if (!at) return sheet.gap(top, row);
    return at.row === row ? at.y : at.y + heightOf(at.row) + sheet.gap(at.row + 1, row);
  };

  // A sheet too wide for one page even at half size keeps its size and goes on to more pages, as Excel prints it.
  let scale = sheet.scale ?? (wide / across >= 0.5 ? Math.min(1, wide / across) : 1);
  if (sheet.fit) {
    const { wide: pagesWide, tall: pagesTall } = sheet.fit;
    scale = Math.max(0.1, Math.min(1, ...(pagesWide > 0 ? [(wide * pagesWide) / across] : []), ...(pagesTall > 0 ? [(tall * pagesTall) / down] : [])));
  }

  // Columns shared out over pages, whole where they fit.
  const pagesAcross: PageColumns[] = [];
  for (let column = area.left; column <= area.right; ) {
    const x = columnX(column);
    let to = column;
    while (to < area.right && (columnX(to + 2) - x) * scale <= wide + 0.5) to++;
    pagesAcross.push({ from: column, to, x, width: columnX(to + 1) - x });
    column = to + 1;
  }
  const titles = sheet.titles;
  const titleHeight = titles ? topOf(titles.bottom + 1) - topOf(titles.top) : 0;
  const repeat = titles !== undefined && titleHeight * scale < tall / 3;
  // Rows shared out over pages: a run of empty ones taller than a page is passed over.
  const pagesDown: { y: number; height: number; from: number; to: number }[] = [];
  const room = (index: number) => tall / scale - (repeat && index > 0 ? titleHeight : 0);
  let start = 0;
  let from = 0;
  for (let index = 0; index < tops.length; index++) {
    const { row, y: at } = tops[index]!;
    const height = heightOf(row);
    if (at + height - start > room(pagesDown.length) + 0.5 && at > start) {
      if (index > from) pagesDown.push({ y: start, height: Math.min(at - start, room(pagesDown.length)), from, to: index - 1 });
      start = at;
      from = index;
    }
  }
  pagesDown.push({ y: start, height: Math.min(Math.max(down - start, 1), room(pagesDown.length) + 1), from, to: tops.length - 1 });

  const rowsAt = new Map(sheet.rows.map((row) => [row.row, row]));
  /** A row's first cell from a column on, found by halving. */
  const placeOf = ({ cells }: SheetRow, column: number): number => {
    let [low, high] = [0, cells.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (cells[middle]!.column < column) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  /**
   * The cells of other columns whose words show on a page: joined ones that cross it, and the last with words before it and
   * the first after it, as words that run over empty cells stop at the next with any.
   */
  const besides = (row: SheetRow, first: number, end: number, page: PageColumns): number[] => {
    const found = row.joined.filter((place) => place < first && overlaps(row.cells[place]!, page));
    let [before, after] = [first - 1, end];
    while (before >= 0 && row.cells[before]!.text === '') before--;
    while (after < row.cells.length && row.cells[after]!.text === '') after++;
    writer.charge(row.joined.length + first - before + after - end);
    for (const place of [before, after]) if (place >= 0 && place < row.cells.length && !found.includes(place) && overlaps(row.cells[place]!, page)) found.push(place);
    return found;
  };
  const holdsSome = (row: SheetRow | undefined, page: PageColumns): boolean => {
    if (!row) return false;
    const [first, end] = [placeOf(row, page.from), placeOf(row, page.to + 1)];
    return end > first || besides(row, first, end, page).length > 0;
  };
  const repeated = repeat ? tops.filter(({ row }) => row >= titles.top && row <= titles.bottom) : [];
  for (const acrossPage of pagesAcross) {
    for (const [index, downPage] of pagesDown.entries()) {
      // Pages that are not made cost their looking through too.
      writer.charge(1 + downPage.to - downPage.from + sheet.marks.length);
      const shownRows = tops.slice(downPage.from, downPage.to + 1);
      const marks = sheet.marks.filter((mark) => {
        const box = markBox(mark);
        return box.x < acrossPage.x + acrossPage.width && box.x + box.width > acrossPage.x && box.y < downPage.y + downPage.height && box.y + box.height > downPage.y;
      });
      // A page of columns with nothing in these rows is not made.
      if (marks.length === 0 && !shownRows.some(({ row }) => holdsSome(rowsAt.get(row), acrossPage))) continue;
      writer.page(sheet.width, sheet.height);
      const x0 = margins.left + (sheet.centred ? Math.max(0, (wide - acrossPage.width * scale) / 2) : 0);
      const offset = repeat && index > 0 && shownRows[0]!.row > titles!.bottom ? titleHeight : 0;
      if (offset > 0) drawRows(repeated, topOf(titles!.top), 0);
      drawRows(shownRows, downPage.y, offset);
      for (const mark of marks) {
        const box = markBox(mark);
        const place = { x: x0 + (box.x - acrossPage.x) * scale, y: margins.top + (box.y - downPage.y + offset) * scale, width: box.width * scale, height: box.height * scale };
        writer.clipped(x0, margins.top, Math.max(1, acrossPage.width * scale), Math.max(1, tall), () => {
          if (mark.picture) writer.image(mark.picture, place.x, place.y, place.width, place.height);
          else if (mark.words) {
            const style: TextStyle = { family: 'sans', size: 11 * scale, bold: false, italic: false, colour: '000000' };
            let at = place.y + 3;
            for (const part of mark.words.split('\n')) for (const line of layLines(writer, [{ kind: 'text', text: part, style }], Math.max(20, place.width - 8))) {
              drawLine(writer, line, place.x + 4, at);
              at += line.height;
            }
          }
        });
      }

      function drawRows(list: readonly { row: number; y: number }[], from: number, offset: number): void {
        const placed = (row: number) => margins.top + (topOf(row) - from + offset) * scale;
        const fills: (() => void)[] = [];
        const words: (() => void)[] = [];
        const edges: (() => void)[] = [];
        for (const { row } of list) {
          const data = rowsAt.get(row);
          const y = placed(row);
          const height = heightOf(row) * scale;
          if (height <= 0) continue;
          for (const stripe of sheet.stripes) {
            if (row < stripe.area.top || row > stripe.area.bottom) continue;
            const head = row < stripe.area.top + stripe.rows;
            const [x1, x2] = [Math.max(acrossPage.x, columnX(stripe.area.left)), Math.min(acrossPage.x + acrossPage.width, columnX(stripe.area.right + 1))];
            if (x2 > x1 && (head || (stripe.band && (row - stripe.area.top - stripe.rows) % 2 === 0))) fills.push(() => writer.fill(x0 + (x1 - acrossPage.x) * scale, y, (x2 - x1) * scale, height, head ? stripe.head : light(stripe.head)));
          }
          writer.charge(1 + sheet.stripes.length);
          if (!data) continue;
          const heads = sheet.stripes.filter((stripe) => row >= stripe.area.top && row < stripe.area.top + stripe.rows);
          const [first, end] = [placeOf(data, acrossPage.from), placeOf(data, acrossPage.to + 1)];
          const own = data.cells.slice(first, end);
          writer.charge(own.length);
          const others = new Set([...data.joined.filter((place) => place < first), ...besides(data, first, end, acrossPage)]);
          /** The page's cells with words: what stands before and after each bounds the room its words have. */
          const worded = own.filter((cell) => cell.text !== '');
          let turn = -1;
          for (const cell of [...[...others].sort((a, b) => a - b).map((place) => data.cells[place]!), ...own]) {
            const ownPage = cell.column >= acrossPage.from && cell.column <= acrossPage.to;
            if (ownPage && cell.text !== '') turn++;
            const join = sheet.merges.get(`${row} ${cell.column}`);
            const right = join?.right ?? cell.column;
            /** Draws words in their cell's place, as much of them as stands in this page's columns. */
            const inColumns = (width: number, draw: () => void) => () => writer.clipped(x0, margins.top, Math.max(1, width), Math.max(1, tall), draw);
            if (right < acrossPage.from || cell.column > acrossPage.to) {
              if (!overlaps(cell, acrossPage) || sheet.covered(row, cell.column)) continue;
              const at = (place: number) => x0 + (place - acrossPage.x) * scale;
              const box = { x: at(columnX(cell.column)), y, width: (columnX((cell.through ?? cell.column) + 1) - columnX(cell.column)) * scale, height };
              // Past the last column, words may go on to the margin.
              const width = acrossPage.to < area.right ? acrossPage.width * scale : margins.left + wide - x0;
              words.push(inColumns(width, () => drawCell(writer, cell, box, { left: at(cell.words!.from), right: at(cell.words!.to) }, scale, false)));
              continue;
            }
            const hidden = sheet.covered(row, cell.column);
            const x = x0 + (columnX(cell.column) - acrossPage.x) * scale;
            const width = (columnX((hidden ? cell.column : right) + 1) - columnX(cell.column)) * scale;
            const bottom = join && !hidden ? Math.min(margins.top + tall + 1, placed(join.bottom) + heightOf(join.bottom) * scale) : y + height;
            const { look } = cell;
            const box = { x: Math.max(x0, x), width: Math.min(x + width, x0 + acrossPage.width * scale) - Math.max(x0, x) };
            if (look.fill && !hidden) fills.push(() => writer.fill(box.x, y, box.width, bottom - y, look.fill!));
            const line = (edge: Edge | undefined, x1: number, y1: number, x2: number, y2: number) => edge && edges.push(() => writer.stroke(x1, y1, x2, y2, Math.max(0.25, edge.width * scale), edge.colour, edge.dashed));
            const sides = look.edges;
            line(sides.top, box.x, y, box.x + box.width, y);
            if (!join || join.bottom === row || hidden) line(sides.bottom, box.x, y + height, box.x + box.width, y + height);
            line(sides.left, x, y, x, hidden ? y + height : bottom);
            if (!join || hidden || join.right === cell.column) line(sides.right, x + width, y, x + width, hidden ? y + height : bottom);
            if (hidden || cell.text === '' || (!ownPage && !overlaps(cell, acrossPage))) continue;
            const head = heads.some((stripe) => cell.column >= stripe.area.left && cell.column <= stripe.area.right && !look.fill);
            // Words that are not wrapped go on over empty cells, as Excel shows them.
            const [last, next] = [worded[turn - 1], worded[turn + 1]];
            const draw = () => {
              const free = { right: join ? x + width : x0 + ((next ? Math.min(columnX(next.column), acrossPage.x + acrossPage.width) : acrossPage.x + acrossPage.width) - acrossPage.x) * scale + (next || acrossPage.to < area.right ? 0 : Math.max(0, margins.left + wide - x0 - acrossPage.width * scale)), left: join ? x : x0 + ((last ? Math.max(acrossPage.x, columnX((sheet.merges.get(`${row} ${last.column}`)?.right ?? last.column) + 1)) : acrossPage.x) - acrossPage.x) * scale };
              drawCell(writer, cell, { x, y, width: join ? width : (columnX((cell.through ?? cell.column) + 1) - columnX(cell.column)) * scale, height: bottom - y }, free, scale, head);
            };
            // Joined cells that go on past this page's columns show their words on each page they cross.
            words.push(join && (!ownPage || join.right > acrossPage.to) ? inColumns(acrossPage.width * scale, draw) : draw);
          }
        }
        for (const each of [fills, words, edges]) for (const draw of each) draw();
        if (sheet.lines) {
          for (const { row } of list) for (const at of [placed(row), placed(row) + heightOf(row) * scale]) writer.stroke(x0, at, x0 + acrossPage.width * scale, at, 0.25, 'A0A0A0');
          const [y1, y2] = [placed(list[0]!.row), placed(list.at(-1)!.row) + heightOf(list.at(-1)!.row) * scale];
          for (let column = acrossPage.from; column <= acrossPage.to + 1; column++) writer.stroke(x0 + (columnX(column) - acrossPage.x) * scale, y1, x0 + (columnX(column) - acrossPage.x) * scale, y2, 0.25, 'A0A0A0');
        }
      }
    }
  }

  function markBox(mark: Mark): { x: number; y: number; width: number; height: number } {
    const x = columnX(mark.from.column) + mark.from.x;
    const y = topOf(mark.from.row) + mark.from.y;
    const end = mark.to && { x: columnX(mark.to.column) + mark.to.x, y: topOf(mark.to.row) + mark.to.y };
    return { x, y, width: Math.max(1, end ? end.x - x : mark.width || 100), height: Math.max(1, end ? end.y - y : mark.height || 100) };
  }
}

type PageColumns = { from: number; to: number; x: number; width: number };
/** Whether some of a cell's words stand in a page's columns, though the cell may not. */
const overlaps = ({ words }: CellWords, page: PageColumns) => words !== undefined && words.to > page.x + 2 && words.from < page.x + page.width - 2;
/** Which side of its cell a cell's words keep to. */
const sideOf = (cell: CellWords): string => {
  const { across } = cell.look;
  return across === 'centerContinuous' ? 'center' : across === 'general' ? (cell.number ? 'right' : cell.middle ? 'center' : 'left') : across;
};

const light = (colour: string) => [0, 2, 4].map((at) => Math.round(255 - (255 - parseInt(colour.slice(at, at + 2), 16)) * 0.2).toString(16).padStart(2, '0')).join('');

/** A cell's words in lines. Lines past `most` points of height are left off: no row is taller, and a box shows its words from the top when they do not fit. */
function wrapped(writer: PdfWriter, cell: CellWords, scale: number, head: boolean, room: number, most: number): Line[] {
  const style = styleOf(cell, scale, head);
  const align = cell.look.across === 'center' || cell.look.across === 'centerContinuous' || (cell.look.across === 'general' && cell.middle) ? 'centre' : cell.look.across === 'right' || (cell.look.across === 'general' && cell.number) ? 'right' : 'left';
  const lines: Line[] = [];
  let height = 0;
  for (let from = 0; from <= cell.text.length && height <= most; ) {
    const end = cell.text.indexOf('\n', from);
    const to = end < 0 ? cell.text.length : end;
    for (const line of layLines(writer, [{ kind: 'text', text: cell.text.slice(from, to), style }], room, { align })) {
      lines.push(line);
      height += line.height;
    }
    from = to + 1;
  }
  return lines;
}

function drawCell(writer: PdfWriter, cell: CellWords, box: { x: number; y: number; width: number; height: number }, free: { left: number; right: number }, scale: number, head: boolean): void {
  const { look } = cell;
  const pad = 2 * scale;
  if (look.turn) {
    const style = styleOf(cell, scale, head);
    const text = cleanText(cell.text.slice(0, 2000)).slice(0, 1000);
    writer.charge(text.length);
    const wide = writer.width(text, style);
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    writer.turned(cx, cy, look.turn, false, false, () => void writer.text(text, cx - wide / 2, cy + style.size * 0.35, style));
    return;
  }
  if (look.wrap || cell.text.includes('\n')) {
    const lines = wrapped(writer, cell, scale, head, Math.max(4, box.width - 2 * pad), box.height + scale);
    const tall = lines.reduce((sum, line) => sum + line.height, 0);
    let y = look.down === 'top' ? box.y + scale : look.down === 'center' ? box.y + Math.max(0, (box.height - tall) / 2) : box.y + Math.max(0, box.height - tall - scale);
    writer.clipped(box.x, box.y, box.width, box.height, () => {
      for (const line of lines) {
        drawLine(writer, line, box.x + pad, y);
        y += line.height;
      }
    });
    return;
  }
  writer.charge(cell.text.length);
  const text = cleanText(cell.text);
  let style = styleOf(cell, scale, head);
  let wide = writer.width(text, style);
  const inner = Math.max(2, box.width - 2 * pad);
  // A number wider than its cell is made smaller to be read: Excel shows "####" there.
  if ((cell.number || look.shrink) && wide > inner) {
    style = { ...style, size: Math.max(1, (style.size * inner) / wide) };
    wide = writer.width(text, style);
  }
  const across = sideOf(cell);
  const indent = look.indent * 7 * scale;
  const x = across === 'right' ? box.x + box.width - pad - indent - wide : across === 'center' ? box.x + (box.width - wide) / 2 : box.x + pad + indent;
  const size = style.size;
  const base = look.down === 'top' ? box.y + scale + size * 0.95 : look.down === 'center' ? box.y + box.height / 2 + size * 0.35 : box.y + box.height - scale - size * 0.24;
  const draw = () => void writer.text(text, x, base, style);
  const [from, to] = [Math.min(box.x, free.left), Math.max(box.x + box.width, free.right)];
  if (x >= from - 0.1 && x + wide <= to + 0.1) draw();
  else writer.clipped(from, box.y - 2, to - from, box.height + 4, draw);
}

export const run: Engine<Record<string, unknown>> = makeRun();
export const inspect: Inspector = (file, _password, tools) => inspectOffice(file, 'excel', tools);
