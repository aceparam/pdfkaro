// Crafted PDFs that make PDF.js do far more work than their size suggests, for the tests of PDF.js's bounds
// (add-thumbnail-cap, scripts/pdfjs-guard.mjs). Built in the tests and never committed. It has its own PDF writer and
// imports no Node module, so the end-to-end tests can build the same files; data is packed through the global
// `CompressionStream`, fed in pieces of at most 1 MiB, so a stream that unpacks to 1 GiB is never held whole.
//
// A shape is one page (`PageShape`): it adds the objects it needs to a `PdfWriter` and gives back what goes in its page
// dictionary, and any entries for the catalog. `onePage` writes it alone; `threePages` puts it on page 2 of three, with
// page 3 under a page-tree node of its own. A few shapes are whole files (several pages, or a cross-reference trick).

const encoder = (text: string): Uint8Array => {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xff;
  return bytes;
};

/** Text as bytes, one byte a character (latin1). */
export const latin1 = encoder;

export function concat(parts: readonly Uint8Array[]): Uint8Array {
  let length = 0;
  for (const part of parts) length += part.length;
  const out = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** Bytes given as pieces, each repeated: so 1 GiB of spaces is one 1 MiB block given 1,024 times. */
export type Repeat = readonly (readonly [Uint8Array, number])[];

const MiB = 2 ** 20;

/** `unit` repeated to `total` bytes, as 1 MiB blocks and a last part. */
export function repeatTo(unit: string, total: number): Repeat {
  const u = latin1(unit);
  const block = new Uint8Array(Math.max(u.length, MiB - (MiB % u.length)));
  for (let i = 0; i < block.length; i++) block[i] = u[i % u.length]!;
  const whole = Math.floor(total / block.length);
  const rest = total - whole * block.length;
  const parts: [Uint8Array, number][] = [];
  if (whole > 0) parts.push([block, whole]);
  if (rest > 0) parts.push([block.subarray(0, rest), 1]);
  return parts;
}

/** `unit` repeated `count` times. */
export const repeatCount = (unit: string, count: number): Repeat => repeatTo(unit, unit.length * count);

const isRepeat = (body: unknown): body is Repeat => Array.isArray(body);

/** zlib-packs (`/FlateDecode`) the pieces, a piece at a time. */
export async function flate(parts: Repeat | Uint8Array | string): Promise<Uint8Array> {
  const pieces: Repeat = typeof parts === 'string' ? [[latin1(parts), 1]] : parts instanceof Uint8Array ? [[parts, 1]] : parts;
  const packer = new CompressionStream('deflate');
  const writer = packer.writable.getWriter();
  const reader = packer.readable.getReader();
  const out: Uint8Array[] = [];
  const reading = (async () => {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      out.push(value);
    }
  })();
  // Small pieces are gathered into one write of up to 1 MiB; a piece of 1 MiB or more is written as it is, in 1 MiB slices.
  let staged = new Uint8Array(MiB);
  let used = 0;
  const flush = async () => {
    if (used === 0) return;
    await writer.ready;
    void writer.write(staged.subarray(0, used));
    staged = new Uint8Array(MiB);
    used = 0;
  };
  for (const [piece, count] of pieces) {
    for (let i = 0; i < count; i++) {
      if (piece.length < MiB / 4) {
        if (used + piece.length > staged.length) await flush();
        staged.set(piece, used);
        used += piece.length;
        continue;
      }
      await flush();
      for (let at = 0; at < piece.length; at += MiB) {
        await writer.ready;
        void writer.write(piece.subarray(at, at + MiB) as Uint8Array<ArrayBuffer>);
      }
    }
  }
  await flush();
  await writer.ready;
  await writer.close();
  await reading;
  return concat(out);
}

/** A stream object's body: its dictionary with `/Length`, and its data. */
export function stream(dict: string, data: Uint8Array | string): Uint8Array {
  const bytes = typeof data === 'string' ? latin1(data) : data;
  return concat([latin1(`<< ${dict} /Length ${bytes.length} >>\nstream\n`), bytes, latin1('\nendstream')]);
}

/** A packed stream object: `/FlateDecode` added to `dict`. */
export const flateStream = async (dict: string, data: Repeat | Uint8Array | string) => stream(`${dict} /Filter /FlateDecode`, await flate(data));

type Body = string | Uint8Array | Repeat;
type Entry = { body: Body; group?: number };

/**
 * Writes a PDF from numbered objects. An object given a `group` is put, uncompressed, into a packed object stream with
 * the others of its group (so its body may be a `Repeat` of any size), and the file then ends with a cross-reference
 * stream; otherwise it ends with a classic table. `padding` bytes of `%` go straight after the header.
 */
export class PdfWriter {
  private readonly entries: Entry[] = [];

  /** A number for an object whose body is set later. */
  reserve(): number {
    this.entries.push({ body: 'null' });
    return this.entries.length;
  }

  set(num: number, body: Body, group?: number): number {
    this.entries[num - 1] = group === undefined ? { body } : { body, group };
    return num;
  }

  add(body: Body, group?: number): number {
    return this.set(this.reserve(), body, group);
  }

