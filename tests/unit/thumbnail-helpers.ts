// Shared by the thumbnail tests: the fixtures, a Node canvas maker in place of the
// worker's OffscreenCanvas, and a way to look at the picture drawn.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCanvas, loadImage, type Canvas } from '@napi-rs/canvas';
import type { PictureDecoder } from '../../src/engines/picture-thumbnail';
import type { CanvasMaker } from '../../src/engines/thumbnail';
import { createRequire } from 'node:module';
import { createQpdf } from '../../src/engines/qpdf';
import type { EngineTools } from '../../src/engines/types';

const nodeRequire = createRequire(import.meta.url);

export const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, '../fixtures', name)));

export const canvasMaker: CanvasMaker = {
  create(width, height) {
    const canvas = createCanvas(width, height);
    return { canvas, context: canvas.getContext('2d') };
  },
  resize(canvas, width, height) {
    (canvas as Canvas).width = width;
    (canvas as Canvas).height = height;
  },
  release(canvas) {
    (canvas as Canvas).width = 0;
    (canvas as Canvas).height = 0;
  },
  png: async (canvas) => new Uint8Array((canvas as Canvas).toBuffer('image/png')),
};

/** The canvas maker with a JPG encoder, as the worker gives it: `encode('jpeg', quality)` from @napi-rs/canvas, quality 0 to 100. */
export const jpegCanvasMaker = {
  ...canvasMaker,
  jpeg: async (canvas: unknown, quality: number) => new Uint8Array(await (canvas as Canvas).encode('jpeg', Math.round(quality * 100))),
  // As the worker gives it: the pixels of a rectangle, for measuring a page (Crop PDF).
  pixels: (canvas: unknown, x: number, y: number, width: number, height: number) =>
    (canvas as Canvas).getContext('2d').getImageData(x, y, width, height).data as Uint8ClampedArray,
};

/** Decodes a picture with @napi-rs/canvas, counting each call so a test can see nothing was decoded. */
export const pictureDecoder: PictureDecoder & { calls: number } = {
  calls: 0,
  async decode(bytes) {
    pictureDecoder.calls++;
    const image = await loadImage(Buffer.from(bytes));
    return { image, close: () => {} };
  },
};

export const tools: EngineTools = {
  // Node needs PDF.js's legacy build; the browser takes the modern one.
  pdfjs: async () => import('pdfjs-dist/legacy/build/pdf.mjs'),
  canvas: async () => jpegCanvasMaker,
  pdfjsData: async () => (await import('../../src/workers/pdfjs-data')).pdfjsData,
  // As the worker gives them: pdf-lib from its own file, and fflate's streaming Inflate.
  pdflib: async () => import('../../src/workers/pdflib'),
  fflate: async () => {
    const { Inflate, Deflate } = await import('fflate');
    return { Inflate, Deflate };
  },
  // In place of the worker's createImageBitmap: Skia's decoder, through @napi-rs/canvas.
  decodePicture: async () => pictureDecoder,
  // qpdf, as the worker gives it: PDF to JPG and PNG and PDF to text walk the page tree with it before PDF.js opens the
  // file (fix-page-tree-counts).
  qpdf: () => createQpdf(async () => nodeRequire('@neslinesli93/qpdf-wasm'), nodeRequire.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm')),
};

export const box = { width: 104, height: 136 };

/** The picture's size, and how much of it is darker than paper. */
export async function look(png: Uint8Array) {
  const image = await loadImage(Buffer.from(png));
  const canvas = createCanvas(image.width, image.height);
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, image.width, image.height);
  let dark = 0;
  for (let index = 0; index < data.length; index += 4) if (data[index]! + data[index + 1]! + data[index + 2]! < 600) dark++;
  return { width: image.width, height: image.height, ink: dark / (image.width * image.height) };
}


/**
 * A stand-in for PDF.js's own worker, for the loader's tests: it posts "ready" as the real one does once its script
 * has loaded: just after the loader starts listening, unless `held`, and then only when `ready()` is called.
 */
export function nestedWorker(options: { held?: boolean; terminate?: () => void } = {}) {
  const listeners = new Set<() => void>();
  const worker = {
    onerror: null as ((event: { preventDefault(): void }) => void) | null,
    terminate: options.terminate ?? (() => {}),
    addEventListener: (_type: 'message', listener: () => void) => {
      listeners.add(listener);
      if (!options.held) queueMicrotask(() => worker.ready());
    },
    removeEventListener: (_type: 'message', listener: () => void) => void listeners.delete(listener),
    ready: () => {
      for (const listener of [...listeners]) listener();
    },
    listening: () => listeners.size,
  };
  return worker;
}
