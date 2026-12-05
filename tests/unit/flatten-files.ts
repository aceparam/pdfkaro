// A field-heavy form written by hand, for Flatten PDF's timing test (tests/e2e/performance.spec.ts) and its measurements,
// and the crafted files for the full names qpdf builds (fix-flatten-full-names), used by the unit and end-to-end tests.
// Its own small writer, with no import that needs Node's module paths, so the end-to-end tests can load it (Node's own
// zlib and the site's fflate, for the field-drawing shapes of fix-field-drawing-reads, load there too).

import { deflateRawSync, deflateSync } from 'node:zlib';
import { Zlib } from 'fflate';

/** A stream object's body, with its content as it is. */
const stream = (content: string, dict = '') => `<< /Length ${Buffer.byteLength(content, 'latin1')} ${dict} >>\nstream\n${content}\nendstream`;

/** A PDF written by hand from object bodies: `bodies[0]` is object 1, the catalog. */
function pdf(bodies: readonly string[]): Uint8Array {
  const parts: string[] = ['%PDF-1.7\n'];
  const offsets: number[] = [];
  let size = parts[0]!.length;
  bodies.forEach((body, index) => {
    offsets[index + 1] = size;
    const text = `${index + 1} 0 obj\n${body}\nendobj\n`;
    parts.push(text);
    size += Buffer.byteLength(text, 'latin1');
  });
  const count = bodies.length + 1;
  let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let n = 1; n < count; n++) table += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  parts.push(table, `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF\n`);
  return new Uint8Array(Buffer.from(parts.join(''), 'latin1'));
}

/**
 * A form of `pages` pages with `perPage` one-line text fields on each, every field its own widget with a short value,
 * asking readers to draw them (performance.spec.ts and the measurements).
 */
