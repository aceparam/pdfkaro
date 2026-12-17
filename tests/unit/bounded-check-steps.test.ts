// bound-final-check, tasks 2.3 to 2.6: the structural check against qpdf's own `--check`, `pruneMode`'s answers on
// each shape (and that a page selection it lets qpdf prune stays quick), Repair PDF's "nothing to repair", and a guard
// that no engine runs `--check` again.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { freshQpdf } from '../../src/engines/plain';
import { pruneBudget, pruneMode, type Removal } from '../../src/engines/page-resources';
import { checkWritten, finished, type Qpdf } from '../../src/engines/qpdf';
import type { EngineModule, EngineTools } from '../../src/engines/types';
import { flateStream, repeatedDrawing, timed } from './bounded-check-helpers';
import { allTools, pdfFixtures } from './engine-loads-helpers';
import { writePdf, type Objects } from './page-tree-helpers';
import { fixture, jsonOf, makeQpdf, password, qpdfOn, recordingTools } from './stamp-helpers';

const withPassword = new Set(['password.pdf', 'compress-password.pdf']);
const passwordArgs = (name: string) => (withPassword.has(name) ? [`--password=${password}`] : []);

/** qpdf's full check and the structural check, each on its own fresh qpdf. */
async function bothChecks(bytes: Uint8Array, args: string[]): Promise<{ full: number; structural: number }> {
  const one = await makeQpdf();
  one.write('/in.pdf', bytes);
  const full = one.call([...args, '--check', '/in.pdf']).code;
  const two = await makeQpdf();
  two.write('/in.pdf', bytes);
  return { full, structural: checkWritten(two, '/in.pdf', args).code };
}

