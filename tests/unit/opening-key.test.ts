// The one key call of the opening count (bound-object-streams, tasks 3.3 and 3.6): it opens no object stream, it is
// the only call that asks for the key, on its own call, once per reading or job, and the key and any recovered
// password reach no outcome, printed text, error, console or output.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readPdf } from '../../src/engines/inspect';
import type { Qpdf } from '../../src/engines/qpdf';
import type { EngineModule, EngineTools } from '../../src/engines/types';
import { engineCode, withoutComments } from './engine-code';
import { allTools } from './engine-loads-helpers';
import { basePlain, buildPdf, MiB, objstm } from './opening-helpers';
import { makeQpdf } from './stamp-helpers';

const user = 'UserSecret7';
const owner = 'OwnerSecret9';

/** qpdf run once on its own: writes `bytes`, runs `args` with /in.pdf and /out.pdf, gives /out.pdf. */
async function qpdfWrite(bytes: Uint8Array, args: string[]): Promise<Uint8Array> {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', bytes);
  const { code, printed } = qpdf.call([...args, '/in.pdf', '/out.pdf']);
  expect(code, printed).toBe(0);
  return qpdf.read('/out.pdf');
}

/** A shape the count must decrypt to settle (a 4 MiB string in an object stream the catalog names), or one over. */
const named = (object: string) =>
  buildPdf({ plain: [[1, '<< /Type /Catalog /Pages 2 0 R /X 11 0 R >>'], ...basePlain.slice(1)], streams: [objstm(10, [[11, object], [12, '<< /A 1 >>']])] });

const copies = {
  'RC4 R 3': ['--allow-weak-crypto', '--encrypt', `--user-password=${user}`, `--owner-password=${owner}`, '--bits=128', '--use-aes=n', '--'],
  'AESV2 R 4': ['--encrypt', `--user-password=${user}`, `--owner-password=${owner}`, '--bits=128', '--use-aes=y', '--'],
  'AES-256 R 6': ['--encrypt', `--user-password=${user}`, `--owner-password=${owner}`, '--bits=256', '--'],
} as const;
type Copy = keyof typeof copies;

const made = new Map<string, Uint8Array>();
async function locked(copy: Copy, object = `(${'a'.repeat(4 * MiB)})`): Promise<Uint8Array> {
  const id = `${copy}|${object.length}|${object.slice(0, 2)}`;
  if (!made.has(id)) made.set(id, await qpdfWrite(await qpdfWrite(named(object), ['--object-streams=preserve']), ['--object-streams=preserve', ...copies[copy]]));
  return made.get(id)!;
}

/** The file key as qpdf gives it, in hex, for the leak checks. */
async function keyHex(file: Uint8Array): Promise<string> {
  const qpdf = await makeQpdf();
  qpdf.write('/in.pdf', file);
  const { out } = qpdf.call([`--password=${owner}`, '--json=2', '--json-key=encrypt', '--show-encryption-key', '/in.pdf']);
  const key = (JSON.parse(out) as { encrypt: { parameters: { key: string } } }).encrypt.parameters.key;
  expect(key).toMatch(/^[0-9a-f]{10,64}$/);
  return key;
}

/** Every qpdf call's arguments (an argument file read back in place of `@/args`), across every instance. */
function capturing(): { tools: EngineTools; calls: string[][] } {
  const calls: string[][] = [];
  const qpdf = async (): Promise<Qpdf> => {
    const inner = await makeQpdf();
    return new Proxy(inner, {
      get(target, key, receiver) {
        if (key === 'call')
          return (args: string[], ...rest: unknown[]) => {
            const expanded = args.flatMap((arg) => (arg.startsWith('@') ? new TextDecoder().decode(target.read(arg.slice(1))).split('\n').filter(Boolean) : [arg]));
            calls.push(expanded);
            return (target.call as (...all: unknown[]) => unknown)(args, ...rest);
          };
        const value = Reflect.get(target, key, receiver) as unknown;
        return typeof value === 'function' ? (value as (...all: unknown[]) => unknown).bind(target) : value;
      },
    });
  };
  return { tools: { ...allTools, qpdf }, calls };
}

