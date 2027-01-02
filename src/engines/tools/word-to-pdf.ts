// Word to PDF (/word-to-pdf): one .docx in, one PDF out on the document's own paper (add-office-to-pdf, design decision
// 8). The document is read by our own bounded readers and set out by our own layout, so lines and pages can break in
// other places than in Word. No macro is run, no field is worked out but page numbers, nothing outside the file is
// fetched, and what Word hides (hidden text, deleted or moved text, comments) is left out.
//
// The body is read one paragraph or table at a time, twice: first for the pictures it uses and its sections' page
// settings, which Word writes after the pages they are for, then for its words.

import type { EngineModule, DeclaredOutcome, Engine, Inspector } from '../types';
import { cropOf, eachElement, emu, inspectOffice, isOn, isSignFont, openOffice, plainSigns, reading, signOf, themeOf, twips, type OfficeFile } from '../ooxml';
import { PdfWriter, safeLink, type PlacedPicture } from '../pdf-draw';
import { Flow, maxColumns, maxNested, stack, type Block, type Cell, type Edge, type Edges, type Inline, type Paragraph, type Row, type Table } from '../text-flow';
import { cellEdges, Lists, paragraphLook, padOf, runLook, Styles, textStyle, type CellEdges, type ParagraphLook, type RunLook, type TableLook } from '../word-styles';
import { child, childrenOf, contentOf, numberOf, under, XmlTooLarge, type XmlNode } from '../xml';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['fflate'], job: ['fflate', 'pdflib'] };
export const outcomes: readonly DeclaredOutcome[] = ['office'];
/** A document has no pages to draw before the job. */
export const thumbnails = 'none';

type Section = { width: number; height: number; top: number; right: number; bottom: number; left: number; header: number; footer: number; follows: boolean; first: boolean; start: number | undefined; parts: Map<string, string> };

const a4 = { width: 595.3, height: 841.9 };
/** What reading an element again counts for, in letters. */
const readCost = 4;

function sectionOf(node: XmlNode | undefined, before: Section | undefined): Section {
  const size = child(node, 'pgSz')?.attributes;
  const margins = child(node, 'pgMar')?.attributes;
  const held = (value: number | undefined, other: number, least: number, most: number) => Math.max(least, Math.min(most, value ?? other));
  const width = held(twips(size?.w), a4.width, 72, 14_400);
  const height = held(twips(size?.h), a4.height, 72, 14_400);
  // Margins never take so much that no word fits between them.
  const side = (value: number | undefined, full: number) => held(value === undefined ? undefined : Math.abs(value), 72, 0, (full - 72 > 0 ? full - 72 : 0) / 2);
  const parts = new Map(before?.parts ?? []);
  for (const name of ['headerReference', 'footerReference'] as const) {
    for (const each of childrenOf(node, name)) {
      // Only the three kinds there are: every section after this one takes them over.
      const kind = each.attributes.type ?? 'default';
      if (each.attributes['r:id'] !== undefined && /^(?:default|first|even)$/.test(kind)) parts.set(`${name[0]} ${kind}`, each.attributes['r:id']);
    }
  }
  const start = numberOf(child(node, 'pgNumType')?.attributes.start);
  return {
    width,
    height,
    top: side(twips(margins?.top), height),
    bottom: side(twips(margins?.bottom), height),
    left: side(twips(margins?.left), width),
    right: side(twips(margins?.right), width),
    header: side(twips(margins?.header) ?? 36, height),
    footer: side(twips(margins?.footer) ?? 36, height),
    follows: child(node, 'type')?.attributes.val === 'continuous',
    first: isOn(child(node, 'titlePg')) ?? false,
    start: start === undefined ? undefined : Math.trunc(start),
    parts,
  };
}

/** A field being read: its instruction, whether its result has begun, and what replaces its result. */
type Field = { code: string; result: boolean; link?: string | undefined; replaced: boolean };
type Numbers = { page: number; pages: number };

/** Turns paragraphs and tables into blocks. One for the body, one for each header, footer and note. */
class Reader {
  private readonly fields: Field[] = [];
  /** Where page breaks fall among the pieces of the paragraph being read. */
  private cuts: number[] = [];
  private previous: { block: Paragraph; style: string | undefined; tight: boolean } | undefined;
  constructor(
    private readonly office: OfficeFile,
    private readonly part: string,
    private readonly styles: Styles,
    private readonly lists: Lists,
    private readonly pictures: ReadonlyMap<string, PlacedPicture>,
    /** Notes named in the words, in order; not given where a note's own words are read, so none is followed twice. */
    private readonly notes: { kind: string; id: string }[] | undefined,
    private readonly numbers?: Numbers,
    private readonly mark = '',
  ) {}

