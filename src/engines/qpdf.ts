// A thin wrapper around qpdf compiled to WebAssembly. It runs qpdf like a
// command, on files kept in qpdf's own memory, and catches what qpdf prints so
// that nothing reaches the console. No page, no network: the caller says where
// the WebAssembly file is, and the worker or a Node test passes that in.
//
// On a qpdf upgrade, check what this file relies on in the Emscripten glue (`@neslinesli93/qpdf-wasm`'s qpdf.js):
// - `capFile` finds the file system's error and a file's own write step by what they do, as their names are shortened;
// - the memory bound (`call`'s `growth`) relies on the glue growing qpdf's memory only through
//   `WebAssembly.Memory.prototype.grow` (its `emscripten_resize_heap` calls `wasmMemory.grow`), on qpdf running
//   synchronously inside `callMain`, and on the module's `HEAP8` view following the memory, read for its size before
//   a bounded call (`tests/unit/qpdf-growth.test.ts` holds a stand-in to the rule; `page-tree-reading.test.ts` the real
//   glue). A glue that grew memory any other way would leave the bound silently off.

import { spendGrant, type PackGrant } from './pack';
import type { EngineTools } from './types';

/**
 * The packing level every qpdf call starts with (bound-qpdf-packing, design decision 1): level 1, at most about 32 ms
 * per MiB packed on any data measured. Put first by the wrapper's `call`, so no write can leave it out. A call that
 * writes no file is unaffected (measured on `--show-npages`, `--json`, `--check` and the `/dev/null` check).
 */
export const quickPack = ['--compression-level=1'] as const;
/**
 * The level a call that holds a grant from its job's packing allowance (pack.ts) starts with: qpdf's own default, 6,
 * always passed, as qpdf keeps the level of an earlier write for the whole instance (measured).
 */
export const grantedPack = ['--compression-level=6'] as const;

/** The parts of the Emscripten module that are used here. */
type QpdfModule = {
  callMain(args: string[]): number;
  /** qpdf's memory as bytes; the glue makes a new view on each growth, so its buffer is the memory's size now. */
  HEAP8?: Int8Array;
  FS: {
    init(input: null, output: (code: number | null) => void, error: (code: number | null) => void): void;
    mkdir(path: string): void;
    writeFile(path: string, data: Uint8Array): void;
    readFile(path: string): Uint8Array;
    unlink(path: string): void;
    stat(path: string): { size: number };
    open(path: string, flags: string): { node?: Record<string, unknown> };
    write(stream: unknown, buffer: Uint8Array, offset: number, length: number): number;
    close(stream: unknown): void;
  };
};

type QpdfFactory = (options: Record<string, unknown>) => Promise<QpdfModule>;

