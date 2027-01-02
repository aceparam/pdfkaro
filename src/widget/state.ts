// The steps a tool goes through, as one reducer. It holds only what the screen
// shows: names, sizes, counts and statuses. It never holds a file's bytes or a
// password; those stay in memory inside useToolRun.

import type { CertificateOutcome, FileCost, InspectOutcome, PictureOutcome, Progress, OfficeReason, TurnedAwayReason } from '../engines/types';
import { overSharedBudget } from './budget';
import type { Answer } from './form-answers';
import { prepareForm, type AnswerLengths, type Answers, type PreparedForm } from './form-fields';
import { fieldBatch, isOneOf, officeReasons, treeReasons, turnedAwayReasons } from './form-limits';
import { number, progressFraction, type OutputExtension } from './format';
import type { HeldContent } from './held-content';
import { pictureJobWorkLimit } from './item-limits';
import type { Drawing, Place, PlacedContent } from './option-values';
import { pictureBox } from './picture-box';
import { toggledMarks } from './toggles';
import { turnedAll, turnedPage, type Turns } from './turns';

export type FileStatus = 'reading' | 'ready' | 'needs-password' | 'wrong-password' | 'damaged' | 'unsupported' | 'too-large';

/** Why a file is too large to convert, as its reading found it from headers (WebP and TIFF to PDF). */
export type TooLarge =
  | { reason: 'page'; width: number; height: number; limit: 'side' }
  | { reason: 'page'; width: number; height: number; limit: 'memory'; bytes: number }
  | { reason: 'work' }
  | { reason: 'pixels'; pixels: number };

export type FileEntry = {
  id: string;
  name: string;
  size: number;
  status: FileStatus;
  pages?: number;
  /** For a picture so large that the page warns about it: how many pixels it has. */
  pixels?: number;
  /** A typed password is being tried. The file keeps its status meanwhile, so it stays the problem on screen. */
  checking?: boolean;
  /** Its password is asked for again after a result, its form and answers kept until it is read (Fill a form, stage 2 UX). */
  askedAgain?: true;
  /** For a file too large to convert: why, as its reading found it (status `too-large`). */
  tooLarge?: TooLarge;
  /** For an unreadable file: this browser cannot decode it, though it is not damaged (status `unsupported`). */
  browser?: true;
  /** A ready file's own decoding cost, added up over the listed files against the shared budget (src/widget/budget.ts). */
  cost?: FileCost;
  /**
   * A ready file over the shared budget only because files before it take part of it: worked out again from the
   * costs on every add, remove and move, never read again. It holds the main button and is shown as a problem.
   */
  shared?: true;
  /** For an `unsupported` file a form tool turned away: why (add-form-fields), so the notice gives that reason's advice. */
  turnedAway?: TurnedAwayReason;
  /** For an `unsupported` PDF too large inside to check its page tree (fix-page-tree-counts): the shared words, no Repair link. */
  tooManyParts?: true;
  /** For an `unsupported` Office file or web page: why (add-office-to-pdf). */
  office?: OfficeReason;
  /** For an `unsupported` text file: the first characters the tool cannot write, and how many more kinds (add-text-tools). */
  characters?: { points: number[]; more: number };
};

export type Step = 'empty' | 'listing' | 'working' | 'done' | 'failed';

export type FailureKind =
  | 'engine-load'
  | 'engine'
  | 'memory'
  | 'too-many-files'
  | 'zip-too-large'
  | 'too-many-pictures'
  | 'output-limit'
  | 'unsafe-page'
  | 'text-refused'
  | 'drawing-refused'
  | 'picture-refused'
  | 'picture-too-large'
  | 'password-refused'
  /** A page's drawing instructions decode past the content reader's cap (content.ts's `PageTooLarge`, Grayscale PDF). */
  | 'page-too-large'
  /** The file is too damaged to repair: the repaired file would still fail qpdf's check (Repair PDF's `RepairFailed`). */
  | 'too-damaged'
  /** A job's files together pass a picture tool's work budget (the shared `OverBudget` in png-image.ts, Image to PDF and WebP and TIFF to PDF). */
  | 'over-budget'
  /** Damage inside a file's data found only while converting (the shared `FileDamaged` in png-image.ts, Image to PDF and WebP and TIFF to PDF); the page marks that file damaged when it knows which. */
  | 'file-damaged'
  /**
   * The job's output would pass what the tool makes at once, or its work count would (zip-limits.ts's `OutputTooLarge`,
   * PDF to text); the size limit comes with it as `failedLimit`, the work stop has none.
   */
  | 'output-too-large'
  /** A form engine refused the answers it was sent, before writing anything (form-answers.ts's `AnswerRefused`); the answers are kept. */
  | 'answer-refused'
  /** An engine refused the placement it was sent (option-values.ts's `PlacementRefused`); the items are kept (add-page-placement). */
  | 'placement-refused';

/**
 * What a picture option's chosen picture is: being read, ready, damaged, saved in a way the tool cannot read, over the
 * tool's work budget (fix-sign-picture-budget; the work is not kept), or turned away by the page for its type.
 */
export type PictureStatus = 'reading' | 'ready' | 'damaged' | 'unsupported' | 'over-budget' | 'refused';

/** A picture chosen for an option: what the screen shows, never its bytes. `pixels` once it is ready. */
export type PictureEntry = { name: string; size: number; pixels?: number; status: PictureStatus };

