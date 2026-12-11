// The build flags reach page and worker code only as the booleans astro.config.mjs checked (hold-phase-2-tools, stage 2
// security): named outside import.meta.env, so Astro's env plugin cannot put a .env file's text in their place.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildFlags } from '../../astro.config.mjs';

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
      expect(Object.keys(flags).sort()).toEqual(['__PDFKARO_ALL_TOOLS__', '__PDFKARO_HARNESS__']);
      expect(JSON.parse(flags.__PDFKARO_HARNESS__)).toBe(harness);
      expect(JSON.parse(flags.__PDFKARO_ALL_TOOLS__)).toBe(allTools);
    }
  });

  it('refuse anything but a boolean, such as the text a .env file gives', () => {
    expect(() => buildFlags('1' as never, false)).toThrow('booleans');
    expect(() => buildFlags(false, '0' as never)).toThrow('booleans');
  });

  it('are never read through import.meta.env by the site code', () => {
    const files = walk('src').filter((file) => /\.(ts|tsx|astro|mjs)$/.test(file));
    const readers = files.filter((file) => /import\.meta\.env\.PDFKARO_/.test(readFileSync(file, 'utf8')));
    expect(readers).toEqual([]);
  });
});
