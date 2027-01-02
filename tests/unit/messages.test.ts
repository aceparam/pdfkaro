import { describe, expect, it } from 'vitest';
import { hasRefusedCharacter, isCleanWithin } from '../../src/widget/form-limits';
import { markUnnamed } from '../../src/widget/marks';
import { formReadySteps, isFromWorker, isInspectOutcome, isToWorker, zipExtensions } from '../../src/workers/messages';
import { drainSteps as runAtOnce } from '../../src/widget/steps';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const file = new Blob(['%PDF-1.7']);

describe('messages to the worker', () => {
  it('accepts well-formed requests', () => {
    expect(isToWorker({ type: 'inspect', requestId: 1, toolId: 'merge-pdf', file })).toBe(true);
    expect(isToWorker({ type: 'inspect', requestId: 1, toolId: 'merge-pdf', file, password: 'x' })).toBe(true);
    expect(isToWorker({ type: 'run', requestId: 2, toolId: 'merge-pdf', files: [file, file], passwords: [undefined, 'x'], options: {} })).toBe(true);
  });

  it('ignores anything else', () => {
    for (const bad of [
      null,
      'run',
      { type: 'run' },
      { type: 'eval', requestId: 1, toolId: 'merge-pdf' },
      { type: 'inspect', requestId: 1, toolId: '../../evil', file },
      { type: 'inspect', requestId: 1, toolId: 'merge-pdf', file: 'not a blob' },
      { type: 'inspect', requestId: 1, toolId: 'merge-pdf', file, password: 7 },
      { type: 'run', requestId: 2, toolId: 'merge-pdf', files: [file], passwords: [], options: {} },
      { type: 'run', requestId: 2, toolId: 'merge-pdf', files: [file], passwords: [undefined], options: null },
    ]) {
      expect(isToWorker(bad), JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('zip naming on a run', () => {
  const run = (zip: unknown) => ({ type: 'run', requestId: 2, toolId: 'split-pdf', files: [file], passwords: [undefined], options: {}, zip });

  it('accepts a cleaned stem and a suffix shaped like a tool id', () => {
    expect(isToWorker(run({ stem: 'report', partSuffix: 'part' }))).toBe(true);
    expect(isToWorker(run({ stem: 'Annual report 2026 (final)', partSuffix: 'page-range' }))).toBe(true);
    expect(isToWorker(run({ stem: 'x'.repeat(100), partSuffix: 'part' }))).toBe(true);
  });

  it('refuses a stem that could be a path, is hidden, or carries characters systems refuse', () => {
    for (const stem of ['', 'x'.repeat(101), '.', '..', '.hidden', 'a/b', 'a\\b', '../x', 'a\u0000b', 'a\nb', 'a\u202eb', 'a\u2066b', 'a:b', 'a*b', 'a?b', 'a"b', 'a<b', 'a>b', 'a|b', 7, null]) {
      expect(isToWorker(run({ stem, partSuffix: 'part' })), JSON.stringify(stem)).toBe(false);
    }
  });

  it('refuses a suffix that is not shaped like a tool id', () => {
    for (const partSuffix of ['', 'Part', 'a b', '../x', 'part.pdf', 7, undefined]) {
      expect(isToWorker(run({ stem: 'report', partSuffix })), JSON.stringify(partSuffix)).toBe(false);
    }
    expect(isToWorker(run('report'))).toBe(false);
  });

  it('accepts the extensions of the closed set, or none, and refuses any other', () => {
    for (const extension of ['pdf', 'jpg', 'png', 'txt', 'md', undefined]) expect(isToWorker(run({ stem: 'report', partSuffix: 'page', extension })), String(extension)).toBe(true);
    for (const extension of ['zip', 'JPG', 'jpeg', 'exe', 'TXT', 'text', 'MD', 'jpg/../x', '.jpg', '', 7, null]) {
      expect(isToWorker(run({ stem: 'report', partSuffix: 'page', extension })), JSON.stringify(extension)).toBe(false);
    }
  });

  it("accepts 'picture' beside the closed set, for a tool whose outputs are JPGs or PNGs (add-extract-images)", () => {
    expect(isToWorker(run({ stem: 'report', partSuffix: 'picture', extension: 'picture' }))).toBe(true);
    for (const extension of ['Picture', 'pictures', 'image', 'picture.jpg']) {
      expect(isToWorker(run({ stem: 'report', partSuffix: 'picture', extension })), extension).toBe(false);
    }
  });

  it("never adds 'picture' to the closed list of output or zip extensions", () => {
    expect(zipExtensions).toEqual(['pdf', 'jpg', 'png', 'txt', 'md', 'docx', 'xlsx', 'pptx']);
  });

  it('accepts a reply that says how many files the zip holds, only above one', () => {
    const done = (parts: unknown) => ({ type: 'done', requestId: 2, outputs: [new Uint8Array([1])], parts });
    expect(isFromWorker(done(2))).toBe(true);
    expect(isFromWorker(done(undefined))).toBe(true);
    for (const parts of [1, 0, -2, 2.5, '3']) expect(isFromWorker(done(parts)), JSON.stringify(parts)).toBe(false);
  });

  it('accepts the kept flag on a reply only as true, and never the kept note as progress (bound-stream-unpacking)', () => {
    const done = (kept: unknown) => ({ type: 'done', requestId: 2, outputs: [], kept });
    expect(isFromWorker(done(true))).toBe(true);
    expect(isFromWorker(done(undefined))).toBe(true);
    for (const kept of [false, 1, 'true', {}]) expect(isFromWorker(done(kept)), JSON.stringify(kept)).toBe(false);
    expect(isFromWorker({ type: 'progress', requestId: 1, progress: { stage: 'kept' } })).toBe(false);
  });
});

describe('messages from the worker', () => {
  it('accepts well-formed replies', () => {
    expect(isFromWorker({ type: 'inspected', requestId: 1, outcome: { kind: 'ready', pages: 2 } })).toBe(true);
    expect(isFromWorker({ type: 'progress', requestId: 1, progress: { stage: 'writing', percent: 3 } })).toBe(true);
    expect(isFromWorker({ type: 'done', requestId: 1, outputs: [new Uint8Array(2)] })).toBe(true);
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'memory' })).toBe(true);
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'too-many-pictures' })).toBe(true);
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'output-limit' })).toBe(true);
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'unsafe-page' })).toBe(true);
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'text-refused' })).toBe(true);
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'drawing-refused' })).toBe(true);
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'password-refused' })).toBe(true);
    // No file: an engine that could not make the file smaller (Compress PDF).
    expect(isFromWorker({ type: 'done', requestId: 1, outputs: [] })).toBe(true);
    expect(isFromWorker({ type: 'progress', requestId: 1, progress: { stage: 'working', unit: 'picture', done: 3, total: 40 } })).toBe(true);
  });

  it('takes the too-damaged failure (Repair PDF), with no page', () => {
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'too-damaged' })).toBe(true);
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'too-damaged', page: 3 })).toBe(false);
  });

  it('takes a page number with a page-too-large failure only, as a whole number from 1 (Grayscale PDF)', () => {
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'page-too-large' })).toBe(true);
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'page-too-large', page: 14 })).toBe(true);
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'page-too-large', page: 120_000 })).toBe(true);
    for (const page of [0, -1, 1.5, '14', Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53, null]) {
      expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'page-too-large', page }), String(page)).toBe(false);
    }
    // With any other kind a page is refused.
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'output-limit', page: 14 })).toBe(false);
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'engine', page: 14 })).toBe(false);
    // And no other field goes with a failure.
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'page-too-large', page: 14, text: 'x' })).toBe(false);
  });

  it('takes a file number with a file-damaged failure only, as a whole number from 1 (stage 2, code C1)', () => {
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'file-damaged' })).toBe(true);
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'file-damaged', file: 2 })).toBe(true);
    for (const file of [0, -1, 1.5, '2', Number.NaN, 2 ** 53, null]) {
      expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'file-damaged', file }), String(file)).toBe(false);
    }
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'engine', file: 2 })).toBe(false);
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'page-too-large', file: 2 })).toBe(false);
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'file-damaged', page: 2 })).toBe(false);
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'file-damaged', file: 2, name: 'x' })).toBe(false);
  });

  it('takes a limit with an output-too-large failure only, as a whole number of bytes from 1 (PDF to text)', () => {
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'output-too-large' })).toBe(true);
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'output-too-large', limit: 256 * 1024 * 1024 })).toBe(true);
    for (const limit of [0, -1, 1.5, '268435456', Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53, null]) {
      expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'output-too-large', limit }), String(limit)).toBe(false);
    }
    // With any other kind a limit is refused, and no other number goes with this kind.
    for (const kind of ['engine', 'too-many-pictures', 'output-limit', 'page-too-large', 'file-damaged', 'memory']) {
      expect(isFromWorker({ type: 'failed', requestId: 1, kind, limit: 1024 }), kind).toBe(false);
    }
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'output-too-large', page: 2 })).toBe(false);
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'output-too-large', file: 2 })).toBe(false);
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'output-too-large', limit: 1024, text: 'x' })).toBe(false);
  });

  it('ignores anything else, including a failure that carries a message', () => {
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'TypeError: x is undefined' })).toBe(false);
    expect(isFromWorker({ type: 'done', requestId: 1, outputs: ['text'] })).toBe(false);
    expect(isFromWorker({ type: 'other', requestId: 1 })).toBe(false);
  });
});

