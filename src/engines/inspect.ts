// Reads one PDF before a job: how many pages it has, or why it cannot be read. Shared by every tool that takes PDFs
// and uses qpdf. Once qpdf counts the pages, the same qpdf lists every dictionary once and the page-tree check
// (page-tree.ts, fix-page-tree-counts) walks the tree, so a file PDF.js and qpdf would read as different pages is
// never listed as ready. Before that listing, when qpdf counted the pages with no warning and no password was given,
// the early estimate (listing-estimate.ts, fix-listing-estimate) may find from the file's own bytes that the listing
// must pass its cap, and the file is turned away as too many parts without qpdf writing it. It imports only the
// dictionary reader, never qpdf's update-writing steps. Before the walk, the filter check (stream-filters.ts,
// fix-filter-chains) turns away a file holding a stream qpdf would unpack without bound in a job's write or check.
// After the walk, once the listing is let go, the re-pack count (repack.ts, bound-stream-unpacking) counts the work a
// job's first write would spend unpacking and packing again, reading raw data on this same qpdf only when it must, and
// turns the file away as too many parts past a budget linear in its size.

import { pageTree } from './page-tree';
import { finished, qpdfFrom, saidInvalidPassword } from './qpdf';
import { listBounded, maxListingGrowth, readRawHere, type EarlyListing } from './qpdf-dicts';
import { countedStreams, listingSource, overlapProblem, repackProblem, type Counted } from './repack';
import { filterProblem } from './stream-filters';
import type { EngineTools, InflateStart, InspectOutcome, Inspector, WalkedPages } from './types';

/**
 * The reading's state: `sound` (the page tree passed), `fails` (the tree failed the check), `unlisted` (qpdf counted the
 * pages but could not list the file, so its repeated listings are not known), `repeats` (too many repeated page
 * listings), `deep` (pages more than 64 levels below the root), `over` (the listing passed the cap, or counting or
 * listing grew qpdf's memory past its bound), `packed` (a stream holds several unpacking steps or too large a predictor
 * row, so the tree was not walked, fix-filter-chains; or a job's first write would unpack past the file's budgets,
 * bound-stream-unpacking), or undefined when qpdf did not read the file as ready. Repair PDF
 * reads the file by it; every other tool by `outcome`.
 */
export type TreeState = 'sound' | 'fails' | 'unlisted' | 'repeats' | 'deep' | 'over' | 'packed' | undefined;

/**
 * Reads one PDF with qpdf: the outcome, what qpdf printed (for an engine that tells kinds of failure apart: Remove a
 * password tells a certificate from damage), the page tree's state, and the walked page ids when it passed. A sound
 * ready outcome carries the ids under `walkedPages` (`WalkedPagesKey`), for the worker's comparison with PDF.js; the worker removes them
 * before posting. The printed text, the tree and the ids stay in the worker. The listing goes into a capped file in
 * qpdf's memory, never to standard output, and is let go before this returns: only the ids are kept.
 */
