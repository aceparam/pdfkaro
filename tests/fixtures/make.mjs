// Makes the shared test set of PDFs. Run from the repo root: node tests/fixtures/make.mjs
// The files it makes are committed, so tests do not depend on this script.
// Dates are fixed so that a second run changes as little as possible.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { constants as zlibConstants, deflateRawSync, deflateSync } from 'node:zlib';
import { PDFDocument, PDFHexString, PDFName, PDFNumber, PDFString, StandardFonts, cmyk, degrees, drawObject, popGraphicsState, pushGraphicsState, concatTransformationMatrix } from '@cantoo/pdf-lib';

const require = createRequire(import.meta.url);
const out = process.argv[2] ?? dirname(fileURLToPath(import.meta.url));
mkdirSync(out, { recursive: true });

const fixedDate = new Date('2026-01-01T00:00:00Z');

async function newDoc(title) {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator('PDFkaro test set');
  doc.setProducer('PDFkaro test set');
  doc.setCreationDate(fixedDate);
  doc.setModificationDate(fixedDate);
  return doc;
}

function save(name, bytes) {
  writeFileSync(join(out, name), bytes);
  console.log(`${name}  ${bytes.length} bytes`);
}

// A plain PNG made by hand: grey paper with darker bands, like a scanned page.
function scanPng(width, height, seed) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buffer) => {
    let c = 0xffffffff;
    for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 'ascii');
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, tail]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 0; // greyscale
  const rows = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) {
    const band = (y + seed * 7) % 24 < 3 && y > 30 && y < height - 30;
    for (let x = 0; x < width; x++) {
      const inText = band && x > 24 && x < width - 24 - ((y * 13 + seed) % 60);
      rows[y * (width + 1) + 1 + x] = inText ? 70 : 236 - ((x * 3 + y * 5 + seed) % 9);
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// qpdf, for the files that need encryption or damage that qpdf itself must judge.
const createModule = require('@neslinesli93/qpdf-wasm');
const qpdf = await createModule({
  locateFile: () => require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm'),
  noInitialRun: true,
  thisProgram: 'qpdf',
  preRun: [(m) => m.FS.init(null, () => {}, () => {})],
});
function qpdfRun(input, args) {
  qpdf.FS.writeFile('/in.pdf', input);
  const code = qpdf.callMain([...args, '--', '/in.pdf', '/out.pdf']);
  if (code !== 0) throw new Error(`qpdf exited with ${code}`);
  return qpdf.FS.readFile('/out.pdf');
}

// 1. An ordinary text document of a few pages.
const text = await newDoc('An ordinary text document');
const font = await text.embedFont(StandardFonts.Helvetica);
for (let i = 1; i <= 3; i++) {
  const page = text.addPage([595, 842]);
  page.drawText(`Ordinary document, page ${i}`, { x: 60, y: 760, size: 20, font });
  for (let line = 0; line < 30; line++) {
    page.drawText(`Line ${line + 1} of plain text on page ${i}, so that the page has words to keep.`, { x: 60, y: 720 - line * 20, size: 11, font });
  }
}
const textBytes = await text.save({ useObjectStreams: false });
save('text.pdf', textBytes);

// 2. A 500-page document.
const long = await newDoc('A 500-page document');
const longFont = await long.embedFont(StandardFonts.Helvetica);
for (let i = 1; i <= 500; i++) long.addPage([595, 842]).drawText(`Page ${i} of 500`, { x: 60, y: 760, size: 18, font: longFont });
save('pages-500.pdf', await long.save());

// 3. A scanned document with no text layer: each page is one image.
const scan = await newDoc('A scanned document');
for (let i = 0; i < 2; i++) {
  const image = await scan.embedPng(scanPng(300, 424, i));
  scan.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
}
save('scanned.pdf', await scan.save());

// 4. A password-protected file. The password to open it is "open-sesame".
save('password.pdf', qpdfRun(textBytes, ['--encrypt', 'open-sesame', 'owner-secret', '256']));

// 5. A file with print and edit restrictions and no password to open it.
save('restricted.pdf', qpdfRun(textBytes, ['--encrypt', '', 'owner-secret', '256', '--print=none', '--modify=none']));

// 6. A damaged file whose cross-reference table points to the wrong places.
const source = Buffer.from(textBytes).toString('latin1');
const brokenTable = source.replace(/\n(\d{10}) 00000 n/g, (_, offset) => `\n${String(Number(offset) + 7).padStart(10, '0')} 00000 n`);
if (brokenTable === source) throw new Error('The cross-reference table was not found.');
save('damaged-xref.pdf', Buffer.from(brokenTable, 'latin1'));

// 6b. A readable file with a small fault: its page tree has /Count twice.
// qpdf reads it, says so in a warning, and exits with 3 ("done with warnings").
const warned = source.replace('/Type /Pages\n', '/Count 3    \n');
if (warned === source || warned.length !== source.length) throw new Error('The page tree was not found.');
save('warning.pdf', Buffer.from(warned, 'latin1'));

// 7. A damaged file that is cut off part way. qpdf cannot read it.
const whole = await long.save();
save('damaged-cut.pdf', whole.subarray(0, Math.floor(whole.length * 0.4)));

// 8. A file that is not a PDF at all, whatever its name says.
save('not-a-pdf.pdf', Buffer.from('This is a text file that someone renamed.\n'));

// 9. A fillable form.
const formDoc = await newDoc('A fillable form');
const formFont = await formDoc.embedFont(StandardFonts.Helvetica);
const formPage = formDoc.addPage([595, 842]);
formPage.drawText('Name', { x: 60, y: 760, size: 12, font: formFont });
const form = formDoc.getForm();
const name = form.createTextField('name');
name.setText('Sample text');
name.addToPage(formPage, { x: 120, y: 750, width: 240, height: 24 });
formPage.drawText('Agree', { x: 60, y: 700, size: 12, font: formFont });
form.createCheckBox('agree').addToPage(formPage, { x: 120, y: 694, width: 18, height: 18 });
save('form.pdf', await formDoc.save());

// 10. Pages with mixed sizes and mixed rotation.
const mixed = await newDoc('Mixed sizes and rotation');
const mixedFont = await mixed.embedFont(StandardFonts.Helvetica);
const shapes = [
  [[595, 842], 0, 'A4 upright'],
  [[792, 612], 0, 'Letter on its side'],
  [[420, 595], 90, 'A5 turned a quarter'],
  [[595, 842], 180, 'A4 upside down'],
];
for (const [size, turn, label] of shapes) {
  const page = mixed.addPage(size);
  page.setRotation(degrees(turn));
  page.drawText(label, { x: 40, y: size[1] - 80, size: 16, font: mixedFont });
}
save('mixed.pdf', await mixed.save());

// 11. A file with bookmarks, a link and an attachment.
const rich = await newDoc('Bookmarks, a link and an attachment');
const richFont = await rich.embedFont(StandardFonts.Helvetica);
const first = rich.addPage([595, 842]);
first.drawText('Chapter one. Visit example.org', { x: 60, y: 760, size: 16, font: richFont });
const second = rich.addPage([595, 842]);
second.drawText('Chapter two', { x: 60, y: 760, size: 16, font: richFont });
await rich.attach(Buffer.from('A note kept inside the PDF.\n'), 'note.txt', { mimeType: 'text/plain', creationDate: fixedDate, modificationDate: fixedDate });
const context = rich.context;
const link = context.register(
  context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [60, 750, 330, 780], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://example.org/') } }),
);
first.node.set(PDFName.of('Annots'), context.obj([link]));
const outline = context.nextRef();
const one = context.nextRef();
const two = context.nextRef();
context.assign(one, context.obj({ Title: PDFString.of('Chapter one'), Parent: outline, Next: two, Dest: [first.ref, 'Fit'] }));
context.assign(two, context.obj({ Title: PDFString.of('Chapter two'), Parent: outline, Prev: one, Dest: [second.ref, 'Fit'] }));
context.assign(outline, context.obj({ Type: 'Outlines', First: one, Last: two, Count: PDFNumber.of(2) }));
rich.catalog.set(PDFName.of('Outlines'), outline);
save('rich.pdf', await rich.save());

// 12. Images and colour that need PDF.js's decoders: a JPEG 2000 image and
// text and shapes in CMYK colour. The JPEG 2000 bytes (a 48 by 32 colour
// gradient) were made once with Pillow and are kept here, because no JPEG 2000
// encoder runs in Node. JBIG2 cannot be made on the build machine.
const jpx = Buffer.from('AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAAIAAAADAAAwcHAAAAAAAPY29scgEAAAAAABAAAAEOanAyY/9P/1EALwAAAAAAMAAAACAAAAAAAAAAAAAAADAAAAAgAAAAAAAAAAAAAwcBAQcBAQcBAf9SAAwAAAABAAUEBAAB/1wAE0BASEhQSEhQSEhQSEhQSEhQ/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS40/5AACgAAAAAAhwAB/5PfgCAG6wE/x9QGCR9/x9QECHPAfCCACICn4AYCZYfD6gMAET1/gKPtBQALO3fin8HzhAAsWplbgKH1AwADgl91jqfA+QUASyVADlZBxTv6P4Cg+cQAUipMCt9zgvHAfCaAgt3nkhJtvJ8WKGR6f4CgfIGAtzgqj/9//9k=', 'base64');
const pictures = await newDoc('Images and colour for the decoders');
const picturesFont = await pictures.embedFont(StandardFonts.Helvetica);
const picturePage = pictures.addPage([595, 842]);
picturePage.drawText('A JPEG 2000 image and CMYK colour', { x: 60, y: 760, size: 18, font: picturesFont, color: cmyk(0, 0.9, 0.9, 0) });
picturePage.drawRectangle({ x: 60, y: 650, width: 200, height: 60, color: cmyk(1, 0, 0, 0) });
const jpxImage = pictures.context.register(
  pictures.context.stream(jpx, { Type: 'XObject', Subtype: 'Image', Width: 48, Height: 32, Filter: 'JPXDecode' }),
);
const jpxName = picturePage.node.newXObject('Im', jpxImage);
picturePage.pushOperators(pushGraphicsState(), concatTransformationMatrix(300, 0, 0, 200, 60, 400), drawObject(jpxName), popGraphicsState());
save('images.pdf', await pictures.save());

// 13. A tagged file, for what a file with fewer pages keeps of pages left out.
// Page 2 has visible text, a form field, a tag with alternative and actual
// text, a named destination, a titled reading thread, and a filled field and a
// note and a web link that the tags point to. qpdf drops the page's own content and its
// untagged field when page 2 is left out, but keeps the document's tags, named
// destinations and threads whole (the owner's decision of 13 Nov 2026), and with
// the tags the tagged field, its value, the note and the link.
const tagged = await newDoc('A tagged file');
const taggedFont = await tagged.embedFont(StandardFonts.Helvetica);
const pageOne = tagged.addPage([300, 300]);
pageOne.drawText('Page one text', { x: 30, y: 250, size: 14, font: taggedFont });
const pageTwo = tagged.addPage([300, 300]);
pageTwo.drawText('SECRET-PAGE-TWO-TEXT', { x: 30, y: 250, size: 14, font: taggedFont });
tagged.getForm().createTextField('secretfield').addToPage(pageTwo, { x: 30, y: 150, width: 200, height: 24 });
const tc = tagged.context;
const structRoot = tc.nextRef();
const element = tc.nextRef();
tc.assign(element, tc.obj({ Type: 'StructElem', S: 'Figure', P: structRoot, Pg: pageTwo.ref, Alt: PDFString.of('SECRET-ALT-TEXT'), ActualText: PDFString.of('SECRET-ACTUAL-TEXT') }));
// A filled field, a note and a web link on page 2, each tagged through an object reference,
// as tagging tools do. The tags reach them, so they stay when page 2 is left out.
const taggedField = tagged.getForm().createTextField('SECRET-TAGGED-FIELD');
taggedField.setText('SECRET-TAGGED-VALUE');
taggedField.addToPage(pageTwo, { x: 30, y: 100, width: 200, height: 24 });
const fieldWidget = taggedField.acroField.getWidgets()[0];
const fieldWidgetRef = tc.getObjectRef(fieldWidget.dict);
const note = tc.register(tc.obj({ Type: 'Annot', Subtype: 'Text', Rect: [250, 250, 270, 270], Contents: PDFString.of('SECRET-NOTE'), P: pageTwo.ref }));
pageTwo.node.lookup(PDFName.of('Annots')).push(note);
const tagLink = tc.register(tc.obj({ Type: 'Annot', Subtype: 'Link', Rect: [30, 50, 230, 70], Border: [0, 0, 0], P: pageTwo.ref, A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://SECRET-LINK.example/') } }));
pageTwo.node.lookup(PDFName.of('Annots')).push(tagLink);
const linkElement = tc.nextRef();
tc.assign(linkElement, tc.obj({ Type: 'StructElem', S: 'Link', P: structRoot, Pg: pageTwo.ref, K: tc.obj({ Type: 'OBJR', Obj: tagLink, Pg: pageTwo.ref }) }));
const formElement = tc.nextRef();
const noteElement = tc.nextRef();
tc.assign(formElement, tc.obj({ Type: 'StructElem', S: 'Form', P: structRoot, Pg: pageTwo.ref, K: tc.obj({ Type: 'OBJR', Obj: fieldWidgetRef, Pg: pageTwo.ref }) }));
tc.assign(noteElement, tc.obj({ Type: 'StructElem', S: 'Annot', P: structRoot, Pg: pageTwo.ref, K: tc.obj({ Type: 'OBJR', Obj: note, Pg: pageTwo.ref }) }));
tc.assign(structRoot, tc.obj({ Type: 'StructTreeRoot', K: [element, formElement, noteElement, linkElement] }));
tagged.catalog.set(PDFName.of('StructTreeRoot'), structRoot);
tagged.catalog.set(PDFName.of('MarkInfo'), tc.obj({ Marked: true }));
tagged.catalog.set(PDFName.of('Dests'), tc.obj({ 'SECRET-DEST-NAME': [pageTwo.ref, 'Fit'] }));
const thread = tc.nextRef();
const bead = tc.nextRef();
tc.assign(bead, tc.obj({ Type: 'Bead', T: thread, N: bead, V: bead, P: pageTwo.ref, R: [20, 20, 280, 280] }));
tc.assign(thread, tc.obj({ Type: 'Thread', F: bead, I: tc.obj({ Title: PDFString.of('SECRET-THREAD-TITLE') }) }));
tagged.catalog.set(PDFName.of('Threads'), tc.obj([thread]));
pageTwo.node.set(PDFName.of('B'), tc.obj([bead]));
save('tagged.pdf', await tagged.save({ useObjectStreams: false }));

// ---------------------------------------------------------------------------
// 14. Pictures, for Image to PDF, in pictures/. JPGs and PNGs are drawn with
// @napi-rs/canvas, and the parts that carry details (EXIF, XMP, IPTC, comments,
// thumbnails, colour profiles, PNG text chunks) are written by hand, each with
// a marker text the tests look for in the PDF. cmyk.jpg and progressive.jpg
// were made once with Pillow and are committed; this script reads
// progressive.jpg but never writes either (see the README).

const { createCanvas } = await import('@napi-rs/canvas');
const pictureSource = join(dirname(fileURLToPath(import.meta.url)), 'pictures');
const pictureOut = join(out, 'pictures');
mkdirSync(pictureOut, { recursive: true });
const savePicture = (name, bytes) => save(join('pictures', name), bytes);

const ascii = (value) => Buffer.from(value, 'latin1');
const be16 = (value) => Buffer.from([(value >> 8) & 0xff, value & 0xff]);
const be32 = (value) => {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32BE(value >>> 0, 0);
  return buffer;
};

/** A JPG segment: marker, length, data. */
const segment = (marker, data) => Buffer.concat([Buffer.from([0xff, marker]), be16(data.length + 2), data]);

/** The segments of a JPG, up to its first end of image: { marker, start, end }. */
function jpegSegments(jpeg) {
  const found = [{ marker: 0xd8, start: 0, end: 2 }];
  let at = 2;
  for (;;) {
    const marker = jpeg[at + 1];
    if (marker === 0xd9) {
      found.push({ marker, start: at, end: at + 2 });
      return found;
    }
    let end = at + 2 + jpeg.readUInt16BE(at + 2);
    if (marker === 0xda) {
      while (!(jpeg[end] === 0xff && jpeg[end + 1] !== 0 && !(jpeg[end + 1] >= 0xd0 && jpeg[end + 1] <= 0xd7))) end++;
    }
    found.push({ marker, start: at, end });
    at = end;
  }
}

/** A JPG with `added` segments put in before its first segment that `before` picks, or by default after its JFIF APP0 (or its start). */
function withSegments(jpeg, added, before = () => false) {
  const parts = jpegSegments(jpeg);
  const index = parts.findIndex((part, place) => place > 0 && before(part, place));
  const cut = index > 0 ? parts[index].start : parts[1].marker === 0xe0 ? parts[1].end : 2;
  return Buffer.concat([jpeg.subarray(0, cut), ...added, jpeg.subarray(cut)]);
}

/** A JPG without its colour profile segment, which @napi-rs/canvas adds to every JPG it writes. */
function withoutProfile(jpeg) {
  const kept = jpegSegments(jpeg).filter((part) => !(part.marker === 0xe2 && jpeg.subarray(part.start + 4, part.start + 16).toString('latin1') === 'ICC_PROFILE\0'));
  return Buffer.concat(kept.map((part) => jpeg.subarray(part.start, part.end)));
}

/**
 * A big-endian TIFF block for EXIF: an optional camera maker and model, a
 * camera turn, and an optional GPS directory with a latitude and a place name.
 */
function tiff({ make, model, orientation, gps }) {
  const entries = [];
  if (make) entries.push({ tag: 0x010f, type: 2, value: ascii(`${make}\0`) });
  if (model) entries.push({ tag: 0x0110, type: 2, value: ascii(`${model}\0`) });
  if (orientation) entries.push({ tag: 0x0112, type: 3, count: 1, value: Buffer.concat([be16(orientation), Buffer.alloc(2)]) });
  if (gps) entries.push({ tag: 0x8825, type: 4, count: 1, gps: true });
  // The layout: header (8), IFD0, then its values; then the GPS directory and its values.
  const ifdSize = (list) => 2 + list.length * 12 + 4;
  const gpsEntries = gps
    ? [
        { tag: 0x0001, type: 2, value: ascii('N\0') },
        { tag: 0x0002, type: 5, count: 3, value: Buffer.concat(gps.latitude.flatMap(([n, d]) => [be32(n), be32(d)])) },
        { tag: 0x001c, type: 7, value: Buffer.concat([ascii('ASCII\0\0\0'), ascii(gps.place)]) },
      ]
    : [];
  const write = (list, start) => {
    let valueAt = start + ifdSize(list);
    const head = [be16(list.length)];
    const values = [];
    for (const entry of list) {
      const value = entry.value ?? Buffer.alloc(4);
      const count = entry.count ?? value.length;
      head.push(be16(entry.tag), be16(entry.type), be32(count));
      if (entry.gps) head.push(be32(0xffffffff));
      else if (value.length <= 4) head.push(Buffer.concat([value, Buffer.alloc(4 - value.length)]));
      else {
        head.push(be32(valueAt));
        values.push(value);
        valueAt += value.length + (value.length % 2);
        if (value.length % 2) values.push(Buffer.alloc(1));
      }
    }
    head.push(be32(0));
    return { bytes: Buffer.concat([...head, ...values]), end: valueAt };
  };
  const ifd0 = write(entries, 8);
  let bytes = Buffer.concat([ascii('MM\0*'), be32(8), ifd0.bytes]);
  if (gps) {
    const gpsAt = bytes.length;
    const pointer = bytes.indexOf(Buffer.from([0xff, 0xff, 0xff, 0xff]));
    bytes.writeUInt32BE(gpsAt, pointer);
    bytes = Buffer.concat([bytes, write(gpsEntries, gpsAt).bytes]);
  }
  return bytes;
}
const exifSegment = (fields) => segment(0xe1, Buffer.concat([ascii('Exif\0\0'), tiff(fields)]));

/** A JPG drawn on a canvas. */
function canvasJpeg(width, height, draw, quality = 92) {
  const canvas = createCanvas(width, height);
  draw(canvas.getContext('2d'), width, height);
  return canvas.toBuffer('image/jpeg', quality);
}
/** A PNG drawn on a canvas (8-bit RGBA). */
function canvasPng(width, height, draw) {
  const canvas = createCanvas(width, height);
  draw(canvas.getContext('2d'), width, height);
  return canvas.toBuffer('image/png');
}

/** A photo-like scene: sky, ground, a sun and some lines. */
function scene(context, width, height) {
  const sky = context.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, '#5f8fc9');
  sky.addColorStop(0.6, '#cfe0f2');
  sky.addColorStop(0.6, '#6c8c4a');
  sky.addColorStop(1, '#3b5226');
  context.fillStyle = sky;
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#f2c94c';
  context.beginPath();
  context.arc(width * 0.7, height * 0.25, Math.min(width, height) * 0.1, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = '#1b1b1b';
  context.lineWidth = 3;
  for (let line = 0; line < 6; line++) {
    context.beginPath();
    context.moveTo(width * 0.1, height * (0.65 + line * 0.05));
    context.lineTo(width * 0.9, height * (0.67 + line * 0.05));
    context.stroke();
  }
}

// PNG chunks by hand.
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const body = Buffer.concat([ascii(type), data]);
  return Buffer.concat([be32(data.length), body, be32(crc32(body))]);
}
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ihdr = (width, height, depth, colourType) => pngChunk('IHDR', Buffer.concat([be32(width), be32(height), Buffer.from([depth, colourType, 0, 0, 0])]));
/** A PNG with `chunks` put in after IHDR. */
function pngWithChunks(png, chunks) {
  const ihdrEnd = 8 + 25;
  return Buffer.concat([png.subarray(0, ihdrEnd), ...chunks.map(([type, data]) => pngChunk(type, data)), png.subarray(ihdrEnd)]);
}

// 14a. A tall photo and a wide one, and a wide screenshot.
savePicture('tall.jpg', canvasJpeg(1500, 2000, scene, 80));
savePicture('wide.jpg', canvasJpeg(2000, 1500, scene, 80));
savePicture(
  'screenshot.png',
  canvasPng(1280, 720, (context, width, height) => {
    context.fillStyle = '#fbfaf6';
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#1b1b1b';
    context.font = '32px sans-serif';
    context.fillText('A screenshot of a page', 60, 100);
    for (let line = 0; line < 12; line++) context.fillRect(60, 160 + line * 40, 900 - (line % 3) * 120, 14);
  }),
);

// 14b. Every camera turn, 1 to 8. Each shows the same picture, 160 by 100, with
// a red top-left, green top-right, blue bottom-left and yellow bottom-right
// corner, once turned as its EXIF says; its stored pixels are turned the other way.
const corners = { tl: [220, 30, 30], tr: [30, 170, 60], bl: [40, 60, 220], br: [240, 210, 40] };
function turnedJpeg(orientation, format = 'jpeg') {
  const shown = { width: 160, height: 100 };
  const swap = orientation >= 5;
  const stored = swap ? { width: shown.height, height: shown.width } : shown;
  const canvas = createCanvas(stored.width, stored.height);
  const context = canvas.getContext('2d');
  const image = context.createImageData(stored.width, stored.height);
  const sw = stored.width;
  const sh = stored.height;
  for (let sy = 0; sy < sh; sy++) {
    for (let sx = 0; sx < sw; sx++) {
      const [dx, dy] = {
        1: [sx, sy],
        2: [sw - 1 - sx, sy],
        3: [sw - 1 - sx, sh - 1 - sy],
        4: [sx, sh - 1 - sy],
        5: [sy, sx],
        6: [sh - 1 - sy, sx],
        7: [sh - 1 - sy, sw - 1 - sx],
        8: [sy, sw - 1 - sx],
      }[orientation];
      const colour = corners[`${dy < shown.height / 2 ? 't' : 'b'}${dx < shown.width / 2 ? 'l' : 'r'}`];
      image.data.set([...colour, 255], (sy * sw + sx) * 4);
    }
  }
  context.putImageData(image, 0, 0);
  if (format === 'png') return pngWithChunks(canvas.toBuffer('image/png'), [['eXIf', tiff({ orientation })]]);
  return withSegments(withoutProfile(canvas.toBuffer('image/jpeg', 95)), [exifSegment({ orientation })]);
}
for (let orientation = 1; orientation <= 8; orientation++) savePicture(`turn-${orientation}.jpg`, turnedJpeg(orientation));
savePicture('turn-6.png', turnedJpeg(6, 'png'));

// 14c. Details in every place a JPG keeps them, each with a marker text. The
// picture is a plain scene; the tests look for each marker in the PDF.
const thumbnailJpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), segment(0xfe, ascii('SECRET-JFXX-THUMB')), withoutProfile(canvasJpeg(16, 12, scene)).subarray(2)]);
const jfifThumb = Buffer.concat([ascii('JFIF\0'), Buffer.from([1, 2, 0]), be16(72), be16(72), Buffer.from([6, 1]), ascii('SECRET-JFIF-THUMB!')]);
if (jfifThumb.length !== 14 + 18) throw new Error('The JFIF thumbnail must be 6 by 1 pixels of RGB.');
const xmp = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>SECRET-XMP-TITLE</dc:title></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
const extendedXmp = Buffer.concat([ascii('http://ns.adobe.com/xmp/extension/\0'), ascii('0123456789ABCDEF0123456789ABCDEF'), be32(22), be32(0), ascii('SECRET-XMP-EXTENSION!!')]);
const iptc = Buffer.concat([ascii('Photoshop 3.0\0'), ascii('8BIM'), be16(0x0404), Buffer.from([0, 0]), be32(18), Buffer.from([0x1c, 0x02, 0x78]), be16(13), ascii('SECRET-IPTC!!')]);
const secondPhoto = withSegments(withoutProfile(canvasJpeg(32, 24, scene)), [exifSegment({ make: 'SECRET-SECOND-MAKE', gps: { latitude: [[48, 1], [51, 1], [29, 1]], place: 'SECRET-SECOND-GPS' } })]);
const mpf = segment(0xe2, Buffer.concat([ascii('MPF\0'), ascii('MM\0*'), be32(8), ascii('SECRET-MPF-INDEX')]));
const detailed = withSegments(withoutProfile(canvasJpeg(400, 300, scene)), [
  segment(0xe0, jfifThumb),
  segment(0xe0, Buffer.concat([ascii('JFXX\0'), Buffer.from([0x10]), thumbnailJpeg])),
  exifSegment({ make: 'SECRET-CAMERA-MAKE', model: 'SECRET-CAMERA-MODEL', gps: { latitude: [[51, 1], [30, 1], [26, 1]], place: 'SECRET-GPS-PLACE' } }),
  segment(0xe1, Buffer.concat([ascii('http://ns.adobe.com/xap/1.0/\0'), ascii(xmp)])),
  segment(0xe1, extendedXmp),
  mpf,
  segment(0xed, iptc),
  segment(0xeb, ascii('SECRET-APP11')),
  segment(0xef, ascii('SECRET-APP15')),
  segment(0xfe, ascii('SECRET-COMMENT')),
]);
savePicture('details.jpg', Buffer.concat([detailed, secondPhoto, ascii('SECRET-TRAILING-BYTES')]));

// A progressive JPG with an APPn segment between its scans.
const progressive = readFileSync(join(pictureSource, 'progressive.jpg'));
let scans = 0;
savePicture(
  'details-progressive.jpg',
  withSegments(progressive, [segment(0xe9, ascii('SECRET-BETWEEN-SCANS'))], (part) => part.marker === 0xda && ++scans === 2),
);

// 14d. Colour profiles, made by hand: a Display P3 profile (version 4, the
// sRGB curve, P3 primaries adapted to D50), with marker texts in its
// description, copyright and device name tags, a creation date and device
// fields in its header; and a grey one.
const s15 = (value) => be32(Math.round(value * 65536) | 0);
const xyz = (x, y, z) => Buffer.concat([ascii('XYZ '), Buffer.alloc(4), s15(x), s15(y), s15(z)]);
const para = () => Buffer.concat([ascii('para'), Buffer.alloc(4), be16(3), Buffer.alloc(2), s15(2.4), s15(1 / 1.055), s15(0.055 / 1.055), s15(1 / 12.92), s15(0.04045)]);
const mluc = (value) => {
  const text = Buffer.from(value, 'utf16le').swap16();
  return Buffer.concat([ascii('mluc'), Buffer.alloc(4), be32(1), be32(12), ascii('enUS'), be32(text.length), be32(28), text]);
};
function iccProfile(space, tags) {
  const pad = (buffer) => Buffer.concat([buffer, Buffer.alloc((4 - (buffer.length % 4)) % 4)]);
  const table = [];
  const data = [];
  let at = 128 + 4 + tags.length * 12;
  const placed = new Map();
  for (const [signature, body] of tags) {
    if (!placed.has(body)) {
      placed.set(body, at);
      data.push(pad(body));
      at += pad(body).length;
    }
    table.push(Buffer.concat([ascii(signature), be32(placed.get(body)), be32(body.length)]));
  }
  const header = Buffer.alloc(128);
  header.writeUInt32BE(at, 0);
  ascii('SCMM').copy(header, 4);
  header.writeUInt32BE(0x04300000, 8);
  ascii('mntr').copy(header, 12);
  ascii(space).copy(header, 16);
  ascii('XYZ ').copy(header, 20);
  // The creation date the tests look for: 2019-12-25 10:20:30.
  [2019, 12, 25, 10, 20, 30].forEach((value, index) => header.writeUInt16BE(value, 24 + index * 2));
  ascii('acsp').copy(header, 36);
  ascii('APPL').copy(header, 40);
  ascii('SMKR').copy(header, 48);
  ascii('SMDL').copy(header, 52);
  s15(0.9642).copy(header, 68);
  s15(1).copy(header, 72);
  s15(0.8249).copy(header, 76);
  ascii('SCRT').copy(header, 80);
  ascii('SECRETPROFILEID!').copy(header, 84);
  return Buffer.concat([header, be32(tags.length), ...table, ...data]);
}
const curve = para();
const p3 = iccProfile('RGB ', [
  ['desc', mluc('SECRET-PROFILE-DESC')],
  ['cprt', mluc('SECRET-PROFILE-COPYRIGHT')],
  ['dmnd', mluc('SECRET-PROFILE-MAKER')],
  ['dmdd', mluc('SECRET-PROFILE-MODEL')],
  ['wtpt', xyz(0.96420, 1.0, 0.82491)],
  ['rXYZ', xyz(0.515121, 0.241196, -0.001053)],
  ['gXYZ', xyz(0.291977, 0.692245, 0.041885)],
  ['bXYZ', xyz(0.157104, 0.066574, 0.784073)],
  ['rTRC', curve],
  ['gTRC', curve],
  ['bTRC', curve],
  ['chad', Buffer.concat([ascii('sf32'), Buffer.alloc(4), ...[1.047882, 0.022919, -0.050201, 0.029587, 0.990479, -0.017059, -0.009232, 0.015076, 0.751678].map(s15)])],
]);
const grey = iccProfile('GRAY', [
  ['desc', mluc('SECRET-GREY-DESC')],
  ['cprt', mluc('SECRET-GREY-COPYRIGHT')],
  ['wtpt', xyz(0.9642, 1.0, 0.8249)],
  ['kTRC', curve],
]);
savePicture('p3.icc', p3);

/** APP2 ICC_PROFILE segments holding `profile`, split into `parts`. */
function profileSegments(profile, parts) {
  const size = Math.ceil(profile.length / parts);
  return Array.from({ length: parts }, (_, index) =>
    segment(0xe2, Buffer.concat([ascii('ICC_PROFILE\0'), Buffer.from([index + 1, parts]), profile.subarray(index * size, (index + 1) * size)])),
  );
}
// A saturated red and green, which Display P3 draws more vivid than sRGB.
const vivid = (context, width, height) => {
  context.fillStyle = 'rgb(255, 0, 0)';
  context.fillRect(0, 0, width / 2, height);
  context.fillStyle = 'rgb(0, 255, 0)';
  context.fillRect(width / 2, 0, width / 2, height);
};
savePicture('p3.jpg', withSegments(withoutProfile(canvasJpeg(200, 100, vivid, 95)), profileSegments(p3, 2)));
// The same profile, but its own size disagrees with its bytes: it is left out.
const misSized = Buffer.from(p3);
misSized.writeUInt32BE(p3.length + 10, 0);
savePicture('bad-profile.jpg', withSegments(withoutProfile(canvasJpeg(200, 100, vivid, 95)), profileSegments(misSized, 1)));

// 14e. PNGs: see-through parts, a palette, 16-bit grey, an animation, text
// chunks, a colour profile, profiles that are left out, a small picture and one
// that claims 256 million pixels.
savePicture(
  'alpha.png',
  canvasPng(240, 160, (context, width, height) => {
    context.clearRect(0, 0, width, height);
    context.fillStyle = 'rgba(11, 79, 168, 1)';
    context.fillRect(20, 20, 120, 80);
    context.fillStyle = 'rgba(220, 30, 30, 0.5)';
    context.beginPath();
    context.arc(160, 100, 50, 0, Math.PI * 2);
    context.fill();
  }),
);
/** A PNG made from rows of bytes, each row starting with filter 0. */
function rawPng(width, height, depth, colourType, rowBytes, pixel, extra = []) {
  const rows = Buffer.alloc((rowBytes + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < rowBytes; x++) rows[y * (rowBytes + 1) + 1 + x] = pixel(x, y);
  return Buffer.concat([pngSignature, ihdr(width, height, depth, colourType), ...extra.map(([type, data]) => pngChunk(type, data)), pngChunk('IDAT', deflateSync(rows, { level: 9 })), pngChunk('IEND', Buffer.alloc(0))]);
}
savePicture('palette.png', rawPng(120, 80, 8, 3, 120, (x, y) => (x < 60 ? 0 : 1) + (y < 40 ? 0 : 2), [['PLTE', Buffer.from([220, 30, 30, 30, 170, 60, 40, 60, 220, 240, 210, 40])]]));
// A 2-bit palette whose colours' bytes are ( ) \ CR and LF, as a PDF string must escape them, with fewer colours than
// 2-bit allows, so a passed-through PNG is kept as its own data; its palette is a separate lookup stream packed at level 1, padded
// with black to four colours (bound-png-embedding, task 3.5, Build decision 18).
savePicture('palette-escapes.png', rawPng(64, 32, 2, 3, 16, (x, y) => ((x + y) % 2 === 0 ? 0b00011000 : 0b10010000), [['PLTE', Buffer.from([0x28, 0x29, 0x5c, 0x0d, 0x0a, 0x28, 0x5c, 0x29, 0x0a])]]));
// 16-bit grey: a ramp from left to right; the low byte varies so 8 bits cannot hold it all.
savePicture('grey16.png', rawPng(128, 64, 16, 0, 256, (x) => (x % 2 === 0 ? x : 255 - x)));
// An animated PNG: its default picture is red, its second frame blue.
{
  const frame = (r, g, b) => {
    const rows = Buffer.alloc((60 * 3 + 1) * 40);
    for (let y = 0; y < 40; y++) for (let x = 0; x < 60; x++) rows.set([r, g, b], y * (60 * 3 + 1) + 1 + x * 3);
    return deflateSync(rows);
  };
  const fctl = (sequence) => Buffer.concat([be32(sequence), be32(60), be32(40), be32(0), be32(0), be16(1), be16(2), Buffer.from([0, 0])]);
  savePicture(
    'animated.png',
    Buffer.concat([
      pngSignature,
      ihdr(60, 40, 8, 2),
      pngChunk('acTL', Buffer.concat([be32(2), be32(0)])),
      pngChunk('fcTL', fctl(0)),
      pngChunk('IDAT', frame(220, 30, 30)),
      pngChunk('fcTL', fctl(1)),
      pngChunk('fdAT', Buffer.concat([be32(2), frame(40, 60, 220)])),
      pngChunk('IEND', Buffer.alloc(0)),
    ]),
  );
}
const plainPng = (width, height) => canvasPng(width, height, scene);
savePicture(
  'details.png',
  pngWithChunks(plainPng(200, 150), [
    ['tEXt', ascii('Comment\0SECRET-PNG-TEXT')],
    ['iTXt', ascii('Description\0\0\0en\0Description\0SECRET-PNG-ITXT')],
    ['zTXt', Buffer.concat([ascii('Author\0\0'), deflateSync(ascii('SECRET-PNG-ZTXT'))])],
    ['eXIf', tiff({ make: 'SECRET-PNG-CAMERA', gps: { latitude: [[40, 1], [42, 1], [46, 1]], place: 'SECRET-PNG-GPS' } })],
  ]),
);
// The same markers on a plain RGB PNG past 128 KiB unpacked, which Image to PDF passes through as stored
// (bound-png-embedding): only its IDAT data is kept, so none of them reaches the new file.
savePicture(
  'details-rgb.png',
  rawPng(300, 200, 8, 2, 900, (x, y) => (x * 5 + y * 3) & 0xff, [
    ['tEXt', ascii('Comment\0SECRET-PNG-TEXT')],
    ['iTXt', ascii('Description\0\0\0en\0Description\0SECRET-PNG-ITXT')],
    ['zTXt', Buffer.concat([ascii('Author\0\0'), deflateSync(ascii('SECRET-PNG-ZTXT'))])],
    ['eXIf', tiff({ make: 'SECRET-PNG-CAMERA', gps: { latitude: [[40, 1], [42, 1], [46, 1]], place: 'SECRET-PNG-GPS' } })],
  ]),
);
const iccp = (name, profile) => Buffer.concat([ascii(`${name}\0\0`), deflateSync(profile)]);
savePicture('profile.png', pngWithChunks(canvasPng(200, 100, vivid), [['iCCP', iccp('Display P3', p3)]]));
savePicture('bad-profile.png', pngWithChunks(canvasPng(200, 100, vivid), [['iCCP', iccp('Wrong size', misSized)]]));
// An iCCP chunk that inflates to 5 MB: stopped at 4 MB and left out.
savePicture('bomb-profile.png', pngWithChunks(plainPng(60, 40), [['iCCP', iccp('Bomb', Buffer.alloc(5 * 1024 * 1024))]]));
// A grey PNG with a grey profile: pdf-lib stores it as RGB, so the grey profile is left out.
savePicture('grey-profile.png', rawPng(80, 60, 8, 0, 80, (x, y) => (x * 3 + y) & 0xff, [['iCCP', iccp('Grey', grey)]]));
savePicture('small.png', plainPng(300, 200));
// 256 million pixels of grey, all zero, which compress to a small file. Never decoded by the tests.
{
  const width = 16_000;
  const rows = Buffer.alloc((width + 1) * width);
  savePicture('huge.png', Buffer.concat([pngSignature, ihdr(width, width, 8, 0), pngChunk('IDAT', deflateSync(rows, { level: 9 })), pngChunk('IEND', Buffer.alloc(0))]));
}

// Two small PNGs whose compressed data inflates far past what a 1 by 1 picture needs:
// one in a zTXt chunk, which pdf-lib's decoder would inflate with no limit, and one in IDAT.
{
  const onePixel = deflateSync(Buffer.from([0, 255, 0, 0]));
  const bomb = deflateSync(Buffer.alloc(20 * 1024 * 1024), { level: 9 });
  savePicture('text-bomb.png', Buffer.concat([pngSignature, ihdr(1, 1, 8, 2), pngChunk('zTXt', Buffer.concat([ascii('Comment\0\0'), bomb])), pngChunk('IDAT', onePixel), pngChunk('IEND', Buffer.alloc(0))]));
  savePicture('data-bomb.png', Buffer.concat([pngSignature, ihdr(1, 1, 8, 2), pngChunk('IDAT', bomb), pngChunk('IEND', Buffer.alloc(0))]));
}
// Two pictures for placed items' pictures (add-placement-pictures), in item-pictures/ beside pictures/, so the tests
// that read every picture in pictures/ under the picture option's rules are unchanged (design.md, as built, departure 1).
mkdirSync(join(out, 'item-pictures'), { recursive: true });
const saveItemPicture = (name, bytes) => save(join('item-pictures', name), bytes);
// A crafted PNG for the item pictures' work budget: a header claiming 65,535 by 65,535 pixels
// of 16-bit RGBA, about 34 GB unpacked, over about 10 MB of packed zeros. The packed data is one fully flushed deflate
// segment of 1 MiB of zeros repeated, then a final empty block and the zlib check, so it is a valid stream of about
// 10 GB of zeros: read as a picture option's, its data is inflated until the stream ends, which takes many seconds; read
// as an item's, its work is counted from its header and it is refused before anything is inflated.
{
  const zeros = 1024 * 1024;
  const segmentOfZeros = deflateRawSync(Buffer.alloc(zeros), { level: 9, finishFlush: zlibConstants.Z_FULL_FLUSH });
  const repeats = Math.ceil((10 * 1024 * 1024) / segmentOfZeros.length);
  const unpacked = repeats * zeros;
  // Adler-32 of `unpacked` zeros: a stays 1, b is the count.
  const check = be32(((unpacked % 65521) << 16) | 1);
  const stream = Buffer.concat([Buffer.from([0x78, 0xda]), ...Array.from({ length: repeats }, () => segmentOfZeros), Buffer.from([0x03, 0x00]), check]);
  saveItemPicture('bomb.png', Buffer.concat([pngSignature, ihdr(65_535, 65_535, 16, 6), pngChunk('IDAT', stream), pngChunk('IEND', Buffer.alloc(0))]));
}
// A picture 2,000 by 10 pixels: too narrow for an item's box to take its shape (add-placement-pictures).
saveItemPicture(
  'narrow.png',
  canvasPng(2000, 10, (context, width, height) => {
    context.fillStyle = '#808080';
    context.fillRect(0, 0, width, height);
  }),
);
// A JPG header that claims 16,000 by 16,000 pixels: never decoded for a thumbnail.
savePicture(
  'huge.jpg',
  Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xc0, Buffer.concat([Buffer.from([8]), be16(16_000), be16(16_000), Buffer.from([1, 1, 0x11, 0])])),
    segment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
    Buffer.from([0x12, 0x34, 0x56]),
    Buffer.from([0xff, 0xd9]),
  ]),
);

