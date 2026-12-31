// Sign with a certificate (add-certificate-signing), with the qpdf the browser uses and certificate files made here by
// `openssl` (tests/certificates.ts). Each signature is judged by others: `openssl cms -verify` with the made-up
// authority trusted, Node's own crypto over the parsed CMS, qpdf's check, PDF.js's drawing, and `pdfsig` where installed.

import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, createVerify, X509Certificate } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { certificateDir, certificatePassword as P, openssl, opensslVerify, packed, person, signaturesIn, type KeyKind } from '../certificates';
import { CertificateRefused, maxCertificateFile, readSigner } from '../../src/engines/certificate';
import { ecdsaDer } from '../../src/engines/cms';
import { nameText, pdfDate, textString, valueText } from '../../src/engines/incremental';
import { OutputLimit } from '../../src/engines/qpdf';
import { listBounded, type Dictionaries } from '../../src/engines/qpdf-dicts';
import { freshQpdf } from '../../src/engines/plain';
import { openDocument } from '../../src/engines/thumbnail';
import { inspect, inspectCertificate, loads, run } from '../../src/engines/tools/certificate-sign';
import type { EngineSignal, InspectOutcome } from '../../src/engines/types';
import { certificateLibrary } from '../../src/workers/certificates';
import { isCertificateOutcome } from '../../src/workers/messages';
import { splitWalked } from '../../src/workers/worker-core';
import { allTools, pdfFixtures } from './engine-loads-helpers';
import { buildPdf, base } from './listing-estimate-helpers';
import { fixture, qpdfOn } from './stamp-helpers';
import { certificatePdf } from './unlock-helpers';

const tools = { ...allTools, certificates: async () => ({ certificateLibrary }) };
const open = 'open-sesame';
const files: Record<string, Uint8Array> = {};
const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');
const bytesOf = (text: string) => new Uint8Array(Buffer.from(text, 'latin1'));

beforeAll(() => {
  person('rsa');
  person('p256', { key: 'p256', name: 'Björk 山田 Example' });
  person('p384', { key: 'p384' });
  person('expired', { until: '20250101000000Z' });
  person('early', { from: '20400101000000Z' });
  person('closed', { use: 'closed' });
  for (const id of ['rsa', 'p256', 'p384', 'expired', 'early', 'closed']) files[id] = packed(id, '-certfile', 'ca.pem');
}, 60_000);

async function sign(file: Uint8Array, { certificate = files.rsa!, secret = P, password = undefined as string | undefined, given = tools as typeof allTools } = {}) {
  const progress: EngineSignal[] = [];
  const before = file.slice();
  const outputs = await run([file], { passwords: [password], certificate: { bytes: certificate, password: secret } }, (step) => progress.push(step), given);
  expect(outputs).toHaveLength(1);
  // The visitor's own bytes are never written on.
  expect(Buffer.compare(before, file)).toBe(0);
  return { output: outputs[0]!, progress };
}
const check = async (bytes: Uint8Array) => expect((await qpdfOn(bytes, ['--check'])).code).toBe(0);
const listing = async (bytes: Uint8Array) => (await listBounded(await freshQpdf(tools, bytes), [])) as Dictionaries;
const read = async (bytes: Uint8Array, password?: string) => splitWalked(await inspect(bytes, password, tools)).outcome as InspectOutcome;

