// Redact PDF (add-picture-tools, design decisions 2 and 3): hides what the visitor put black boxes on, so that it is
// gone from the new file and not only covered.
//
// Each page with a box is drawn by PDF.js as a reader shows it, at 200 pixels to the inch, the boxes are painted solid
// black into the drawn pixels and read back, and only then is the picture saved. That JPG replaces the whole page: its
// text, fonts, pictures, links, comments and fields are not in the new file. The rest of the file is planned from
// nothing (src/engines/kept-pages.ts): a page without a box keeps its drawing with only the resources that drawing
// uses, and its web links, while its fields and comments are drawn into it. The document's details, bookmarks, tags,
// attached files, form, scripts, page names and saved thumbnails are left out, as any of them can repeat a hidden word.
// A page that cannot be read with certainty is turned into a picture too, never kept as it was.
//
// The new file has no password and no restrictions (13 Nov 2026), and is written afresh, so no earlier saved version
// is in it. What the visitor placed is checked before the file is read, and never goes into an error.

import { boxOnPage, coveredStreams, type Rect } from '../covered';
import { planKept, readNames, settleKinds } from '../kept-pages';
import { inspectPdf } from '../inspect';
import { PackAllowance } from '../pack';
import { expectWalkedPage } from '../page-tree';
import { pageUpdateWriter, pdfNumber, readPages, sizeLimit, writePageUpdate, type PageRead } from '../pages';
import { acceptedPlacements, fitPlace, PlacementRefused } from '../places';
import { freshQpdf, passwordFrom, plainCopy } from '../plain';
import { readRawStreams, type Dict } from '../qpdf-json';
import { maxImagePixels, openDocument } from '../thumbnail';
import type { Engine, EngineModule, EngineTools, Inspector } from '../types';
import type { Fflate } from '../zlib';
import type { Place } from '../../widget/option-values';
import { OutputTooLarge } from '../../widget/zip-limits';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf', 'fflate', 'pdfjs'] };

type Options = { passwords?: unknown; places?: unknown };

/** 200 pixels to the inch, from PDF's 72 points to the inch. */
export const pictureScale = 200 / 72;
/** The quality each page's JPG is saved at, from 0 to 1. */
export const jpegQuality = 0.9;
/** The most the page pictures may add up to: they are held until the file is written. */
export const maxPicturesBytes = 256 * 1024 * 1024;

/** The limits a run keeps to; tests pass small ones. */
export type Limits = { maxPixels: number; maxPicturesBytes: number };
const defaults: Limits = { maxPixels: maxImagePixels, maxPicturesBytes };

type Painter = {
  save(): void;
  restore(): void;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  globalAlpha: number;
  globalCompositeOperation: string;
  fillStyle: unknown;
  fillRect(x: number, y: number, width: number, height: number): void;
  getImageData(x: number, y: number, width: number, height: number): { data: Uint8ClampedArray };
};

/**
 * Paints each place solid black onto a drawn page, grown outwards to whole pixels, then reads the pixels back: one that
 * is not black ends the job, so no picture with an uncovered box can ever be saved. Exported for the unit test.
 */
export function paintBlack(context: Painter, size: { width: number; height: number }, places: readonly Place[], page: { width: number; height: number }): void {
  const boxes = places.map((place) => {
    const left = Math.max(0, Math.floor((place.left / 100 / page.width) * size.width));
    const top = Math.max(0, Math.floor((place.top / 100 / page.height) * size.height));
    const right = Math.min(size.width, Math.ceil(((place.left + place.width) / 100 / page.width) * size.width));
    const bottom = Math.min(size.height, Math.ceil(((place.top + place.height) / 100 / page.height) * size.height));
    if (!(right > left) || !(bottom > top)) throw new PlacementRefused();
    return { left, top, width: right - left, height: bottom - top };
  });
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = 1;
  context.globalCompositeOperation = 'source-over';
  context.fillStyle = '#000000';
  for (const { left, top, width, height } of boxes) context.fillRect(left, top, width, height);
  context.restore();
  for (const { left, top, width, height } of boxes) {
    // In strips, so a box over a whole page is never held twice.
    for (let from = 0; from < height; from += 256) {
      const { data } = context.getImageData(left, top + from, width, Math.min(256, height - from));
      const words = new Uint32Array(data.buffer, data.byteOffset, data.byteLength >> 2);
      // Black and opaque, whichever way the machine orders bytes: only the last byte of the four is set.
      const black = new Uint32Array(new Uint8Array([0, 0, 0, 255]).buffer)[0]!;
      for (const word of words) if (word !== black) throw new Error('A box was not painted black.');
    }
  }
}

