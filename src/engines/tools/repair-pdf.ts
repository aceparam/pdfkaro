// Repair PDF: recovers what can still be read from one damaged PDF into a new
// file that passes qpdf's check (the owner's decisions of 28 Nov 2026: "pdf-lib
// + pre-pass", "Drop them"; add-repair-pdf, design decisions 2 to 8).
//
// Two routes to a plain copy (decrypted, no object streams):
// - a file qpdf reads, with warnings, junk around it or no `%%EOF`, is written
//   again by qpdf; a file qpdf reads with no warning, starting with `%PDF-` and
//   ending with `%%EOF`, gives no file ("nothing to repair");
// - any other is rewritten by our linear pre-pass (rebuild.ts) and read object
//   by object by pdf-lib's reader, with the visitor's password if any, under
//   run-time guards on pdf-lib's own code (decision 4), then saved by pdf-lib
//   and written by qpdf. Objects pdf-lib could not make sense of are left out.
// Then a sweep on the plain copy (decision 7): parts of pages that point to
// nothing are removed, a damaged Flate stream keeps what still unpacks, and
// other damaged streams that our own capped decoders read are emptied. Raw data
// only: nothing decoded is ever asked for on qpdf's standard output. qpdf
// writes the final file with object streams and checks it; a file that would
// still fail the check is not given (`RepairFailed`, the `too-damaged` kind).
//
// Bounds: pdf-lib's reads and copies share one work budget, its decoders a byte
// budget, its cross-reference stream entries are never read, its object-stream
// offsets are checked, its console is silenced and its recursive page walks are
// never called (pages are counted by our own walk). The qpdf instances and the
// bytes copied into them are capped by bounds that grow with the file; past a
// bound, `OutputLimit`. The password goes only into `--password=` and pdf-lib's
// `password` option. Errors are fixed sentences; nothing of the file, its name
// or its password goes into one, and no console line is written.

import type * as PdfLib from '@cantoo/pdf-lib';
import { decodeContent, decodesContent, maxContentBytes, PageTooLarge } from '../content';
import { certificateEncrypted, countOpening, inflateFrom, openingStep, readPdf, spendOpening } from '../inspect';
import { jobOpenings, type OpeningAllowance } from '../opening';
import { pageTree, pageTreeCounts } from '../page-tree';
import { PackAllowance } from '../pack';
import { freshQpdf, passwordFrom } from '../plain';
import { cappedWrite, checkWritten, finished, oneFileLimit, OutputLimit, rewrite, type Qpdf } from '../qpdf';
import { callWithArgumentFile, entryText, isDict, isRef, listBounded, maxDictionaryJson, maxListingGrowth, opening, passwordArgsFor, rawBatches, readDictionaries, readRawHere, readRawStreams, type Dict, type ObjectEntry } from '../qpdf-json';
import { rebuild } from '../rebuild';
import { countedStreams, listingSource, overlapProblem, repackProblem, type RawReader, type RepackSource } from '../repack';
import { filterProblem, filterProblemIn, type FilterSource } from '../stream-filters';
import type { Engine, EngineModule, EngineTools, InflateStart, InspectOutcome, Inspector } from '../types';
import { inflateReadable, isZlib, type Fflate } from '../zlib';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf', 'pdflib'], job: ['qpdf', 'pdflib', 'fflate'] };

type Options = { passwords?: unknown };

/** A library from the tools the worker or a test gives. A private copy, as grayscale-pdf.ts keeps its own. */
async function need<T>(tools: EngineTools, name: string): Promise<T> {
  const make = tools[name];
  if (!make) throw new Error(`${name} was not given to the engine.`);
  return (await make()) as T;
}

/** The file could not be repaired into one that passes qpdf's check. Known to the worker by its name (`too-damaged`). */
export class RepairFailed extends Error {
  override name = 'RepairFailed';
  constructor() {
    super('The file is too damaged to repair.');
  }
}

// ---------------------------------------------------------------------------
// The limits (decisions 4, 5 and 7; measured in task 3.3).

export type Limits = {
  /** The work budget's multiple: pdf-lib's reads, and its copies, each at most `k × (input + decoded object-stream bytes)`. */
  k: number;
  /** What one pdf-lib decoder stage may grow to. */
  streamDecode: number;
  /**
   * What every pdf-lib decoder stage of one call may allocate together. Each stage's buffer doubles as it grows, so a
   * stream allocates up to twice its decoded size: 32 MiB lets through about 16 MiB of decoded object streams a call,
   * which for the densest content (`0 `, about 33 bytes of memory a byte) peaks near 0.5 GB (task 3.3).
   */
  callDecode: number;
  /** The bytes copied into qpdf instances over a job: at most `c × input + copyBase`. */
  c: number;
  copyBase: number;
  /** Stream ids one qpdf reads raw at once. */
  batchIds: number;
  /** What the sweep's own decoders may make over the whole job: `min(sweepCeiling, sweepBase + sweepMultiple × plain copy)`. */
  sweepBase: number;
  sweepMultiple: number;
  sweepCeiling: number;
  /** A page's drawing, decoded, past which the job stops (`PageTooLarge`). */
  pageDecode: number;
  /**
   * The most recovered bytes of damaged Flate streams the sweep keeps over a job: `min(keptCeiling, 2 × plain copy +
   * 16 MiB)`. Past it, a further damaged stream is emptied, as damage in other filters is.
   */
  keptCeiling: number;
  /** The shared cap on qpdf's JSON of dictionaries; past it the sweep has nothing to list and is skipped. */
  listingCap: number;
};

export const limits: Limits = {
  k: 8,
  streamDecode: 64 * 1024 * 1024,
  callDecode: 32 * 1024 * 1024,
  c: 100,
  copyBase: 512 * 1024 * 1024,
  batchIds: 2000,
  sweepBase: 512 * 1024 * 1024,
  sweepMultiple: 200,
  sweepCeiling: 2 * 1024 ** 3,
  pageDecode: maxContentBytes,
  keptCeiling: 256 * 1024 * 1024,
  listingCap: maxDictionaryJson,
};

/** The most qpdf instances a job makes: a backstop, as the copy bound is always reached first. */
export const instanceBound = (streams: number, ids: number) => 8 + Math.ceil(streams / ids);

// ---------------------------------------------------------------------------
// The guards around pdf-lib (decision 4).

/** Why a guard stopped a pdf-lib call: its work budget, its decoders' budget, or a stream inside an object stream. */
type Stop = 'work' | 'decode' | 'stream-in-object-stream';

/** One pdf-lib call's budgets and record. */
type Token = {
  input: number;
  decodedObjectStreams: number;
  limit: number;
  reads: number;
  copied: number;
  decoded: number;
  stopped: Stop | null;
  refusedObjectStreams: number;
  /** Objects pdf-lib could not parse and skipped by the pre-pass's record. */
  skipped: number;
  /** Objects pdf-lib parsed that ended before the pre-pass's record, whose rest was skipped by it. */
  skippedAfter: number;
  k: number;
  streamDecode: number;
  callDecode: number;
  /** The pre-pass's record of where each object ends (rebuild.ts), for pdf-lib's invalid-object fallback. */
  ends: ReadonlyMap<number, number> | undefined;
};

/** Thrown inside pdf-lib once a guard has stopped the call; every later read or copy throws it again. */
class Stopped extends Error {
  constructor() {
    super('A guard stopped the reader.');
  }
}

let current: Token | null = null;
let chain: Promise<unknown> = Promise.resolve();

const stop = (token: Token, why: Stop): never => {
  if (!token.stopped) token.stopped = why;
  throw new Stopped();
};

/** What the guards found in a pdf-lib call, for tests and measurements: reads and copies against the work budget. */
export type GuardRecord = Readonly<Pick<Token, 'input' | 'decodedObjectStreams' | 'reads' | 'copied' | 'decoded' | 'stopped' | 'refusedObjectStreams' | 'skipped' | 'skippedAfter'>>;

/** The hooks a guard needs on pdf-lib's classes; a test fails when one moves. */
export type Hooks = {
  parser: Record<string, unknown>;
  byteStream: Record<string, unknown>;
  decodeStream: Record<string, unknown>;
  objectStreamParser: Record<string, unknown>;
  xrefStreamParser: Record<string, unknown>;
};

/**
 * The prototypes and classes the guards wrap, reached through pdf-lib's exported classes: `ByteStream` (not exported)
 * through a parser's `bytes`, `DecodeStream` through a decoder `decodePDFRawStream` makes.
 */
