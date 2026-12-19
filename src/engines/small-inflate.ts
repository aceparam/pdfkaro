// A strict reader for tiny zlib streams, for the opening count only (bound-object-streams, Build decision 48), and the
// Adler-32 the count uses to prove where a stream ended. Kept beside the count, not in zlib.ts: it imports nothing,
// is inlined into the shared reading's file (inspect-[hash].js), and opening.ts is its only importer (check:worker).

/** Adler-32 of everything handed to `add`, for proving where a zlib stream ended. */
export class Adler {
  a = 1;
  b = 0;
  add(chunk: Uint8Array) {
    let a = this.a;
    let b = this.b;
    for (let i = 0; i < chunk.length; ) {
      const end = Math.min(chunk.length, i + 3800);
      for (; i < end; i++) {
        a += chunk[i]!;
        b += a;
      }
      a %= 65521;
      b %= 65521;
    }
    this.a = a;
    this.b = b;
  }
  get bytes(): [number, number, number, number] {
    return [this.b >> 8, this.b & 255, this.a >> 8, this.a & 255];
  }
}

/** Streams at most this many packed bytes are unpacked by `smallInflate` first (stage 2 round 4, Build decision 48). */
export const smallPacked = 4096;
/** The most output `smallInflate` gives; a stream that would give more is left to the browser's decompressor. */
const smallOutput = 65_536;

// The standard's length and distance tables, built from their extra-bit counts (RFC 1950/1951, section 3.2.5): each
// base is the one before plus 2 to the power of the one before's extra bits; length 258 is its own last code.
const lengthExtra: number[] = [];
const lengthBase: number[] = [];
const distExtra: number[] = [];
const distBase: number[] = [];
for (let i = 0, length = 3, distance = 1; i < 30; i++) {
  if (i < 29) {
    lengthExtra.push(i < 8 || i === 28 ? 0 : (i - 4) >> 2);
    lengthBase.push(i === 28 ? 258 : length);
    length += 1 << lengthExtra[i]!;
  }
  distExtra.push(i < 4 ? 0 : (i - 2) >> 1);
  distBase.push(distance);
  distance += 1 << distExtra[i]!;
}
const lengthOrder = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** A canonical Huffman code: counts per length and symbols in code order; undefined when over-full or not complete. */
function huffman(lengths: ArrayLike<number>): { counts: Uint16Array; symbols: Uint16Array } | undefined {
  const counts = new Uint16Array(16);
  for (let i = 0; i < lengths.length; i++) counts[lengths[i]!]!++;
  counts[0] = 0;
  let left = 1;
  for (let len = 1; len < 16; len++) {
    left = (left << 1) - counts[len]!;
    if (left < 0) return undefined;
  }
  // Incomplete codes are left to the browser's decompressor, which alone knows the few it accepts.
  if (left !== 0) return undefined;
  const offs = new Uint16Array(16);
  for (let len = 1; len < 15; len++) offs[len + 1] = offs[len]! + counts[len]!;
  const symbols = new Uint16Array(lengths.length);
  for (let i = 0; i < lengths.length; i++) if (lengths[i] !== 0) symbols[offs[lengths[i]!]!++] = i;
  return { counts, symbols };
}

/**
 * A strict inflater for tiny zlib streams, written for the opening count only (stage 2 round 4, Build decision 48):
 * one decompressor per tiny stream cost most of a count over 100,000 small object streams. It gives the output only
 * for a complete zlib stream (method 8, no preset dictionary, a valid header check) whose blocks all read with complete
 * codes, every distance within the output and the window the header names, at most `smallOutput` bytes, and whose
 * Adler-32 matches with nothing after it. Anything else gives undefined, and the caller unpacks as before, so a stream
 * it gives output for is one every zlib reads the same way, and every other is judged exactly as before.
 */