/** One run of qpdf. A fresh one is made for each engine call, so a crash or used memory never carries over. */
export type Qpdf = {
  /** Makes a folder in qpdf's memory. */
  mkdir(path: string): void;
  /** Writes a file into qpdf's memory. Paths are made up by the engine, never taken from a file name. */
  write(path: string, data: Uint8Array): void;
  read(path: string): Uint8Array;
  /**
   * Adds bytes to the end of a file in qpdf's memory, making it if it is not there, so a large
   * file can be written in pieces and each piece let go once it is in (the drawing step's update).
   */
  append(path: string, data: Uint8Array): void;
  /** Removes a file from qpdf's memory, so a step that has read it does not keep it twice. */
  remove(path: string): void;
  /** A file's length in bytes, read without reading the file. */
  size(path: string): number;
  /**
   * Makes an empty file at `path` that refuses any write past `limit` bytes, so
   * qpdf, writing to it, fails as soon as it passes the limit and never fills
   * memory with more. Gives false when this build of qpdf does not let the file
   * be capped; the caller then still checks the size afterwards.
   */
  capFile(path: string, limit: number): boolean;
  /**
   * Whether a file made by `capFile` has refused a write. qpdf does not always say so: writing
   * object streams, it can finish with exit 0 and leave the file cut off at the cap.
   */
  refused(path: string): boolean;
  /**
   * Runs qpdf with these arguments. Gives its exit code, what it wrote as its
   * answer (`out`, standard output) and everything it printed (`printed`,
   * standard output and its warnings and errors together).
   *
   * With `growth`, qpdf's own memory may grow by at most that many bytes over its size when the first call with
   * `growth` on this qpdf started: one budget for the whole instance, not one per call, as WebAssembly memory never
   * shrinks (an earlier call's growth is reused by a later one) and two calls each bounded alone would together allow
   * twice the bound. A larger growth is refused, as the browser refuses memory it does not have, so qpdf stops (its
   * allocation fails) and `refusedGrowth` is true. For every step that reads a file's own bytes, which a crafted file
   * could otherwise make take far more memory than any genuine file needs (qpdf unpacks a whole object stream to read
   * any object in it, with no limit of its own): counting its pages and listing its dictionaries.
   *
   * Every call starts with `quickPack`, or with `grantedPack` when `pack` holds an unused grant from the job's packing
   * allowance (each grant buys one call), so qpdf packs what it writes at level 1 unless a write could count it.
   */
  call(args: string[], options?: CallOptions): { code: number; out: string; printed: string; refusedGrowth?: boolean };
  /** Called with each line qpdf prints while it runs, such as write progress. */
  onLine: ((line: string) => void) | null;
};

/** What a qpdf call may carry besides its arguments: a memory bound, and a grant to pack at level 6. */
export type CallOptions = { growth?: number; pack?: PackGrant | undefined };

/** Exit codes that mean qpdf finished: 0, or 3 when it finished with warnings. */
export const finished = (code: number) => code === 0 || code === 3;

/**
 * The structural check every job runs where it once ran `qpdf --check` (bound-final-check, design decision 1): qpdf
 * reads the file at `path` (its header, cross-reference table, trailer, encryption and password, and every object)
 * and writes it to `/dev/null`, unpacking no stream and parsing no page's drawing, so a stream named many times or
 * packed tightly costs nothing more. Judge its exit with `finished`, as `--check`'s was. The password arguments go only
 * into qpdf's in-memory argument list, never a file, so a password holding a line break works as it does elsewhere.
 * A write to `/dev/null` and qpdf's one JSON work on the same instance in either order (measured). `options` go to
 * `call` as they are (Repair PDF holds its checks to the listing's memory budget).
 */
export function checkWritten(qpdf: Qpdf, path: string, passwordArgs: readonly string[] = [], options?: Parameters<Qpdf['call']>[1]): ReturnType<Qpdf['call']> {
  return qpdf.call([...passwordArgs, '--decode-level=none', '--stream-data=preserve', path, '/dev/null'], options);
}

/**
 * The new file, and the update that makes it, would pass their size budget.
 * Known to the worker by its name, so the page can say so in its own sentence.
 * Moved unchanged from stamp.ts, which re-exports it.
 */
export class OutputLimit extends Error {
  override name = 'OutputLimit';
  /**
   * `'shared'` when the chosen pages alone fit the budget and what they share (`sharedBytes`, such as Sign PDF's
   * picture) is what would pass it, found before anything is drawn, so the tool can say so in its own sentence.
   */
  readonly reason: 'shared' | undefined;
  constructor(reason?: 'shared') {
    super('The new file would pass its size limit.');
    this.reason = reason;
  }
}

const writeProgress = /write progress:\s*(\d+(?:\.\d+)?)%/;

/** qpdf's "write progress: N%" line, as a percentage of at most 100, or undefined for any other line. */
export function writePercent(line: string): number | undefined {
  const match = writeProgress.exec(line);
  return match ? Math.min(100, Number(match[1])) : undefined;
}

