// A small strict XML reader for the parts of Office files (add-office-to-pdf, design decision 4): one pass over the
// text, no recursion, with limits on depth and on the elements and attributes of a whole job. A document type
// declaration refuses the part, so no entity is ever defined, fetched or multiplied; only the five named entities and
// number references are read. Names are given without their prefix (`w:p` is `p`), except an attribute of the
// relationships namespace (`r:id`), which keeps `r:` whatever prefix the file gives it, so it is never mixed up with a
// plain `id`. Plain functions: no page, no fetch.

/** Not XML this site reads. */
export class XmlDamaged extends Error {
  override name = 'XmlDamaged';
  constructor() {
    super('A part of the file cannot be read.');
  }
}

/** More elements than a job takes. */
export class XmlTooLarge extends Error {
  override name = 'XmlTooLarge';
  constructor() {
    super('The file holds more parts than this tool takes.');
  }
}

export type Attributes = Readonly<Record<string, string>>;

/** What hears a part as it is read. An element with no content is opened and closed. */
export type XmlEvents = { open(name: string, attributes: Attributes): void; close(name: string): void; text?(text: string): void };

/** The deepest elements may be nested, the most attributes one may have, and the most elements and attributes a job reads as they come. */
export const maxXmlDepth = 256;
export const maxAttributes = 256;
/** The most letters kept of one attribute. */
export const maxAttributeText = 8192;
export const maxXmlNodes = 12_000_000;
/** The most a job keeps as trees, which take about 300 bytes each. */
export const maxTreeNodes = 1_000_000;

/** The elements and attributes a job may still read, shared by every part it opens. */
export class XmlBudget {
  constructor(private left = maxXmlNodes) {}
  spend(count: number): void {
    this.left -= count;
    if (this.left < 0) throw new XmlTooLarge();
  }
}

const named: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Text with its references read. A reference that is none of the known kinds makes the part unreadable. */
function decoded(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&([^;&]{0,10});?/g, (whole, name: string) => {
    if (!whole.endsWith(';')) throw new XmlDamaged();
    if (Object.hasOwn(named, name)) return named[name]!;
    const number = /^#(?:x([0-9a-fA-F]{1,6})|([0-9]{1,7}))$/.exec(name);
    const point = number ? (number[1] !== undefined ? parseInt(number[1], 16) : Number(number[2])) : -1;
    if (point < 1 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) throw new XmlDamaged();
    return String.fromCodePoint(point);
  });
}

const localName = (name: string) => name.slice(name.indexOf(':') + 1);
const nameEnd = /[\s=/>]/g;

/** A part's bytes as text: UTF-8, or UTF-16 with its mark. */
export function xmlText(bytes: Uint8Array): string {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch (error) {
    if (error instanceof TypeError) throw new XmlDamaged();
    throw error;
  }
}

/** Reads one part, telling `events` what it holds in order. */
export function readXml(text: string, events: XmlEvents, budget: XmlBudget): void {
  const stack: string[] = [];
  /** Prefixes bound to the relationships namespace, anywhere in the part. */
  const relationships = new Set<string>();
  let at = 0;
  let seen = false;
  while (at < text.length) {
    const open = text.indexOf('<', at);
    const end = open < 0 ? text.length : open;
    if (end > at) {
      if (stack.length > 0) events.text?.(decoded(text.slice(at, end)));
      else if (text.slice(at, end).trim() !== '') throw new XmlDamaged();
    }
    if (open < 0) break;
    const next = text[open + 1];
    if (next === '?') {
      const close = text.indexOf('?>', open);
      if (close < 0) throw new XmlDamaged();
      at = close + 2;
      continue;
    }
    if (next === '!') {
      if (text.startsWith('<!--', open)) {
        const close = text.indexOf('-->', open + 4);
        if (close < 0) throw new XmlDamaged();
        at = close + 3;
      } else if (text.startsWith('<![CDATA[', open) && stack.length > 0) {
        const close = text.indexOf(']]>', open);
        if (close < 0) throw new XmlDamaged();
        events.text?.(text.slice(open + 9, close));
        at = close + 3;
      } else throw new XmlDamaged();
      continue;
    }
    if (next === '/') {
      const close = text.indexOf('>', open);
      const name = close < 0 ? '' : text.slice(open + 2, close).trimEnd();
      if (close < 0 || stack.pop() !== name) throw new XmlDamaged();
      events.close(localName(name));
      at = close + 1;
      continue;
    }
    // An element's start: its name, then its attributes.
    if (stack.length === 0 && seen) throw new XmlDamaged();
    seen = true;
    nameEnd.lastIndex = open + 1;
    const nameStop = nameEnd.exec(text)?.index ?? -1;
    if (nameStop <= open + 1) throw new XmlDamaged();
    const name = text.slice(open + 1, nameStop);
    const attributes: Record<string, string> = Object.create(null) as Record<string, string>;
    const held: [string, string][] = [];
    budget.spend(1);
    let count = 0;
    let cursor = nameStop;
    let empty = false;
    for (;;) {
      while (isSpace(text.charCodeAt(cursor))) cursor++;
      const mark = text[cursor];
      if (mark === '>') break;
      if (mark === '/') {
        if (text[cursor + 1] !== '>') throw new XmlDamaged();
        empty = true;
        cursor++;
        break;
      }
      const equals = text.indexOf('=', cursor);
      if (mark === undefined || equals < 0 || equals - cursor > 256) throw new XmlDamaged();
      // Counted before it is kept, so one element cannot hold more than the limit.
      if (++count > maxAttributes) throw new XmlDamaged();
      budget.spend(1);
      const key = text.slice(cursor, equals).trimEnd();
      let quote = equals + 1;
      while (isSpace(text.charCodeAt(quote))) quote++;
      const sign = text[quote];
      if (sign !== '"' && sign !== "'") throw new XmlDamaged();
      const stop = text.indexOf(sign, quote + 1);
      if (stop < 0) throw new XmlDamaged();
      // Cut where no setting, name or address goes: a layout's settings are read again for every shape that takes them.
      const value = decoded(text.slice(quote + 1, stop)).slice(0, maxAttributeText);
      if (key.startsWith('xmlns')) {
        if (/\/relationships$/.test(value)) relationships.add(key.slice(6));
      } else held.push([key, value]);
      cursor = stop + 1;
    }
    for (const [key, value] of held) {
      const colon = key.indexOf(':');
      const local = key.slice(colon + 1);
      const name = colon > 0 && relationships.has(key.slice(0, colon)) ? `r:${local}` : local;
      // An attribute with no prefix wins over one of another namespace with the same name.
      if (colon < 0 || !(name in attributes)) attributes[name] = value;
    }
    if (stack.length >= maxXmlDepth) throw new XmlDamaged();
    events.open(localName(name), attributes);
    if (empty) events.close(localName(name));
    else stack.push(name);
    at = cursor + 1;
  }
  if (!seen || stack.length > 0) throw new XmlDamaged();
}

