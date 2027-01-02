// How an Excel workbook's cells look (add-office-to-pdf, design decision 8): fonts, fills, edges, alignment and number
// formats, read once from the workbook's styles, and where cells are. Plain functions over trees.

import { isOn, familyOf, tinted, type Theme } from './ooxml';
import type { Family } from './pdf-draw';
import type { Edge } from './text-flow';
import { knownFormat, numberFormat } from './number-format';
import { child, childrenOf, numberOf, type XmlNode } from './xml';

export const lastRow = 1_048_576;
export const lastColumn = 16_384;

/** A cell's place from its name, `BC12` as row 12 and column 55, both from 1; nothing for anything else. */
export function cellAt(name: string | undefined): { row: number; column: number } | undefined {
  const found = /^\$?([A-Za-z]{1,3})\$?([0-9]{1,7})$/.exec(name ?? '');
  if (!found) return undefined;
  const column = columnOf(found[1]!);
  const row = Number(found[2]);
  return row >= 1 && row <= lastRow && column <= lastColumn ? { row, column } : undefined;
}
export const columnOf = (letters: string): number => [...letters.toUpperCase()].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);

export type Area = { top: number; left: number; bottom: number; right: number };
/** An area from its name, `A1:C5`, whole rows `1:3` or whole columns `A:C`. */
export function areaOf(name: string | undefined): Area | undefined {
  const [from, to] = (name ?? '').split(':') as [string, string?];
  const [start, end] = [cellAt(from), cellAt(to ?? from)];
  if (start && end) return { top: Math.min(start.row, end.row), bottom: Math.max(start.row, end.row), left: Math.min(start.column, end.column), right: Math.max(start.column, end.column) };
  const rows = /^\$?(\d{1,7}):\$?(\d{1,7})$/.exec(name ?? '');
  if (rows) return { top: Math.max(1, Number(rows[1])), bottom: Math.min(lastRow, Number(rows[2])), left: 1, right: lastColumn };
  const columns = /^\$?([A-Za-z]{1,3}):\$?([A-Za-z]{1,3})$/.exec(name ?? '');
  if (columns) return { top: 1, bottom: lastRow, left: columnOf(columns[1]!), right: Math.min(lastColumn, columnOf(columns[2]!)) };
  return undefined;
}

// The colours older files name by number, from 8: 0 to 7 are the first eight again.
const indexed = '000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF 000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333'.split(' ');
const themeOrder = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];

export function sheetColour(node: XmlNode | undefined, theme: Theme): string | undefined {
  if (!node) return undefined;
  const { rgb, theme: number, indexed: place, tint } = node.attributes;
  let colour: string | undefined;
  if (rgb && /^(?:[0-9a-f]{2})?[0-9a-f]{6}$/i.test(rgb)) colour = rgb.slice(-6);
  else if (number !== undefined) colour = theme.colours.get(themeOrder[Number(number)] ?? '');
  else if (place !== undefined) colour = indexed[Number(place) < 8 ? Number(place) : Number(place) - 8];
  const change = numberOf(tint);
  return colour && change ? tinted(colour, Math.max(-1, Math.min(1, change))) : colour;
}

export type CellFont = { family: Family; size: number; bold: boolean; italic: boolean; underline: boolean; strike: boolean; colour: string };
export type CellLook = {
  font: CellFont;
  fill: string | undefined;
  edges: { left?: Edge; right?: Edge; top?: Edge; bottom?: Edge };
  across: string;
  down: string;
  wrap: boolean;
  shrink: boolean;
  indent: number;
  turn: number;
  write: ReturnType<typeof numberFormat>;
  /** How long its number format is, which every number written with it goes through. */
  formatLength: number;
};

const widths: Readonly<Record<string, number>> = { hair: 0.25, thin: 0.5, dotted: 0.5, dashed: 0.5, dashDot: 0.5, dashDotDot: 0.5, double: 1, medium: 1, mediumDashed: 1, mediumDashDot: 1, mediumDashDotDot: 1, slantDashDot: 1, thick: 1.75 };

