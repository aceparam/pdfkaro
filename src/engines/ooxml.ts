// What Word, Excel and PowerPoint files share (add-office-to-pdf, design decisions 2 to 5): which kind a zipped Office
// file is, its parts and the links between them, its theme's colours and fonts, and the units they measure in. A link
// that leaves the file is never followed. Plain functions: no page, no fetch.

import type { Crop, Family, PdfWriter, PlacedPicture } from './pdf-draw';
import { FileDamaged } from './picture';
import type { EngineTools, InspectOutcome } from './types';
import { child, childrenOf, few, numberOf, readTree, readXml, XmlBudget, XmlDamaged, xmlText, XmlTooLarge, maxTreeNodes, type XmlNode } from './xml';
import { maxPictureBytes, ZipDamaged, ZipFile, ZipTooLarge } from './zip-read';
import type { Fflate } from './zlib';
import { OutputTooLarge } from '../widget/zip-limits';

export type OfficeKind = 'word' | 'excel' | 'powerpoint';

const mainTypes: Readonly<Record<OfficeKind, RegExp>> = {
  word: /wordprocessingml\.(?:document|template)\.main|ms-word\.(?:document|template)\.macroEnabled/i,
  excel: /spreadsheetml\.(?:sheet|template)\.main|ms-excel\.(?:sheet|template)\.macroEnabled/i,
  powerpoint: /presentationml\.(?:presentation|slideshow|template)\.main|ms-powerpoint\.(?:presentation|slideshow|template)\.macroEnabled/i,
};

/** How an older or password-protected Office file starts: both are kept in the same older container. */
export const oldOfficeMark = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] as const;
export const isOldOffice = (bytes: Uint8Array): boolean => oldOfficeMark.every((byte, index) => bytes[index] === byte);

export type Relation = { target: string; kind: string; external: boolean };

/** A target's place in the file, from the part that names it; nothing for one that climbs out of the file. */
export function placeOf(from: string, target: string): string | undefined {
  const parts = target.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const step of target.split('/')) {
    if (step === '' || step === '.') continue;
    if (step === '..') {
      if (parts.length === 0) return undefined;
      parts.pop();
    } else parts.push(step);
  }
  return parts.join('/');
}

/** An open Office file: its parts as text or trees, and where each part's links go. */
export class OfficeFile {
  readonly budget = new XmlBudget();
  private readonly trees = new XmlBudget(maxTreeNodes);
  private readonly relations = new Map<string, ReadonlyMap<string, Relation>>();
  /** The first inside part of each kind a part names. */
  private readonly kinds = new Map<string, Map<string, string>>();
  constructor(
    readonly zip: ZipFile,
    readonly main: string,
    readonly kind: OfficeKind,
  ) {}

  text(part: string): string | undefined {
    const bytes = this.zip.read(part);
    return bytes && xmlText(bytes);
  }

  tree(part: string): XmlNode | undefined {
    const text = this.text(part);
    return text === undefined ? undefined : readTree(text, this.trees);
  }

  /** Where a part's links go, by their ids. */
  links(part: string): ReadonlyMap<string, Relation> {
    const known = this.relations.get(part);
    if (known) return known;
    const slash = part.lastIndexOf('/') + 1;
    const found = new Map<string, Relation>();
    const root = this.tree(`${part.slice(0, slash)}_rels/${part.slice(slash)}.rels`);
    for (const each of childrenOf(root, 'Relationship')) {
      const { Id, Target, Type, TargetMode } = each.attributes;
      if (Id === undefined || Target === undefined || Type === undefined) continue;
      const external = TargetMode === 'External';
      const target = external ? Target : placeOf(part, Target);
      if (target !== undefined) found.set(Id, { target, kind: Type.slice(Type.lastIndexOf('/') + 1), external });
    }
    this.relations.set(part, found);
    return found;
  }

  /** The part of a kind a part links to, such as its styles. */
  linked(part: string, kind: string): string | undefined {
    let found = this.kinds.get(part);
    if (!found) {
      found = new Map();
      for (const link of this.links(part).values()) if (!link.external && !found.has(link.kind)) found.set(link.kind, link.target);
      this.kinds.set(part, found);
    }
    return found.get(kind);
  }