  /** An element's blocks: a paragraph, a table, or what stands in a wrapper. */
  *blocks(node: XmlNode, depth = 0, base?: { run: RunLook; paragraph: ParagraphLook }): Generator<Block> {
    if (node.name === 'p') yield* this.paragraph(node, base);
    else if (node.name === 'tbl') {
      this.previous = undefined;
      const table = this.table(node, depth);
      if (table) yield table;
    } else if (/^(?:sdt|sdtContent|customXml|ins|moveTo|smartTag)$/.test(node.name)) for (const each of contentOf(node)) yield* this.blocks(each, depth, base);
  }

  private *paragraph(node: XmlNode, base: { run: RunLook; paragraph: ParagraphLook } | undefined): Generator<Block> {
    const { styles, lists } = this;
    const own = child(node, 'pPr');
    const styleId = child(own, 'pStyle')?.attributes.val ?? styles.plain('paragraph');
    const style = styles.get(styleId);
    const written = paragraphLook(own, styles.theme);
    const listId = written.list ?? style.paragraph.list;
    const at = written.depth ?? style.paragraph.depth ?? 0;
    const level = lists.level(listId, at);
    const look: ParagraphLook = { ...styles.paragraph, ...base?.paragraph, ...style.paragraph, ...(written.list !== undefined || style.paragraph.left === undefined ? level?.paragraph : {}), ...written };
    const run: RunLook = { ...styles.run, ...base?.run, ...style.run };
    const inlines: Inline[] = [];
    const extra: Block[] = [];
    const hidden = { ...run, ...runLook(child(own, 'rPr'), styles.theme) };
    this.cuts = [];
    for (const each of contentOf(node)) this.inline(each, run, inlines, extra);
    // A paragraph whose end mark is hidden and that shows nothing takes no room.
    const { cuts } = this;
    if (inlines.length === 0 && cuts.length === 0 && hidden.hidden) return;
    const end = textStyle({ ...hidden, hidden: false });
    /** How many pieces the words gave, before a number is put in front of them. */
    let wordPieces = inlines.length;
    if (inlines.length === 0 || inlines.every((inline) => inline.kind === 'break')) {
      inlines.push({ kind: 'text', text: '', style: end });
      wordPieces = inlines.length;
    }
    const rtl = look.rtl ?? false;
    const align = look.align === 'start' || look.align === undefined ? (rtl ? 'right' : 'left') : look.align === 'end' ? (rtl ? 'left' : 'right') : look.align;
    const tight = look.tight ?? false;
    const [left, right] = rtl ? [look.right ?? 0, look.left ?? 0] : [look.left ?? 0, look.right ?? 0];
    const first = look.first ?? 0;
    const block: Paragraph = {
      kind: 'paragraph',
      inlines,
      left,
      right,
      first,
      before: look.before ?? 0,
      after: look.after ?? 0,
      align,
      rtl,
      ...(look.spacing ? { spacing: look.spacing } : {}),
      // A hanging first line has a tab stop where the rest of the paragraph starts.
      tabs: [...(look.tabs ?? []).map((tab) => ({ ...tab, at: tab.at - left })), ...(first < 0 ? [{ at: 0, kind: 'left' as const }] : [])],
      ...(look.shade && look.shade.toUpperCase() !== 'FFFFFF' ? { shade: look.shade } : {}),
      ...(look.edges ? { edges: look.edges } : {}),
      ...(look.keepNext ? { keepNext: true } : {}),
      ...(look.newPage ? { newPage: true } : {}),
    };
    if (level && listId !== undefined) {
      const mark = lists.next(listId, at);
      const markStyle = textStyle({ ...run, underline: false, marked: undefined, ...level.run, hidden: false } as RunLook);
      if (mark !== '') {
        if (first < 0 && !rtl) {
          block.mark = { text: mark, style: markStyle, at: left + first };
          block.first = 0;
        } else if (rtl) block.mark = { text: mark, style: markStyle, at: 0 };
        else inlines.unshift({ kind: 'text', text: mark, style: markStyle }, level.gap === 'tab' ? { kind: 'tab', style: markStyle } : { kind: 'text', text: level.gap === 'space' ? ' ' : '', style: markStyle });
      }
    }
    const before = this.previous;
    // Neighbours of one style that ask for it have no room between them.
    if (before && tight && before.style === styleId) {
      block.before = 0;
      if (before.tight) before.block.after = 0;
    }
    this.previous = { block, style: styleId, tight };
    if (cuts.length === 0) yield block;
    else {
      // Words after a page break are on the next page: the paragraph goes on there.
      const shift = inlines.length - wordPieces;
      let from = 0;
      for (const [index, cut] of [...cuts.map((each) => each + shift), inlines.length].entries()) {
        const part = inlines.slice(from, cut);
        if (index > 0) yield { kind: 'page' };
        if (part.length > 0 || index === 0) yield { ...block, inlines: part.length > 0 ? part : [{ kind: 'text', text: '', style: end }], ...(index > 0 ? { first: 0, mark: undefined } : {}), ...(cut < inlines.length ? { after: 0 } : {}) } as Paragraph;
        from = cut;
      }
      this.previous = undefined;
    }
    if (extra.length > 0) this.previous = undefined;
    yield* extra;
  }