  async finish({ root, padding = 0 }: { root: number; padding?: number }): Promise<Uint8Array> {
    const parts: Uint8Array[] = [];
    let length = 0;
    const push = (bytes: Uint8Array) => {
      parts.push(bytes);
      length += bytes.length;
    };
    push(latin1('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n'));
    const paddingAt = length;
    length += padding;
    const offsets = new Map<number, number>();
    const inGroup = new Map<number, { stream: number; index: number }>();
    const groups = new Map<number, number[]>();
    this.entries.forEach((entry, i) => {
      if (entry.group === undefined) return;
      const list = groups.get(entry.group) ?? [];
      list.push(i + 1);
      groups.set(entry.group, list);
    });
    const objectBytes = (body: Body): Uint8Array => (typeof body === 'string' ? latin1(body) : isRepeat(body) ? concat(body.flatMap(([b, n]) => Array<Uint8Array>(n).fill(b))) : body);
    this.entries.forEach((entry, i) => {
      if (entry.group !== undefined) return;
      offsets.set(i + 1, length);
      push(concat([latin1(`${i + 1} 0 obj\n`), objectBytes(entry.body), latin1('\nendobj\n')]));
    });
    let next = this.entries.length + 1;
    for (const members of groups.values()) {
      const streamNum = next++;
      const header: string[] = [];
      const bodies: (readonly [Uint8Array, number])[] = [];
      let at = 0;
      members.forEach((num, index) => {
        inGroup.set(num, { stream: streamNum, index });
        header.push(`${num} ${at}`);
        const body = this.entries[num - 1]!.body;
        const pieces: Repeat = typeof body === 'string' ? [[latin1(body), 1]] : isRepeat(body) ? body : [[body, 1]];
        for (const [b, n] of pieces) {
          bodies.push([b, n]);
          at += b.length * n;
        }
        bodies.push([latin1('\n'), 1]);
        at += 1;
      });
      const head = latin1(header.join(' ') + '\n');
      const data = await flate([[head, 1], ...bodies]);
      offsets.set(streamNum, length);
      push(concat([latin1(`${streamNum} 0 obj\n`), stream(`/Type /ObjStm /N ${members.length} /First ${head.length} /Filter /FlateDecode`, data), latin1('\nendobj\n')]));
    }
    if (groups.size === 0) {
      const size = this.entries.length + 1;
      const rows = [`xref\n0 ${size}\n0000000000 65535 f \n`];
      for (let num = 1; num < size; num++) rows.push(`${String(offsets.get(num)).padStart(10, '0')} 00000 n \n`);
      rows.push(`trailer\n<< /Size ${size} /Root ${root} 0 R >>\nstartxref\n${length}\n%%EOF\n`);
      push(latin1(rows.join('')));
    } else {
      const xrefNum = next;
      const xrefAt = length;
      const row = (type: number, a: number, b: number) => {
        const r = new Uint8Array(9);
        const view = new DataView(r.buffer);
        r[0] = type;
        view.setUint32(1, a);
        view.setUint32(5, b);
        return r;
      };
      const rows: Uint8Array[] = [row(0, 0, 65535)];
      for (let num = 1; num < xrefNum; num++) {
        const packed = inGroup.get(num);
        rows.push(packed ? row(2, packed.stream, packed.index) : row(1, offsets.get(num)!, 0));
      }
      rows.push(row(1, xrefAt, 0));
      const data = concat(rows);
      push(
        concat([
          latin1(`${xrefNum} 0 obj\n`),
          stream(`/Type /XRef /Size ${xrefNum + 1} /W [1 4 4] /Root ${root} 0 R`, data),
          latin1(`\nendobj\nstartxref\n${xrefAt}\n%%EOF\n`),
        ]),
      );
    }
    // One allocation for the whole file: the padding is filled in place, never made as a buffer of its own.
    const out = new Uint8Array(length);
    let at = 0;
    for (let i = 0; i < parts.length; i++) {
      if (at === paddingAt && padding > 0) {
        out.fill(0x25, at, at + padding);
        at += padding;
      }
      out.set(parts[i]!, at);
      at += parts[i]!.length;
    }
    return out;
  }
}

/** What a shape puts on its page: its page dictionary's entries, whether that dictionary is packed, and catalog entries. */
export type PageEntries = { page: string | Repeat; packPage?: boolean; catalog?: string };
export type PageShape = (pdf: PdfWriter) => Promise<PageEntries>;

const mediaBox = '/MediaBox [0 0 600 800]';

/** Writes `shapes` as the pages of one file, in order. With `lastUnderNode`, the last page sits under a page-tree node of its own. */
export async function pages(shapes: readonly PageShape[], options: { lastUnderNode?: boolean; padding?: number } = {}): Promise<Uint8Array> {
  const pdf = new PdfWriter();
  const catalog = pdf.reserve();
  const tree = pdf.reserve();
  const node = options.lastUnderNode && shapes.length > 1 ? pdf.reserve() : 0;
  const catalogExtra: string[] = [];
  const kids: number[] = [];
  const nodeKids: number[] = [];
  let group = 0;
  for (const [index, shape] of shapes.entries()) {
    const pageNum = pdf.reserve();
    const underNode = node > 0 && index === shapes.length - 1;
    (underNode ? nodeKids : kids).push(pageNum);
    const made = await shape(pdf);
    if (made.catalog) catalogExtra.push(made.catalog);
    const open = latin1(`<< /Type /Page /Parent ${underNode ? node : tree} 0 R `);
    const close = latin1(' >>');
    const inner: Repeat = typeof made.page === 'string' ? [[latin1(made.page), 1]] : made.page;
    const body: Repeat = [[open, 1], ...inner, [close, 1]];
    pdf.set(pageNum, made.packPage ? body : concat(body.flatMap(([b, n]) => Array<Uint8Array>(n).fill(b))), made.packPage ? ++group : undefined);
  }
  if (node) {
    kids.push(node);
    pdf.set(node, `<< /Type /Pages /Parent ${tree} 0 R /Kids [${nodeKids.map((k) => `${k} 0 R`).join(' ')}] /Count ${nodeKids.length} >>`);
  }
  pdf.set(tree, `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${shapes.length} >>`);
  pdf.set(catalog, `<< /Type /Catalog /Pages ${tree} 0 R ${catalogExtra.join(' ')} >>`);
  return pdf.finish({ root: catalog, padding: options.padding ?? 0 });
}

export const onePage = (shape: PageShape, options: { padding?: number } = {}) => pages([shape], options);

/** A plain page with a filled rectangle in `colour` (an `rg` triple), for the pages around a crafted one. */
export const plainPage =
  (colour = '0 0 1'): PageShape =>
  async (pdf) => ({ page: `${mediaBox} /Contents ${pdf.add(stream('', `${colour} rg 100 100 400 600 re f`))} 0 R` });

/** Three pages: a blue one, `shape`, and a red one under a page-tree node of its own. */
export const threePages = (shape: PageShape) => pages([plainPage('0 0 1'), shape, plainPage('1 0 0')], { lastUnderNode: true });

