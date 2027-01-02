// PDF to Word: one PDF in, one .docx out (add-pdf-to-office, design decision 5). page-parts.ts reads each page and
// page-layout.ts puts it in order; this file writes what they found as things Word can edit: paragraphs with their
// indents, spacing and letters, headings, bulleted lists, tables and pictures. Each PDF page starts a new page.
//
// Pictures are cut from a drawing of the page, never copied out of the PDF, so no photo details come along, and what a
// page does not show of them is left out. Words a box covers are left out too. Invisible words under a scan are
// written, as they are what makes it searchable.

import { inspectPdf } from '../inspect';
import { OfficeFile, relations, safe, whole, type Xml } from '../office-write';
import { bullet, columnsAligned, layoutOf, textOf, topOf, type Column, type Item, type Layout, type Line, type Paragraph, type Picture, type Run, type Table } from '../page-layout';
import { eachPage, pageStep, passwordAt } from '../page-text';
import { PartsBudget, readParts, withoutWords, type Parts } from '../page-parts';
import { maxImagePixels, type JpegCanvasMaker, type OpenDocument } from '../thumbnail';
import type { Engine, EngineModule, EngineTools, Inspector } from '../types';
import type { Fflate } from '../zlib';
import { OutputTooLarge } from '../../widget/zip-limits';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf', 'fflate', 'pdfjs'] };

type Options = { passwords?: unknown };

/** The most pages and pictures one document holds, and the most pixels all its pictures are drawn at. */
export const limits = { pages: 10_000, pictures: 10_000, pixels: 2_000_000_000 };
/** Word holds no table wider than this. */
const maxWordColumns = 63;
/** Pictures are drawn at 200 pixels to the inch. */
const pictureScale = 200 / 72;

const main = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const twips = (points: number, least = -31_680, most = 31_680) => whole(points * 20, least, most);
const emu = (points: number) => whole(points * 12_700, 0, 27_273_042_316_900 / 1_000_000);
/** Word's paper is from a tenth of an inch to 22 inches a side. */
const paper = (points: number) => Math.min(1584, Math.max(72, points));

/** Letter sizes, and how much of the document is set in each: what is larger than most is a heading. */
class Sizes {
  private readonly letters = new Map<number, number>();
  readonly tall = new Set<number>();
  add(runs: readonly Run[]): void {
    for (const run of runs) {
      const size = halves(run.size);
      this.letters.set(size, (this.letters.get(size) ?? 0) + run.text.length);
    }
  }
  get body(): number {
    let [best, most] = [22, 0];
    for (const [size, count] of this.letters) if (count > most || (count === most && size < best)) [best, most] = [size, count];
    return best;
  }
}
/** A letter height in half points, as Word counts them. */
const halves = (size: number) => whole(size * 2, 2, 3276);

/** One document being written. */
class Document {
  readonly sizes = new Sizes();
  private readonly body: Xml;
  private readonly targets: { id: string; type: string; target: string }[] = [
    { id: 'rId1', type: 'styles', target: 'styles.xml' },
    { id: 'rId2', type: 'numbering', target: 'numbering.xml' },
    { id: 'rId3', type: 'settings', target: 'settings.xml' },
  ];
  private pictures = 0;
  private sheet: { width: number; height: number; left: number; right: number; top: number; bottom: number } | undefined;
  /** How the section being written starts, and the columns its words stand in when there are several. */
  private starts: 'nextPage' | 'continuous' = 'nextPage';
  private columns: readonly Column[] = [];
  /** The next paragraph starts a page; a section already has. */
  private breaks = false;
  words = 0;
  constructor(readonly file: OfficeFile) {
    this.body = file.part();
    this.body.add(
      `<w:document xmlns:w="${main}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>`,
    );
  }

