import { readdirSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BrowserContext, Page } from '@playwright/test';
import { builtOrigin } from '../../scripts/check-live.mjs';
import { expect, test } from './fixtures';
import { expectNothingStored } from './no-upload';
import { draftSentence } from '../../src/site';
import { privacyPhrases } from '../unit/privacy-phrases';
import { allPages, allPagesIn, bannedWords, buildFolder, buildOf, heldPages, heldTagFor, hubPages, hiddenSitePages, hubsIn, notFoundPage, onCloudflare, sitePages, staticPages, toolPagesIn, toolsOf, unwrittenPages, type Build } from './pages';

/**
 * A test of the built Privacy page, registered only while the page is built (`hidden` in src/site.ts). While it is
 * hidden the test above it checks the address answers with the 404 page, and tests/unit/privacy-page.test.ts still
 * guards the draft's words for every build and host.
 */
const whenPrivacyShows = sitePages.includes('/privacy') ? test : ((() => undefined) as unknown as typeof test);

/** Every file in a build, as the address path a browser asks for at the root (hold-phase-2-tools: dist/ or dist-all/). */
const builtPathsCache = new Map<string, Set<string>>();
function builtPathsOf(folder: string): Set<string> {
  const cached = builtPathsCache.get(folder);
  if (cached) return cached;
  const distDir = join(dirname(fileURLToPath(import.meta.url)), '../..', folder);
  const paths = new Set(
    readdirSync(distDir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => `/${relative(distDir, join(entry.parentPath, entry.name)).split(sep).join('/')}`),
  );
  builtPathsCache.set(folder, paths);
  return paths;
}

/**
 * The built file an address path is served from: the base path taken off and the path decoded, then "/" is
 * index.html and a page path its .html file.
 */
function builtFileOf(address: string, base: string): string {
  const prefix = base.replace(/\/+$/, '');
  const raw = new URL(address).pathname;
  const pathname = decodeURIComponent(prefix !== '' && raw.startsWith(`${prefix}/`) ? raw.slice(prefix.length) : raw);
  if (pathname === '/') return '/index.html';
  if (pathname.endsWith('/')) return `${pathname}index.html`;
  return /\.[a-z0-9]+$/i.test(pathname.slice(pathname.lastIndexOf('/'))) ? pathname : `${pathname}.html`;
}

/** The look and the rules every page keeps, checked against the running test's build (hold-phase-2-tools). */
async function keepsTheRules(page: Page, context: BrowserContext, baseURL: string | undefined, path: string) {
  const builtPaths = builtPathsOf(buildFolder(test.info()));
  const requests: { url: string; type: string; method: string; body: string | null }[] = [];
  page.on('request', (request) => requests.push({ url: request.url(), type: request.resourceType(), method: request.method(), body: request.postData() }));
  await page.goto(path);
  await page.waitForLoadState('networkidle');

  // One heading, and words that follow the rules.
  await expect(page.locator('h1')).toHaveCount(1);
  const text = (await page.locator('body').innerText()).toLowerCase();
  for (const word of bannedWords) expect(text, `banned word "${word}"`).not.toContain(word);
  expect(text).not.toContain('!');

  // 17px text, a header that scrolls away, a footer link for each written or drafted site page.
  expect(await page.evaluate(() => getComputedStyle(document.body).fontSize)).toBe('17px');
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('header')!).position)).toBe('static');
  await expect(page.locator('footer a')).toHaveCount(sitePages.length);

  // The real site, at the root of its address, asks search engines to stay away only from a page
  // that still shows an owner placeholder or an agent's draft.
  await expect(page.locator('meta[name="robots"]')).toHaveCount(unwrittenPages.includes(path) ? 1 : 0);

  // Nothing scrolls sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Everything comes from the site itself, and no font or image is fetched.
  for (const request of requests) {
    expect(new URL(request.url).origin, request.url).toBe(new URL(baseURL!).origin);
    expect(['font', 'image'], request.url).not.toContain(request.type);
    // The social image, the sitemap and robots.txt are for crawlers and link previews only.
    expect(new URL(request.url).pathname, request.url).not.toMatch(/\/(social\.png|sitemap\.xml|robots\.txt)$/);
    // A plain GET with nothing sent: no body, no query string, and a file that is in the build. The page
    // with no file of its own is served the 404 page.
    expect(request.method, request.url).toBe('GET');
    expect(request.body, request.url).toBeNull();
    expect(new URL(request.url).search, request.url).toBe('');
    const served = builtFileOf(request.url, new URL(baseURL!).pathname);
    const file = path === notFoundPage && served === `${notFoundPage}.html` ? '/404.html' : served;
    expect(builtPaths.has(file), `${request.url} is not a file in the build`).toBe(true);
  }

  // No cookie, and nothing in the browser's storage.
  await expectNothingStored(page, context);
}

