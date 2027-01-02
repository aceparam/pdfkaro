// What the host sees of a file that never leaves the device: on every tool page, the site files requested after a
// pick, and after the main button, must be the same whatever was picked. The built site is served by a stand-in
// for the host (host-log.ts) that sends GitHub Pages' cache headers and records every request it receives. Each
// input runs in a fresh browser, so its cache starts empty, and no compared browser routes or replays requests,
// which would turn the cache off. A phase ends once every request expected for it has arrived and none is still
// being answered, then a short quiet. Each phase's record must equal the tool's list (tool-files.ts): the same
// files, each asked for once. A slow mode holds PDF.js's files back past the thumbnail limit for the cases that
// need it. Every request also passes the no-upload watcher. (add-uniform-requests, design.md decision 11)

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser, Page } from '@playwright/test';
import { findPage, pageWords } from '../../src/tools/queries';
import { tools } from '../../src/tools/registry';
import { expect, test, watchPolicy } from './fixtures';
import { startHostLog, type HostLog } from './host-log';
import { headersRead, violations, watch } from './no-upload';
import { buildFolder, heldTag, heldTagFor, widgetPages } from './pages';
import { acrossInputs, recordProblems, type InputRecord } from './request-record';
import { targetFiles, targetPassword } from './target-files';
import { toolFiles } from './tool-files';
import { certificatePassword, packed, person } from '../certificates';
import { madeFile, manyFields, xfaOnly } from './fill-files';
import { hostile } from '../unit/repair-helpers';
import * as bombs from '../unit/pdfjs-bombs';
import { drawingBombForm, edgeDrawingsForm } from '../unit/flatten-files';
import { repeatedDrawing } from '../unit/bounded-check-helpers';
import { flateArrayFile, predictorFile } from './repack-files';
import { cutShort, pngOf } from './png-files';
import { sizeTargets, type SizeTargetKey } from '../../src/widget/option-values';
import { overHeading, pageTarget, underHeading } from '../../src/widget/target';

const here = dirname(fileURLToPath(import.meta.url));
/** A fixture under tests/fixtures/, or a file made by target-files.ts, by its absolute path. */
const fixture = (name: string) => (isAbsolute(name) ? name : join(here, '../fixtures', name));
const password = 'open-sesame';
const typedName = 'Ann Lee';
const typedText = 'DRAFT';
const newPassword = 'a new one';

/** Certificate files made here (tests/certificates.ts), and a file that is none. */
person('uniform', { name: 'Qz7 Example' });
person('uniform-ec', { key: 'p256', name: 'Qz7 Example' });
const certificates = {
  plain: packed('uniform'),
  old: packed('uniform-ec', '-certpbe', 'PBE-SHA1-3DES', '-keypbe', 'PBE-SHA1-3DES', '-macalg', 'sha1'),
  wrong: readFileSync(join(here, '../fixtures/rich.pdf')),
};

/** How long a phase must be quiet, once every expected request has arrived, before its record is read. */
const quietMs = 600;

/** One input to a page: what is picked, then what is typed or chosen, and whether a job is run. */
type Input = {
  label: string;
  /** Fixture names, under tests/fixtures/. */
  files: string[];
  /** The file's own password, typed after the pick in a phase of its own, which must fetch nothing. */
  password?: string;
  /** Sign PDF: a picture chosen after the pick, in a phase of its own, which must fetch nothing. */
  picture?: string;
  /** Sign PDF: the way the signature is given for the job. */
  sign?: 'type' | 'draw' | 'picture';
  /** Sign with a certificate: the certificate chosen after the pick, in a phase of its own, which must fetch nothing. */
  certificate?: keyof typeof certificates;
  /** Resize pages: the paper chosen before the job; left out, the page's own first choice (A4). */
  paper?: 'letter';
  /** Fill a form: the centred, letter and several-line boxes typed in instead, so the job draws them (add-form-box-drawing). */
  boxes?: true;
  /** Edit PDF: 100 items of every kind on five pages, each text with words; left out, one whiteout on page 1 (add-edit-pdf). */
  items?: 'many';
  job: boolean;
  /**
   * How the job must end: `'done'` refuses the failed heading, so a failed job cannot pass as the same requests;
   * `'no-file'` wants the tool's words for no new file (Crop PDF with no page cropped, Resize pages with every page
   * already the size chosen), and refuses the others; `'over'` wants the heading of a result still over the page's
   * target (Compress to a target size). On a target page, `'done'` wants the heading of a result under the target.
   */
  expect?: 'done' | 'no-file' | 'over';
  /** A pick only, of a file already at or under the page's target: held, the main button unavailable, no job set fetched. */
  held?: true;
  /**
   * A file PDF.js cannot draw but the tool reads (Repair PDF, a file cut off part way, or one past PDF.js's bounds):
   * the pick has shown its outcome once its row says its pages, as no thumbnail comes. The phase still waits for every
   * file it expects.
   */
  noThumbnail?: true;
};

const pdfPicks: Input[] = [
  { label: 'damaged-xref.pdf', files: ['damaged-xref.pdf'], job: false },
  { label: 'password.pdf, then its password', files: ['password.pdf'], password, job: false },
  { label: 'not-a-pdf.pdf (wrong kind)', files: ['not-a-pdf.pdf'], job: false },
  { label: 'scanned.pdf', files: ['scanned.pdf'], job: false },
];
const pdfJobs: Input[] = [
  { label: 'text.pdf', files: ['text.pdf'], job: true },
  { label: 'rich.pdf', files: ['rich.pdf'], job: true },
  { label: 'password.pdf with its password', files: ['password.pdf'], password, job: true },
];
/**
 * compress-json-bomb.pdf, whose listing of dictionaries passes the cap: since fix-page-tree-counts every tool turns it
 * away at reading as too many parts to check (it used to read as ready and fail in the job, the drawing step's JSON cap),
 * so it is a pick with no job, fetching what every pick fetches.
 */
const failingJob: Input = { label: 'compress-json-bomb.pdf (too many parts to check)', files: ['compress-json-bomb.pdf'], job: false };
/** page-tree-lies.pdf, whose page tree's counts lie: damaged at reading on every tool but Repair PDF (fix-page-tree-counts). */
const lyingTree: Input = { label: 'page-tree-lies.pdf (damaged: its page tree lies)', files: ['page-tree-lies.pdf'], job: false };
const asPicks = (inputs: Input[]) => inputs.map((input) => ({ ...input, job: false }));
/**
 * Repair PDF's failing job: a damaged file read as ready (one page) whose catalog's /Metadata unpacks to 1 GB, so the
 * job stops when pdf-lib's writer decodes it, under the guards. Made once, outside the repo.
 */
const repairFailing = join(tmpdir(), 'pdfkaro-repair-metadata-bomb-v1.pdf');
if (!existsSync(repairFailing)) writeFileSync(repairFailing, hostile.metadataBomb(1024 * 1024 * 1024));

/** Fill a form's turned-away forms, made once outside the repo: XFA alone, and 2,001 fields. */
const fillXfaOnly = await madeFile('pdfkaro-fill-xfa-only-v1.pdf', xfaOnly);
const fillTooMany = await madeFile('pdfkaro-fill-2001-fields-v1.pdf', () => manyFields(2001));