/** Three pages with wide margins (for Crop PDF): small rectangles in the middle of pages 1 and 3. */
export const threeCroppable = (shape: PageShape) =>
  pages(
    [
      async (pdf) => ({ page: `${mediaBox} /Contents ${pdf.add(stream('', '0 0 1 rg 250 350 100 100 re f'))} 0 R` }),
      shape,
      async (pdf) => ({ page: `${mediaBox} /Contents ${pdf.add(stream('', '1 0 0 rg 250 350 100 100 re f'))} 0 R` }),
    ],
    { lastUnderNode: true },
  );

const contents = (pdf: PdfWriter, text: string, resources = '') => `${mediaBox} /Contents ${pdf.add(stream('', text))} 0 R${resources ? ` /Resources << ${resources} >>` : ''}`;

// ---------------------------------------------------------------------------
// Unpacking

/** A page drawing that unpacks to `n` bytes of `unit` (spaces by default). */
export const pageDrawing =
  (n: number, unit = ' '): PageShape =>
  async (pdf) => ({ page: `${mediaBox} /Contents ${pdf.add(await flateStream('', repeatTo(unit, n)))} 0 R` });

/** A widget whose own drawing unpacks to `n` bytes of spaces; the page draws nothing else. */
export const widgetDrawing =
  (n: number): PageShape =>
  async (pdf) => {
    const look = pdf.add(await flateStream('/Type /XObject /Subtype /Form /BBox [0 0 250 50]', repeatTo(' ', n)));
    const widget = pdf.add(`<< /Type /Annot /Subtype /Widget /FT /Tx /T (a) /Rect [50 50 300 100] /F 4 /AP << /N ${look} 0 R >> >>`);
    return { page: `${mediaBox} /Annots [${widget} 0 R]`, catalog: `/AcroForm << /Fields [${widget} 0 R] >>` };
  };

/** A `w` by `h` RGB picture whose data unpacks to `n` bytes (grey 0x80), drawn 500 points square. */
export const pictureData =
  (w: number, h: number, n: number): PageShape =>
  async (pdf) => {
    const picture = pdf.add(await flateStream(`/Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8`, repeatTo('\x80', n)));
    return { page: contents(pdf, 'q 500 0 0 500 50 50 cm /I Do Q', `/XObject << /I ${picture} 0 R >>`) };
  };

/** `f` forms, each unpacking to `n` bytes of spaces, each drawn once. */
export const forms =
  (f: number, n: number): PageShape =>
  async (pdf) => {
    const data = await flate(repeatTo(' ', n));
    const names: string[] = [];
    for (let i = 0; i < f; i++) names.push(`/F${i} ${pdf.add(stream('/Type /XObject /Subtype /Form /BBox [0 0 600 800] /Filter /FlateDecode', data))} 0 R`);
    return { page: contents(pdf, names.map((_, i) => `/F${i} Do`).join('\n'), `/XObject << ${names.join(' ')} >>`) };
  };

/** One small unfiltered form drawn `k` times. */
export const formDrawnMany =
  (k: number): PageShape =>
  async (pdf) => {
    const form = pdf.add(stream('/Type /XObject /Subtype /Form /BBox [0 0 600 800]', '0 0 m 10 10 l S 1 0 0 RG 0 0 m 20 20 l S'));
    return { page: `${mediaBox} /Contents ${pdf.add(await flateStream('', repeatCount('/F Do\n', k)))} 0 R /Resources << /XObject << /F ${form} 0 R >> >>` };
  };

/** `n` bytes of `0 0 m ` as the page's drawing. */
export const shortInstructions =
  (n: number): PageShape =>
  async (pdf) => ({ page: `${mediaBox} /Contents ${pdf.add(await flateStream('', repeatTo('0 0 m ', n)))} 0 R` });

/** `n` operators `0 g` as the page's drawing (the named known limit, design "Known limits"). */
export const greyOperators =
  (n: number): PageShape =>
  async (pdf) => ({ page: `${mediaBox} /Contents ${pdf.add(await flateStream('', repeatCount('0 g\n', n)))} 0 R` });

// ---------------------------------------------------------------------------
// Pictures

const quarterBits = (n: number) => {
  // 4000 by 4000 at one bit: 500 bytes a row; alternate bits so the picture is not blank.
  return repeatTo('\x55', n);
};

/** `k` different 4000 by 4000 one-bit grey pictures, from one small packed row pattern each. */
export const greyPictures =
  (k: number, side = 4000): PageShape =>
  async (pdf) => {
    const data = await flate(quarterBits((side / 8) * side));
    const names: string[] = [];
    for (let i = 0; i < k; i++) names.push(`/M${i} ${pdf.add(stream(`/Type /XObject /Subtype /Image /Width ${side} /Height ${side} /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /FlateDecode`, data))} 0 R`);
    return { page: contents(pdf, names.map((_, i) => `q 500 0 0 700 50 50 cm /M${i} Do Q`).join('\n'), `/XObject << ${names.join(' ')} >>`) };
  };

/** `k` different 4000 by 4000 picture masks. */
export const pictureMasks =
  (k: number, side = 4000): PageShape =>
  async (pdf) => {
    const data = await flate(quarterBits((side / 8) * side));
    const names: string[] = [];
    for (let i = 0; i < k; i++) names.push(`/M${i} ${pdf.add(stream(`/Type /XObject /Subtype /Image /Width ${side} /Height ${side} /ImageMask true /BitsPerComponent 1 /Filter /FlateDecode`, data))} 0 R`);
    return { page: contents(pdf, names.map((_, i) => `q 500 0 0 700 50 50 cm /M${i} Do Q`).join('\n'), `/XObject << ${names.join(' ')} >>`) };
  };

