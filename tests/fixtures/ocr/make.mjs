// Makes scan.pdf, the scan the OCR tool's browser tests use (add-ocr). Run by hand: node tests/fixtures/ocr/make.mjs
// Page 1 is a picture of a page with a heading and two lines, with no text; page 2 is the same picture
// with a real page number typed on it, so it already has text; page 3 is blank. The letters are PDF.js's own drawing of
// Helvetica, so the picture does not depend on the fonts of the machine it is made on.

import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { PDFDocument } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const typed = await PDFDocument.create({ updateMetadata: false });
const page = typed.addPage([420, 595]);
page.drawText('Meeting notes', { x: 40, y: 530, size: 20 });
page.drawText('The harbour bridge opens on Tuesday.', { x: 40, y: 490, size: 13 });
page.drawText('Bring the green folder and two copies.', { x: 40, y: 465, size: 13 });

const fonts = `${dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))}/standard_fonts/`;
const doc = await getDocument({ data: await typed.save(), standardFontDataUrl: fonts, disableFontFace: true, useSystemFonts: false }).promise;
const viewport = (await doc.getPage(1)).getViewport({ scale: 150 / 72 });
const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
const context = canvas.getContext('2d');
context.fillStyle = 'white';
context.fillRect(0, 0, canvas.width, canvas.height);
await (await doc.getPage(1)).render({ canvasContext: context, viewport, canvas }).promise;
await doc.loadingTask.destroy();

const scan = await PDFDocument.create({ updateMetadata: false });
const picture = await scan.embedPng(canvas.toBuffer('image/png'));
scan.addPage([420, 595]).drawImage(picture, { x: 0, y: 0, width: 420, height: 595 });
const numbered = scan.addPage([420, 595]);
numbered.drawImage(picture, { x: 0, y: 0, width: 420, height: 595 });
numbered.drawText('2', { x: 205, y: 20, size: 10 });
scan.addPage([420, 595]);
writeFileSync(new URL('scan.pdf', import.meta.url), await scan.save());
