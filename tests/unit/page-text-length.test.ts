// The text below every tool (SPEC.md "SEO", "Text under the tool"): 250 to 500 words, counted as the per-tool text
// tests count them (edit-pdf-text.test.ts, extract-images-text.test.ts): the body after the front matter, split on
// white space, keeping pieces that hold a letter or digit. Every published page has exactly one such file.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tools } from '../../src/tools/registry';
import { allPages } from '../../src/tools/queries';

const folder = join(__dirname, '../../src/content/tools');

function wordCount(raw: string): number {
  const [, , body = ''] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw) ?? [];
  return body.split(/\s+/).filter((word) => /\w/.test(word)).length;
}

describe('the text below every tool', () => {
  const files = readdirSync(folder).filter((name) => name.endsWith('.md'));

  it('has one file per published page, and no file for a page that is not published', () => {
    const slugs = allPages(tools).map(({ page }) => `${page.slug}.md`).sort();
    expect([...files].sort()).toEqual(slugs);
  });

  it('is 250 to 500 words on every page', () => {
    expect(files.length).toBeGreaterThan(30);
    for (const name of files) {
      const count = wordCount(readFileSync(join(folder, name), 'utf8'));
      expect(count, name).toBeGreaterThanOrEqual(250);
      expect(count, name).toBeLessThanOrEqual(500);
    }
  });

  it('counts the way the per-tool tests do', () => {
    expect(wordCount('---\nstatus: Draft.\n---\n\n## How\n\n1. Choose “Go”. — done\n')).toBe(5);
    expect(wordCount('no front matter at all')).toBe(0);
  });
});
