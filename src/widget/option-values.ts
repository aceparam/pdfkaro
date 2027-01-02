// Each tool's accepted values for each option it shows, written once. The
// registry lists the same values with their labels, and its test fails on any
// difference; an engine reads its own line here to check what it is sent, as
// engines read zip-limits.ts. A plain module: the engine, the worker and the
// page may all read it. Each tool's change adds its own line, such as
// `'add-page-numbers': { position: [...] }`.

import type { FontCharacterRule } from './form-limits';

/** Each tool's accepted values for each option, by tool id and option key. */
export const optionValues: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  'scan-to-pdf': { look: ['taken', 'black-white'] },
  'resize-pdf': { paper: ['a4', 'letter'] },
  'add-blank-pages': { first: ['no', 'yes'] },
  'pages-per-sheet': { count: ['2', '4', '6', '9'], paper: ['a4', 'letter'] },
  'pdf-booklet': { paper: ['a4', 'letter'] },
  'interleave-pdf': { second: ['last-first', 'first-first'] },
  'text-to-pdf': { paper: ['a4', 'letter'] },
  'web-page-to-pdf': { paper: ['a4', 'letter'] },
  'add-page-numbers': { position: ['bottom-left', 'bottom-centre', 'bottom-right', 'top-left', 'top-centre', 'top-right'] },
  'header-footer': { where: ['header', 'footer', 'both'], headerPlace: ['left', 'centre', 'right'], footerPlace: ['left', 'centre', 'right'] },
  'bates-numbering': { position: ['bottom-left', 'bottom-centre', 'bottom-right', 'top-left', 'top-centre', 'top-right'] },
  'ocr-pdf': { language: ['english', 'hindi', 'telugu', 'spanish', 'french', 'german'] },
  'sign-pdf': {
    source: ['type', 'draw', 'picture'],
    page: ['last', 'first', 'every'],
    position: ['bottom-left', 'bottom-centre', 'bottom-right', 'top-left', 'top-centre', 'top-right'],
  },
};

/**
 * The value an engine was sent for one of its options, when it is a string
 * among that option's accepted values; else `undefined`, which the engine
 * refuses before it reads the file. Only own keys count, so `__proto__` or
 * `toString` is never taken for a tool or an option.
 */
export function acceptedValue(
  tool: string,
  key: string,
  value: unknown,
  values: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = optionValues,
): string | undefined {
  if (typeof value !== 'string' || !Object.hasOwn(values, tool)) return undefined;
  const byKey = values[tool];
  if (byKey === undefined || !Object.hasOwn(byKey, key)) return undefined;
  const accepted = byKey[key];
  return accepted !== undefined && accepted.includes(value) ? value : undefined;
}

// ---------------------------------------------------------------------------
// Size targets. A page of a tool whose words declare a size target (`sizeTarget` in the registry) sets one of
// these through its preset, `{ target: '<key>' }`: never a choice on the page. A target counts in thousands, so
// "200 KB" is 200,000 bytes, which fits a form that counts either way. `binary` is the label counted in 1024s, read
// only by the byte rule in src/widget/target.ts. The engine reads its target through `acceptedTarget`.

export type SizeTargetKey = '100kb' | '200kb' | '500kb' | '1mb' | '2mb';

/** One target: its bytes, its label as the page names it, and the label counted in 1024s. */
export type SizeTarget = { bytes: number; label: string; binary: number };

/** Every target, in size order. */
export const sizeTargets: Readonly<Record<SizeTargetKey, SizeTarget>> = {
  '100kb': { bytes: 100_000, label: '100 KB', binary: 100 * 1024 },
  '200kb': { bytes: 200_000, label: '200 KB', binary: 200 * 1024 },
  '500kb': { bytes: 500_000, label: '500 KB', binary: 500 * 1024 },
  '1mb': { bytes: 1_000_000, label: '1 MB', binary: 1024 * 1024 },
  '2mb': { bytes: 2_000_000, label: '2 MB', binary: 2 * 1024 * 1024 },
};

/**
 * The target a page or a job names, when it is one of `sizeTargets`' own keys; else `undefined`, which the engine
 * refuses before it reads the file. Only own keys count, so `__proto__` or `toString` is never taken for a target.
 */
export function acceptedTarget(value: unknown): SizeTarget | undefined {
  if (typeof value !== 'string' || !Object.hasOwn(sizeTargets, value)) return undefined;
  return sizeTargets[value as SizeTargetKey];
}

