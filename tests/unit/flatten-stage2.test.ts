// Flatten PDF: the stage 2 review's findings (add-flatten-pdf, design "As built", stage 2), each written as a failing
// test before its fix. Work qpdf does in proportion to resource names, radio kids and existing field drawings is
// bounded before qpdf runs; out-of-memory errors pass through the read; a check box's shown state is kept; long
// arrays do not overflow the stack; tags lose what pointed at removed objects.

import { deflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { inspect, judgeFile, limits, makeInspect, makeRun, plan, refusedSentence } from '../../src/engines/tools/flatten-pdf';
import { measureDrawings, resolverFor } from '../../src/engines/fields';
import { readPdf } from '../../src/engines/inspect';
import { readPages } from '../../src/engines/pages';
import { plainCopy } from '../../src/engines/plain';
import { dictionaries, pdf, picture, redPixels, stream } from './resize-helpers';
import {
  decodedText,
  deepKids,
  deepTreeForm,
  directWidgets,
  fieldsFile,
  flatten,
  inlineParents,
  form,
  holds,
  longParents,
  look,
  namedResources,
  nestedNamesForm,
  drawnFieldsForm,
  copyForm,
  drMergeForm,
  orphanWidgets,
  pageResourcesForm,
  parentLoop,
  pdfBytes,
  planOf,
  radioFanOut,
  sharedCommentForm,
  sharedFontForm,
  sharedJunkResources,
  sharedList,
  sharedLongName,
  sharedPageFonts,
  sharedPageResources,
  textWidget,
  tools,
  zeros,
} from './flatten-helpers';
import { qpdfOn, recordingTools } from './stamp-helpers';
import { predictorForm } from './flatten-files';
import type { Qpdf } from '../../src/engines/qpdf';
import type { EngineTools } from '../../src/engines/types';
import { splitWalked } from '../../src/workers/worker-core';

// ---------------------------------------------------------------------------
// Turning a file away, timed against a reference timed in the same test (the follow-up of CLAUDE.md entries 50 and
// 53). Fixed limits failed in CI under full parallel load though nothing was wrong ("an indirect string" took 2,206 ms
// against 2,000), because most of a turn-away is fixed work every file pays in proportion to its bytes: qpdf's plain
// copy, reading the pages, and the one qpdf `judgeFile` always starts. The reference is exactly those steps on the same
// bytes, every step the read and the job take before turning the file away except `plan`, so it cannot grow with a
// slower plan, which is what these checks guard.

/** Every step the read (`withRead`, which first asks qpdf for the page count) or the job takes on `bytes` before turning it away, except `plan`; in ms. */
async function referenceMs(bytes: Uint8Array, given: EngineTools, withRead: boolean): Promise<number> {
  const started = performance.now();
  if (withRead) expect((await readPdf(bytes, undefined, given)).outcome.kind).toBe('ready');
  const { plain } = await plainCopy(given, bytes, undefined);
  const read = await readPages(given, plain, { objects: true, numbers: true });
  expect(await measureDrawings(given, plain, [], limits.textWork, resolverFor(read), read.longestNumber)).toBeInstanceOf(Map);
  return performance.now() - started;
}

// `turned away <= slope × reference + allowance`, the shortest of two rounds of each, each round timing the reference
// and the turn-away back to back, so a pause from other test files on a loaded machine does not decide the result.
// Alone, a turn-away takes about 1.0 to 1.1 times its reference (the plan is a few ms to a few hundred). The
// mutations recorded with each check below (a plan that counts every widget or name before judging, the weigher or
// the name memo removed) take several times their reference.
const turnAwaySlope = 1.5;
const turnAwayAllowance = 200;
// A ceiling on the shared work as well: a later change that slowed a step every case pays (the plain copy, reading the
// pages) would slow the reference as much as the turn-away, so the ratio alone would not see it. 10 s is about four
// times the slowest CI reading of the old 2 s checks (2,206 ms) and under these shapes' cost before their bounds (11.6 s
// to 90.6 s, recorded with each check).
const turnAwayCeiling = 10_000;

/** Holds a timed turn-away to its reference and to the ceiling, naming both in the test output. */
function expectWithinReference(label: string, step: string, turnedAwayMs: number, reference: number): void {
  console.log(`${label}, ${step}: turned away in ${turnedAwayMs.toFixed(0)} ms, reference ${reference.toFixed(0)} ms`);
  expect(turnedAwayMs, `${label}, ${step}`).toBeLessThanOrEqual(turnAwaySlope * reference + turnAwayAllowance);
  expect(reference, `${label}, ${step}: reference`).toBeLessThan(turnAwayCeiling);
  expect(turnedAwayMs, `${label}, ${step}`).toBeLessThan(turnAwayCeiling);
}

describe('qpdf work bounded before it runs', { timeout: 300_000 }, () => {
  it('counts resource names once per dictionary: entries × names on flattened pages at most 20,000,000', async () => {
    expect(limits.nameWork).toBe(20_000_000);
    expect(await planOf(namedResources(1, 1000, 20_000))).toMatchObject({ kind: 'flatten' });
    expect(await planOf(namedResources(1, 1000, 20_001))).toEqual({ kind: 'doubt', doubt: 'name-work' });
  });

  it('counts the names of every flattened page, shared or not, against 1,000,000 in all', async () => {
    expect(limits.resourceNames).toBe(1_000_000);
    // 50 pages sharing one indirect /Resources of 20,000 names: qpdf also copies it onto every page, so the page-copy
    // bound (fix-flatten-font-lookup, stage 2 round 2) turns it away; the names are checked with that bound lifted.
    expect(await planOf(namedResources(50, 1, 20_000))).toEqual({ kind: 'doubt', doubt: 'page-copies' });
    const names = { ...limits, pageCopies: Infinity };
    expect(await planOf(namedResources(50, 1, 20_000), names)).toMatchObject({ kind: 'flatten' });
    expect(await planOf(namedResources(50, 1, 20_001), names)).toEqual({ kind: 'doubt', doubt: 'resource-names' });
    expect(await planOf(namedResources(50, 1, 20_001, false))).toEqual({ kind: 'doubt', doubt: 'resource-names' });
  });

  it('counts a radio group\'s kids for every widget entry that reaches it, against 20,000,000', async () => {
    expect(limits.radioWork).toBe(20_000_000);
    expect(await planOf(radioFanOut(20_000, 1000))).toMatchObject({ kind: 'flatten' });
    expect(await planOf(radioFanOut(20_001, 1000))).toEqual({ kind: 'doubt', doubt: 'radio-work' });
  });

  const withDrawing = (body: Buffer, filter: string) =>
    pdfBytes([
      '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R] /DR << /Font << /Helv 4 0 R >> >> /DA (/Helv 0 Tf 0 g) /NeedAppearances true >> >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 5 0 R /Annots [6 0 R] >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      stream('BT ET'),
      '<< /Type /Annot /Subtype /Widget /FT /Tx /T (f) /V (hi) /DA (/Helv 12 Tf 0 g) /Rect [20 20 200 44] /P 3 0 R /F 4 /AP << /N 7 0 R >> >>',
      Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Form /BBox [0 0 180 24] ${filter} /Length ${body.length} >>\nstream\n`, 'latin1'), body, Buffer.from('\nendstream', 'latin1')]),
    ]);

  it('counts the most a field drawing qpdf redraws can unpack to into the text work, and turns away a bomb', async () => {
    const small = deflateSync(Buffer.from('0 g 0 0 10 10 re f'));
    expect(await planOf(withDrawing(small, '/Filter /FlateDecode'))).toMatchObject({ kind: 'flatten' });
    const bomb = deflateSync(Buffer.alloc(100 * 1024 * 1024, '0 g\n'), { level: 9 });
    expect(bomb.length * 1032).toBeGreaterThan(limits.textWork);
    expect(await planOf(withDrawing(bomb, '/Filter /FlateDecode'))).toEqual({ kind: 'doubt', doubt: 'text-work' });
    const plain = Buffer.alloc(33 * 1024 * 1024, ' ');
    expect(await planOf(withDrawing(plain, ''))).toEqual({ kind: 'doubt', doubt: 'text-work' });
    // A filter qpdf's plain copy leaves as it is (it unpacks ASCII and LZW filters and packs them again as Flate).
    expect(await planOf(withDrawing(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), '/Filter /DCTDecode'))).toEqual({ kind: 'doubt', doubt: 'widget' });
  });
});

describe('the read lets running out of memory through', { timeout: 120_000 }, () => {
  it('rethrows an out-of-memory error from the plain copy and from the page read', async () => {
    const oom = () => new RangeError('Array buffer allocation failed');
    for (const failAt of [2, 4]) {
      let calls = 0;
      const stub = { ...tools, qpdf: async () => (++calls >= failAt ? Promise.reject(oom()) : tools.qpdf!()) };
      const read = makeInspect()(form([textWidget('/V (a)')], { annots: '6 0 R', fields: '6 0 R' }), undefined, stub);
      await expect(read, `failing at qpdf ${failAt}`).rejects.toThrow('Array buffer allocation failed');
    }
  });
});

describe('a check box keeps the state it shows', { timeout: 60_000 }, () => {
  it('turns away a check box whose /V would choose another state than its /AS when fields are drawn', async () => {
    const box = (v: string, as: string) =>
      form(
        [`<< /Type /Annot /Subtype /Widget /FT /Btn /T (c) /V ${v} /AS ${as} /Rect [20 20 40 40] /P 3 0 R /F 4 /AP << /N << /Yes 7 0 R /Off 8 0 R >> >> >>`, look(), look('1 1 1')],
        { annots: '6 0 R', fields: '6 0 R' },
      );
    expect(await planOf(box('/Yes', '/Off'))).toEqual({ kind: 'doubt', doubt: 'widget' });
    expect(await planOf(box('/Off', '/Yes'))).toEqual({ kind: 'doubt', doubt: 'widget' });
    expect(await planOf(box('/Yes', '/Yes'))).toMatchObject({ kind: 'flatten' });
    expect(await planOf(box('/Off', '/Off'))).toMatchObject({ kind: 'flatten' });
  });
});

describe('long arrays in kept objects', { timeout: 120_000 }, () => {
  it('cleans up a file whose kept object holds an array of 200,000 items', async () => {
    const nums = Array.from({ length: 200_000 }, (_, n) => (n % 2 ? '8 0 R' : String(n))).join(' ');
    const bytes = pdf([
      '<< /Type /Catalog /Pages 2 0 R /StructTreeRoot 7 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Annots [4 0 R] >>',
      '<< /Type /Annot /Subtype /Square /Rect [10 10 110 30] /F 4 /AP << /N 5 0 R >> >>',
      look(),
      `<< /Nums [${nums}] >>`,
      '<< /Type /StructTreeRoot /ParentTree 6 0 R /K 8 0 R >>',
      '<< /S /P /P 7 0 R >>',
    ]);
    expect((await flatten(bytes)).outputs).toHaveLength(1);
  });
});

describe('tags after flattening', { timeout: 120_000 }, () => {
  it('drops pointers to any object that is not a kept annotation, nulls parent fields, and clears a mixed tag\'s descriptions', async () => {
    // 6 the parent field (name and tooltip marked), 7 its widget, 8 a drawn square, 9 a kept link,
    // 10 a tag pointing at the widget and at the link with alternate text, 11 the tree root, 12 an OBJR to a missing object.
    const bytes = form(
      [
        '<< /T (SECRET-PARENT-NAME) /TU (SECRET-PARENT-TOOLTIP) /FT /Tx /Kids [7 0 R] >>',
        '<< /Type /Annot /Subtype /Widget /Parent 6 0 R /V (a) /Rect [20 20 200 44] /P 3 0 R /F 4 /AP << /N 8 0 R >> >>',
        look('0 0 0'),
        '<< /Type /Annot /Subtype /Link /Rect [0 0 10 10] /P 3 0 R /A << /S /URI /URI (https://example.org/) >> >>',
        '<< /Type /StructElem /S /P /P 11 0 R /Alt (SECRET-MIXED-ALT) /ActualText (SECRET-MIXED-ACTUAL) /K [<< /Type /OBJR /Obj 7 0 R >> << /Type /OBJR /Obj 9 0 R >> 12 0 R] >>',
        '<< /Type /StructTreeRoot /K [10 0 R] >>',
        '<< /Type /OBJR /Obj 99 0 R >>',
      ],
      { annots: '7 0 R 9 0 R', fields: '6 0 R', need: false, catalog: '/StructTreeRoot 11 0 R' },
    );
    const { output } = await flatten(bytes);
    const text = await decodedText(output!);
    for (const marker of ['SECRET-PARENT-NAME', 'SECRET-PARENT-TOOLTIP', 'SECRET-MIXED-ALT', 'SECRET-MIXED-ACTUAL']) expect(holds(text, marker), marker).toBe(false);
    // The link's pointer stays; the widget's and the missing object's go.
    expect((text.match(/\/Type \/OBJR/g) ?? []).length).toBe(1);
  });
});

describe('layers', { timeout: 120_000 }, () => {
  /**
   * A page with layers A (7) and B (8), `off` naming those turned off, and one red square (4) whose /OC and /AP are
   * given; its drawing (5) carries `drawingOc` when set.
   */
  const layered = (options: { off: string; annotOc: string; drawingOc?: string; ap?: string; extra?: string; objects?: string[] }) =>
    pdf([
      `<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [7 0 R 8 0 R] /D << /OFF [${options.off}] >> >> >>`,
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Annots [4 0 R] >>',
      `<< /Type /Annot /Subtype /Square /Rect [50 50 150 70] /F 4 /OC ${options.annotOc} /AP ${options.ap ?? '<< /N 5 0 R >>'} ${options.extra ?? ''} >>`,
      stream('1 0 0 rg 0 0 100 20 re f', `/Type /XObject /Subtype /Form /BBox [0 0 100 20] ${options.drawingOc ? `/OC ${options.drawingOc}` : ''}`),
      stream('0 0 1 rg 0 0 100 20 re f', '/Type /XObject /Subtype /Form /BBox [0 0 100 20]'),
      '<< /Type /OCG /Name (A) >>',
      '<< /Type /OCG /Name (B) >>',
      ...(options.objects ?? []),
    ]);
  const square = (x: number, y: number) => x >= 50 && x < 150 && y >= 230 && y < 250;
  const redAt = async (bytes: Uint8Array) => redPixels(await picture(bytes, 1, 1), square);

  it('combines the annotation\'s layer and its drawing\'s own, different layer with /AllOn: hidden when either is off, shown when both are on', async () => {
    const both = layered({ off: '8 0 R', annotOc: '7 0 R', drawingOc: '8 0 R' });
    const read = await planOf(both);
    expect(read).toMatchObject({ kind: 'flatten', wrappers: [{ oc: { '/Type': '/OCMD', '/P': '/AllOn' } }] });
    expect(await redAt((await flatten(both)).output!)).toBe(0);
    const on = layered({ off: '', annotOc: '7 0 R', drawingOc: '8 0 R' });
    expect(await redAt((await flatten(on)).output!)).toBeGreaterThan(1000);
  });

  it('turns away a layered annotation when one of the two layers is not a plain layer group', async () => {
    const mixed = layered({ off: '', annotOc: '9 0 R', drawingOc: '8 0 R', objects: ['<< /Type /OCMD /OCGs [7 0 R] /P /AnyOn >>'] });
    expect(await planOf(mixed)).toEqual({ kind: 'doubt', doubt: 'layer' });
  });

  it('wraps the state a layered annotation shows (/AS) when its drawing is a dictionary of states, hidden with its layer off', async () => {
    const states = layered({ off: '7 0 R', annotOc: '7 0 R', ap: '<< /N << /On 5 0 R /Off 6 0 R >> >>', extra: '/AS /On' });
    expect(await planOf(states)).toMatchObject({ kind: 'flatten', wrappers: [{ state: '/On' }] });
    expect(await redAt((await flatten(states)).output!)).toBe(0);
    const shown = layered({ off: '', annotOc: '7 0 R', ap: '<< /N << /On 5 0 R /Off 6 0 R >> >>', extra: '/AS /On' });
    expect(await redAt((await flatten(shown)).output!)).toBeGreaterThan(1000);
  });

  it('turns away a widget in a layer when qpdf would draw fields again', async () => {
    const bytes = form([textWidget('/V (a) /OC 8 0 R /AP << /N 7 0 R >>'), look(), '<< /Type /OCG /Name (A) >>'], { annots: '6 0 R', fields: '6 0 R' });
    expect(await planOf(bytes)).toEqual({ kind: 'doubt', doubt: 'layer' });
  });
});

describe('a shared annotation list with kept entries', { timeout: 120_000 }, () => {
  it('keeps every page\'s links and flattens the square on each', async () => {
    const { output } = await flatten(sharedList(3, 1, 2));
    const read = await dictionaries(output!);
    for (const page of read.pages) {
      const annots = read.value((read.value(page.object) as Record<string, unknown>)['/Annots']) as unknown[];
      expect(annots.map((ref) => (read.value(ref) as Record<string, unknown>)['/Subtype'])).toEqual(['/Link', '/Link']);
      const xobjects = read.value((read.value((read.value(page.object) as Record<string, unknown>)['/Resources']) as Record<string, unknown>)['/XObject']) as Record<string, unknown>;
      expect(Object.keys(xobjects).length).toBeGreaterThan(0);
    }
  });
});

describe('reading threads', { timeout: 60_000 }, () => {
  it('keeps a thread whole when its bead has no /Type (a bead\'s /T is a reference to its thread, not a field name)', async () => {
    // 4 a drawn square, 6 a kept link, 7 the thread, 8 its one bead with no /Type.
    const bytes = pdf([
      '<< /Type /Catalog /Pages 2 0 R /Threads [7 0 R] >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Annots [4 0 R 6 0 R] /B [8 0 R] >>',
      '<< /Type /Annot /Subtype /Square /Rect [10 10 110 30] /F 4 /AP << /N 5 0 R >> >>',
      look(),
      '<< /Type /Annot /Subtype /Link /Rect [0 0 10 10] /A << /S /URI /URI (https://example.org/) >> >>',
      '<< /Type /Thread /F 8 0 R /I << /Title (Kept thread) >> >>',
      '<< /T 7 0 R /N 8 0 R /V 8 0 R /P 3 0 R /R [20 20 280 280] >>',
    ]);
    const { output } = await flatten(bytes);
    const read = await dictionaries(output!);
    const page = read.value(read.pages[0]!.object) as Record<string, unknown>;
    const beads = read.value(page['/B']) as unknown[];
    expect(beads).toHaveLength(1);
    const bead = read.value(beads[0]) as Record<string, unknown>;
    expect(bead).toMatchObject({ '/R': [20, 20, 280, 280] });
    const thread = read.value(bead['/T']) as Record<string, unknown>;
    expect(read.value(thread['/F'])).toEqual(bead);
    const catalog = read.value(read.trailer['/Root']) as Record<string, unknown>;
    expect((read.value(catalog['/Threads']) as unknown[]).map((ref) => read.value(ref))).toEqual([thread]);
  });
});

describe('round 2: /AcroForm /DR copied into each flattened widget', { timeout: 300_000 }, () => {
  /** One push button listed `entries` times on each of `pages` pages sharing the list, with `names` fonts in /AcroForm /DR and no page resources. */
  const drFile = (names: number, entries: number, pages = 1) => {
    const fonts = Array.from({ length: names }, (_, n) => `/F${n} 4 0 R`).join(' ');
    const kids = Array.from({ length: pages }, (_, n) => `${9 + n} 0 R`).join(' ');
    const bodies = [
      '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R] /DR 8 0 R /DA (/Helv 0 Tf 0 g) >> >>',
      `<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`,
      `[${Array(entries).fill('6 0 R').join(' ')}]`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      stream('BT ET'),
      '<< /Type /Annot /Subtype /Widget /FT /Btn /Ff 65536 /T (b) /Rect [20 20 40 40] /F 4 /AP << /N 7 0 R >> >>',
      stream('0 0 1 rg 0 0 20 20 re f', '/Type /XObject /Subtype /Form /BBox [0 0 20 20] /Resources << >>'),
      `<< /Font << ${fonts} >> >>`,
    ];
    for (let n = 0; n < pages; n++) bodies.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 5 0 R /Annots 3 0 R >>');
    return pdf(bodies);
  };

  it('counts widget entries × the names in /AcroForm /DR into the name work', async () => {
    // The copy bound (fix-flatten-font-lookup, stage 2 security F1) turns these files away first, as qpdf copies the 20,000
    // /DR fonts into each of the 1,000 drawings; the name work is checked with it lifted.
    expect(await planOf(drFile(20_000, 1000))).toEqual({ kind: 'doubt', doubt: 'drawing-copies' });
    const names = { ...limits, drawingCopies: Infinity };
    expect(await planOf(drFile(20_000, 1000), names)).toMatchObject({ kind: 'flatten' });
    expect(await planOf(drFile(20_001, 1000), names)).toEqual({ kind: 'doubt', doubt: 'name-work' });
    expect(await planOf(drFile(4_000, 1000, 5), names)).toMatchObject({ kind: 'flatten' });
    expect(await planOf(drFile(4_001, 1000, 5), names)).toEqual({ kind: 'doubt', doubt: 'name-work' });
  });
});

describe('round 2: buttons qpdf would set to another state', { timeout: 60_000 }, () => {
  const doc = (fields: string, annots: string, objects: string[]) =>
    pdf([
      `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${fields}] /DR << /Font << /Helv 4 0 R >> >> /DA (/Helv 0 Tf 0 g) /NeedAppearances true >> >>`,
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 5 0 R /Annots [${annots}] >>`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      stream('BT ET'),
      ...objects,
    ]);
  const red = stream('1 0 0 rg 0 0 20 20 re f', '/Type /XObject /Subtype /Form /BBox [0 0 20 20]');
  const blue = stream('0 0 1 rg 0 0 20 20 re f', '/Type /XObject /Subtype /Form /BBox [0 0 20 20]');
  const empty = stream('', '/Type /XObject /Subtype /Form /BBox [0 0 20 20]');

  it('a check box: any /V but /Off means its first state other than /Off', async () => {
    const box = (v: string, as: string) => doc('6 0 R', '6 0 R', [`<< /Type /Annot /Subtype /Widget /FT /Btn /T (c) /V ${v} /AS ${as} /Rect [20 20 40 40] /P 3 0 R /F 4 /AP << /N << /Yes 7 0 R /Off 8 0 R >> >> >>`, red, empty]);
    expect(await planOf(box('/Foo', '/Off'))).toEqual({ kind: 'doubt', doubt: 'widget' });
    expect(await planOf(box('/Foo', '/Yes'))).toMatchObject({ kind: 'flatten' });
  });

  it('a radio group: widgets whose /V differ, or an /AS other than the group\'s one /V chooses, are turned away', async () => {
    const group = (v7: string, as7: string, v8: string, as8: string) =>
      doc('6 0 R', '7 0 R 8 0 R', [
        '<< /FT /Btn /Ff 49152 /T (r) /V /A /Kids [7 0 R 8 0 R] >>',
        `<< /Type /Annot /Subtype /Widget /Parent 6 0 R ${v7} /AS ${as7} /Rect [20 20 40 40] /P 3 0 R /F 4 /AP << /N << /A 9 0 R /Off 11 0 R >> >> >>`,
        `<< /Type /Annot /Subtype /Widget /Parent 6 0 R ${v8} /AS ${as8} /Rect [50 20 70 40] /P 3 0 R /F 4 /AP << /N << /B 10 0 R /Off 11 0 R >> >> >>`,
        red,
        blue,
        empty,
      ]);
    expect(await planOf(group('/V /A', '/A', '/V /B', '/B'))).toEqual({ kind: 'doubt', doubt: 'widget' });
    expect(await planOf(group('', '/A', '', '/Off'))).toMatchObject({ kind: 'flatten' });
    expect(await planOf(group('', '/Off', '', '/Off'))).toEqual({ kind: 'doubt', doubt: 'widget' });
  });
});