  /** Adds what one piece of a paragraph shows. */
  private inline(node: XmlNode, base: RunLook, out: Inline[], extra: Block[], link?: string): void {
    switch (node.name) {
      case 'r':
        this.run(node, base, out, extra, link);
        return;
      case 'hyperlink': {
        const target = this.office.links(this.part).get(node.attributes['r:id'] ?? '');
        const address = target?.external ? safeLink(target.target) : undefined;
        for (const each of contentOf(node)) this.inline(each, base, out, extra, address ?? link);
        return;
      }
      case 'fldSimple': {
        const number = this.number(node.attributes.instr ?? '');
        if (number === undefined) for (const each of contentOf(node)) this.inline(each, base, out, extra, link);
        else {
          const run = child(node, 'r');
          out.push({ kind: 'text', text: number, style: textStyle({ ...base, ...runLook(child(run, 'rPr'), this.styles.theme) }) });
        }
        return;
      }
      case 'sdt':
      case 'sdtContent':
      case 'smartTag':
      case 'customXml':
      case 'ins':
      case 'moveTo':
      case 'dir':
      case 'bdo':
        for (const each of contentOf(node)) this.inline(each, base, out, extra, link);
        return;
      case 'oMath':
      case 'oMathPara': {
        // An equation's letters, in a row: what it looked like is not kept.
        const text = equationText(node);
        if (text !== '') out.push({ kind: 'text', text, style: textStyle({ ...base, italic: true }) });
        return;
      }
      default:
    }
  }

  /** A page number field's number, where numbers are known. */
  private number(code: string): string | undefined {
    const name = /^\s*(PAGE|NUMPAGES|SECTIONPAGES)\b/i.exec(code.slice(0, 200))?.[1]?.toUpperCase();
    return !name || !this.numbers ? undefined : String(name === 'PAGE' ? this.numbers.page : this.numbers.pages);
  }