const font = (name: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} >>`;
const plain = (text: string) => `<< /Length ${text.length} >>\nstream\n${text}\nendstream`;

/** A one-page file whose page shows a picture whose JPG data is not a JPG. */
function corruptJpg(): Uint8Array {
  const objects: Objects = new Map();
  const junk = 'this is not a jpg '.repeat(40);
  objects.set(1, '<< /Type /Catalog /Pages 2 0 R >>');
  objects.set(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  objects.set(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /XObject << /Im 5 0 R >> >> /Contents 4 0 R >>');
  objects.set(4, plain('q 100 0 0 100 50 50 cm /Im Do Q'));
  objects.set(5, `<< /Type /XObject /Subtype /Image /Width 10 /Height 10 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${junk.length} >>\nstream\n${junk}\nendstream`);
  return writePdf(objects);
}

/** A one-page file whose Flate drawing is cut short half way. */
function cutDrawing(): Uint8Array {
  const whole = flateStream('BT /F1 24 Tf 72 700 Td (word) Tj ET\n', 40_000);
  const data = whole.slice(whole.indexOf('stream\n') + 7, whole.lastIndexOf('\nendstream'));
  const half = data.slice(0, Math.floor(data.length / 2));
  const objects: Objects = new Map();
  objects.set(1, '<< /Type /Catalog /Pages 2 0 R >>');
  objects.set(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  objects.set(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>');
  objects.set(4, `<< /Filter /FlateDecode /Length ${half.length} >>\nstream\n${half}\nendstream`);
  objects.set(5, font('Helvetica'));
  return writePdf(objects);
}

describe('the structural check (task 2.3)', () => {
  it('gives the same exit code as qpdf --check on every fixture, with its password', async () => {
    for (const name of pdfFixtures) {
      const { full, structural } = await bothChecks(fixture(name), passwordArgs(name));
      expect({ name, structural }).toEqual({ name, structural: full });
    }
  }, 120_000);

  it('passes a picture whose JPG data is corrupt, which qpdf --check fails', async () => {
    const { full, structural } = await bothChecks(corruptJpg(), []);
    expect(structural).toBe(0);
    expect(full).not.toBe(0);
  });

  it('takes a password with a line break, as every password goes to qpdf in memory', async () => {
    const qpdf = await makeQpdf();
    qpdf.write('/in.pdf', fixture('text.pdf'));
    const made = qpdf.call(['/in.pdf', '--encrypt', '--user-password=a\nb', '--owner-password=a\nb', '--bits=256', '--', '/out.pdf']);
    expect(finished(made.code)).toBe(true);
    const locked = qpdf.read('/out.pdf');
    expect((await bothChecks(locked, ['--password=a\nb'])).structural).toBe(0);
    expect(finished((await bothChecks(locked, ['--password=a'])).structural)).toBe(false);
  });

  const isCheck = (args: string[]) => args.includes('--stream-data=preserve') && args.at(-1) === '/dev/null';
  const label = (args: string[]) => (isCheck(args) ? (args.some((arg) => arg.startsWith('--password=')) ? 'check with password' : 'check') : args.find((arg) => arg.startsWith('--json')) ? 'json' : args.includes('--show-npages') ? 'npages' : 'other');

  it("pins the calls on Protect's and Remove a password's checking instances", async () => {
    const protect = (await import('../../src/engines/tools/protect-pdf')) as EngineModule;
    const recorded = recordingTools();
    await protect.run([fixture('text.pdf')], { newPassword: 'a new one' } as never, () => {}, recorded.tools);
    expect(recorded.calls.at(-1)!.map(label)).toEqual(['json', 'check with password', 'check']);
    const unlock = (await import('../../src/engines/tools/unlock-pdf')) as EngineModule;
    const again = recordingTools();
    await unlock.run([fixture('password.pdf')], { passwords: [password] } as never, () => {}, again.tools);
    expect(again.calls.at(-1)!.map(label)).toEqual(['json', 'check']);
  });

  it("pins the calls on Repair's reading and final instances", async () => {
    const repair = (await import('../../src/engines/tools/repair-pdf')) as EngineModule;
    const recorded = recordingTools();
    await repair.run([fixture('warning.pdf')], {} as never, () => {}, { ...recorded.tools, inflateStream: allTools.inflateStream });
    expect(recorded.calls[0]!.map(label)).toEqual(['json', 'check']);
    expect(recorded.calls.at(-1)!.map(label)).toEqual(['check', 'json']);
    expect(recorded.calls.flat().some((args) => args.includes('--check'))).toBe(false);
  });
});

/** `pruneMode` on `bytes`, with what the second (reading) instance was asked. */
async function modeOf(bytes: Uint8Array, tools: EngineTools = allTools): Promise<{ mode: Removal; read: boolean; made: number }> {
  let made = 0;
  let read = false;
  const mode = await pruneMode(tools, async () => {
    const qpdf = await freshQpdf(tools, bytes);
    if (++made === 2) {
      const call = qpdf.call.bind(qpdf);
      qpdf.call = ((...args: Parameters<Qpdf['call']>) => {
        read = true;
        return call(...args);
      }) as Qpdf['call'];
    }
    return qpdf;
  });
  return { mode, read, made };
}

/** Pages sharing one indirect resources dictionary that names `forms` (or nothing), each drawing `contents`. */
function sharedPages({ pages = 2, contents, extra = new Map<number, string>(), xobjects = '' }: { pages?: number; contents: (page: number) => string; extra?: Objects; xobjects?: string }): Uint8Array {
  const objects: Objects = new Map(extra);
  objects.set(1, '<< /Type /Catalog /Pages 2 0 R >>');
  objects.set(2, `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, at) => `${100 + at} 0 R`).join(' ')}] /Count ${pages} >>`);
  objects.set(3, `<< /Font << /F1 4 0 R >>${xobjects ? ` /XObject << ${xobjects} >>` : ''} >>`);
  objects.set(4, font('Helvetica'));
  for (let at = 0; at < pages; at++) objects.set(100 + at, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources 3 0 R /Contents ${contents(at)} >>`);
  return writePdf(objects);
}