describe('what reading a file found', () => {
  const inspected = (outcome: unknown) => ({ type: 'inspected', requestId: 1, outcome });

  it('accepts every known outcome, a picture outcome only with whole positive numbers', () => {
    for (const outcome of [
      { kind: 'ready', pages: 3 },
      { kind: 'ready', pages: 0 },
      { kind: 'ready', pages: 1, pixels: 256_000_000 },
      { kind: 'needs-password' },
      { kind: 'wrong-password' },
      { kind: 'damaged' },
      { kind: 'unsupported' },
    ]) {
      expect(isFromWorker(inspected(outcome)), JSON.stringify(outcome)).toBe(true);
    }
  });

  it('refuses an unknown kind, or numbers that are not whole and positive', () => {
    for (const outcome of [
      null,
      { kind: 'odd' },
      { kind: 'ready' },
      { kind: 'ready', pages: -1 },
      { kind: 'ready', pages: 1.5 },
      { kind: 'ready', pages: '3' },
      { kind: 'ready', pages: 1, pixels: 0 },
      { kind: 'ready', pages: 1, pixels: 2.5 },
      { kind: 'ready', pages: 1, pixels: '256' },
      { kind: 'ready', pages: 1, pixels: Number.POSITIVE_INFINITY },
    ]) {
      expect(isFromWorker(inspected(outcome)), JSON.stringify(outcome)).toBe(false);
    }
  });
});