// ---------------------------------------------------------------------------
// Texts. Each tool's typed texts, written once like the values above: the most
// characters and the character rule, by tool id and key. The registry holds only
// a text's words; its test checks each text has its line here and the reverse.
// The widget reads a line to check what is typed, and the tool's engine reads
// the same line, through `acceptedText`, to check what it is sent.

/** The rules for which characters a tool's typed text takes. One: the plain rules of `characterRules` are for form answers only. */
export type CharacterRule = 'standard-font';

/** What one text takes: the most characters, counted after cleaning, and its character rule. */
export type TextRule = {
  maxLength: number;
  characters: CharacterRule;
  /** The text must end with a digit, such as Bates numbering's first number, `ABC000123` (add-details-tools). Left out, any text. */
  endsWithDigit?: true;
};

export type TextTable = Readonly<Record<string, Readonly<Record<string, TextRule>>>>;

/** Each tool's texts, by tool id and key. Each tool's change adds its own line, such as `'watermark-pdf': { text: {...} }`. */
export const optionTexts: TextTable = {
  'watermark-pdf': { text: { maxLength: 50, characters: 'standard-font' } },
  'sign-pdf': { name: { maxLength: 50, characters: 'standard-font' } },
  'header-footer': { header: { maxLength: 100, characters: 'standard-font' }, footer: { maxLength: 100, characters: 'standard-font' } },
  'bates-numbering': { first: { maxLength: 40, characters: 'standard-font', endsWithDigit: true } },
};

/**
 * The characters the standard PDF fonts Helvetica, Times and Courier, in every weight, draw with
 * pdf-lib's encoding for them, Windows Western (WinAnsi): U+0020 to U+007E, U+00A0 to U+00FF less
 * the soft hyphen U+00AD (invisible in the field, but drawn as a hyphen), and the 27 characters
 * WinAnsi places at 0x80 to 0x9F. 217 in all. pdf-lib draws any other character as "?" without a word.
 */
const winAnsiExtra = [
  0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x017d, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022,
  0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x017e, 0x0178,
];
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, index) => from + index);

/** The rules for which characters a new password takes. One for now. (Written here, before the text rules built from it.) */
export type PasswordCharacterRule = 'printable-ascii';

/**
 * The characters each rule takes, as one inclusive range of code points. Printable ASCII, U+0020 to U+007E: the
 * only set every PDF reader turns into the same bytes for a 256-bit key (Adobe applies SASLprep first, PDF.js and
 * qpdf do not, and inside this range SASLprep changes nothing). Checked as a range everywhere, never as a set.
 * Written before the character rules, which build the form answers' plain-ASCII set from it.
 */
export const passwordCharacters: Readonly<Record<PasswordCharacterRule, { from: number; to: number }>> = {
  'printable-ascii': { from: 0x20, to: 0x7e },
};

const printable = passwordCharacters['printable-ascii'];

/**
 * The characters each rule takes, as code points. `'standard-font'` is a typed text's and a form box's; the two plain
 * rules are for form answers only (add-form-fields, design decision 4; the registry test refuses them for a text):
 * printable ASCII (95), and printable ASCII without `'` and `` ` `` (93), for fonts in which qpdf draws those two curly.
 */
export const characterRules: Readonly<Record<FontCharacterRule, ReadonlySet<number>> & Record<'any-letters', { has(point: number): boolean }>> = {
  'standard-font': new Set([...range(0x20, 0x7e), ...range(0xa0, 0xff).filter((point) => point !== 0xad), ...winAnsiExtra]),
  'plain-ascii': new Set(range(printable.from, printable.to)),
  'plain-ascii-no-quotes': new Set([...range(0x20, 0x26), ...range(0x28, 0x5f), ...range(0x61, 0x7e)]),
  // Every letter of every script, less exactly what `hasRefusedCharacter` (form-limits.ts) refuses, so no box or file
  // can hold a control character or a mark that turns text round (add-details-tools). Written as numbers, so this file
  // still imports nothing at run time; the unit test checks the two agree on every code point.
  'any-letters': {
    has: (point) =>
      point >= 0x20 &&
      !((point >= 0x7f && point <= 0x9f) || (point >= 0x2028 && point <= 0x202e) || (point >= 0x2066 && point <= 0x2069) || (point >= 0xd800 && point <= 0xdfff) || point === 0xfffe || point === 0xffff),
  },
};