/** A page tiling `jpgs` (each `w` by `h`, RGB or, with `cmyk`, CMYK), as a page of phone photos. */
export const photos =
  (jpgs: readonly Uint8Array[], w: number, h: number, options: { cmyk?: boolean } = {}): PageShape =>
  async (pdf) => {
    const cols = Math.ceil(Math.sqrt(jpgs.length));
    const rows = Math.ceil(jpgs.length / cols);
    const cw = 595 / cols;
    const ch = 842 / rows;
    const names = jpgs.map(
      (jpg, i) =>
        `/I${i} ${pdf.add(stream(`/Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /Device${options.cmyk ? 'CMYK' : 'RGB'} /BitsPerComponent 8 /Filter /DCTDecode${options.cmyk ? ' /Decode [1 0 1 0 1 0 1 0]' : ''}`, jpg))} 0 R`,
    );
    const text = jpgs.map((_, i) => `q ${cw.toFixed(2)} 0 0 ${ch.toFixed(2)} ${((i % cols) * cw).toFixed(2)} ${(Math.floor(i / cols) * ch).toFixed(2)} cm /I${i} Do Q`).join('\n');
    return { page: `/MediaBox [0 0 595 842] /Contents ${pdf.add(stream('', text))} 0 R /Resources << /XObject << ${names.join(' ')} >> >>` };
  };

/**
 * A baseline JPEG of `w` by `h` whose blocks are all empty (a flat colour): `components` components (1 grey, 3 RGB, 4
 * CMYK), each sampled 1 by 1 unless `sampling` gives the first one's factors (h, v); a few bits a block, so a 32,000 by
 * 32,000 grey frame is 4 MB.
 */