export function pdflibHooks(lib: typeof PdfLib): Hooks {
  const parser = lib.PDFParser.forBytesWithOptions(new Uint8Array(1)) as unknown as { bytes: object };
  const byteStream = Object.getPrototypeOf(parser.bytes) as Record<string, unknown>;
  const context = lib.PDFContext.create();
  // An empty zlib stream: FlateStream reads its header as it is made.
  const raw = lib.PDFRawStream.of(context.obj({ Filter: 'FlateDecode' }), Uint8Array.of(0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01));
  let decodeStream = Object.getPrototypeOf(lib.decodePDFRawStream(raw)) as Record<string, unknown> | null;
  while (decodeStream && !Object.hasOwn(decodeStream, 'ensureBuffer')) decodeStream = Object.getPrototypeOf(decodeStream) as Record<string, unknown> | null;
  const objectStreamParser = lib.PDFObjectStreamParser.prototype as unknown as Record<string, unknown>;
  const xrefStreamParser = lib.PDFXRefStreamParser as unknown as Record<string, unknown>;
  const parserProto = lib.PDFParser.prototype as unknown as Record<string, unknown>;
  for (const [what, place, key] of [
    ['PDFParser.tryToParseInvalidIndirectObject', parserProto, 'tryToParseInvalidIndirectObject'],
    ['PDFParser.parseIndirectObject', parserProto, 'parseIndirectObject'],
    ['ByteStream.next', byteStream, 'next'],
    ['ByteStream.slice', byteStream, 'slice'],
    ['DecodeStream.ensureBuffer', decodeStream, 'ensureBuffer'],
    ['PDFObjectStreamParser.parseOffsetsAndObjectNumbers', objectStreamParser, 'parseOffsetsAndObjectNumbers'],
    ['PDFObjectStreamParser.parseDict', objectStreamParser, 'parseDict'],
    ['PDFObjectStreamParser.matchKeyword', objectStreamParser, 'matchKeyword'],
    ['PDFXRefStreamParser.forStream', xrefStreamParser, 'forStream'],
  ] as const) {
    if (!place || typeof place[key] !== 'function') throw new Error(`pdf-lib's ${what} was not found, so the reader cannot be guarded.`);
  }
  return { parser: parserProto, byteStream, decodeStream: decodeStream!, objectStreamParser, xrefStreamParser };
}

const guarded = new WeakSet<object>();
const streamWord = [0x73, 0x74, 0x72, 0x65, 0x61, 0x6d];

/**
 * Wraps pdf-lib's hooks once per library (once per worker), so every repair call to pdf-lib runs under its own token
 * (`withGuards`). The wraps do nothing outside a token, so no other step sees them.
 */
export function guardPdflib(lib: typeof PdfLib): void {
  if (guarded.has(lib)) return;
  const hooks = pdflibHooks(lib);
  type Fn = (this: unknown, ...args: unknown[]) => unknown;

  // One work budget on every byte pdf-lib's parser reads (`next`) or copies (`slice`).
  const next = hooks.byteStream.next as Fn;
  hooks.byteStream.next = function (this: unknown) {
    const token = current;
    if (token) {
      if (token.stopped) throw new Stopped();
      if (++token.reads > token.limit) stop(token, 'work');
    }
    return next.call(this);
  };
  const slice = hooks.byteStream.slice as Fn;
  hooks.byteStream.slice = function (this: unknown, start: unknown, end: unknown) {
    const token = current;
    if (token) {
      if (token.stopped) throw new Stopped();
      const size = typeof start === 'number' && typeof end === 'number' && end > start ? end - start : 0;
      token.copied += size;
      if (token.copied > token.limit) stop(token, 'work');
    }
    return slice.call(this, start, end);
  };

  // Decoders: each growth of a stage's buffer counted against the stage's cap and the call's budget.
  const ensureBuffer = hooks.decodeStream.ensureBuffer as Fn;
  hooks.decodeStream.ensureBuffer = function (this: unknown, requested: unknown) {
    const token = current;
    const stage = this as { buffer: Uint8Array; minBufferLength: number };
    if (token && typeof requested === 'number' && requested > stage.buffer.byteLength) {
      if (token.stopped) throw new Stopped();
      let size = stage.minBufferLength;
      while (size < requested) size *= 2;
      if (size > token.streamDecode) stop(token, 'decode');
      token.decoded += size;
      if (token.decoded > token.callDecode) stop(token, 'decode');
    }
    return ensureBuffer.call(this, requested);
  };

  // Object streams: /N at most a quarter of the decoded length, offsets increasing and inside the data; otherwise that
  // object stream gives no objects. Its decoded length raises the work budget.
  const offsets = hooks.objectStreamParser.parseOffsetsAndObjectNumbers as Fn;
  hooks.objectStreamParser.parseOffsetsAndObjectNumbers = function (this: unknown) {
    const token = current;
    if (!token) return offsets.call(this);
    const parser = this as { bytes: { length: number }; objectCount: unknown; firstOffset: unknown };
    const length = parser.bytes.length;
    const count = parser.objectCount;
    const first = parser.firstOffset;
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 || count > length / 4 || typeof first !== 'number' || !Number.isSafeInteger(first) || first < 0) {
      token.refusedObjectStreams++;
      return [];
    }
    const found = offsets.call(this) as { objectNumber: number; offset: number }[];
    let previous = -1;
    for (const { objectNumber, offset } of found) {
      if (!Number.isSafeInteger(objectNumber) || objectNumber < 1 || !Number.isSafeInteger(offset) || offset <= previous || first + offset >= length) {
        token.refusedObjectStreams++;
        return [];
      }
      previous = offset;
    }
    token.decodedObjectStreams += length;
    token.limit = token.k * (token.input + token.decodedObjectStreams);
    return found;
  };
  // A stream inside an object stream, which the format forbids, stops the call: its copy could reach far past the entry.
  const objectStreamProto = hooks.objectStreamParser as Record<string, unknown> & { parseDictOrStream?: Fn };
  const inherited = objectStreamProto.parseDictOrStream as Fn;
  objectStreamProto.parseDictOrStream = function (this: unknown, ref: unknown) {
    const token = current;
    if (!token) return inherited.call(this, ref);
    const parser = this as { parseDict(ref: unknown): unknown; skipWhitespaceAndComments(): void; matchKeyword(word: number[]): boolean };
    const dict = parser.parseDict(ref);
    parser.skipWhitespaceAndComments();
    if (parser.matchKeyword(streamWord)) stop(token, 'stream-in-object-stream');
    return dict;
  };

  // An object pdf-lib cannot parse: it would scan for the next raw `endobj`, even inside a string or a stream's data,
  // and walk what follows byte by byte. It skips to where the pre-pass ended that object instead.
  const invalid = hooks.parser.tryToParseInvalidIndirectObject as Fn;
  hooks.parser.tryToParseInvalidIndirectObject = function (this: unknown) {
    const token = current;
    const bytes = (this as { bytes: { offset(): number; moveTo(offset: number): void } }).bytes;
    const end = token?.ends?.get(bytes.offset());
    if (token === null || end === undefined) return invalid.call(this);
    if (token.stopped) throw new Stopped();
    token.skipped++;
    bytes.moveTo(end);
    return undefined;
  };

  // An object that parses but leaves bytes before its end (`4 0 obj 5 xxxx… endobj`): pdf-lib's skipJibberish would
  // walk them byte by byte, throwing at almost every byte. Once the object is parsed, the reader moves on to where the
  // pre-pass ended it, so what is left inside one object is never walked.
  const parseObject = hooks.parser.parseIndirectObject as (this: unknown, ...args: unknown[]) => Promise<unknown>;
  hooks.parser.parseIndirectObject = async function (this: unknown, ...args: unknown[]) {
    const token = current;
    const bytes = (this as { bytes: { offset(): number; moveTo(offset: number): void } }).bytes;
    const start = bytes.offset();
    const parsed = await parseObject.apply(this, args);
    const end = token?.ends?.get(start);
    if (token && end !== undefined && bytes.offset() < end) {
      if (token.stopped) throw new Stopped();
      token.skippedAfter++;
      bytes.moveTo(end);
    }
    return parsed;
  };

  // Cross-reference streams: only /Root, /Info, /Encrypt and /ID are taken; their entries are never decoded or read.
  const forStream = hooks.xrefStreamParser.forStream as Fn;
  hooks.xrefStreamParser.forStream = (raw: unknown) => {
    if (!current) return forStream.call(lib.PDFXRefStreamParser, raw);
    const { dict } = raw as PdfLib.PDFRawStream;
    return {
      parseIntoContext() {
        const context = dict.context;
        const previous = context.trailerInfo;
        context.trailerInfo = {
          ...previous,
          Root: dict.get(lib.PDFName.of('Root')) ?? previous.Root,
          Encrypt: dict.get(lib.PDFName.of('Encrypt')) ?? previous.Encrypt,
          Info: dict.get(lib.PDFName.of('Info')) ?? previous.Info,
          ID: dict.get(lib.PDFName.of('ID')) ?? previous.ID,
        };
        return [];
      },
    };
  };
  guarded.add(lib);
}