/** The text as it is counted, checked and drawn: composed (NFC), then trimmed at both ends. Spaces inside are kept. */
export function cleanText(raw: string): string {
  return raw.normalize('NFC').trim();
}

/** What is wrong with a text. */
export type TextProblem = { kind: 'empty' } | { kind: 'no-digit' } | { kind: 'characters'; refused: string[] } | { kind: 'too-long'; length: number };

/**
 * What is wrong with a cleaned text, or null. Empty first, then characters the rule does not take
 * (each once, in the order typed), then length, counted by code point: a visitor who pasted a long
 * line in another script learns first that its characters cannot be used, which shortening would not fix.
 */
export function textProblem(text: string, rule: TextRule): TextProblem | null {
  if (text === '') return { kind: 'empty' };
  const takes = characterRules[rule.characters];
  const characters = [...text];
  const refused = [...new Set(characters.filter((character) => !takes.has(character.codePointAt(0) ?? -1)))];
  if (refused.length > 0) return { kind: 'characters', refused };
  if (characters.length > rule.maxLength) return { kind: 'too-long', length: characters.length };
  if (rule.endsWithDigit && !/[0-9]$/.test(text)) return { kind: 'no-digit' };
  return null;
}

/** A tool's own rule for one of its texts, or `undefined`. Only own keys count, as in `acceptedValue`. */
export function textRule(tool: string, key: string, table: TextTable = optionTexts): TextRule | undefined {
  if (!Object.hasOwn(table, tool)) return undefined;
  const byKey = table[tool];
  if (byKey === undefined || !Object.hasOwn(byKey, key)) return undefined;
  return byKey[key];
}

/**
 * For an engine: the cleaned text when `value` is a string with no problem under the tool's own
 * rule for `key`; else `undefined`, and the engine throws `TextRefused` before it reads the file.
 */
export function acceptedText(tool: string, key: string, value: unknown, table: TextTable = optionTexts): string | undefined {
  if (typeof value !== 'string') return undefined;
  const rule = textRule(tool, key, table);
  if (rule === undefined) return undefined;
  const text = cleanText(value);
  return textProblem(text, rule) === null ? text : undefined;
}

/** Thrown by an engine that refuses its text, before it reads the file. Known to the worker by its name. Its message never holds the text. */
export class TextRefused extends Error {
  override name = 'TextRefused';
  constructor() {
    super('The text was refused.');
  }
}

// ---------------------------------------------------------------------------
// Drawings. What a drawing is, written once: lines of whole-number points in the
// pad's own units. The pad (src/components/DrawingPad) makes it, the widget holds
// and sends it, and the tool's engine checks it here, through `acceptedDrawing`,
// before it reads the file. Each tool's most lines and points are written once
// too, by tool id and key; the registry holds only a drawing's words. A drawing
// is numbers only: nothing turns it into a picture.

/** The pad's own units: 1,000 across and 400 down, y counted down from the top; its line is 6 units wide. */
export const pad = { width: 1000, height: 400, line: 6 } as const;

/** A drawing: its lines, each a flat list of whole-number points [x0, y0, x1, y1, …] in the pad's units. */
export type Drawing = readonly (readonly number[])[];

/** What one drawing takes: the most lines and the most points in all. */
export type DrawingRule = { maxLines: number; maxPoints: number };

export type DrawingTable = Readonly<Record<string, Readonly<Record<string, DrawingRule>>>>;

/** Each tool's drawings, by tool id and key. Each tool's change adds its own line, such as `'sign-pdf': { drawing: {...} }`. */
export const optionDrawings: DrawingTable = {
  // Far past a signature (a slow one at 120 points a second for ten seconds is 1,200), and small enough that its form stays a few hundred kilobytes.
  'sign-pdf': { drawing: { maxLines: 200, maxPoints: 20000 } },
};

/** A tool's own rule for one of its drawings, or `undefined`. Only own keys count, as in `acceptedValue`. */
export function drawingRule(tool: string, key: string, table: DrawingTable = optionDrawings): DrawingRule | undefined {
  if (!Object.hasOwn(table, tool)) return undefined;
  const byKey = table[tool];
  if (byKey === undefined || !Object.hasOwn(byKey, key)) return undefined;
  return byKey[key];
}