/** What reading a certificate file gave: who it signs as, and its dates (add-certificate-signing). */
export type CertificateDetails = Omit<Extract<CertificateOutcome, { kind: 'ready' }>, 'kind'>;

/**
 * The certificate file chosen for a tool's certificate option: its name and what the screen shows of it, never its bytes
 * or its password, which useToolRun holds beside the files. `checking`: a password was typed and is being tried.
 */
export type CertificateEntry = { name: string; status: 'reading' | CertificateOutcome['kind']; checking?: boolean; details?: CertificateDetails };

/**
 * A picture chosen for a placed item (add-placement-pictures, design decision 2), by its page-local token: its
 * placement's key and contents key, its item's kind, what the screen shows, and once read its unpacking work, size as
 * shown and the placement's smallest side (kept when it is refused for the job's budget, so it can become ready later);
 * `shaped` once its box took the picture's shape. Never its bytes.
 */
export type ItemPictureEntry = {
  key: string;
  contentsKey: string;
  kind: string;
  name: string;
  size: number;
  status: PictureStatus | 'over-budget' | 'over-job-budget';
  pixels?: number;
  work?: number;
  shown?: { width: number; height: number };
  minSide?: number;
  shaped?: true;
};

/**
 * The finished result: a job's file, its name, size and pages; `parts` when it is a zip holding that many files; `was`,
 * the input's size, for a tool that shows it beside the new size; and `extension`, the download's own kind (one of
 * `outputExtensions`, or `zip`), set from the extension the download was named with, never read from the name. The
 * result's next steps follow it (add-next-steps, `nextStepsFor` in next-steps.ts). `{ none: true }` is a job that ended
 * with no new file, because the file could not be improved (a tool with `noSmaller` words): it has no name, size or link.
 */
export type ResultInfo = { name: string; size: number; pages?: number; parts?: number; was?: number; extension: OutputExtension | 'zip'; kept?: true } | NoNewFile;
/** `kept` on either: the engine left some parts of the file as they were, shown as the tool's `keptNote` (bound-stream-unpacking). */
export type NoNewFile = { none: true; kept?: true };

/** Whether a finished job gave no new file. */
export const isNoNewFile = (result: ResultInfo | null): result is NoNewFile => result !== null && 'none' in result;

/**
 * What a finished job shows, from whether the engine gave a file. Whether a
 * file is smaller is the engine's to say (Compress PDF gives none unless the
 * file is at least 1% smaller), so any file it gives is shown. With no file, a
 * tool with words for "no smaller" (`noSmaller`) shows them; for any other
 * tool, no file is the engine's failure.
 */
export function finishedAs(gaveFile: boolean, hasNoSmallerWords: boolean): 'file' | 'no-new-file' | 'engine-failure' {
  if (gaveFile) return 'file';
  return hasNoSmallerWords ? 'no-new-file' : 'engine-failure';
}

export type State = {
  step: Step;
  files: FileEntry[];
  /** Names of the files last turned away for being of the wrong type. */
  refused: string[];
  /** Those of `refused` known as HEIC by their first bytes, for a tool with HEIC words; otherwise empty. */
  /** Beside `refused`, file by file: whether that file is a HEIC (for a tool with HEIC words). */
  refusedHeic: boolean[];
  progress: Progress | null;
  /** How full the progress bar is, 0 to 1. It never goes back during a job. */
  fraction: number;
  result: ResultInfo | null;
  failure: FailureKind | null;
  /**
   * The page a `page-too-large` failure names, a whole number from 1, sent by the tool worker with that kind only
   * (Grayscale PDF); null with any other failure, and cleared wherever `failure` is.
   */
  failedPage: number | null;
  /**
   * The limit an `output-too-large` failure names, in bytes, a whole number from 1, sent by the tool worker with that kind
   * only (PDF to text); null with any other failure or the work stop, and cleared wherever `failure` is.
   */
  failedLimit: number | null;
  /** Pages the visitor marked, in order, for a tool with per-page toggles: Split PDF's cuts. */
  marks: number[];
  /** How many pages of a page list are shown; more are shown in batches. */
  shown: number;
  /**
   * The pages of the one file in the order shown, for a tool whose pages move:
   * Reorder pages. `null` is the original order, for every tool, so a file that
   * is never moved holds no list.
   */
  order: number[] | null;
  /** The turns of the one file's pages, for a tool whose pages turn: Rotate PDF. `null` is nothing turned. */
  turns: Turns | null;
  /**
   * What each of the tool's options shows, by key (`options` in its registry words): a choice's value,
   * a text's raw value exactly as typed, so its field shows what the visitor typed (it is cleaned
   * only when it is checked and sent), or a drawing's finished lines, as numbers in the pad's units
   * (set once per finished line, never while a line is drawn). `{}` is every option at its start, a
   * text and a drawing empty, so a tool with no options holds nothing. No cap on a text's length: a long paste is held, refused and never sent. Kept through Cancel, a failure and
   * a file replaced through "Choose another file" while listing (the new file is listed before the
   * old one is removed). Not kept when the last file is removed, which ends the working area,
   * including a damaged or password file replaced from its notice; "Start again" clears it too.
   * Never written to storage or the address. A placement's items (add-page-placement) are kept through Cancel, a failure
   * and "Go back to your file", but not through "Choose another file", a new reading of the file, removing it, "Start
   * again" or leaving the page: they name that file's pages.
   */
  choices: Readonly<Record<string, string | Drawing | readonly Place[] | readonly PlacedContent[] | readonly HeldContent[]>>;
  /**
   * Each picture option's chosen picture, by key: its name, size, pixels and status, never its bytes,
   * which useToolRun holds beside the files. Kept and cleared as `choices` are. Never written to storage or the address.
   */
  pictures: Readonly<Record<string, PictureEntry>>;
  /** The certificate option's chosen file (Sign with a certificate). Kept and cleared as `pictures` is, and cleared when a job gives a file. */
  certificate: CertificateEntry | null;
  /**
   * Each placed item's picture, by its token (add-placement-pictures): kept and cleared exactly with the items whose
   * contents name the tokens, never its bytes. Never written to storage or the address.
   */
  itemPictures: Readonly<Record<string, ItemPictureEntry>>;
  /**
   * The listed file's form (add-form-fields), worked out once by `prepareForm` when a ready reading with fields arrives;
   * null for every other tool and before the reading. Replaced by a new reading of the file, and cleared by any other
   * outcome for it, by removing or replacing it, and by "Start again" and leaving the page. Never written to storage or the address.
   */
  form: PreparedForm | null;
  /**
   * The visitor's answers, by field number (from 0) as an own key, only for fields touched: a text as typed, a tick, a
   * choice number, or null for a drop-down back on "No choice". Kept through a job, Cancel, a failure, "Go back to your
   * file" and after the result; cleared with `form`. Never written to storage, the address or a `value` attribute.
   */
  answers: Answers;
  /**
   * The code points of each held text answer too long to be anything but refused (`longAnswerLength`), counted once when
   * it was typed, so it is not counted again for each check. Kept and cleared with `answers`, never apart from them.
   */
  answerLengths: AnswerLengths;
  /** How many of the form's fields are shown; more are shown in batches of `fieldBatch`. */
  fieldsShown: number;
};