  /** The inside picture a link names, put into the PDF once. Outside pictures are never fetched: they are left out. */
  picture(writer: PdfWriter, part: string, id: string | undefined): Promise<PlacedPicture | undefined> {
    const link = id === undefined ? undefined : this.links(part).get(id);
    if (!link || link.external) {
      if (id !== undefined) writer.leftOut += 1;
      return Promise.resolve(undefined);
    }
    return writer.picture(link.target, () => this.zip.read(link.target, maxPictureBytes));
  }
}

async function need<T>(tools: EngineTools, name: string): Promise<T> {
  const make = tools[name];
  if (!make) throw new Error(`${name} was not given to the engine.`);
  return (await make()) as T;
}

/** Opens a zipped Office file of any of the three kinds; nothing for a zip that is none of them. */
export async function openOffice(file: Uint8Array, tools: EngineTools): Promise<OfficeFile | undefined> {
  const zip = new ZipFile(file, await need<Fflate>(tools, 'fflate'));
  const types = zip.read('[Content_Types].xml', 4 * 1024 * 1024);
  const links = zip.read('_rels/.rels', 1024 * 1024);
  if (!types || !links) return undefined;
  const root = readTree(xmlText(links), new XmlBudget(10_000));
  const target = childrenOf(root, 'Relationship').find((each) => /\/officeDocument$/.test(each.attributes.Type ?? ''))?.attributes.Target;
  const main = target === undefined ? undefined : placeOf('', target);
  if (!main || !zip.has(main)) return undefined;
  const typed = readTree(xmlText(types), new XmlBudget(200_000));
  const is = childrenOf(typed, 'Override').find((each) => each.attributes.PartName?.replace(/^\//, '').toLowerCase() === main.toLowerCase())?.attributes.ContentType ?? '';
  const kind = (Object.keys(mainTypes) as OfficeKind[]).find((each) => mainTypes[each].test(is));
  return kind && new OfficeFile(zip, main, kind);
}

/** What a picked file is, for the page: of the kind a tool takes, or why it is not. Only the file's own list is read. */
export async function inspectOffice(file: Uint8Array, kind: OfficeKind, tools: EngineTools): Promise<InspectOutcome> {
  if (isOldOffice(file)) return { kind: 'unsupported', reason: 'old-office' };
  try {
    const office = await openOffice(file, tools);
    if (!office) return { kind: 'damaged' };
    return office.kind === kind ? { kind: 'ready', pages: 1 } : { kind: 'unsupported', reason: 'other-office' };
  } catch (error) {
    if (error instanceof ZipTooLarge || error instanceof XmlTooLarge) return { kind: 'unsupported', reason: 'large-office' };
    if (error instanceof ZipDamaged || error instanceof XmlDamaged) return { kind: 'damaged' };
    throw error;
  }
}

/** Runs a job's reading, giving a part that cannot be read, or one too large, as the failure the page has words for. */
export async function reading<T>(job: () => Promise<T>): Promise<T> {
  try {
    return await job();
  } catch (error) {
    if (error instanceof ZipDamaged || error instanceof XmlDamaged) throw new FileDamaged(1);
    if (error instanceof ZipTooLarge || error instanceof XmlTooLarge) throw new OutputTooLarge();
    throw error;
  }
}

/**
 * Reads a long part as it comes, giving each element of a name as a tree once it is whole (the outermost one only), so
 * no more than one of them is ever held.
 */
export function eachElement(text: string, names: ReadonlySet<string>, budget: XmlBudget, take: (node: XmlNode) => void): void {
  const stack: XmlNode[] = [];
  let held = 0;
  readXml(
    text,
    {
      open(name, attributes) {
        if (stack.length === 0 && !names.has(name)) return;
        if (++held > maxTreeNodes) throw new XmlTooLarge();
        const node: XmlNode = { name, attributes, children: [], text: '' };
        stack.at(-1)?.children.push(node);
        stack.push(node);
      },
      close() {
        const node = stack.pop();
        if (node && stack.length === 0) {
          held = 0;
          take(node);
        }
      },
      text(piece) {
        const node = stack.at(-1);
        if (node) node.text += piece;
      },
    },
    budget,
  );
}

/** Lengths: a twentieth of a point, and a 12,700th. */
export const twips = (value: string | undefined): number | undefined => {
  const number = numberOf(value?.replace(/pt$/, ''));
  return number === undefined ? undefined : value!.endsWith('pt') ? number : number / 20;
};
export const emu = (value: string | undefined): number => Math.max(-20_000, Math.min(20_000, (numberOf(value) ?? 0) / 12_700));

/** Whether a setting such as `<w:b/>` is on. */
export const isOn = (node: XmlNode | undefined): boolean | undefined => (node ? !/^(?:0|false|off|none)$/i.test(node.attributes.val ?? '1') : undefined);

/** The standard font nearest to a named one: with serifs, with letters of one width, or neither. */
export function familyOf(font: string | undefined): Family | undefined {
  if (font === undefined) return undefined;
  const name = font.slice(0, 100).toLowerCase();
  if (/courier|consolas|mono|menlo|lucida console|typewriter/.test(name)) return 'mono';
  if (/sans/.test(name)) return 'sans';
  return /times|cambria|georgia|garamond|roman|antiqua|palatino|serif|minion|century|constantia|didot|bodoni|baskerville|bookman|caslon|utopia|perpetua|rockwell|nimbus rom|song|ming|mincho/.test(name) ? 'serif' : 'sans';
}

/** What the letters of the sign fonts stand for: their bullets, arrows and ticks; any other is a bullet. */
const signs: Readonly<Record<string, string>> = {
  a7: '\u25AA', a8: '\u25FB', '6c': '\u25CF', '6e': '\u25A0', '6f': '\u25A1', '71': '\u2751', '76': '\u2756', d8: '\u27A2', e0: '\u2192', df: '\u2190', e8: '\u2794', fc: '\u2713', fb: '\u2717', fe: '\u2611', '9f': '\u2022', b7: '\u2022',
} as Record<string, string>;
export function signOf(letter: string): string {
  const code = letter.codePointAt(0)!;
  return signs[(code >= 0xf000 && code <= 0xf0ff ? code - 0xf000 : code).toString(16)] ?? '\u2022';
}
export const isSignFont = (font: string | undefined): boolean => font !== undefined && /^(?:wingdings|webdings|symbol)/i.test(font);
/** Text with the sign fonts' private letters as the signs they show. */
export const plainSigns = (text: string, font: string | undefined): string => (isSignFont(font) ? [...text].map((letter) => (letter === ' ' ? ' ' : signOf(letter))).join('') : text.replace(/[\uF000-\uF0FF]/g, signOf));

/** A file's theme: its colours by name, and its two fonts. */
export type Theme = { colours: ReadonlyMap<string, string>; major: string | undefined; minor: string | undefined };

export function themeOf(root: XmlNode | undefined): Theme {
  const elements = child(root, 'themeElements');
  const colours = new Map<string, string>();
  for (const each of child(elements, 'clrScheme')?.children ?? []) {
    const value = child(each, 'srgbClr')?.attributes.val ?? child(each, 'sysClr')?.attributes.lastClr;
    if (value && /^[0-9a-f]{6}$/i.test(value)) colours.set(each.name, value);
  }
  const fonts = child(elements, 'fontScheme');
  const font = (name: string) => child(child(fonts, name), 'latin')?.attributes.typeface || undefined;
  return { colours, major: font('majorFont'), minor: font('minorFont') };
}

const presets: Readonly<Record<string, string>> = {
  black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', cyan: '00FFFF', magenta: 'FF00FF', gray: '808080', grey: '808080', darkBlue: '00008B', darkCyan: '008B8B', darkGreen: '006400', darkMagenta: '8B008B', darkRed: '8B0000', darkYellow: '808000', darkGray: 'A9A9A9', lightGray: 'D3D3D3', orange: 'FFA500',
};
/** The sixteen colours text is highlighted with. */
export const highlightOf = (name: string | undefined): string | undefined => (name && name !== 'none' && Object.hasOwn(presets, name) ? (name === 'green' ? '00FF00' : presets[name]) : undefined);

const parts = (colour: string): [number, number, number] => [0, 2, 4].map((at) => parseInt(colour.slice(at, at + 2), 16) / 255) as [number, number, number];
const joined = (values: readonly number[]) => values.map((value) => Math.round(Math.max(0, Math.min(1, value)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();

/** A colour made lighter (`tint` above 0) or darker (below 0), as Excel's themes do. */
export function tinted(colour: string, tint: number): string {
  return joined(parts(colour).map((part) => (tint < 0 ? part * (1 + tint) : part + (1 - part) * tint)));
}

/** Shades and tints are mixed in light, not in the numbers a screen is given: these go from one to the other and back. */
const straight = (part: number) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);
const bent = (part: number) => (part <= 0.0031308 ? part * 12.92 : 1.055 * part ** (1 / 2.4) - 0.055);
/** A colour mixed with white, this share of it left. */
export const paler = (colour: string, share: number): string => joined(parts(colour).map((part) => bent(straight(part) * share + 1 - share)));

/** A drawing's colour element as six hexadecimal digits; `map` names which theme colour each text and background name is. */
export function drawingColour(holder: XmlNode | undefined, theme: Theme, map?: ReadonlyMap<string, string>, own?: string): { colour: string; clear: number } | undefined {
  const node = few(holder).find((each) => /^(?:srgbClr|schemeClr|sysClr|prstClr|scrgbClr|hslClr)$/.test(each.name));
  if (!node) return undefined;
  const value = node.attributes.val ?? '';
  let colour: string | undefined;
  if (node.name === 'srgbClr') colour = value;
  else if (node.name === 'sysClr') colour = node.attributes.lastClr ?? (value === 'window' ? 'FFFFFF' : '000000');
  else if (node.name === 'prstClr') colour = Object.hasOwn(presets, value) ? presets[value] : undefined;
  else if (node.name === 'scrgbClr') colour = joined(['r', 'g', 'b'].map((each) => (numberOf(node.attributes[each]) ?? 0) / 100_000));
  else if (node.name === 'schemeClr') colour = value === 'phClr' ? own : theme.colours.get(map?.get(value) ?? { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' }[value] ?? value);
  if (!colour || !/^[0-9a-f]{6}$/i.test(colour)) return undefined;
  let clear = 0;
  let values = parts(colour);
  for (const change of few(node)) {
    const share = (numberOf(change.attributes.val) ?? 100_000) / 100_000;
    if (change.name === 'alpha') clear = 1 - share;
    else if (change.name === 'shade') values = values.map((part) => bent(straight(part) * share)) as typeof values;
    else if (change.name === 'tint') values = values.map((part) => bent(straight(part) * share + 1 - share)) as typeof values;
    else if (change.name === 'lumMod' || change.name === 'lumOff') {
      const most = Math.max(...values);
      const least = Math.min(...values);
      const light = (most + least) / 2;
      const next = Math.max(0, Math.min(1, change.name === 'lumMod' ? light * share : light + share));
      // The same colour at another lightness: its distance from grey kept as a share of what that lightness allows.
      const room = (at: number) => 1 - Math.abs(2 * at - 1);
      const keep = room(light) > 0 ? room(next) / room(light) : 0;
      values = values.map((part) => next + (part - light) * keep) as typeof values;
    }
  }
  return { colour: joined(values), clear };
}

/** What a picture's `srcRect` leaves out, or nothing when it is shown whole. */
export function cropOf(fill: XmlNode | undefined): Crop | undefined {
  const box = child(fill, 'srcRect')?.attributes;
  if (!box) return undefined;
  const share = (value: string | undefined) => Math.max(-1, Math.min(0.999, (numberOf(value?.replace('%', '')) ?? 0) / (value?.endsWith('%') ? 100 : 100_000)));
  const crop = { left: share(box.l), top: share(box.t), right: share(box.r), bottom: share(box.b) };
  return Object.values(crop).some((each) => each !== 0) ? crop : undefined;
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
