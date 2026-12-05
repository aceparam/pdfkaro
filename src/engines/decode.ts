// The strict decoder for drawing streams: decodes a stream's raw data itself,
// within caps (`decodeContent`), only for the filters measured to reach it after
// the plain copy, or reports it not decoded. Moved out of the content reader
// (content.ts, which re-exports it) by fix-field-drawing-reads task 0.2, so the
// form tools can unpack field drawings without bringing the tokenizer. A pure
// module: no page, no network and no library of its own; fflate's Inflate, a
// resolver and a budget come in as arguments.
//
// Rules: openspec `tool-engines`, "Drawing instructions are decoded within
// caps", and add-content-reader's design.

import type { Dict } from './qpdf-json';
import { isZlib, pushPieces, type InflateClass } from './zlib';

/** A decode step's output, and the per-page cap of a tool that uses the reader. */
export const maxContentBytes = 64 * 1024 * 1024;
/** Filters in a chain. */
export const maxSteps = 4;

/** Counts bytes against the caller's budget; throws the caller's own error once it is passed. */
export type Spend = (bytes: number) => void;
/** Follows one reference to a direct value, or gives undefined. */
export type Resolve = (value: unknown) => unknown;

export type DecodedContent = { kind: 'decoded'; data: Uint8Array } | { kind: 'too-large' } | { kind: 'not-decoded' };

const isDictValue = (value: unknown): value is Dict => typeof value === 'object' && value !== null && !Array.isArray(value);
const isRefValue = (value: unknown): value is string => typeof value === 'string' && /^\d+ \d+ R$/.test(value);

type StepName = 'flate' | 'runlength' | 'lzw' | 'ascii85' | 'asciihex';
const stepNames: Record<string, StepName> = {
  '/FlateDecode': 'flate',
  '/Fl': 'flate',
  '/RunLengthDecode': 'runlength',
  '/RL': 'runlength',
  '/LZWDecode': 'lzw',
  '/LZW': 'lzw',
  '/ASCII85Decode': 'ascii85',
  '/A85': 'ascii85',
  '/ASCIIHexDecode': 'asciihex',
  '/AHx': 'asciihex',
};

/** Keys PDF.js reads before or instead of qpdf's, so readers could decode the stream differently. */
const differingKeys = ['/F', '/FFilter', '/FDecodeParms', '/DP'];

/** A predictor's parameters, with the standard's defaults. */
type Predictor = { predictor: number; colors: number; bits: number; columns: number };
type Step = { name: StepName; predictor: Predictor; earlyChange: number };

/** Thrown inside a step when its output would pass the cap; never leaves this module. */
class TooLarge extends Error {}
/** Thrown inside a step when its data breaks a rule; never leaves this module. */
class NotDecoded extends Error {}