/** How many pages a page list shows at first, and adds each time. */
export const pageBatch = 500;

export type Action =
  | { type: 'added'; files: { id: string; name: string; size: number }[] }
  | { type: 'refused'; names: string[]; heic?: boolean[] }
  /** `form`: the reading's form, worked out by the page in slices before the reading is dispatched (Fill a form's task 6.3). */
  | { type: 'inspected'; id: string; outcome: InspectOutcome; form?: PreparedForm }
  /**
   * Back from a result to listed files whose own passwords were forgotten when the job gave its file: each asks for its
   * password again, and its form and answers are kept (Fill a form, stage 2 UX).
   */
  | { type: 'password-again'; ids: string[] }
  | { type: 'reading-again'; id: string }
  | { type: 'moved'; id: string; to: number }
  | { type: 'removed'; id: string }
  | { type: 'started' }
  | { type: 'progressed'; progress: Progress }
  | { type: 'finished'; result: ResultInfo }
  | { type: 'failed'; failure: FailureKind; page?: number; limit?: number }
  /** The job found file number `file` (from 1, in list order) damaged: the list comes back as it was, with that file damaged. */
  | { type: 'job-file-damaged'; file: number }
  | { type: 'back-to-files' }
  | { type: 'toggled'; page: number }
  | { type: 'shown-more' }
  | { type: 'page-moved'; page: number; to: number }
  | { type: 'page-turned'; page: number; by: 1 | -1 }
  | { type: 'all-turned'; by: 1 | -1 }
  | { type: 'option-set'; key: string; value: string }
  | { type: 'drawing-set'; key: string; drawing: Drawing }
  /**
   * A placement's items, set once per finished move, add or remove (add-page-placement); with kinds, their contents
   * under the placement's contents key in the same action, so the two lists are never seen out of step, and again for
   * each change of an item's words (add-placement-contents).
   */
  | { type: 'placement-set'; key: string; places: readonly Place[]; contents?: { key: string; items: readonly HeldContent[] } }
  /**
   * A picture was picked for item `index` of a placement (add-placement-pictures): its token is written into the item's
   * content and its entry made, `reading` while the worker reads it or `refused` when the page turned it away for its type.
   */
  | { type: 'item-picture-chosen'; key: string; contentsKey: string; index: number; token: string; kind: string; name: string; size: number; status: 'reading' | 'refused' }
  /** An item picture's read answered; `minSide` is its placement's smallest side, in points. */
  | { type: 'item-picture-read'; token: string; outcome: PictureOutcome; minSide: number }
  /** A picture was picked for an option: `reading` while the worker reads it, or `refused` when the page turned it away for its type. */
  | { type: 'picture-chosen'; key: string; name: string; size: number; status: 'reading' | 'refused' }
  | { type: 'picture-read'; key: string; outcome: PictureOutcome }
  /** The chosen certificate's entry as useToolRun now has it, while listing; null forgets it, at any step. */
  | { type: 'certificate-set'; entry: CertificateEntry | null }
  /** The visitor changed field `field` of the listed form (from 0). */
  /** `length`: the answer's `longAnswerLength`, counted once by the page, when it has one. */
  | { type: 'answer-set'; field: number; value: Answer; length?: number }
  /** "Show the next … fields". */
  | { type: 'fields-shown-more' }
  | { type: 'reset' };

