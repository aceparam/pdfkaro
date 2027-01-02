// What the tool worker does with each message, kept apart from the worker's
// own globals so that it can be tested in Node with a made-up engine.

import type { EngineModule, EngineTools, InspectOutcome, LibraryName, PageWords, WalkedPagesKey } from '../engines/types';
import type { OpenDocument } from '../engines/thumbnail';
import type { FailureKind } from '../widget/state';
import { partName, pictureExtension } from '../widget/format';
import { isOneOf, officeReasons, treeReasons } from '../widget/form-limits';
import { itemPicturesHoldLimit } from '../widget/item-limits';
import { outOfMemory } from '../widget/memory';
import { fitsInOneZip, TooBigForZip } from '../widget/zip-limits';
import { drawSet, inOrder, libraryOf } from './libraries';
import { fieldMessages, fieldsPerMessage, isCertificateOutcome, isInspectOutcome, isPagePoints, isToWorker, maxPageWords, settleHoldMs, type FromWorker, type PagePoints, type ThumbnailBox } from './messages';

/** A document kept open so that several pages can be drawn without reading the file again. */
export type KeptDocument = {
  render(page: number, box: ThumbnailBox): Promise<Uint8Array>;
  /**
   * A page's size as shown, in points, with no drawing, for a placement's preview (add-page-placement). Left out by a
   * picture tool's document (`openPicture`), which can have no placement (the registry test).
   */
  size?(page: number): Promise<{ width: number; height: number }>;
  /** A page drawn at a preview's size, with PDF.js's canvases held to four times the preview's pixels. Left out as `size` is. */
  preview?(page: number, box: ThumbnailBox): Promise<Uint8Array>;
  /** A page's text, for a tool whose engine reads its words (View PDF). Left out as `size` is. */
  text?: OpenDocument['text'];
  /**
   * A PDF's page count and each page's object (`N G R`), as PDF.js found them, compared with the page-tree check's walk
   * (fix-page-tree-counts, design decision 5). Left out by a picture tool's document.
   */
  pages?: number;
  pageRef?(page: number): Promise<string>;
  close(): Promise<void>;
};

/** The one zip function used, from fflate. */
export type ZipSync = (entries: Record<string, Uint8Array>, options: { level: 0 }) => Uint8Array;

export type WorkerDeps = {
  /** Loads a tool's engine by its id, or gives undefined when there is none. */
  loadEngine(toolId: string): Promise<EngineModule | undefined>;
  /**
   * Loads each library by name, fetching its files, before any file is read: `qpdf` makes the spare qpdf,
   * `fflate` gives the module with `zipSync`, `pdfjs` starts PDF.js, its worker, its data and the thumbnail
   * step together. A library with no loader here counts as one that failed to load.
   */
  libraries: Partial<Record<LibraryName, () => Promise<unknown>>>;
  /** Every key a library gives an engine; each step's engine sees only the keys its declared set allows. */
  tools: EngineTools;
  post(message: FromWorker, transfer?: Transferable[]): void;
  /**
   * Opens a file for drawing thumbnails. Loaded late by the worker, so its code and PDF.js stay out of the worker file.
   * `kind` is the tool's engine's `thumbnails`: left out for a PDF, drawn by PDF.js; `'picture'` for a JPG or PNG,
   * drawn by the browser's image decoder. It comes from the tool, never from the file.
   */
  openDocument?(file: Uint8Array, password: string | undefined, tools: EngineTools, kind: EngineModule['thumbnails']): Promise<KeptDocument>;
  /** How long a reading failure waits for the pick set to settle before it is posted. Tests make it short. */
  settleHoldMs?: number;
};


/** A part of the site could not be loaded: the page says to check the connection and try again. */
export class EngineLoadError extends Error {}
/** The job's item pictures cannot be held: past the hold limit, or the browser ran out of memory reading them. */
class OutOfMemory extends Error {}