export async function readPdf(
  file: Uint8Array,
  password: string | undefined,
  tools: EngineTools,
): Promise<{ outcome: InspectOutcome & WalkedPages; printed: string; tree: TreeState; pageIds: readonly string[] | undefined }> {
  const qpdf = await qpdfFrom(tools);
  qpdf.write('/in.pdf', file);
  // A password goes only inside --password=, where qpdf takes it as it is.
  const args = password === undefined ? [] : [`--password=${password}`];
  // Counting the pages already reads the file's own objects (an object stream holding the catalog or the page tree is
  // unpacked whole), so it is held to the same one memory budget as the listing after it, on this same qpdf: past it,
  // too many parts to check, never damaged.
  const { code, out, printed, refusedGrowth } = qpdf.call([...args, '--show-npages', '/in.pdf'], { growth: maxListingGrowth });
  if (refusedGrowth) return { outcome: { kind: 'unsupported', reason: 'too-many-parts' }, printed, tree: 'over', pageIds: undefined };
  if (finished(code)) {
    // The answer is the one line of digits qpdf writes to standard output; warnings go elsewhere.
    const answer = out.split('\n').find((line) => /^\d+$/.test(line.trim()));
    const pages = answer === undefined ? Number.NaN : Number(answer.trim());
    if (!(Number.isInteger(pages) && pages > 0)) return { outcome: { kind: 'damaged' }, printed, tree: undefined, pageIds: undefined };
    // --show-npages writes no file, so this qpdf may still write its one JSON.
    // Its memory held to the same bound while it lists (`listBounded`): past it, as past the cap, too many parts to check.
    // The early estimate runs first only when no password was given and qpdf printed nothing but its answer, so it read
    // the cross-reference as written (a rebuilt one can place objects differently from the file's own sections).
    const start = password === undefined && /^\s*\d+\s*$/.test(printed) ? await inflateFrom(tools) : undefined;
    const judged = await judgedListing(qpdf, args, start ? { file, start } : undefined, printed, file.length);
    if (judged === 'over') return { outcome: { kind: 'unsupported', reason: 'too-many-parts' }, printed, tree: 'over', pageIds: undefined };
    // qpdf counted the pages but could not list the file, or wrote something else: damaged, with the Repair link.
    if (judged === 'failed') return { outcome: { kind: 'damaged' }, printed, tree: 'unlisted', pageIds: undefined };
    // A stream qpdf would unpack without bound in a job (several unpacking steps, or too large a predictor row): too
    // many parts to check, before the walk, so a file that also fails the walk gets no Repair link (whose check would
    // meet the same stream).
    if (judged === 'packed') return { outcome: { kind: 'unsupported', reason: 'too-many-parts' }, printed, tree: 'packed', pageIds: undefined };
    const { plan, trusted, tree } = judged;
    let call = 0;
    // Past a budget, too many parts to check, winning over a tree that fails the check (no Repair link: its rewrite
    // would unpack the same streams). The decompressor is asked for only when a Flate stream must be counted.
    const repacked = await repackProblem(plan, file.length, trusted, (ids) => readRawHere(qpdf, args, ids, call++), () => inflateFrom(tools));
    if (repacked === 'packed') return { outcome: { kind: 'unsupported', reason: 'too-many-parts' }, printed, tree: 'packed', pageIds: undefined };
    if ('problem' in tree) {
      // Too many repeated listings, or a tree deeper than 64 levels: Repair PDF could not fix either, so it is too many
      // parts to check on every tool, with no Repair link.
      if (tree.problem === 'repeats') return { outcome: { kind: 'unsupported', reason: 'too-many-parts' }, printed, tree: 'repeats', pageIds: undefined };
      if (tree.problem === 'depth') return { outcome: { kind: 'unsupported', reason: 'too-many-parts' }, printed, tree: 'deep', pageIds: undefined };
      return { outcome: { kind: 'damaged' }, printed, tree: 'fails', pageIds: undefined };
    }
    if (tree.pages.length === 0) return { outcome: { kind: 'damaged' }, printed, tree: 'fails', pageIds: undefined };
    // The page count given is the pages found (equal to qpdf's count, as the root's /Count passed the check).
    return { outcome: { kind: 'ready', pages: tree.pages.length, walkedPages: tree.pages }, printed, tree: 'sound', pageIds: tree.pages };
  }
  if (saidInvalidPassword(printed)) return { outcome: password === undefined ? { kind: 'needs-password' } : { kind: 'wrong-password' }, printed, tree: undefined, pageIds: undefined };
  return { outcome: { kind: 'damaged' }, printed, tree: undefined, pageIds: undefined };
}

/**
 * The reading's listing, judged and let go (only this function holds it, so it is collected before any raw data is read
 * on the same qpdf): `'over'` or `'failed'` as `listBounded` gives them, `'packed'` when the filter check turns the
 * file away or the streams' stated lengths add up past the file (`overlapProblem`, stage 2), otherwise the walked tree
 * and what the re-pack count needs (bound-stream-unpacking): the counted streams (`'packed'` past the reference depth) and whether stated lengths are trusted, which needs both the page count and
 * the listing to have printed nothing but their answers (no rebuilt table, no warning).
 */
async function judgedListing(
  qpdf: Awaited<ReturnType<typeof qpdfFrom>>,
  args: readonly string[],
  early: EarlyListing | undefined,
  printed: string,
  size: number,
): Promise<'over' | 'failed' | 'packed' | { plan: Counted[] | 'packed'; trusted: boolean; tree: ReturnType<typeof pageTree> }> {
  const listing = await listBounded(qpdf, args, undefined, early);
  if (typeof listing === 'string') return listing;
  if (filterProblem(listing) === 'packed' || overlapProblem(listing, size) === 'packed') return 'packed';
  return { plan: countedStreams(listingSource(listing)), trusted: listing.clean === true && /^\s*\d+\s*$/.test(printed), tree: pageTree(listing) };
}

/**
 * The browser's decompressor from the tools the worker or a test passes in, read directly as `qpdfFrom` reads qpdf
 * (never through shrink.ts's `need`, which would bring that file into the shared reading). None when the tools have
 * no `inflateStream`: the listing then runs with no estimate.
 */
export async function inflateFrom(tools: EngineTools): Promise<InflateStart | undefined> {
  const make = tools.inflateStream;
  if (!make) return undefined;
  const given = (await make()) as { start?: unknown } | undefined;
  return typeof given?.start === 'function' ? (given.start as InflateStart) : undefined;
}

export const inspectPdf: Inspector = async (file, password, tools) => (await readPdf(file, password, tools)).outcome;

/**
 * Whether what qpdf printed, reading a file, says its encryption is of a kind qpdf cannot open, such as a
 * certificate (`/Adobe.PubSec`): qpdf calls it "unsupported encryption filter". The printed text stays in the worker.
 */
export const certificateEncrypted = (printed: string) => /unsupported encryption/i.test(printed);

/**
 * Reads the file as `inspectPdf` does, with one qpdf call. A file qpdf calls damaged because its encryption is of a
 * kind it cannot open, such as a certificate, is named as one the tool cannot read instead. The match on qpdf's words
 * picks the wording only: such a file is refused either way.
 */
export const inspectPdfNamingCertificates: Inspector = async (file, password, tools) => {
  const { outcome, printed } = await readPdf(file, password, tools);
  return outcome.kind === 'damaged' && certificateEncrypted(printed) ? { kind: 'unsupported' } : outcome;
};
