// Bounds on PDF.js's work, added to PDF.js's own worker at build time (add-thumbnail-cap, owner's "Yes, modify it",
// 2 Dec 2026). PDF.js puts no bound on what it unpacks or builds while it reads and draws a page, so a small crafted
// file could cost a visitor's browser gigabytes on every PDF tool page. None of the classes doing that work is exported
// from PDF.js's worker, so the bounds are written into its source: `guardPdfjsWorker(source, bounds)` makes small,
// anchored insertions at fixed places, each found exactly the expected number of times, in a fixed order, or it throws
// naming the place, so the build (scripts/pdfjs-guard-plugin.mjs) and the unit tests (tests/unit/global-pdfjs.ts,
// tests/unit/pdfjs-guard.test.ts) fail rather than run PDF.js unguarded.
//
// What is counted (design decisions 4 to 7 and 5a of openspec/changes/add-thumbnail-cap):
// - Per drawing (one operator list, text content or annotation reading, a page asked for, or a document opened):
//   unpacked bytes, picture bytes, reading units and field-name units. They start afresh only when a drawing starts
//   while none runs, when a page is asked for while none runs, and when a document is made.
// - Per document: what PDF.js keeps for the document's life (objects in its cross-reference cache, cross-reference
//   entries, annotations, character-map entries, translated fonts, Type 3 glyphs, cached functions).
// - One token: a string, a name or a PostScript program past its length.
// Every charge must be a finite number of at least 0, or the drawing is refused. Once any bound is passed, every count
// refuses until the counts start afresh. On the first refusal in a drawing, the running task's own message handler
// sends one helper-data request of the kind "pdfkaroLimit" (asking for no data, its answer or failure ignored), which
// the drawing step (src/engines/thumbnail.ts) counts apart from refused helper data. Every error made here is fixed
// text; nothing from the file is ever put into one. The inserted code makes no request.
//
// PDF.js turns many errors into a stand-in (an empty font, a missing picture, no layers) and keeps it for the document.
// A stand-in made while a bound is passed is never kept: a font, the document's field objects and annotation globals,
// a page's annotations and any value PDF.js keeps once (`shadow`) are worked out again by the next drawing, a refused
// picture is not marked as failed, and a refused colour profile or layer list is refused rather than replaced.
//
// One place is not a bound: `linearization ignored` (fix-page-tree-counts, owner's "Yes, ignore it", 7 Dec 2026) makes
// PDF.js ignore a file's linearization dictionary, so it finds pages as qpdf does: the cross-reference table at the end,
// the page count from the catalog, and no page taken from the dictionary's /O. The page-tree check every PDF tool runs
// at reading (src/engines/page-tree.ts) relies on it.
//
// Upgrade procedure, when `pdfjs-dist` changes:
// 1. Run `npx vitest run tests/unit/pdfjs-guard.test.ts`. It names every place that is no longer found the expected
//    number of times, in order, in `build/pdf.worker.mjs` and `legacy/build/pdf.worker.mjs`, and checks the version.
// 2. For each place it names, read the new PDF.js code around it and move the place's `find` text (and the parts of
//    its `replace` text copied from PDF.js) to what PDF.js now says, keeping what the guard adds the same. Update
//    `pdfjsVersion` below.
// 3. A place that no longer exists in PDF.js, or whose work has moved somewhere else, is a design question, not a text
//    fix: stop and update the OpenSpec change first. Also look for new callers of PDF.js's shared `shadow` helper (the
//    `kept value` place keeps no `shadow` value while a bound is passed, for every caller) and check that
//    `globalImageCache._imageCache`, an internal field the `picture not kept as failed` place reaches into, still exists.
// 4. Run the crafted-file tests (tests/unit/thumbnail-cap.test.ts, tests/unit/thumbnail-cap-edges.test.ts,
//    tests/unit/thumbnail-cap-caches.test.ts) and the fixture comparisons (tests/unit/thumbnail-cap-fixtures.test.ts and
//    the fixture loops of every PDF.js tool) again before merging, and the end-to-end specs in Chromium and Firefox.
// 5. Run the page-tree agreement test (tests/unit/page-tree-agreement.test.ts): for every file the page-tree check
//    passes, PDF.js and qpdf must find the same page object for every page number. A failure there means PDF.js now
//    finds pages differently (linearization, counts, /Parent), a design question for the page-tree check.
// 6. Run tests/unit/older-browsers.test.ts. It fails when PDF.js calls a newer built-in that
//    src/workers/older-browsers.ts neither adds nor the test lists as not needed.

/** The `pdfjs-dist` version these places were written for. */
export const pdfjsVersion = '6.5.438';

/**
 * The bounds and weights (design decision 5). Per drawing: `unpacked`, `pictures` (the owner's "512 MiB", 2 Dec 2026),
 * `readingUnits`, `nameUnits`. Per document: `keptUnits`. One token: `tokenCharacters`, `nameBytes`,
 * `postScriptBytes`. The rest are weights.
 */