/** Console methods, replaced by no-ops for the length of each guarded call. */
function silence(): () => void {
  const saved = new Map<string, unknown>();
  const target = console as unknown as Record<string, unknown>;
  for (const key of Object.keys(target)) {
    if (typeof target[key] !== 'function') continue;
    saved.set(key, target[key]);
    target[key] = () => {};
  }
  return () => {
    for (const [key, value] of saved) target[key] = value;
  };
}

/** A token's budgets for a call on `input` bytes, with the pre-pass's record of where objects end. */
function tokenFor(input: number, given: Limits, ends?: ReadonlyMap<number, number>): Token {
  return {
    ends,
    skipped: 0,
    skippedAfter: 0,
    input,
    decodedObjectStreams: 0,
    limit: given.k * input,
    reads: 0,
    copied: 0,
    decoded: 0,
    stopped: null,
    refusedObjectStreams: 0,
    k: given.k,
    streamDecode: given.streamDecode,
    callDecode: given.callDecode,
  };
}

/**
 * Runs one pdf-lib call under its own token. Calls are serialised through one chain, which continues whether a call
 * succeeded or threw, so two reads never share or reset a token; the token is cleared and the console restored in
 * `finally`. Gives the call's result and the token's record; a guard's stop is in the record even when pdf-lib
 * swallowed it.
 */
export function withGuards<T>(token: Token, call: () => Promise<T>): Promise<{ value: T | undefined; error: unknown; record: GuardRecord }> {
  const run = chain.then(async () => {
    current = token;
    const restore = silence();
    let value: T | undefined;
    let error: unknown;
    try {
      value = await call();
    } catch (thrown) {
      error = thrown;
    } finally {
      current = null;
      restore();
    }
    return { value, error, record: { ...token } };
  });
  chain = run.catch(() => {});
  return run;
}

// ---------------------------------------------------------------------------
// Reading with pdf-lib.

/** What reading with pdf-lib found: the document and its page count, or why it could not be read. */
type Read =
  | { kind: 'read'; doc: PdfLib.PDFDocument; pages: number; record: GuardRecord }
  | { kind: 'needs-password' | 'wrong-password' | 'unsupported' | 'damaged'; record?: GuardRecord }
  | { kind: 'stopped'; record: GuardRecord };

/** pdf-lib's own words for a password problem or an encryption it does not know, pinned by the tests. */
const pdflibSays = {
  needsPassword: 'NEEDS PASSWORD',
  wrongPassword: 'Password incorrect',
  unknownMethod: 'unknown encryption method',
  unsupportedAlgorithm: 'unsupported encryption algorithm',
};

const messageOf = (error: unknown) => (error instanceof Error ? error.message : '');

/**
 * Reads `bytes` (the pre-pass's output) with pdf-lib under the guards, with the password if any. With no password and
 * `/Encrypt` seen, the first parse is with an empty password, which opens a file with restrictions only.
 */
export async function readWithPdflib(
  lib: typeof PdfLib,
  bytes: Uint8Array,
  input: number,
  password: string | undefined,
  encrypt: boolean,
  given: Limits = limits,
  ends?: ReadonlyMap<number, number>,
): Promise<Read> {
  guardPdflib(lib);
  const load = async (tried: string | undefined) =>
    withGuards(tokenFor(input, given, ends), () =>
      lib.PDFDocument.load(bytes, { password: tried, throwOnInvalidObject: false, updateMetadata: false, parseSpeed: Number.POSITIVE_INFINITY, ignoreEncryption: false }),
    );
  let tried = password ?? (encrypt ? '' : undefined);
  let loaded = await load(tried);
  if (loaded.record.stopped) return { kind: 'stopped', record: loaded.record };
  // An encryption the pre-pass did not see: tried again with an empty password.
  if (loaded.error instanceof lib.EncryptedPDFError && tried === undefined) {
    tried = '';
    loaded = await load(tried);
    if (loaded.record.stopped) return { kind: 'stopped', record: loaded.record };
  }
  if (loaded.error !== undefined || !loaded.value) {
    const message = messageOf(loaded.error);
    if (message === pdflibSays.needsPassword) return { kind: password === undefined ? 'needs-password' : 'wrong-password', record: loaded.record };
    if (message === pdflibSays.wrongPassword) return { kind: 'wrong-password', record: loaded.record };
    if (message === pdflibSays.unknownMethod || message === pdflibSays.unsupportedAlgorithm) return { kind: 'unsupported', record: loaded.record };
    if (loaded.error instanceof lib.EncryptedPDFError) return { kind: 'needs-password', record: loaded.record };
    return { kind: 'damaged', record: loaded.record };
  }
  const doc = loaded.value;
  // Objects pdf-lib could not make sense of are left out.
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) if (object instanceof lib.PDFInvalidObject) doc.context.delete(ref);
  const pages = walkPages(lib, doc.context);
  return { kind: 'read', doc, pages, record: loaded.record };
}

/**
 * Counts the pages from the catalog's /Pages with an iterative walk and a visited set (decision 5): each /Kids entry
 * is followed once, a node already reached is dropped from the /Kids it was met in, and each page-tree node's /Count
 * is set to the pages found below it, so qpdf, writing the file, sees each page once and counts as this walk does.
 * Each node is entered once and each /Kids entry looked at once (the visited sets), so the walk takes time in
 * proportion to the objects and their /Kids arrays, which are part of the file; no step budget can cut it short and
 * lose pages. A leaf with /Type /Page, or with no /Kids, counts. A /Kids entry that is not a dictionary (a number, a
 * reference to a missing object) is dropped, and the root's /Parent removed, as qpdf refuses to write either; a
 * /Pages node whose /Kids is missing or not an array gets an empty /Kids and /Count 0, as the sweep does
 * (fix-page-tree-counts, stage 2).
 * pdf-lib's own walks are recursive with no visited set, so they are never called.
 */
export function walkPages(lib: typeof PdfLib, context: PdfLib.PDFContext): number {
  const { PDFArray, PDFDict, PDFName, PDFNumber, PDFRef } = lib;
  const catalog = context.lookup(context.trailerInfo.Root);
  if (!(catalog instanceof PDFDict)) return 0;
  const kidsName = PDFName.of('Kids');
  const typeName = PDFName.of('Type');
  const countName = PDFName.of('Count');
  const pageName = PDFName.of('Page');
  const pagesName = PDFName.of('Pages');
  const seen = new Set<string>();
  const seenDirect = new WeakSet<object>();
  /** Indirect /Kids arrays already walked: their kids belong to the first node that named the array. */
  const seenArrays = new Set<string>();
  const key = (ref: PdfLib.PDFRef) => `${ref.objectNumber} ${ref.generationNumber}`;
  const first = catalog.get(pagesName);
  if (first === undefined) return 0;
  if (first instanceof PDFRef) seen.add(key(first));
  const rootNode = first instanceof PDFRef ? context.lookup(first) : first;
  if (rootNode instanceof PDFDict && rootNode.has(PDFName.of('Parent'))) rootNode.delete(PDFName.of('Parent'));
  /** A node being walked: its dictionary, and the pages found below it so far, set as its /Count when it is left. */
  type Frame = { node: PdfLib.PDFDict; pages: number; kids: unknown[]; next: number };
  const frames: Frame[] = [];
  let total = 0;
  /** Gives a value's pages, or opens a frame for a node with kids. */
  const enter = (value: unknown): number => {
    const node = value instanceof PDFRef ? context.lookup(value) : value;
    if (!(node instanceof PDFDict)) return 0;
    if (value === node) {
      if (seenDirect.has(node)) return 0;
      seenDirect.add(node);
    }
    const kidsValue = node.get(kidsName);
    const kids = kidsValue instanceof PDFRef ? context.lookup(kidsValue) : kidsValue;
    const type = node.get(typeName);
    if (type === pageName || !(kids instanceof PDFArray)) {
      if (type !== pagesName) return 1;
      // A /Pages node whose /Kids is missing or not an array holds no pages: an empty /Kids and /Count 0, as the sweep.
      node.set(kidsName, context.obj([]));
      node.set(countName, PDFNumber.of(0));
      return 0;
    }
    // A /Kids array another node already named is not walked again, which would be quadratic when many nodes name one
    // long array: its kids belong to the first node, and this one gets an empty array of its own and /Count 0.
    if (kidsValue instanceof PDFRef) {
      const id = key(kidsValue);
      if (seenArrays.has(id)) {
        node.set(kidsName, context.obj([]));
        node.set(countName, PDFNumber.of(0));
        return 0;
      }
      seenArrays.add(id);
    }
    // Kids already reached are dropped here, and the rest walked, in order. When any is dropped the node gets a fresh
    // array of its own: a /Kids array shared by two nodes is never changed in place, which would empty it for the
    // first node too (stage 2 review, follow-up).
    const keep: PdfLib.PDFObject[] = [];
    for (let index = 0; index < kids.size(); index++) {
      const kid = kids.get(index);
      if (!((kid instanceof PDFRef ? context.lookup(kid) : kid) instanceof PDFDict)) continue;
      if (kid instanceof PDFRef) {
        const id = key(kid);
        if (seen.has(id)) continue;
        seen.add(id);
      } else if (kid instanceof PDFDict && seenDirect.has(kid)) continue;
      keep.push(kid);
    }
    if (keep.length !== kids.size()) node.set(kidsName, context.obj(keep));
    frames.push({ node, pages: 0, kids: keep, next: 0 });
    return 0;
  };
  total += enter(first);
  while (frames.length > 0) {
    const frame = frames[frames.length - 1]!;
    if (frame.next < frame.kids.length) {
      const pages = enter(frame.kids[frame.next++]);
      if (frames[frames.length - 1] === frame) frame.pages += pages;
      continue;
    }
    frames.pop();
    const count = frame.node.get(countName);
    if (!(count instanceof PDFNumber) || count.asNumber() !== frame.pages) frame.node.set(countName, PDFNumber.of(frame.pages));
    const parent = frames[frames.length - 1];
    if (parent) parent.pages += frame.pages;
    else total += frame.pages;
  }
  return total;
}