describe('round 2: field drawings measured, not guessed', { timeout: 300_000 }, () => {
  /** One page of `count` one-line text fields asking to be drawn, each with an ordinary Flate drawing of its own. */
  const ordinary = (count: number) => {
    const bodies: (string | Buffer)[] = [
      `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${Array.from({ length: count }, (_, n) => `${6 + 2 * n} 0 R`).join(' ')}] /DR << /Font << /Helv 4 0 R >> >> /DA (/Helv 0 Tf 0 g) /NeedAppearances true >> >>`,
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 5 0 R /Annots [${Array.from({ length: count }, (_, n) => `${6 + 2 * n} 0 R`).join(' ')}] >>`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      stream('BT ET'),
    ];
    for (let n = 0; n < count; n++) {
      const x = 10 + (n % 6) * 95;
      const y = 10 + Math.floor(n / 6) * 7;
      bodies.push(`<< /Type /Annot /Subtype /Widget /FT /Tx /T (f${n}) /V (Value ${n}) /DA (/Helv 6 Tf 0 g) /Rect [${x} ${y} ${x + 90} ${y + 6}] /P 3 0 R /F 4 /AP << /N ${7 + 2 * n} 0 R >> >>`);
      const drawing = deflateSync(Buffer.from(`/Tx BMC q BT /Helv 6 Tf 0 g 2 1 Td (Value ${n}) Tj ET Q EMC`));
      bodies.push(Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Form /BBox [0 0 90 6] /Resources << /Font << /Helv 4 0 R >> >> /Filter /FlateDecode /Length ${drawing.length} >>\nstream\n`, 'latin1'), drawing, Buffer.from('\nendstream', 'latin1')]));
    }
    return pdfBytes(bodies);
  };

  it('flattens a form of 600 fields with ordinary compressed drawings, whose guess alone would pass the text work', async () => {
    const bytes = ordinary(600);
    const started = performance.now();
    expect(await planOf(bytes)).toMatchObject({ kind: 'flatten', drawnWidgets: 600 });
    expect(performance.now() - started).toBeLessThan(10_000);
    expect((await flatten(bytes)).outputs).toHaveLength(1);
  });

  /** One field whose own Flate drawing unpacks to `size` bytes, its /DA (15) and value (2) adding 17 to the text work. */
  const oneDrawing = (size: number) => {
    const body = deflateSync(Buffer.alloc(size, '0 g\n'), { level: 9 });
    return pdfBytes([
      '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R] /DR << /Font << /Helv 4 0 R >> >> /DA (/Helv 0 Tf 0 g) /NeedAppearances true >> >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 5 0 R /Annots [6 0 R] >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      stream('BT ET'),
      '<< /Type /Annot /Subtype /Widget /FT /Tx /T (f) /V (hi) /DA (/Helv 12 Tf 0 g) /Rect [20 20 200 44] /P 3 0 R /F 4 /AP << /N 7 0 R >> >>',
      Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Form /BBox [0 0 180 24] /Filter /FlateDecode /Length ${body.length} >>\nstream\n`, 'latin1'), body, Buffer.from('\nendstream', 'latin1')]),
    ]);
  };

  it('counts the measured size at the bound, and turns away one byte past it', async () => {
    expect(await planOf(oneDrawing(limits.textWork - 17))).toMatchObject({ kind: 'flatten' });
    expect(await planOf(oneDrawing(limits.textWork - 16))).toEqual({ kind: 'doubt', doubt: 'text-work' });
  });
});

describe('round 3: measuring field drawings in one qpdf call', { timeout: 600_000 }, () => {
  it('measures the drawings of 100,000 redrawn widget entries (80,000 fields, the most the shared reading caps let through) in one call, judging the file in well under a minute', async () => {
    const bytes = drawnFieldsForm(80_000, false, 1000, 20_000);
    const { plain } = await plainCopy(tools, bytes, undefined);
    const read = await readPages(tools, plain, { objects: true });
    let instances = 0;
    const counting = { ...tools, qpdf: async () => (instances++, tools.qpdf!()) };
    const started = performance.now();
    const judged = await judgeFile(counting, plain, read);
    const elapsed = performance.now() - started;
    expect(judged).toMatchObject({ kind: 'flatten', drawnWidgets: 100_000 });
    expect(instances).toBe(1);
    expect(elapsed).toBeLessThan(30_000);
  });

  it('reads and flattens 20 pages of 1,000 ordinary redrawn fields in time growing with the file, not its square', async () => {
    const timed = async (fields: number) => {
      const bytes = drawnFieldsForm(fields);
      // The shortest of two reads, so one read slowed by a busy machine does not decide the test
      // (CI under full parallel load took 15.4 and 15.5 s once each; 4.7 s unloaded). Limits unchanged.
      let read = Infinity;
      for (let round = 0; round < 2; round++) {
        const began = performance.now();
        expect(await inspect(bytes, undefined, tools)).toMatchObject({ kind: 'ready' });
        read = Math.min(read, performance.now() - began);
      }
      const started = performance.now();
      const { output } = await flatten(bytes);
      expect(output).toBeInstanceOf(Uint8Array);
      return { read, total: read + (performance.now() - started) };
    };
    await tools.qpdf!();
    const small = await timed(5_000);
    const large = await timed(20_000);
    // Four times the fields: about four times the time when linear (measured 4.5 and 4.3), sixteen when quadratic.
    expect(large.read / small.read).toBeLessThan(7);
    expect(large.total / small.total).toBeLessThan(7);
    // Measured: read 4.7 s, read and job 17.7 s, most of the job qpdf's flattening of 1,000 entries a page (design, As built: stage 2, round 3).
    expect(large.read).toBeLessThan(15_000);
    expect(large.total).toBeLessThan(45_000);
  });

  it('starts one qpdf to judge a file, measuring or not, turned away or not, so the count does not follow the file', async () => {
    const files: [Uint8Array, string][] = [
      [drawnFieldsForm(3), 'flatten'],
      [drawnFieldsForm(1_000), 'flatten'],
      [drawnFieldsForm(51, true), 'doubt'],
      [pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>']), 'nothing'],
    ];
    for (const [bytes, kind] of files) {
      const { plain } = await plainCopy(tools, bytes, undefined);
      const read = await readPages(tools, plain, { objects: true });
      let instances = 0;
      const counting = { ...tools, qpdf: async () => (instances++, tools.qpdf!()) };
      expect(await judgeFile(counting, plain, read)).toMatchObject({ kind });
      expect(instances).toBe(1);
    }
  });
});

describe('round 3: one drawing redrawn for many fields', { timeout: 120_000 }, () => {
  it('turns away a drawing that more than 50 redrawn widget entries share, at read time', async () => {
    expect(limits.sharedDrawing).toBe(50);
    expect(await planOf(drawnFieldsForm(50, true))).toMatchObject({ kind: 'flatten' });
    expect(await planOf(drawnFieldsForm(51, true))).toEqual({ kind: 'doubt', doubt: 'widget' });
    expect(await inspect(drawnFieldsForm(200, true), undefined, tools)).toEqual({ kind: 'unsupported' });
  });
});

describe('full field names qpdf builds, counted before flattening (fix-flatten-full-names)', { timeout: 300_000 }, () => {
  /** Tools whose qpdf instances note every call asked to flatten annotations. */
  const watched = () => {
    const flattening: string[][] = [];
    const counting: EngineTools = {
      ...tools,
      qpdf: async () => {
        const qpdf = (await tools.qpdf!()) as Qpdf;
        const call = qpdf.call.bind(qpdf);
        qpdf.call = (args: string[], options?: Parameters<Qpdf['call']>[1]) => {
          if (args.some((arg) => arg.startsWith('--flatten-annotations'))) flattening.push(args);
          return call(args, options);
        };
        return qpdf;
      },
    };
    return { counting, flattening };
  };

  /**
   * The plan, the read and the job on one file each turn it away for its names, with no call asked to flatten; each is
   * timed against its reference (`referenceMs`), the shortest of two rounds. Failing-first: with `fullNameWork` given no
   * limit and the name memo removed (every widget climbs and counts its whole name), the 512 KB shapes take many times
   * their reference.
   */
  const turnedAway = async (bytes: Uint8Array, label: string) => {
    const { counting, flattening } = watched();
    await counting.qpdf!();
    const best = { judge: Infinity, read: Infinity, job: Infinity, jobReference: Infinity, readReference: Infinity };
    for (let round = 0; round < 2; round += 1) {
      best.jobReference = Math.min(best.jobReference, await referenceMs(bytes, counting, false));
      // The step named 'plan' times plainCopy, readPages and judgeFile together (judgeFile runs plan()), as the old
      // check did, so it is compared with the job's reference, which times the same steps without plan().
      let started = performance.now();
      const { plain } = await plainCopy(counting, bytes, undefined);
      expect(await judgeFile(counting, plain, await readPages(counting, plain, { objects: true, numbers: true })), label).toEqual({ kind: 'doubt', doubt: 'full-names' });
      best.judge = Math.min(best.judge, performance.now() - started);
      best.readReference = Math.min(best.readReference, await referenceMs(bytes, counting, true));
      started = performance.now();
      expect(await makeInspect()(bytes, undefined, counting), label).toEqual({ kind: 'unsupported' });
      best.read = Math.min(best.read, performance.now() - started);
      started = performance.now();
      await expect(makeRun()([bytes], { passwords: [] }, () => {}, counting), label).rejects.toThrow(refusedSentence);
      best.job = Math.min(best.job, performance.now() - started);
    }
    expect(flattening, label).toEqual([]);
    expectWithinReference(label, 'plan', best.judge, best.jobReference);
    expectWithinReference(label, 'read', best.read, best.readReference);
    expectWithinReference(label, 'job', best.job, best.jobReference);
  };

  const half = 512 * 1024;

  it('builds files qpdf opens: each passes qpdf --check (the loop file too: qpdf\'s check does not climb /Parent)', async () => {
    const files = [
      sharedLongName(64, 20, 'drawn-widget'),
      sharedLongName(64, 20, 'asks-drawing'),
      sharedLongName(64, 20, 'square'),
      sharedLongName(64, 20, 'drawn-widget', { sharedString: true }),
      sharedLongName(64, 20, 'drawn-widget', { utf16: true }),
      orphanWidgets(64, 20),
      deepKids(33, 64),
      longParents(40),
      directWidgets(3, 64),
      parentLoop(),
      inlineParents(64, 20),
      directWidgets(3, 64, true),
      nestedNamesForm(30),
    ];
    for (const bytes of files) expect((await qpdfOn(bytes, ['--check'])).code).toBe(0);
  });

  it('turns away a 512 KB name over 2,000 kids that are not widgets, beside a drawn field, a field to draw, or a drawn square', async () => {
    for (const kind of ['drawn-widget', 'asks-drawing', 'square'] as const) await turnedAway(sharedLongName(half, 2000, kind), `512 KB name, ${kind}`);
  });

  it('turns away the same with one shared indirect string, and with a UTF-16 name', async () => {
    await turnedAway(sharedLongName(half, 2000, 'drawn-widget', { sharedString: true }), '512 KB name, one shared string');
    await turnedAway(sharedLongName(half, 2000, 'drawn-widget', { utf16: true }), '512 KB name, UTF-16');
  });

  it('turns away widgets on the page that /Fields does not reach, under a long-named parent', async () => {
    await turnedAway(orphanWidgets(half, 500), 'widgets /Fields does not reach');
  });

  it('turns away a /Kids tree holding anything past 32 levels, and does not turn away one exactly 32 deep', async () => {
    await turnedAway(deepKids(33), '/Kids 33 deep');
    expect(await planOf(deepKids(32))).toMatchObject({ kind: 'flatten' });
  });

  it('turns away a /Parent chain of 20,000 nodes, and two nodes whose parents loop', async () => {
    await turnedAway(longParents(20_000), '/Parent chain of 20,000');
    await turnedAway(parentLoop(), 'looping parents');
  });

  it('turns away field nodes whose /Parent is given inline above a long name, as their names cannot be counted (stage 2, code)', async () => {
    await turnedAway(inlineParents(65_536, 2000), 'inline parents, long name');
    // Short names too: an inline /Parent is never climbed, so it is never counted.
    await turnedAway(inlineParents(1, 1), 'inline parents, short name');
    // A direct widget on a page whose /Parent is given inline (stage 2, security).
    await turnedAway(directWidgets(20, 512 * 1024, true), 'direct widgets, inline parent, long name');
    await turnedAway(directWidgets(1, 1, true), 'direct widget, inline parent');
  });

  it('counts a direct widget dictionary once for every page that lists it', async () => {
    await turnedAway(directWidgets(20), 'direct widgets on 20 pages');
  });
});

describe('full field names: ordinary forms still flatten (fix-flatten-full-names)', { timeout: 600_000 }, () => {
  it('does not turn away 20 pages of 1,000 fields, or 100,000 redrawn widget entries, for their names', async () => {
    expect(await planOf(fieldsFile(20, 1000))).toMatchObject({ kind: 'flatten' });
    expect(await planOf(drawnFieldsForm(80_000, false, 1000, 20_000))).toMatchObject({ kind: 'flatten', drawnWidgets: 100_000 });
  });

  it('does not turn away 100,000 widgets with full names of about 35 units over 3 to 4 levels', async () => {
    expect(await planOf(nestedNamesForm(100_000))).toMatchObject({ kind: 'flatten' });
  });

  it('flattens 2,000 fields under a parent with a 400-unit name', async () => {
    const many = nestedNamesForm(2000, 'n'.repeat(400));
    expect(await planOf(many)).toMatchObject({ kind: 'flatten' });
    expect((await flatten(many)).outputs).toHaveLength(1);
  });

  it('flattens at the bound and turns away one unit past it', async () => {
    // The field 6 (f): 1 + 1 step; the long node: 100 + 1; each kid k0 to k9: 100 + 1 + 2 + 2 steps.
    const bytes = sharedLongName(100, 10, 'drawn-widget');
    const exact = 2 + 101 + 10 * 105;
    expect(await planOf(bytes, { ...limits, fullNames: exact })).toMatchObject({ kind: 'flatten' });
    expect(await planOf(bytes, { ...limits, fullNames: exact - 1 })).toEqual({ kind: 'doubt', doubt: 'full-names' });
  });
});

describe('drawing resources qpdf copies for each flattened widget (fix-flatten-font-lookup, decision 6)', { timeout: 300_000 }, () => {
  /** Tools whose qpdf instances note every call asked to flatten annotations. */
  const watched = () => {
    const flattening: string[][] = [];
    const counting: EngineTools = {
      ...tools,
      qpdf: async () => {
        const qpdf = (await tools.qpdf!()) as Qpdf;
        const call = qpdf.call.bind(qpdf);
        qpdf.call = (args: string[], options?: Parameters<Qpdf['call']>[1]) => {
          if (args.some((arg) => arg.startsWith('--flatten-annotations'))) flattening.push(args);
          return call(args, options);
        };
        return qpdf;
      },
    };
    return { counting, flattening };
  };

  /**
   * The plan, the read and the job each turn the file away for the given bound, with no call asked to flatten; the read
   * is timed against its reference (`referenceMs`), the shortest of two rounds. Failing-first: with the weigher's memo
   * removed and the copy bounds checked only after every widget and page is counted, the shapes take many times
   * their reference.
   */
  const turnedAwayAs = async (bytes: Uint8Array, label: string, doubt: string) => {
    const { counting, flattening } = watched();
    expect(await planOf(bytes), label).toEqual({ kind: 'doubt', doubt });
    await tools.qpdf!();
    let read = Infinity;
    let reference = Infinity;
    for (let round = 0; round < 2; round += 1) {
      reference = Math.min(reference, await referenceMs(bytes, counting, true));
      const started = performance.now();
      expect(await makeInspect()(bytes, undefined, counting), label).toEqual({ kind: 'unsupported' });
      read = Math.min(read, performance.now() - started);
    }
    await expect(makeRun()([bytes], { passwords: [] }, () => {}, counting), label).rejects.toThrow(refusedSentence);
    expect(flattening, label).toEqual([]);
    expectWithinReference(label, 'read', read, reference);
  };

  /** The same, for a file turned away for its drawing copies. */
  const turnedAway = (bytes: Uint8Array, label: string) => turnedAwayAs(bytes, label, 'drawing-copies');

  it('builds files qpdf opens', async () => {
    for (const bytes of [sharedFontForm(1000, 30_000), sharedFontForm(1000, 30_000, { junk: true }), sharedCommentForm(1000, 30_000), sharedPageResources(10, 10), sharedJunkResources(3, 10)]) {
      expect((await qpdfOn(bytes, ['--check'])).code).toBe(0);
    }
  });

  it('turns away 1,000 widgets whose drawings share one 30,000-entry /Font, drawn or not, shared or direct resources, the field font in the list or not, within about a second at read time', async () => {
    const shapes: [string, Uint8Array][] = [
      ['drawn', sharedFontForm(1000, 30_000)],
      ['not drawn', sharedFontForm(1000, 30_000, { need: false })],
      ['direct', sharedFontForm(1000, 30_000, { direct: true })],
      ['own', sharedFontForm(1000, 30_000, { own: true })],
    ];
    for (const [label, bytes] of shapes) await turnedAway(bytes, label);
    expect(limits.drawingCopies).toBe(80_000);
    expect(limits.pageCopies).toBe(100_000);
  });

  it('turns away 1,000 widgets whose drawings share one /Resources of 30,000 top-level keys and no /Font, drawn or not (stage 1, round 2)', async () => {
    await turnedAway(sharedFontForm(1000, 30_000, { junk: true }), 'junk drawn');
    await turnedAway(sharedFontForm(1000, 30_000, { junk: true, need: false }), 'junk not drawn');
  });

  it('counts the shared-font shapes exactly: the bound flattens, one less turns the file away', async () => {
    const exact: [string, Uint8Array, number][] = [
      // Per widget entry: the indirect /Resources << /Font ref >> copied (3); /Font both hold, the drawing's indirect, copied
      // (1 + 38 × 2 = 77); /DR's << /Helv ref >> (3); 1 looked at; − 5 not counted: 79.
      ['not drawn', sharedFontForm(1000, 38, { need: false }), 1000 * (3 + 77 + 3 + 1 - 5)],
      // Drawn with /DR's font: the /Resources (3) and its indirect /Font (1 + 18 × 2 = 37) copied once more first.
      ['drawn', sharedFontForm(1000, 18), 1000 * (3 + 37 + 3 + 37 + 3 + 1 - 5)],
    ];
    for (const [label, bytes, copies] of exact) {
      const { plain } = await plainCopy(tools, bytes, undefined);
      const read = await readPages(tools, plain, { objects: true, numbers: true });
      expect(plan(read, { ...limits, drawingCopies: copies }), label).toMatchObject({ kind: 'flatten' });
      expect(plan(read, { ...limits, drawingCopies: copies - 1 }), label).toEqual({ kind: 'doubt', doubt: 'drawing-copies' });
    }
  });

  it('charges the /DR side qpdf merges into every flattened widget\'s drawing, and drawings qpdf makes for widgets with none (stage 2 security, F1)', async () => {
    const shapes: [string, Uint8Array][] = [
      // Empty drawing resources, a /DR /Font of 1,000 entries: on main 11.6 s at 560 MB, flattened.
      ['/DR /Font of 1,000 entries', drMergeForm(1000, 'dr-font', 1000)],
      // Widgets with no /AP that qpdf draws, merged with the same /DR: 11.7 s.
      ['no drawing, /DR /Font of 1,000 entries', drMergeForm(1000, 'no-drawing', 1000)],
      // The same with /AP << >> and with an /AP holding only /D: on 9292121 12.5 s and a 12 MB output (stage 2 code review).
      ['/AP << >>, /DR /Font of 1,000 entries', drMergeForm(1000, 'empty-ap', 1000)],
      ['/AP with only /D, /DR /Font of 1,000 entries', drMergeForm(1000, 'down-only', 1000)],
      // A /DR /ProcSet of 100,000 names: qpdf exit 2 at 2,063 MB.
      ['/DR /ProcSet of 100,000 names', drMergeForm(1000, 'procset', 100_000)],
      // A direct 100,000-item array in /DR /Font: qpdf exit 2 at 2,098 MB.
      ['a direct array of 100,000 items in /DR /Font', drMergeForm(1000, 'direct-array', 100_000)],
      // A 1 MB string in /DR: 1,322 MB.
      ['a 1 MB string in /DR', drMergeForm(1000, 'string', 1024 * 1024)],
    ];
    for (const [label, bytes] of shapes) await turnedAway(bytes, label);
  });

  it('counts each /DR shape exactly: the bound flattens, one less turns the file away', async () => {
    // Each entry's first 5 units are not counted (the merge of an ordinary drawing qpdf makes with one /DR font).
    const exact: [string, Uint8Array, number][] = [
      // Direct, empty resources: /Font the drawing lacks gets /DR's << 6 entries >> copied: 1 + 6 × (key 1 + ref 1) = 13; + 1.
      ['dr-font', drMergeForm(10, 'dr-font', 5), 10 * (1 + 13 - 5)],
      // qpdf's own drawing, its /Font direct: /DR's 6 entries merged in (13), + 1; nothing indirect to copy.
      ['no-drawing', drMergeForm(10, 'no-drawing', 5), 10 * (1 + 13 - 5)],
      ['empty-ap', drMergeForm(10, 'empty-ap', 5), 10 * (1 + 13 - 5)],
      ['down-only', drMergeForm(10, 'down-only', 5), 10 * (1 + 13 - 5)],
      // /Font lacked: 1 + /DR's << /Helv ref >> 3; /ProcSet lacked: 1 + [1 + 5 names].
      ['procset', drMergeForm(10, 'procset', 5), 10 * (1 + 3 + 1 + 6 - 5)],
      // /Font both hold, the drawing's direct: /DR's /Font 1 + /Helv 2 + /X (1 + [1 + 5]) = 10; + 1.
      ['direct-array', drMergeForm(10, 'direct-array', 5), 10 * (1 + 10 - 5)],
      // /Font lacked: 1 + 3; /Zz lacked: 1 + 640 characters counted as at most 2 bytes each, in units of 32 (40).
      ['string', drMergeForm(10, 'string', 640), 10 * (1 + 3 + 1 + 40 - 5)],
    ];
    for (const [label, bytes, copies] of exact) {
      const { plain } = await plainCopy(tools, bytes, undefined);
      const read = await readPages(tools, plain, { objects: true });
      expect(plan(read, { ...limits, drawingCopies: copies }), label).toMatchObject({ kind: 'flatten' });
      expect(plan(read, { ...limits, drawingCopies: copies - 1 }), label).toEqual({ kind: 'doubt', doubt: 'drawing-copies' });
    }
  });

  it('charges every direct descendant qpdf copies, as its shallowCopy is a deep copy (stage 2 round 2, F2)', async () => {
    const big = zeros(100_000);
    const shapes: [string, Uint8Array][] = [
      // On 2120a3d each planned flatten, then qpdf exit 2 at 2.23–2.38 GB.
      ['a /DR /Font entry holding a dictionary of a 100,000-item array', copyForm(1000, `<< /Font << /Helv 4 0 R /X << /W ${big} >> >> >>`, '<< /Font << >> >>')],
      ['an indirect /Resources of a 100,000-item array shared by every drawing', copyForm(1000, '<< /Font << /Helv 4 0 R >> >>', '6 0 R', [`<< /Q ${big} >>`])],
      ['a /DR type the drawings lack, two dictionaries deep', copyForm(1000, `<< /Font << /Helv 4 0 R >> /Zz << /A << /B ${big} >> >> >>`, '<< >>')],
      ['a /DR type the drawings lack, two dictionaries deep (code review)', copyForm(1000, `<< /Font << /Helv 4 0 R >> /Zz << /a << /b ${big} >> >> >>`, '<< /Font << >> >>')],
      ['nested arrays in /DR /Font', copyForm(1000, `<< /Font << /Helv 4 0 R /X [${big}] >> >>`, '<< /Font << >> >>')],
      ['every drawing sharing /Resources << /Zz << /a [100,000] >> >> with a small /DR', copyForm(1000, '<< /Font << /Helv 4 0 R >> >>', '6 0 R', [`<< /Zz << /a ${big} >> >>`])],
    ];
    for (const [label, bytes] of shapes) await turnedAway(bytes, label);
  });

  it('charges a name and a number by their bytes (stage 2 round 2, F3)', async () => {
    // A 1,000,000-byte name, and a 1,000,000-digit real, in /DR /Font: on 2120a3d flatten, then 1.35 and 1.26 GB.
    await turnedAway(copyForm(1000, `<< /Font << /Helv 4 0 R /K /${'a'.repeat(1_000_000)} >> >>`, '<< /Font << >> >>'), 'a long name');
    await turnedAway(copyForm(1000, `<< /Font << /Helv 4 0 R /K 1.${'1'.repeat(1_000_000)} >> >>`, '<< /Font << >> >>'), 'a long real');
  });

  it('counts deep copies, names and numbers exactly: the bound flattens, one less turns the file away', async () => {
    const exact: [string, Uint8Array, number][] = [
      // /Font both hold, the drawing's direct: /DR's /Font copied entries: 1 + /Helv 1 + ref 1 + /X 1 + << 1 + /W 1 + [1 + 5] >> = 12; + 1 looked at; − 5.
      ['a dictionary of an array in /DR /Font', copyForm(10, `<< /Font << /Helv 4 0 R /X << /W ${zeros(5)} >> >> >>`, '<< /Font << >> >>'), 10 * (1 + 12 - 5)],
      // The indirect /Resources copied: 1 + /Q 1 + [1 + 5] = 8; /Font the drawings lack: /DR's << /Helv ref >> = 3, + 1; − 5.
      ['an indirect /Resources of an array', copyForm(10, '<< /Font << /Helv 4 0 R >> >>', '6 0 R', [`<< /Q ${zeros(5)} >>`]), 10 * (8 + 1 + 3 - 5)],
      // A 641-character name (with its slash): 21 units of 32; /DR's /Font: 1 + 1 + 1 + /K 1 + 21 = 25, + 1; − 5.
      ['a long name', copyForm(10, `<< /Font << /Helv 4 0 R /K /${'a'.repeat(640)} >> >>`, '<< /Font << >> >>'), 10 * (1 + 25 - 5)],
      // The longest number holds 640 characters, so every number counts 20 units: 1 + 1 + 1 + 1 + 20 = 24, + 1; − 5.
      ['a long real', copyForm(10, `<< /Font << /Helv 4 0 R /K 1.${'1'.repeat(638)} >> >>`, '<< /Font << >> >>'), 10 * (1 + 24 - 5)],
    ];
    for (const [label, bytes, copies] of exact) {
      const { plain } = await plainCopy(tools, bytes, undefined);
      const read = await readPages(tools, plain, { objects: true, numbers: true });
      expect(plan(read, { ...limits, drawingCopies: copies }), label).toMatchObject({ kind: 'flatten' });
      expect(plan(read, { ...limits, drawingCopies: copies - 1 }), label).toEqual({ kind: 'doubt', doubt: 'drawing-copies' });
    }
  });

  it('counts no entry below zero: widgets under the allowance do not make room for one over it (code review)', async () => {
    // 100 widgets with direct, empty resources (1 + /DR's /Font 3 = 4, under the 5 not counted) and one whose indirect
    // /Resources << /Q [50 zeros] >> is copied (1 + 1 + 51 = 53) beside /DR's /Font (1 + 3): 57 − 5 = 52 counted.
    const small = Array.from({ length: 100 }, (_, k) => k);
    const bodies = [
      `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${[...small, 100].map((k) => `${8 + 2 * k} 0 R`).join(' ')}] /DR << /Font << /Helv 4 0 R >> >> /DA (/Helv 0 Tf 0 g) >> >>`,
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 5 0 R /Annots [${[...small, 100].map((k) => `${8 + 2 * k} 0 R`).join(' ')}] >>`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      stream('BT ET'),
      `<< /Q ${zeros(50)} >>`,
      '<< >>',
    ];
    for (const k of [...small, 100]) {
      bodies.push(`<< /Type /Annot /Subtype /Widget /FT /Tx /T (w${k}) /V (abc) /DA (/Helv 9 Tf 0 g) /Rect [20 20 150 32] /P 3 0 R /F 4 /AP << /N ${9 + 2 * k} 0 R >> >>`);
      bodies.push(stream(`/Tx BMC EMC % ${k}`, `/Type /XObject /Subtype /Form /BBox [0 0 130 12] /Resources ${k === 100 ? '6 0 R' : '<< >>'}`));
    }
    const { plain } = await plainCopy(tools, pdf(bodies), undefined);
    const read = await readPages(tools, plain, { objects: true, numbers: true });
    expect(plan(read, { ...limits, drawingCopies: 52 })).toMatchObject({ kind: 'flatten' });
    expect(plan(read, { ...limits, drawingCopies: 51 })).toEqual({ kind: 'doubt', doubt: 'drawing-copies' });
  });

  it('charges every later copy of a page /Resources that pages share or inherit (stage 2 round 2)', async () => {
    for (const inherited of [false, true]) {
      const label = inherited ? 'inherited' : 'shared';
      const { counting, flattening } = watched();
      const bytes = sharedPageFonts(2000, 2000, inherited);
      expect(await planOf(bytes), label).toEqual({ kind: 'doubt', doubt: 'page-copies' });
      expect(await makeInspect()(bytes, undefined, counting), label).toEqual({ kind: 'unsupported' });
      await expect(makeRun()([bytes], { passwords: [] }, () => {}, counting), label).rejects.toThrow(refusedSentence);
      expect(flattening, label).toEqual([]);
      // Exactly: 9 later copies of << /Font << 40 entries >> >> (1 + /Font 1 + 1 + 40 × 2 = 83), each less the 64 not counted.
      const { plain } = await plainCopy(tools, sharedPageFonts(10, 40, inherited), undefined);
      const read = await readPages(tools, plain, { objects: true, numbers: true });
      expect(plan(read, { ...limits, pageCopies: 9 * (83 - 64) }), label).toMatchObject({ kind: 'flatten' });
      expect(plan(read, { ...limits, pageCopies: 9 * (83 - 64) - 1 }), label).toEqual({ kind: 'doubt', doubt: 'page-copies' });
      // A page /Resources of 64 units or fewer copied onto every page is not counted.
      const { plain: smallPlain } = await plainCopy(tools, sharedPageFonts(10, 30, inherited), undefined);
      expect(plan(await readPages(tools, smallPlain, { objects: true, numbers: true }), { ...limits, pageCopies: 0 }), label).toMatchObject({ kind: 'flatten' });
    }
  });

  it('charges qpdf\'s copy of each page\'s /XObject dictionary when it is a reference, once per page that gets content (stage 2 round 3)', async () => {
    const shapes: [string, Uint8Array][] = [
      ['own direct /Resources holding /XObject by reference, comments', pageResourcesForm(1000, 'xobject-own', 100_000)],
      ['own direct /Resources holding /XObject by reference, widgets', pageResourcesForm(1000, 'xobject-own', 100_000, true)],
      ['shared indirect /Resources', pageResourcesForm(1000, 'shared', 100_000)],
      ['shared indirect /Resources, widgets', pageResourcesForm(1000, 'shared', 100_000, true)],
      ['inherited indirect /Resources', pageResourcesForm(1000, 'inherited', 100_000)],
      ['inherited direct /Resources', pageResourcesForm(1000, 'inherited-direct', 100_000)],
      ['inherited and own, mixed', pageResourcesForm(1000, 'mixed', 100_000)],
    ];
    for (const [label, bytes] of shapes) {
      expect(await planOf(bytes), label).toEqual({ kind: 'doubt', doubt: 'page-copies' });
      await turnedAwayAs(bytes, label, 'page-copies');
    }
    // Exactly: 10 pages, each own direct << /XObject 3 0 R >>, 3 = << /Big [100 zeros] >> (1 + /Big 1 + [1 + 100] = 103):
    // 9 later copies of the /XObject dictionary, each less the 64 not counted.
    const { plain } = await plainCopy(tools, pageResourcesForm(10, 'xobject-own', 100), undefined);
    const read = await readPages(tools, plain, { objects: true, numbers: true });
    expect(plan(read, { ...limits, pageCopies: 9 * (103 - 64) })).toMatchObject({ kind: 'flatten' });
    expect(plan(read, { ...limits, pageCopies: 9 * (103 - 64) - 1 })).toEqual({ kind: 'doubt', doubt: 'page-copies' });
  });

  it('charges an indirect or inherited page /Resources that is not a dictionary, as qpdf copies it before replacing it (stage 2 round 3)', async () => {
    const shapes: [string, Uint8Array][] = [
      // On ab1b4d4, 4,000 pages sharing an indirect array of 400,000 zeros took 90.6 s.
      ['an indirect array', pageResourcesForm(1000, 'array-indirect', 100_000)],
      ['an inherited array', pageResourcesForm(1000, 'array-inherited', 100_000)],
      ['an indirect string', pageResourcesForm(1000, 'string-indirect', 1_000_000)],
    ];
    for (const [label, bytes] of shapes) await turnedAwayAs(bytes, label, 'page-copies');
    // Exactly: 10 pages sharing an indirect array of 100 zeros (1 + 100 = 101): 9 later copies, each less 64.
    const { plain } = await plainCopy(tools, pageResourcesForm(10, 'array-indirect', 100), undefined);
    const read = await readPages(tools, plain, { objects: true, numbers: true });
    expect(plan(read, { ...limits, pageCopies: 9 * (101 - 64) })).toMatchObject({ kind: 'flatten' });
    expect(plan(read, { ...limits, pageCopies: 9 * (101 - 64) - 1 })).toEqual({ kind: 'doubt', doubt: 'page-copies' });
  });

  it('turns away page resources found past the page-tree depth limit, and charges them exactly above it (stage 2 round 4)', async () => {
    // qpdf climbs a page tree of any depth; the plan climbs 64 levels and turns away a page it could not finish. Since
    // fix-page-tree-counts the shared reading turns a tree deeper than 64 levels away as too many parts to check first
    // (damaged before its stage 2, which Repair PDF could not fix), and the page reading the plan and the job are made
    // from stops on the same check, so such a tree never reaches the plan's own cut.
    for (const kind of ['array', 'xobject'] as const) {
      const bytes = deepTreeForm(1000, 70, kind, 100_000);
      const { counting, flattening } = watched();
      await expect(planOf(bytes), kind).rejects.toThrow('The pages could not be read.');
      expect(splitWalked(await makeInspect()(bytes, undefined, counting)).outcome, kind).toEqual({ kind: 'unsupported', reason: 'too-many-parts' });
      await expect(makeRun()([bytes], { passwords: [] }, () => {}, counting), kind).rejects.toThrow('The pages could not be read.');
      expect(flattening, kind).toEqual([]);
    }
    // At 63 levels the root's /Resources is found: an array of 100 zeros (101) copied onto 9 later pages, each less 64;
    // or << /XObject 3 0 R >> (3, under the allowance) whose /XObject (103) is copied for 9 later pages, each less 64.
    for (const [kind, weight] of [['array', 101], ['xobject', 103]] as const) {
      const { plain } = await plainCopy(tools, deepTreeForm(10, 63, kind, 100), undefined);
      const read = await readPages(tools, plain, { objects: true, numbers: true });
      expect(plan(read, { ...limits, pageCopies: 9 * (weight - 64) }), kind).toMatchObject({ kind: 'flatten' });
      expect(plan(read, { ...limits, pageCopies: 9 * (weight - 64) - 1 }), kind).toEqual({ kind: 'doubt', doubt: 'page-copies' });
    }
  });

  it('charges a /DR type name by its bytes, as qpdf copies the key into every resources that lack it (stage 2 round 3, F5)', async () => {
    // A 1,000,000-byte type name in /DR beside /Font, 1,000 widgets.
    await turnedAway(copyForm(1000, `<< /Font << /Helv 4 0 R >> /${'a'.repeat(1_000_000)} 0 >>`, '<< /Font << >> >>'), 'a long /DR type name');
    // Exactly: a 640-byte type name (with its slash, 641: 21 units) whose value is 0; /Font both hold: 1 + /DR's 3.
    const { plain } = await plainCopy(tools, copyForm(10, `<< /Font << /Helv 4 0 R >> /${'a'.repeat(640)} 0 >>`, '<< /Font << >> >>'), undefined);
    const read = await readPages(tools, plain, { objects: true, numbers: true });
    const copies = 10 * (1 + 3 + 21 + 1 - 5);
    expect(plan(read, { ...limits, drawingCopies: copies })).toMatchObject({ kind: 'flatten' });
    expect(plan(read, { ...limits, drawingCopies: copies - 1 })).toEqual({ kind: 'doubt', doubt: 'drawing-copies' });
  });

  it('does not turn away the /DR shapes when /DR is small', async () => {
    expect(await planOf(drMergeForm(1000, 'dr-font', 1))).toMatchObject({ kind: 'flatten' });
    expect(await planOf(drMergeForm(1000, 'no-drawing', 1))).toMatchObject({ kind: 'flatten' });
    expect(await planOf(drMergeForm(1000, 'empty-ap', 1))).toMatchObject({ kind: 'flatten' });
    expect(await planOf(drMergeForm(1000, 'down-only', 1))).toMatchObject({ kind: 'flatten' });
    expect(await planOf(drMergeForm(1000, 'procset', 2))).toMatchObject({ kind: 'flatten' });
    expect(await planOf(drMergeForm(1000, 'direct-array', 2))).toMatchObject({ kind: 'flatten' });
    expect(await planOf(drMergeForm(1000, 'string', 64))).toMatchObject({ kind: 'flatten' });
  });

  it('does not turn away the same shapes with one-entry lists', async () => {
    expect(await planOf(sharedFontForm(1000, 1))).toMatchObject({ kind: 'flatten' });
    expect(await planOf(sharedFontForm(1000, 1, { junk: true }))).toMatchObject({ kind: 'flatten' });
  });

  it('counts nothing for drawn comments sharing a 30,000-entry /Font, as qpdf copies /DR only into widgets, and flattens them within 5 s', async () => {
    const bytes = sharedCommentForm(1000, 30_000);
    expect(await planOf(bytes)).toMatchObject({ kind: 'flatten' });
    const started = performance.now();
    const { output } = await flatten(bytes);
    expect(output).toBeInstanceOf(Uint8Array);
    expect(performance.now() - started).toBeLessThan(5_000);
  });

  it('counts a dictionary that is both a page\'s resources and every drawing\'s with each meaning: its names for the page, its keys for the copies', async () => {
    // 10 widgets, the page's /Resources (one key, /Font, of 21 entries) shared by every drawing; fields not drawn.
    const bytes = sharedPageResources(10, 20);
    const { plain } = await plainCopy(tools, bytes, undefined);
    const read = await readPages(tools, plain, { objects: true });
    // Copies: per widget entry, the indirect /Resources << /Font ref >> (3), its indirect /Font of 21 entries (1 + 42),
    // /DR's << /Helv ref >> (3), 1 for /Font looked at, less the 5 not counted.
    const copies = 10 * (3 + 43 + 3 + 1 - 5);
    expect(plan(read, { ...limits, drawingCopies: copies })).toMatchObject({ kind: 'flatten' });
    expect(plan(read, { ...limits, drawingCopies: copies - 1 })).toEqual({ kind: 'doubt', doubt: 'drawing-copies' });
    // Name work: 10 entries × the page's 21 names, and 10 widgets × /DR's 1 name.
    const names = 10 * 21 + 10 * 1;
    expect(plan(read, { ...limits, nameWork: names })).toMatchObject({ kind: 'flatten' });
    expect(plan(read, { ...limits, nameWork: names - 1 })).toEqual({ kind: 'doubt', doubt: 'name-work' });
  });

  it('keeps the plan linear when many pages share one /Resources of many keys (stage 2 note, security)', async () => {
    const timed = async (pages: number, keys: number) => {
      const bytes = sharedJunkResources(pages, keys);
      const { plain } = await plainCopy(tools, bytes, undefined);
      const read = await readPages(tools, plain, { objects: true });
      let best = Infinity;
      for (let round = 0; round < 3; round++) {
        const started = performance.now();
        // qpdf would copy this /Resources onto every page, so the page-copy bound is lifted to time the plan's walk.
        expect(plan(read, { ...limits, pageCopies: Infinity })).toMatchObject({ kind: 'flatten' });
        best = Math.min(best, performance.now() - started);
      }
      return best;
    };
    // Four times the pages and four times the keys: about four times the time when each dictionary's keys are read once, sixteen when per page.
    const small = await timed(5_000, 50_000);
    const large = await timed(20_000, 200_000);
    expect(large).toBeLessThan(6 * small + 100);
  });
});