export const defaultBounds = Object.freeze({
  unpacked: 268_435_456,
  pictures: 536_870_912,
  readingUnits: 20_000_000,
  nameUnits: 8_388_608,
  keptUnits: 32_000_000,
  tokenCharacters: 4_194_304,
  nameBytes: 4096,
  postScriptBytes: 65_536,
  dictionaryUnits: 16,
  arrayUnits: 2,
  formUnits: 500,
  annotationUnits: 500,
  objectStreamEntryUnits: 32,
  xrefEntryUnits: 8,
  postScriptTokenUnits: 256,
  cmapEntryBytes: 64,
  cmapEntryKept: 2,
  pictureBytesPerPixel: 4,
  meshPointBytes: 256,
  jpxBytesPerSample: 4,
  jbig2SymbolBytes: 64,
  jbig2InstanceBytes: 32,
  sampleBytes: 16,
  jpegPictureAllowance: 12,
  fontHeldBytes: 4,
  keptBytesPerUnit: 8,
  type3KeptPerUnit: 8,
});

/** The bounds proper, which a test may set to `Infinity` (a measuring copy); every other key is a weight. */
const limitKeys = ['unpacked', 'pictures', 'readingUnits', 'nameUnits', 'keptUnits', 'tokenCharacters', 'nameBytes', 'postScriptBytes'];

/** Said at the top of the shipped file, and in the guarded source: the file is changed (Apache-2.0 §4(b)). */
export const changedFileNotice = `/*
 * This file was changed by PDFkaro: bounds on PDF.js's work for one drawing and one document were added to PDF.js
 * ${pdfjsVersion} at build time (scripts/pdfjs-guard.mjs), a file's linearization dictionary is ignored, built-in
 * functions older browsers lack are added where missing (src/workers/older-browsers.ts), and the result was minified
 * again.
 */`;

/** Checks the bounds: exactly the known keys, each a number, a bound at least 1 (or Infinity), a weight finite and at least 1. */
/** @param {Record<string, unknown>} bounds @returns {Record<string, number>} */
function checked(bounds) {
  const keys = Object.keys(defaultBounds);
  const given = Object.keys(bounds);
  if (given.length !== keys.length || !keys.every((key) => Object.hasOwn(bounds, key))) throw new Error('pdfjs-guard: the bounds must hold exactly the known keys.');
  for (const key of keys) {
    const value = bounds[key];
    const ok = limitKeys.includes(key) ? typeof value === 'number' && (value === Infinity || (Number.isSafeInteger(value) && value >= 1)) : Number.isSafeInteger(value) && value >= 1;
    if (!ok) throw new Error(`pdfjs-guard: the bound "${key}" is not a usable number.`);
  }
  return /** @type {Record<string, number>} */ (bounds);
}

/** @param {number} value */
const written = (value) => (value === Infinity ? 'Infinity' : String(value));

/**
 * The places, in order: each a name, the exact text found, how many times it must be found, and its replacement.
 * A function of the bounds, as some replacements hold weights.
 */
/**
 * @param {Record<string, number>} b
 * @returns {{ name: string; find: string; replace: string; count: number }[]}
 */
