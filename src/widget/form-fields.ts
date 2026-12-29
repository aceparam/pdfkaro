// The page's rules for a form's fields (add-form-fields, design decision 6), as plain functions tested in Node: the form
// the state holds, what each field shows, whether an answer is changed or has a problem, what holds the main button,
// what is sent, the sentences, and where focus goes. No hooks and no page.

import type { FormField } from '../engines/types';
import type { FormFieldsWords } from '../tools/registry';
import { answerProblem, type Answer, type AnswerProblem } from './form-answers';
import { fieldBatch, type FieldCharacterRule } from './form-limits';
import { number } from './format';
import { cleanText } from './option-values';
import { refusedCharactersSentence } from './options';
import { drainSteps } from './steps';

/**
 * The form the state holds for one listed file, worked out once when its reading arrives (`prepareForm`): its fields,
 * its key, each text box's cleaned starting value (null for other kinds), whether any field can be filled, and whether
 * a standard-font text box is listed (for the character note).
 */
export type PreparedForm = {
  fileId: string;
  fields: readonly FormField[];
  formKey: string;
  starts: readonly (string | null)[];
  fillable: boolean;
  // Also true with an 'any-letters' text box (add-details-tools): the character note is said for both.
  hasStandardText: boolean;
};

/** The answers held, by field number (from 0) as an own key. Only fields the visitor touched are held. */
export type Answers = Readonly<Record<string, Answer>>;

/**
 * The form for a file's reading, as steps that yield after each field, so the page can work it out in slices before the
 * reading is dispatched (`runInSlices` in listing.ts; Fill a form's task 6.3). Each text's cleaned starting value is
 * worked out here once and never again.
 */
export function* prepareFormSteps(fileId: string, fields: readonly FormField[], formKey: string): Generator<void, PreparedForm, void> {
  const starts: (string | null)[] = [];
  let fillable = false;
  let hasStandardText = false;
  for (let index = 0; index < fields.length; index += 1) {
    const field = fields[index]!;
    starts.push(field.kind === 'text' ? cleanText(field.value) : null);
    if (field.kind !== 'left') fillable = true;
    if (field.kind === 'text' && (field.characters === 'standard-font' || field.characters === 'any-letters')) hasStandardText = true;
    yield;
  }
  return { fileId, fields, formKey, starts, fillable, hasStandardText };
}

/** The form for a file's reading in one go: the reducer's own when no prepared form comes with the reading. */
export function prepareForm(fileId: string, fields: readonly FormField[], formKey: string): PreparedForm {
  return drainSteps(prepareFormSteps(fileId, fields, formKey));
}

/** Whether a field's answer is held: an own key, so `__proto__` or `toString` never counts. */
const isHeld = (answers: Answers, n: number) => Object.hasOwn(answers, String(n));

/** What a field shows: the answer held for it, else what the file holds now (a text's value, a tick, the chosen choice). */
export function answerOf(form: PreparedForm, n: number, answers: Answers): Answer {
  if (isHeld(answers, n)) return answers[String(n)] ?? null;
  const field = form.fields[n];
  if (!field) return null;
  if (field.kind === 'text') return field.value;
  if (field.kind === 'check') return field.checked;
  if (field.kind === 'radio' || field.kind === 'choice') return field.chosen;
  return null;
}

/**
 * Whether an answer differs from what the file holds: a text compared after cleaning on both sides (an emptied box is
 * changed), a tick against `checked`, a choice against `chosen` (back on "No choice" is unchanged). A left field never is.
 */
export function isChanged(form: PreparedForm, n: number, answer: Answer): boolean {
  const field = form.fields[n];
  if (!field || field.kind === 'left') return false;
  if (field.kind === 'text') {
    if (typeof answer !== 'string') return false;
    // An answer longer than 8 UTF-16 units a character of the limit, once trimmed, cannot compose down to the starting
    // value (at most the limit's code points): it is changed, without composing a pasted megabyte on every check (Fill a
    // form's task 6.3; the same reasoning as `answerProblem`'s).
    const trimmed = answer.trim();
    if (trimmed.length > 8 * field.maxLength) return true;
    return cleanText(trimmed) !== form.starts[n];
  }
  if (field.kind === 'check') return answer !== field.checked;
  return answer !== field.chosen;
}

/** A field's problem: only for a changed text answer, so a current value the box's rule does not take never holds the button. */
export function fieldProblem(form: PreparedForm, n: number, answers: Answers, lengths: AnswerLengths = noLengths): AnswerProblem | null {
  const field = form.fields[n];
  if (!field || field.kind !== 'text' || !isHeld(answers, n)) return null;
  const answer = answers[String(n)];
  if (typeof answer !== 'string' || !isChanged(form, n, answer)) return null;
  return answerProblem(answer, field, Object.hasOwn(lengths, String(n)) ? lengths[String(n)] : undefined);
}

/** Long text answers' code-point counts, by field number as an own key: `longAnswerLength`'s, kept beside the answers. */
export type AnswerLengths = Readonly<Record<string, number>>;
const noLengths: AnswerLengths = Object.freeze({});

