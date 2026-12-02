// The form limits and the shared answer rule (add-form-fields, design decisions 2, 4 and 5).

import { describe, expect, it } from 'vitest';
import type { FormField } from '../../src/engines/types';
import { acceptedAnswers, AnswerRefused, answerProblem, formKeyOf } from '../../src/widget/form-answers';
import { codePointLength, fieldCharacterRules, withinCodePoints } from '../../src/widget/form-limits';
import { characterRules, passwordCharacters } from '../../src/widget/option-values';

const astral = '\u{1D400}'; // one code point, two UTF-16 units

describe('withinCodePoints', () => {
  it('accepts at the limit and refuses one past, by code point', () => {
    expect(withinCodePoints('a'.repeat(10), 10)).toBe(true);
    expect(withinCodePoints('a'.repeat(11), 10)).toBe(false);
    expect(withinCodePoints(astral.repeat(10), 10)).toBe(true);
    expect(withinCodePoints(astral.repeat(11), 10)).toBe(false);
    expect(withinCodePoints(`${astral.repeat(9)}a`, 10)).toBe(true);
    expect(withinCodePoints(`${astral.repeat(10)}a`, 10)).toBe(false);
  });

  it('decides at twice the limit and one past without counting wrongly', () => {
    expect(withinCodePoints(astral.repeat(10), 10)).toBe(true); // UTF-16 length exactly 2 × max
    expect(withinCodePoints(`${astral.repeat(10)}a`, 10)).toBe(false); // 21 units, over 2 × max
    expect(withinCodePoints('a'.repeat(21), 10)).toBe(false);
    expect(withinCodePoints('', 1)).toBe(true);
  });

  it('counts code points with a loop that matches the spread length', () => {
    for (const text of ['', 'abc', astral, `a${astral}b`, '\uD800a', 'a\uDC00', `${astral}${astral}`]) expect(codePointLength(text)).toBe([...text].length);
  });

  it('counts long texts right, the same one twice or another of the same length after it', () => {
    const letters = 'a'.repeat(10_000);
    const pairs = astral.repeat(5_000);
    const mixed = `${'b'.repeat(5_000)}${astral.repeat(2_500)}`;
    for (const text of [letters, letters, `${'a'.repeat(5_000)}${'a'.repeat(5_000)}`, pairs, pairs, mixed, letters, 'short', letters]) {
      expect(codePointLength(text)).toBe([...text].length);
    }
  });

  it('keeps no answer between calls: the counting and checking files hold no module-level variable (stage 2, round 2)', async () => {
    const { readFileSync } = await import('node:fs');
    for (const file of ['src/widget/form-limits.ts', 'src/widget/form-answers.ts', 'src/widget/form-fields.ts']) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/^(?:export\s+)?(?:let|var)\s/m);
    }
  });

  it('counts a long answer once for every check: longAnswerLength, then answerProblem with the count', async () => {
    const { answerProblem, longAnswerLength } = await import('../../src/widget/form-answers');
    const rule = { maxLength: 10, characters: 'standard-font' as const };
    expect(longAnswerLength(' short ', rule)).toBeUndefined();
    expect(longAnswerLength(`  ${'a'.repeat(81)}  `, rule)).toBe(81);
    expect(longAnswerLength(astral.repeat(41), rule)).toBe(41);
    expect(answerProblem('a'.repeat(81), rule, 81)).toEqual({ kind: 'too-long', length: 81 });
    expect(answerProblem('a'.repeat(81), rule)).toEqual({ kind: 'too-long', length: 81 });
  });

  it('names the same rules as characterRules', () => {
    expect([...fieldCharacterRules].sort()).toEqual(Object.keys(characterRules).sort());
  });
});

describe('the plain-letter character rules', () => {
  it("hold 95 and 93 characters, the second without ' and `", () => {
    expect(characterRules['plain-ascii'].size).toBe(95);
    expect(characterRules['plain-ascii-no-quotes'].size).toBe(93);
    for (const point of [0x27, 0x60]) {
      expect(characterRules['plain-ascii'].has(point)).toBe(true);
      expect(characterRules['plain-ascii-no-quotes'].has(point)).toBe(false);
    }
    for (const point of characterRules['plain-ascii-no-quotes']) expect(characterRules['plain-ascii'].has(point)).toBe(true);
  });

  it('builds plain ASCII from the password range, so printable ASCII is written once', () => {
    const { from, to } = passwordCharacters['printable-ascii'];
    expect([...characterRules['plain-ascii']].sort((a, b) => a - b)).toEqual(Array.from({ length: to - from + 1 }, (_, index) => from + index));
  });
});

