// The upload for Cloudflare Pages in a browser (add-cloudflare-pages-target), run only with E2E_HOST=cloudflare: no other
// site may show a page in a frame, and the addresses Pages redirects lead to the page.

import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { startPages } from '../../scripts/serve-pages.mjs';
import { expect, test } from './fixtures';

test.describe('framing @desktop', () => {
  test.use({ blocksOnPurpose: true });

  // Judged by what each frame asks its server for, never by looking inside it: Firefox does not answer questions about a
  // frame it refused to show. A page that is shown asks for its stylesheet; one that is refused asks for nothing more.
  test('another site cannot show a page in a frame, and could without the headers', async ({ page }) => {
    const asked = { asServed: [] as string[], open: [] as string[] };
    const asServed = await startPages('dist-cloudflare', {
      change: (answer, address) => {
        asked.asServed.push(address);
        return answer;
      },
    });
    const open = await startPages('dist-cloudflare', {
      change: (answer, address) => {
        asked.open.push(address);
        const headers = { ...answer.headers };
        delete headers['x-frame-options'];
        delete headers['content-security-policy'];
        return { ...answer, headers };
      },
    });
    const outer = createServer((_, response) => {
      response.writeHead(200, { 'Content-Type': 'text/html' });
      response.end(`<iframe src="${asServed.origin}/merge-pdf"></iframe><iframe src="${open.origin}/merge-pdf"></iframe>`);
    });
    await new Promise<void>((done) => outer.listen(0, '127.0.0.1', done));
    const isStyle = (address: string) => address.endsWith('.css');
    try {
      await page.goto(`http://127.0.0.1:${(outer.address() as AddressInfo).port}/`, { waitUntil: 'commit' });
      await expect.poll(() => asked.open.some(isStyle), 'without the headers the page is shown').toBe(true);
      await expect.poll(() => asked.asServed, 'the frame asked for the page').toContain('/merge-pdf');
      // Time for a page wrongly shown to ask for its files, as the other frame's page has by now.
      await page.waitForTimeout(1000);
      expect(asked.asServed, 'nothing after the page itself').toEqual(['/merge-pdf']);
    } finally {
      await asServed.close();
      await open.close();
      await new Promise((done) => {
        outer.closeAllConnections();
        outer.close(done);
      });
    }
  });
});

test('an address with .html or a slash at the end leads to the page @desktop', async ({ page }) => {
  for (const path of ['/merge-pdf.html', '/merge-pdf/']) {
    await page.goto(path);
    expect(new URL(page.url()).pathname, path).toBe('/merge-pdf');
  }
});
