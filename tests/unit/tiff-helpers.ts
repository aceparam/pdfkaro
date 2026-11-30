// Builds TIFFs byte by byte for the tests whose structure is crafted on purpose: loops, overlaps, bombs, size claims,
// detail tags, reduced-size copies and sub-pictures. Little-endian; values that do not fit in four bytes go after the
// strip data, directories last.

export type TiffEntry = { tag: number; type: 1 | 2 | 3 | 4 | 7; values?: number[]; bytes?: Uint8Array };
export type TiffDirectory = {
  entries: TiffEntry[];
  /** Strip or tile data, laid out in order; their offsets and byte counts fill tags 273/279 (or 324/325 with `tiles`). */
  strips?: Uint8Array[];
  tiles?: boolean;
  /** Overrides for the byte counts written, such as a count past the end. */
  counts?: number[];
  /** Overrides for the offsets written, such as two strips sharing bytes. */
  offsets?: number[];
};

const sizes = { 1: 1, 2: 1, 3: 2, 4: 4, 7: 1 } as const;

/** A whole TIFF of the given directories, chained in order; `loop` points the last back at the first. */
export function buildTiff(directories: TiffDirectory[], options: { loop?: boolean } = {}): Uint8Array {
  const chunks: number[] = [0x49, 0x49, 0x2a, 0x00, 0, 0, 0, 0];
  const put32 = (at: number, value: number) => {
    chunks[at] = value & 0xff;
    chunks[at + 1] = (value >>> 8) & 0xff;
    chunks[at + 2] = (value >>> 16) & 0xff;
    chunks[at + 3] = (value >>> 24) & 0xff;
  };
  const append = (bytes: ArrayLike<number>) => {
    const at = chunks.length;
    for (let index = 0; index < bytes.length; index++) chunks.push(bytes[index]!);
    if (chunks.length & 1) chunks.push(0);
    return at;
  };
  const entryBytes = (entry: TiffEntry): number[] => {
    if (entry.bytes) return [...entry.bytes];
    const out: number[] = [];
    for (const value of entry.values ?? []) {
      if (sizes[entry.type] === 1) out.push(value & 0xff);
      else if (sizes[entry.type] === 2) out.push(value & 0xff, (value >>> 8) & 0xff);
      else out.push(value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff);
    }
    return out;
  };
  const directoryAt: number[] = [];
  const nextAt: number[] = [];
  for (const directory of directories) {
    const offsets = (directory.strips ?? []).map((strip) => append(strip));
    const counts = (directory.strips ?? []).map((strip) => strip.length);
    const entries = [...directory.entries];
    if (directory.strips) {
      entries.push({ tag: directory.tiles ? 324 : 273, type: 4, values: directory.offsets ?? offsets });
      entries.push({ tag: directory.tiles ? 325 : 279, type: 4, values: directory.counts ?? counts });
    }
    entries.sort((a, b) => a.tag - b.tag);
    const laid = entries.map((entry) => {
      const bytes = entryBytes(entry);
      const count = entry.bytes ? entry.bytes.length : (entry.values ?? []).length;
      return { entry, bytes, count, outside: bytes.length > 4 ? append(bytes) : -1 };
    });
    const at = chunks.length;
    directoryAt.push(at);
    chunks.push(laid.length & 0xff, laid.length >>> 8);
    for (const { entry, bytes, count, outside } of laid) {
      const start = chunks.length;
      chunks.push(entry.tag & 0xff, entry.tag >>> 8, entry.type, 0, 0, 0, 0, 0, 0, 0, 0, 0);
      put32(start + 4, count);
      if (outside >= 0) put32(start + 8, outside);
      else bytes.forEach((byte, index) => (chunks[start + 8 + index] = byte));
    }
    nextAt.push(chunks.length);
    chunks.push(0, 0, 0, 0);
  }
  put32(4, directoryAt[0]!);
  for (let index = 0; index < directories.length - 1; index++) put32(nextAt[index]!, directoryAt[index + 1]!);
  if (options.loop) put32(nextAt[directories.length - 1]!, directoryAt[0]!);
  return Uint8Array.from(chunks);
}

/** The usual entries of an uncompressed grey or RGB page. */
export function plainEntries(width: number, height: number, options: { samples?: 1 | 3; bits?: number; compression?: number; photometric?: number; extra?: TiffEntry[] } = {}): TiffEntry[] {
  const samples = options.samples ?? 1;
  return [
    { tag: 256, type: 4, values: [width] },
    { tag: 257, type: 4, values: [height] },
    { tag: 258, type: 3, values: Array(samples).fill(options.bits ?? 8) },
    { tag: 259, type: 3, values: [options.compression ?? 1] },
    { tag: 262, type: 3, values: [options.photometric ?? (samples === 3 ? 2 : 1)] },
    { tag: 277, type: 3, values: [samples] },
    { tag: 278, type: 4, values: [height] },
    ...(options.extra ?? []),
  ];
}

/** ASCII bytes with their ending zero. */
export const ascii = (text: string) => Uint8Array.from([...new TextEncoder().encode(text), 0]);
