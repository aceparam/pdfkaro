// Forms made for Fill a form's browser tests, as the unit tests make theirs: a form of many one-line fields, a form
// made with XFA alone, and the same written once to a file outside the repo, for tests that pick files by path
// (uniform-requests.spec.ts).

import { existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument, PDFHexString, PDFName, PDFString } from '@cantoo/pdf-lib';

/** A form of `count` one-line text fields `f1`, `f2`, …, 40 to a page, each its own field with no drawing, in WinAnsi Helvetica. */
export async function manyFields(count: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const context = doc.context;
  const helv = context.register(context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }));
  const fields = [];
  for (let start = 0; start < count; start += 40) {
    const page = doc.addPage([400, 820]);
    const annots = [];
    for (let at = start; at < Math.min(count, start + 40); at++) {
      const y = 800 - (at - start) * 20;
      const ref = context.register(context.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFString.of(`f${at + 1}`), DA: PDFString.of('/Helv 10 Tf 0 g'), Rect: [20, y - 16, 220, y], P: page.ref, F: 4 }));
      annots.push(ref);
      fields.push(ref);
    }
    page.node.set(PDFName.of('Annots'), context.obj(annots));
  }
  doc.catalog.set(PDFName.of('AcroForm'), context.obj({ Fields: fields, DR: { Font: { Helv: helv } } }));
  return doc.save({ useObjectStreams: false });
}

/** A form made with XFA alone: no field on any page, its XFA data holding `SECRET-xfa-only`. */
export async function xfaOnly(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([400, 400]);
  const xfa = doc.context.register(doc.context.stream('<xdp:xdp><SECRET-xfa-only/></xdp:xdp>'));
  doc.catalog.set(PDFName.of('AcroForm'), doc.context.obj({ Fields: [], XFA: xfa }));
  return doc.save({ useObjectStreams: false });
}

/** Writes a made form once to a file outside the repo and gives its path. */
export async function madeFile(name: string, make: () => Promise<Uint8Array>): Promise<string> {
  const path = join(tmpdir(), name);
  if (!existsSync(path)) writeFileSync(path, await make());
  return path;
}

/**
 * A form at the page check's limits, every word emoji (add-form-fields' worst case, "As built"): 1,960 one-line text
 * fields with a 200-emoji tooltip and a 1,000-emoji value (`/MaxLen 1000`), and 40 radio groups of 500 buttons whose
 * `/Opt` words are 200 emoji each, so 20,000 choices; 50 fields to a page.
 */
export async function emojiLimitForm(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const context = doc.context;
  const helv = context.register(context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }));
  const emoji = (count: number, seed: number) => String.fromCodePoint(...Array.from({ length: count }, (_, at) => 0x1f600 + ((at + seed) % 64)));
  const on = context.register(context.stream('0 g 2 2 10 10 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 14, 14] }));
  const off = context.register(context.stream('', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 14, 14] }));
  const fields = [];
  let page = doc.addPage([400, 820]);
  let annots: ReturnType<typeof context.register>[] = [];
  let onPage = 0;
  const nextPage = () => {
    page.node.set(PDFName.of('Annots'), context.obj(annots));
    page = doc.addPage([400, 820]);
    annots = [];
    onPage = 0;
  };
  for (let at = 0; at < 1960; at++) {
    if (onPage === 50) nextPage();
    const ref = context.register(
      context.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFString.of(`t${at}`), TU: PDFHexString.fromText(emoji(200, at)), V: PDFHexString.fromText(emoji(1000, at + 7)), MaxLen: 1000, DA: PDFString.of('/Helv 10 Tf 0 g'), Rect: [20, 800 - onPage * 16, 220, 814 - onPage * 16], P: page.ref, F: 4 }),
    );
    annots.push(ref);
    fields.push(ref);
    onPage += 1;
  }
  for (let group = 0; group < 40; group++) {
    if (onPage > 0) nextPage();
    const parent = context.nextRef();
    const kids = [];
    for (let at = 0; at < 500; at++) {
      const kid = context.register(context.obj({ Type: 'Annot', Subtype: 'Widget', Parent: parent, Rect: [20, 20, 30, 30], P: page.ref, F: 4, AS: PDFName.of('Off'), AP: { N: { [`c${at}`]: on, Off: off } } }));
      kids.push(kid);
      annots.push(kid);
    }
    context.assign(parent, context.obj({ FT: 'Btn', Ff: (1 << 15) | (1 << 14), T: PDFString.of(`r${group}`), Kids: kids, Opt: Array.from({ length: 500 }, (_, at) => PDFHexString.fromText(emoji(200, group * 500 + at))) }));
    fields.push(parent);
    onPage = 1;
  }
  page.node.set(PDFName.of('Annots'), context.obj(annots));
  doc.catalog.set(PDFName.of('AcroForm'), context.obj({ Fields: fields, DR: { Font: { Helv: helv } } }));
  return doc.save({ useObjectStreams: false });
}