export function fieldsFile(pages: number, perPage: number): Uint8Array {
  const pageIds = Array.from({ length: pages }, (_, n) => 5 + n);
  const firstWidget = 5 + pages;
  const widgetIds = (page: number) => Array.from({ length: perPage }, (_, k) => firstWidget + page * perPage + k);
  const bodies = [
    `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${pageIds.flatMap((_, page) => widgetIds(page)).map((id) => `${id} 0 R`).join(' ')}] /DR << /Font << /Helv 3 0 R >> >> /DA (/Helv 0 Tf 0 g) /NeedAppearances true >> >>`,
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    stream('BT /F1 10 Tf 20 820 Td (A page of fields) Tj ET'),
  ];
  for (let page = 0; page < pages; page++) {
    bodies.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 3 0 R >> >> /Annots [${widgetIds(page).map((id) => `${id} 0 R`).join(' ')}] >>`);
  }
  for (let page = 0; page < pages; page++) {
    for (let k = 0; k < perPage; k++) {
      const y = 20 + (k % 50) * 15;
      const x = 20 + Math.floor(k / 50) * 140;
      bodies.push(`<< /Type /Annot /Subtype /Widget /FT /Tx /T (p${page}f${k}) /V (Value ${page}.${k}) /DA (/Helv 9 Tf 0 g) /Rect [${x} ${y} ${x + 130} ${y + 13}] /P ${pageIds[page]} 0 R /F 4 >>`);
    }
  }
  return pdf(bodies);
}

// ---------------------------------------------------------------------------
// Crafted files for the full names qpdf builds when it flattens (fix-flatten-full-names, task 2.1). Built in the test,
// never committed as fixtures.

/** What a crafted file gives qpdf to flatten beside its long-named node. */
export type FlattenedKind = 'drawn-widget' | 'asks-drawing' | 'square';

/** A filled box drawing, for a widget or a square. */
const box = () => stream('1 0 0 rg 0 0 100 20 re f', '/Type /XObject /Subtype /Form /BBox [0 0 100 20]');

/** A text string of `units` characters: Latin `n`s, or (`utf16`) UTF-16 with a byte order mark, 中 repeated. */
const longString = (units: number, utf16 = false) => (utf16 ? `<FEFF${'4E2D'.repeat(units)}>` : `(${'n'.repeat(units)})`);

/**
 * One page: 1 catalog, 2 pages, 3 the page, 4 the font /Helv, 5 the page's text, 6 what qpdf flattens (`kind`: a text
 * field with its own drawing, a text field with a value asking readers to draw it, or a drawn square that is not a
 * field), 7 its drawing; `objects` are objects 8 on. `fields` are added to /AcroForm /Fields after the field 6 (when it is one).
 */
function crafted(kind: FlattenedKind, fields: string, objects: readonly string[], annots = '6 0 R'): Uint8Array {
  const need = kind === 'asks-drawing' ? '/NeedAppearances true' : '';
  const ownField = kind === 'square' ? '' : '6 0 R ';
  const flattened =
    kind === 'square'
      ? '<< /Type /Annot /Subtype /Square /Rect [10 10 110 30] /F 4 /AP << /N 7 0 R >> >>'
      : kind === 'drawn-widget'
        ? '<< /Type /Annot /Subtype /Widget /FT /Tx /T (f) /V (v) /DA (/Helv 12 Tf 0 g) /Rect [20 20 200 44] /P 3 0 R /F 4 /AP << /N 7 0 R >> >>'
        : '<< /Type /Annot /Subtype /Widget /FT /Tx /T (f) /V (v) /DA (/Helv 12 Tf 0 g) /Rect [20 20 200 44] /P 3 0 R /F 4 >>';
  return pdf([
    `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${ownField}${fields}] /DR << /Font << /Helv 4 0 R >> >> /DA (/Helv 0 Tf 0 g) ${need} >> >>`,
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> /Annots [${annots}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    stream('BT /F1 12 Tf 20 270 Td (Page text) Tj ET'),
    flattened,
    box(),
    ...objects,
  ]);
}

/**
 * A node in /Fields (object 8) holding a /T of `units` characters over `kids` kids that are not widgets (objects 9 on,
 * each with its own short /T), beside what qpdf flattens (`kind`). `sharedString`: the long /T is one indirect string,
 * and each kid's own /T points to it too. `utf16`: the long /T is a UTF-16 string.
 */
export function sharedLongName(units: number, kids: number, kind: FlattenedKind, options: { sharedString?: boolean; utf16?: boolean } = {}): Uint8Array {
  const { sharedString = false, utf16 = false } = options;
  const stringId = 9 + kids;
  const name = sharedString ? `${stringId} 0 R` : longString(units, utf16);
  const objects = [`<< /T ${name} /Kids [${Array.from({ length: kids }, (_, n) => `${9 + n} 0 R`).join(' ')}] >>`];
  for (let n = 0; n < kids; n++) objects.push(`<< /Parent 8 0 R /T ${sharedString ? `${stringId} 0 R` : `(k${n})`} >>`);
  if (sharedString) objects.push(longString(units, utf16));
  return crafted(kind, '8 0 R', objects);
}

/**
 * `kids` field nodes in /Fields (objects 9 on) that are not widgets, each with its own short /T and a /Parent given inline
 * (a direct dictionary `<< /T (x) /Parent 8 0 R >>`), above which object 8 holds a /T of `units` characters. qpdf's
 * naming climbs through the inline parent to the long name (stage 2, code review).
 */
export function inlineParents(units: number, kids: number): Uint8Array {
  const objects = [`<< /T ${longString(units)} >>`];
  for (let n = 0; n < kids; n++) objects.push(`<< /T (k${n}) /Parent << /T (x) /Parent 8 0 R >> >>`);
  return crafted('drawn-widget', Array.from({ length: kids }, (_, n) => `${9 + n} 0 R`).join(' '), objects);
}

/**
 * `widgets` text widgets with their own drawing listed on the page (objects 9 on), not reached from /Fields, under one
 * parent (object 8) whose /T has `units` characters and which /Fields does not list.
 */
export function orphanWidgets(units: number, widgets: number): Uint8Array {
  const ids = Array.from({ length: widgets }, (_, n) => `${9 + n} 0 R`).join(' ');
  const objects = [`<< /T ${longString(units)} /Kids [${ids}] >>`];
  for (let n = 0; n < widgets; n++) objects.push(`<< /Type /Annot /Subtype /Widget /Parent 8 0 R /FT /Tx /T (w${n}) /DA (/Helv 12 Tf 0 g) /Rect [20 50 200 74] /P 3 0 R /F 4 /AP << /N 7 0 R >> >>`);
  return crafted('drawn-widget', '', objects, `6 0 R ${ids}`);
}

/**
 * A /Kids chain `depth` levels deep below /Fields (objects 8 on, the first listed in /Fields), with no /Parent keys, its
 * deepest node holding a /T of `units` characters.
 */
export function deepKids(depth: number, units = 65_536): Uint8Array {
  const objects: string[] = [];
  for (let level = 1; level <= depth; level++) {
    const own = level === depth ? longString(units) : `(d${level})`;
    objects.push(level < depth ? `<< /T ${own} /Kids [${8 + level} 0 R] >>` : `<< /T ${own} >>`);
  }
  return crafted('drawn-widget', '8 0 R', objects);
}

/** A node in /Fields (object 8) whose /Parent chain is `nodes` nodes long (objects 9 on). */
export function longParents(nodes: number): Uint8Array {
  const objects = ['<< /T (leaf) /Parent 9 0 R >>'];
  for (let n = 0; n < nodes; n++) objects.push(n < nodes - 1 ? `<< /T (p${n}) /Parent ${10 + n} 0 R >>` : `<< /T (p${n}) >>`);
  return crafted('drawn-widget', '8 0 R', objects);
}

/** Two field nodes that are not widgets (objects 8 and 9), each the other's /Parent, both listed in /Fields. */
export function parentLoop(): Uint8Array {
  return crafted('drawn-widget', '8 0 R 9 0 R', ['<< /T (a) /Parent 9 0 R >>', '<< /T (b) /Parent 8 0 R >>']);
}

/**
 * One direct widget dictionary with its own drawing, under a node in /Fields whose /T has `units` characters, in one
 * /Annots array that `listings` pages share (one entry a page, so far under 1,000 entries a page). `inlineParent`: the
 * widget's /Parent is a dictionary given inline, whose own /Parent is the long-named node.
 */
export function directWidgets(listings: number, units = 512 * 1024, inlineParent = false): Uint8Array {
  const pageIds = Array.from({ length: listings }, (_, n) => `${8 + n} 0 R`);
  const bodies = [
    '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R] /DR << /Font << /Helv 4 0 R >> >> /DA (/Helv 0 Tf 0 g) >> >>',
    `<< /Type /Pages /Kids [${pageIds.join(' ')}] /Count ${listings} >>`,
    `[<< /Type /Annot /Subtype /Widget /Parent ${inlineParent ? '<< /T (x) /Parent 6 0 R >>' : '6 0 R'} /FT /Tx /T (w) /DA (/Helv 12 Tf 0 g) /Rect [20 20 200 44] /F 4 /AP << /N 7 0 R >> >>]`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    stream('BT /F1 12 Tf 20 270 Td (Page text) Tj ET'),
    `<< /T ${longString(units)} >>`,
    box(),
  ];
  for (let n = 0; n < listings; n++) bodies.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> /Annots 3 0 R >>');
  return pdf(bodies);
}

/**
 * A form of `fields` text fields with their own (shared) drawing, 1,000 a page, named as an office form names them:
 * `topmostSubform[0]` (or `top`), then `Page1[0]` and so on, then `f0[0]` and so on. Every other field is a field node
 * with one widget kid (4 levels to the widget); the rest are widgets that are their own field (3 levels).
 */
export function nestedNamesForm(fields: number, top = 'topmostSubform[0]'): Uint8Array {
  const perPage = 1000;
  const pages = Math.ceil(fields / perPage);
  const firstPageNode = 7;
  const firstPage = firstPageNode + pages;
  let next = firstPage + pages;
  const pageBodies: string[] = [];
  const nodeBodies: string[] = [];
  const fieldBodies: string[] = [];
  for (let p = 0; p < pages; p++) {
    const count = Math.min(perPage, fields - p * perPage);
    const kids: string[] = [];
    const widgets: string[] = [];
    for (let k = 0; k < count; k++) {
      const x = 10 + (k % 10) * 58;
      const y = 10 + Math.floor(k / 10) * 7.8;
      const widget = (extra: string) => `<< /Type /Annot /Subtype /Widget ${extra} /DA (/Helv 6 Tf 0 g) /Rect [${x} ${y} ${x + 55} ${y + 7}] /P ${firstPage + p} 0 R /F 4 /AP << /N 5 0 R >> >>`;
      if (k % 2 === 1) {
        const field = next++;
        const kid = next++;
        kids.push(`${field} 0 R`);
        widgets.push(`${kid} 0 R`);
        fieldBodies.push(`<< /FT /Tx /T (f${k}[0]) /Parent ${firstPageNode + p} 0 R /Kids [${kid} 0 R] >>`, widget(`/Parent ${field} 0 R`));
      } else {
        const own = next++;
        kids.push(`${own} 0 R`);
        widgets.push(`${own} 0 R`);
        fieldBodies.push(widget(`/FT /Tx /T (f${k}[0]) /Parent ${firstPageNode + p} 0 R`));
      }
    }
    nodeBodies.push(`<< /T (Page${p + 1}[0]) /Parent 6 0 R /Kids [${kids.join(' ')}] >>`);
    pageBodies.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 4 0 R /Annots [${widgets.join(' ')}] >>`);
  }
  return pdf([
    '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R] /DR << /Font << /Helv 3 0 R >> >> /DA (/Helv 0 Tf 0 g) >> >>',
    `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, p) => `${firstPage + p} 0 R`).join(' ')}] /Count ${pages} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    stream('BT ET'),
    box(),
    `<< /T (${top}) /Kids [${Array.from({ length: pages }, (_, p) => `${firstPageNode + p} 0 R`).join(' ')}] >>`,
    ...nodeBodies,
    ...pageBodies,
    ...fieldBodies,
  ]);
}

// ---------------------------------------------------------------------------
// Crafted files for where qpdf finds a field's font, and the drawing resources it copies (fix-flatten-font-lookup,
// task 2.1). Built in the test, never committed as fixtures.

/** `Zoë` as a UTF-16 text string, so only the font rule judges its `ë`. */
export const utf16Zoe = '<FEFF005A006F00EB>';

/**
 * The fonts and other objects a font-place form holds, by number, for its `dr` and `resources` to name. Each carries its
 * own `/Name` (a key readers ignore), so a test can tell which one qpdf drew with.
 */
export const fontObjects = {
  /** Helvetica, WinAnsi: the form's own font (`/AcroForm /DR`) and the page's. */
  drHelvetica: '4 0 R',
  /** Symbol. */
  symbol: '8 0 R',
  /** Helvetica with no encoding. */
  plainHelvetica: '9 0 R',
  /** Helvetica, Mac Roman. */
  macHelvetica: '10 0 R',
  /** A stream that is not a font. */
  stream: '11 0 R',
  /** An object whose value is `null`. */
  nullObject: '12 0 R',
  /** Helvetica, WinAnsi: the drawing's own, a different object from the form's. */
  ownHelvetica: '13 0 R',
  /** No such object. */
  missing: '99 0 R',
} as const;

export type FontPlaceOptions = {
  /** The `/AcroForm /DR /Font /Helv` value as written, or null for a form with no `/DR`. */
  dr?: string | null;
  /** The drawing's `/Resources` value as written, or undefined for a drawing with none. */
  resources?: string;
  /** Whether the widget has a drawing (`/AP /N`). */
  drawing?: boolean;
  /** The field's value, as a PDF string. */
  value: string;
  /** Whether the form asks readers to draw its fields. */
  need?: boolean;
  /** A field's own `/DR` (case I): the widget is a kid of a field node (object 14) whose `/DR /Font /Helv` is Symbol. */
  fieldDr?: boolean;
  /** A widget's own `/DR` (case J): `/DR /Font /Helv` Symbol on the widget. */
  widgetDr?: boolean;
};

/**
 * One page, one text widget (object 6) with `/DA (/Helv 12 Tf 0 g)` and, unless `drawing` is false, a drawing (object 7)
 * `/Tx BMC EMC` whose `/Resources` are `resources` as written. Objects 8 to 13 are `fontObjects`; 14 is the field node
 * of case I.
 */
export function fontPlaceForm(options: FontPlaceOptions): Uint8Array {
  const { dr = fontObjects.drHelvetica, resources, drawing = true, value, need = true, fieldDr = false, widgetDr = false } = options;
  const symbolDr = `/DR << /Font << /Helv ${fontObjects.symbol} >> >>`;
  const drawingKeys = `/Type /XObject /Subtype /Form /BBox [0 0 180 24]${resources === undefined ? '' : ` /Resources ${resources}`}`;
  const own = fieldDr ? `/Parent 14 0 R` : `/FT /Tx /T (f) /V ${value}`;
  const widget = `<< /Type /Annot /Subtype /Widget ${own} /DA (/Helv 12 Tf 0 g) /Rect [20 20 200 44] /P 3 0 R /F 4${drawing ? ' /AP << /N 7 0 R >>' : ''}${widgetDr ? ` ${symbolDr}` : ''} >>`;
  return pdf([
    `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${fieldDr ? '14 0 R' : '6 0 R'}] ${dr === null ? '' : `/DR << /Font << /Helv ${dr} >> >>`} /DA (/Helv 0 Tf 0 g) ${need ? '/NeedAppearances true' : ''} >> >>`,
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> /Annots [6 0 R] >>',
    '<< /Type /Font /Subtype /Type1 /Name /DrHelvetica /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    stream('BT /F1 12 Tf 20 270 Td (Page text) Tj ET'),
    widget,
    stream('/Tx BMC EMC', drawingKeys),
    '<< /Type /Font /Subtype /Type1 /Name /Symbol /BaseFont /Symbol >>',
    '<< /Type /Font /Subtype /Type1 /Name /PlainHelvetica /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /Name /MacHelvetica /BaseFont /Helvetica /Encoding /MacRomanEncoding >>',
    stream('BT ET', '/Name /NotAFont'),
    'null',
    '<< /Type /Font /Subtype /Type1 /Name /OwnHelvetica /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /FT /Tx /T (f) /V ${value} /Kids [6 0 R] ${symbolDr} >>`,
  ]);
}

