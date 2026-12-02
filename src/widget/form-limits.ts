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

/**
 * Tab, line feed and carriage return, which the shared mark cleaning (marks.ts) leaves alone but a form's words must
 * not hold: a label, value or choice word is one line. No `g` flag, so `test` keeps no state.
 */
export const fieldTextRefused = /[\t\n\r]/;

/** Whether the UTF-16 unit at `index` starts a surrogate pair. */
function startsPair(text: string, index: number): boolean {
  const unit = text.charCodeAt(index);
  if (unit < 0xd800 || unit > 0xdbff || index + 1 >= text.length) return false;
  const next = text.charCodeAt(index + 1);
  return next >= 0xdc00 && next <= 0xdfff;
}

/** How many code points `text` holds, counted by a plain loop, never by making an array of it. */
export function codePointLength(text: string): number {
  let count = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (startsPair(text, index)) index += 1;
    count += 1;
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
