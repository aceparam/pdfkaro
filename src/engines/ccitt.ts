// A decoder for CCITT fax coding, as TIFF stores black-and-white scans and faxes: modified Huffman (TIFF compression
// 2), Group 3 one- and two-dimensional (3) and Group 4 (4). Written from ITU-T T.4 and T.6 for WebP and TIFF to PDF,
// with no library. A pure module: bytes in, rows of bits out, one row at a time.
//
// Every loop step reads at least one bit or ends a row, and a row ends once its changes reach the width, so the time
// taken is linear in the input and the rows asked for. Damage is thrown as `CcittDamaged`; data that ends early is
// not damage, and the rows still to come are left white, as libtiff does.

/** Thrown for data that cannot be decoded: a code that is not in the tables, a run past the row, uncompressed mode. */
export class CcittDamaged extends Error {
  constructor() {
    super('The fax data is damaged.');
    this.name = 'CcittDamaged';
  }
}

/** How a strip is coded. `k` follows the PDF convention: -1 Group 4, 0 Group 3 one-dimensional, 1 Group 3 two-dimensional. */
export type CcittMode = {
  /** 'mh' for TIFF compression 2 (modified Huffman: no end-of-line codes, each row starts on a byte), else T.4 or T.6. */
  kind: 'mh' | 't4' | 't6';
  /** For T.4: whether rows may be coded two-dimensionally (T4Options bit 0). */
  twoD?: boolean;
  /** FillOrder 2: the bits of each byte come lowest first. */
  reversed?: boolean;
};

// The code tables of T.4, as [code bits, run length]. Terminating codes 0–63, make-up codes 64–1728, and the extended
// make-up codes 1792–2560 shared by both colours.
const whiteTerminating = [
  '00110101', '000111', '0111', '1000', '1011', '1100', '1110', '1111', '10011', '10100', '00111', '01000', '001000', '000011', '110100', '110101',
  '101010', '101011', '0100111', '0001100', '0001000', '0010111', '0000011', '0000100', '0101000', '0101011', '0010011', '0100100', '0011000', '00000010', '00000011', '00011010',
  '00011011', '00010010', '00010011', '00010100', '00010101', '00010110', '00010111', '00101000', '00101001', '00101010', '00101011', '00101100', '00101101', '00000100', '00000101', '00001010',
  '00001011', '01010010', '01010011', '01010100', '01010101', '00100100', '00100101', '01011000', '01011001', '01011010', '01011011', '01001010', '01001011', '00110010', '00110011', '00110100',
];
const whiteMakeup = [
  '11011', '10010', '010111', '0110111', '00110110', '00110111', '01100100', '01100101', '01101000', '01100111', '011001100', '011001101', '011010010', '011010011',
  '011010100', '011010101', '011010110', '011010111', '011011000', '011011001', '011011010', '011011011', '010011000', '010011001', '010011010', '011000', '010011011',
];
const blackTerminating = [
  '0000110111', '010', '11', '10', '011', '0011', '0010', '00011', '000101', '000100', '0000100', '0000101', '0000111', '00000100', '00000111', '000011000',
  '0000010111', '0000011000', '0000001000', '00001100111', '00001101000', '00001101100', '00000110111', '00000101000', '00000010111', '00000011000', '000011001010', '000011001011', '000011001100', '000011001101', '000001101000', '000001101001',
  '000001101010', '000001101011', '000011010010', '000011010011', '000011010100', '000011010101', '000011010110', '000011010111', '000001101100', '000001101101', '000011011010', '000011011011', '000001010100', '000001010101', '000001010110', '000001010111',
  '000001100100', '000001100101', '000001010010', '000001010011', '000000100100', '000000110111', '000000111000', '000000100111', '000000101000', '000001011000', '000001011001', '000000101011', '000000101100', '000001011010', '000001100110', '000001100111',
];
const blackMakeup = [
  '0000001111', '000011001000', '000011001001', '000001011011', '000000110011', '000000110100', '000000110101', '0000001101100', '0000001101101', '0000001001010', '0000001001011', '0000001001100', '0000001001101', '0000001110010',
  '0000001110011', '0000001110100', '0000001110101', '0000001110110', '0000001110111', '0000001010010', '0000001010011', '0000001010100', '0000001010101', '0000001011010', '0000001011011', '0000001100100', '0000001100101',
];
const extendedMakeup = ['00000001000', '00000001100', '00000001101', '000000010010', '000000010011', '000000010100', '000000010101', '000000010110', '000000010111', '000000011100', '000000011101', '000000011110', '000000011111'];