/** The engine, with the limits given; tests pass small ones. */
export function makeRun(limits: Partial<Limits> = {}): Engine<Options> {
  const { maxPixels, maxPicturesBytes: most } = { ...defaults, ...limits };
  return async (files, options, onProgress, tools) => {
    const file = files[0];
    if (!file || files.length !== 1) throw new Error('Redact PDF takes one file.');
    const places = acceptedPlacements('redact-pdf', 'places', options.places);
    if (places === undefined) throw new PlacementRefused();
    onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
    const source: { plain?: Uint8Array } = { plain: (await plainCopy(tools, file, passwordFrom(options))).plain };
    const allowance = new PackAllowance(file.length);

    const boxed = new Map<number, Place[]>();
    for (const place of places) {
      const list = boxed.get(place.page - 1);
      if (list) list.push(place);
      else boxed.set(place.page - 1, [place]);
    }
    const planned = await plan(tools, source.plain!, boxed);
    const { pages } = planned;
    // Only a crafted message names a page the file does not have, or a place outside it.
    for (const [index, list] of boxed) {
      const page = pages[index];
      if (!page) throw new PlacementRefused();
      boxed.set(index, list.map((place) => fitPlace(place, page.place)));
    }
    const drawn = [...new Set([...boxed.keys(), ...planned.unsure])].sort((a, b) => a - b);

    // --- Every page to be replaced, as a picture.
    const pictures: { index: number; bytes: Uint8Array; width: number; height: number }[] = [];
    let total = 0;
    const doc = await openDocument(source.plain!.slice(), undefined, tools);
    try {
      if (doc.pages !== pages.length) throw new Error('The pages could not be read.');
      for (const index of drawn) {
        const page = pages[index]!;
        const boxes = boxed.get(index) ?? [];
        await expectWalkedPage(doc, index + 1, planned.ids);
        // The visitor placed the boxes on the page as PDF.js shows it; both readings must agree on its size.
        const shown = await doc.size(index + 1);
        if (Math.abs(shown.width - page.place.width) > 0.5 || Math.abs(shown.height - page.place.height) > 0.5) throw new Error('A page could not be placed.');
        const { bytes, width, height } = await doc.draw(index + 1, {
          scale: pictureScale,
          maxPixels,
          format: 'jpg',
          quality: jpegQuality,
          over: (made, size) => paintBlack(made.context as Painter, size, boxes, shown),
        });
        total += bytes.length;
        if (total > most) throw new OutputTooLarge(most);
        pictures.push({ index, bytes, width, height });
        onProgress({ stage: 'working', unit: 'page', done: pictures.length, total: drawn.length, writesAfter: true });
      }
    } finally {
      await doc.close().catch(() => {});
    }

    // --- The new file.
    const limit = sizeLimit(source.plain!.byteLength, pages.length) + total;
    const qpdf = await freshQpdf(tools, source.plain!);
    delete source.plain;
    const update = pageUpdateWriter(qpdf, planned.next + 2 * pictures.length, limit);
    update.trailer(planned.trailer);
    for (const [id, entry] of planned.entries) update.entry(id, entry);
    planned.entries.clear();
    qpdf.mkdir('/pictures');
    let next = planned.next;
    for (const [at, picture] of pictures.entries()) {
      const { id, place } = pages[picture.index]!;
      const datafile = `/pictures/${at}`;
      qpdf.write(datafile, picture.bytes);
      picture.bytes = new Uint8Array(0);
      const imageId = `${next++} 0 R`;
      const contentId = `${next++} 0 R`;
      const [width, height] = [place.width / place.unit, place.height / place.unit];
      const dict: Dict = {
        '/Type': '/XObject',
        '/Subtype': '/Image',
        '/Width': picture.width,
        '/Height': picture.height,
        '/ColorSpace': '/DeviceRGB',
        '/BitsPerComponent': 8,
        '/Filter': '/DCTDecode',
      };
      update.entry(imageId, { stream: { dict, datafile } });
      update.entry(contentId, { stream: { dict: {}, data: btoa(`q ${pdfNumber(width)} 0 0 ${pdfNumber(height)} 0 0 cm /Page Do Q\n`) } });
      update.entry(id, {
        value: {
          '/Type': '/Page',
          '/Parent': planned.root,
          '/MediaBox': [0, 0, width, height],
          ...(place.unit !== 1 ? { '/UserUnit': place.unit } : {}),
          '/Resources': { '/XObject': { '/Page': imageId } },
          '/Contents': contentId,
        },
      });
    }
    update.close();
    // The pages fill the bar to 0.8; qpdf's write is reported from 75% and held at 95% until the check is done.
    const output = writePageUpdate(qpdf, limit, allowance, (percent) => onProgress({ stage: 'writing', percent: Math.min(75 + percent / 5, 95) }));
    onProgress({ stage: 'writing', percent: 100 });
    return [output];
  };
}

/** What stays of the file, with everything it needs of the old one read and let go. */
async function plan(tools: EngineTools, plain: Uint8Array, boxed: ReadonlyMap<number, readonly Place[]>) {
  const kept = (index: number) => !boxed.has(index);
  const { max, pages, objects, trailer } = await readPages(tools, plain, { objects: true });
  const fflate = (await tools.fflate!()) as Fflate;
  const readRaw = (batches: string[][]) => readRawStreams(() => freshQpdf(tools, plain), [], batches);
  const boxes = new Map<number, Rect[]>();
  for (const [index, places] of boxed) if (pages[index]) boxes.set(index, places.map((place) => boxOnPage(place, pages[index]!.place)));
  settleKinds(objects!);
  const names = await readNames(pages, kept, objects!, readRaw, fflate.Inflate);
  const covered = await coveredStreams(pages, boxes, objects!, readRaw, fflate.Inflate, names);
  const { entries, unsure, root, trailer: newTrailer, next } = planKept(pages, kept, objects!, trailer, max, names, covered);
  const places: Pick<PageRead, 'id' | 'place'>[] = pages.map(({ id, place }) => ({ id, place }));
  return { pages: places, ids: pages.map((page) => page.id), entries, unsure, root, trailer: newTrailer, next };
}

export const run: Engine<Options> = makeRun();

export const inspect: Inspector = inspectPdf;
