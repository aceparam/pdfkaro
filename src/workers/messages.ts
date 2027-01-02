// The messages between the page and the tool worker. Both sides use these
// types, and the worker checks every message it receives against them.

import { drainSteps } from '../widget/steps';
import type { CertificateOutcome, InspectOutcome, PageWords, PictureOutcome, Progress } from '../engines/types';
import { outputExtensions, type NamedExtension, type OutputExtension } from '../widget/format';
import {
  fieldCharacterRules,
  formKeyPattern,
  isCleanWithin,
  isOneOf,
  isPlainRecord,
  leftReasons,
  maxAllChoices,
  maxAlsoOn,
  maxAnswer,
  maxChoices,
  maxFields,
  maxLabel,
  officeReasons,
  treeReasons,
  turnedAwayReasons,
} from '../widget/form-limits';
import { maxPlacedItems, pictureWorkLimit } from '../widget/item-limits';
import type { FailureKind } from '../widget/state';

export type ToWorker =
  /**
   * `documentKey`: the page's own id for the file (as a thumbnail's), so the worker can remember the page ids the page-tree
   * check walked for it and compare every page PDF.js later draws (fix-page-tree-counts, design decision 5).
   */
  | { type: 'inspect'; requestId: number; toolId: string; file: Blob; password?: string; documentKey?: string }
  /**
   * Reads a picture chosen for the tool's picture option `key`, before the job; or, with `kind`, one chosen for a placed
   * item of that kind in the placement `key` (add-placement-pictures).
   */
  | { type: 'inspect-picture'; requestId: number; toolId: string; key: string; file: Blob; kind?: string }
  /** Reads the certificate file chosen for the tool's certificate option, with its password if one was typed. */
  | { type: 'inspect-certificate'; requestId: number; toolId: string; file: Blob; password?: string }
  | {
      type: 'run';
      requestId: number;
      toolId: string;
      files: Blob[];
      passwords: (string | undefined)[];
      options: Record<string, unknown>;
      /** Each shown, ready picture chosen for an option, by its key, sent beside the files. */
      pictures?: Record<string, Blob>;
      /** For a tool that can give several files: how to name them inside the one zip. */
      zip?: ZipNaming;
      /**
       * The placed items' pictures (add-placement-pictures): the placement's pictures key, and one entry per item in
       * order, the held copy for an item whose kind holds a picture, `null` for any other. A Blob may repeat.
       */
      itemPictures?: ItemPictures;
      /** The certificate chosen for the tool's certificate option, by its key, with its password if it has one. */
      certificate?: CertificateChoice;
    }
  | { type: 'thumbnail'; requestId: number; toolId: string; file: Blob; password?: string; page: number; box: ThumbnailBox; documentKey: string }
  /**
   * A larger picture of one page, for a placement (add-page-placement, design decision 5): drawn as a thumbnail is, from
   * the same kept document, with its box held to `previewLimits`.
   */
  | { type: 'preview'; requestId: number; toolId: string; file: Blob; password?: string; page: number; box: ThumbnailBox; documentKey: string }
  /** Closes the document kept open for thumbnails, such as when its file is removed. */
  | { type: 'close'; requestId: number; toolId: string }
  /**
   * Forgets the page ids the page-tree check walked for the file the page names by its own id (fix-page-tree-counts),
   * when the page lets the file go (removed, replaced, or found damaged while drawing). Carries no file and no password.
   */
  | { type: 'forget'; requestId: number; toolId: string; documentKey: string }
  /**
   * Loads the tool's pick set (its engine, its reading libraries, then its thumbnail code) and nothing else.
   * Sent on every pick, before the page looks at the files, so a pick that takes no file loads the same set.
   * Carries no file and no password.
   */
  | { type: 'prepare'; requestId: number; toolId: string }
  /**
   * Drops the thumbnail with this request id if it is still waiting for the set: it is answered with no picture
   * and never opens its document. Carries no file and no password.
   */
  | { type: 'drop-thumbnail'; requestId: number; toolId: string };

