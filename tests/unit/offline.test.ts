// Offline support's build step (add-offline-support): the switch, the names the worker lists, and what each page needs.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addOffline, offlineMode, pageNeeds, servedNames, withOfflineScript } from '../../scripts/offline.mjs';

describe('the switch', () => {
  it('is off when unset, and refuses any other word', () => {
    expect(offlineMode(undefined)).toBe('off');
    expect(offlineMode('on')).toBe('on');
    expect(offlineMode('remove')).toBe('remove');
    for (const wrong of ['', '1', 'true', 'ON', 'off']) expect(() => offlineMode(wrong)).toThrow(/PDFKARO_OFFLINE/);
  });
});

describe('what the worker lists', () => {
  it('names pages as they are asked for, and leaves out the 404 page, the sitemap and itself', () => {
    expect(servedNames(['index.html', 'merge-pdf.html', '404.html', 'sitemap.xml', 'robots.txt', 'sw.js', 'offline.js', 'favicon.ico', '_astro/a.js'])).toEqual(['', '_astro/a.js', 'favicon.ico', 'merge-pdf', 'offline.js']);
  });

  it("follows a page's scripts to every file they import at the top, once, and not what they load later", () => {
    const built: Record<string, string> = {
      'merge-pdf.html': '<link href="/_astro/s.css"><astro-island component-url="/_astro/a.js">',
      '404.html': '<link href="/_astro/s.css">',
      '_astro/s.css': '',
      '_astro/a.js': 'import{x}from"./b.js";import"./c.js";const l=()=>import("./late.js")',
      '_astro/b.js': 'import{y}from"./a.js";export{z}from"./d.js"',
      '_astro/c.js': 'import"./gone.js"',
      '_astro/d.js': '',
      '_astro/late.js': '',
    };
    expect(pageNeeds(Object.keys(built), (name) => built[name]!)).toEqual({ 'merge-pdf': ['_astro/a.js', '_astro/b.js', '_astro/c.js', '_astro/d.js', '_astro/s.css', 'offline.js'] });
  });
});

describe('a finished build', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'pdfkaro-offline-unit-'));
    mkdirSync(join(dir, '_astro'));
    writeFileSync(join(dir, 'index.html'), '<html><head></head></html>');
    writeFileSync(join(dir, '_astro/a.js'), '1');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const text = (name: string) => readFileSync(join(dir, name), 'utf8');

  it('is untouched when the switch is off', () => {
    addOffline(dir, '/', 'off');
    expect(text('index.html')).toBe('<html><head></head></html>');
    expect(() => text('sw.js')).toThrow();
  });

  it('gets the script on every page under its base, and a version that follows its files', () => {
    addOffline(dir, '/pdfkaro/', 'on');
    expect(text('index.html')).toContain('<script defer src="/pdfkaro/offline.js"></script></head>');
    const version = () => /version = '([0-9a-f]{16})'/.exec(text('sw.js'))![1];
    expect(text('sw.js')).not.toMatch(/__[A-Z]+__/);
    const first = version();
    writeFileSync(join(dir, 'index.html'), '<html><head><title>New</title></head></html>');
    addOffline(dir, '/pdfkaro/', 'on');
    expect(version()).not.toBe(first);
    expect(() => withOfflineScript(text('index.html'), '/')).toThrow();
  });

  it('takes the worker back off devices when asked, with no script on the pages', () => {
    addOffline(dir, '/', 'remove');
    expect(text('sw.js')).toContain('registration.unregister()');
    expect(text('index.html')).not.toContain('offline.js');
  });
});