/**
 * For an engine: the drawing when `value` is one under the tool's own rule for `key`; else
 * `undefined`, and the engine throws `DrawingRefused` before it reads the file. Sizes are checked
 * before any point is read: a plain array of 1 to `maxLines` lines, each a plain array (so a typed
 * array is refused) of an even length of at least 2, their lengths summed to no more than
 * `2 × maxPoints`. Only then each point, read by index so a hole is refused: a whole number (so NaN,
 * Infinity, text and null are refused), x from 0 to 1,000 and y from 0 to 400.
 */
export function acceptedDrawing(tool: string, key: string, value: unknown, table: DrawingTable = optionDrawings): Drawing | undefined {
  const rule = drawingRule(tool, key, table);
  if (rule === undefined || !Array.isArray(value)) return undefined;
  const lines: unknown[] = value;
  if (lines.length < 1 || lines.length > rule.maxLines) return undefined;
  let total = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const line: unknown = lines[index];
    if (!Array.isArray(line) || line.length < 2 || line.length % 2 !== 0) return undefined;
    total += line.length;
    if (total > 2 * rule.maxPoints) return undefined;
  }
  for (const line of lines as unknown[][]) {
    for (let index = 0; index < line.length; index += 1) {
      const v: unknown = line[index];
      if (typeof v !== 'number' || !Number.isInteger(v)) return undefined;
      const most = index % 2 === 0 ? pad.width : pad.height;
      if (v < 0 || v > most) return undefined;
    }
  }
  return lines as Drawing;
}

/** Thrown by an engine that refuses its drawing, before it reads the file. Known to the worker by its name. Its message never holds the drawing. */
export class DrawingRefused extends Error {
  override name = 'DrawingRefused';
  constructor() {
    super('The drawing was refused.');
  }
}

// ---------------------------------------------------------------------------
// Pictures. What a picture option may be, written once: each tool's types (JPG,
// PNG or both) and the sizes in bytes and pixels above which the page shows a
// notice. Nothing is refused for its size (SPEC.md sets no fixed size limit). The
// page sniffs a pick's first bytes against the types, the tool's engine reads the
// same line to check a picture before the job (`pictureOutcome` in
// src/engines/picture.ts) and again when it runs (`acceptedPicture`); the registry
// holds only a picture's words.

/** A picture option's types. Not `PictureType`, which src/engines/picture.ts already uses for 'jpeg' | 'png'. */
export type PictureMime = 'image/jpeg' | 'image/png';

/** What one picture may be: its types, and the sizes above which the page shows a notice. Nothing is refused for its size. */
export type PictureRule = { types: readonly PictureMime[]; noticeBytes: number; noticePixels: number };

export type PictureTable = Readonly<Record<string, Readonly<Record<string, PictureRule>>>>;

/** Each tool's pictures, by tool id and key. Each tool's change adds its own line, such as `'sign-pdf': { picture: {...} }`. */
export const optionPictures: PictureTable = {
  // A notice, not a limit: 16 million pixels is the cap PDF to JPG sets on each picture it makes, and 8 MB is half the drawing step's fixed 16 MB of room.
  'sign-pdf': { picture: { types: ['image/jpeg', 'image/png'], noticeBytes: 8 * 1024 * 1024, noticePixels: 16_000_000 } },
};

/** A tool's own rule for one of its pictures, or `undefined`. Only own keys count, as in `acceptedValue`. */
export function pictureRule(tool: string, key: string, table: PictureTable = optionPictures): PictureRule | undefined {
  if (!Object.hasOwn(table, tool)) return undefined;
  const byKey = table[tool];
  if (byKey === undefined || !Object.hasOwn(byKey, key)) return undefined;
  return byKey[key];
}

/** Thrown by an engine that refuses its picture, before it reads the file. Known to the worker by its name. Its message holds nothing of the picture. */
export class PictureRefused extends Error {
  override name = 'PictureRefused';
  constructor() {
    super('The picture was refused.');
  }
}

/**
 * Thrown by an engine that finds the picture alone would make its new file pass its size budget. Known to
 * the worker by its name. Its message holds nothing of the picture: the page names it from its own state.
 */
export class PictureTooLarge extends Error {
  override name = 'PictureTooLarge';
  constructor() {
    super('The picture is too large to place.');
  }
}

// ---------------------------------------------------------------------------
// New passwords. What a password the visitor sets may hold, written once: each
// tool's most characters and character rule, by tool id and key. The registry
// holds only its words. The widget checks what is typed here, and the tool's
// engine checks what it is sent with `acceptedPassword`. A password is never
// changed: not trimmed, not composed, not cut.