/** A chosen certificate file as a run carries it. */
export type CertificateChoice = { key: string; file: Blob; password?: string };

/**
 * The cleaned base of the input's name, the word for each file inside a zip, and
 * the files' extension: `pdf` when left out, or a picture's (PDF to JPG), or
 * `'picture'`, each named `.jpg` or `.png` by what it holds (Extract images).
 */
export type ZipNaming = { stem: string; partSuffix: string; extension?: NamedExtension };

/** The extensions a file inside a zip may have: the closed list of output extensions, so no name the page sends can carry anything else. */
export const zipExtensions: readonly OutputExtension[] = outputExtensions;

/**
 * The longest the page waits for a reading worker's set to settle, and the longest the worker holds back a reading
 * failure for it: then the page goes on, but no worker is ended for it (add-uniform-requests, decision 7).
 */
export const settleHoldMs = 60_000;

/** The most a thumbnail may measure, in pixels; the page fits inside it. */
export type ThumbnailBox = { width: number; height: number };

/** The smallest and largest side a thumbnail box may have. */
export const boxLimits = { min: 16, max: 400 } as const;

/** The smallest and largest side of a page preview's box, and its most pixels (add-page-placement, design decision 5). */
export const previewLimits = { min: 16, max: 2048, pixels: 4_000_000 } as const;
/** The most characters of one page's words View PDF is given, in UTF-16 units; the page is told when some are left out. */
export const maxPageWords = 100_000;

/** A page's size as shown, in points. */
export type PagePoints = { width: number; height: number };

export type FromWorker =
  /**
   * `parts`: a form's fields came first in this many `form-fields` messages, and the outcome's own `fields` is empty
   * (Fill a form's task 6.3), so no one message takes long for the page to receive.
   */
  | { type: 'inspected'; requestId: number; outcome: InspectOutcome; parts?: number }
  /** Up to `fieldsPerMessage` of a form's fields, in order, before its `inspected` message. */
  | { type: 'form-fields'; requestId: number; fields: unknown[] }
  | { type: 'picture-inspected'; requestId: number; outcome: PictureOutcome }
  | { type: 'certificate-inspected'; requestId: number; outcome: CertificateOutcome }
  | { type: 'progress'; requestId: number; progress: Progress }
  /**
   * `parts` says how many files the one output, a zip, holds. `kept`, only `true`: the engine left some parts of the
   * file as they were (bound-stream-unpacking, design decision 7), one fixed flag, nothing from the file.
   */
  | { type: 'done'; requestId: number; outputs: Uint8Array[]; parts?: number; kept?: true }
  /**
   * `page` only with kind `'page-too-large'`: the page whose drawing is too large, a whole number from 1, and nothing
   * else from the file. `file` only with kind `'file-damaged'`: the damaged file's place in the job, from 1. `limit`
   * only with kind `'output-too-large'`: the size the output stopped at, a whole number of bytes, nothing from the file.
   */
  | { type: 'failed'; requestId: number; kind: FailureKind; page?: number; file?: number; limit?: number }
  /** A thumbnail: PNG bytes, or null when the page could not be drawn. Never a failure of the tool. */
  | { type: 'thumbnail'; requestId: number; image: Uint8Array | null }
  /** A preview's page size as shown, in points, said before it is drawn, so a drawing ended by the time limit keeps it. */
  | { type: 'preview-size'; requestId: number; points: PagePoints }
  /** A preview: PNG bytes or null, and the page's size as shown in points, or null when its size could not be read. */
  /** `words` is the page's text, for a tool whose engine reads it (View PDF). */
  | { type: 'preview'; requestId: number; image: Uint8Array | null; points: PagePoints | null; words?: PageWords }
  /**
   * A page PDF.js was asked to draw (a thumbnail's or a preview's, by `requestId`) is not the page the page-tree check
   * walked for that number (fix-page-tree-counts, design decision 5): the file `documentKey` names (the page's own id
   * for it, nothing of the file) is to be shown as damaged. The drawing's own reply follows, with no picture.
   */
  | { type: 'tree-mismatch'; requestId: number; documentKey: string }
  /**
   * The worker's pick set has settled: its thumbnail code has loaded or failed (or its reading set failed).
   * Posted once per worker, with request id 0. Until then the page ends the worker only for the visitor's own actions.
   */
  | { type: 'prepared'; requestId: number };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