describe('the too-large outcome, the browser reason and a file\'s cost, in their exact shapes only (add-heic-webp-tiff-to-pdf)', () => {
  const inspected = (outcome: unknown) => ({ type: 'inspected', requestId: 1, outcome });

  it('accepts each in its exact shape', () => {
    for (const outcome of [
      { kind: 'too-large', reason: 'page', width: 60000, height: 60000, limit: 'memory', bytes: 450_000_000 },
      { kind: 'too-large', reason: 'page', width: 70000, height: 1, limit: 'side' },
      { kind: 'too-large', reason: 'work' },
      { kind: 'too-large', reason: 'pixels', pixels: 268_402_689 },
      { kind: 'unsupported', reason: 'browser' },
      { kind: 'ready', pages: 3, cost: { work: 0, decodes: 0 } },
      { kind: 'ready', pages: 1, pixels: 60_000_000, cost: { work: 2 ** 31, decodes: 10_000 } },
    ]) {
      expect(isFromWorker(inspected(outcome)), JSON.stringify(outcome)).toBe(true);
    }
  });

  it('refuses any other shape: other reasons, missing or extra keys, numbers that are not whole', () => {
    for (const outcome of [
      { kind: 'too-large' },
      { kind: 'too-large', reason: 'shared' },
      { kind: 'too-large', reason: 'odd' },
      { kind: 'too-large', reason: 'page', width: 60000 },
      { kind: 'too-large', reason: 'page', width: 60000, height: 60000 },
      { kind: 'too-large', reason: 'page', width: 60000, height: 60000, limit: 'pixels' },
      { kind: 'too-large', reason: 'page', width: 60000, height: 60000, limit: 'memory' },
      { kind: 'too-large', reason: 'page', width: 60000, height: 60000, limit: 'memory', bytes: 0 },
      { kind: 'too-large', reason: 'page', width: 70000, height: 1, limit: 'side', bytes: 5 },
      { kind: 'too-large', reason: 'page', width: 0, height: 5 },
      { kind: 'too-large', reason: 'page', width: 1.5, height: 5 },
      { kind: 'too-large', reason: 'page', width: 5, height: 5, name: 'scan.tif' },
      { kind: 'too-large', reason: 'work', pixels: 5 },
      { kind: 'too-large', reason: 'pixels' },
      { kind: 'too-large', reason: 'pixels', pixels: -1 },
      { kind: 'unsupported', reason: 'other' },
      { kind: 'unsupported', reason: 'browser', name: 'x' },
      { kind: 'damaged', reason: 'browser' },
      { kind: 'ready', pages: 1, cost: { work: 1 } },
      { kind: 'ready', pages: 1, cost: { work: -1, decodes: 0 } },
      { kind: 'ready', pages: 1, cost: { work: 1, decodes: 0, name: 'x' } },
      { kind: 'ready', pages: 1, cost: { work: 0.5, decodes: 0 } },
      { kind: 'ready', pages: 1, name: 'scan.tif' },
    ]) {
      expect(isFromWorker(inspected(outcome)), JSON.stringify(outcome)).toBe(false);
    }
  });
});

describe('a certificate chosen to sign with', () => {
  const p12 = new Blob(['0']);
  const ask = (changes: object) => ({ type: 'inspect-certificate', requestId: 1, toolId: 'certificate-sign', file: p12, ...changes });
  const run = (certificate: unknown) => ({ type: 'run', requestId: 2, toolId: 'certificate-sign', files: [file], passwords: [undefined], options: {}, certificate });
  const ready = { kind: 'ready', name: 'Asha', issuer: 'Authority', from: 1, until: 2, dates: 'current' };
  const answer = (outcome: unknown) => ({ type: 'certificate-inspected', requestId: 1, outcome });

  it('accepts a read, with or without a password, a run and each outcome', () => {
    for (const good of [ask({}), ask({ password: 'x' }), run(undefined), run({ key: 'certificate', file: p12 }), run({ key: 'certificate', file: p12, password: 'x' })]) expect(isToWorker(good)).toBe(true);
    for (const outcome of [ready, ...['needs-password', 'wrong-password', 'damaged', 'unsupported', 'no-key', 'not-for-signing'].map((kind) => ({ kind }))]) expect(isFromWorker(answer(outcome)), JSON.stringify(outcome)).toBe(true);
  });

  it('ignores any other shape', () => {
    for (const bad of [ask({ file: 'x' }), ask({ password: 7 }), ask({ toolId: '../evil' }), run({ key: '__proto__', file: p12 }), run({ key: 'certificate', file: 'x' }), run({ key: 'certificate', file: p12, password: 7 }), run('x')]) expect(isToWorker(bad), JSON.stringify(bad)).toBe(false);
    for (const outcome of [{ kind: 'fine' }, { ...ready, dates: 'soon' }, { ...ready, from: 'x' }, { ...ready, name: 7 }, null]) expect(isFromWorker(answer(outcome)), JSON.stringify(outcome)).toBe(false);
  });
});

