// The page viewer's rules (View PDF, add-picture-tools design decision 5), as plain functions: its sizes, the picture it
// asks the worker for, a typed page number, its keys, and the words it shows. Words are drafts for the owner's review.

/** The sizes a page is shown at: 1 fills the width of the viewer. */
export const sizes = [0.5, 0.75, 1, 1.25, 1.5, 2, 3] as const;

/** One size bigger (1) or smaller (-1), or the same at either end. */
export function nextSize(size: number, by: 1 | -1): number {
  const at = (sizes as readonly number[]).indexOf(size);
  return sizes[Math.min(sizes.length - 1, Math.max(0, at + by))] ?? 1;
}

/**
 * The pixel box asked for, for a page shown `width` CSS pixels wide: sharp for the screen, inside the worker's preview
 * limits (2,048 a side and 4,000,000 pixels). The page is fitted into it, so a page of any shape keeps its own.
 */
export function pictureBox(width: number, density: number): { width: number; height: number } {
  const wanted = Math.round(width * (Number.isFinite(density) && density > 0 ? density : 1));
  const across = Math.min(2048, Math.max(16, wanted || 0));
  return { width: across, height: Math.min(2048, Math.floor(4_000_000 / across)) };
}

/** The page typed, a whole number from 1 to `pages`, or null. */
export function typedPage(text: string, pages: number): number | null {
  const clean = text.trim();
  if (!/^[0-9]{1,9}$/.test(clean)) return null;
  const page = Number(clean);
  return page >= 1 && page <= pages ? page : null;
}

/**
 * What a key does while focus is in the viewer: Left and Right change the page, plus and minus the size. Never while a
 * page number is typed, nor with Ctrl, Alt or Command held, which are the browser's own keys; Left and Right scroll a page
 * wider than the viewer instead.
 */
export function keyAction(event: { key: string; ctrlKey: boolean; altKey: boolean; metaKey: boolean }, typing: boolean, wide: boolean): 'previous' | 'next' | 'bigger' | 'smaller' | null {
  if (typing || event.ctrlKey || event.altKey || event.metaKey) return null;
  if (event.key === '+' || event.key === '=') return 'bigger';
  if (event.key === '-') return 'smaller';
  if (wide) return null;
  return event.key === 'ArrowLeft' ? 'previous' : event.key === 'ArrowRight' ? 'next' : null;
}

export const pageLabel = (page: number, pages: number) => `Page ${page} of ${pages}`;
export const sizeLabel = (size: number) => `${Math.round(size * 100)}%`;
export const pageRefusal = (pages: number) => (pages === 1 ? 'This file has one page.' : `Type a page from 1 to ${pages}.`);
export const viewerWords = {
  previous: 'Previous',
  next: 'Next',
  smaller: 'Smaller',
  bigger: 'Bigger',
  pageField: 'Page',
  keys: 'With a keyboard, Left and Right change the page, and plus and minus change the size. When the page is wider than its frame, Left and Right scroll it.',
  waiting: 'Getting the page ready',
  cannot: 'This page could not be shown.',
  words: 'Words on this page',
  noWords: 'No words were found on this page. It may be a picture, such as a scan.',
  wordsFailed: 'The words on this page could not be read.',
  cut: 'This page has more words than are shown here.',
  unsure: 'Some words on this page may be missing, because the file does not hold the font they need.',
  marked: 'The mark � stands for a letter this tool could not read.',
} as const;