/** The page's own id for a file, `f` and up to nine digits: nothing of the file. */
const isDocumentKey = (value: unknown): value is string => typeof value === 'string' && /^f[0-9]{1,9}$/.test(value);
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).every((key) => keys.includes(key));
const isBlob = (value: unknown): value is Blob => typeof Blob !== 'undefined' && value instanceof Blob;
const isOptionalString = (value: unknown) => value === undefined || typeof value === 'string';
const isSide = (value: unknown) => Number.isInteger(value) && (value as number) >= boxLimits.min && (value as number) <= boxLimits.max;

const idPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// A stem the worker accepts for names inside a zip: no path, no character some
// systems refuse or that changes text direction, no leading dot. The page's
// own cleaning already gives such stems; the worker does not rely on it.
// eslint-disable-next-line no-control-regex -- refusing control characters is the point
const refusedInStem = /[\\/\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069:*?"<>|]/;
const isStem = (value: unknown) =>
  typeof value === 'string' && value.length >= 1 && value.length <= 100 && !refusedInStem.test(value) && !value.startsWith('.');
const isZipNaming = (value: unknown) =>
  isRecord(value) &&
  isStem(value.stem) &&
  typeof value.partSuffix === 'string' &&
  idPattern.test(value.partSuffix) &&
  (value.extension === undefined || value.extension === 'picture' || (zipExtensions as readonly unknown[]).includes(value.extension));

/** A run's item pictures: the placement's pictures key, and each item's held copy or null, in item order. */
export type ItemPictures = { key: string; files: (Blob | null)[] };

/** The most characters of a certificate's name: the engine cuts one at 120 (`nameLength` in src/engines/certificate.ts). */
const maxCertificateName = 120;

/** The most pictures one run may carry. */
export const maxPictures = 4;

/** A picture option's key: a plain word, as the registry test asks of every option key; never `__proto__` or a word with a space. */
const keyPattern = /^[a-z][a-zA-Z0-9]*$/;
const isKey = (value: unknown) => typeof value === 'string' && value.length <= 64 && keyPattern.test(value);

/** A run's pictures: left out, or a plain object of at most `maxPictures` own plain keys, each a Blob. */
function isPictures(value: unknown): boolean {
  if (value === undefined) return true;
  if (!isRecord(value) || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) return false;
  const keys = Object.keys(value);
  return keys.length <= maxPictures && keys.every((key) => isKey(key) && isBlob(value[key]));
}

/**
 * A run's item pictures (add-placement-pictures, design decision 7): left out, or a plain object whose own keys are
 * exactly `key` and `files`; `key` a plain word; `files` a plain array of 1 to `maxPlacedItems` entries with no hole and
 * no extra key, each read by index a Blob or null.
 */
function isItemPictures(value: unknown): boolean {
  if (value === undefined) return true;
  if (!isRecord(value) || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) return false;
  const keys = Object.keys(value);
  if (keys.length !== 2 || !Object.hasOwn(value, 'key') || !Object.hasOwn(value, 'files') || !isKey(value.key)) return false;
  const files = value.files;
  if (!Array.isArray(files) || Object.getPrototypeOf(files) !== Array.prototype) return false;
  const length = files.length;
  if (length < 1 || length > maxPlacedItems || Object.keys(files).length !== length) return false;
  for (let index = 0; index < length; index += 1) {
    if (!Object.hasOwn(files, index)) return false;
    const entry: unknown = files[index];
    if (entry !== null && !isBlob(entry)) return false;
  }
  return true;
}

/** A run's certificate: left out, or exactly a plain key, a Blob and at most a password. */
const isCertificate = (value: unknown) =>
  value === undefined || (isRecord(value) && hasOnly(value, ['key', 'file', 'password']) && isKey(value.key) && isBlob(value.file) && isOptionalString(value.password));

/** True when a message the worker received has the shape of a `ToWorker` message. Anything else is ignored. */
export function isToWorker(value: unknown): value is ToWorker {
  if (!isRecord(value) || typeof value.requestId !== 'number' || typeof value.toolId !== 'string') return false;
  if (!idPattern.test(value.toolId)) return false;
  if (value.type === 'close') return true;
  // Nothing but the type, the request id and the tool: never a file or a password.
  if (value.type === 'prepare' || value.type === 'drop-thumbnail') return hasOnly(value, ['type', 'requestId', 'toolId']);
  if (value.type === 'forget') return hasOnly(value, ['type', 'requestId', 'toolId', 'documentKey']) && isDocumentKey(value.documentKey);
  if (value.type === 'inspect') return isBlob(value.file) && isOptionalString(value.password) && (value.documentKey === undefined || isDocumentKey(value.documentKey));
  if (value.type === 'inspect-picture') return isKey(value.key) && isBlob(value.file) && (value.kind === undefined || isKey(value.kind));
  if (value.type === 'inspect-certificate') return hasOnly(value, ['type', 'requestId', 'toolId', 'file', 'password']) && isBlob(value.file) && isOptionalString(value.password);
  if (value.type === 'run') {
    return (
      Array.isArray(value.files) &&
      value.files.every(isBlob) &&
      Array.isArray(value.passwords) &&
      value.passwords.length === value.files.length &&
      value.passwords.every(isOptionalString) &&
      isRecord(value.options) &&
      isPictures(value.pictures) &&
      isItemPictures(value.itemPictures) &&
      isCertificate(value.certificate) &&
      (value.zip === undefined || isZipNaming(value.zip))
    );
  }
  if (value.type === 'preview') {
    const side = (n: unknown) => Number.isInteger(n) && (n as number) >= previewLimits.min && (n as number) <= previewLimits.max;
    return (
      hasOnly(value, ['type', 'requestId', 'toolId', 'file', 'password', 'page', 'box', 'documentKey']) &&
      isBlob(value.file) &&
      isOptionalString(value.password) &&
      Number.isInteger(value.page) &&
      (value.page as number) >= 1 &&
      isRecord(value.box) &&
      hasOnly(value.box, ['width', 'height']) &&
      side(value.box.width) &&
      side(value.box.height) &&
      (value.box.width as number) * (value.box.height as number) <= previewLimits.pixels &&
      typeof value.documentKey === 'string' &&
      /^f[0-9]{1,9}$/.test(value.documentKey)
    );
  }
  if (value.type === 'thumbnail') {
    return (
      isBlob(value.file) &&
      isOptionalString(value.password) &&
      Number.isInteger(value.page) &&
      (value.page as number) >= 1 &&
      isRecord(value.box) &&
      isSide(value.box.width) &&
      isSide(value.box.height) &&
      typeof value.documentKey === 'string' &&
      /^f[0-9]{1,9}$/.test(value.documentKey)
    );
  }
  return false;
}

const isWhole = (value: unknown, least: number) => Number.isInteger(value) && (value as number) >= least;

/** A file's own decoding cost (WebP and TIFF to PDF): exactly its work bytes and its browser decodes, whole numbers from 0. */
const isCost = (value: unknown) => isRecord(value) && hasOnly(value, ['work', 'decodes']) && Number.isSafeInteger(value.work) && (value.work as number) >= 0 && isWhole(value.decodes, 0);

// ---------------------------------------------------------------------------
// A form's fields (add-form-fields, design decision 3). Checked by the worker before it posts and by the page when it
// receives, in exactly their shape and within the limits of src/widget/form-limits.ts. Every array is walked by index
// with `Object.hasOwn`, so a hole is refused; each optional key is checked on its own, so one present as `undefined`
// is refused; counts and lengths are read before any string is scanned. Characters are checked by one loop that makes
// nothing and counts code points as it goes (`isCleanWithin`), never by the mark cleaning's regular expressions, so a form of emoji costs about
// what a form of letters does.

/** A plain array, of at most `most` items, with no hole. */
function isFullArray(value: unknown, most: number): value is unknown[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length > most) return false;
  for (let index = 0; index < value.length; index += 1) if (!Object.hasOwn(value, index)) return false;
  return true;
}
/** Exactly these own keys: every one of `required`, and others only from `optional`. */
function hasExactly(value: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []): boolean {
  for (const key of required) if (!Object.hasOwn(value, key)) return false;
  const keys = Object.keys(value);
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index]!;
    if (!required.includes(key) && !optional.includes(key)) return false;
  }
  return true;
}
/**
 * One of a form's words: a string of at most `most` code points (not empty unless `empty`), free of every character the
 * shared mark cleaning replaces and of tab, line feed and carriage return. Direction marks and paired surrogates pass.
 */
