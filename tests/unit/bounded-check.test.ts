// bound-final-check, task 2.2: every engine that checked its result with `qpdf --check` (or selects pages) finishes
// quickly on a small file whose pages name one large drawing many times. On `main` the final check (and page
// selection, for shared resources) read every reference of that drawing: about 45 s and more per engine here.

import { describe, expect, it } from 'vitest';
import type { Qpdf } from '../../src/engines/qpdf';
import type { EngineModule } from '../../src/engines/types';
import { repeatedDrawing, timed } from './bounded-check-helpers';
import { allTools, options, takesTwo } from './engine-loads-helpers';
import { qpdfOn } from './stamp-helpers';

const engines = [
  'rotate-pdf', 'add-page-numbers', 'watermark-pdf', 'sign-pdf', 'edit-pdf', 'crop-pdf', 'resize-pdf', 'grayscale-pdf',
  'compress-pdf', 'compress-to-target', 'flatten-pdf', 'fill-pdf-form', 'split-pdf', 'extract-pdf-pages', 'delete-pdf-pages',
  'rearrange-pdf-pages', 'merge-pdf', 'protect-pdf', 'unlock-pdf', 'repair-pdf',
  'add-blank-pages', 'pages-per-sheet', 'pdf-booklet', 'interleave-pdf',
  'pdf-info',
];

const shapes = {
  shared: repeatedDrawing({ resources: 'shared', form: true }),
  root: repeatedDrawing({ resources: 'root', form: true }),
};

/**
 * The tools with qpdf's time added up. Crop PDF measures each page with PDF.js (about 2 s a page on this shape, bounded
 * by the thumbnail cap and not by this change), so for Crop only qpdf's share is judged.
 */
function timedQpdf(): { tools: typeof allTools; spent: () => number } {
  let spent = 0;
  const tools = {
    ...allTools,
    qpdf: async () => {
      const qpdf = (await allTools.qpdf!()) as Qpdf;
      const call = qpdf.call.bind(qpdf);
      qpdf.call = ((...args: Parameters<typeof call>) => {
        const start = performance.now();
        try {
          return call(...args);
        } finally {
          spent += performance.now() - start;
        }
      }) as typeof call;
      return qpdf;
    },
  };
  return { tools, spent: () => spent };
}

describe('jobs on a drawing named many times', () => {
  for (const [shape, file] of Object.entries(shapes)) {
    for (const id of engines) {
      it(`${id} (${shape} resources) finishes in under 5 s with a file that opens`, async () => {
        const engine = (await import(`../../src/engines/tools/${id}.ts`)) as EngineModule;
        const files = takesTwo(id) ? [file, file] : [file];
        const outcome = id === 'fill-pdf-form' ? await engine.inspect!(file, undefined, allTools) : undefined;
        if (id === 'fill-pdf-form') expect(outcome).toMatchObject({ kind: 'ready' });
        const { tools, spent } = timedQpdf();
        const { value: outputs, ms } = await timed(() => engine.run(files, options[id]!(4, outcome as never) as never, () => {}, tools));
        expect(id === 'crop-pdf' ? spent() : ms).toBeLessThan(5_000);
        // qpdf's own --check would read the drawing again (the fixture loops run it on every ordinary output); here
        // each output must open and count its pages.
        // Page count and file info gives a text file (add-text-tools), which must hold the count.
        if (id === 'pdf-info') {
          expect(new TextDecoder().decode(outputs[0])).toMatch(/^Pages: \d+$/m);
          return;
        }
        for (const output of outputs) {
          const counted = await qpdfOn(output, [...(id === 'protect-pdf' ? ['--password=a new one'] : []), '--show-npages']);
          expect([0, 3]).toContain(counted.code);
          expect(Number(counted.out.trim())).toBeGreaterThan(0);
        }
      }, 120_000);
    }
  }
});
