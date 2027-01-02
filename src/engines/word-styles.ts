// How a Word document's words and paragraphs look (add-office-to-pdf, design decision 8): its styles, each made from the
// one it is based on, its lists' bullets and numbers, and the settings written on a run, paragraph or table. Read from
// trees; each style is worked out once, and a chain of styles that loops or runs past 32 stops where it is.

import type { Edge, Edges, Paragraph, TabStop } from './text-flow';
import type { TextStyle } from './pdf-draw';
import { familyOf, highlightOf, isOn, isSignFont, plainSigns, signOf, tinted, twips, type Theme } from './ooxml';
import { child, childrenOf, numberOf, type XmlNode } from './xml';

/** What a run's settings say; anything left out follows from below. */
export type RunLook = Partial<{ bold: boolean; italic: boolean; underline: boolean; strike: boolean; colour: string; size: number; font: string; marked: string; capitals: boolean; hidden: boolean; raise: 'up' | 'down' | 'none'; rtl: boolean }>;
export type ParagraphLook = Partial<{
  left: number;
  right: number;
  first: number;
  before: number;
  after: number;
  spacing: NonNullable<Paragraph['spacing']>;
  align: 'start' | 'end' | 'left' | 'right' | 'centre' | 'justify';
  keepNext: boolean;
  newPage: boolean;
  tabs: readonly TabStop[];
  shade: string;
  edges: Edges;
  list: string;
  depth: number;
  rtl: boolean;
  tight: boolean;
}>;

const colourValue = (value: string | undefined): string | undefined => (value && /^[0-9a-f]{6}$/i.test(value) ? value : undefined);
const clean = <T extends object>(look: T): T => Object.fromEntries(Object.entries(look).filter(([, value]) => value !== undefined)) as T;

/** A theme colour a setting names, lighter or darker by its tint or shade, when it gives no plain colour. */
function themed(attributes: Readonly<Record<string, string>>, theme: Theme, name: string, tint: string, shade: string): string | undefined {
  const key = { text1: 'dk1', dark1: 'dk1', background1: 'lt1', light1: 'lt1', text2: 'dk2', dark2: 'dk2', background2: 'lt2', light2: 'lt2', hyperlink: 'hlink', followedHyperlink: 'folHlink' }[attributes[name] ?? ''] ?? attributes[name];
  const base = key === undefined ? undefined : theme.colours.get(key);
  if (!base) return undefined;
  if (attributes[tint]) return tinted(base, 1 - parseInt(attributes[tint], 16) / 255 || 0);
  if (attributes[shade]) return tinted(base, parseInt(attributes[shade], 16) / 255 - 1 || 0);
  return base;
}
function shadeOf(node: XmlNode | undefined, theme: Theme): string | undefined {
  if (!node) return undefined;
  const { fill, val, color } = node.attributes;
  if (val === 'solid') return colourValue(color);
  return colourValue(fill) ?? themed(node.attributes, theme, 'themeFill', 'themeFillTint', 'themeFillShade');
}

export function runLook(node: XmlNode | undefined, theme: Theme): RunLook {
  if (!node) return {};
  const at = (name: string) => child(node, name);
  const fonts = at('rFonts')?.attributes;
  const named = fonts?.asciiTheme ?? fonts?.hAnsiTheme;
  const size = numberOf(at('sz')?.attributes.val);
  const colour = at('color')?.attributes;
  const line = at('u')?.attributes.val;
  const raise = at('vertAlign')?.attributes.val;
  const strike = isOn(at('strike')) ?? isOn(at('dstrike'));
  return clean({
    bold: isOn(at('b')),
    italic: isOn(at('i')),
    underline: line === undefined ? undefined : line !== 'none',
    strike,
    colour: colour && (colour.val === 'auto' ? '000000' : (colourValue(colour.val) ?? themed(colour, theme, 'themeColor', 'themeTint', 'themeShade'))),
    size: size === undefined ? undefined : Math.max(1, Math.min(400, size / 2)),
    font: named ? (named.startsWith('major') ? theme.major : theme.minor) : (fonts?.ascii ?? fonts?.hAnsi),
    marked: highlightOf(at('highlight')?.attributes.val) ?? shadeOf(at('shd'), theme),
    capitals: isOn(at('caps')) ?? isOn(at('smallCaps')),
    hidden: isOn(at('vanish')),
    raise: raise === undefined ? undefined : raise === 'superscript' ? 'up' : raise === 'subscript' ? 'down' : 'none',
    rtl: isOn(at('rtl')),
  } as RunLook);
}