// ---------------------------------------------------------------------------
// Drawings with predictor parameters are always measured (fix-field-drawing-reads, design decision 8, task 1.6):
// qpdf's predictors make their row buffers from /DecodeParms before reading any data, so the /Length guess does not
// bound them.

describe('drawings with /DecodeParms are measured whatever the guess', { timeout: 120_000 }, () => {
  /** The plan as the engine first makes it, before any measuring. */
  async function firstPlan(bytes: Uint8Array) {
    const { plain } = await plainCopy(tools, bytes, undefined);
    return plan(await readPages(tools, plain, { objects: true, numbers: true }));
  }

  for (const shape of ['png', 'tiff'] as const) {
    it(`asks to measure a small ${shape === 'png' ? 'PNG' : 'TIFF'} predictor drawing, and flattens the file with the same bytes as before`, async () => {
      const bytes = predictorForm(shape, { need: true, value: true });
      expect(await firstPlan(bytes)).toMatchObject({ kind: 'measure' });
      expect(await planOf(bytes)).toMatchObject({ kind: 'flatten' });
      vi.spyOn(Date, 'now').mockReturnValue(1_765_000_000_000);
      try {
        const outputs = await makeRun()([bytes], {}, () => {}, tools);
        // Recorded on 3d0fb90 with the clock fixed: qpdf redraws the field, so both files flatten to the same bytes.
        expect(createHash('sha256').update(outputs[0]!).digest('hex')).toBe('ffca5abdafda583c2d06e6c85864574b6a899d21ae551b6c29317f0f8349e3ac');
      } finally {
        vi.restoreAllMocks();
      }
    });
  }

  it('turns away a predictor asking for rows of 500,000,000 columns, at read time and in the job, with no flattening call', async () => {
    const bytes = predictorForm('huge', { need: true, value: true });
    expect(await planOf(bytes)).toEqual({ kind: 'doubt', doubt: 'text-work' });
    const read = recordingTools();
    // Since fix-filter-chains every tool's reading turns such a row away first, as too many parts to check.
    expect(await inspect(bytes, undefined, read.tools)).toEqual({ kind: 'unsupported', reason: 'too-many-parts' });
    const job = recordingTools();
    await expect(makeRun()([bytes], {}, () => {}, job.tools)).rejects.toThrow(refusedSentence);
    for (const calls of [read.calls, job.calls]) expect(calls.flat().some((args) => args.some((arg) => arg.startsWith('--flatten-annotations')))).toBe(false);
  });
});