  /** Starts a page: a new section when its paper or margins are not the last one's. */
  page(parts: Parts, layout: Layout): void {
    const [width, height] = [paper(parts.width), paper(parts.height)];
    const low = feetOf(layout.items, height);
    const boxes = layout.items.filter((item) => !low.has(item)).map((item) => (item.kind === 'paragraph' ? { x: Math.min(item.x, item.x + item.first), right: item.right, top: item.top, bottom: item.bottom } : { x: item.box.x, right: item.box.x + item.box.width, top: item.box.y, bottom: item.box.y + item.box.height }));
    const edge = (values: number[], otherwise: number, least: number, most: number) => Math.min(most, Math.max(least, values.length > 0 ? values.reduce((a, b) => Math.min(a, b)) : otherwise));
    const left = edge(boxes.map((box) => box.x), 72, 18, width * 0.3);
    const right = edge(boxes.map((box) => parts.width - box.right), 72, 18, width * 0.3);
    const top = edge(boxes.map((box) => box.top), 72, 18, height * 0.3);
    // Less room is kept below than the page has, as letters a little larger than the PDF's would else start a new page.
    const bottom = edge(boxes.map((box) => parts.height - box.bottom), 72, 18, height * 0.3) * 0.5;
    const last = this.sheet;
    const near = (a: number, b: number) => Math.abs(a - b) < 9;
    if (!last) this.sheet = { width, height, left, right, top, bottom };
    else if (Math.abs(last.width - width) > 1 || Math.abs(last.height - height) > 1 || !near(last.left, left) || right < last.right - 9 || top < last.top - 9) {
      this.endSection(0, 'nextPage');
      this.sheet = { width, height, left, right, top, bottom };
      this.breaks = false;
    } else {
      last.bottom = Math.max(9, Math.min(last.bottom, bottom));
      this.breaks = true;
    }
  }
  /** Ends the section so far, `before` points under its last words; the next one starts as `then` says, in these columns. */
  private endSection(before: number, then: 'nextPage' | 'continuous', columns: readonly Column[] = []): void {
    this.body.add(`<w:p><w:pPr><w:spacing w:before="${twips(before, 0)}" w:after="0" w:line="20" w:lineRule="exact"/>${this.section(this.sheet!)}</w:pPr></w:p>`);
    [this.starts, this.columns] = [then, columns];
  }
  private section({ width, height, left, right, top, bottom }: NonNullable<Document['sheet']>): string {
    const columns =
      this.columns.length < 2
        ? ''
        : `<w:cols w:num="${this.columns.length}" w:equalWidth="0">${this.columns
            .map((column, index) => {
              const next = this.columns[index + 1];
              const from = index === 0 ? left : column.x;
              const to = next ? column.right : width - right;
              return `<w:col w:w="${twips(Math.max(12, to - from))}"${next ? ` w:space="${twips(Math.max(0, next.x - column.right))}"` : ''}/>`;
            })
            .join('')}</w:cols>`;
    return `<w:sectPr><w:type w:val="${this.starts}"/><w:pgSz w:w="${twips(width)}" w:h="${twips(height)}"${width > height ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${twips(top)}" w:right="${twips(right)}" w:bottom="${twips(bottom)}" w:left="${twips(left)}" w:header="360" w:footer="360" w:gutter="0"/>${columns}</w:sectPr>`;
  }
  private takeBreak(): string {
    const text = this.breaks ? '<w:pageBreakBefore/>' : '';
    this.breaks = false;
    return text;
  }

