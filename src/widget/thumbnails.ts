// Which thumbnail to draw next. Plain functions over a small state, tested in
// Node. The hook keeps the pictures themselves; this keeps only ids.

import type { State } from './state';

export type ThumbnailQueue = {
  /** Items that have come into view. */
  wanted: ReadonlySet<string>;
  /** The item being drawn now, if any. One at a time. */
  drawing: string | null;
  /** Items with a picture. */
  drawn: ReadonlySet<string>;
  /** Items whose page could not be drawn. Their blank box stays. */
  failed: ReadonlySet<string>;
  /**
   * The page preview asked for last and not yet drawn (add-page-placement, design decision 5): only the latest is
   * kept, so a newer page replaces a waiting one. It is drawn before any thumbnail, in the same one drawing slot.
   */
  previewWanted: PreviewAsk | null;
  /** The preview being drawn now, if any. While it is, `drawing` is `previewDrawing`. */
  previewRunning: PreviewAsk | null;
  /** Pages whose preview could not be drawn (refused, or past the time limit), by `previewKey`: never asked again for that file. */
  previewFailed: ReadonlySet<string>;
  /** The token of the last preview asked for, failed pages included, so a stopped preview asked before it is not put back. */
  previewLatest: number;
};

/** One preview asked for: its file, page and pixel box, and the page's own token, so a stale answer is known. */
export type PreviewAsk = { fileId: string; page: number; box: { width: number; height: number }; token: number };

/** The drawing slot's id while a preview is drawn. Never a file id (those are `f` and digits) or a page item's. */
export const previewDrawing = 'preview';

/** A page's key among the failed previews. */
export const previewKey = (fileId: string, page: number) => `${fileId}:${page}`;

/** Whether two asks are the same one: the same file, page and token. */
const sameAsk = (a: PreviewAsk | null, b: PreviewAsk) => a !== null && a.token === b.token && a.fileId === b.fileId && a.page === b.page;

export const emptyQueue: ThumbnailQueue = { wanted: new Set(), drawing: null, drawn: new Set(), failed: new Set(), previewWanted: null, previewRunning: null, previewFailed: new Set(), previewLatest: 0 };

const withAdded = (set: ReadonlySet<string>, id: string) => new Set([...set, id]);
const without = (set: ReadonlySet<string>, id: string) => new Set([...set].filter((each) => each !== id));

/** An item has come into view. */
export function want(queue: ThumbnailQueue, id: string): ThumbnailQueue {
  return queue.wanted.has(id) ? queue : { ...queue, wanted: withAdded(queue.wanted, id) };
}

/**
 * The next item to draw, in list order, or none. An item is a file or a page
 * of one; it is drawn once its file has been read. Nothing is drawn while
 * another is, while any file or a picture chosen for an option is being read,
 * or outside the list of files, so a thumbnail never stands in the way of
 * reading or of the job, and a thumbnail's time limit never ends a read.
 */
export function next(
  queue: ThumbnailQueue,
  state: Pick<State, 'step' | 'files'> & Partial<Pick<State, 'pictures' | 'itemPictures'>>,
  items: readonly { id: string; fileId: string }[],
): string | undefined {
  if (queue.drawing !== null || !free(state)) return undefined;
  // A preview waiting for its file goes first.
  if (queue.previewWanted !== null && state.files.some((file) => file.id === queue.previewWanted?.fileId && file.status === 'ready')) return undefined;
  const ready = new Set(state.files.filter((file) => file.status === 'ready').map((file) => file.id));
  return items.find(
    (item) => ready.has(item.fileId) && queue.wanted.has(item.id) && !queue.drawn.has(item.id) && !queue.failed.has(item.id),
  )?.id;
}

/**
 * Whether a picture drawn (a thumbnail or a page preview) may be given its address now: only once a render showing the
 * list is committed, so an address is never made for a picture the page holds hidden, such as one that arrives as the
 * job starts (fix-page-tree-counts, departure). While a job runs the list is held as it was, and after it the result
 * stands in its place.
 */
export function addressesShown(step: State['step']): boolean {
  return step === 'listing';
}

export function started(queue: ThumbnailQueue, id: string): ThumbnailQueue {
  return { ...queue, drawing: id };
}

/** Whether nothing stands in the way of a drawing: the list is shown and no file or picture is being read. */
function free(state: Pick<State, 'step' | 'files'> & Partial<Pick<State, 'pictures' | 'itemPictures'>>): boolean {
  if (state.step !== 'listing') return false;
  if (state.files.some((file) => file.status === 'reading' || file.checking)) return false;
  // A placed item's picture being read holds drawings back too (add-placement-pictures).
  return !Object.values(state.pictures ?? {}).some((picture) => picture.status === 'reading') && !Object.values(state.itemPictures ?? {}).some((picture) => picture.status === 'reading');
}

