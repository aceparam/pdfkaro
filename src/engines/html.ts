// Reading a saved web page (add-office-to-pdf, design decision 9): an .html file, or the single file (.mhtml) browsers
// save, as a tree of elements. All of it is our own code: the page is never given to the browser's own parser, so no
// script in it runs, no address in it is asked for, and nothing of it reaches this site's page.
//
// A page is read as it stands, mistakes and all: there is no "damaged" HTML. Every step is linear in the file.

import type { XmlNode } from './xml';
import { XmlTooLarge } from './xml';

export const maxHtmlBytes = 64 * 1024 * 1024;
const maxNodes = 1_000_000;
const maxDepth = 256;
const maxAttributes = 256;
const maxAttribute = 64 * 1024;
/** One file's parts, the lines above each, and how deep parts may hold parts. */
const maxParts = 20_000;
const maxHeader = 64 * 1024;
const maxPartDepth = 4;
/** The most bytes the parts may come to once decoded. */
const maxDecoded = 256 * 1024 * 1024;

// Names for letters and signs, with their numbers in the order Unicode has them from the first of each run.
const named = new Map<string, string>();
const runs: readonly (readonly [number, string])[] = [
  [160, 'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'],
  [913, 'Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho'],
  [931, 'Sigma Tau Upsilon Phi Chi Psi Omega'],
  [945, 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigmaf sigma tau upsilon phi chi psi omega'],
];
for (const [first, names] of runs) for (const [index, name] of names.split(' ').entries()) named.set(name, String.fromCodePoint(first + index));
for (const pair of 'amp:38 lt:60 gt:62 quot:34 apos:39 OElig:338 oelig:339 Scaron:352 scaron:353 Yuml:376 fnof:402 circ:710 tilde:732 ensp:8194 emsp:8195 thinsp:8201 zwnj:8204 zwj:8205 lrm:8206 rlm:8207 ndash:8211 mdash:8212 lsquo:8216 rsquo:8217 sbquo:8218 ldquo:8220 rdquo:8221 bdquo:8222 dagger:8224 Dagger:8225 bull:8226 hellip:8230 permil:8240 prime:8242 Prime:8243 lsaquo:8249 rsaquo:8250 euro:8364 trade:8482 larr:8592 uarr:8593 rarr:8594 darr:8595 harr:8596 forall:8704 part:8706 exist:8707 empty:8709 nabla:8711 isin:8712 notin:8713 prod:8719 sum:8721 minus:8722 lowast:8727 radic:8730 prop:8733 infin:8734 ang:8736 and:8743 or:8744 cap:8745 cup:8746 int:8747 there4:8756 sim:8764 cong:8773 asymp:8776 ne:8800 equiv:8801 le:8804 ge:8805 sub:8834 sup:8835 sube:8838 supe:8839 oplus:8853 perp:8869 sdot:8901 loz:9674 spades:9824 clubs:9827 hearts:9829 diams:9830 check:10003 star:9734 starf:9733 phone:9742 inodot:305 rupee:8377'.split(' ')) {
  const [name, code] = pair.split(':') as [string, string];
  named.set(name, String.fromCodePoint(Number(code)));
}
/** Numbers 128 to 159 mean Windows' own letters there, as browsers read them. */
const windows = '\u20AC\u0081\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u008D\u017D\u008F\u0090\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u009D\u017E\u0178';

export function plain(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(?:#(\d{1,8})|#[xX]([0-9a-fA-F]{1,8})|([A-Za-z][A-Za-z0-9]{1,8}));?/g, (whole, ten: string | undefined, sixteen: string | undefined, name: string | undefined) => {
    if (name !== undefined) return named.get(name) ?? whole;
    const code = ten !== undefined ? Number(ten) : parseInt(sixteen!, 16);
    if (code >= 128 && code < 160) return windows[code - 128]!;
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code < 0xe000) ? String.fromCodePoint(code) : '\uFFFD';
  });
}

const empty = new Set('area base basefont bgsound br col embed frame hr img input keygen link meta param source track wbr'.split(' '));
/** Elements whose inside is letters, up to their own end tag, whatever it looks like. */
const raw = new Set('script style textarea title noembed noframes iframe xmp plaintext noscript'.split(' '));
const block = new Set('address article aside blockquote center details dialog dir div dl fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr main menu nav ol p pre section summary table ul'.split(' '));
/** An element whose start ends an open one left without its end tag, up to what holds both. */
const ends: Readonly<Record<string, readonly [readonly string[], readonly string[]]>> = {
  li: [['li'], ['ul', 'ol', 'menu', 'dir']],
  dt: [['dt', 'dd'], ['dl']],
  dd: [['dt', 'dd'], ['dl']],
  tr: [['tr', 'td', 'th', 'caption', 'colgroup'], ['table']],
  td: [['td', 'th'], ['tr', 'table']],
  th: [['td', 'th'], ['tr', 'table']],
  thead: [['tr', 'td', 'th', 'thead', 'tbody', 'tfoot', 'caption', 'colgroup'], ['table']],
  tbody: [['tr', 'td', 'th', 'thead', 'tbody', 'tfoot', 'caption', 'colgroup'], ['table']],
  tfoot: [['tr', 'td', 'th', 'thead', 'tbody', 'tfoot', 'caption', 'colgroup'], ['table']],
  option: [['option'], ['select']],
  optgroup: [['option', 'optgroup'], ['select']],
  body: [['head'], ['html']],
};