const isSpace = (unit: number) => unit === 0x20 || unit === 0x0a || unit === 0x0d || unit === 0x09;

/** One element with what it holds. `text` is its own text, joined. */
export type XmlNode = { name: string; attributes: Attributes; children: XmlNode[]; text: string };

/** A whole part as elements. Only for parts an engine needs to look about in; long sheets are read as they come. */
export function readTree(text: string, budget: XmlBudget): XmlNode {
  const root: XmlNode = { name: '', attributes: {}, children: [], text: '' };
  const stack = [root];
  readXml(
    text,
    {
      open(name, attributes) {
        const node: XmlNode = { name, attributes, children: [], text: '' };
        stack.at(-1)!.children.push(node);
        stack.push(node);
      },
      close() {
        stack.pop();
      },
      text(piece) {
        stack.at(-1)!.text += piece;
      },
    },
    budget,
  );
  return root.children[0]!;
}

/** The first child of a name, and the one at the end of a path of names. */
export function child(node: XmlNode | undefined, name: string): XmlNode | undefined {
  if (!node) return undefined;
  const { children } = node;
  if (children.length <= 32) return children.find((each) => each.name === name);
  // One with many children may be asked again for every cell or paragraph that uses it: they are looked through once.
  let known = firsts.get(node);
  if (known?.size !== children.length) {
    known = { size: children.length, names: new Map() };
    for (const each of children) if (!known.names.has(each.name)) known.names.set(each.name, each);
    firsts.set(node, known);
  }
  return known.names.get(name);
}
const firsts = new WeakMap<XmlNode, { size: number; names: Map<string, XmlNode> }>();
export const childAt = (node: XmlNode | undefined, ...names: string[]): XmlNode | undefined => names.reduce<XmlNode | undefined>((at, name) => child(at, name), node);
export const childrenOf = (node: XmlNode | undefined, name: string): XmlNode[] => node?.children.filter((each) => each.name === name) ?? [];
/**
 * The first children of a small element: a fill, a colour or a shape's settings holds a handful. A look is worked out again
 * for every shape and paragraph that takes it, so what a crafted one holds past these is passed over.
 */
export const few = (node: XmlNode | undefined): readonly XmlNode[] => (node && node.children.length > 64 ? node.children.slice(0, 64) : (node?.children ?? []));
/** How much there is to an element and all in it: elements, attributes and letters, for work done again on each use. */
export function sizeOf(node: XmlNode | undefined): number {
  if (!node) return 0;
  let size = 0;
  const waiting = [node];
  while (waiting.length > 0) {
    const each = waiting.pop()!;
    size += 1 + Object.keys(each.attributes).length + each.text.length;
    for (const inner of each.children) waiting.push(inner);
  }
  return size;
}
/** An attribute as a finite number, or undefined. */
export function numberOf(value: string | undefined): number | undefined {
  if (value === undefined || value.length > 32 || !/^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/.test(value)) return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

/**
 * What an element holds, with each `AlternateContent` replaced by one of its branches: `Choice` when `chosen` takes it,
 * else `Fallback`, never both, so nothing is drawn twice.
 */
export function contentOf(node: XmlNode, chosen: (choice: XmlNode) => boolean = () => true): XmlNode[] {
  return node.children.flatMap((each) => {
    if (each.name !== 'AlternateContent') return [each];
    const branch = childrenOf(each, 'Choice').find(chosen) ?? child(each, 'Fallback');
    return branch ? contentOf(branch, chosen) : [];
  });
}

/** Every element under `node`, itself left out, in order and without recursion; both branches of an `AlternateContent`. */
export function* under(node: XmlNode): Generator<XmlNode> {
  const waiting = [...node.children].reverse();
  while (waiting.length > 0) {
    const next = waiting.pop()!;
    yield next;
    for (let index = next.children.length - 1; index >= 0; index--) waiting.push(next.children[index]!);
  }
}