/**
 * Field drawings the form tools unpack with their own decoder (fix-field-drawing-reads), made once outside the repo: a
 * drawing that unpacks to 1 GiB (asked to be drawn, with a value, for Flatten PDF's measured path), and one field per
 * edge shape of the change's design.
 */
// A 20,000 × 20,000 RGBA PNG header over 1 MiB of zeros cut short: read as too large (bound-png-embedding), nothing inflated.
const pngTooLarge = await madeFile('pdfkaro-png-header-400mp-v1.png', async () => pngOf(20_000, 20_000, 6, cutShort()));
const drawingBomb = await madeFile('pdfkaro-field-drawing-1g-v1.pdf', async () => drawingBombForm());
const drawingBombDrawn = await madeFile('pdfkaro-field-drawing-1g-drawn-v1.pdf', async () => drawingBombForm(1024 * 1024 * 1024, { need: true, value: true }));
const edgeDrawings = await madeFile('pdfkaro-field-drawing-edges-v1.pdf', async () => edgeDrawingsForm());

/**
 * Files past PDF.js's bounds (add-thumbnail-cap), made once outside the repo: a page drawing that unpacks to 1 GiB, 800
 * widgets under a 1 MiB parent name, three pages whose page 2 unpacks to 1 GiB, and three pages with wide margins whose
 * page 2 unpacks to 300 MiB (Crop PDF's job, which a 1 GiB drawing would fail at qpdf's own check of the written file).
 */
const capDrawing = await madeFile('pdfkaro-cap-drawing-1g-v1.pdf', () => bombs.onePage(bombs.pageDrawing(2 ** 30)));
const capWidgets = await madeFile('pdfkaro-cap-widgets-800-v1.pdf', () => bombs.onePage(bombs.sharedNames(800, 2 ** 20)));
const capThree = await madeFile('pdfkaro-cap-three-1g-v1.pdf', () => bombs.threePages(bombs.pageDrawing(2 ** 30)));
const capCrop = await madeFile('pdfkaro-cap-crop-300m-v1.pdf', () => bombs.threeCroppable(bombs.pageDrawing(300 * 2 ** 20)));

/**
 * Two pages that share one resources dictionary and each name one 4 MiB drawing 7 times (56 MiB counted, past the 24 MiB budget) (bound-final-check, task 4.2): Split's
 * check whether qpdf may drop unused resources reads it and answers `no`, where text.pdf's answers `auto` with no read,
 * and each phase fetches the same files.
 */
const repeatedShared = await madeFile('pdfkaro-repeated-shared-v1.pdf', async () => repeatedDrawing({ pages: 2, refs: 7, resources: 'shared' }));

/**
 * A drawing stored as a Flate array over 256 MiB of zeros (bound-stream-unpacking, task 5.3), made once outside the
 * repo: turned away at reading as too many parts, after a count that reads raw data on the reading's own qpdf, so the
 * pick fetches what every pick fetches.
 */
const repackArray = await madeFile('pdfkaro-repack-flate-array-v1.pdf', async () => flateArrayFile());
/**
 * A costly predictor stream that the compress tools keep as it is, writing without `--recompress-flate` and showing the
 * kept note (bound-stream-unpacking, stage 2): a job input, so the kept path is shown to fetch the same files.
 */
const repackPredictor = await madeFile('pdfkaro-repack-predictor-v1.pdf', async () => predictorFile());

/**
 * Each target page's inputs, over that page's target (target-files.ts): a file that fits once compressed, one still
 * over at the floor, a packed text-only file (no new file), a protected file with its password, the shared
 * failing-job file padded over the target (on these pages it ends with no new file, as on Compress PDF), and held
 * rows: text.pdf, and a protected file under the target, for which no password is asked.
 */
async function targetInputs(key: SizeTargetKey): Promise<Input[]> {
  const files = await targetFiles(key);
  return [
    { label: 'damaged-xref.pdf', files: ['damaged-xref.pdf'], job: false },
    { label: 'not-a-pdf.pdf (wrong kind)', files: ['not-a-pdf.pdf'], job: false },
    { label: 'text.pdf (already under the target: held)', files: ['text.pdf'], job: false, held: true },
    { label: 'password.pdf (already under the target: held, no password asked)', files: ['password.pdf'], job: false, held: true },
    { label: `a photo over ${key} that fits once compressed`, files: [files.fits], job: true, expect: 'done' },
    { label: `a photo and an attachment, still over ${key} at the floor`, files: [files.over], job: true, expect: 'over' },
    { label: `a packed text-only file over ${key} (no new file)`, files: [files.packed], job: true, expect: 'no-file' },
    { label: `a protected photo over ${key}, with its password`, files: [files.protectedFits], password: targetPassword, job: true, expect: 'done' },
    // The kept path (bound-stream-unpacking, stage 2), on one target page: 201 KB, still over 100 KB at 136 KB.
    ...(key === '100kb' ? [{ label: 'a costly predictor stream kept as it is (the kept note, still over 100kb)', files: [repackPredictor], job: true, expect: 'over' } satisfies Input] : []),
    // Padded over the target, its listing still passes the cap: turned away at reading (fix-page-tree-counts).
    { label: `compress-json-bomb.pdf, padded over ${key} (too many parts to check)`, files: [files.failing], job: false },
  ];
}
const targetPages = Object.fromEntries(
  await Promise.all((Object.keys(sizeTargets) as SizeTargetKey[]).map(async (key) => [`/compress-pdf-to-${key}`, await targetInputs(key)] as const)),
);

