// Each tool's exact list of the site's files that may load after a pick, built from the build itself: the files
// every tool page fetches after a pick, the tool's engine and everything its file statically imports, and the
// files of each library the engine declares (`loads` in src/engines/types.ts), its thumbnail code included
// (`drawSet` in src/workers/libraries.ts), and for a tool with a placement the page placer's code and styles, which the
// workspace loads at every pick (add-page-placement, add-edit-pdf). One source for the no-upload test of every tool, and for what each
// phase of uniform-requests.spec.ts expects.

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { EngineModule, LibraryName } from '../../src/engines/types';
import { tools } from '../../src/tools/registry';
import { drawSet, inOrder } from '../../src/workers/libraries';
import { currentBuildFolder } from './build-folder';

const here = dirname(fileURLToPath(import.meta.url));
/**
 * The built files' folder for a build folder: by default the running test's build (dist/ for the published build, dist-all/
 * for the full test build, hold-phase-2-tools), or dist-harness/ (add-page-placement).
 */
const assetsOf = (root: string = currentBuildFolder()) => join(here, '../..', root, '_astro');

/** Every engine in src/engines/tools/, by tool id, read once when this file loads: a new engine is found without a list. */
const engineDir = join(here, '../../src/engines/tools');
const engines: Record<string, Pick<EngineModule, 'loads' | 'thumbnails'>> = Object.fromEntries(
  await Promise.all(
    readdirSync(engineDir)
      .filter((name) => name.endsWith('.ts'))
      .map(async (name) => [name.replace(/\.ts$/, ''), (await import(pathToFileURL(join(engineDir, name)).href)) as EngineModule] as const),
  ),
);

const hash = '[A-Za-z0-9_-]{8}';

/** The built files of each library: what the worker's `libraries` loads for it. */
export const libraryFiles: Record<LibraryName, RegExp> = {
  qpdf: new RegExp(`^qpdf-${hash}\\.(js|wasm)$`),
  fflate: new RegExp(`^fflate-${hash}\\.js$`),
  pdflib: new RegExp(`^pdflib-${hash}\\.js$`),
  pdfjs: new RegExp(`^(pdf-${hash}\\.js|pdf\\.worker\\.min-${hash}\\.mjs|pdfjs-data-${hash}\\.js|thumbnail-${hash}\\.js)$`),
  pictureThumbnail: new RegExp(`^picture-thumbnail-${hash}\\.js$`),
  ocr: new RegExp(`^(ocr-${hash}\\.js|tesseract-core-simd-lstm-${hash}\\.(js|wasm))$`),
  certificates: new RegExp(`^certificates-${hash}\\.js$`),
};

/**
 * The data an OCR job asks for beside its libraries: that of the language the visitor picked, whatever the file (add-ocr).
 * English, the page's own first choice, unless a test picks another.
 */
export const ocrData = (names: readonly string[] = ['eng']) => names.map((name) => new RegExp(`^ocr-${name}-${hash}\\.js$`));

/** The files every tool page fetches after a pick: the workspace, a copy of the picker's styles, and the worker. */
export const sharedFiles = new RegExp(`^(ToolWorkspace\\.${hash}\\.js|FilePicker\\.${hash}\\.css|tool\\.worker-${hash}\\.js)$`);

/** The page placer's code and styles, fetched at every pick by a tool with a placement. */
export const placerFiles = new RegExp(`^PagePlacer\\.${hash}\\.(js|css)$`);
/** The page viewer's code and styles, fetched at every pick by a tool whose words say `viewer` (View PDF). */
export const viewerFiles = new RegExp(`^PageViewer\\.${hash}\\.(js|css)$`);
/** The tools with a placement, by id, read from the registry. */
const placementTools = new Set(tools.filter((tool) => tool.widget?.options?.some((option) => option.kind === 'placement')).map((tool) => tool.id));

/** The built files of a build folder (dist/ by default). */
export const built = (root?: string) => readdirSync(assetsOf(root));
const address = (name: string) => `/_astro/${name}`;