/** The font-place cases of design "Measurements", A to O, as `fontPlaceForm` options (value `abc` unless the case says). */
export const fontPlaceCases = {
  A: { dr: null, resources: `<< /Font << /Helv ${fontObjects.ownHelvetica} >> >>`, value: "(it's)" },
  B: { resources: `<< /Font << /Helv ${fontObjects.symbol} >> >>`, value: '(abc)' },
  C: { resources: `<< /Font << /Helv ${fontObjects.plainHelvetica} >> >>`, value: "(it's)" },
  D: { resources: `<< /Font << /Helv ${fontObjects.macHelvetica} >> >>`, value: utf16Zoe },
  E: { resources: '<< /Font << /Helv 5 >> >>', value: '(abc)' },
  F: { resources: `<< /Font << /Helv ${fontObjects.stream} >> >>`, value: '(abc)' },
  G: { resources: '<< /Font << /Helv null >> >>', value: utf16Zoe },
  H: { resources: `<< /Font << /Helv ${fontObjects.missing} >> >>`, value: utf16Zoe },
  I: { drawing: false, fieldDr: true, value: '(abc)' },
  J: { drawing: false, widgetDr: true, value: '(abc)' },
  K: { value: '(abc)' },
  L: { resources: '<< >>', value: '(abc)' },
  M: { resources: '<< /Font 5 >>', value: '(abc)' },
  N: { resources: '5', value: '(abc)' },
  O: { resources: `<< /Font << /G ${fontObjects.symbol} >> >>`, value: '(abc)' },
} satisfies Record<string, FontPlaceOptions>;