describe('the signature', () => {
  it.each(['rsa', 'p256', 'p384'])('by an %s key is accepted by openssl and Node over the whole file, and refused once any signed byte changes', async (id) => {
    const file = fixture('text.pdf');
    const { output } = await sign(file, { certificate: files[id]! });
    await check(output);
    expect(Buffer.compare(output.subarray(0, file.length), file)).toBe(0);
    const [found, ...more] = signaturesIn(output);
    expect(more).toEqual([]);
    expect(found!.whole).toBe(true);
    // CAdES asks for the signer's certificate to be named inside what is signed; openssl checks that name with -cades.
    expect(opensslVerify(found!)).toBe(true);
    expect(opensslVerify(found!, '-cades')).toBe(true);

    // The same with Node's own crypto: the document's hash, then the signed attributes with the certificate's key.
    writeFileSync(join(certificateDir, 'node.der'), found!.cms);
    const signer = new X509Certificate(readFileSync(join(certificateDir, `${id}.pem`)));
    const digest = createHash('sha256').update(found!.signed).digest();
    const at = found!.cms.indexOf(Buffer.concat([Buffer.from('06092a864886f70d01090431220420', 'hex')]));
    expect(found!.cms.subarray(at + 15, at + 47).equals(digest)).toBe(true);
    const { attributes, signature } = signerInfo(found!.cms);
    const verify = createVerify('sha256').update(Buffer.concat([Buffer.from([0x31]), attributes.subarray(1)]));
    expect(verify.verify(signer.publicKey, signature)).toBe(true);
    expect(attributes.includes(createHash('sha256').update(signer.raw).digest())).toBe(true);

    // A changed byte, in the first page's part, in the update and at the very end.
    for (const place of [200, file.length + 40, found!.signed.length - 3]) {
      const signed = Buffer.from(found!.signed);
      signed[place]! ^= 1;
      expect(opensslVerify({ ...found!, signed })).toMatch(/digest|verif/i);
    }
    // Signed with another key than the certificate's says.
    const cms = Buffer.from(found!.cms);
    cms[cms.length - 5]! ^= 1;
    expect(opensslVerify({ ...found!, cms })).not.toBe(true);
  });

  it('carries the authority’s certificate only when the file holds it, and never the key or the password', async () => {
    const { output } = await sign(fixture('text.pdf'));
    // OpenSSL 3.0 writes "CN = ", later versions "CN=".
    const certificates = (cms: Buffer) => {
      writeFileSync(join(certificateDir, 'c.der'), cms);
      return openssl('pkcs7', '-inform', 'DER', '-in', 'c.der', '-print_certs').toString().match(/^subject=.*/gm)?.map((line) => line.replaceAll(' = ', '='));
    };
    expect(certificates(signaturesIn(output)[0]!.cms)).toEqual(['subject=CN=Asha Example, O=PDFkaro tests', 'subject=O=PDFkaro tests, CN=Made-up Test Authority']);
    const alone = await sign(fixture('text.pdf'), { certificate: packed('rsa') });
    expect(certificates(signaturesIn(alone.output)[0]!.cms)).toEqual(['subject=CN=Asha Example, O=PDFkaro tests']);
    const key = openssl('pkey', '-in', 'rsa.key', '-outform', 'DER');
    const all = Buffer.concat([Buffer.from(output), signaturesIn(output)[0]!.cms]);
    // A run of the private key's own numbers, past the public part.
    expect(all.includes(key.subarray(400, 432))).toBe(false);
    expect(all.includes(Buffer.from(P, 'utf8'))).toBe(false);
  });

  it('is accepted by pdfsig, poppler’s own reader of PDF signatures', async (context) => {
    if (spawnSync('pdfsig', ['-v']).error) context.skip('pdfsig is not installed here');
    for (const id of ['rsa', 'p256']) {
      const { output } = await sign(fixture('compress-packed.pdf'), { certificate: files[id]! });
      writeFileSync(join(certificateDir, 'signed.pdf'), output);
      const said = execFileSync('pdfsig', ['-nocert', join(certificateDir, 'signed.pdf')]).toString();
      expect(said).toContain('Signature is Valid');
      expect(said).toContain('Total document signed');
      expect(said).toContain('SHA-256');
    }
  });
});