test.describe('every page', () => {
  for (const path of allPages) {
    test(`${path} keeps to the look and the rules`, heldTagFor(path), async ({ page, context, baseURL }) => {
      await keepsTheRules(page, context, baseURL, path);
    });
  }

  // The full test build's own words (hold-phase-2-tools, stage 2): its home page, hubs and Privacy page differ from the
  // published build's, so they are checked there too; its held tool pages are checked by the loop above.
  for (const path of ['/', ...hubsIn('all').map((hub) => `/${hub.slug}`), ...sitePages]) {
    test(`${path} keeps to the look and the rules, in the full test build`, { tag: '@held' }, async ({ page, context, baseURL }) => {
      await keepsTheRules(page, context, baseURL, path);
    });
  }

  // Each build's own pages (hold-phase-2-tools): once against the published build, and once, tagged @held, against the
  // full test build, so the held pages are judged beside the others.
  for (const tag of [{}, { tag: '@held' }]) {
  test(`every page has its own title${tag.tag ? ', in the full test build' : ''}`, tag, async ({ page }) => {
    const titles: string[] = [];
    for (const path of allPagesIn(buildOf(test.info()))) {
      await page.goto(path);
      titles.push(await page.title());
    }
    expect(new Set(titles).size).toBe(titles.length);
  });

  test(`every link and control is at least 44px tall${tag.tag ? ', in the full test build' : ''}`, tag, async ({ page }) => {
    for (const path of allPagesIn(buildOf(test.info()))) {
      await page.goto(path);
      const small = await page.evaluate(() =>
        [...document.querySelectorAll('a, button, input')]
          // The camera picker is not shown on a screen without touch (Scan to PDF); its height is checked with touch in scan-to-pdf.spec.ts.
          .filter((element) => !(element.matches('input[capture]') && getComputedStyle(element.closest('label') ?? element).display === 'none'))
          // A file input is hidden inside its label, which is what a finger presses.
          .map((element) => (element.matches('input[type=file]') ? (element.closest('label') ?? element) : element))
          .filter((element) => element.getBoundingClientRect().height < 44 && !element.closest('[hidden]'))
          .map((element) => element.textContent || element.id),
      );
      expect(small, path).toEqual([]);
    }
  });
  }
});

test.describe('pages with nothing to interact with', () => {
  for (const path of staticPages) {
    test(`${path} loads no script`, heldTagFor(path), async ({ page }) => {
      const scripts: string[] = [];
      page.on('request', (request) => {
        if (request.resourceType() === 'script') scripts.push(request.url());
      });
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      await expect(page.locator('script')).toHaveCount(0);
      expect(scripts).toEqual([]);
    });
  }
});

