// The contract every engine keeps. Engines are pure: they take bytes and give
// bytes, never fetch, and never touch the page. What they need from outside,
// such as a PDF library that has to be loaded, comes in through `tools`.

import type { OpenDocument } from './thumbnail';
import type { FieldCharacterRule, LeftReason, TreeReason, TurnedAwayReason } from '../widget/form-limits';

/**
 * How far a job has got, in real units. A reading of `done: 0, total: 1` says one
 * file is being read, before the work starts (Compress PDF's "Reading the file").
 */
export type Progress =
  | {
      stage: 'reading' | 'working';
      unit: 'file' | 'page' | 'picture';
      done: number;
      total: number;
      /**
       * Set by an engine that writes a file after counting pages (Add page numbers), so the count
       * fills the bar to 0.8 only, as pictures do, and the last fifth is left for writing.
       */
      writesAfter?: true;
    }
  | { stage: 'writing'; percent: number };

/**
 * What an engine may say while it runs: progress, or, once, that some parts of the file were left as they were. Only a
 * compress engine whose writes leave out `--recompress-flate` says `kept` (bound-stream-unpacking, design decision 7).
 * It is never progress: the worker adds `kept: true` to the job's `done` message instead, and the result shows the
 * tool's `keptNote`.
 */
export type EngineSignal = Progress | { stage: 'kept' };

/**
 * Libraries an engine may ask for. Each is loaded only when first asked for.
 * The worker fills this in; a Node test fills it in from files on disk.
 * Each tool's change adds the library it needs.
 */
export type EngineTools = Record<string, () => Promise<unknown>>;

/**
 * Starts the browser's own zlib inflater (`tools.inflateStream`, a key marked `'always'` in src/workers/libraries.ts,
 * which fetches nothing): packed bytes are written to `writable` and unpacked bytes read from `readable`. Used by the
 * early listing estimate (fix-listing-estimate); engines never start a decompressor themselves (lint).
 */
export type InflateStart = () => { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> };

/**
 * Turns input files into output files. An engine may give no files, meaning the
 * input could not be improved; only a tool whose words say what that means
 * (`noSmaller` in the registry) may do so. For any other tool the page treats
 * no files as the engine's failure.
 */
export type Engine<Options = Record<string, never>> = (
  files: Uint8Array[],
  options: Options,
  onProgress: (signal: EngineSignal) => void,
  tools: EngineTools,
) => Promise<Uint8Array[]>;

/** Why a field is left as it is, and why a file is turned away: the lists and their sentences' rules are in form-limits.ts. */
export type { LeftReason, TreeReason, TurnedAwayReason };

/**
 * What every form field description has: its label (never empty), its page (from 1, in page order), optionally the later
 * pages it also appears on (at most 20, rising; `alsoOnMore` only with exactly 20, when there are more), and whether
 * the file marks it as required. Optional keys are left out, never present as `undefined`.
 */
type FieldBase = { label: string; page: number; alsoOn?: number[]; alsoOnMore?: true; required?: true };

/**
 * One form field as the page lists it (add-form-fields, design decision 1; the contract is add-fill-pdf-form decision
 * 2b): a one-line text box with its current value, limit and character rule; a check box; a radio group or drop-down
 * with its choice words and the one chosen (or none); or a field left as it is, with its reason. Nothing else of the
 * file: no export word, state name, object number or field name beyond the label. Numbered from 0 in list order.
 */
export type FormField =
  | (FieldBase & { kind: 'text'; value: string; maxLength: number; characters: FieldCharacterRule })
  | (FieldBase & { kind: 'check'; checked: boolean })
  | (FieldBase & { kind: 'radio' | 'choice'; choices: string[]; chosen: number | null })
  | (FieldBase & { kind: 'left'; why: LeftReason });

/**
 * Why a file is turned away by an Office or web page converter (add-office-to-pdf): saved in an older kind or with a
 * password, of another Office kind, too much inside, or a Safari web archive. Only an engine that declares `'office'`.
 */
export type OfficeReason = 'old-office' | 'other-office' | 'large-office' | 'web-archive';