export function edgeOf(node: XmlNode | undefined): Edge | null | undefined {
  if (!node) return undefined;
  const { val, sz, color } = node.attributes;
  if (val === 'nil' || val === 'none') return null;
  return { width: Math.max(0.25, Math.min(12, (numberOf(sz) ?? 4) / 8)), colour: colourValue(color) ?? '000000', ...(/dash|dot/i.test(val ?? '') ? { dashed: true } : {}) };
}
function edgesOf(node: XmlNode | undefined): Edges | undefined {
  if (!node) return undefined;
  const edges = clean({ top: edgeOf(child(node, 'top')), bottom: edgeOf(child(node, 'bottom')), left: edgeOf(child(node, 'left') ?? child(node, 'start')), right: edgeOf(child(node, 'right') ?? child(node, 'end')) });
  const drawn = Object.fromEntries(Object.entries(edges).filter(([, edge]) => edge)) as Edges;
  return Object.keys(drawn).length > 0 ? drawn : undefined;
}

export function paragraphLook(node: XmlNode | undefined, theme: Theme): ParagraphLook {
  if (!node) return {};
  const at = (name: string) => child(node, name);
  const indent = at('ind')?.attributes;
  const space = at('spacing')?.attributes;
  const hanging = twips(indent?.hanging);
  const line = numberOf(space?.line);
  const spacing = line === undefined ? undefined : space!.lineRule === 'exact' ? ({ rule: 'exact', value: Math.max(1, line / 20) } as const) : space!.lineRule === 'atLeast' ? ({ rule: 'least', value: line / 20 } as const) : ({ rule: 'times', value: Math.max(0.5, Math.min(20, line / 240)) } as const);
  const list = child(at('numPr'), 'numId')?.attributes.val;
  const align = at('jc')?.attributes.val;
  const held = (value: number | undefined, auto: string | undefined) => (auto && !/^(?:0|false|off)$/.test(auto) ? 12 : value === undefined ? undefined : Math.max(0, Math.min(1000, value)));
  const tabs = at('tabs');
  return clean({
    left: twips(indent?.left ?? indent?.start),
    right: twips(indent?.right ?? indent?.end),
    first: hanging !== undefined ? -hanging : twips(indent?.firstLine),
    before: held(twips(space?.before), space?.beforeAutospacing),
    after: held(twips(space?.after), space?.afterAutospacing),
    spacing,
    align: align === undefined ? undefined : ({ center: 'centre', both: 'justify', distribute: 'justify', start: 'start', left: 'start', end: 'end', right: 'end' } as const)[align as 'center'] ?? 'start',
    keepNext: isOn(at('keepNext')),
    newPage: isOn(at('pageBreakBefore')),
    tabs: tabs && childrenOf(tabs, 'tab').slice(0, 64).flatMap((each): TabStop[] => {
      const { pos, val, leader } = each.attributes;
      const place = twips(pos);
      if (place === undefined || val === 'clear' || val === 'bar') return [];
      return [{ at: place, kind: val === 'right' || val === 'end' || val === 'decimal' ? 'right' : val === 'center' ? 'centre' : 'left', ...(leader && leader !== 'none' ? { dots: true } : {}) }];
    }),
    shade: shadeOf(at('shd'), theme),
    edges: edgesOf(at('pBdr')),
    list,
    depth: list === undefined && !child(at('numPr'), 'ilvl') ? undefined : Math.max(0, Math.min(8, numberOf(child(at('numPr'), 'ilvl')?.attributes.val) ?? 0)),
    rtl: isOn(at('bidi')),
    tight: isOn(at('contextualSpacing')),
  } as ParagraphLook);
}