/** The held field numbers, as numbers, in field order. Only these are walked, so the cost follows what was typed, not the form. */
function heldNumbers(form: PreparedForm, answers: Answers): number[] {
  const numbers: number[] = [];
  for (const key of Object.keys(answers)) {
    const n = Number(key);
    if (Number.isInteger(n) && n >= 0 && n < form.fields.length && String(n) === key) numbers.push(n);
  }
  return numbers.sort((a, b) => a - b);
}

/** What holds a form tool's main button, in this order; null when nothing does. */
export type FormHold = { kind: 'no-fields' } | { kind: 'nothing-fillable' } | { kind: 'answer'; field: number } | { kind: 'unchanged' };

/**
 * What holds the main button: no fields; every field left as it is; the first held answer with a problem (named by its
 * field); or no held answer changed. Reads the field count and the cached `fillable`, then walks only the held answers.
 */
export function formHold(form: PreparedForm, answers: Answers, lengths: AnswerLengths = noLengths): FormHold | null {
  if (form.fields.length === 0) return { kind: 'no-fields' };
  if (!form.fillable) return { kind: 'nothing-fillable' };
  let changed = false;
  for (const n of heldNumbers(form, answers)) {
    if (!isChanged(form, n, answers[String(n)] ?? null)) continue;
    changed = true;
    if (fieldProblem(form, n, answers, lengths) !== null) return { kind: 'answer', field: n };
  }
  return changed ? null : { kind: 'unchanged' };
}

/** What a form tool's job carries: the changed answers as `[field, value]` pairs in field order (texts cleaned), the field count and the form key. */
export type FormJobOptions = { answers: [number, string | boolean | number][]; fieldCount: number; formKey: string };

/** The job's form options from the held answers: only the changed ones, in field order, texts cleaned. `{}` with no form. */
export function answersToSend(form: PreparedForm | null, answers: Answers): FormJobOptions | Record<string, never> {
  if (!form) return {};
  const sent: [number, string | boolean | number][] = [];
  for (const n of heldNumbers(form, answers)) {
    const answer = answers[String(n)] ?? null;
    if (answer === null || !isChanged(form, n, answer)) continue;
    sent.push([n, typeof answer === 'string' ? cleanText(answer) : answer]);
  }
  return { answers: sent, fieldCount: form.fields.length, formKey: form.formKey };
}

// ---------------------------------------------------------------------------
// Words. The shared ones are drafts for the owner's text review. None holds an answer or a word of it: at most three
// refused characters and a length.

/** "Up to 9 characters." / "Up to 1 character." */
export function limitHint(maxLength: number): string {
  return maxLength === 1 ? 'Up to 1 character.' : `Up to ${number(maxLength)} characters.`;
}

/** "Also on page 3", "Also on pages 3 and 5", "Also on pages 3, 5, 7 and more". */
export function alsoOnWords(pages: readonly number[], more = false): string {
  const said = pages.map((page) => number(page));
  if (said.length === 0) return '';
  if (said.length === 1 && !more) return `Also on page ${said[0]}`;
  if (more) return `Also on pages ${said.join(', ')} and more`;
  return `Also on pages ${said.slice(0, -1).join(', ')} and ${said[said.length - 1]}`;
}

/** The label as shown and read: " (required)" added for a field the file marks as required. */
export function requiredLabel(label: string, required: boolean | undefined): string {
  return required ? `${label} (required)` : label;
}

/** Tied to the main button while an answer has a problem: "“Email address” on page 2 needs a change.", or with no page for a tool that shows none. */
export function needsChangeSentence(label: string, page: number, pageHeadings?: false): string {
  return pageHeadings === false ? `“${label}” needs a change.` : `“${label}” on page ${number(page)} needs a change.`;
}

/** "This answer has 10 characters. Use 9 or fewer." (the shape of a text option's sentence). */
export function tooLongSentence(length: number, maxLength: number): string {
  return `This answer has ${number(length)} characters. Use ${number(maxLength)} or fewer.`;
}

/** Curly quote marks and long dashes in a plain-letter box, in words, never the marks themselves. */
export function curlyMarksSentence(characters: FieldCharacterRule): string {
  return characters === 'plain-ascii-no-quotes'
    ? 'Curly quote marks and long dashes cannot be used. Type straight double quotes and short dashes.'
    : 'Curly quote marks and long dashes cannot be used. Type straight ones.';
}

/** Apostrophes (and the backtick, and curly single quotes) in a box without quote marks. */
export const apostrophesSentence = 'Apostrophes cannot be used in this field.';

/**
 * The sentence for a text box's problem: too long; a marks-only case in words, with no other advice; else the shared
 * refused-character sentence followed by the tool's character advice.
 */