export const initialState: State = {
  step: 'empty',
  files: [],
  refused: [],
  refusedHeic: [],
  progress: null,
  fraction: 0,
  result: null,
  failure: null,
  failedPage: null,
  failedLimit: null,
  marks: [],
  shown: pageBatch,
  order: null,
  turns: null,
  choices: {},
  pictures: {},
  certificate: null,
  itemPictures: {},
  form: null,
  answers: {},
  answerLengths: {},
  fieldsShown: fieldBatch,
};

/** The turned-away reasons, as own keys, so an outcome's reason is checked without trusting it. */
const turnedAwayOf = (outcome: InspectOutcome): TurnedAwayReason | undefined =>
  outcome.kind === 'unsupported' && isOneOf(turnedAwayReasons, outcome.reason) ? outcome.reason : undefined;

const statusFor: Record<InspectOutcome['kind'], FileStatus> = {
  ready: 'ready',
  'needs-password': 'needs-password',
  'wrong-password': 'wrong-password',
  damaged: 'damaged',
  unsupported: 'unsupported',
  'too-large': 'too-large',
};

/** A file entry without the given keys. */
function without(file: FileEntry, keys: readonly (keyof FileEntry)[]): FileEntry {
  const copy = { ...file };
  for (const key of keys) delete copy[key];
  return copy;
}

/** The files with each ready file's shared-budget mark worked out again from their costs, in list order. */
function withBudget(files: FileEntry[]): FileEntry[] {
  if (!files.some((file) => file.cost)) return files;
  const over = overSharedBudget(files);
  return files.map((file) => {
    const marked = over.has(file.id);
    if (marked === (file.shared === true)) return file;
    if (marked) return { ...file, shared: true as const };
    return without(file, ['shared']);
  });
}