/** The signed attributes ([0], with its tag) and the signature of a CMS's one signer, read by a small walk of its DER. */
function signerInfo(cms: Buffer): { attributes: Buffer; signature: Buffer } {
  const parts = (from: number, to: number) => {
    const out: { tag: number; start: number; body: number; end: number }[] = [];
    for (let at = from; at < to; ) {
      const tag = cms[at]!;
      let length = cms[at + 1]!;
      let body = at + 2;
      if (length > 127) {
        const count = length & 127;
        length = cms.readUIntBE(body, count);
        body += count;
      }
      out.push({ tag, start: at, body, end: body + length });
      at = body + length;
    }
    return out;
  };
  const inside = (each: { body: number; end: number }) => parts(each.body, each.end);
  const signedData = inside(inside(inside(parts(0, cms.length)[0]!)[1]!)[0]!);
  const fields = inside(inside(signedData.at(-1)!)[0]!);
  const attributes = fields.find((each) => each.tag === 0xa0)!;
  return { attributes: cms.subarray(attributes.start, attributes.end), signature: cms.subarray(fields.at(-1)!.body, fields.at(-1)!.end) };
}

describe('files signed', () => {
  /** What each fixture gives: `append` keeps its bytes, `copy` is written again first, or the reading's refusal. */
  const expected: Record<string, string> = {
    'compress-json-bomb.pdf': 'unsupported',
    'damaged-cut.pdf': 'damaged',
    'damaged-xref.pdf': 'damaged',
    'not-a-pdf.pdf': 'damaged',
    'page-tree-lies.pdf': 'damaged',
    'password.pdf': 'copy',
    'compress-password.pdf': 'copy',
    'restricted.pdf': 'copy',
    'warning.pdf': 'copy',
  };
  it.each(pdfFixtures)('%s: signed, checked by openssl and qpdf, with every page drawn as before, or turned away', async (name) => {
    const file = fixture(name);
    const password = name.includes('password') ? open : undefined;
    if (password) expect(await read(file)).toEqual({ kind: 'needs-password' });
    const outcome = await read(file, password);
    const want = expected[name] ?? 'append';
    if (outcome.kind !== 'ready') {
      expect(outcome.kind).toBe(want);
      await expect(sign(file, { password })).rejects.toThrow();
      return;
    }
    const { output } = await sign(file, { password });
    expect(Buffer.compare(output.subarray(0, file.length), file) === 0 ? 'append' : 'copy').toBe(want);
    await check(output);
    const [found] = signaturesIn(output);
    expect(found!.whole).toBe(true);
    expect(opensslVerify(found!)).toBe(true);
    expect((await read(output)).kind).toBe('ready');
    // Nothing is drawn: the first and last pages look as they did.
    const { pages } = outcome;
    expect((await read(output))).toMatchObject({ pages });
    for (const page of new Set([1, pages])) expect(await drawn(output, page)).toBe(await drawn(file, page, password));
  }, 60_000);

  async function drawn(bytes: Uint8Array, page: number, password?: string): Promise<string> {
    const document = await openDocument(bytes.slice(), password, tools);
    try {
      const png = await document.render(page, { width: 300, height: 300 });
      return png ? createHash('sha256').update(png).digest('hex') : 'not drawn';
    } finally {
      await document.close();
    }
  }

  it('a second signature leaves the first one, over the bytes it was made for, valid', async () => {
    for (const name of ['multilingual.pdf', 'compress-packed.pdf', 'form.pdf']) {
      const once = (await sign(fixture(name))).output;
      expect((await read(once)).kind).toBe('ready');
      const twice = (await sign(once, { certificate: files.p256! })).output;
      await check(twice);
      const found = signaturesIn(twice);
      expect(found.map((each) => each.whole)).toEqual([false, true]);
      expect(found.map((each) => opensslVerify(each))).toEqual([true, true]);
      // Each in a field of its own name.
      const names = [...(await listing(twice)).objects.values()].flatMap((entry) => ('value' in entry && (entry.value as Record<string, unknown> | null)?.['/FT'] === '/Sig' ? [(entry.value as Record<string, unknown>)['/T']] : []));
      expect(names.sort()).toEqual(['u:Signature1', 'u:Signature2']);
    }
  }, 60_000);

  it('changes nothing else: every other object, the form’s fields and the page read the same afterwards', async () => {
    for (const name of ['form.pdf', 'rich.pdf', 'tagged.pdf', 'fill-kinds.pdf', 'compress-packed.pdf']) {
      const file = fixture(name);
      const before = await listing(file);
      const after = await listing((await sign(file)).output);
      const root = before.trailer!['/Root'] as string;
      const added = [...after.objects.keys()].filter((id) => !before.objects.has(id));
      const box = added.find((id) => JSON.stringify(after.objects.get(id)).includes('"/Sig"') && JSON.stringify(after.objects.get(id)).includes('"/Widget"'))!;
      let changed = 0;
      for (const [id, entry] of before.objects) {
        const now = after.objects.get(id);
        if (JSON.stringify(now) === JSON.stringify(entry)) continue;
        changed += 1;
        // The box taken out again, and the form's own two keys, the object is as it was.
        const clean = (value: unknown): unknown => {
          if (Array.isArray(value)) return value.filter((each) => each !== box).map(clean);
          if (value === null || typeof value !== 'object') return value;
          return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, clean(each)]).filter(([key, each]) => key !== '/SigFlags' && !(['/Annots', '/Fields'].includes(key as string) && (each as unknown[]).length === 0)));
        };
        const without = clean(now) as { value: Record<string, unknown> };
        if (id === root && !JSON.stringify(entry).includes('/AcroForm')) delete without.value['/AcroForm'];
        expect(without).toEqual(clean(entry));
      }
      expect(changed).toBeGreaterThan(0);
      expect(changed).toBeLessThanOrEqual(3);
      expect(after.trailer!['/Info']).toEqual(before.trailer!['/Info']);
    }
  });

  it('a protected file comes back with no password, and one with an unusual end is written again', async () => {
    const { output } = await sign(fixture('password.pdf'), { password: open });
    expect(latin1(output)).not.toContain('/Encrypt');
    await expect(sign(fixture('password.pdf'), { password: 'no' })).rejects.toThrow('qpdf could not read the file.');
    // Bytes before the header move every offset; the file is copied, not added to.
    const shifted = new Uint8Array(Buffer.concat([Buffer.from('junk\n'), fixture('text.pdf')]));
    const signed = (await sign(shifted)).output;
    expect(latin1(signed.subarray(0, 5))).toBe('%PDF-');
    expect(opensslVerify(signaturesIn(signed)[0]!)).toBe(true);
  });
});