/**
 * A code table as a lookup over the next 13 bits: for each value, the run length and the code's length in bits,
 * or 0 bits for no code. Built once per colour.
 */
function lookup(entries: readonly [string, number][]): { runs: Int32Array; bits: Uint8Array } {
  const size = 1 << 13;
  const runs = new Int32Array(size);
  const bits = new Uint8Array(size);
  for (const [code, run] of entries) {
    const spare = 13 - code.length;
    const base = parseInt(code, 2) << spare;
    for (let fill = 0; fill < 1 << spare; fill++) {
      runs[base | fill] = run;
      bits[base | fill] = code.length;
    }
  }
  return { runs, bits };
}

const extended = extendedMakeup.map((code, index): [string, number] => [code, 1792 + 64 * index]);
const whiteTable = lookup([...whiteTerminating.map((code, run): [string, number] => [code, run]), ...whiteMakeup.map((code, index): [string, number] => [code, 64 * (index + 1)]), ...extended]);
const blackTable = lookup([...blackTerminating.map((code, run): [string, number] => [code, run]), ...blackMakeup.map((code, index): [string, number] => [code, 64 * (index + 1)]), ...extended]);

// The two-dimensional mode codes of T.4 and T.6.
const Mode = { Pass: 0, Horizontal: 1, V0: 2, VR1: 3, VR2: 4, VR3: 5, VL1: 6, VL2: 7, VL3: 8, Extension: 9 } as const;
const modeTable = lookup([
  ['0001', Mode.Pass],
  ['001', Mode.Horizontal],
  ['1', Mode.V0],
  ['011', Mode.VR1],
  ['000011', Mode.VR2],
  ['0000011', Mode.VR3],
  ['010', Mode.VL1],
  ['000010', Mode.VL2],
  ['0000010', Mode.VL3],
  ['0000001', Mode.Extension],
]);
const verticalOffset: Record<number, number> = { [Mode.V0]: 0, [Mode.VR1]: 1, [Mode.VR2]: 2, [Mode.VR3]: 3, [Mode.VL1]: -1, [Mode.VL2]: -2, [Mode.VL3]: -3 };

const reverseBits = (() => {
  const table = new Uint8Array(256);
  for (let value = 0; value < 256; value++) {
    let reversed = 0;
    for (let bit = 0; bit < 8; bit++) if (value & (1 << bit)) reversed |= 0x80 >> bit;
    table[value] = reversed;
  }
  return table;
})();

/** Reads bits highest first, giving zeros past the end and saying so. */
class Bits {
  private at = 0;
  private readonly total: number;
  constructor(
    private readonly data: Uint8Array,
    private readonly reversed: boolean,
  ) {
    this.total = data.length * 8;
  }
  get ended(): boolean {
    return this.at >= this.total;
  }
  private byte(index: number): number {
    if (index >= this.data.length) return 0;
    const value = this.data[index] ?? 0;
    return this.reversed ? (reverseBits[value] ?? 0) : value;
  }
  /** The next `count` bits (at most 24), not consumed. */
  peek(count: number): number {
    const byteAt = this.at >> 3;
    const word = (this.byte(byteAt) << 24) | (this.byte(byteAt + 1) << 16) | (this.byte(byteAt + 2) << 8) | this.byte(byteAt + 3);
    return (word << (this.at & 7)) >>> (32 - count);
  }
  skip(count: number): void {
    this.at += count;
  }
  /** How many zero bits come next, up to `limit`, without consuming them. Past the end counts as not zero. */
  zerosAhead(limit: number): number {
    let count = 0;
    while (count < limit && this.at + count < this.total) {
      const index = (this.at + count) >> 3;
      const bit = (this.byte(index) >> (7 - ((this.at + count) & 7))) & 1;
      if (bit) break;
      count++;
    }
    return count;
  }
  /** Moves to the next whole byte. */
  align(): void {
    this.at = (this.at + 7) & ~7;
  }
}

