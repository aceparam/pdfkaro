// The page's rules for a form's fields (add-form-fields, design decision 6).

import { describe, expect, it } from 'vitest';
import type { FormField } from '../../src/engines/types';
import { answerProblem } from '../../src/widget/form-answers';
import {
  alsoOnWords,
  announceKey,
  answerOf,
  answersToSend,
  apostrophesSentence,
  curlyMarksSentence,
  fieldProblem,
  fieldToSay,
  firstAdded,
  formHold,
  isChanged,
  limitHint,
  needsChangeSentence,
  nextTarget,
  prepareForm,
  problemSentence,
  requiredLabel,
  showMoreFieldsLabel,
  shownFieldsAnnouncement,
  tooLongSentence,
} from '../../src/widget/form-fields';

const formKey = '0123456789abcdef';
const fields: FormField[] = [
  { kind: 'text', label: 'Name', page: 1, value: ' Old ', maxLength: 9, characters: 'standard-font' },
  { kind: 'check', label: 'Agree', page: 1, checked: false },
  { kind: 'radio', label: 'Size', page: 1, choices: ['Small', 'Large'], chosen: 0 },
  { kind: 'choice', label: 'State', page: 2, choices: ['A', 'B', 'C'], chosen: null },
  { kind: 'left', label: 'Sign here', page: 2, why: 'signature' },
  { kind: 'text', label: 'Email address', page: 2, value: 'नमस्ते', maxLength: 50, characters: 'plain-ascii' },
];
const form = prepareForm('a', fields, formKey);
const words = { charactersAdvice: 'Other letters cannot be put in this box yet.' };

describe('prepareForm', () => {
  it('works out cleaned starts, whether anything can be filled, and whether a standard-font box is listed', () => {
    expect(form.starts).toEqual(['Old', null, null, null, null, 'नमस्ते']);
    expect(form.fillable).toBe(true);
    expect(form.hasStandardText).toBe(true);
    const leftOnly = prepareForm('a', [fields[4]!], formKey);
    expect(leftOnly.fillable).toBe(false);
    expect(leftOnly.hasStandardText).toBe(false);
    expect(prepareForm('a', [fields[5]!], formKey).hasStandardText).toBe(false);
  });
});

describe('answers, changes and problems', () => {
  it('shows the held answer, else what the file holds', () => {
    expect([0, 1, 2, 3, 4].map((n) => answerOf(form, n, {}))).toEqual([' Old ', false, 0, null, null]);
    expect(answerOf(form, 0, { 0: 'Ann' })).toBe('Ann');
    expect(answerOf(form, 3, { 3: 2 })).toBe(2);
    expect(answerOf(form, 9, {})).toBeNull();
  });

  it('counts a text as changed after cleaning, an emptied box as changed, and back to the start as unchanged', () => {
    expect(isChanged(form, 0, 'Old')).toBe(false);
    expect(isChanged(form, 0, '  Old  ')).toBe(false);
    expect(isChanged(form, 0, 'Ann')).toBe(true);
    expect(isChanged(form, 0, '')).toBe(true);
    expect(isChanged(form, 1, true)).toBe(true);
    expect(isChanged(form, 1, false)).toBe(false);
    expect(isChanged(form, 2, 1)).toBe(true);
    expect(isChanged(form, 2, 0)).toBe(false);
    expect(isChanged(form, 3, null)).toBe(false); // back on "No choice"
    expect(isChanged(form, 3, 0)).toBe(true);
    expect(isChanged(form, 4, 'x')).toBe(false);
  });

  it('gives a problem only for a changed text, so an unchanged value in another script holds nothing', () => {
    expect(fieldProblem(form, 5, {})).toBeNull();
    expect(fieldProblem(form, 5, { 5: 'नमस्ते' })).toBeNull();
    expect(fieldProblem(form, 5, { 5: 'é' })).toEqual({ kind: 'characters', refused: ['é'] });
    expect(fieldProblem(form, 0, { 0: 'a'.repeat(10) })).toEqual({ kind: 'too-long', length: 10 });
    expect(fieldProblem(form, 1, { 1: true })).toBeNull();
  });
});

