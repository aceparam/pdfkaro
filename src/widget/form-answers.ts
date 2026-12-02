// The rule for a form's answers, shared by the page and a form tool's engine (add-form-fields, design decision 5): what
// is wrong with a typed answer, the form key, and the engine's second check of what it is sent. A plain module: no page,
// no file access. Kept out of option-values.ts, which six engines fetch, so form code reaches only the form engine and
// the page.

import type { FormField } from '../engines/types';
import { codePointLength, isPlainRecord, withinCodePoints, type FieldCharacterRule } from './form-limits';
import { characterRules, cleanText } from './option-values';

/** What the page holds for one field: a text as typed, a check box's tick, a choice number, or none chosen. */
export type Answer = string | boolean | number | null;

/**
 * Set on a refused-characters problem in a plain-letter box when every refused character is a typing mark that has a
 * sentence of its own: `'curly'` (only ‘ ’ “ ” – —, or in a no-quotes box only “ ” – —), `'apostrophes'` (a no-quotes
 * box, only ' ` ‘ ’) or `'both'` (a no-quotes box, from both sets).
 */
export type MarksOnly = 'curly' | 'apostrophes' | 'both';

/** What is wrong with a typed answer. It holds the refused characters (each once, in typed order; at most four once one is not a typing mark) or the length, never the answer. */
export type AnswerProblem = { kind: 'characters'; refused: string[]; marksOnly?: MarksOnly } | { kind: 'too-long'; length: number };

/** What a text box's answer is checked against. */
export type AnswerRule = { maxLength: number; characters: FieldCharacterRule };

/** Curly quote marks and long dashes, as phones and word processors type them: ‘ ’ “ ” – —. */
const curlyMarks = new Set([0x2018, 0x2019, 0x201c, 0x201d, 0x2013, 0x2014]);
/** In a box without quote marks: the apostrophe and backtick, and the curly single quotes typed for them. */
const apostropheMarks = new Set([0x27, 0x60, 0x2018, 0x2019]);
/** In a box without quote marks: the other curly marks. */
const otherMarks = new Set([0x201c, 0x201d, 0x2013, 0x2014]);

/** Which marks-only case the refused code points make in a box of this rule, or none. */
function marksOnlyOf(points: readonly number[], characters: FieldCharacterRule): MarksOnly | undefined {
  if (characters === 'plain-ascii') return points.every((point) => curlyMarks.has(point)) ? 'curly' : undefined;
  if (characters !== 'plain-ascii-no-quotes') return undefined;
  let apostrophes = false;
  let others = false;
  for (const point of points) {
    if (apostropheMarks.has(point)) apostrophes = true;
    else if (otherMarks.has(point)) others = true;
    else return undefined;
  }
  return apostrophes && others ? 'both' : apostrophes ? 'apostrophes' : 'curly';
}

/**
 * Past this many UTF-16 units per character of the limit, a trimmed answer is too long whatever composing does: one
 * code point is at most two units, and composing (NFC) joins at most four code points into one, since no character's
 * canonical decomposition is longer than four.
 */
const surelyTooLong = 8;

/** Whether `point` is one of the typing marks that has a sentence of its own in some box (`marksOnlyOf`). */
const isTypingMark = (point: number) => curlyMarks.has(point) || apostropheMarks.has(point);

/**
 * The code points of an answer too long to be anything but refused (trimmed, over `surelyTooLong` units a character of
 * the limit), counted once when it is typed and kept beside it in the widget state, so a pasted megabyte is counted once
 * a keystroke, not once for each check (its row, the main button's hold, the sentence said). Undefined for any other
 * answer, which is short enough to be counted where it is checked.
 */
export function longAnswerLength(raw: string, rule: AnswerRule): number | undefined {
  const trimmed = raw.trim();
  return trimmed.length > surelyTooLong * rule.maxLength ? codePointLength(trimmed) : undefined;
}

/**
 * What is wrong with an answer typed into a text box, or null. `counted` is `longAnswerLength`'s count, when known. Empty after trimming is no problem (it clears the field).
 * A pasted answer longer than `surelyTooLong` units per character of the limit is too long at once, its length the code
 * points pasted, before it is composed or scanned, so a pasted megabyte costs one count per keystroke (stage 2).
 * Otherwise it is cleaned (composed and trimmed), then the characters the box's rule does not take are found by a plain
 * loop over code points, each once in typed order (a line break is refused like any other), stopping once four are
 * found and one is not a typing mark, since no sentence names more than three; then the length against the limit.
 */