/** Reads one run of a colour: make-up codes, then one terminating code. Gives -1 when the data has ended. */
function readRun(bits: Bits, black: boolean): number {
  const table = black ? blackTable : whiteTable;
  let total = 0;
  for (;;) {
    if (bits.ended) return -1;
    const code = bits.peek(13);
    const length = table.bits[code] ?? 0;
    if (length === 0) throw new CcittDamaged();
    bits.skip(length);
    const run = table.runs[code] ?? 0;
    total += run;
    if (run < 64) return total;
  }
}

/** Skips fill bits and one end-of-line code, if they come next. Gives whether an end-of-line was found. */
function skipEol(bits: Bits): boolean {
  // Fill bits, then 000000000001: eleven or more zeros and a one. Fewer zeros are the start of a code, left unread.
  // Zeros are counted once: fewer than 11 are looked at again by the code that follows, at most 10 bits.
  const zeros = bits.zerosAhead(Number.MAX_SAFE_INTEGER);
  if (zeros < 11) return false;
  bits.skip(zeros);
  if (bits.ended) return false;
  bits.skip(1);
  return true;
}

/** Sets bits [from, to) of a packed row to black (1). */
function paint(row: Uint8Array, from: number, to: number): void {
  for (let x = from; x < to; x++) row[x >> 3]! |= 0x80 >> (x & 7);
}

/** The two rows of changing elements a decode works with, allocated once per page and reused for every strip. */
export type CcittScratch = { width: number; reference: Int32Array; coding: Int32Array };

/** Working arrays for strips up to `width` pixels wide (stage 2, security S3: not allocated again for each strip). */
export function ccittScratch(width: number): CcittScratch {
  return { width, reference: new Int32Array(width + 4), coding: new Int32Array(width + 4) };
}

/**
 * For a caller that keeps memory the size of one row (Extract images, add-extract-images design decision 7): each row
 * is decoded into `row` (at least a row's bytes, cleared before each row is painted), and once the data ends,
 * `ended` is called with the number of rows already given and decoding stops, so the caller makes the white rows
 * itself. With `endOfBlock`, as /CCITTFaxDecode's /EndOfBlock true asks, an end-of-block (two end-of-line codes) at
 * the start of a Group 4 row, or a return to control (two end-of-line codes in a row) at the start of a Group 3
 * row, ends the data there, as PDF.js reads it; without it either is damage, as before.
 */
export type CcittRows = { row: Uint8Array; ended: (rows: number) => void; endOfBlock?: true };

/** Twelve bits of an end-of-line code, then twelve more: a Group 4 end-of-block. */
const endOfBlockBits = 0x001001;

/**
 * Decodes one strip of `rows` rows of `width` pixels into packed rows (1 is black, rows padded to whole bytes),
 * calling `onRow` with each. Rows the data does not reach are given white, or, with `into`, left to the caller
 * (`CcittRows`). Throws `CcittDamaged` on damage. A row has at most `width + 1` changes; one more is damage
 * (stage 2, code C2). Without `into`, a new array is given for each row, as before.
 */
