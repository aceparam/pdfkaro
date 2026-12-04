// The unit tests run PDF.js's worker guarded as the site ships it (global-pdfjs.ts, setup-pdfjs.ts): the file the global
// setup wrote is the one PDF.js's fake worker uses, and a crafted file is refused through the drawing step.

import { readFileSync } from 'node:fs';
import { inject, describe, expect, it } from 'vitest';
import { openDocument } from '../../src/engines/thumbnail';
import { onePage, pageDrawing } from './pdfjs-bombs';
import { tools } from './thumbnail-helpers';

describe('the guarded PDF.js worker in the unit tests', () => {
  it('is the file the global setup wrote, holding the guard', async () => {
    const file = inject('pdfjsGuardedWorker');
    expect(file).toMatch(/node_modules\/\.cache\/pdfkaro\/pdf\.worker\.guarded-[0-9a-f]{16}\.mjs$/);
    expect(readFileSync(file, 'utf8')).toContain('class PdfkaroLimit extends Error');
    const handler = (globalThis as { pdfjsWorker?: { WorkerMessageHandler?: unknown } }).pdfjsWorker?.WorkerMessageHandler;
    expect(handler).toBe((await import(file)).WorkerMessageHandler);
  });

  it('refuses a drawing that unpacks past 256 MiB through the drawing step', async () => {
    const doc = await openDocument(await onePage(pageDrawing(300 * 2 ** 20)), undefined, tools);
    try {
      await expect(doc.draw(1, { scale: 1, maxPixels: 1_000_000, format: 'png' })).rejects.toMatchObject({ name: 'PageTooLarge', page: 1 });
    } finally {
      await doc.close();
    }
  }, 30000);
});