  /** The page's items, `drawn` giving each picture's part. */
  items(layout: Layout, drawn: ReadonlyMap<Picture, { target: string; beside: boolean }>): void {
    const { left, right, top, width } = this.sheet!;
    const inner = width - left - right;
    let at = top;
    /** Pictures that stand beside words hold on to the next paragraph. */
    let waiting = '';
    // A page number or foot line stands in a frame where it was. A frame belongs to the paragraph after it, so these go
    // in before the page's last item, or before a thin line of their own.
    const low = feetOf(layout.items, this.sheet!.height);
    const feet = layout.items.filter((item): item is Paragraph => item.kind === 'paragraph' && low.has(item));
    const flow = layout.items.filter((item) => !low.has(item));
    const putFeet = () => {
      for (const foot of feet) this.paragraph(foot, { before: 0, left: foot.x, right: foot.right, lead: '', frame: true });
      feet.length = 0;
    };
    /** The columns being written, which one, and where they start and end down the page. */
    let side: { columns: Column[]; at: number; top: number; bottom: number; end: number } | undefined;
    /** Where a run of one column ends: nothing in it is asked about again. */
    let alone = 0;
    for (const [index, item] of flow.entries()) {
      if (index > 0 && index === flow.length - 1) putFeet();
      if (side && index >= side.end) {
        at = Math.max(at, side.bottom);
        this.endSection(0, 'continuous');
        side = undefined;
      }
      const group = side || index < alone ? undefined : columnsFrom(flow, index);
      if (group?.columns.length === 1) alone = group.end;
      else if (group) {
        side = { ...group, at: 0, top: flow.slice(index, group.end).reduce((least, each) => Math.min(least, topOf(each)), Infinity), bottom: 0 };
        if (index === 0 && !this.breaks) this.columns = side.columns;
        else this.endSection(Math.max(0, side.top - at), this.breaks ? 'nextPage' : 'continuous', side.columns);
        this.breaks = false;
        at = side.top;
      } else if (side) {
        const own = columnOf(item, side.columns);
        if (own > side.at) {
          side.bottom = Math.max(side.bottom, at);
          waiting += '<w:r><w:br w:type="column"/></w:r>'.repeat(own - side.at);
          side.at = own;
          at = side.top;
        }
      }
      const before = Math.max(0, topOf(item) - at);
      if (item.kind === 'stroke') {
        this.body.add(
          `<w:p><w:pPr>${this.takeBreak()}<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="0" w:color="808080"/></w:pBdr><w:spacing w:before="${twips(Math.max(0, before - 1), 0)}" w:after="0" w:line="20" w:lineRule="exact"/><w:ind w:left="${twips(Math.max(0, item.box.x - left))}" w:right="${twips(Math.max(0, width - right - item.box.x - item.box.width))}"/></w:pPr>${waiting}</w:p>`,
        );
        waiting = '';
        at = Math.max(at, item.box.y);
        continue;
      }
      if (item.kind === 'picture') {
        const made = drawn.get(item);
        if (!made) continue;
        const { box } = item;
        if (made.beside) {
          waiting += this.anchored(made.target, box, false);
          continue;
        }
        this.body.add(`<w:p><w:pPr>${this.takeBreak()}<w:spacing w:before="${twips(before, 0)}" w:after="0"/><w:ind w:left="${twips(Math.max(0, box.x - left))}"/></w:pPr>${waiting}${this.inline(made.target, box, inner)}</w:p>`);
        waiting = '';
        at = box.y + box.height;
      } else if (item.kind === 'table' && item.columns.length - 1 <= maxWordColumns) {
        // A table takes no space or page break of its own: a thin line before it does.
        this.body.add(`<w:p><w:pPr>${this.takeBreak()}<w:spacing w:before="${twips(Math.max(0, before - 1), 0)}" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr>${waiting}</w:p>`);
        waiting = '';
        this.table(item, left);
        at = item.box.y + item.box.height;
      } else {
        for (const paragraph of item.kind === 'paragraph' ? [item] : wideRows(item)) {
          const line = lineOf(paragraph);
          const start = paragraph.top + paragraph.size * 0.8 - line * 0.8;
          // The second of two columns starts higher than the first ended: it just goes on.
          const gap = item.kind === 'paragraph' && paragraph.top < at - paragraph.size * 2 ? paragraph.size * 0.4 : Math.max(0, start - at);
          this.paragraph(paragraph, { before: gap, left: paragraph.column.part ? paragraph.column.x : left, right: paragraph.column.part ? paragraph.column.right : width - right, lead: waiting });
          waiting = '';
          at = (gap === start - at ? start : at + gap) + line * paragraph.lines;
        }
      }
    }
    if (side) this.endSection(0, 'continuous');
    if (layout.turned.length > 0) for (const { line } of layout.turned) this.line(line);
    const late = feet.length > 0;
    putFeet();
    if (waiting || this.breaks || late) this.body.add(`<w:p><w:pPr>${this.takeBreak()}<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr>${waiting}</w:p>`);
  }
  private line(line: Line): void {
    this.sizes.add(line.runs);
    this.body.add(`<w:p><w:pPr>${this.takeBreak()}<w:spacing w:before="60" w:after="0"/></w:pPr>${line.runs.map((run) => this.run(run)).join('')}</w:p>`);
  }

