import { describe, expect, it } from 'vitest';
import type { FileEntry, State } from '../../src/widget/state';
import { gridItems } from '../../src/widget/items';
import { addressesShown, emptyQueue, finished, forget, next, started, stop, want, type ThumbnailQueue } from '../../src/widget/thumbnails';

const file = (id: string, status: FileEntry['status'] = 'ready', checking = false): FileEntry => ({ id, name: `${id}.pdf`, size: 1, status, checking });
const listing = (...files: FileEntry[]): Pick<State, 'step' | 'files'> => ({ step: 'listing', files });

const nextOf = (queue: ThumbnailQueue, state: Pick<State, 'step' | 'files'>, items: 'files' | 'pages' = 'files') =>
  next(queue, state, gridItems({ ...state, order: null }, items));
const withPages = (entry: FileEntry, pages: number): FileEntry => ({ ...entry, pages });

describe('the thumbnail queue', () => {
  it('draws only items that came into view, in list order', () => {
    let queue = want(want(emptyQueue, 'c'), 'b');
    expect(nextOf(queue, listing(file('a'), file('b'), file('c')))).toBe('b');
    queue = finished(started(queue, 'b'), 'b', 'drawn');
    expect(nextOf(queue, listing(file('a'), file('b'), file('c')))).toBe('c');
    queue = finished(started(queue, 'c'), 'c', 'drawn');
    expect(nextOf(queue, listing(file('a'), file('b'), file('c')))).toBeUndefined();
  });

  it('draws one at a time', () => {
    const queue = started(want(want(emptyQueue, 'a'), 'b'), 'a');
    expect(nextOf(queue, listing(file('a'), file('b')))).toBeUndefined();
  });

  it('draws only files that have been read, and nothing while any file is being read', () => {
    const queue = want(want(want(emptyQueue, 'a'), 'b'), 'c');
    expect(nextOf(queue, listing(file('a', 'needs-password'), file('b', 'damaged'), file('c', 'ready')))).toBe('c');
    expect(nextOf(queue, listing(file('a', 'reading'), file('c')))).toBeUndefined();
    expect(nextOf(queue, listing(file('a', 'needs-password', true), file('c')))).toBeUndefined();
  });

  it('draws nothing while a picture chosen for an option is being read, so a time limit never ends its read', () => {
    const queue = want(emptyQueue, 'a');
    const state = listing(file('a'));
    const items = gridItems({ ...state, order: null }, 'files');
    const picture = (status: 'reading' | 'ready' | 'damaged') => ({ picture: { name: 'signature.png', size: 1, status } });
    expect(next(queue, { ...state, pictures: picture('reading') }, items)).toBeUndefined();
    expect(next(queue, { ...state, pictures: picture('ready') }, items)).toBe('a');
    expect(next(queue, { ...state, pictures: picture('damaged') }, items)).toBe('a');
    expect(next(queue, { ...state, pictures: {} }, items)).toBe('a');
  });

  it("draws no thumbnail or preview while a placed item's picture is being read (add-placement-pictures)", async () => {
    const { nextPreview, wantPreview } = await import('../../src/widget/thumbnails');
    const queue = want(emptyQueue, 'a');
    const state = listing(file('a'));
    const items = gridItems({ ...state, order: null }, 'files');
    const entry = (status: 'reading' | 'ready' | 'over-budget' | 'damaged') => ({ 'item-1': { key: 'places', contentsKey: 'items', kind: 'photo', name: 'wide.jpg', size: 1, status } });
    expect(next(queue, { ...state, itemPictures: entry('reading') }, items)).toBeUndefined();
    for (const status of ['ready', 'over-budget', 'damaged'] as const) expect(next(queue, { ...state, itemPictures: entry(status) }, items)).toBe('a');
    const asked = wantPreview(emptyQueue, { fileId: 'a', page: 1, box: { width: 100, height: 100 }, token: 1 });
    expect(nextPreview(asked, { ...state, itemPictures: entry('reading') })).toBeUndefined();
    expect(nextPreview(asked, { ...state, itemPictures: entry('over-budget') })).toBeDefined();
  });

  it('draws nothing outside the list of files', () => {
    const queue = want(emptyQueue, 'a');
    for (const step of ['empty', 'working', 'done', 'failed'] as const) {
      expect(nextOf(queue, { step, files: [file('a')] })).toBeUndefined();
    }
  });

  it('keeps a failed page blank, but asks again for one stopped on purpose', () => {
    let queue = finished(started(want(emptyQueue, 'a'), 'a'), 'a', 'failed');
    expect(nextOf(queue, listing(file('a')))).toBeUndefined();
    queue = stop(started(want(emptyQueue, 'a'), 'a'));
    expect(nextOf(queue, listing(file('a')))).toBe('a');
  });

  it('forgets a removed file everywhere, even while it is drawn', () => {
    const queue = forget(started(want(want(emptyQueue, 'a'), 'b'), 'a'), 'a');
    expect(queue.drawing).toBeNull();
    expect(queue.wanted.has('a')).toBe(false);
    expect(nextOf(queue, listing(file('b')))).toBe('b');
  });

  it('leaves what another item is doing alone when one ends', () => {
    const queue = finished(started(emptyQueue, 'b'), 'a', 'drawn');
    expect(queue.drawing).toBe('b');
  });

  it('walks the pages of one file, in order, once it has been read', () => {
    const queue = want(want(emptyQueue, 'f1:3'), 'f1:2');
    expect(nextOf(queue, listing(withPages(file('f1', 'reading'), 3)), 'pages')).toBeUndefined();
    expect(nextOf(queue, listing(withPages(file('f1'), 3)), 'pages')).toBe('f1:2');
    const later = finished(started(queue, 'f1:2'), 'f1:2', 'drawn');
    expect(nextOf(later, listing(withPages(file('f1'), 3)), 'pages')).toBe('f1:3');
  });

  it('draws no page of a file that needs a password, is damaged or is being tried', () => {
    const queue = want(emptyQueue, 'f1:1');
    for (const entry of [file('f1', 'needs-password'), file('f1', 'wrong-password'), file('f1', 'damaged'), file('f1', 'ready', true)]) {
      expect(nextOf(queue, listing(withPages(entry, 2)), 'pages'), JSON.stringify(entry)).toBeUndefined();
    }
  });

  it('draws nothing for an item whose file has been removed', () => {
    const queue = want(emptyQueue, 'f1:1');
    expect(next(queue, listing(), [{ id: 'f1:1', fileId: 'f1' }])).toBeUndefined();
    expect(next(queue, listing(file('f2')), [{ id: 'f1:1', fileId: 'f1' }])).toBeUndefined();
  });
});