function step(state: State, action: Action): State {
  switch (action.type) {
    case 'added': {
      if (action.files.length === 0) return state;
      const added = action.files.map((file): FileEntry => ({ ...file, status: 'reading' }));
      // A new file starts its page marks, order and turns afresh, but keeps what the options show and the pictures chosen,
      // all but a placement's items, which name the pages of the file it replaces.
      return { ...initialState, step: 'listing', files: [...state.files, ...added], refused: [], refusedHeic: [], choices: withoutPlaces(state.choices), pictures: state.pictures, certificate: state.certificate, itemPictures: state.itemPictures };
    }
    case 'refused':
      return { ...state, refused: action.names, refusedHeic: action.names.map((_, index) => action.heic?.[index] === true) };
    case 'inspected': {
      // A new reading of a file clears a placement's items, which name its pages; the same file read again after a
      // result, its password asked for again, keeps them.
      if (!state.files.some((file) => file.id === action.id && file.askedAgain)) {
        const kept = withoutPlaces(state.choices);
        if (kept !== state.choices) state = { ...state, choices: kept };
      }
      const outcome = action.outcome;
      const turnedAway = turnedAwayOf(outcome);
      const files = state.files.map((file): FileEntry => {
        if (file.id !== action.id) return file;
        return {
          ...without(file, ['tooLarge', 'browser', 'cost', 'shared', 'turnedAway', 'tooManyParts', 'office', 'characters', ...(outcome.kind === 'wrong-password' ? [] : (['askedAgain'] as const))]),
          status: statusFor[outcome.kind],
          checking: false,
          pages: outcome.kind === 'ready' ? outcome.pages : file.pages,
          pixels: outcome.kind === 'ready' ? outcome.pixels : undefined,
          ...(outcome.kind === 'ready' && outcome.cost ? { cost: outcome.cost } : {}),
          ...(outcome.kind === 'too-large' ? { tooLarge: tooLargeOf(outcome) } : {}),
          ...(outcome.kind === 'unsupported' && outcome.reason === 'browser' ? { browser: true as const } : {}),
          ...(turnedAway ? { turnedAway } : {}),
          ...(outcome.kind === 'unsupported' && isOneOf(treeReasons, outcome.reason) ? { tooManyParts: true as const } : {}),
          ...(outcome.kind === 'unsupported' && isOneOf(officeReasons, outcome.reason) ? { office: outcome.reason } : {}),
          ...(outcome.kind === 'unsupported' && outcome.reason === 'characters' ? { characters: { points: outcome.characters, more: outcome.more } } : {}),
        };
      });
      // The same form read again (its password typed again after a result): its answers and the batch shown are kept.
      if (
        outcome.kind === 'ready' &&
        outcome.fields !== undefined &&
        state.form?.fileId === action.id &&
        state.form.formKey === outcome.formKey &&
        state.form.fields.length === outcome.fields.length &&
        state.files.some((file) => file.id === action.id && file.askedAgain)
      ) {
        return { ...state, files: withBudget(files) };
      }
      // A form arrives with a ready reading of a listed file: worked out once, with no answer and the first batch shown.
      // Any other outcome for the file that held the form clears it: a new reading means a new form; but a wrong
      // password typed while it is asked for again after a result keeps it.
      if (outcome.kind === 'ready' && outcome.fields !== undefined && state.files.some((file) => file.id === action.id)) {
        return { ...state, files: withBudget(files), form: action.form?.fileId === action.id && action.form.fields === outcome.fields ? action.form : prepareForm(action.id, outcome.fields, outcome.formKey), answers: {}, answerLengths: {}, fieldsShown: fieldBatch };
      }
      if (state.form?.fileId === action.id && !(outcome.kind === 'wrong-password' && state.files.some((file) => file.id === action.id && file.askedAgain))) {
        return { ...state, files: withBudget(files), form: null, answers: {}, answerLengths: {}, fieldsShown: fieldBatch };
      }
      return { ...state, files: withBudget(files) };
    }
    case 'password-again': {
      const ids = new Set(action.ids);
      return { ...state, files: state.files.map((file) => (ids.has(file.id) && file.status === 'ready' ? { ...file, status: 'needs-password' as const, askedAgain: true as const } : file)) };
    }
    case 'reading-again':
      return {
        ...state,
        files: state.files.map((file) => (file.id === action.id ? { ...file, checking: true } : file)),
      };
    case 'moved': {
      const from = state.files.findIndex((file) => file.id === action.id);
      if (from < 0) return state;
      const to = Math.max(0, Math.min(state.files.length - 1, action.to));
      if (from === to) return state;
      const files = [...state.files];
      const [moving] = files.splice(from, 1);
      files.splice(to, 0, moving!);
      return { ...state, files: withBudget(files) };
    }
    case 'removed': {
      const files = state.files.filter((file) => file.id !== action.id);
      // A removed file gives its share of the budget back: the marks are worked out again, with no new reading.
      if (files.length === 0) return initialState;
      // Removing a file clears a placement's items (a placement tool takes one file, so they were that file's).
      const choices = withoutPlaces(state.choices);
      // Removing the file that held the form clears it and its answers.
      if (state.form?.fileId === action.id) return { ...state, choices, files: withBudget(files), form: null, answers: {}, answerLengths: {}, fieldsShown: fieldBatch };
      return { ...state, choices, files: withBudget(files) };
    }
    case 'started':
      return { ...state, step: 'working', progress: null, fraction: 0, result: null, failure: null, failedPage: null, failedLimit: null, refused: [], refusedHeic: [] };
    case 'progressed':
      if (state.step !== 'working') return state;
      return {
        ...state,
        progress: action.progress,
        fraction: Math.max(state.fraction, progressFraction(action.progress)),
      };
    case 'finished':
      return { ...state, step: 'done', progress: null, fraction: 1, result: action.result };
    case 'failed':
      // The page number is kept only with the one kind that names a page, and only as a whole number from 1.
      return {
        ...state,
        step: 'failed',
        progress: null,
        failure: action.failure,
        failedPage: action.failure === 'page-too-large' && Number.isSafeInteger(action.page) && action.page! >= 1 ? action.page! : null,
        // The same for the limit: only with the kind that names one.
        failedLimit: action.failure === 'output-too-large' && Number.isSafeInteger(action.limit) && action.limit! >= 1 ? action.limit! : null,
      };
    case 'job-file-damaged': {
      if (state.step !== 'working') return state;
      const at = action.file - 1;
      // A number that does not name a listed file: the failure sentence instead.
      if (!Number.isSafeInteger(action.file) || at < 0 || at >= state.files.length) return { ...state, step: 'failed', progress: null, failure: 'file-damaged' };
      const files = state.files.map((file, index): FileEntry => (index === at ? { ...without(file, ['tooLarge', 'browser', 'cost', 'shared', 'turnedAway', 'tooManyParts', 'office', 'characters']), status: 'damaged', checking: false } : file));
      return { ...state, step: 'listing', progress: null, fraction: 0, failure: null, failedPage: null, failedLimit: null, result: null, files: withBudget(files) };
    }
    case 'back-to-files':
      return { ...state, step: state.files.length > 0 ? 'listing' : 'empty', progress: null, fraction: 0, failure: null, failedPage: null, failedLimit: null, result: null };
    case 'toggled': {
      if (state.step !== 'listing' || !Number.isInteger(action.page) || action.page < 1) return state;
      return { ...state, marks: toggledMarks(state.marks, action.page) };
    }
    case 'shown-more':
      return { ...state, shown: state.shown + pageBatch };
    case 'page-moved': {
      const pages = state.files[0]?.pages ?? 0;
      if (state.step !== 'listing' || pages < 1 || !Number.isInteger(action.page) || !Number.isInteger(action.to)) return state;
      const order = state.order ? [...state.order] : Array.from({ length: pages }, (_, index) => index + 1);
      const from = order.indexOf(action.page);
      const to = Math.max(0, Math.min(pages - 1, action.to));
      if (from < 0 || from === to) return state;
      order.splice(from, 1);
      order.splice(to, 0, action.page);
      // A page moved past the pages shown brings the next batch into view, so it stays in sight.
      const shown = to >= state.shown ? state.shown + pageBatch : state.shown;
      return { ...state, order, shown };
    }
    case 'page-turned': {
      const pages = state.files[0]?.pages ?? 0;
      if (state.step !== 'listing' || !Number.isInteger(action.page) || action.page < 1 || action.page > pages || (action.by !== 1 && action.by !== -1)) return state;
      return { ...state, turns: turnedPage(state.turns, action.page, action.by) };
    }
    case 'all-turned': {
      if (state.step !== 'listing' || !(state.files[0]?.pages) || (action.by !== 1 && action.by !== -1)) return state;
      return { ...state, turns: turnedAll(state.turns, action.by) };
    }
    case 'option-set': {
      if (state.step !== 'listing' || typeof action.key !== 'string' || typeof action.value !== 'string') return state;
      if (Object.hasOwn(state.choices, action.key) && state.choices[action.key] === action.value) return state;
      // A computed key is always the object's own, even "__proto__".
      return { ...state, choices: { ...state.choices, [action.key]: action.value } };
    }
    case 'drawing-set': {
      // A light check that it is lines of numbers: the pad keeps to the tool's rule, and the engine checks it fully.
      if (state.step !== 'listing' || typeof action.key !== 'string' || !looksLikeDrawing(action.drawing)) return state;
      return { ...state, choices: { ...state.choices, [action.key]: action.drawing } };
    }
    case 'placement-set': {
      // A light check that it is a list of plain items: the placer keeps to the tool's rule, and the engine checks it fully.
      if (state.step !== 'listing' || typeof action.key !== 'string' || !looksLikePlaces(action.places)) return state;
      const contents = action.contents;
      if (contents === undefined) return { ...state, choices: { ...state.choices, [action.key]: action.places } };
      // The same light check for the contents, and as many as the places, under a key of their own.
      if (typeof contents.key !== 'string' || contents.key === action.key || !looksLikePlaces(contents.items) || contents.items.length !== action.places.length) return state;
      const items = trustedTokens(state.choices[contents.key], contents.items);
      return { ...state, choices: { ...state.choices, [action.key]: action.places, [contents.key]: items }, itemPictures: unshaped(state.itemPictures, action.places, items) };
    }
    case 'item-picture-chosen': {
      const held = heldContents(state.choices[action.contentsKey]);
      const content = held[action.index];
      if (state.step !== 'listing' || !tokenPattern.test(action.token) || Object.hasOwn(state.itemPictures, action.token) || content === undefined || content.kind !== action.kind || content.text !== undefined) return state;
      if (action.status !== 'reading' && action.status !== 'refused') return state;
      const items = held.map((each, at) => (at === action.index ? { ...each, picture: action.token } : each));
      const entry: ItemPictureEntry = { key: action.key, contentsKey: action.contentsKey, kind: action.kind, name: action.name, size: action.size, status: action.status };
      return { ...state, choices: { ...state.choices, [action.contentsKey]: items }, itemPictures: { ...state.itemPictures, [action.token]: entry } };
    }
    case 'item-picture-read': {
      // Only an entry still being read takes an answer, so a late answer never replaces a newer pick's.
      const entry = Object.hasOwn(state.itemPictures, action.token) ? state.itemPictures[action.token] : undefined;
      if (state.step !== 'listing' || entry === undefined || entry.status !== 'reading') return state;
      const outcome = action.outcome;
      const base = { key: entry.key, contentsKey: entry.contentsKey, kind: entry.kind, name: entry.name, size: entry.size };
      const read: ItemPictureEntry =
        outcome.kind === 'ready' && outcome.width !== undefined && outcome.height !== undefined && outcome.work !== undefined
          ? { ...base, status: 'over-job-budget', pixels: outcome.pixels, work: outcome.work, shown: { width: outcome.width, height: outcome.height }, minSide: action.minSide }
          : outcome.kind === 'over-budget'
            ? { ...base, status: 'over-budget', work: outcome.work }
            : // A ready answer without its size and work cannot be shaped or counted: damaged, so nothing uncounted is sent.
              { ...base, status: outcome.kind === 'unsupported' ? 'unsupported' : 'damaged' };
      // Judged against the job's budget, and shaped if it fits, by the recount the reducer runs after every action.
      return { ...state, itemPictures: { ...state.itemPictures, [action.token]: read } };
    }
    case 'picture-chosen': {
      if (state.step !== 'listing' || typeof action.key !== 'string' || (action.status !== 'reading' && action.status !== 'refused')) return state;
      const entry: PictureEntry = { name: action.name, size: action.size, status: action.status };
      return { ...state, pictures: { ...state.pictures, [action.key]: entry } };
    }
    case 'picture-read': {
      // Only an entry still being read takes an answer, so a late answer never replaces a newer pick's.
      if (state.step !== 'listing' || !Object.hasOwn(state.pictures, action.key)) return state;
      const entry = state.pictures[action.key];
      if (entry === undefined || entry.status !== 'reading') return state;
      const read: PictureEntry =
        action.outcome.kind === 'ready'
          ? { ...entry, status: 'ready', pixels: action.outcome.pixels }
          : // A problem is kept as its own status; an over-budget answer keeps no work (fix-sign-picture-budget).
            { name: entry.name, size: entry.size, status: action.outcome.kind };
      return { ...state, pictures: { ...state.pictures, [action.key]: read } };
    }
    case 'certificate-set':
      return action.entry !== null && state.step !== 'listing' ? state : { ...state, certificate: action.entry };
    case 'answer-set': {
      const form = state.form;
      if (state.step !== 'listing' || !form || !Number.isInteger(action.field) || action.field < 0 || action.field >= form.fields.length) return state;
      const field = form.fields[action.field]!;
      const value = action.value;
      const fits =
        field.kind === 'text'
          ? typeof value === 'string'
          : field.kind === 'check'
            ? typeof value === 'boolean'
            : field.kind === 'radio' || field.kind === 'choice'
              ? (value === null && field.chosen === null) || (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < field.choices.length)
              : false;
      if (!fits) return state;
      const key = String(action.field);
      if (Object.hasOwn(state.answers, key) && state.answers[key] === value) return state;
      // A long text's count is kept only with its own text; any other answer drops the field's count.
      const lengths: Record<string, number> = { ...state.answerLengths };
      delete lengths[key];
      const length = action.length;
      const counted = typeof value === 'string' && typeof length === 'number' && Number.isSafeInteger(length) && length > 0 && length <= value.length;
      return { ...state, answers: { ...state.answers, [key]: value }, answerLengths: counted ? { ...lengths, [key]: length } : lengths };
    }
    case 'fields-shown-more':
      if (!state.form) return state;
      return { ...state, fieldsShown: state.fieldsShown + fieldBatch };
    case 'reset':
      return initialState;
  }
}