function isFormWord(value: unknown, most: number, empty = false): boolean {
  return typeof value === 'string' && (empty || value.length > 0) && isCleanWithin(value, most);
}
const isWholeIn = (value: unknown, least: number, most: number) => Number.isInteger(value) && (value as number) >= least && (value as number) <= most;

const baseKeys = ['label', 'page'] as const;
const optionalKeys = ['alsoOn', 'alsoOnMore', 'required'] as const;
const kindKeys: Record<string, readonly string[]> = {
  text: ['kind', ...baseKeys, 'value', 'maxLength', 'characters'],
  check: ['kind', ...baseKeys, 'checked'],
  radio: ['kind', ...baseKeys, 'choices', 'chosen'],
  choice: ['kind', ...baseKeys, 'choices', 'chosen'],
  left: ['kind', ...baseKeys, 'why'],
};

/**
 * The most form fields one message carries: a form's fields go in several messages, each quick to receive. 10, not 50:
 * 50 fields at the page check's limits took 40 to 47 ms to unpack on the page, plus a 17 ms clean-up, at CPU ×4.
 */
export const fieldsPerMessage = 10;

/** How many `form-fields` messages a form of `count` fields takes. */
export const fieldMessages = (count: number) => Math.ceil(count / fieldsPerMessage);