const whole = (value: unknown, least: number, most: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= least && value <= most;

/** A step's parameters from its /DecodeParms dictionary (or none), or undefined when they cannot be taken. */
function stepOf(name: StepName, parms: unknown): Step | undefined {
  const step: Step = { name, predictor: { predictor: 1, colors: 1, bits: 8, columns: 1 }, earlyChange: 1 };
  if (parms === undefined || parms === null) return step;
  if (!isDictValue(parms)) return undefined;
  if ('/BPC' in parms) return undefined;
  const keys = Object.keys(parms);
  if (name !== 'flate' && name !== 'lzw') return keys.length === 0 ? step : undefined;
  const allowed = name === 'lzw' ? ['/Predictor', '/Colors', '/BitsPerComponent', '/Columns', '/EarlyChange'] : ['/Predictor', '/Colors', '/BitsPerComponent', '/Columns'];
  if (keys.some((key) => !allowed.includes(key))) return undefined;
  const predictor = parms['/Predictor'] ?? 1;
  const colors = parms['/Colors'] ?? 1;
  const bits = parms['/BitsPerComponent'] ?? 8;
  const columns = parms['/Columns'] ?? 1;
  const early = parms['/EarlyChange'] ?? 1;
  if (!whole(predictor, 1, 15) || (predictor > 2 && predictor < 10)) return undefined;
  if (!whole(colors, 1, 32) || !whole(columns, 1, 2 ** 24) || !whole(bits, 1, 16) || ![1, 2, 4, 8, 16].includes(bits)) return undefined;
  if (predictor === 2 && bits !== 8) return undefined;
  // PDF.js works the row out with 32-bit shifts; past this they would disagree.
  if (colors * bits * columns > 2 ** 31 - 1) return undefined;
  // A row over 1 MiB is refused, so undoing a predictor holds at most two rows of that size beside its pieces.
  if (predictor > 1 && Math.ceil((colors * bits * columns) / 8) > pieceSize) return undefined;
  if (early !== 0 && early !== 1) return undefined;
  step.predictor = { predictor, colors, bits, columns };
  step.earlyChange = early;
  return step;
}

/** The steps of a stream's filter, or undefined when the stream is not one the reader decodes. */
function stepsOf(dict: Dict, resolve: Resolve): Step[] | undefined {
  if (differingKeys.some((key) => key in dict)) return undefined;
  let filter = dict['/Filter'];
  if (isRefValue(filter)) filter = resolve(filter);
  let parms = dict['/DecodeParms'];
  if (isRefValue(parms)) parms = resolve(parms);
  let names: unknown[];
  let parmList: unknown[];
  if (typeof filter === 'string') {
    if (!(parms === undefined || parms === null || isDictValue(parms))) return undefined;
    names = [filter];
    parmList = [parms];
  } else if (Array.isArray(filter)) {
    if (filter.length < 1 || filter.length > maxSteps) return undefined;
    if (parms === undefined || parms === null) parmList = filter.map(() => null);
    else if (Array.isArray(parms) && parms.length === filter.length && parms.every((item) => item === null || isDictValue(item))) parmList = parms;
    else return undefined;
    names = filter;
  } else return undefined;
  const steps: Step[] = [];
  for (let index = 0; index < names.length; index++) {
    const name = names[index];
    const known = typeof name === 'string' ? stepNames[name] : undefined;
    if (!known) return undefined;
    const step = stepOf(known, parmList[index]);
    if (!step) return undefined;
    steps.push(step);
  }
  if (steps.length === 1) return steps[0]!.name === 'flate' || steps[0]!.name === 'runlength' ? steps : undefined;
  return steps.some((step) => step.name === 'runlength') ? steps : undefined;
}

/**
 * Whether `decodeContent` would decode a stream with this dictionary at all: its filters are one of the shapes it
 * takes. For a caller that must tell a shape it does not take from data that breaks a step (Repair PDF's sweep).
 */
export function decodesContent(dict: Dict, resolve: Resolve): boolean {
  return stepsOf(dict, resolve) !== undefined;
}

/** The largest piece a step's output grows by. */
const pieceSize = 1024 * 1024;
/** The first piece; each later one twice the one before, up to `pieceSize`, so a small stream allocates little. */
const firstPiece = 4 * 1024;

/**
 * A step's output, grown as pieces of 4 KiB doubling to at most 1 MiB, each
 * made only when a byte is written into it, and joined once (the only piece
 * itself when it is exactly full); the cap is checked before each unit is added.
 */
class Output {
  private readonly pieces: Uint8Array[] = [];
  private current: Uint8Array | undefined;
  private nextSize = firstPiece;
  private at = 0;
  total = 0;
  spendError: unknown;
  constructor(private readonly spend: Spend) {}

  /** Room for `bytes` more, or TooLarge. */
  need(bytes: number): void {
    if (this.total + bytes > maxContentBytes) throw new TooLarge();
  }

  /** Hands the piece in hand to the budget and the list; the next is made only when written to. */
  private flush(): void {
    if (!this.current || this.at === 0) return;
    const full = this.at === this.current.length ? this.current : this.current.slice(0, this.at);
    const counted = this.at;
    this.pieces.push(full);
    this.current = undefined;
    this.at = 0;
    try {
      this.spend(counted);
    } catch (error) {
      this.spendError = error;
      throw error;
    }
  }

  /** The piece to write into, with room for at least one byte. */
  private room(): Uint8Array {
    if (this.current && this.at < this.current.length) return this.current;
    this.flush();
    this.current = new Uint8Array(this.nextSize);
    this.nextSize = Math.min(pieceSize, this.nextSize * 2);
    return this.current;
  }

  byte(value: number): void {
    this.room()[this.at++] = value;
    this.total++;
  }

  /** Adds bytes already checked with `need`. */
  bytes(data: Uint8Array): void {
    let from = 0;
    while (from < data.length) {
      const piece = this.room();
      const take = Math.min(data.length - from, piece.length - this.at);
      piece.set(data.subarray(from, from + take), this.at);
      this.at += take;
      from += take;
    }
    this.total += data.length;
  }

  repeat(value: number, count: number): void {
    for (let index = 0; index < count; index++) this.byte(value);
  }

  join(): Uint8Array {
    this.flush();
    if (this.pieces.length === 1 && this.pieces[0]!.length === this.total) {
      const only = this.pieces[0]!;
      this.pieces.length = 0;
      return only;
    }
    const out = new Uint8Array(this.total);
    let at = 0;
    for (const piece of this.pieces) {
      out.set(piece, at);
      at += piece.length;
    }
    this.pieces.length = 0;
    return out;
  }
}

function inflateStep(data: Uint8Array, Inflate: InflateClass, out: Output): void {
  // An empty stream stays empty: qpdf leaves /FlateDecode on a stream with no data, which every reader draws as nothing.
  if (data.length === 0) return;
  if (!isZlib(data)) throw new NotDecoded();
  let ended = false;
  let stop: unknown;
  const inflater = new Inflate((chunk, final) => {
    try {
      out.need(chunk.length);
      out.bytes(chunk);
    } catch (error) {
      stop = error;
      throw error;
    }
    if (final) ended = true;
  });
  const raw = data.subarray(2);
  try {
    if (raw.length === 0) inflater.push(raw, true);
    pushPieces(inflater, raw, () => out.total, () => ended);
  } catch {
    if (stop !== undefined) throw stop;
    throw new NotDecoded();
  }
  // `ended` is set by the final push only (fflate's flag is the push's own), which fflate accepts only for a stream
  // that reached its final block; trailing bytes are cut short by `pushPieces`, and the checksum is not compared.
  if (!ended) throw new NotDecoded();
}

function runLengthStep(data: Uint8Array, out: Output): void {
  let at = 0;
  while (at < data.length) {
    const length = data[at++]!;
    if (length === 128) return;
    if (length < 128) {
      const count = length + 1;
      if (at + count > data.length) throw new NotDecoded();
      out.need(count);
      out.bytes(data.subarray(at, at + count));
      at += count;
    } else {
      if (at >= data.length) throw new NotDecoded();
      const count = 257 - length;
      out.need(count);
      out.repeat(data[at++]!, count);
    }
  }
  // No end mark.
  throw new NotDecoded();
}

function lzwStep(data: Uint8Array, earlyChange: number, out: Output): void {
  // Bit positions are read with 32-bit shifts, so input past 256 MiB is refused.
  if (data.length > 256 * 1024 * 1024) throw new NotDecoded();
  const prefix = new Int16Array(4096);
  const last = new Uint8Array(4096);
  const lengths = new Uint16Array(4096);
  for (let code = 0; code < 256; code++) {
    prefix[code] = -1;
    last[code] = code;
    lengths[code] = 1;
  }
  const scratch = new Uint8Array(4096);
  let next = 258;
  let width = 9;
  let previous = -1;
  let bitAt = 0;
  const totalBits = data.length * 8;
  const widthFor = (entries: number) => {
    const reach = entries + earlyChange;
    return reach < 512 ? 9 : reach < 1024 ? 10 : reach < 2048 ? 11 : 12;
  };
  /** Writes the string of `code` into scratch, from its end; gives its length. */
  const spell = (code: number): number => {
    const length = lengths[code]!;
    let at = length;
    let walk = code;
    while (at > 0) {
      scratch[--at] = last[walk]!;
      walk = prefix[walk]!;
    }
    return length;
  };
  for (;;) {
    if (bitAt + width > totalBits) throw new NotDecoded();
    let code = 0;
    for (let bit = 0; bit < width; bit++, bitAt++) code = (code << 1) | ((data[bitAt >> 3]! >> (7 - (bitAt & 7))) & 1);
    if (code === 257) return;
    if (code === 256) {
      next = 258;
      width = 9;
      previous = -1;
      continue;
    }
    if (previous === -1) {
      if (code >= 256) throw new NotDecoded();
      out.need(1);
      out.byte(code);
      previous = code;
      continue;
    }
    if (next >= 4096) throw new NotDecoded();
    let length: number;
    let first: number;
    if (code < next) {
      length = spell(code);
      first = scratch[0]!;
      out.need(length);
      out.bytes(scratch.subarray(0, length));
    } else if (code === next) {
      length = spell(previous);
      first = scratch[0]!;
      scratch[length] = first;
      out.need(length + 1);
      out.bytes(scratch.subarray(0, length + 1));
    } else throw new NotDecoded();
    prefix[next] = previous;
    last[next] = first;
    lengths[next] = lengths[previous]! + 1;
    next++;
    width = widthFor(next);
    previous = code;
  }
}

function ascii85Step(data: Uint8Array, out: Output): void {
  let group = 0;
  let count = 0;
  for (let at = 0; at < data.length; at++) {
    const byte = data[at]!;
    if (byte === 0x20 || byte === 0x09 || byte === 0x0d || byte === 0x0a) continue;
    if (byte === 0x7e) {
      if (data[at + 1] !== 0x3e) throw new NotDecoded();
      if (count === 1) throw new NotDecoded();
      if (count > 0) {
        let value = group;
        for (let pad = count; pad < 5; pad++) value = value * 85 + 84;
        if (value > 0xffffffff) throw new NotDecoded();
        out.need(count - 1);
        for (let index = 0; index < count - 1; index++) out.byte(Math.floor(value / 256 ** (3 - index)) % 256);
      }
      return;
    }
    if (byte === 0x7a && count === 0) {
      out.need(4);
      out.repeat(0, 4);
      continue;
    }
    if (byte < 0x21 || byte > 0x75) throw new NotDecoded();
    group = group * 85 + (byte - 0x21);
    count++;
    if (count === 5) {
      if (group > 0xffffffff) throw new NotDecoded();
      out.need(4);
      out.byte(Math.floor(group / 0x1000000) % 256);
      out.byte(Math.floor(group / 0x10000) % 256);
      out.byte(Math.floor(group / 0x100) % 256);
      out.byte(group % 256);
      group = 0;
      count = 0;
    }
  }
  // No ~> at the end.
  throw new NotDecoded();
}

/** A hex digit's value, or -1; also read by the content reader's name and string reading. */
export const hexValue = (byte: number) => (byte >= 0x30 && byte <= 0x39 ? byte - 0x30 : byte >= 0x41 && byte <= 0x46 ? byte - 0x37 : byte >= 0x61 && byte <= 0x66 ? byte - 0x57 : -1);
const isSpaceByte = (byte: number) => byte === 0x20 || byte === 0x09 || byte === 0x0a || byte === 0x0c || byte === 0x0d;

function asciiHexStep(data: Uint8Array, out: Output): void {
  let high = -1;
  for (let at = 0; at < data.length; at++) {
    const byte = data[at]!;
    if (byte === 0x3e) {
      if (high >= 0) {
        out.need(1);
        out.byte(high << 4);
      }
      return;
    }
    if (isSpaceByte(byte)) continue;
    const value = hexValue(byte);
    if (value < 0) throw new NotDecoded();
    if (high < 0) high = value;
    else {
      out.need(1);
      out.byte((high << 4) | value);
      high = -1;
    }
  }
  throw new NotDecoded();
}

/** A predictor undone, a row at a time, holding two rows; refused before anything is allocated when a row is longer than its input. */
function predictStep(data: Uint8Array, { predictor, colors, bits, columns }: Predictor, out: Output): void {
  const rowBytes = Math.ceil((colors * bits * columns) / 8);
  if (predictor === 2) {
    // Refused before anything is allocated for rows.
    if (rowBytes > data.length || data.length % rowBytes !== 0) throw new NotDecoded();
    const row = new Uint8Array(rowBytes);
    for (let at = 0; at < data.length; at += rowBytes) {
      for (let index = 0; index < rowBytes; index++) row[index] = (data[at + index]! + (index >= colors ? row[index - colors]! : 0)) & 0xff;
      out.need(rowBytes);
      out.bytes(row);
    }
    return;
  }
  if (rowBytes + 1 > data.length || data.length % (rowBytes + 1) !== 0) throw new NotDecoded();
  const pixelBytes = Math.max(1, Math.ceil((colors * bits) / 8));
  let previous = new Uint8Array(rowBytes);
  let row = new Uint8Array(rowBytes);
  for (let at = 0; at < data.length; at += rowBytes + 1) {
    const tag = data[at]!;
    if (tag > 4) throw new NotDecoded();
    for (let index = 0; index < rowBytes; index++) {
      const raw = data[at + 1 + index]!;
      const left = index >= pixelBytes ? row[index - pixelBytes]! : 0;
      const up = previous[index]!;
      const upLeft = index >= pixelBytes ? previous[index - pixelBytes]! : 0;
      let value: number;
      if (tag === 0) value = raw;
      else if (tag === 1) value = raw + left;
      else if (tag === 2) value = raw + up;
      else if (tag === 3) value = raw + ((left + up) >> 1);
      else {
        const estimate = left + up - upLeft;
        const toLeft = Math.abs(estimate - left);
        const toUp = Math.abs(estimate - up);
        const toUpLeft = Math.abs(estimate - upLeft);
        value = raw + (toLeft <= toUp && toLeft <= toUpLeft ? left : toUp <= toUpLeft ? up : upLeft);
      }
      row[index] = value & 0xff;
    }
    out.need(rowBytes);
    out.bytes(row);
    [previous, row] = [row, previous];
  }
}

/**
 * A content stream's raw data decoded, when its filters are exactly the set
 * measured to reach the reader after the plain copy: a lone Flate, a lone
 * RunLength, or a chain of two to four of Flate, RunLength, LZW, ASCII85 and
 * ASCIIHex holding a RunLength. Each step's output is capped at
 * `maxContentBytes` (`too-large` past it, whichever step) and every byte any
 * step makes is passed to `spend`; `spend` throwing stops the decode with its
 * own error. Anything else is `not-decoded`.
 */
export function decodeContent(raw: Uint8Array, dict: Dict, resolve: Resolve, Inflate: InflateClass, spend: Spend): DecodedContent {
  const steps = stepsOf(dict, resolve);
  if (!steps) return { kind: 'not-decoded' };
  let data = raw;
  for (const step of steps) {
    const passes: ((input: Uint8Array, out: Output) => void)[] = [];
    if (step.name === 'flate') passes.push((input, out) => inflateStep(input, Inflate, out));
    else if (step.name === 'runlength') passes.push(runLengthStep);
    else if (step.name === 'lzw') passes.push((input, out) => lzwStep(input, step.earlyChange, out));
    else if (step.name === 'ascii85') passes.push(ascii85Step);
    else passes.push(asciiHexStep);
    if (step.predictor.predictor > 1) passes.push((input, out) => predictStep(input, step.predictor, out));
    for (const pass of passes) {
      const out = new Output(spend);
      try {
        pass(data, out);
      } catch (error) {
        if (out.spendError !== undefined) throw out.spendError;
        if (error instanceof TooLarge) return { kind: 'too-large' };
        if (error instanceof NotDecoded) return { kind: 'not-decoded' };
        throw error;
      }
      data = out.join();
    }
  }
  return { kind: 'decoded', data };
}