describe('formHold', () => {
  it('holds in order: no fields, nothing fillable, an answer with a problem, nothing changed', () => {
    expect(formHold(prepareForm('a', [], formKey), {})).toEqual({ kind: 'no-fields' });
    expect(formHold(prepareForm('a', [fields[4]!], formKey), {})).toEqual({ kind: 'nothing-fillable' });
    expect(formHold(form, {})).toEqual({ kind: 'unchanged' });
    expect(formHold(form, { 0: 'Old', 1: false })).toEqual({ kind: 'unchanged' });
    expect(formHold(form, { 1: true })).toBeNull();
    expect(formHold(form, { 1: true, 5: 'é', 0: 'a'.repeat(10) })).toEqual({ kind: 'answer', field: 0 });
    expect(formHold(form, { 5: 'é' })).toEqual({ kind: 'answer', field: 5 });
    // A tick, then an untick: waits again.
    expect(formHold(form, { 1: false })).toEqual({ kind: 'unchanged' });
    // An emptied text box is changed and has no problem.
    expect(formHold(form, { 0: '' })).toBeNull();
  });

  it('reads only the held answers, never the whole field list', () => {
    const many: FormField[] = Array.from({ length: 2000 }, (_, index) => ({ kind: 'text', label: `F${index}`, page: 1, value: '', maxLength: 10, characters: 'standard-font' }));
    const big = prepareForm('a', many, formKey);
    const read = new Set<number>();
    const watched = new Proxy(many, {
      get(target, key, receiver) {
        if (typeof key === 'string' && /^\d+$/.test(key)) read.add(Number(key));
        return Reflect.get(target, key, receiver) as unknown;
      },
    });
    const spied = { ...big, fields: watched };
    expect(formHold(spied, { 1500: 'x' })).toBeNull();
    expect([...read]).toEqual([1500]);
    read.clear();
    expect(formHold(spied, {})).toEqual({ kind: 'unchanged' });
    expect(read.size).toBe(0);
    read.clear();
    answersToSend(spied, { 1500: 'x' });
    expect([...read]).toEqual([1500]);
  });
});

describe('answersToSend', () => {
  it('sends only changed answers, in field order, texts cleaned, with the count and key', () => {
    expect(answersToSend(form, { 3: 2, 0: '  Ann ', 1: false, 2: 1 })).toEqual({ answers: [[0, 'Ann'], [2, 1], [3, 2]], fieldCount: 6, formKey });
    expect(answersToSend(form, { 0: '' })).toEqual({ answers: [[0, '']], fieldCount: 6, formKey });
    expect(answersToSend(form, { 3: null })).toEqual({ answers: [], fieldCount: 6, formKey });
    expect(answersToSend(null, { 0: 'x' })).toEqual({});
  });

  it('ignores keys that are not field numbers', () => {
    const odd = JSON.parse('{"__proto__": "x", "01": "y", "1.0": true, "-1": "z", "6": "w", "toString": "v"}') as Record<string, string>;
    expect(answersToSend(form, odd)).toEqual({ answers: [], fieldCount: 6, formKey });
    expect(formHold(form, odd)).toEqual({ kind: 'unchanged' });
  });
});