/** Sorts a thrown error into the kinds the page can explain. No message or stack leaves the worker. */
export function failureKind(error: unknown): FailureKind {
  if (error instanceof EngineLoadError) return 'engine-load';
  if (error instanceof OutOfMemory) return 'memory';
  // An engine's files would not fit in one zip. Known by name, so engines need not import worker code.
  if (error instanceof Error && error.name === 'TooBigForZip') {
    return (error as Error & { reason?: unknown }).reason === 'files' ? 'too-many-files' : 'zip-too-large';
  }
  // An engine's outputs would pass the most it makes at once (PDF to JPG's 1 GB). Known by name, as above.
  if (error instanceof Error && error.name === 'TooManyPictures') return 'too-many-pictures';
  // An engine's text would pass the most it makes or does at once (zip-limits.ts's `OutputTooLarge`). Known by name, as above.
  if (error instanceof Error && error.name === 'OutputTooLarge') return 'output-too-large';
  // The drawing step's new file, or its update, would pass their size budget (stamp.ts). Known by name, as above.
  if (error instanceof Error && error.name === 'OutputLimit') return 'output-limit';
  // A page could not be placed on its new paper safely (pages.ts's `UnsafePage`, Resize pages). Known by name, as above.
  if (error instanceof Error && error.name === 'UnsafePage') return 'unsafe-page';
  // An engine refused the text it was sent (option-values.ts's `TextRefused`). Known by name, as above.
  if (error instanceof Error && error.name === 'TextRefused') return 'text-refused';
  // An engine refused the drawing it was sent (option-values.ts's `DrawingRefused`). Known by name, as above.
  if (error instanceof Error && error.name === 'DrawingRefused') return 'drawing-refused';
  // An engine refused the picture it was sent (option-values.ts's `PictureRefused`), or found it alone would pass the
  // new file's size budget (`PictureTooLarge`). Known by name, as above; the page names the picture from its own state.
  if (error instanceof Error && error.name === 'PictureRefused') return 'picture-refused';
  if (error instanceof Error && error.name === 'PictureTooLarge') return 'picture-too-large';
  // An engine refused the new password it was sent (option-values.ts's `PasswordRefused`). Known by name, as above; its message holds nothing of it.
  if (error instanceof Error && error.name === 'PasswordRefused') return 'password-refused';
  // A page's drawing instructions decode past the content reader's cap (content.ts's `PageTooLarge`). Known by name, as above.
  if (error instanceof Error && error.name === 'PageTooLarge') return 'page-too-large';
  // A repaired file would still fail qpdf's check (Repair PDF's `RepairFailed`). Known by name, as above.
  if (error instanceof Error && error.name === 'RepairFailed') return 'too-damaged';
  // A job's files together pass a picture tool's work budget (the shared `OverBudget` in png-image.ts: Image to PDF, WebP and TIFF to PDF). Known by name, as above.
  if (error instanceof Error && error.name === 'OverBudget') return 'over-budget';
  // Damage inside a file's data found only while converting (the shared `FileDamaged` in png-image.ts: Image to PDF, WebP and TIFF to PDF). Known by name, as above.
  if (error instanceof Error && error.name === 'FileDamaged') return 'file-damaged';
  // A form engine refused the answers it was sent (form-answers.ts's `AnswerRefused`). Known by name, as above; its message holds nothing of them.
  if (error instanceof Error && error.name === 'AnswerRefused') return 'answer-refused';
  // An engine refused the placement it was sent (option-values.ts's `PlacementRefused`). Known by name, as above; its message is fixed text.
  if (error instanceof Error && error.name === 'PlacementRefused') return 'placement-refused';
  // Not every RangeError: a stack overflow or a bad offset in a damaged file is the engine's failure, not memory.
  if (outOfMemory(error)) return 'memory';
  return 'engine';
}

/**
 * Makes each result own its whole buffer, once, so that it can be moved to the
 * page. A result that is a view into a larger buffer, or that shares a buffer
 * with another result, is copied first; moving it as it is would fail.
 */
export function ownBuffers(outputs: Uint8Array[]): { outputs: Uint8Array[]; transfer: ArrayBuffer[] } {
  const seen = new Set<ArrayBufferLike>();
  const owned = outputs.map((output) => {
    const whole = output.byteOffset === 0 && output.byteLength === output.buffer.byteLength;
    if (whole && !seen.has(output.buffer) && output.buffer instanceof ArrayBuffer) {
      seen.add(output.buffer);
      return output;
    }
    const copy = output.slice();
    seen.add(copy.buffer);
    return copy;
  });
  return { outputs: owned, transfer: owned.map((output) => output.buffer as ArrayBuffer) };
}

/**
 * Whether an engine may give this reading outcome: the shared ones always, `too-large` and the browser reason only when
 * declared. A form engine (`'form-fields'`) gives fields with every ready outcome, and only it may give fields or turn a
 * file away for a reason of its own (add-form-fields, design decision 3). Exported for the fixture loops' check.
 */