describe('pictures chosen for an option', () => {
  const picture = new Blob(['\x89PNG']);
  const run = (pictures: unknown) => ({ type: 'run', requestId: 2, toolId: 'test-picture', files: [file], passwords: [undefined], options: {}, pictures });

  it('accepts a read of one picture by a plain key, and a run with its pictures by plain keys', () => {
    expect(isToWorker({ type: 'inspect-picture', requestId: 1, toolId: 'test-picture', key: 'picture', file: picture })).toBe(true);
    expect(isToWorker(run(undefined))).toBe(true);
    expect(isToWorker(run({}))).toBe(true);
    expect(isToWorker(run({ picture }))).toBe(true);
    expect(isToWorker(run({ a: picture, b: picture, c: picture, d: picture }))).toBe(true);
  });

  it('ignores a read with a bad key or no Blob', () => {
    for (const bad of [
      { type: 'inspect-picture', requestId: 1, toolId: 'test-picture', key: '__proto__', file: picture },
      { type: 'inspect-picture', requestId: 1, toolId: 'test-picture', key: 'the picture', file: picture },
      { type: 'inspect-picture', requestId: 1, toolId: 'test-picture', key: '', file: picture },
      { type: 'inspect-picture', requestId: 1, toolId: 'test-picture', key: 7, file: picture },
      { type: 'inspect-picture', requestId: 1, toolId: 'test-picture', key: 'picture', file: 'bytes' },
      { type: 'inspect-picture', requestId: 1, toolId: 'test-picture', key: 'picture' },
      { type: 'inspect-picture', requestId: 1, toolId: '../evil', key: 'picture', file: picture },
    ]) {
      expect(isToWorker(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it('ignores a run whose pictures are not a plain object of at most 4 plain keys to Blobs', () => {
    const inherited = Object.create({ picture }) as Record<string, unknown>;
    const withProto = JSON.parse('{"__proto__": 1}') as Record<string, unknown>;
    for (const bad of [
      null,
      'picture',
      [picture],
      { picture: 'bytes' },
      { picture: new Uint8Array([1]) },
      { 'the picture': picture },
      { Picture: picture },
      { a: picture, b: picture, c: picture, d: picture, e: picture },
      withProto,
      inherited,
      new Map([['picture', picture]]),
    ]) {
      expect(isToWorker(run(bad)), String(bad)).toBe(false);
    }
  });
});

describe('a picture read, from the worker', () => {
  it('accepts each outcome, with whole pixels above 0 when ready', () => {
    expect(isFromWorker({ type: 'picture-inspected', requestId: 1, outcome: { kind: 'ready', pixels: 1 } })).toBe(true);
    expect(isFromWorker({ type: 'picture-inspected', requestId: 1, outcome: { kind: 'ready', pixels: 256_000_000 } })).toBe(true);
    expect(isFromWorker({ type: 'picture-inspected', requestId: 1, outcome: { kind: 'damaged' } })).toBe(true);
    expect(isFromWorker({ type: 'picture-inspected', requestId: 1, outcome: { kind: 'unsupported' } })).toBe(true);
  });

  it('refuses any other outcome', () => {
    for (const outcome of [undefined, null, {}, { kind: 'ready' }, { kind: 'ready', pixels: 0 }, { kind: 'ready', pixels: 1.5 }, { kind: 'ready', pixels: '9' }, { kind: 'needs-password' }, { kind: 'refused' }]) {
      expect(isFromWorker({ type: 'picture-inspected', requestId: 1, outcome }), JSON.stringify(outcome)).toBe(false);
    }
  });

  it('accepts the two picture failures', () => {
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'picture-refused' })).toBe(true);
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'picture-too-large' })).toBe(true);
  });
});

describe('preparing a worker, and dropping a waiting thumbnail', () => {
  it('accepts a well-formed prepare and drop, which carry only a request id and the tool', () => {
    expect(isToWorker({ type: 'prepare', requestId: 1, toolId: 'merge-pdf' })).toBe(true);
    expect(isToWorker({ type: 'drop-thumbnail', requestId: 4, toolId: 'merge-pdf' })).toBe(true);
  });

  it('refuses a prepare or drop that carries a file, a password or anything else', () => {
    for (const type of ['prepare', 'drop-thumbnail']) {
      for (const extra of [{ file }, { password: 'x' }, { files: [file] }, { passwords: ['x'] }, { name: 'report.pdf' }]) {
        expect(isToWorker({ type, requestId: 1, toolId: 'merge-pdf', ...extra }), `${type} ${JSON.stringify(Object.keys(extra))}`).toBe(false);
      }
      expect(isToWorker({ type, requestId: 1, toolId: '../x' })).toBe(false);
      expect(isToWorker({ type, requestId: '1', toolId: 'merge-pdf' })).toBe(false);
    }
  });

  it('accepts a prepared reply with nothing in it, and refuses one that carries more', () => {
    expect(isFromWorker({ type: 'prepared', requestId: 0 })).toBe(true);
    expect(isFromWorker({ type: 'prepared', requestId: 0, outcome: { kind: 'ready', pages: 1 } })).toBe(false);
    expect(isFromWorker({ type: 'prepared' })).toBe(false);
  });
});