  private run(node: XmlNode, base: RunLook, out: Inline[], extra: Block[], outer: string | undefined): void {
    const { styles, fields } = this;
    const own = child(node, 'rPr');
    const named = child(own, 'rStyle')?.attributes.val;
    const look: RunLook = { ...base, ...(named === undefined ? {} : styles.get(named).run), ...runLook(own, styles.theme) };
    let style = textStyle(look);
    const say = (text: string) => {
      if (look.hidden || fields.some((field) => !field.result || field.replaced)) return;
      const link = outer ?? fields.find((field) => field.link)?.link;
      if (link && style.link !== link) style = { ...style, link };
      out.push({ kind: 'text', text: look.capitals ? text.toUpperCase() : text, style });
    };
    for (const each of contentOf(node)) {
      switch (each.name) {
        case 't':
          if (!look.hidden) say(plainSigns(each.text, look.font));
          break;
        case 'tab':
        case 'ptab':
          if (!look.hidden && !fields.some((field) => !field.result || field.replaced)) out.push({ kind: 'tab', style });
          break;
        case 'br':
          if (look.hidden) break;
          if (each.attributes.type === 'page' || each.attributes.type === 'column') this.cuts.push(out.length);
          else out.push({ kind: 'break' });
          break;
        case 'cr':
          out.push({ kind: 'break' });
          break;
        case 'noBreakHyphen':
          say('-');
          break;
        case 'sym': {
          const code = parseInt(each.attributes.char ?? '', 16);
          if (code > 0 && code < 0x10000) say(isSignFont(each.attributes.font) ? signOf(String.fromCharCode(code)) : String.fromCharCode(code));
          break;
        }
        case 'fldChar': {
          const kind = each.attributes.fldCharType;
          if (kind === 'begin' && fields.length < 32) fields.push({ code: '', result: false, replaced: false });
          const field = fields.at(-1);
          if (!field) break;
          if (kind === 'separate' || kind === 'end') {
            if (!field.result) {
              field.result = true;
              const number = this.number(field.code);
              if (number !== undefined) {
                say(number);
                field.replaced = true;
              }
              const address = /^\s*HYPERLINK\s+"([^"]{1,2048})"/i.exec(field.code)?.[1];
              if (address) field.link = safeLink(address);
            }
            if (kind === 'end') fields.pop();
          }
          break;
        }
        case 'instrText': {
          const field = fields.at(-1);
          if (field && !field.result) field.code = (field.code + each.text).slice(0, 4096);
          break;
        }
        case 'footnoteReference':
        case 'endnoteReference':
          if (this.notes && each.attributes.id !== undefined && !look.hidden) {
            this.notes.push({ kind: each.name.slice(0, each.name.indexOf('note')), id: each.attributes.id });
            out.push({ kind: 'text', text: String(this.notes.length), style: textStyle({ ...look, raise: 'up' }) });
          }
          break;
        case 'footnoteRef':
        case 'endnoteRef':
          out.push({ kind: 'text', text: this.mark, style: textStyle({ ...look, raise: 'up' }) });
          break;
        case 'drawing':
        case 'pict':
        case 'object':
          if (!look.hidden) this.drawing(each, out, extra);
          break;
        default:
      }
    }
  }

  /** The pictures of a drawing, where its paragraph is, and the words in its boxes after it. */
  private drawing(node: XmlNode, out: Inline[], extra: Block[]): void {
    const holder = child(node, 'inline') ?? child(node, 'anchor');
    if (/^(?:1|true)$/.test(child(holder, 'docPr')?.attributes.hidden ?? '')) return;
    const outside = child(holder, 'extent')?.attributes;
    const boxes: XmlNode[] = [];
    const found: { node: XmlNode; width: number; height: number; id: string | undefined }[] = [];
    const waiting = contentOf(node).reverse();
    const unshown = (each: XmlNode) => each.children.some((part) => isHidden(part) || (part.name.startsWith('nv') && part.children.some(isHidden))) || /(?:^|;)\s*visibility:\s*hidden/i.test((each.attributes.style ?? '').slice(0, 2000));
    /** The last older drawing's own style, which gives its picture's size. */
    let waitingStyle: string | undefined;
    while (waiting.length > 0) {
      const each = waiting.pop()!;
      if (drawnParts.has(each.name) && unshown(each)) continue;
      if (each.name === 'txbxContent') {
        boxes.push(each);
        continue;
      }
      if (each.name === 'pic') {
        const fill = child(each, 'blipFill');
        const size = child(child(child(each, 'spPr'), 'xfrm'), 'ext')?.attributes;
        found.push({ node: fill ?? each, width: emu(size?.cx), height: emu(size?.cy), id: child(fill, 'blip')?.attributes['r:embed'] });
        continue;
      }
      if (each.name === 'imagedata') {
        const size = (name: string) => numberOf(new RegExp(`(?:^|;)\\s*${name}:\\s*([\\d.]+)pt`).exec((waitingStyle ?? '').slice(0, 2000))?.[1]);
        found.push({ node: each, width: size('width') ?? 0, height: size('height') ?? 0, id: each.attributes['r:id'] });
        continue;
      }
      if (each.name === 'shape' || each.name === 'rect') waitingStyle = each.attributes.style;
      for (const inside of contentOf(each).reverse()) waiting.push(inside);
    }
    for (const each of found) {
      const picture = each.id === undefined ? undefined : this.pictures.get(each.id);
      if (!picture) continue;
      if (found.length === 1 && outside) Object.assign(each, { width: emu(outside.cx), height: emu(outside.cy) });
      const natural = { width: picture.width * 0.75, height: picture.height * 0.75 };
      const width = each.width > 0.5 ? each.width : natural.width;
      const height = each.height > 0.5 ? each.height : (natural.height * width) / natural.width;
      const crop = cropOf(each.node);
      // Never taller than most of a page: its width follows.
      const shrink = Math.min(1, 640 / height);
      out.push({ kind: 'picture', picture: crop ? { ...picture, crop } : picture, width: width * shrink, height: height * shrink });
    }
    for (const box of boxes) for (const each of contentOf(box)) for (const block of new Reader(this.office, this.part, this.styles, this.lists, this.pictures, this.notes, this.numbers).blocks(each, maxNested - 1)) extra.push(block);
  }

  private table(node: XmlNode, depth: number): Table | undefined {
    const { styles } = this;
    const own = child(node, 'tblPr');
    const style = styles.get(child(own, 'tblStyle')?.attributes.val ?? styles.plain('table')).table;
    const edges: CellEdges = { ...style?.edges, ...cellEdges(child(own, 'tblBorders')) };
    const pad = { top: 0, right: 5.4, bottom: 0, left: 5.4, ...style?.pad, ...padOf(child(own, 'tblCellMar')) };
    const wanted = child(own, 'tblLook')?.attributes;
    const bits = parseInt(wanted?.val ?? '04A0', 16) || 0;
    const on = (name: string, bit: number) => (wanted?.[name] === undefined ? (bits & bit) !== 0 : wanted[name] === '1' || wanted[name] === 'true');
    const look = { firstRow: on('firstRow', 0x20), lastRow: on('lastRow', 0x40), firstCol: on('firstColumn', 0x80), lastCol: on('lastColumn', 0x100), rows: !on('noHBand', 0x200), columns: !on('noVBand', 0x400) };
    const rows: XmlNode[] = [];
    const gather = (holder: XmlNode, name: string, into: XmlNode[], depth = 0) => {
      for (const each of contentOf(holder)) {
        if (each.name === name) into.push(each);
        else if (depth < 8 && /^(?:sdt|sdtContent|customXml|ins)$/.test(each.name)) gather(each, name, into, depth + 1);
      }
    };
    gather(node, 'tr', rows);
    const shown = rows.filter((row) => !isOn(child(child(row, 'trPr'), 'hidden')) && !child(child(row, 'trPr'), 'del'));
    let columns = childrenOf(child(node, 'tblGrid'), 'gridCol').slice(0, maxColumns).map((each) => Math.max(0, twips(each.attributes.w) ?? 0));
    type Place = { node: XmlNode; column: number; span: number; joins: 'no' | 'starts' | 'goes on' };
    const places = shown.map((row) => {
      const cells: XmlNode[] = [];
      gather(row, 'tc', cells);
      const skip = Math.trunc(numberOf(child(child(row, 'trPr'), 'gridBefore')?.attributes.val) ?? 0);
      let column = Math.max(0, Math.min(maxColumns, skip));
      return cells.slice(0, maxColumns).map((cell): Place => {
        const settings = child(cell, 'tcPr');
        const span = Math.max(1, Math.min(maxColumns, Math.trunc(numberOf(child(settings, 'gridSpan')?.attributes.val) ?? 1)));
        const join = child(settings, 'vMerge');
        const place: Place = { node: cell, column, span, joins: !join ? 'no' : join.attributes.val === 'restart' ? 'starts' : 'goes on' };
        column += span;
        return place;
      });
    });
    const count = Math.min(maxColumns, Math.max(columns.length, ...places.map((row) => Math.min(maxColumns, (row.at(-1)?.column ?? 0) + (row.at(-1)?.span ?? 1)))));
    if (!(count > 0) || shown.length === 0) return undefined;
    if (columns.length < count || columns.every((each) => each < 1)) {
      // No widths given: the cells' own, else the page shared out.
      const widths = Array.from({ length: count }, () => 0);
      for (const row of places.slice(0, 200)) for (const place of row) if (place.span === 1) widths[place.column] = Math.max(widths[place.column]!, twips(child(child(place.node, 'tcPr'), 'tcW')?.attributes.w) ?? 0);
      columns = widths.map((each, index) => (columns[index]! > 1 ? columns[index]! : each > 1 && each < 1500 ? each : 450 / count));
    }
    /** How many rows a cell that starts a join covers: counted from the last row up, so each place is looked at once. */
    const covers = new Map<Place, number>();
    const below = new Map<number, number>();
    for (let index = places.length - 1; index >= 0; index--) {
      const seen = new Map<number, number>();
      for (const place of places[index]!) {
        if (place.joins === 'goes on') seen.set(place.column, (below.get(place.column) ?? 0) + 1);
        else if (place.joins === 'starts') covers.set(place, (below.get(place.column) ?? 0) + 1);
      }
      below.clear();
      for (const [column, rowsBelow] of seen) below.set(column, rowsBelow);
    }
    const made = shown.map((node, index): Row => {
      const settings = child(node, 'trPr');
      const first = look.firstRow && index === 0;
      const last = look.lastRow && index === shown.length - 1;
      const band = (index - (look.firstRow ? 1 : 0)) % 2 === 0 ? 'band1Horz' : 'band2Horz';
      const cells = places[index]!.filter((place) => place.joins !== 'goes on' || index === 0).map((place): Cell => {
        const settings = child(place.node, 'tcPr');
        const names = [...(look.rows && !first && !last ? [band] : []), ...(look.columns ? [(place.column - (look.firstCol ? 1 : 0)) % 2 === 0 ? 'band1Vert' : 'band2Vert'] : []), ...(look.lastCol && place.column + place.span >= count ? ['lastCol'] : []), ...(look.firstCol && place.column === 0 ? ['firstCol'] : []), ...(last ? ['lastRow'] : []), ...(first ? ['firstRow'] : [])];
        const extras = names.map((name) => style?.parts.get(name)).filter((each): each is TableLook => each !== undefined);
        const all: CellEdges = Object.assign({}, edges, ...extras.map((each) => each.edges));
        const ownEdges = cellEdges(child(settings, 'tcBorders'));
        const inside = (edge: Edge | null | undefined, inner: Edge | null | undefined, outer: boolean) => (outer ? edge : inner);
        const pick = (name: 'top' | 'bottom' | 'left' | 'right', inner: 'insideH' | 'insideV', outer: boolean) => (ownEdges[name] !== undefined ? ownEdges[name] : inside(all[name], all[inner], outer)) ?? undefined;
        const drawn: Edges = {};
        for (const [name, edge] of [
          ['top', pick('top', 'insideH', index === 0)],
          ['bottom', pick('bottom', 'insideH', index + (covers.get(place) ?? 1) >= shown.length)],
          ['left', pick('left', 'insideV', place.column === 0)],
          ['right', pick('right', 'insideV', place.column + place.span >= count)],
        ] as const) if (edge) drawn[name] = edge;
        const shade = child(settings, 'shd') ? runLook({ name: 'rPr', attributes: {}, text: '', children: [child(settings, 'shd')!] }, styles.theme).marked : (extras.findLast((each) => each.shade)?.shade ?? style?.shade);
        const base = { run: Object.assign({}, style?.run, ...extras.map((each) => each.run)) as RunLook, paragraph: Object.assign({}, style?.paragraph, ...extras.map((each) => each.paragraph)) as ParagraphLook };
        const blocks: Block[] = [];
        this.previous = undefined;
        const taken = child(settings, 'cellDel') !== undefined;
        for (const each of taken ? [] : contentOf(place.node)) for (const block of this.blocks(each, depth + 1, base)) blocks.push(block);
        this.previous = undefined;
        const across = child(settings, 'vAlign')?.attributes.val;
        return {
          column: place.column,
          span: place.span,
          rows: covers.get(place) ?? 1,
          blocks,
          edges: drawn,
          pad: { ...pad, ...padOf(child(settings, 'tcMar')) },
          ...(shade && shade.toUpperCase() !== 'FFFFFF' ? { shade } : {}),
          across: across === 'center' ? 'middle' : across === 'bottom' ? 'bottom' : 'top',
        };
      });
      const least = twips(child(settings, 'trHeight')?.attributes.val);
      return { cells, ...(least ? { least: Math.max(0, Math.min(1000, least)) } : {}), ...(isOn(child(settings, 'tblHeader')) ? { header: true } : {}) };
    });
    const align = child(own, 'jc')?.attributes.val;
    const indent = twips(child(own, 'tblInd')?.attributes.w) ?? 0;
    return { kind: 'table', columns, rows: made, left: align === 'center' || align === 'right' || align === 'end' ? 0 : Math.max(-20, Math.min(400, indent - (depth === 0 ? pad.left : 0))), after: 0, ...(align === 'center' ? { align: 'centre' as const } : align === 'right' || align === 'end' ? { align: 'right' as const } : {}) };
  }
}