export function decodeCcitt(data: Uint8Array, width: number, rows: number, mode: CcittMode, onRow: (row: Uint8Array) => void, scratch?: CcittScratch, into?: CcittRows): void {
  if (width < 1 || rows < 1) return;
  const rowBytes = (width + 7) >> 3;
  if (into && into.row.length < rowBytes) throw new Error('A fax row buffer is shorter than a row.');
  const bits = new Bits(data, mode.reversed === true);
  const arrays = scratch && scratch.width >= width ? scratch : ccittScratch(width);
  // Changing elements: positions where the colour changes, white to black at even indexes. Ended by two `width`s.
  let reference = arrays.reference;
  let referenceLength = 0;
  reference[0] = width;
  reference[1] = width;
  let coding = arrays.coding;
  const most = width + 2;
  let ended = false;
  for (let y = 0; y < rows; y++) {
    if (ended && into) {
      into.ended(y);
      return;
    }
    let row: Uint8Array;
    if (into) {
      row = into.row;
      row.fill(0, 0, rowBytes);
    } else row = new Uint8Array(rowBytes);
    if (ended) {
      onRow(row);
      continue;
    }
    let twoD = mode.kind === 't6';
    if (into?.endOfBlock && mode.kind === 't6' && bits.peek(24) === endOfBlockBits) {
      into.ended(y);
      return;
    }
    if (mode.kind === 'mh') {
      if (y > 0) bits.align();
    } else if (mode.kind === 't4') {
      const sawEol = skipEol(bits);
      // A return to control: an end-of-line code straight after one (with its one-bit tag in two-dimensional coding).
      if (into?.endOfBlock && sawEol && (mode.twoD ? bits.peek(13) === 0x1001 : bits.peek(12) === 0x001)) {
        into.ended(y);
        return;
      }
      if (mode.twoD) {
        if (bits.ended) {
          ended = true;
          if (into) {
            into.ended(y);
            return;
          }
          onRow(row);
          continue;
        }
        twoD = bits.peek(1) === 0;
        bits.skip(1);
      }
    }
    let codingLength = 0;
    let colour = 0;
    let a0 = -1;
    if (!twoD) {
      // One-dimensional: runs of white and black, starting white, adding up to the width.
      let at = 0;
      while (at < width) {
        const run = readRun(bits, colour === 1);
        if (run < 0) {
          ended = true;
          break;
        }
        if (at + run > width || codingLength >= most) throw new CcittDamaged();
        at += run;
        coding[codingLength++] = at;
        colour ^= 1;
      }
    } else {
      // Two-dimensional: each code places changes against the reference row. The index into the reference row only
      // moves forward, apart from one step back after a vertical code, so its moves are at most the codes read plus
      // the reference row's length.
      let b = 0;
      while (a0 < width) {
        if (bits.ended) {
          ended = true;
          break;
        }
        // b1: the first change on the reference row past a0 into the colour opposite a0's (white to black at even indexes).
        const start = Math.max(a0, 0);
        while (b < referenceLength && ((reference[b] ?? width) <= a0 || (b & 1) !== colour)) b++;
        const b1 = b < referenceLength ? (reference[b] ?? width) : width;
        const b2 = b + 1 < referenceLength ? (reference[b + 1] ?? width) : width;
        const code = bits.peek(13);
        const length = modeTable.bits[code] ?? 0;
        if (length === 0) throw new CcittDamaged();
        bits.skip(length);
        const kind = modeTable.runs[code] ?? Mode.Extension;
        if (kind === Mode.Extension) throw new CcittDamaged();
        if (kind === Mode.Pass) {
          a0 = b2;
          continue;
        }
        if (kind === Mode.Horizontal) {
          const first = readRun(bits, colour === 1);
          const second = first < 0 ? -1 : readRun(bits, colour === 0);
          if (second < 0) {
            ended = true;
            break;
          }
          const a1 = start + first;
          const a2 = a1 + second;
          if (a2 > width || codingLength + 2 > most) throw new CcittDamaged();
          coding[codingLength++] = a1;
          coding[codingLength++] = a2;
          a0 = a2;
          continue;
        }
        const offset = verticalOffset[kind];
        if (offset === undefined) throw new CcittDamaged();
        const a1 = b1 + offset;
        if (a1 < start || a1 > width || codingLength >= most) throw new CcittDamaged();
        coding[codingLength++] = a1;
        a0 = a1;
        colour ^= 1;
        if (b > 0 && offset < 0) b--;
      }
    }
    // Paint the row from its changes: black between each odd and even change.
    let from = 0;
    let black = false;
    for (let index = 0; index < codingLength; index++) {
      const to = Math.min(coding[index] ?? width, width);
      if (black) paint(row, from, to);
      from = to;
      black = !black;
    }
    if (black) paint(row, from, width);
    onRow(row);
    if (ended && into) {
      into.ended(y + 1);
      return;
    }
    // This row becomes the reference for the next, ended by two `width`s.
    const swap = reference;
    reference = coding;
    coding = swap;
    referenceLength = codingLength;
    reference[referenceLength] = width;
    reference[referenceLength + 1] = width;
    referenceLength += 2;
  }
}