export type SharedFontOptions = {
  /** Whether the form asks readers to draw its fields (default true). */
  need?: boolean;
  /** Each drawing's own direct `/Resources << /Font F >>`, instead of one shared indirect `/Resources`. */
  direct?: boolean;
  /** The shared `/Font` also names the field font `/Helv`. */
  own?: boolean;
  /** The shared indirect `/Resources` holds `entries` top-level keys `/K0 0 …` and no `/Font`. */
  junk?: boolean;
};

/**
 * Stage 1 security's shapes: one page, `widgets` text widgets with value `abc` (objects 8 on), each with its own drawing
 * (objects after them), the drawings sharing one indirect `/Font` (object 7) of `entries` entries, through one shared
 * indirect `/Resources` (object 6) or each drawing's own; `/AcroForm /DR /Font /Helv` is WinAnsi Helvetica (object 4).
 */
export function sharedFontForm(widgets: number, entries: number, options: SharedFontOptions = {}): Uint8Array {
  const { need = true, direct = false, own = false, junk = false } = options;
  const firstWidget = 8;
  const firstDrawing = firstWidget + widgets;
  const widgetIds = Array.from({ length: widgets }, (_, n) => `${firstWidget + n} 0 R`).join(' ');
  const fontEntries = Array.from({ length: junk ? 1 : entries }, (_, n) => `/F${n} 4 0 R`).join(' ');
  const sharedResources = junk ? `<< ${Array.from({ length: entries }, (_, n) => `/K${n} 0`).join(' ')} >>` : '<< /Font 7 0 R >>';
  const bodies = [
    `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${widgetIds}] /DR << /Font << /Helv 4 0 R >> >> /DA (/Helv 0 Tf 0 g) ${need ? '/NeedAppearances true' : ''} >> >>`,
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> /Annots [${widgetIds}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    stream('BT /F1 12 Tf 20 770 Td (Page text) Tj ET'),
    sharedResources,
    `<< ${fontEntries}${own ? ' /Helv 4 0 R' : ''} >>`,
  ];
  for (let n = 0; n < widgets; n++) {
    const x = 20 + (n % 4) * 140;
    const y = 20 + Math.floor(n / 4) * 3;
    bodies.push(`<< /Type /Annot /Subtype /Widget /FT /Tx /T (f${n}) /V (abc) /DA (/Helv 9 Tf 0 g) /Rect [${x} ${y} ${x + 130} ${y + 12}] /P 3 0 R /F 4 /AP << /N ${firstDrawing + n} 0 R >> >>`);
  }
  for (let n = 0; n < widgets; n++) bodies.push(stream(`/Tx BMC EMC % ${n}`, `/Type /XObject /Subtype /Form /BBox [0 0 130 12] /Resources ${direct && !junk ? '<< /Font 7 0 R >>' : '6 0 R'}`));
  return pdf(bodies);
}

/**
 * `comments` drawn `/Square` comments on one page (objects 8 on), each with its own drawing (objects after them), the
 * drawings sharing one indirect `/Resources` (object 6) whose `/Font` (object 7) has `entries` entries; `/AcroForm /DR`
 * names a WinAnsi Helvetica, and there is no widget.
 */
export function sharedCommentForm(comments: number, entries: number): Uint8Array {
  const first = 8;
  const firstDrawing = first + comments;
  const ids = Array.from({ length: comments }, (_, n) => `${first + n} 0 R`).join(' ');
  const bodies = [
    '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [] /DR << /Font << /Helv 4 0 R >> >> /DA (/Helv 0 Tf 0 g) >> >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> /Annots [${ids}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    stream('BT /F1 12 Tf 20 770 Td (Page text) Tj ET'),
    '<< /Font 7 0 R >>',
    `<< ${Array.from({ length: entries }, (_, n) => `/F${n} 4 0 R`).join(' ')} >>`,
  ];
  for (let n = 0; n < comments; n++) {
    const x = 20 + (n % 4) * 140;
    const y = 20 + Math.floor(n / 4) * 3;
    bodies.push(`<< /Type /Annot /Subtype /Square /Rect [${x} ${y} ${x + 130} ${y + 12}] /F 4 /AP << /N ${firstDrawing + n} 0 R >> >>`);
  }
  for (let n = 0; n < comments; n++) bodies.push(stream(`0 0 1 RG 0 0 130 12 re S % ${n}`, '/Type /XObject /Subtype /Form /BBox [0 0 130 12] /Resources 6 0 R'));
  return pdf(bodies);
}

/**
 * `widgets` text widgets (objects 8 on) whose drawings (objects after them) use the page's own `/Resources` (object 6),
 * whose `/Font` (object 7) holds `/F1` and `entries` more entries; the form does not ask readers to draw its fields.
 * One dictionary is both a page's resources and every drawing's, so the plan reads its names and its keys both.
 */
export function sharedPageResources(widgets: number, entries: number): Uint8Array {
  const first = 8;
  const firstDrawing = first + widgets;
  const ids = Array.from({ length: widgets }, (_, n) => `${first + n} 0 R`).join(' ');
  const bodies = [
    `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${ids}] /DR << /Font << /Helv 4 0 R >> >> /DA (/Helv 0 Tf 0 g) >> >>`,
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 5 0 R /Resources 6 0 R /Annots [${ids}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    stream('BT /F1 12 Tf 20 770 Td (Page text) Tj ET'),
    '<< /Font 7 0 R >>',
    `<< /F1 4 0 R ${Array.from({ length: entries }, (_, n) => `/G${n} 4 0 R`).join(' ')} >>`,
  ];
  for (let n = 0; n < widgets; n++) bodies.push(`<< /Type /Annot /Subtype /Widget /FT /Tx /T (f${n}) /V (abc) /DA (/Helv 9 Tf 0 g) /Rect [20 ${20 + n * 3} 150 ${32 + n * 3}] /P 3 0 R /F 4 /AP << /N ${firstDrawing + n} 0 R >> >>`);
  for (let n = 0; n < widgets; n++) bodies.push(stream(`/Tx BMC EMC % ${n}`, '/Type /XObject /Subtype /Form /BBox [0 0 130 12] /Resources 6 0 R'));
  return pdf(bodies);
}

/**
 * `pages` pages sharing one `/Annots` array of one drawn square and one `/Resources` (object 6) of `keys` top-level keys
 * `/K0 0 …` that are not dictionaries, so no resource name is counted however many keys there are.
 */
export function sharedJunkResources(pages: number, keys: number): Uint8Array {
  const kids = Array.from({ length: pages }, (_, n) => `${7 + n} 0 R`).join(' ');
  const bodies = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`,
    '[4 0 R]',
    '<< /Type /Annot /Subtype /Square /Rect [10 10 110 30] /F 4 /AP << /N 5 0 R >> >>',
    box(),
    `<< ${Array.from({ length: keys }, (_, n) => `/K${n} 0`).join(' ')} >>`,
  ];
  for (let n = 0; n < pages; n++) bodies.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources 6 0 R /Annots 3 0 R >>');
  return pdf(bodies);
}

/** The `/AcroForm /DR` shapes of stage 2 security finding F1, each merged by qpdf into every flattened widget's drawing. */
export type DrMergeShape = 'dr-font' | 'no-drawing' | 'empty-ap' | 'down-only' | 'procset' | 'direct-array' | 'string';

/**
 * `widgets` text widgets with value `abc` on one page (objects 7 on, each followed by its drawing), whose `/AcroForm /DR`
 * qpdf merges into each one's drawing resources (stage 2 security, F1): `dr-font`, empty drawing resources and a `/DR
 * /Font` of `size` entries beside `/Helv`; `no-drawing`, the same `/DR` with widgets that have no `/AP` in a form asking
 * readers to draw its fields, so qpdf makes each drawing; `empty-ap` and `down-only`, the same with `/AP << >>` or an
 * `/AP` holding only a `/D` drawing, which qpdf also draws afresh (stage 2 code review); `procset`, a `/DR /ProcSet` of `size` names; `direct-array`,
 * drawing resources `<< /Font << >> >>` and a `/DR /Font /X` given as a direct array of `size` items; `string`, a `/DR
 * /Zz` string of `size` bytes.
 */
export function drMergeForm(widgets: number, shape: DrMergeShape, size: number): Uint8Array {
  const first = 7;
  const ids = Array.from({ length: widgets }, (_, k) => `${first + 2 * k} 0 R`).join(' ');
  const fonts = Array.from({ length: size }, (_, k) => `/F${k} 4 0 R`).join(' ');
  const dr = {
    'dr-font': `<< /Font << ${fonts} /Helv 4 0 R >> >>`,
    'no-drawing': `<< /Font << ${fonts} /Helv 4 0 R >> >>`,
    'empty-ap': `<< /Font << ${fonts} /Helv 4 0 R >> >>`,
    'down-only': `<< /Font << ${fonts} /Helv 4 0 R >> >>`,
    procset: `<< /Font << /Helv 4 0 R >> /ProcSet [${Array.from({ length: size }, (_, k) => `/P${k}`).join(' ')}] >>`,
    'direct-array': `<< /Font << /Helv 4 0 R /X [${Array(size).fill('0').join(' ')}] >> >>`,
    string: `<< /Font << /Helv 4 0 R >> /Zz (${'a'.repeat(size)}) >>`,
  }[shape];
  const resources = shape === 'direct-array' ? '<< /Font << >> >>' : '<< >>';
  const noDrawing = shape === 'no-drawing' || shape === 'empty-ap' || shape === 'down-only';
  const bodies = [
    `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${ids}] /DR ${dr} /DA (/Helv 0 Tf 0 g) ${noDrawing ? '/NeedAppearances true' : ''} >> >>`,
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> /Annots [${ids}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    stream('BT /F1 12 Tf 20 770 Td (Page text) Tj ET'),
    '<< >>',
  ];
  for (let k = 0; k < widgets; k++) {
    const x = 20 + (k % 4) * 140;
    const y = 20 + Math.floor(k / 4) * 3;
    bodies.push(`<< /Type /Annot /Subtype /Widget /FT /Tx /T (w${k}) /V (abc) /DA (/Helv 9 Tf 0 g) /Rect [${x} ${y} ${x + 130} ${y + 12}] /P 3 0 R /F 4${shape === 'empty-ap' ? ' /AP << >>' : shape === 'down-only' ? ` /AP << /D ${first + 2 * k + 1} 0 R >>` : noDrawing ? '' : ` /AP << /N ${first + 2 * k + 1} 0 R >>`} >>`);
    bodies.push(stream(`/Tx BMC EMC % ${k}`, `/Type /XObject /Subtype /Form /BBox [0 0 130 12] /Resources ${resources}`));
  }
  return pdf(bodies);
}

/**
 * `widgets` text widgets with value `abc` on one page (objects 7 on, each followed by its drawing), with `/AcroForm /DR`
 * and each drawing's `/Resources` written as given; `objects` are objects 6 on (so `6 0 R` names the first). For the
 * deep copies qpdf makes (stage 2 round 2, F2 and F3). `need` asks readers to draw the fields.
 */
export function copyForm(widgets: number, dr: string, resources: string, objects: readonly string[] = ['<< >>'], need = false): Uint8Array {
  const first = 6 + objects.length;
  const ids = Array.from({ length: widgets }, (_, k) => `${first + 2 * k} 0 R`).join(' ');
  const bodies = [
    `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${ids}] /DR ${dr} /DA (/Helv 0 Tf 0 g) ${need ? '/NeedAppearances true' : ''} >> >>`,
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> /Annots [${ids}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    stream('BT /F1 12 Tf 20 770 Td (Page text) Tj ET'),
    ...objects,
  ];
  for (let k = 0; k < widgets; k++) {
    const x = 20 + (k % 4) * 140;
    const y = 20 + Math.floor(k / 4) * 3;
    bodies.push(`<< /Type /Annot /Subtype /Widget /FT /Tx /T (w${k}) /V (abc) /DA (/Helv 9 Tf 0 g) /Rect [${x} ${y} ${x + 130} ${y + 12}] /P 3 0 R /F 4 /AP << /N ${first + 2 * k + 1} 0 R >> >>`);
    bodies.push(stream(`/Tx BMC EMC % ${k}`, `/Type /XObject /Subtype /Form /BBox [0 0 130 12] /Resources ${resources}`));
  }
  return pdf(bodies);
}

/** A PDF array of `count` zeros, as written. */
export const zeros = (count: number) => `[${Array(count).fill('0').join(' ')}]`;

/**
 * `pages` pages sharing one indirect `/Resources` (object 6) whose direct `/Font` holds `entries` references, the first
 * page listing a drawn square; `inherited` puts that dictionary on the page tree instead, so every page inherits it, and
 * `own` gives each page a direct copy of its own (nothing for qpdf to copy).
 * qpdf copies it onto every page while it flattens (stage 2 round 2).
 */
export function sharedPageFonts(pages: number, entries: number, inherited = false, own = false): Uint8Array {
  const fonts = Array.from({ length: entries }, (_, n) => `/F${n} 4 0 R`).join(' ');
  const kids = Array.from({ length: pages }, (_, n) => `${7 + n} 0 R`).join(' ');
  const bodies = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${pages}${inherited ? ` /Resources << /Font << ${fonts} >> >>` : ''} >>`,
    '<< /Type /Annot /Subtype /Square /Rect [10 10 110 30] /F 4 /AP << /N 5 0 R >> >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    box(),
    `<< /Font << ${fonts} >> >>`,
  ];
  for (let n = 0; n < pages; n++) bodies.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300]${inherited ? '' : own ? ` /Resources << /Font << ${fonts} >> >>` : ' /Resources 6 0 R'}${n === 0 ? ' /Annots [3 0 R]' : ''} >>`);
  return pdf(bodies);
}

/** Where a page-resources form puts each page's /Resources (stage 2 round 3). */
export type PageResourcesShape = 'xobject-own' | 'shared' | 'inherited' | 'inherited-direct' | 'mixed' | 'array-indirect' | 'array-inherited' | 'string-indirect';

/**
 * `pages` pages, each listing a drawn square (one object every page shares) or, with `widgets`, a text widget of its
 * own (`/DR /Font /Helv`), for the copies qpdf makes of page resources (stage 2 round 3). Object 3 is
 * `<< /Big [size zeros] >>`; object 7 holds `<< /XObject 3 0 R >>` (or, for `array-indirect`, an array of `size`
 * zeros; for `string-indirect`, a string of `size` bytes). `xobject-own`: each page's own direct `<< /XObject 3 0 R >>`;
 * `shared`: each page `/Resources 7 0 R`; `inherited`: the page tree's `/Resources 7 0 R`; `inherited-direct`: the page
 * tree's direct `<< /XObject 3 0 R >>`; `mixed`: the page tree's `7 0 R` with every odd page's own `7 0 R`;
 * `array-inherited`: the page tree's `/Resources [size zeros]`.
 */
export function pageResourcesForm(pages: number, shape: PageResourcesShape, size: number, widgets = false): Uint8Array {
  const first = 8;
  const step = widgets ? 3 : 1;
  const pageId = (k: number) => first + step * k;
  const kids = Array.from({ length: pages }, (_, k) => `${pageId(k)} 0 R`).join(' ');
  const zerosText = `[${Array(size).fill('0').join(' ')}]`;
  const treeResources = { inherited: ' /Resources 7 0 R', mixed: ' /Resources 7 0 R', 'inherited-direct': ' /Resources << /XObject 3 0 R >>', 'array-inherited': ` /Resources ${zerosText}` }[shape as string] ?? '';
  const pageResources = (k: number) =>
    shape === 'xobject-own' ? ' /Resources << /XObject 3 0 R >>' : shape === 'shared' || shape === 'array-indirect' || shape === 'string-indirect' || (shape === 'mixed' && k % 2 === 1) ? ' /Resources 7 0 R' : '';
  const fields = widgets ? Array.from({ length: pages }, (_, k) => `${pageId(k) + 1} 0 R`).join(' ') : '';
  const bodies = [
    widgets ? `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${fields}] /DR << /Font << /Helv 6 0 R >> >> /DA (/Helv 0 Tf 0 g) >> >>` : '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${pages}${treeResources} >>`,
    `<< /Big ${zerosText} >>`,
    '<< /Type /Annot /Subtype /Square /Rect [10 10 110 30] /F 4 /AP << /N 5 0 R >> >>',
    box(),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    shape === 'array-indirect' ? zerosText : shape === 'string-indirect' ? `(${'a'.repeat(size)})` : '<< /XObject 3 0 R >>',
  ];
  for (let k = 0; k < pages; k++) {
    const annots = widgets ? `${pageId(k) + 1} 0 R` : '4 0 R';
    bodies.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300]${pageResources(k)} /Annots [${annots}] >>`);
    if (widgets) {
      bodies.push(`<< /Type /Annot /Subtype /Widget /FT /Tx /T (w${k}) /V (abc) /DA (/Helv 9 Tf 0 g) /Rect [20 20 150 32] /P ${pageId(k)} 0 R /F 4 /AP << /N ${pageId(k) + 2} 0 R >> >>`);
      bodies.push(stream(`/Tx BMC EMC % ${k}`, '/Type /XObject /Subtype /Form /BBox [0 0 130 12] /Resources << /Font << /Helv 6 0 R >> >>'));
    }
  }
  return pdf(bodies);
}

/**
 * `pages` pages, each listing one shared drawn square, under a chain of `levels` page-tree nodes (the root, object 2,
 * at the top), the root holding `/Resources 6 0 R`: an array of `size` zeros (`array`), or `<< /XObject 3 0 R >>` with
 * object 3 `<< /Big [size zeros] >>` (`xobject`). qpdf's `getAttribute` climbs the whole chain (stage 2 round 4).
 */
export function deepTreeForm(pages: number, levels: number, kind: 'array' | 'xobject', size: number): Uint8Array {
  const zerosText = `[${Array(size).fill('0').join(' ')}]`;
  // Page-tree nodes: 2 is the root; 7, 8, … the levels below it; the last one holds the pages.
  const nodeId = (level: number) => (level === 0 ? 2 : 6 + level);
  const firstPage = 6 + levels;
  const leaf = nodeId(levels - 1);
  const pageIds = Array.from({ length: pages }, (_, k) => `${firstPage + k} 0 R`).join(' ');
  const node = (level: number) => {
    const parent = level === 0 ? '' : ` /Parent ${nodeId(level - 1)} 0 R`;
    const kids = level === levels - 1 ? pageIds : `${nodeId(level + 1)} 0 R`;
    return `<< /Type /Pages${parent} /Kids [${kids}] /Count ${pages}${level === 0 ? ' /Resources 6 0 R' : ''} >>`;
  };
  const bodies = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    node(0),
    `<< /Big ${zerosText} >>`,
    '<< /Type /Annot /Subtype /Square /Rect [10 10 110 30] /F 4 /AP << /N 5 0 R >> >>',
    box(),
    kind === 'array' ? zerosText : '<< /XObject 3 0 R >>',
  ];
  for (let level = 1; level < levels; level++) bodies.push(node(level));
  for (let k = 0; k < pages; k++) bodies.push(`<< /Type /Page /Parent ${leaf} 0 R /MediaBox [0 0 300 300] /Annots [4 0 R] >>`);
  return pdf(bodies);
}

// ---------------------------------------------------------------------------
// Field drawings unpacked by the form tools' own reads (fix-field-drawing-reads, task 1.1).

const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');

/** A drawing stream's body: `data` as written (Latin-1 for binary), `/Length` its size, then the dictionary keys given. */
const drawingStream = (data: string, keys: string) =>
  `<< /Length ${Buffer.byteLength(data, 'latin1')} ${keys} /Type /XObject /Subtype /Form /BBox [0 0 200 20] >>\nstream\n${data}\nendstream`;

type FieldDrawing = { name: string; drawing?: string; value?: boolean };

/**
 * A one-page form: 1 catalog (/AcroForm /DR /Helv, /NeedAppearances when `need`), 2 pages, 3 WinAnsi Helvetica, 4 the
 * page, then one text widget per field (objects 5 on, value `(x)` where asked), then each field's drawing in turn.
 */
function drawingsForm(fields: readonly FieldDrawing[], need: boolean): Uint8Array {
  const widgetIds = fields.map((_, n) => `${5 + n} 0 R`).join(' ');
  const drawings: string[] = [];
  const widgets = fields.map((field, n) => {
    let ap = '';
    if (field.drawing !== undefined) {
      drawings.push(field.drawing);
      ap = `/AP << /N ${5 + fields.length + drawings.length - 1} 0 R >>`;
    }
    return `<< /Type /Annot /Subtype /Widget /FT /Tx /T (${field.name}) ${field.value ? '/V (x)' : ''} /Rect [10 ${10 + 25 * n} 210 ${30 + 25 * n}] /P 4 0 R /F 4 /DA (/Helv 10 Tf 0 g) ${ap} >>`;
  });
  return pdf([
    `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${widgetIds}] /DR << /Font << /Helv 3 0 R >> >> ${need ? '/NeedAppearances true' : ''} >> >>`,
    '<< /Type /Pages /Kids [4 0 R] /Count 1 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Annots [${widgetIds}] >>`,
    ...widgets,
    ...drawings,
  ]);
}