/** The largest JSON of pages that is parsed; a larger one keeps qpdf's /Count. */
const maxPagesJson = 64 * 1024 * 1024;

/**
 * What pdf-lib read from a file qpdf could not list, for the shared filter check (fix-filter-chains, design decision
 * 6): every stream's dictionary, and each indirect object, in the listing's shape. Only what the check reads is
 * converted: names, numbers and references, and inside containers no more than three levels down, only the keys the
 * check looks at. Each indirect object is converted once, so the check is given the same value for the same reference.
 */
export function pdflibFilterSource(lib: typeof PdfLib, doc: PdfLib.PDFDocument): FilterSource {
  const { convert, value } = pdflibConverter(lib, doc);
  const { PDFStream } = lib;
  const indirect = doc.context.enumerateIndirectObjects();
  function* streams(): Generator<Dict> {
    for (const [, object] of indirect) {
      if (!(object instanceof PDFStream)) continue;
      const dict = convert(object.dict, 0);
      if (isDict(dict)) yield dict;
    }
  }
  return { streams: streams(), value };
}

/**
 * What pdf-lib read, for the re-pack count (bound-stream-unpacking, design decision 5): every raw stream with its id,
 * converted dictionary and the length of the raw data pdf-lib holds (what qpdf is given after `save()`, so the lengths
 * are trusted), the catalog's `/Metadata` id, and a reader that hands over pdf-lib's raw data, with no qpdf call.
 */
export function pdflibRepackSource(lib: typeof PdfLib, doc: PdfLib.PDFDocument): { source: RepackSource; read: RawReader } {
  const { convert, value } = pdflibConverter(lib, doc);
  const { PDFName, PDFRawStream, PDFRef } = lib;
  const idOf = (ref: PdfLib.PDFRef) => `${ref.objectNumber} ${ref.generationNumber} R`;
  function* streams(): Generator<{ id: string; dict: Dict; length: number }> {
    for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
      if (!(object instanceof PDFRawStream)) continue;
      const dict = convert(object.dict, 0);
      if (isDict(dict)) yield { id: idOf(ref), dict, length: object.contents.length };
    }
  }
  // A document read with no catalog has none (`doc.catalog` is then not a dictionary).
  const catalog = doc.context.lookup(doc.context.trailerInfo.Root);
  const metadata = catalog instanceof lib.PDFDict ? catalog.get(PDFName.of('Metadata')) : undefined;
  const source: RepackSource = { streams: streams(), value, ...(metadata instanceof PDFRef ? { metadata: idOf(metadata) } : {}) };
  const read: RawReader = (ids) => {
    const found = new Map<string, Uint8Array>();
    for (const id of ids) {
      const parts = /^(\d+) (\d+) R$/.exec(id);
      const object = parts ? doc.context.lookup(PDFRef.of(Number(parts[1]), Number(parts[2]))) : undefined;
      if (object instanceof PDFRawStream) found.set(id, object.contents);
    }
    return found;
  };
  return { source, read };
}

/**
 * pdf-lib's objects in the listing's shape, for the filter check and the re-pack count: only what they read is
 * converted (names, numbers and references, and inside containers no more than three levels down, only the keys they
 * look at). Each indirect object is converted once, so the same value is given for the same reference.
 */
function pdflibConverter(lib: typeof PdfLib, doc: PdfLib.PDFDocument): { convert: (object: unknown, depth: number) => unknown; value: (ref: string) => unknown } {
  const { PDFArray, PDFDict, PDFName, PDFNumber, PDFRef, PDFStream } = lib;
  const keys = ['/Filter', '/DecodeParms', '/Predictor', '/Columns', '/Colors', '/BitsPerComponent'];
  const convert = (object: unknown, depth: number): unknown => {
    if (object instanceof PDFName) return `/${object.decodeText()}`;
    if (object instanceof PDFNumber) return object.asNumber();
    if (object instanceof PDFRef) return `${object.objectNumber} ${object.generationNumber} R`;
    if (depth >= 3) return null;
    if (object instanceof PDFArray) {
      const items: unknown[] = [];
      for (let index = 0; index < object.size(); index += 1) items.push(convert(object.get(index), depth + 1));
      return items;
    }
    if (object instanceof PDFDict && !(object instanceof PDFStream)) {
      const dict: Dict = {};
      for (const key of keys) {
        const value = object.get(PDFName.of(key.slice(1)));
        if (value !== undefined) dict[key] = convert(value, depth + 1);
      }
      return dict;
    }
    return null;
  };
  const converted = new Map<string, unknown>();
  const value = (ref: string): unknown => {
    if (converted.has(ref)) return converted.get(ref);
    const parts = /^(\d+) (\d+) R$/.exec(ref);
    const object = parts ? doc.context.lookup(PDFRef.of(Number(parts[1]), Number(parts[2]))) : undefined;
    const found = object === undefined || object instanceof PDFStream ? undefined : convert(object, 0);
    converted.set(ref, found);
    return found;
  };
  return { convert, value };
}

/**
 * The re-pack count on pdf-lib's view (bound-stream-unpacking, design decision 5): `'packed'` when qpdf's write of
 * pdf-lib's bytes would unpack past the file's budgets. A damaged Flate stream counts what it gave (decision 4).
 */
async function pdflibRepacked(lib: typeof PdfLib, doc: PdfLib.PDFDocument, size: number, tools: EngineTools): Promise<'packed' | undefined> {
  const { source, read } = pdflibRepackSource(lib, doc);
  return repackProblem(countedStreams(source), size, true, read, () => inflateFrom(tools));
}

/**
 * How many pages qpdf will write from this file: the length of its JSON `pages`, written to a capped file in qpdf's
 * memory, never to standard output. Undefined when qpdf cannot list them (such as a loop in the page tree), so the
 * file is read the repair way; qpdf's /Count when the JSON passes its cap.
 */