/** The page as a tree. Words are `#text` nodes, in their places. */
export function readHtml(text: string): XmlNode {
  const root: XmlNode = { name: '#page', attributes: {}, children: [], text: '' };
  const open: XmlNode[] = [root];
  /** How many of each name are open, so an end tag with no start is passed over at once. */
  const count = new Map<string, number>();
  let nodes = 0;
  const top = () => open.at(-1)!;
  const add = (node: XmlNode) => {
    if (++nodes > maxNodes) throw new XmlTooLarge();
    top().children.push(node);
  };
  const say = (words: string) => {
    if (words !== '') add({ name: '#text', attributes: {}, children: [], text: words });
  };
  const pop = () => {
    const { name } = open.pop()!;
    count.set(name, count.get(name)! - 1);
  };
  let at = 0;
  const { length } = text;
  const tag = /[A-Za-z][^\s/>\0]{0,63}/y;
  const gap = /[\s/]+/y;
  const key = /[^\s/>=][^\s/>=]*/y;
  const equals = /\s*=\s*/y;
  const bare = /[^\s>]+/y;
  const take = (pattern: RegExp) => {
    pattern.lastIndex = at;
    const found = pattern.exec(text);
    if (found) at = pattern.lastIndex;
    return found?.[0];
  };
  while (at < length) {
    const next = text.indexOf('<', at);
    if (next < 0) {
      say(plain(text.slice(at)));
      break;
    }
    const after = text[next + 1] ?? '';
    if (!/[A-Za-z/!?]/.test(after)) {
      // A "<" that starts nothing is a letter.
      say(plain(text.slice(at, next + 1)));
      at = next + 1;
      continue;
    }
    say(plain(text.slice(at, next)));
    at = next;
    if (text.startsWith('<!--', at)) {
      const end = text.indexOf('-->', at + 2);
      at = end < 0 ? length : end + 3;
      continue;
    }
    if (after === '!' || after === '?') {
      const end = text.indexOf('>', at);
      at = end < 0 ? length : end + 1;
      continue;
    }
    if (after === '/') {
      at += 2;
      const name = take(tag)?.toLowerCase();
      const end = text.indexOf('>', at);
      at = end < 0 ? length : end + 1;
      if (!name || !count.get(name)) continue;
      // An end tag reaches no further than the table cell it is in.
      const stop = name === 'table' || name === 'tr' || name === 'tbody' || name === 'thead' || name === 'tfoot' || name === 'td' || name === 'th' || name === 'body' || name === 'html';
      let found = open.length - 1;
      while (found > 0 && open[found]!.name !== name && (stop || (open[found]!.name !== 'td' && open[found]!.name !== 'th'))) found--;
      if (open[found]!.name === name) while (open.length > found) pop();
      continue;
    }
    at += 1;
    const name = take(tag)!.toLowerCase();
    const attributes: Record<string, string> = {};
    let held = 0;
    let closed = false;
    while (at < length) {
      const space = take(gap);
      if (text[at] === '>') {
        closed = space?.endsWith('/') ?? false;
        at++;
        break;
      }
      const word = take(key);
      if (word === undefined) {
        at++;
        continue;
      }
      let value = '';
      if (take(equals) !== undefined) {
        const quote = text[at];
        if (quote === '"' || quote === "'") {
          const end = text.indexOf(quote, at + 1);
          value = text.slice(at + 1, end < 0 ? length : end);
          at = end < 0 ? length : end + 1;
        } else value = take(bare) ?? '';
      }
      const own = word.toLowerCase();
      if (++held <= maxAttributes && !Object.hasOwn(attributes, own) && /^(?:href|src|alt|hidden|style|colspan|rowspan|align|type|start|value|role|charset|content|http-equiv|width|height|border|dir|open|aria-hidden|bgcolor|color|reversed)$/.test(own)) {
        attributes[own] = own === 'src' ? plain(value) : plain(value.slice(0, maxAttribute));
      }
    }
    const rule = Object.hasOwn(ends, name) ? ends[name] : undefined;
    if (rule) {
      const [closes, within] = rule;
      let least = open.length;
      for (let index = open.length - 1; index > 0 && !within.includes(open[index]!.name); index--) if (closes.includes(open[index]!.name)) least = index;
      while (open.length > least) pop();
    } else if (block.has(name) && count.get('p')) {
      let index = open.length - 1;
      while (index > 0 && open[index]!.name !== 'p' && !/^(?:td|th|table|button|object)$/.test(open[index]!.name)) index--;
      if (open[index]!.name === 'p') while (open.length > index) pop();
    }
    const node: XmlNode = { name, attributes, children: [], text: '' };
    add(node);
    if (empty.has(name) || (closed && /^(?:path|circle|rect|line|use|g|polygon|svg)$/.test(name))) continue;
    if (raw.has(name)) {
      const end = new RegExp(`</${name}(?=[\\s/>])`, 'gi');
      end.lastIndex = at;
      const found = end.exec(text);
      const stop = found ? found.index : length;
      if (name === 'style' || name === 'title' || name === 'xmp') node.text = text.slice(at, Math.min(stop, at + 1024 * 1024));
      const close = found ? text.indexOf('>', stop) : -1;
      at = close < 0 ? length : close + 1;
      continue;
    }
    // Deeper than any page is set, an element's inside is read as its holder's.
    if (open.length < maxDepth) {
      open.push(node);
      count.set(name, (count.get(name) ?? 0) + 1);
    }
  }
  return root;
}