/** A preview is asked for: it replaces any waiting one. A page whose preview failed for its file is never asked again. */
export function wantPreview(queue: ThumbnailQueue, ask: PreviewAsk): ThumbnailQueue {
  if (queue.previewFailed.has(previewKey(ask.fileId, ask.page))) return { ...queue, previewWanted: null, previewLatest: ask.token };
  return { ...queue, previewWanted: ask, previewLatest: ask.token };
}

/**
 * The preview to draw now, or none: the one asked for last, before any thumbnail, only while nothing is being drawn
 * (a running preview's slot stays taken until it answers or its worker ends, even when its answer will be dropped),
 * its file has been read, and no file or picture is being read.
 */
export function nextPreview(queue: ThumbnailQueue, state: Pick<State, 'step' | 'files'> & Partial<Pick<State, 'pictures' | 'itemPictures'>>): PreviewAsk | undefined {
  const ask = queue.previewWanted;
  if (ask === null || queue.drawing !== null || !free(state)) return undefined;
  if (!state.files.some((file) => file.id === ask.fileId && file.status === 'ready')) return undefined;
  return ask;
}

export function startedPreview(queue: ThumbnailQueue, ask: PreviewAsk): ThumbnailQueue {
  return { ...queue, drawing: previewDrawing, previewRunning: ask, previewWanted: sameAsk(queue.previewWanted, ask) ? null : queue.previewWanted };
}

/** A preview's drawing ended, with a picture or not; a failed page is never asked again for its file. */
export function finishedPreview(queue: ThumbnailQueue, ask: PreviewAsk, outcome: 'drawn' | 'failed'): ThumbnailQueue {
  const running = sameAsk(queue.previewRunning, ask);
  const drawing = running && queue.drawing === previewDrawing ? null : queue.drawing;
  const previewFailed = outcome === 'failed' ? withAdded(queue.previewFailed, previewKey(ask.fileId, ask.page)) : queue.previewFailed;
  const previewWanted = queue.previewWanted && previewFailed.has(previewKey(queue.previewWanted.fileId, queue.previewWanted.page)) ? null : queue.previewWanted;
  return { ...queue, drawing, previewRunning: running ? null : queue.previewRunning, previewFailed, previewWanted };
}

/** Drawing ended, with a picture or without one. A drawing stopped on purpose goes through `stop` instead. */
export function finished(queue: ThumbnailQueue, id: string, outcome: 'drawn' | 'failed'): ThumbnailQueue {
  const drawing = queue.drawing === id ? null : queue.drawing;
  if (outcome === 'drawn') return { ...queue, drawing, drawn: withAdded(queue.drawn, id) };
  return { ...queue, drawing, failed: withAdded(queue.failed, id) };
}

/** A file (or an item, by its id) was removed: it is forgotten everywhere, its previews and their failures too. */
export function forget(queue: ThumbnailQueue, id: string): ThumbnailQueue {
  const ofFile = (key: string) => key.startsWith(`${id}:`);
  const previewRunning = queue.previewRunning?.fileId === id ? null : queue.previewRunning;
  return {
    wanted: without(queue.wanted, id),
    drawing: queue.drawing === id || (queue.drawing === previewDrawing && previewRunning === null && queue.previewRunning !== null) ? null : queue.drawing,
    drawn: without(queue.drawn, id),
    failed: without(queue.failed, id),
    previewWanted: queue.previewWanted?.fileId === id ? null : queue.previewWanted,
    previewRunning,
    previewFailed: new Set([...queue.previewFailed].filter((key) => !ofFile(key))),
    previewLatest: queue.previewLatest,
  };
}

/**
 * The job starts, or a file is about to be read: whatever is being drawn is stopped, to be asked for again later. A
 * stopped preview goes back to waiting, unless a newer one was asked for meanwhile, even one for a page that had failed
 * and so waits for nothing (stage 2 round 2).
 */
export function stop(queue: ThumbnailQueue): ThumbnailQueue {
  if (queue.drawing === null) return queue;
  const running = queue.previewRunning !== null && queue.previewRunning.token === queue.previewLatest ? queue.previewRunning : null;
  const previewWanted = queue.previewWanted ?? running;
  return { ...queue, drawing: null, previewRunning: null, previewWanted };
}
