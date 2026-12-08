// The result's next steps (add-next-steps, design decision 10), checked the same way on every tool's result: the heading,
// then the sentence, then the list, inside the result after Download and the notes and before its buttons; the links'
// names and order, each a plain link (plain-link.ts) to the named page; a gap between links and room under Download;
// focus left on the result's heading; and no request while the pointer rests on each link.

import { expect, type Page, type Request } from '@playwright/test';
import { allPages } from '../../src/tools/queries';
import { tools } from '../../src/tools/registry';
import { nextStepsHeading, nextStepsSentence } from '../../src/widget/next-steps';
import { expectPlainAddress, expectPlainLink } from './plain-link';

const heading = (page: Page) => page.getByRole('heading', { name: nextStepsHeading, level: 3 });
const download = (page: Page) => page.getByRole('link', { name: 'Download' });
/** The result's own heading: the `h2` of the section holding the next steps, which takes focus when the result appears. */
const resultHeading = (page: Page) => heading(page).locator('xpath=ancestor::section[1]/h2');

/** The address path a page's name links to, from the registry. */
function pathOf(name: string): RegExp {
  const found = allPages(tools).find(({ page }) => page.name === name);
  if (!found) throw new Error(`No published page is named "${name}".`);
  return new RegExp(`/${found.page.slug}$`);
}

/** The next steps' links, in order: the links of the list straight after the heading's sentence. */
const nextStepLinks = (page: Page) => heading(page).locator('xpath=following-sibling::ul[1]').getByRole('link');

/**
 * The result lists exactly `names` (none for a zip or a text file), and every next step's address is a plain page address
 * on the site's own origin, holding no part of the file or its name (`secrets`): the no-upload tests' check at the result
 * (task 6.1). Naming the links means a result that draws none where some are due fails here.
 */
export async function expectNextStepAddresses(page: Page, secrets: readonly string[], names: readonly string[]): Promise<void> {
  if (names.length === 0) await expect(heading(page)).toHaveCount(0);
  await expect(nextStepLinks(page)).toHaveText([...names]);
  const links = await nextStepLinks(page).all();
  expect(links).toHaveLength(names.length);
  for (const link of links) {
    const address = await expectPlainAddress(page, link);
    const href = (await link.getAttribute('href'))!;
    for (const secret of secrets) {
      expect(href).not.toContain(secret);
      expect(decodeURIComponent(address.href)).not.toContain(secret);
    }
  }
}

/**
 * The result lists `names`, in order, as design decision 10 sets out. Call it when the result is shown, before anything
 * moves focus: it checks that focus is still on the result's heading.
 */
export async function expectNextSteps(page: Page, names: readonly string[]): Promise<void> {
  expect(names.length).toBeGreaterThan(0);
  await expect(heading(page)).toBeVisible();
  // Focus stays on the result's heading: showing the next steps moves nothing.
  await expect(resultHeading(page)).toBeFocused();
  // The heading, then the sentence, then the list, with nothing between.
  const order = await heading(page).evaluate((element) => {
    const sentence = element.nextElementSibling;
    const list = sentence?.nextElementSibling;
    return {
      sentence: sentence?.tagName === 'P' ? sentence.textContent?.trim() : null,
      list: list?.tagName === 'UL' ? list.getAttribute('role') : null,
      labelled: list?.hasAttribute('aria-labelledby') ?? true,
      after: list?.nextElementSibling ? list.nextElementSibling.tagName : null,
      font: getComputedStyle(element).fontWeight,
      size: getComputedStyle(element).fontSize,
      body: getComputedStyle(document.body).fontSize,
    };
  });
  expect(order).toEqual({ sentence: nextStepsSentence, list: 'list', labelled: false, after: null, font: '700', size: order.body, body: order.body });
  const links = nextStepLinks(page);
  await expect(links).toHaveText([...names]);
  // Inside the result: after Download and every note, before "Go back to your file" and "Start again".
  const place = await heading(page).evaluate((element) => {
    const block = element.parentElement!;
    const section = block.closest('section')!;
    const children = [...section.children];
    const at = children.indexOf(block);
    const downloadAt = children.findIndex((child) => child.matches('a[download]'));
    const notesAfter = children.slice(at + 1).filter((child) => child.tagName === 'P').length;
    const buttonsBefore = children.slice(0, at).filter((child) => child.querySelector('button')).length;
    const buttonsAfter = children.slice(at + 1).filter((child) => child.querySelector('button')).map((child) => child.textContent?.trim());
    return { inside: at > 0, downloadBefore: downloadAt >= 0 && downloadAt < at, notesAfter, buttonsBefore, buttonsAfter };
  });
  expect(place.inside).toBe(true);
  expect(place.downloadBefore).toBe(true);
  expect(place.notesAfter).toBe(0);
  expect(place.buttonsBefore).toBe(0);
  expect(place.buttonsAfter.at(-1)).toBe('Start again');
  const boxes = [];
  for (const [index, name] of names.entries()) {
    const link = links.nth(index);
    await expectPlainLink(page, link, { after: download(page), path: pathOf(name) });
    boxes.push((await link.boundingBox())!);
  }
  // Adjacent links have a visible gap, and the first stands at least 1rem (16px) clear of Download.
  for (let index = 1; index < boxes.length; index++) expect(boxes[index]!.y).toBeGreaterThanOrEqual(boxes[index - 1]!.y + boxes[index - 1]!.height + 4);
  const downloadBox = (await download(page).boundingBox())!;
  expect(boxes[0]!.y).toBeGreaterThanOrEqual(downloadBox.y + downloadBox.height + 16);
  // Nothing scrolls sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // No request, from the page or its workers, while the pointer rests on each link: the site asks for no prefetch.
  const asked: string[] = [];
  const record = (request: Request) => asked.push(request.url());
  page.context().on('request', record);
  try {
    for (let index = 0; index < names.length; index++) {
      await links.nth(index).hover();
      await page.waitForTimeout(1000);
    }
  } finally {
    page.context().off('request', record);
  }
  expect(asked).toEqual([]);
  // Resting the pointer on a link moves no focus either.
  await expect(resultHeading(page)).toBeFocused();
}

/** The result shows no next steps: neither their heading, nor their sentence, nor a link list for them. */
export async function expectNoNextSteps(page: Page): Promise<void> {
  await expect(heading(page)).toHaveCount(0);
  await expect(page.getByText(nextStepsSentence)).toHaveCount(0);
  await expect(page.locator('astro-island section:has(> h2) ul[role=list]')).toHaveCount(0);
}