export function problemSentence(problem: AnswerProblem, field: { maxLength: number; characters: FieldCharacterRule }, words: Pick<FormFieldsWords, 'charactersAdvice'>): string {
  if (problem.kind === 'too-long') return tooLongSentence(problem.length, field.maxLength);
  switch (problem.marksOnly) {
    case 'curly':
      return curlyMarksSentence(field.characters);
    case 'apostrophes':
      return apostrophesSentence;
    case 'both':
      return `${apostrophesSentence} ${curlyMarksSentence(field.characters)}`;
    default:
      return `${refusedCharactersSentence(problem.refused)} ${words.charactersAdvice}`;
  }
}

/**
 * Rows are drawn by time, not by a fixed count (Fill a form's task 6.3, stage 2): each frame draws as many rows as about
 * `rowBudgetMs` of the page's own work allows, measured on the frame before (render, commit and layout), at least one
 * and at most `rowsMost`, and never more than twice the frame before, so one cheap measure cannot let a run of heavy
 * rows in at once. A new form starts with `firstRows`, and its first paced frame draws one row (`firstRowCost` is the
 * whole budget): four rows of 1,000 emoji in that frame made one 58 to 76 ms task at CPU ×4. The cost carries forward.
 */
export const rowBudgetMs = 8;
/** The most rows drawn in one frame, however cheap they are. */
export const rowsMost = 50;
/** The rows a new form starts with, before any cost is measured. */
export const firstRows = 1;
/** The cost a row is assumed to have before one is measured, in milliseconds: the whole budget, so one row. */
export const firstRowCost = rowBudgetMs;

/** How many rows the next frame draws for this measured cost per row, after a frame that drew `last` rows. */
export function rowsForFrame(rowCost: number, last: number = rowsMost): number {
  if (!(rowCost > 0) || !Number.isFinite(rowCost)) return 1;
  const before = Number.isFinite(last) && last >= 1 ? Math.floor(last) : 1;
  const most = Math.min(rowsMost, 2 * before);
  return Math.max(1, Math.min(most, Math.floor(rowBudgetMs / rowCost)));
}

/**
 * The cost per row measured on a frame that drew `added` rows in `ms`, never below a hundredth of a millisecond, and
 * never below half the cost before (`previous`): one frame measured cheap (a row of 1,000 emoji once took 2 ms where
 * its neighbours took 6 to 14) cannot let twice as many heavy rows in the next frame. A cost can rise at once.
 */
export function rowCostOf(ms: number, added: number, previous = 0): number {
  if (!(added > 0) || !Number.isFinite(ms)) return firstRowCost;
  const floor = Number.isFinite(previous) && previous > 0 ? previous / 2 : 0;
  return Math.max(0.01, ms / added, floor);
}

/** "Show the next 200 fields", or fewer at the end, "Show the next field" for one. */
export function showMoreFieldsLabel(shown: number, total: number): string {
  const next = Math.max(0, Math.min(fieldBatch, total - shown));
  return next === 1 ? 'Show the next field' : `Show the next ${number(next)} fields`;
}

/** Said after "Show the next …": "Showing 400 of 2,000 fields". */
export function shownFieldsAnnouncement(shown: number, total: number): string {
  return `Showing ${number(Math.min(shown, total))} of ${number(total)} fields`;
}

/**
 * The key for saying a field's sentence: it changes when a problem first appears, moves to another field or changes
 * kind, and not for each further character past the limit or each new refused letter. Null with no problem.
 */
export function announceKey(n: number, problem: AnswerProblem | null): string | null {
  return problem ? `${n}:${problem.kind}` : null;
}

/** The field sentence last said, with the form it was said on. */
export type SaidField = { form: PreparedForm; key: string } | null;

/**
 * Whether to say field `n`'s sentence after an answer, and what to remember: said once when a problem first appears,
 * moves to another field or changes kind (`announceKey`). A key remembered from another form counts as none, so a file
 * replaced in place, or read again, says its first problem even on the same field and kind (stage 2). With no problem,
 * a key remembered for this field is forgotten, so the same problem coming back is said again.
 */
export function fieldToSay(said: SaidField, form: PreparedForm, n: number, problem: AnswerProblem | null): { said: SaidField; say: boolean } {
  const own = said !== null && said.form === form ? said : null;
  const key = announceKey(n, problem);
  if (key === null) return { said: own !== null && own.key.startsWith(`${n}:`) ? null : own, say: false };
  if (own !== null && own.key === key) return { said: own, say: false };
  return { said: { form, key }, say: true };
}

/** Where Enter in field `index` sends focus: the next shown field that can be filled, else "Show the next …" while fields remain, else the main button. */
export function nextTarget(fields: readonly FormField[], shown: number, index: number): number | 'more' | 'main' {
  const last = Math.min(shown, fields.length);
  for (let n = index + 1; n < last; n += 1) if (fields[n]!.kind !== 'left') return n;
  return shown < fields.length ? 'more' : 'main';
}

/** The field that takes focus after "Show the next …": the first one added, whatever its kind; undefined past the end. */
export function firstAdded(fields: readonly FormField[], from: number): number | undefined {
  return from >= 0 && from < fields.length ? from : undefined;
}