// 14f. Pictures that cannot be converted. An arithmetic-coded JPG header (SOF9),
// which many PDF readers cannot draw: the start, a frame, a scan and the end.
savePicture(
  'arithmetic.jpg',
  Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xc9, Buffer.concat([Buffer.from([8]), be16(16), be16(16), Buffer.from([1, 1, 0x11, 0])])),
    segment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
    Buffer.from([0x12, 0x34, 0x56]),
    Buffer.from([0xff, 0xd9]),
  ]),
);
// A JPG cut off half way: it has no end.
const cut = withoutProfile(canvasJpeg(200, 150, scene));
savePicture('broken.jpg', cut.subarray(0, Math.floor(cut.length / 2)));
// A PNG whose IDAT chunk says it is longer than the file.
const whole2 = plainPng(80, 60);
const brokenPng = Buffer.from(whole2.subarray(0, whole2.length - 12));
brokenPng.writeUInt32BE(0x00ffffff, 33);
savePicture('broken.png', brokenPng);
// A PNG whose width is 0.
const zero = Buffer.from(plainPng(80, 60));
zero.writeUInt32BE(0, 16);
savePicture('zero-size.png', zero);

// ---------------------------------------------------------------------------
// 15. Files for Compress PDF, each named compress-*.pdf. Pictures go in by
// hand, as image streams with the exact dictionary each case needs. Two
// pictures were made once with Pillow and are committed (see the README):
// grey-scan.jpg, a grey JPG, which @napi-rs/canvas cannot write, and
// scan-g4.tif, a 1-bit scan in CCITT Group 4, whose one strip is used.

