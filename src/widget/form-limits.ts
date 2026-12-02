// What a form's fields may be, written once (add-form-fields, design decision 2): read by the worker's message check
// (src/workers/messages.ts), the page's rules (form-fields.ts, form-answers.ts), the character rules
// (option-values.ts) and a form tool's engine. A plain module with no imports, so the message check never needs
// option-values.ts.

/** The most fields a form's reading may list. */
export const maxFields = 2000;
/** How many fields are shown at first, and added by each "Show the next …". */
export const fieldBatch = 200;
/** The most choices one radio group or drop-down may have. */
export const maxChoices = 500;
/** The most choices over every field of a form. */
export const maxAllChoices = 20_000;
/** The most characters in a label or a choice word, counted by code point. */
export const maxLabel = 200;
/** The most characters a text box's answer may take, counted by code point: the largest limit a field may have. */
export const maxAnswer = 1000;
/** The most later pages a field may say it also appears on; past that, `alsoOnMore`. */
export const maxAlsoOn = 20;

/** A form key: 16 lowercase hexadecimal characters (`formKeyOf` in form-answers.ts). No `g` flag, so `test` keeps no state. */
export const formKeyPattern = /^[0-9a-f]{16}$/;

/**
 * The character rules a form's text box may name: the standard fonts' Western European set, printable ASCII, and
 * printable ASCII without `'` and `` ` `` (for fonts in which qpdf draws them curly; the owner's decision of 2 Dec 2026,
 * "Refuse them there"). The sets themselves are in option-values.ts.
 */
export const fieldCharacterRules = ['standard-font', 'plain-ascii', 'plain-ascii-no-quotes'] as const;
export type FieldCharacterRule = (typeof fieldCharacterRules)[number];

/** Why a form's field is listed but left as it is (add-form-fields): each reason has the tool's own sentence (`formFields.reasons`). */
export const leftReasons = ['signature', 'script', 'read-only', 'cannot-fill-yet', 'cannot-check'] as const;
export type LeftReason = (typeof leftReasons)[number];

/**
 * Why a form tool turns a whole file away before the job (`unsupported` with one of these reasons): a form made with
 * XFA alone, more fields than it lists, or parts too large to check. Only an engine that declares `'form-fields'` may
 * give one, and each has the tool's own advice (`formFields.turnedAway`).
 */
export const turnedAwayReasons = ['xfa-only', 'too-many-fields', 'too-large-to-check'] as const;
export type TurnedAwayReason = (typeof turnedAwayReasons)[number];

/** Whether `value` is one of `list`, compared as a string, so a name such as `toString` is never one. */
export function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value);
}

/** A plain object, as a structured clone or JSON gives one: not an array, and made by `{}` or with no prototype. */
export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Whether `text` holds a character a form's words must not: every character the shared mark cleaning (marks.ts)
 * replaces (C0 controls, DEL and C1, U+2028 to U+202E, U+2066 to U+2069, U+FFFE, U+FFFF and unpaired surrogates), and
 * tab, line feed and carriage return, which the cleaning leaves alone but a label, value or choice word, being one
 * line, must not hold. Direction marks (LRM, RLM, ALM) and paired surrogates pass. One loop over the UTF-16 units that
 * makes nothing, so a text of emoji costs about what a text of letters does (`markUnnamed` would copy it).
 */
export function hasRefusedCharacter(text: string): boolean {
  return cleanCodePoints(text, text.length) < 0;
}

/**
 * How many code points `text` holds, counted in the same loop that looks for a refused character
 * (`hasRefusedCharacter`): -1 at the first refused character, or once the count passes `most`. One pass, nothing made.
 */
function cleanCodePoints(text: string, most: number): number {
  let count = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (count >= most) return -1;
    count += 1;
    const unit = text.charCodeAt(index);
    if (unit < 0x20 || (unit >= 0x7f && unit <= 0x9f)) return -1;
    if (unit < 0x2028) continue;
    if (unit <= 0x202e || (unit >= 0x2066 && unit <= 0x2069) || unit === 0xfffe || unit === 0xffff) return -1;
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = index + 1 < text.length ? text.charCodeAt(index + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) return -1;
      index += 1;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      return -1;
    }
  }
  return count;
}

/**
 * Whether `text` is one of a form's words: at most `most` code points and no character `hasRefusedCharacter` refuses,
 * read in one pass (a text over `2 × most` UTF-16 units is refused before it is read). The worker's message check.
 */
export function isCleanWithin(text: string, most: number): boolean {
  return text.length <= 2 * most && cleanCodePoints(text, most) >= 0;
}


// The last long text counted and its count: one answer is checked several times for one keystroke (its row, the main
// button's hold, the sentence said), and a pasted megabyte counted each time made a 43 to 57 ms task at CPU ×4.
let lastText = '';
let lastCount = 0;

/** How many code points `text` holds, counted by a plain loop, never by making an array of it. */
export function codePointLength(text: string): number {
  // One plain pass with the pair test written in place: this runs on a whole paste of any size, so it is
  // kept as cheap as a count can be (a pasted megabyte is answered by its length on every keystroke). The last text
  // over 4,096 units is remembered, so the same answer checked again is not counted again.
  if (text.length > 4096 && text === lastText) return lastCount;
  const units = text.length;
  let count = 0;
  for (let index = 0; index < units; index += 1) {
    const unit = text.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff && index + 1 < units) {
      const next = text.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) index += 1;
    }
    count += 1;
  }
  if (units > 4096) {
    lastText = text;
    lastCount = count;
  }
  return count;
}

/**
 * Whether `text` holds at most `max` code points. A UTF-16 length of at most `max` is accepted at once, and one over
 * `2 × max` refused at once (no code point takes more than two units); only between the two is the text counted.
 */
export function withinCodePoints(text: string, max: number): boolean {
  if (text.length <= max) return true;
  if (text.length > 2 * max) return false;
  return codePointLength(text) <= max;
}
