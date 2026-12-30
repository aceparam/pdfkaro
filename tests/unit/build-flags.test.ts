// The build flags reach page and worker code only as the booleans astro.config.mjs checked (hold-phase-2-tools, stage 2
// security): named outside import.meta.env, so Astro's env plugin cannot put a .env file's text in their place.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildFlags, checkedHost } from '../../astro.config.mjs';

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

describe('the build flags', () => {
  it('are defined as JSON booleans, under names outside import.meta.env', () => {
    for (const [harness, allTools] of [[false, false], [true, false], [false, true]] as const) {
      const flags = buildFlags(harness, allTools);
      expect(Object.keys(flags).sort()).toEqual(['__PDFKARO_ALL_TOOLS__', '__PDFKARO_HARNESS__', '__PDFKARO_HOST__']);
      expect(JSON.parse(flags.__PDFKARO_HARNESS__)).toBe(harness);
      expect(JSON.parse(flags.__PDFKARO_ALL_TOOLS__)).toBe(allTools);
      expect(JSON.parse(flags.__PDFKARO_HOST__)).toBe('github');
    }
  });

  it('refuse anything but a boolean, such as the text a .env file gives', () => {
    expect(() => buildFlags('1' as never, false)).toThrow('booleans');
    expect(() => buildFlags(false, '0' as never)).toThrow('booleans');
  });

  it('take the host from PDFKARO_HOST: GitHub Pages when unset, Cloudflare for the published build at the root, nothing else', () => {
    const plain = { harness: false, base: '/' };
    expect(checkedHost(undefined, plain)).toBe('github');
    expect(checkedHost(undefined, { harness: false, base: '/pdfkaro/all' })).toBe('github');
    expect(checkedHost('cloudflare', plain)).toBe('cloudflare');
    for (const value of ['', 'github', 'Cloudflare', '1', 'constructor']) expect(() => checkedHost(value, plain), value).toThrow('PDFKARO_HOST');
    // The upload may hold every tool (build:cloudflare -- --all-tools).
    expect(JSON.parse(buildFlags(false, true, 'cloudflare').__PDFKARO_ALL_TOOLS__)).toBe(true);
    for (const other of [{ harness: true }, { base: '/pdfkaro' }]) expect(() => checkedHost('cloudflare', { ...plain, ...other })).toThrow('at the root');
    expect(JSON.parse(buildFlags(false, false, 'cloudflare').__PDFKARO_HOST__)).toBe('cloudflare');
    expect(() => buildFlags(false, false, 'constructor')).toThrow('host');
  });

  it('are never read through import.meta.env by the site code', () => {
    const files = walk('src').filter((file) => /\.(ts|tsx|astro|mjs)$/.test(file));
    const readers = files.filter((file) => /import\.meta\.env\.PDFKARO_/.test(readFileSync(file, 'utf8')));
    expect(readers).toEqual([]);
  });
});