/** `bytes` spaces packed as zlib data a MiB at a time, so a 1 GiB drawing never sits whole in memory (no zero byte, so fflate's packing is plain zlib). */
const packedCache = new Map<number, Uint8Array>();
function packedSpaces(bytes: number): Uint8Array {
  const known = packedCache.get(bytes);
  if (known) return known;
  const parts: Uint8Array[] = [];
  const zlib = new Zlib({ level: 9 }, (chunk) => parts.push(chunk));
  const piece = new Uint8Array(1024 * 1024).fill(0x20);
  for (let left = bytes; left > 0; left -= piece.length) zlib.push(left > piece.length ? piece : piece.subarray(0, left), left <= piece.length);
  const packed = Buffer.concat(parts);
  packedCache.set(bytes, packed);
  return packed;
}

/**
 * The design's drawing bomb: a text field `bomb` whose drawing unpacks to `bytes` spaces (1 GiB by default, about 1 MB
 * of file), beside a field `plain` with no drawing. `need` asks readers to draw the fields, `value` gives `bomb` a value,
 * so Flatten PDF redraws it and so measures its drawing.
 */
export function drawingBombForm(bytes = 1024 * 1024 * 1024, options: { need?: boolean; value?: boolean } = {}): Uint8Array {
  const { need = false, value = false } = options;
  return drawingsForm([{ name: 'bomb', value, drawing: drawingStream(latin1(packedSpaces(bytes)), '/Filter /FlateDecode') }, { name: 'plain' }], need);
}

