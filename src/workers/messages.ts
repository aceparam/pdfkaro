// The messages between the page and the tool worker. Both sides use these
// types, and the worker checks every message it receives against them.

import type { InspectOutcome, LeftReason, PictureOutcome, Progress, TurnedAwayReason } from '../engines/types';
import { outputExtensions, type NamedExtension, type OutputExtension } from '../widget/format';
import {
  fieldCharacterRules,
  fieldTextRefused,
  formKeyPattern,
  maxAllChoices,
  maxAlsoOn,
  maxAnswer,
  maxChoices,
  maxFields,
  maxLabel,
  withinCodePoints,
} from '../widget/form-limits';
import { hasToMark, markUnnamed } from '../widget/marks';
import type { FailureKind } from '../widget/state';

export type ToWorker =
  | { type: 'inspect'; requestId: number; toolId: string; file: Blob; password?: string }
  /** Reads a picture chosen for the tool's picture option `key`, before the job. */
  | { type: 'inspect-picture'; requestId: number; toolId: string; key: string; file: Blob }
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
    }
  | { type: 'thumbnail'; requestId: number; toolId: string; file: Blob; password?: string; page: number; box: ThumbnailBox; documentKey: string }
  /** Closes the document kept open for thumbnails, such as when its file is removed. */
  | { type: 'close'; requestId: number; toolId: string }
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

export type FromWorker =
  | { type: 'inspected'; requestId: number; outcome: InspectOutcome }
  | { type: 'picture-inspected'; requestId: number; outcome: PictureOutcome }
  | { type: 'progress'; requestId: number; progress: Progress }
  /** `parts` says how many files the one output, a zip, holds. */
  | { type: 'done'; requestId: number; outputs: Uint8Array[]; parts?: number }
  /**
   * `page` only with kind `'page-too-large'`: the page whose drawing is too large, a whole number from 1, and nothing
   * else from the file. `file` only with kind `'file-damaged'`: the damaged file's place in the job, from 1. `limit`
   * only with kind `'output-too-large'`: the size the output stopped at, a whole number of bytes, nothing from the file.
   */
  | { type: 'failed'; requestId: number; kind: FailureKind; page?: number; file?: number; limit?: number }
  /** A thumbnail: PNG bytes, or null when the page could not be drawn. Never a failure of the tool. */
  | { type: 'thumbnail'; requestId: number; image: Uint8Array | null }
  /**
   * The worker's pick set has settled: its thumbnail code has loaded or failed (or its reading set failed).
   * Posted once per worker, with request id 0. Until then the page ends the worker only for the visitor's own actions.
   */
  | { type: 'prepared'; requestId: number };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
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