describe('answerProblem', () => {
  const standard = { maxLength: 9, characters: 'standard-font' as const };
  const plain = { maxLength: 50, characters: 'plain-ascii' as const };
  const noQuotes = { maxLength: 50, characters: 'plain-ascii-no-quotes' as const };

  it('has none for an empty answer, which clears the field', () => {
    expect(answerProblem('', standard)).toBeNull();
    expect(answerProblem('   ', standard)).toBeNull();
  });

  it('names refused characters once each, in typed order, and refuses a line break', () => {
    expect(answerProblem('Łódź Łódź', standard)).toEqual({ kind: 'characters', refused: ['Ł', 'ź'] });
    // Past three, with one not a typing mark, the loop stops at four: no sentence names more than three.
    expect(answerProblem('नमस्ते', standard)).toEqual({ kind: 'characters', refused: ['न', 'म', 'स', '्'] });
    expect(answerProblem('a\nb', standard)).toEqual({ kind: 'characters', refused: ['\n'] });
    expect(answerProblem('é', plain)).toEqual({ kind: 'characters', refused: ['é'] });
  });

  it('counts the length by code point after cleaning', () => {
    expect(answerProblem('a'.repeat(9), standard)).toBeNull();
    expect(answerProblem('a'.repeat(10), standard)).toEqual({ kind: 'too-long', length: 10 });
    expect(answerProblem(`  ${'a'.repeat(9)}  `, standard)).toBeNull();
    expect(answerProblem('x'.repeat(1000), { maxLength: 1000, characters: 'plain-ascii' })).toBeNull();
    expect(answerProblem('x'.repeat(1001), { maxLength: 1000, characters: 'plain-ascii' })).toEqual({ kind: 'too-long', length: 1001 });
  });

  it('marks curly quotes and long dashes alone in a plain-ASCII box', () => {
    expect(answerProblem('Don’t', plain)).toEqual({ kind: 'characters', refused: ['’'], marksOnly: 'curly' });
    expect(answerProblem('“a–b”', plain)).toEqual({ kind: 'characters', refused: ['“', '–', '”'], marksOnly: 'curly' });
    expect(answerProblem('Don’t – “now”', plain)).toMatchObject({ marksOnly: 'curly' });
    // A mark with a letter is not marks only.
    expect(answerProblem('Don’t é', plain)).toEqual({ kind: 'characters', refused: ['’', 'é'] });
  });

  it("marks apostrophes, other curly marks and both in a no-quotes box", () => {
    expect(answerProblem("O'Brien", noQuotes)).toEqual({ kind: 'characters', refused: ["'"], marksOnly: 'apostrophes' });
    expect(answerProblem('O’Brien `x`', noQuotes)).toEqual({ kind: 'characters', refused: ['’', '`'], marksOnly: 'apostrophes' });
    expect(answerProblem('“a”', noQuotes)).toEqual({ kind: 'characters', refused: ['“', '”'], marksOnly: 'curly' });
    expect(answerProblem("O'Brien — now", noQuotes)).toEqual({ kind: 'characters', refused: ["'", '—'], marksOnly: 'both' });
    expect(answerProblem("O'Brien é", noQuotes)).toEqual({ kind: 'characters', refused: ["'", 'é'] });
    expect(answerProblem("O'Brien", plain)).toBeNull();
  });

  it('never marks in a standard-font box, which takes those marks', () => {
    expect(answerProblem('Don’t – “now”', { maxLength: 50, characters: 'standard-font' })).toBeNull();
    expect(answerProblem('Ł’', { maxLength: 50, characters: 'standard-font' })).toEqual({ kind: 'characters', refused: ['Ł'] });
  });

  it('answers a pasted megabyte by its length, before composing or scanning it (stage 2)', () => {
    const box = { maxLength: 1000, characters: 'standard-font' as const };
    const pastes: Array<[string, number]> = [
      ['x'.repeat(1_000_000), 1_000_000],
      ['न'.repeat(1_000_000), 1_000_000],
      [astral.repeat(500_000), 500_000],
    ];
    for (const [paste, length] of pastes) expect(answerProblem(paste, box)).toEqual({ kind: 'too-long', length });
    // One plain pass over each paste, counting code points: the least a length answer can cost.
    const countOnce = (text: string): number => {
      let count = 0;
      for (let at = 0; at < text.length; at += 1) {
        const unit = text.charCodeAt(at);
        if (unit < 0xdc00 || unit > 0xdfff) count += 1;
      }
      return count;
    };
    let total = 0;
    // Five keystrokes of each. Composing or collecting a Set of a million characters costs many
    // passes; answering by length costs about one, so the time is held to a few plain passes, on any
    // machine and under any load, rather than to a fixed number of milliseconds. The plain pass and the
    // answer are timed back to back in each of seven rounds and the best round's pair is compared, so a
    // stretch of load from other test files lands on both sides of one round, not on one side only.
    const once = (work: () => void): number => {
      const start = performance.now();
      work();
      return performance.now() - start;
    };
    let plain = 0;
    let answered = 0;
    let margin = Infinity;
    for (let round = 0; round < 7; round += 1) {
      const p = once(() => {
        for (let key = 0; key < 5; key += 1) for (const [paste] of pastes) total += countOnce(paste);
      });
      const a = once(() => {
        for (let key = 0; key < 5; key += 1) for (const [paste] of pastes) answerProblem(paste, box);
      });
      if (a - 4 * p < margin) [plain, answered, margin] = [p, a, a - 4 * p];
    }
    expect(total).toBe(7 * 5 * 2_500_000);
    expect(answered).toBeLessThan(4 * plain + 20);
    expect(answerProblem(`${' '.repeat(1_000_000)}Ann${' '.repeat(1_000_000)}`, box)).toBeNull();
    expect(answerProblem(' '.repeat(1_000_000), box)).toBeNull();
  }, 30_000);

  it('still composes an answer within eight units a character before judging its length', () => {
    // U+1F87 decomposed is four code points: two of them, 8 units, compose to 2 characters, within a limit of 2.
    const decomposed = '\u03B1\u0314\u0342\u0345';
    expect(answerProblem(decomposed.repeat(2), { maxLength: 2, characters: 'plain-ascii' })).toEqual({ kind: 'characters', refused: ['\u1F87'] });
    expect(answerProblem('a\u0301'.repeat(8), { maxLength: 8, characters: 'standard-font' })).toBeNull();
    expect(answerProblem('a'.repeat(17), { maxLength: 2, characters: 'standard-font' })).toEqual({ kind: 'too-long', length: 17 });
  });

  it('keeps every marks-only case when only typing marks are refused, however many', () => {
    expect(answerProblem("'`‘’“”–—", noQuotes)).toEqual({ kind: 'characters', refused: ["'", '`', '‘', '’', '“', '”', '–', '—'], marksOnly: 'both' });
  });

  it('gives the same problem for the same answer twice in a row', () => {
    for (const answer of ['\u0001a', 'a‮b', 'Łódź', 'x'.repeat(60)]) expect(answerProblem(answer, plain)).toEqual(answerProblem(answer, plain));
  });
});