describe('the preview slot (add-page-placement)', async () => {
  const { wantPreview, nextPreview, startedPreview, finishedPreview, previewKey } = await import('../../src/widget/thumbnails');
  const ask = (page: number, n = 1) => ({ fileId: 'a', page, box: { width: 984, height: 1392 }, token: n });

  it('is drawn before any waiting thumbnail, one drawing at a time', () => {
    let queue = wantPreview(want(emptyQueue, 'a'), ask(1));
    expect(nextPreview(queue, listing(file('a')))).toEqual(ask(1));
    // While the preview is drawn, no thumbnail and no second preview.
    queue = startedPreview(queue, ask(1));
    expect(nextOf(queue, listing(file('a')))).toBeUndefined();
    expect(nextPreview(queue, listing(file('a')))).toBeUndefined();
    queue = finishedPreview(queue, ask(1), 'drawn');
    expect(nextPreview(queue, listing(file('a')))).toBeUndefined();
    expect(nextOf(queue, listing(file('a')))).toBe('a');
  });

  it('keeps only the latest page asked, and never doubles a running one', () => {
    let queue = wantPreview(emptyQueue, ask(1, 1));
    queue = startedPreview(queue, ask(1, 1));
    // Five quick presses of Next: each replaces the waiting one.
    for (let page = 2; page <= 6; page += 1) queue = wantPreview(queue, ask(page, page));
    expect(nextPreview(queue, listing(file('a')))).toBeUndefined();
    // The running one answers (its answer will be dropped by the page): only page 6 is drawn next.
    queue = finishedPreview(queue, ask(1, 1), 'drawn');
    expect(nextPreview(queue, listing(file('a')))).toEqual(ask(6, 6));
  });

  it('marks a page that could not be drawn as failed for its file, and never asks again for it', () => {
    let queue = startedPreview(wantPreview(emptyQueue, ask(3)), ask(3));
    queue = finishedPreview(queue, ask(3), 'failed');
    expect(queue.previewFailed.has(previewKey('a', 3))).toBe(true);
    // A resize asks again at a new size: refused for a failed page.
    queue = wantPreview(queue, { ...ask(3, 2), box: { width: 500, height: 700 } });
    expect(nextPreview(queue, listing(file('a')))).toBeUndefined();
    queue = wantPreview(queue, ask(4, 3));
    expect(nextPreview(queue, listing(file('a')))).toEqual(ask(4, 3));
  });

  it('does not put back a running preview that a later ask for a failed page let go (stage 2 round 2)', () => {
    // Page 3 failed earlier; page 2 is being drawn; the visitor then goes to page 3, which is never asked again.
    let queue = finishedPreview(startedPreview(wantPreview(emptyQueue, ask(3, 1)), ask(3, 1)), ask(3, 1), 'failed');
    queue = startedPreview(wantPreview(queue, ask(2, 2)), ask(2, 2));
    queue = wantPreview(queue, ask(3, 3));
    // A job start or a read stops the drawing: page 2 is no longer wanted, so it is not drawn again.
    queue = stop(queue);
    expect(queue.previewWanted).toBeNull();
    expect(nextPreview(queue, listing(file('a')))).toBeUndefined();
  });

  it('asks again for one stopped on purpose, and forgets everything of a removed file', () => {
    let queue = startedPreview(wantPreview(emptyQueue, ask(2)), ask(2));
    queue = stop(queue);
    expect(nextPreview(queue, listing(file('a')))).toEqual(ask(2));
    queue = finishedPreview(startedPreview(queue, ask(2)), ask(2), 'failed');
    queue = forget(queue, 'a');
    expect(queue.previewFailed.size).toBe(0);
    expect(queue.previewWanted).toBeNull();
  });

  it('draws nothing while a file is read or outside the list', () => {
    const queue = wantPreview(emptyQueue, ask(1));
    expect(nextPreview(queue, listing(file('a', 'reading')))).toBeUndefined();
    expect(nextPreview(queue, { step: 'working', files: [file('a')] })).toBeUndefined();
    expect(nextPreview(queue, listing(file('b')))).toBeUndefined();
  });
});

describe('when a picture drawn may be given an address (fix-page-tree-counts, departure)', () => {
  it('only while the list is shown: never while a job holds the list hidden, nor on the result, a failure or an empty page', () => {
    expect(addressesShown('listing')).toBe(true);
    for (const step of ['empty', 'working', 'done', 'failed'] as const) expect(addressesShown(step), step).toBe(false);
  });
});