/** The drawing the edge shapes and predictor shapes hold, unpacked. */
export const edgeContent = '/Tx BMC BT /Helv 10 Tf 2 5 Td (Old value here) Tj ET EMC';

/** `edgeContent` packed with each PNG row (four bytes) after filter byte 0 (None), as `/Predictor 12 /Columns 4` reads it. */
function pngRows(content: Buffer): Buffer {
  const rows: Buffer[] = [];
  for (let at = 0; at < content.length; at += 4) {
    const row = Buffer.alloc(5);
    content.copy(row, 1, at, Math.min(at + 4, content.length));
    rows.push(row);
  }
  return Buffer.concat(rows);
}

/** `edgeContent` as TIFF predictor 2 writes it (8 bits, one colour, four columns): each byte less the one before it in its row. */
function tiffRows(content: Buffer): Buffer {
  const out = Buffer.alloc(content.length);
  for (let at = 0; at < content.length; at++) out[at] = at % 4 === 0 ? content[at]! : (content[at]! - content[at - 1]! + 256) % 256;
  return out;
}

/** The shapes of design "Measurements", "Where the two readers differ". */
export const edgeShapes = ['good', 'cut', 'trailing', 'badAdler', 'png12', 'tiff2', 'predictor5', 'rawDeflate', 'fKey', 'arrayFilter', 'empty'] as const;
export type EdgeShape = (typeof edgeShapes)[number];