const fields: FormField[] = [
  { kind: 'text', label: 'Name', page: 1, value: 'Old', maxLength: 9, characters: 'standard-font' },
  { kind: 'check', label: 'Agree', page: 1, checked: false },
  { kind: 'radio', label: 'Size', page: 1, choices: ['Small', 'Large'], chosen: 0 },
  { kind: 'choice', label: 'State', page: 2, choices: ['A', 'B', 'C'], chosen: null },
  { kind: 'left', label: 'Sign here', page: 2, why: 'signature' },
];

describe('formKeyOf', () => {
  it('is 16 lowercase hex characters and stable', () => {
    expect(formKeyOf(fields)).toMatch(/^[0-9a-f]{16}$/);
    expect(formKeyOf(fields)).toBe(formKeyOf(structuredClone(fields)));
  });

  it('changes with kind, limit, rule, choice count and field count', () => {
    const key = formKeyOf(fields);
    const swap = (index: number, field: FormField) => fields.map((each, at) => (at === index ? field : each));
    expect(formKeyOf(swap(1, { kind: 'left', label: 'Agree', page: 1, why: 'read-only' }))).not.toBe(key);
    expect(formKeyOf(swap(0, { ...fields[0]!, maxLength: 10 } as FormField))).not.toBe(key);
    expect(formKeyOf(swap(0, { ...fields[0]!, characters: 'plain-ascii' } as FormField))).not.toBe(key);
    expect(formKeyOf(swap(3, { ...fields[3]!, choices: ['A', 'B'] } as FormField))).not.toBe(key);
    expect(formKeyOf(fields.slice(0, 4))).not.toBe(key);
    expect(formKeyOf(swap(2, { ...fields[2]!, kind: 'choice' } as FormField))).not.toBe(key);
  });

  it('does not change with label, value, page or what is chosen', () => {
    const key = formKeyOf(fields);
    const changed = fields.map((field) => ({ ...field, label: 'Other', page: 3, ...(field.kind === 'text' ? { value: 'New' } : {}), ...(field.kind === 'radio' ? { chosen: 1 } : {}) })) as FormField[];
    expect(formKeyOf(changed)).toBe(key);
  });

  it('gives different keys to lists whose text would match without delimiters', () => {
    // "text:1:standard-font" + "check" versus "text:11:..." style collisions: counts and kinds are delimited.
    const a: FormField[] = [{ kind: 'radio', label: 'a', page: 1, choices: Array(11).fill('x'), chosen: null }];
    const b: FormField[] = [
      { kind: 'radio', label: 'a', page: 1, choices: ['x'], chosen: null },
      { kind: 'radio', label: 'a', page: 1, choices: ['x'], chosen: null },
    ];
    expect(formKeyOf(a)).not.toBe(formKeyOf(b));
    expect(formKeyOf([])).not.toBe(formKeyOf([{ kind: 'check', label: 'a', page: 1, checked: false }]));
  });
});