describe('a form outcome, in its exact shape and within the limits (add-form-fields)', () => {
  // Imported here so the rest of the file needs nothing new.
  const outcome = (fields: unknown[], changes: Record<string, unknown> = {}) => ({ kind: 'ready', pages: 3, fields, formKey: '0123456789abcdef', ...changes });
  // The page checks a form's shape when the message arrives and its fields in slices afterwards (formReadySteps, Fill a
  // form's task 6.3): accepted means both pass, as the worker's one pass does; refused means the worker's one pass
  // refuses and so does the page, at the shape or in the steps.
  const steps = (value: unknown) => isRecord(value) && runAtOnce(formReadySteps(value));
  const ok = (value: unknown) => isInspectOutcome(value) && isFromWorker({ type: 'inspected', requestId: 1, outcome: value }) && steps(value);
  const refused = (value: unknown) => !isInspectOutcome(value) && (!isFromWorker({ type: 'inspected', requestId: 1, outcome: value }) || !steps(value));
  const text = (changes: Record<string, unknown> = {}) => ({ kind: 'text', label: 'Name', page: 1, value: 'Ann', maxLength: 9, characters: 'standard-font', ...changes });
  const check = { kind: 'check', label: 'Agree', page: 1, checked: true };
  const radio = (changes: Record<string, unknown> = {}) => ({ kind: 'radio', label: 'Size', page: 2, choices: ['Small', 'Large'], chosen: 0, ...changes });
  const choice = { kind: 'choice', label: 'State', page: 2, choices: ['A', 'B', 'C'], chosen: null };
  const left = { kind: 'left', label: 'Sign here', page: 3, why: 'signature' };

  it('accepts one field of each kind within every limit, and no fields', () => {
    expect(ok(outcome([text(), check, radio(), choice, left]))).toBe(true);
    expect(ok(outcome([]))).toBe(true);
    expect(ok(outcome([], { pages: 0 }))).toBe(true);
    for (const why of ['signature', 'script', 'read-only', 'cannot-fill-yet', 'cannot-check']) expect(ok(outcome([{ ...left, why }])), why).toBe(true);
    for (const characters of ['standard-font', 'plain-ascii', 'plain-ascii-no-quotes']) expect(ok(outcome([text({ characters })])), characters).toBe(true);
    expect(ok(outcome([text({ value: '' })]))).toBe(true);
    expect(ok(outcome([text({ required: true, alsoOn: [2, 3] })]))).toBe(true);
  });

  it('accepts every limit at its edge', () => {
    expect(ok(outcome(Array.from({ length: 2000 }, () => check)))).toBe(true);
    expect(ok(outcome([text({ label: 'L'.repeat(200) })]))).toBe(true);
    expect(ok(outcome([text({ label: '\u{1D400}'.repeat(200) })]))).toBe(true);
    expect(ok(outcome([text({ maxLength: 1 , value: 'a' })]))).toBe(true);
    expect(ok(outcome([text({ maxLength: 1000, value: 'v'.repeat(1000) })]))).toBe(true);
    expect(ok(outcome([radio({ choices: Array.from({ length: 500 }, (_, index) => `c${index}`), chosen: 499 })]))).toBe(true);
    expect(ok(outcome(Array.from({ length: 40 }, () => radio({ choices: Array(500).fill('c') }))))).toBe(true);
    const pages = Array.from({ length: 20 }, (_, index) => index + 2);
    expect(ok(outcome([text({ alsoOn: pages, alsoOnMore: true })], { pages: 21 }))).toBe(true);
    expect(ok(outcome([text({ alsoOn: pages })], { pages: 21 }))).toBe(true);
    expect(ok(outcome([radio({ choices: ['C'.repeat(200)] })]))).toBe(true);
  });

  it('refuses each limit passed by one', () => {
    expect(refused(outcome(Array.from({ length: 2001 }, () => check)))).toBe(true);
    expect(refused(outcome([text({ label: 'L'.repeat(201) })]))).toBe(true);
    expect(refused(outcome([text({ maxLength: 0, value: '' })]))).toBe(true);
    expect(refused(outcome([text({ maxLength: 1001 })]))).toBe(true);
    expect(refused(outcome([text({ maxLength: 2.5 })]))).toBe(true);
    expect(refused(outcome([text({ maxLength: 3, value: 'abcd' })]))).toBe(true);
    expect(refused(outcome([radio({ choices: Array(501).fill('c') })]))).toBe(true);
    expect(refused(outcome([...Array.from({ length: 40 }, () => radio({ choices: Array(500).fill('c') })), radio({ choices: ['c'] })]))).toBe(true);
    expect(refused(outcome([radio({ choices: ['C'.repeat(201)] })]))).toBe(true);
    const pages = Array.from({ length: 21 }, (_, index) => index + 2);
    expect(refused(outcome([text({ alsoOn: pages })], { pages: 30 }))).toBe(true);
    expect(refused(outcome([text({ page: 2, alsoOn: [2] })]))).toBe(true); // not after its own page
    expect(refused(outcome([text({ page: 2, alsoOn: [1] })]))).toBe(true);
    expect(refused(outcome([text({ alsoOn: [4] })]))).toBe(true); // past the page count
    expect(refused(outcome([text({ alsoOn: [3, 2] })]))).toBe(true); // out of order
    expect(refused(outcome([text({ alsoOn: [2, 2] })]))).toBe(true);
    expect(refused(outcome([text({ alsoOn: [] })]))).toBe(true);
    expect(refused(outcome([text({ page: 2 }), text({ page: 1 })]))).toBe(true); // an earlier page than the one before
    expect(refused(outcome([text({ page: 4 })]))).toBe(true);
    expect(refused(outcome([text({ page: 0 })]))).toBe(true);
    expect(refused(outcome([radio({ chosen: 2 })]))).toBe(true);
    expect(refused(outcome([radio({ chosen: -1 })]))).toBe(true);
    expect(refused(outcome([radio({ chosen: 0.5 })]))).toBe(true);
    expect(refused(outcome([radio({ choices: [] , chosen: null })]))).toBe(true);
    expect(refused(outcome([text({ required: false })]))).toBe(true);
    expect(refused(outcome([text({ required: 'yes' })]))).toBe(true);
    for (const formKey of ['0123456789ABCDEF', '0123456789abcde', '0123456789abcdef0', 7, undefined]) expect(refused(outcome([], { formKey })), String(formKey)).toBe(true);
    expect(refused(outcome([check], { pages: 0 }))).toBe(true);
  });

  it('allows alsoOnMore only as true and only with exactly 20 pages', () => {
    const twenty = Array.from({ length: 20 }, (_, index) => index + 2);
    expect(refused(outcome([text({ alsoOn: twenty.slice(1), alsoOnMore: true })], { pages: 21 }))).toBe(true);
    expect(refused(outcome([text({ alsoOn: twenty, alsoOnMore: false })], { pages: 21 }))).toBe(true);
    expect(refused(outcome([text({ alsoOnMore: true })], { pages: 21 }))).toBe(true);
  });

  it('refuses an optional key present as undefined', () => {
    for (const key of ['required', 'alsoOn', 'alsoOnMore']) expect(refused(outcome([text({ [key]: undefined })])), key).toBe(true);
  });

  it('refuses holes in the field, also-on and choice lists', () => {
    // eslint-disable-next-line no-sparse-arrays -- a hole is the point
    expect(refused(outcome([check, , check]))).toBe(true);
    expect(refused(outcome(Array(3) as unknown[]))).toBe(true);
    // eslint-disable-next-line no-sparse-arrays -- a hole is the point
    expect(refused(outcome([text({ alsoOn: [2, , 3] })]))).toBe(true);
    expect(refused(outcome([text({ alsoOn: Array(2) })]))).toBe(true);
    // eslint-disable-next-line no-sparse-arrays -- a hole is the point
    expect(refused(outcome([radio({ choices: ['a', , 'b'] })]))).toBe(true);
    expect(refused(outcome([radio({ choices: Array(2), chosen: null })]))).toBe(true);
  });

  it('refuses extra keys, unknown kinds, rules and reasons, and missing keys', () => {
    expect(refused(outcome([{ ...check, exportWord: 'Yes' }]))).toBe(true);
    expect(refused(outcome([{ ...radio(), object: 12 }]))).toBe(true);
    expect(refused(outcome([], { pixels: 3 }))).toBe(true);
    expect(refused(outcome([], { name: 'x' }))).toBe(true);
    expect(refused(outcome([{ ...check, kind: 'signature' }]))).toBe(true);
    expect(refused(outcome([text({ characters: 'any' })]))).toBe(true);
    expect(refused(outcome([text({ characters: 'toString' })]))).toBe(true);
    expect(refused(outcome([{ ...left, why: 'other' }]))).toBe(true);
    expect(refused(outcome([{ ...left, why: 'toString' }]))).toBe(true);
    expect(refused(outcome([{ kind: 'check', label: 'Agree', page: 1 }]))).toBe(true);
    expect(refused(outcome([{ kind: 'check', label: 'Agree', page: 1, checked: 'true' }]))).toBe(true);
    expect(refused(outcome([text({ value: 7 })]))).toBe(true);
    expect(refused({ kind: 'ready', pages: 1, fields: [] })).toBe(true);
    expect(refused({ kind: 'ready', pages: 1, formKey: '0123456789abcdef' })).toBe(true);
    expect(refused(outcome([null]))).toBe(true);
    expect(refused(outcome([[]]))).toBe(true);
  });

  it('refuses empty labels and choice words, and accepts an empty value', () => {
    expect(refused(outcome([text({ label: '' })]))).toBe(true);
    expect(refused(outcome([radio({ choices: ['', 'B'] })]))).toBe(true);
    expect(ok(outcome([text({ value: '' })]))).toBe(true);
  });

  it('refuses every character the mark cleaning replaces, and tab, LF and CR, twice in a row', () => {
    const marked = ['\u0000', '\u0008', '\u000B', '\u000C', '\u000E', '\u001F', '\u007F', '\u0085', '\u009F', ' ', ' ', '‪', '‮', '⁦', '⁩', '￾', '￿', '\uD800', '\uDC00', 'a\uD800b', '\t', '\n', '\r'];
    for (const character of marked) {
      for (const field of [text({ label: `A${character}B` }), text({ value: `a${character}` }), radio({ choices: ['Small', `L${character}`] })]) {
        const value = outcome([field]);
        expect(refused(value), JSON.stringify(field)).toBe(true);
        expect(refused(value), `again ${JSON.stringify(field)}`).toBe(true);
      }
    }
  });

  it('accepts the direction marks LRM, RLM and ALM, and an emoji (a paired surrogate)', () => {
    for (const character of ['‎', '‏', '؜', '\u{1F600}']) {
      expect(ok(outcome([text({ label: `A${character}`, value: `b${character}` }), radio({ choices: [`c${character}`] })])), character).toBe(true);
    }
  });

  it('accepts the three turned-away reasons beside the browser reason, and refuses others', () => {
    for (const reason of ['browser', 'xfa-only', 'too-many-fields', 'too-large-to-check']) {
      expect(isInspectOutcome({ kind: 'unsupported', reason }), reason).toBe(true);
      expect(isFromWorker({ type: 'inspected', requestId: 1, outcome: { kind: 'unsupported', reason } }), reason).toBe(true);
    }
    for (const reason of ['xfa', 'toString', 7, null]) expect(isInspectOutcome({ kind: 'unsupported', reason }), String(reason)).toBe(false);
  });

  it('takes the answer-refused failure with nothing else', () => {
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'answer-refused' })).toBe(true);
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'answer-refused', page: 2 })).toBe(false);
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'answer-refused', message: 'Ann' })).toBe(false);
  });
});

