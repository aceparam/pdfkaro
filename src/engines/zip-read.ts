// Reading the parts of a zipped Office file (add-office-to-pdf, design decision 3). The central directory at the file's
// end says which parts there are; only the parts an engine asks for are unpacked, each by the shared bounded inflate (zlib.ts) and
// stopped at the size it may have, so a small file that unpacks to a huge one ends early. Nothing in a part's name is
// ever used as a path. Zip64, encryption and any packing but Deflate are refused. Plain functions: no page, no fetch.

import { inflateLimited, type Fflate } from './zlib';

/** Not a zip this site reads, or a part that does not unpack to what the zip says. */
export class ZipDamaged extends Error {
  override name = 'ZipDamaged';
  constructor() {
    super('The file cannot be unpacked.');
  }
}

/** A part, or all parts together, past what may be unpacked. */
export class ZipTooLarge extends Error {
  override name = 'ZipTooLarge';
  constructor() {
    super('The file unpacks to more than this tool takes.');
  }
}

/** The most parts one file may hold. */
export const maxZipEntries = 20_000;
/** The most bytes one XML part may unpack to, one picture, and all parts of a job together. */
export const maxXmlBytes = 64 * 1024 * 1024;
export const maxPictureBytes = 100 * 1024 * 1024;
export const maxUnpacked = 512 * 1024 * 1024;

type Entry = { method: number; packed: number; size: number; at: number };

/** A name as it is looked up: no leading slash, ASCII letters in one case (Office compares part names that way). */
const keyOf = (name: string) => name.replace(/^\/+/, '').toLowerCase();

/** Finds the end record: looked for in the last 64 KiB and its own 22 bytes, its comment reaching the file's end. */
function endRecord(view: DataView): number {
  const last = view.byteLength - 22;
  for (let at = last; at >= 0 && at >= last - 0xffff; at--) {
    if (view.getUint32(at, true) === 0x06054b50 && at + 22 + view.getUint16(at + 20, true) === view.byteLength) return at;
  }
  throw new ZipDamaged();
}

/** An open Office file. `read` unpacks one part; every byte unpacked counts against the job's `room`, never given back. */
export class ZipFile {
  private readonly entries = new Map<string, Entry>();
  private room: number;

  constructor(
    private readonly bytes: Uint8Array,
    private readonly fflate: Fflate,
    { most = maxUnpacked, mostEntries = maxZipEntries }: { most?: number; mostEntries?: number } = {},
  ) {
    this.room = most;
    if (bytes.length < 22) throw new ZipDamaged();
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const end = endRecord(view);
    const count = view.getUint16(end + 10, true);
    const size = view.getUint32(end + 12, true);
    let at = view.getUint32(end + 16, true);
    // Several disks, or the marks that say the real numbers are in a zip64 record.
    if (view.getUint16(end + 4, true) !== 0 || view.getUint16(end + 8, true) !== count || count === 0xffff || size === 0xffffffff || at === 0xffffffff) throw new ZipDamaged();
    if (count > mostEntries) throw new ZipTooLarge();
    if (at + size > end) throw new ZipDamaged();
    const utf8 = new TextDecoder();
    for (let index = 0; index < count; index++) {
      if (at + 46 > end || view.getUint32(at, true) !== 0x02014b50) throw new ZipDamaged();
      const flags = view.getUint16(at + 8, true);
      const nameLength = view.getUint16(at + 28, true);
      const next = at + 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
      if (next > end || nameLength > 1024 || flags & 1) throw new ZipDamaged();
      const key = keyOf(utf8.decode(bytes.subarray(at + 46, at + 46 + nameLength)));
      // One part listed twice could be read as one thing by us and another by the program it came from.
      if (this.entries.has(key)) throw new ZipDamaged();
      this.entries.set(key, {
        method: view.getUint16(at + 10, true),
        packed: view.getUint32(at + 20, true),
        size: view.getUint32(at + 24, true),
        at: view.getUint32(at + 42, true),
      });
      at = next;
    }
  }

  has(name: string): boolean {
    return this.entries.has(keyOf(name));
  }

  /** One part's bytes, or undefined when there is no such part. Throws past `most`, and when it does not unpack whole. */
  read(name: string, most = maxXmlBytes): Uint8Array | undefined {
    const entry = this.entries.get(keyOf(name));
    if (!entry) return undefined;
    const { bytes } = this;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (entry.size > most || entry.size > this.room) throw new ZipTooLarge();
    if (entry.at + 30 > bytes.length || view.getUint32(entry.at, true) !== 0x04034b50) throw new ZipDamaged();
    const start = entry.at + 30 + view.getUint16(entry.at + 26, true) + view.getUint16(entry.at + 28, true);
    if (start + entry.packed > bytes.length) throw new ZipDamaged();
    const packed = bytes.subarray(start, start + entry.packed);
    this.room -= entry.size;
    if (entry.method === 0) {
      if (entry.packed !== entry.size) throw new ZipDamaged();
      return packed.slice();
    }
    if (entry.method !== 8) throw new ZipDamaged();
    // The size the zip states is the room it gets: a byte more, or fewer, is refused. The shared step pushes in small
    // pieces and stops at the stream's end, so bytes after it cost nothing.
    const out = inflateLimited(packed, this.fflate.Inflate, entry.size);
    if (out?.length !== entry.size) throw new ZipDamaged();
    return out;
  }
}