/** What reading one file before a job tells the page. */
export type InspectOutcome =
  /**
   * `pixels` is given only for a picture so large that the page warns about it (Image to PDF). `cost` is the file's
   * own decoding cost, which the page adds up over the listed files against the tool's shared budget (WebP and TIFF
   * to PDF, src/widget/budget.ts).
   */
  | { kind: 'ready'; pages: number; pixels?: number; cost?: FileCost; fields?: never; formKey?: never }
  /**
   * A form tool's ready outcome (an engine that declares `'form-fields'` gives it for every file it reads as ready): the
   * file's fields, at most 2,000 in page order (none for a file with no field to list), and its form key, 16 lowercase
   * hexadecimal characters (`formKeyOf` in src/widget/form-answers.ts). Limits in src/widget/form-limits.ts.
   */
  | { kind: 'ready'; pages: number; fields: FormField[]; formKey: string; pixels?: never; cost?: never }
  | { kind: 'needs-password' }
  | { kind: 'wrong-password' }
  | { kind: 'damaged' }
  /**
   * Not damaged, but saved in a way the tool cannot read, such as a JPG with arithmetic coding. With `reason:
   * 'browser'`, readable but not decodable by this browser's worker; only an engine that declares
   * `'unsupported-browser'` in `outcomes` may give it. With a `TurnedAwayReason`, a form tool turns the file away; only
   * an engine that declares `'form-fields'` may give one. With a `TreeReason`, a PDF's page tree is too large inside to
   * check (fix-page-tree-counts); only an engine whose reading loads qpdf may give it.
   */
  | { kind: 'unsupported'; reason?: 'browser' | TurnedAwayReason | TreeReason | OfficeReason }
  /**
   * A text file holding characters the tool cannot write (add-text-tools): the first of them, at most five code points,
   * and how many more kinds there are; only an engine that declares `'characters'` may give it.
   */
  | { kind: 'unsupported'; reason: 'characters'; characters: number[]; more: number }
  /** Too large to convert, found from headers before any decoding; only an engine that declares `'too-large'` may give it. */
  | TooLargeOutcome;

/** A page past the tool's bounds, the file's own work past the budget, or a picture with too many pixels for the browser to decode. */
export type TooLargeOutcome =
  | { kind: 'too-large'; reason: 'page'; width: number; height: number; limit: 'side' } | { kind: 'too-large'; reason: 'page'; width: number; height: number; limit: 'memory'; bytes: number }
  | { kind: 'too-large'; reason: 'work' }
  | { kind: 'too-large'; reason: 'pixels'; pixels: number };

/** A file's own decoding cost: the bytes of work its reading and its job will do, and how many pictures the browser decodes for it. */
export type FileCost = { work: number; decodes: number };

/** An outcome an engine must declare before it may give it (`outcomes` on the engine module). */
/** `shared-budget`: the engine's ready outcomes carry each file's own `cost`, added up by the page (WebP and TIFF to PDF). */
/**
 * `form-fields`: every ready outcome carries the file's form fields and form key, and the engine may turn a file away
 * for a `TurnedAwayReason` (add-form-fields); an engine that does not declare it may give neither.
 */
export type DeclaredOutcome = 'office' | 'too-large' | 'unsupported-browser' | 'shared-budget' | 'form-fields' | 'characters';

/**
 * The key of the one internal field a PDF tool's reading adds beside a ready outcome (fix-page-tree-counts, design
 * decision 5): the page ids the page-tree check walked, in order, which the worker compares with PDF.js's view and
 * removes before it checks and posts the outcome, so they never reach the page. A type only, written as its literal
 * where it is used: as a value it made the reading's built file import the tool worker's for one string.
 */
export type WalkedPagesKey = 'walkedPages';
/** The walked page ids under `WalkedPagesKey`, beside an outcome: object ids `N G R`, one for each page, in order. */
export type WalkedPages = { [key in WalkedPagesKey]?: readonly string[] };

/** Reads one file before a job, so the page can show its page count or a problem; a PDF tool's ready outcome may carry `WalkedPages`. */
export type Inspector = (file: Uint8Array, password: string | undefined, tools: EngineTools) => Promise<InspectOutcome & WalkedPages>;

/**
 * What reading a picture chosen for an option tells the page (`pictureOutcome` in picture.ts): ready, with
 * its pixels as stored (width × height), damaged, or saved in a way the tool cannot read. Nothing else.
 */
export type PictureOutcome =
  /**
   * `width`, `height` (as shown, after the camera turn) and `work` (unpacking work in bytes) are given by an item picture's
   * read only (add-placement-pictures), so the picture option's answers stay as they are.
   */
  | { kind: 'ready'; pixels: number; width?: number; height?: number; work?: number }
  | { kind: 'damaged' }
  | { kind: 'unsupported' }
  /** An item picture whose unpacking work, counted from its header, passes the per-picture budget; nothing was unpacked. */
  | { kind: 'over-budget'; work: number };

/**
 * What reading a certificate file gives the page (Sign with a certificate): who it signs as, who gave it, and its dates in
 * milliseconds with where today falls; or why it cannot be used. Never its key, its password or the certificate itself.
 */