test.describe('the lists of pages', () => {
  test('cover every tool in the build, every hub page and every footer link', async ({ page }) => {
    const toolPages = toolPagesIn(buildOf(test.info()));
    expect(toolPages.length).toBeGreaterThan(0);
    expect(hubPages.length).toBeGreaterThan(0);
    for (const path of hubPages) expect((await page.request.get(path)).status(), path).toBe(200);
    await page.goto('/');
    const footer = await page.locator('footer a').evaluateAll((links) => links.map((link) => link.getAttribute('href')));
    expect(footer).toEqual(sitePages);
    for (const path of [...toolPages, ...sitePages]) {
      expect((await page.request.get(path)).status(), path).toBe(200);
    }
  });
});

test.describe('tool page', () => {
  test('has its heading and sentence in the served HTML', async ({ request }) => {
    const html = await (await request.get('/merge-pdf')).text();
    expect(html).toContain('<h1>Merge PDF files</h1>');
    expect(html).toContain('Combine several PDFs into one. Files stay on your device.');
  });

  // The related list only: the link to the group's hub page follows it in the same section.
  test('links only to related tools that are published', { tag: '@launch' }, async ({ page }) => {
    await page.goto('/merge-pdf');
    await expect(page.getByRole('heading', { name: 'Related tools' })).toHaveCount(1);
    const related = page.locator('section', { has: page.getByRole('heading', { name: 'Related tools' }) }).getByRole('list').getByRole('link');
    // Compress PDF is published since its own change; JPG to PDF since Image to PDF.
    await expect(related).toHaveText(['Split PDF', 'Reorder pages', 'Rotate PDF', 'Compress PDF', 'JPG to PDF']);
    await page.goto('/compress-pdf');
    const own = page.locator('section', { has: page.getByRole('heading', { name: 'Related tools' }) }).getByRole('list').getByRole('link');
    await expect(own).toHaveText(['Merge PDF', 'Split PDF', 'Delete pages', 'JPG to PDF', 'PDF to JPG', 'Compress PDF to 200 KB']);
    // A tool of several pages links each page to the others, never to itself.
    await page.goto('/pdf-to-jpg');
    const sibling = page.locator('section', { has: page.getByRole('heading', { name: 'Related tools' }) }).getByRole('list').getByRole('link');
    await expect(sibling).toHaveText(['PDF to PNG', 'JPG to PDF', 'Extract pages', 'Compress PDF', 'Split PDF']);
  });
});

test.describe('canonical tags', () => {
  test('equal the address the browser shows on the home page, a hub page and a tool page; the 404 page has none', async ({ page, baseURL }) => {
    for (const path of ['/', '/organise-pages', '/merge-pdf']) {
      await page.goto(path);
      await expect(page.locator('link[rel="canonical"]')).toHaveCount(1);
      expect(await page.locator('link[rel="canonical"]').getAttribute('href'), path).toBe(page.url().replace(new URL(baseURL!).origin, writtenOrigin(baseURL!)));
    }
    await page.goto(notFoundPage);
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
    await expect(page.locator('meta[property^="og:"]')).toHaveCount(0);
  });
});

test.describe('the site icon', () => {
  // The logo (owner, 31 Dec 2026, look B), in place of the blank icon of 9 Dec 2026.
  test('every page, the 404 page included, links one same-site icon, the green logo at 16 and 32 pixels', async ({ page, request }) => {
    const hrefs = new Set<string>();
    for (const path of ['/', ...sitePages, ...toolPagesIn('published').slice(0, 3), ...hubPages.slice(0, 1), notFoundPage]) {
      await page.goto(path);
      const icons = page.locator('link[rel="icon"]');
      await expect(icons, path).toHaveCount(1);
      const href = new URL((await icons.getAttribute('href'))!, page.url());
      expect(href.origin, path).toBe(new URL(page.url()).origin);
      hrefs.add(href.href);
    }
    expect(hrefs.size).toBe(1);
    const response = await request.get([...hrefs][0]!);
    expect(response.status()).toBe(200);
    const bytes = await response.body();
    // ICONDIR: reserved 0, type 1 (icon), two images; then each one's side, depth and place.
    expect([bytes.readUInt16LE(0), bytes.readUInt16LE(2), bytes.readUInt16LE(4)]).toEqual([0, 1, 2]);
    for (const [n, side] of [16, 32].entries()) {
      const entry = 6 + 16 * n;
      expect([bytes[entry], bytes[entry + 1], bytes.readUInt16LE(entry + 6)]).toEqual([side, side, 32]);
      const start = bytes.readUInt32LE(entry + 12) + 40;
      // Rows run from the bottom up, each pixel blue, green, red, alpha.
      const pixel = (x: number, y: number) => [...bytes.subarray(start + ((side - 1 - y) * side + x) * 4).subarray(0, 4)];
      expect(pixel(side / 2, side - 3), `${side}: the page`).toEqual([0x50, 0x6b, 0x0b, 255]);
      expect(pixel(0, 0)[3], `${side}: the corner`).toBe(0);
    }
    // Nothing follows the last picture.
    expect(bytes.length).toBe(bytes.readUInt32LE(22 + 12) + bytes.readUInt32LE(22 + 8));
  });
});

