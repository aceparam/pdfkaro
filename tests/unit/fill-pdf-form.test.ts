// Fill a form: the plan on forms written by hand for every case of design decision 4, the /Tx check, the engine on the
// shared test set and on fill-kinds.pdf with every filled field read back, the bounds at their edges, the answers it
// refuses, the qpdf instances it starts, and that no thrown message holds anything of a file. Strings only a file holds
// start SECRET-.

import { deflateSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { changedSentence, drawingTextPart, limits, makeInspect, makeRun, setAsideKey, type Limits } from '../../src/engines/tools/fill-pdf-form';
import { OutputLimit, type Qpdf } from '../../src/engines/qpdf';
import { fullNameWork, reachedFieldsOf, resolverFor } from '../../src/engines/fields';
import { readPages } from '../../src/engines/pages';
import { plainCopy } from '../../src/engines/plain';
import { AnswerRefused } from '../../src/widget/form-answers';
import { hasRefusedCharacter } from '../../src/widget/form-limits';
import { failureKind } from '../../src/workers/worker-core';
import { watchFetch } from './resize-helpers';
import { makeQpdf } from './stamp-helpers';
import { countingTools, fieldsOf, fill, firstObject, fixture, formPdf, objectsOf, pdf, shapes, stream, textField, textLook, tools, valueOf, widgetsByName, withoutRefs } from './fill-helpers';

const fetched = watchFetch();
afterAll(() => {
  fetched.restore();
  expect(fetched.calls).toEqual([]);
});

const smaller = (changes: Partial<Limits>): Limits => ({ ...limits, ...changes });
const bytesOf = (text: string) => new Uint8Array(Buffer.from(text, 'latin1'));

/** A one-page form of these widgets, objects 6 on, every one listed on the page and in /Fields. */
const onePage = (widgets: readonly string[], options: { acro?: string; extra?: readonly string[] } = {}) => {
  const ids = widgets.map((_, at) => `${firstObject(1) + at} 0 R`).join(' ');
  return formPdf([...widgets, ...(options.extra ?? [])], { annots: [ids], fields: ids, acro: options.acro });
};

describe('the /Tx check on a drawing', () => {
  it('takes exactly one /Tx part with nothing shown outside it', () => {
    expect(drawingTextPart(bytesOf('0 0 0 RG 0 0 10 10 re S /Tx BMC q BT /Helv 12 Tf (Old) Tj ET Q EMC'))).toBe(true);
    expect(drawingTextPart(bytesOf('/Tx BMC EMC'))).toBe(true);
    expect(drawingTextPart(bytesOf('/Other BMC 1 g EMC /Tx BMC (a) Tj EMC 0 g'))).toBe(true);
    expect(drawingTextPart(bytesOf('/Tx BMC q /Im0 Do Q EMC'))).toBe(true);
  });

  it('refuses none, two, text, any Do or an inline picture outside the part, and any doubt', () => {
    for (const bad of [
      '',
      'BT (SECRET-OLD) Tj ET',
      '/Tx BMC EMC /Tx BMC EMC',
      '/Tx BMC /Tx BMC EMC EMC',
      '/Tx BMC /Other BMC EMC EMC',
      '/Tx BDC EMC',
      '/Tx <<>> BDC EMC',
      'BT (a) Tj ET /Tx BMC EMC',
      '/Tx BMC EMC BT [(a)] TJ ET',
      "/Tx BMC EMC BT (a) ' ET",
      '/Tx BMC EMC BT 1 2 (a) " ET',
      '/Im0 Do /Tx BMC EMC',
      'q /Fm0 Do Q /Tx BMC EMC',
      'BI /W 1 /H 1 /BPC 8 /CS /G ID \x80 EI /Tx BMC EMC',
      '/Tx BMC BI /W 1 /H 1 /BPC 8 /CS /G ID \x80 EI EMC',
      '/Tx BMC',
      '/Tx BMC EMC EMC',
      '/Tx BMC EMC ) junk',
      '/Tx BMC EMC unknownop',
    ]) {
      expect(drawingTextPart(bytesOf(bad)), JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('fill-kinds.pdf: every kind and every reason', { timeout: 60_000 }, () => {
  it('lists each field once, in page order, labelled and judged as decision 4 says', async () => {
    const { fields } = await fieldsOf(fixture('fill-kinds.pdf'));
    expect(shapes(fields)).toEqual([
      'Your full name|text:standard-font:1000',
      'address.line1|text:standard-font:1000',
      'postcode|text:standard-font:9',
      'Field 4|text:standard-font:1000',
      'hindi|text:standard-font:1000',
      'both|text:standard-font:1000',
      'nodrawing|text:standard-font:1000',
      'plain|text:plain-ascii:1000',
      'noquotes|text:plain-ascii-no-quotes:1000',
      'shareA|text:standard-font:1000',
      'shareB|text:standard-font:1000',
      'oldtext|left:cannot-check',
      'ownvalue|left:cannot-check',
      'picture|left:cannot-check',
      'inline|left:cannot-check',
      'agree|check',
      'size|radio',
      'colour|radio',
      'country|choice',
      'long|choice',
      'codes|left:cannot-check',
      'list|left:cannot-fill-yet',
      'lines|left:cannot-fill-yet',
      'comb|left:cannot-fill-yet',
      'centred|left:cannot-fill-yet',
      'right|left:cannot-fill-yet',
      'password|left:cannot-check',
      'rich|left:cannot-check',
      'subset|left:cannot-check',
      'readonly|left:read-only',
      'script|left:script',
      'signature|left:signature',
      'Email address|text:standard-font:1000',
    ]);
    expect(fields[0]).toMatchObject({ value: 'SECRET-VALUE-old name', page: 1 });
    expect(fields[4]).toMatchObject({ value: 'नमस्ते' });
    expect(fields[5]).toMatchObject({ page: 1, alsoOn: [2] });
    expect(fields[16]).toMatchObject({ choices: ['Small', 'Large'], chosen: 0 });
    expect(fields[17]).toMatchObject({ choices: ['Red', 'Dark blue'], chosen: 0 });
    expect(fields[18]).toMatchObject({ choices: ['India', 'France', 'Peru'], chosen: 0 });
    expect(fields[19]).toMatchObject({ chosen: null });
    expect(fields[19]!.kind === 'choice' && [...fields[19]!.choices[1]!].length).toBe(200);
    expect(fields[32]).toMatchObject({ page: 2, required: true });
    // Push buttons and hidden fields are not listed.
    expect(fields.map((field) => field.label)).not.toContain('send');
    expect(fields.map((field) => field.label)).not.toContain('hidden');
  });

  it('fills each kind, and leaves every other field, comment, link and drawing exactly as it was', async () => {
    const before = await widgetsByName(fixture('fill-kinds.pdf'));
    const answers: [number, string | boolean | number][] = [
      [0, 'Zoë Smith €5'],
      [5, 'On both pages'],
      [6, 'No drawing'],
      [7, "O'Brien plain"],
      [8, 'Plain "quoted" - text'],
      [9, 'Only in A'],
      [15, true],
      [16, 1],
      [18, 2],
    ];
    const { output } = await fill(fixture('fill-kinds.pdf'), answers);
    const after = await widgetsByName(output);
    // The same widgets in the same order on each page.
    expect(after.found.map((each) => `${each.page}:${each.name}`)).toEqual(before.found.map((each) => `${each.page}:${each.name}`));
    const changedNames = new Set(['SECRET-NAME-full', 'both', 'nodrawing', 'plain', 'noquotes', 'shareA', 'agree', 'size', 'country']);
    after.found.forEach((widget, at) => {
      const was = before.found[at]!;
      if (changedNames.has(widget.name)) return;
      expect(withoutRefs(widget.dict), widget.name).toEqual(withoutRefs(was.dict));
      expect(withoutRefs(widget.field), widget.name).toEqual(withoutRefs(was.field));
      expect(widget.drawing, widget.name).toBe(was.drawing);
    });
    const byName = (name: string) => after.found.filter((each) => each.name === name);
    expect(byName('SECRET-NAME-full')[0]!.field['/V']).toBe('u:Zoë Smith €5');
    expect(byName('SECRET-NAME-full')[0]!.drawing).toContain('(Zo\xeb Smith \\2005)');
    expect(byName('SECRET-NAME-full')[0]!.drawing).toContain('0 0 0 RG');
    expect(byName('SECRET-NAME-full')[0]!.drawing).not.toContain('SECRET-VALUE');
    for (const widget of byName('both')) expect(widget.drawing).toContain('(On both pages)');
    expect(byName('nodrawing')[0]!.drawing).toContain('(No drawing)');
    expect(byName('plain')[0]!.drawing).toContain("(O'Brien plain)");
    // The other field sharing the drawing does not show the answer.
    expect(byName('shareA')[0]!.drawing).toContain('(Only in A)');
    expect(byName('shareB')[0]!.drawing).not.toContain('Only in A');
    expect(byName('agree')[0]!.dict['/AS']).toBe('/Yes');
    expect(byName('agree')[0]!.field['/V']).toBe('/Yes');
    expect(byName('size').map((each) => each.dict['/AS'])).toEqual(['/Off', '/1']);
    expect(byName('size')[0]!.field['/V']).toBe('/1');
    expect(byName('country')[0]!.field['/V']).toBe('u:Peru');
    expect(byName('country')[0]!.drawing).toContain('(Peru)');
    // Fields left keep their old values and drawings, with their markers.
    expect(byName('oldtext')[0]!.drawing).toContain('SECRET-OLD');
    expect(byName('ownvalue')[0]!.dict['/V']).toBe('u:SECRET-WIDGET');
    // No '?' put in place of a letter in any drawing qpdf made.
    for (const name of changedNames) for (const widget of byName(name)) expect(widget.drawing, name).not.toContain('?');
    expect(byName('both').map((widget) => widget.page)).toEqual([1, 2]);
    // The rest of the file: the form, the hidden value, the link, the note, the bookmark and the attachment.
    const { objects, trailer } = await objectsOf(output);
    const catalog = valueOf(objects, trailer['/Root']) as Record<string, unknown>;
    const form = valueOf(objects, catalog['/AcroForm']) as Record<string, unknown>;
    expect(Array.isArray(valueOf(objects, form['/Fields']))).toBe(true);
    expect(form['/NeedAppearances']).toBeUndefined();
    const all = JSON.stringify(objects);
    for (const kept of ['SECRET-HIDDEN', 'SECRET-SIGNER', 'SECRET-CERTIFICATE', 'https://example.org/kept', 'Kept note', 'Kept bookmark', 'kept.txt', 'https://example.org/send']) expect(all, kept).toContain(kept);
    expect(all).not.toContain(setAsideKey.slice(1));
  });

  it('gives a file that passes qpdf --check, with no password and no earlier saved version', async () => {
    const { output } = await fill(fixture('form.pdf'), [[1, true]]);
    const qpdf = await makeQpdf();
    qpdf.write('/in.pdf', output);
    expect([0, 3]).toContain(qpdf.call(['--check', '/in.pdf']).code);
    expect(qpdf.call(['--show-encryption', '/in.pdf']).out).toContain('not encrypted');
    expect(Buffer.from(output).toString('latin1').match(/%%EOF/g)).toHaveLength(1);
  });
});

describe('the shared test set', { timeout: 120_000 }, () => {
  it('reads form.pdf as the page shows it, and fills it', async () => {
    const { fields } = await fieldsOf(fixture('form.pdf'));
    expect(fields).toEqual([
      { label: 'name', page: 1, kind: 'text', value: 'Sample text', maxLength: 1000, characters: 'standard-font' },
      { label: 'agree', page: 1, kind: 'check', checked: false },
    ]);
    const { output, progress } = await fill(fixture('form.pdf'), [
      [0, 'Zoë Smith €5'],
      [1, true],
    ]);
    const { found } = await widgetsByName(output);
    expect(found[0]!.drawing).toContain('(Zo\xeb Smith \\2005)');
    expect(found[0]!.field['/V']).toBe('u:Zoë Smith €5');
    expect(found[1]!.dict['/AS']).toBe('/Yes');
    expect(progress[0]).toEqual({ stage: 'reading', unit: 'file', done: 0, total: 1 });
    expect(progress.at(-1)).toEqual({ stage: 'writing', percent: 100 });
  });

  it('removes the XFA part and its copy of the old answers', async () => {
    const { fields } = await fieldsOf(fixture('fill-xfa.pdf'));
    expect(shapes(fields)).toEqual(['answer|text:standard-font:1000']);
    const { output } = await fill(fixture('fill-xfa.pdf'), [[0, 'New answer']]);
    const { objects } = await objectsOf(output);
    const all = JSON.stringify(objects);
    expect(all).not.toContain('SECRET-XFA');
    expect(all).not.toContain('/XFA');
    expect((await widgetsByName(output)).found[0]!.drawing).toContain('(New answer)');
  });

  it('finds no fields in a file with none, the multilingual file and the unembedded Chinese file', async () => {
    for (const name of ['text.pdf', 'multilingual.pdf', 'chinese-unembedded.pdf', 'scanned.pdf', 'pages-500.pdf']) {
      const { outcome, fields } = await fieldsOf(fixture(name));
      expect(outcome.kind, name).toBe('ready');
      expect(fields, name).toEqual([]);
    }
  });

  it('turns away a file whose parts are too large to check, and says a damaged file is damaged', async () => {
    expect((await fieldsOf(fixture('compress-json-bomb.pdf'))).outcome).toEqual({ kind: 'unsupported', reason: 'too-large-to-check' });
    expect((await fieldsOf(fixture('damaged-xref.pdf'))).outcome.kind).toBe('damaged');
    expect((await fieldsOf(fixture('password.pdf'))).outcome.kind).toBe('needs-password');
    expect((await fieldsOf(fixture('restricted.pdf'))).outcome.kind).toBe('ready');
  });
});

describe('forms written by hand', { timeout: 120_000 }, () => {
  it('turns away a form made with XFA alone', async () => {
    const xfaOnly = formPdf([stream('<xdp:xdp>SECRET-XFA-ONLY</xdp:xdp>')], { annots: [''], fields: '', acro: '/XFA 6 0 R' });
    expect((await fieldsOf(xfaOnly)).outcome).toEqual({ kind: 'unsupported', reason: 'xfa-only' });
  });

  it('lists 2,000 fields and turns away 2,001', async () => {
    const many = (count: number) => {
      const widgets = Array.from({ length: count }, (_, at) => textField(`f${at}`));
      return onePage(widgets);
    };
    const { fields } = await fieldsOf(many(2000));
    expect(fields).toHaveLength(2000);
    expect((await fieldsOf(many(2001))).outcome).toEqual({ kind: 'unsupported', reason: 'too-many-fields' });
  });

  it('turns away a file past the entries bound, counted on every page that lists them', async () => {
    // Three pages (5 to 7) share one array (10) of two fields (8 and 9): six entries.
    const bytes = formPdf([textField('a'), textField('b'), '[8 0 R 9 0 R]'], { annots: ['10 0 R', '10 0 R', '10 0 R'], raw: true, fields: '8 0 R 9 0 R' });
    expect((await fieldsOf(bytes, undefined, smaller({ entries: 6 }))).outcome.kind).toBe('ready');
    expect((await fieldsOf(bytes, undefined, smaller({ entries: 5 }))).outcome).toEqual({ kind: 'unsupported', reason: 'too-large-to-check' });
  });

  it('turns away a file whose full field names pass the bound qpdf’s drawing call would build, at its edge and one past it', async () => {
    // A parent `abcd` (6) over two widgets k0 and k1 (7 and 8), each named from /Fields once: its name's length and the
    // nodes it climbs, 4 + 1 for the parent and 7 + 2 for each kid, 23 units.
    const bytes = formPdf(
      ['<< /T (abcd) /FT /Tx /DA (/Helv 12 Tf 0 g) /Kids [7 0 R 8 0 R] >>', ...['k0', 'k1'].map((name) => `<< /Type /Annot /Subtype /Widget /T (${name}) /Parent 6 0 R /Rect [0 0 10 10] /P 5 0 R >>`)],
      { annots: ['7 0 R 8 0 R'], fields: '6 0 R' },
    );
    expect((await fieldsOf(bytes, undefined, smaller({ fullNames: 23 }))).fields).toHaveLength(2);
    expect((await fieldsOf(bytes, undefined, smaller({ fullNames: 22 }))).outcome).toEqual({ kind: 'unsupported', reason: 'too-large-to-check' });
  });

  it('turns away a /Kids tree deeper than 32 below /Fields, which qpdf would still walk and name (stage 1, security)', async () => {
    // 6 an ordinary field; 7 on, a /Kids chain `depth` deep; then a node with a long /T over 2,000 kids that are not widgets.
    const deepKids = (depth: number) => {
      const objects = [textField('ok')];
      for (let at = 0; at < depth; at++) objects.push(`<< /Kids [${8 + at} 0 R] ${at > 0 ? `/Parent ${6 + at} 0 R` : ''} >>`);
      const top = 7 + depth;
      const kids = Array.from({ length: 2000 }, (_, at) => `${top + 1 + at} 0 R`).join(' ');
      objects.push(`<< /T (${'n'.repeat(400)}) /Parent ${top - 1} 0 R /Kids [${kids}] >>`);
      for (let at = 0; at < 2000; at++) objects.push(`<< /T (k${at}) /FT /Tx /Parent ${top} 0 R >>`);
      return formPdf(objects, { annots: ['6 0 R'], fields: '6 0 R 7 0 R' });
    };
    expect((await fieldsOf(deepKids(33))).outcome).toEqual({ kind: 'unsupported', reason: 'too-large-to-check' });
  });

  it('turns away a /Parent chain longer than 32, and a loop entered from two points (stage 1, security)', async () => {
    // 6 an ordinary field; 7 to 16 fields in /Fields climbing a chain of `chain` named nodes.
    const longParents = (chain: number) => {
      const objects = [textField('ok')];
      const first = 17;
      for (let at = 0; at < 10; at++) objects.push(`<< /T (k${at}) /FT /Tx /Parent ${first} 0 R >>`);
      for (let at = 0; at < chain; at++) objects.push(`<< /T (ppppppppp) ${at + 1 < chain ? `/Parent ${first + at + 1} 0 R` : ''} >>`);
      return formPdf(objects, { annots: ['6 0 R'], fields: `6 0 R ${Array.from({ length: 10 }, (_, at) => `${7 + at} 0 R`).join(' ')}` });
    };
    expect((await fieldsOf(longParents(30))).outcome.kind).toBe('ready');
    expect((await fieldsOf(longParents(40))).outcome).toEqual({ kind: 'unsupported', reason: 'too-large-to-check' });
    // 7 enters the loop 9 -> 10 -> 9 at 9, and 8 at 10.
    const loop = formPdf([textField('ok'), '<< /T (a) /FT /Tx /Parent 9 0 R >>', '<< /T (b) /FT /Tx /Parent 10 0 R >>', '<< /T (p) /Parent 10 0 R >>', '<< /T (q) /Parent 9 0 R >>'], {
      annots: ['6 0 R'],
      fields: '6 0 R 7 0 R 8 0 R',
    });
    expect((await fieldsOf(loop)).outcome).toEqual({ kind: 'unsupported', reason: 'too-large-to-check' });
  });

  it('turns away a chain listed top-down in /Fields with empty names, which the memo once cut into one-step climbs (stage 2, security)', async () => {
    // 6 an ordinary field; 7 to 39 a chain of 33 nodes, each /T () and /Parent the one before, every one listed in /Fields.
    const objects = [textField('ok')];
    for (let at = 0; at < 33; at++) objects.push(`<< /T () ${at > 0 ? `/Parent ${6 + at} 0 R` : ''} >>`);
    const ids = Array.from({ length: 33 }, (_, at) => `${7 + at} 0 R`).join(' ');
    const bytes = formPdf(objects, { annots: ['6 0 R'], fields: `6 0 R ${ids}` });
    expect((await fieldsOf(bytes)).outcome).toEqual({ kind: 'unsupported', reason: 'too-large-to-check' });
  });

  it('reads an indirect /T: a 2 MB indirect name is turned away, and a parent named indirectly is one field with both boxes (stage 2, code)', async () => {
    const name = 'n'.repeat(2 * 1024 * 1024);
    const ids = Array.from({ length: 2000 }, (_, at) => `${8 + at} 0 R`).join(' ');
    const widgets = Array.from({ length: 2000 }, (_, at) => `<< /Type /Annot /Subtype /Widget /FT /Tx /T (k${at}) /Parent 6 0 R /Rect [0 0 10 10] /P 5 0 R /DA (/Helv 12 Tf 0 g) >>`);
    const long = formPdf([`<< /T 7 0 R /Kids [${ids}] >>`, `(${name})`, ...widgets], { annots: [ids], fields: '6 0 R' });
    expect((await fieldsOf(long)).outcome).toEqual({ kind: 'unsupported', reason: 'too-large-to-check' });
    const kid = '<< /Type /Annot /Subtype /Widget /Parent 6 0 R /Rect [0 0 100 20] /P 5 0 R /F 4 >>';
    const split = formPdf(['<< /T 9 0 R /FT /Tx /V (old) /DA (/Helv 12 Tf 0 g) /Kids [7 0 R 8 0 R] >>', kid, kid, '(name)'], { annots: ['7 0 R 8 0 R'], fields: '6 0 R' });
    const { fields } = await fieldsOf(split);
    expect(shapes(fields)).toEqual(['name|text:standard-font:1000']);
    const { output } = await fill(split, [[0, 'NEW']]);
    const { found } = await widgetsByName(output);
    expect(found).toHaveLength(2);
    for (const widget of found) {
      expect(widget.field['/V']).toBe('u:NEW');
      expect(widget.dict['/V']).toBeUndefined();
      expect(widget.drawing).toContain('(NEW)');
    }
  });

  it('drops a changed box’s down and rollover drawings, so the old value is not kept beside the new one (stage 2, code)', async () => {
    const bytes = formPdf([textField('a', '/V (SECRET-OLDV) /AP << /N 7 0 R /D 8 0 R /R 9 0 R >>'), textLook('SECRET-OLDV'), textLook('SECRET-OLDV'), textLook('SECRET-OLDV')], { annots: ['6 0 R'], fields: '6 0 R' });
    expect(shapes((await fieldsOf(bytes)).fields)).toEqual(['a|text:standard-font:1000']);
    const { output } = await fill(bytes, [[0, 'NEW']]);
    const { found } = await widgetsByName(output);
    const ap = found[0]!.dict['/AP'] as Record<string, unknown>;
    expect(Object.keys(ap)).toEqual(['/N']);
    expect(found[0]!.drawing).toContain('(NEW)');
    expect(JSON.stringify((await objectsOf(output)).objects)).not.toContain('SECRET-OLDV');
  });

  it('turns away fields whose /Parent is given inline above a long name, which qpdf names through it (fix-flatten-full-names, stage 2)', async () => {
    const kids = Array.from({ length: 2000 }, (_, at) => `<< /T (k${at}) /Parent << /T (x) /Parent 7 0 R >> >>`);
    const ids = Array.from({ length: 2000 }, (_, at) => `${8 + at} 0 R`).join(' ');
    const bytes = formPdf([textField('ok'), `<< /T (${'n'.repeat(65_536)}) >>`, ...kids], { annots: ['6 0 R'], fields: `6 0 R ${ids}` });
    expect((await fieldsOf(bytes)).outcome).toEqual({ kind: 'unsupported', reason: 'too-large-to-check' });
    // The job judges again and refuses before any drawing call.
    const drawing: string[][] = [];
    const watched = {
      qpdf: async () => {
        const qpdf = (await tools.qpdf!()) as Qpdf;
        const call = qpdf.call.bind(qpdf);
        qpdf.call = (args: string[]) => {
          if (args.includes('--generate-appearances')) drawing.push(args);
          return call(args);
        };
        return qpdf;
      },
    };
    const started = performance.now();
    await expect(makeRun()([bytes], { answers: [[0, 'x']], fieldCount: 1, formKey: '0000000000000000' }, () => undefined, watched)).rejects.toThrow(changedSentence);
    expect(performance.now() - started).toBeLessThan(5_000);
    expect(drawing).toEqual([]);
  });

  it('turns away 2,000 fields under one 2 MB name at read, before any drawing call, the count itself under 100 ms', async () => {
    const name = 'n'.repeat(2 * 1024 * 1024);
    const ids = Array.from({ length: 2000 }, (_, at) => `${7 + at} 0 R`).join(' ');
    const widgets = Array.from({ length: 2000 }, (_, at) => `<< /Type /Annot /Subtype /Widget /FT /Tx /T (k${at}) /Parent 6 0 R /Rect [0 0 10 10] /P 5 0 R /DA (/Helv 12 Tf 0 g) >>`);
    const bytes = formPdf([`<< /T (${name}) /Kids [${ids}] >>`, ...widgets], { annots: [ids], fields: '6 0 R' });
    expect((await fieldsOf(bytes)).outcome).toEqual({ kind: 'unsupported', reason: 'too-large-to-check' });
    // The count's own time, apart from qpdf's read (which follows the file's size): it stops once past the bound.
    const { plain } = await plainCopy(tools, bytes, undefined);
    const read = await readPages(tools, plain, { objects: true });
    const { resolve } = resolverFor(read);
    const nodes = new Set([...reachedFieldsOf(resolve, (resolve((resolve(read.trailer?.['/Root']) as Record<string, unknown>)['/AcroForm']) as Record<string, unknown>)).reached]);
    const started = performance.now();
    expect(fullNameWork(resolve, nodes, limits.fullNames)).toBe(Infinity);
    expect(performance.now() - started).toBeLessThan(100);
  });

  it('leaves a field past its own bounds: 1,001 entries, a 257-byte /DA, 501 choices, a value past its limit', async () => {
    const da256 = `/Helv 12 Tf${' '.repeat(256 - 11)}`;
    const da257 = `/Helv 12 Tf${' '.repeat(257 - 11)}`;
    const choices = (count: number) => Array.from({ length: count }, (_, at) => `(c${at})`).join(' ');
    const bytes = onePage([
      textField('da256', '', 5).replace('(/Helv 12 Tf 0 g)', `(${da256})`),
      textField('da257', '', 5).replace('(/Helv 12 Tf 0 g)', `(${da257})`),
      `<< /Type /Annot /Subtype /Widget /FT /Ch /Ff 131072 /T (c500) /Rect [0 0 10 10] /P 5 0 R /DA (/Helv 12 Tf 0 g) /Opt [${choices(500)}] >>`,
      `<< /Type /Annot /Subtype /Widget /FT /Ch /Ff 131072 /T (c501) /Rect [0 0 10 10] /P 5 0 R /DA (/Helv 12 Tf 0 g) /Opt [${choices(501)}] >>`,
      textField('fits', '/MaxLen 3 /V (abc)'),
      textField('long', '/MaxLen 3 /V (SECRET-abcd)'),
      textField('line', '/V (a\\nb)'),
      textField('tab', '/V (a\\tb)'),
    ]);
    expect(shapes((await fieldsOf(bytes)).fields)).toEqual([
      'da256|text:standard-font:1000',
      'da257|left:cannot-check',
      'c500|choice',
      'c501|left:cannot-check',
      'fits|text:standard-font:3',
      'long|left:cannot-check',
      'line|left:cannot-check',
      'tab|left:cannot-check',
    ]);
    const repeated = formPdf([textField('many')], { annots: [Array.from({ length: 11 }, () => '6 0 R').join(' ')], fields: '6 0 R' });
    expect(shapes((await fieldsOf(repeated, undefined, smaller({ fieldEntries: 11 }))).fields)).toEqual(['many|text:standard-font:1000']);
    expect(shapes((await fieldsOf(repeated, undefined, smaller({ fieldEntries: 10 }))).fields)).toEqual(['many|left:cannot-check']);
  });

  it('turns away a file whose chain loops or is deeper than 32, and leaves a field not reached from /Fields', async () => {
    // 6 a widget whose parent 7 has parent 6: a loop. 8 a widget not in /Fields. 9 a widget under a chain 33 deep.
    const deep = Array.from({ length: 33 }, (_, at) => `<< ${at === 32 ? '/T (top)' : `/Parent ${11 + at} 0 R`} /Kids [${9 + at} 0 R] >>`);
    const bytes = formPdf(
      [
        '<< /Type /Annot /Subtype /Widget /FT /Tx /Parent 7 0 R /Rect [0 0 10 10] /P 5 0 R /DA (/Helv 12 Tf 0 g) >>',
        '<< /T (loop) /Parent 6 0 R /Kids [6 0 R] >>',
        textField('unreached'),
        '<< /Type /Annot /Subtype /Widget /FT /Tx /Parent 10 0 R /Rect [0 0 10 10] /P 5 0 R /DA (/Helv 12 Tf 0 g) >>',
        ...deep,
      ],
      { annots: ['6 0 R 8 0 R 9 0 R'], fields: '7 0 R 42 0 R' },
    );
    // A loop or a chain deeper than 32 now turns the whole file away, as qpdf would name it all (stage 1 of the bound).
    expect((await fieldsOf(bytes)).outcome).toEqual({ kind: 'unsupported', reason: 'too-large-to-check' });
    // A widget not reached from /Fields, alone, is still left as it is.
    const unreached = formPdf([textField('listed'), textField('unreached')], { annots: ['6 0 R 7 0 R'], fields: '6 0 R' });
    expect((await fieldsOf(unreached)).fields.map((field) => field.kind)).toEqual(['text', 'left']);
  });

  it('reads labels: the tooltip, the full name, then "Field N", cleaned and cut', async () => {
    const hostile = `SECRET-${'\u0007‮\t'.repeat(10)}${'x'.repeat(5000)}`;
    const bytes = onePage([
      textField('a', `/TU <FEFF${Buffer.from(hostile, 'utf16le').swap16().toString('hex')}>`),
      '<< /Type /Annot /Subtype /Widget /FT /Tx /Rect [0 0 10 10] /P 5 0 R /DA (/Helv 12 Tf 0 g) >>',
      textField('   spaced    name  '),
    ]);
    const { fields } = await fieldsOf(bytes);
    const label = fields[0]!.label;
    expect([...label]).toHaveLength(200);
    expect(label.endsWith('…')).toBe(true);
    expect(label.startsWith('SECRET-\uFFFD\uFFFD \uFFFD\uFFFD')).toBe(true);
    expect(hasRefusedCharacter(label)).toBe(false);
    expect(fields[1]!.label).toBe('Field 2');
    expect(fields[2]!.label).toBe('spaced name');
  });

  it('reads 2,000 fields sharing one long tooltip string in time that follows the file, never copying it whole', async () => {
    // One 4 MB indirect string (object 6), named as the tooltip of every field: the name bound does not count tooltips,
    // which qpdf's drawing call does not build for every field (design, decision 8).
    const tooltip = 't'.repeat(4_000_000);
    const widgets = Array.from({ length: 2000 }, (_, at) => `<< /Type /Annot /Subtype /Widget /FT /Tx /T (k${at}) /TU 6 0 R /Rect [0 0 10 10] /P 5 0 R /DA (/Helv 12 Tf 0 g) >>`);
    const ids = widgets.map((_, at) => `${7 + at} 0 R`).join(' ');
    const bytes = formPdf([`(${tooltip})`, ...widgets], { annots: [ids], fields: ids });
    const started = performance.now();
    const { fields } = await fieldsOf(bytes);
    expect(performance.now() - started).toBeLessThan(20_000);
    expect(fields).toHaveLength(2000);
    expect([...fields[0]!.label]).toHaveLength(200);
    expect(fields[0]!.label.endsWith('…')).toBe(true);
  });

  it('puts /NeedAppearances back when the file had it, and fills a protected form with no password after', async () => {
    const asked = onePage([textField('a', `/AP << /N 7 0 R >>`)], { acro: '/NeedAppearances true', extra: [textLook()] });
    const { output } = await fill(asked, [[0, 'Asked']]);
    const { objects, trailer } = await objectsOf(output);
    const catalog = valueOf(objects, trailer['/Root']) as Record<string, unknown>;
    expect((valueOf(objects, catalog['/AcroForm']) as Record<string, unknown>)['/NeedAppearances']).toBe(true);
    const qpdf = await makeQpdf();
    qpdf.write('/in.pdf', fixture('form.pdf'));
    expect([0, 3]).toContain(qpdf.call(['/in.pdf', '--encrypt', '--user-password=SECRET-OPEN', '--owner-password=SECRET-OPEN', '--bits=256', '--', '/out.pdf']).code);
    const locked = qpdf.read('/out.pdf');
    expect((await fieldsOf(locked)).outcome.kind).toBe('needs-password');
    const filled = await fill(locked, [[1, true]], 'SECRET-OPEN');
    expect((await objectsOf(filled.output)).objects).toBeTruthy();
  });

  it('draws one widget listed 300 times, on one page and across pages, once, and puts every listing back', async () => {
    const bytes = formPdf([textField('repeat', '/AP << /N 7 0 R >>'), textLook('Before')], { annots: [Array.from({ length: 300 }, () => '6 0 R').join(' ')], fields: '6 0 R' });
    const { output } = await fill(bytes, [[0, 'Once']]);
    const { found } = await widgetsByName(output);
    expect(found).toHaveLength(300);
    expect(new Set(found.map((each) => each.ref)).size).toBe(1);
    expect(found[0]!.drawing.match(/\(Once\)/g)).toHaveLength(1);
    // Three pages (5 to 7) share one array (9) listing the widget (8) twice; its drawing is 10.
    const sharedArray = formPdf([textField('across', '/AP << /N 10 0 R >>'), '[8 0 R 8 0 R]', textLook('Before')], { annots: ['9 0 R', '9 0 R', '9 0 R'], raw: true, fields: '8 0 R' });
    const result = await fill(sharedArray, [[0, 'Everywhere']]);
    const back = await widgetsByName(result.output);
    expect(back.found).toHaveLength(6);
    expect(back.found[0]!.drawing.match(/\(Everywhere\)/g)).toHaveLength(1);
  });

  it('draws five fields of forty entries over one drawing each on its own copy', async () => {
    const widgets: string[] = [];
    const kids: string[][] = [];
    // Fields 6 to 10, each with 40 widgets after them; one shared drawing last.
    const firstWidget = firstObject(1) + 5;
    const drawingId = firstWidget + 200;
    for (let field = 0; field < 5; field++) {
      kids.push(Array.from({ length: 40 }, (_, at) => `${firstWidget + field * 40 + at} 0 R`));
    }
    const fieldsText = kids.map((list, at) => `<< /FT /Tx /T (g${at}) /DA (/Helv 12 Tf 0 g) /Kids [${list.join(' ')}] >>`);
    for (let field = 0; field < 5; field++) for (let at = 0; at < 40; at++) widgets.push(`<< /Type /Annot /Subtype /Widget /Parent ${6 + field} 0 R /Rect [0 0 10 10] /P 5 0 R /AP << /N ${drawingId} 0 R >> >>`);
    const bytes = formPdf([...fieldsText, ...widgets, textLook('Shared')], { annots: [kids.flat().join(' ')], fields: '6 0 R 7 0 R 8 0 R 9 0 R 10 0 R' });
    const { output } = await fill(bytes, [0, 1, 2, 3, 4].map((at) => [at, `Answer ${at}`] as [number, string]));
    const { found } = await widgetsByName(output);
    expect(found).toHaveLength(200);
    found.forEach((widget, at) => expect(widget.drawing).toContain(`(Answer ${Math.floor(at / 40)})`));
    // The text work counts each widget redrawn: under a small budget the job stops with the shared output-limit sentence.
    const error = await fill(bytes, [0, 1, 2, 3, 4].map((at) => [at, `Answer ${at}`] as [number, string]), undefined, { bounds: smaller({ textWork: 200 * 100 }) }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(OutputLimit);
  });

  it('leaves every drawn text field when the drawings unpack past the budget, and still fills the rest', async () => {
    const data = deflateSync(Buffer.alloc(40 * 1024 * 1024, 0x20));
    const bomb = `<< /Length ${data.length} /Filter /FlateDecode /Type /XObject /Subtype /Form /BBox [0 0 10 10] >>\nstream\n${data.toString('latin1')}\nendstream`;
    const bytes = onePage([textField('bomb', '/AP << /N 8 0 R >>'), textField('plain')], { extra: [bomb] });
    const started = performance.now();
    expect(shapes((await fieldsOf(bytes)).fields)).toEqual(['bomb|left:cannot-check', 'plain|text:standard-font:1000']);
    expect(performance.now() - started).toBeLessThan(20_000);
  });

  it('deletes a planted private key on a page it sets aside and on one it does not', async () => {
    // Page 5 lists a check box (so it is set aside), page 6 only the field filled (so it is not); both hold the key.
    const box = '<< /Type /Annot /Subtype /Widget /FT /Btn /T (box) /Rect [0 0 10 10] /P 5 0 R /V /Off /AS /Off /AP << /N << /Yes 9 0 R /Off 9 0 R >> >> >>';
    const planted = formPdf([box, textField('a', '', 6), stream('0 g 0 0 10 10 re f', '/Type /XObject /Subtype /Form /BBox [0 0 10 10]')], {
      annots: ['7 0 R', '8 0 R'],
      fields: '7 0 R 8 0 R',
      pageExtra: [`${setAsideKey} [8 0 R]`, `${setAsideKey} [7 0 R]`],
    });
    const { output } = await fill(planted, [[1, 'New']]);
    const { objects, pages } = await objectsOf(output);
    for (const page of pages) expect(Object.keys(valueOf(objects, page) as object)).not.toContain(setAsideKey);
    const { found } = await widgetsByName(output);
    expect(found.map((each) => each.name)).toEqual(['box', 'a']);
  });

  it('pins that qpdf does not apply an update to an object in an object stream, which is why every update is on the plain copy', async () => {
    // form.pdf, as pdf-lib wrote it, keeps its field 8 in an object stream: the update exits 0 and is not applied.
    const qpdf = await makeQpdf();
    qpdf.write('/in.pdf', fixture('form.pdf'));
    const update = { qpdf: [{ jsonversion: 2, pushedinheritedpageresources: false, calledgetallpages: false, maxobjectid: 20 }, { 'obj:8 0 R': { value: { '/FT': '/Tx', '/T': 'u:name', '/Kids': ['9 0 R'], '/V': 'u:SECRET-PINNED' } } }] };
    qpdf.write('/u.json', new TextEncoder().encode(JSON.stringify(update)));
    const { code } = qpdf.call(['/in.pdf', '--update-from-json=/u.json', '--object-streams=disable', '/out.pdf']);
    expect(code).toBe(0);
    expect(Buffer.from(qpdf.read('/out.pdf')).toString('latin1')).not.toContain('SECRET-PINNED');
  });
});

describe('answers the page did not check', { timeout: 60_000 }, () => {
  it('refuses a left field, an unlisted choice, a refused text, a field twice, an empty list, and a different count or key', async () => {
    const bytes = fixture('fill-kinds.pdf');
    const { fields, formKey } = await fieldsOf(bytes);
    const engine = makeRun();
    const cases: Record<string, unknown>[] = [
      { answers: [[11, 'x']], fieldCount: fields.length, formKey },
      { answers: [[16, 2]], fieldCount: fields.length, formKey },
      { answers: [[0, 'नमस्ते']], fieldCount: fields.length, formKey },
      { answers: [[7, 'é']], fieldCount: fields.length, formKey },
      { answers: [[8, "O'Brien"]], fieldCount: fields.length, formKey },
      { answers: [[2, 'SECRET-1234567890']], fieldCount: fields.length, formKey },
      { answers: [[15, 'yes']], fieldCount: fields.length, formKey },
      { answers: [[0, 'a'], [0, 'b']], fieldCount: fields.length, formKey },
      { answers: [], fieldCount: fields.length, formKey },
      { answers: [[0, 'a']], fieldCount: fields.length + 1, formKey },
      { answers: [[0, 'a']], fieldCount: fields.length, formKey: '0000000000000000' },
      { answers: [[99, 'a']], fieldCount: fields.length, formKey },
    ];
    for (const options of cases) {
      const error = await engine([bytes], options, () => undefined, tools).catch((caught: unknown) => caught);
      expect(error, JSON.stringify(options)).toBeInstanceOf(AnswerRefused);
      expect(failureKind(error)).toBe('answer-refused');
      expect((error as Error).message).toBe('The answers were refused.');
    }
  });
});

describe('qpdf instances', { timeout: 120_000 }, () => {
  it('starts five at read time for every file qpdf opens, seven in a job that writes and four in one refused', async () => {
    const reads: [string, Uint8Array, Limits?][] = [
      ['a ready form', fixture('fill-kinds.pdf')],
      ['no fields', fixture('text.pdf')],
      ['XFA alone', formPdf([stream('<xdp:xdp/>')], { annots: [''], fields: '', acro: '/XFA 6 0 R' })],
      ['2,001 fields', onePage(Array.from({ length: 2001 }, (_, at) => textField(`f${at}`)))],
      ['past the entries bound', fixture('fill-kinds.pdf'), smaller({ entries: 5 })],
      ['past the reading caps', fixture('compress-json-bomb.pdf')],
    ];
    for (const [name, bytes, bounds] of reads) {
      const counting = countingTools();
      await makeInspect(bounds)(bytes, undefined, counting.tools);
      expect(counting.made(), name).toBe(5);
    }
    const { fields, formKey } = await fieldsOf(fixture('fill-kinds.pdf'));
    for (const answers of [[[15, true]], [[0, 'One'], [32, 'Two'], [5, 'Both']]] as [number, unknown][][]) {
      const counting = countingTools();
      await makeRun()([fixture('fill-kinds.pdf')], { answers, fieldCount: fields.length, formKey }, () => undefined, counting.tools);
      expect(counting.made()).toBe(7);
    }
    const refused = countingTools();
    await makeRun()([fixture('fill-kinds.pdf')], { answers: [[11, 'x']], fieldCount: fields.length, formKey }, () => undefined, refused.tools).catch(() => undefined);
    expect(refused.made()).toBe(4);
  });
});

describe('thrown messages', { timeout: 60_000 }, () => {
  it('hold no field name, label, value, answer, password or file name', async () => {
    const secrets = ['SECRET', 'fill-kinds', 'नमस्ते', 'Zoë', 'open-sesame'];
    const errors: unknown[] = [];
    const { fields, formKey } = await fieldsOf(fixture('fill-kinds.pdf'));
    const engine = makeRun(smaller({ textWork: 10 }));
    errors.push(await engine([fixture('fill-kinds.pdf')], { answers: [[0, 'Zoë SECRET-ANSWER']], fieldCount: fields.length, formKey }, () => undefined, tools).catch((caught: unknown) => caught));
    errors.push(await makeRun()([fixture('fill-kinds.pdf')], { answers: [[0, 'नमस्ते SECRET-ANSWER']], fieldCount: fields.length, formKey }, () => undefined, tools).catch((caught: unknown) => caught));
    errors.push(await makeRun()([fixture('password.pdf')], { answers: [[0, 'SECRET-ANSWER']], fieldCount: 1, formKey, passwords: ['SECRET-wrong'] }, () => undefined, tools).catch((caught: unknown) => caught));
    errors.push(await makeRun()([fixture('text.pdf')], { answers: [[0, 'SECRET-ANSWER']], fieldCount: 1, formKey }, () => undefined, tools).catch((caught: unknown) => caught));
    for (const error of errors) {
      expect(error).toBeInstanceOf(Error);
      for (const secret of secrets) expect(String((error as Error).message), secret).not.toContain(secret);
    }
    expect(changedSentence).not.toMatch(/SECRET/);
  });
});

void pdf;