/**
 * Runs `call` (one qpdf write to /out.pdf, with `--progress`) with /out.pdf capped at `limit`, reporting qpdf's
 * write progress (never backwards, never repeated). Throws `OutputLimit` when the capped file refused a write,
 * when qpdf said no space was left, or when the finished file is past the limit. When the call finished, removes
 * /in.pdf before returning, so the caller can read /out.pdf without holding the input twice. Gives the call's
 * result; the caller decides what an unfinished exit means. What qpdf printed is never passed on.
 */
export function cappedWrite(
  qpdf: Qpdf,
  limit: number,
  call: (qpdf: Qpdf) => ReturnType<Qpdf['call']>,
  onWriting?: (percent: number) => void,
): ReturnType<Qpdf['call']> {
  const capped = qpdf.capFile('/out.pdf', limit);
  let last = -1;
  qpdf.onLine = (line) => {
    const percent = writePercent(line);
    if (percent === undefined || percent <= last) return;
    last = percent;
    onWriting?.(percent);
  };
  let written: ReturnType<Qpdf['call']>;
  try {
    written = call(qpdf);
  } finally {
    qpdf.onLine = null;
  }
  // qpdf can finish with exit 0 and a cut-off file when a write is refused while it writes object streams,
  // so the capped file's own record is asked first.
  if (qpdf.refused('/out.pdf') || (capped && /no space left/i.test(written.printed))) throw new OutputLimit();
  if (!finished(written.code)) return written;
  if (qpdf.size('/out.pdf') > limit) throw new OutputLimit();
  qpdf.remove('/in.pdf');
  return written;
}

/**
 * The size budget for a tool that writes one PDF again as one new file: twice the input and 16 MB. Encryption adds
 * at most 32 bytes to each string and stream; decrypting and repacking remove bytes. Shared by Protect with a
 * password, Remove a password and Compress to a target size's first write.
 */
export function oneFileLimit(size: number): number {
  return 2 * size + 16 * 1024 * 1024;
}

/** qpdf's arguments for one rewrite: the input's password arguments, /in.pdf, the tool's own options, then /out.pdf. */
export function rewriteArgs(passwordArgs: readonly string[], extraArgs: readonly string[]): string[] {
  return ['--progress', ...passwordArgs, '/in.pdf', ...extraArgs, '--', '/out.pdf'];
}

/**
 * Writes `bytes` again as one new file on a fresh qpdf of its own, with the tool's own options, capped at `limit`
 * (`oneFileLimit` unless given). The writer lives only in this function, and the capped write removes /in.pdf
 * before /out.pdf is read, so the input is let go before the output is held. Throws `OutputLimit` past the cap,
 * "A password did not open the file." when qpdf said the password was missing or wrong, and, for any other unfinished
 * write, the tool's own fixed `failed` sentence, or the error `failed` makes when it is a function. The password arguments go only into qpdf's in-memory argument
 * list; what qpdf printed is never passed on.
 */
export async function rewrite(
  tools: EngineTools,
  bytes: Uint8Array,
  passwordArgs: readonly string[],
  extraArgs: readonly string[],
  onWriting: (percent: number) => void,
  {
    failed,
    limit = oneFileLimit(bytes.length),
    onCode,
    pack,
    opening,
  }: {
    failed: string | (() => Error);
    limit?: number;
    /** Told qpdf's exit code once the write finished (0 or 3). */
    onCode?: (code: number) => void;
    /**
     * A grant to pack at level 6, for a write whose input is a copy qpdf already wrote plain (Repair PDF's final
     * write). A rewrite of a visitor's own bytes never has one: what it packs is not known before it runs.
     */
    pack?: PackGrant | undefined;
    /**
     * The opening count (bound-object-streams): run on the writer, holding `bytes` at /in.pdf, before qpdf opens them
     * (`openingStep` in inspect.ts, which counts or spends from an allowance and throws past it), or `'output'` for
     * bytes the job itself made with no object streams (Repair PDF's copies), which are not counted again.
     */
    opening: ((writer: Qpdf) => Promise<void>) | 'output';
  },
): Promise<Uint8Array> {
  const writer = await qpdfFrom(tools);
  writer.write('/in.pdf', bytes);
  if (opening !== 'output') await opening(writer);
  const written = cappedWrite(writer, limit, (qpdf) => qpdf.call(rewriteArgs(passwordArgs, extraArgs), { pack }), onWriting);
  if (!finished(written.code)) {
    if (saidInvalidPassword(written.printed)) throw new Error('A password did not open the file.');
    // A function makes the tool's own error (Repair PDF's `RepairFailed`); a string is the tool's fixed sentence.
    throw typeof failed === 'string' ? new Error(failed) : failed();
  }
  onCode?.(written.code);
  return writer.read('/out.pdf');
}