/** A table's look: its edges, its cells' room, and how its first row, bands and so on differ. */
export type CellEdges = { top?: Edge | null; bottom?: Edge | null; left?: Edge | null; right?: Edge | null; insideH?: Edge | null; insideV?: Edge | null };
export type TableLook = { edges: CellEdges; pad: { top?: number; right?: number; bottom?: number; left?: number }; shade?: string; run: RunLook; paragraph: ParagraphLook; parts: ReadonlyMap<string, TableLook> };
export function cellEdges(node: XmlNode | undefined): CellEdges {
  const at = (...names: string[]) => edgeOf(names.map((name) => child(node, name)).find(Boolean));
  return node ? (clean({ top: at('top'), bottom: at('bottom'), left: at('left', 'start'), right: at('right', 'end'), insideH: at('insideH'), insideV: at('insideV') }) as CellEdges) : {};
}
export function padOf(node: XmlNode | undefined): TableLook['pad'] {
  const at = (...names: string[]) => twips(names.map((name) => child(node, name)).find(Boolean)?.attributes.w);
  return node ? clean({ top: at('top'), bottom: at('bottom'), left: at('left', 'start'), right: at('right', 'end') }) as TableLook['pad'] : {};
}
function tableLook(node: XmlNode, theme: Theme, parts = true): TableLook {
  const table = child(node, 'tblPr');
  const cell = child(node, 'tcPr');
  const shade = shadeOf(child(cell, 'shd') ?? child(table, 'shd'), theme);
  return {
    edges: { ...cellEdges(child(table, 'tblBorders')), ...cellEdges(child(cell, 'tcBorders')) },
    pad: { ...padOf(child(table, 'tblCellMar')), ...padOf(child(cell, 'tcMar')) },
    ...(shade ? { shade } : {}),
    run: runLook(child(node, 'rPr'), theme),
    paragraph: paragraphLook(child(node, 'pPr'), theme),
    parts: new Map(parts ? childrenOf(node, 'tblStylePr').slice(0, 20).map((each) => [each.attributes.type ?? '', tableLook(each, theme, false)]) : []),
  };
}

type Style = { run: RunLook; paragraph: ParagraphLook; table: TableLook | undefined };
const maxChain = 32;

export class Styles {
  private readonly nodes = new Map<string, XmlNode>();
  private readonly made = new Map<string, Style>();
  private readonly first = new Map<string, string>();
  readonly run: RunLook;
  readonly paragraph: ParagraphLook;
  constructor(root: XmlNode | undefined, readonly theme: Theme) {
    const defaults = child(root, 'docDefaults');
    this.run = { size: 10, font: 'Times New Roman', colour: '000000', ...runLook(child(child(defaults, 'rPrDefault'), 'rPr'), theme) };
    this.paragraph = paragraphLook(child(child(defaults, 'pPrDefault'), 'pPr'), theme);
    for (const node of childrenOf(root, 'style')) {
      const { styleId, type } = node.attributes;
      if (styleId === undefined) continue;
      this.nodes.set(styleId, node);
      if (type && /^(?:1|true|on)$/.test(node.attributes.default ?? '') && !this.first.has(type)) this.first.set(type, styleId);
    }
  }

  /** The style a paragraph, run or table with no style of its own has. */
  plain(type: 'paragraph' | 'table'): string | undefined {
    return this.first.get(type);
  }

  /** A style with all it is based on. */
  get(id: string | undefined): Style {
    const chain: XmlNode[] = [];
    const ids: string[] = [];
    let base: Style = { run: {}, paragraph: {}, table: undefined };
    for (let at = id; at !== undefined && chain.length < maxChain && !ids.includes(at); ) {
      const made = this.made.get(at);
      if (made) {
        base = made;
        break;
      }
      const node = this.nodes.get(at);
      if (!node) break;
      chain.push(node);
      ids.push(at);
      at = child(node, 'basedOn')?.attributes.val;
    }
    for (let index = chain.length - 1; index >= 0; index--) {
      const node = chain[index]!;
      const table = node.attributes.type === 'table' ? tableLook(node, this.theme) : undefined;
      base = {
        run: { ...base.run, ...runLook(child(node, 'rPr'), this.theme) },
        paragraph: { ...base.paragraph, ...paragraphLook(child(node, 'pPr'), this.theme) },
        table: table && base.table ? { ...base.table, ...table, edges: { ...base.table.edges, ...table.edges }, pad: { ...base.table.pad, ...table.pad }, parts: new Map([...base.table.parts, ...table.parts]) } : (table ?? base.table),
      };
      this.made.set(ids[index]!, base);
    }
    return base;
  }
}

/** A run's look as the page writer takes it. */
export function textStyle(look: RunLook): TextStyle {
  const size = look.size ?? 10;
  const small = look.raise === 'up' || look.raise === 'down';
  return {
    family: familyOf(look.font) ?? 'serif',
    size: small ? size * 0.65 : size,
    bold: look.bold ?? false,
    italic: look.italic ?? false,
    colour: look.colour ?? '000000',
    ...(look.underline ? { underline: true } : {}),
    ...(look.strike ? { strike: true } : {}),
    ...(look.marked && look.marked.toUpperCase() !== 'FFFFFF' ? { marked: look.marked } : {}),
    ...(small ? { rise: look.raise === 'up' ? size * 0.33 : -size * 0.12 } : {}),
  };
}