/**
 * The reducer: each action's step, then the placed items' pictures kept only while an item names their token, and judged
 * against the job's budget (add-placement-pictures, design decisions 2, 3 and 5).
 */
export function reducer(state: State, action: Action): State {
  const next = step(state, action);
  if (next === state || (Object.keys(next.itemPictures).length === 0 && next.itemPictures === state.itemPictures)) return next;
  return budgeted(prunedItemPictures(next));
}

/**
 * The item pictures with `shaped` cleared from any whose box no longer has its picture's shape, within the rounding of
 * whole hundredths (a place set from a drag begun before the reshape, say), so a box is never held to a shape it does not
 * have. The same object when none changes.
 */
function unshaped(pictures: State['itemPictures'], places: readonly Place[], items: readonly HeldContent[]): State['itemPictures'] {
  let out = pictures;
  items.forEach((item, index) => {
    const token = item.picture;
    const entry = token !== undefined && Object.hasOwn(pictures, token) ? pictures[token] : undefined;
    const place = places[index];
    if (!entry?.shaped || !entry.shown || !place) return;
    const { width, height } = entry.shown;
    if (Math.abs(place.width * height - place.height * width) <= width + height) return;
    const rest: ItemPictureEntry = { ...entry };
    delete rest.shaped;
    out = { ...out, [token!]: rest };
  });
  return out;
}

