// The upload for Cloudflare Pages (add-cloudflare-pages-target): how we read Pages' rules, what the folder may hold, the
// zip, what the build command refuses, and the check of a published address, run against a local server and broken
// copies of its answers.

import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { allToolsZipName, refusal, wantsAllTools, zipMatches, zipName, zipOf } from '../../scripts/build-cloudflare.mjs';
import { folderProblems, maxFileBytes, maxFiles } from '../../scripts/check-cloudflare.mjs';
import { checkLive } from '../../scripts/check-live.mjs';
import { addressOf, answerFor, headersFor, parseHeaders } from '../../scripts/pages-rules.mjs';
import { pagesAnswerer, startPages, type Answer } from '../../scripts/serve-pages.mjs';

const source = readFileSync('deploy/cloudflare/_headers', 'utf8');
const trial = 'https://some-name.pages.dev';
const own = 'https://example.org';
const root = mkdtempSync(join(tmpdir(), 'pdfkaro-cloudflare-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const page = (origin: string, path: string, words: string) => `<!doctype html><link rel="canonical" href="${origin}${path}"><h1>${words}</h1>${'<p>Words.</p>'.repeat(150)}`;

let made = 0;
/** A small folder shaped like the build. */
function folderFor(origin = trial): string {
  const folder = join(root, `site-${++made}`);
  mkdirSync(join(folder, '_astro'), { recursive: true });
  const files: Record<string, string> = {
    'index.html': page(origin, '/', 'Home'),
    '404.html': '<h1>Page not found</h1>',
    'merge-pdf.html': page(origin, '/merge-pdf', 'Merge'),
    _headers: source,
    'robots.txt': 'User-agent: *',
    'favicon.ico': 'icon',
    '_astro/tool.worker-abcd1234.js': `export const words = "${'x'.repeat(2000)}";`,
    '_astro/site.abcd_-34.css': `body{color:#000}${' '.repeat(1100)}`,
    '_astro/qpdf-abcd1234.wasm': 'wasm',
  };
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
  return folder;
}
const problemsOf = (folder: string) => folderProblems(folder, { source, machinePaths: ['/home/someone/work', '/home/someone'] });

describe('how Pages answers', () => {
  const files = ['index.html', '404.html', 'merge-pdf.html', 'docs/index.html', '_headers', '_astro/a-abcd1234.js'];

  it('serves a page at its clean address and sends the others there', () => {
    expect(answerFor(files, '/')).toEqual({ status: 200, file: 'index.html' });
    expect(answerFor(files, '/merge-pdf')).toEqual({ status: 200, file: 'merge-pdf.html' });
    expect(answerFor(files, '/merge-pdf.html')).toEqual({ status: 308, location: '/merge-pdf' });
    expect(answerFor(files, '/merge-pdf/')).toEqual({ status: 308, location: '/merge-pdf' });
    expect(answerFor(files, '/index.html')).toEqual({ status: 308, location: '/' });
    expect(answerFor(files, '/docs/')).toEqual({ status: 200, file: 'docs/index.html' });
    expect(answerFor(files, '/_astro/a-abcd1234.js')).toEqual({ status: 200, file: '_astro/a-abcd1234.js' });
    expect(files.map(addressOf)).toEqual(['/', '/404', '/merge-pdf', '/docs/', '/_headers', '/_astro/a-abcd1234.js']);
  });

  it('gives the 404 page for anything else, the rules file and paths out of the folder included', () => {
    for (const path of ['/nothing', '/_headers', '/../package.json', '/..\\x', '/\0', '/merge-pdf.html/', '//']) expect(answerFor(files, path), path).toEqual({ status: 404, file: '404.html' });
  });

  it('matches header rules by path and by host, and joins two values of one header', () => {
    const rules = parseHeaders(source);
    expect(headersFor(rules, own, '/')).toEqual({ 'content-security-policy': "frame-ancestors 'none'", 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff' });
    expect(headersFor(rules, own, '/_astro/x.js')['cache-control']).toBe('public, max-age=86400');
    for (const origin of [trial, 'https://a1b2.some-name.pages.dev']) expect(headersFor(rules, origin, '/merge-pdf')['x-robots-tag'], origin).toBe('noindex');
    for (const origin of [own, 'https://pages.dev', 'https://a.pages.dev.example.org', 'https://a.b.c.pages.dev']) expect(headersFor(rules, origin, '/')['x-robots-tag'], origin).toBeUndefined();
    expect(headersFor(parseHeaders('/*\n  A: 1\n/x\n  A: 2'), own, '/x')).toEqual({ a: '1, 2' });
  });

  it('stops on a rules file it cannot read', () => {
    for (const text of ['  A: 1', '/x\n  nonsense', '/x\n', 'x\n  A: 1', '/*/*\n  A: 1', `/x\n  A: ${'1'.repeat(2000)}`]) expect(() => parseHeaders(text), text.slice(0, 20)).toThrow('_headers');
    expect(() => parseHeaders(Array.from({ length: 101 }, (_, i) => `/${i}\n  A: 1`).join('\n'))).toThrow('100 rules');
  });

  it('says nothing about HTTPS-only or changing content', () => {
    expect(source).not.toMatch(/^\s+Strict-Transport-Security/im);
    expect(source).not.toMatch(/no-transform/);
  });

  it('answers a missing file under /_astro/ with the same cache rule, the worse of the two readings', () => {
    const answer = pagesAnswerer(folderFor(), trial)('GET', '/_astro/gone-abcd1234.js');
    expect([answer.status, answer.headers['cache-control']]).toEqual([404, 'public, max-age=86400']);
  });
});

describe('what the upload may hold', () => {
  it('passes a folder shaped like the build', () => {
    expect(problemsOf(folderFor())).toEqual([]);
  });

  const cases: [string, (folder: string) => void, string][] = [
    ['a file over the limit', (f) => { writeFileSync(join(f, '_astro/big-abcd1234.wasm'), ''); truncateSync(join(f, '_astro/big-abcd1234.wasm'), maxFileBytes + 1); }, 'a file may be'],
    ['too many files', (f) => { for (let i = 0; i < maxFiles; i++) writeFileSync(join(f, `p${i}.txt`), ''); }, 'dashboard upload takes 1000'],
    ['no 404 page', (f) => rmSync(join(f, '404.html')), '404.html is missing'],
    ['no headers', (f) => rmSync(join(f, '_headers')), '_headers is missing'],
    ['changed headers', (f) => writeFileSync(join(f, '_headers'), '/*\n  A: 1\n'), 'is not deploy/cloudflare/_headers'],
    ['a worker', (f) => writeFileSync(join(f, '_worker.js'), ''), '_worker.js would make Cloudflare run code'],
    ['functions', (f) => mkdirSync(join(f, 'functions')), 'functions would make Cloudflare run code'],
    ['redirects', (f) => writeFileSync(join(f, '_redirects'), ''), '_redirects would'],
    ['routes', (f) => writeFileSync(join(f, '_routes.json'), '{}'), '_routes.json would'],
    ['a hidden file', (f) => writeFileSync(join(f, '.env'), 'X=1'), '.env is a hidden file'],
    ['a link', (f) => symlinkSync('/etc/hostname', join(f, 'host.txt')), 'host.txt is a link'],
    ['a source map', (f) => writeFileSync(join(f, '_astro/a-abcd1234.map'), '{}'), 'is not a kind of file'],
    ['a named source map', (f) => writeFileSync(join(f, '_astro/a-abcd1234.js'), '//# sourceMappingURL=a.js.map'), 'names a source map'],
    ['another kind of file', (f) => writeFileSync(join(f, 'notes.md'), ''), 'notes.md is not a kind of file'],
    ['a program with no hash', (f) => writeFileSync(join(f, '_astro/tool.js'), ''), 'has no hash in its name'],
    ['a path of the machine', (f) => writeFileSync(join(f, '_astro/b-abcd1234.js'), '"/home/someone/work/src/a.ts"'), 'holds a path of the machine'],
    ['a page naming GitHub', (f) => writeFileSync(join(f, 'privacy.html'), 'served by GitHub Pages'), 'privacy.html names GitHub'],
    ['a localhost address', (f) => writeFileSync(join(f, 'sitemap.xml'), 'http://localhost:4321/'), 'sitemap.xml holds a localhost address'],
  ];
  it.each(cases)('refuses %s', (_, breakIt, words) => {
    const folder = folderFor();
    breakIt(folder);
    expect(problemsOf(folder).join('\n')).toContain(words);
  });
});

describe('the zip', () => {
  const files = new Map([['index.html', new TextEncoder().encode('home')], ['_astro/a-abcd1234.js', new TextEncoder().encode('code'.repeat(500))]]);

  it('is the same for the same files in any order, and holds them exactly', () => {
    const zip = zipOf(files);
    expect(Buffer.compare(zip, zipOf(new Map([...files].reverse())))).toBe(0);
    expect(zipMatches(zip, files)).toBe(true);
  });

  it('does not match a folder with one file more, less or changed', () => {
    const zip = zipOf(files);
    expect(zipMatches(zip, new Map([...files, ['x.txt', new Uint8Array(1)]]))).toBe(false);
    expect(zipMatches(zip, new Map([...files].slice(1)))).toBe(false);
    expect(zipMatches(zip, new Map([...files, ['index.html', new TextEncoder().encode('hime')]]))).toBe(false);
  });
});

describe('what the build command refuses', () => {
  it('takes a real https address and nothing else', () => {
    expect(refusal({ SITE_ORIGIN: trial })).toBeNull();
    expect(refusal({})).toContain('Set SITE_ORIGIN');
    for (const origin of ['http://localhost:4321', 'https://example.org/', 'example.org', 'https://Example.org']) expect(refusal({ SITE_ORIGIN: origin }), origin).toContain('https://');
  });

  it('refuses the stranger\'s address the project name was close to', () => {
    expect(refusal({ SITE_ORIGIN: 'https://pdfkaro.pages.dev' })).toContain('belongs to another site');
  });

  it('refuses the settings of the preview and the test builds', () => {
    for (const name of ['SITE_BASE', 'PDFKARO_ALL_TOOLS', 'PDFKARO_HARNESS', 'PDFKARO_OFFLINE']) expect(refusal({ SITE_ORIGIN: trial, [name]: '1' }), name).toContain(name);
  });

  it('takes every tool only when asked in the exact word, under another zip name', () => {
    expect(wantsAllTools([])).toBe(false);
    expect(wantsAllTools(['--all-tools'])).toBe(true);
    for (const args of [['--all'], ['all-tools'], [''], ['--all-tools', '--all-tools']]) expect(() => wantsAllTools(args)).toThrow('--all-tools');
    expect(allToolsZipName).not.toBe(zipName);
    expect(allToolsZipName.startsWith(`${zipName}.`)).toBe(false);
  });
});

describe('the check of a published address', () => {
  type Change = (answer: Answer, path: string) => Answer;
  let trialFolder = '';
  let ownFolder = '';
  beforeAll(() => {
    trialFolder = folderFor(trial);
    ownFolder = folderFor(own);
  });

  /** The check of a folder served locally as if at `origin`, its answers changed on the way. */
  async function check(origin: string, change: Change = (answer) => answer, { served = '', expected = origin } = {}) {
    const folder = origin === own ? ownFolder : trialFolder;
    const running = await startPages(served || folder, { origin, change });
    try {
      return await checkLive(running.origin, { folder, expected, at: origin });
    } finally {
      await running.close();
    }
  }
  const adding = (headers: Record<string, string>): Change => (answer) => ({ ...answer, headers: { ...answer.headers, ...headers } });
  const without = (name: string): Change => (answer) => ({ ...answer, headers: Object.fromEntries(Object.entries(answer.headers).filter(([key]) => key !== name)) });

  it('passes a true copy, on a pages.dev address and on an own domain', async () => {
    for (const origin of [trial, own]) {
      const { problems, notes, checked } = await check(origin);
      expect(problems, origin).toEqual([]);
      expect(checked).toBe(8);
      expect(notes).toContain('A missing program\'s answer has cache-control "public, max-age=86400".');
    }
  });

  it('fails when the build is for another address', async () => {
    const { problems } = await check(trial, undefined, { expected: 'https://other-name.pages.dev' });
    expect(problems.join('\n')).toContain('was built for https://some-name.pages.dev');
  });

  const cases: [string, Change, string][] = [
    ['a cookie', adding({ 'set-cookie': '__cf_bm=x' }), 'sets a cookie'],
    ['Speed Brain', adding({ 'speculation-rules': '"/x"' }), 'Turn Speed Brain off'],
    ['an added Link header', adding({ link: '</x>; rel=preload' }), 'Early Hints'],
    ['error reports on an own domain', adding({ nel: '{}' }), 'Turn it off for the domain'],
    ['a report address on an own domain', adding({ 'report-to': '{}' }), 'Turn it off for the domain'],
    ['noindex on an own domain', adding({ 'x-robots-tag': 'noindex' }), 'asks search engines to leave it out'],
    ['no framing rule', without('x-frame-options'), 'has x-frame-options "none"'],
    ['no policy header', without('content-security-policy'), 'has content-security-policy "none"'],
    ['another cache rule', (answer, path) => (path.startsWith('/_astro/') ? adding({ 'cache-control': 'public, max-age=14400' })(answer, path) : answer), 'max-age=14400'],
    ['uncompressed programs', (answer, path) => (path.endsWith('.js') && answer.status === 200 ? { ...without('content-encoding')(answer, path), body: readFileSync(join(ownFolder, path)) } : answer), 'is sent uncompressed'],
    ['a wrong type', (answer, path) => (path.endsWith('.css') ? adding({ 'content-type': 'text/plain' })(answer, path) : answer), 'is sent as "text/plain"'],
    ['the home page for a wrong address', (answer) => (answer.status === 404 ? { ...answer, status: 200, body: readFileSync(join(ownFolder, 'index.html')) } : answer), 'answers 200, not 404'],
    ['no redirect from .html', (answer) => (answer.status === 308 ? { ...answer, status: 200 } : answer), 'does not redirect'],
    ['a page it cannot read', (answer, path) => (path === '/merge-pdf' ? { ...answer, status: 403 } : answer), '/merge-pdf answers 403'],
  ];
  it.each(cases)('fails on %s', async (_, change, words) => {
    expect((await check(own, change)).problems.join('\n')).toContain(words);
  });

  it('fails when a page or a program holds anything the built one does not', async () => {
    const served = join(root, 'changed');
    cpSync(ownFolder, served, { recursive: true });
    writeFileSync(join(served, 'merge-pdf.html'), `${readFileSync(join(ownFolder, 'merge-pdf.html'), 'utf8')}<script src="/cdn-cgi/x.js"></script>`);
    writeFileSync(join(served, '_astro/tool.worker-abcd1234.js'), 'changed'.repeat(300));
    const { problems } = await check(own, undefined, { served });
    expect(problems.filter((each) => each.includes('is not the file that was built'))).toHaveLength(2);
  });

  it('names error reports on a pages.dev address without failing', async () => {
    const { problems, notes } = await check(trial, adding({ nel: '{}' }));
    expect(problems).toEqual([]);
    expect(notes.join('\n')).toContain('before launch');
  });

  it('names a blank icon with no type without failing, as Pages sends it, and fails on a wrong one', async () => {
    const typed = (type: string): Change => (answer, path) => (path === '/favicon.ico' ? adding({ 'content-type': type })(answer, path) : answer);
    const bare = await check(own, typed(''));
    expect(bare.problems).toEqual([]);
    expect(bare.notes).toContain('/favicon.ico is sent with no content type.');
    expect((await check(own, typed('text/html'))).problems.join('\n')).toContain('/favicon.ico is sent as "text/html"');
  });

  it('fails when the pages.dev address may be indexed', async () => {
    expect((await check(trial, without('x-robots-tag'))).problems.join('\n')).toContain('has x-robots-tag "none", not "noindex"');
  });
});
