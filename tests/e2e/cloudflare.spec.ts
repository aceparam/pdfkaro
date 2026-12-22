// The upload for Cloudflare Pages in a browser (add-cloudflare-pages-target), run only with E2E_HOST=cloudflare: no other
// site may show a page in a frame, and the addresses Pages redirects lead to the page.

import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { startPages } from '../../scripts/serve-pages.mjs';
import { expect, test } from './fixtures';

test.describe('framing @desktop', () => {
  test.use({ blocksOnPurpose: true });

  test('another site cannot show a page in a frame, and could without the headers', async ({ page, baseURL }) => {
    const open = await startPages('dist-cloudflare', {
      change: (answer) => {
        const headers = { ...answer.headers };
        delete headers['x-frame-options'];
        delete headers['content-security-policy'];
        return { ...answer, headers };
      },
    });
    const outer = createServer((_, response) => {
      response.writeHead(200, { 'Content-Type': 'text/html' });
      response.end(`<iframe id="as-served" src="${baseURL}/merge-pdf"></iframe><iframe id="open" src="${open.origin}/merge-pdf"></iframe>`);
    });
    await new Promise<void>((done) => outer.listen(0, '127.0.0.1', done));
    try {
      await page.goto(`http://127.0.0.1:${(outer.address() as AddressInfo).port}/`);
      await expect(page.frameLocator('#open').getByRole('heading', { level: 1 })).toHaveCount(1);
      await expect(page.frameLocator('#as-served').getByRole('heading', { level: 1, name: /merge/i })).toHaveCount(0);
    } finally {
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

test('the Privacy page names Cloudflare as the host, and no other @desktop', async ({ page }) => {
  await page.goto('/privacy');
  await expect(page.locator('main')).toContainText('This site is served by Cloudflare Pages, a service run by Cloudflare.');
  await expect(page.locator('main')).not.toContainText('GitHub');
});
