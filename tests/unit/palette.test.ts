// The colour tokens in src/styles/site.css, read from the file, checked for contrast in light and dark mode
// (restyle-tool-workspace, design decision 1), so the palette cannot drift below the ratios it promises.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../../src/styles/site.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The custom properties set in the first rule for `:root` after `start` in the stylesheet. */
function tokens(start: number): Record<string, string> {
  const open = css.indexOf(':root {', start);
  const block = css.slice(css.indexOf('{', open) + 1, css.indexOf('}', open));
  const found: Record<string, string> = {};
  for (const match of block.matchAll(/(--[a-z-]+)\s*:\s*([^;]+);/g)) found[match[1]] = match[2].trim();
  return found;
}

const light = tokens(0);
const darkStart = css.indexOf('@media (prefers-color-scheme: dark)');
const dark = { ...light, ...tokens(darkStart) };

function luminance(hex: string): number {
  const value = hex.replace('#', '');
  const full = value.length === 3 ? [...value].map((c) => c + c).join('') : value;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const channel = parseInt(full.slice(i, i + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe.each([
  ['light', light],
  ['dark', dark],
])('the %s palette', (_name, palette) => {
  it('is written as hex colours', () => {
    for (const key of ['--bg', '--surface', '--text', '--muted', '--link', '--line', '--control', '--button-bg', '--button-text']) {
      expect(palette[key], key).toMatch(/^#[0-9a-f]{3}([0-9a-f]{3})?$/i);
    }
  });

  for (const ground of ['--bg', '--surface']) {
    it(`gives text, secondary text and links at least 4.5 to 1 on ${ground}`, () => {
      for (const key of ['--text', '--muted', '--link']) {
        expect(ratio(palette[key], palette[ground]), `${key} on ${ground}`).toBeGreaterThanOrEqual(4.5);
      }
    });

    it(`gives control edges at least 3 to 1 on ${ground}`, () => {
      expect(ratio(palette['--control'], palette[ground])).toBeGreaterThanOrEqual(3);
    });

    it(`sets the main button clearly apart from ${ground}`, () => {
      expect(ratio(palette['--button-bg'], palette[ground])).toBeGreaterThanOrEqual(3);
    });
  }

  it('gives a group\'s box under the mouse at least 4.5 to 1 for its words and 3 to 1 for its edge', () => {
    for (const key of ['--text', '--muted', '--link']) expect(ratio(palette[key], palette['--tint']), key).toBeGreaterThanOrEqual(4.5);
    expect(ratio(palette['--link'], palette['--bg'])).toBeGreaterThanOrEqual(3);
  });

  it('gives the main button text at least 4.5 to 1', () => {
    expect(ratio(palette['--button-text'], palette['--button-bg'])).toBeGreaterThanOrEqual(4.5);
  });
});

describe('the light palette', () => {
  it('is the owner’s chosen look of 4 Dec 2026 in the green of 31 Dec 2026, with the agent’s control edge', () => {
    expect(light).toMatchObject({
      '--bg': '#f4f6f5',
      '--surface': '#ffffff',
      '--text': '#16181d',
      '--muted': '#5b6170',
      '--link': '#0b6b50',
      '--button-bg': '#0b6b50',
      '--line': '#dde0e5',
      '--control': '#6b7280',
    });
  });

  it('keeps thumbnail paper white in dark mode too', () => {
    expect(light['--paper']).toBe('#fff');
    expect(dark['--paper']).toBe('#fff');
  });
});

describe('the placement box colours (add-page-placement)', () => {
  const darkBlock = tokens(darkStart);
  it('are set once and never redefined for dark mode, since the page under a box stays paper', () => {
    expect(light['--place-dark']).toMatch(/^#[0-9a-f]{6}$/i);
    expect(light['--place-light']).toMatch(/^#[0-9a-f]{3}([0-9a-f]{3})?$/i);
    expect(darkBlock['--place-dark']).toBeUndefined();
    expect(darkBlock['--place-light']).toBeUndefined();
    expect(css.match(/--place-dark\s*:/g)).toHaveLength(1);
    expect(css.match(/--place-light\s*:/g)).toHaveLength(1);
  });

  for (const page of ['#ffffff', '#000000']) {
    it(`show at least one of their two lines at 3 to 1 on a ${page === '#ffffff' ? 'white' : 'black'} page, in both modes`, () => {
      for (const palette of [light, dark]) {
        const best = Math.max(ratio(palette['--place-dark'], page), ratio(palette['--place-light'], page));
        expect(best).toBeGreaterThanOrEqual(3);
      }
    });
  }

  it('are set apart from each other, so the two lines read as two', () => {
    expect(ratio(light['--place-dark'], light['--place-light'])).toBeGreaterThanOrEqual(3);
  });
});

describe("a placed item's short name (add-placement-contents)", () => {
  const placer = readFileSync(new URL('../../src/components/PagePlacer/PagePlacer.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rule = (selector: string) => {
    const at = placer.indexOf(`${selector} {`);
    return at < 0 ? '' : placer.slice(placer.indexOf('{', at) + 1, placer.indexOf('}', at));
  };
  it('is drawn in the boxes\' two fixed colours, dark on light, at least 4.5 to 1 in both modes', () => {
    const name = rule('.pp-name');
    expect(name).toMatch(/(^|;|\s)color:\s*var\(--place-dark\)/);
    expect(name).toMatch(/background:\s*var\(--place-light\)/);
    for (const palette of [light, dark]) expect(ratio(palette['--place-dark'], palette['--place-light'])).toBeGreaterThanOrEqual(4.5);
  });
  it('is 12 px, clipped to its box, with no transition, and the measuring copy is never seen', () => {
    const name = rule('.pp-name');
    expect(name).toMatch(/font-size:\s*12px/);
    expect(name).toMatch(/overflow:\s*hidden/);
    expect(name).toMatch(/white-space:\s*nowrap/);
    expect(name).toMatch(/pointer-events:\s*none/);
    expect(placer).not.toMatch(/transition|animation/);
    expect(rule('.pp-measure')).toMatch(/visibility:\s*hidden/);
  });
});