export function emptyJpeg(w: number, h: number, sampling: [number, number] = [1, 1], components = 1): Uint8Array {
  const segment = (marker: number, body: number[]) => [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
  const counts = (symbol: number) => [1, ...new Array<number>(15).fill(0), symbol];
  const ids = Array.from({ length: components }, (_, i) => i + 1);
  const head = [
    0xff,
    0xd8,
    ...segment(0xdb, [0, ...new Array<number>(64).fill(1)]),
    ...segment(0xc0, [8, h >> 8, h & 255, w >> 8, w & 255, components, ...ids.flatMap((id) => [id, id === 1 ? (sampling[0] << 4) | sampling[1] : 0x11, 0])]),
    ...segment(0xc4, [0x00, ...counts(0)]),
    ...segment(0xc4, [0x10, ...counts(0)]),
    ...segment(0xda, [components, ...ids.flatMap((id) => [id, 0x00]), 0, 63, 0]),
  ];
  // Each block is two one-bit codes ("0": no DC difference, "0": end of block), all zero bits.
  const mcus = Math.ceil(w / 8 / sampling[0]) * Math.ceil(h / 8 / sampling[1]);
  const blocks = mcus * (sampling[0] * sampling[1] + components - 1);
  const data = new Uint8Array(Math.ceil((blocks * 2) / 8) + 1);
  return concat([new Uint8Array(head), data, new Uint8Array([0xff, 0xd9])]);
}

/** A form XObject filtered with `/DCTDecode` whose data is an `n` by `n` empty JPEG frame. */
export const jpegForm =
  (n: number): PageShape =>
  async (pdf) => {
    const form = pdf.add(stream('/Type /XObject /Subtype /Form /BBox [0 0 600 800] /Filter /DCTDecode', emptyJpeg(n, n)));
    return { page: contents(pdf, '/F Do', `/XObject << /F ${form} 0 R >>`) };
  };

/** A TrueType font whose `/FontFile2` is filtered with `/DCTDecode`, its data an `n` by `n` empty JPEG frame. */
export const jpegFont =
  (n: number): PageShape =>
  async (pdf) => {
    const file = pdf.add(stream('/Filter /DCTDecode', emptyJpeg(n, n)));
    const descriptor = pdf.add(`<< /Type /FontDescriptor /FontName /X /Flags 32 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 /FontFile2 ${file} 0 R >>`);
    const font = pdf.add(`<< /Type /Font /Subtype /TrueType /BaseFont /X /FirstChar 97 /LastChar 97 /Widths [500] /FontDescriptor ${descriptor} 0 R >>`);
    return { page: contents(pdf, 'BT /F 12 Tf 10 10 Td (a) Tj ET', `/Font << /F ${font} 0 R >>`) };
  };

/** A JPEG picture whose dictionary says `dw` by `dh` and whose frame is `fw` by `fh`. */
export const jpegPictureFrame =
  (dw: number, dh: number, fw: number, fh: number): PageShape =>
  async (pdf) => {
    const picture = pdf.add(stream(`/Type /XObject /Subtype /Image /Width ${dw} /Height ${dh} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /DCTDecode`, emptyJpeg(fw, fh)));
    return { page: contents(pdf, 'q 500 0 0 500 50 50 cm /I Do Q', `/XObject << /I ${picture} 0 R >>`) };
  };

const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

/** A 100 by 100 picture whose own header asks for `side` by `side`: JPEG 2000 `SIZ`, JBIG2 page information or symbol dictionary, or fax size. */
export const headerPicture =
  (kind: 'jpx' | 'jbig2-page' | 'jbig2-symbols' | 'ccitt', side = 60000): PageShape =>
  async (pdf) => {
    const segment = (num: number, type: number, data: number[]) => [...u32(num), type, 0, 1, ...u32(data.length), ...data];
    let picture: Uint8Array;
    if (kind === 'jbig2-page') {
      const info = [...u32(side), ...u32(side), ...u32(0), ...u32(0), 0, 0, 0];
      picture = stream('/Type /XObject /Subtype /Image /Width 100 /Height 100 /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /JBIG2Decode', new Uint8Array([...segment(0, 48, info), ...segment(1, 51, [])]));
    } else if (kind === 'jbig2-symbols') {
      const dictionary = [0, 0, 3, 0xff, 0xfd, 0xff, 0x02, 0xfe, 0xfe, 0xfe, ...u32(0xffffffff), ...u32(0xffffffff)];
      picture = stream('/Type /XObject /Subtype /Image /Width 100 /Height 100 /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /JBIG2Decode', new Uint8Array(segment(0, 0, dictionary)));
    } else if (kind === 'ccitt') {
      picture = stream(`/Type /XObject /Subtype /Image /Width 100 /Height 100 /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /CCITTFaxDecode /DecodeParms << /K -1 /Columns ${side} /Rows ${side} >>`, new Uint8Array(16));
    } else {
      const siz = [0xff, 0x4f, 0xff, 0x51, 0, 41, 0, 0, ...u32(side), ...u32(side), ...u32(0), ...u32(0), ...u32(side), ...u32(side), ...u32(0), ...u32(0), 0, 3, 7, 1, 1, 7, 1, 1, 7, 1, 1, 0xff, 0xd9];
      picture = stream('/Type /XObject /Subtype /Image /Width 100 /Height 100 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /JPXDecode', new Uint8Array(siz));
    }
    return { page: contents(pdf, 'q 500 0 0 500 50 50 cm /I Do Q', `/XObject << /I ${pdf.add(picture)} 0 R >>`) };
  };

// ---------------------------------------------------------------------------
// Sizes that would cancel a count

const tooLarge = '1' + '0'.repeat(400);
const notANumber = '1.' + '0'.repeat(400);

/**
 * A bad size, then a form that unpacks to `formBytes` (1 GiB by default): a picture `/Width` of −1,000,000,000 or
 * −10⁴⁰⁰, a soft mask of 0 by 10⁴⁰⁰, or a sampled function whose `/Size` is `1.` followed by 400 zeros.
 */
export const badSize =
  (kind: 'negative-width' | 'infinite-width' | 'infinite-mask' | 'nan-function', formBytes = 2 ** 30): PageShape =>
  async (pdf) => {
    const form = pdf.add(await flateStream('/Type /XObject /Subtype /Form /BBox [0 0 600 800]', repeatTo(' ', formBytes)));
    if (kind === 'nan-function') {
      const fn = pdf.add(stream(`/FunctionType 0 /Domain [0 1] /Range [0 1] /Size [${notANumber}] /BitsPerSample 8`, new Uint8Array([0, 255])));
      const shading = pdf.add(`<< /ShadingType 2 /ColorSpace /DeviceGray /Coords [0 0 600 0] /Function ${fn} 0 R >>`);
      return { page: contents(pdf, 'q /S sh Q /F Do\n', `/Shading << /S ${shading} 0 R >> /XObject << /F ${form} 0 R >>`) };
    }
    const mask = () => pdf.add(stream(`/Type /XObject /Subtype /Image /Width 0 /Height ${tooLarge} /ColorSpace /DeviceGray /BitsPerComponent 8`, new Uint8Array([0x80])));
    const size = kind === 'negative-width' ? '/Width -1000000000 /Height 1' : kind === 'infinite-width' ? `/Width -${tooLarge} /Height 1` : `/Width 1 /Height 1 /SMask ${mask()} 0 R`;
    const picture = pdf.add(stream(`/Type /XObject /Subtype /Image ${size} /ColorSpace /DeviceGray /BitsPerComponent 8`, new Uint8Array([0x80])));
    return { page: contents(pdf, 'q 10 0 0 10 0 0 cm /I Do Q /F Do\n', `/XObject << /I ${picture} 0 R /F ${form} 0 R >>`) };
  };

// ---------------------------------------------------------------------------
// Functions, meshes, character maps

/** A shading drawn through a two-input sampled function of `s` by `s` samples (4 bytes of data). */
export const sampledFunction =
  (s: number): PageShape =>
  async (pdf) => {
    const fn = pdf.add(stream(`/FunctionType 0 /Domain [0 1 0 1] /Range [0 1] /Size [${s} ${s}] /BitsPerSample 8`, 'abcd'));
    const shading = pdf.add(`<< /ShadingType 2 /ColorSpace /DeviceGray /Coords [0 0 600 0] /Function ${fn} 0 R >>`);
    return { page: contents(pdf, 'q /S sh Q', `/Shading << /S ${shading} 0 R >>`) };
  };

/** A shading whose Type 4 function program is `mib` MiB of `1 pop `. */
export const postScript =
  (mib: number): PageShape =>
  async (pdf) => {
    const n = Math.floor((mib * MiB) / 6);
    const fn = pdf.add(await flateStream('/FunctionType 4 /Domain [0 1] /Range [0 1]', [[latin1('{ '), 1], ...repeatCount('1 pop ', n), [latin1('}'), 1]]));
    const shading = pdf.add(`<< /ShadingType 2 /ColorSpace /DeviceGray /Coords [0 0 600 0] /Function ${fn} 0 R >>`);
    return { page: contents(pdf, 'q /S sh Q', `/Shading << /S ${shading} 0 R >>`) };
  };

/**
 * A one-bit grey patch mesh (type 6) of `k` patches, each spanning the page. A patch is 30 bits, so the data, whole
 * bytes, ends part way through a further patch unless `k` is a multiple of 4: 546 patches fill 2,048 bytes and leave 4
 * zero bits, the start of a patch the data does not finish.
 */
export const patchMesh =
  (k: number): PageShape =>
  async (pdf) => {
    // A patch is 2 flag bits, 12 points of 2 one-bit coordinates and 4 one-bit colours: 30 bits.
    const bytes = new Uint8Array(Math.ceil((k * 30) / 8));
    let bit = 0;
    const set = (v: number) => {
      if (v) bytes[bit >> 3]! |= 0x80 >> (bit & 7);
      bit++;
    };
    for (let p = 0; p < k; p++) {
      set(0);
      set(0);
      for (let i = 0; i < 12; i++) {
        set(i & 1);
        set((i >> 1) & 1);
      }
      for (let i = 0; i < 4; i++) set(i & 1);
    }
    const shading = pdf.add(await flateStream('/ShadingType 6 /ColorSpace /DeviceGray /BitsPerCoordinate 1 /BitsPerComponent 1 /BitsPerFlag 2 /Decode [0 600 0 800 0 1]', bytes));
    return { page: contents(pdf, '/S sh', `/Shading << /S ${shading} 0 R >>`) };
  };

/** `f` Type 0 fonts, each with its own embedded character map holding one range of `entries` entries (16,777,215 by default). */
export const characterMaps =
  (f: number, entries = 0xffffff): PageShape =>
  async (pdf) => {
    const fonts: string[] = [];
    let text = '';
    for (let i = 0; i < f; i++) {
      const hi = (entries - 1).toString(16).padStart(8, '0');
      const cmap = pdf.add(
        stream(
          '/Type /CMap',
          `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /X${i} def\n1 begincodespacerange <00000000> <FFFFFFFF> endcodespacerange\n1 begincidrange <00000000> <${hi}> 0 endcidrange\nendcmap CMapName currentdict /CMap defineresource pop end end`,
        ),
      );
      const descriptor = pdf.add(`<< /Type /FontDescriptor /FontName /F${i} /Flags 4 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>`);
      const descendant = pdf.add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /F${i} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptor} 0 R >>`);
      fonts.push(`/K${i} ${pdf.add(`<< /Type /Font /Subtype /Type0 /BaseFont /F${i} /Encoding ${cmap} 0 R /DescendantFonts [${descendant} 0 R] >>`)} 0 R`);
      text += `BT /K${i} 12 Tf 10 ${10 + i} Td <00000001> Tj ET\n`;
    }
    return { page: contents(pdf, text, `/Font << ${fonts.join(' ')} >>`) };
  };

/** A character map whose entries are single (`n` `bfchar` lines), for the kept count of single entries. */
export const singleCharacterMap =
  (n: number): PageShape =>
  async (pdf) => {
    const lines: string[] = [];
    for (let i = 0; i < n; i += 100) {
      const count = Math.min(100, n - i);
      lines.push(`${count} begincidchar`);
      for (let j = 0; j < count; j++) lines.push(`<${(i + j).toString(16).padStart(4, '0')}> ${i + j}`);
      lines.push('endcidchar');
    }
    const cmap = pdf.add(await flateStream('/Type /CMap', `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /S def\n1 begincodespacerange <0000> <FFFF> endcodespacerange\n${lines.join('\n')}\nendcmap CMapName currentdict /CMap defineresource pop end end`));
    const descriptor = pdf.add('<< /Type /FontDescriptor /FontName /S /Flags 4 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>');
    const descendant = pdf.add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /S /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptor} 0 R >>`);
    const font = pdf.add(`<< /Type /Font /Subtype /Type0 /BaseFont /S /Encoding ${cmap} 0 R /DescendantFonts [${descendant} 0 R] >>`);
    return { page: contents(pdf, 'BT /K 12 Tf 10 10 Td <0001> Tj ET', `/Font << /K ${font} 0 R >>`) };
  };