export function smallInflate(data: Uint8Array): Uint8Array | undefined {
  if (data.length < 6 || data.length > smallPacked) return undefined;
  const cmf = data[0]!;
  const flg = data[1]!;
  if ((cmf & 15) !== 8 || cmf >> 4 > 7 || (cmf * 256 + flg) % 31 !== 0 || (flg & 32) !== 0) return undefined;
  const window = 1 << ((cmf >> 4) + 8);
  const out = new Uint8Array(smallOutput);
  let size = 0;
  let pos = 2;
  let bitBuf = 0;
  let bitCount = 0;
  const end = data.length;
  const bits = (need: number): number => {
    while (bitCount < need) {
      if (pos >= end) throw 0;
      bitBuf |= data[pos++]! << bitCount;
      bitCount += 8;
    }
    const value = bitBuf & ((1 << need) - 1);
    bitBuf >>>= need;
    bitCount -= need;
    return value;
  };
  const decode = (code: { counts: Uint16Array; symbols: Uint16Array }): number => {
    let first = 0;
    let index = 0;
    let codeValue = 0;
    for (let len = 1; len < 16; len++) {
      codeValue |= bits(1);
      const count = code.counts[len]!;
      if (codeValue - count < first) return code.symbols[index + (codeValue - first)]!;
      index += count;
      first += count;
      first <<= 1;
      codeValue <<= 1;
    }
    throw 0;
  };
  try {
    let last = 0;
    while (last === 0) {
      last = bits(1);
      const type = bits(2);
      if (type === 0) {
        bitBuf = 0;
        bitCount = 0;
        if (pos + 4 > end) return undefined;
        const len = data[pos]! | (data[pos + 1]! << 8);
        const nlen = data[pos + 2]! | (data[pos + 3]! << 8);
        pos += 4;
        if ((len ^ 0xffff) !== nlen || pos + len > end || size + len > smallOutput) return undefined;
        out.set(data.subarray(pos, pos + len), size);
        size += len;
        pos += len;
        continue;
      }
      let lit: { counts: Uint16Array; symbols: Uint16Array } | undefined;
      let dist: { counts: Uint16Array; symbols: Uint16Array } | undefined;
      if (type === 1) {
        const fixed = new Uint8Array(288);
        fixed.fill(8, 0, 144);
        fixed.fill(9, 144, 256);
        fixed.fill(7, 256, 280);
        fixed.fill(8, 280, 288);
        lit = huffman(fixed);
        dist = huffman(new Uint8Array(30).fill(5));
        // Thirty five-bit codes are not complete; the two unused ones are refused below as zlib refuses them.
        dist ??= { counts: Uint16Array.of(0, 0, 0, 0, 0, 30, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0), symbols: Uint16Array.from({ length: 30 }, (_, i) => i) };
      } else if (type === 2) {
        const nlit = bits(5) + 257;
        const ndist = bits(5) + 1;
        const ncode = bits(4) + 4;
        if (nlit > 286 || ndist > 30) return undefined;
        const codeLengths = new Uint8Array(19);
        for (let i = 0; i < ncode; i++) codeLengths[lengthOrder[i]!] = bits(3);
        const lencode = huffman(codeLengths);
        if (!lencode) return undefined;
        const lengths = new Uint8Array(nlit + ndist);
        for (let i = 0; i < nlit + ndist; ) {
          const symbol = decode(lencode);
          if (symbol < 16) lengths[i++] = symbol;
          else {
            let repeat: number;
            let value = 0;
            if (symbol === 16) {
              if (i === 0) return undefined;
              value = lengths[i - 1]!;
              repeat = 3 + bits(2);
            } else if (symbol === 17) repeat = 3 + bits(3);
            else repeat = 11 + bits(7);
            if (i + repeat > nlit + ndist) return undefined;
            lengths.fill(value, i, i + repeat);
            i += repeat;
          }
        }
        if (lengths[256] === 0) return undefined;
        lit = huffman(lengths.subarray(0, nlit));
        dist = huffman(lengths.subarray(nlit));
      } else return undefined;
      if (!lit || !dist) return undefined;
      for (;;) {
        const symbol = decode(lit);
        if (symbol < 256) {
          if (size >= smallOutput) return undefined;
          out[size++] = symbol;
        } else if (symbol === 256) break;
        else {
          const l = symbol - 257;
          if (l >= 29) return undefined;
          const length = lengthBase[l]! + bits(lengthExtra[l]!);
          const d = decode(dist);
          if (d >= 30) return undefined;
          const distance = distBase[d]! + bits(distExtra[d]!);
          if (distance > size || distance > window || size + length > smallOutput) return undefined;
          for (let k = 0; k < length; k++, size++) out[size] = out[size - distance]!;
        }
      }
    }
  } catch {
    return undefined;
  }
  // The Adler-32 starts on the next byte boundary, and must be the last four bytes.
  if (pos + 4 !== end) return undefined;
  const result = out.slice(0, size);
  const adler = new Adler();
  adler.add(result);
  const [b0, b1, b2, b3] = adler.bytes;
  if (data[pos] !== b0 || data[pos + 1] !== b1 || data[pos + 2] !== b2 || data[pos + 3] !== b3) return undefined;
  return result;
}