describe('files turned away', () => {
  const signedFile = (extra: string, field = '') =>
    buildPdf({
      bare: true,
      sections: [
        {
          xref: 'table',
          trailer: '/Root 1 0 R',
          plain: [
            { num: 1, text: '<</Type/Catalog/Pages 2 0 R/AcroForm<</Fields[5 0 R]/SigFlags 3>>>>' },
            { num: 2, text: '<</Type/Pages/Kids[3 0 R]/Count 1>>' },
            { num: 3, text: '<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>' },
            { num: 4, text: `<</Type/Sig/Filter/Adobe.PPKLite/SubFilter/adbe.pkcs7.detached/ByteRange[0 1 2 3]/Contents<00>${extra}>>` },
            { num: 5, text: `<</FT/Sig/T(A)/V 4 0 R${field}>>` },
          ],
        },
      ],
    });

  it('a signed file that allows no change, or that is protected, or whose end cannot be added to', async () => {
    expect((await read(signedFile(''))).kind).toBe('ready');
    const closed = [
      signedFile('/Reference[<</Type/SigRef/TransformMethod/DocMDP/TransformParams<</Type/TransformParams/P 1>>>>]'),
      signedFile('', '/Lock<</Type/SigFieldLock/Action/All/P 1>>'),
    ];
    // A certification that allows more signatures (2) is signed.
    expect((await read(signedFile('/Reference[<</Type/SigRef/TransformMethod/DocMDP/TransformParams<</Type/TransformParams/P 2>>>>]'))).kind).toBe('ready');
    const once = (await sign(fixture('text.pdf'))).output;
    const protectedOne = await encrypted(once);
    const shifted = new Uint8Array(Buffer.concat([Buffer.from('junk\n'), once]));
    for (const file of [...closed, protectedOne, shifted]) {
      expect(await read(file)).toEqual({ kind: 'unsupported' });
      await expect(sign(file)).rejects.toThrow('An earlier signature would be broken.');
    }
  });

  async function encrypted(file: Uint8Array): Promise<Uint8Array> {
    const qpdf = await freshQpdf(tools, file);
    expect(qpdf.call(['--encrypt', '--user-password=', '--owner-password=o', '--bits=256', '--', '/in.pdf', '/enc.pdf']).code).toBe(0);
    return qpdf.read('/enc.pdf').slice();
  }

  it('one protected with a certificate, and one with more in it than can be checked', async () => {
    expect(await read(certificatePdf())).toEqual({ kind: 'unsupported' });
    expect(await read(fixture('compress-json-bomb.pdf'))).toEqual({ kind: 'unsupported', reason: 'too-many-parts' });
    await expect(sign(fixture('compress-json-bomb.pdf'))).rejects.toBeInstanceOf(OutputLimit);
  });

  it('many signatures sharing one long list of references are read once', async () => {
    const count = 20_000;
    const list = `[${Array.from({ length: count }, () => '<</P 2>>').join('')}]`;
    const file = buildPdf({
      bare: true,
      sections: [{ xref: 'table', trailer: '/Root 1 0 R', plain: [...base, { num: 90, text: list }, ...Array.from({ length: 5_000 }, (_, at) => ({ num: 100 + at, text: '<</Type/Sig/ByteRange[0 0 0 0]/Reference 90 0 R>>' }))] }],
    });
    const { earlierSignatures } = await import('../../src/engines/incremental');
    const dictionaries = await listing(file);
    const start = performance.now();
    expect(earlierSignatures(dictionaries)).toEqual({ signed: true, closed: false });
    // 100 million looks without the memory of lists seen; this takes well under a second with it.
    expect(performance.now() - start).toBeLessThan(1_000);
  });
});