/** A form's ready outcome's own keys, page count, key and a fields array of at most `maxFields` with no hole: what the page checks when the message arrives. */
export function isFormShape(value: Record<string, unknown>): boolean {
  if (!hasExactly(value, ['kind', 'pages', 'fields', 'formKey'])) return false;
  const pages = value.pages;
  const fields = value.fields;
  if (!Number.isInteger(pages) || (pages as number) < 0) return false;
  if (!isFullArray(fields, maxFields) || (fields.length > 0 && (pages as number) < 1)) return false;
  return typeof value.formKey === 'string' && formKeyPattern.test(value.formKey);
}

/**
 * A form's ready outcome checked in full, as steps that yield after each field, so the page can run them in slices
 * (`runInSlices` in src/widget/listing.ts; Fill a form's task 6.3) and the worker in one pass (`isFormReady`). The
 * same answer either way: exactly its keys, its fields in their shapes and page order, within every limit.
 */
export function* formReadySteps(value: Record<string, unknown>): Generator<void, boolean, void> {
  if (!isFormShape(value)) return false;
  const pages = value.pages;
  const fields = value.fields as unknown[];
  let previousPage = 1;
  let allChoices = 0;
  for (let index = 0; index < fields.length; index += 1) {
    const field = fields[index];
    if (!isPlainRecord(field) || typeof field.kind !== 'string' || !Object.hasOwn(kindKeys, field.kind)) return false;
    if (!hasExactly(field, kindKeys[field.kind]!, optionalKeys)) return false;
    // The page, in page order; then the counts, before any string is read.
    const page = field.page;
    if (!isWholeIn(page, previousPage, pages as number)) return false;
    previousPage = page as number;
    if (Object.hasOwn(field, 'required') && field.required !== true) return false;
    if (Object.hasOwn(field, 'alsoOn')) {
      const alsoOn = field.alsoOn;
      if (!isFullArray(alsoOn, maxAlsoOn) || alsoOn.length < 1) return false;
      let after = page as number;
      for (let at = 0; at < alsoOn.length; at += 1) {
        if (!isWholeIn(alsoOn[at], after + 1, pages as number)) return false;
        after = alsoOn[at] as number;
      }
    }
    if (Object.hasOwn(field, 'alsoOnMore')) {
      if (field.alsoOnMore !== true || !Array.isArray(field.alsoOn) || field.alsoOn.length !== maxAlsoOn) return false;
    }
    if (field.kind === 'text') {
      if (!isWholeIn(field.maxLength, 1, maxAnswer)) return false;
      if (!isOneOf(fieldCharacterRules, field.characters)) return false;
    } else if (field.kind === 'check') {
      if (typeof field.checked !== 'boolean') return false;
    } else if (field.kind === 'radio' || field.kind === 'choice') {
      const choices = field.choices;
      if (!isFullArray(choices, maxChoices) || choices.length < 1) return false;
      allChoices += choices.length;
      if (allChoices > maxAllChoices) return false;
      if (field.chosen !== null && !isWholeIn(field.chosen, 0, choices.length - 1)) return false;
    } else if (!isOneOf(leftReasons, field.why)) {
      return false;
    }
    // Then the strings, each length checked before it is scanned.
    if (!isFormWord(field.label, maxLabel)) return false;
    if (field.kind === 'text' && !isFormWord(field.value, field.maxLength as number, true)) return false;
    if (field.kind === 'radio' || field.kind === 'choice') {
      const choices = field.choices as unknown[];
      for (let at = 0; at < choices.length; at += 1) if (!isFormWord(choices[at], maxLabel)) return false;
    }
    yield;
  }
  return true;
}