// ---------------------------------------------------------------------------
// Objects, strings and names

/** One operand of nested arrays holding `k` empty dictionaries. */
export const nestedDictionaries =
  (k: number): PageShape =>
  async (pdf) => ({ page: `${mediaBox} /Contents ${pdf.add(await flateStream('', [[latin1('[['), 1], ...repeatCount('<<>>', k), [latin1(']] 0 d 0 0 m'), 1]]))} 0 R` });

/** One operand of nested arrays holding `k` numbers. */
export const nestedNumbers =
  (k: number): PageShape =>
  async (pdf) => ({ page: `${mediaBox} /Contents ${pdf.add(await flateStream('', [[latin1('[['), 1], ...repeatCount('0 ', k), [latin1(']] 0 d 0 0 m'), 1]]))} 0 R` });

const helvetica = (pdf: PdfWriter) => pdf.add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');

/** A string of `n` characters shown with `Tj`. */
export const longString =
  (n: number): PageShape =>
  async (pdf) => {
    const font = helvetica(pdf);
    return { page: `${mediaBox} /Contents ${pdf.add(await flateStream('', [[latin1('BT /F1 12 Tf 10 10 Td ('), 1], ...repeatTo('A', n), [latin1(') Tj ET'), 1]]))} 0 R /Resources << /Font << /F1 ${font} 0 R >> >>` };
  };

/** A hex string of `n` characters shown with `Tj`. */
export const longHexString =
  (n: number): PageShape =>
  async (pdf) => {
    const font = helvetica(pdf);
    return { page: `${mediaBox} /Contents ${pdf.add(await flateStream('', [[latin1('BT /F1 12 Tf 10 10 Td <'), 1], ...repeatTo('4', n), [latin1('> Tj ET'), 1]]))} 0 R /Resources << /Font << /F1 ${font} 0 R >> >>` };
  };

/** A name of `n` characters as an operand. */
export const longName =
  (n: number): PageShape =>
  async (pdf) => ({ page: `${mediaBox} /Contents ${pdf.add(await flateStream('', [[latin1('/'), 1], ...repeatTo('A', n), [latin1(' gs 0 0 m'), 1]]))} 0 R` });

/** A page dictionary in a packed object stream, holding `k` empty dictionaries in nested arrays. */
export const objectStreamPage =
  (k: number): PageShape =>
  async () => ({ page: [[latin1(`${mediaBox} /X [[`), 1], ...repeatCount('<<>>', k), [latin1(']]'), 1]], packPage: true });

/** The same page dictionary written as a plain object, which the opening count lets through (bound-object-streams). */
export const plainDictionaryPage =
  (k: number): PageShape =>
  async () => ({ page: [[latin1(`${mediaBox} /X [[`), 1], ...repeatCount('<<>>', k), [latin1(']]'), 1]] });

/** The same page dictionary behind `mb` megabytes of padding. */
export const paddedObjectStreamPage = (k: number, mb: number) => onePage(objectStreamPage(k), { padding: Math.round(mb * 1e6) });

// ---------------------------------------------------------------------------
// Annotations and field names

/** `n` small annotations of `subtype` in one packed object stream, all sharing one drawing. */
export const annotations =
  (n: number, subtype: 'Square' | 'Widget' = 'Square'): PageShape =>
  async (pdf) => {
    const look = pdf.add(stream('/Type /XObject /Subtype /Form /BBox [0 0 1 1]', 'q Q'));
    const list: number[] = [];
    for (let i = 0; i < n; i++) list.push(pdf.add(`<</Subtype/${subtype}/Rect[0 0 1 1]/AP<</N ${look} 0 R>>/F 4>>`, 1_000_000));
    const array = pdf.add(`[${list.map((k) => `${k} 0 R`).join(' ')}]`);
    return { page: `${mediaBox} /Annots ${array} 0 R` };
  };