describe('the certificate file', () => {
  const outcome = async (bytes: Uint8Array, ...password: [string?]) => {
    const given = await inspectCertificate(bytes, password.length > 0 ? password[0] : P, tools, Date.now());
    // Every outcome passes the worker's own check before the page sees it.
    expect(isCertificateOutcome(given)).toBe(true);
    return given;
  };

  it('is read whoever saved it: today’s ciphers, the old ones, no check value, no password', async () => {
    const ready = { kind: 'ready', name: 'Asha Example', issuer: 'Made-up Test Authority', from: Date.UTC(2024, 0, 1), until: Date.UTC(2044, 0, 1), dates: 'current' };
    for (const options of [
      [],
      ['-legacy'],
      ['-legacy', '-descert'],
      ['-keypbe', 'PBE-SHA1-RC2-128', '-certpbe', 'PBE-SHA1-RC2-40', '-provider', 'legacy', '-provider', 'default'],
      ['-nomac'],
      ['-keypbe', 'NONE', '-certpbe', 'NONE'],
      ['-keypbe', 'AES-128-CBC', '-certpbe', 'AES-128-CBC', '-macalg', 'sha512', '-iter', '5000'],
      ['-keypbe', 'DES-EDE3-CBC', '-certpbe', 'NONE', '-macalg', 'sha384'],
    ]) {
      expect(await outcome(packed('rsa', ...options)), options.join(' ')).toEqual(ready);
    }
    const empty = packed('rsa', '-passout', 'pass:');
    expect(await outcome(empty, undefined)).toEqual(ready);
    expect(await outcome(empty, '')).toEqual(ready);
    // A name beyond Latin letters, as its certificate holds it.
    expect(await outcome(files.p256!)).toMatchObject({ name: 'Björk 山田 Example' });
  });

  it('asks for its password, and says when the one typed is wrong, never naming it', async () => {
    for (const options of [[], ['-legacy'], ['-nomac']]) {
      const bytes = packed('rsa', ...options);
      expect(await outcome(bytes, undefined)).toEqual({ kind: 'needs-password' });
      expect(await outcome(bytes, 'wrong one')).toEqual({ kind: 'wrong-password' });
    }
    const failed = await sign(fixture('text.pdf'), { secret: 'wrong one' }).catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(CertificateRefused);
    expect(String((failed as Error).message)).not.toContain('wrong one');
  });

  it('in a file with no check of its own, a wrong password that opens the key by chance is still a wrong password', async () => {
    // About one password in 256 leaves an ending that reads as sound, and the key then reads as nonsense. One round
    // each, so 3,000 passwords are quick; without the rule about a dozen of them were called a damaged file.
    // `-nomac` comes last: openssl's `-iter` puts the check back.
    const bytes = packed('rsa', '-iter', '1', '-nomac');
    const kinds = new Set<string>();
    for (let index = 0; index < 3000; index++) {
      kinds.add(await readSigner(certificateLibrary, bytes, `wrong ${index}`, Date.now()).then(() => 'read', (error: unknown) => (error as CertificateRefused).kind));
    }
    expect([...kinds]).toEqual(['wrong-password']);
    expect((await outcome(bytes)).kind).toBe('ready');
  }, 60_000);

  it('says when its dates have passed or not started, and still signs', async () => {
    expect(await outcome(files.expired!)).toMatchObject({ kind: 'ready', dates: 'expired', until: Date.UTC(2025, 0, 1) });
    expect(await outcome(files.early!)).toMatchObject({ kind: 'ready', dates: 'early', from: Date.UTC(2040, 0, 1) });
    const [found] = signaturesIn((await sign(fixture('text.pdf'), { certificate: files.expired! })).output);
    // The signature itself is sound; what fails is the certificate's date.
    expect(opensslVerify(found!)).toContain('certificate has expired');
    expect(opensslVerify(found!, '-no_check_time')).toBe(true);
  });

  it('is refused, by kind, when it cannot sign', async () => {
    expect(await outcome(files.closed!)).toEqual({ kind: 'not-for-signing' });
    openssl('pkcs12', '-export', '-nokeys', '-in', 'rsa.pem', '-out', 'nokey.p12', '-passout', 'env:P');
    expect(await outcome(new Uint8Array(readFileSync(join(certificateDir, 'nokey.p12'))))).toEqual({ kind: 'no-key' });
    for (const key of ['p521', 'rsa-pss'] as KeyKind[]) {
      person(key, { key });
      expect(await outcome(packed(key)), key).toEqual({ kind: 'unsupported' });
    }
    for (const bytes of [new Uint8Array(0), bytesOf('hello'), fixture('text.pdf'), new Uint8Array(readFileSync(join(certificateDir, 'rsa.pem'))), files.rsa!.slice(0, 900), new Uint8Array(maxCertificateFile + 1)]) {
      expect(await outcome(bytes)).toEqual({ kind: 'damaged' });
    }
  });

  it('that is crafted ends quickly: a huge count of rounds, deep nesting, and any one byte changed', async () => {
    // The count of an ordinary file's check value, raised in place to two thousand million.
    const wide = packed('rsa', '-iter', '9000000');
    const at = Buffer.from(wide).lastIndexOf(Buffer.from([2, 4, 0, 0x89, 0x54, 0x40]));
    const huge = wide.slice();
    expect(at).toBeGreaterThan(0);
    huge.set([0x7f, 0xff, 0xff, 0xff], at + 2);
    const start = performance.now();
    expect(['unsupported', 'damaged']).toContain((await outcome(huge)).kind);
    const deep = bytesOf('\x30\x80'.repeat(200_000));
    expect((await outcome(deep)).kind).toBe('damaged');
    expect(performance.now() - start).toBeLessThan(5_000);

    const bytes = packed('rsa', '-iter', '1');
    for (let place = 0; place < bytes.length; place += 7) {
      const changed = bytes.slice();
      changed[place]! ^= 0x55;
      // Any answer but a throw; the check value makes "ready" possible only where nothing that counts changed.
      expect(typeof (await outcome(changed)).kind).toBe('string');
    }
  }, 60_000);

  it('gives nothing of itself to the console or to an error', async () => {
    const said: unknown[] = [];
    const spies = (['log', 'warn', 'error', 'info', 'debug'] as const).map((name) => vi.spyOn(console, name).mockImplementation((...args) => void said.push(...args)));
    await outcome(packed('rsa', '-legacy'));
    const wrong = await readSigner(certificateLibrary, files.rsa!, 'secret words', Date.now()).catch((error: Error) => error.message);
    for (const spy of spies) spy.mockRestore();
    expect(said).toEqual([]);
    expect(wrong).not.toContain('secret words');
  });
});