export function fontOf(node: XmlNode | undefined, theme: Theme): CellFont {
  const at = (name: string) => child(node, name);
  const size = numberOf(at('sz')?.attributes.val) ?? 11;
  return {
    family: familyOf((at('name') ?? at('rFont'))?.attributes.val) ?? 'sans',
    size: Math.max(1, Math.min(409, size)),
    bold: isOn(at('b')) ?? false,
    italic: isOn(at('i')) ?? false,
    underline: at('u') !== undefined && at('u')!.attributes.val !== 'none',
    strike: isOn(at('strike')) ?? false,
    colour: sheetColour(at('color'), theme) ?? '000000',
  };
}

/** Every look a workbook's cells may have, by number. Made when first asked for. */
export function looksOf(root: XmlNode | undefined, theme: Theme, from1904: boolean): (index: number) => CellLook {
  const formats = new Map(childrenOf(child(root, 'numFmts'), 'numFmt').map((each) => [Number(each.attributes.numFmtId), each.attributes.formatCode ?? 'General']));
  const fonts = childrenOf(child(root, 'fonts'), 'font');
  const fills = childrenOf(child(root, 'fills'), 'fill');
  const borders = childrenOf(child(root, 'borders'), 'border');
  const cells = childrenOf(child(root, 'cellXfs'), 'xf');
  const made = new Map<number, CellLook>();
  const writers = new Map<number, CellLook['write']>();
  return (index) => {
    const known = made.get(index);
    if (known) return known;
    const node = cells[index];
    const at = (name: string) => Number(node?.attributes[name] ?? 0);
    const fill = child(fills[at('fillId')], 'patternFill');
    const gradient = child(fills[at('fillId')], 'gradientFill');
    const pattern = fill?.attributes.patternType;
    const colour = gradient ? sheetColour(child(child(gradient, 'stop'), 'color'), theme) : !pattern || pattern === 'none' ? undefined : pattern === 'solid' ? sheetColour(child(fill, 'fgColor'), theme) : (sheetColour(child(fill, 'bgColor'), theme) ?? (pattern.startsWith('dark') ? '808080' : 'D9D9D9'));
    const border = borders[at('borderId')];
    const edges: CellLook['edges'] = {};
    for (const [side, names] of [['left', ['left', 'start']], ['right', ['right', 'end']], ['top', ['top']], ['bottom', ['bottom']]] as const) {
      const edge = names.map((name) => child(border, name)).find(Boolean);
      const style = edge?.attributes.style;
      if (style && Object.hasOwn(widths, style)) edges[side] = { width: widths[style]!, colour: sheetColour(child(edge, 'color'), theme) ?? '000000', ...(/dash|dot/i.test(style) ? { dashed: true } : {}) };
    }
    const align = child(node, 'alignment')?.attributes;
    const format = at('numFmtId');
    const code = formats.get(format) ?? knownFormat(format);
    let write = writers.get(format);
    if (!write) writers.set(format, (write = numberFormat(code, from1904)));
    const turn = Number(align?.textRotation ?? 0);
    const look: CellLook = {
      font: fontOf(fonts[at('fontId')], theme),
      fill: colour,
      edges,
      across: align?.horizontal ?? 'general',
      down: align?.vertical ?? 'bottom',
      wrap: /^(?:1|true)$/.test(align?.wrapText ?? '') || align?.horizontal === 'justify' || align?.vertical === 'justify',
      shrink: /^(?:1|true)$/.test(align?.shrinkToFit ?? ''),
      indent: Math.max(0, Math.min(250, Number(align?.indent ?? 0) || 0)),
      turn: turn === 255 ? 0 : turn > 90 ? turn - 90 : -turn || 0,
      write,
      formatLength: Math.min(255, code.length),
    };
    made.set(index, look);
    return look;
  };
}

/** A column's width in points from its width in letters of Excel's usual font, each 7 pixels wide. */
export const columnPoints = (letters: number): number => (letters > 0 ? Math.trunc(((256 * Math.min(255, letters) + 18) / 256) * 7) * 0.75 : 0);