async function pagesQpdfWrites(tools: EngineTools, file: Uint8Array, password: string | undefined, allowance: OpeningAllowance | undefined): Promise<number | 'over' | undefined> {
  const qpdf = await freshQpdf(tools, file);
  qpdf.capFile('/pages.json', maxPagesJson);
  // Each call opens the visitor's bytes, so each spends one opening of the reading's allowance (bound-object-streams).
  // Each is held to the reading's memory budget, as the reading's own calls are: past it, too many parts to check.
  if (allowance && !allowance.spend()) return 'over';
  const { code, refusedGrowth } = qpdf.call([...passwordArgsFor(password), '--json=2', '--json-key=pages', '/in.pdf', '/pages.json'], { growth: maxListingGrowth });
  if (refusedGrowth) return 'over';
  if (qpdf.refused('/pages.json')) {
    if (allowance && !allowance.spend()) return 'over';
    const counted = qpdf.call([...passwordArgsFor(password), '--show-npages', '/in.pdf'], { growth: maxListingGrowth });
    if (counted.refusedGrowth) return 'over';
    const pages = Number(counted.out.split('\n').find((line) => /^\d+$/.test(line.trim())));
    return finished(counted.code) && Number.isInteger(pages) ? pages : undefined;
  }
  if (!finished(code)) return undefined;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(qpdf.read('/pages.json')));
    return isDict(parsed) && Array.isArray(parsed.pages) ? parsed.pages.length : undefined;
  } catch {
    return undefined;
  }
}

/** The pre-pass's budget: its copy is at most the one-file limit of the input; past it, `OutputLimit`. */
function budgetFor(input: number): (bytes: number) => void {
  return (bytes) => {
    if (bytes > oneFileLimit(input)) throw new OutputLimit();
  };
}

// ---------------------------------------------------------------------------
// Reading before the job.

/**
 * qpdf first, as every tool reads a file; a file qpdf cannot read for any reason but a password is read the repair
 * way, and only its page count leaves this function: pdf-lib's document and the rewritten bytes are let go before it
 * returns. A guard's stop is `OutputLimit`, so the page says so in the shared words.
 */
export function makeInspect(given: Limits = limits): Inspector {
  return async (file, password, tools): Promise<InspectOutcome> => {
    const { outcome, printed, tree, allowance } = await readPdf(file, password, tools);
    // Too many repeated page listings, a tree deeper than 64 levels, or a listing past its bounds, on a file qpdf reads:
    // turned away as on every tool (fix-page-tree-counts, design decision 9), before anything asks qpdf for its pages,
    // which would make the copies. A file qpdf counted but could not list (`unlisted`) is read the repair way below,
    // never by asking qpdf for its pages, as its repeated listings are not known (security L1).
    // Any reading turned away as too many parts (these, and a stream qpdf would unpack without bound, fix-filter-chains)
    // is turned away here too, whatever the reason, so a later reason at reading is never missed.
    if (outcome.kind === 'unsupported' && outcome.reason === 'too-many-parts') return outcome;
    if (outcome.kind === 'ready' || tree === 'fails') {
      // qpdf's page count is the page tree's /Count; the pages qpdf will write are counted from its JSON instead. A tree
      // that fails the check is read the same way: its repair sets the counts and parents (the sweep).
      const pages = await pagesQpdfWrites(tools, file, password, allowance);
      if (pages === 'over') return { kind: 'unsupported', reason: 'too-many-parts' };
      if (pages !== undefined) return pages > 0 ? { kind: 'ready', pages } : { kind: 'damaged' };
    } else if (outcome.kind !== 'damaged') return outcome;
    if (certificateEncrypted(printed)) return { kind: 'unsupported' };
    const lib = await need<typeof PdfLib>(tools, 'pdflib');
    const rebuilt = rebuild(file, budgetFor(file.length));
    const read = await readWithPdflib(lib, rebuilt.bytes, file.length, password, rebuilt.encrypt, given, rebuilt.ends);
    if (read.kind === 'stopped') throw new OutputLimit();
    // A stream qpdf would unpack without bound once pdf-lib's bytes reach it: turned away as at every reading.
    if (read.kind === 'read' && filterProblemIn(pdflibFilterSource(lib, read.doc)) === 'packed') return { kind: 'unsupported', reason: 'too-many-parts' };
    // A stream qpdf's write of pdf-lib's bytes would unpack past the file's budgets (bound-stream-unpacking).
    if (read.kind === 'read' && (await pdflibRepacked(lib, read.doc, file.length, tools)) === 'packed') return { kind: 'unsupported', reason: 'too-many-parts' };
    if (read.kind === 'read') return read.pages > 0 ? { kind: 'ready', pages: read.pages } : { kind: 'damaged' };
    if (read.kind === 'unsupported') return { kind: 'unsupported' };
    return read.kind === 'needs-password' ? { kind: 'needs-password' } : read.kind === 'wrong-password' ? { kind: 'wrong-password' } : { kind: 'damaged' };
  };
}

export const inspect: Inspector = makeInspect();

// ---------------------------------------------------------------------------
// The job.

/** Counts the qpdf instances a job makes and the bytes copied into them (decision 7, step 5); past a bound, `OutputLimit`. */
export class Meter {
  instances = 0;
  copied = 0;
  /** The instance bound: a backstop, raised once the batches are planned. */
  maxInstances = 8;
  constructor(readonly copyBound: number) {}
  /** One more instance holding `bytes`. */
  add(bytes: number): void {
    this.instances++;
    this.copied += bytes;
    if (this.copied > this.copyBound || this.instances > this.maxInstances) throw new OutputLimit();
  }
}

/** The qpdf route's plain copy could not be written; the pdf-lib route is tried instead. Never leaves the engine. */
class RouteFailed extends Error {
  constructor() {
    super('qpdf could not write the plain copy.');
  }
}

const header = [0x25, 0x50, 0x44, 0x46, 0x2d];
const startsWithHeader = (file: Uint8Array) => header.every((byte, index) => file[index] === byte);
/** Whether the file ends with `%%EOF`, with nothing after it but whitespace (at most 1,024 bytes of it). */
function endsWithEof(file: Uint8Array): boolean {
  const eof = [0x25, 0x25, 0x45, 0x4f, 0x46];
  let end = file.length;
  const least = Math.max(0, file.length - 1024);
  while (end > least && [0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20].includes(file[end - 1]!)) end--;
  return end >= eof.length && eof.every((byte, index) => file[end - eof.length + index] === byte);
}

/**
 * The lines `qpdf --check` prints for itself on a sound file: its own heading, the version, the encryption and its
 * details, the linearization, and its closing words. Any other line, even with exit 0 (such as "Pages tree includes
 * non-dictionary object; ignoring"), means qpdf found something to repair. What qpdf printed stays in the worker.
 */
const checkLines = [
  /^checking /,
  /^PDF Version: /,
  /^File is not encrypted$/,
  /^R = \d+$/,
  /^P = -?\d+$/,
  /^User password = /,
  /^Supplied password is (owner|user) password$/,
  /^(extract for accessibility|extract for any purpose|print low resolution|print high resolution|modify document assembly|modify forms|modify annotations|modify other|modify anything): (allowed|not allowed)$/,
  /^(stream|string|file) encryption method: /,
  /^File is not linearized$/,
  /^File is linearized$/,
  /^no linearization errors$/,
  /^No syntax or stream encoding errors found; the file may still contain$/,
  /^errors that qpdf cannot detect$/,
];
// The structural check prints nothing on a sound file (it never reports the linearization); the lines above are the
// ones `--check` printed, kept so that a future qpdf printing them is still read as sound.
const onlyCheckLines = (printed: string) => printed.split('\n').every((line) => line === '' || checkLines.some((pattern) => pattern.test(line)));

/** The cap on a plain copy, from the visitor's file: decrypting and unpacking object streams can grow it. */
export const plainLimit = (input: number) => 8 * input + 16 * 1024 * 1024;

/**
 * What the sweep may keep of damaged Flate streams over the whole job, counted as each is stored. Every kept byte is
 * held until the update is written, so this, not the decoding budget, bounds the sweep's memory.
 */
export const keptBudget = (plain: number, given: Limits) => Math.min(given.keptCeiling, oneFileLimit(plain));

/** The sweep's decoding budget over the whole job. */
const sweepBudget = (plain: number, given: Limits) => Math.min(given.sweepCeiling, given.sweepBase + given.sweepMultiple * plain);

/** A filter value as a list of names, or undefined when it is not a name or an array of names. */
function filterNames(dict: Dict): string[] | undefined {
  const filter = dict['/Filter'];
  if (filter === undefined) return [];
  if (typeof filter === 'string') return [filter];
  if (Array.isArray(filter) && filter.every((name) => typeof name === 'string')) return filter as string[];
  return undefined;
}

const loneFlate = (names: readonly string[]) => names.length === 1 && (names[0] === '/FlateDecode' || names[0] === '/Fl');
const otherKeys = ['/DecodeParms', '/DP', '/F', '/FFilter', '/FDecodeParms'];