const decoderOf = (label: string | undefined): TextDecoder | undefined => {
  try {
    return label ? new TextDecoder(label) : undefined;
  } catch {
    return undefined;
  }
};

/** A page's bytes as text: by its mark, what it or its part says it is in, else UTF-8 where it reads as that. */
export function htmlText(bytes: Uint8Array, said?: string): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder('utf-8').decode(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  const start = latin(bytes.subarray(0, 4096));
  const own = /<meta[^>]{0,200}?charset\s*=\s*["']?\s*([\w:-]{1,40})/i.exec(start)?.[1];
  // A page that says UTF-16 in plain letters is not in it.
  const chosen = decoderOf(said) ?? decoderOf(own && /^utf-?16/i.test(own) ? 'utf-8' : own);
  if (chosen) return chosen.decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

const latin = (bytes: Uint8Array): string => {
  let out = '';
  for (let at = 0; at < bytes.length; at += 8192) out += String.fromCharCode(...bytes.subarray(at, at + 8192));
  return out;
};

/** Whether a file is a single-file web page: its first lines are the headers such a file starts with. */
export function isSingleFile(bytes: Uint8Array): boolean {
  const start = latin(bytes.subarray(0, 4096)).trimStart();
  if (!/^(?:[A-Za-z][\w-]{1,40}:[^\n]*(?:\n[ \t][^\n]*)*\n){2}/.test(start.replace(/\r/g, ''))) return false;
  return /^MIME-Version:/im.test(start) && /^Content-Type:\s*(?:multipart\/related|multipart\/alternative|text\/html)/im.test(start);
}
/** Safari's own saved form: a binary property list. */
export const isWebArchive = (bytes: Uint8Array): boolean => latin(bytes.subarray(0, 8)) === 'bplist00';

export type Inside = { type: string; bytes: Uint8Array };
export type SavedPage = { text: string; base: string | undefined; inside: ReadonlyMap<string, Inside> };

type Part = { type: string; settings: Map<string, string>; headers: Map<string, string>; from: number; to: number };

/** A single file's page and the pictures saved with it, by the addresses and ids the page names them with. */
export function readSingleFile(bytes: Uint8Array): SavedPage | undefined {
  // One letter a byte, so places in the text are places in the file.
  const text = latin(bytes);
  const parts: Part[] = [];
  const headed = (from: number, to: number): Part | undefined => {
    const limit = Math.min(to, from + maxHeader);
    const block = text.slice(from, limit);
    const end = /\r?\n\r?\n/.exec(block);
    if (!end) return undefined;
    const headers = new Map<string, string>();
    for (const line of block.slice(0, end.index).replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
      const colon = line.indexOf(':');
      if (colon > 0) headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
    }
    const [type = '', ...rest] = (headers.get('content-type') ?? 'text/plain').split(';');
    const settings = new Map<string, string>();
    for (const each of rest) {
      const equals = each.indexOf('=');
      if (equals > 0) settings.set(each.slice(0, equals).trim().toLowerCase(), each.slice(equals + 1).trim().replace(/^"|"$/g, ''));
    }
    return { type: type.trim().toLowerCase(), settings, headers, from: from + end.index + end[0].length, to };
  };
  const split = (part: Part, depth: number): void => {
    const mark = part.settings.get('boundary');
    if (!part.type.startsWith('multipart/')) {
      if (parts.length >= maxParts) throw new XmlTooLarge();
      parts.push(part);
      return;
    }
    if (!mark || depth >= maxPartDepth) return;
    // Looked for inside this part only, so parts within parts never look through the whole file again.
    const own = text.slice(part.from, part.to);
    const line = `\n--${mark}`;
    // The first mark can be the first line.
    let at = own.startsWith(line.slice(1)) ? -1 : own.indexOf(line);
    if (at < 0 && !own.startsWith(line.slice(1))) return;
    for (let seen = 1; ; seen++) {
      const start = at + line.length;
      if (own.startsWith('--', start)) break;
      const body = own.indexOf('\n', start);
      if (body < 0) break;
      const next = own.indexOf(line, body);
      const end = next < 0 ? own.length : next;
      if (seen > maxParts) throw new XmlTooLarge();
      const inner = headed(part.from + body + 1, part.from + (own[end - 1] === '\r' ? end - 1 : end));
      if (inner) split(inner, depth + 1);
      if (next < 0) break;
      at = next;
    }
  };
  const top = headed(0, text.length);
  if (!top) return undefined;
  split(top, 0);
  let decoded = 0;
  const open = (part: Part): Uint8Array => {
    const how = part.headers.get('content-transfer-encoding')?.toLowerCase();
    decoded += how === 'base64' ? ((part.to - part.from) * 3) / 4 : part.to - part.from;
    if (decoded > maxDecoded) throw new XmlTooLarge();
    if (how === 'base64') return fromBase64(text.slice(part.from, part.to)) ?? new Uint8Array();
    if (how === 'quoted-printable') return quoted(bytes.subarray(part.from, part.to));
    return bytes.subarray(part.from, part.to);
  };
  const page = parts.find((part) => part.type === 'text/html' || part.type === 'application/xhtml+xml');
  if (!page) return undefined;
  const base = page.headers.get('content-location') ?? top.headers.get('snapshot-content-location');
  const inside = new Map<string, Inside>();
  for (const part of parts) {
    if (!part.type.startsWith('image/')) continue;
    const held = { type: part.type, bytes: open(part) };
    const id = part.headers.get('content-id')?.replace(/^<|>$/g, '');
    const place = part.headers.get('content-location');
    if (id) inside.set(`cid:${id}`, held);
    if (place) inside.set(addressOf(place, base) ?? place, held);
  }
  return { text: htmlText(open(page), page.settings.get('charset')), base, inside };
}

/** An address in full, where the page says what it is part of. */
export function addressOf(address: string, base: string | undefined): string | undefined {
  try {
    return new URL(address.trim(), base).href;
  } catch {
    return undefined;
  }
}

const digits = new Int8Array(256).fill(-1);
for (const [index, letter] of [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].entries()) digits[letter.charCodeAt(0)] = index;
digits[45] = 62;
digits[95] = 63;

/** Base64 letters as bytes, spaces and line ends passed over; nothing where another letter stands. */
export function fromBase64(text: string): Uint8Array | undefined {
  const out = new Uint8Array(Math.ceil((text.length * 3) / 4));
  let size = 0;
  let held = 0;
  let bits = 0;
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at);
    if (code <= 32) continue;
    if (code === 61) break;
    const digit = code < 256 ? digits[code]! : -1;
    if (digit < 0) return undefined;
    held = ((held << 6) | digit) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[size++] = (held >> bits) & 0xff;
    }
  }
  return out.subarray(0, size);
}

function quoted(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length);
  let size = 0;
  const hex = (code: number | undefined) => (code === undefined ? NaN : parseInt(String.fromCharCode(code), 16));
  for (let at = 0; at < bytes.length; at++) {
    if (bytes[at] !== 61) {
      out[size++] = bytes[at]!;
      continue;
    }
    if (bytes[at + 1] === 10) at += 1;
    else if (bytes[at + 1] === 13 && bytes[at + 2] === 10) at += 2;
    else {
      const value = hex(bytes[at + 1]) * 16 + hex(bytes[at + 2]);
      if (Number.isNaN(value)) out[size++] = 61;
      else {
        out[size++] = value;
        at += 2;
      }
    }
  }
  return out.subarray(0, size);
}

/** The bytes of a `data:` address that holds a picture. */
export function dataPicture(address: string): Uint8Array | undefined {
  const head = /^data:image\/[\w.+-]{1,40}(?:;[\w=.-]{1,40}){0,4}?;base64,/i.exec(address.slice(0, 300));
  if (!head) return undefined;
  const body = address.slice(head[0].length);
  return fromBase64(body.includes('%') ? body.replace(/%(2B|2F|3D)/gi, (_, code: string) => String.fromCharCode(parseInt(code, 16))) : body);
}