describe('pruneMode (task 2.4)', () => {
  it('is auto with no raw read when nothing is shared, always on two instances', async () => {
    for (const bytes of [fixture('text.pdf'), repeatedDrawing({ resources: 'own' })]) {
      expect(await modeOf(bytes)).toEqual({ mode: 'auto', read: false, made: 2 });
    }
  });

  it('is auto, after reading, for a small shared drawing', async () => {
    expect(await modeOf(repeatedDrawing({ mib: 0.05 }))).toEqual({ mode: 'auto', read: true, made: 2 });
  });

  it('keeps one font in a part of four pages that share one resources dictionary of four fonts', async () => {
    const objects: Objects = new Map();
    objects.set(1, '<< /Type /Catalog /Pages 2 0 R >>');
    objects.set(2, '<< /Type /Pages /Kids [100 0 R 101 0 R 102 0 R 103 0 R] /Count 4 >>');
    objects.set(3, '<< /Font << /F0 10 0 R /F1 11 0 R /F2 12 0 R /F3 13 0 R >> >>');
    const names = ['Helvetica', 'Times-Roman', 'Courier', 'Symbol'];
    for (let at = 0; at < 4; at++) {
      objects.set(10 + at, font(names[at]!));
      objects.set(20 + at, plain(`BT /F${at} 24 Tf 72 700 Td (page) Tj ET`));
      objects.set(100 + at, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources 3 0 R /Contents ${20 + at} 0 R >>`);
    }
    const bytes = writePdf(objects);
    expect((await modeOf(bytes)).mode).toBe('auto');
    const extract = (await import('../../src/engines/tools/extract-pdf-pages')) as EngineModule;
    const [part] = await extract.run([bytes], { pages: [1] } as never, () => {}, allTools);
    const fonts = Object.values((await jsonOf(part!)).objects).filter((entry) => (entry.value as Record<string, unknown> | undefined)?.['/Type'] === '/Font');
    expect(fonts).toHaveLength(1);
  });

  it('is no past the budget, past 2,000 streams, and on a stated raw sum past the budget', async () => {
    expect((await modeOf(repeatedDrawing())).mode).toBe('no');
    const many = sharedPages({ pages: 2, contents: () => `[${Array.from({ length: 2_001 }, (_, at) => `${1_000 + at} 0 R`).join(' ')}]`, extra: new Map(Array.from({ length: 2_001 }, (_, at) => [1_000 + at, plain('0 0 m')])) });
    expect((await modeOf(many)).mode).toBe('no');
    // Data that does not pack: three MiB stated ten times on each of two pages.
    let seed = 7;
    const noise = Buffer.alloc(3 * 1024 * 1024, 0).map(() => (seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) & 0xff);
    const objects: Objects = new Map([[5, `<< /Length ${noise.length} >>\nstream\n${Buffer.from(noise).toString('latin1')}\nendstream`]]);
    const loud = sharedPages({ contents: () => `[${Array(10).fill('5 0 R').join(' ')}]`, extra: objects });
    const { mode, read } = await modeOf(loud);
    expect({ mode, read }).toEqual({ mode: 'no', read: false });
  }, 60_000);

  it('is no on a drawing that is not lone Flate, on Flate with parameters, and with no decompressor', async () => {
    const hex = sharedPages({ contents: () => '5 0 R', extra: new Map([[5, '<< /Filter /ASCIIHexDecode /Length 11 >>\nstream\n3020302030>\nendstream']]) });
    expect((await modeOf(hex)).mode).toBe('no');
    const predicted = sharedPages({ contents: () => '5 0 R', extra: new Map([[5, flateStream('0 0 m ', 600, ' /DecodeParms << /Predictor 1 >>')]]) });
    expect((await modeOf(predicted)).mode).toBe('no');
    const small = repeatedDrawing({ mib: 0.05 });
    const without = { ...allTools };
    delete without.inflateStream;
    expect((await modeOf(small, without)).mode).toBe('no');
  });

  it('is no on a form chain past 64 levels, a /Parent climb past 64 levels and a listing past its cap', async () => {
    const forms: Objects = new Map();
    for (let at = 0; at < 70; at++) {
      const next = at < 69 ? ` /Resources << /XObject << /X ${201 + at} 0 R >> >>` : '';
      forms.set(200 + at, `<< /Type /XObject /Subtype /Form /BBox [0 0 9 9]${next} /Length 5 >>\nstream\n0 0 m\nendstream`);
    }
    expect((await modeOf(sharedPages({ contents: () => '5 0 R', extra: new Map([...forms, [5, plain('/X Do')]]), xobjects: '/X 200 0 R' }))).mode).toBe('no');

    const deep: Objects = new Map();
    deep.set(1, '<< /Type /Catalog /Pages 2 0 R >>');
    for (let level = 0; level < 70; level++) {
      const id = 2 + level;
      const parent = level === 0 ? '' : ` /Parent ${id - 1} 0 R`;
      const resources = level === 0 ? ' /Resources << /Font << /F1 600 0 R >> >>' : '';
      deep.set(id, `<< /Type /Pages${parent} /Kids [${level < 69 ? id + 1 : 500} 0 R] /Count 1${resources} >>`);
    }
    deep.set(600, font('Helvetica'));
    deep.set(500, `<< /Type /Page /Parent 71 0 R /MediaBox [0 0 9 9] /Contents 501 0 R >>`);
    deep.set(501, plain('0 0 m'));
    expect((await modeOf(writePdf(deep))).mode).toBe('no');

    expect((await modeOf(fixture('compress-json-bomb.pdf'))).mode).toBe('no');
  }, 60_000);

  it('counts a large form named only from the root, inherited through /Parent: auto within the budget, no past it', async () => {
    expect((await modeOf(repeatedDrawing({ rootForm: true, mib: 4 }))).mode).toBe('auto');
    expect((await modeOf(repeatedDrawing({ rootForm: true, mib: 8 }))).mode).toBe('no');
  }, 60_000);

  it('finds root /Resources, a shared /Resources, a shared /XObject dictionary and forms sharing resources as shared', async () => {
    const form = (id: number, resources: string) => [id, `<< /Type /XObject /Subtype /Form /BBox [0 0 9 9] /Resources ${resources} /Length 5 >>\nstream\n0 0 m\nendstream`] as [number, string];
    const own = (xobjects: string, extra: [number, string][]) => {
      const objects: Objects = new Map(extra);
      objects.set(1, '<< /Type /Catalog /Pages 2 0 R >>');
      objects.set(2, '<< /Type /Pages /Kids [100 0 R 101 0 R] /Count 2 >>');
      for (const at of [0, 1]) objects.set(100 + at, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 9 9] /Resources << /XObject ${xobjects} >> /Contents 5 0 R >>`);
      objects.set(5, plain('/X Do'));
      return writePdf(objects);
    };
    const shapes = {
      root: repeatedDrawing({ resources: 'root', mib: 0.05 }),
      sharedResources: repeatedDrawing({ resources: 'shared', mib: 0.05 }),
      sharedXObject: own('6 0 R', [[6, '<< /X 7 0 R >>'], form(7, '<< >>')]),
      formsSharing: own('<< /X 7 0 R /Y 8 0 R >>', [form(7, '9 0 R'), form(8, '9 0 R'), [9, `<< /Font << /F1 ${font('Helvetica')} >> >>`]]),
    };
    for (const [name, bytes] of Object.entries(shapes)) expect({ name, ...(await modeOf(bytes)) }).toEqual({ name, mode: 'auto', read: true, made: 2 });
  });

  it("agrees with qpdf's own test: where it finds nothing shared, qpdf's auto stays within a same-run no reference", async () => {
    // The repeated drawing on pages with their own resources: pruneMode reads nothing, so qpdf must parse nothing.
    const bytes = repeatedDrawing({ resources: 'own' });
    expect((await modeOf(bytes)).mode).toBe('auto');
    const select = async (removal: Removal) => {
      const qpdf = await makeQpdf();
      qpdf.write('/in.pdf', bytes);
      const { value, ms } = await timed(async () => qpdf.call(['--empty', `--remove-unreferenced-resources=${removal}`, '--pages', '/in.pdf', '1-2', '--', '/out.pdf']));
      expect(finished(value.code)).toBe(true);
      return ms;
    };
    const rounds = [0, 1].map(() => ({ auto: 0, no: 0 }));
    for (const round of rounds) {
      round.no = await select('no');
      round.auto = await select('auto');
    }
    const auto = Math.min(...rounds.map((round) => round.auto));
    const no = Math.min(...rounds.map((round) => round.no));
    expect(auto).toBeLessThanOrEqual(1.5 * no + 200);
  }, 60_000);

  it('starts the same qpdf instances in Split, Extract and Delete jobs whatever the file', async () => {
    const files = [fixture('text.pdf'), repeatedDrawing({ resources: 'own', mib: 0.05 }), repeatedDrawing({ mib: 0.05 }), repeatedDrawing()];
    for (const [id, options] of [['split-pdf', { cuts: [] }], ['extract-pdf-pages', { pages: [1] }], ['delete-pdf-pages', { pages: [1] }]] as const) {
      const engine = (await import(`../../src/engines/tools/${id}.ts`)) as EngineModule;
      const counts: number[] = [];
      for (const file of files) {
        // text.pdf has three pages and the made files four. Split writes each part on its own qpdf and checks every
        // part after the first for attachments on another, as on `main`; the rest of the job is compared.
        const recorded = recordingTools();
        const out = await engine.run([file], options as never, () => {}, { ...recorded.tools, inflateStream: allTools.inflateStream });
        counts.push(recorded.made() - (id === 'split-pdf' ? 2 * out.length - 1 : 0));
      }
      expect({ id, counts: new Set(counts).size, all: counts }).toEqual({ id, counts: 1, all: counts });
    }
  }, 120_000);

  it('counts a form once for every key that names it, as qpdf parses it once per key (stage 2, security H1)', async () => {
    // Two pages sharing one resources dictionary whose ten keys name one 3 MiB form: 60 MiB parsed, past the budget.
    const form = flateStream('0 0 m ', 3 * 1024 * 1024, ' /Type /XObject /Subtype /Form /BBox [0 0 9 9]');
    const keys = Array.from({ length: 10 }, (_, at) => `/X${at} 6 0 R`).join(' ');
    const bytes = sharedPages({ contents: () => '5 0 R', extra: new Map([[5, plain('/X0 Do')], [6, form]]), xobjects: keys });
    expect((await modeOf(bytes)).mode).toBe('no');
    // Named by one key, the same form is 6 MiB parsed, within the budget.
    const once = sharedPages({ contents: () => '5 0 R', extra: new Map([[5, plain('/X0 Do')], [6, form]]), xobjects: '/X0 6 0 R' });
    expect((await modeOf(once)).mode).toBe('auto');
  }, 60_000);

  it('answers no for a form whose /Subtype is given by reference, which qpdf follows (stage 2, security H2)', async () => {
    // Four pages with their own resources naming two large forms that share one resources dictionary: qpdf's test finds
    // them shared only by following the /Subtype reference.
    const objects: Objects = new Map();
    objects.set(1, '<< /Type /Catalog /Pages 2 0 R >>');
    objects.set(2, '<< /Type /Pages /Kids [100 0 R 101 0 R 102 0 R 103 0 R] /Count 4 >>');
    objects.set(3, '/Form');
    objects.set(5, plain('/X Do /Y Do'));
    objects.set(6, flateStream('0 0 m ', 8 * 1024 * 1024, ' /Type /XObject /Subtype 3 0 R /BBox [0 0 9 9] /Resources 9 0 R'));
    objects.set(7, flateStream('0 0 m ', 8 * 1024 * 1024, ' /Type /XObject /Subtype 3 0 R /BBox [0 0 9 9] /Resources 9 0 R'));
    objects.set(9, `<< /Font << /F1 ${font('Helvetica')} >> >>`);
    for (let at = 0; at < 4; at++) objects.set(100 + at, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 9 9] /Resources << /XObject << /X 6 0 R /Y 7 0 R >> >> /Contents 5 0 R >>');
    expect((await modeOf(writePdf(objects))).mode).toBe('no');
  }, 60_000);

  it("answers no when the decompressor fails after giving output, as Chromium's does, writing 4 KiB at a time (stage 2, security H3)", async () => {
    // A drawing that does not pack, so its raw data is far larger than one piece.
    let seed = 11;
    const text = Array.from({ length: 200_000 }, () => '0123456789abcdef'[((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) >> 16) & 15]).join('');
    const bytes = sharedPages({ contents: () => '5 0 R', extra: new Map([[5, flateStream(text, text.length)]]) });
    expect((await modeOf(bytes)).mode).toBe('auto');
    const writes: number[] = [];
    // Like Chromium's on a bad Adler-32 or trailing data: 128 KiB of output, then an error.
    const failing = () =>
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk) {
          writes.push(chunk.byteLength);
        },
        flush(controller) {
          controller.enqueue(new Uint8Array(128 * 1024));
          controller.error(new TypeError('The compressed data was not valid.'));
        },
      });
    const tools: EngineTools = { ...allTools, inflateStream: async () => ({ start: failing }) };
    expect((await modeOf(bytes, tools)).mode).toBe('no');
    expect(writes.length).toBeGreaterThan(1);
    expect(Math.max(...writes)).toBeLessThanOrEqual(4096);
  }, 60_000);

  it('answers a /Contents array shared by every page quickly, charging each item (stage 2, security M1)', async () => {
    const pages = 20_000;
    const array = `[${Array.from({ length: pages }, () => '5 0 R').join(' ')}]`;
    const shape = (contents: string) => {
      const objects: Objects = new Map();
      objects.set(1, '<< /Type /Catalog /Pages 2 0 R >>');
      objects.set(2, `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, at) => `${100 + at} 0 R`).join(' ')}] /Count ${pages} >>`);
      objects.set(3, `<< /Font << /F1 4 0 R >> >>`);
      objects.set(4, font('Helvetica'));
      objects.set(5, plain('0 0 m'));
      objects.set(6, array);
      for (let at = 0; at < pages; at++) objects.set(100 + at, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 9 9] /Resources 3 0 R /Contents ${contents} >>`);
      return writePdf(objects);
    };
    const shared = shape('6 0 R');
    const reference = shape('5 0 R');
    const rounds = [0, 1].map(() => ({ shared: 0, reference: 0 }));
    for (const round of rounds) {
      const one = await timed(() => modeOf(reference));
      round.reference = one.ms;
      const two = await timed(() => modeOf(shared));
      expect(two.value.mode).toBe('no');
      round.shared = two.ms;
    }
    const best = (key: 'shared' | 'reference') => Math.min(...rounds.map((round) => round[key]));
    expect(best('shared')).toBeLessThanOrEqual(1.5 * best('reference') + 200);
  }, 120_000);

  it('keeps, under no, a picture that only a deleted page showed (stage 2, privacy 1: the page words say so)', async () => {
    // Two pages sharing one resources dictionary, each showing its own picture, both naming a drawing past the budget.
    const picture = (marker: string) => `<< /Type /XObject /Subtype /Image /Width ${marker.length} /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length ${marker.length} >>\nstream\n${marker}\nendstream`;
    const objects: Objects = new Map();
    objects.set(1, '<< /Type /Catalog /Pages 2 0 R >>');
    objects.set(2, '<< /Type /Pages /Kids [100 0 R 101 0 R] /Count 2 >>');
    objects.set(3, '<< /XObject << /A 7 0 R /B 8 0 R >> >>');
    objects.set(5, flateStream('0 0 m ', 4 * 1024 * 1024));
    objects.set(6, plain('q 9 0 0 9 0 0 cm /A Do Q'));
    objects.set(9, plain('q 9 0 0 9 0 0 cm /B Do Q'));
    objects.set(7, picture('keptA'));
    objects.set(8, picture('leftB'));
    objects.set(100, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 9 9] /Resources 3 0 R /Contents [6 0 R ${Array(10).fill('5 0 R').join(' ')}] >>`);
    objects.set(101, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 9 9] /Resources 3 0 R /Contents [9 0 R ${Array(10).fill('5 0 R').join(' ')}] >>`);
    const bytes = writePdf(objects);
    expect((await modeOf(bytes)).mode).toBe('no');
    const remove = (await import('../../src/engines/tools/delete-pdf-pages')) as EngineModule;
    const [out] = await remove.run([bytes], { pages: [2] } as never, () => {}, allTools);
    const pictures = Object.values((await jsonOf(out!)).objects).filter((entry) => (entry as { stream?: { dict: Record<string, unknown> } }).stream?.dict['/Subtype'] === '/Image');
    expect(pictures).toHaveLength(2);
  }, 60_000);

  it('keeps the budget it names', () => {
    expect(pruneBudget).toBe(24 * 1024 * 1024);
  });
});

describe('Repair PDF, nothing to repair (task 2.5)', () => {
  const run = async (bytes: Uint8Array) => {
    const repair = (await import('../../src/engines/tools/repair-pdf')) as EngineModule;
    const recorded = recordingTools();
    const out = await repair.run([bytes], {} as never, () => {}, { ...recorded.tools, inflateStream: allTools.inflateStream });
    return { out, made: recorded.made() };
  };

  it('gives no file for text.pdf, with the instances of a repair', async () => {
    const sound = await run(fixture('text.pdf'));
    expect(sound.out).toEqual([]);
    const cut = await run(cutDrawing());
    expect(cut.out).toHaveLength(1);
    const plain = await run(fixture('warning.pdf'));
    expect(plain.out).toHaveLength(1);
    // A one-page file and a three-page file start the same steps; the instance count names neither answer.
    expect(new Set([sound.made, plain.made]).size).toBe(1);
  });

  it('repairs a drawing cut short, which the structural check alone passes', async () => {
    expect((await bothChecks(cutDrawing(), [])).structural).toBe(0);
    const { out } = await run(cutDrawing());
    expect(out).toHaveLength(1);
    const checked = await qpdfOn(out[0]!, ['--check']);
    expect(checked.code).toBe(0);
  });

  it('gives no file for a linearized file updated since, and a file when two linearization dictionaries claim it (stage 2)', async () => {
    const base = await makeQpdf();
    base.write('/in.pdf', fixture('text.pdf'));
    expect(finished(base.call(['--linearize', '/in.pdf', '/lin.pdf']).code)).toBe(true);
    const linearized = base.read('/lin.pdf');
    const json = await jsonOf(linearized);
    const trailer = json.objects['trailer']!.value as Record<string, unknown>;
    const first = json.pages[0]!.object.split(' ')[0]!;
    /** `linearized` with one incremental update adding the objects `make(length)` gives, `length` being the whole file's. */
    const updated = (make: (length: string) => string[]) => {
      const text = Buffer.from(linearized).toString('latin1');
      const previous = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text)![1]);
      const size = trailer['/Size'] as number;
      const build = (length: string) => {
        const added = make(length);
        let body = '';
        const offsets: number[] = [];
        for (const object of added) {
          offsets.push(linearized.length + body.length);
          body += `${size + offsets.length - 1} 0 obj\n${object}\nendobj\n`;
        }
        const entries = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
        const xref = `xref\n${size} ${added.length}\n${entries}trailer\n<< /Size ${size + added.length} /Root ${trailer['/Root']} /Prev ${previous} >>\nstartxref\n${linearized.length + body.length}\n%%EOF\n`;
        return Buffer.concat([Buffer.from(linearized), Buffer.from(body + xref, 'latin1')]);
      };
      // Lengths written as ten digits, so the file's length does not change with them.
      const length = build('0000000000').length;
      return build(String(length).padStart(10, '0'));
    };
    const claim = (length: string) => `<< /Linearized 1 /L ${length} /N 3 /O ${first} /H [0 0] /E 0 /T 0 >>`;
    expect((await run(updated(() => ['<< /Note (added) >>']))).out).toEqual([]);
    expect((await run(updated((length) => [claim(length)]))).out).toEqual([]);
    expect((await run(updated((length) => [claim(length), claim(length)]))).out).toHaveLength(1);
  }, 60_000);

  it('gives no file for a file whose only fault is corrupt JPG data, and a file for page-tree-lies.pdf', async () => {
    expect((await run(corruptJpg())).out).toEqual([]);
    expect((await run(fixture('page-tree-lies.pdf'))).out).toHaveLength(1);
  });
});

describe('no engine runs qpdf --check (task 2.6)', () => {
  it("names '--check' in no file under src/engines", () => {
    const root = join(__dirname, '../../src/engines');
    const files = (readdirSync(root, { recursive: true }) as string[]).filter((name) => name.endsWith('.ts'));
    // Comments may name it; code may not.
    const code = (name: string) => readFileSync(join(root, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    const naming = files.filter((name) => /['"`]--check['"`]/.test(code(name)));
    expect(naming).toEqual([]);
  });
});
