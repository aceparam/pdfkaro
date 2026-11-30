import { describe, expect, it } from 'vitest';
import { acceptAttribute, hasFirstBytesCheck, isHeic, looksAccepted } from '../../src/widget/accept';

const text = (value: string) => new TextEncoder().encode(value);

describe('looksAccepted', () => {
  it('takes a PDF by its first bytes', () => {
    expect(looksAccepted(text('%PDF-1.7\n...'), ['application/pdf'])).toBe(true);
  });

  it('takes a PDF with junk before the header, as readers do', () => {
    expect(looksAccepted(text(`${'x'.repeat(500)}%PDF-1.4`), ['application/pdf'])).toBe(true);
  });

  it('turns away a PDF header that comes too late, and a text file named .pdf', () => {
    expect(looksAccepted(text(`${'x'.repeat(1100)}%PDF-1.4`), ['application/pdf'])).toBe(false);
    expect(looksAccepted(text('This is a text file that someone renamed.'), ['application/pdf'])).toBe(false);
    expect(looksAccepted(new Uint8Array(), ['application/pdf'])).toBe(false);
  });

  it('knows JPG and PNG, so an image tool is not turned away by the PDF rule', () => {
    expect(looksAccepted(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), ['image/jpeg'])).toBe(true);
    expect(looksAccepted(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ['image/png'])).toBe(true);
    expect(looksAccepted(text('%PDF-1.7'), ['image/jpeg', 'image/png'])).toBe(false);
  });

  it('leaves a type it has no check for to the engine', () => {
    expect(looksAccepted(text('anything'), ['image/heic'])).toBe(true);
  });
});

describe('which files a tool takes', async () => {
  const { chooseFiles } = await import('../../src/widget/accept');

  it('takes every file when the tool takes several', () => {
    expect(chooseFiles(['a', 'b'], ['f1'], true)).toEqual({ take: ['a', 'b'], leftOut: [], replace: [] });
  });

  it('takes only the first of a two-file drop when the tool takes one, and leaves the other out', () => {
    expect(chooseFiles(['a', 'b'], [], false)).toEqual({ take: ['a'], leftOut: ['b'], replace: [] });
  });

  it('replaces the listed file when one is pasted in its place', () => {
    expect(chooseFiles(['c'], ['f1'], false)).toEqual({ take: ['c'], leftOut: [], replace: ['f1'] });
  });

  it('keeps the listed file when nothing new was accepted', () => {
    expect(chooseFiles([], ['f1'], false)).toEqual({ take: [], leftOut: [], replace: [] });
  });
});

describe('WebP, TIFF and HEIC first bytes (add-heic-webp-tiff-to-pdf)', () => {
  const webp = new Uint8Array([...text('RIFF'), 0x24, 0, 0, 0, ...text('WEBPVP8 ')]);
  const tiffLe = new Uint8Array([0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0]);
  const tiffBe = new Uint8Array([0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8]);
  const heicOf = (major: string, compatible: string[] = []) =>
    new Uint8Array([0, 0, 0, 16 + 4 * compatible.length, ...text('ftyp'), ...text(major), 0, 0, 0, 0, ...compatible.flatMap((brand) => [...text(brand)])]);
  const pageTypes = ['image/webp', 'image/tiff', 'image/jpeg', 'image/png'];

  it('takes a WebP and a TIFF of either byte order by their first bytes', () => {
    expect(looksAccepted(webp, ['image/webp'])).toBe(true);
    expect(looksAccepted(tiffLe, ['image/tiff'])).toBe(true);
    expect(looksAccepted(tiffBe, ['image/tiff'])).toBe(true);
    expect(looksAccepted(tiffLe, ['image/webp'])).toBe(false);
    expect(looksAccepted(new Uint8Array([...text('RIFF'), 0, 0, 0, 0, ...text('WAVE')]), ['image/webp'])).toBe(false);
  });

  it('refuses a text file named .tif and a HEIC on the WebP and TIFF pages', () => {
    expect(looksAccepted(text('This is a text file named scan.tif'), pageTypes)).toBe(false);
    expect(looksAccepted(heicOf('heic'), pageTypes)).toBe(false);
  });

  it('knows a HEIC by its brands, whatever its name, and an AVIF is not one', () => {
    for (const brand of ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1']) expect(isHeic(heicOf(brand)), brand).toBe(true);
    expect(isHeic(heicOf('isom', ['mif1']))).toBe(true);
    expect(isHeic(heicOf('avif', ['avif']))).toBe(false);
    expect(isHeic(heicOf('avif'))).toBe(false);
    expect(isHeic(webp)).toBe(false);
    expect(isHeic(new Uint8Array(8))).toBe(false);
  });

  it('gives the picker extensions for WebP and TIFF only, so no other page changes', () => {
    expect(acceptAttribute(pageTypes)).toBe('image/webp,image/tiff,image/jpeg,image/png,.webp,.tif,.tiff');
    expect(acceptAttribute(['application/pdf'])).toBe('application/pdf');
    expect(acceptAttribute(['image/jpeg', 'image/png'])).toBe('image/jpeg,image/png');
  });

  it('has a first-bytes check for every type the site accepts, and none for HEIC', () => {
    for (const type of ['application/pdf', ...pageTypes]) expect(hasFirstBytesCheck(type), type).toBe(true);
    expect(hasFirstBytesCheck('image/heic')).toBe(false);
  });
});
