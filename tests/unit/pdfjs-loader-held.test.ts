// PDF.js's own worker is held by the loader from the moment it starts (bound-object-streams, Build decision 50). Until
// its "ready" message, the nested Worker object was reachable only through its own message listener: a garbage
// collection in the tool worker (a long reading allocates a lot) could take it, and Firefox then closed that worker
// with no message and no error, so the thumbnail set never settled and no page of the file was ever drawn.

import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { createPdfjsLoader, type NestedWorker } from '../../src/workers/pdfjs-loader';

setFlagsFromString('--expose-gc');
const gc = runInNewContext('gc') as () => void;

/** A nested worker that, like a real one, is reachable only through what holds it: its listeners live on itself. */
function lonelyWorker(): NestedWorker {
  const listeners = new Set<() => void>();
  return {
    onerror: null,
    terminate() {},
    addEventListener: (_type, listener) => void listeners.add(listener),
    removeEventListener: (_type, listener) => void listeners.delete(listener),
  };
}

describe("PDF.js's own worker before it is ready", () => {
  it('is kept by the loader through a garbage collection, while PDF.js and its ready message are still on their way', async () => {
    let weak: WeakRef<NestedWorker> | undefined;
    const loader = createPdfjsLoader(
      () => new Promise(() => {}),
      () => {
        const nested = lonelyWorker();
        weak = new WeakRef(nested);
        return nested;
      },
    );
    void loader.load();
    for (let round = 0; round < 5; round++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      gc();
    }
    expect(weak?.deref()).toBeDefined();
    // The loader itself stays in use, as the tool worker's module-level loader does.
    expect(typeof loader.guard).toBe('function');
  });
});