/** The inputs of each page (design.md, decision 11). A page with no row fails. */
const inputs: Record<string, Input[]> = {
  '/merge-pdf': [
    ...pdfPicks,
    ...asPicks(pdfJobs),
    { label: 'text.pdf + rich.pdf + images.pdf', files: ['text.pdf', 'rich.pdf', 'images.pdf'], job: false },
    // Past PDF.js's bounds: no thumbnail, the same files.
    { label: 'a page drawing that unpacks to 1 GiB (no thumbnail)', files: [capDrawing], job: false, noThumbnail: true },
    { label: '800 widgets under a 1 MiB parent name (no thumbnail)', files: [capWidgets], job: false, noThumbnail: true },
    { label: 'three pages, page 2 past the bounds', files: [capThree], job: false },
    { label: 'text.pdf + rich.pdf', files: ['text.pdf', 'rich.pdf'], job: true },
    { label: 'text.pdf + password.pdf with its password', files: ['text.pdf', 'password.pdf'], password, job: true },
  ],
  '/split-pdf': [...pdfPicks, ...pdfJobs, { label: 'one drawing named 7 times on each page under shared resources', files: [repeatedShared], job: true }],
  '/extract-pdf-pages': [...pdfPicks, ...pdfJobs],
  '/delete-pdf-pages': [...pdfPicks, lyingTree, ...pdfJobs],
  '/rearrange-pdf-pages': [...pdfPicks, ...pdfJobs],
  '/rotate-pdf': [...pdfPicks, { label: 'a Flate array over 256 MiB of zeros (too many parts to check)', files: [repackArray], job: false }, ...pdfJobs],
  // Crop draws every page in its job: a form with values, every script, a character map asked for and refused (the
  // job finishes with no page cropped), and a file whose job fails at the page-reading cap, as on the stamp pages.
  '/crop-pdf': [
    ...pdfPicks,
    ...pdfJobs,
    failingJob,
    { label: 'form.pdf', files: ['form.pdf'], job: true },
    { label: 'multilingual.pdf', files: ['multilingual.pdf'], job: true, expect: 'done' },
    { label: 'chinese-unembedded.pdf (a character map asked for; no page cropped)', files: ['chinese-unembedded.pdf'], job: true, expect: 'no-file' },
    // Page 2 past PDF.js's bounds is left as it is; pages 1 and 3 are cut.
    { label: 'three pages, page 2 past the bounds (pages 1 and 3 cropped)', files: [capCrop], job: true, expect: 'done' },
  ],
  // Resize reads every object but no content: a form, mixed sizes and turns (a file given), every script and an A4
  // file (no new file with A4), the same A4 file with Letter chosen (a file given), and the page-reading cap failing.
  '/resize-pdf': [
    ...pdfPicks,
    ...pdfJobs,
    failingJob,
    { label: 'form.pdf', files: ['form.pdf'], job: true },
    { label: 'mixed.pdf (mixed sizes and turns)', files: ['mixed.pdf'], job: true, expect: 'done' },
    { label: 'multilingual.pdf (already A4; no new file)', files: ['multilingual.pdf'], job: true, expect: 'no-file' },
    { label: 'text.pdf (already A4; no new file)', files: ['text.pdf'], job: true, expect: 'no-file' },
    { label: 'text.pdf with Letter chosen', files: ['text.pdf'], paper: 'letter', job: true, expect: 'done' },
  ],
  '/add-pages-to-pdf': [...pdfPicks, lyingTree, ...pdfJobs, { label: 'mixed.pdf (mixed sizes and turns)', files: ['mixed.pdf'], job: true, expect: 'done' }],
  // The sheet tools read every object, and decode only the drawings of pages with several streams: a form with fields to
  // draw, every script, such pages, and one drawing named many times.
  ...Object.fromEntries(
    ['/pdf-pages-per-sheet', '/pdf-booklet'].map((slug) => [
      slug,
      [
        ...pdfPicks,
        ...pdfJobs,
        failingJob,
        { label: 'form.pdf', files: ['form.pdf'], job: true, expect: 'done' },
        { label: 'multilingual.pdf', files: ['multilingual.pdf'], job: true, expect: 'done' },
        { label: 'one drawing named 7 times on each page', files: [repeatedShared], job: true, expect: 'done' },
      ] satisfies Input[],
    ]),
  ),
  '/alternate-mix-pdf': [
    ...pdfPicks,
    ...asPicks(pdfJobs),
    { label: 'text.pdf + rich.pdf + images.pdf (one too many: held)', files: ['text.pdf', 'rich.pdf', 'images.pdf'], job: false },
    { label: 'text.pdf + rich.pdf', files: ['text.pdf', 'rich.pdf'], job: true, expect: 'done' },
    { label: 'text.pdf + password.pdf with its password', files: ['text.pdf', 'password.pdf'], password, job: true, expect: 'done' },
  ],
  ...targetPages,
  // Grayscale reads every object and the drawing streams in raw batches: a JPEG 2000 picture left as it is (a file
  // given for its CMYK colours), a file with nothing to turn grey, a form, every script, and the page-reading cap failing.
  '/grayscale-pdf': [
    ...pdfPicks,
    ...pdfJobs,
    failingJob,
    { label: 'images.pdf (JPEG 2000 left; CMYK turned grey)', files: ['images.pdf'], job: true, expect: 'done' },
    { label: 'grey-only.pdf (nothing turned grey)', files: ['grey-only.pdf'], job: true, expect: 'no-file' },
    { label: 'form.pdf', files: ['form.pdf'], job: true },
    { label: 'multilingual.pdf', files: ['multilingual.pdf'], job: true, expect: 'done' },
  ],
  // Repair reads every pick the repair way when qpdf cannot: a damaged file is ready here. Jobs on both routes (a broken
  // table, a cut-off file), a sound file with nothing to repair, and a damaged file turned away at reading.
  '/repair-pdf': [
    ...pdfPicks,
    { label: 'damaged-xref.pdf', files: ['damaged-xref.pdf'], job: true, expect: 'done' },
    // Read as ready with qpdf's four pages and repaired (fix-page-tree-counts).
    { label: 'page-tree-lies.pdf (its page tree repaired)', files: ['page-tree-lies.pdf'], job: true, expect: 'done' },
    { label: 'damaged-cut.pdf (no thumbnail: PDF.js cannot open it)', files: ['damaged-cut.pdf'], job: true, expect: 'done', noThumbnail: true },
    { label: 'text.pdf (no damage found; no new file)', files: ['text.pdf'], job: true, expect: 'no-file' },
    { label: 'rich.pdf (no damage found; no new file)', files: ['rich.pdf'], job: true, expect: 'no-file' },
    { label: 'password.pdf with its password (no damage found; no new file)', files: ['password.pdf'], password, job: true, expect: 'no-file' },
    // Turned away at reading by the re-pack count on pdf-lib's view (bound-stream-unpacking), before any job.
    { label: 'a damaged file whose /Metadata unpacks to 1 GB (too many parts to check)', files: [repairFailing], job: false },
  ],
  // Flatten judges every pick with its job's plan: a damaged pick and one waiting for its password make one qpdf read,
  // a file that can be judged about four (named, owner question 10 of add-flatten-pdf); a form turned away; jobs that
  // give a file (a form, every kind) and one with nothing to flatten. No real file is read as ready and then fails in
  // the job, as the read runs the job's own plan (design, "As built").
  '/flatten-pdf': [
    ...pdfPicks,
    { label: 'flatten-cannot-draw.pdf (turned away)', files: ['flatten-cannot-draw.pdf'], job: false },
    { label: 'form.pdf', files: ['form.pdf'], job: true, expect: 'done' },
    { label: 'flatten-kinds.pdf', files: ['flatten-kinds.pdf'], job: true, expect: 'done' },
    { label: 'text.pdf (nothing to flatten; no new file)', files: ['text.pdf'], job: true, expect: 'no-file' },
    { label: 'password.pdf with its password (nothing to flatten; no new file)', files: ['password.pdf'], password, job: true, expect: 'no-file' },
    { label: 'a field drawing that unpacks to 1 GiB, asked to be drawn (measured, turned away)', files: [drawingBombDrawn], job: false },
  ],
  // Fill a form reads every file qpdf opens with five instances, whatever its fields (one to three for a damaged pick or
  // one waiting for its password; named, add-fill-pdf-form question 9); the browser's cache answers the repeats. Forms
  // read and filled, a file with no fields, and forms turned away for each reason it can be checked for in a browser.
  '/fill-pdf-form': [
    ...pdfPicks,
    { label: 'text.pdf (no fields)', files: ['text.pdf'], job: false },
    { label: 'fill-xfa.pdf (XFA and ordinary fields)', files: ['fill-xfa.pdf'], job: false },
    { label: 'a form made with XFA alone (turned away)', files: [fillXfaOnly], job: false },
    { label: 'a form of 2,001 fields (turned away)', files: [fillTooMany], job: false },
    { label: 'form.pdf', files: ['form.pdf'], job: true, expect: 'done' },
    { label: 'fill-kinds.pdf', files: ['fill-kinds.pdf'], job: true, expect: 'done' },
    { label: 'fill-kinds.pdf with its centred, letter and several-line boxes', files: ['fill-kinds.pdf'], job: true, expect: 'done', boxes: true },
    { label: 'fill-xfa.pdf, filled', files: ['fill-xfa.pdf'], job: true, expect: 'done' },
    { label: 'password.pdf with its password (no fields)', files: ['password.pdf'], password, job: false },
    { label: 'a field drawing that unpacks to 1 GiB (its field left; no thumbnail: past PDF.js\'s bounds), filled', files: [drawingBomb], job: true, expect: 'done', noThumbnail: true },
    { label: 'damaged and ordinary field drawings, filled', files: [edgeDrawings], job: true, expect: 'done' },
  ],
  '/compress-pdf': [
    ...pdfPicks,
    ...pdfJobs,
    { label: 'compress-lossless.pdf (smaller, lossless picture)', files: ['compress-lossless.pdf'], job: true },
    { label: 'compress-text.pdf (no new file)', files: ['compress-text.pdf'], job: true },
    { label: 'compress-scans.pdf (JPGs)', files: ['compress-scans.pdf'], job: true },
    { label: 'a costly predictor stream kept as it is (smaller, with the kept note)', files: [repackPredictor], job: true, expect: 'done' },
  ],
  // A one-page file gives one picture, a longer one a zip: both fetch the same files, fflate among them.
  '/pdf-to-jpg': [
    ...pdfPicks,
    ...pdfJobs,
    { label: 'form.pdf (one page, one picture)', files: ['form.pdf'], job: true },
    // Embedded fonts in four scripts; and a Chinese font that is not embedded, for which PDF.js asks its data factory
    // for a character map that is not shipped. Neither may lead to a request (add-multilingual-fixture, decision 7).
    { label: 'multilingual.pdf', files: ['multilingual.pdf'], job: true, expect: 'done' },
    { label: 'chinese-unembedded.pdf (a character map asked for)', files: ['chinese-unembedded.pdf'], job: true, expect: 'done' },
    // Page 2 past PDF.js's bounds: the job fails naming the page, with the same files.
    { label: 'three pages, page 2 past the bounds (the job fails)', files: [capThree], job: true },
  ],
  '/pdf-to-png': [...pdfPicks, ...pdfJobs, { label: 'form.pdf (one page, one picture)', files: ['form.pdf'], job: true }],
  // PDF to text reads every page's text with PDF.js in its job, never qpdf there: every script, and two jobs that give
  // no file, a scan and a Chinese font whose character map is asked for and refused in memory (add-pdf-to-text, 7.2).
  '/pdf-to-text': [
    ...pdfPicks,
    ...pdfJobs,
    { label: 'multilingual.pdf', files: ['multilingual.pdf'], job: true, expect: 'done' },
    { label: 'scanned.pdf (no text; no new file)', files: ['scanned.pdf'], job: true, expect: 'no-file' },
    { label: 'chinese-unembedded.pdf (a character map asked for; no text; no new file)', files: ['chinese-unembedded.pdf'], job: true, expect: 'no-file' },
    { label: 'three pages, page 2 past the bounds (the job fails)', files: [capThree], job: true },
  ],
  // The text tools (add-text-tools): the same reading and text steps as PDF to text, and jobs that give a file, none or a
  // failure. Compare two PDFs takes two files; Text and Markdown to PDF loads nothing to read a file with.
  '/pdf-to-markdown': [
    ...pdfPicks,
    ...pdfJobs,
    { label: 'multilingual.pdf', files: ['multilingual.pdf'], job: true, expect: 'done' },
    { label: 'scanned.pdf (no text; no new file)', files: ['scanned.pdf'], job: true, expect: 'no-file' },
    { label: 'three pages, page 2 past the bounds (the job fails)', files: [capThree], job: true },
  ],
  '/pdf-info': [...pdfPicks, ...pdfJobs, lyingTree, failingJob, { label: 'form.pdf', files: ['form.pdf'], job: true, expect: 'done' }, { label: 'images.pdf', files: ['images.pdf'], job: true, expect: 'done' }],
  '/compare-pdf': [
    ...pdfPicks,
    { label: 'text.pdf + rich.pdf', files: ['text.pdf', 'rich.pdf'], job: true, expect: 'done' },
    { label: 'text.pdf twice (the same)', files: ['text.pdf', 'text.pdf'], job: true, expect: 'done' },
    { label: 'scanned.pdf + chinese-unembedded.pdf (no text)', files: ['scanned.pdf', 'chinese-unembedded.pdf'], job: true, expect: 'done' },
    { label: 'text.pdf + three pages, page 2 past the bounds (the job fails)', files: ['text.pdf', capThree], job: true },
  ],
  '/text-to-pdf': textInputs(),
  '/markdown-to-pdf': textInputs(),
  // The Office and web page converters (add-office-to-pdf): the same files whatever the picked file holds, whether it is
  // converted, turned away or gives no file. None of them fetches what the file names: the fixtures name other places.
  '/word-to-pdf': officeInputs('document.docx', 'slides.pptx'),
  '/excel-to-pdf': officeInputs('workbook.xlsx', 'document.docx'),
  '/powerpoint-to-pdf': officeInputs('slides.pptx', 'workbook.xlsx'),
  '/html-to-pdf': [
    { label: 'text.pdf (wrong kind)', files: ['text.pdf'], job: false },
    { label: 'page.html', files: ['office/page.html'], noThumbnail: true, job: true, expect: 'done' },
    { label: 'page.mhtml (with its pictures)', files: ['office/page.mhtml'], noThumbnail: true, job: true, expect: 'done' },
  ],
  // PDF to Word, Excel and PowerPoint (add-pdf-to-office): qpdf, PDF.js and fflate in every job.
  '/pdf-to-word': fromPdfInputs(),
  '/pdf-to-excel': fromPdfInputs(),
  '/pdf-to-powerpoint': [
    ...pdfPicks,
    ...pdfJobs,
    lyingTree,
    { label: 'multilingual.pdf', files: ['multilingual.pdf'], job: true, expect: 'done' },
    { label: 'scanned.pdf (pictures alone)', files: ['scanned.pdf'], job: true, expect: 'done' },
    { label: 'three pages, page 2 past the bounds (the job fails)', files: [capThree], job: true },
  ],
  // OCR reads every page that has no text with Tesseract (add-ocr): the picked language's data, English here, is asked
  // for whatever the file holds, before the file is read: a scan, a file with text on every page and a failing job.
  '/ocr-pdf': [
    ...pdfPicks,
    { label: 'ocr/scan.pdf (words added)', files: ['ocr/scan.pdf'], job: true, expect: 'done' },
    { label: 'text.pdf (text already; no new file)', files: ['text.pdf'], job: true, expect: 'no-file' },
    { label: 'multilingual.pdf (text already; no new file)', files: ['multilingual.pdf'], job: true, expect: 'no-file' },
    { label: 'password.pdf', files: ['password.pdf'], password, job: true, expect: 'no-file' },
    { label: 'scanned.pdf (no words; no new file)', files: ['scanned.pdf'], job: true, expect: 'no-file' },
    { label: 'three pages, page 2 past the bounds (the job fails)', files: [capThree], job: true },
  ],
  // Extract images reads every picture a page draws (add-extract-images, 7.2): the same files after every pick, a
  // multilingual file included, and after jobs that give files (a zip of JPGs and a PNG; every kind) or none (text
  // only; a JPEG 2000 picture left out), and one stopped at the listing's cap. How many qpdf instances a job makes
  // depends on the file (drawing rounds and batches, palette and picture batches): the named exception, its owner
  // question N11; the files fetched do not.
  '/extract-images-from-pdf': [
    ...pdfPicks,
    { label: 'text.pdf', files: ['text.pdf'], job: false },
    { label: 'multilingual.pdf', files: ['multilingual.pdf'], job: false },
    { label: 'compress-scans.pdf (two JPGs and a PNG)', files: ['compress-scans.pdf'], job: true, expect: 'done' },
    { label: 'extract-kinds.pdf (every kind)', files: ['extract-kinds.pdf'], job: true, expect: 'done' },
    { label: 'text.pdf (no pictures; no new file)', files: ['text.pdf'], job: true, expect: 'no-file' },
    { label: 'images.pdf (JPEG 2000 left out; no new file)', files: ['images.pdf'], job: true, expect: 'no-file' },
    failingJob,
  ],
  // compress-json-bomb.pdf used to read as ready and fail in the job once the pages were read (before add-uniform-requests
  // pdf-lib was then never fetched, engine-loads report, task 2.4); since fix-page-tree-counts it is turned away at reading.
  '/add-page-numbers-to-pdf': [...pdfPicks, ...pdfJobs, failingJob],
  '/watermark-pdf': [...pdfPicks, ...pdfJobs, failingJob],
  '/sign-pdf': [
    ...pdfPicks,
    ...[...pdfJobs, failingJob].map((input) => ({ ...input, sign: 'type' as const })),
    { label: 'text.pdf, a PDF chosen as the signature picture', files: ['text.pdf'], picture: 'rich.pdf', job: false },
    { label: 'text.pdf, a drawn line', files: ['text.pdf'], sign: 'draw', job: true },
    { label: 'text.pdf, a JPG picture', files: ['text.pdf'], picture: 'pictures/details.jpg', sign: 'picture', job: true },
    { label: 'text.pdf, a PNG picture', files: ['text.pdf'], picture: 'pictures/small.png', sign: 'picture', job: true },
  ],
  // Edit PDF fetches the placer's code and styles at every pick, and qpdf, pdf-lib and its engine in every job, whatever
  // the kinds and how many items (add-edit-pdf, task 5.3): one whiteout, or 100 items of every kind on five pages.
  '/edit-pdf': [
    ...pdfPicks,
    lyingTree,
    ...pdfJobs.map((input) => ({ ...input, expect: 'done' as const })),
    failingJob,
    { label: 'pages-500.pdf, 100 items of every kind on five pages', files: ['pages-500.pdf'], job: true, items: 'many', expect: 'done' },
  ],
  // The details tools (add-details-tools): the same files whatever a file's details, bookmarks or pictures are. A Remove
  // metadata job starts one qpdf per batch of JPG data (named in its design and the Privacy draft); the files are the same.
  '/edit-pdf-metadata': [
    ...pdfPicks,
    ...pdfJobs.map((input) => ({ ...input, expect: 'done' as const })),
    { label: 'grey-only.pdf', files: ['grey-only.pdf'], job: true, expect: 'done' },
    failingJob,
  ],
  '/add-header-footer-to-pdf': [...pdfPicks, ...pdfJobs.map((input) => ({ ...input, expect: 'done' as const })), failingJob],
  '/bates-numbering': [...pdfPicks, ...pdfJobs.map((input) => ({ ...input, expect: 'done' as const })), failingJob],
  '/pdf-bookmarks': [...pdfPicks, ...pdfJobs.map((input) => ({ ...input, expect: 'done' as const })), failingJob],
  '/remove-pdf-metadata': [
    ...pdfPicks,
    ...pdfJobs.map((input) => ({ ...input, expect: 'done' as const })),
    { label: 'compress-scans.pdf (JPGs)', files: ['compress-scans.pdf'], job: true, expect: 'done' },
    failingJob,
  ],
  // Redact PDF fetches the placer at every pick, and qpdf, fflate and PDF.js in every job, whatever the page and how many boxes.
  '/redact-pdf': [...pdfPicks, lyingTree, ...pdfJobs.map((input) => ({ ...input, expect: 'done' as const }))],
  // View PDF has no job: every file is a pick only, and its viewer is fetched whatever the file.
  '/pdf-viewer': [...pdfPicks, lyingTree, failingJob, ...asPicks(pdfJobs)],
  '/protect-pdf': [...pdfPicks, ...pdfJobs],
  '/unlock-pdf': [
    ...pdfPicks,
    ...pdfJobs,
    { label: 'restricted.pdf', files: ['restricted.pdf'], job: true },
  ],
  // Sign with a certificate: node-forge is fetched at every pick; an old .p12, a new one with a password and a file that
  // is no certificate then fetch nothing, and neither what the PDF nor what the certificate holds changes a job's files.
  '/digitally-sign-pdf': [
    ...pdfPicks,
    ...pdfJobs.map((input) => ({ ...input, certificate: 'plain' as const, expect: 'done' as const })),
    { label: 'text.pdf, a PDF chosen as the certificate', files: ['text.pdf'], certificate: 'wrong', job: false },
    { label: 'text.pdf, an old Triple DES certificate file with an EC key', files: ['text.pdf'], certificate: 'old', job: true, expect: 'done' },
  ],
  '/jpg-to-pdf': imageInputs(),
  '/png-to-pdf': imageInputs(),
  '/image-to-pdf': imageInputs(),
  // A WebP, a TIFF, a damaged TIFF, a HEIC, a page too large and a text file: the same files after every pick
  // (add-heic-webp-tiff-to-pdf). A HEIC is refused on the page and never sent to the worker.
  '/scan-to-pdf': imageInputs(),
  '/webp-to-pdf': webpTiffInputs(),
  '/tiff-to-pdf': webpTiffInputs(),
};