function edgeDrawing(shape: EdgeShape): string {
  const content = Buffer.from(edgeContent, 'latin1');
  const packed = deflateSync(content);
  switch (shape) {
    case 'good': return drawingStream(latin1(packed), '/Filter /FlateDecode');
    case 'cut': return drawingStream(latin1(packed.subarray(0, packed.length - 8)), '/Filter /FlateDecode');
    case 'trailing': return drawingStream(latin1(Buffer.concat([packed, Buffer.from('garbage-garbage', 'latin1')])), '/Filter /FlateDecode');
    case 'badAdler': return drawingStream(latin1(Buffer.concat([packed.subarray(0, packed.length - 1), Buffer.from([packed[packed.length - 1]! ^ 0xff])])), '/Filter /FlateDecode');
    case 'png12': return drawingStream(latin1(deflateSync(pngRows(content))), '/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 4 >>');
    case 'tiff2': return drawingStream(latin1(deflateSync(tiffRows(content))), '/Filter /FlateDecode /DecodeParms << /Predictor 2 /Columns 4 >>');
    case 'predictor5': return drawingStream(latin1(packed), '/Filter /FlateDecode /DecodeParms << /Predictor 5 >>');
    case 'rawDeflate': return drawingStream(latin1(deflateRawSync(content)), '/Filter /FlateDecode');
    case 'fKey': return drawingStream(latin1(packed), '/Filter /FlateDecode /F (x.bin)');
    case 'arrayFilter': return drawingStream(latin1(packed), '/Filter [/FlateDecode]');
    case 'empty': return drawingStream('', '/Filter /FlateDecode');
  }
}