/** How the sweep judges a stream: by `inflateReadable`, by `decodeContent`, by its stated length (no filter), or not at all. */
function judgeOf(dict: Dict): 'flate' | 'content' | 'plain' | 'none' {
  const names = filterNames(dict);
  if (!names || otherKeys.some((key) => key in dict && dict[key] !== null)) return 'none';
  if (names.length === 0) return 'plain';
  if (loneFlate(names)) return 'flate';
  return decodesContent(dict, () => undefined) ? 'content' : 'none';
}

/** The page objects of the plain copy, in order, from the catalog's /Pages: an iterative walk, each node and each indirect /Kids array once. */
function pagesOf(objects: ReadonlyMap<string, ObjectEntry>, trailer: Dict | null): string[] {
  const value = (id: unknown): unknown => {
    if (!isRef(id)) return id;
    const entry = objects.get(id);
    return entry && 'value' in entry ? entry.value : undefined;
  };
  const catalog = value(trailer?.['/Root']);
  if (!isDict(catalog)) return [];
  const pages: string[] = [];
  const seen = new Set<string>();
  // An indirect /Kids array is walked once, however many nodes name it; a direct one belongs to its node. So the walk
  // takes time in proportion to the objects and their arrays, with no step budget to cut it short and lose pages.
  const seenArrays = new Set<string>();
  const stack: unknown[] = [catalog['/Pages']];
  while (stack.length > 0) {
    const id = stack.pop();
    if (!isRef(id) || seen.has(id)) continue;
    seen.add(id);
    const node = value(id);
    if (!isDict(node)) continue;
    const kidsValue = node['/Kids'];
    if (isRef(kidsValue)) {
      if (seenArrays.has(kidsValue)) continue;
      seenArrays.add(kidsValue);
    }
    const kids = value(kidsValue);
    if (node['/Type'] === '/Page' || !Array.isArray(kids)) {
      if (node['/Type'] !== '/Pages') pages.push(id);
      continue;
    }
    for (let index = kids.length - 1; index >= 0; index--) stack.push(kids[index]);
  }
  return pages;
}

/**
 * The sweep (decision 7) on the plain copy, written as an update into a new plain copy, even when nothing changes:
 * missing drawing removed from pages, damaged streams kept as far as they unpack or emptied, a page whose drawing
 * decodes past the cap stopping the job.
 */
async function sweep(
  plain: Uint8Array,
  fresh: (bytes: Uint8Array) => Promise<Qpdf>,
  meter: Meter,
  Inflate: Fflate['Inflate'],
  given: Limits,
  onWriting: (percent: number) => void,
  writeLimit: number,
  allowance: PackAllowance,
): Promise<{ bytes: Uint8Array; changed: boolean }> {
  // Past the listing cap there is nothing to list: no stream is judged and no page changed, and the update is empty.
  const dicts = readDictionaries(await fresh(plain), [], given.listingCap);
  const objects = dicts?.objects ?? new Map<string, ObjectEntry>();
  const update = new Map<string, unknown>();
  const isStream = (id: unknown) => isRef(id) && 'stream' in (objects.get(id) ?? {});

  // Missing drawing: a page's /Contents entries that are not streams are removed (none left: a blank page).
  const pageIds = pagesOf(objects, dicts?.trailer ?? null);
  const pageOfStream = new Map<string, number>();
  const pageStreams: string[][] = [];
  for (const [index, id] of pageIds.entries()) {
    const entry = objects.get(id);
    if (!entry || !('value' in entry) || !isDict(entry.value)) {
      pageStreams.push([]);
      continue;
    }
    const dict = entry.value;
    const contents = dict['/Contents'];
    let streams: string[] = [];
    if (contents === undefined) {
      // No drawing at all: a blank page.
    } else if (isStream(contents)) streams = [contents as string];
    else {
      const indirect = isRef(contents) ? objects.get(contents) : undefined;
      const list = Array.isArray(contents) ? contents : indirect && 'value' in indirect && Array.isArray(indirect.value) ? indirect.value : undefined;
      if (list) streams = list.filter(isStream) as string[];
      if (!list || streams.length !== list.length) {
        const changed: Dict = { ...dict };
        if (streams.length === 0) delete changed['/Contents'];
        else changed['/Contents'] = streams;
        update.set(id, { value: changed });
      }
    }
    pageStreams.push(streams);
    for (const stream of streams) if (!pageOfStream.has(stream)) pageOfStream.set(stream, index + 1);
  }

  // The page tree (fix-page-tree-counts, design decision 9): on the plain copy qpdf has already made kids written in place
  // objects and copied repeated pages; every node's /Count is set to the pages below it and its /Type to /Pages, every
  // kid's /Parent to the node listing it, every page typed /Page, the root's /Parent removed, and every /Kids made an
  // array of indirect dictionaries only (an entry naming a missing object, or anything else, dropped; a /Kids that is
  // not an array emptied), so the result passes the check. A tree that already passes is left as it is, so such a
  // file's repair is byte for byte what it was.
  const tree = dicts ? pageTreeCounts(dicts) : undefined;
  if (tree?.problem !== undefined) {
    const { counts, parents, kinds, root } = tree;
    const dictOf = (id: string): Dict | undefined => {
      const held = update.get(id) as { value?: unknown } | undefined;
      if (held && isDict(held.value)) return held.value;
      const entry = objects.get(id);
      return entry && 'value' in entry && isDict(entry.value) ? entry.value : undefined;
    };
    const fix = (id: string, change: (dict: Dict) => boolean) => {
      const dict = dictOf(id);
      if (!dict) return;
      const changed: Dict = { ...dict };
      if (change(changed)) update.set(id, { value: changed });
    };
    const isKid = (entry: unknown) => isRef(entry) && dictOf(entry) !== undefined;
    for (const [id, count] of counts) {
      fix(id, (dict) => {
        let changed = false;
        const set = (key: string, value: unknown) => {
          dict[key] = value;
          changed = true;
        };
        if (dict['/Count'] !== count) set('/Count', count);
        if (dict['/Type'] !== '/Pages') set('/Type', '/Pages');
        if (id === root && Object.hasOwn(dict, '/Parent')) {
          delete dict['/Parent'];
          changed = true;
        }
        const kids = dict['/Kids'];
        const held = isRef(kids) ? objects.get(kids) : undefined;
        if (Array.isArray(kids)) {
          if (!kids.every(isKid)) set('/Kids', kids.filter(isKid));
        } else if (isRef(kids) && held && 'value' in held && Array.isArray(held.value)) {
          // An indirect /Kids array: cleaned where it is.
          const list = held.value as unknown[];
          if (!list.every(isKid)) update.set(kids, { value: list.filter(isKid) });
        } else set('/Kids', []);
        return changed;
      });
    }
    for (const [id, parent] of parents) fix(id, (dict) => (dict['/Parent'] === parent ? false : ((dict['/Parent'] = parent), true)));
    for (const [id, kind] of kinds) if (kind === 'page') fix(id, (dict) => (dict['/Type'] === '/Page' ? false : ((dict['/Type'] = '/Page'), true)));
  }

  // Damaged streams: raw data judged by our own capped decoders.
  const decoded = new Map<string, number>();
  const judged: { id: string; length: number | undefined }[] = [];
  for (const [id, entry] of objects) {
    if (!('stream' in entry)) continue;
    const dict = entry.stream.dict;
    const judge = judgeOf(dict);
    const length = typeof dict['/Length'] === 'number' && Number.isFinite(dict['/Length']) && dict['/Length'] >= 0 ? dict['/Length'] : undefined;
    if (judge === 'plain' && length !== undefined) decoded.set(id, length);
    if (judge === 'flate' || judge === 'content') judged.push({ id, length });
  }
  const batches = rawBatches(judged, undefined, given.batchIds);
  // The backstop follows the batches planned (rawBatches also splits by stated bytes), so the copy bound comes first.
  meter.maxInstances = instanceBound(batches.length * given.batchIds, given.batchIds);
  let spent = 0;
  const budget = sweepBudget(plain.length, given);
  const spend = (bytes: number) => {
    spent += bytes;
    if (spent > budget) throw new OutputLimit();
  };
  const tooLarge = (id: string) => {
    const page = pageOfStream.get(id);
    if (page !== undefined) throw new PageTooLarge(page);
  };
  const replacements = new Map<string, { dict: Dict; data: Uint8Array }>();
  // Recovered bytes kept until the update is written. Past the budget, a further damaged stream is emptied, as damage
  // in other filters is, rather than failing the job: a genuine file with several large damaged pictures still gives
  // a file that passes the check, and memory stays bounded.
  let kept = 0;
  const keepBudget = keptBudget(plain.length, given);
  const replace = (id: string, dict: Dict, recovered: Uint8Array) => {
    let data = recovered;
    if (kept + data.length > keepBudget) data = new Uint8Array(0);
    kept += data.length;
    const keptDict: Dict = { ...dict };
    for (const key of ['/Filter', '/DecodeParms', '/Length', '/DL']) delete keptDict[key];
    replacements.set(id, { dict: keptDict, data });
  };
  for await (const batch of readRawStreams(() => fresh(plain), [], batches)) {
    for (const [id, raw] of batch) {
      batch.delete(id);
      const dict = (objects.get(id) as { stream: { dict: Dict } }).stream.dict;
      if (judgeOf(dict) === 'flate') {
        if (!isZlib(raw)) {
          replace(id, dict, new Uint8Array(0));
          continue;
        }
        const read = inflateReadable(raw.subarray(2), Inflate, given.pageDecode, spend);
        if (read.kind === 'too-large') tooLarge(id);
        else {
          decoded.set(id, read.data.length);
          if (read.kind === 'cut') replace(id, dict, read.data);
        }
      } else {
        const read = decodeContent(raw, dict, () => undefined, Inflate, spend);
        if (read.kind === 'too-large') tooLarge(id);
        else if (read.kind === 'decoded') decoded.set(id, read.data.length);
        else replace(id, dict, new Uint8Array(0));
      }
    }
  }
  // A page's drawing, decoded, past the cap.
  for (const [index, streams] of pageStreams.entries()) {
    let sum = 0;
    for (const stream of streams) sum += decoded.get(stream) ?? 0;
    if (sum > given.pageDecode) throw new PageTooLarge(index + 1);
  }

  // The update, always written, so the instances a job starts never tell whether anything changed. A copy past the
  // listing cap was never judged, so it counts as changed: it is never called sound.
  const changed = !dicts || update.size > 0 || replacements.size > 0;
  const qpdf = await fresh(plain);
  qpdf.mkdir('/upd');
  const entries: string[] = [];
  for (const [id, entry] of update) entries.push(entryText(id, entry));
  let index = 0;
  // The update's size, its data files included: all this write packs, as the plain copy's streams are packed already
  // and it writes no object streams (bound-qpdf-packing).
  let updateBytes = 0;
  for (const [id, { dict, data }] of replacements) {
    const datafile = `/upd/${index++}`;
    qpdf.write(datafile, data);
    updateBytes += data.length;
    entries.push(entryText(id, { stream: { dict, datafile } }));
    replacements.delete(id);
  }
  const updateText = new TextEncoder().encode(`${opening(dicts?.max ?? 0)}${entries.join(',')}}]}`);
  updateBytes += updateText.length;
  qpdf.write('/update.json', updateText);
  const pack = allowance.grant(updateBytes);
  const written = cappedWrite(
    qpdf,
    writeLimit,
    (capped) => callWithArgumentFile(capped, ['--progress', '/in.pdf', '--update-from-json=/update.json', '--object-streams=disable', '/out.pdf'], { pack }),
    onWriting,
  );
  if (!finished(written.code)) throw new RepairFailed();
  return { bytes: qpdf.read('/out.pdf'), changed };
}

