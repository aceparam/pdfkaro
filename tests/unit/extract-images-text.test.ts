// The text below Extract images' page (add-extract-images, design decision 14): a draft of 250 to 500 words that
// names redaction marks not yet applied, lists every kind of picture result note 3 names among those not copied out,
// ends that list with "and pictures stored in other unusual ways", says pictures come in page order, and holds none of
// the banned words.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tools } from '../../src/tools/registry';

const tool = tools.find((each) => each.id === 'extract-images')!;
const raw = readFileSync(join(__dirname, '../../src/content/tools/extract-images-from-pdf.md'), 'utf8');
const [, front = '', body = ''] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw) ?? [];
const plain = body.replace(/’/g, "'");

describe('Extract images’ page text', () => {
  it('is a draft of 250 to 500 words', () => {
    expect(front).toMatch(/^status: Draft\./);
    const count = body.split(/\s+/).filter((word) => /\w/.test(word)).length;
    expect(count).toBeGreaterThanOrEqual(250);
    expect(count).toBeLessThanOrEqual(500);
  });

  it('names every kind result note 3 leaves out, in the same list, ending with pictures stored in other unusual ways', () => {
    const note = tool.widget!.resultNotes!.find((each) => each.startsWith('These kinds of pictures are not copied out:'))!.replace(/’/g, "'");
    const kinds = /not copied out: (.*)\. The full list/.exec(note)![1]!.split(/, | and /);
    expect(kinds).toHaveLength(8);
    const list = /These kinds of pictures are not copied out either: ([^\n]*)/.exec(plain)![1]!;
    for (const kind of kinds) expect(list, kind).toContain(kind.replace(/^very large pictures$/, 'very large pictures ('));
    expect(list.endsWith('and pictures stored in other unusual ways.')).toBe(true);
    for (const more of ['pictures inside comments, stamps, form fields, patterns and fonts', 'over 100 million pixels or 65,535 pixels a side', 'more than 1,000 scans']) expect(list).toContain(more);
  });

  it('says what a picture can show that a page hides, redaction marks not yet applied included', () => {
    expect(plain).toContain('under a box or a redaction mark not yet applied');
    expect(plain).toContain('Where a page\'s drawing cannot be read, every picture the page lists comes out');
    expect(plain).toContain('Transparency is not kept');
  });

  it('says pictures come in page order, that nothing is sent, and asks visitors to copy only what they may', () => {
    expect(plain).toContain('in page order');
    expect(plain).toContain('nothing is sent anywhere');
    expect(plain).toContain('This tool copies pictures even from a file that is set to forbid copying. Copy only pictures you are allowed to.');
  });

  it('holds none of the banned words', () => {
    for (const word of ['seamless', 'effortless', 'powerful', 'blazing', 'supercharge', 'unlock', 'elevate', 'revolutionise', 'all-in-one', '100%']) expect(body.toLowerCase()).not.toContain(word);
  });
});
