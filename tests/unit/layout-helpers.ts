// Shared by the page layout tools' tests (add-page-layout-tools): PDFs written by hand, and where each word of a result
// sits on its page, read by PDF.js. Expected numbers are worked out in the tests, never taken from an engine.

import type { EngineSignal, EngineTools } from '../../src/engines/types';
import { openPdf, pdf, stream } from './resize-helpers';
import { fflateTool, makeQpdf } from './stamp-helpers';

export const tools: EngineTools = { qpdf: makeQpdf, fflate: fflateTool };

/** Runs an engine on files, giving its output and progress. */
export async function runOn(run: (files: Uint8Array[], options: never, onProgress: (step: EngineSignal) => void, tools: EngineTools) => Promise<Uint8Array[]>, files: Uint8Array[], options: Record<string, unknown>, withTools = tools) {
  const progress: EngineSignal[] = [];
  const outputs = await run(files, options as never, (step) => progress.push(step), withTools);
  return { output: outputs[0]!, outputs, progress };
}

/** A file of `count` pages, page n showing the words `<word> n` at 20,20 of its paper box in Helvetica; `extra` gives a page's own entries. */
export function numbered(count: number, { word = 'Page', size = [200, 300], extra = () => '' }: { word?: string; size?: [number, number]; extra?: (page: number) => string } = {}): Uint8Array {
  const kids = Array.from({ length: count }, (_, index) => `${4 + index * 2} 0 R`).join(' ');
  const bodies = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${count} /Kids [${kids}] >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  for (let page = 1; page <= count; page++) {
    bodies.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${size[0]} ${size[1]}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${3 + page * 2} 0 R ${extra(page)} >>`,
      stream(`BT /F1 12 Tf 20 20 Td (${word} ${page}) Tj ET`),
    );
  }
  return pdf(bodies);
}

export type Word = { text: string; x: number; y: number; size: number };

/** Each page's words with their start in shown points from the bottom left and their height, by PDF.js, and the page's size. */
export async function wordsOf(bytes: Uint8Array): Promise<{ width: number; height: number; words: Word[] }[]> {
  const doc = await openPdf(bytes);
  const pages = [];
  for (let number = 1; number <= doc.numPages; number++) {
    const page = await doc.getPage(number);
    const viewport = page.getViewport({ scale: 1 });
    const words: Word[] = [];
    for (const item of (await page.getTextContent()).items) {
      if (!('str' in item) || item.str.trim() === '') continue;
      const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]) as [number, number];
      words.push({ text: item.str, x, y: viewport.height - y, size: page.userUnit * Math.hypot(item.transform[2], item.transform[3]) });
    }
    pages.push({ width: viewport.width, height: viewport.height, words });
  }
  await doc.loadingTask.destroy();
  return pages;
}

/** Each page's words joined, '' for a blank page. */
export const readPagesText = async (bytes: Uint8Array) => (await wordsOf(bytes)).map((page) => page.words.map((word) => word.text).join(' '));