describe('a form sent in parts (Fill a form, task 6.3)', () => {
  const formKey = '0123456789abcdef';
  it('takes up to 10 fields a part, and an outcome with an empty list and its part count', () => {
    const field = { kind: 'check', label: 'A', page: 1, checked: false };
    expect(isFromWorker({ type: 'form-fields', requestId: 1, fields: Array.from({ length: 10 }, () => field) })).toBe(true);
    expect(isFromWorker({ type: 'form-fields', requestId: 1, fields: Array.from({ length: 11 }, () => field) })).toBe(false);
    expect(isFromWorker({ type: 'form-fields', requestId: 1, fields: [] })).toBe(false);
    expect(isFromWorker({ type: 'form-fields', requestId: 1, fields: [field], extra: 1 })).toBe(false);
    expect(isFromWorker({ type: 'form-fields', requestId: 1, fields: Object.assign(new Array(3), { 0: field, 2: field }) })).toBe(false);
    const empty = { kind: 'ready', pages: 1, fields: [], formKey };
    expect(isFromWorker({ type: 'inspected', requestId: 1, outcome: empty, parts: 200 })).toBe(true);
    expect(isFromWorker({ type: 'inspected', requestId: 1, outcome: empty, parts: 201 })).toBe(false);
    expect(isFromWorker({ type: 'inspected', requestId: 1, outcome: empty, parts: 0 })).toBe(false);
    expect(isFromWorker({ type: 'inspected', requestId: 1, outcome: { ...empty, fields: [field] }, parts: 1 })).toBe(false);
    expect(isFromWorker({ type: 'inspected', requestId: 1, outcome: { kind: 'ready', pages: 1 }, parts: 1 })).toBe(false);
  });
});