describe('the job', () => {
  it('loads the same two libraries whatever the file, says how far it is, and takes one file and a certificate', async () => {
    expect(loads).toEqual({ read: ['qpdf', 'certificates'], job: ['qpdf', 'certificates'] });
    const { progress } = await sign(fixture('text.pdf'));
    expect(progress).toEqual([{ stage: 'reading', unit: 'file', done: 0, total: 1 }, { stage: 'writing', percent: 30 }, { stage: 'writing', percent: 70 }, { stage: 'writing', percent: 100 }]);
    await expect(run([], { certificate: { bytes: files.rsa! } }, () => {}, tools)).rejects.toThrow('This tool takes one file.');
    await expect(run([fixture('text.pdf')], {}, () => {}, tools)).rejects.toThrow('No certificate was given.');
  });

  it('never gives back a file whose signature did not pass its own check', async () => {
    const real = certificateLibrary.subtle!;
    const subtle = new Proxy(real, { get: (target, key) => (key === 'verify' ? async () => false : (target[key as keyof SubtleCrypto] as (...args: unknown[]) => unknown).bind(target)) });
    const broken = { ...tools, certificates: async () => ({ certificateLibrary: { ...certificateLibrary, subtle } }) };
    await expect(sign(fixture('text.pdf'), { given: broken })).rejects.toThrow();
  });
});