export function declared(engine: Pick<EngineModule, 'outcomes'> & Partial<Pick<EngineModule, 'loads'>>, outcome: InspectOutcome): boolean {
  const form = engine.outcomes?.includes('form-fields') === true;
  // A file too large inside to check its page tree (fix-page-tree-counts): only from an engine whose reading loads qpdf,
  // the one program that lists the tree. Not a form reason: the form gate below stays on `turnedAwayReasons`.
  if (outcome.kind === 'unsupported' && outcome.reason === 'characters') return engine.outcomes?.includes('characters') === true;
  if (outcome.kind === 'unsupported' && isOneOf(treeReasons, outcome.reason)) return engine.loads?.read.includes('qpdf') === true;
  if (outcome.kind === 'unsupported' && isOneOf(officeReasons, outcome.reason)) return engine.outcomes?.includes('office') === true;
  if (outcome.kind === 'ready' && Object.hasOwn(outcome, 'fields') !== form) return false;
  if (outcome.kind === 'too-large') return engine.outcomes?.includes('too-large') === true;
  if (outcome.kind === 'unsupported' && outcome.reason === 'browser') return engine.outcomes?.includes('unsupported-browser') === true;
  if (outcome.kind === 'unsupported' && outcome.reason !== undefined) return form;
  // A cost is added up by the page against the shared budget: only from an engine that declares it.
  if (outcome.kind === 'ready' && outcome.cost !== undefined) return engine.outcomes?.includes('shared-budget') === true;
  return true;
}

/**
 * Takes the walked page ids (fix-page-tree-counts, design decision 5) off a reading outcome: the outcome without them,
 * to check and post, and the ids, kept in the worker only when they are a list of object ids (`N G R`), one for each
 * page of a ready outcome. Anything else under the key is dropped, and the outcome is checked as it is.
 */
export function splitWalked(value: unknown): { outcome: unknown; walked: readonly string[] | undefined } {
  if (typeof value !== 'object' || value === null || !Object.hasOwn(value, 'walkedPages' satisfies WalkedPagesKey)) return { outcome: value, walked: undefined };
  const { walkedPages: ids, ...outcome } = value as Record<string, unknown>;
  const pages = (outcome as { kind?: unknown; pages?: unknown }).kind === 'ready' ? (outcome as { pages?: unknown }).pages : undefined;
  const fine = Array.isArray(ids) && typeof pages === 'number' && ids.length === pages && ids.every((id) => typeof id === 'string' && /^\d+ \d+ R$/.test(id));
  return { outcome, walked: fine ? (ids as string[]) : undefined };
}