describe('the form-word character loop (add-form-fields, stage 2)', () => {
  // The mark cleaning's set plus tab, LF and CR, read by one loop that makes nothing.
  const byCleaning = (text: string) => markUnnamed(text) !== text || /[\t\n\r]/.test(text);

  it('agrees with the mark cleaning on every UTF-16 unit, alone and between letters, and on surrogate pairs and runs', () => {
    for (let unit = 0; unit <= 0xffff; unit += 1) {
      const character = String.fromCharCode(unit);
      for (const text of [character, `a${character}`, `${character}b`, `a${character}b`]) {
        expect(hasRefusedCharacter(text), unit.toString(16)).toBe(byCleaning(text));
      }
    }
    const pieces = ['a', '\uD83D', '\uDE00', '\uD800', '\uDBFF', '\uDC00', '\uDFFF', '\u200E', '\u202A', '\t', '\uFFFD', '\u4E2D'];
    // Every string of up to four pieces: 12^4 = 20,736, with the pair orders and runs that a lookbehind decides.
    const strings = [''];
    for (let length = 0; length < 4; length += 1) for (const start of strings.splice(0)) for (const piece of pieces) strings.push(start + piece, start);
    const seen = new Set(strings);
    for (const text of seen) expect(hasRefusedCharacter(text), JSON.stringify(text)).toBe(byCleaning(text));
  });

  it('gives the same answer twice in a row, and accepts paired surrogates, LRM, RLM and ALM', () => {
    for (const text of ['\u{1F600}', 'a\u200Eb', '\u200F', '\u061C', '\u{20000}x']) {
      expect(hasRefusedCharacter(text), text).toBe(false);
      expect(hasRefusedCharacter(text), text).toBe(false);
    }
    for (const text of ['\uD800', 'a\u2028', '\u0085', '\uFFFF', '\r']) {
      expect(hasRefusedCharacter(text), JSON.stringify(text)).toBe(true);
      expect(hasRefusedCharacter(text), JSON.stringify(text)).toBe(true);
    }
  });

  it('counts code points in the same pass', () => {
    expect(isCleanWithin('\u{1F600}'.repeat(1000), 1000)).toBe(true);
    expect(isCleanWithin('\u{1F600}'.repeat(1001), 1000)).toBe(false);
    expect(isCleanWithin('a'.repeat(1001), 1000)).toBe(false);
    expect(isCleanWithin('a'.repeat(999) + '\u{1F600}', 1000)).toBe(true);
    expect(isCleanWithin('', 1)).toBe(true);
  });

  it('reads a form of emoji at the limits in about the time a form of BMP letters of the same count takes', () => {
    const form = (character: string) => {
      const fields: unknown[] = [];
      for (let index = 0; index < 1960; index += 1) {
        fields.push({ kind: 'text', label: character.repeat(200), page: 1, value: character.repeat(1000), maxLength: 1000, characters: 'standard-font', alsoOn: Array.from({ length: 20 }, (_, page) => page + 2), alsoOnMore: true });
      }
      for (let index = 0; index < 40; index += 1) fields.push({ kind: 'radio', label: character.repeat(200), page: 1, choices: Array.from({ length: 500 }, () => character.repeat(200)), chosen: null });
      return { kind: 'ready', pages: 100, fields, formKey: '0123456789abcdef' };
    };
    const best = (value: unknown) => {
      let fastest = Infinity;
      for (let run = 0; run < 5; run += 1) {
        const start = performance.now();
        expect(isInspectOutcome(value)).toBe(true);
        fastest = Math.min(fastest, performance.now() - start);
      }
      return fastest;
    };
    const emoji = best(form('\u{1F600}'));
    const letters = best(form('\u4E2D'));
    // Twice the UTF-16 units; before the loop (two regular expressions and a copy per string) it took about ten times.
    expect(emoji).toBeLessThan(4 * letters + 20);
  }, 30_000);
});