/** A page of `size` points that draws each picture over the box given, [x, y, width, height]. */
function drawPictures(doc, size, pictures) {
  const page = doc.addPage(size);
  for (const [ref, [x, y, width, height]] of pictures) {
    const name = page.node.newXObject('Im', ref);
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(width, 0, 0, height, x, y), drawObject(name), popGraphicsState());
  }
  return page;
}
const imageStream = (doc, data, dict) => doc.context.register(doc.context.stream(data, { Type: 'XObject', Subtype: 'Image', ...dict }));
/** The pixels of a canvas as RGB samples, its alpha dropped. */
function rgbOf(canvas) {
  const { data, width, height } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  const rgb = Buffer.alloc(width * height * 3);
  for (let at = 0, to = 0; at < data.length; at += 4, to += 3) rgb.set([data[at], data[at + 1], data[at + 2]], to);
  return rgb;
}
/** Rows of samples each with PNG filter 2 (Up) in front, as a PNG predictor of 15 allows. */
function upFiltered(samples, rowBytes, rows) {
  const out = Buffer.alloc((rowBytes + 1) * rows);
  for (let y = 0; y < rows; y++) {
    out[y * (rowBytes + 1)] = 2;
    for (let x = 0; x < rowBytes; x++) out[y * (rowBytes + 1) + 1 + x] = (samples[y * rowBytes + x] - (y > 0 ? samples[(y - 1) * rowBytes + x] : 0)) & 0xff;
  }
  return out;
}
/** A screenshot-like picture: a light page, a dark bar and lines of "text". */
function drawScreenshot(context, width, height) {
  context.fillStyle = '#f4f2ec';
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#20406a';
  context.fillRect(0, 0, width, Math.round(height * 0.06));
  context.fillStyle = '#1b1b1b';
  const line = Math.max(8, Math.round(height / 60));
  for (let y = Math.round(height * 0.12); y < height * 0.95; y += line * 2) context.fillRect(Math.round(width * 0.08), y, Math.round(width * (0.5 + ((y * 7) % 30) / 100)), Math.round(line * 0.6));
  context.fillStyle = '#c0392b';
  context.fillRect(Math.round(width * 0.7), Math.round(height * 0.2), Math.round(width * 0.2), Math.round(height * 0.2));
}
/** A scan-like page in colour: paper, lines of print and a red stamp. */
function drawColourScan(context, width, height) {
  context.fillStyle = '#efece4';
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#2a2a2a';
  for (let row = 0; row < 40; row++) {
    for (let word = 0; word < 12; word++) context.fillRect(250 + word * 165, 300 + row * 75, 120 - ((row * 7 + word * 13) % 50), 28);
  }
  context.strokeStyle = '#b3261e';
  context.lineWidth = 14;
  context.beginPath();
  context.arc(width * 0.75, height * 0.85, 220, 0, Math.PI * 2);
  context.stroke();
}