describe('sentences', () => {
  const plain = { maxLength: 50, characters: 'plain-ascii' as const };
  const noQuotes = { maxLength: 50, characters: 'plain-ascii-no-quotes' as const };
  const standard = { maxLength: 9, characters: 'standard-font' as const };
  const sentence = (raw: string, field: typeof plain | typeof noQuotes | typeof standard) => problemSentence(answerProblem(raw, field)!, field, words);

  it('names refused letters, or says some cannot be used, with the tool advice', () => {
    expect(sentence('Łódź', standard)).toBe('Ł and ź cannot be used. Other letters cannot be put in this box yet.');
    expect(sentence('नमस्ते', standard)).toBe('Some characters cannot be used. Other letters cannot be put in this box yet.');
    expect(sentence('é', plain)).toBe('é cannot be used. Other letters cannot be put in this box yet.');
  });

  it('says quote marks, dashes and apostrophes in words, never with the character advice', () => {
    expect(sentence('Don’t – “now”', plain)).toBe('Curly quote marks and long dashes cannot be used. Type straight ones.');
    expect(sentence('“now”', noQuotes)).toBe('Curly quote marks and long dashes cannot be used. Type straight double quotes and short dashes.');
    expect(sentence("O'Brien", noQuotes)).toBe('Apostrophes cannot be used in this field.');
    expect(sentence('O’Brien', noQuotes)).toBe('Apostrophes cannot be used in this field.');
    expect(sentence("O'Brien — now", noQuotes)).toBe(`${apostrophesSentence} ${curlyMarksSentence('plain-ascii-no-quotes')}`);
    for (const raw of ['Don’t', '“now”', "O'Brien", "O'Brien — now"]) expect(sentence(raw, noQuotes)).not.toContain(words.charactersAdvice);
  });

  it('says a too-long answer in the text option shape', () => {
    expect(sentence('a'.repeat(10), standard)).toBe('This answer has 10 characters. Use 9 or fewer.');
    expect(tooLongSentence(1001, 1000)).toBe('This answer has 1,001 characters. Use 1,000 or fewer.');
  });

  it('never holds the answer or a word of it, only up to three refused characters and a length', () => {
    const secret = 'Secretword';
    for (const raw of [`${secret}Ł`, `${secret}${'x'.repeat(60)}`, `${secret} नमस्ते`, `${secret}’`]) {
      for (const field of [standard, plain, noQuotes]) {
        const problem = answerProblem(raw, field);
        if (!problem) continue;
        const said = problemSentence(problem, field, words);
        expect(said).not.toContain('Secret');
        expect(said).not.toContain('word');
      }
    }
    expect(needsChangeSentence('Email address', 2)).toBe('“Email address” on page 2 needs a change.');
    // A list whose fields belong to the whole file names no page (add-details-tools).
    expect(needsChangeSentence('Title', 1, false)).toBe('“Title” needs a change.');
  });

  it('keeps the same announce key past a limit and for more refused letters, and a new one for a new field or kind', () => {
    expect(announceKey(0, answerProblem('a'.repeat(10), standard))).toBe(announceKey(0, answerProblem('a'.repeat(11), standard)));
    expect(announceKey(0, answerProblem('Ł', standard))).toBe(announceKey(0, answerProblem('Łź', standard)));
    expect(announceKey(0, answerProblem('Ł', standard))).not.toBe(announceKey(0, answerProblem('a'.repeat(10), standard)));
    expect(announceKey(0, answerProblem('Ł', standard))).not.toBe(announceKey(5, answerProblem('Ł', standard)));
    expect(announceKey(0, null)).toBeNull();
  });

  it('says a field sentence once per field and kind, again after it clears, and again on a new form (stage 2)', () => {
    const long = answerProblem('a'.repeat(10), standard);
    let step = fieldToSay(null, form, 0, long);
    expect(step.say).toBe(true);
    step = fieldToSay(step.said, form, 0, answerProblem('a'.repeat(11), standard));
    expect(step.say).toBe(false);
    const cleared = fieldToSay(step.said, form, 0, null);
    expect(cleared).toEqual({ said: null, say: false });
    expect(fieldToSay(cleared.said, form, 0, long).say).toBe(true);
    // A clear on another field keeps what was said here.
    expect(fieldToSay(step.said, form, 5, null).said).toBe(step.said);
    // The same file read again, or replaced in place: a new form with the same field and kind is said, not silenced.
    const again = prepareForm('a', fields, formKey);
    const onNew = fieldToSay(step.said, again, 0, long);
    expect(onNew.say).toBe(true);
    expect(onNew.said).toEqual({ form: again, key: '0:too-long' });
    expect(fieldToSay(step.said, again, 0, null)).toEqual({ said: null, say: false });
  });

  it('gives each word at one and at many', () => {
    expect(limitHint(1)).toBe('Up to 1 character.');
    expect(limitHint(9)).toBe('Up to 9 characters.');
    expect(limitHint(1000)).toBe('Up to 1,000 characters.');
    expect(alsoOnWords([3])).toBe('Also on page 3');
    expect(alsoOnWords([3, 5])).toBe('Also on pages 3 and 5');
    expect(alsoOnWords([3, 5, 7])).toBe('Also on pages 3, 5 and 7');
    expect(alsoOnWords([3, 5, 7], true)).toBe('Also on pages 3, 5, 7 and more');
    expect(requiredLabel('Name', true)).toBe('Name (required)');
    expect(requiredLabel('Name', undefined)).toBe('Name');
    expect(showMoreFieldsLabel(200, 2000)).toBe('Show the next 200 fields');
    expect(showMoreFieldsLabel(200, 250)).toBe('Show the next 50 fields');
    expect(showMoreFieldsLabel(200, 201)).toBe('Show the next field');
    expect(shownFieldsAnnouncement(400, 2000)).toBe('Showing 400 of 2,000 fields');
    expect(shownFieldsAnnouncement(400, 250)).toBe('Showing 250 of 250 fields');
  });
});