test.describe('hub pages', () => {
  test('list their tools as a list, and Tab reaches every tool link in order', async ({ page }) => {
    const hubs = hubsIn(buildOf(test.info()));
    for (const hub of hubs) {
      await page.goto(`/${hub.slug}`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(hub.name);
      await expect(page.locator('main p.lede')).toHaveText(hub.sentence);
      const list = page.locator('main ul');
      await expect(list).toHaveCount(1);
      await expect(list).toHaveAttribute('role', 'list');
      await expect(list.getByRole('listitem')).toHaveCount(hub.items.length);
      await expect(page.locator('main a')).toHaveText(hub.items.map((item) => item.name));
    }

    // Tab from the last link of the header into the list, through every tool in order.
    const organise = hubs.find((hub) => hub.slug === 'organise-pages')!;
    await page.goto('/organise-pages');
    await page.locator('header a').last().focus();
    for (const item of organise.items) {
      await page.keyboard.press('Tab');
      const focused = page.locator(':focus');
      await expect(focused).toHaveAttribute('href', item.href);
      expect(await focused.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe('solid');
    }
  });
});

test.describe('the link from a tool page to its hub page', () => {
  test('follows the related tools, is at least 44px tall and opens the hub page', async ({ page }) => {
    await page.goto('/merge-pdf');
    const below = page.locator('section', { has: page.getByRole('heading', { name: 'Related tools' }) });
    const links = await below.getByRole('link').allTextContents();
    expect(links.at(-1)).toBe('All tools in Organise pages');
    expect(links.slice(0, -1)).toEqual(['Split PDF', 'Reorder pages', 'Rotate PDF', 'Compress PDF', 'JPG to PDF']);
    const hub = page.getByRole('link', { name: 'All tools in Organise pages' });
    await expect(hub).toHaveCount(1);
    expect((await hub.boundingBox())!.height).toBeGreaterThanOrEqual(44);

    // It takes focus straight after the last related tool.
    await below.getByRole('link', { name: 'JPG to PDF' }).focus();
    await page.keyboard.press('Tab');
    await expect(hub).toBeFocused();

    await hub.click();
    await expect(page).toHaveURL('/organise-pages');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Organise pages');
  });

  test('every tool page links to its own hub page', async ({ request }) => {
    for (const hub of hubsIn(buildOf(test.info()))) {
      for (const item of hub.items) {
        const html = await (await request.get(item.href)).text();
        expect(html, item.href).toContain(`<a class="tap" href="/${hub.slug}">All tools in ${hub.name}</a>`);
      }
    }
  });
});

test.describe('home page group headings', () => {
  test('each link to the group\'s hub page, with its few words and how many tools it has', async ({ page }) => {
    await page.goto('/');
    const hubs = hubsIn(buildOf(test.info()));
    expect(await page.locator('h2 a').evaluateAll((links) => links.map((link) => link.getAttribute('href')))).toEqual(hubs.map((hub) => `/${hub.slug}`));
    await expect(page.locator('main h2')).toHaveText(hubs.map((hub) => hub.name));
    for (const hub of hubs) {
      const box = page.locator('main section', { has: page.getByRole('heading', { name: hub.name, exact: true }) });
      await expect(box.locator('p span')).toHaveText(`${hub.items.length} tools`);
    }
  });
});

test.describe('page not found', () => {
  test('answers 404 and links to the list of tools', async ({ page }) => {
    const response = await page.goto(notFoundPage);
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
    await page.getByRole('link', { name: 'See all tools' }).click();
    await expect(page).toHaveURL('/');
  });
});

test.describe('hidden and draft pages', () => {
  test('the site pages not written or not approved are hidden: no link, and the 404 page', async ({ page }) => {
    expect(hiddenSitePages).toEqual(['/changes', '/known-problems', '/contact']);
    for (const path of ['/', '/merge-pdf', '/organise-pages', notFoundPage]) {
      await page.goto(path);
      const linked = await page.locator('a').evaluateAll((links) => links.map((link) => new URL((link as HTMLAnchorElement).href).pathname));
      for (const hidden of hiddenSitePages) expect(linked, path).not.toContain(hidden);
      await expect(page.locator('footer a'), path).toHaveText(['About', 'Privacy']);
    }
    for (const hidden of hiddenSitePages) {
      const response = await page.goto(hidden);
      expect(response?.status(), hidden).toBe(404);
      await expect(page.getByRole('heading', { level: 1 }), hidden).toHaveText('Page not found');
    }
  });

  whenPrivacyShows('the Privacy page is written: no draft line, no noindex, no link in its text', async ({ page }) => {
    await page.goto('/privacy');
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveText('Privacy');
    expect(await page.locator('main').innerText()).not.toContain(draftSentence);
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
    await expect(page.locator('main a')).toHaveCount(0);
  });
});

test.describe('dark mode', () => {
  test.use({ colorScheme: 'dark' });

  test('follows the device setting', async ({ page }) => {
    await page.goto('/');
    const colours = await page.evaluate(() => {
      const style = getComputedStyle(document.body);
      return { background: style.backgroundColor, text: style.color };
    });
    expect(colours.background).toBe('rgb(18, 19, 22)');
    expect(colours.text).toBe('rgb(236, 238, 241)');
  });
});

// hold-phase-2-tools (design decision 9): what each build publishes. Every expected list comes from the site's own rule
// (`toolsInBuild`, through toolsOf in pages.ts), never a fixed count.
const siteWideSentence = 'On every tool page, a file that cannot be used when you choose it starts no job';

/** The tool pages the home page holds, as addresses, in order: hidden until something is typed. */
async function homeToolLinks(page: import('@playwright/test').Page): Promise<string[]> {
  await page.goto('/');
  return page.locator('main li a').evaluateAll((links) => links.map((link) => new URL((link as HTMLAnchorElement).href).pathname));
}

/** The origin the build writes: the address it is served at here, or for the upload the one it was built for. */
function writtenOrigin(baseURL: string): string {
  return onCloudflare ? builtOrigin('dist-cloudflare')! : new URL(baseURL).origin;
}

/** The sitemap's addresses as paths from the site root. */
async function sitemapPaths(request: import('@playwright/test').APIRequestContext, baseURL: string): Promise<string[]> {
  const xml = await (await request.get('/sitemap.xml')).text();
  const origin = writtenOrigin(baseURL);
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]!.replace(origin, ''));
}

