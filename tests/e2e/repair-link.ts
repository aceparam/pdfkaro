// The damaged notice's link to Repair PDF (add-repair-pdf, group 8), checked the same way on every PDF tool's page:
// after the button that carries on without the file, in the page and in Tab order, on its own line, at least 44px
// tall, to Repair PDF's plain address with nothing of the file in it. Where the running test's build does not publish
// Repair PDF (the published build while it is held, hold-phase-2-tools), the notice has no Repair sentence or link.

import { expect, type Page } from '@playwright/test';
import { showsTool } from '../../src/tools/queries';
import { repairLinkLabel, repairSentence } from '../../src/widget/failures';
import { currentBuild } from './build-folder';
import { toolsOf } from './pages';
import { expectPlainLink } from './plain-link';

export { repairLinkLabel, repairSentence };

export const repairLink = (page: Page) => page.getByRole('link', { name: repairLinkLabel });

/** Whether the running test's build publishes Repair PDF, and so shows its link in every PDF tool's damaged notice. */
export const repairShown = () => showsTool(toolsOf(currentBuild()), 'repair-pdf');

/** The damaged notice's status words for a file: its sentence, then the Repair sentence where Repair PDF is published. */
export const damagedStatus = (name: string) => `${name} is damaged and cannot be read.${repairShown() ? ` ${repairSentence}` : ''}`;

/**
 * Where Repair PDF is not published in the build: no Repair sentence and no link, and Tab goes from the button named
 * `button` to a control that is not a link to Repair PDF.
 */
export async function expectNoRepairLink(page: Page, button: 'Leave this file out' | 'Choose another file' = 'Choose another file') {
  await expect(repairLink(page)).toHaveCount(0);
  await expect(page.getByText(repairSentence)).toHaveCount(0);
  await expect(page.locator('a[href$="/repair-pdf"]')).toHaveCount(0);
  const leave = page.getByRole('button', { name: button }).last();
  await leave.focus();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => (document.activeElement as HTMLAnchorElement | null)?.getAttribute?.('href') ?? '')).not.toMatch(/\/repair-pdf$/);
}

/**
 * Where the build publishes Repair PDF (see `expectNoRepairLink` otherwise): the notice shows the sentence and the link
 * after the button named `button`, which Tab reaches first; the link is
 * at least 44px tall, apart from the button, and goes to /repair-pdf under the page's own origin, with no query or fragment.
 */
export async function expectRepairLink(page: Page, button: 'Leave this file out' | 'Choose another file' = 'Choose another file') {
  if (!repairShown()) return expectNoRepairLink(page, button);
  const link = repairLink(page);
  await expect(link).toBeVisible();
  await expect(page.locator('p:not([role=status])', { hasText: repairSentence })).toBeVisible();
  const leave = page.getByRole('button', { name: button }).last();
  // A plain address to Repair PDF, at least 44px tall, after the button in the page's order, so Tab reaches the button first.
  await expectPlainLink(page, link, { after: leave, path: /\/repair-pdf$/ });
  const box = await link.boundingBox();
  const leaveBox = await leave.boundingBox();
  // On its own line, below the button.
  expect(box!.y).toBeGreaterThanOrEqual(leaveBox!.y + leaveBox!.height);
}
