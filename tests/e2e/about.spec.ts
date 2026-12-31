// The About page holds the owner's words exactly, and nothing about who the owner is (owner, 23 Dec 2026).
import { test, expect } from './fixtures';

const words = [
  'I started PDFkaro because I wanted one website that could do any job with a PDF, and I wanted it to be as simple as possible. "Karo" is Hindi for "do it".',
  "It can't do every job yet. Today it can merge, split, compress, convert, sign and protect PDFs, and a few other things. The home page leads to every tool.",
  "The tools work in your browser, on your own device. Your files are not uploaded, and you don't need an account.",
  'The site is free to use, and it has no adverts today.',
];

test('the About page says what the owner approved, word for word, and nothing more', async ({ page }) => {
  await page.goto('/about');
  await expect(page).toHaveTitle('About - PDFkaro');
  expect((await page.locator('main').innerText()).split('\n').filter((line) => line.trim() !== '')).toEqual(['About', ...words]);
  await expect(page.locator('main a')).toHaveCount(0);
  await expect(page.locator('meta[name=robots]')).toHaveCount(0);
});

test('the page and its metadata show no name, contact address or repository', async ({ page }) => {
  await page.goto('/about');
  const source = await page.content();
  expect(source).not.toMatch(/github|mailto:|[\w.+-]+@[\w-]+\.\w/i);
  const metas = await page.locator('meta[name], meta[property]').evaluateAll((all) => all.map((meta) => meta.getAttribute('name') ?? meta.getAttribute('property')));
  expect(metas.sort()).toEqual(['description', 'og:description', 'og:image', 'og:image:alt', 'og:image:height', 'og:image:width', 'og:title', 'og:type', 'og:url', 'viewport']);
});

test('the home page and a tool page link to it from the footer', async ({ page }) => {
  for (const path of ['/', '/merge-pdf']) {
    await page.goto(path);
    await expect(page.locator('footer a')).toHaveText(['About', 'Privacy']);
    await page.locator('footer').getByRole('link', { name: 'About' }).click();
    await expect(page).toHaveURL('/about');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('About');
  }
});