function textInputs(): Input[] {
  return [
    { label: 'hindi.txt (letters it cannot write)', files: ['text/hindi.txt'], job: false },
    { label: 'latin1.txt (not UTF-8)', files: ['text/latin1.txt'], job: false },
    { label: 'text.pdf (wrong kind)', files: ['text.pdf'], job: false },
    { label: 'notes.txt', files: ['text/notes.txt'], noThumbnail: true, job: true, expect: 'done' },
    { label: 'notes.md (with a picture and a link)', files: ['text/notes.md'], noThumbnail: true, job: true, expect: 'done' },
  ];
}

function officeInputs(own: string, other: string): Input[] {
  return [
    { label: `${other} (another Office kind)`, files: [`office/${other}`], job: false },
    { label: 'text.pdf (wrong kind)', files: ['text.pdf'], job: false },
    { label: own, files: [`office/${own}`], noThumbnail: true, job: true, expect: 'done' },
  ];
}

function fromPdfInputs(): Input[] {
  return [
    ...pdfPicks,
    ...pdfJobs,
    lyingTree,
    { label: 'multilingual.pdf', files: ['multilingual.pdf'], job: true, expect: 'done' },
    { label: 'scanned.pdf (no text; no new file)', files: ['scanned.pdf'], job: true, expect: 'no-file' },
    { label: 'three pages, page 2 past the bounds (the job fails)', files: [capThree], job: true },
  ];
}