describe('the placement-refused failure (add-page-placement)', () => {
  it('is a failure kind the page accepts, with no page, file or limit', () => {
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'placement-refused' })).toBe(true);
    expect(isFromWorker({ type: 'failed', requestId: 1, kind: 'placement-refused', page: 3 })).toBe(false);
  });

  it('is the kind an error named PlacementRefused maps to', async () => {
    const { failureKind } = await import('../../src/workers/worker-core');
    const { PlacementRefused } = await import('../../src/engines/places');
    expect(failureKind(new PlacementRefused())).toBe('placement-refused');
    expect(failureKind(Object.assign(new Error('x'), { name: 'PlacementRefused' }))).toBe('placement-refused');
  });
});

describe('pictures for placed items (add-placement-pictures)', () => {
  const file = new Blob(['%PDF-']);
  const picture = new Blob(['PIC']);
  const run = (itemPictures: unknown) => ({ type: 'run', requestId: 2, toolId: 'harness-placement-pictures', files: [file], passwords: [undefined], options: {}, itemPictures });

  it("accepts a read with the item's kind as a plain word, and a run with item pictures in item order, a Blob repeated", () => {
    expect(isToWorker({ type: 'inspect-picture', requestId: 1, toolId: 'test-picture', key: 'places', file: picture, kind: 'photo' })).toBe(true);
    expect(isToWorker(run({ key: 'pictures', files: [null, picture, picture] }))).toBe(true);
    expect(isToWorker(run({ key: 'pictures', files: [picture] }))).toBe(true);
    expect(isToWorker(run({ key: 'pictures', files: Array.from({ length: 1000 }, () => null) }))).toBe(true);
    expect(isToWorker(run(undefined))).toBe(true);
  });

  it('ignores a read whose kind is not a plain word', () => {
    for (const kind of ['', 'the photo', '__proto__', 7, null, 'a'.repeat(65)]) {
      expect(isToWorker({ type: 'inspect-picture', requestId: 1, toolId: 'test-picture', key: 'places', file: picture, kind }), String(kind)).toBe(false);
    }
  });

  it('ignores item pictures of the wrong shape: not a plain object, extra or missing keys, a bad key, files not a plain array, empty or past 1,000, a hole, an extra key or a non-Blob entry', () => {
    // eslint-disable-next-line no-sparse-arrays -- a hole on purpose
    const holed = [picture, , picture];
    const subclass = new (class extends Array<unknown> {})();
    subclass.push(picture);
    const crafted: unknown[] = [
      null,
      'pictures',
      [picture],
      Object.create(null, { key: { value: 'pictures', enumerable: true }, files: { value: [picture], enumerable: true } }),
      { key: 'pictures' },
      { files: [picture] },
      { key: 'pictures', files: [picture], extra: 1 },
      { key: '__proto__', files: [picture] },
      { key: 'the pictures', files: [picture] },
      { key: 'pictures', files: { 0: picture, length: 1 } },
      { key: 'pictures', files: subclass },
      { key: 'pictures', files: [] },
      { key: 'pictures', files: Array.from({ length: 1001 }, () => null) },
      { key: 'pictures', files: holed },
      { key: 'pictures', files: Object.assign([picture], { extra: picture }) },
      { key: 'pictures', files: [picture, 'bytes'] },
      { key: 'pictures', files: [new Uint8Array(3)] },
      { key: 'pictures', files: [undefined] },
    ];
    for (const value of crafted) expect(isToWorker(run(value)), JSON.stringify(value)).toBe(false);
  });

  it("accepts an item picture's outcome with its shown size and work, or over the budget, and refuses unsafe or mismatched numbers", () => {
    const ok = (outcome: unknown) => isFromWorker({ type: 'picture-inspected', requestId: 1, outcome });
    expect(ok({ kind: 'ready', pixels: 3_000_000, width: 2000, height: 1500, work: 0 })).toBe(true);
    expect(ok({ kind: 'ready', pixels: 16_000, width: 160, height: 100, work: 65_000 })).toBe(true);
    expect(ok({ kind: 'ready', pixels: 6, work: 10 })).toBe(true);
    expect(ok({ kind: 'ready', pixels: 6, work: 512 * 1024 * 1024 })).toBe(true);
    expect(ok({ kind: 'over-budget', work: 512 * 1024 * 1024 + 1 })).toBe(true);
    for (const outcome of [
      { kind: 'ready', pixels: 6, width: 2 },
      { kind: 'ready', pixels: 6, height: 3 },
      { kind: 'ready', pixels: 6, width: 2, height: 4 },
      { kind: 'ready', pixels: 6, width: 0, height: 6 },
      { kind: 'ready', pixels: 6, width: 2.5, height: 2.4 },
      { kind: 'ready', pixels: 2 ** 53, width: 2 ** 27, height: 2 ** 26 },
      { kind: 'ready', pixels: 6, width: 2, height: 3, work: -1 },
      { kind: 'ready', pixels: 6, width: 2, height: 3, work: 2 ** 53 },
      { kind: 'ready', pixels: 6, width: 2, height: 3, work: Number.NaN },
      { kind: 'ready', pixels: 6, width: 2, height: 3, name: 'photo.jpg' },
      // A ready picture's work is within the per-picture budget, or it would have been over it.
      { kind: 'ready', pixels: 6, width: 2, height: 3, work: 512 * 1024 * 1024 + 1 },
      { kind: 'over-budget', work: 1024 },
      { kind: 'over-budget', work: 512 * 1024 * 1024 },
      { kind: 'over-budget' },
      { kind: 'over-budget', work: 2 ** 60 },
      { kind: 'over-budget', work: 600_000_000, name: 'bomb.png' },
    ]) {
      expect(ok(outcome), JSON.stringify(outcome)).toBe(false);
    }
  });
});