/** `formReadySteps` in one pass. */
const isFormReady = (value: Record<string, unknown>): boolean => drainSteps(formReadySteps(value));

/** Whether an outcome is a form's ready outcome (it has fields or a form key), whose full check the page runs in slices. */
export const isFormOutcome = (value: unknown): value is Record<string, unknown> =>
  isRecord(value) && value.kind === 'ready' && (Object.hasOwn(value, 'fields') || Object.hasOwn(value, 'formKey'));

/**
 * An outcome of reading a file, of a known kind, in its exact shape, with whole numbers where it carries any. The
 * too-large outcome and the browser reason carry nothing of the file but these numbers, so nothing else is let through.
 * A form's ready outcome is checked in full (`isFormReady`). Checked by the page when it receives, and by the worker
 * before it posts (src/workers/worker-core.ts), so a badly shaped outcome is the engine's failure.
 */
export function isInspectOutcome(value: unknown, form: 'full' | 'shape' = 'full'): value is InspectOutcome {
  if (!isRecord(value)) return false;
  switch (value.kind) {
    case 'ready':
      // The page checks a form's shape here and its fields in slices afterwards (client.ts); the worker checks it all.
      if (Object.hasOwn(value, 'fields') || Object.hasOwn(value, 'formKey')) return form === 'full' ? isFormReady(value) : isFormShape(value);
      // A tool with no reader of its own is ready with 0 pages.
      return (
        hasOnly(value, ['kind', 'pages', 'pixels', 'cost']) &&
        isWhole(value.pages, 0) &&
        (value.pixels === undefined || isWhole(value.pixels, 1)) &&
        (value.cost === undefined || isCost(value.cost))
      );
    case 'needs-password':
    case 'wrong-password':
    case 'damaged':
      return hasOnly(value, ['kind']);
    case 'unsupported':
      // The characters a text file holds that cannot be written: one to five code points, and how many more kinds.
      if (value.reason === 'characters')
        return (
          hasOnly(value, ['kind', 'reason', 'characters', 'more']) &&
          Array.isArray(value.characters) &&
          value.characters.length >= 1 &&
          value.characters.length <= 5 &&
          value.characters.every((point) => isWhole(point, 0) && point <= 0x10ffff) &&
          isWhole(value.more, 0)
        );
      return (
        hasOnly(value, ['kind', 'reason']) &&
        (value.reason === undefined || value.reason === 'browser' || isOneOf(turnedAwayReasons, value.reason) || isOneOf(treeReasons, value.reason) || isOneOf(officeReasons, value.reason))
      );
    case 'too-large':
      if (value.reason === 'page') {
        if (!isWhole(value.width, 1) || !isWhole(value.height, 1)) return false;
        // The page's own memory goes with the memory limit only, as a whole number from 1.
        if (value.limit === 'side') return hasOnly(value, ['kind', 'reason', 'width', 'height', 'limit']);
        return value.limit === 'memory' && hasOnly(value, ['kind', 'reason', 'width', 'height', 'limit', 'bytes']) && isWhole(value.bytes, 1);
      }
      if (value.reason === 'work') return hasOnly(value, ['kind', 'reason']);
      if (value.reason === 'pixels') return hasOnly(value, ['kind', 'reason', 'pixels']) && Number.isSafeInteger(value.pixels) && (value.pixels as number) >= 1;
      return false;
    default:
      return false;
  }
}