export function places(b) {
  const state = `
${changedFileNotice}
const __pkB = { unpacked: ${written(b.unpacked)}, pictures: ${written(b.pictures)}, readingUnits: ${written(b.readingUnits)}, nameUnits: ${written(b.nameUnits)}, keptUnits: ${written(b.keptUnits)}, tokenCharacters: ${written(b.tokenCharacters)}, nameBytes: ${written(b.nameBytes)}, postScriptBytes: ${written(b.postScriptBytes)} };
const __pk = { unpacked: 0, pictures: 0, units: 0, names: 0, kept: 0, keeping: 0, objectKept: 0, streams: new Set(), over: false, told: false, handler: null, refusals: 0, error: null };
class PdfkaroLimit extends Error { constructor() { super("PDFkaro: past a bound"); this.name = "PdfkaroLimit"; } }
function __pkRefuse() {
  __pk.over = true;
  __pk.refusals++;
  if (!__pk.told) {
    __pk.told = true;
    try { __pk.handler?.sendWithPromise("FetchBinaryData", { kind: "pdfkaroLimit", filename: "" }).catch(() => {}); } catch {}
  }
  // One error, made once and thrown again: past a bound, PDF.js may go on asking for work many thousands of times (an
  // annotation for each entry of a page's list), and making a new error each time, with its stack, cost seconds.
  throw (__pk.error ??= new PdfkaroLimit());
}
function __pkOk(n) { return typeof n === "number" && Number.isFinite(n) && n >= 0; }
function __pkBytes(n) { if (__pk.over || !__pkOk(n)) __pkRefuse(); __pk.unpacked += n; if (__pk.unpacked > __pkB.unpacked) __pkRefuse(); }
function __pkPictures(n) { if (__pk.over || !__pkOk(n)) __pkRefuse(); __pk.pictures += n; if (__pk.pictures > __pkB.pictures) __pkRefuse(); }
function __pkKeep(n) { if (__pk.over || !__pkOk(n)) __pkRefuse(); __pk.kept += n; if (__pk.kept > __pkB.keptUnits) __pkRefuse(); }
function __pkUnits(n) {
  if (__pk.over || !__pkOk(n)) __pkRefuse();
  __pk.units += n;
  if (__pk.units > __pkB.readingUnits) __pkRefuse();
  if (__pk.keeping > 0) __pkKeep(n);
}
function __pkNames(n) { if (__pk.over || !__pkOk(n)) { try { __pkRefuse(); } catch {} return false; } __pk.names += n; if (__pk.names > __pkB.nameUnits) { try { __pkRefuse(); } catch {} return false; } return true; }
function __pkWindow(handler) { __pk.unpacked = 0; __pk.pictures = 0; __pk.units = 0; __pk.names = 0; __pk.over = false; __pk.told = false; __pk.handler = handler; }
// What JpegImage.parse is about to make for a frame (block buffers, then the samples), from its SOF, before
// prepareComponents. A picture (draw > 0) was charged ${b.pictureBytesPerPixel} B a pixel from its dictionary; only what the frame asks past
// ${b.jpegPictureAllowance} B a drawn pixel is charged to pictures. A sampling factor of 0 makes no buffer and is left to PDF.js.
function __pkJpeg(frame, draw) {
  const spl = frame.samplesPerLine, lines = frame.scanLines, maxH = frame.maxH, maxV = frame.maxV;
  if (!(maxH >= 1 && maxV >= 1)) return;
  const mcusPerLine = Math.ceil(spl / 8 / maxH), mcusPerColumn = Math.ceil(lines / 8 / maxV);
  let n = 0;
  for (const c of frame.components) n += 2 * 64 * mcusPerColumn * c.v * (mcusPerLine * c.h + 1);
  n += (draw > 0 ? 1 : 2) * spl * lines * frame.components.length;
  if (draw > 0) __pkPictures(Math.max(0, n - ${b.jpegPictureAllowance} * draw));
  else __pkBytes(n);
}
// A value PDF.js works out once and keeps (\`shadow\`) is not kept while a bound is passed: it may be a stand-in PDF.js
// made from a refused step. Read through a try, as PDF.js may call \`shadow\` before this state is set up.
function __pkUnsettled() { try { return __pk.over; } catch { return false; } }
// A value PDF.js keeps as a promise (field objects, annotation globals, a page's annotations) is forgotten when any
// refusal was made while it was worked out, so the next drawing works it out again rather than use a stand-in. Judged
// by \`refusals\`, which only goes up, not by \`over\`, which a new drawing or page asked for resets before the promise
// may settle.
function __pkSettled(obj, prop, promise) {
  const before = __pk.refusals;
  const forget = () => { if (__pk.refusals !== before && Object.getOwnPropertyDescriptor(obj, prop)?.value === promise) delete obj[prop]; };
  promise.then(forget, forget);
  return promise;
}
// A font whose translation saw a refusal (an ErrorFont, or a font missing what a refused step would have read: a Type 3
// glyph, a character map), judged by \`refusals\` as for kept promises, is forgotten under every key that holds it, and its alias entry with it,
// so a later page translates it again under a new id, charged again, rather than draw with the stand-in.
function __pkForgetFont(cache, promise, font, isRef, hash, descriptor) {
  try {
    for (const [key, value] of cache.items()) if (key && value === promise) cache.remove(key);
    if (!isRef && font.cacheKey) { if (cache.get(font.cacheKey) === promise) cache.remove(font.cacheKey); delete font.cacheKey; }
    const aliases = descriptor?.fontAliases;
    if (hash && aliases?.[hash]) delete aliases[hash];
  } catch {}
}
function __pkU32(a, i) { return (a[i] << 24 | a[i + 1] << 16 | a[i + 2] << 8 | a[i + 3]) >>> 0; }
// Walks a JBIG2 stream's segment headers and charges each page, region, symbol dictionary and text region they
// declare, before the decoder makes them.
function __pkJbig2(a) {
  if (!(a instanceof Uint8Array)) return;
  let i = 0;
  for (let seen = 0; i + 11 <= a.length && seen < 1000000; seen++) {
    const number = __pkU32(a, i);
    const flags = a[i + 4];
    const type = flags & 63;
    i += 5;
    let refCount = a[i] >> 5;
    if (refCount === 7) {
      if (i + 4 > a.length) return;
      refCount = __pkU32(a, i) & 0x1fffffff;
      i += 4 + Math.ceil((refCount + 1) / 8);
    } else {
      i += 1;
    }
    const refSize = number <= 256 ? 1 : number <= 65536 ? 2 : 4;
    i += refCount * refSize + (flags & 64 ? 4 : 1);
    if (i + 4 > a.length) return;
    const length = __pkU32(a, i);
    i += 4;
    const d = i;
    if (type === 48 && d + 8 <= a.length) {
      const w = __pkU32(a, d), h = __pkU32(a, d + 4);
      __pkBytes(Math.ceil(w / 8) * (h === 0xffffffff ? 0 : h));
    } else if ((type >= 4 && type <= 7 || type >= 20 && type <= 23 || type >= 36 && type <= 43) && d + 17 <= a.length) {
      const w = __pkU32(a, d), h = __pkU32(a, d + 4);
      __pkBytes(Math.ceil(w / 8) * h);
      if (type >= 4 && type <= 7 && d + 23 <= a.length) {
        const tf = a[d + 17] << 8 | a[d + 18];
        const at = d + 19 + (tf & 1 ? 2 : 0) + (tf & 2 && !(tf & 0x8000) ? 4 : 0);
        if (at + 4 <= a.length) __pkBytes(__pkU32(a, at) * ${b.jbig2InstanceBytes});
      }
    } else if (type === 0 && d + 2 <= a.length) {
      const sf = a[d] << 8 | a[d + 1];
      const at = d + 2 + (sf & 1 ? 0 : (sf >> 10 & 3) === 0 ? 8 : 2) + (sf & 2 && !(sf & 0x1000) ? 4 : 0);
      if (at + 8 <= a.length) __pkBytes((__pkU32(a, at) + __pkU32(a, at + 4)) * ${b.jbig2SymbolBytes});
    }
    if (length === 0xffffffff) return;
    i = d + length;
  }
}
`;
  const list = [
    ['state', 'class DecodeStream extends BaseStream {', state + 'class DecodeStream extends BaseStream {'],
    [
      'decode growth',
      `    while (size < requested) {
      size *= 2;
    }
    const buffer2 = new Uint8Array(size);`,
      `    while (size < requested) {
      size *= 2;
    }
    __pkBytes(size - buffer.byteLength);
    const buffer2 = new Uint8Array(size);`,
    ],
    ['inflater wanted', `  async asyncGetBytesFromDecompressionStream(name) {`, `  async asyncGetBytesFromDecompressionStream(name, wanted = 0) {`],
    [
      'inflater pieces',
      `      const writer = writable.getWriter();
      writer.write(bytes).catch(() => {});
      writer.close().catch(() => {});`,
      `      const writer = writable.getWriter();
      (async () => {
        for (let at = 0; at < bytes.length; at += 16384) {
          await writer.ready;
          writer.write(bytes.subarray(at, at + 16384)).catch(() => {});
        }
        await writer.ready;
        await writer.close();
      })().catch(() => {});`,
    ],
    [
      'inflater count',
      `        chunks.push(chunk);
        totalLength += chunk.byteLength;
      }`,
      `        try { __pkBytes(2 * chunk.byteLength); } catch (e) { reader.cancel(e).catch(() => {}); throw e; }
        chunks.push(chunk);
        totalLength += chunk.byteLength;
        if (wanted > 0 && totalLength >= wanted) { reader.cancel().catch(() => {}); break; }
      }`,
    ],
    [
      'inflater rethrow',
      `    } catch {
      return {
        decompressed: null,
        compressed: bytes
      };`,
      `    } catch (reason) {
      if (reason instanceof PdfkaroLimit) throw reason;
      return {
        decompressed: null,
        compressed: bytes
      };`,
    ],
    ['flate wanted', `    } = await this.asyncGetBytesFromDecompressionStream("deflate");`, `    } = await this.asyncGetBytesFromDecompressionStream("deflate", decodedLength);`],
    [
      'sampled function',
      `    const array = new Array(length);
    let codeSize = 0;`,
      `    __pkBytes(length * ${b.sampleBytes});
    const array = new Array(length);
    let codeSize = 0;`,
    ],
    [
      'object',
      `  getObj(cipherTransform = null) {
    const buf1 = this.buf1;`,
      `  getObj(cipherTransform = null) {
    __pkUnits(1);
    const buf1 = this.buf1;`,
    ],
    [
      'array',
      `        case "[":
          const array = [];`,
      `        case "[":
          __pkUnits(${b.arrayUnits});
          const array = [];`,
    ],
    [
      'dictionary',
      `        case "<<":
          const dict = new Dict(this.xref);`,
      `        case "<<":
          __pkUnits(${b.dictionaryUnits});
          const dict = new Dict(this.xref);`,
    ],
    [
      'dictionary key',
      `            const key = this.buf1.name;
            this.shift();`,
      `            const key = this.buf1.name;
            __pkUnits(1);
            this.shift();`,
    ],
    [
      'string token',
      `    while (true) {
      let charBuffered = false;`,
      `    while (true) {
      if (strBuf.length > __pkB.tokenCharacters) __pkRefuse();
      __pkUnits(1);
      let charBuffered = false;`,
    ],
    [
      'hex token',
      `    this._hexStringNumWarn = 0;
    while (true) {`,
      `    this._hexStringNumWarn = 0;
    while (true) {
      if (strBuf.length > __pkB.tokenCharacters) __pkRefuse();
      __pkUnits(1);`,
    ],
    [
      'name token',
      `    while ((ch = this.nextChar()) >= 0 && !specialChars[ch]) {
      if (ch === 0x23) {`,
      `    while ((ch = this.nextChar()) >= 0 && !specialChars[ch]) {
      if (strBuf.length >= __pkB.nameBytes) __pkRefuse();
      __pkUnits(1);
      if (ch === 0x23) {`,
    ],
    // After PDF.js's own maxImageSize check, so a picture PDF.js removes is never charged.
    [
      'picture output',
      `    let optionalContent;
    if (dict.has("OC")) {
      optionalContent = await this.parseMarkedContentProps(dict.get("OC"), resources);
    }
    const imageMask = dict.get("IM", "ImageMask") || false;`,
      `    __pkPictures(w * h * ${b.pictureBytesPerPixel});
    for (const pkKey of ["SMask", "Mask"]) {
      const pkS = dict.get(pkKey);
      if (pkS instanceof BaseStream) {
        const pkW = pkS.dict.get("W", "Width"), pkH = pkS.dict.get("H", "Height");
        if (typeof pkW === "number" && typeof pkH === "number") __pkPictures(pkW * pkH * ${b.pictureBytesPerPixel});
      }
    }
    let optionalContent;
    if (dict.has("OC")) {
      optionalContent = await this.parseMarkedContentProps(dict.get("OC"), resources);
    }
    const imageMask = dict.get("IM", "ImageMask") || false;`,
    ],
    [
      'jpx size',
      `        if (reducePower) {
          const factor = 2 ** reducePower;
          image.width = Math.ceil(image.width / factor);
          image.height = Math.ceil(image.height / factor);
        }
        break;`,
      `        if (reducePower) {
          const factor = 2 ** reducePower;
          image.width = Math.ceil(image.width / factor);
          image.height = Math.ceil(image.height / factor);
        }
        __pkBytes(Math.max(0, image.width) * Math.max(0, image.height) * Math.max(1, image.numComps) * ${b.jpxBytesPerSample});
        break;`,
    ],
    [
      'jbig2 headers',
      `    this.buffer = await JBig2CCITTFaxImage.instance.decode(bytes, this.dict.get("Width"), this.dict.get("Height"), globals);`,
      `    __pkJbig2(globals);
    __pkJbig2(bytes);
    this.buffer = await JBig2CCITTFaxImage.instance.decode(bytes, this.dict.get("Width"), this.dict.get("Height"), globals);`,
    ],
    [
      'ccitt size',
      `    this.buffer = await JBig2CCITTFaxImage.instance.decode(bytes, this.dict.get("W", "Width"), this.dict.get("H", "Height"), null, this.params);`,
      `    {
      const pkW = this.dict.get("W", "Width"), pkH = this.dict.get("H", "Height");
      __pkBytes(Math.ceil(Math.max(pkW, this.params.Columns) / 8) * Math.max(pkH, this.params.Rows));
    }
    this.buffer = await JBig2CCITTFaxImage.instance.decode(bytes, this.dict.get("W", "Width"), this.dict.get("H", "Height"), null, this.params);`,
    ],
    [
      'mesh vertex',
      `  readCoordinate() {
    const {
      bitsPerCoordinate,
      decode
    } = this.context;`,
      `  readCoordinate() {
    __pkBytes(${b.meshPointBytes});
    const {
      bitsPerCoordinate,
      decode
    } = this.context;`,
    ],
    [
      'mesh end',
      `  get hasData() {
    if (this.stream.end) {`,
      `  get hasData() {
    if (this.__pkEnded) {
      return false;
    }
    if (this.stream.end) {`,
    ],
    [
      'mesh read past end',
      `    while (bufferLength < n) {
      buffer = buffer << 8 | stream.getByte();
      bufferLength += 8;
    }`,
      `    while (bufferLength < n) {
      const pkByte = stream.getByte();
      if (pkByte < 0) {
        this.__pkEnded = true;
      }
      buffer = buffer << 8 | pkByte;
      bufferLength += 8;
    }`,
    ],
    [
      'mesh split points',
      `    const verticesPerRow = splitXBy + 1;
    const figureCoords = new Int32Array((splitYBy + 1) * verticesPerRow);`,
      `    const verticesPerRow = splitXBy + 1;
    __pkBytes((splitYBy + 1) * verticesPerRow * ${b.meshPointBytes});
    const figureCoords = new Int32Array((splitYBy + 1) * verticesPerRow);`,
    ],
    [
      'form',
      `  async buildFormXObject(resources, xobj, smask, operatorList, task, initialState, localColorSpaceCache, seenRefs) {`,
      `  async buildFormXObject(resources, xobj, smask, operatorList, task, initialState, localColorSpaceCache, seenRefs) {
    __pkUnits(${b.formUnits});`,
    ],
    ['text form', `              const xObjStateManager = new StateManager(currentState);`, `              __pkUnits(${b.formUnits});
              const xObjStateManager = new StateManager(currentState);`],
    [
      'cmap range',
      `  #consumeBudget(count, name) {
    if (count <= 0) {
      return;
    }`,
      `  #consumeBudget(count, name) {
    if (count <= 0) {
      return;
    }
    __pkBytes(count * ${b.cmapEntryBytes});
    __pkKeep(count * ${b.cmapEntryKept});`,
    ],
    [
      'cmap one',
      `  mapOne(src, dst) {
    this.#map.set(src, dst);
  }`,
      `  mapOne(src, dst) {
    __pkKeep(${b.cmapEntryKept});
    this.#map.set(src, dst);
  }`,
    ],
    ['postscript program', `    const psCode = fn.getString();`, `    const psCode = fn.getString();
    if (psCode.length > __pkB.postScriptBytes) __pkRefuse();`],
    [
      'postscript token',
      `  _advance() {
    this._token = this.lexer.next();
  }`,
      `  _advance() {
    __pkUnits(${b.postScriptTokenUnits});
    this._token = this.lexer.next();
  }`,
    ],
    [
      'annotation',
      `  static async create(xref, ref, annotationGlobals, idFactory, collectFields, orphanFields, collectByType, pageRef) {`,
      `  static async create(xref, ref, annotationGlobals, idFactory, collectFields, orphanFields, collectByType, pageRef) {
    __pkUnits(${b.annotationUnits});
    __pkKeep(${b.annotationUnits});`,
    ],
    [
      'kept objects',
      `      xrefEntry = xrefEntry.uncompressed ? this.fetchUncompressed(ref, xrefEntry, suppressEncryption) : this.fetchCompressed(ref, xrefEntry, suppressEncryption);`,
      // What PDF.js keeps for the document: the reading units of every object it fetches are charged as they are read,
      // so a document past its count refuses a new object at once; a stream, which PDF.js never caches and reads again
      // each time, gives back its own units once known, and a stream read before is read again without being charged.
      // Nested fetches are counted once.
      `      const pkKnown = __pk.streams.has(num), pkKeeping = __pk.keeping, pkKept = __pk.kept, pkObject = __pk.objectKept;
      if (!pkKnown && __pk.kept > __pkB.keptUnits) __pkRefuse();
      __pk.keeping = pkKnown ? 0 : pkKeeping + 1;
      try {
        xrefEntry = xrefEntry.uncompressed ? this.fetchUncompressed(ref, xrefEntry, suppressEncryption) : this.fetchCompressed(ref, xrefEntry, suppressEncryption);
      } finally {
        __pk.keeping = pkKeeping;
      }
      if (xrefEntry instanceof BaseStream) {
        __pk.streams.add(num);
        __pk.kept = pkKept + (__pk.objectKept - pkObject);
      } else {
        __pk.objectKept = pkObject + (__pk.kept - pkKept);
      }`,
    ],
    [
      'object stream entries',
      `    const nums = new Array(n);
    const offsets = new Array(n);`,
      `    __pkUnits(n * ${b.objectStreamEntryUnits});
    const nums = new Array(n);
    const offsets = new Array(n);`,
    ],
    [
      'xref table entry',
      `        const entry = {
          offset: parser.getObj(),`,
      `        __pkUnits(${b.xrefEntryUnits});
        __pkKeep(${b.xrefEntryUnits});
        const entry = {
          offset: parser.getObj(),`,
    ],
    [
      'xref stream entry',
      `        const entry = {
          offset,
          gen: generation,`,
      `        __pkUnits(${b.xrefEntryUnits});
        __pkKeep(${b.xrefEntryUnits});
        const entry = {
          offset,
          gen: generation,`,
    ],
    [
      'xref rebuilt entry',
      `          this.#entries[num] = {
            offset: position - stream.start,`,
      `          __pkUnits(${b.xrefEntryUnits});
          __pkKeep(${b.xrefEntryUnits});
          this.#entries[num] = {
            offset: position - stream.start,`,
    ],
    [
      'widget name',
      `  _constructFieldName(dict) {
    if (!dict.has("T") && !dict.has("Parent")) {`,
      `  _constructFieldName(dict) {
    {
      let units = 0, node = dict;
      const seen = new RefSet();
      if (dict.objId) seen.put(dict.objId);
      for (;;) {
        const t = node.get("T");
        units += 1 + (typeof t === "string" ? t.length : 0);
        if (!node.has("Parent")) break;
        node = node.get("Parent");
        if (!(node instanceof Dict) || node.objId && seen.has(node.objId)) break;
        if (node.objId) seen.put(node.objId);
      }
      if (!__pkNames(units)) return "";
    }
    if (!dict.has("T") && !dict.has("Parent")) {`,
    ],
    ...['field', 'obj'].map((v) => [
      `field walk name (${v})`,
      `const partName = stringToPDFString(await ${v}.getAsync("T"));`,
      `const pkT = await ${v}.getAsync("T");
          if (!__pkNames(name.length + 1 + (typeof pkT === "string" ? pkT.length : 0))) return;
          const partName = stringToPDFString(pkT);`,
    ]),
    [
      'jpeg picture or not',
      `    const jpegImage = new JpegImage(this.jpegOptions);
    jpegImage.parse(bytes);`,
      `    const jpegImage = new JpegImage(this.jpegOptions);
    jpegImage.__pkDraw = this.drawWidth > 0 && this.drawHeight > 0 ? this.drawWidth * this.drawHeight : 0;
    jpegImage.__pkPdf = true;
    jpegImage.parse(bytes);`,
    ],
    [
      'jpeg frame',
      `          frame.maxV = maxV;
          prepareComponents(frame);`,
      `          frame.maxV = maxV;
          if (this.__pkPdf) __pkJpeg(frame, this.__pkDraw);
          prepareComponents(frame);`,
    ],
    [
      'font kept',
      `    amendFallbackToUnicode(properties);
    this.data = data;`,
      `    amendFallbackToUnicode(properties);
    {
      const pkHeld = (data?.length ?? 0) * ${b.fontHeldBytes};
      __pkBytes(pkHeld);
      __pkKeep(Math.ceil(pkHeld / ${b.keptBytesPerUnit}));
    }
    this.data = data;`,
    ],
    [
      'type 3 glyph start',
      `        const operatorList = new OperatorList();
        await type3Evaluator.getOperatorList({`,
      `        const operatorList = new OperatorList();
        const pkBefore = __pk.units;
        await type3Evaluator.getOperatorList({`,
    ],
    [
      'type 3 glyph kept',
      `        charProcOperatorList.set(key, operatorList.getIR());`,
      `        __pkKeep(Math.max(0, __pk.units - pkBefore) * ${b.type3KeptPerUnit});
        charProcOperatorList.set(key, operatorList.getIR());`,
    ],
    [
      'function kept',
      `    if (fnRef) {
      this._localFunctionCache.set(null, fnRef, parsedFn);
    }`,
      `    if (fnRef) {
      __pkKeep(Math.ceil(Math.max(0, __pk.unpacked - pkFnBefore) / ${b.keptBytesPerUnit}));
      this._localFunctionCache.set(null, fnRef, parsedFn);
    }`,
    ],
    [
      'function start',
      `    const fnObj = this.xref.fetchIfRef(fn);
    if (Array.isArray(fnObj)) {`,
      `    const pkFnBefore = __pk.unpacked;
    const fnObj = this.xref.fetchIfRef(fn);
    if (Array.isArray(fnObj)) {`,
    ],
    [
      'kept value',
      `shadow(obj, prop, value, nonSerializable = false) {
  Object.defineProperty(obj, prop, {`,
      `shadow(obj, prop, value, nonSerializable = false) {
  if (typeof obj !== "function" && __pkUnsettled()) {
    return value;
  }
  Object.defineProperty(obj, prop, {`,
    ],
    ...['fieldObjects', '_parsedAnnotations'].map((v) => [`kept promise (${v})`, `shadow(this, "${v}", promise);`, `shadow(this, "${v}", __pkSettled(this, "${v}", promise));`]),
    [
      'kept promise (annotationGlobals)',
      `shadow(this, "annotationGlobals", AnnotationFactory.createGlobals(this.pdfManager));`,
      `shadow(this, "annotationGlobals", __pkSettled(this, "annotationGlobals", AnnotationFactory.createGlobals(this.pdfManager)));`,
    ],
    [
      'font start',
      `    font.loadedName = \`\${this.idFactory.getDocId()}_\${fontID}\`;`,
      `    font.loadedName = \`\${this.idFactory.getDocId()}_\${fontID}\`;
    const pkFontRefusals = __pk.refusals;`,
    ],
    [
      'font forgotten',
      `        font: new ErrorFont(reason?.message),
        dict: font
      }));
    });
    return promise;`,
      `        font: new ErrorFont(reason?.message),
        dict: font
      }));
    }).finally(() => {
      if (__pk.refusals !== pkFontRefusals) __pkForgetFont(this.fontCache, promise, font, fontRefIsRef, hash, descriptor);
    });
    return promise;`,
    ],
    [
      'picture not kept as failed',
      `      if (imageRef) {
        this.globalImageCache.addDecodeFailed(imageRef);
      }`,
      `      if (imageRef) {
        if (__pk.over || reason instanceof PdfkaroLimit) {
          this.globalImageCache._imageCache.remove(imageRef);
        } else {
          this.globalImageCache.addDecodeFailed(imageRef);
        }
      }`,
    ],
    [
      'profile refused',
      `              warn(\`ICCBased color space (\${cs[1]}): "\${ex}".\`);`,
      `              if (ex instanceof PdfkaroLimit) throw ex;
              warn(\`ICCBased color space (\${cs[1]}): "\${ex}".\`);`,
    ],
    [
      'layers refused',
      `      warn(\`Unable to read optional content config: \${ex}\`);`,
      `      if (ex instanceof PdfkaroLimit) throw ex;
      warn(\`Unable to read optional content config: \${ex}\`);`,
    ],
    [
      'layers asked',
      `    handler.on("GetOptionalContentConfig", function () {
      return pdfManager.ensureCatalog("optionalContentConfig");`,
      `    handler.on("GetOptionalContentConfig", function () {
      if (WorkerTasks.size === 0) __pkWindow(handler);
      return pdfManager.ensureCatalog("optionalContentConfig");`,
    ],
    [
      'annotations stop',
      `      for (const annotationRef of annots) {
        annotationPromises.push(AnnotationFactory.create(this.xref, annotationRef, annotationGlobals, this._localIdFactory, false, orphanFields, null, this.ref).catch(reason => {`,
      `      for (const annotationRef of annots) {
        if (__pk.over) break;
        annotationPromises.push(AnnotationFactory.create(this.xref, annotationRef, annotationGlobals, this._localIdFactory, false, orphanFields, null, this.ref).catch(reason => {`,
    ],
    [
      'window',
      `    function startWorkerTask(task) {
      WorkerTasks.add(task);`,
      `    function startWorkerTask(task) {
      if (WorkerTasks.size === 0) __pkWindow(handler);
      WorkerTasks.add(task);`,
    ],
    [
      'page asked',
      `      const page = await pdfManager.getPage(pageIndex);
      const [rotate, ref, userUnit, view] =`,
      `      if (WorkerTasks.size === 0) __pkWindow(handler);
      const page = await pdfManager.getPage(pageIndex);
      const [rotate, ref, userUnit, view] =`,
    ],
    [
      'document',
      `        pdfManagerArgs.source = data;
        return new LocalPdfManager(pdfManagerArgs);`,
      `        pdfManagerArgs.source = data;
        __pkWindow(handler);
        __pk.kept = 0;
        __pk.streams.clear();
        return new LocalPdfManager(pdfManagerArgs);`,
    ],
    [
      'drawing end',
      `.then(() => {
          sink.close();
        }, reason => {`,
      `.then(() => {
          if (__pk.over) { sink.error(new PdfkaroLimit()); return; }
          sink.close();
        }, reason => {`,
      2,
    ],
    [
      'annotations end',
      `        return await page.getAnnotationsData(handler, task, intent);`,
      `        const pkData = await page.getAnnotationsData(handler, task, intent);
        if (__pk.over) throw new PdfkaroLimit();
        return pkData;`,
    ],
    [
      // Not a bound (fix-page-tree-counts, owner's "Yes, ignore it", 7 Dec 2026): a file's linearization dictionary is
      // never read, so PDF.js reads the cross-reference table at the end, takes its page count from the catalog and never
      // takes /O as a page, as qpdf does. The site always gives PDF.js the whole file.
      'linearization ignored',
      `      linearization = Linearization.create(this.stream);`,
      `      linearization = null;`,
    ],
  ];
  return list.map(([name, find, replace, count = 1]) => ({ name: String(name), find: String(find), replace: String(replace), count: Number(count) }));
}

