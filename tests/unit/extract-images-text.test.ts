// The text below Extract images' page (add-extract-images, design decision 14): a draft of 250 to 500 words that
// names redaction marks not yet applied, lists every kind of picture not copied out (result note 3 points to the list),
// ending with pictures stored in other unusual ways, says pictures come in page order, and holds none of the banned
// words.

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

  it('lists every kind not copied out, one a line, ending with pictures stored in other unusual ways, as result note 3 points to', () => {
    expect(tool.widget!.resultNotes).toContain('Some kinds of pictures are not copied out. The list is below the tool.');
    const section = /### Why were some pictures not found\?\n\n([\s\S]*?)\n### /.exec(plain)![1]!;
    expect(section).toContain('These kinds of pictures are not copied out either:');
    const items = [...section.matchAll(/^- (.*)$/gm)].map((match) => match[1]!);
    expect(items).toEqual([
      'JPEG 2000 and JBIG2 pictures.',
      'CMYK pictures stored without loss.',
      'Pictures in spot colours or Lab.',
      'Damaged pictures.',
      'Very large pictures: over 100 million pixels or 65,535 pixels a side, or JPGs of more than 1,000 scans.',
      "Small pictures written inside a page's drawing.",
      'Pictures inside comments, stamps, form fields, patterns and fonts.',
      'Pictures stored in other unusual ways.',
    ]);
    // No list item runs past a short sentence.
    for (const item of items) expect(item.split(' ').length, item).toBeLessThanOrEqual(20);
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
