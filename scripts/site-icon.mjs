// Draws public/favicon.ico, the browser tab's icon: the header's logo (src/components/SiteHeader/SiteHeader.tsx) at 16
// and 32 pixels. Run by hand, only when the logo or its green changes: node scripts/site-icon.mjs
// The shapes and the green are read from the site's own files, and tests/unit/site-icon.test.ts asks for a new run when the shapes change.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const shapes = [...read('src/components/SiteHeader/SiteHeader.tsx').matchAll(/ d="([^"]+)"/g)].map((match) => match[1]);
const [sheet, corner, tick] = shapes;
const green = /--link: (#[0-9a-f]{6});/.exec(read('src/styles/site.css'))[1];
if (shapes.length !== 3) throw new Error('The logo in SiteHeader.tsx is not the three shapes this script draws.');

// The tick is a little thicker than in the header (3), so it still reads at 16 pixels.
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="4 0 25 32"><path d="${sheet}" fill="${green}"/><path d="${corner}" fill="#fff" opacity=".55"/><path d="${tick}" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const browser = await chromium.launch();
const page = await browser.newPage();
await page.route('**', (route) => route.abort());
/** The logo's pixels at one size: red, green, blue, alpha, from the top left. */
const draw = (size) =>
  page.evaluate(
    async ([source, side]) => {
      const image = new Image();
      image.src = `data:image/svg+xml,${encodeURIComponent(source)}`;
      await image.decode();
      const context = Object.assign(document.createElement('canvas'), { width: side, height: side }).getContext('2d');
      const width = (side * 25) / 32;
      context.drawImage(image, (side - width) / 2, 0, width, side);
      return [...context.getImageData(0, 0, side, side).data];
    },
    [svg, size],
  );

/** One picture of an ICO file: a header, then rows from the bottom up as blue, green, red, alpha, then an empty mask. */
function bitmap(size, pixels) {
  const mask = Math.ceil(size / 32) * 4 * size;
  const out = Buffer.alloc(40 + size * size * 4 + mask);
  out.writeUInt32LE(40, 0);
  out.writeInt32LE(size, 4);
  out.writeInt32LE(size * 2, 8);
  out.writeUInt16LE(1, 12);
  out.writeUInt16LE(32, 14);
  out.writeUInt32LE(size * size * 4 + mask, 20);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const from = (y * size + x) * 4;
      const to = 40 + ((size - 1 - y) * size + x) * 4;
      out[to] = pixels[from + 2];
      out[to + 1] = pixels[from + 1];
      out[to + 2] = pixels[from];
      out[to + 3] = pixels[from + 3];
    }
  }
  return out;
}

const sizes = [16, 32];
const pictures = [];
for (const size of sizes) pictures.push(bitmap(size, await draw(size)));
await browser.close();

const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
sizes.forEach((size, n) => {
  const at = 6 + 16 * n;
  head[at] = size;
  head[at + 1] = size;
  head.writeUInt16LE(1, at + 4);
  head.writeUInt16LE(32, at + 6);
  head.writeUInt32LE(pictures[n].length, at + 8);
  head.writeUInt32LE(offset, at + 12);
  offset += pictures[n].length;
});
writeFileSync(fileURLToPath(new URL('../public/favicon.ico', import.meta.url)), Buffer.concat([head, ...pictures]));