/**
 * What qpdf makes of the file, on the qpdf given (holding it as /in.pdf, let go when this returns): `sound` when its
 * structural check (`checkWritten`, which unpacks no stream: bound-final-check) finishes with exit 0 and only its own
 * lines, the file starts with `%PDF-` and ends with `%%EOF`, and its page tree passes the shared check; this is only a
 * candidate for nothing to repair, which the job settles after the plain copy and the sweep. `yes` when qpdf reads it
 * otherwise (its check finishes, or it counts its pages); `no` when it cannot. qpdf's own view is listed and judged by
 * the filter check first, before the check or any rewrite reads a stream (fix-filter-chains, decision 6): a listing past its bounds, a stream qpdf would unpack
 * without bound, or pages listed too many times stop the job with `RepairFailed`; a file qpdf cannot list goes the
 * pdf-lib route (`no`), whose own view is judged before its bytes reach qpdf. With `start` (the browser's decompressor),
 * the listing makes the early estimate first (fix-listing-estimate).
 */
async function qpdfReads(checker: Qpdf, file: Uint8Array, passwordArgs: readonly string[], start: InflateStart | undefined, opening: OpeningAllowance): Promise<'clean' | 'yes' | 'no'> {
  // Each call below opens the visitor's bytes, so each spends one opening of the job's allowance (bound-object-streams).
  const open = () => spendOpening(opening, () => new RepairFailed());
  // Every call here reads the file's own bytes, so all of them share this qpdf's one memory budget (`maxListingGrowth`,
  // as at reading). The listing comes first: past its bounds it is a file the reading turned away as too many parts,
  // and a job sent one anyway stops before qpdf unpacks anything.
  const judged = await judgedTree(checker, file, passwordArgs, start, opening);
  if (judged === 'no') return 'no';
  const { walked, linearizations } = judged;
  // The structural check reads every object and parses no drawing (bound-final-check); a check refused its growth did
  // not finish, so the file is not clean and goes on to the count.
  const bounded = { growth: maxListingGrowth };
  open();
  const checked = checkWritten(checker, '/in.pdf', passwordArgs, bounded);
  if (!checked.refusedGrowth && checked.code === 0 && onlyCheckLines(checked.printed) && startsWithHeader(file) && endsWithEof(file)) {
    // Nothing to repair also needs the page tree to pass (fix-page-tree-counts).
    if ('pages' in walked) return linearizationAgrees(linearizations, walked.pages) ? 'clean' : 'yes';
    if (walked.problem === 'repeats' || walked.problem === 'depth') throw new RepairFailed();
    return 'yes';
  }
  if (!checked.refusedGrowth && finished(checked.code)) return 'yes';
  open();
  const counted = checker.call([...passwordArgs, '--show-npages', '/in.pdf'], bounded);
  if (counted.refusedGrowth) throw new RepairFailed();
  const pages = Number(counted.out.split('\n').find((line) => /^\d+$/.test(line.trim())));
  return finished(counted.code) && Number.isInteger(pages) && pages > 0 ? 'yes' : 'no';
}

/**
 * qpdf's own view, listed and judged (fix-filter-chains, decision 6), then walked: only the walk's result leaves this
 * function, so the parsed listing is let go before the check grows qpdf's memory (stage 2, architect). `no` when qpdf
 * cannot list the file; a listing past its bounds or a stream qpdf would unpack without bound stops the job.
 */
async function judgedTree(
  checker: Qpdf,
  file: Uint8Array,
  passwordArgs: readonly string[],
  start: InflateStart | undefined,
  opening: OpeningAllowance,
): Promise<{ walked: ReturnType<typeof pageTree>; linearizations: Dict[] } | 'no'> {
  spendOpening(opening, () => new RepairFailed());
  // The early estimate runs before the check now, so on a damaged file it reads the file's own sections, which a
  // rebuilt cross-reference may not follow; its 'over' still stops the job, a refusal either way, crafted files only
  // (stage 2, code review; design decision 6).
  const judged = await judgedListing(checker, file, passwordArgs, start);
  if (judged === 'no') return 'no';
  const { walked, linearizations, plan, trusted } = judged;
  // The re-pack count (bound-stream-unpacking, design decision 5), on this same qpdf once its listing is let go: a
  // stream the plain copy would unpack past the file's budgets stops the job before any check or rewrite.
  let call = 0;
  if ((await repackProblem(plan, file.length, trusted, (ids) => (opening.spend() ? readRawHere(checker, passwordArgs, ids, call++) : 'over'), async () => start)) === 'packed') throw new RepairFailed();
  return { walked, linearizations };
}

/** The listing of `judgedTree`, judged and let go: only what the walk and the re-pack count need leaves this function. */
async function judgedListing(checker: Qpdf, file: Uint8Array, passwordArgs: readonly string[], start: InflateStart | undefined) {
  const listed = await listBounded(checker, passwordArgs, undefined, start ? { file, start } : undefined);
  if (listed === 'over') throw new RepairFailed();
  if (typeof listed === 'string') return 'no';
  if (filterProblem(listed) === 'packed') throw new RepairFailed();
  // Only a linearization dictionary whose /L is the file's length counts: as in qpdf's `isLinearized`, one that does
  // not match is a file appended to since (an incremental update), which no reader treats as linearized.
  const linearizations: Dict[] = [];
  for (const entry of listed.objects.values()) {
    if ('value' in entry && isDict(entry.value) && '/Linearized' in entry.value && entry.value['/L'] === file.length) linearizations.push(entry.value);
  }
  // Streams whose stated lengths add up past the file (stage 2, task 7.1) count as past the budget, as at reading.
  const plan = overlapProblem(listed, file.length) === 'packed' ? 'packed' : countedStreams(listingSource(listed));
  return { walked: pageTree(listed), linearizations, plan, trusted: listed.clean === true };
}