  private paragraph(item: Paragraph, place: { before: number; left: number; right: number; lead: string; frame?: boolean }, out = this.body, cell = false): void {
    let runs = item.runs;
    this.sizes.add(runs);
    const text = textOf(item);
    const size = halves(item.size);
    let style = '';
    if (!cell && item.lines <= 3 && text.length > 1 && text.length <= 200 && /\p{L}/u.test(text)) {
      style = `<w:pStyle w:val="Size${size}"/>`;
      this.sizes.tall.add(size);
    }
    const found = /^\s*[\u2022\u25CF\u25AA\u25E6\u2023\u2043\u00B7\u25CB\u25A0\uF0B7\uF0A7]\s*/.exec(text);
    let list = '';
    let [left, first] = [item.x - place.left, item.first];
    if (found && found[0].length < text.length) {
      runs = without(runs, found[0].length);
      list = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>';
      if (first > -6) [left, first] = item.tabs[0] ? [item.tabs[0].at - place.left, item.x + first - item.tabs[0].at] : [left + first + 14, -14];
    }
    // A number with its words after a tab: the words' place is the paragraph's own, the number hangs out.
    const numbered = item.tabs.length === 1 && !found && bullet.test(text.replace('\t', ' '));
    if (numbered && first >= -1) [left, first] = [item.tabs[0]!.at - place.left, item.x + first - item.tabs[0]!.at];
    const align = item.align === 'centre' ? 'center' : item.align === 'right' ? 'right' : item.align === 'justify' ? 'both' : undefined;
    // Words narrower than the room they are in are held to their own width, so they break where they did.
    const room = place.right - item.right;
    // In words that run from right to left, Word measures from the right.
    if (item.rtl) [left, first] = [room, 0];
    const held = item.rtl ? 0 : item.lines > 1 && align === 'both' ? room : item.lines > 1 && !align && room > 0.12 * (place.right - place.left) ? room - 4 : 0;
    const tabs = item.tabs.length === 0 || found || numbered ? '' : `<w:tabs>${item.tabs.slice(0, 60).map((tab) => `<w:tab w:val="${tab.kind === 'centre' ? 'center' : tab.kind}" w:pos="${twips(Math.max(1, tab.at - place.left))}"/>`).join('')}</w:tabs>`;
    // Words on a bar across the page: the bar, not a mark behind the words.
    const bar = !cell && runs[0]?.bar && runs.every((run) => run.behind === runs[0]!.behind) ? runs[0].behind : undefined;
    const frame = place.frame ? `<w:framePr w:w="${twips(item.right - item.x + 12)}" w:wrap="around" w:vAnchor="page" w:hAnchor="page" w:x="${twips(item.x, 1)}" w:y="${twips(item.top, 1)}"/>` : '';
    const indent = place.frame || align === 'center' || align === 'right' ? '' : `<w:ind w:left="${twips(Math.max(0, left))}"${held > 0 ? ` w:right="${twips(held)}"` : ''}${Math.abs(first) < 1 ? '' : first > 0 ? ` w:firstLine="${twips(first)}"` : ` w:hanging="${twips(Math.min(-first, Math.max(0, left)))}"`}/>`;
    const line = item.lines > 1 ? `w:line="${twips(Math.max(item.pitch, item.size), 20)}" w:lineRule="exact"` : `w:line="240" w:lineRule="auto"`;
    out.add(
      `<w:p><w:pPr>${style}${cell ? '' : this.takeBreak()}${frame}${list}${bar ? `<w:shd w:val="clear" w:color="auto" w:fill="${bar}"/>` : ''}${tabs}${item.rtl ? '<w:bidi/>' : ''}<w:spacing w:before="${twips(place.before, 0)}" w:after="0" ${line}/>${indent}${align ? `<w:jc w:val="${align}"/>` : ''}</w:pPr>${place.lead}${runs.map((run) => this.run(run, item.rtl, bar)).join('')}</w:p>`,
    );
  }

  private run(run: Run, rtl = false, plainBehind?: string): string {
    this.words += /\S/.test(run.text) ? 1 : 0;
    const size = halves(run.size);
    const behind = run.behind && run.behind !== plainBehind ? `<w:shd w:val="clear" w:color="auto" w:fill="${run.behind}"/>` : '';
    return `<w:r><w:rPr><w:rFonts w:ascii="${safe(run.font)}" w:hAnsi="${safe(run.font)}" w:cs="${safe(run.font)}"/>${run.bold ? '<w:b/><w:bCs/>' : ''}${run.italic ? '<w:i/><w:iCs/>' : ''}${run.strike ? '<w:strike/>' : ''}${run.colour === '000000' ? '' : `<w:color w:val="${run.colour}"/>`}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>${run.underline ? '<w:u w:val="single"/>' : ''}${behind}${run.up ? `<w:vertAlign w:val="${run.up === 'up' ? 'superscript' : 'subscript'}"/>` : ''}${rtl ? '<w:rtl/>' : ''}</w:rPr>${run.text.split('\t').map((part) => (part === '' ? '' : `<w:t xml:space="preserve">${safe(part)}</w:t>`)).join('<w:tab/>')}</w:r>`;
  }