/** The pictures a part uses, put in the PDF, by the ids the part names them with. */
async function picturesOf(office: OfficeFile, writer: PdfWriter, part: string, ids: ReadonlySet<string>): Promise<Map<string, PlacedPicture>> {
  const pictures = new Map<string, PlacedPicture>();
  for (const id of ids) {
    const picture = await office.picture(writer, part, id);
    if (picture) pictures.set(id, picture);
  }
  return pictures;
}

/** What a drawing is made of: a group, a shape or a picture, newer or older. */
const drawnParts = new Set(['wgp', 'grpSp', 'wsp', 'pic', 'graphicFrame', 'group', 'shape', 'rect', 'roundrect', 'oval', 'line', 'polyline']);
/** Whether a shape's own name part says it is hidden. */
const isHidden = (node: XmlNode) => node.name === 'cNvPr' && /^(?:1|true)$/.test(node.attributes.hidden ?? '');

/** An equation's letters in order, without those deleted with changes tracked or marked hidden. */
function equationText(node: XmlNode): string {
  const waiting = [node];
  let text = '';
  while (waiting.length > 0) {
    const each = waiting.pop()!;
    if (each.name === 'del' || each.name === 'moveFrom' || (each.name === 'r' && each.children.some((part) => part.name === 'rPr' && isOn(child(part, 'vanish'))))) continue;
    if (each.name === 't') text += each.text;
    for (let place = each.children.length - 1; place >= 0; place--) waiting.push(each.children[place]!);
  }
  return text;
}