function webpTiffInputs(): Input[] {
  return [
    { label: 'damaged.tif', files: ['webp-tiff/damaged.tif'], job: false },
    { label: 'photo.heic (refused on the page)', files: ['webp-tiff/photo.heic'], job: false },
    { label: 'claim-60000-g4.tif (too large)', files: ['webp-tiff/claim-60000-g4.tif'], job: false },
    { label: 'claim-268mp.webp (too large in pixels, nothing decoded)', files: ['webp-tiff/claim-268mp.webp'], job: false },
    { label: 'text.pdf (wrong kind)', files: ['text.pdf'], job: false },
    { label: 'lossy.webp', files: ['webp-tiff/lossy.webp'], job: true },
    { label: 'three-pages.tif', files: ['webp-tiff/three-pages.tif'], job: true },
    { label: 'jpeg-strips.tif (JPEG strips redrawn by the browser)', files: ['webp-tiff/jpeg-strips.tif'], job: true, expect: 'done' },
    { label: 'small.png (through the shared picture steps)', files: ['pictures/small.png'], job: true, expect: 'done' },
    { label: 'lossy.webp + g4.tif', files: ['webp-tiff/lossy.webp', 'webp-tiff/g4.tif'], job: true },
  ];
}

function imageInputs(): Input[] {
  return [
    { label: 'broken.png', files: ['pictures/broken.png'], job: false },
    { label: 'arithmetic.jpg (unsupported)', files: ['pictures/arithmetic.jpg'], job: false },
    { label: 'text.pdf (wrong kind)', files: ['text.pdf'], job: false },
    { label: 'details.jpg', files: ['pictures/details.jpg'], job: true },
    { label: 'small.png', files: ['pictures/small.png'], job: true },
    { label: 'details.jpg + small.png', files: ['pictures/details.jpg', 'pictures/small.png'], job: true },
    // bound-png-embedding: a PNG read as too large for the picture work budget, and a plain PNG passed through as stored.
    { label: 'a 400 MP PNG header (too large)', files: [pngTooLarge], job: false },
    { label: 'details-rgb.png (passed through)', files: ['pictures/details-rgb.png'], job: true },
  ];
}

