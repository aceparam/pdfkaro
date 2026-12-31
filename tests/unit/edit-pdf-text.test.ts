// The text below Edit PDF's page (add-edit-pdf, task 4.1): a draft of 250 to 500 words, with three or four steps and the
// questions of its design, the whiteout answer in full (decision 5), saying pictures cannot be added yet and the PDF's
// own words cannot be changed, no question restating the title, and none of the banned words.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tools } from '../../src/tools/registry';
import { bannedWords } from '../e2e/pages';

const tool = tools.find((each) => each.id === 'edit-pdf')!;
const raw = readFileSync(join(__dirname, '../../src/content/tools/edit-pdf.md'), 'utf8');
const [, front = '', body = ''] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw) ?? [];
const plain = body.replace(/’/g, "'");
const questions = [...plain.matchAll(/^### (.*)$/gm)].map((match) => match[1]!);
const answer = (question: string) => new RegExp(`### ${question.replace(/[?.]/g, '\\$&')}\\n\\n([\\s\\S]*?)(?:\\n### |$)`).exec(plain)?.[1] ?? '';

describe('Edit PDF’s page text', () => {
  it('is a draft of 250 to 500 words, with three or four steps', () => {
    expect(front).toMatch(/^status: Draft\./);
    const count = body.split(/\s+/).filter((word) => /\w/.test(word)).length;
    expect(count).toBeGreaterThanOrEqual(250);
    expect(count).toBeLessThanOrEqual(500);
    const steps = [...plain.matchAll(/^\d+\. /gm)];
    expect(steps.length).toBeGreaterThanOrEqual(3);
    expect(steps.length).toBeLessThanOrEqual(4);
    expect(plain).toContain(`Press “${tool.widget!.actionLabel}”`);
  });

  it('asks the questions of its design, none restating the title', () => {
    for (const question of [
      'Is my file uploaded?',
      'Can I change the words already in the PDF?',
      'Does whiteout remove the text under it?',
      'Can I add a picture?',
      'Which letters can text use?',
      'How large is the text?',
      'Which way does a line go?',
      'What if two items overlap?',
      'What stays the same?',
      'What does not stay the same?',
      'Can I use a PDF that has a password?',
      'Is my original file changed?',
    ])
      expect(questions).toContain(question);
    for (const question of questions) expect(question.toLowerCase()).not.toContain('edit a pdf');
  });

  it('answers the whiteout question with every fact of decision 5', () => {
    const text = answer('Does whiteout remove the text under it?');
    for (const fact of [
      'What is under it stays in the new file, and anyone who has the file can get it back.',
      'Ordinary PDF readers can find, select and copy the covered text, and screen readers read it aloud.',
      'Links, form fields with their values, and notes are not covered, and still show and work.',
      'To hide private details, use Redact PDF instead.',
    ])
      expect(text).toContain(fact);
    // Stored thumbnails are said with what does not stay the same (stage 2, UX).
    expect(answer('What does not stay the same?')).toContain('Stored page thumbnails are removed from the pages you add items to.');
  });

  it("says pictures cannot be added yet, the PDF's own words cannot be changed, the drawing order and the output name", () => {
    expect(answer('Can I add a picture?')).toBe('No, a picture cannot be added yet.\n');
    expect(answer('Can I change the words already in the PDF?')).toContain("It cannot change or remove the PDF's own text or pictures.");
    expect(answer('What if two items overlap?')).toContain('Whiteout is drawn first, then highlights, then rectangles and lines, then text');
    expect(answer('Is my original file changed?')).toContain('report-edited.pdf');
    expect(answer('Which way does a line go?')).toContain('Along the longer side of its box.');
    expect(answer('Is my file uploaded?')).toContain('when you choose another file in its place');
  });

  it('holds no banned word and no exclamation mark', () => {
    for (const word of bannedWords) expect(plain.toLowerCase(), word).not.toContain(word.toLowerCase());
    expect(plain).not.toContain('!');
  });
});