/** The files a built file statically imports, and theirs, itself included. */
export function staticClosure(name: string, files: string[], root?: string): Set<string> {
  const seen = new Set([name]);
  const queue = [name];
  while (queue.length > 0) {
    const source = readFileSync(join(assetsOf(root), queue.shift()!), 'utf8');
    for (const match of source.matchAll(/(?:from|import)\s*["'`]\.\/([^"'`]+)["'`]/g)) {
      const next = match[1]!;
      if (seen.has(next) || !files.includes(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen;
}

function engineFor(toolId: string): Pick<EngineModule, 'loads' | 'thumbnails'> {
  const engine = engines[toolId];
  if (!engine) throw new Error(`No engine file for ${toolId} in src/engines/tools/.`);
  return engine;
}

/** The files of these libraries, with what each statically imports, as addresses. */
export function filesOf(names: readonly LibraryName[], files: string[], root?: string): Set<string> {
  const out = new Set<string>();
  for (const name of inOrder(names)) {
    const matched = files.filter((file) => libraryFiles[name].test(file));
    if (matched.length === 0) throw new Error(`No built file for the ${name} library.`);
    for (const file of matched) for (const each of staticClosure(file, files, root)) out.add(each);
  }
  return out;
}

export type ToolFiles = {
  /** Every file the tool's page may fetch after a pick, as addresses: the no-upload test's list. */
  all: string[];
  /** What the pick fetches: the shared files, the engine and its imports, the reading libraries and the thumbnail code. */
  pick: string[];
  /** What the main button fetches on top: the job's libraries not already fetched at the pick. */
  job: string[];
};

/** The tool's files, read from the running test's build (or `root`). */
export function toolFiles(toolId: string, root?: string, ocrNames?: readonly string[]): ToolFiles {
  const files = built(root);
  const engine = engineFor(toolId);
  const chunk = files.find((name) => new RegExp(`^${toolId}-${hash}\\.js$`).test(name));
  if (!chunk) throw new Error(`No built file for the ${toolId} engine.`);
  const pick = new Set<string>();
  // The shared files alone: what they import statically came with the page, before the pick.
  for (const name of files.filter((each) => sharedFiles.test(each))) pick.add(name);
  for (const each of staticClosure(chunk, files, root)) pick.add(each);
  for (const each of filesOf([...engine.loads.read, ...drawSet(engine)], files, root)) pick.add(each);
  // The placer's two files alone: what its code imports (React, the JSX runtime and the bundler's runtime, held to that by
  // check:worker) came with the page, before the pick.
  if (placementTools.has(toolId)) for (const name of files.filter((each) => placerFiles.test(each))) pick.add(name);
  if (tools.find((tool) => tool.id === toolId)?.widget?.viewer) for (const name of files.filter((each) => viewerFiles.test(each))) pick.add(name);
  const job = [...filesOf(engine.loads.job, files, root)].filter((name) => !pick.has(name));
  if (engine.loads.job.includes('ocr')) for (const pattern of ocrData(ocrNames)) job.push(...files.filter((name) => pattern.test(name)));
  return {
    all: [...pick, ...job].map(address).sort(),
    pick: [...pick].map(address).sort(),
    job: job.map(address).sort(),
  };
}

/**
 * What a page fetches before any pick, read from its built HTML in dist/ (`<slug>.html`): the page's own address, every local file its
 * markup names (stylesheets, scripts, the island and its renderer, icons), and what those scripts import statically.
 */
export function pageFiles(slug: string, root?: string): string[] {
  const files = built(root);
  const html = readFileSync(join(assetsOf(root), '..', `${slug}.html`), 'utf8');
  const named = new Set<string>();
  for (const match of html.matchAll(/(?:href|src|component-url|renderer-url|before-hydration-url)\s*=\s*["']([^"']+)["']/g)) {
    const path = match[1]!.split(/[?#]/)[0]!;
    if (!path.startsWith('/') || path.startsWith('//')) continue;
    named.add(path);
  }
  const out = new Set<string>([`/${slug}`]);
  for (const path of named) {
    out.add(path);
    const name = path.startsWith('/_astro/') ? path.slice('/_astro/'.length) : undefined;
    if (name && files.includes(name) && name.endsWith('.js')) for (const each of staticClosure(name, files, root)) out.add(address(each));
  }
  return [...out].sort();
}