export function answerProblem(raw: string, rule: AnswerRule, counted?: number): AnswerProblem | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  if (trimmed.length > surelyTooLong * rule.maxLength) return { kind: 'too-long', length: counted ?? codePointLength(trimmed) };
  const text = cleanText(trimmed);
  if (text === '') return null;
  const takes = Object.hasOwn(characterRules, rule.characters) ? characterRules[rule.characters] : undefined;
  const refused: string[] = [];
  const points: number[] = [];
  const seen = new Set<number>();
  let other = false;
  for (let index = 0; index < text.length; index += 1) {
    const point = text.codePointAt(index) ?? 0;
    if (point > 0xffff) index += 1;
    if (takes?.has(point) === true || seen.has(point)) continue;
    seen.add(point);
    points.push(point);
    refused.push(String.fromCodePoint(point));
    if (!isTypingMark(point)) other = true;
    if (other && refused.length > 3) break;
  }
  if (refused.length > 0) {
    const marksOnly = marksOnlyOf(points, rule.characters);
    return marksOnly ? { kind: 'characters', refused, marksOnly } : { kind: 'characters', refused };
  }
  if (!withinCodePoints(text, rule.maxLength)) return { kind: 'too-long', length: codePointLength(text) };
  return null;
}

/**
 * The form key: 16 lowercase hexadecimal characters, a 64-bit FNV-1a over a fixed text of the fields in order (the count
 * first, then each field as `kind:maxLength:characters;`, `kind:choiceCount;` or `kind;`), written with delimiters so
 * no two lists give the same text. Labels, values and pages are not part of it, so it holds nothing a visitor typed.
 */
export function formKeyOf(fields: readonly FormField[]): string {
  let text = `${fields.length}|`;
  for (let index = 0; index < fields.length; index += 1) {
    const field = fields[index]!;
    if (field.kind === 'text') text += `${field.kind}:${field.maxLength}:${field.characters};`;
    else if (field.kind === 'radio' || field.kind === 'choice') text += `${field.kind}:${field.choices.length};`;
    else text += `${field.kind};`;
  }
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= BigInt(text.charCodeAt(index) & 0xff);
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, '0');
}

/** What the engine takes from the answers it was sent: each changed field's number and its cleaned value, in sent order. */
export type AcceptedAnswer = readonly [field: number, value: string | boolean | number];

const isPlainArray = (value: unknown): value is unknown[] => Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype;

/**
 * For an engine: the answers, cleaned, when `sent` is exactly what the page makes for these fields: a plain object whose
 * own `fieldCount` is the list's length and own `formKey` is `formKey`, and whose own `answers` is a plain array of 1 to
 * `fields.length` plain pairs `[field, value]`, each field a whole number in range, named once and not left as it is,
 * and each value of its field's kind (a text with no problem under its rule, given back cleaned; a check box's boolean;
 * a choice number below its field's choice count). Sizes are read before values, arrays by index (a hole is refused).
 * Otherwise `undefined`, and the engine throws `AnswerRefused` before it writes anything.
 */
export function acceptedAnswers(fields: readonly FormField[], formKey: string, sent: unknown): AcceptedAnswer[] | undefined {
  if (!isPlainRecord(sent)) return undefined;
  if (!Object.hasOwn(sent, 'fieldCount') || sent.fieldCount !== fields.length) return undefined;
  if (!Object.hasOwn(sent, 'formKey') || sent.formKey !== formKey) return undefined;
  if (!Object.hasOwn(sent, 'answers')) return undefined;
  const answers = sent.answers;
  if (!isPlainArray(answers) || answers.length < 1 || answers.length > fields.length) return undefined;
  for (let index = 0; index < answers.length; index += 1) {
    if (!Object.hasOwn(answers, index)) return undefined;
    const pair = answers[index];
    if (!isPlainArray(pair) || pair.length !== 2 || !Object.hasOwn(pair, 0) || !Object.hasOwn(pair, 1)) return undefined;
  }
  const seen = new Set<number>();
  const accepted: AcceptedAnswer[] = [];
  for (let index = 0; index < answers.length; index += 1) {
    const [number, value] = answers[index] as [unknown, unknown];
    if (typeof number !== 'number' || !Number.isInteger(number) || number < 0 || number >= fields.length || seen.has(number)) return undefined;
    seen.add(number);
    const field = fields[number]!;
    if (field.kind === 'left') return undefined;
    if (field.kind === 'text') {
      // The page sends cleaned answers, at most two units a character of the limit: anything longer is refused by its
      // length before it is composed or scanned.
      if (typeof value !== 'string' || value.length > 2 * field.maxLength || answerProblem(value, field) !== null) return undefined;
      accepted.push([number, cleanText(value)]);
    } else if (field.kind === 'check') {
      if (typeof value !== 'boolean') return undefined;
      accepted.push([number, value]);
    } else {
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value >= field.choices.length) return undefined;
      accepted.push([number, value]);
    }
  }
  return accepted;
}

/** Thrown by a form engine that refuses its answers, before it writes anything. Known to the worker by its name. Its message holds nothing of any answer, label or value. */
export class AnswerRefused extends Error {
  override name = 'AnswerRefused';
  constructor() {
    super('The answers were refused.');
  }
}