/**
 * A picture's outcome, of a known kind, with whole pixels above 0 when ready. An item picture's read (add-placement-pictures)
 * may add `width` and `height` as shown, both or neither, safe whole numbers from 1 whose product is `pixels`, and `work`,
 * a safe whole number from 0 to the per-picture budget; or be `over-budget` with `work` a safe whole number past the per-picture budget.
 */
function isPictureOutcome(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const safe = (n: unknown, least: number) => Number.isSafeInteger(n) && (n as number) >= least;
  if (value.kind === 'ready') {
    if (!isWhole(value.pixels, 1) || !hasOnly(value, ['kind', 'pixels', 'width', 'height', 'work'])) return false;
    if ((value.width === undefined) !== (value.height === undefined)) return false;
    if (value.width !== undefined) {
      if (!safe(value.width, 1) || !safe(value.height, 1)) return false;
      const product = (value.width as number) * (value.height as number);
      if (!Number.isSafeInteger(product) || product !== value.pixels) return false;
    }
    return value.work === undefined || (safe(value.work, 0) && (value.work as number) <= pictureWorkLimit);
  }
  if (value.kind === 'over-budget') return hasOnly(value, ['kind', 'work']) && safe(value.work, 0) && (value.work as number) > pictureWorkLimit;
  return value.kind === 'damaged' || value.kind === 'unsupported';
}

const certificateProblems = ['needs-password', 'wrong-password', 'damaged', 'unsupported', 'no-key', 'not-for-signing'];
/** A certificate's outcome: when ready, exactly two clean names of at most `maxCertificateName` characters, its dates, and where today falls; else its kind alone. */
export function isCertificateOutcome(value: unknown): value is CertificateOutcome {
  if (!isRecord(value)) return false;
  if (value.kind !== 'ready') return hasOnly(value, ['kind']) && certificateProblems.includes(value.kind as string);
  const name = (each: unknown) => typeof each === 'string' && isCleanWithin(each, maxCertificateName);
  const time = (each: unknown) => Number.isSafeInteger(each) && Math.abs(each as number) <= 8.64e15;
  return hasOnly(value, ['kind', 'name', 'issuer', 'from', 'until', 'dates']) && name(value.name) && name(value.issuer) && time(value.from) && time(value.until) && ['current', 'early', 'expired'].includes(value.dates as string);
}

const failureKinds: FailureKind[] = [
  'engine-load',
  'engine',
  'memory',
  'too-many-files',
  'zip-too-large',
  'too-many-pictures',
  'output-limit',
  'unsafe-page',
  'text-refused',
  'drawing-refused',
  'picture-refused',
  'picture-too-large',
  'password-refused',
  'page-too-large',
  'too-damaged',
  'over-budget',
  'file-damaged',
  'output-too-large',
  'answer-refused',
  'placement-refused',
];