/**
 * Makes a fresh qpdf. `load` brings in the Emscripten factory (late, so the
 * script is fetched only when needed); `wasm` is the address or path of
 * `qpdf.wasm`.
 */
export async function createQpdf(load: () => Promise<unknown>, wasm: string): Promise<Qpdf> {
  const loaded = (await load()) as { default?: QpdfFactory } | QpdfFactory;
  const factory = (typeof loaded === 'function' ? loaded : loaded.default) as QpdfFactory;

  // One line in progress for each stream, so a warning never runs into an answer.
  // qpdf writes UTF-8 (its JSON holds document text, such as bookmark titles),
  // so the bytes of a line are kept and decoded whole.
  const lines: Record<'out' | 'err', number[]> = { out: [], err: [] };
  const utf8 = new TextDecoder();
  let out = '';
  let printed = '';
  // The capped files that have refused a write.
  const refusals = new Set<string>();
  // The memory's size when this qpdf's first bounded call started: every bounded call is held against it.
  const bound: { start?: number } = {};
  const qpdf: Qpdf = {
    onLine: null,
    mkdir: (path) => module.FS.mkdir(path),
    write: (path, data) => module.FS.writeFile(path, data),
    read: (path) => module.FS.readFile(path),
    append(path, data) {
      const stream = module.FS.open(path, 'a');
      try {
        let written = 0;
        while (written < data.length) {
          const step = module.FS.write(stream, data, written, data.length - written);
          if (!(step > 0)) throw new Error('A file in qpdf’s memory could not be written.');
          written += step;
        }
      } finally {
        module.FS.close(stream);
      }
    },
    remove: (path) => module.FS.unlink(path),
    size: (path) => module.FS.stat(path).size,
    refused: (path) => refusals.has(path),
    capFile(path, limit) {
      refusals.delete(path);
      module.FS.writeFile(path, new Uint8Array(0));
      // The file system's names are shortened in this build, so its parts are found by what they do:
      // the error a missing file throws, and the file's own table of read and write steps.
      let ErrnoError: (new (errno: number) => Error) | undefined;
      try {
        module.FS.stat('/no such file here');
      } catch (error) {
        ErrnoError = (error as { constructor: new (errno: number) => Error }).constructor;
      }
      const stream = module.FS.open(path, 'r');
      const node = stream.node;
      module.FS.close(stream);
      if (!node || !ErrnoError) return false;
      type Write = (stream: unknown, buffer: unknown, offset: number, length: number, position: number, canOwn?: boolean) => number;
      const key = Object.keys(node).find((name) => {
        const ops = node[name] as Record<string, unknown> | null;
        return typeof ops === 'object' && ops !== null && typeof ops.write === 'function' && typeof ops.read === 'function';
      });
      if (!key) return false;
      const ops = node[key] as Record<string, unknown> & { write: Write };
      const Refusal = ErrnoError;
      // ENOSPC: no space left. Each file has its own copy of the table, so other files are untouched.
      node[key] = {
        ...ops,
        write(stream: unknown, buffer: unknown, offset: number, length: number, position: number, canOwn?: boolean) {
          if (position + length > limit) {
            refusals.add(path);
            throw new Refusal(51);
          }
          return ops.write(stream, buffer, offset, length, position, canOwn);
        },
      };
      return true;
    },
    call(args, { growth, pack } = {}) {
      // The packing level first, always: qpdf keeps a level for the whole instance once a write has used it.
      const level = spendGrant(pack) ? grantedPack : quickPack;
      out = '';
      printed = '';
      lines.out = [];
      lines.err = [];
      let code: number;
      // The instance's one budget starts at the memory's size when its first bounded call starts.
      if (growth !== undefined) bound.start ??= module.HEAP8?.buffer.byteLength;
      const held = growth === undefined ? undefined : holdGrowth(growth);
      try {
        code = module.callMain([...level, ...args]);
      } catch (error) {
        // qpdf leaves through exit(), which Emscripten may throw as an exit status. Out of memory it may abort
        // instead: with its growth refused, that is the refusal's answer, not an error of this code.
        const status = (error as { status?: unknown }).status;
        if (typeof status === 'number') code = status;
        else if (held?.refused()) code = 2;
        else throw error;
      } finally {
        held?.release();
      }
      if (lines.out.length) take('out');
      if (lines.err.length) take('err');
      return held ? { code, out, printed, refusedGrowth: held.refused() } : { code, out, printed };
    },
  };

  /**
   * Refuses any growth of WebAssembly memory past `growth` bytes over the instance's start (`bound.start`, its size
   * when the first bounded call started; or, with a glue that shows no `HEAP8`, its size when a bounded call first
   * grew it), until released. qpdf runs synchronously inside `callMain`, so the only memory that grows meanwhile on
   * this thread is this qpdf's; the browser's own `grow` is put back when the call ends, whatever happens. Emscripten
   * tries a refused growth again with smaller steps and then reports the allocation as failed.
   */
  function holdGrowth(growth: number): { refused(): boolean; release(): void } {
    const proto = WebAssembly.Memory.prototype;
    const grow = proto.grow;
    let refused = false;
    proto.grow = function (this: WebAssembly.Memory, delta: number) {
      const start = (bound.start ??= this.buffer.byteLength);
      if (this.buffer.byteLength + delta * 65536 - start > growth) {
        refused = true;
        throw new RangeError('WebAssembly.Memory.grow(): Maximum memory size exceeded');
      }
      return grow.call(this, delta);
    };
    return {
      refused: () => refused,
      release: () => {
        proto.grow = grow;
      },
    };
  }

  function take(stream: 'out' | 'err') {
    const line = utf8.decode(new Uint8Array(lines[stream]));
    lines[stream] = [];
    if (stream === 'out') out += `${line}\n`;
    printed += `${line}\n`;
    qpdf.onLine?.(line);
  }
  const capture = (stream: 'out' | 'err') => (code: number | null) => {
    if (code === null) return;
    if (code === 10) take(stream);
    // Emscripten gives bytes as signed or unsigned numbers depending on the stream.
    else lines[stream].push(code & 0xff);
  };

  const module = await factory({
    locateFile: () => wasm,
    noInitialRun: true,
    // Emscripten's own notices, such as an abort, go nowhere rather than to the console.
    print: () => {},
    printErr: () => {},
    preRun: [(m: QpdfModule) => m.FS.init(null, capture('out'), capture('err'))],
  });
  return qpdf;
}

/** Takes qpdf from the tools the worker or a test passes in. */
export async function qpdfFrom(tools: EngineTools): Promise<Qpdf> {
  const make = tools.qpdf;
  if (!make) throw new Error('qpdf was not given to this engine.');
  return (await make()) as Qpdf;
}

/** Whether qpdf said the password was missing or wrong. */
export const saidInvalidPassword = (printed: string) => /invalid password/i.test(printed);
