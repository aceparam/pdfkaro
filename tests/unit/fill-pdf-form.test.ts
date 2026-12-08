// Fill a form: the plan on forms written by hand for every case of design decision 4, the /Tx check, the engine on the
// shared test set and on fill-kinds.pdf with every filled field read back, the bounds at their edges, the answers it
// refuses, the qpdf instances it starts, and that no thrown message holds anything of a file. Strings only a file holds
// start SECRET-.

import { deflateSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { changedSentence, drawingTextPart, drawnMode, everyOperator, limits, makeInspect, makeRun, setAsideKey, type Limits } from '../../src/engines/tools/fill-pdf-form';
import { OutputLimit, type Qpdf } from '../../src/engines/qpdf';
import { operandCounts } from '../../src/engines/content';
import { fullNameWork, reachedFieldsOf, resolverFor } from '../../src/engines/fields';
import { readPages } from '../../src/engines/pages';
import { plainCopy } from '../../src/engines/plain';
import { AnswerRefused } from '../../src/widget/form-answers';
import { hasRefusedCharacter } from '../../src/widget/form-limits';
import { failureKind } from '../../src/workers/worker-core';
import { watchFetch } from './resize-helpers';
import { makeQpdf, recordingTools } from './stamp-helpers';
import type { EngineTools } from '../../src/engines/types';
import { countingTools, drawnText, edgeDrawingsForm, sharedFontForm, fieldsOf, fill, firstObject, fixture, formPdf, namedForm, objectsOf, pdf, shapes, stream, textField, textLook, tools, valueOf, widgetsByName, withoutRefs } from './fill-helpers';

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
      // Marked content outside the part can hold the old value (/ActualText) or name a /Properties resource (stage 2, privacy).
      '/Other BMC 1 g EMC /Tx BMC (a) Tj EMC 0 g',
      '/Span <</ActualText (SECRET-OLD)>> BDC /Tx BMC BT (SECRET-OLD) Tj ET EMC EMC',
      '/OC /MC0 BDC /Tx BMC EMC EMC',
      // Operands before EMC, or the wrong ones before BMC or BDC, would sit beside the answer (stage 2, security).
      '/Tx BMC (Old secret) EMC',
      '/Tx BMC <</A 1>> EMC',
      '/Tx BMC 1 2 EMC',
      '/Tx /Other BMC EMC',
      '/Tx 1 BDC EMC',
    ]) {
      expect(drawingTextPart(bytesOf(bad)), JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('the drawing check of a box this tool draws (stage 2)', () => {
  it('takes one /Tx part with nothing open before it, or a balanced drawing of lines only', () => {
    expect(drawnMode(bytesOf('0 0 0 RG 0 0 10 10 re S /Tx BMC q BT (Old) Tj ET Q EMC'))).toBe('part');
    expect(drawnMode(bytesOf('0 0 0 RG 0 0 10 10 re S'))).toBe('append');
  });

  it('refuses marked content outside the part and wrong operands on BMC, BDC or EMC', () => {
    for (const bad of [
      '/Span <</ActualText (SECRET-OLD)>> BDC /Tx BMC BT (SECRET-OLD) Tj ET EMC EMC',
      '/OC /MC0 BDC /Tx BMC EMC EMC',
      '/Other BMC EMC /Tx BMC EMC',
      '/Tx BMC (Old secret) EMC',
      '/Tx BMC <</A 1>> EMC',
      '/Tx BMC 1 2 EMC',
      '/Tx /Other BMC EMC',
      '/Tx BMC /Tag BMC EMC EMC',
      '/Tx BMC q BT (x) Tj ET 1 EMC',
    ]) {
      expect(drawnMode(bytesOf(bad)), bad).toBeUndefined();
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
      'lines|text:standard-font:1000',
      'comb|text:standard-font:5',
      'centred|text:standard-font:1000',
      'right|text:standard-font:1000',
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
    // Its listing passes the cap, so the shared reading turns it away first, as every PDF tool does (fix-page-tree-counts).
    expect((await fieldsOf(fixture('compress-json-bomb.pdf'))).outcome).toEqual({ kind: 'unsupported', reason: 'too-many-parts' });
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
      ...tools,
      qpdf: async () => {
        const qpdf = (await tools.qpdf!()) as Qpdf;
        const call = qpdf.call.bind(qpdf);
        qpdf.call = (args: string[], options?: Parameters<Qpdf['call']>[1]) => {
          if (args.includes('--generate-appearances')) drawing.push(args);
          return call(args, options);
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
    ];
    for (const [name, bytes, bounds] of reads) {
      const counting = countingTools();
      await makeInspect(bounds)(bytes, undefined, counting.tools);
      expect(counting.made(), name).toBe(5);
    }
    // A file whose listing passes the cap, or whose page tree fails, is turned away by the shared reading on its one qpdf,
    // as a damaged file is (fix-page-tree-counts).
    for (const [name, bytes] of [['past the reading caps', fixture('compress-json-bomb.pdf')], ['a page tree that lies', fixture('page-tree-lies.pdf')]] as const) {
      const counting = countingTools();
      await makeInspect()(bytes, undefined, counting.tools);
      expect(counting.made(), name).toBe(1);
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

// ---------------------------------------------------------------------------
// add-form-box-drawing: centred, right-aligned, comb and several-line boxes drawn by the engine (design decisions 1 to
// 7). Expected positions are worked by hand from Helvetica's widths (A 667, B 667, Z 611, o 556, ë 556, space 278,
// digits 556, comma and full stop 278).

const address = 'Flat 4, Riverside House, 12 Long Street, Townsville, North County, AB1 2CD, Englan';
const near = (actual: number, expected: number) => expect(Math.abs(actual - expected), `${actual} against ${expected}`).toBeLessThan(0.01);
const latin = (text: string) => Buffer.from(text, 'latin1');
/** A drawing 200 by 22 with these instructions and /Helv in its own resources. */
const look = (inside: string, extra = '') => stream(inside, `/Type /XObject /Subtype /Form /BBox [0 0 200 22] /Resources << /Font << /Helv 4 0 R >> >> ${extra}`);
/** A one-line text widget that is its own field, 200 by 22, on page 5, with /Helv 12. */
const box = (name: string, extra = '') => textField(name, extra);
/** The text a drawn box shows, with nothing else: what the engine writes for one line of codes at x, y. */
const drawn = (colour: string, font: string, size: number, runs: [number, number, string][]) =>
  `/Tx BMC q BT 0 Tr 0 Tc 0 Tw 100 Tz 0 Ts ${colour} /${font} ${size} Tf${runs.map(([x, y, text]) => ` 1 0 0 1 ${x} ${y} Tm (${text}) Tj`).join('')} ET Q EMC`;

describe('boxes this tool draws: which are filled and which are left (decision 2)', { timeout: 120_000 }, () => {
  it('removes inside the /Tx part every operator the content reader knows, the same 73', () => {
    expect([...everyOperator].sort()).toEqual(Object.keys(operandCounts).sort());
  });

  it('fills the four kinds and leaves each new reason at its edge and one past it', async () => {
    const full = `/FirstChar 32 /Widths [${Array.from({ length: 224 }, () => 500).join(' ')}]`;
    const short = `/FirstChar 32 /Widths [${Array.from({ length: 95 }, () => 500).join(' ')}]`;
    const font = (name: string, extra: string) => `<< /Type /Font /Subtype /TrueType /BaseFont /${name} /Encoding /WinAnsiEncoding ${extra} >>`;
    const own = (fontRef: string, inside = '/Tx BMC EMC') => stream(inside, `/Type /XObject /Subtype /Form /BBox [0 0 200 22] /Resources << /Font << /F {${fontRef}} >> >>`);
    const parts: [string, string][] = [
      ['centred', box('centred', '/Q 1')],
      ['right', box('right', '/Q 2')],
      ['q3', box('q3', '/Q 3')],
      ['qhalf', box('qhalf', '/Q 1.5')],
      ['r0', box('r0', '/Q 2 /MK << /R 0 >>')],
      ['r90', box('r90', '/Q 2 /MK << /R 90 >>')],
      ['wide', box('wide', '/Q 1').replace('[20 20 220 42]', '[0 0 14400 20]')],
      ['wider', box('wider', '/Q 1').replace('[20 20 220 42]', '[0 0 14400.5 20]')],
      ['flat', box('flat', '/Q 1').replace('[20 20 220 42]', '[0 20 0 42]')],
      ['nan', box('nan', '/Q 1').replace('[20 20 220 42]', '[0 20 (x) 42]')],
      ['bbox', box('bbox', '/Q 1 /AP << /N {bboxDraw} >>')],
      ['bboxDraw', stream('/Tx BMC EMC', '/Type /XObject /Subtype /Form /BBox [0 0 14400 22] /Resources << /Font << /Helv 4 0 R >> >>')],
      ['bboxBig', box('bboxBig', '/Q 1 /AP << /N {bboxBigDraw} >>')],
      ['bboxBigDraw', stream('/Tx BMC EMC', '/Type /XObject /Subtype /Form /BBox [0 0 14401 22] /Resources << /Font << /Helv 4 0 R >> >>')],
      // Corners must sit within ±14,400 too, or numbers written from them pass what the writer takes (stage 2, code).
      ['bboxEdge', box('bboxEdge', '/Q 1 /AP << /N {bboxEdgeDraw} >>')],
      ['bboxEdgeDraw', stream('/Tx BMC EMC', '/Type /XObject /Subtype /Form /BBox [14200 -14400 14400 -14378] /Resources << /Font << /Helv 4 0 R >> >>')],
      ['bboxFar', box('bboxFar', '/Q 1 /AP << /N {bboxFarDraw} >>')],
      ['bboxFarDraw', stream('/Tx BMC EMC', '/Type /XObject /Subtype /Form /BBox [14201 0 14401 22] /Resources << /Font << /Helv 4 0 R >> >>')],
      ['bboxHuge', box('bboxHuge', '/Q 1 /AP << /N {bboxHugeDraw} >>')],
      ['bboxHugeDraw', stream('/Tx BMC EMC', '/Type /XObject /Subtype /Form /BBox [10000000000000000 0 10000000000000200 22] /Resources << /Font << /Helv 4 0 R >> >>')],
      ['rectFar', box('rectFar', '/Q 1').replace('[20 20 220 42]', '[14300 20 14500 42]')],
      ['size1000', box('size1000', '/Q 1').replace('/Helv 12 Tf', '/Helv 1000 Tf')],
      ['size1000.5', box('size1000.5', '/Q 1').replace('/Helv 12 Tf', '/Helv 1000.5 Tf')],
      ['size0', box('size0', '/Q 1').replace('/Helv 12 Tf', '/Helv 0 Tf')],
      ['comb', box('comb', '/Ff 16777216 /MaxLen 1000')],
      ['comb1', box('comb1', '/Ff 16777216 /MaxLen 1')],
      ['comb1001', box('comb1001', '/Ff 16777216 /MaxLen 1001')],
      ['comb0', box('comb0', '/Ff 16777216 /MaxLen 0')],
      ['combNone', box('combNone', '/Ff 16777216')],
      ['combLines', box('combLines', '/Ff 16781312')],
      ['lines', box('lines', '/Ff 4096 /V (one line)')],
      ['linesBreak', box('linesBreak', '/Ff 4096 /V (SECRET-a\\nb)')],
      ['widths', box('widths', '/Q 1 /AP << /N {widthsDraw} >>').replace('/Helv 12 Tf', '/F 12 Tf')],
      ['widthsDraw', own('widthsFont')],
      ['widthsFont', font('Arial', full)],
      ['short', box('short', '/Q 1 /AP << /N {shortDraw} >>').replace('/Helv 12 Tf', '/F 12 Tf')],
      ['shortDraw', own('shortFont')],
      ['shortFont', font('Arial', short)],
      ['missing', box('missing', '/Q 1 /AP << /N {missingDraw} >>').replace('/Helv 12 Tf', '/F 12 Tf')],
      ['missingDraw', own('missingFont')],
      ['missingFont', font('Arial', `${short} /FontDescriptor << /Type /FontDescriptor /FontName /Arial /MissingWidth 500 >>`)],
      ['unmeasured', box('unmeasured', '/Q 1 /AP << /N {unmeasuredDraw} >>').replace('/Helv 12 Tf', '/F 12 Tf')],
      ['unmeasuredDraw', own('unmeasuredFont')],
      ['unmeasuredFont', '<< /Type /Font /Subtype /Type1 /BaseFont /Arial /Encoding /WinAnsiEncoding >>'],
      ['plainWidths', box('plainWidths', '/Q 2 /AP << /N {plainDraw} >>').replace('/Helv 12 Tf', '/F 12 Tf')],
      ['plainDraw', own('plainFont')],
      ['plainFont', `<< /Type /Font /Subtype /TrueType /BaseFont /Arial /Encoding << /BaseEncoding /MacRomanEncoding >> ${short} >>`],
      ['inside', box('inside', '/Q 1 /AP << /N {insideDraw} >>')],
      ['insideDraw', look('/Tx BMC q BT /Helv 12 Tf (SECRET-OLD) Tj ET EMC')],
      ['open', box('open', '/Q 1 /AP << /N {openDraw} >>')],
      ['openDraw', look('BT /Tx BMC EMC ET')],
      ['linesOnly', box('linesOnly', '/Ff 16777216 /MaxLen 5 /AP << /N {linesOnlyDraw} >>')],
      ['linesOnlyDraw', look('0 0 0 RG 0.5 0.5 199 21 re S 40 0 m 40 22 l S')],
      ['linesOpen', box('linesOpen', '/Ff 16777216 /MaxLen 5 /AP << /N {linesOpenDraw} >>')],
      ['linesOpenDraw', look('q 0 0 0 RG 40 0 m 40 22 l S')],
      ['linesMarked', box('linesMarked', '/Ff 16777216 /MaxLen 5 /AP << /N {linesMarkedDraw} >>')],
      ['linesMarkedDraw', look('/Other BMC 40 0 m 40 22 l S EMC')],
      ['linesText', box('linesText', '/Ff 16777216 /MaxLen 5 /AP << /N {linesTextDraw} >>')],
      ['linesTextDraw', look('BT /Helv 12 Tf (SECRET-OLD) Tj ET')],
      ['marker', box('marker', '/Q 1 /AP << /N {markerDraw} >>')],
      ['markerDraw', look('% /PDFkaroTxStart\n/Tx BMC EMC')],
      ['state', box('state', '/Q 1 /AP << /N {stateDraw} >>')],
      ['stateDraw', look('3 Tr 5 Tc /Tx BMC q BT /Helv 12 Tf 2 6 Td (Old) Tj ET Q EMC')],
      ['actual', box('actual', '/Q 1 /AP << /N {actualDraw} >>')],
      ['actualDraw', look('/Span <</ActualText (SECRET-OLD)>> BDC /Tx BMC BT /Helv 12 Tf (SECRET-OLD) Tj ET EMC EMC')],
      ['layered', box('layered', '/Q 1 /AP << /N {layeredDraw} >>')],
      ['layeredDraw', look('/OC /MC0 BDC 0 0 0 RG 0 0 m 10 10 l S EMC /Tx BMC EMC')],
      ['drop', `<< /Type /Annot /Subtype /Widget /FT /Ch /Ff 131072 /Q 1 /T (drop) /Rect [20 20 220 42] /P 5 0 R /F 4 /DA (/Helv 12 Tf 0 g) /Opt [(India) (Peru)] >>`],
    ];
    const names = parts.map(([name]) => name).filter((name) => !/(Draw|Font)$/.test(name));
    const { fields } = await fieldsOf(namedForm(parts, names));
    expect(shapes(fields)).toEqual([
      'centred|text:standard-font:1000',
      'right|text:standard-font:1000',
      'q3|left:cannot-check',
      'qhalf|left:cannot-check',
      'r0|text:standard-font:1000',
      'r90|left:cannot-check',
      'wide|text:standard-font:1000',
      'wider|left:cannot-check',
      'flat|left:cannot-check',
      'nan|left:cannot-check',
      'bbox|text:standard-font:1000',
      'bboxBig|left:cannot-check',
      'bboxEdge|text:standard-font:1000',
      'bboxFar|left:cannot-check',
      'bboxHuge|left:cannot-check',
      'rectFar|left:cannot-check',
      'size1000|text:standard-font:1000',
      'size1000.5|left:cannot-check',
      'size0|text:standard-font:1000',
      'comb|text:standard-font:1000',
      'comb1|text:standard-font:1',
      'comb1001|left:cannot-check',
      'comb0|left:cannot-check',
      'combNone|left:cannot-check',
      'combLines|text:standard-font:1000',
      'lines|text:standard-font:1000',
      'linesBreak|left:cannot-check',
      'widths|text:standard-font:1000',
      'short|left:cannot-check',
      'missing|text:standard-font:1000',
      'unmeasured|left:cannot-check',
      'plainWidths|text:plain-ascii:1000',
      'inside|left:cannot-check',
      'open|left:cannot-check',
      'linesOnly|text:standard-font:5',
      'linesOpen|left:cannot-check',
      'linesMarked|left:cannot-check',
      'linesText|left:cannot-check',
      'marker|left:cannot-check',
      'state|text:standard-font:1000',
      'actual|left:cannot-check',
      'layered|left:cannot-check',
      'drop|choice',
    ]);
  });
});

describe('boxes this tool draws: what the new file holds (decisions 1, 4 and 5)', { timeout: 120_000 }, () => {
  it('fills fill-kinds.pdf’s four boxes, drawn where decision 4 puts them, with the border kept and “Old” gone', async () => {
    const { output, fields } = await fill(fixture('fill-kinds.pdf'), [
      [22, address],
      [23, 'AB1'],
      [24, 'Zoë 42'],
      [25, '12,345.67'],
    ]);
    expect(fields.slice(22, 26).map((field) => field.kind)).toEqual(['text', 'text', 'text', 'text']);
    const { found } = await widgetsByName(output);
    const byName = (name: string) => found.find((each) => each.name === name)!;
    expect(byName('lines').field['/V']).toBe(`u:${address}`);
    expect(byName('comb').field['/V']).toBe('u:AB1');
    expect(byName('centred').field['/V']).toBe('u:Zoë 42');
    expect(byName('right').field['/V']).toBe('u:12,345.67');
    const border = '0 0 0 RG 0.5 0.5 199 21 re S ';
    // Centred: “Zoë 42” is 3,113 thousandths, 37.356 pt at 12 pt: (200 − 37.356) / 2 = 81.322. Baseline 6.2.
    expect(byName('centred').drawing).toBe(`${border}${drawn('0 g', 'Helv', 12, [[81.322, 6.2, 'Zo\\353 42']])}`);
    // Right: “12,345.67” is 4,448 thousandths, 53.376 pt: 200 − 2 − 53.376 = 144.624, two border widths in (stage 2, UX).
    expect(byName('right').drawing).toBe(`${border}${drawn('0 g', 'Helv', 12, [[144.624, 6.2, '12,345.67']])}`);
    // Comb of 5 cells of 40 pt: A and B 8.004 pt wide, 1 6.672 pt.
    expect(byName('comb').drawing).toBe(
      `${border}${drawn('0 g', 'Helv', 12, [
        [15.998, 6.2, 'A'],
        [55.998, 6.2, 'B'],
        [96.664, 6.2, '1'],
      ])}`,
    );
    for (const name of ['lines', 'comb', 'centred', 'right']) {
      expect(byName(name).drawing, name).not.toContain('Old');
      expect(byName(name).drawing, name).not.toContain('12345');
      expect(byName(name).drawing.startsWith(`${border}/Tx BMC q BT 0 Tr 0 Tc 0 Tw 100 Tz 0 Ts`), name).toBe(true);
    }
    // PDF.js's text extraction finds each answer where decision 4 puts it.
    const centred = await drawnText(output, 'centred');
    expect(centred.map((item) => item.str).join('')).toBe('Zoë 42');
    near(centred[0]!.x, 81.322);
    near(centred[0]!.y, 6.2);
    const right = await drawnText(output, 'right');
    expect(right.map((item) => item.str).join('')).toBe('12,345.67');
    near(right[0]!.x, 144.624);
    const comb = await drawnText(output, 'comb');
    expect(comb.map((item) => item.str)).toEqual(['A', 'B', '1']);
    comb.forEach((item, at) => near(item.x, [15.998, 55.998, 96.664][at]!));
    // Several lines: room 196, first baseline 22 − 2 − 9.6 = 10.4, then 10.4 − 14.4 = −4 (top 5.6, still in the box),
    // and the third line's top (−18.4 + 9.6) is below it, so not written.
    const lines = await drawnText(output, 'lines');
    expect(lines.map((item) => item.y).map((y) => Math.round(y * 100) / 100)).toEqual([10.4, -4]);
    for (const item of lines) near(item.x, 2);
    expect(address.startsWith(`${lines[0]!.str} ${lines[1]!.str}`)).toBe(true);
    expect(lines[0]!.str.length).toBeGreaterThan(20);
  });

  it('writes a box with no drawing as a new drawing the size of its box, with its font', async () => {
    const bytes = namedForm([['c', box('c', '/Q 1')]], ['c']);
    const { output } = await fill(bytes, [[0, 'AB']]);
    const { found, objects } = await widgetsByName(output);
    // “AB” is 16.008 pt at 12 pt: (200 − 16.008) / 2 = 91.996.
    expect(found[0]!.drawing).toBe(drawn('0 g', 'Helv', 12, [[91.996, 6.2, 'AB']]));
    const dict = valueOf(objects, (found[0]!.dict['/AP'] as Record<string, unknown>)['/N']) as Record<string, unknown>;
    expect(dict['/BBox']).toEqual([0, 0, 200, 22]);
    const fonts = valueOf(objects, (valueOf(objects, dict['/Resources']) as Record<string, unknown>)['/Font']) as Record<string, unknown>;
    expect(valueOf(objects, fonts['/Helv'])).toMatchObject({ '/BaseFont': '/Helvetica' });
    const text = await drawnText(output, 'c');
    near(text[0]!.x, 91.996);
    near(text[0]!.y, 6.2);
  });

  it('sets the full text state, so “3 Tr 5 Tc” before the part reaches nothing, and keeps those bytes', async () => {
    const bytes = namedForm([['s', box('s', '/Q 1 /AP << /N {d} >>')], ['d', look('3 Tr 5 Tc /Tx BMC q BT /Helv 12 Tf 2 6 Td (Old) Tj ET Q EMC')]], ['s']);
    const { output } = await fill(bytes, [[0, 'AB']]);
    expect((await widgetsByName(output)).found[0]!.drawing).toBe(`3 Tr 5 Tc ${drawn('0 g', 'Helv', 12, [[91.996, 6.2, 'AB']])}`);
  });

  it('keeps a drawing of lines only byte for byte inside q LF … LF Q LF, the part after it, even ending in a comment or an operator', async () => {
    for (const old of ['0 0 0 RG 0.5 0.5 199 21 re S 40 0 m 40 22 l S', '0 0 0 RG 40 0 m 40 22 l S % a comment with no line end', '0 0 0 RG 40 0 m 40 22 l S']) {
      const bytes = namedForm([['c', box('c', '/Ff 16777216 /MaxLen 5 /AP << /N {d} >>')], ['d', look(old)]], ['c']);
      const { output } = await fill(bytes, [[0, 'AB']]);
      const drawing = (await widgetsByName(output)).found[0]!.drawing;
      // Cells of 40: A and B 8.004 wide.
      expect(drawing, old).toBe(`q\n${old}\nQ\n${drawn('0 g', 'Helv', 12, [
        [15.998, 6.2, 'A'],
        [55.998, 6.2, 'B'],
      ])}`);
      expect(drawingTextPart(new Uint8Array(latin(drawing))), old).toBe(true);
      expect((await drawnText(output, 'c')).map((item) => item.str)).toEqual(['A', 'B']);
    }
  });

  it('draws a centred widget itself and leaves its left-aligned sibling to qpdf, exactly as before this change', async () => {
    const pair = (q: string) =>
      namedForm(
        [
          ['field', '<< /FT /Tx /T (pair) /V (Old) /DA (/Helv 12 Tf 0 g) /Kids [{a} {b}] >>'],
          ['a', `<< /Type /Annot /Subtype /Widget /Parent {field} /Rect [20 20 220 42] /P 5 0 R /F 4 ${q} /AP << /N {da} >> >>`],
          ['b', '<< /Type /Annot /Subtype /Widget /Parent {field} /Rect [20 60 220 82] /P 5 0 R /F 4 /AP << /N {db} >> >>'],
          ['da', look('0 0 0 RG 0.5 0.5 199 21 re S /Tx BMC q BT /Helv 12 Tf 2 6 Td (Old) Tj ET Q EMC')],
          ['db', look('0 0 0 RG 0.5 0.5 199 21 re S /Tx BMC q BT /Helv 12 Tf 2 6 Td (Old) Tj ET Q EMC')],
        ],
        ['field'],
        { onPage: ['a', 'b'] },
      );
    const before = (await widgetsByName((await fill(pair(''), [[0, 'New answer']])).output)).found;
    const after = (await widgetsByName((await fill(pair('/Q 1'), [[0, 'New answer']])).output)).found;
    expect(after[1]!.drawing).toBe(before[1]!.drawing);
    expect(after[1]!.drawing).toContain('(New answer)');
    // “New answer”: N 722, e 556, w 722, space 278, a 556, n 556, s 500, w 722, e 556, r 333 = 5,501 thousandths,
    // 66.012 pt, so (200 − 66.012) / 2 = 66.994.
    expect(after[0]!.drawing).toBe(`0 0 0 RG 0.5 0.5 199 21 re S ${drawn('0 g', 'Helv', 12, [[66.994, 6.2, 'New answer']])}`);
    expect(after[0]!.field['/V']).toBe('u:New answer');
  });

  it('leaves a centred drop-down to qpdf, drawn exactly as one with no /Q', async () => {
    const drop = (q: string) => namedForm([['d', `<< /Type /Annot /Subtype /Widget /FT /Ch /Ff 131072 ${q} /T (drop) /Rect [20 20 220 42] /P 5 0 R /F 4 /DA (/Helv 12 Tf 0 g) /Opt [(India) (Peru)] /V (India) /AP << /N {l} >> >>`], ['l', look('/Tx BMC EMC')]], ['d']);
    const plain = (await widgetsByName((await fill(drop(''), [[0, 1]])).output)).found[0]!;
    const centred = (await widgetsByName((await fill(drop('/Q 1'), [[0, 1]])).output)).found[0]!;
    expect(centred.drawing).toBe(plain.drawing);
    expect(centred.drawing).toContain('(Peru)');
  });

  it('gives each of two centred fields sharing one drawing its own copy, the other showing nothing new', async () => {
    const bytes = namedForm(
      [
        ['a', box('a', '/Q 1 /AP << /N {d} >>')],
        ['b', box('b', '/Q 1 /AP << /N {d} >>').replace('[20 20 220 42]', '[20 60 220 82]')],
        ['d', look('0 0 0 RG 0.5 0.5 199 21 re S /Tx BMC q BT /Helv 12 Tf 2 6 Td (Shared) Tj ET Q EMC')],
      ],
      ['a', 'b'],
    );
    const { output } = await fill(bytes, [[0, 'Only A']]);
    const { found } = await widgetsByName(output);
    expect(found[0]!.drawing).toContain('(Only A)');
    expect(found[1]!.drawing).toBe('0 0 0 RG 0.5 0.5 199 21 re S /Tx BMC q BT /Helv 12 Tf 2 6 Td (Shared) Tj ET Q EMC');
  });

  it('sizes boxes with size 0 for each kind', async () => {
    const bytes = namedForm(
      [
        ['small', box('small', '/Q 1').replace('[20 20 220 42]', '[20 20 120 31]').replace('/Helv 12 Tf', '/Helv 0 Tf')],
        ['comb', box('comb', '/Ff 16777216 /MaxLen 5').replace('/Helv 12 Tf', '/Helv 0 Tf')],
        ['lines', box('lines', '/Ff 4096').replace('[20 20 220 42]', '[20 20 220 60]').replace('/Helv 12 Tf', '/Helv 0 Tf')],
      ],
      ['small', 'comb', 'lines'],
    );
    const { output } = await fill(bytes, [
      [0, 'x'.repeat(49)],
      [1, 'AB'],
      [2, 'word '.repeat(119) + 'end'],
    ]);
    // 100 × 11: (11 − 2) / 1.2 = 7.5 for the height; 49 × 0.5 = 24.5 at 1 pt, (100 − 2) / 24.5 = 4 for the width.
    expect((await drawnText(output, 'small'))[0]!.size).toBe(4);
    // A cell of 40 and a box 22 high: 11, qpdf's own.
    expect((await drawnText(output, 'comb'))[0]!.size).toBe(11);
    const lines = await drawnText(output, 'lines');
    expect(lines[0]!.size).toBeGreaterThanOrEqual(4);
    expect(lines[0]!.size).toBeLessThan(11);
    expect((lines[0]!.size * 2) % 1).toBe(0);
  });
});

describe('boxes this tool draws: the right edge follows the border (stage 2, UX)', { timeout: 120_000 }, () => {
  it('ends a right-aligned answer two border widths from the edge: 2 pt by default, 6 pt for /BS /W 3, 4 pt for /Border [0 0 2]', async () => {
    const bytes = namedForm(
      [
        ['plain', box('plain', '/Q 2')],
        ['bs', box('bs', '/Q 2 /BS << /W 3 >>')],
        ['border', box('border', '/Q 2 /Border [0 0 2]')],
        ['thin', box('thin', '/Q 2 /BS << /W 0 >>')],
      ],
      ['plain', 'bs', 'border', 'thin'],
    );
    const { output } = await fill(bytes, [
      [0, 'AB'],
      [1, 'AB'],
      [2, 'AB'],
      [3, 'AB'],
    ]);
    // “AB” is 16.008 pt at 12 pt; a border of 0 still keeps the 2 pt of a 1 pt one.
    for (const [name, x] of [['plain', 200 - 2 - 16.008], ['bs', 200 - 6 - 16.008], ['border', 200 - 4 - 16.008], ['thin', 200 - 2 - 16.008]] as const) {
      near((await drawnText(output, name))[0]!.x, x);
    }
  });
});

describe('a font entry that is not a font (fix-flatten-font-lookup)', { timeout: 60_000 }, () => {
  /** A drawing showing nothing, whose own /Font lists /Helv as `entry`, as written. */
  const drawing = (entry: string) => stream('/Tx BMC EMC', `/Type /XObject /Subtype /Form /BBox [0 0 200 22] /Resources << /Font << /Helv ${entry} >> >>`);
  const parts: [string, string][] = [
    ['five', textField('five', '/AP << /N {fiveDraw} >>')],
    ['fiveDraw', drawing('5')],
    ['streamed', textField('streamed', '/AP << /N {streamedDraw} >>')],
    ['streamedDraw', drawing('{notFont}')],
    ['notFont', stream('BT ET')],
    ['centred', textField('centred', '/Q 1 /AP << /N {centredDraw} >>')],
    ['centredDraw', drawing('5')],
    ['nulled', textField('nulled', '/AP << /N {nulledDraw} >>')],
    ['nulledDraw', drawing('null')],
    ['nullObject', textField('nullObject', '/AP << /N {nullObjectDraw} >>')],
    ['nullObjectDraw', drawing('{nothing}')],
    ['nothing', 'null'],
    ['plain', textField('plain', '/AP << /N {plainDraw} >>')],
    ['plainDraw', textLook()],
  ];
  const names = ['five', 'streamed', 'centred', 'nulled', 'nullObject', 'plain'];
  const bytes = () => namedForm(parts, names);

  it('leaves a box whose drawing lists its font as a number or a stream, left-aligned or centred, and fills /DR\'s font when the entry is null', async () => {
    const { fields } = await fieldsOf(bytes());
    expect(shapes(fields)).toEqual([
      'five|left:cannot-check',
      'streamed|left:cannot-check',
      'centred|left:cannot-check',
      'nulled|text:standard-font:1000',
      'nullObject|text:standard-font:1000',
      'plain|text:standard-font:1000',
    ]);
  });

  it('keeps the boxes it leaves byte for byte when another field is filled, and fills the null-entry boxes with /DR\'s font', async () => {
    const before = await widgetsByName(bytes());
    const { output } = await fill(bytes(), [
      [3, 'Null entry'],
      [4, 'Null object'],
      [5, 'Plain answer'],
    ]);
    const after = await widgetsByName(output);
    for (const name of ['five', 'streamed', 'centred']) {
      const [was, now] = [before.found.find((each) => each.name === name)!, after.found.find((each) => each.name === name)!];
      expect(withoutRefs(now.dict), name).toEqual(withoutRefs(was.dict));
      expect(now.drawing, name).toBe(was.drawing);
    }
    expect(after.found.find((each) => each.name === 'nulled')!.drawing).toContain('(Null entry)');
    expect(after.found.find((each) => each.name === 'nullObject')!.drawing).toContain('(Null object)');
    expect(after.found.find((each) => each.name === 'plain')!.drawing).toContain('(Plain answer)');
  });
});

describe('boxes this tool draws: bounds (decision 7)', { timeout: 300_000 }, () => {
  it('counts its drawing in the text work: the job gives the file at the bound and stops one past it', async () => {
    const bytes = namedForm([['c', box('c', '/Q 1')]], ['c']);
    const data = drawn('0 g', 'Helv', 12, [[91.996, 6.2, 'AB']]);
    // The /DA (15) and the answer (2), the layout's one pass (2), the drawing written, and the new resources object as
    // copyCost counts it: two dictionaries (2 each), the keys /Font and /Helv (5 + 3 each) and a reference (12).
    const work = 15 + 2 + 2 + data.length + (2 + 8 + 2 + 8 + 12);
    expect((await fill(bytes, [[0, 'AB']], undefined, { bounds: smaller({ textWork: work }) })).output.length).toBeGreaterThan(0);
    const error = await fill(bytes, [[0, 'AB']], undefined, { bounds: smaller({ textWork: work - 1 }) }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(OutputLimit);
  });

  it('counts the size of a /Font dictionary it copies, not only its keys, before writing it (stage 2, security)', async () => {
    // 50 centred boxes, each with its own drawing whose /Resources /Font is one shared dictionary holding a 20,000-number
    // array; /Helv only in /DR, so each drawing's resources are copied with /Helv added.
    const big = Array.from({ length: 20_000 }, (_, at) => String(at % 10)).join(' ');
    const parts: [string, string][] = [['fonts', `<< /Big [${big}] >>`]];
    const names: string[] = [];
    for (let at = 0; at < 50; at++) {
      parts.push([`c${at}`, box(`c${at}`, `/Q 1 /AP << /N {d${at}} >>`)]);
      parts.push([`d${at}`, stream('/Tx BMC EMC', '/Type /XObject /Subtype /Form /BBox [0 0 200 22] /Resources << /Font {fonts} >>')]);
      names.push(`c${at}`);
    }
    const bytes = namedForm(parts, names);
    const answers = names.map((_, at): [number, string] => [at, 'AB']);
    // About 40 KB written per copy, 2 MB in all: past a 1 MiB text work, the job stops before writing.
    const error = await fill(bytes, answers, undefined, { bounds: smaller({ textWork: 1024 * 1024 }) }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(OutputLimit);
    // With room for it, the file is given.
    expect((await fill(bytes, answers)).output.length).toBeGreaterThan(0);
  });

  it('copies one shared drawing’s direct resources of 1,000,000 fonts once for 1,000 boxes, in time that follows the file', async () => {
    const fonts = Array.from({ length: 1_000_000 }, (_, at) => `/F${at} 4 0 R`).join(' ');
    const kids = Array.from({ length: 1000 }, (_, at) => `{w${at}}`).join(' ');
    const parts: [string, string][] = [
      ['field', `<< /FT /Tx /T (many) /Q 1 /DA (/Helv 12 Tf 0 g) /Kids [${kids}] >>`],
      ['d', stream('0 0 0 RG 0.5 0.5 199 21 re S /Tx BMC EMC', `/Type /XObject /Subtype /Form /BBox [0 0 200 22] /Resources << /Font << ${fonts} >> >>`)],
      ...Array.from({ length: 1000 }, (_, at): [string, string] => [`w${at}`, `<< /Type /Annot /Subtype /Widget /Parent {field} /Rect [20 20 220 42] /P 5 0 R /F 4 /AP << /N {d} >> >>`]),
    ];
    const ids = new Map(parts.map(([name], at) => [name, `${firstObject(1) + at} 0 R`]));
    const list = Array.from({ length: 1000 }, (_, at) => ids.get(`w${at}`)).join(' ');
    const bytes = formPdf(
      parts.map(([, text]) => text.replace(/\{([A-Za-z0-9]+)\}/g, (_, name: string) => ids.get(name)!)),
      { annots: [list], fields: ids.get('field')! },
    );
    const started = performance.now();
    const { output, fields } = await fill(bytes, [[0, 'Many']]);
    const took = performance.now() - started;
    expect(shapes(fields)).toEqual(['many|text:standard-font:1000']);
    const { found, objects } = await widgetsByName(output);
    expect(found).toHaveLength(1000);
    const resources = new Set(found.map((widget) => (valueOf(objects, (widget.dict['/AP'] as Record<string, unknown>)['/N']) as Record<string, unknown>)['/Resources']));
    expect(resources.size).toBe(1);
    const [shared] = [...resources];
    expect(typeof shared).toBe('string');
    const sharedFonts = (valueOf(objects, shared) as Record<string, unknown>)['/Font'] as Record<string, unknown>;
    expect(Object.keys(sharedFonts)).toHaveLength(1_000_001);
    expect(found[999]!.drawing).toContain('(Many)');
    // Linear: a copy per box would be 10⁹ entries.
    expect(took).toBeLessThan(120_000);
    console.log(`1,000 boxes over 1,000,000 fonts: ${Math.round(took)} ms`);
  });
});

describe('boxes this tool draws: instances and messages', { timeout: 120_000 }, () => {
  it('starts seven qpdf instances in a job that draws boxes, as in any writing job', async () => {
    const { fields, formKey } = await fieldsOf(fixture('fill-kinds.pdf'));
    const counting = countingTools();
    await makeRun()([fixture('fill-kinds.pdf')], { answers: [[24, 'Zoë'], [23, 'AB'], [22, 'a b c'], [0, 'x']], fieldCount: fields.length, formKey }, () => undefined, counting.tools);
    expect(counting.made()).toBe(7);
  });

  it('puts nothing of a drawn answer into a thrown message', async () => {
    // A centred box with no drawing, so a small text work changes nothing the plan reads, and the drawing passes it.
    const bytes = namedForm([['centred', box('centred', '/Q 1')]], ['centred']);
    const { fields, formKey } = await fieldsOf(bytes);
    const error = await makeRun(smaller({ textWork: 40 }))([bytes], { answers: [[0, 'Zoë SECRET-ANSWER']], fieldCount: fields.length, formKey }, () => undefined, tools).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(OutputLimit);
    for (const secret of ['SECRET', 'Zoë', 'centred']) expect(String((error as Error).message)).not.toContain(secret);
  });
});

// ---------------------------------------------------------------------------
// qpdf's copies when it draws a box with a font found only in /AcroForm /DR, and drawings judged one by one
// (fix-field-drawing-reads, tasks 1.4 and 1.5).

describe('qpdf\'s copies of a shared font list, counted before qpdf draws', { timeout: 300_000 }, () => {
  /** The answers a run gives: every text field it can fill (or the first `count`). */
  async function answersFor(bytes: Uint8Array, count = Infinity) {
    const { fields, formKey } = await fieldsOf(bytes);
    const answers = fields.flatMap((field, at): [number, string][] => (field.kind === 'text' ? [[at, 'xyz']] : [])).slice(0, count);
    return { answers, fieldCount: fields.length, formKey };
  }

  /** Reads the file, answers every text field it can fill (or the first `count`), and runs the job with a recording qpdf. */
  async function answerAll(bytes: Uint8Array, count = Infinity, given?: Awaited<ReturnType<typeof answersFor>>) {
    const options = given ?? (await answersFor(bytes, count));
    const recording = recordingTools();
    const started = performance.now();
    const outcome = await makeRun()([bytes], options, () => {}, recording.tools).catch((error: Error) => error);
    const drew = recording.calls.flat().some((args) => args.includes('--generate-appearances'));
    return { outcome, seconds: (performance.now() - started) / 1000, drew, made: recording.made(), answered: options.answers.length };
  }

  /** Thrown by `stoppingTools` at qpdf's drawing call, so a job's work up to it can be timed. */
  const reachedDrawing = new Error('reached the drawing');
  /** qpdf as the job uses it, except that the call that would draw the boxes throws `reachedDrawing` instead. */
  function stoppingTools(): EngineTools {
    return {
      fflate: tools.fflate,
      qpdf: async () => {
        const qpdf = await makeQpdf();
        const call = qpdf.call.bind(qpdf);
        qpdf.call = (args: string[], options?: Parameters<Qpdf['call']>[1]) => {
          const all = args.flatMap((arg) => (arg.startsWith('@') ? new TextDecoder().decode(qpdf.read(arg.slice(1))).split('\n') : [arg]));
          if (all.includes('--generate-appearances')) throw reachedDrawing;
          return call(args, options);
        };
        return qpdf;
      },
    };
  }

  /**
   * The reference: the same job on a form of the same boxes and the same size whose shared list names the field font, so
   * qpdf would copy nothing and nothing is counted (`own`), timed up to qpdf's drawing call. It does the fixed work every
   * case pays (the plain copy, reading the pages, the drawing read and the plan), on the same number of bytes.
   */
  async function referenceSeconds(bytes: Uint8Array, given: Awaited<ReturnType<typeof answersFor>>) {
    const started = performance.now();
    const outcome = await makeRun()([bytes], given, () => {}, stoppingTools()).catch((error: unknown) => error);
    expect(outcome).toBe(reachedDrawing);
    return (performance.now() - started) / 1000;
  }

  // The time a refused case may take, against its reference timed in the same test (the follow-up of CLAUDE.md entry 50,
  // taken for this test because it held up PR #64 in CI): `bounded <= slope × reference + allowance`. Alone, a refused case
  // takes 0.8 to 1.05 times its reference. Letting the job go on to qpdf's drawing takes 2.4 times (one box) to 24 times
  // (1,000 boxes); counting each box's copies afresh with the check after every box takes 14 to 57 times on many boxes (one box is not affected).
  const slope = 1.5;
  const allowance = 0.2;
  // A ceiling on the shared work, not the copy bound: a later change that walks the shared list once per box in a step
  // every case pays would slow the reference as much as the refused case, so the ratio alone would not see it. 10 s is
  // about three times the slowest CI reading of the old check (3.65 s) and under these shapes' cost before the bound
  // (14.9 s for 1,000 × 30,000; 32 s for 2,000 × 100,000).
  const sharedCeiling = 10;

  for (const [label, bytes, answered, reference] of [
    ['1,000 boxes over one shared 30,000-entry font list', sharedFontForm(1000, 30_000), 1000, sharedFontForm(1000, 30_000, { own: true })],
    ['the same with each drawing\'s own resources naming the shared list', sharedFontForm(1000, 30_000, { direct: true }), 1000, sharedFontForm(1000, 30_000, { direct: true, own: true })],
    ['2,000 boxes over one shared 100,000-entry font list', sharedFontForm(2000, 100_000), 2000, sharedFontForm(2000, 100_000, { own: true })],
    // With `junk` the shared resources hold no font list, so `own` would change nothing: the plain `own` form of the same
    // boxes and size is the reference.
    ['1,000 boxes over shared resources of 30,000 keys and no font list', sharedFontForm(1000, 30_000, { junk: true }), 1000, sharedFontForm(1000, 30_000, { own: true })],
    ['one box over a 50,000-entry font list', sharedFontForm(1, 50_000), 1, sharedFontForm(1, 50_000, { own: true })],
  ] as const) {
    it(`stops before qpdf draws: ${label}`, async () => {
      const given = await answersFor(bytes);
      const referenceGiven = await answersFor(reference);
      expect(referenceGiven.answers).toHaveLength(answered);
      // Two rounds, each timing the reference then the refused case back to back; the shortest of each is compared, as in
      // rebuild.test.ts, so a pause from other test files on a loaded machine does not decide the result.
      let referenceTime = Infinity;
      let boundedTime = Infinity;
      const results: Awaited<ReturnType<typeof answerAll>>[] = [];
      for (let round = 0; round < 2; round += 1) {
        referenceTime = Math.min(referenceTime, await referenceSeconds(reference, referenceGiven));
        const result = await answerAll(bytes, Infinity, given);
        results.push(result);
        boundedTime = Math.min(boundedTime, result.seconds);
      }
      for (const result of results) {
        expect(result.answered).toBe(answered);
        expect(result.outcome).toBeInstanceOf(OutputLimit);
        expect(result.drew).toBe(false);
        // Plain copy (2), reading pages (1) and the drawing read (1): as any job refused before writing.
        expect(result.made).toBe(4);
      }
      console.log(`${label}: refused in ${boundedTime.toFixed(3)} s, reference ${referenceTime.toFixed(3)} s`);
      expect(boundedTime).toBeLessThanOrEqual(slope * referenceTime + allowance);
      expect(referenceTime).toBeLessThan(sharedCeiling);
      expect(boundedTime).toBeLessThan(sharedCeiling);
    });
  }

  it('counts nothing when the shared list names the field font, so qpdf copies nothing and the job gives the file', async () => {
    const result = await answerAll(sharedFontForm(1000, 30_000, { own: true }));
    expect(result.outcome).toBeInstanceOf(Array);
    expect(result.drew).toBe(true);
  });

  it('lets one answered box over the 30,000-entry list through, as one copy is within the bound', async () => {
    const result = await answerAll(sharedFontForm(1000, 30_000), 1);
    expect(result.outcome).toBeInstanceOf(Array);
    expect(result.drew).toBe(true);
  });
});

describe('field drawings judged one by one', { timeout: 120_000 }, () => {
  it('leaves only the fields whose drawing our decoder does not take, and every other field can be filled', async () => {
    const { fields } = await fieldsOf(edgeDrawingsForm());
    expect(Object.fromEntries(fields.map((field) => [field.label, field.kind === 'left' ? field.why : field.kind]))).toEqual({
      good: 'text',
      cut: 'cannot-check',
      trailing: 'text',
      badAdler: 'text',
      png12: 'text',
      tiff2: 'text',
      predictor5: 'cannot-check',
      rawDeflate: 'cannot-check',
      fKey: 'cannot-check',
      arrayFilter: 'text',
      empty: 'cannot-check',
    });
  });
});