async function expectBuildLists(page: import('@playwright/test').Page, request: import('@playwright/test').APIRequestContext, baseURL: string, build: Build) {
  const tools = toolPagesIn(build);
  const hubs = hubsIn(build);
  // The home page lists the tools group by group, as the hubs do; the sitemap in registry order.
  expect(await homeToolLinks(page)).toEqual(hubs.flatMap((hub) => hub.items.map((item) => item.href)));
  expect([...(await homeToolLinks(page))].sort()).toEqual([...tools].sort());
  for (const hub of hubs) {
    await page.goto(`/${hub.slug}`);
    await expect(page).toHaveTitle(hub.title);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', hub.description);
    await expect(page.locator('main p.lede')).toHaveText(hub.sentence);
    await expect(page.locator('main a').filter({ hasNotText: /^All tools/ })).toHaveText(hub.items.map((item) => item.name));
  }
  const paths = await sitemapPaths(request, baseURL);
  expect(paths).toEqual(['/', ...hubs.map((hub) => `/${hub.slug}`), ...tools, ...sitePages.filter((path) => !unwrittenPages.includes(path))]);
}

test.describe('the published build (hold-phase-2-tools)', { tag: '@launch' }, () => {
  test('every held address answers with the 404 page', async ({ page }) => {
    expect(heldPages.length).toBeGreaterThan(0);
    for (const path of heldPages) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(404);
      await expect(page.getByRole('heading', { level: 1 }), path).toHaveText('Page not found');
    }
  });

  test('the home page, the hubs and the sitemap list exactly the published pages, with the launch hub words', async ({ page, request, baseURL }) => {
    expect(buildOf(test.info())).toBe('published');
    await expectBuildLists(page, request, baseURL!, 'published');
    // The one partly held group shows its launch words, which name neither held job (tests/unit/registry.test.ts).
    expect(hubsIn('published').find((hub) => hub.id === 'organise')?.sentence).not.toBe(hubsIn('all').find((hub) => hub.id === 'organise')?.sentence);
  });

  whenPrivacyShows('the Privacy page names no held tool, and holds the site-wide sentence', async ({ page }) => {
    await page.goto('/privacy');
    const text = await page.locator('main').innerText();
    for (const [id, phrases] of Object.entries(privacyPhrases)) {
      const shown = toolsOf('published').some((tool) => tool.id === id);
      for (const phrase of phrases) expect(text.includes(phrase), `${id}: ${phrase}`).toBe(shown);
    }
    expect(text).toContain(siteWideSentence);
  });
});