/** An item picture's token: `item-` and a number, never an option key or a file name. */
const tokenPattern = /^item-\d+$/;

/** A placement's contents as the page holds them, or none. */
function heldContents(value: unknown): readonly HeldContent[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'object' && item !== null && !Array.isArray(item)) ? (value as readonly HeldContent[]) : [];
}

/**
 * The contents the placer sent, each token kept only where the content now held already named it, for the same kind,
 * and each at most once, at the first place holding it; any other is dropped (security 20 and C).
 */
function trustedTokens(now: unknown, items: readonly HeldContent[]): readonly HeldContent[] {
  const known = new Map<string, string>();
  for (const each of heldContents(now)) if (typeof each.picture === 'string') known.set(each.picture, each.kind);
  if (known.size === 0 && !items.some((each) => 'picture' in each)) return items;
  const kept = new Set<string>();
  return items.map((each) => {
    if (!('picture' in each)) return each;
    const { picture, ...rest } = each;
    if (typeof picture !== 'string' || known.get(picture) !== each.kind || kept.has(picture)) return rest;
    kept.add(picture);
    return each;
  });
}

/** The item pictures whose token an item of their own placement's contents still names; the same object when all are. */
export function prunedItemPictures(state: State): State {
  const tokens = Object.keys(state.itemPictures);
  // The tokens each contents key names, gathered once: linear in the items and the pictures, never their product.
  const named = new Map<string, Set<string>>();
  const namedBy = (contentsKey: string) => {
    let set = named.get(contentsKey);
    if (!set) {
      set = new Set();
      for (const each of heldContents(state.choices[contentsKey])) if (typeof each.picture === 'string') set.add(each.picture);
      named.set(contentsKey, set);
    }
    return set;
  };
  const kept = tokens.filter((token) => namedBy(state.itemPictures[token]!.contentsKey).has(token));
  if (kept.length === tokens.length) return state;
  return { ...state, itemPictures: Object.fromEntries(kept.map((token) => [token, state.itemPictures[token]!])) };
}

/**
 * The job's budget, worked out again (design decision 3): the ready pictures of each placement keep their place; those
 * read but past the budget (`over-job-budget`, a fresh read among them) are tried in pick order, each ready while the
 * placement's sum stays within `pictureJobWorkLimit`. So a ready picture is never refused, and a refused one becomes ready
 * once the others leave it room. A picture made ready takes its box's shape, unless a side would fall below the smallest.
 */
function budgeted(state: State): State {
  const tokens = Object.keys(state.itemPictures).sort((a, b) => Number(a.slice(5)) - Number(b.slice(5)));
  if (!tokens.some((token) => state.itemPictures[token]!.status === 'over-job-budget')) return state;
  const sums = new Map<string, number>();
  for (const token of tokens) {
    const entry = state.itemPictures[token]!;
    if (entry.status === 'ready') sums.set(entry.key, (sums.get(entry.key) ?? 0) + (entry.work ?? 0));
  }
  let pictures = state.itemPictures;
  let choices = state.choices;
  for (const token of tokens) {
    const entry = pictures[token]!;
    const sum = (sums.get(entry.key) ?? 0) + (entry.work ?? 0);
    if (entry.status !== 'over-job-budget' || sum > pictureJobWorkLimit) continue;
    sums.set(entry.key, sum);
    let made: ItemPictureEntry = { ...entry, status: 'ready' };
    const places = choices[entry.key];
    const index = heldContents(choices[entry.contentsKey]).findIndex((each) => each.picture === token);
    const place = Array.isArray(places) ? (places[index] as Place | undefined) : undefined;
    const shaped = place && entry.shown && entry.minSide !== undefined ? pictureBox(place, entry.shown, entry.minSide) : null;
    if (shaped && Array.isArray(places)) {
      choices = { ...choices, [entry.key]: (places as readonly Place[]).map((each, at) => (at === index ? shaped : each)) };
      made = { ...made, shaped: true };
    }
    pictures = { ...pictures, [token]: made };
  }
  return pictures === state.itemPictures ? state : { ...state, itemPictures: pictures, choices };
}

