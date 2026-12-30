// A tool that stops reading a page's text at its limit must end. In a browser PDF.js reads in a worker of its own, and
// when that worker has already sent the page's last piece it never answers a cancel; run in one thread, as the other
// tests run it, it always does. So here PDF.js talks to its worker over a real message port.

import { MessageChannel } from 'node:worker_threads';
import { expect, it } from 'vitest';
import type { EngineTools } from '../../src/engines/types';
import { openDocument } from '../../src/engines/thumbnail';
import { makeRun as compare } from '../../src/engines/tools/compare-pdf';
import { pageWords } from '../../src/engines/tools/pdf-viewer';
import { pdf, stream } from './resize-helpers';
import { tools as plain } from './thumbnail-helpers';

const page = pdf([
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
  stream(`BT /F1 5 Tf 5 295 Td ${Array.from({ length: 30 }, (_, line) => `(line ${line}) Tj 0 -6 Td`).join(' ')} ET`),
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
]);

type Pdfjs = { getDocument(options: object): unknown; PDFWorker: new (options: { port: unknown }) => unknown; AnnotationMode: unknown };
async function overPort(): Promise<EngineTools> {
  const { WorkerMessageHandler } = (await import('pdfjs-dist/legacy/build/pdf.worker.mjs' as string)) as { WorkerMessageHandler: { initializeFromPort(port: unknown): void } };
  const real = (await (plain as EngineTools).pdfjs!()) as unknown as Pdfjs;
  const pdfjs = {
    ...real,
    getDocument(options: object) {
      const { port1, port2 } = new MessageChannel();
      WorkerMessageHandler.initializeFromPort(port2);
      return real.getDocument({ ...options, worker: new real.PDFWorker({ port: port1 }) });
    },
  };
  return { ...plain, pdfjs: async () => pdfjs } as unknown as EngineTools;
}

it('Compare two PDFs ends at its line limit', async () => {
  const tools = await overPort();
  await expect(compare({ lines: 10 })([page.slice(), page.slice()], {}, () => {}, tools)).rejects.toMatchObject({ name: 'OutputTooLarge' });
}, 20_000);

it('View PDF ends a page at its letters limit, and the next page can still be read', async () => {
  const doc = await openDocument(page.slice(), undefined, await overPort());
  try {
    expect(await pageWords!({ text: doc.text }, 1, 50)).toMatchObject({ cut: true });
    expect((await pageWords!({ text: doc.text }, 1, 10_000)).text).toContain('line 29');
  } finally {
    await doc.close();
  }
}, 20_000);