/** `n` widgets on the page under one parent whose `/T` is `units` characters long, an indirect string. */
export const sharedNames =
  (n: number, units: number): PageShape =>
  async (pdf) => {
    const name = pdf.add(`(${'a'.repeat(units)})`);
    const parent = pdf.reserve();
    const look = pdf.add(stream('/Type /XObject /Subtype /Form /BBox [0 0 10 10]', '0 0 10 10 re f'));
    const widgets: number[] = [];
    for (let i = 0; i < n; i++) {
      const x = (i % 50) * 10;
      const y = Math.floor(i / 50) * 10;
      widgets.push(pdf.add(`<< /Type /Annot /Subtype /Widget /FT /Tx /T (k${i}) /Parent ${parent} 0 R /Rect [${x} ${y} ${x + 10} ${y + 10}] /F 4 /AP << /N ${look} 0 R >> >>`));
    }
    const kids = widgets.map((k) => `${k} 0 R`).join(' ');
    pdf.set(parent, `<< /T ${name} 0 R /Kids [${kids}] >>`);
    return { page: `${mediaBox} /Annots [${kids}]`, catalog: `/AcroForm << /Fields [${parent} 0 R] >>` };
  };

/** The same parent and widgets in `/Fields`, none on the page, whose only annotation is a link: the document's field walk alone. */
export const fieldWalkNames =
  (n: number, units: number): PageShape =>
  async (pdf) => {
    const name = pdf.add(`(${'a'.repeat(units)})`);
    const parent = pdf.reserve();
    const widgets: number[] = [];
    for (let i = 0; i < n; i++) widgets.push(pdf.add(`<< /Type /Annot /Subtype /Widget /FT /Tx /T (k${i}) /Parent ${parent} 0 R /Rect [0 0 10 10] /F 4 >>`));
    pdf.set(parent, `<< /T ${name} 0 R /Kids [${widgets.map((k) => `${k} 0 R`).join(' ')}] >>`);
    const link = pdf.add('<< /Type /Annot /Subtype /Link /Rect [10 10 50 50] /Border [0 0 0] /A << /S /URI /URI (https://example.org/) >> >>');
    return { page: `${mediaBox} /Annots [${link} 0 R]`, catalog: `/AcroForm << /Fields [${parent} 0 R] >>` };
  };

/** A page whose text is read through one small form holding text, drawn `k` times. */
export const textThroughForm =
  (k: number): PageShape =>
  async (pdf) => {
    const font = pdf.add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>');
    const form = pdf.add(stream(`/Type /XObject /Subtype /Form /BBox [0 0 600 800] /Resources << /Font << /T ${font} 0 R >> >>`, 'BT /T 9 Tf 1 0 0 1 10 10 Tm (ab) Tj ET'));
    return { page: `${mediaBox} /Contents ${pdf.add(await flateStream('', repeatCount('/F Do\n', k)))} 0 R /Resources << /XObject << /F ${form} 0 R >> /Font << /T ${font} 0 R >> >>` };
  };

// ---------------------------------------------------------------------------
// Whole files

/**
 * `k` pages, each page dictionary in its own packed object stream holding `d` empty dictionaries, apart from the first
 * and last, which hold none; the middle pages sit under a page-tree node of their own.
 */
export async function pageDictionaries(k: number, d: number, options: { plain?: boolean } = {}): Promise<Uint8Array> {
  const pdf = new PdfWriter();
  const catalog = pdf.reserve();
  const tree = pdf.reserve();
  const middle = pdf.reserve();
  const pageNums: number[] = [];
  for (let i = 0; i < k; i++) {
    const num = pdf.reserve();
    pageNums.push(num);
    const parent = i === 0 || i === k - 1 ? tree : middle;
    const body: Repeat = [[latin1(`<< /Type /Page /Parent ${parent} 0 R ${mediaBox} /X [`), 1], ...(i === 0 || i === k - 1 ? [] : repeatCount('<<>>', d)), [latin1('] >>'), 1]];
    // With `plain`, each page dictionary is written as a plain object, not in an object stream of its own: the opening
    // count (bound-object-streams) turns the packed file away at reading, and a plain one reaches PDF.js's own bounds.
    if (options.plain) pdf.set(num, concat(body.flatMap(([b, n]) => Array<Uint8Array>(n).fill(b))));
    else pdf.set(num, body, i + 1);
  }
  const inner = pageNums.slice(1, -1);
  pdf.set(middle, `<< /Type /Pages /Parent ${tree} 0 R /Kids [${inner.map((n) => `${n} 0 R`).join(' ')}] /Count ${inner.length} >>`);
  pdf.set(tree, `<< /Type /Pages /Kids [${pageNums[0]} 0 R ${middle} 0 R ${pageNums[k - 1]} 0 R] /Count ${k} >>`);
  pdf.set(catalog, `<< /Type /Catalog /Pages ${tree} 0 R >>`);
  return pdf.finish({ root: catalog });
}

/** `k` pages, each with one annotation, in its own packed object stream, holding `d` empty dictionaries. */
export const pageAnnotations = (k: number, d: number) =>
  pages(
    Array.from({ length: k }, (_, p) => async (pdf: PdfWriter) => {
      // Each annotation in an object stream of its own (groups numbered apart from packed pages).
      const annotation = pdf.add([[latin1('<< /Type /Annot /Subtype /Square /Rect [10 10 50 50] /X ['), 1], ...repeatCount('<<>>', d), [latin1('] >>'), 1]], 2_000_000 + p);
      return { page: `${mediaBox} /Annots [${annotation} 0 R]` };
    }),
  );

/** `k` pages, each with `f` font dictionaries, told apart by their `/Widths`, sharing one raw, unfiltered TrueType file. */
export async function sharedFonts(f: number, k: number, ttf: Uint8Array): Promise<Uint8Array> {
  const shared = { file: 0, descriptor: 0 };
  return pages(
    Array.from({ length: k }, (_, p) => async (pdf: PdfWriter) => {
      if (!shared.file) {
        shared.file = pdf.add(stream('', ttf));
        shared.descriptor = pdf.add(`<< /Type /FontDescriptor /FontName /X /Flags 32 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 /FontFile2 ${shared.file} 0 R >>`);
      }
      const names: string[] = [];
      let text = 'BT\n';
      for (let i = 0; i < f; i++) {
        names.push(`/F${i} ${pdf.add(`<< /Type /Font /Subtype /TrueType /BaseFont /X${p}_${i} /FirstChar 97 /LastChar 97 /Widths [${p * 100000 + i}] /FontDescriptor ${shared.descriptor} 0 R >>`)} 0 R`);
        text += `/F${i} 1 Tf (a) Tj\n`;
      }
      return { page: `${mediaBox} /Contents ${pdf.add(await flateStream('', text + 'ET'))} 0 R /Resources << /Font << ${names.join(' ')} >> >>` };
    }),
  );
}