test.describe('the full test build (hold-phase-2-tools)', { tag: '@held' }, () => {
  test('the home page, the hubs and the sitemap list every declared page, with the groups\' own words', async ({ page, request, baseURL }) => {
    expect(buildOf(test.info())).toBe('all');
    await expectBuildLists(page, request, baseURL!, 'all');
  });

  test('Compress PDF links to Compress PDF to 200 KB among its related tools', async ({ page }) => {
    await page.goto('/compress-pdf');
    const own = page.locator('section', { has: page.getByRole('heading', { name: 'Related tools' }) }).getByRole('list').getByRole('link');
    await expect(own).toHaveText(['Merge PDF', 'Split PDF', 'Delete pages', 'JPG to PDF', 'PDF to JPG', 'Compress PDF to 200 KB']);
  });

  test('Merge PDF\'s damaged notice shows the link to Repair PDF', async ({ page }) => {
    await page.goto('/merge-pdf');
    await page.waitForLoadState('networkidle');
    await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
    await page.locator('input[type=file]').first().setInputFiles(join(dirname(fileURLToPath(import.meta.url)), '../fixtures/damaged-xref.pdf'));
    await expect(page.getByRole('heading', { name: 'damaged-xref.pdf is damaged and cannot be read.' })).toBeVisible({ timeout: 30000 });
    await expect(page.getByRole('link', { name: 'Go to Repair PDF' })).toBeVisible();
  });

  whenPrivacyShows('the Privacy page shows every paragraph: every held tool\'s phrases and the site-wide sentence', async ({ page }) => {
    await page.goto('/privacy');
    const text = await page.locator('main').innerText();
    for (const [id, phrases] of Object.entries(privacyPhrases)) for (const phrase of phrases) expect(text, `${id}: ${phrase}`).toContain(phrase);
    expect(text).toContain(siteWideSentence);
  });
});
