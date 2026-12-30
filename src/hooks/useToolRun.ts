import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import type { PageWords, PictureOutcome, Progress } from '../engines/types';
import type { PlacementOption, ToolWidgetWords } from '../tools/registry';
import { chooseFiles, isHeic, looksAccepted, sniffLength } from '../widget/accept';
import { downloadExtension, outputName, outputType, stem } from '../widget/format';
import { initialState, reducer, totals, type State } from '../widget/state';
import { browserPace, carriedFiles, commitInBatches, readHeads, runInSlices } from '../widget/listing';
import { shownItems } from '../widget/items';
import type { Answer } from '../widget/form-answers';
import { answersToSend, prepareFormSteps } from '../widget/form-fields';
import { itemPicturesToSend, jobOptions, picturesToReread, picturesToSend, placedContents, rereadPicture, type NewPasswordField, type NewPasswords } from '../widget/options';
import { pictureRule, placementRule, type Drawing, type Place } from '../widget/option-values';
import type { HeldContent } from '../widget/held-content';
import { maxCertificateFile } from '../widget/item-limits';
import { orderToSend } from '../widget/order';
import { turnRules } from '../widget/turns';
import { toggleRules } from '../widget/toggles';
import { readReport, type ReportView } from '../widget/report';
import { addressesShown, emptyQueue, finished, finishedPreview, forget, next, nextPreview, previewKey, started, startedPreview, stop, want, wantPreview, type PreviewAsk } from '../widget/thumbnails';
import { ToolClient, ToolError, type WorkerLike } from '../workers/client';
import type { PagePoints } from '../workers/messages';
import { settleHoldMs } from '../workers/messages';

// Clients whose workspace has gone while a retired worker was still finishing its set (a pick of the wrong kind past
// the hold): that worker is left to finish, and ended on leaving the page or at the visitor's next pick.
const lingering = new Set<ToolClient>();
function endLingering(): void {
  for (const each of lingering) each.end();
  lingering.clear();
}
// Registered when this file is first loaded, so it runs on leaving even after the workspace has unmounted. It must
// run after ToolWidget's own pagehide listener, which unmounts the workspace and so may add a client to `lingering`:
// listeners run in the order they were added, ToolWidget's at hydration, before this file (loaded at the first pick).
if (typeof window !== 'undefined') window.addEventListener('pagehide', endLingering);
import { forgetItemFiles, JobTurn, runJob } from './run-job';

/** The finished download's address and name, and, for a tool whose result the page shows, what it shows of it (add-text-tools). */
export type ToolRunResult = { url: string; name: string; report?: ReportView };

/**
 * What the page shows of the one file's page preview (add-page-placement): its page; still being drawn, drawn (with its
 * `blob:` address), not drawn (its size known, so items can still be typed), or its size unread; and its size in points.
 */
export type PreviewState = {
  page: number;
  status: 'waiting' | 'drawn' | 'cannot-show' | 'cannot-read';
  url?: string;
  points?: PagePoints;
  /** The page's words, for a tool that shows them (View PDF). */
  words?: PageWords;
};

export type ToolRun = {
  state: State;
  result: ToolRunResult | null;
  /** Thumbnail addresses (`blob:`) by file id, for the files that have one. */
  thumbnails: Readonly<Record<string, string>>;
  /** A listed file has come into view, so its thumbnail may be drawn. */
  showThumbnail(id: string): void;
  /**
   * Adds files. Gives back how many were added, the names of any turned away for being of the wrong
   * type, and, for a tool that takes one file, the names of the others left out. When nothing was listed and
   * every file is of the wrong kind, it first waits for the worker's set (`waiting`), and `ended` says the
   * wait was ended by Remove or by the page being cleared, so nothing is to be said.
   */
  /** `heic` marks, beside `refused` file by file, the files known as HEIC by their first bytes, for a tool with HEIC words. */
  addFiles(files: File[]): Promise<{ added: number; refused: string[]; heic: boolean[]; leftOut: string[]; ended?: 'removed' | 'cleared' }>;
  /**
   * The files of a pick that took none, while the worker's set loads: shown as "Getting ready" with Remove, so a
   * pick of the wrong kind loads the same files as any other. Null when no such wait is under way.
   */
  waiting: readonly { name: string; size: number }[] | null;
  /** Ends a wrong-kind wait, and its worker, as Remove does. */
  removeWaiting(): void;
  submitPassword(id: string, password: string): Promise<void>;
  removeFile(id: string): void;
  moveFile(id: string, to: number): void;
  /** Marks or clears the toggle on a page, such as a cut after it. */
  toggleMark(page: number): void;
  /** Moves a page of the one file to a new place, counted from 0: Reorder pages. */
  movePage(page: number, to: number): void;
  /** Turns a page of the one file a quarter, right (1) or left (-1): Rotate PDF. */
  turnPage(page: number, by: 1 | -1): void;
  /** Turns every page of the one file a quarter. */
  turnAll(by: 1 | -1): void;
  /** Shows the next batch of pages. */
  showMore(): void;
  /** Sets the visitor's answer for field `field` (from 0) of the listed form (add-form-fields). */
  /** `length`: the answer's `longAnswerLength`, when the page counted one, kept beside it so it is not counted again. */
  setAnswer(field: number, value: Answer, length?: number): void;
  /** Shows the next batch of the form's fields. */
  showMoreFields(): void;
  /** Sets what one of the tool's options shows. */
  setOption(key: string, value: string): void;
  /** Sets a drawing's lines, once per finished line or on Clear. */
  setDrawing(key: string, drawing: Drawing): void;
  /**
   * Sets a placement's items, once per finished move, add or remove (add-page-placement), and with kinds their contents
   * under the placement's contents key in the same action, also for each change of an item's words (add-placement-contents).
   */
  setPlacement(key: string, places: readonly Place[], contents?: { key: string; items: readonly HeldContent[] }): void;
  /** The one file's page preview, for a placement: the page last asked for. Null until one is asked for. */
  preview: PreviewState | null;
  /**
   * Asks for a page of the one file at a preview's pixel box. Only the latest is kept; it is drawn before any thumbnail,
   * one drawing at a time. A page whose preview could not be drawn for this file is never asked again.
   */
  askPreview(page: number, box: { width: number; height: number }): void;
  /** The placer's code could not be fetched: the job fails as the engine's code would, whatever the file holds. */
  failLoad(): void;
  /** What each new password's two fields hold, exactly as typed. Held here, never in the state. */
  newPasswords: NewPasswords;
  /** Sets what one of a new password's two fields holds. */
  setNewPassword(key: string, field: NewPasswordField, value: string): void;
  /**
   * Chooses a picture for the picture option `key`, replacing any chosen before. One of the wrong type, by its
   * first bytes, leaves no picture chosen; any other is held in memory beside the files and read in the worker.
   */
  pickPicture(key: string, file: File): Promise<void>;
  /**
   * Chooses a picture for item `index` of the placement `key` (add-placement-pictures), replacing its earlier one. One of
   * the wrong type, by its first bytes, leaves the item with no picture; any other is held as a nameless copy, by a
   * page-local token, and read in the worker under the item's kind.
   */
  pickItemPicture(key: string, index: number, file: File): Promise<void>;
  /** Chooses a certificate file for the certificate option `key`, replacing any chosen before with its password. The worker reads it. */
  pickCertificate(key: string, file: File): Promise<void>;
  /** Tries a password on the chosen certificate. */
  submitCertificatePassword(password: string): Promise<void>;
  /** Forgets the chosen certificate and its password. */
  removeCertificate(): void;
  start(): Promise<void>;
  cancel(): void;
  backToFiles(): void;
  /**
   * Forgets every file, password (an input file's and a new one) and result, and ends every worker. On unmount alone,
   * a retired worker still finishing its set is left to finish, and ended on leaving or at the next pick.
   */
  clear(how?: 'all' | 'unmount'): void;
};

