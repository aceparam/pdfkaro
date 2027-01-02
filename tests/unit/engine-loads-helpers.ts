// Shared by the engine-loads tests: runs one engine's reading, picture reading and job against every file in
// tests/fixtures/ with a `tools` that records what is asked for, and gives back each step that asked for a
// library outside the set the engine declares (`loads` in src/engines/types.ts), with a row for each step.
// The engines are split over four test files, by their place in the sorted list (`shard`), so that Vitest runs them
// side by side and a new engine lands in one without anyone listing it. Hand-balanced lists ran about 70 s each;
// by index the slowest file takes about 90 s, which is kept for the simpler rule.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EngineModule, EngineTools, InspectOutcome, LibraryName } from '../../src/engines/types';
import { libraryOf, libraryOrder } from '../../src/workers/libraries';
import { isInspectOutcome } from '../../src/workers/messages';
import { declared, splitWalked } from '../../src/workers/worker-core';
import { certificateLibrary } from '../../src/workers/certificates';
import { certificatePassword, packed, person } from '../certificates';
import { nodeDecryptAesCbc } from './listing-estimate-helpers';
import { ocrFromDisk } from './ocr-helpers';
import { makeQpdf } from './stamp-helpers';
import { tools as drawingTools } from './thumbnail-helpers';


const fixtureDir = join(__dirname, '../fixtures');
const pictureDir = join(fixtureDir, 'pictures');
export const pdfFixtures = readdirSync(fixtureDir).filter((name) => name.endsWith('.pdf')).sort();
const pictureFixtures = readdirSync(pictureDir).filter((name) => /\.(jpe?g|png|tif)$/.test(name)).sort();
// WebP and TIFF to PDF also gets every file in webp-tiff/ (HEIC included, though its page never sends one).
const webpTiffDir = join(fixtureDir, 'webp-tiff');
const webpTiffFixtures = readdirSync(webpTiffDir).sort();
// Text and Markdown to PDF gets the text files, and every PDF as a file that is not text.
const textDir = join(fixtureDir, 'text');
const textFixtures = readdirSync(textDir).sort();
// The Office converters and the web page one get every file in office/, their own kind and the others'; and every PDF.
const officeDir = join(fixtureDir, 'office');
const officeFixtures = readdirSync(officeDir).sort();
/** The tools that take a file that is not a PDF, so their qpdf, where they load one, never opens the visitor's file. */
export const takesNoPdf: ReadonlySet<string> = new Set(['images-to-pdf', 'webp-tiff-to-pdf', 'scan-to-pdf', 'text-to-pdf', 'word-to-pdf', 'excel-to-pdf', 'powerpoint-to-pdf', 'web-page-to-pdf']);
const takesOffice: ReadonlySet<string> = new Set(['word-to-pdf', 'excel-to-pdf', 'powerpoint-to-pdf', 'web-page-to-pdf']);
const read = (dir: string, name: string) => new Uint8Array(readFileSync(join(dir, name)));
const password = 'open-sesame';
const withPassword = new Set(['password.pdf', 'compress-password.pdf']);

export const engineIds = readdirSync(join(__dirname, '../../src/engines/tools'))
  .filter((name) => name.endsWith('.ts'))
  .map((name) => name.replace(/\.ts$/, ''))
  .sort();

/** The full set of libraries, from disk, as the engine tests give them; the worker gives the same keys. */
// The browser's decompressor is an `'always'` key, as the worker gives it (fix-listing-estimate).
export const allTools: EngineTools = {
  ...drawingTools,
  qpdf: makeQpdf,
  pdfjsGuard: async () => (drawing: Promise<unknown>) => drawing,
  inflateStream: async () => ({ start: () => new DecompressionStream('deflate') }),
  decryptAesCbc: async () => ({ decrypt: nodeDecryptAesCbc }),
  ocr: async () => ocrFromDisk(),
  certificates: async () => ({ certificateLibrary }),
};