/** A too-large outcome as the state keeps it: its reason and numbers only. */
function tooLargeOf(outcome: Extract<InspectOutcome, { kind: 'too-large' }>): TooLarge {
  if (outcome.reason === 'page') {
    return outcome.limit === 'memory'
      ? { reason: 'page', width: outcome.width, height: outcome.height, limit: 'memory', bytes: outcome.bytes }
      : { reason: 'page', width: outcome.width, height: outcome.height, limit: 'side' };
  }
  if (outcome.reason === 'pixels') return { reason: 'pixels', pixels: outcome.pixels };
  return { reason: 'work' };
}

/**
 * Whether a value is a list of objects: the shape of a placement's items, and of their contents (add-placement-contents),
 * not yet checked against a rule. An empty list is one.
 */
function looksLikePlaces(value: unknown): value is readonly Place[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'object' && item !== null && !Array.isArray(item));
}

/**
 * The choices without any placement's items or their contents (each a list of objects), the same object when there are
 * none. Cleared by their shape, not by a declared key (add-placement-contents, design Risks): a later option holding a
 * list of objects goes with them, until clearing by declared keys is decided.
 */
function withoutPlaces(choices: State['choices']): State['choices'] {
  const keys = Object.keys(choices).filter((key) => {
    const value = choices[key];
    return Array.isArray(value) && value.length > 0 && looksLikePlaces(value);
  });
  // An empty list could be a placement or an empty drawing; either way nothing is lost by keeping it.
  if (keys.length === 0) return choices;
  const kept: Record<string, string | Drawing | readonly Place[] | readonly PlacedContent[] | readonly HeldContent[]> = { ...choices };
  for (const key of keys) delete kept[key];
  return kept;
}

/** Whether a value is an array of arrays of numbers: the shape of a drawing, not yet checked against a rule. */
function looksLikeDrawing(value: unknown): value is Drawing {
  return Array.isArray(value) && value.every((line) => Array.isArray(line) && line.every((point) => typeof point === 'number'));
}

/** The first file in list order that needs the visitor, or none. Problems are shown one at a time. */
export function currentProblem(state: State): FileEntry | undefined {
  return state.files.find(
    (file) =>
      file.status === 'needs-password' ||
      file.status === 'wrong-password' ||
      file.status === 'damaged' ||
      file.status === 'unsupported' ||
      file.status === 'too-large' ||
      file.shared === true,
  );
}

/** Whether a problem is a file that cannot be used as it is, which is left out or replaced: damaged, unsupported, too large, or over the shared budget. */
export function isUnreadable(file: FileEntry | undefined): boolean {
  return file?.status === 'damaged' || file?.status === 'unsupported' || file?.status === 'too-large' || file?.shared === true;
}

/** The listed files that have been read and are so large the page warns about them, in list order. */
export function hugeFiles(state: Pick<State, 'files'>): (FileEntry & { pixels: number })[] {
  return state.files.filter((file): file is FileEntry & { pixels: number } => file.status === 'ready' && file.pixels !== undefined);
}

/** Whether every listed file has been read and enough are listed to run the tool. */
export function canRun(state: State, minFiles: number, ready = true): boolean {
  return (
    ready &&
    state.step === 'listing' &&
    state.files.length >= minFiles &&
    state.files.every((file) => file.status === 'ready' && file.shared !== true)
  );
}

/** Whether some file is still being read, or a password for it tried. */
export function isReading(state: State): boolean {
  return state.files.some((file) => file.status === 'reading' || file.checking === true);
}

/** Whether every listed file has been read and opened, so their pages can be counted. */
export function allReady(state: State): boolean {
  return state.files.length > 0 && state.files.every((file) => file.status === 'ready');
}

export function totals(state: State): { files: number; pages: number; size: number } {
  return {
    files: state.files.length,
    pages: state.files.reduce((sum, file) => sum + (file.pages ?? 0), 0),
    size: state.files.reduce((sum, file) => sum + file.size, 0),
  };
}

/** Above this many pages, a page tool warns that the job may take a long time (the owner's decision of 13 Nov 2026). */
export const manyPages = 20_000;

/** Whether a tool that lists pages has a file of more than `manyPages` pages. */
export function isManyPages(state: Pick<State, 'files'>): boolean {
  return state.files.some((file) => file.status === 'ready' && (file.pages ?? 0) > manyPages);
}

/** The listed, ready files of more than `manyPages` pages, in list order, for a tool that lists several files. */
export function manyPagesFiles(state: Pick<State, 'files'>): FileEntry[] {
  return state.files.filter((file) => file.status === 'ready' && (file.pages ?? 0) > manyPages);
}

/** The heading of the notice naming such a file: "scan.tif has more than 20,000 pages". One-file tools keep "This file has …". */
export function manyPagesHeading(name: string): string {
  return `${name} has more than ${number(manyPages)} pages`;
}

/** Above this, the page warns that the job may be slow or run out of memory on a phone. */
export const warnAboveBytes = 100 * 1024 * 1024;

export function isLarge(state: State): boolean {
  return totals(state).size > warnAboveBytes;
}