/** How many times `text` holds `part`, without overlaps. */
/** @param {string} text @param {string} part */
export function occurrences(text, part) {
  let count = 0;
  for (let at = text.indexOf(part); at >= 0; at = text.indexOf(part, at + part.length)) count++;
  return count;
}

/**
 * PDF.js's worker source with the guards added, for `bounds` (the default ones unless a test gives others). Throws,
 * naming the place, when any place is not found exactly its expected number of times; each place is found in the
 * source as the earlier places left it, in order.
 */
/**
 * @param {string} source
 * @param {Record<string, unknown>} [bounds]
 * @returns {string}
 */
export function guardPdfjsWorker(source, bounds = defaultBounds) {
  if (typeof source !== 'string') throw new Error('pdfjs-guard: the source must be text.');
  const version = /\* pdfjsVersion = ([0-9.]+)\n/.exec(source)?.[1];
  if (version !== pdfjsVersion) throw new Error(`pdfjs-guard: the places were written for PDF.js ${pdfjsVersion}, not ${version ?? 'an unknown version'}.`);
  let text = source;
  for (const place of places(checked(bounds))) {
    const found = occurrences(text, place.find);
    if (found !== place.count) throw new Error(`pdfjs-guard: place "${place.name}" found ${found} times, expected ${place.count}.`);
    text = text.split(place.find).join(place.replace);
  }
  return text;
}