/** A number as lists write it: Roman and lettered forms only for numbers people write that way, digits past them. */
export function listNumber(value: number, format: string): string {
  if (format === 'none') return '';
  if (format === 'decimalZero') return String(value).padStart(2, '0');
  if (/Roman$/.test(format) && value >= 1 && value <= 3999) {
    let rest = value;
    let text = '';
    for (const [amount, letters] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as const) {
      while (rest >= amount) {
        text += letters;
        rest -= amount;
      }
    }
    return format === 'upperRoman' ? text.toUpperCase() : text;
  }
  if (/Letter$/.test(format) && value >= 1 && value <= 780) {
    const text = String.fromCharCode(97 + ((value - 1) % 26)).repeat(Math.ceil(value / 26));
    return format === 'upperLetter' ? text.toUpperCase() : text;
  }
  if (format === 'ordinal') return `${value}${value % 100 >= 11 && value % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][value % 10] ?? 'th')}`;
  return String(value);
}

type Level = { start: number; format: string; text: string; run: RunLook; paragraph: ParagraphLook; gap: string };

/** A document's lists, counting as their items come. */
export class Lists {
  private readonly levels = new Map<string, Map<number, Level>>();
  private readonly lists = new Map<string, { kind: string; starts: ReadonlyMap<number, number> }>();
  private readonly counts = new Map<string, number[]>();
  private readonly used = new Set<string>();
  constructor(root: XmlNode | undefined, theme: Theme) {
    for (const node of childrenOf(root, 'abstractNum')) {
      const levels = new Map<number, Level>();
      for (const level of childrenOf(node, 'lvl').slice(0, 9)) {
        const look = runLook(child(level, 'rPr'), theme);
        const format = child(level, 'numFmt')?.attributes.val ?? 'decimal';
        const text = (child(level, 'lvlText')?.attributes.val ?? '').slice(0, 255);
        levels.set(numberOf(level.attributes.ilvl) ?? 0, {
          start: Math.max(0, Math.min(1e9, Math.trunc(numberOf(child(level, 'start')?.attributes.val) ?? 1))),
          format,
          text: format === 'bullet' ? (isSignFont(look.font) ? [...text].map(signOf).join('') : plainSigns(text, undefined)) : text,
          // A bullet's sign font names no letters of its own: the sign is drawn like any other.
          run: isSignFont(look.font) ? { ...look, font: 'sans' } : look,
          paragraph: paragraphLook(child(level, 'pPr'), theme),
          gap: child(level, 'suff')?.attributes.val ?? 'tab',
        });
      }
      this.levels.set(node.attributes.abstractNumId ?? '', levels);
    }
    for (const node of childrenOf(root, 'num')) {
      const starts = new Map<number, number>();
      for (const change of childrenOf(node, 'lvlOverride')) {
        const start = numberOf(child(change, 'startOverride')?.attributes.val);
        if (start !== undefined) starts.set(numberOf(change.attributes.ilvl) ?? 0, Math.max(0, Math.min(1e9, Math.trunc(start))));
      }
      this.lists.set(node.attributes.numId ?? '', { kind: child(node, 'abstractNumId')?.attributes.val ?? '', starts });
    }
  }

  level(list: string | undefined, at: number): Level | undefined {
    const found = list === undefined || list === '0' ? undefined : this.lists.get(list);
    return found && this.levels.get(found.kind)?.get(at);
  }

  /** The next item's mark. */
  next(list: string, at: number): string {
    const { kind, starts } = this.lists.get(list)!;
    const levels = this.levels.get(kind)!;
    let counts = this.counts.get(kind);
    if (!counts) this.counts.set(kind, (counts = []));
    if (!this.used.has(list)) {
      this.used.add(list);
      for (const [level] of starts) counts.length = Math.min(counts.length, level);
    }
    const first = (depth: number) => starts.get(depth) ?? levels.get(depth)?.start ?? 1;
    for (let level = 0; level < at; level++) counts[level] ??= first(level);
    counts[at] = counts[at] === undefined ? first(at) : counts[at] + 1;
    counts.length = at + 1;
    const level = levels.get(at)!;
    return level.format === 'bullet' ? level.text : level.text.replace(/%([1-9])/g, (_, place: string) => listNumber(counts[Number(place) - 1] ?? 1, levels.get(Number(place) - 1)?.format ?? 'decimal'));
  }
}