/** A page's words as an engine gives them: exactly its three keys, within the limit. */
function isPageWords(value: unknown): value is PageWords {
  return isRecord(value) && hasOnly(value, ['text', 'cut', 'unsure']) && typeof value.text === 'string' && value.text.length <= maxPageWords && typeof value.cut === 'boolean' && typeof value.unsure === 'boolean';
}

/**
 * A page's size in points: exactly a width and a height, each finite, from 1 to 10^8 (the page reading's own bounds).
 * The one rule: the worker checks PDF.js's size with it before it draws a preview, and the page checks the reply with it.
 */
export function isPagePoints(value: unknown): value is PagePoints {
  const side = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 1 && n <= 1e8;
  return isRecord(value) && hasOnly(value, ['width', 'height']) && side(value.width) && side(value.height);
}

/** True when a message the page received has the shape of a `FromWorker` message. */
export function isFromWorker(value: unknown): value is FromWorker {
  if (!isRecord(value) || typeof value.requestId !== 'number') return false;
  switch (value.type) {
    case 'inspected':
      // A form's fields are checked in full by the client, in slices, before the read is answered (Fill a form's task 6.3).
      // With `parts`, they came in that many `form-fields` messages and the outcome's own list is empty.
      if (Object.hasOwn(value, 'parts')) {
        return isWholeIn(value.parts, 1, fieldMessages(maxFields)) && isFormOutcome(value.outcome) && Array.isArray(value.outcome.fields) && value.outcome.fields.length === 0 && isInspectOutcome(value.outcome, 'shape');
      }
      return isInspectOutcome(value.outcome, 'shape');
    case 'form-fields':
      return hasExactly(value, ['type', 'requestId', 'fields']) && isFullArray(value.fields, fieldsPerMessage) && value.fields.length > 0;
    case 'picture-inspected':
      return isPictureOutcome(value.outcome);
    case 'certificate-inspected':
      return isCertificateOutcome(value.outcome);
    case 'progress':
      // The kept note is never progress: the worker turns it into a flag on `done`.
      return isRecord(value.progress) && typeof value.progress.stage === 'string' && value.progress.stage !== 'kept';
    case 'done':
      return (
        Array.isArray(value.outputs) &&
        value.outputs.every((output) => output instanceof Uint8Array) &&
        (value.parts === undefined || (Number.isInteger(value.parts) && (value.parts as number) > 1)) &&
        (value.kept === undefined || value.kept === true)
      );
    case 'failed':
      if (!failureKinds.includes(value.kind as FailureKind) || !hasOnly(value, ['type', 'requestId', 'kind', 'page', 'file', 'limit'])) return false;
      // A page number goes with a page-too-large failure only, and a file number with a file-damaged failure only,
      // each as a whole number from 1.
      if (value.page !== undefined && !(value.kind === 'page-too-large' && Number.isSafeInteger(value.page) && (value.page as number) >= 1)) return false;
      if (value.file !== undefined && !(value.kind === 'file-damaged' && Number.isSafeInteger(value.file) && (value.file as number) >= 1)) return false;
      // A limit goes with an output-too-large failure only, as a whole number of bytes from 1.
      if (value.limit !== undefined && !(value.kind === 'output-too-large' && Number.isSafeInteger(value.limit) && (value.limit as number) >= 1)) return false;
      return true;
    case 'thumbnail':
      return value.image === null || value.image instanceof Uint8Array;
    case 'preview-size':
      return hasOnly(value, ['type', 'requestId', 'points']) && isPagePoints(value.points);
    case 'preview':
      return hasOnly(value, ['type', 'requestId', 'image', 'points', 'words']) && (value.words === undefined || isPageWords(value.words)) && (value.image === null || value.image instanceof Uint8Array) && (value.points === null || isPagePoints(value.points));
    case 'prepared':
      return hasOnly(value, ['type', 'requestId']);
    case 'tree-mismatch':
      return hasOnly(value, ['type', 'requestId', 'documentKey']) && isDocumentKey(value.documentKey);
    default:
      return false;
  }
}