describe('writing values', () => {
  it('writes what qpdf reads back as the same values', async () => {
    const value = {
      '/Text': 'u:a (b) \\ é',
      '/Wide': 'u:नमस्ते 山田 😀',
      '/Empty': 'u:',
      '/Bytes': 'b:00ff10',
      '/Odd name#(é)': '/A B',
      '/Numbers': [0, -1, 1.5, 0.0000001, 12345.6789, 2147483647],
      '/Rest': [true, null, { '/In': ['1 0 R'] }],
    };
    const file = buildPdf({ bare: true, sections: [{ xref: 'table', trailer: '/Root 1 0 R', plain: [...base, { num: 50, text: Buffer.from(valueText(value), 'latin1').toString('latin1') }] }] });
    const entry = (await listing(file)).objects.get('50 0 R') as { value: Record<string, unknown> };
    expect(entry.value).toEqual({ ...value, '/Rest': [true, null, { '/In': ['1 0 R'] }] });
  });
  it('refuses anything that is not one of qpdf’s values, and nesting past its bound', () => {
    expect(() => valueText('plain words')).toThrow('unexpected');
    expect(() => valueText('b:zz')).toThrow('unexpected');
    let deep: unknown = 1;
    for (let at = 0; at < 600; at++) deep = [deep];
    expect(() => valueText(deep)).toThrow('nested');
    expect(nameText('n:/A#ff')).toBe('/A#ff');
    expect(textString('A')).toBe('<41>');
    // Text qpdf read from UTF-16 with a line break in it.
    expect(textString('a\n€“ﬁ˘')).toBe('<610aa08d9318>');
    expect(textString('\u00ad')).toBe('<feff00ad>');
    expect(pdfDate(Date.UTC(2026, 11, 29, 1, 2, 3))).toBe("(D:20261229010203+00'00')");
    // Leading zeros dropped, and one kept before a high first bit.
    expect(Buffer.from(ecdsaDer('\0\x05\x80\x01'), 'latin1').toString('hex')).toBe('300802010502030080010'.slice(0, 20));
  });
});