let madeCertificate: Uint8Array | undefined;
/** A made-up person's certificate file, made once with openssl when a job first needs it. */
function certificateFile(): Uint8Array {
  if (!madeCertificate) {
    person('loads');
    madeCertificate = packed('loads');
  }
  return madeCertificate;
}

/** A `tools` that records the library behind each key asked for. Unknown keys are recorded as themselves. */
function recording(): { tools: EngineTools; asked: Set<string> } {
  const asked = new Set<string>();
  const tools = new Proxy(allTools, {
    get(target, key) {
      if (typeof key !== 'string') return undefined;
      const library = libraryOf(key);
      return async () => {
        asked.add(library ?? `unknown key ${key}`);
        const make = target[key];
        if (!make) throw new Error(`no ${key} in the test's tools`);
        return make();
      };
    },
  });
  return { tools, asked };
}

/** The libraries asked for that a step did not declare; `'always'` keys are allowed everywhere. */
const undeclared = (asked: Set<string>, declared: readonly LibraryName[]) =>
  [...asked].filter((library) => library !== 'always' && !(declared as readonly string[]).includes(library));

/** One changed answer for a form's first field that can be filled, or none (Fill a form; the job then refuses it). */
function formAnswers(outcome: InspectOutcome | undefined): Record<string, unknown> {
  if (outcome?.kind !== 'ready' || !outcome.fields) return {};
  const at = outcome.fields.findIndex((field) => field.kind !== 'left');
  const field = outcome.fields[at];
  if (!field || field.kind === 'left') return { answers: [], fieldCount: outcome.fields.length, formKey: outcome.formKey };
  const value = field.kind === 'text' ? 'Filled' : field.kind === 'check' ? !field.checked : field.chosen === 0 ? field.choices.length - 1 : 0;
  return { answers: [[at, value]], fieldCount: outcome.fields.length, formKey: outcome.formKey };
}

/** Whether a tool's job needs two files: these tests give it a second one. */
export const takesTwo = (id: string): boolean => id === 'merge-pdf' || id === 'interleave-pdf' || id === 'compare-pdf';

/** A valid option set for each tool's job, from the page count its reading gave (1 when it gave none), and for a form tool its reading. */
export const options: Record<string, (pages: number, outcome?: InspectOutcome) => Record<string, unknown>> = {
  'merge-pdf': () => ({}),
  'split-pdf': () => ({ cuts: [] }),
  'extract-pdf-pages': () => ({ pages: [1] }),
  'delete-pdf-pages': () => ({ pages: [1] }),
  'rearrange-pdf-pages': (pages) => ({ order: Array.from({ length: pages }, (_, index) => pages - index) }),
  'rotate-pdf': () => ({ turns: { all: 1, pages: [] } }),
  'crop-pdf': () => ({}),
  'resize-pdf': () => ({ paper: 'letter' }),
  'add-blank-pages': () => ({ first: 'no', after: [1] }),
  'pages-per-sheet': () => ({ count: '2', paper: 'a4' }),
  'pdf-booklet': () => ({ paper: 'a4' }),
  'interleave-pdf': () => ({ second: 'last-first' }),
  'compress-pdf': () => ({}),
  'compress-to-target': () => ({ target: '100kb' }),
  'grayscale-pdf': () => ({}),
  'repair-pdf': () => ({}),
  'flatten-pdf': () => ({}),
  'fill-pdf-form': (_, outcome) => formAnswers(outcome),
  'pdf-to-images': () => ({ format: 'jpg' }),
  'pdf-to-text': () => ({}),
  'ocr-pdf': () => ({ language: 'english' }),
  'extract-images': () => ({}),
  'pdf-to-markdown': () => ({}),
  'pdf-info': () => ({}),
  'compare-pdf': () => ({}),
  'text-to-pdf': () => ({ format: 'markdown', paper: 'a4' }),
  'add-page-numbers': () => ({ position: 'bottom-centre' }),
  'watermark-pdf': () => ({ text: 'DRAFT' }),
  'sign-pdf': () => ({ source: 'type', name: 'Ann Lee', page: 'last', position: 'bottom-right' }),
  // One whiteout and one text 7 points square on page 1, inside the smallest page of the set (32 by 8 points).
  'edit-pdf': () => ({ places: [{ page: 1, left: 100, top: 100, width: 700, height: 700 }, { page: 1, left: 100, top: 100, width: 700, height: 700 }], items: [{ kind: 'whiteout' }, { kind: 'text', text: 'Edited' }] }),
  'edit-metadata': (_, outcome) => formAnswers(outcome),
  'header-footer': () => ({ where: 'both', header: 'Top', headerPlace: 'left', footer: 'Foot', footerPlace: 'right' }),
  'bates-numbering': () => ({ first: 'ABC001', position: 'bottom-right' }),
  'edit-bookmarks': (_, outcome) => formAnswers(outcome),
  'remove-metadata': () => ({}),
  // A box inside the smallest page of the set (32 by 8 points).
  'redact-pdf': () => ({ places: [{ page: 1, left: 100, top: 100, width: 600, height: 600 }] }),
  'pdf-viewer': () => ({}),
  'protect-pdf': () => ({ newPassword: 'a new one' }),
  'unlock-pdf': () => ({}),
  'certificate-sign': () => ({ certificate: { bytes: certificateFile().slice(), password: certificatePassword } }),
  'images-to-pdf': () => ({}),
  'webp-tiff-to-pdf': () => ({}),
  'scan-to-pdf': () => ({ look: 'black-white' }),
  'word-to-pdf': () => ({}),
  'excel-to-pdf': () => ({}),
  'powerpoint-to-pdf': () => ({}),
  'web-page-to-pdf': () => ({ paper: 'a4' }),
  'pdf-to-word': () => ({}),
  'pdf-to-excel': () => ({}),
  'pdf-to-powerpoint': () => ({}),
};