describe('acceptedAnswers', () => {
  const key = formKeyOf(fields);
  const sent = (answers: unknown, changes: Record<string, unknown> = {}) => ({ answers, fieldCount: fields.length, formKey: key, ...changes });

  it('accepts what the page makes, each text cleaned', () => {
    expect(acceptedAnswers(fields, key, sent([[0, '  Ann  '], [1, true], [2, 1], [3, 2]]))).toEqual([
      [0, 'Ann'],
      [1, true],
      [2, 1],
      [3, 2],
    ]);
    expect(acceptedAnswers(fields, key, sent([[0, '']]))).toEqual([[0, '']]);
    expect(acceptedAnswers(fields, key, sent([[0, 'Old']]))).toEqual([[0, 'Old']]);
  });

  it('refuses a sent megabyte by its length (stage 2)', () => {
    const start = performance.now();
    for (let run = 0; run < 20; run += 1) expect(acceptedAnswers(fields, key, sent([[0, 'x'.repeat(1_000_000)]]))).toBeUndefined();
    expect(performance.now() - start).toBeLessThan(1000);
    expect(acceptedAnswers(fields, key, sent([[0, 'x'.repeat(19)]]))).toBeUndefined();
    expect(acceptedAnswers(fields, key, sent([[0, astral.repeat(9)]]))).toBeUndefined(); // within 2 × 9 units, refused by its characters
  });

  it('refuses every forged case', () => {
    const refused: unknown[] = [
      sent([[0, 'a'], [0, 'b']]), // a field twice
      sent([[5, 'a']]), // past the last
      sent([[-1, 'a']]),
      sent([[0.5, 'a']]),
      sent([['0', 'a']]),
      sent([[4, 'a']]), // left as it is
      sent([[0, 1]]), // wrong kind
      sent([[1, 'true']]),
      sent([[2, true]]),
      sent([[2, 2]]), // choice past the last
      sent([[3, -1]]),
      sent([[3, null]]),
      sent([[0, 'Łódź']]), // refused character
      sent([[0, 'a\nb']]), // line break
      sent([[0, 'a'.repeat(10)]]), // one too many
      sent([]), // no answer
      sent([[0, 'a'], [1, true], [2, 0], [3, 0], [0, 'b'], [1, false]]), // more answers than fields
      sent([[0, 'a']], { fieldCount: 4 }),
      sent([[0, 'a']], { formKey: '0000000000000000' }),
      sent({ 0: [0, 'a'], length: 1 }), // not an array
      sent([[0]]),
      sent([[0, 'a', 'b']]),
      sent([{ 0: 0, 1: 'a' }]),
      sent([new Int32Array([1, 1])]), // typed array
      sent(new Int32Array([0, 1])),
      // eslint-disable-next-line no-sparse-arrays -- a hole is the point
      sent([, [1, true]]), // sparse
      sent(Array(1)),
      { answers: [[0, 'a']], fieldCount: fields.length }, // no form key
      { answers: [[0, 'a']], formKey: key }, // no count
      { fieldCount: fields.length, formKey: key },
      null,
      'answers',
      [[0, 'a']],
    ];
    for (const each of refused) expect(acceptedAnswers(fields, key, each), JSON.stringify(each) ?? String(each)).toBeUndefined();
  });

  it('counts own keys only, so __proto__ and inherited keys give nothing', () => {
    const inherited = Object.create({ answers: [[0, 'a']], fieldCount: fields.length, formKey: key }) as object;
    expect(acceptedAnswers(fields, key, inherited)).toBeUndefined();
    const proto = JSON.parse(`{"__proto__": {"answers": [[0, "a"]]}, "fieldCount": ${fields.length}, "formKey": "${key}"}`) as unknown;
    expect(acceptedAnswers(fields, key, proto)).toBeUndefined();
    const sparsePair: unknown[] = [];
    sparsePair[1] = 'a';
    sparsePair[0] = undefined;
    delete sparsePair[0];
    expect(acceptedAnswers(fields, key, sent([sparsePair]))).toBeUndefined();
  });

  it('refuses with an error whose message holds nothing of the answers', () => {
    const error = new AnswerRefused();
    expect(error.name).toBe('AnswerRefused');
    expect(error.message).toBe('The answers were refused.');
    expect(error).toBeInstanceOf(Error);
  });
});