/** Most pictures a part may name. */
const maxPictures = 2_000;
const pictureNames = new Set(['blip', 'imagedata', 'sectPr']);

function pictureId(node: XmlNode): string | undefined {
  return node.attributes['r:embed'] ?? node.attributes['r:id'] ?? node.attributes['r:link'];
}

export function makeRun(most?: number): Engine<Record<string, unknown>> {
  return (files, _options, onProgress, tools) =>
    reading(async () => {
      const file = files[0];
      if (!file || files.length !== 1) throw new Error('This tool takes one file.');
      onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
      const office = await openOffice(file, tools);
      if (office?.kind !== 'word') throw new Error('The file is not a Word document.');
      const { main } = office;
      const body = office.text(main);
      if (body === undefined) throw new Error('The document has no words part.');
      const tree = (kind: string) => {
        const part = office.linked(main, kind);
        return part === undefined ? undefined : office.tree(part);
      };
      const theme = themeOf(tree('theme'));
      const styles = new Styles(tree('styles'), theme);
      const lists = new Lists(tree('numbering'), theme);
      const evenOdd = isOn(child(tree('settings'), 'evenAndOddHeaders')) ?? false;

      const writer = await PdfWriter.open(tools, file.length, most);
      const ids = new Set<string>();
      const sections: Section[] = [];
      eachElement(body, pictureNames, office.budget, (node) => {
        if (node.name === 'sectPr') {
          if (sections.length >= 5_000) throw new XmlTooLarge();
          sections.push(sectionOf(node, sections.at(-1)));
        } else {
          const id = pictureId(node);
          if (id !== undefined && ids.size < maxPictures) ids.add(id);
        }
      });
      if (sections.length === 0) sections.push(sectionOf(undefined, undefined));
      const pictures = await picturesOf(office, writer, main, ids);
      onProgress({ stage: 'writing', percent: 20 });

      // Headers and footers are read once, and set out again for each page only when they hold a page number.
      type PageEdge = { size: number; part: string; nodes: readonly XmlNode[]; numbered: boolean; pictures: ReadonlyMap<string, PlacedPicture>; made: Map<number, ReturnType<typeof stack>>; heights: Map<number, number> };
      const edges = new Map<string, PageEdge>();
      for (const id of new Set(sections.flatMap((section) => [...section.parts.values()]))) {
        const link = office.links(main).get(id);
        const root = link && !link.external ? office.tree(link.target) : undefined;
        if (!root) continue;
        const found = new Set<string>();
        let numbered = false;
        let size = 0;
        for (const node of under(root)) {
          size += 1 + Object.keys(node.attributes).length + node.text.length / readCost;
          if (pictureNames.has(node.name)) {
            const picture = pictureId(node);
            if (picture !== undefined && found.size < maxPictures) found.add(picture);
          } else if ((node.name === 'instrText' && /PAGES?\b/i.test(node.text.slice(0, 200))) || (node.name === 'fldSimple' && /PAGES?\b/i.test((node.attributes.instr ?? '').slice(0, 200)))) numbered = true;
        }
        edges.set(id, { size, part: link!.target, nodes: contentOf(root), numbered, pictures: await picturesOf(office, writer, link!.target, found), made: new Map(), heights: new Map() });
      }
      const setOut = (edge: PageEdge, width: number, numbers: Numbers) => {
        const known = edge.numbered ? undefined : edge.made.get(width);
        if (known) return known;
        // One with a page number is read again for every page.
        writer.charge(edge.size * readCost);
        const reader = new Reader(office, edge.part, styles, new Lists(undefined, theme), edge.pictures, undefined, numbers);
        const made = stack(writer, edge.nodes.flatMap((node) => [...reader.blocks(node, maxNested - 2)]), width);
        if (!edge.numbered) edge.made.set(width, made);
        return made;
      };
      const heightOf = (edge: PageEdge, width: number) => {
        const known = edge.heights.get(width);
        if (known !== undefined) return known;
        const { height } = setOut(edge, width, { page: 1, pages: 1 });
        edge.heights.set(width, height);
        return height;
      };

      type Sheet = { section: Section; number: number; first: boolean };
      const sheets: Sheet[] = [];
      let at = 0;
      let firstOfSection = true;
      const edgeFor = (sheet: Sheet, which: 'h' | 'f') => {
        const { section, number, first } = sheet;
        const kind = section.first && first ? 'first' : evenOdd && number % 2 === 0 ? 'even' : 'default';
        return edges.get(section.parts.get(`${which} ${kind}`) ?? '');
      };
      const flow = new Flow(writer, () => {
        const section = sections[Math.min(at, sections.length - 1)]!;
        const number = firstOfSection && section.start !== undefined ? section.start : (sheets.at(-1)?.number ?? 0) + 1;
        const sheet: Sheet = { section, number, first: firstOfSection };
        firstOfSection = false;
        sheets.push(sheet);
        writer.page(section.width, section.height);
        const width = section.width - section.left - section.right;
        // A tall header or footer takes its room from the words, never more than a third of the page each.
        const tall = (which: 'h' | 'f') => {
          const edge = edgeFor(sheet, which);
          return edge ? Math.min(section.height / 3, heightOf(edge, width)) : 0;
        };
        const top = Math.max(section.top, tall('h') > 0 ? section.header + tall('h') : 0);
        const bottom = section.height - Math.max(section.bottom, tall('f') > 0 ? section.footer + tall('f') : 0);
        return { x: section.left, width, top, bottom: Math.max(top + 36, bottom) };
      });

      const notes: { kind: string; id: string }[] = [];
      const reader = new Reader(office, main, styles, lists, pictures, notes);
      let any = pictures.size > 0;
      let waiting: Block | undefined;
      const place = (block: Block | undefined) => {
        // One block waits, as the next may take away the room between them.
        if (waiting) flow.add([waiting]);
        waiting = block;
      };
      const nextSection = () => {
        place(undefined);
        const next = sections[at + 1];
        const now = sections[at]!;
        at++;
        firstOfSection = true;
        if (next && !(next.follows && next.width === now.width && next.height === now.height)) flow.end();
        else firstOfSection = false;
      };
      let total = 0;
      eachElement(body, new Set(['p', 'tbl', 'sdt', 'customXml']), office.budget, (node) => {
        for (const block of reader.blocks(node)) {
          if (!any && (block.kind === 'table' || (block.kind === 'paragraph' && block.inlines.some((inline) => inline.kind === 'picture' || (inline.kind === 'text' && inline.text.trim() !== ''))))) any = true;
          place(block);
        }
        if (node.name === 'p' && child(child(node, 'pPr'), 'sectPr')) nextSection();
        if (++total % 200 === 0) onProgress({ stage: 'writing', percent: Math.min(80, 20 + total / 200) });
      });
      place(undefined);
      if (!any) return [];

      if (notes.length > 0) {
        const roots = new Map<string, Map<string, XmlNode>>();
        for (const kind of ['foot', 'end']) {
          const root = notes.some((note) => note.kind === kind) ? tree(`${kind}notes`) : undefined;
          roots.set(kind, new Map(childrenOf(root, `${kind}note`).map((each) => [each.attributes.id ?? '', each])));
        }
        flow.add([{ kind: 'rule', before: 14, after: 4 }]);
        const written = new Set<string>();
        for (const [index, note] of notes.entries()) {
          const node = roots.get(note.kind)?.get(note.id);
          const key = `${note.kind} ${note.id}`;
          if (!node || written.has(key)) continue;
          written.add(key);
          const part = office.linked(main, `${note.kind}notes`)!;
          const inside = new Reader(office, part, styles, lists, new Map(), undefined, undefined, String(index + 1));
          for (const each of contentOf(node)) flow.add(inside.blocks(each, maxNested - 2));
        }
      }
      flow.end();
      if (sheets.length === 0) return [];
      onProgress({ stage: 'writing', percent: 85 });

      for (const [index, sheet] of sheets.entries()) {
        const header = edgeFor(sheet, 'h');
        const footer = edgeFor(sheet, 'f');
        if (!header && !footer) continue;
        const { section, number } = sheet;
        const width = section.width - section.left - section.right;
        const numbers = { page: number, pages: sheets.length };
        writer.reopen(index + 1);
        if (header) setOut(header, width, numbers).draw(section.left, section.header);
        if (footer) {
          const made = setOut(footer, width, numbers);
          made.draw(section.left, Math.max(section.height / 2, section.height - section.footer - made.height));
        }
      }
      const bytes = await writer.save();
      onProgress({ stage: 'writing', percent: 100 });
      return [bytes];
    });
}

export const run: Engine<Record<string, unknown>> = makeRun();
export const inspect: Inspector = (file, _password, tools) => inspectOffice(file, 'word', tools);