/** What one new password takes: the most characters (1 to 127, the format's own limit for a 256-bit key) and its character rule. */
export type PasswordRule = { maxLength: number; characters: PasswordCharacterRule };

export type PasswordTable = Readonly<Record<string, Readonly<Record<string, PasswordRule>>>>;

/** Each tool's new passwords, by tool id and key. */
export const optionPasswords: PasswordTable = {
  // 127 is the format's own limit for a 256-bit key.
  'protect-pdf': { newPassword: { maxLength: 127, characters: 'printable-ascii' } },
};

/** What is wrong with a new password. It holds nothing of the password: no character and no length. */
export type PasswordProblem = { kind: 'empty' } | { kind: 'characters' } | { kind: 'edge-space' } | { kind: 'too-long' };

/**
 * What is wrong with one password as typed, or null. Empty first, then characters the rule does not take, then a
 * space first or last, then length, so a visitor who pasted a long line in another script first learns its
 * characters cannot be used. Counted by UTF-16 length, which equals bytes for the characters the rule takes.
 * Never changes the password: no trimming, composing or cutting.
 */
export function passwordProblem(password: string, rule: PasswordRule): PasswordProblem | null {
  if (password === '') return { kind: 'empty' };
  const range = Object.hasOwn(passwordCharacters, rule.characters) ? passwordCharacters[rule.characters] : undefined;
  for (let index = 0; index < password.length; index += 1) {
    const unit = password.charCodeAt(index);
    if (range === undefined || unit < range.from || unit > range.to) return { kind: 'characters' };
  }
  if (password.startsWith(' ') || password.endsWith(' ')) return { kind: 'edge-space' };
  if (password.length > rule.maxLength) return { kind: 'too-long' };
  return null;
}

/** A tool's own rule for one of its new passwords, or `undefined`. Only own keys count, as in `acceptedValue`. */
export function passwordRule(tool: string, key: string, table: PasswordTable = optionPasswords): PasswordRule | undefined {
  if (!Object.hasOwn(table, tool)) return undefined;
  const byKey = table[tool];
  if (byKey === undefined || !Object.hasOwn(byKey, key)) return undefined;
  return byKey[key];
}

/**
 * For an engine: `value` itself, the very string it was sent, when it is a string with no problem under the tool's
 * own rule for `key`; else `undefined`, and the engine throws `PasswordRefused` before it reads the file.
 */
export function acceptedPassword(tool: string, key: string, value: unknown, table: PasswordTable = optionPasswords): string | undefined {
  if (typeof value !== 'string') return undefined;
  const rule = passwordRule(tool, key, table);
  if (rule === undefined) return undefined;
  return passwordProblem(value, rule) === null ? value : undefined;
}

/** Thrown by an engine that refuses its new password, before it reads the file. Known to the worker by its name. Its message never holds the password. */
export class PasswordRefused extends Error {
  override name = 'PasswordRefused';
  constructor() {
    super('The password was refused.');
  }
}

// ---------------------------------------------------------------------------
// Placements (add-page-placement, design decision 2). What a placement is, written once: a list of items, each a page
// number and a box on that page as shown (after its crop box, user unit and turn, by the rule `pageBox` in
// src/engines/pages.ts uses and PDF.js's viewport follows), upright, measured from its top-left corner, in whole
// hundredths of a point. The page (src/components/PagePlacer) makes it, the widget holds and sends it, and the tool's
// engine checks it, through `acceptedPlacements` in src/engines/places.ts (add-placement-contents: the checks live
// there, so the file every tool fetches after a pick does not carry them), before it reads the file, then fits each item
// to its page with `fitPlace` (src/engines/places.ts, design departure 1). Each tool's most items, smallest side, starting size and whether a box keeps its
// shape are written once too, by tool id and key; the registry holds only a placement's words.

/** A whole number of hundredths of a point. */
export type Hundredths = number;

/** One placed item: its page (from 1) and its box on that page as shown, upright, from the top-left corner. */
export type Place = { page: number; left: Hundredths; top: Hundredths; width: Hundredths; height: Hundredths };

/**
 * One kind of item's rule (add-placement-contents): whether it holds a text, under the existing text rules, and its own
 * starting size in points. Its words are in the registry (`PlacementKind`), under the same value.
 */