const picker = (page: Page) => page.locator('input[type=file]').first();
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * Waits for a phase to end: every expected path received and no request still being answered, then `quietMs`
 * with nothing new. Gives the paths received since `from`, or what has arrived when `limitMs` passes.
 */
async function phase(log: HostLog, from: number, expected: string[], limitMs: number): Promise<string[]> {
  const deadline = Date.now() + limitMs;
  const received = () => log.since(from).map((entry) => `${entry.method} ${entry.path}`);
  while (Date.now() < deadline) {
    const got = received();
    if (expected.every((path) => got.includes(`GET ${path}`)) && log.open() === 0) break;
    await sleep(100);
  }
  for (let seen = log.requests.length; Date.now() < deadline; seen = log.requests.length) {
    await sleep(quietMs);
    if (log.requests.length === seen && log.open() === 0) break;
  }
  return received();
}

/** Everything the page needs before its main button works, given the same way for every input. */
async function getReady(page: Page, slug: string, input: Input): Promise<void> {
  if (slug === '/extract-pdf-pages') await page.getByRole('button', { name: 'Take page 1', exact: true }).click();
  if (slug === '/delete-pdf-pages') await page.getByRole('button', { name: 'Delete page 1', exact: true }).click();
  if (slug === '/add-pages-to-pdf') await page.getByRole('button', { name: 'Blank page after page 1', exact: true }).click();
  if (slug === '/rotate-pdf') await page.getByRole('button', { name: 'Turn page 1 right', exact: true }).click();
  if (slug === '/watermark-pdf') await page.getByRole('textbox', { name: 'Watermark text' }).fill(typedText);
  if (slug === '/add-header-footer-to-pdf') await page.getByRole('textbox', { name: 'Header text' }).fill(typedText);
  if (slug === '/bates-numbering') await page.getByRole('textbox', { name: 'First number, with any letters before it' }).fill(`${typedText}1`);
  if (slug === '/edit-pdf-metadata') await page.getByLabel('Title', { exact: true }).fill(typedText);
  if (slug === '/pdf-bookmarks') await page.getByLabel('New bookmark to page 1', { exact: true }).fill(typedText);
  if (slug === '/resize-pdf' && input.paper === 'letter') await page.getByRole('radio', { name: 'Letter, 8.5 by 11 inches', exact: true }).check();
  if (slug === '/protect-pdf') {
    await page.getByLabel('New password', { exact: true }).fill(newPassword);
    await page.getByLabel('Type the new password again', { exact: true }).fill(newPassword);
  }
  if (slug === '/sign-pdf' && input.sign === 'type') await page.getByRole('textbox', { name: 'Your name' }).fill(typedName);
  // Edit PDF: one whiteout on page 1, or 100 items of every kind, twenty a page on pages 1 to 5, each text with words.
  if (slug === '/edit-pdf') {
    const kinds = ['whiteout', 'highlight', 'rectangle', 'line', 'text'] as const;
    const count = input.items === 'many' ? 100 : 1;
    for (let n = 0; n < count; n += 1) {
      if (n > 0 && n % 20 === 0) {
        const pageField = page.getByRole('textbox', { name: 'Page' });
        await pageField.fill(String(n / 20 + 1));
        await pageField.press('Enter');
        await expect(page.getByRole('img', { name: new RegExp(`^Page ${n / 20 + 1} of `) })).toBeVisible({ timeout: 30_000 });
      }
      const kind = count === 1 ? 'whiteout' : kinds[n % kinds.length]!;
      await page.getByRole('combobox', { name: 'What to add' }).selectOption(kind);
      await page.getByRole('button', { name: 'Add to this page' }).click();
      await expect(page.locator('.pp-box')).toHaveCount((n % 20) + 1);
      if (kind === 'text') await page.getByRole('textbox', { name: 'Words' }).fill(typedText);
    }
  }
  if (slug === '/redact-pdf') {
    await page.getByRole('button', { name: 'Add a box to this page' }).click();
    await expect(page.locator('.pp-box')).toHaveCount(1);
  }
  // Fill a form: the first check box ticked, else the first text field typed in, the same for every form.
  if (slug === '/fill-pdf-form' && input.boxes) {
    await page.getByLabel('centred', { exact: true }).fill(typedText);
    await page.getByLabel('comb', { exact: true }).fill('AB1');
    await page.getByLabel('lines', { exact: true }).fill(`${typedText} ${typedText} ${typedText}`);
  } else if (slug === '/fill-pdf-form') {
    const box = page.locator('astro-island input[type=checkbox]').first();
    if ((await box.count()) > 0) await box.check();
    else await page.locator('astro-island input[type=text]').first().fill(typedText);
  }
  if (slug === '/sign-pdf' && input.sign === 'draw') {
    await page.getByRole('radio', { name: 'Draw it', exact: true }).check();
    const pad = page.getByRole('img', { name: 'Draw your signature' });
    await pad.scrollIntoViewIfNeeded();
    const box = (await pad.boundingBox())!;
    await page.mouse.move(box.x + 0.1 * box.width, box.y + 0.5 * box.height);
    await page.mouse.down();
    await page.mouse.move(box.x + 0.9 * box.width, box.y + 0.5 * box.height, { steps: 8 });
    await page.mouse.up();
  }
}