async function bytesOf(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

export function createHandler(deps: WorkerDeps) {
  async function engineFor(toolId: string): Promise<EngineModule> {
    let engine: EngineModule | undefined;
    try {
      engine = await deps.loadEngine(toolId);
    } catch {
      throw new EngineLoadError();
    }
    if (!engine) throw new EngineLoadError();
    return engine;
  }

  // What each library gave once loaded, by name: the fflate module's zipSync is taken from here.
  const loaded = new Map<LibraryName, unknown>();
  const loading = new Map<LibraryName, Promise<unknown>>();
  function load(name: LibraryName): Promise<unknown> {
    let started = loading.get(name);
    if (!started) {
      const loader = deps.libraries[name];
      started = (loader ? loader() : Promise.reject(new Error(`No loader for ${name}.`))).then((value) => {
        loaded.set(name, value);
        return value;
      });
      started.catch(() => {});
      loading.set(name, started);
    }
    return started;
  }
  /** Starts every library of `names`, in the one order, in one synchronous step, and waits for them all. */
  async function loadAll(names: readonly LibraryName[]): Promise<void> {
    const started = inOrder(names).map(load);
    try {
      await Promise.all(started);
    } catch {
      throw new EngineLoadError();
    }
  }

  // The pick set has settled once the thumbnail code has loaded or failed, or the reading set failed.
  // `prepared` is posted then, once for this worker.
  let settle: () => void = () => {};
  const settled = new Promise<void>((resolve) => {
    settle = resolve;
  });
  let postedPrepared = false;
  void settled.then(() => {
    postedPrepared = true;
    deps.post({ type: 'prepared', requestId: 0 });
  });
  const hold = deps.settleHoldMs ?? settleHoldMs;
  // One hold for the whole worker (fix-reading-comparison, design decision 4), used only before a reading failure is
  // posted: started at the first wait, and once it has passed every later reading failure is posted at once, so a
  // several-file tool or a password typed again never waits a second hold on a link that never delivers the set.
  let holding: Promise<void> | null = null;
  /** Waits until the set has settled, or this worker's one hold has passed, whichever is first. */
  function settledOrHeld(): Promise<void> {
    if (postedPrepared) return Promise.resolve();
    if (!holding) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      holding = Promise.race([settled, new Promise<void>((resolve) => (timer = setTimeout(resolve, hold)))]).finally(() => clearTimeout(timer));
    }
    return holding;
  }

  type Phase = 'read' | 'job';
  // By phase and tool: one page's worker serves one tool, but nothing of one tool is ever used for another.
  const readies = new Map<string, Promise<EngineModule>>();
  /**
   * Loads, for one phase, the engine, then every library its declared set names, in the one order, all before
   * any file is read. The read phase then starts the thumbnail code and does not wait for it. Memoised: every
   * message of the phase waits for the same step, so the files fetched are the same whatever the message.
   */
  function ready(phase: Phase, toolId: string): Promise<EngineModule> {
    let step = readies.get(`${phase} ${toolId}`);
    if (!step) {
      step = (async () => {
        let engine: EngineModule;
        try {
          engine = await engineFor(toolId);
          if (!engine.loads) throw new EngineLoadError();
          await loadAll(engine.loads[phase]);
        } catch (error) {
          if (phase === 'read') settle();
          throw error;
        }
        if (phase === 'read') {
          // Started now, after the reading set, so it does not share the connection with qpdf, and never waited for:
          // a missing PDF.js means blank boxes, as before, and the main button never waits for a thumbnail.
          void Promise.allSettled(inOrder(drawSet(engine)).map(load)).then(() => settle());
        }
        return engine;
      })();
      step.catch(() => {});
      readies.set(`${phase} ${toolId}`, step);
    }
    return step;
  }

  /**
   * The libraries an engine may reach in one step: the keys whose library the step allows, and the keys marked
   * `'always'`, which fetch nothing. Any other key is refused, fetches nothing, and marks the step, which then
   * fails as `engine-load` whatever the engine did with the refusal.
   */
  function gated(allowed: readonly LibraryName[]): { tools: EngineTools; refused: () => boolean } {
    let refused = false;
    const tools = new Proxy(deps.tools, {
      get(target, key) {
        // Not thenable: awaiting the tools themselves must not ask for a library called `then`.
        if (typeof key !== 'string' || key === 'then') return undefined;
        const library = libraryOf(key);
        const make = Object.hasOwn(target, key) ? target[key] : undefined;
        if (make && (library === 'always' || (library !== undefined && allowed.includes(library)))) return make;
        return () => {
          refused = true;
          return Promise.reject(new EngineLoadError());
        };
      },
    });
    return { tools, refused: () => refused };
  }

  // Thumbnails still waiting for the set, and those the page dropped. A dropped thumbnail is answered with no
  // picture at once and never opens its document, so a file that stalls PDF.js can never hold the next read.
  const waitingThumbnails = new Set<number>();
  // Which of the waiting requests are previews, so a drop answers each in its own shape.
  const previewRequests = new Set<number>();
  const droppedThumbnails = new Set<number>();

  // The page ids the page-tree check walked for each file the page read, by the page's own id for it (fix-page-tree-counts,
  // design decision 5): every page PDF.js draws is compared with them. Kept only in the worker, never posted.
  const walkedFor = new Map<string, readonly string[]>();

  /**
   * Whether PDF.js finds page `page` of `doc` as the walk found it: `'same'`, `'differs'` (another object), or
   * `'unknown'` when there is nothing to compare (no walk for this file, a document that gives no page objects, or a page
   * PDF.js could not find, which then gives no picture as any failed drawing).
   */
  async function samePage(documentKey: string, doc: KeptDocument, page: number): Promise<'same' | 'differs' | 'unknown'> {
    const ids = walkedFor.get(documentKey);
    if (!ids || !doc.pageRef) return 'unknown';
    if (doc.pages !== undefined && doc.pages !== ids.length) return 'differs';
    const found = await doc.pageRef(page).catch(() => null);
    if (found === null) return 'unknown';
    return found === ids[page - 1] ? 'same' : 'differs';
  }

  // At most one document is kept open, for drawing thumbnails of one file's pages.
  let kept: { key: string; doc: Promise<KeptDocument> } | null = null;
  // Messages are handled side by side, so every close goes on one chain, and whatever opens a
  // document, reads or runs waits for it: PDF.js must never open one while it tears another down.
  let closing: Promise<void> = Promise.resolve();
  function closeKept(): Promise<void> {
    const leaving = kept;
    kept = null;
    if (leaving) {
      closing = closing.then(async () => {
        try {
          await (await leaving.doc).close();
        } catch {
          // A document that never opened has nothing to close.
        }
      });
    }
    return closing;
  }

  // Every drawing (a thumbnail or a preview) runs on one chain over the kept document, so the worker itself keeps to one
  // drawing at a time whatever the page sends: the canvas budget and the kept-document swap are shared state, and a new
  // document key closes the old document only once the drawing in progress has settled (add-page-placement, decision 5).
  let drawings: Promise<void> = Promise.resolve();
  function oneAtATime<T>(step: () => Promise<T>): Promise<T> {
    const run = drawings.then(step);
    drawings = run.then(
      () => {},
      () => {},
    );
    return run;
  }

  /** The kept document for `documentKey`, opened (closing any other) when it is not the one kept. Runs on the drawing chain. */
  async function keptFor(data: { file: Blob; password?: string; documentKey: string }, tools: EngineTools, engine: EngineModule): Promise<KeptDocument | null> {
    if (!deps.openDocument) return null;
    if (kept?.key !== data.documentKey) {
      await closeKept();
      const opening = deps.openDocument(await bytesOf(data.file), data.password, tools, engine.thumbnails);
      kept = { key: data.documentKey, doc: opening };
      // A file that cannot be opened is not kept, so it is tried afresh if asked for again.
      opening.catch(() => {
        if (kept?.doc === opening) kept = null;
      });
    }
    const current = kept;
    return current ? await current.doc : null;
  }

  // The files whose page count and first and last pages have been compared with the walk in this worker, by the page's
  // own id for each (fix-reading-comparison): once, before the file's first drawing here.
  const comparedEnds = new Set<string>();

  /**
   * Before a drawing of page `page` (fix-reading-comparison, design decision 1): the first time a file is drawn in the
   * worker that read it, PDF.js's page count and its first and last pages are compared with the walk, on the document
   * the drawing has opened anyway; then, as always, the page drawn. A reading never waits for PDF.js (a slow link must
   * not hold the main button, tool-page "A thumbnail never holds up the job"), so this happens the same way whichever
   * arrived first. Every PDF tool is compared, as every PDF tool's page draws each listed file's first page as a
   * thumbnail with PDF.js; only the picture tools, whose thumbnails are pictures, are not. A document PDF.js cannot open,
   * or a page it cannot find, has nothing to compare, so the qpdf check alone decides.
   */
  async function sameTree(documentKey: string, doc: KeptDocument, page: number): Promise<'same' | 'differs' | 'unknown'> {
    const ids = walkedFor.get(documentKey);
    if (ids && !comparedEnds.has(documentKey)) {
      const first = await samePage(documentKey, doc, 1);
      if (first === 'differs') return 'differs';
      const last = ids.length > 1 ? await samePage(documentKey, doc, ids.length) : first;
      if (last === 'differs') return 'differs';
      // Marked only once both ends agree, so an end PDF.js could not give this time is asked again at the next drawing.
      // Marked only if no new reading replaced the walk while the ends were being asked.
      if (first === 'same' && last === 'same' && walkedFor.get(documentKey) === ids) comparedEnds.add(documentKey);
    }
    return samePage(documentKey, doc, page);
  }

  return async function handle(data: unknown): Promise<void> {
    if (!isToWorker(data)) return;
    const { requestId } = data;
    if (data.type === 'close') {
      await closeKept();
      return;
    }
    if (data.type === 'forget') {
      walkedFor.delete(data.documentKey);
      comparedEnds.delete(data.documentKey);
      return;
    }
    if (data.type === 'prepare') {
      // The pick set and nothing else; a failure shows when a file is read.
      await ready('read', data.toolId).catch(() => {});
      return;
    }
    if (data.type === 'drop-thumbnail') {
      // Only a thumbnail still waiting is dropped. One already past the wait has posted `prepared` first, in the same
      // turn, so the page knows from the order of replies that the drop came too late.
      droppedThumbnails.add(requestId);
      // A waiting preview is dropped the same way (the page names it by its request id), answered with no picture.
      if (waitingThumbnails.delete(requestId)) deps.post(previewRequests.has(requestId) ? { type: 'preview', requestId, image: null, points: null } : { type: 'thumbnail', requestId, image: null });
      return;
    }
    if (data.type === 'preview') {
      // A preview never fails the tool: any problem gives no picture, and a page whose size cannot be read gives no size.
      let image: Uint8Array | null = null;
      let points: PagePoints | null = null;
      let words: PageWords | undefined;
      waitingThumbnails.add(requestId);
      previewRequests.add(requestId);
      try {
        const engine = await ready('read', data.toolId).catch(() => undefined);
        await settled;
        if (droppedThumbnails.has(requestId)) return;
        waitingThumbnails.delete(requestId);
        // Only a PDF drawn by PDF.js has a preview: a tool that draws its own files, or pictures, has none.
        if (engine && !engine.drawThumbnail && engine.thumbnails === undefined && deps.openDocument) {
          const { tools, refused } = gated([...engine.loads.read, ...drawSet(engine)]);
          await oneAtATime(async () => {
            const doc = await keptFor(data, tools, engine);
            if (!doc?.size || !doc.preview) return;
            if ((await sameTree(data.documentKey, doc, data.page)) === 'differs') {
              deps.post({ type: 'tree-mismatch', requestId, documentKey: data.documentKey });
              return;
            }
            const size = await doc.size(data.page).catch(() => null);
            if (!size || refused()) return;
            const read = { width: size.width, height: size.height };
            // The same rule the page checks the reply by: a page under 1 point or over 10^8 points gives no size and is not drawn.
            if (!isPagePoints(read)) return;
            points = read;
            // Said before drawing, so a drawing the page ends at its time limit still leaves the page its size.
            deps.post({ type: 'preview-size', requestId, points });
            image = await doc.preview(data.page, data.box).catch(() => null);
            // The page's words, from the same document; a page whose words cannot be read keeps its picture.
            if (engine.pageWords && doc.text) words = await engine.pageWords({ text: doc.text }, data.page, maxPageWords).catch(() => undefined);
          });
          if (refused()) {
            image = null;
            words = undefined;
            points = null;
          }
        }
      } catch {
        image = null;
      } finally {
        waitingThumbnails.delete(requestId);
        previewRequests.delete(requestId);
      }
      const picture = image as Uint8Array | null;
      if (!picture) {
        deps.post({ type: 'preview', requestId, image: null, points, ...(words ? { words } : {}) });
        return;
      }
      const moved = ownBuffers([picture]);
      deps.post({ type: 'preview', requestId, image: moved.outputs[0]!, points, ...(words ? { words } : {}) }, moved.transfer);
      return;
    }
    if (data.type === 'thumbnail') {
      // A thumbnail never fails the tool: any problem gives no picture.
      let image: Uint8Array | null = null;
      waitingThumbnails.add(requestId);
      try {
        // The read set, then the thumbnail code, have settled before anything is opened.
        const engine = await ready('read', data.toolId).catch(() => undefined);
        await settled;
        if (droppedThumbnails.has(requestId)) return;
        waitingThumbnails.delete(requestId);
        // An engine that draws its own files' thumbnails (WebP and TIFF to PDF) is asked first, inside its own file;
        // it hands a JPG or PNG on to the shared drawer. A drawing of its own that asked for what the engine did not
        // declare gives no thumbnail, never the shared drawer's (stage 2).
        // A tool whose files have no pages to draw (Text and Markdown to PDF) gives none.
        let ownImage: Uint8Array | 'shared' | null = engine?.thumbnails === 'none' ? null : 'shared';
        if (engine?.drawThumbnail) {
          const drawThumbnail = engine.drawThumbnail;
          const own = gated([...engine.loads.read, ...drawSet(engine)]);
          await closeKept();
          ownImage = await drawThumbnail(await bytesOf(data.file), data.box, own.tools);
          if (own.refused()) ownImage = null;
        }
        if (ownImage === null) {
          image = null;
        } else if (ownImage !== 'shared') {
          image = ownImage;
        } else if (engine && deps.openDocument) {
          const { tools, refused } = gated([...engine.loads.read, ...drawSet(engine)]);
          // The engine's `thumbnails` says how its files are drawn. On the drawing chain, so no second drawing lands
          // between closing the last document and keeping the new one.
          image = await oneAtATime(async () => {
            const doc = await keptFor(data, tools, engine);
            if (!doc) return null;
            // A page PDF.js finds as another object than the walk's, or (the first time this file is drawn here) another count or
            // first or last page, gives no picture, and the page shows the file as damaged.
            if ((await sameTree(data.documentKey, doc, data.page)) === 'differs') {
              deps.post({ type: 'tree-mismatch', requestId, documentKey: data.documentKey });
              return null;
            }
            return await doc.render(data.page, data.box);
          });
          if (refused()) image = null;
        }
      } catch {
        image = null;
      } finally {
        waitingThumbnails.delete(requestId);
      }
      if (!image) {
        deps.post({ type: 'thumbnail', requestId, image: null });
        return;
      }
      const moved = ownBuffers([image]);
      deps.post({ type: 'thumbnail', requestId, image: moved.outputs[0]! }, moved.transfer);
      return;
    }
    const phase = data.type === 'run' ? 'job' : 'read';
    try {
      // Every library of the phase is loaded before any file is touched, whatever the file or how the step ends.
      const engine = await ready(phase, data.toolId);
      // A job or a read never runs beside a kept copy of a file.
      await closeKept();
      const { tools, refused } = gated(engine.loads[phase]);
      const checked = <T>(value: T): T => {
        if (refused()) throw new EngineLoadError();
        return value;
      };
      // A refused library fails the step as engine-load even when the engine caught the refusal and threw something else.
      const guarded = async <T>(step: () => Promise<T>): Promise<T> => {
        try {
          return checked(await step());
        } catch (error) {
          throw refused() ? new EngineLoadError() : error;
        }
      };
      if (data.type === 'inspect-picture') {
        // A tool with no picture reader calls every picture damaged, so nothing unread is ever called ready.
        const inspectPicture = engine.inspectPicture;
        // An item picture's read carries its kind (add-placement-pictures); a picture option's never does.
        const kind = data.kind;
        const outcome = inspectPicture
          ? await guarded(async () => (kind === undefined ? inspectPicture(data.key, await bytesOf(data.file), tools) : inspectPicture(data.key, await bytesOf(data.file), tools, kind)))
          : { kind: 'damaged' as const };
        deps.post({ type: 'picture-inspected', requestId, outcome });
        return;
      }
      if (data.type === 'inspect-certificate') {
        // A tool with no certificate reader calls every certificate file damaged, so nothing unread is ever called ready.
        const inspectCertificate = engine.inspectCertificate;
        const outcome = inspectCertificate ? await guarded(async () => inspectCertificate(await bytesOf(data.file), data.password, tools, Date.now())) : { kind: 'damaged' as const };
        if (!isCertificateOutcome(outcome)) throw new Error('The engine gave an outcome of the wrong shape.');
        deps.post({ type: 'certificate-inspected', requestId, outcome });
        return;
      }
      if (data.type === 'inspect') {
        const inspect = engine.inspect;
        // A tool with no reader of its own is ready with 0 pages; a form engine must read, so for it that is a failure below.
        const read: unknown = inspect ? await guarded(async () => inspect(await bytesOf(data.file), data.password, tools)) : { kind: 'ready', pages: 0 };
        // The walked page ids are taken off before anything is checked or posted: they stay in this worker.
        const { outcome, walked } = splitWalked(read);
        if (data.documentKey !== undefined) {
          walkedFor.delete(data.documentKey);
          comparedEnds.delete(data.documentKey);
        }
        // Only an outcome in its exact shape and within the limits, so the page never drops it and leaves the row on
        // "Getting ready"; and one beyond the shared ones only from an engine that declared it, so the page has words for it.
        if (!isInspectOutcome(outcome)) throw new Error('The engine gave an outcome of the wrong shape.');
        if (!declared(engine, outcome)) throw new Error('The engine gave an outcome it did not declare.');
        // A ready PDF whose walk was kept: before the file's first drawing in this worker, PDF.js's own count and its first
        // and last pages are compared with it (sameTree). The reading's qpdf has been let go (it lived inside the engine's
        // reading); only the ids are kept, and the outcome is posted at once, never waiting for PDF.js.
        if (outcome.kind === 'ready' && walked && data.documentKey !== undefined) walkedFor.set(data.documentKey, walked);
        // A form's fields go in messages of at most `fieldsPerMessage`, then the outcome with an empty list, so the page
        // never takes long to receive one message (Fill a form's task 6.3).
        if (outcome.kind === 'ready' && outcome.fields && outcome.fields.length > 0) {
          const parts = fieldMessages(outcome.fields.length);
          for (let at = 0; at < outcome.fields.length; at += fieldsPerMessage) deps.post({ type: 'form-fields', requestId, fields: outcome.fields.slice(at, at + fieldsPerMessage) });
          deps.post({ type: 'inspected', requestId, outcome: { ...outcome, fields: [] }, parts });
          return;
        }
        deps.post({ type: 'inspected', requestId, outcome });
        return;
      }
      // The zip step comes from the fflate library, loaded with the job's set; a zip run without it is a mistake.
      const zipSync = data.zip ? (loaded.get('fflate') as { zipSync?: ZipSync } | undefined)?.zipSync : undefined;
      if (data.zip && !zipSync) throw new EngineLoadError();
      const files: Uint8Array[] = [];
      for (const file of data.files) files.push(await bytesOf(file));
      // Each picture's bytes, under its option's key, beside the page's options; the passwords last, so no key replaces them.
      const pictureBytes: Record<string, Uint8Array | (Uint8Array | null)[]> = {};
      for (const [key, picture] of Object.entries(data.pictures ?? {})) pictureBytes[key] = await bytesOf(picture);
      // The placed items' pictures (add-placement-pictures, design decision 7): each distinct Blob read once, after the
      // distinct sizes are added up; past the hold limit, or on an allocation failure while reading, the job stops for
      // lack of memory. The list goes under the placement's pictures key, item i's picture at i.
      if (data.itemPictures) {
        const distinct = new Set<Blob>();
        for (const entry of data.itemPictures.files) if (entry !== null) distinct.add(entry);
        let held = 0;
        for (const blob of distinct) held += blob.size;
        if (held > itemPicturesHoldLimit) throw new OutOfMemory();
        const read = new Map<Blob, Uint8Array>();
        try {
          for (const blob of distinct) read.set(blob, await bytesOf(blob));
        } catch (error) {
          if (error instanceof RangeError || outOfMemory(error)) throw new OutOfMemory();
          throw error;
        }
        pictureBytes[data.itemPictures.key] = data.itemPictures.files.map((entry) => (entry === null ? null : read.get(entry)!));
      }
      // The certificate's bytes and its password go to the engine together, under the option's key.
      const { certificate } = data;
      const signing = certificate ? { [certificate.key]: { bytes: await bytesOf(certificate.file), password: certificate.password } } : {};
      let outputs: Uint8Array[];
      // The kept note is remembered for this job's `done`, never posted as progress (bound-stream-unpacking).
      let kept = false;
      try {
        outputs = await engine.run(
          files,
          { ...data.options, ...pictureBytes, ...signing, passwords: data.passwords },
          (signal) => {
            if (signal.stage === 'kept') kept = true;
            else deps.post({ type: 'progress', requestId, progress: signal });
          },
          tools,
        );
      } catch (error) {
        throw refused() ? new EngineLoadError() : error;
      }
      checked(outputs);
      // The worker's copies of the inputs are dropped here; only the results go back, moved, not copied.
      files.length = 0;
      const zip = data.zip;
      // A tool whose outputs are pictures of either kind names each by its first bytes; one that is neither a JPG nor
      // a PNG fails the job as the engine's, before anything is zipped or posted (add-extract-images, decision 11).
      const pictures = zip?.extension === 'picture';
      if (pictures && outputs.some((output) => pictureExtension(output) === undefined)) throw new Error('An output is neither a JPG nor a PNG.');
      if (outputs.length > 1 && zip && zipSync) {
        const total = outputs.length;
        // The engine has finished; say the files are being put together, so the line does not sit on the last file.
        deps.post({ type: 'progress', requestId, progress: { stage: 'writing', percent: 100 } });
        const entries: Record<string, Uint8Array> = {};
        outputs.forEach((output, index) => {
          const extension = zip.extension === 'picture' ? pictureExtension(output)! : (zip.extension ?? 'pdf');
          entries[partName(zip.stem, zip.partSuffix, index + 1, total, extension)] = output;
        });
        // zipSync writes no ZIP64 and does not check: past its limits it would write a broken zip.
        const fit = fitsInOneZip(Object.keys(entries), outputs.map((output) => output.byteLength));
        if (!fit.fits) throw new TooBigForZip(fit.reason);
        // PDFs, JPGs and PNGs are already compressed, so the files are stored, which is fast and keeps memory low.
        const zipped = zipSync(entries, { level: 0 });
        // The parts and the zip have to exist together while it is made; the parts are let go here.
        outputs.length = 0;
        for (const name of Object.keys(entries)) delete entries[name];
        const moved = ownBuffers([zipped]);
        deps.post({ type: 'done', requestId, outputs: moved.outputs, parts: total, ...(kept ? { kept: true as const } : {}) }, moved.transfer);
        return;
      }
      const moved = ownBuffers(outputs);
      deps.post({ type: 'done', requestId, outputs: moved.outputs, ...(kept ? { kept: true as const } : {}) }, moved.transfer);
    } catch (error) {
      // A reading failure is posted only once the pick set has settled (held to a limit), so the page never ends a
      // worker for it while the set's files are still arriving.
      if (phase === 'read') await settledOrHeld();
      const kind = failureKind(error);
      // Only the page number goes with a page-too-large failure, only the file number with a file-damaged one, and only
      // the limit with an output-too-large one: that field read alone, never the error's message or stack.
      const whole = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
      const page = kind === 'page-too-large' ? (error as { page?: unknown }).page : undefined;
      const file = kind === 'file-damaged' ? (error as { file?: unknown }).file : undefined;
      const limit = kind === 'output-too-large' ? (error as { limit?: unknown }).limit : undefined;
      deps.post(
        whole(page)
          ? { type: 'failed', requestId, kind, page }
          : whole(file)
            ? { type: 'failed', requestId, kind, file }
            : whole(limit)
              ? { type: 'failed', requestId, kind, limit }
              : { type: 'failed', requestId, kind },
      );
    }
  };
}
