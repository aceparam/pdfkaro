// One check for a plain link a tool page shows (add-next-steps, design decision 10): the damaged notice's link to
// Repair PDF and the result's next steps. The address is on the page's own origin, a path under the site's base with no
// query and no fragment, opened in the same tab; the link stands at least 44px tall; and it comes after a given
// element in the page's order, so Tab reaches that element first.

import { expect, type Locator, type Page } from '@playwright/test';

/** The site's base path as the page is served: its address's path up to the last slash ("/" at the root). */
export const basePath = (page: Page) => new URL('.', page.url()).pathname;

/** The link's address is a plain page address on the page's origin under the base, ending with `path` where given. */
export async function expectPlainAddress(page: Page, link: Locator, path?: RegExp): Promise<URL> {
  const href = await link.getAttribute('href');
  expect(href, 'the link has an address').not.toBeNull();
  const address = new URL(href!, page.url());
  expect(address.origin).toBe(new URL(page.url()).origin);
  expect(address.pathname.startsWith(basePath(page))).toBe(true);
  if (path) expect(address.pathname).toMatch(path);
  expect(address.search).toBe('');
  expect(address.hash).toBe('');
  expect(href).not.toContain('?');
  expect(href).not.toContain('#');
  expect(await link.getAttribute('target')).toBeNull();
  return address;
}

/** The link is a plain address (as above), at least 44px tall, and after `after` in the page's order. */
export async function expectPlainLink(page: Page, link: Locator, { after, path }: { after: Locator; path?: RegExp }): Promise<void> {
  await expect(link).toBeVisible();
  await expectPlainAddress(page, link, path);
  const box = await link.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(await after.evaluate((element, other) => Boolean(element.compareDocumentPosition(other as Node) & Node.DOCUMENT_POSITION_FOLLOWING), await link.elementHandle())).toBe(true);
}