const a4Size = [595.28, 841.89];
const fullPage = [0, 0, a4Size[0], a4Size[1]];
const detailsExif = (() => {
  const details = readFileSync(join(pictureSource, 'details.jpg'));
  const exif = jpegSegments(details).find((part) => part.marker === 0xe1 && details.subarray(part.start + 4, part.start + 10).toString('latin1') === 'Exif\0\0');
  return details.subarray(exif.start, exif.end);
})();

// 15a. Three A4 scans at 300 pixels to the inch (2480 by 3508): an RGB JPG carrying details.jpg's
// camera and place markers in its EXIF, a grey JPG, and an RGB picture stored without loss with a PNG predictor.
{
  const doc = await newDoc('Three scans to compress');
  const colour = createCanvas(2480, 3508);
  drawColourScan(colour.getContext('2d'), 2480, 3508);
  const colourJpeg = withSegments(withoutProfile(colour.toBuffer('image/jpeg', 85)), [detailsExif]);
  const greyJpeg = readFileSync(join(pictureSource, 'grey-scan.jpg'));
  const shot = createCanvas(2480, 3508);
  drawScreenshot(shot.getContext('2d'), 2480, 3508);
  const lossless = deflateSync(upFiltered(rgbOf(shot), 2480 * 3, 3508), { level: 9 });
  drawPictures(doc, a4Size, [[imageStream(doc, colourJpeg, { Width: 2480, Height: 3508, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode' }), fullPage]]);
  drawPictures(doc, a4Size, [[imageStream(doc, greyJpeg, { Width: 2480, Height: 3508, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: 'DCTDecode' }), fullPage]]);
  drawPictures(doc, a4Size, [
    [imageStream(doc, lossless, { Width: 2480, Height: 3508, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'FlateDecode', DecodeParms: { Predictor: 15, Colors: 3, Columns: 2480 } }), fullPage],
  ]);
  save('compress-scans.pdf', await doc.save());
}

// 15b. A large screenshot stored without loss and with no predictor, 2560 by 1440, on an A4 page.
{
  const doc = await newDoc('A screenshot to compress');
  const shot = createCanvas(2560, 1440);
  drawScreenshot(shot.getContext('2d'), 2560, 1440);
  const data = deflateSync(rgbOf(shot));
  drawPictures(doc, a4Size, [[imageStream(doc, data, { Width: 2560, Height: 1440, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'FlateDecode' }), [40, 400, 515, 290]]]);
  save('compress-lossless.pdf', await doc.save());
}

// 15c. A JPG that is already small (600 by 400, quality 50), with a page of text in an uncompressed content
// stream, so the file itself still gets smaller and the picture can be looked at in the result.
{
  const doc = await newDoc('A small picture to compress');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const jpeg = withoutProfile(canvasJpeg(600, 400, scene, 50));
  const page = drawPictures(doc, a4Size, [[imageStream(doc, jpeg, { Width: 600, Height: 400, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode' }), [60, 500, 300, 200]]]);
  const fontName = page.node.newFontDictionary('F', font.ref);
  const lines = Array.from({ length: 40 }, (_, line) => `BT ${fontName} 10 Tf 60 ${460 - line * 11} Td (Line ${line + 1} of text kept in a content stream that was never compressed.) Tj ET`);
  const textRef = doc.context.register(doc.context.stream(lines.join('\n')));
  page.node.addContentStream(textRef);
  save('compress-small-jpg.pdf', await doc.save());
}

// 15d. Pictures this tool leaves alone, and one it makes smaller, each on a page of 72 by 72 points
// (1 inch), so 150 pixels is the most any picture needs: a CMYK JPG, a CCITT scan, an image mask, a
// picture with a colour-key mask, a grey picture with a grey ICC profile, a picture whose soft mask has
// /Matte, and an RGB picture with an RGB ICC profile, a soft mask and /Interpolate, the one that is made smaller.
{
  const doc = await newDoc('Kinds of picture to compress');
  const square = [72, 72];
  const box = [0, 0, 72, 72];
  const ramp = (components, seed) => {
    const out = Buffer.alloc(400 * 400 * components);
    for (let y = 0; y < 400; y++) for (let x = 0; x < 400; x++) for (let c = 0; c < components; c++) out[(y * 400 + x) * components + c] = ((x >> 2) * (c + 1) + (y >> 5) * (seed + c) * 9) & 0xff;
    return out;
  };
  const cmykJpeg = readFileSync(join(pictureSource, 'cmyk.jpg'));
  drawPictures(doc, square, [[imageStream(doc, cmykJpeg, { Width: 200, Height: 100, ColorSpace: 'DeviceCMYK', BitsPerComponent: 8, Filter: 'DCTDecode', Decode: [1, 0, 1, 0, 1, 0, 1, 0] }), box]]);
  // The one strip of scan-g4.tif (800 by 600), as the TIFF's StripOffsets (273) and StripByteCounts (279) say.
  const tif = readFileSync(join(pictureSource, 'scan-g4.tif'));
  const ifd = tif.readUInt32LE(4);
  const tag = (id) => {
    for (let index = 0; index < tif.readUInt16LE(ifd); index++) {
      const at = ifd + 2 + index * 12;
      if (tif.readUInt16LE(at) === id) return tif.readUInt16LE(at + 2) === 3 ? tif.readUInt16LE(at + 8) : tif.readUInt32LE(at + 8);
    }
    throw new Error(`TIFF tag ${id} was not found.`);
  };
  const ccitt = tif.subarray(tag(273), tag(273) + tag(279));
  drawPictures(doc, square, [[imageStream(doc, ccitt, { Width: 800, Height: 600, ColorSpace: 'DeviceGray', BitsPerComponent: 1, Filter: 'CCITTFaxDecode', DecodeParms: { K: -1, Columns: 800, Rows: 600 } }), box]]);
  const maskBits = Buffer.alloc(50 * 400);
  for (let y = 0; y < 400; y++) for (let x = 0; x < 50; x++) maskBits[y * 50 + x] = (x + y) % 3 === 0 ? 0xff : 0x0f;
  drawPictures(doc, square, [[imageStream(doc, deflateSync(maskBits), { Width: 400, Height: 400, ImageMask: true, BitsPerComponent: 1, Filter: 'FlateDecode' }), box]]);
  drawPictures(doc, square, [[imageStream(doc, deflateSync(ramp(3, 1)), { Width: 400, Height: 400, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'FlateDecode', Mask: [250, 255, 250, 255, 250, 255] }), box]]);
  const greyProfile = doc.context.register(doc.context.flateStream(grey, { N: 1 }));
  drawPictures(doc, square, [[imageStream(doc, deflateSync(ramp(1, 2)), { Width: 400, Height: 400, ColorSpace: ['ICCBased', greyProfile], BitsPerComponent: 8, Filter: 'FlateDecode' }), box]]);
  const matte = imageStream(doc, deflateSync(ramp(1, 3)), { Width: 400, Height: 400, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: 'FlateDecode', Matte: [0, 0, 0] });
  drawPictures(doc, square, [[imageStream(doc, deflateSync(ramp(3, 4)), { Width: 400, Height: 400, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'FlateDecode', SMask: matte }), box]]);
  const rgbProfile = doc.context.register(doc.context.flateStream(p3, { N: 3, Alternate: 'DeviceRGB' }));
  const softMask = imageStream(doc, deflateSync(ramp(1, 5)), { Width: 400, Height: 400, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: 'FlateDecode' });
  const photo = createCanvas(400, 400);
  scene(photo.getContext('2d'), 400, 400);
  drawPictures(doc, square, [[imageStream(doc, deflateSync(rgbOf(photo)), { Width: 400, Height: 400, ColorSpace: ['ICCBased', rgbProfile], BitsPerComponent: 8, Filter: 'FlateDecode', SMask: softMask, Interpolate: true }), box]]);
  save('compress-kinds.pdf', await doc.save());
}

// 15e. Text only, with content streams that were never compressed.
{
  const doc = await newDoc('Plain text to compress');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let number = 1; number <= 3; number++) {
    const page = doc.addPage(a4Size);
    const fontName = page.node.newFontDictionary('F', font.ref);
    const lines = Array.from({ length: 60 }, (_, line) => `BT ${fontName} 10 Tf 50 ${800 - line * 12} Td (Page ${number}, line ${line + 1}: plain text in a stream that was never compressed.) Tj ET`);
    page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream(lines.join('\n'))));
  }
  save('compress-text.pdf', await doc.save({ useObjectStreams: false }));
}

// 15f. Text already packed: text.pdf written by qpdf with the options Compress PDF writes with,
// so it cannot be made 1% smaller.
save('compress-packed.pdf', qpdfRun(textBytes, ['--deterministic-id', '--object-streams=generate', '--compress-streams=y', '--recompress-flate', '--compression-level=9', '--remove-unreferenced-resources=yes']));

// 15g. Hostile files. A text page with an attached file whose compressed data inflates to 1 GB.
{
  const doc = await newDoc('An attachment that inflates to 1 GB');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage(a4Size).drawText('A page with a large attachment', { x: 60, y: 760, size: 16, font });
  await doc.attach(Buffer.from('placeholder'), 'zeros.bin', { mimeType: 'application/octet-stream', creationDate: fixedDate, modificationDate: fixedDate });
  // Deflated a piece at a time, so the 1 GB of zeros is never held whole.
  const { createDeflate } = await import('node:zlib');
  const bomb = await new Promise((resolve, reject) => {
    const parts = [];
    const deflater = createDeflate({ level: 9 });
    deflater.on('data', (part) => parts.push(part));
    deflater.on('end', () => resolve(Buffer.concat(parts)));
    deflater.on('error', reject);
    const piece = Buffer.alloc(64 * 1024 * 1024);
    let left = 16;
    const write = () => {
      while (left > 0) {
        left--;
        if (!deflater.write(piece)) return deflater.once('drain', write);
      }
      deflater.end();
    };
    write();
  });
  await doc.flush();
  const names = doc.catalog.lookup(PDFName.of('Names')).lookup(PDFName.of('EmbeddedFiles')).lookup(PDFName.of('Names'));
  const spec = names.lookup(1);
  const fileRef = spec.lookup(PDFName.of('EF')).get(PDFName.of('F'));
  doc.context.assign(fileRef, doc.context.stream(bomb, { Type: 'EmbeddedFile', Filter: 'FlateDecode', Params: { Size: 1024 * 1024 * 1024 } }));
  save('compress-bomb-attachment.pdf', await doc.save({ useObjectStreams: false }));
}

// A picture whose stored-without-loss data inflates to 100 MB, far past the 400 by 400 RGB its dictionary says.
{
  const doc = await newDoc('A picture that inflates past its size');
  const bomb = deflateSync(Buffer.alloc(100 * 1024 * 1024), { level: 9 });
  drawPictures(doc, [72, 72], [[imageStream(doc, bomb, { Width: 400, Height: 400, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'FlateDecode' }), [0, 0, 72, 72]]]);
  save('compress-flate-bomb.pdf', await doc.save());
}

// JPGs whose own header disagrees with their dictionary, on a page of 36 by 36 points: a dictionary of
// 100 by 100 RGB over a whole JPG of 400 by 300, and a dictionary of 200 by 100 RGB over cmyk.jpg (four
// colours). Both JPGs are whole, so the file passes qpdf --check. A JPG header of 20,000 by 20,000 under a
// small dictionary, which qpdf --check itself refuses, is made in the unit test.
{
  const doc = await newDoc('Pictures whose headers disagree');
  const bigHeader = withoutProfile(canvasJpeg(400, 300, scene));
  const cmykJpeg = readFileSync(join(pictureSource, 'cmyk.jpg'));
  drawPictures(doc, [36, 36], [[imageStream(doc, bigHeader, { Width: 100, Height: 100, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode' }), [0, 0, 36, 36]]]);
  drawPictures(doc, [36, 36], [[imageStream(doc, cmykJpeg, { Width: 200, Height: 100, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode' }), [0, 0, 36, 36]]]);
  save('compress-jpeg-mismatch.pdf', await doc.save());
}

// A small file of 5,000 objects, each a string of 14,000 characters, whose JSON of dictionaries is about
// 70 MB, past the 64 MB Compress PDF parses; with a picture it would make smaller if it read the JSON.
{
  const doc = await newDoc('A file whose JSON is too large');
  const filler = 'x'.repeat(14_000);
  const refs = Array.from({ length: 5_000 }, () => doc.context.register(PDFString.of(filler)));
  doc.catalog.set(PDFName.of('PieceInfo'), doc.context.obj({ Filler: doc.context.obj({ Private: doc.context.obj(refs) }) }));
  const ramp = Buffer.alloc(400 * 400 * 3);
  for (let at = 0; at < ramp.length; at++) ramp[at] = (at * 7) & 0xff;
  drawPictures(doc, [72, 72], [[imageStream(doc, deflateSync(ramp), { Width: 400, Height: 400, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'FlateDecode' }), [0, 0, 72, 72]]]);
  // Packed by qpdf, a hundred objects to a compressed object stream, so the file stays small.
  save('compress-json-bomb.pdf', qpdfRun(await doc.save({ useObjectStreams: false }), ['--deterministic-id', '--object-streams=generate', '--compression-level=9']));
}

// 15h. A large JPG in a file that needs a password (open-sesame), so the whole engine runs on an encrypted file:
// a 1200 by 1200 photo on a page of 288 by 288 points (4 inches), where 600 pixels is the most it needs.
{
  const doc = await newDoc('A protected picture to compress');
  const photo = withoutProfile(canvasJpeg(1200, 1200, scene, 85));
  drawPictures(doc, [288, 288], [[imageStream(doc, photo, { Width: 1200, Height: 1200, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode' }), [0, 0, 288, 288]]]);
  save('compress-password.pdf', qpdfRun(await doc.save(), ['--encrypt', 'open-sesame', 'owner-secret', '256', '--print=low']));
}

// ---------------------------------------------------------------------------
// 16. Chinese text in a font that is not embedded, reached through a named character map, as older
// Asian-language PDFs are: Acrobat's STSong-Light through UniGB-UCS2-H. The owner's fixed PDF.js helper data
// (11 Nov 2026) holds no character maps, so PDF.js draws none of this text; the test set records that gap.
// The words are the first two Chinese lines of tests/fixtures/multilingual-text.json, as UCS-2 codes.
{
  const doc = await newDoc('Chinese text in a font that is not embedded');
  const context = doc.context;
  const descriptor = context.register(
    context.obj({ Type: 'FontDescriptor', FontName: 'STSong-Light', Flags: 6, FontBBox: [-25, -254, 1000, 880], ItalicAngle: 0, Ascent: 880, Descent: -120, CapHeight: 880, StemV: 93 }),
  );
  const cidFont = context.register(
    context.obj({ Type: 'Font', Subtype: 'CIDFontType0', BaseFont: 'STSong-Light', CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('GB1'), Supplement: 4 }, FontDescriptor: descriptor, DW: 1000 }),
  );
  const songFont = context.register(context.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'STSong-Light-UniGB-UCS2-H', Encoding: 'UniGB-UCS2-H', DescendantFonts: [cidFont] }));
  const words = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'multilingual-text.json'), 'utf8')).pages.find((page) => page.lang === 'zh-Hans');
  const ucs2 = (line) => [...line].map((character) => character.charCodeAt(0).toString(16).padStart(4, '0')).join('');
  const page = doc.addPage([595, 842]);
  page.node.setFontDictionary(PDFName.of('F1'), songFont);
  const shown = [words.heading, words.lines[0]].map((line, index) => `BT /F1 ${index === 0 ? 24 : 16} Tf 60 ${760 - index * 40} Td <${ucs2(line)}> Tj ET`).join('\n');
  page.node.set(PDFName.of('Contents'), context.register(context.stream(shown)));
  save('chinese-unembedded.pdf', await doc.save({ useObjectStreams: false }));
}

// ---------------------------------------------------------------------------
// 17. A file drawn only in grey, for Grayscale PDF's "nothing turned grey" (add-grayscale-pdf, design decision 6),
// holding what that tool must leave as it is although it names RGB: a page transparency group and a form's group
// with /CS /DeviceRGB, a soft mask with /BC [1 0 0] in an RGB group, a /DefaultRGB key (an ICC RGB profile,
// pictures/p3.icc) that no operator selects, an /OutputIntents entry with that profile, and a page whose stored
// thumbnail (/Thumb) is an RGB picture. Everything drawn uses g, G and a DeviceGray picture.
{
  const doc = await newDoc('A file drawn only in grey');
  const context = doc.context;
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const profile = context.register(context.flateStream(readFileSync(join(pictureSource, 'p3.icc')), { N: 3 }));
  const iccRgb = context.obj([PDFName.of('ICCBased'), profile]);
  // An 8 by 8 grey ramp, and an RGB thumbnail of 4 by 4 red pixels.
  const greyRamp = Buffer.alloc(64);
  for (let at = 0; at < 64; at++) greyRamp[at] = (at * 4) & 0xff;
  const greyPicture = imageStream(doc, deflateSync(greyRamp), { Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: 'FlateDecode' });
  const thumb = context.register(context.flateStream(Buffer.from(Array.from({ length: 16 }, () => [255, 0, 0]).flat()), { Width: 4, Height: 4, ColorSpace: 'DeviceRGB', BitsPerComponent: 8 }));
  // A form with an RGB transparency group, drawn in grey.
  const form = context.register(
    context.stream('0.4 g 0 0 50 50 re f 0.1 G 2 w 0 0 m 50 50 l S', {
      Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 50, 50],
      Group: { S: 'Transparency', CS: 'DeviceRGB' },
    }),
  );
  // A luminosity soft mask whose group is RGB, with a red backdrop colour.
  const maskGroup = context.register(
    context.stream('0.8 g 0 0 200 200 re f', {
      Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 200],
      Group: { S: 'Transparency', CS: 'DeviceRGB' },
    }),
  );
  const masked = context.obj({ Type: 'ExtGState', SMask: { Type: 'Mask', S: 'Luminosity', G: maskGroup, BC: [1, 0, 0] } });
  const pages = [];
  for (const words of ['Grey text and a grey picture.', 'A second page, also in grey.']) {
    const page = doc.addPage([300, 300]);
    page.node.setFontDictionary(PDFName.of('F1'), font.ref);
    page.node.newXObject('Im', greyPicture);
    page.node.newXObject('Fm', form);
    page.node.newExtGState('GS1', masked);
    page.node.set(PDFName.of('Resources'), page.node.Resources());
    page.node.Resources().set(PDFName.of('ColorSpace'), context.obj({ DefaultRGB: iccRgb }));
    page.node.set(PDFName.of('Group'), context.obj({ S: 'Transparency', CS: 'DeviceRGB' }));
    const drawn = [
      'BT 0.2 g /F1 14 Tf 30 250 Td', `(${words}) Tj`, 'ET',
      '0.5 G 1 w 30 230 m 270 230 l S',
      'q 80 0 0 80 30 120 cm /Im Do Q',
      'q 150 100 cm /Fm Do Q',
      'q /GS1 gs 0.6 g 150 30 100 60 re f Q',
    ].join('\n');
    page.node.set(PDFName.of('Contents'), context.register(context.stream(drawn)));
    pages.push(page);
  }
  pages[1].node.set(PDFName.of('Thumb'), thumb);
  doc.catalog.set(
    PDFName.of('OutputIntents'),
    context.obj([context.obj({ Type: 'OutputIntent', S: 'GTS_PDFA1', OutputConditionIdentifier: PDFString.of('Display P3'), DestOutputProfile: profile })]),
  );
  save('grey-only.pdf', await doc.save({ useObjectStreams: false }));
}

// ---------------------------------------------------------------------------
// 19. Files for Flatten PDF (add-flatten-pdf, design decision 14). Every string the flattened file must not keep
// starts SECRET-; the ones it must keep (drawn text, text under a drawn mark, comments with no drawing) are named in
// tests/fixtures/README.md.
{
  const doc = await newDoc('A file to flatten');
  const context = doc.context;
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const helv = context.register(context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }));
  /** A drawing of a filled box, w by h, in an RGB colour. */
  const look = (r, g, b, w = 100, h = 20) => context.register(context.stream(`${r} ${g} ${b} rg 0 0 ${w} ${h} re f`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, w, h], Resources: {} }));
  const drawn = (r, g, b, w, h) => context.obj({ N: look(r, g, b, w, h) });
  const page = doc.addPage([595, 842]);
  page.drawText('A page with every kind of comment and a form', { x: 50, y: 800, size: 12, font });
  page.drawText('SECRET-UNDER the black box', { x: 300, y: 405, size: 10, font });
  page.drawText('SECRET-UNDER the redaction mark', { x: 300, y: 355, size: 10, font });
  const annots = [];
  const add = (dict) => {
    const ref = context.register(context.obj({ Type: 'Annot', P: page.ref, ...dict }));
    annots.push(ref);
    return ref;
  };
  add({ Subtype: 'Highlight', Rect: [50, 700, 150, 720], F: 4, C: [1, 1, 0], QuadPoints: [50, 720, 150, 720, 50, 700, 150, 700], AP: drawn(1, 1, 0), Contents: PDFString.of('SECRET-HIGHLIGHT-COMMENT'), T: PDFString.of('SECRET-AUTHOR') });
  add({ Subtype: 'Square', Rect: [50, 650, 150, 670], F: 4, AP: drawn(0, 0, 1) });
  add({ Subtype: 'Stamp', Rect: [50, 600, 150, 620], F: 4, Name: 'Approved', AP: drawn(1, 0, 0) });
  add({ Subtype: 'Square', Rect: [200, 650, 300, 670], F: 2 | 4, AP: drawn(0, 1, 0), Contents: PDFString.of('SECRET-HIDDEN-SQUARE') });
  add({ Subtype: 'Square', Rect: [200, 600, 300, 620], F: 1 | 4, AP: drawn(0.5, 0.5, 0), Contents: PDFString.of('SECRET-INVISIBLE-SQUARE') });
  add({ Subtype: 'Square', Rect: [200, 550, 300, 570], F: 4 | 32, AP: drawn(1, 0, 1), Contents: PDFString.of('SECRET-PRINT-ONLY') });
  add({ Subtype: 'Square', Rect: [200, 500, 300, 520], F: 0, AP: drawn(0, 1, 1), Contents: PDFString.of('SECRET-SCREEN-ONLY') });
  // A drawn note with its popup, and a reply to it with no drawing, which is kept with its words.
  const note = context.nextRef();
  const notePopup = context.register(context.obj({ Type: 'Annot', Subtype: 'Popup', Rect: [160, 450, 300, 520], F: 4, Parent: note, Open: false }));
  context.assign(note, context.obj({ Type: 'Annot', Subtype: 'Text', P: page.ref, Rect: [50, 550, 70, 570], F: 4 | 24, AP: drawn(1, 0.8, 0, 20, 20), Contents: PDFString.of('SECRET-DRAWN-NOTE'), T: PDFString.of('SECRET-AUTHOR'), Popup: notePopup }));
  annots.push(note, notePopup);
  add({ Subtype: 'Text', Rect: [80, 550, 100, 570], F: 4, IRT: note, RT: 'R', Contents: PDFString.of('Kept reply words'), T: PDFString.of('Kept reply author') });
  add({ Subtype: 'Text', Rect: [110, 550, 130, 570], F: 4, Contents: PDFString.of('Kept note words') });
  add({ Subtype: 'FreeText', Rect: [50, 500, 150, 520], F: 4, DA: PDFString.of('/Helv 10 Tf 0 g'), Contents: PDFString.of('Kept free text with no drawing') });
  add({ Subtype: 'Link', Rect: [50, 450, 150, 470], F: 4, Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://example.org/plain') } });
  add({ Subtype: 'Link', Rect: [200, 450, 300, 470], F: 4, Border: [0, 0, 0], AP: drawn(0.9, 0.9, 0.9), A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://example.org/drawn') } });
  // An attached file, with a popup that belongs to it: both kept.
  const attachment = context.nextRef();
  const attachmentPopup = context.register(context.obj({ Type: 'Annot', Subtype: 'Popup', Rect: [160, 380, 300, 440], F: 4, Parent: attachment }));
  const attached = context.register(context.stream('SECRET-ATTACHED file body, kept', { Type: 'EmbeddedFile' }));
  context.assign(attachment, context.obj({ Type: 'Annot', Subtype: 'FileAttachment', P: page.ref, Rect: [50, 400, 70, 420], F: 4, AP: drawn(0, 0, 0.5, 20, 20), FS: { Type: 'Filespec', F: PDFString.of('kept.txt'), UF: PDFString.of('kept.txt'), EF: { F: attached } }, Contents: PDFString.of('Kept attachment'), Popup: attachmentPopup }));
  annots.push(attachment, attachmentPopup);
  // A drawn square in a layer that is off.
  const layer = context.register(context.obj({ Type: 'OCG', Name: PDFString.of('Off layer') }));
  doc.catalog.set(PDFName.of('OCProperties'), context.obj({ OCGs: [layer], D: { OFF: [layer], Order: [layer] } }));
  add({ Subtype: 'Square', Rect: [50, 250, 150, 270], F: 4, AP: drawn(1, 0, 0), OC: layer });
  // A drawn black box over text, and a redaction mark not yet applied over other text.
  add({ Subtype: 'Square', Rect: [295, 400, 450, 420], F: 4, AP: drawn(0, 0, 0, 155, 20) });
  add({ Subtype: 'Redact', Rect: [295, 350, 470, 370], F: 4, QuadPoints: [295, 370, 470, 370, 295, 350, 470, 350], Contents: PDFString.of('Kept redaction mark') });

  // The form: a text field, a field whose value runs past its box, a ticked check box, a signed signature and an empty one.
  const form = doc.getForm();
  const named = form.createTextField('SECRET-FIELD-NAME');
  named.setText('Drawn value');
  named.addToPage(page, { x: 50, y: 750, width: 200, height: 24 });
  const long = form.createTextField('SECRET-LONG-NAME');
  long.setText('Start of a long value, then SECRET-LONG-TAIL that the box hides');
  long.addToPage(page, { x: 300, y: 750, width: 120, height: 24 });
  const box = form.createCheckBox('SECRET-CHECK-NAME');
  box.addToPage(page, { x: 450, y: 750, width: 18, height: 18 });
  box.check();
  const fieldRef = context.getObjectRef(named.acroField.dict);
  // Links that point at a field: a hide action and a submit action.
  add({ Subtype: 'Link', Rect: [50, 300, 150, 320], F: 4, Border: [0, 0, 0], A: { Type: 'Action', S: 'Hide', T: PDFString.of('SECRET-FIELD-NAME'), H: true } });
  add({ Subtype: 'Link', Rect: [200, 300, 300, 320], F: 4, Border: [0, 0, 0], A: { Type: 'Action', S: 'SubmitForm', F: { FS: 'URL', F: PDFString.of('https://example.org/submit') }, Fields: [fieldRef] } });
  const signature = context.register(
    context.obj({
      Type: 'Sig',
      Filter: 'Adobe.PPKLite',
      SubFilter: 'adbe.pkcs7.detached',
      Name: PDFString.of('SECRET-SIGNER'),
      Reason: PDFString.of('SECRET-REASON'),
      M: PDFString.of('D:20260101000000Z'),
      ByteRange: [0, 0, 0, 0],
      Contents: PDFString.of('SECRET-CERTIFICATE-BYTES'),
      Reference: [{ Type: 'SigRef', TransformMethod: 'DocMDP', TransformParams: { Type: 'TransformParams', P: 2, V: '1.2' } }],
    }),
  );
  const signed = add({ Subtype: 'Widget', FT: 'Sig', T: PDFString.of('SECRET-SIGNATURE-NAME'), V: signature, Rect: [50, 150, 250, 200], F: 4, AP: { N: context.register(context.stream('0 0 0 RG 2 w 10 10 m 190 40 l S', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 50] })) } });
  const empty = add({ Subtype: 'Widget', FT: 'Sig', T: PDFString.of('SECRET-EMPTY-SIGNATURE'), Rect: [300, 150, 500, 200], F: 4 });
  page.node.set(PDFName.of('Annots'), context.obj([...page.node.lookup(PDFName.of('Annots')).asArray(), ...annots]));
  form.acroForm.dict.lookup(PDFName.of('Fields')).push(signed);
  form.acroForm.dict.lookup(PDFName.of('Fields')).push(empty);
  form.acroForm.dict.set(PDFName.of('SigFlags'), PDFNumber.of(3));
  doc.catalog.set(PDFName.of('Perms'), context.obj({ DocMDP: signature }));
  doc.catalog.set(PDFName.of('DSS'), context.obj({ Certs: [context.register(context.stream('SECRET-DSS-CERTIFICATE'))] }));
  form.acroForm.dict.set(PDFName.of('DR'), context.obj({ Font: { Helv: helv } }));

  // Tags: the field, the drawn note (with words that describe it) and the drawn link.
  const root = context.nextRef();
  const tag = (S, kid, extra = {}) => context.register(context.obj({ Type: 'StructElem', S, P: root, Pg: page.ref, K: context.obj({ Type: 'OBJR', Obj: kid, Pg: page.ref }), ...extra }));
  const widgetRef = context.getObjectRef(named.acroField.getWidgets()[0].dict);
  const kids = [
    tag('Form', widgetRef),
    tag('Annot', note, { Alt: PDFString.of('SECRET-ALT-NOTE'), ActualText: PDFString.of('SECRET-ACTUAL-NOTE'), E: PDFString.of('SECRET-E-NOTE') }),
    tag('Link', annots[annots.indexOf(attachment) - 1]),
  ];
  context.assign(root, context.obj({ Type: 'StructTreeRoot', K: kids }));
  doc.catalog.set(PDFName.of('StructTreeRoot'), root);
  doc.catalog.set(PDFName.of('MarkInfo'), context.obj({ Marked: true }));

  // Page 2, turned a quarter: a highlight and a note's icon that does not turn with the page.
  const second = doc.addPage([595, 842]);
  second.setRotation(degrees(90));
  second.drawText('Page two, turned', { x: 50, y: 800, size: 12, font });
  second.node.set(
    PDFName.of('Annots'),
    context.obj([
      context.register(context.obj({ Type: 'Annot', Subtype: 'Highlight', P: second.ref, Rect: [50, 700, 150, 720], F: 4, QuadPoints: [50, 720, 150, 720, 50, 700, 150, 700], AP: drawn(1, 1, 0) })),
      context.register(context.obj({ Type: 'Annot', Subtype: 'Text', P: second.ref, Rect: [200, 700, 220, 720], F: 4 | 16, AP: drawn(0, 0.6, 0, 20, 20), Contents: PDFString.of('SECRET-TURNED-NOTE') })),
    ]),
  );
  save('flatten-kinds.pdf', await doc.save({ useObjectStreams: false }));
}
{
  // A form that asks readers to draw its fields, with values in Hindi, Telugu, Arabic and Chinese: qpdf would draw them as '?'.
  const doc = await newDoc('A form this tool cannot flatten');
  const context = doc.context;
  const page = doc.addPage([595, 842]);
  const form = doc.getForm();
  const helv = context.register(context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }));
  const values = [
    ['SECRET-नाम', 'SECRET-नमस्ते दुनिया'],
    ['SECRET-పేరు', 'SECRET-నమస్కారం'],
    ['SECRET-اسم', 'SECRET-مرحبا بالعالم'],
    ['SECRET-名字', 'SECRET-你好世界'],
  ];
  let y = 750;
  for (const [name, value] of values) {
    const field = form.createTextField(name.replace(/[^\x20-\x7e]/g, 'x') + y);
    field.addToPage(page, { x: 50, y, width: 400, height: 24 });
    field.acroField.dict.set(PDFName.of('T'), PDFHexString.fromText(name));
    field.acroField.dict.set(PDFName.of('V'), PDFHexString.fromText(value));
    field.acroField.dict.set(PDFName.of('DA'), PDFString.of('/Helv 12 Tf 0 g'));
    for (const widget of field.acroField.getWidgets()) {
      widget.dict.delete(PDFName.of('AP'));
      widget.dict.delete(PDFName.of('DA'));
    }
    y -= 60;
  }
  form.acroForm.dict.set(PDFName.of('DR'), context.obj({ Font: { Helv: helv } }));
  form.acroForm.dict.set(PDFName.of('DA'), PDFString.of('/Helv 0 Tf 0 g'));
  form.acroForm.dict.set(PDFName.of('NeedAppearances'), context.obj(true));
  save('flatten-cannot-draw.pdf', await doc.save({ updateFieldAppearances: false, useObjectStreams: false }));
}

// ---------------------------------------------------------------------------
// 20. Pictures for Extract images (add-extract-images, task 3.2), each kind the tool copies out or leaves out, and the
// filters a picture may come in with before the plain copy. Fax and CMYK pictures sit alone on a page the size of
// the picture in points, so PDF.js draws them at one pixel a sample for the pixel comparison.
{
  const doc = await newDoc('Kinds of picture to extract');
  const context = doc.context;
  const square = [72, 72];
  const box = [0, 0, 72, 72];
  /** Samples packed at `bits` per sample, each row starting on a byte. */
  const packRows = (width, height, bits, sample) => {
    const rowBytes = Math.ceil((width * bits) / 8);
    const out = Buffer.alloc(rowBytes * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const value = sample(x, y);
        if (bits === 16) out.writeUInt16BE(value, y * rowBytes + 2 * x);
        else if (bits === 8) out[y * rowBytes + x] = value;
        else out[y * rowBytes + ((x * bits) >> 3)] |= value << (8 - bits - ((x * bits) & 7));
      }
    }
    return out;
  };
  const sizeOfJpeg = (jpeg) => {
    const frame = jpegSegments(jpeg).find((part) => [0xc0, 0xc1, 0xc2].includes(part.marker));
    return { Width: jpeg.readUInt16BE(frame.start + 7), Height: jpeg.readUInt16BE(frame.start + 5) };
  };
  // a. details.jpg whole: every kind of detail a JPG keeps, a second photo after its end and trailing bytes.
  const details = readFileSync(join(pictureSource, 'details.jpg'));
  drawPictures(doc, square, [[imageStream(doc, details, { ...sizeOfJpeg(details), ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode' }), box]]);
  // b. A JPG carrying a colour profile in two APP2 chunks.
  const p3Jpeg = readFileSync(join(pictureSource, 'p3.jpg'));
  drawPictures(doc, square, [[imageStream(doc, p3Jpeg, { ...sizeOfJpeg(p3Jpeg), ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode' }), box]]);
  // c. A 4-bit palette of 5 RGB colours in a lookup stream, fewer than 16.
  const lookup = context.register(context.flateStream(Buffer.from([255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 0, 40, 40, 40])));
  drawPictures(doc, square, [[imageStream(doc, deflateSync(packRows(16, 8, 4, (x, y) => (x + y) % 5)), { Width: 16, Height: 8, ColorSpace: ['Indexed', 'DeviceRGB', 4, lookup], BitsPerComponent: 4, Filter: 'FlateDecode' }), box]]);
  // A 1-bit palette of two RGB colours in a binary string, and a 2-bit grey palette of three greys in a string of
  // plain letters ('0', '@', 'p'), the two ways qpdf's JSON may write a lookup string.
  drawPictures(doc, square, [[imageStream(doc, deflateSync(packRows(16, 8, 1, (x, y) => (x ^ y) & 1)), { Width: 16, Height: 8, ColorSpace: ['Indexed', 'DeviceRGB', 1, PDFHexString.of('ff8000002080')], BitsPerComponent: 1, Filter: 'FlateDecode' }), box]]);
  drawPictures(doc, square, [[imageStream(doc, deflateSync(packRows(16, 8, 2, (x) => x % 3)), { Width: 16, Height: 8, ColorSpace: ['Indexed', 'DeviceGray', 2, PDFString.of('0@p')], BitsPerComponent: 2, Filter: 'FlateDecode' }), box]]);
  // d. Grey at 1, 2, 4 and 16 bits, and RGB at 16 bits.
  for (const bits of [1, 2, 4, 16]) {
    const most = 2 ** bits - 1;
    drawPictures(doc, square, [[imageStream(doc, deflateSync(packRows(16, 8, bits, (x, y) => Math.round((((x + 2 * y) % 16) / 15) * most))), { Width: 16, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: bits, Filter: 'FlateDecode' }), box]]);
  }
  const rgb16 = Buffer.alloc(8 * 4 * 6);
  for (let at = 0; at < 8 * 4 * 3; at++) rgb16.writeUInt16BE((at * 2731 + 257) & 0xffff, 2 * at);
  drawPictures(doc, square, [[imageStream(doc, deflateSync(rgb16), { Width: 8, Height: 4, ColorSpace: 'DeviceRGB', BitsPerComponent: 16, Filter: 'FlateDecode' }), box]]);
  // e. Grey at 8 bits, shown inverted by its /Decode.
  drawPictures(doc, square, [[imageStream(doc, deflateSync(packRows(16, 8, 8, (x, y) => (x * 16 + y * 4) & 0xff)), { Width: 16, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: 'FlateDecode', Decode: [1, 0] }), box]]);
  // f. Fax pictures: scan-g4.tif's one strip with /BlackIs1 true; the same strip whose end-of-block comes 40 rows
  // before /Height; and a one-dimensional Group 3 picture (/K 0) written here, 32 by 8, with end-of-line codes.
  const tif = readFileSync(join(pictureSource, 'scan-g4.tif'));
  const ifd = tif.readUInt32LE(4);
  const tag = (id) => {
    for (let index = 0; index < tif.readUInt16LE(ifd); index++) {
      const at = ifd + 2 + index * 12;
      if (tif.readUInt16LE(at) === id) return tif.readUInt16LE(at + 2) === 3 ? tif.readUInt16LE(at + 8) : tif.readUInt32LE(at + 8);
    }
    throw new Error(`TIFF tag ${id} was not found.`);
  };
  const g4 = tif.subarray(tag(273), tag(273) + tag(279));
  drawPictures(doc, [800, 600], [[imageStream(doc, g4, { Width: 800, Height: 600, ColorSpace: 'DeviceGray', BitsPerComponent: 1, Filter: 'CCITTFaxDecode', DecodeParms: { K: -1, Columns: 800, BlackIs1: true } }), [0, 0, 800, 600]]]);
  drawPictures(doc, [800, 640], [[imageStream(doc, g4, { Width: 800, Height: 640, ColorSpace: 'DeviceGray', BitsPerComponent: 1, Filter: 'CCITTFaxDecode', DecodeParms: { K: -1, Columns: 800 } }), [0, 0, 800, 640]]]);
  // Terminating codes of ITU-T T.4 for runs of 0 to 32.
  const white = ['00110101', '000111', '0111', '1000', '1011', '1100', '1110', '1111', '10011', '10100', '00111', '01000', '001000', '000011', '110100', '110101', '101010', '101011', '0100111', '0001100', '0001000', '0010111', '0000011', '0000100', '0101000', '0101011', '0010011', '0100100', '0011000', '00000010', '00000011', '00011010', '00011011'];
  const black = ['0000110111', '010', '11', '10', '011', '0011', '0010', '00011', '000101', '000100', '0000100', '0000101', '0000111', '00000100', '00000111', '000011000', '0000010111', '0000011000', '0000001000', '00001100111', '00001101000', '00001101100', '00000110111', '00000101000', '00000010111', '00000011000', '000011001010', '000011001011', '000011001100', '000011001101', '000001101000', '000001101001', '000001101010'];
  const eol = '000000000001';
  let faxBits = '';
  for (let y = 0; y < 8; y++) faxBits += eol + white[2 * y] + black[8] + white[24 - 2 * y];
  faxBits += eol.repeat(6);
  const g3 = Buffer.alloc(Math.ceil(faxBits.length / 8));
  for (let at = 0; at < faxBits.length; at++) if (faxBits[at] === '1') g3[at >> 3] |= 0x80 >> (at & 7);
  drawPictures(doc, [32, 8], [[imageStream(doc, g3, { Width: 32, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 1, Filter: 'CCITTFaxDecode', DecodeParms: { K: 0, Columns: 32, EndOfLine: true } }), [0, 0, 32, 8]]]);
  // g. The CMYK JPG of compress-kinds.pdf at one pixel a sample, for the comparison with PDF.js.
  drawPictures(doc, [200, 100], [[imageStream(doc, readFileSync(join(pictureSource, 'cmyk.jpg')), { Width: 200, Height: 100, ColorSpace: 'DeviceCMYK', BitsPerComponent: 8, Filter: 'DCTDecode', Decode: [1, 0, 1, 0, 1, 0, 1, 0] }), [0, 0, 200, 100]]]);
  // h. A picture shown only in part: its page's crop box shows one corner, and a white box covers half of that.
  const photo = createCanvas(64, 64);
  scene(photo.getContext('2d'), 64, 64);
  const partly = drawPictures(doc, [200, 200], [[imageStream(doc, deflateSync(rgbOf(photo)), { Width: 64, Height: 64, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'FlateDecode' }), [0, 0, 200, 200]]]);
  partly.node.set(PDFName.of('CropBox'), context.obj([0, 0, 50, 50]));
  partly.node.addContentStream(context.register(context.flateStream('q 1 g 0 0 25 50 re f Q')));
  // i. A picture under a redaction mark that has not been applied.
  const redacted = createCanvas(48, 48);
  scene(redacted.getContext('2d'), 48, 48);
  const marked = drawPictures(doc, [100, 100], [[imageStream(doc, deflateSync(rgbOf(redacted)), { Width: 48, Height: 48, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'FlateDecode' }), [0, 0, 100, 100]]]);
  marked.node.set(PDFName.of('Annots'), context.obj([context.register(context.obj({ Type: 'Annot', Subtype: 'Redact', Rect: [0, 0, 100, 100], OverlayText: PDFString.of('Redacted') }))]));
  // j. A picture whose soft mask hides its top-left corner, where SECRET-MASKED is drawn into its pixels.
  const masked = createCanvas(96, 64);
  const drawn = masked.getContext('2d');
  drawn.fillStyle = '#ffffff';
  drawn.fillRect(0, 0, 96, 64);
  drawn.fillStyle = '#000000';
  drawn.font = '10px sans-serif';
  drawn.fillText('SECRET-MASKED', 2, 12);
  drawn.fillStyle = '#2060a0';
  drawn.fillRect(0, 24, 96, 40);
  const hiding = Buffer.alloc(96 * 64, 255);
  for (let y = 0; y < 20; y++) hiding.fill(0, y * 96, y * 96 + 96);
  const maskRef = imageStream(doc, deflateSync(hiding), { Width: 96, Height: 64, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: 'FlateDecode' });
  drawPictures(doc, square, [[imageStream(doc, deflateSync(rgbOf(masked)), { Width: 96, Height: 64, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'FlateDecode', SMask: maskRef }), box]]);
  // k. A picture drawn inside a form, and a page listing a picture it never draws.
  const inForm = imageStream(doc, deflateSync(packRows(8, 8, 8, (x, y) => 255 - x * y * 4)), { Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: 'FlateDecode' });
  const form = context.register(context.flateStream('q 72 0 0 72 0 0 cm /Pic Do Q', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 72, 72], Resources: { XObject: { Pic: inForm } } }));
  drawPictures(doc, square, [[form, [0, 0, 1, 1]]]);
  const shown = imageStream(doc, deflateSync(packRows(8, 8, 8, (x) => x * 30)), { Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: 'FlateDecode' });
  const never = imageStream(doc, deflateSync(packRows(8, 8, 8, (_, y) => y * 30)), { Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: 'FlateDecode' });
  const listing = drawPictures(doc, square, [[shown, box]]);
  listing.node.newXObject('Never', never);
  // l. The same 8 by 8 grey picture in LZW, ASCII85, ASCIIHex, RunLength and with no filter, to see which reach the tool.
  const plainGrey = packRows(8, 8, 8, (x, y) => (x * 32 + y * 3) & 0xff);
  const lzw = (data) => {
    // Literal codes only, at 9 bits, with a clear code every 200 bytes so the code width never grows; then EOD.
    const codes = [256];
    data.forEach((byte, index) => {
      if (index > 0 && index % 200 === 0) codes.push(256);
      codes.push(byte);
    });
    codes.push(257);
    let bits = '';
    for (const code of codes) bits += code.toString(2).padStart(9, '0');
    const out = Buffer.alloc(Math.ceil(bits.length / 8));
    for (let at = 0; at < bits.length; at++) if (bits[at] === '1') out[at >> 3] |= 0x80 >> (at & 7);
    return out;
  };
  const ascii85 = (data) => {
    let text = '';
    for (let at = 0; at < data.length; at += 4) {
      const chunk = Buffer.alloc(4);
      data.copy(chunk, 0, at, at + 4);
      let value = chunk.readUInt32BE(0);
      const digits = [];
      for (let index = 0; index < 5; index++) {
        digits.unshift(String.fromCharCode(33 + (value % 85)));
        value = Math.floor(value / 85);
      }
      text += digits.slice(0, Math.min(5, data.length - at + 1)).join('');
    }
    return Buffer.from(`${text}~>`, 'latin1');
  };
  const runLength = (data) => {
    const parts = [];
    for (let at = 0; at < data.length; at += 128) {
      const chunk = data.subarray(at, at + 128);
      parts.push(Buffer.from([chunk.length - 1]), chunk);
    }
    parts.push(Buffer.from([128]));
    return Buffer.concat(parts);
  };
  for (const [filter, data] of [
    ['LZWDecode', lzw(plainGrey)],
    ['ASCII85Decode', ascii85(plainGrey)],
    ['ASCIIHexDecode', Buffer.from(`${plainGrey.toString('hex')}>`, 'latin1')],
    ['RunLengthDecode', runLength(plainGrey)],
    [undefined, plainGrey],
  ]) {
    drawPictures(doc, square, [[imageStream(doc, data, { Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8, ...(filter ? { Filter: filter } : {}) }), box]]);
  }
  // m. Pictures in a layer switched off when the file opens: one drawn inside `/OC … BDC … EMC` on its page (6 by 8),
  // and one whose own dictionary names the layer in /OC (8 by 6). Both come out (a hidden layer is not followed).
  const offLayer = context.register(context.obj({ Type: 'OCG', Name: PDFString.of('Hidden pictures') }));
  doc.catalog.set(PDFName.of('OCProperties'), context.obj({ OCGs: [offLayer], D: { OFF: [offLayer], Order: [offLayer] } }));
  const inMarked = imageStream(doc, deflateSync(packRows(6, 8, 8, (x, y) => 250 - x * y * 5)), { Width: 6, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: 'FlateDecode' });
  const markedPage = doc.addPage(square);
  const markedName = markedPage.node.newXObject('Im', inMarked);
  markedPage.node.Resources().set(PDFName.of('Properties'), context.obj({ Off: offLayer }));
  markedPage.node.addContentStream(context.register(context.flateStream(`/OC /Off BDC q 72 0 0 72 0 0 cm ${markedName} Do Q EMC`)));
  drawPictures(doc, square, [[imageStream(doc, deflateSync(packRows(8, 6, 8, (x, y) => (x + y) * 20)), { Width: 8, Height: 6, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Filter: 'FlateDecode', OC: offLayer }), box]]);
  save('extract-kinds.pdf', await doc.save({ useObjectStreams: false }));
}

// ---------------------------------------------------------------------------
// 21. Forms for Fill a form (add-fill-pdf-form, design decision 14). Every field kind the tool fills, and every reason it
// leaves one, on two pages (the second turned a quarter). Strings that only the file holds start SECRET-; which of them
// the filled file keeps, and why, is in tests/fixtures/README.md. Written object by object, so each field is exactly
// what the case needs.
{
  const doc = await newDoc('A form to fill in');
  const context = doc.context;
  const textFont = await doc.embedFont(StandardFonts.Helvetica);
  const font = (extra) => context.register(context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', ...extra }));
  const helv = font({ Encoding: 'WinAnsiEncoding' });
  const helvMac = font({ Encoding: context.obj({ Type: 'Encoding', BaseEncoding: 'MacRomanEncoding', Differences: [65, PDFName.of('A')] }) });
  const helvStd = font({ Encoding: 'StandardEncoding' });
  const subset = context.register(context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'ABCDEF+Helvetica', Encoding: 'WinAnsiEncoding' }));
  const fonts = { Helv: helv, HelvMac: helvMac, HelvStd: helvStd, Sub: subset };
  const picture = context.register(context.stream(Buffer.from([0x80]), { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
  /** A field drawing w by h: a border, then `inside` (by default one /Tx part showing `shown`), with the fonts and a picture as resources. */
  const drawing = (shown, { w = 200, h = 22, fontName = 'Helv', inside } = {}) =>
    context.register(
      context.stream(inside ?? `0 0 0 RG 0.5 0.5 ${w - 1} ${h - 1} re S /Tx BMC q BT /${fontName} 12 Tf 2 6 Td (${shown}) Tj ET Q EMC`, {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, w, h],
        Resources: { Font: fonts, XObject: { Im0: picture } },
      }),
    );
  const pages = [doc.addPage([595, 842]), doc.addPage([595, 842])];
  pages[1].setRotation(degrees(90));
  pages[0].drawText('A form with every kind of field', { x: 50, y: 810, size: 12, font: textFont });
  pages[1].drawText('Page two of the form, turned', { x: 50, y: 810, size: 12, font: textFont });
  const annots = [[], []];
  const fields = [];
  let row = 0;
  /** The next box on page 1, one per row, top to bottom (31 rows, above the push button). */
  const next = (w = 200, h = 22) => {
    const y = 790 - row * 23;
    row += 1;
    return [300, y, 300 + w, y + h];
  };
  /** A widget that is its own field (listed in /Fields), on page `on` (0 or 1). */
  const field = (dict, on = 0, listed = true) => {
    const ref = context.register(context.obj({ Type: 'Annot', Subtype: 'Widget', P: pages[on].ref, F: 4, ...dict }));
    annots[on].push(ref);
    if (listed) fields.push(ref);
    return ref;
  };
  const text = (dict, shown = 'Old', on = 0) => field({ FT: 'Tx', DA: PDFString.of('/Helv 12 Tf 0 g'), Rect: next(), AP: { N: drawing(shown) }, ...dict }, on);
  const label = (words) => pages[0].drawText(words, { x: 50, y: 790 - row * 23 + 6, size: 9, font: textFont });

  label('Full name (tooltip)');
  text({ T: PDFString.of('SECRET-NAME-full'), TU: PDFString.of('Your full name'), V: PDFString.of('SECRET-VALUE-old name') }, 'SECRET-VALUE-old name');
  // A field under a parent named "address", with no tooltip: labelled by its full name.
  label('Address, line 1 (parent field)');
  const address = context.nextRef();
  const line1 = context.register(context.obj({ Type: 'Annot', Subtype: 'Widget', P: pages[0].ref, F: 4, Parent: address, FT: 'Tx', T: PDFString.of('line1'), DA: PDFString.of('/Helv 12 Tf 0 g'), Rect: next(), V: PDFString.of('1 Old Road'), AP: { N: drawing('1 Old Road') } }));
  annots[0].push(line1);
  context.assign(address, context.obj({ T: PDFString.of('address'), Kids: [line1] }));
  fields.push(address);
  label('Postcode (up to 9)');
  text({ T: PDFString.of('postcode'), MaxLen: 9, V: PDFString.of('AB1 2CD') }, 'AB1 2CD');
  label('No name or tooltip');
  text({}, '');
  label('A value in Hindi, kept as it is');
  text({ T: PDFString.of('hindi'), V: PDFHexString.fromText('नमस्ते') }, '(Hindi)');
  // One field with a box on each page.
  label('On both pages');
  const both = context.nextRef();
  const bothWidgets = [0, 1].map((on) => {
    const ref = context.register(context.obj({ Type: 'Annot', Subtype: 'Widget', P: pages[on].ref, F: 4, Parent: both, Rect: on === 0 ? next() : [300, 500, 500, 522], AP: { N: drawing('') } }));
    annots[on].push(ref);
    return ref;
  });
  context.assign(both, context.obj({ FT: 'Tx', T: PDFString.of('both'), DA: PDFString.of('/Helv 12 Tf 0 g'), Kids: bothWidgets }));
  fields.push(both);
  label('No drawing of its own');
  field({ FT: 'Tx', T: PDFString.of('nodrawing'), DA: PDFString.of('/Helv 12 Tf 0 0 1 rg'), Rect: next() });
  label('Plain letters (Mac Roman font)');
  text({ T: PDFString.of('plain'), DA: PDFString.of('/HelvMac 12 Tf 0 g') }, 'Plain');
  label('Plain letters, no quote marks');
  text({ T: PDFString.of('noquotes'), DA: PDFString.of('/HelvStd 12 Tf 0 g') }, 'Standard');
  // Two fields sharing one drawing: only the changed one may show the answer.
  label('Two fields sharing one drawing');
  const shared = drawing('Shared');
  field({ FT: 'Tx', T: PDFString.of('shareA'), DA: PDFString.of('/Helv 12 Tf 0 g'), Rect: [300, 790 - row * 23, 395, 812 - row * 23], AP: { N: shared } });
  field({ FT: 'Tx', T: PDFString.of('shareB'), DA: PDFString.of('/Helv 12 Tf 0 g'), Rect: next(95, 22).map((n, i) => (i % 2 === 0 ? n + 105 : n)), AP: { N: shared } });
  label('Drawing with no text part');
  text({ T: PDFString.of('oldtext') }, '', 0);
  context.lookup(annots[0].at(-1)).set(PDFName.of('AP'), context.obj({ N: drawing('', { inside: 'BT /Helv 12 Tf 2 6 Td (SECRET-OLD) Tj ET' }) }));
  label('Its box holds its own value');
  const own = context.nextRef();
  const ownWidget = context.register(context.obj({ Type: 'Annot', Subtype: 'Widget', P: pages[0].ref, F: 4, Parent: own, Rect: next(), V: PDFString.of('SECRET-WIDGET'), AP: { N: drawing('SECRET-WIDGET') } }));
  annots[0].push(ownWidget);
  context.assign(own, context.obj({ FT: 'Tx', T: PDFString.of('ownvalue'), DA: PDFString.of('/Helv 12 Tf 0 g'), V: PDFString.of('Field value'), Kids: [ownWidget] }));
  fields.push(own);
  label('A picture outside its text part');
  text({ T: PDFString.of('picture') }, '', 0);
  context.lookup(annots[0].at(-1)).set(PDFName.of('AP'), context.obj({ N: drawing('', { inside: 'q 20 0 0 20 0 0 cm /Im0 Do Q /Tx BMC EMC' }) }));
  label('An inline picture outside its text part');
  text({ T: PDFString.of('inline') }, '', 0);
  context.lookup(annots[0].at(-1)).set(PDFName.of('AP'), context.obj({ N: drawing('', { inside: 'q 20 0 0 20 0 0 cm BI /W 1 /H 1 /BPC 8 /CS /G ID \x80 EI Q /Tx BMC EMC' }) }));

  // Ticks and choices.
  const tick = (on) => context.register(context.stream(on ? '0 0 0 rg 2 2 14 14 re f' : '0 0 0 RG 0.5 0.5 17 17 re S', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 18, 18] }));
  label('Check box');
  field({ FT: 'Btn', T: PDFString.of('agree'), Rect: next(18, 18), V: PDFName.of('Off'), AS: PDFName.of('Off'), AP: { N: { Yes: tick(true), Off: tick(false) } } });
  /** A radio group on one row: each button's state, and the group's own keys. */
  const radios = (name, states, extra) => {
    const group = context.nextRef();
    const [x, y] = next(18, 18);
    const kids = states.map((state, at) => {
      const ref = context.register(context.obj({ Type: 'Annot', Subtype: 'Widget', P: pages[0].ref, F: 4, Parent: group, Rect: [x + at * 40, y, x + at * 40 + 18, y + 18], AS: at === 0 ? PDFName.of(state) : PDFName.of('Off'), AP: { N: { [state]: tick(true), Off: tick(false) } } }));
      annots[0].push(ref);
      return ref;
    });
    context.assign(group, context.obj({ FT: 'Btn', Ff: (1 << 15) | (1 << 14), T: PDFString.of(name), V: PDFName.of(states[0]), Kids: kids, ...extra }));
    fields.push(group);
  };
  label('Radio buttons with words');
  radios('size', ['0', '1'], { Opt: [PDFString.of('Small'), PDFString.of('Large')] });
  label('Radio buttons named by state');
  radios('colour', ['Red', 'Dark#20blue']);
  const choice = (dict, shown) => field({ FT: 'Ch', Ff: 1 << 17, DA: PDFString.of('/Helv 12 Tf 0 g'), Rect: next(), AP: { N: drawing(shown) }, ...dict });
  label('Drop-down');
  choice({ T: PDFString.of('country'), Opt: ['India', 'France', 'Peru'].map((word) => PDFString.of(word)), V: PDFString.of('India') }, 'India');
  label('Drop-down with a long choice');
  choice({ T: PDFString.of('long'), Opt: [PDFString.of('Short'), PDFString.of(`A long choice ${'word '.repeat(36)}ending`)] }, '');
  label('Drop-down, stored and shown words differ');
  choice({ T: PDFString.of('codes'), Opt: [context.obj([PDFString.of('IN'), PDFString.of('India')]), context.obj([PDFString.of('FR'), PDFString.of('France')])], V: PDFString.of('IN') }, 'IN');

  // Fields left as they are.
  label('List box');
  field({ FT: 'Ch', T: PDFString.of('list'), DA: PDFString.of('/Helv 12 Tf 0 g'), Rect: next(), Opt: [PDFString.of('One'), PDFString.of('Two')], AP: { N: drawing('One') } });
  label('Several lines');
  text({ T: PDFString.of('lines'), Ff: 1 << 12 }, 'Old');
  label('Letter boxes');
  text({ T: PDFString.of('comb'), Ff: 1 << 24, MaxLen: 5 }, '12345');
  label('Centred');
  text({ T: PDFString.of('centred'), Q: 1 }, 'Old');
  label('Right-aligned');
  text({ T: PDFString.of('right'), Q: 2 }, 'Old');
  label('Password');
  text({ T: PDFString.of('password'), Ff: 1 << 13 }, '');
  label('Rich text');
  text({ T: PDFString.of('rich'), RV: PDFString.of('<body>Old</body>') }, 'Old');
  label('Subset font');
  text({ T: PDFString.of('subset'), DA: PDFString.of('/Sub 12 Tf 0 g') }, 'Old');
  label('Read only');
  text({ T: PDFString.of('readonly'), Ff: 1, V: PDFString.of('Fixed') }, 'Fixed');
  label('Runs a script when typed in');
  text({ T: PDFString.of('script'), AA: { K: { S: 'JavaScript', JS: PDFString.of('event.rc = true;') } } }, '');
  const signature = context.register(context.obj({ Type: 'Sig', Filter: 'Adobe.PPKLite', SubFilter: 'adbe.pkcs7.detached', Name: PDFString.of('SECRET-SIGNER'), ByteRange: [0, 0, 0, 0], Contents: PDFString.of('SECRET-CERTIFICATE') }));
  label('Signature');
  field({ FT: 'Sig', T: PDFString.of('signature'), V: signature, Rect: next(), AP: { N: drawing('', { inside: '0 0 0 RG 2 w 10 4 m 190 18 l S' }) } });
  // Not listed: a push button that submits the form, and a hidden field.
  field({ FT: 'Btn', Ff: 1 << 16, T: PDFString.of('send'), Rect: [50, 40, 150, 62], AP: { N: drawing('', { w: 100, inside: '0.8 g 0 0 100 22 re f' }) }, A: { S: 'SubmitForm', F: { FS: 'URL', F: PDFString.of('https://example.org/send') }, Flags: 4 } });
  field({ FT: 'Tx', T: PDFString.of('hidden'), F: 2, DA: PDFString.of('/Helv 12 Tf 0 g'), V: PDFString.of('SECRET-HIDDEN'), Rect: [200, 40, 300, 62] });

  // Page 2: a required field with a tooltip.
  field({ FT: 'Tx', T: PDFString.of('email'), TU: PDFString.of('Email address'), Ff: 2, DA: PDFString.of('/Helv 12 Tf 0 g'), Rect: [300, 600, 500, 622], AP: { N: drawing('') } }, 1);

  // A link, a note, a bookmark target and an attached file, all kept.
  const note = context.register(context.obj({ Type: 'Annot', Subtype: 'Text', P: pages[0].ref, Rect: [20, 20, 40, 40], F: 4, Contents: PDFString.of('Kept note') }));
  const link = context.register(context.obj({ Type: 'Annot', Subtype: 'Link', P: pages[0].ref, Rect: [50, 70, 150, 90], F: 4, Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://example.org/kept') } }));
  annots[0].unshift(link);
  annots[0].push(note);
  const attached = context.register(context.stream('Kept attached file', { Type: 'EmbeddedFile' }));
  doc.catalog.set(PDFName.of('Names'), context.obj({ EmbeddedFiles: { Names: [PDFString.of('kept.txt'), context.obj({ Type: 'Filespec', F: PDFString.of('kept.txt'), UF: PDFString.of('kept.txt'), EF: { F: attached } })] } }));
  const outline = context.nextRef();
  const item = context.register(context.obj({ Title: PDFString.of('Kept bookmark'), Parent: outline, Dest: [pages[1].ref, PDFName.of('Fit')] }));
  context.assign(outline, context.obj({ Type: 'Outlines', First: item, Last: item, Count: 1 }));
  doc.catalog.set(PDFName.of('Outlines'), outline);
  pages.forEach((page, at) => page.node.set(PDFName.of('Annots'), context.obj(annots[at])));
  doc.catalog.set(PDFName.of('AcroForm'), context.obj({ Fields: fields, DR: { Font: fonts }, DA: PDFString.of('/Helv 0 Tf 0 g') }));
  save('fill-kinds.pdf', await doc.save({ useObjectStreams: false, updateFieldAppearances: false }));
}
{
  // A form made with XFA and ordinary fields: the XFA part, with its copy of the old answers, is removed when it is filled.
  const doc = await newDoc('A form also made with XFA');
  const context = doc.context;
  const helv = context.register(context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }));
  const page = doc.addPage([595, 842]);
  const look = context.register(context.stream('0 0 0 RG 0.5 0.5 199 21 re S /Tx BMC q BT /Helv 12 Tf 2 6 Td (Old answer) Tj ET Q EMC', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 22], Resources: { Font: { Helv: helv } } }));
  const widget = context.register(context.obj({ Type: 'Annot', Subtype: 'Widget', P: page.ref, F: 4, FT: 'Tx', T: PDFString.of('answer'), DA: PDFString.of('/Helv 12 Tf 0 g'), V: PDFString.of('Old answer'), Rect: [100, 700, 300, 722], AP: { N: look } }));
  page.node.set(PDFName.of('Annots'), context.obj([widget]));
  const xfa = context.register(context.stream('<xdp:xdp xmlns:xdp="http://ns.adobe.com/xdp/"><xfa:datasets xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/"><xfa:data><form><answer>SECRET-XFA</answer></form></xfa:data></xfa:datasets></xdp:xdp>'));
  doc.catalog.set(PDFName.of('AcroForm'), context.obj({ Fields: [widget], DR: { Font: { Helv: helv } }, XFA: xfa }));
  save('fill-xfa.pdf', await doc.save({ useObjectStreams: false, updateFieldAppearances: false }));
}

// ---------------------------------------------------------------------------
// 22. A page tree whose counts lie (fix-page-tree-counts, design decision 11): four pages drawing "one" to "four",
// the root's /Count right (4), the first inner node's /Count 1 over two pages and the second's 2 over one. qpdf walks
// /Kids and finds "one, two, three, four"; PDF.js skips subtrees by their /Count and shows "one, three, four, four";
// qpdf --check passes it. Written byte by byte, as pdf-lib would set the counts right.
{
  const parts = ['%PDF-1.7\n'];
  const offsets = [];
  let size = parts[0].length;
  const object = (number, body) => {
    offsets[number] = size;
    const text = `${number} 0 obj\n${body}\nendobj\n`;
    parts.push(text);
    size += text.length;
  };
  const content = (word) => {
    const text = `BT /F1 24 Tf 72 700 Td (${word}) Tj ET`;
    return `<< /Length ${text.length} >>\nstream\n${text}\nendstream`;
  };
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, '<< /Type /Pages /Count 4 /Kids [3 0 R 4 0 R 9 0 R] /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> >>');
  object(3, '<< /Type /Pages /Parent 2 0 R /Count 1 /Kids [6 0 R 7 0 R] >>');
  object(4, '<< /Type /Pages /Parent 2 0 R /Count 2 /Kids [8 0 R] >>');
  object(5, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  object(6, '<< /Type /Page /Parent 3 0 R /Contents 10 0 R >>');
  object(7, '<< /Type /Page /Parent 3 0 R /Contents 11 0 R >>');
  object(8, '<< /Type /Page /Parent 4 0 R /Contents 12 0 R >>');
  object(9, '<< /Type /Page /Parent 2 0 R /Contents 13 0 R >>');
  object(10, content('one'));
  object(11, content('two'));
  object(12, content('three'));
  object(13, content('four'));
  const count = 14;
  let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let n = 1; n < count; n++) table += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  parts.push(table, `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF\n`);
  save('page-tree-lies.pdf', Buffer.from(parts.join(''), 'latin1'));
}
