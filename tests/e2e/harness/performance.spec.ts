// The page placement's timing check (add-page-placement), in the harness-performance project: at phone size, on a CPU
// slowed four times, after the other harness projects, so no other browser competes for the machine. Judged on the
// page's own tasks (owner, 30 Nov 2026).

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '../fixtures';

const here = dirname(fileURLToPath(import.meta.url));

test('dragging a box for two seconds blocks a CPU slowed four times for no more than 100 ms, and tells the widget once, at the end', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'CPU throttling is a Chromium feature');
  await page.goto('/harness-placement');
  await page.waitForLoadState('networkidle');
  await page.locator('input[type=file]').first().setInputFiles(join(here, '../../fixtures/pages-500.pdf'));
  await expect(page.locator('.pp-picture')).toBeVisible({ timeout: 60000 });
  await page.getByRole('button', { name: 'Add a box on this page' }).click();
  const box = page.locator('.pp-box').first();
  await box.scrollIntoViewIfNeeded();
  const left = page.getByRole('textbox', { name: 'From the left edge (mm)' });
  const before = await left.inputValue();
  const area = (await box.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await page.evaluate(() => {
    const long: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
    // How many times the status region and the left field change during the drag.
    const counts = { status: 0 };
    (window as unknown as { counts: typeof counts }).counts = counts;
    new MutationObserver(() => (counts.status += 1)).observe(document.querySelector('[role=status]')!, { childList: true, characterData: true, subtree: true });
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const start = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  // About two seconds of pointer moves, back and forth, as a hand would make them.
  const steps = 120;
  const seenValues = new Set<string>();
  for (let i = 0; i < steps; i += 1) {
    const phase = (i / steps) * Math.PI * 4;
    await page.mouse.move(start.x + Math.sin(phase) * 60, start.y + Math.cos(phase) * 40);
    if (i % 30 === 0) seenValues.add(await left.inputValue());
    await page.waitForTimeout(16);
  }
  await page.mouse.move(start.x - 50, start.y + 30);
  await page.mouse.up();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await expect(left).not.toHaveValue(before);
  const long = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks.filter((duration) => duration > 100));
  const counts = await page.evaluate(() => (window as unknown as { counts: { status: number } }).counts);
  expect(long).toEqual([]);
  // The fields never moved during the drag: the widget was told once, when it ended.
  expect([...seenValues]).toEqual([before]);
  expect(counts.status).toBeLessThanOrEqual(2);
});

test('typing 200 characters into a label with 100 items placed blocks a CPU slowed four times for no more than 100 ms (add-placement-contents)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'CPU throttling is a Chromium feature');
  test.setTimeout(180_000);
  await page.goto('/harness-placement-kinds');
  await page.waitForLoadState('networkidle');
  await page.locator('input[type=file]').first().setInputFiles(join(here, '../../fixtures/text.pdf'));
  await expect(page.locator('.pp-picture')).toBeVisible({ timeout: 60000 });
  const add = page.getByRole('button', { name: 'Add it on this page' });
  await page.getByRole('combobox', { name: 'What to add' }).selectOption('label');
  for (let n = 1; n <= 100; n += 1) {
    await add.click();
    await expect(page.locator('.pp-box')).toHaveCount(n);
  }
  await expect(page.getByText('100 items on this page, 100 items in all.')).toBeVisible();
  const words = page.getByRole('textbox', { name: 'Words' });
  await words.focus();
  const cdp = await page.context().newCDPSession(page);
  await page.evaluate(() => {
    const long: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const typed = 'Paid in full, thanks. '.repeat(10).slice(0, 200);
  await page.keyboard.type(typed);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await expect(words).toHaveValue(typed);
  const long = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks.filter((duration) => duration > 100));
  expect(long).toEqual([]);
});

test('choosing a picture for each of 100 photo items blocks a CPU slowed four times for no more than 100 ms (add-placement-pictures)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'CPU throttling is a Chromium feature');
  test.setTimeout(600_000);
  await page.goto('/harness-placement-pictures');
  await page.waitForLoadState('networkidle');
  await page.locator('input[type=file]').first().setInputFiles(join(here, '../../fixtures/text.pdf'));
  await expect(page.locator('.pp-picture')).toBeVisible({ timeout: 60000 });
  const add = page.getByRole('button', { name: 'Add it on this page' });
  await page.getByRole('combobox', { name: 'What to add' }).selectOption('photo');
  for (let n = 1; n <= 100; n += 1) {
    await add.click();
    await expect(page.locator('.pp-box')).toHaveCount(n);
  }
  await expect(page.getByText('100 items on this page, 100 items in all.')).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  await page.evaluate(() => {
    const long: number[] = [];
    (window as unknown as { longTasks: number[] }).longTasks = long;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const pictureFile = join(here, '../../fixtures/pictures/small.png');
  for (let n = 0; n < 100; n += 1) {
    await page.locator('.pp-box').nth(n).focus();
    await page.getByLabel(/^Choose (a|another) picture$/).setInputFiles(pictureFile);
    await expect(page.locator('.ips-chosen')).toHaveText(/^small\.png, \d+ KB\.$/, { timeout: 60000 });
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await expect(page.getByRole('button', { name: 'List the boxes and download' })).not.toHaveAttribute('aria-disabled', 'true');
  const long = await page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks.filter((duration) => duration > 100));
  expect(long).toEqual([]);
});