/** A fixture picked under a unique, long name, so every input's name and stem are secrets no site file can hold. */
let pickCount = 0;
function asPicked(name: string): { name: string; mimeType: string; buffer: Buffer } {
  const base = basename(name);
  const type = base.endsWith('.png')
    ? 'image/png'
    : base.endsWith('.jpg')
      ? 'image/jpeg'
      : base.endsWith('.webp')
        ? 'image/webp'
        : base.endsWith('.tif')
          ? 'image/tiff'
          : base.endsWith('.heic')
            ? 'image/heic'
            : /\.(txt|md)$/.test(base)
              ? 'text/plain'
              : 'application/pdf';
  pickCount += 1;
  return { name: `qz7pick${pickCount}x${base}`, mimeType: type, buffer: readFileSync(fixture(name)) };
}

/** What a pick shows once it has been read: a thumbnail, a file it cannot read (in the shared words or a tool's own, as Flatten PDF and Text to PDF have), a password field, or the picker saying why. */
const pickShown = (page: Page) =>
  page
    .locator('astro-island img')
    .or(page.getByText(/Damaged and cannot be read|Saved in a way this tool cannot read|Not saved in a way this tool can read|Cannot be flattened by this tool|Cannot be filled in by this tool|Too large to convert|Cannot be read in this browser|Holds characters this tool cannot write yet|Too many parts to check/))
    .or(page.getByLabel(/^Password for /))
    .or(page.getByRole('status').filter({ hasText: /is not a|is a HEIC photo/ }))
    .or(page.locator('p:not([role=status])', { hasText: /is already .+ or smaller, so there is nothing to do here/ }))
    .first();

type Run = { record: InputRecord; problems: string[] };