/** `k` pages, each with its own Type 3 font whose one glyph holds `n` operators `0 g`. */
export async function type3Pages(k: number, n: number): Promise<Uint8Array> {
  const proc = await flate([[latin1('0 0 d0\n'), 1], ...repeatCount('0 g\n', n)]);
  return pages(
    Array.from({ length: k }, () => async (pdf: PdfWriter) => {
      const glyph = pdf.add(stream('/Filter /FlateDecode', proc));
      const font = pdf.add(`<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1 1] /FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << /a ${glyph} 0 R >> /Encoding << /Differences [97 /a] >> /FirstChar 97 /LastChar 97 /Widths [1000] >>`);
      return { page: contents(pdf, 'BT /T 12 Tf 10 10 Td (a) Tj ET', `/Font << /T ${font} 0 R >>`) };
    }),
  );
}

/** `k` pages, each with its own one-input sampled function of `n` one-bit samples. */
export async function sampledFunctionPages(k: number, n: number): Promise<Uint8Array> {
  const data = await flate(repeatTo('\x55', Math.ceil(n / 8)));
  return pages(
    Array.from({ length: k }, () => async (pdf: PdfWriter) => {
      const fn = pdf.add(stream(`/FunctionType 0 /Domain [0 1] /Range [0 1] /Size [${n}] /BitsPerSample 1 /Filter /FlateDecode`, data));
      const shading = pdf.add(`<< /ShadingType 2 /ColorSpace /DeviceGray /Coords [0 0 600 0] /Function ${fn} 0 R >>`);
      return { page: contents(pdf, '/S sh', `/Shading << /S ${shading} 0 R >>`) };
    }),
  );
}

/** A plain one-page file whose newest cross-reference section is a stream of `n` one-byte (free) entries. */
export async function crossReferenceEntries(n: number): Promise<Uint8Array> {
  const base = await onePage(async () => ({ page: mediaBox }));
  const text = new TextDecoder('latin1').decode(base.subarray(base.length - 64));
  const prev = Number(/startxref\n(\d+)/.exec(text)![1]);
  const data = await flate(new Uint8Array(n));
  const tail = concat([
    latin1(`${n + 10} 0 obj\n`),
    stream(`/Type /XRef /Size ${n + 10} /Index [10 ${n}] /W [1 0 0] /Root 1 0 R /Prev ${prev} /Filter /FlateDecode`, data),
    latin1(`\nendobj\nstartxref\n${base.length}\n%%EOF\n`),
  ]);
  return concat([base, tail]);
}

/**
 * A TrueType font of about 1 KB whose `maxp` declares 65,535 glyphs: `head`, `hhea`, `maxp`, a `loca` far shorter
 * than the glyphs declared, an empty `glyf`, `hmtx` and `cmap`.
 */
export function manyGlyphsTrueType(): Uint8Array {
  const be16 = (n: number) => [(n >> 8) & 255, n & 255];
  const tables: [string, number[]][] = [
    ['cmap', [...be16(0), ...be16(1), ...be16(3), ...be16(1), ...u32(12), ...be16(4), ...be16(24), ...be16(0), ...be16(4), ...be16(4), ...be16(1), ...be16(0), ...be16(0x61), ...be16(0xffff), ...be16(0), ...be16(0x61), ...be16(0xffff), ...be16(0xffa0), ...be16(1), ...be16(0), ...be16(0)]],
    ['glyf', new Array<number>(12).fill(0)],
    ['head', [0, 1, 0, 0, 0, 1, 0, 0, ...u32(0), 0x5f, 0x0f, 0x3c, 0xf5, 0, 0, ...be16(1000), ...new Array<number>(16).fill(0), 0, 0, 0, 0, 0, 0, 0, 0, ...be16(0), ...be16(8), ...be16(2), ...be16(0), ...be16(0)]],
    ['hhea', [0, 1, 0, 0, ...be16(800), ...be16(0xff38), ...be16(0), ...be16(1000), ...new Array<number>(22).fill(0), ...be16(1)]],
    ['hmtx', [...be16(500), ...be16(0)]],
    ['loca', new Array<number>(512).fill(0)],
    ['maxp', [0, 1, 0, 0, ...be16(65535), ...new Array<number>(26).fill(0)]],
  ];
  const head = [0, 1, 0, 0, ...be16(tables.length), ...be16(64), ...be16(2), ...be16(48)];
  let at = head.length + tables.length * 16;
  const directory: number[] = [];
  const bodies: number[] = [];
  for (const [tag, body] of tables) {
    const padded = [...body, ...new Array<number>((4 - (body.length % 4)) % 4).fill(0)];
    directory.push(...[...tag].map((c) => c.charCodeAt(0)), ...u32(0), ...u32(at), ...u32(body.length));
    bodies.push(...padded);
    at += padded.length;
  }
  return new Uint8Array([...head, ...directory, ...bodies]);
}

/** A page with text in an embedded TrueType font made from `ttf`. */
export const trueTypePage =
  (ttf: Uint8Array): PageShape =>
  async (pdf) => {
    const file = pdf.add(stream('', ttf));
    const descriptor = pdf.add(`<< /Type /FontDescriptor /FontName /X /Flags 32 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 /FontFile2 ${file} 0 R >>`);
    const font = pdf.add(`<< /Type /Font /Subtype /TrueType /BaseFont /X /FirstChar 97 /LastChar 97 /Widths [500] /FontDescriptor ${descriptor} 0 R >>`);
    return { page: contents(pdf, 'BT /F 40 Tf 10 10 Td (aaaa) Tj ET', `/Font << /F ${font} 0 R >>`) };
  };