const keyCalls = (calls: string[][]) => calls.filter((args) => args.includes('--show-encryption-key'));
/** The key call is the count's own: the encryption answer only, to the capped answer file, with nothing else asked. */
const ownCall = (args: string[]) => args.filter((arg) => !arg.startsWith('--password=')).join(' ') === '--json=2 --json-key=encrypt --show-encryption-key /in.pdf /key.json';

/** Leaks of the key (hex, or its bytes as latin1) or of either password in `text`. */
const leaks = (text: string, key: string) => [key, Buffer.from(key, 'hex').toString('latin1'), user].filter((secret) => text.includes(secret));

let logged: string[];
beforeEach(() => {
  logged = [];
  for (const method of ['log', 'warn', 'error', 'info', 'debug'] as const) vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void logged.push(args.map(String).join(' ')));
});
afterEach(() => vi.restoreAllMocks());

describe('the key call', () => {
  it('opens no object stream: on a file whose object stream is heavy it is far quicker than reading its objects', async () => {
    const file = await locked('AES-256 R 6', `(${'a'.repeat(32 * MiB)})`);
    const qpdf = await makeQpdf();
    qpdf.write('/in.pdf', file);
    const timed = (args: string[]) => {
      const started = performance.now();
      const result = qpdf.call(args);
      return { ms: performance.now() - started, ...result };
    };
    const best = (args: string[]) => [0, 1, 2].map(() => timed(args)).sort((a, b) => a.ms - b.ms)[0]!;
    const key = best([`--password=${user}`, '--json=2', '--json-key=encrypt', '--show-encryption-key', '/in.pdf']);
    // Positive control: qpdf's check reads every object, unpacking the stream and parsing its 32 MiB string.
    const object = best([`--password=${user}`, '--check', '/in.pdf']);
    expect(key.code).toBe(0);
    expect(object.code).toBe(0);
    expect(key.ms * 5).toBeLessThan(object.ms);
  }, 60_000);

  it('gives no key on a wrong password or none', async () => {
    const file = await locked('AES-256 R 6');
    const qpdf = await makeQpdf();
    qpdf.write('/in.pdf', file);
    for (const passwordArgs of [['--password=wrong'], []]) {
      const { code, out } = qpdf.call([...passwordArgs, '--json=2', '--json-key=encrypt', '--show-encryption-key', '/in.pdf']);
      expect(code !== 0 || !/"key": "[0-9a-f]/.test(out)).toBe(true);
    }
  });

  it('is not made for a file whose objects are not in object streams (the fixtures read as before)', async () => {
    for (const [name, password] of [['password.pdf', 'open-sesame'], ['restricted.pdf', undefined], ['compress-password.pdf', 'open-sesame']] as const) {
      const { tools, calls } = capturing();
      const read = await readPdf(new Uint8Array(readFileSync(join(__dirname, '../fixtures', name))), password, tools);
      expect(read.outcome.kind, name).toBe('ready');
      // compress-password.pdf holds object streams: its key is asked once; the others need none.
      expect(keyCalls(calls), name).toHaveLength(name === 'compress-password.pdf' ? 1 : 0);
    }
  });
});

describe.each(Object.keys(copies) as Copy[])('%s, opened with its owner password', (copy) => {
  it('every tool\'s reading asks the key once, on its own call, and the key and the user password reach nothing', async () => {
    const file = await locked(copy);
    const key = await keyHex(file);
    const { tools, calls } = capturing();
    const read = await readPdf(file, owner, tools);
    expect(read.outcome.kind).toBe('ready');
    expect(keyCalls(calls)).toHaveLength(1);
    expect(ownCall(keyCalls(calls)[0]!)).toBe(true);
    expect(leaks(JSON.stringify(read.outcome), key)).toEqual([]);
    expect(leaks(read.printed, key)).toEqual([]);
    expect(leaks(logged.join('\n'), key)).toEqual([]);
  }, 60_000);

  it.each(['protect-pdf', 'unlock-pdf', 'compress-pdf'])('%s: the job asks the key once, no write asks for encryption details, and nothing leaks', async (id) => {
    const file = await locked(copy);
    const key = await keyHex(file);
    const engine = (await import(`../../src/engines/tools/${id}.ts`)) as EngineModule;
    const { tools, calls } = capturing();
    const options = id === 'protect-pdf' ? { newPassword: 'a new one', passwords: [owner] } : { passwords: [owner] };
    const outputs = await engine.run([file], options, () => {}, tools).catch((error: Error) => {
      expect(leaks(`${error.message}\n${error.stack ?? ''}`, key)).toEqual([]);
      throw error;
    });
    expect(keyCalls(calls)).toHaveLength(1);
    expect(ownCall(keyCalls(calls)[0]!)).toBe(true);
    // Every other call: no --show-encryption option of any kind.
    expect(calls.filter((args) => !ownCall(args) && args.some((arg) => arg.startsWith('--show-encryption')))).toEqual([]);
    // The key call comes before any write of the visitor's bytes.
    const firstWrite = calls.findIndex((args) => args.some((arg) => arg.startsWith('--decrypt') || arg.startsWith('--encrypt') || arg === '/out.pdf'));
    if (firstWrite >= 0) expect(calls.indexOf(keyCalls(calls)[0]!)).toBeLessThan(firstWrite);
    expect(leaks(logged.join('\n'), key)).toEqual([]);
    // Remove a password's output is not encrypted: neither the key nor the user password is in its bytes.
    if (id === 'unlock-pdf') {
      expect(outputs).toHaveLength(1);
      expect(leaks(Buffer.from(outputs[0]!).toString('latin1'), key)).toEqual([]);
    }
  }, 120_000);
});

describe('the code', () => {
  const code = engineCode();
  const sources = new Map(
    (readdirSync(join(__dirname, '../../src'), { recursive: true }) as string[])
      .filter((name) => /\.(ts|tsx|astro|mjs)$/.test(name))
      .map((name) => [name, readFileSync(join(__dirname, '../../src', name), 'utf8')] as const),
  );

  it('asks for the key in one place under src/, the opening count in inspect.ts', () => {
    // In code: comments may name it (encrypt-json.ts says who asks).
    const found = [...sources].flatMap(([name, text]) => Array.from(withoutComments(text).matchAll(/--show-encryption-key/g), () => name));
    expect(found).toEqual(['engines/inspect.ts']);
    expect(code.get('src/engines/inspect.ts')).toMatch(/async function countOpening\([\s\S]*?'--show-encryption-key'/);
    // Positive control: the scan finds a name it is given.
    expect([...sources].some(([, text]) => text.includes('--json-key=encrypt'))).toBe(true);
  });

  it('names the recovered password only in encrypt-json.ts, in a comment, and parses the key answer only there', () => {
    const named = [...sources].filter(([, text]) => text.includes('recovereduserpassword')).map(([name]) => name);
    expect(named).toEqual(['engines/encrypt-json.ts']);
    expect(code.get('src/engines/encrypt-json.ts')).not.toContain('recovereduserpassword');
    // inspect.ts's count hands the answer to readEncryptAnswer, never parsing it itself.
    const count = /async function countOpening\([\s\S]*?\n}\n/.exec(code.get('src/engines/inspect.ts')!)![0];
    expect(count).toContain('readEncryptAnswer(');
    expect(count).not.toContain('JSON.parse');
    expect(code.get('src/engines/encrypt-json.ts')).toContain('JSON.parse');
  });
});