/**
 * The linearization ("fast web view") dictionaries whose `/L` is the file's length agree with the walked tree: none,
 * or exactly one whose page count (`/N`) and first page (`/O`) match it. qpdf's `--check` judged the whole linearization, reading its hint
 * stream; the structural check does not (bound-final-check), so a file whose linearization names a decoy first page or
 * another page count is not called sound, and its repair writes it without one. Nothing is unpacked here.
 */
function linearizationAgrees(linearizations: readonly Dict[], pages: readonly string[]): boolean {
  if (linearizations.length === 0) return true;
  // Two that both claim the whole file: a reader could take either, so the file is not called sound.
  if (linearizations.length > 1) return false;
  const [linearization] = linearizations as [Dict];
  const first = pages[0]?.split(' ')[0];
  return linearization['/N'] === pages.length && String(linearization['/O']) === first;
}

/**
 * The pdf-lib route up to pdf-lib's saved bytes: the pre-pass, pdf-lib's reader and writer under the guards (a guard's
 * stop is `OutputLimit`, even when pdf-lib swallowed it). Only the saved bytes leave this function, so the rewritten
 * input and pdf-lib's document are let go before qpdf writes them.
 */
async function savedByPdflib(tools: EngineTools, file: Uint8Array, password: string | undefined, given: Limits): Promise<Uint8Array> {
  const lib = await need<typeof PdfLib>(tools, 'pdflib');
  const rebuilt = rebuild(file, budgetFor(file.length));
  const read = await readWithPdflib(lib, rebuilt.bytes, file.length, password, rebuilt.encrypt, given, rebuilt.ends);
  if (read.kind === 'stopped') throw new OutputLimit();
  if (read.kind === 'needs-password' || read.kind === 'wrong-password') throw new Error('A password did not open the file.');
  if (read.kind !== 'read' || read.pages < 1) throw new RepairFailed();
  const doc = read.doc;
  // The reading turned such a file away; a job sent one anyway stops before qpdf unpacks it (fix-filter-chains).
  if (filterProblemIn(pdflibFilterSource(lib, doc)) === 'packed') throw new RepairFailed();
  if ((await pdflibRepacked(lib, doc, file.length, tools)) === 'packed') throw new RepairFailed();
  const saved = await savedUnderGuards(doc, file.length, given);
  if (saved.record.stopped) throw new OutputLimit();
  if (saved.error !== undefined || !saved.value) throw new RepairFailed();
  return saved.value;
}

/**
 * pdf-lib's `save()` under the guards, with a token for `input` bytes: the saved bytes, or the error, and the token's
 * record, whose stop is there even when pdf-lib swallowed it. Exported for the tests of the save-time guard.
 */
export function savedUnderGuards(doc: PdfLib.PDFDocument, input: number, given: Limits = limits) {
  return withGuards(tokenFor(input, given), () =>
    doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false, objectsPerTick: Number.POSITIVE_INFINITY }),
  );
}

/**
 * The engine, with the limits given; tests pass small ones. `route: 'pdflib'` (tests only) sends a file qpdf reads
 * through the pdf-lib route, to compare it with qpdf's own rewrite.
 */
export function makeRun(given: Limits = limits, { route }: { route?: 'pdflib' } = {}): Engine<Options> {
  return async (files, options, onProgress, tools) => {
    const file = files[0];
    if (!file || files.length !== 1) throw new Error('Repair PDF takes one file.');
    const password = passwordFrom(options);
    const passwordArgs = passwordArgsFor(password);
    onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
    const meter = new Meter(given.c * file.length + given.copyBase);
    const fresh = async (bytes: Uint8Array) => {
      meter.add(bytes.length);
      return freshQpdf(tools, bytes);
    };
    const writing = (from: number, to: number) => (percent: number) => onProgress({ stage: 'writing', percent: from + ((to - from) * percent) / 100 });

    // The qpdf route. A file qpdf reads with no warning, starting with %PDF- and ending with %%EOF, is only a candidate
    // for nothing to repair: every readable file goes through the same steps (bound-final-check, design decision 3).
    // The opening count (bound-object-streams, design decision 6), on the first instance, before qpdf opens the file:
    // over stops the job as too damaged; over by the scan of a chain the count could not read goes straight to the
    // pdf-lib route, with no qpdf call on the visitor's bytes; otherwise each opening spends from the job's allowance.
    const first = route === undefined ? await fresh(file) : undefined;
    const counted = first ? await countOpening(first, file, passwordArgs, tools, { budgets: jobOpenings }) : undefined;
    if (counted?.kind === 'over' && !counted.doubt) throw new RepairFailed();
    const opening = counted?.kind === 'over' ? undefined : counted?.allowance;
    const reads = first && opening ? await qpdfReads(first, file, passwordArgs, await inflateFrom(tools), opening) : 'no';
    const readable = reads !== 'no';
    let copiedCleanly = false;
    // The plain copy, held in an object so it can be let go once the sweep has written its update.
    const held: { plain?: Uint8Array; swept?: Uint8Array } = {};
    if (readable) {
      try {
        meter.add(file.length);
        // No grant for either first copy: each starts from bytes qpdf has not written, so it packs at level 1.
        held.plain = await rewrite(tools, file, passwordArgs, ['--decrypt', '--object-streams=disable'], writing(0, 25), {
          failed: () => new RouteFailed(),
          limit: plainLimit(file.length),
          opening: openingStep(file, passwordArgs, tools, opening, () => new RepairFailed()),
          onCode: (code) => {
            copiedCleanly = code === 0;
          },
        });
      } catch (error) {
        if (!(error instanceof RouteFailed)) throw error;
      }
    }

    // The pdf-lib route: the pre-pass, pdf-lib's reader and writer under the guards, then qpdf.
    if (!held.plain) {
      const bytes = await savedByPdflib(tools, file, password, given);
      meter.add(bytes.length);
      // pdf-lib's saved bytes hold no object streams, so they are not counted again (design decision 6).
      held.plain = await rewrite(tools, bytes, [], ['--object-streams=disable'], writing(0, 25), { failed: () => new RepairFailed(), limit: plainLimit(file.length), opening: 'output' });
    }

    const { Inflate } = await need<Fflate>(tools, 'fflate');
    // The update and the final write are both capped from the plain copy's size, so the caps do not compound.
    const writeLimit = oneFileLimit(held.plain.length);
    // One packing allowance for the job, from the visitor's file (bound-qpdf-packing).
    const allowance = new PackAllowance(file.length);
    const swept = await sweep(held.plain, fresh, meter, Inflate, given, writing(25, 35), writeLimit, allowance);
    held.swept = swept.bytes;
    delete held.plain;
    const nothingToRepair = reads === 'clean' && copiedCleanly && !swept.changed;

    // The final write, with object streams, and a fresh qpdf's check; the swept copy is let go before the check.
    meter.add(held.swept.length);
    // The swept copy is qpdf's own plain write, so generating object streams packs only its object text: its size.
    const pack = allowance.grant(held.swept.length);
    const out = await rewrite(tools, held.swept, [], ['--object-streams=generate'], writing(35, 50), { failed: () => new RepairFailed(), limit: writeLimit, pack, opening: 'output' });
    delete held.swept;
    onProgress({ stage: 'writing', percent: 55 });
    const final = await fresh(out);
    // The check and the listing after it share this qpdf's one memory budget (`maxListingGrowth`). A result that would
    // grow qpdf past it, at either, or whose listing passes the cap, is not called too damaged: the shared words for a
    // new file far larger than expected (a job has no too-many-parts words; design departure 15).
    const checked = checkWritten(final, '/in.pdf', [], { growth: maxListingGrowth });
    if (checked.refusedGrowth) throw new OutputLimit();
    if (!finished(checked.code)) throw new RepairFailed();
    // The result's page tree must pass the shared check, listed on the same qpdf (fix-page-tree-counts).
    // No early estimate here: the result is qpdf's own output after its check (fix-listing-estimate, design decision 1).
    const listed = await listBounded(final, []);
    if (listed === 'over') throw new OutputLimit();
    if (typeof listed === 'string' || !('pages' in pageTree(listed))) throw new RepairFailed();
    if (nothingToRepair) return [];
    onProgress({ stage: 'writing', percent: 95 });
    onProgress({ stage: 'writing', percent: 100 });
    return [out];
  };
}

export const run: Engine<Options> = makeRun();