  private table(table: Table, left: number): void {
    const columns = table.columns.length - 1;
    const wide = Array.from({ length: columns }, (_, index) => Math.max(1, twips(table.columns[index + 1]! - table.columns[index]!)));
    const sides = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(edge).join('');
    const pad = table.ruled ? 4 : 0;
    this.body.add(
      `<w:tbl><w:tblPr><w:tblW w:w="${wide.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:tblInd w:w="${twips(table.box.x - left)}" w:type="dxa"/>${table.ruled ? `<w:tblBorders>${sides}</w:tblBorders>` : ''}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="${twips(pad)}" w:type="dxa"/><w:right w:w="${twips(pad)}" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${wide.map((each) => `<w:gridCol w:w="${each}"/>`).join('')}</w:tblGrid>`,
    );
    const aligned = columnsAligned(table);
    const byPlace = new Map(table.cells.map((cell) => [cell.row * columns + cell.column, cell]));
    /** For each column, how many more rows the cell above reaches down, and how wide it is. */
    const reaching = Array.from({ length: columns }, () => ({ rows: 0, columns: 1 }));
    for (let row = 0; row + 1 < table.rows.length; row++) {
      this.body.add(`<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="${twips(Math.max(1, (table.rows[row + 1]! - table.rows[row]!) * 0.94), 20)}" w:hRule="atLeast"/></w:trPr>`);
      for (let column = 0; column < columns; ) {
        const above = reaching[column]!;
        const cell = above.rows > 0 ? undefined : byPlace.get(row * columns + column);
        const span = Math.max(1, above.rows > 0 ? above.columns : (cell?.columns ?? 1));
        const width = wide.slice(column, column + span).reduce((a, b) => a + b, 0);
        const edges = `${row === 0 && table.lines[0] ? edge('top') : ''}${table.lines[row + 1] ? edge('bottom') : ''}`;
        const merge = above.rows > 0 ? '<w:vMerge/>' : cell && cell.rows > 1 ? '<w:vMerge w:val="restart"/>' : '';
        this.body.add(`<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${merge}${edges && `<w:tcBorders>${edges}</w:tcBorders>`}${cell?.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${cell.fill}"/>` : ''}${table.ruled ? '<w:vAlign w:val="center"/>' : ''}</w:tcPr>`);
        if (cell) {
          if (cell.rows > 1) reaching[column] = { rows: cell.rows, columns: span };
          // A heading set to the left over numbers set to the right keeps its own side.
          const [before, after] = [cell.lines[0] ? cell.lines[0].x - table.columns[column]! : 0, cell.lines[0] ? table.columns[column + span]! - cell.lines[0].right : 0];
          const own = table.ruled && aligned[column] === 'right' && before < 9 && after > before * 2 + 6;
          const align = own ? 'left' : span > 1 ? (middling(cell.lines, table.columns[column]!, table.columns[column + span]!) ? 'centre' : 'left') : aligned[column]!;
          this.cell(cell.lines, align, cell.fill);
        } else this.body.add('<w:p/>');
        if (reaching[column]!.rows > 0) reaching[column]!.rows--;
        this.body.add('</w:tc>');
        column += span;
      }
      this.body.add('</w:tr>');
    }
    this.body.add('</w:tbl>');
  }
  private cell(lines: readonly Line[], align: 'left' | 'right' | 'centre', fill: string | undefined): void {
    if (lines.length === 0) this.body.add('<w:p/>');
    for (const group of joined(lines)) {
      const runs = group.flatMap((line, index) => (index === 0 ? line.runs : line.runs.map((run, place) => (place === 0 ? { ...run, text: ` ${run.text}` } : run))));
      this.sizes.add(runs);
      const rtl = group[0]!.rtl;
      this.body.add(`<w:p><w:pPr>${rtl ? '<w:bidi/>' : ''}<w:spacing w:before="0" w:after="0"/>${align === 'left' ? '' : `<w:jc w:val="${align === 'centre' ? 'center' : 'right'}"/>`}</w:pPr>${runs.map((run) => this.run(run, rtl, fill)).join('')}</w:p>`);
    }
  }

  /** Adds a picture's bytes and gives the name to draw it by. */
  picture(bytes: Uint8Array, kind: 'jpg' | 'png'): string {
    if (++this.pictures > limits.pictures) throw new OutputTooLarge();
    const id = `rId${this.targets.length + 1}`;
    const name = `media/image${this.pictures}.${kind}`;
    this.file.picture(`word/${name}`, bytes);
    this.targets.push({ id, type: 'image', target: name });
    return id;
  }
  private graphic(id: string, width: number, height: number): string {
    const number = id.slice(3);
    return `<wp:docPr id="${number}" name="Picture ${number}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${number}" name="Picture ${number}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${width}" cy="${height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;
  }
  private inline(id: string, box: Picture['box'], most: number): string {
    const scale = Math.min(1, most / Math.max(1, box.width));
    const [width, height] = [emu(box.width * scale), emu(box.height * scale)];
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${width}" cy="${height}"/>${this.graphic(id, width, height)}</wp:inline></w:drawing></w:r>`;
  }
  private anchored(id: string, box: Picture['box'], behind: boolean): string {
    const [width, height] = [emu(box.width), emu(box.height)];
    return `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${id.slice(3)}" behindDoc="${behind ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${emu(box.x)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${emu(box.y)}</wp:posOffset></wp:positionV><wp:extent cx="${width}" cy="${height}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>${behind ? '<wp:wrapNone/>' : '<wp:wrapSquare wrapText="bothSides"/>'}${this.graphic(id, width, height)}</wp:anchor></w:drawing></w:r>`;
  }
  /** A page that is one picture: the picture, where the page is. */
  scan(id: string, parts: Parts): void {
    this.body.add(`<w:p><w:pPr>${this.takeBreak()}<w:spacing w:before="0" w:after="0"/></w:pPr>${this.anchored(id, { x: 0, y: 0, width: paper(parts.width), height: paper(parts.height) }, true)}</w:p>`);
  }

  finish(): Uint8Array {
    // The body's own section comes last; Word wants a paragraph after a table that ends a page.
    this.body.add(`<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>${this.section(this.sheet!)}</w:body></w:document>`);
    this.file.put('word/document.xml', this.body);
    this.file.put('word/styles.xml', this.styles(), 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml');
    this.file.put(
      'word/numbering.xml',
      `<w:numbering xmlns:w="${main}"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="\u2022"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/></w:rPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml',
    );
    // Word's layout rules since 2013; with none given it would open the file in its 2007 compatibility mode.
    this.file.put(
      'word/settings.xml',
      `<w:settings xmlns:w="${main}"><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml',
    );
    this.file.put('word/_rels/document.xml.rels', relations(this.targets));
    return this.file.finish('word/document.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml');
  }
  /** A style for each letter size a short paragraph is set in; the ones larger than most of the words are headings. */
  private styles(): string {
    const { body, tall } = this.sizes;
    const ranks = [...tall].filter((size) => size >= body * 1.15).sort((a, b) => b - a);
    const names = new Set<string>();
    const style = (size: number) => {
      const level = ranks.indexOf(size);
      const name = level >= 0 && level < 3 ? `heading ${level + 1}` : level >= 3 ? `Heading text ${size / 2}` : `Text ${size / 2}`;
      names.add(name);
      return `<w:style w:type="paragraph" w:styleId="Size${size}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:qFormat/>${level >= 0 ? `<w:pPr><w:keepNext/><w:outlineLvl w:val="${Math.min(level, 2)}"/></w:pPr>` : ''}</w:style>`;
    };
    return `<w:styles xmlns:w="${main}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="${body}"/><w:szCs w:val="${body}"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${[...tall].sort((a, b) => b - a).map(style).join('')}</w:styles>`;
  }
}

/** Which of these columns an item stands in, by its middle. */
function columnOf(item: Item, columns: readonly Column[]): number {
  const middle = item.kind === 'paragraph' ? (item.column.x + item.column.right) / 2 : item.box.x + item.box.width / 2;
  return Math.max(0, columns.findIndex((column, index) => middle < (columns[index + 1]?.x ?? Infinity) && middle >= (index === 0 ? -Infinity : column.x)));
}
/**
 * The columns side by side that start at `from`, and where they end: read one after another, apart from each other, at
 * most six. Columns that do not fit that are written one under another instead; one column alone is nothing to set side by side.
 */
function columnsFrom(items: readonly Item[], from: number): { columns: Column[]; end: number } | undefined {
  const first = items[from]!;
  if (first.kind !== 'paragraph' || !first.column.part) return undefined;
  const columns: Column[] = [];
  let end = from;
  for (; end < items.length; end++) {
    const item = items[end]!;
    if (item.kind !== 'paragraph') {
      // A picture or a line inside one of the columns belongs to them.
      if (columns.some((column) => item.box.x > column.x - 6 && item.box.x + item.box.width < column.right + 6)) continue;
      break;
    }
    if (!item.column.part) break;
    const last = columns.at(-1);
    if (last && Math.abs(last.x - item.column.x) < 1 && Math.abs(last.right - item.column.right) < 1) continue;
    // Back to the left: these columns are done, and others start under them.
    if (last && item.column.x < last.right - 1) break;
    if (columns.length === 6) break;
    columns.push(item.column);
  }
  while (items[end - 1]!.kind !== 'paragraph') end--;
  return { columns, end };
}

const edge = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="808080"/>`;

/** The height of a paragraph's lines: the PDF's own when there are several, else what the letters take. */
const lineOf = (item: Paragraph) => (item.lines > 1 ? Math.max(item.pitch, item.size) : item.size * 1.17);

/** The page's numbers and foot lines: each alone near the page's foot, clear of what is above it, or under another that is. */
function feetOf(items: readonly Item[], height: number): Set<Item> {
  const feet = new Set<Item>();
  const low = (item: Item): item is Paragraph => item.kind === 'paragraph' && item.top > height * 0.86;
  const least = items.reduce((most, item) => (low(item) ? Math.min(most, item.top) : most), Infinity);
  if (least === Infinity) return feet;
  // The lowest place reached by what starts above each height, worked out once for every foot line.
  const starts = [...items].sort((a, b) => topOf(a) - topOf(b));
  const reached = new Float64Array(starts.length + 1);
  for (const [index, item] of starts.entries()) reached[index + 1] = Math.max(reached[index]!, item.kind === 'paragraph' ? item.bottom : item.box.y + item.box.height);
  for (const item of items) {
    if (item.kind !== 'paragraph' || item.lines > 2 || item.top < height * 0.86 || item.column.part) continue;
    let [from, to] = [0, starts.length];
    while (from < to) {
      const middle = (from + to) >> 1;
      if (topOf(starts[middle]!) < item.top - 1) from = middle + 1;
      else to = middle;
    }
    if (item.top - reached[from]! > 10 || least < item.top) feet.add(item);
  }
  return feet;
}

/** Runs with their first `count` letters taken off. */
function without(runs: readonly Run[], count: number): Run[] {
  const out: Run[] = [];
  for (const run of runs) {
    const text = run.text.slice(count);
    count = Math.max(0, count - run.text.length);
    if (text !== '') out.push({ ...run, text });
  }
  return out;
}
/** A cell's lines, those that go on from the one above together. */
function joined(lines: readonly Line[]): Line[][] {
  const out: Line[][] = [];
  const most = lines.reduce((wide, line) => Math.max(wide, line.right), 0);
  for (const line of lines) {
    const last = out.at(-1)?.at(-1);
    const goesOn = last && line.y - last.y < 1.6 * line.size && Math.abs(line.size - last.size) < 0.6 && !bullet.test(textOf(line)) && most - last.right < 0.25 * (most - Math.min(line.x, last.x)) + 4;
    if (goesOn) out.at(-1)!.push(line);
    else out.push([line]);
  }
  return out;
}
const middling = (lines: readonly Line[], left: number, right: number) => lines.every((line) => Math.abs(line.x - left - (right - line.right)) < 0.1 * (right - left) + 2) && lines.some((line) => line.x - left > 0.1 * (right - left));

/** A table too wide for Word, as a line for each row, a gap between its cells. */
function wideRows(table: Table): Paragraph[] {
  const rows = new Map<number, Run[]>();
  for (const cell of table.cells) for (const line of cell.lines) {
    const runs = rows.get(cell.row) ?? [];
    rows.set(cell.row, runs);
    for (const [place, run] of line.runs.entries()) runs.push(place === 0 && runs.length > 0 ? { ...run, text: `   ${run.text}` } : run);
  }
  return [...rows].map(([row, runs]) => {
    const size = runs.reduce((most, run) => Math.max(most, run.size), 0);
    const column = { x: table.box.x, right: table.box.x + table.box.width, part: false };
    return { kind: 'paragraph', runs, x: column.x, right: column.right, top: table.rows[row]!, bottom: table.rows[row + 1]!, first: 0, lines: 1, pitch: size * 1.2, size, align: 'left', rtl: false, tabs: [], own: [], column };
  });
}

/** Draws a page's pictures: each cut from a drawing of the page, without its words when those are written as words. */
async function pictures(doc: OpenDocument, page: number, parts: Parts, items: readonly Item[], document: Document, tools: EngineTools, spend: (pixels: number) => void): Promise<Map<Picture, { target: string; beside: boolean }>> {
  const made = new Map<Picture, { target: string; beside: boolean }>();
  const all = items.filter((item) => item.kind === 'picture');
  const canvases = (await tools.canvas!()) as JpegCanvasMaker;
  for (const words of [true, false]) {
    const own = all.filter((item) => item.words === words);
    if (own.length === 0) continue;
    spend(Math.min(maxImagePixels, parts.width * parts.height * pictureScale ** 2));
    await doc.paint(page, { scale: pictureScale, maxPixels: maxImagePixels, ...(words ? {} : { keep: withoutWords() }) }, async (drawn, size) => {
      const [x, y] = [size.width / parts.width, size.height / parts.height];
      for (const item of own) {
        const { box } = item;
        const [left, top] = [Math.floor(box.x * x), Math.floor(box.y * y)];
        const [width, height] = [Math.min(size.width, Math.ceil((box.x + box.width) * x)) - left, Math.min(size.height, Math.ceil((box.y + box.height) * y)) - top];
        if (width < 1 || height < 1) continue;
        spend(width * height);
        const cut = canvases.create(width, height);
        try {
          (cut.context as { drawImage(image: unknown, x: number, y: number): void }).drawImage(drawn.canvas, -left, -top);
          // A drawing or a small mark has sharp edges, which a JPG smears.
          const kind = words || width * height < 90_000 ? 'png' : 'jpg';
          const bytes = kind === 'png' ? await canvases.png(cut.canvas) : await canvases.jpeg(cut.canvas, 0.88);
          const beside = items.some((other) => other !== item && !(other.kind === 'paragraph' && other.column.part && (box.x > other.column.right || box.x + box.width < other.column.x)) && topOf(other) < box.y + box.height - 2 && (other.kind === 'paragraph' ? other.bottom : other.box.y + other.box.height) > box.y + 2);
          made.set(item, { target: document.picture(bytes, kind), beside });
        } finally {
          canvases.release(cut.canvas);
        }
      }
    });
  }
  return made;
}
/** The engine, with the limits given; tests pass small ones. */
export function makeRun(most: Partial<typeof limits> = {}): Engine<Options> {
  const held = { ...limits, ...most };
  return async (files, options, onProgress, tools) => {
    const file = files[0];
    if (!file || files.length !== 1) throw new Error('This tool takes one file.');
    const budget = new PartsBudget();
    const document = new Document(new OfficeFile((await tools.fflate!()) as Fflate));
    const canvases = (await tools.canvas!()) as JpegCanvasMaker;
    let pixels = 0;
    const spend = (count: number) => {
      pixels += count;
      if (pixels > held.pixels) throw new OutputTooLarge();
    };
    await eachPage(
      file,
      passwordAt(options),
      tools,
      async (doc, page, pages) => {
        if (pages > held.pages) throw new OutputTooLarge();
        onProgress(pageStep(page, pages));
        const parts = await readParts(doc, page, budget);
        const layout = layoutOf(parts);
        // A scan, and a page whose letters PDF.js cannot read, as it shows: pictures, not words that would be wrong.
        if (layout.scanned || layout.unreadable) {
          if (layout.unreadable) document.words++;
          document.page(parts, { ...layout, items: [] });
          spend(Math.min(maxImagePixels, parts.width * parts.height * pictureScale ** 2));
          const bytes = await doc.paint(page, { scale: pictureScale, maxPixels: maxImagePixels }, (drawn) => canvases.jpeg(drawn.canvas, 0.85));
          document.scan(document.picture(bytes, 'jpg'), parts);
          return;
        }
        document.page(parts, layout);
        document.items(layout, await pictures(doc, page, parts, layout.items, document, tools, spend));
      },
      { fonts: { fontExtraProperties: true } },
    );
    if (document.words === 0) return [];
    return [document.finish()];
  };
}

export const run: Engine<Options> = makeRun();
export const inspect: Inspector = inspectPdf;