describe('focus', () => {
  it('sends Enter to the next shown field that can be filled, then the show-more button, then the main button', () => {
    expect(nextTarget(fields, 200, 0)).toBe(1);
    expect(nextTarget(fields, 200, 3)).toBe(5); // skips the left field
    expect(nextTarget(fields, 200, 5)).toBe('main');
    expect(nextTarget(fields, 4, 3)).toBe('more');
    expect(nextTarget(fields, 5, 3)).toBe('more'); // only a left field after it among those shown
  });

  it('gives the first added field, whatever its kind', () => {
    expect(firstAdded(fields, 4)).toBe(4);
    expect(firstAdded(fields, 6)).toBeUndefined();
  });
});

describe('preparing a form in steps (Fill a form, task 6.3)', () => {
  it('gives the same form as prepareForm, one step a field', async () => {
    const { prepareFormSteps, prepareForm } = await import('../../src/widget/form-fields');
    const { drainSteps: runAtOnce } = await import('../../src/widget/steps');
    const fields = [
      { kind: 'text' as const, label: 'A', page: 1, value: ' e\u0301 ', maxLength: 9, characters: 'standard-font' as const },
      { kind: 'left' as const, label: 'B', page: 1, why: 'signature' as const },
    ];
    const steps = prepareFormSteps('f', fields, '0123456789abcdef');
    let yields = 0;
    let next = steps.next();
    while (!next.done) {
      yields += 1;
      next = steps.next();
    }
    expect(yields).toBe(2);
    expect(next.value).toEqual(prepareForm('f', fields, '0123456789abcdef'));
    expect(runAtOnce(prepareFormSteps('f', fields, '0123456789abcdef')).starts).toEqual(['é', null]);
  });
});

describe('a pasted megabyte (Fill a form, task 6.3)', () => {
  it('counts as changed without composing it, and a long run of spaces around the starting value is not', async () => {
    const { prepareForm, isChanged } = await import('../../src/widget/form-fields');
    const form = prepareForm('f', [{ kind: 'text' as const, label: 'A', page: 1, value: 'Old', maxLength: 9, characters: 'standard-font' as const }], '0123456789abcdef');
    expect(isChanged(form, 0, 'b'.repeat(1_000_000))).toBe(true);
    expect(isChanged(form, 0, `${' '.repeat(1_000_000)}Old${' '.repeat(1_000_000)}`)).toBe(false);
    const started = performance.now();
    for (let at = 0; at < 20; at++) isChanged(form, 0, 'e\u0301'.repeat(500_000));
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe('rows paced by time (Fill a form, task 6.3)', () => {
  it('draws as many rows as about 8 ms allows, at least one and at most 50, carrying the measured cost', async () => {
    const { rowsForFrame, rowCostOf, rowBudgetMs, rowsMost, firstRowCost } = await import('../../src/widget/form-fields');
    expect(rowsForFrame(0.1)).toBe(rowsMost);
    expect(rowsForFrame(1)).toBe(rowBudgetMs);
    expect(rowsForFrame(3)).toBe(2);
    expect(rowsForFrame(12)).toBe(1);
    expect(rowsForFrame(Number.NaN)).toBe(1);
    expect(rowCostOf(40, 4)).toBe(10);
    expect(rowCostOf(0, 4)).toBe(0.01);
    expect(rowCostOf(5, 0)).toBe(firstRowCost);
    // A heavy row (about 10 ms) drops to one a frame; a light one (0.3 ms) goes past five.
    expect(rowsForFrame(rowCostOf(50, 5))).toBe(1);
    expect(rowsForFrame(rowCostOf(1.5, 5))).toBeGreaterThan(5);
    // One frame measured cheap does not drop the cost below half of what it was; a dearer frame raises it at once.
    expect(rowCostOf(2, 1, 10)).toBe(5);
    expect(rowCostOf(30, 1, 10)).toBe(30);
    expect(rowCostOf(0.3, 1, 0.4)).toBe(0.3);
    expect(rowCostOf(2, 1, Number.NaN)).toBe(2);
    expect(rowsForFrame(rowCostOf(2, 1, 10), 1)).toBe(1);
    // Never more than twice the frame before, and the first paced frame draws one row.
    expect(rowsForFrame(firstRowCost)).toBe(1);
    expect(rowsForFrame(0.1, 1)).toBe(2);
    expect(rowsForFrame(0.1, 4)).toBe(8);
    expect(rowsForFrame(0.1, 30)).toBe(rowsMost);
    expect(rowsForFrame(3, 30)).toBe(2);
    // A frame before that drew no rows, or a count that is not one, counts as one row.
    expect(rowsForFrame(0.1, 0)).toBe(2);
    expect(rowsForFrame(0.1, Number.NaN)).toBe(2);
  });
});