/** One text widget per shape, named by it, each with that shape's drawing (no value; not asked to be drawn). */
export function edgeDrawingsForm(shapes: readonly EdgeShape[] = edgeShapes): Uint8Array {
  return drawingsForm(shapes.map((shape) => ({ name: shape, drawing: edgeDrawing(shape) })), false);
}

/** The predictor shapes of design decision 8: a PNG and a TIFF predictor, and a PNG predictor asking for rows of 500,000,000 columns. */
export type PredictorShape = 'png' | 'tiff' | 'huge';

/**
 * A field `pred` whose small drawing (below Flatten PDF's guess) has the predictor shape given, beside a field `plain`
 * with no drawing; `need` and `value` as for `drawingBombForm`. The huge-row file is about 1.2 KB.
 */
export function predictorForm(shape: PredictorShape, options: { need?: boolean; value?: boolean } = {}): Uint8Array {
  const { need = false, value = false } = options;
  const content = Buffer.from(edgeContent, 'latin1');
  const drawing =
    shape === 'png'
      ? edgeDrawing('png12')
      : shape === 'tiff'
        ? edgeDrawing('tiff2')
        : drawingStream(latin1(deflateSync(pngRows(content))), '/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 500000000 >>');
  return drawingsForm([{ name: 'pred', value, drawing }, { name: 'plain' }], need);
}