/** The thumbnail box, twice the 52 by 68 CSS slot so the picture is sharp on a phone. */
const thumbnailBox = { width: 104, height: 136 };

type Options = {
  toolId: string;
  accepts: string[];
  words: ToolWidgetWords;
  /** The page's preset, such as PDF to JPG's `{ format: 'jpg' }`: engine options that every job starts from. */
  preset?: Readonly<Record<string, string | number | boolean>>;
  createWorker: () => WorkerLike;
  onProgress?: (progress: Progress) => void;
};

/**
 * Joins the reducer to the tool worker. The files, any passwords (an input file's, and
 * a new password typed for an option) and any pictures chosen for options live here, in
 * memory only. They never go into the reducer, storage or the address, and no address
 * is made for a picture. Only a new password's first field goes to the worker, with the job.
 */
export function useToolRun({ toolId, accepts, words, preset, createWorker, onProgress }: Options): ToolRun {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [result, setResult] = useState<ToolRunResult | null>(null);
  const files = useRef(new Map<string, File>());
  const passwords = useRef(new Map<string, string>());
  // The files whose own password the last job forgot when it gave its file, so "Go back to your file" asks again.
  const forgottenPasswords = useRef(new Set<string>());
  // Each picture option's chosen picture, by key: the one place its bytes are held on the page.
  const pictures = useRef(new Map<string, Blob>());
  // The file each key's read in the worker is for, while one is in flight; and a count of picks per key, so a pick
  // whose first bytes come back after a later pick's is dropped.
  // Each attempt has its own token, so an attempt that ends never clears the mark of a newer read of the same file.
  const picturesInFlight = useRef(new Map<string, { file: Blob }>());
  const pictureTickets = useRef(new Map<string, number>());
  // The chosen certificate: a copy of its file with no name, and its password once typed. The one place they are held on
  // the page. Kept through Cancel, a failure and "Choose another file"; forgotten when a job gives its file, by "Start
  // again", when the last file is removed and on leaving the page. Each pick and each password is a new object, so an
  // answer for an older one is dropped; `certificateInFlight` is the one the worker is reading.
  const certificate = useRef<{ key: string; file: Blob; name: string; password?: string } | null>(null);
  const certificateInFlight = useRef<object | null>(null);
  // Each new password's two fields, by option key: in a state of its own, so the fields redraw as typed, never in
  // the reducer; the ref is kept in step by the one setter, so `start` reads what is typed now. Kept through Cancel,
  // a failure and "Choose another file"; forgotten when a job finishes, by "Start again", when the last file is
  // removed and on leaving the page, each in the handler that causes it.
  const [newPasswords, setNewPasswords] = useState<NewPasswords>({});
  const newPasswordsRef = useRef<NewPasswords>({});
  const setNewPassword = useCallback((key: string, field: NewPasswordField, value: string) => {
    const now = newPasswordsRef.current;
    const entry = Object.hasOwn(now, key) ? now[key] : undefined;
    const next: NewPasswords = { ...now, [key]: { first: entry?.first ?? '', again: entry?.again ?? '', [field]: value } };
    newPasswordsRef.current = next;
    setNewPasswords(next);
  }, []);
  const forgetNewPasswords = useCallback(() => {
    if (Object.keys(newPasswordsRef.current).length === 0) return;
    newPasswordsRef.current = {};
    setNewPasswords({});
  }, []);
  const nextId = useRef(1);
  const client = useRef<ToolClient | null>(null);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  // What to do when the worker finds a page PDF.js drew is not the page the page-tree check walked (fix-page-tree-counts):
  // set below, once the steps it uses are made.
  const treeMismatch = useRef<(id: string) => void>(() => {});
  const getClient = useCallback(() => {
    if (!client.current) {
      client.current = new ToolClient(toolId, createWorker);
      client.current.onTreeMismatch = (id) => treeMismatch.current(id);
    }
    return client.current;
  }, [toolId, createWorker]);

  // The download address is kept in a ref as well as in state, so that it is
  // released even when the widget is unmounting and state updates no longer run.
  const resultUrl = useRef<string | null>(null);
  const releaseResult = useCallback(() => {
    if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
    resultUrl.current = null;
    setResult(null);
  }, []);

  // Thumbnails: their addresses, which item comes next, and the one being drawn.
  const [thumbnails, setThumbnails] = useState<Readonly<Record<string, string>>>({});
  const thumbnailUrls = useRef(new Map<string, string>());
  const queue = useRef(emptyQueue);
  const drawing = useRef<{ id: string; fileId: string; stopped: boolean } | null>(null);
  const pumpRef = useRef<() => void>(() => {});

  const publishThumbnails = useCallback(() => setThumbnails(Object.fromEntries(thumbnailUrls.current)), []);
  // Pictures drawn but not yet given an address (fix-page-tree-counts, departure): a picture's bytes wait here, with no
  // address, until a render with the list shown has been committed; the address is then made and drawn in the same task
  // (`useLayoutEffect` below), so no press of the main button can come between an address being made and its picture
  // being shown. A picture that arrives as the job starts waits, held in memory only, and is given an address only if the
  // list is shown again (Cancel, a failure, "Go back to your file"); "Start again", removing the file and leaving drop it.
  const pendingThumbnails = useRef(new Map<string, { fileId: string; image: Uint8Array }>());
  const [picturesDue, setPicturesDue] = useState(0);

  // The page preview (add-page-placement): one address at a time, revoked when replaced, when its file is forgotten, on
  // "Start again", on leaving the page and on unmount; each page's size once read, by file and page; and the ticket of the
  // latest ask, so an older answer never replaces a newer page and its bytes never become an address.
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const previewUrl = useRef<string | null>(null);
  const previewSizes = useRef(new Map<string, PagePoints>());
  const previewTicket = useRef(0);
  // A preview drawn but not yet given an address, by the same rule as the thumbnails' (`pendingThumbnails`).
  const pendingPreview = useRef<{ fileId: string; page: number; token: number; image: Uint8Array; key: string; words?: PageWords } | null>(null);
  const forgetPreviewUrl = useCallback(() => {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = null;
    pendingPreview.current = null;
  }, []);

  // Forgets the thumbnails of a file: its own item, or every page of it.
  const forgetThumbnails = useCallback(
    (fileId: string) => {
      for (const [id, url] of [...thumbnailUrls.current]) {
        if (id !== fileId && !id.startsWith(`${fileId}:`)) continue;
        URL.revokeObjectURL(url);
        thumbnailUrls.current.delete(id);
      }
      for (const [id, pending] of [...pendingThumbnails.current]) if (pending.fileId === fileId) pendingThumbnails.current.delete(id);
      for (const id of [...queue.current.wanted, ...queue.current.drawn, ...queue.current.failed]) {
        if (id === fileId || id.startsWith(`${fileId}:`)) queue.current = forget(queue.current, id);
      }
      // The file's previews, their sizes and failures, and the address shown.
      queue.current = forget(queue.current, fileId);
      for (const key of [...previewSizes.current.keys()]) if (key.startsWith(`${fileId}:`)) previewSizes.current.delete(key);
      if (queue.current.previewWanted === null && queue.current.previewRunning === null) {
        forgetPreviewUrl();
        setPreview(null);
      }
      publishThumbnails();
    },
    [publishThumbnails, forgetPreviewUrl],
  );

  // The file whose document the worker keeps open for drawing its pages, if any.
  const keptFile = useRef<string | null>(null);

  // Forgets the thumbnail being drawn, which is asked for again later. Says whether there was one.
  const forgetDrawing = useCallback((): boolean => {
    if (!drawing.current) return false;
    drawing.current.stopped = true;
    drawing.current = null;
    queue.current = stop(queue.current);
    return true;
  }, []);

  // The job and reading come first: a thumbnail being drawn is stopped, and is
  // asked for again later. Before the worker's set has settled, no drawing can
  // be under way, so a thumbnail waiting for the set is dropped by message and
  // the worker is kept: ending it then would cut its files short, and the next
  // worker would ask for them again, for some files only. Once the set has
  // settled, or when the drop came too late, the drawing is stopped by ending
  // the worker, as before. The next read is sent only after this, so no read
  // ever waits behind a document being opened, and no read is ever pending when
  // a thumbnail's time limit ends a worker.
  const stopThumbnail = useCallback(async () => {
    if (!forgetDrawing()) return;
    const current = client.current;
    if (!current) return;
    if ((await current.dropThumbnail()) !== 'too-late' || client.current !== current) return;
    // While the drop was answered, the queue may have started another drawing on this worker (a file was removed
    // meanwhile). It is forgotten too, so it is asked for again, before the worker it runs on is ended.
    forgetDrawing();
    current.endCurrent('cancelled');
    pumpRef.current();
  }, [forgetDrawing]);

  /** Draws one preview in the drawing slot, and shows it only if it is still the page asked for last. */
  const drawPreview = useCallback((ask: PreviewAsk, file: File) => {
    queue.current = startedPreview(queue.current, ask);
    const token = { id: 'preview', fileId: ask.fileId, stopped: false };
    drawing.current = token;
    // The placement's one file keeps its document open in the worker between previews.
    keptFile.current = ask.fileId;
    const latest = () => previewTicket.current === ask.token;
    const key = previewKey(ask.fileId, ask.page);
    const worker = getClient();
    void worker
      .preview(file, passwords.current.get(ask.fileId), ask.page, ask.box, ask.fileId, (points) => {
        previewSizes.current.set(key, points);
        if (!token.stopped && latest()) setPreview((now) => (now && now.page === ask.page ? { ...now, points } : now));
      })
      .then((outcome) => {
        if (token.stopped) return;
        if (drawing.current === token) drawing.current = null;
        if (!files.current.has(ask.fileId)) {
          pumpRef.current();
          return;
        }
        if (outcome.kind === 'stopped') {
          // Dropped while its worker's set was still arriving: asked for again later, unless a newer one is waiting.
          queue.current = stop(queue.current);
          pumpRef.current();
          return;
        }
        if (outcome.points) previewSizes.current.set(key, outcome.points);
        const points = previewSizes.current.get(key);
        if (outcome.kind === 'drawn') {
          queue.current = finishedPreview(queue.current, ask, 'drawn');
          // Given an address once a render with the list shown is committed (`pendingPreview`).
          if (latest()) {
            pendingPreview.current = { fileId: ask.fileId, page: ask.page, token: ask.token, image: outcome.image, key, ...(outcome.words ? { words: outcome.words } : {}) };
            setPicturesDue((count) => count + 1);
          }
        } else {
          // Not drawn, or past the time limit: never asked again for this file; items can still be typed when its size is known.
          queue.current = finishedPreview(queue.current, ask, 'failed');
          if (latest()) setPreview({ page: ask.page, status: points ? 'cannot-show' : 'cannot-read', ...(points ? { points } : {}), ...(outcome.kind === 'not-drawn' && outcome.words ? { words: outcome.words } : {}) });
        }
        pumpRef.current();
      });
  }, [getClient]);

  const pump = useCallback(() => {
    // A page preview goes first, in the same one drawing slot (add-page-placement, design decision 5).
    const ask = nextPreview(queue.current, stateRef.current);
    if (ask) {
      const file = files.current.get(ask.fileId);
      if (!file) return;
      drawPreview(ask, file);
      return;
    }
    // Only the pages shown are made, so a file of very many pages costs the page no more than one batch.
    const items = shownItems(stateRef.current, words.items);
    const id = next(queue.current, stateRef.current, items);
    const item = items.find((entry) => entry.id === id);
    const file = item ? files.current.get(item.fileId) : undefined;
    if (id === undefined || !item || !file) return;
    queue.current = started(queue.current, id);
    const token = { id, fileId: item.fileId, stopped: false };
    drawing.current = token;
    // Only a tool that lists one file's pages keeps its document open between pictures;
    // a list of files draws one picture from each, so each document is let go at once.
    const keep = words.items === 'pages';
    keptFile.current = keep ? item.fileId : null;
    const worker = getClient();
    void worker
      .thumbnail(file, passwords.current.get(item.fileId), item.page, thumbnailBox, item.fileId)
      .then((image) => {
        if (!keep && !token.stopped) worker.closeDocument();
        if (token.stopped) return;
        if (drawing.current === token) drawing.current = null;
        // A file removed while its picture was drawn: the picture is thrown away before any address is made.
        if (!files.current.has(item.fileId)) {
          pumpRef.current();
          return;
        }
        // Given an address once a render with the list shown is committed (`pendingThumbnails`).
        if (image) {
          pendingThumbnails.current.set(id, { fileId: item.fileId, image });
          setPicturesDue((count) => count + 1);
        }
        queue.current = finished(queue.current, id, image ? 'drawn' : 'failed');
        pumpRef.current();
      });
  }, [getClient, words.items, drawPreview]);

  useEffect(() => {
    pumpRef.current = pump;
  }, [pump]);

  const askPreview = useCallback(
    (page: number, box: { width: number; height: number }) => {
      const fileId = stateRef.current.files[0]?.id;
      if (fileId === undefined || !Number.isInteger(page) || page < 1) return;
      previewTicket.current += 1;
      const key = previewKey(fileId, page);
      const points = previewSizes.current.get(key);
      // A new page lets go of the old page's picture at once; the same page keeps it until the new one is drawn.
      const samePage = preview?.page === page;
      if (!samePage) forgetPreviewUrl();
      if (queue.current.previewFailed.has(key)) {
        // An older page still waiting is dropped too, so it is never drawn after the page the visitor chose (stage 2, C6).
        queue.current = wantPreview(queue.current, { fileId, page, box, token: previewTicket.current });
        setPreview({ page, status: points ? 'cannot-show' : 'cannot-read', ...(points ? { points } : {}) });
        return;
      }
      setPreview((now) => (now && now.page === page ? now : { page, status: 'waiting', ...(points ? { points } : {}) }));
      queue.current = wantPreview(queue.current, { fileId, page, box, token: previewTicket.current });
      pumpRef.current();
    },
    [preview?.page, forgetPreviewUrl],
  );

  // After a render with the list shown is committed, and before the browser handles anything else, each picture waiting
  // is given its address and drawn: the state set here is rendered at once, in this task (fix-page-tree-counts, departure).
  useLayoutEffect(() => {
    if (!addressesShown(state.step)) return;
    let thumbnailsMade = false;
    for (const [id, { fileId, image }] of pendingThumbnails.current) {
      if (!files.current.has(fileId)) continue;
      thumbnailUrls.current.set(id, URL.createObjectURL(new Blob([image as BlobPart], { type: 'image/png' })));
      thumbnailsMade = true;
    }
    pendingThumbnails.current.clear();
    if (thumbnailsMade) publishThumbnails();
    const waiting = pendingPreview.current;
    if (waiting) {
      // Only the page asked for last, of a file still listed.
      if (previewTicket.current === waiting.token && files.current.has(waiting.fileId)) {
        forgetPreviewUrl();
        const points = previewSizes.current.get(waiting.key);
        previewUrl.current = URL.createObjectURL(new Blob([waiting.image as BlobPart], { type: 'image/png' }));
        setPreview({ page: waiting.page, status: 'drawn', url: previewUrl.current, ...(points ? { points } : {}), ...(waiting.words ? { words: waiting.words } : {}) });
      }
      pendingPreview.current = null;
    }
  }, [state.step, picturesDue, publishThumbnails, forgetPreviewUrl]);

  // Each change of step or of the list may let the next thumbnail be drawn.
  useEffect(() => {
    pump();
  }, [state, pump]);

  const showThumbnail = useCallback(
    (id: string) => {
      queue.current = want(queue.current, id);
      pumpRef.current();
    },
    [],
  );

  // Each file's latest read: a password can be tried again before the last try is answered, and the worker reads
  // both at once, so their answers can come back in either order. Only the latest read's answer is shown.
  const inspectTickets = useRef(new Map<string, number>());
  const inspect = useCallback(
    async (id: string) => {
      const file = files.current.get(id);
      if (!file) return;
      const password = passwords.current.get(id);
      const ticket = (inspectTickets.current.get(id) ?? 0) + 1;
      inspectTickets.current.set(id, ticket);
      const latest = () => files.current.has(id) && inspectTickets.current.get(id) === ticket;
      await stopThumbnail();
      try {
        const outcome = await getClient().inspect(file, password, id);
        const shown = outcome.kind === 'needs-password' && password !== undefined ? { kind: 'wrong-password' as const } : outcome;
        // A form is worked out in slices before it is dispatched, so a long form never blocks the page (Fill a form's task 6.3).
        const form = shown.kind === 'ready' && shown.fields ? await runInSlices(prepareFormSteps(id, shown.fields, shown.formKey), browserPace, latest) : undefined;
        if (latest()) dispatch({ type: 'inspected', id, outcome: shown, ...(form ? { form } : {}) });
      } catch (error) {
        if (error instanceof ToolError && error.kind === 'cancelled') return;
        if (latest()) dispatch({ type: 'failed', failure: error instanceof ToolError && error.kind !== 'cancelled' ? error.kind : 'engine' });
      }
    },
    [getClient, stopThumbnail],
  );

  // A page PDF.js drew differently from the page-tree check's walk: the file is shown as damaged, with the Repair link, as
  // a reading that found it damaged would show it, and its thumbnails are forgotten.
  useEffect(() => {
    treeMismatch.current = (id: string) => {
      if (!files.current.has(id)) return;
      inspectTickets.current.set(id, (inspectTickets.current.get(id) ?? 0) + 1);
      forgetThumbnails(id);
      client.current?.forgetDocument(id);
      dispatch({ type: 'inspected', id, outcome: { kind: 'damaged' } });
    };
  }, [forgetThumbnails]);

  // Which job is the page's and whether it has made its file, changed at once by start, Cancel, Start again and unmount.
  const jobTurn = useRef(new JobTurn());
  // Each pick is an attempt with its own token (design decision 17): Start again and a newer pick end the running one
  // at its next pause, so it lists nothing more; removing a file while it lists removes that file only. `pickFiles`
  // holds the running pick's files and `pickListed` those it has listed, so a newer pick on a several-file tool can
  // carry the rest.
  const pickToken = useRef(0);
  const pickFiles = useRef<File[]>([]);
  const pickListed = useRef(new Set<File>());
  const endPick = useCallback(() => {
    pickToken.current += 1;
    pickFiles.current = [];
    pickListed.current = new Set();
  }, []);

  const removeFile = useCallback(
    (id: string) => {
      // A file removed while its picture is drawn: stop that drawing, so no two are ever drawn at once.
      if (drawing.current?.fileId === id) void stopThumbnail();
      // The worker lets go of the copy it kept open to draw this file's pages.
      if (keptFile.current === id) {
        client.current?.closeDocument();
        keptFile.current = null;
      }
      // A pick still listing goes on listing the rest (design decision 17): only this file is removed.
      files.current.delete(id);
      passwords.current.delete(id);
      inspectTickets.current.delete(id);
      // Removing the last file ends the working area and resets the state, so the pictures and new passwords go with it,
      // and every worker of the page, retired ones included: the visitor's own action.
      if (files.current.size === 0) {
        pictures.current.clear();
        certificate.current = null;
        forgetNewPasswords();
        client.current?.end();
      } else client.current?.forgetDocument(id);
      forgetThumbnails(id);
      dispatch({ type: 'removed', id });
    },
    [forgetNewPasswords, forgetThumbnails, stopThumbnail],
  );

  // A pick that took no file waits for the worker's set (decision 9): its files, and how the wait is ended early.
  const [waiting, setWaiting] = useState<readonly { name: string; size: number }[] | null>(null);
  const endWait = useRef<((how: 'removed' | 'cleared') => void) | null>(null);
  const removeWaiting = useCallback(() => endWait.current?.('removed'), []);

  const addFiles = useCallback(
    async (picked: File[]): Promise<{ added: number; refused: string[]; heic: boolean[]; leftOut: string[]; ended?: 'removed' | 'cleared' }> => {
      // A worker an earlier wrong-kind pick left finishing its set is ended now: this pick is the visitor's action.
      endLingering();
      // Every pick loads the tool's pick set first, before the files are looked at, so a pick that takes no file
      // fetches the same files as any other. A worker already running answers at once.
      const preparing = getClient().prepare(settleHoldMs);
      // A pick still listing ends here; on a several-file tool its files not yet listed come first in this one.
      const carried = carriedFiles(pickFiles.current, pickListed.current, words.multiple);
      pickToken.current += 1;
      const token = pickToken.current;
      const live = () => pickToken.current === token;
      const all = [...carried, ...picked];
      pickFiles.current = all;
      pickListed.current = new Set();
      const dropped = { added: 0, refused: [] as string[], heic: [] as boolean[], leftOut: [] as string[], ended: 'cleared' as const };
      const heads = await readHeads(all, async (file) => new Uint8Array(await file.slice(0, sniffLength).arrayBuffer()), live, browserPace);
      if (!heads) return dropped;
      const looked: File[] = [];
      const refused: string[] = [];
      // Known by its first bytes only where the tool has words for it (WebP and TIFF to PDF); never sent to the worker.
      const heic: boolean[] = [];
      all.forEach((file, index) => {
        const head = heads[index]!;
        if (looksAccepted(head, accepts)) looked.push(file);
        else {
          refused.push(file.name);
          heic.push(words.heicRefusal !== undefined && isHeic(head));
        }
      });
      const listed = stateRef.current.files.map((entry) => entry.id);
      if (looked.length === 0 && listed.length === 0 && refused.length > 0) {
        // Nothing to list: the files' line says "Getting ready" until the set has loaded or failed, or the page has
        // waited the hold; then the picker says why. The worker, never sent a file, is ended if its set has settled,
        // and otherwise retired, so it finishes loading first. Remove ends the wait and the worker at once.
        if (live()) endPick();
        setWaiting(all.map((file) => ({ name: file.name, size: file.size })));
        const ended = await new Promise<'removed' | 'cleared' | undefined>((resolve) => {
          const finish = (how?: 'removed' | 'cleared') => {
            if (endWait.current === finish) endWait.current = null;
            resolve(how);
          };
          endWait.current = finish;
          void preparing.then(() => finish());
        });
        if (ended === 'removed') client.current?.end();
        if (ended !== 'cleared') {
          setWaiting(null);
          client.current?.retire();
        }
        return { added: 0, refused: ended ? [] : refused, heic: ended ? [] : heic, leftOut: [], ...(ended ? { ended } : {}) };
      }
      const { take, leftOut, replace } = chooseFiles(looked, listed, words.multiple);
      // Listed in batches of rows, each its own commit, so a long pick never draws every row in one task.
      const accepted: { id: string; name: string; size: number }[] = [];
      await commitInBatches(
        take,
        (batch) => {
          const entries = batch.map((file) => {
            const id = `f${nextId.current++}`;
            files.current.set(id, file);
            pickListed.current.add(file);
            return { id, name: file.name, size: file.size };
          });
          accepted.push(...entries);
          dispatch({ type: 'added', files: entries });
        },
        live,
        browserPace,
      );
      const whole = live();
      if (whole) endPick();
      // The file it replaces goes after the new one is listed, so the list is never empty in between.
      if (whole) for (const id of replace) removeFile(id);
      if (whole && refused.length > 0) dispatch({ type: 'refused', names: refused, heic });
      // Files listed are read even when the pick was ended part way: they are on the list.
      for (const { id } of accepted) await inspect(id);
      if (!whole) return { ...dropped, added: accepted.length };
      return { added: accepted.length, refused, heic, leftOut: leftOut.map((file) => file.name) };
    },
    [accepts, endPick, getClient, inspect, removeFile, words.multiple, words.heicRefusal],
  );

  const submitPassword = useCallback(
    async (id: string, password: string) => {
      passwords.current.set(id, password);
      dispatch({ type: 'reading-again', id });
      await inspect(id);
    },
    [inspect],
  );

  const moveFile = useCallback((id: string, to: number) => dispatch({ type: 'moved', id, to }), []);

  // Reads a held picture in the worker, and records the answer only if the same file is still held for its key.
  // A read cut short by the worker being ended (a thumbnail's time limit, or `stopThumbnail`) is read again while
  // the picture is still chosen and still being read, at most twice, then called damaged (`rereadPicture`).
  // A slot is a picture option's key, or a placed item's picture's token (add-placement-pictures), read under its kind.
  const readChosenPicture = useCallback(
    // `kindOf`, for an item's picture: its placement's key and its item's kind, given by the pick itself, whose entry the
    // state may not hold yet; for a read again, taken from the state's entry.
    async (key: string, file: Blob, kindOf?: { key: string; kind: string }): Promise<void> => {
      const item = key.startsWith('item-');
      const entryOf = () => {
        const all: Readonly<Record<string, { status: string }>> = item ? stateRef.current.itemPictures : stateRef.current.pictures;
        return Object.hasOwn(all, key) ? all[key] : undefined;
      };
      const known = item && Object.hasOwn(stateRef.current.itemPictures, key) ? stateRef.current.itemPictures[key] : undefined;
      const slot = kindOf ?? (known ? { key: known.key, kind: known.kind } : undefined);
      if (item && !slot) return;
      const answer = (outcome: PictureOutcome) => {
        if (!slot) dispatch({ type: 'picture-read', key, outcome });
        else dispatch({ type: 'item-picture-read', token: key, outcome, minSide: placementRule(toolId, slot.key)?.minSide ?? 1 });
      };
      for (let tries = 0; ; tries += 1) {
        await stopThumbnail();
        const attempt = { file };
        picturesInFlight.current.set(key, attempt);
        try {
          const outcome = await (slot ? getClient().inspectPicture(file, slot.key, slot.kind) : getClient().inspectPicture(file, key));
          if (pictures.current.get(key) === file) answer(outcome);
          return;
        } catch (error) {
          const held = pictures.current.get(key) === file;
          if (error instanceof ToolError && error.kind === 'cancelled') {
            // Only while listing: the job's own end cancels a read too, and a read again then would start a worker.
            const step = rereadPicture(entryOf(), held, tries, stateRef.current.step === 'listing');
            if (step === 'read-again') continue;
            if (step === 'damaged') answer({ kind: 'damaged' });
            return;
          }
          // The engine could not be loaded, or the worker ran out of memory: the tool's failure, as for a file.
          if (held) dispatch({ type: 'failed', failure: error instanceof ToolError && error.kind !== 'cancelled' ? error.kind : 'engine' });
          return;
        } finally {
          if (picturesInFlight.current.get(key) === attempt) picturesInFlight.current.delete(key);
        }
      }
    },
    [getClient, stopThumbnail, toolId],
  );

  // A read still in flight for a key that was just picked again is for a file no longer held. Reading a hostile PNG
  // can take minutes, and the next read would wait behind it, so the worker is ended and the new read starts on a
  // fresh one. It is ended only once its set has settled (held to a limit), so its files are never cut short for a
  // picture's sake; the new read waits for that. The old read's answer is "cancelled" for a file not held, so it is
  // not read again; the new pick counts its own tries from 0. No file is being read then: the field is shown only
  // once every file has been read.
  const endReplacedRead = useCallback(
    async (key: string) => {
      const inFlight = picturesInFlight.current.get(key);
      if (inFlight === undefined || pictures.current.get(key) === inFlight.file) return;
      picturesInFlight.current.delete(key);
      await stopThumbnail();
      await client.current?.endWhenSettled();
    },
    [stopThumbnail],
  );

  const pickPicture = useCallback(
    async (key: string, file: File) => {
      if (stateRef.current.step !== 'listing') return;
      const ticket = (pictureTickets.current.get(key) ?? 0) + 1;
      pictureTickets.current.set(key, ticket);
      const head = new Uint8Array(await file.slice(0, sniffLength).arrayBuffer());
      // "Start again", leaving or a later pick while the first bytes were read: this pick is dropped.
      if (stateRef.current.step !== 'listing' || pictureTickets.current.get(key) !== ticket) return;
      const types = pictureRule(toolId, key)?.types ?? [];
      if (!looksAccepted(head, [...types])) {
        // A wrong pick leaves no picture chosen, even if one was ready before: the field holds the last pick.
        pictures.current.delete(key);
        dispatch({ type: 'picture-chosen', key, name: file.name, size: file.size, status: 'refused' });
        await endReplacedRead(key);
        return;
      }
      pictures.current.set(key, file);
      dispatch({ type: 'picture-chosen', key, name: file.name, size: file.size, status: 'reading' });
      await endReplacedRead(key);
      // "Start again", leaving or a later pick while the old read was ended: this pick is dropped.
      if (stateRef.current.step !== 'listing' || pictureTickets.current.get(key) !== ticket || pictures.current.get(key) !== file) return;
      await readChosenPicture(key, file);
    },
    [endReplacedRead, readChosenPicture, toolId],
  );

  // Placed items' pictures (add-placement-pictures, design decision 2): each pick a fresh token from a counter that only
  // grows, its copy held without the file's name, by token, beside the option pictures.
  const itemTokens = useRef(0);
  // The latest pick for each item, by the content it was made for, so of two quick picks for one item the later wins.
  const itemTickets = useRef(new WeakMap<object, number>());
  const pickItemPicture = useCallback(
    async (key: string, index: number, file: File) => {
      const option = words.options?.find((each): each is PlacementOption => each.kind === 'placement' && each.key === key);
      const contentsKey = option?.contentsKey;
      const picked = option && contentsKey ? placedContents(option, stateRef.current.choices)[index] : undefined;
      const rule = picked ? placementRule(toolId, key)?.kinds?.[picked.kind]?.picture : undefined;
      if (stateRef.current.step !== 'listing' || !contentsKey || !picked || !rule) return;
      itemTokens.current += 1;
      const token = `item-${itemTokens.current}`;
      const ticket = itemTokens.current;
      itemTickets.current.set(picked, ticket);
      const head = new Uint8Array(await file.slice(0, sniffLength).arrayBuffer());
      // A later pick for the same item while the first bytes were read wins; this one is dropped.
      if (itemTickets.current.get(picked) !== ticket) return;
      // The item as it is now, found by its content: it may have moved, or gone, while the first bytes were read.
      const now = stateRef.current.step === 'listing' && option ? placedContents(option, stateRef.current.choices).indexOf(picked) : -1;
      if (now < 0) return;
      const accepted = looksAccepted(head, [...rule.types]);
      dispatch({ type: 'item-picture-chosen', key, contentsKey, index: now, token, kind: picked.kind, name: file.name, size: file.size, status: accepted ? 'reading' : 'refused' });
      // Only once the state holds the token is a copy kept and read, so no copy is ever held for a pick it refused.
      for (let waits = 0; waits < 20 && !Object.hasOwn(stateRef.current.itemPictures, token); waits += 1) await browserPace.pause();
      if (!Object.hasOwn(stateRef.current.itemPictures, token)) {
        // Not seen yet: refused by the reducer, or a slow phone has not shown the state. Should it arrive later, its entry
        // is answered as damaged, so it never stays "Getting ready" holding the button and the drawings; refused, this
        // changes nothing (an answer for an unknown token is ignored).
        dispatch({ type: 'item-picture-read', token, outcome: { kind: 'damaged' }, minSide: 1 });
        return;
      }
      // A copy with no name: no Blob the worker gets carries the file's name.
      const copy = accepted ? file.slice(0, file.size, file.type) : undefined;
      if (copy) pictures.current.set(token, copy);
      // The picture it replaces is forgotten, and a read still running for it ended first, so the new read never waits
      // behind a slow one (as for a picture option).
      const old = picked.picture;
      if (old !== undefined) {
        pictures.current.delete(old);
        await endReplacedRead(old);
      }
      if (copy && pictures.current.get(token) === copy && stateRef.current.step === 'listing') await readChosenPicture(token, copy, { key, kind: picked.kind });
    },
    [endReplacedRead, readChosenPicture, toolId, words.options],
  );
  // A held copy no item names any more is forgotten, and a read still running for it ended once its files have settled.
  useEffect(() => {
    for (const token of forgetItemFiles(pictures.current.keys(), state.itemPictures)) {
      pictures.current.delete(token);
      void endReplacedRead(token);
    }
  }, [state.itemPictures, endReplacedRead]);

  // Reads the held certificate in the worker, and shows the answer only if it is still the one held. A read cut short by
  // the worker being ended is started again while listing, at most twice, as a picture's is (`rereadPicture`).
  const readCertificate = useCallback(async () => {
    const held = certificate.current;
    if (held === null) return;
    const { name, password } = held;
    // While a password is tried its field stays, so what was typed is not lost.
    dispatch({ type: 'certificate-set', entry: password === undefined ? { name, status: 'reading' } : { name, status: 'needs-password', checking: true } });
    // One read at a time: an older one still running (a slow file) is ended, once the worker's own files have arrived.
    if (certificateInFlight.current !== null) {
      certificateInFlight.current = null;
      await client.current?.endWhenSettled();
    }
    for (let tries = 0; certificate.current === held; tries += 1) {
      certificateInFlight.current = held;
      try {
        const outcome = await getClient().inspectCertificate(held.file, password);
        if (certificate.current !== held) return;
        if (outcome.kind === 'ready') {
          const { kind, ...details } = outcome;
          dispatch({ type: 'certificate-set', entry: { name, status: kind, details } });
        } else dispatch({ type: 'certificate-set', entry: { name, status: outcome.kind } });
        return;
      } catch (error) {
        if (certificate.current !== held) return;
        if (error instanceof ToolError && error.kind === 'cancelled') {
          const step = rereadPicture({ status: 'reading' }, true, tries, stateRef.current.step === 'listing');
          if (step === 'read-again') continue;
          if (step === 'damaged') dispatch({ type: 'certificate-set', entry: { name, status: 'damaged' } });
          return;
        }
        dispatch({ type: 'failed', failure: error instanceof ToolError && error.kind !== 'cancelled' ? error.kind : 'engine' });
        return;
      } finally {
        if (certificateInFlight.current === held) certificateInFlight.current = null;
      }
    }
  }, [getClient]);

  const pickCertificate = useCallback(
    async (key: string, file: File) => {
      if (stateRef.current.step !== 'listing') return;
      // No certificate file is this large: it is not read at all.
      if (file.size > maxCertificateFile) {
        certificate.current = null;
        dispatch({ type: 'certificate-set', entry: { name: file.name, status: 'damaged' } });
        return;
      }
      certificate.current = { key, file: file.slice(0, file.size), name: file.name };
      await readCertificate();
    },
    [readCertificate],
  );
  const submitCertificatePassword = useCallback(
    async (password: string) => {
      if (stateRef.current.step !== 'listing' || certificate.current === null) return;
      certificate.current = { ...certificate.current, password };
      await readCertificate();
    },
    [readCertificate],
  );
  const removeCertificate = useCallback(() => {
    certificate.current = null;
    dispatch({ type: 'certificate-set', entry: null });
  }, []);

  // How many pages the one result has: from the toggle kind when it knows (Extract: the pages chosen);
  // else 'sum' adds the inputs up and 'input' is the one input as it was, both the listed total.
  const resultPageCount = useCallback((): number | undefined => {
    const rules = words.itemToggle ? toggleRules[words.itemToggle.kind] : undefined;
    const listed = totals(stateRef.current).pages;
    if (rules?.resultPages) return rules.resultPages(listed, stateRef.current.marks, stateRef.current.choices);
    return words.resultPages === 'none' ? undefined : listed;
  }, [words.itemToggle, words.resultPages]);

  // What the engine is sent besides the files: the toggle kind's option, or, for a tool whose pages
  // move, the order shown (every page in its place when none has moved).
  const jobOption = useCallback((): Record<string, unknown> => {
    // A form tool's answers, the field count and the form key (add-form-fields): a form tool has no item option (the registry test).
    if (words.formFields) return answersToSend(stateRef.current.form, stateRef.current.answers);
    // The toggle kind's option, from marks sorted as numbers: sorted as text, 10 would come before 9.
    if (words.itemToggle) return toggleRules[words.itemToggle.kind].option([...stateRef.current.marks].sort((a, b) => a - b));
    if (words.items === 'pages' && words.itemControls) return { order: orderToSend(stateRef.current.order, totals(stateRef.current).pages) };
    if (words.itemTurns) return turnRules.option(stateRef.current.turns, totals(stateRef.current).pages);
    return {};
  }, [words.formFields, words.itemToggle, words.items, words.itemControls, words.itemTurns]);

  const start = useCallback(async () => {
    const listed = stateRef.current.files;
    const inputs = listed.map((entry) => files.current.get(entry.id)).filter((file): file is File => file !== undefined);
    if (inputs.length !== listed.length || inputs.length === 0) return;
    // Each placed item's picture, by reference; an item holding none ready sends nothing (add-placement-pictures).
    const itemPictures = itemPicturesToSend(words.options, stateRef.current.choices, stateRef.current.itemPictures, pictures.current);
    if (itemPictures === null) return;
    const turn = jobTurn.current.begin();
    // Every job runs in a fresh worker, which loads the tool's whole job set before the engine sees a file: the
    // reading worker, any thumbnail it draws and the document it keeps open are ended here, at the visitor's press.
    forgetDrawing();
    client.current?.end();
    releaseResult();
    dispatch({ type: 'started' });
    // The working step is shown in the press's own task; the job's options, its fresh worker and the message carrying
    // the files are made in the next task, so the press stays short however long the form (Fill a form, stage 2,
    // round 2). Cancel, "Start again" or leaving in between ends the job before any worker starts.
    await browserPace.pause();
    if (!jobTurn.current.isCurrent(turn)) return;
    try {
      keptFile.current = null;
      // A tool that can give several files always says how to name them in a zip, so the worker fetches the
      // zip code on every run, whatever the file gives.
      const extension = words.outputExtension ?? 'pdf';
      const zip = words.outputs === 'several' ? { stem: stem(inputs[0]!.name), partSuffix: words.partSuffix, extension } : undefined;
      // Sending the job and reading its outcome is a plain function (run-job.ts), which forgets the new passwords
      // and the input files' own passwords itself once the job has finished with a file or with no new file.
      const outcome = await runJob({
        client: getClient(),
        inputs,
        passwords: listed.map((entry) => passwords.current.get(entry.id)),
        // The page's preset, what the page's items say, then the options chosen; no preset key is an option key.
        // A new password's first field goes with it, as typed; its second never leaves the page.
        options: jobOptions(preset, jobOption(), words.options, stateRef.current.choices, { newPasswords: newPasswordsRef.current }),
        onProgress: (progress) => {
          dispatch({ type: 'progressed', progress });
          onProgress?.(progress);
        },
        zip,
        // Each shown, ready picture beside the files; a hidden or unready one is not sent.
        pictures: picturesToSend(words.options, stateRef.current.choices, stateRef.current.pictures, pictures.current),
        ...(itemPictures ? { itemPictures } : {}),
        // The main button waits until it is read, so a held one is a ready one. Its file's name stays here.
        ...(certificate.current ? { certificate: { key: certificate.current.key, file: certificate.current.file, password: certificate.current.password } } : {}),
        hasNoSmallerWords: words.noSmaller !== undefined,
        forgetNewPasswords,
        // The listed files keep their status; the worker that held them opened was ended with the job, and no
        // result screen reads this map (no way back to the files from a result, no thumbnails there).
        forgetInputPasswords: () => {
          // Which files had a password, so "Go back to your file" after the result asks for it again (Fill a form, stage 2 UX).
          forgottenPasswords.current = new Set(passwords.current.keys());
          passwords.current.clear();
          if (certificate.current !== null) removeCertificate();
        },
      });
      if (outcome.kind === 'cancelled') return;
      if (outcome.kind === 'failed') {
        // A file the job found damaged: back to the list as it was, with that file marked, so its notice names it.
        if (outcome.failure === 'file-damaged' && outcome.file !== undefined) dispatch({ type: 'job-file-damaged', file: outcome.file });
        else dispatch({ type: 'failed', failure: outcome.failure, page: outcome.page, limit: outcome.limit });
        return;
      }
      if (outcome.kind === 'no-new-file') {
        dispatch({ type: 'finished', result: { none: true, ...(outcome.kept ? { kept: true as const } : {}) } });
        return;
      }
      // The job has made its file: from here Cancel does nothing (design decision 17).
      jobTurn.current.produced(turn);
      const { output, parts, kept } = outcome;
      const inputSize = inputs.reduce((sum, file) => sum + file.size, 0);
      const zipped = parts !== undefined && parts > 1;
      // The download's type follows its extension: a zip, or one output of the tool's own kind, or for a tool whose
      // outputs are pictures of either kind, what the one picture holds (the worker has checked it is one).
      const named = downloadExtension(extension, output, zipped);
      if (named === undefined) throw new ToolError('engine');
      const report = words.showsReport ? readReport(output) : undefined;
      const blob = new Blob([output as BlobPart], { type: outputType(named) });
      const name = outputName(inputs[0]!.name, words.outputSuffix, named);
      const url = URL.createObjectURL(blob);
      // Copying a large file into the download takes its own task; the result is shown in the next (design decision 17).
      await browserPace.pause();
      // Start again or leaving the page in between: no result, and its address let go.
      if (!jobTurn.current.isCurrent(turn)) {
        URL.revokeObjectURL(url);
        return;
      }
      resultUrl.current = url;
      setResult({ url, name, ...(report ? { report } : {}) });
      dispatch({
        type: 'finished',
        result: {
          name,
          size: blob.size,
          pages: zipped ? undefined : resultPageCount(),
          parts: zipped ? parts : undefined,
          was: words.resultWas ? inputSize : undefined,
          extension: named,
          ...(kept ? { kept } : {}),
        },
      });
    } catch (error) {
      if (error instanceof ToolError && error.kind === 'cancelled') return;
      dispatch({ type: 'failed', failure: error instanceof ToolError && error.kind !== 'cancelled' ? error.kind : 'engine' });
    }
  }, [getClient, onProgress, releaseResult, forgetDrawing, forgetNewPasswords, removeCertificate, words.outputSuffix, words.outputs, words.partSuffix, words.outputExtension, words.noSmaller, words.resultWas, words.showsReport, words.options, preset, jobOption, resultPageCount]);

  const toggleMark = useCallback((page: number) => dispatch({ type: 'toggled', page }), []);
  const movePage = useCallback((page: number, to: number) => dispatch({ type: 'page-moved', page, to }), []);
  const turnPage = useCallback((page: number, by: 1 | -1) => dispatch({ type: 'page-turned', page, by }), []);
  const turnAll = useCallback((by: 1 | -1) => dispatch({ type: 'all-turned', by }), []);
  const showMore = useCallback(() => dispatch({ type: 'shown-more' }), []);
  const setAnswer = useCallback((field: number, value: Answer, length?: number) => dispatch({ type: 'answer-set', field, value, ...(length === undefined ? {} : { length }) }), []);
  const showMoreFields = useCallback(() => dispatch({ type: 'fields-shown-more' }), []);
  const setOption = useCallback((key: string, value: string) => dispatch({ type: 'option-set', key, value }), []);
  const setDrawing = useCallback((key: string, drawing: Drawing) => dispatch({ type: 'drawing-set', key, drawing }), []);
  const setPlacement = useCallback(
    (key: string, places: readonly Place[], contents?: { key: string; items: readonly HeldContent[] }) => dispatch(contents ? { type: 'placement-set', key, places, contents } : { type: 'placement-set', key, places }),
    [],
  );
  const failLoad = useCallback(() => dispatch({ type: 'failed', failure: 'engine-load' }), []);

  // Reads again, in turn, each picture still held among `keys`: those a failure or Cancel left being read.
  const rereadPictures = useCallback(
    async (keys: readonly string[]) => {
      for (const key of keys) {
        const file = pictures.current.get(key);
        if (file) await readChosenPicture(key, file);
      }
    },
    [readChosenPicture],
  );

  // Cancel ends the worker, which cancels a hidden picture's read still running; that read's own answer comes
  // before the page is listing again, so it is not read again there (`rereadPicture`). Cancel reads it again
  // here, as "Go back to your file" does, so it never stays "Getting ready" and thumbnails are not held back.
  const cancel = useCallback(() => {
    // Once the job has made its file, Cancel does nothing and the result is shown (design decision 17).
    if (!jobTurn.current.cancel()) return;
    const unreadPictures = picturesToReread(stateRef.current);
    client.current?.end();
    dispatch({ type: 'back-to-files' });
    void rereadPictures(unreadPictures);
  }, [rereadPictures]);

  // Going back after a failure reads again any file or picture the failure left unread,
  // such as when the engine could not be fetched while they were being read.
  const backToFiles = useCallback(() => {
    const unread = stateRef.current.files.filter((file) => file.status === 'reading' || file.checking).map((file) => file.id);
    const unreadPictures = picturesToReread(stateRef.current);
    const unreadCertificate = stateRef.current.certificate?.status === 'reading' || stateRef.current.certificate?.checking === true;
    // Back from a result: a file whose own password was forgotten when the job gave its file asks for it again.
    const again = stateRef.current.step === 'done' ? stateRef.current.files.filter((file) => forgottenPasswords.current.has(file.id)).map((file) => file.id) : [];
    forgottenPasswords.current = new Set();
    dispatch({ type: 'back-to-files' });
    if (again.length > 0) dispatch({ type: 'password-again', ids: again });
    void (async () => {
      for (const id of unread) await inspect(id);
      await rereadPictures(unreadPictures);
      // The state may not be listing again yet, so what a failure left unread is read again whatever the step shows.
      if (unreadCertificate) await readCertificate();
    })();
  }, [inspect, rereadPictures, readCertificate]);

  // Forgets everything and ends every worker: "Start again" and leaving the page. On unmount alone (the picker came
  // back after a wrong-kind pick), a retired worker still finishing its set is left to finish (`lingering`).
  const clear = useCallback((how: 'all' | 'unmount' = 'all') => {
    jobTurn.current.end();
    endPick();
    endWait.current?.('cleared');
    setWaiting(null);
    if (drawing.current) drawing.current.stopped = true;
    drawing.current = null;
    keptFile.current = null;
    // On unmount alone, only a retired worker never sent a file (a wrong-kind pick) is left to finish its set.
    if (how === 'unmount' && client.current?.releaseOnUnmount()) lingering.add(client.current);
    else client.current?.end();
    client.current = null;
    files.current.clear();
    passwords.current.clear();
    forgottenPasswords.current = new Set();
    inspectTickets.current.clear();
    pictures.current.clear();
    picturesInFlight.current.clear();
    certificate.current = null;
    certificateInFlight.current = null;
    forgetNewPasswords();
    for (const url of thumbnailUrls.current.values()) URL.revokeObjectURL(url);
    thumbnailUrls.current.clear();
    pendingThumbnails.current.clear();
    queue.current = emptyQueue;
    publishThumbnails();
    // The page preview's address and sizes go with the thumbnails' (add-page-placement): on "Start again", on leaving
    // the page (pagehide calls clear('all')) and on unmount.
    forgetPreviewUrl();
    previewSizes.current.clear();
    previewTicket.current += 1;
    setPreview(null);
    releaseResult();
    dispatch({ type: 'reset' });
  }, [endPick, forgetNewPasswords, publishThumbnails, releaseResult, forgetPreviewUrl]);

  // Leaving the page, including into the back-forward cache, drops everything.
  useEffect(() => {
    const leave = () => clear('all');
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      clear('unmount');
    };
  }, [clear]);

  return { state, result, thumbnails, showThumbnail, addFiles, waiting, removeWaiting, submitPassword, removeFile, moveFile, toggleMark, movePage, turnPage, turnAll, showMore, setAnswer, showMoreFields, setOption, setDrawing, setPlacement, preview, askPreview, failLoad, newPasswords, setNewPassword, pickPicture, pickItemPicture, pickCertificate, submitCertificatePassword, removeCertificate, start, cancel, backToFiles, clear };
}
