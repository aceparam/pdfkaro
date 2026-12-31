import { expect, test } from './fixtures';
import { registryDescriptions, sitePages, toolPages } from './pages';

const filterBox = 'What do you need to do?';

test.describe('home page', () => {
  test('shows the groups, and no tool until something is typed', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('PDFkaro');
    await expect(page.locator('main h2:visible')).toHaveCount(7);
    await expect(page.locator('main li:visible')).toHaveCount(0);
    expect(await page.locator('main li').count()).toBeGreaterThan(40);
  });

  // @launch: about the build with held tools left out, so not run on an upload that holds every tool.
  test('finds a published tool and never a held one', { tag: '@launch' }, async ({ page }) => {
    await page.goto('/');
    const box = page.getByLabel(filterBox);
    await box.fill('repair');
    await expect(page.getByRole('link', { name: 'Repair PDF' })).toHaveAttribute('href', '/repair-pdf');
    await box.fill('booklet');
    await expect(page.getByRole('status')).toHaveText('No tools match. Try a shorter word.');
    await expect(page.locator('main a').filter({ hasText: /Booklet|Pages per sheet/ })).toHaveCount(0);
  });

  test('says under the tagline that files are not uploaded, and every script comes from the site itself', async ({ page, baseURL }) => {
    const scripts: string[] = [];
    page.on('request', (request) => {
      if (request.resourceType() === 'script') scripts.push(new URL(request.url()).origin);
    });
    await page.goto('/');
    await expect(page.locator('main p').nth(1)).toHaveText("Your files are not uploaded. There's no account, and there are no tracking scripts.");
    await expect(page.locator('astro-island:not([ssr])')).toBeAttached();
    expect([...new Set(scripts)]).toEqual([new URL(baseURL!).origin]);
  });

  test('a press anywhere in a group\'s box opens the page that lists its tools, and Back returns', async ({ page }) => {
    await page.goto('/');
    const box = page.locator('main section', { has: page.getByRole('heading', { name: 'Protect', exact: true }) });
    const size = (await box.boundingBox())!;
    expect(size.height).toBeGreaterThanOrEqual(44);
    // The bottom right corner, away from every word.
    await box.click({ position: { x: size.width - 12, y: size.height - 12 } });
    await expect(page).toHaveURL('/protect');
    await expect(page.getByRole('link', { name: 'Remove a password' })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('link', { name: 'Protect', exact: true })).toBeVisible();
  });

  test('the empty box shows a whole example, and a group\'s box answers the mouse', async ({ page }) => {
    await page.goto('/');
    const box = page.getByLabel(filterBox);
    await expect(box).toHaveAttribute('placeholder', 'For example: merge, compress, sign');
    // The example's own width, measured as text in the same font, fits between the box's paddings.
    const room = await box.evaluate((input: HTMLInputElement) => {
      const style = getComputedStyle(input);
      const context = document.createElement('canvas').getContext('2d')!;
      context.font = `${style.fontSize} ${style.fontFamily}`;
      return input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - context.measureText(input.placeholder).width;
    });
    expect(room).toBeGreaterThan(0);
    // A phone has no mouse.
    if (page.viewportSize()!.width < 1000) return;
    const group = page.locator('main section').first();
    const look = () => group.evaluate((element) => ({ back: getComputedStyle(element).backgroundColor, edge: getComputedStyle(element).borderTopColor, line: getComputedStyle(element.querySelector('h2 a')!).textDecorationLine }));
    const before = await look();
    expect(before.line).toBe('none');
    await group.hover();
    const over = await look();
    expect(over.back).not.toBe(before.back);
    expect(over).toMatchObject({ edge: 'rgb(11, 107, 80)', line: 'underline' });
  });

  test('the boxes in a row are one height, and nothing overflows sideways', async ({ page }) => {
    await page.goto('/');
    const boxes = await page.locator('main section').evaluateAll((all) => all.map((each) => each.getBoundingClientRect()).map(({ top, height }) => ({ top: Math.round(top), height: Math.round(height) })));
    expect(boxes).toHaveLength(7);
    const rows = [...new Set(boxes.map((each) => each.top))].map((top) => boxes.filter((each) => each.top === top).length);
    expect(rows).toEqual(page.viewportSize()!.width >= 1000 ? [4, 3] : [1, 1, 1, 1, 1, 1, 1]);
    for (const each of boxes) for (const other of boxes) if (each.top === other.top) expect(each.height).toBe(other.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('reaches every tool with JavaScript off, through the groups', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.getByLabel(filterBox)).toBeVisible();
    await page.getByRole('link', { name: 'Organise pages' }).click();
    await page.getByRole('link', { name: 'Merge PDF' }).click();
    await expect(page).toHaveURL('/merge-pdf');
    await context.close();
  });

  test('has an empty status line in the served HTML', async ({ request }) => {
    const html = await (await request.get('/')).text();
    expect(html).toMatch(/<p role="status"[^>]*><\/p>/);
    expect(html).toContain('href="/merge-pdf"');
  });

  test('filters by name and by summary', async ({ page }) => {
    await page.goto('/');
    const box = page.getByLabel(filterBox);
    const merge = page.getByRole('link', { name: 'Merge PDF' });
    const status = page.getByRole('status');

    await box.fill('MERGE');
    await expect(status).toHaveText('1 tool matches.');
    await expect(merge).toBeVisible();

    await box.fill('  combine ');
    await expect(status).toHaveText('1 tool matches.');
    await expect(merge).toBeVisible();

    // The count is for screen readers: it is in the page but takes no room on screen.
    const size = await status.boundingBox();
    expect(size?.width).toBeLessThanOrEqual(1);
    expect(size?.height).toBeLessThanOrEqual(1);

    // The group's few words give way to its tools, and come back.
    await expect(page.getByText('Merge, split, reorder, rotate and crop.')).toBeHidden();
    await box.fill('');
    await expect(status).toHaveText('');
    await expect(merge).toBeHidden();
    await expect(page.getByText('Merge, split, reorder, rotate and crop.')).toBeVisible();
    // Spaces alone are nothing to look for.
    await box.fill('   ');
    await expect(page.locator('main li:visible')).toHaveCount(0);
  });

  test('says so when nothing matches, and hides the empty group', async ({ page }) => {
    await page.goto('/');
    const box = page.getByLabel(filterBox);
    await box.fill('zzz');

    const status = page.getByRole('status');
    await expect(status).toHaveText('No tools match. Try a shorter word.');
    await expect(status).toBeVisible();
    expect((await status.boundingBox())?.height).toBeGreaterThan(10);

    await expect(page.locator('a[href="/merge-pdf"]')).toBeHidden();
    await expect(page.locator('h2', { hasText: 'Organise pages' })).toBeHidden();

    // A hidden link is out of the tab order: Tab goes from the box past every tool, to the footer when it has a link.
    await box.focus();
    await page.keyboard.press('Tab');
    await expect(box).not.toBeFocused();
    await expect(page.locator('main a:focus')).toHaveCount(0);
    if (sitePages.length > 0) await expect(page.locator('footer a').first()).toBeFocused();
  });

  test('finds a tool by words that are not side by side', async ({ page }) => {
    await page.goto('/');
    const box = page.getByLabel(filterBox);
    const status = page.getByRole('status');

    // One key at a time, as a visitor types.
    await box.pressSequentially('remove password');
    await expect(status).toHaveText('1 tool matches.');
    await expect(page.getByRole('link', { name: 'Remove a password' })).toBeVisible();
    await expect(page.locator('main li:visible')).toHaveCount(1);
    await expect(page.locator('main h2:visible')).toHaveText(['Protect']);
    expect((await page.locator('main h2 a:visible').boundingBox())!.height).toBeGreaterThanOrEqual(44);

    // A phrase found as typed finds no more than it did.
    await box.fill('pdf to jpg');
    await expect(status).toHaveText('1 tool matches.');
    await expect(page.locator('main li:visible a')).toHaveText(['PDF to JPG']);

    await box.fill('');
    await expect(page.locator('main li:visible')).toHaveCount(0);
    await expect(page.locator('main h2:visible')).toHaveCount(7);
  });

  test('ignores Enter', async ({ page }) => {
    await page.goto('/');
    const box = page.getByLabel(filterBox);
    await box.fill('merge');
    await expect(page.getByRole('status')).toHaveText('1 tool matches.');
    await box.press('Enter');
    await expect(page).toHaveURL('/');
    await expect(box).toHaveValue('merge');
    await expect(page.getByRole('link', { name: 'Merge PDF' })).toBeVisible();
  });

  test('applies text typed before the script loads', async ({ page }) => {
    // Hold every script back, type, then let the scripts through.
    const held: (() => Promise<void>)[] = [];
    let holding = true;
    await page.route('**/*.js', (route) => {
      if (holding) held.push(() => route.continue());
      else void route.continue();
    });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.getByLabel(filterBox).fill('zzz');
    await expect(page.getByRole('status')).toHaveText('');

    holding = false;
    await Promise.all(held.map((release) => release()));
    await expect(page.getByRole('status')).toHaveText('No tools match. Try a shorter word.');
    await expect(page.locator('a[href="/merge-pdf"]')).toBeHidden();
  });

  test('keeps what is typed on the page: no request, cookie or storage', async ({ page, context }) => {
    await page.goto('/');
    // The tool list loads its script when the browser is idle (client:idle), which can come after the network
    // is quiet on a busy machine; wait until it has hydrated, so only what typing does is recorded.
    await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
    await page.waitForLoadState('networkidle');
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));

    await page.getByLabel(filterBox).fill('merge my payslip');
    await expect(page.getByRole('status')).toHaveText('No tools match. Try a shorter word.');

    // Nor when tools are found.
    await page.getByLabel(filterBox).fill('merge');
    await expect(page.locator('main li:visible')).toHaveCount(1);
    expect(requests).toEqual([]);
    expect(page.url()).not.toContain('payslip');
    expect(await context.cookies()).toEqual([]);
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
    expect(await page.evaluate(async () => (await indexedDB.databases()).length)).toBe(0);
  });

  test('shows a focus outline on the filter box', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel(filterBox).focus();
    const outline = await page.getByLabel(filterBox).evaluate((element) => {
      const style = getComputedStyle(element);
      return { style: style.outlineStyle, width: style.outlineWidth };
    });
    expect(outline).toEqual({ style: 'solid', width: '2px' });
  });

  // DejaVu Sans is one of the widest system fonts; GitHub's machines draw with it, and the name broke there at 18vw.
  for (const font of ['the system font', 'DejaVu Sans'])
  test(`keeps the site name on one line at twice the text size, in ${font}`, async ({ page }) => {
    await page.goto('/');
    const lines = await page.getByRole('heading', { level: 1 }).evaluate((heading: HTMLElement, family) => {
      document.documentElement.style.fontSize = '200%';
      if (family !== 'the system font') heading.style.fontFamily = `'${family}'`;
      return heading.getBoundingClientRect().height / parseFloat(getComputedStyle(heading).lineHeight);
    }, font);
    expect(lines).toBeLessThan(1.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('draws the focus outline round a group\'s whole box', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel(filterBox).focus();
    await page.keyboard.press('Tab');
    const link = page.getByRole('link', { name: 'Organise pages' });
    await expect(link).toBeFocused();
    const outline = await link.evaluate((element) => {
      const style = getComputedStyle(element, '::after');
      return { style: style.outlineStyle, width: style.outlineWidth, height: parseFloat(style.height) };
    });
    expect(outline).toMatchObject({ style: 'solid', width: '2px' });
    expect(outline.height).toBeGreaterThan(80);
  });

  test('draws the edge of the filter box dark enough to see', async ({ page }) => {
    await page.goto('/');
    const edge = await page.getByLabel(filterBox).evaluate((element) => getComputedStyle(element).borderTopColor);
    // #6b7280, the control edge of the Tool workspace look (restyle-tool-workspace, 4 Dec 2026).
    expect(edge).toBe('rgb(107, 114, 128)');
  });

  test('keeps the registry out of the script it ships', async ({ page, request }) => {
    const scripts: string[] = [];
    page.on('request', (r) => {
      if (r.resourceType() === 'script') scripts.push(r.url());
    });
    await page.goto('/');
    // The tool list loads its script when the browser is idle (client:idle), which on a busy machine can come
    // after the network is quiet (CI, PR #79); wait until it has hydrated, then until its imports have arrived.
    await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
    await page.waitForLoadState('networkidle');
    expect(scripts.length).toBeGreaterThan(0);
    // Meta descriptions live only in the registry. None may be in any script.
    expect(registryDescriptions.length).toBe(toolPages.length);
    expect(registryDescriptions.length).toBeGreaterThan(0);
    for (const url of scripts) {
      const source = await (await request.get(url)).text();
      for (const description of registryDescriptions) expect(source, url).not.toContain(description);
    }
  });
});