/** True when a message the worker received has the shape of a `ToWorker` message. Anything else is ignored. */
export function isToWorker(value: unknown): value is ToWorker {
  if (!isRecord(value) || typeof value.requestId !== 'number' || typeof value.toolId !== 'string') return false;
  if (!idPattern.test(value.toolId)) return false;
  if (value.type === 'close') return true;
  // Nothing but the type, the request id and the tool: never a file or a password.
  if (value.type === 'prepare' || value.type === 'drop-thumbnail') return hasOnly(value, ['type', 'requestId', 'toolId']);
  if (value.type === 'inspect') return isBlob(value.file) && isOptionalString(value.password);
  if (value.type === 'inspect-picture') return isKey(value.key) && isBlob(value.file);
  if (value.type === 'run') {
    return (
      Array.isArray(value.files) &&
      value.files.every(isBlob) &&
      Array.isArray(value.passwords) &&
      value.passwords.length === value.files.length &&
      value.passwords.every(isOptionalString) &&
      isRecord(value.options) &&
      isPictures(value.pictures) &&
      (value.zip === undefined || isZipNaming(value.zip))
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
// is refused; counts and lengths are read before any string is scanned. Only `hasToMark` and `markUnnamed` are used
// from marks.ts, never the global `toMark`, whose `lastIndex` an earlier call could leave set.

/** The reasons a field is left as it is, and a file turned away: own keys only, so `toString` is never one. */
const leftReasons: Record<LeftReason, true> = { signature: true, script: true, 'read-only': true, 'cannot-fill-yet': true, 'cannot-check': true };
const turnedAwayReasons: Record<TurnedAwayReason, true> = { 'xfa-only': true, 'too-many-fields': true, 'too-large-to-check': true };

/** A plain object, as a structured clone gives one. */
const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  isRecord(value) && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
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
  if (typeof value !== 'string' || (!empty && value.length === 0) || !withinCodePoints(value, most)) return false;
  if (hasToMark.test(value) && markUnnamed(value) !== value) return false;
  return !fieldTextRefused.test(value);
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

/** A form's ready outcome: exactly its keys, its fields in their shapes and page order, within every limit. */
function isFormReady(value: Record<string, unknown>): boolean {
  if (!hasExactly(value, ['kind', 'pages', 'fields', 'formKey'])) return false;
  const pages = value.pages;
  const fields = value.fields;
  if (!Number.isInteger(pages) || (pages as number) < 0) return false;
  if (!isFullArray(fields, maxFields) || (fields.length > 0 && (pages as number) < 1)) return false;
  if (typeof value.formKey !== 'string' || !formKeyPattern.test(value.formKey)) return false;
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
      if (typeof field.characters !== 'string' || !(fieldCharacterRules as readonly string[]).includes(field.characters)) return false;
    } else if (field.kind === 'check') {
      if (typeof field.checked !== 'boolean') return false;
    } else if (field.kind === 'radio' || field.kind === 'choice') {
      const choices = field.choices;
      if (!isFullArray(choices, maxChoices) || choices.length < 1) return false;
      allChoices += choices.length;
      if (allChoices > maxAllChoices) return false;
      if (field.chosen !== null && !isWholeIn(field.chosen, 0, choices.length - 1)) return false;
    } else if (typeof field.why !== 'string' || !Object.hasOwn(leftReasons, field.why)) {
      return false;
    }
    // Then the strings, each length checked before it is scanned.
    if (!isFormWord(field.label, maxLabel)) return false;
    if (field.kind === 'text' && !isFormWord(field.value, field.maxLength as number, true)) return false;
    if (field.kind === 'radio' || field.kind === 'choice') {
      const choices = field.choices as unknown[];
      for (let at = 0; at < choices.length; at += 1) if (!isFormWord(choices[at], maxLabel)) return false;
    }
  }
  return true;
}

/**
 * An outcome of reading a file, of a known kind, in its exact shape, with whole numbers where it carries any. The
 * too-large outcome and the browser reason carry nothing of the file but these numbers, so nothing else is let through.
 * A form's ready outcome is checked in full (`isFormReady`). Checked by the page when it receives, and by the worker
 * before it posts (src/workers/worker-core.ts), so a badly shaped outcome is the engine's failure.
 */
export function isInspectOutcome(value: unknown): value is InspectOutcome {
  if (!isRecord(value)) return false;
  switch (value.kind) {
    case 'ready':
      if (Object.hasOwn(value, 'fields') || Object.hasOwn(value, 'formKey')) return isFormReady(value);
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
      return (
        hasOnly(value, ['kind', 'reason']) &&
        (value.reason === undefined || value.reason === 'browser' || (typeof value.reason === 'string' && Object.hasOwn(turnedAwayReasons, value.reason)))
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

/** A picture's outcome, of a known kind, with whole pixels above 0 when ready. */
function isPictureOutcome(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (value.kind === 'ready') return isWhole(value.pixels, 1);
  return value.kind === 'damaged' || value.kind === 'unsupported';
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
];

/** True when a message the page received has the shape of a `FromWorker` message. */
export function isFromWorker(value: unknown): value is FromWorker {
  if (!isRecord(value) || typeof value.requestId !== 'number') return false;
  switch (value.type) {
    case 'inspected':
      return isInspectOutcome(value.outcome);
    case 'picture-inspected':
      return isPictureOutcome(value.outcome);
    case 'progress':
      return isRecord(value.progress) && typeof value.progress.stage === 'string';
    case 'done':
      return (
        Array.isArray(value.outputs) &&
        value.outputs.every((output) => output instanceof Uint8Array) &&
        (value.parts === undefined || (Number.isInteger(value.parts) && (value.parts as number) > 1))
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
    case 'prepared':
      return hasOnly(value, ['type', 'requestId']);
    default:
      return false;
  }
}