export type PlacementKindRule = {
  text?: TextRule;
  /** A kind that holds a picture (add-placement-pictures): its types and notice sizes, as a picture option's. Never beside `text`. */
  picture?: PictureRule;
  initial?: { width: number; height: number };
};

/**
 * What one placement takes: the most items (1 to 1,000), the smallest side and the starting size in points, whether the
 * handle keeps a box's shape and, for a placement with kinds, each kind's rule by its value.
 */
export type PlacementRule = {
  maxItems: number;
  minSide: number;
  initial: { width: number; height: number };
  keepShape: boolean;
  kinds?: Readonly<Record<string, PlacementKindRule>>;
};

/** What one placed item holds, beside its place (item i of the contents for place i): its kind and, when its kind holds words, its text. */
export type PlacedContent = {
  kind: string;
  text?: string;
  /** Never sent: the page's token for an item's picture lives on its own content type (src/widget/held-content.ts), so passing one through is a type error. */
  picture?: never;
};

export type PlacementTable = Readonly<Record<string, Readonly<Record<string, PlacementRule>>>>;

/**
 * Each tool's placements, by tool id and key: Edit PDF's (add-edit-pdf, design decision 2). The harness tools' lines are written here as a
 * literal under the build flag, never imported from src/harness/, so a production build, where the flag is the
 * constant false, folds it away. Vitest defines the flag as true, so unit tests see the harness line.
 */
export const optionPlacements: PlacementTable = {
  // 100 items, 200 characters a text, a smallest side of 6 points (about 2 mm); each kind's own starting size.
  'edit-pdf': {
    places: {
      maxItems: 100,
      minSide: 6,
      initial: { width: 144, height: 24 },
      keepShape: false,
      kinds: {
        text: { text: { maxLength: 200, characters: 'standard-font' } },
        rectangle: { initial: { width: 144, height: 72 } },
        line: { initial: { width: 144, height: 12 } },
        highlight: { initial: { width: 144, height: 16 } },
        whiteout: {},
      },
    },
  },
  // Black boxes (add-picture-tools): one plain kind, about a line of text to start with.
  'redact-pdf': { places: { maxItems: 100, minSide: 6, initial: { width: 144, height: 24 }, keepShape: false } },
  // `typeof` first: Node (the end-to-end tests read the engines, and so this file, with no bundler) defines no flag, and
  // reads no harness line. The bundler and Vitest replace the flag itself.
  ...(typeof __PDFKARO_HARNESS__ !== 'undefined' && __PDFKARO_HARNESS__
    ? {
        'harness-placement': { places: { maxItems: 5, minSide: 12, initial: { width: 144, height: 48 }, keepShape: false } },
        'harness-placement-shape': { places: { maxItems: 5, minSide: 12, initial: { width: 144, height: 48 }, keepShape: true } },
        'harness-placement-kinds': {
          // 100, not the plan's 5: the timing check types into one item with 100 placed (design departure 2).
          places: {
            maxItems: 100,
            minSide: 12,
            initial: { width: 144, height: 48 },
            keepShape: false,
            kinds: { box: { initial: { width: 72, height: 72 } }, label: { text: { maxLength: 20, characters: 'standard-font' } } },
          },
        },
        // A plain kind and a kind that holds a picture (add-placement-pictures, design decision 10).
        'harness-placement-pictures': {
          places: {
            maxItems: 100,
            minSide: 12,
            initial: { width: 144, height: 48 },
            keepShape: false,
            kinds: {
              box: {},
              photo: { picture: { types: ['image/jpeg', 'image/png'], noticeBytes: 8 * 1024 * 1024, noticePixels: 16_000_000 }, initial: { width: 144, height: 144 } },
            },
          },
        },
      }
    : {}),
};

/** A tool's own rule for one of its placements, or `undefined`. Only own keys count, as in `acceptedValue`. */
export function placementRule(tool: string, key: string, table: PlacementTable = optionPlacements): PlacementRule | undefined {
  if (!Object.hasOwn(table, tool)) return undefined;
  const byKey = table[tool];
  if (byKey === undefined || !Object.hasOwn(byKey, key)) return undefined;
  return byKey[key];
}

/**
 * The id of the sentence of a placement's typed field that holds a value that does not fit, which the main button points
 * at too, from the placement's own id. Written once here, beside the placement rules the workspace already reads; the
 * workspace passes it to the lazy placer as its `errorId`, so the placer imports nothing from this module (design
 * departure 3).
 */
export const placementErrorId = (id: string) => `${id}-field-error`;
