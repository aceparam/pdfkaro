// The kept PDF.js document's page objects (`pageRef` in src/engines/thumbnail.ts, fix-page-tree-counts task 3.2): on
// every fixture the page-tree check passes, PDF.js's page N is qpdf's page N, generation included.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openDocument } from '../../src/engines/thumbnail';
import { qpdfPages } from './page-tree-helpers';
import { tools } from './thumbnail-helpers';

const dir = join(__dirname, '../fixtures');
const passwords: Record<string, string> = { 'password.pdf': 'open-sesame', 'compress-password.pdf': 'open-sesame' };
const unreadable = new Set(['damaged-xref.pdf', 'damaged-cut.pdf', 'not-a-pdf.pdf', 'page-tree-lies.pdf']);

describe('pageRef', { timeout: 120_000 }, () => {
  it("gives qpdf's page objects on every fixture qpdf and PDF.js both read", async () => {
    const checked: string[] = [];
    for (const name of readdirSync(dir).filter((each) => each.endsWith('.pdf')).sort()) {
      if (unreadable.has(name)) continue;
      const bytes = new Uint8Array(readFileSync(join(dir, name)));
      const password = passwords[name];
      const qpdf = await qpdfPagesWith(bytes, password);
      const doc = await openDocument(bytes.slice(), password, tools);
      try {
        expect(doc.pages, name).toBe(qpdf.length);
        // Every page of a short file; the first, a middle and the last of a long one.
        const asked = qpdf.length <= 20 ? qpdf.map((_, at) => at + 1) : [1, Math.ceil(qpdf.length / 2), qpdf.length];
        for (const page of asked) expect(await doc.pageRef(page), `${name} page ${page}`).toBe(qpdf[page - 1]);
      } finally {
        await doc.close();
      }
      checked.push(name);
    }
    expect(checked.length).toBeGreaterThan(25);
  });

  it('gives the generation too, and refuses a page past the count', async () => {
    const bytes = new Uint8Array(readFileSync(join(dir, 'text.pdf')));
    const doc = await openDocument(bytes, undefined, tools);
    try {
      expect(await doc.pageRef(1)).toMatch(/^\d+ 0 R$/);
      await expect(doc.pageRef(99)).rejects.toThrow();
    } finally {
      await doc.close();
    }
  });
});

async function qpdfPagesWith(bytes: Uint8Array, password: string | undefined): Promise<string[]> {
  if (password === undefined) return (await qpdfPages(bytes))!;
  const { makeQpdf } = await import('./page-tree-helpers');
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', bytes);
  const { out } = qpdf.call([`--password=${password}`, '--json=2', '--json-key=pages', '/in.pdf']);
  return (JSON.parse(out) as { pages: { object: string }[] }).pages.map((each) => each.object);
}