export type Row = { engine: string; step: string; input: string; asked: string[]; outcome: string };

async function step(rows: Row[], engine: string, name: string, input: string, declared: readonly LibraryName[], body: (tools: EngineTools) => Promise<string>): Promise<string[]> {
  const { tools, asked } = recording();
  let outcome: string;
  try {
    outcome = await body(tools);
  } catch (error) {
    outcome = `failed (${error instanceof Error ? error.name : 'thrown'})`;
  }
  rows.push({ engine, step: name, input, asked: libraryOrder.filter((library) => asked.has(library)), outcome });
  return undeclared(asked, declared).map((library) => `${engine} ${name} ${input}: asked for ${library}, declared [${declared.join(', ')}]`);
}

const runOutcome = (outputs: Uint8Array[]) => (outputs.length === 0 ? 'no new file' : `${outputs.length} file${outputs.length === 1 ? '' : 's'}`);

/** Runs every step of engine `id` against every fixture. Gives the steps that broke its declaration, and every row. */
export async function checkEngine(id: string): Promise<{ problems: string[]; rows: Row[] }> {
  const rows: Row[] = [];
  const engine = (await import(`../../src/engines/tools/${id}.ts`)) as EngineModule;
  const problems: string[] = [];
  const pictureTool = engine.thumbnails === 'picture';
  const inputs = [
    ...(id === 'webp-tiff-to-pdf' ? webpTiffFixtures.map((name) => ({ dir: webpTiffDir, name })) : []),
    ...(id === 'text-to-pdf' ? textFixtures.map((name) => ({ dir: textDir, name })) : []),
    ...(takesOffice.has(id) ? officeFixtures.map((name) => ({ dir: officeDir, name })) : []),
    ...(pictureTool ? pictureFixtures.map((name) => ({ dir: pictureDir, name })) : []),
    ...pdfFixtures.map((name) => ({ dir: fixtureDir, name })),
  ];
  for (const { dir, name } of inputs) {
    const bytes = read(dir, name);
    const given = withPassword.has(name) ? password : undefined;
    let pages = 1;
    let readOutcome: InspectOutcome | undefined;
    // Every reading outcome passes the worker's own check before it would be posted (add-form-fields, task 2.2): its
    // exact shape within the limits, and declared by the engine. A tool with no reader posts ready with 0 pages.
    // The walked page ids (fix-page-tree-counts) are taken off first, as the worker takes them off before its check.
    const passesCheck = (read: InspectOutcome, input: string) => {
      const { outcome } = splitWalked(read);
      if (!isInspectOutcome(outcome) || !declared(engine, outcome)) problems.push(`${id} inspect ${input}: the worker's check refuses ${JSON.stringify(outcome)}`);
    };
    if (engine.inspect) {
      problems.push(
        ...(await step(rows, id, 'inspect', name, engine.loads.read, async (tools) => {
          const outcome = await engine.inspect!(bytes.slice(), undefined, tools);
          passesCheck(outcome, name);
          return outcome.kind;
        })),
      );
      problems.push(
        ...(await step(rows, id, 'inspect', `${name}${given ? ' with its password' : ''}`, engine.loads.read, async (tools) => {
          const outcome = await engine.inspect!(bytes.slice(), given, tools);
          passesCheck(outcome, `${name} with its password`);
          if (outcome.kind === 'ready') pages = Math.max(1, outcome.pages);
          readOutcome = outcome;
          return outcome.kind;
        })),
      );
    } else {
      passesCheck({ kind: 'ready', pages: 0 }, name);
    }
    const files = takesTwo(id) ? [bytes.slice(), read(fixtureDir, 'text.pdf')] : [bytes.slice()];
    const passwords = takesTwo(id) ? [given, undefined] : [given];
    problems.push(...(await step(rows, id, 'run', name, engine.loads.job, async (tools) => runOutcome(await engine.run(files, { ...options[id]!(pages, readOutcome), passwords }, () => {}, tools)))));
  }
  if (engine.inspectPicture) {
    for (const { dir, name } of [...pictureFixtures.map((each) => ({ dir: pictureDir, name: each })), ...pdfFixtures.map((each) => ({ dir: fixtureDir, name: each }))]) {
      const bytes = read(dir, name);
      problems.push(...(await step(rows, id, 'inspectPicture', name, engine.loads.read, async (tools) => (await engine.inspectPicture!('picture', bytes, tools)).kind)));
    }
  }
  if (engine.inspectCertificate) {
    // The certificate itself, and files that are not one: the library is asked for whatever the file holds.
    const inputs = [{ name: 'a certificate', bytes: certificateFile().slice() }, ...pdfFixtures.slice(0, 3).map((name) => ({ name, bytes: read(fixtureDir, name) }))];
    for (const { name, bytes } of inputs) {
      problems.push(...(await step(rows, id, 'inspectCertificate', name, engine.loads.read, async (tools) => (await engine.inspectCertificate!(bytes, certificatePassword, tools, Date.now())).kind)));
    }
  }
  if (id === 'sign-pdf') {
    // The other two ways, on one file: a drawing, and every picture.
    const text = read(fixtureDir, 'text.pdf');
    const base = { page: 'last', position: 'bottom-right', passwords: [undefined] };
    problems.push(...(await step(rows, id, 'run', 'text.pdf, drawn', engine.loads.job, async (tools) => runOutcome(await engine.run([text.slice()], { ...base, source: 'draw', drawing: [[100, 50, 900, 50]] }, () => {}, tools)))));
    for (const name of pictureFixtures) {
      const picture = read(pictureDir, name);
      problems.push(...(await step(rows, id, 'run', `text.pdf, picture ${name}`, engine.loads.job, async (tools) => runOutcome(await engine.run([text.slice()], { ...base, source: 'picture', picture }, () => {}, tools)))));
    }
  }
  return { problems, rows };
}

/** Writes the rows to `${ENGINE_LOADS_REPORT}.<name>.json` when that variable is set. */
export function report(name: string, rows: Row[]): void {
  const target = process.env.ENGINE_LOADS_REPORT;
  if (target) writeFileSync(`${target}.${name}.json`, JSON.stringify(rows, null, 1));
}

/** The engines of one of the four engine-loads files: every fourth, from `index`. */
export const shard = (index: number) => engineIds.filter((_, place) => place % 4 === index);