/** Runs one input in a fresh browser and gives what the host received in each phase and between them, and any no-upload problem. */
async function runInput(browser: Browser, log: HostLog, slug: string, input: Input, slowMode = false): Promise<Run> {
  const entry = findPage(tools, slug.slice(1))!;
  const words = pageWords(entry.tool, entry.page)!;
  const files = toolFiles(entry.tool.id);
  const limit = slowMode ? 60_000 : 30_000;
  const context = await browser.newContext({ baseURL: log.origin, viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  await watchPolicy(context);
  const page = await context.newPage();
  const record: InputRecord = { label: input.label, phases: [], gaps: [] };
  // Each phase's record, then what arrived after it and before the next phase began, which must be nothing.
  let phaseEnd = 0;
  let lastPhase = '';
  const begin = () => {
    const from = log.mark();
    if (lastPhase) record.gaps.push({ after: lastPhase, got: log.since(phaseEnd, from).map((each) => `${each.method} ${each.path}`) });
    return from;
  };
  const end = async (what: string, from: number, expected: string[]) => {
    record.phases.push({ what, expected: expected.map((path) => `GET ${path}`), got: await phase(log, from, expected, limit) });
    phaseEnd = log.mark();
    lastPhase = what;
  };
  try {
    await page.goto(slug);
    await page.waitForLoadState('networkidle');
    await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
    const seen = watch(context, page);
    const picked = input.files.map(asPicked);

    let from = begin();
    await picker(page).setInputFiles(picked);
    // Read only once the pick has shown its outcome, so nothing it asks for later is missed.
    await expect(input.noThumbnail ? page.locator('astro-island ol > li', { hasText: /\d pages?, |\d (bytes|KB)$/ }) : pickShown(page)).toBeVisible({ timeout: limit });
    await end('the pick', from, files.pick);

    if (input.held) {
      // Held from the pick: the main button is unavailable, says why, and pressing it starts no job.
      const main = page.getByRole('button', { name: words.actionLabel });
      await expect(main).toHaveAttribute('aria-disabled', 'true');
      await expect(main).toHaveAccessibleDescription(/is already .+ or smaller, so there is nothing to do here/);
      await expect(page.getByLabel(/^Password for /)).toHaveCount(0);
      from = begin();
      await main.focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('p[class*=progressLine]')).toHaveCount(0);
      await end('the held main button', from, []);
    }

    if (input.password) {
      const field = page.getByLabel(/^Password for /);
      await expect(field).toBeVisible({ timeout: limit });
      from = begin();
      await field.fill(input.password);
      await page.keyboard.press('Enter');
      await expect(field).toHaveCount(0, { timeout: limit });
      await end('the password', from, []);
    }

    let picture: { name: string } | undefined;
    if (input.picture) {
      await page.getByRole('radio', { name: 'Use a picture of it', exact: true }).check();
      from = begin();
      const chosen = asPicked(input.picture);
      picture = chosen;
      await page.getByLabel(/^Choose (a|another) picture$/).setInputFiles(chosen);
      // Read and ready, or refused by its first bytes: either way the field has answered.
      await expect(page.getByLabel(/^Choose another picture$/).or(page.locator('p:not([role=status])', { hasText: /is not a JPG or PNG/ })).first()).toBeVisible({ timeout: limit });
      await end('the signature picture', from, []);
    }

    if (input.certificate) {
      from = begin();
      await page.getByLabel('Choose a certificate file', { exact: true }).setInputFiles({ name: 'qz7certificate.p12', mimeType: 'application/x-pkcs12', buffer: Buffer.from(certificates[input.certificate]) });
      if (input.certificate !== 'wrong') {
        await page.getByLabel(/^Password for qz7certificate/).fill(certificatePassword);
        await page.keyboard.press('Enter');
      }
      await expect(page.locator('p:not([role=status])', { hasText: /signs as Qz7 Example|could not be read/ })).toBeVisible({ timeout: limit });
      await end('the certificate', from, []);
    }

    if (input.job) {
      await getReady(page, slug, input);
      const main = page.getByRole('button', { name: words.actionLabel });
      await expect(main).not.toHaveAttribute('aria-disabled', 'true', { timeout: limit });
      from = begin();
      await main.click();
      // A page that sets a target measures its result against it: its own headings in place of the done heading.
      const target = pageTarget(words, entry.page.preset);
      const done = target ? underHeading(target) : words.doneHeading;
      const endings =
        input.expect === 'done'
          ? [done]
          : input.expect === 'no-file'
            ? [words.noSmaller!.heading]
            : input.expect === 'over'
              ? [overHeading(target!)]
              : [done, ...(target ? [overHeading(target)] : []), words.failedHeading, ...(words.noSmaller ? [words.noSmaller.heading] : [])];
      await expect(page.getByRole('heading').filter({ hasText: new RegExp(`^(${endings.map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})$`) })).toBeVisible({ timeout: 120_000 });
      await end('the main button', from, files.job);
    }

    // Nothing more arrives after the last phase.
    await sleep(quietMs);
    record.gaps.push({ after: lastPhase, got: log.since(phaseEnd).map((each) => `${each.method} ${each.path}`) });

    // Every request passes the no-upload watcher, with every name picked, its stem, the passwords and anything typed as secrets.
    const names = [...picked.map((file) => file.name), ...(picture ? [picture.name] : [])];
    const stems = names.map((name) => name.replace(/\.[a-z]+$/, ''));
    const secrets = [...names, ...stems, password, typedName, typedText, newPassword, ...(input.certificate ? ['qz7certificate', certificatePassword, 'Qz7 Example'] : [])];
    await headersRead(seen);
    return { record, problems: violations(seen, log.origin, secrets, files.all).map((problem) => `${slug}, ${input.label}: ${problem}`) };
  } finally {
    await context.close();
  }
}

/** The inputs to run: job inputs count as pick inputs too, and an input listed twice runs once. */
function uniqueInputs(list: Input[]): Input[] {
  const seen = new Set<string>();
  return list.filter((input) => {
    const key = JSON.stringify(input);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

test.describe('what the host sees of a file @desktop', () => {
  let log: HostLog;
  // The stand-in host serves the build of the project running these tests: dist/, or dist-all/ for held pages (hold-phase-2-tools).
  test.beforeAll(async () => {
    log = await startHostLog(join(dirname(fileURLToPath(import.meta.url)), '../..', buildFolder(test.info())));
  });
  test.afterAll(async () => {
    await log.close();
  });

  test('every tool page has inputs listed', () => {
    expect(widgetPages.filter((slug) => !inputs[slug])).toEqual([]);
  });

  for (const slug of widgetPages) {
    test(`${slug}: the same files after every pick and every job`, heldTagFor(slug), async ({ browser }) => {
      const list = inputs[slug];
      expect(list, `${slug} has no inputs in uniform-requests.spec.ts`).toBeDefined();
      test.setTimeout(30_000 + 40_000 * list!.length);
      const problems: string[] = [];
      const records: InputRecord[] = [];
      for (const input of uniqueInputs(list!)) {
        const { record, problems: noUpload } = await runInput(browser, log, slug, input);
        records.push(record);
        problems.push(...noUpload, ...recordProblems(slug, record));
      }
      for (const what of ['the pick', 'the main button']) problems.push(...acrossInputs(slug, records, what));
      expect(problems).toEqual([]);
    });
  }

  test.describe('with PDF.js held back past the thumbnail limit', () => {
    test.beforeEach(() => log.setSlow(true));
    test.afterEach(() => log.setSlow(false));

    for (const [left, right] of [
      [
        { label: 'text.pdf', files: ['text.pdf'], job: false },
        { label: 'damaged-xref.pdf', files: ['damaged-xref.pdf'], job: false },
      ],
      [
        { label: 'one file', files: ['text.pdf'], job: false },
        { label: 'three files', files: ['text.pdf', 'rich.pdf', 'images.pdf'], job: false },
      ],
      // The early listing estimate turns the crafted file away before PDF.js's files arrive (fix-listing-estimate,
      // stage 1, privacy): still the same files, each once.
      [
        { label: 'text.pdf', files: ['text.pdf'], job: false },
        { label: 'compress-json-bomb.pdf', files: ['compress-json-bomb.pdf'], job: false },
      ],
    ] as [Input, Input][]) {
      test(`/merge-pdf: ${left.label} and ${right.label} ask for the same files, each once`, async ({ browser }) => {
        test.setTimeout(180_000);
        const problems: string[] = [];
        const records: InputRecord[] = [];
        for (const input of [left, right]) {
          const { record, problems: noUpload } = await runInput(browser, log, '/merge-pdf', input, true);
          records.push(record);
          problems.push(...noUpload, ...recordProblems('/merge-pdf', record));
        }
        problems.push(...acrossInputs('/merge-pdf', records, 'the pick'));
        expect(problems).toEqual([]);
      });
    }

    // Edit PDF also fetches the placer's code and styles at the pick (add-edit-pdf, task 5.3): the same files, PDF.js held back.
    test('/edit-pdf: text.pdf and damaged-xref.pdf ask for the same files, each once, the placer among them', heldTag('edit-pdf'), async ({ browser }) => {
      test.setTimeout(180_000);
      const problems: string[] = [];
      const records: InputRecord[] = [];
      for (const input of [
        { label: 'text.pdf', files: ['text.pdf'], job: false },
        { label: 'damaged-xref.pdf', files: ['damaged-xref.pdf'], job: false },
      ] as Input[]) {
        const { record, problems: noUpload } = await runInput(browser, log, '/edit-pdf', input, true);
        records.push(record);
        problems.push(...noUpload, ...recordProblems('/edit-pdf', record));
      }
      problems.push(...acrossInputs('/edit-pdf', records, 'the pick'));
      expect(records[0]!.phases[0]!.got.some((line) => /\/PagePlacer\.[A-Za-z0-9_-]{8}\.css$/.test(line))).toBe(true);
      expect(problems).toEqual([]);
    });

    test('/merge-pdf: a pick of the wrong kind says "Getting ready" with Remove, then says why, with focus following', async ({ browser }) => {
      test.setTimeout(90_000);
      const context = await browser.newContext({ baseURL: log.origin, viewport: { width: 1280, height: 800 } });
      await watchPolicy(context);
      const page = await context.newPage();
      try {
        await page.goto('/merge-pdf');
        await page.waitForLoadState('networkidle');
        await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
        await picker(page).setInputFiles({ name: 'notes.docx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK\u0003\u0004 not a PDF') });
        const line = page.locator('astro-island p[tabindex="-1"]');
        await expect(line).toHaveText('notes.docx, Getting ready');
        await expect(line).toBeFocused();
        const remove = page.getByRole('button', { name: 'Remove notes.docx' });
        await expect(remove).toBeVisible();
        await page.keyboard.press('Tab');
        await expect(remove).toBeFocused();
        // Once PDF.js's files have arrived, the picker comes back and says why, and focus is on it.
        await expect(picker(page)).toBeFocused({ timeout: 40_000 });
        await expect(page.getByRole('status').filter({ hasText: 'notes.docx' })).toContainText('notes.docx', { timeout: 5000 });
        await expect(line).toHaveCount(0);
      } finally {
        await context.close();
      }
    });

    test('/merge-pdf: Remove during that wait goes back to the picker at once, saying nothing', async ({ browser }) => {
      test.setTimeout(60_000);
      const context = await browser.newContext({ baseURL: log.origin, viewport: { width: 1280, height: 800 } });
      await watchPolicy(context);
      const page = await context.newPage();
      try {
        await page.goto('/merge-pdf');
        await page.waitForLoadState('networkidle');
        await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
        await picker(page).setInputFiles({ name: 'notes.docx', mimeType: 'application/octet-stream', buffer: Buffer.from('not a PDF') });
        await page.getByRole('button', { name: 'Remove notes.docx' }).click();
        await expect(picker(page)).toBeFocused({ timeout: 2000 });
        await expect(page.getByText('notes.docx')).toHaveCount(0);
      } finally {
        await context.close();
      }
    });
  });
});

// Kept at the end: what the README says about the fixtures used here, read once so a renamed fixture fails loudly.
test('the fixtures this spec uses exist @desktop', () => {
  for (const name of new Set(Object.values(inputs).flatMap((list) => list.flatMap((input) => [...input.files, ...(input.picture ? [input.picture] : [])])))) {
    expect(() => readFileSync(fixture(name)), name).not.toThrow();
  }
});