export type CertificateOutcome =
  | { kind: 'ready'; name: string; issuer: string; from: number; until: number; dates: 'current' | 'early' | 'expired' }
  | { kind: 'needs-password' | 'wrong-password' | 'damaged' | 'unsupported' | 'no-key' | 'not-for-signing' };

/**
 * A library the worker can load for an engine, by name. Each covers one or more keys of `tools`
 * (`toolLibrary` in src/workers/libraries.ts): `'pdfjs'` is PDF.js, its worker, its helper data and the
 * thumbnail step; `'pictureThumbnail'` is the picture thumbnail step; `'ocr'` is Tesseract, without any language's
 * data, which follows the visitor's choice (add-ocr); `'certificates'` is
 * node-forge's certificate reader. Defined here, beside the engines,
 * because engines must not import worker code.
 */
export type LibraryName = 'qpdf' | 'fflate' | 'pdflib' | 'pdfjs' | 'pictureThumbnail' | 'ocr' | 'certificates';

/** A page's words for a visitor who cannot see its picture: `cut` at the tool's limit, `unsure` when some may be missing. */
export type PageWords = { text: string; cut: boolean; unsure: boolean };
/** `limit` is the most characters given, in UTF-16 units (`maxPageWords` in src/workers/messages.ts). */
export type PageWordsReader = (doc: Pick<OpenDocument, 'text'>, page: number, limit: number) => Promise<PageWords>;

/** What a file in src/engines/tools/ exports. Its name is the tool's id. */
export type EngineModule = {
  run: Engine<Record<string, unknown>>;
  /**
   * The libraries this engine's reading (`inspect` and `inspectPicture`) and its job (`run`) may use.
   * Chosen by tool, never by a file: the worker loads the whole set for a step before it reads any file,
   * whatever the file holds or how the step ends, so which of the site's files a page fetches says nothing
   * about the file. A step that asks for a library outside its set fails as `engine-load`. The thumbnail
   * code is not listed: it follows from `thumbnails` (`drawSet` in src/workers/libraries.ts).
   */
  loads: { read: readonly LibraryName[]; job: readonly LibraryName[] };
  inspect?: Inspector;
  /**
   * How the worker draws this tool's thumbnails. Left out, a file is a PDF drawn by PDF.js;
   * `'picture'`, a JPG or PNG drawn by the browser's own image decoder (Image to PDF); `'none'`, a file with
   * nothing to draw, so no drawing code is fetched for it (Text and Markdown to PDF).
   * Chosen by tool, never by a file's bytes, so a PDF tool never hands a file to the image decoder.
   */
  thumbnails?: 'picture' | 'none';
  /**
   * Reads a picture chosen for one of the tool's picture options, by its key, before the job: one line,
   * `pictureOutcome` with the tool's rule. Every tool with a picture option exports it (the registry test);
   * the worker answers `damaged` for a tool without one, so nothing unread is ever called ready.
   */
  /**
   * `kind`, for a picture chosen for a placed item (add-placement-pictures): the item's kind, whose rule it is read under
   * (`kindPictureRule` and `itemPictureOutcome` in src/engines/item-pictures.ts); left out for a picture option.
   */
  inspectPicture?: (key: string, bytes: Uint8Array, tools: EngineTools, kind?: string) => Promise<PictureOutcome>;
  /** Reads the certificate file chosen beside the PDF, at the time `now` (Sign with a certificate, the one tool that has one). */
  inspectCertificate?: (bytes: Uint8Array, password: string | undefined, tools: EngineTools, now: number) => Promise<CertificateOutcome>;
  /**
   * The reading outcomes this engine may give beyond the shared ones. The worker refuses an undeclared one as the
   * engine's failure, so it never needs the registry; the registry test requires the matching words (`tooLarge`,
   * `browserCannot`) exactly when an outcome is declared.
   */
  outcomes?: readonly DeclaredOutcome[];
  /**
   * Draws a thumbnail of a file this engine knows itself, through `tools` (WebP and TIFF to PDF); `'shared'` hands
   * the file to the shared drawer of the engine's `thumbnails` kind (a JPG or PNG). No code is fetched by it: it runs
   * inside the engine's own file.
   */
  drawThumbnail?: (file: Uint8Array, box: { width: number; height: number }, tools: EngineTools) => Promise<Uint8Array | 'shared'>;
  /**
   * Reads a page's words beside its preview (View PDF, add-picture-tools design decision 5), from the document already
   * open. Exported exactly by a tool whose words say `viewer` (the registry test); for every other tool nothing is read.
   */
  pageWords?: PageWordsReader;
};
