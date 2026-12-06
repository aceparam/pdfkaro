// The page placement's rules (add-page-placement, design decision 3), as plain functions tested in Node: how a
// pointer, a tap, the arrow keys and typed millimetres move and size a box, how new boxes are put down and painted,
// the preview's size, and the shared words every placement says. The component (src/components/PagePlacer) holds
// only wiring. Every place is in whole hundredths of a point on the page as shown, from its top-left corner
// (src/widget/option-values.ts); a layer here is that page's sides in the same hundredths (`layerOf`).
//
// The words are drafts for the owner's text review, as src/widget/failures.ts marks its shared sentences.

import type { PlacementKind, PlacementOption } from '../tools/registry';
import type { Hundredths, Place, PlacedContent, PlacementRule } from './option-values';

/** A page's layer in whole hundredths: its width and height as shown. */
export type Layer = { width: Hundredths; height: Hundredths };

/**
 * A layer side in whole hundredths, rounded down past float noise: the same rule as places.ts's `layerHundredths`,
 * which the engine counts with (tests/unit/placement.test.ts checks the two agree). Its own copy, so the placer's chunk
 * takes no code from the workspace's: a shared import there makes the bundler add a namespace helper to the runtime file
 * every page with an island loads before a pick (add-page-placement).
 */
export function layerSide(side: number): Hundredths {
  return Math.floor(side * 100 + 1e-6);
}

/** The layer of a page whose size as shown is given in points, counted as the engine counts it. */
export function layerOf(points: { width: number; height: number }): Layer {
  return { width: layerSide(points.width), height: layerSide(points.height) };
}

/**
 * Whether a key press is Enter, and not the Enter that confirms a word in an input method or a phone keyboard's
 * suggestion: the same rule as keys.ts's `pressesButton`, its own copy for the same reason as `layerSide` (the test
 * checks the two agree).
 */
export function entersValue(event: { key: string; keyCode?: number; nativeEvent?: { isComposing?: boolean } }): boolean {
  if (event.nativeEvent?.isComposing === true || event.keyCode === 229) return false;
  return event.key === 'Enter';
}

/** Hundredths of a point in one millimetre: 72 points to the inch, 25.4 millimetres to the inch. */
const perMm = 7200 / 25.4;
/** One arrow-key step, 1 mm, and one with Shift, 10 mm, in whole hundredths. */
export const steps = { small: Math.round(perMm), large: Math.round(10 * perMm) } as const;

/** Millimetres as whole hundredths of a point. */
export function hundredthsOf(mm: number): Hundredths {
  return Math.round(mm * perMm);
}

/** Hundredths as millimetres to one decimal, as the fields show them: "25.0". */
export function mmOf(hundredths: Hundredths): string {
  const text = (hundredths / perMm).toFixed(1);
  return text === '-0.0' ? '0.0' : text;
}

/** Hundredths as millimetres in a sentence: one decimal, a whole number without it: "25", "25.5". */
export function mmWords(hundredths: Hundredths): string {
  return mmOf(hundredths).replace(/\.0$/, '');
}

/**
 * A typed number of millimetres, with a point or a comma, rounded half up to one decimal; null for anything else
 * (empty, signed, an exponent, two separators, more than 12 characters). Read by its digits, so "25.55" is 25.6.
 */
export function typedMm(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed.length === 0 || trimmed.length > 12) return null;
  const match = /^(\d*)(?:[.,](\d+))?$/.exec(trimmed);
  if (!match || (match[1] === '' && match[2] === undefined)) return null;
  const whole = match[1] === '' ? 0 : Number(match[1]);
  const fraction = match[2] ?? '';
  const tenths = whole * 10 + Number(fraction[0] ?? '0') + (Number(fraction[1] ?? '0') >= 5 ? 1 : 0);
  return tenths / 10;
}

const clamp = (value: number, least: number, most: number) => Math.min(Math.max(value, least), most);

/**
 * A whole number with a comma between thousands, as src/widget/format.ts's `number` writes it: the placer's third own
 * copy of a shared rule (with `layerSide` and `entersValue`, design.md departure 3; tests/unit/placement.test.ts checks
 * the three agree with their originals). Its own copy, so the placer's chunk takes nothing from format.ts, whose import
 * of the picker's file check would pull that out of the picker's chunk on every tool page (add-page-placement).
 */
export function groupedNumber(value: number): string {
  const digits = String(Math.abs(Math.trunc(value)));
  let grouped = digits.slice(0, ((digits.length - 1) % 3) + 1);
  for (let i = grouped.length; i < digits.length; i += 3) grouped += `,${digits.slice(i, i + 3)}`;
  return value < 0 ? `-${grouped}` : grouped;
}

/** CSS pixels per hundredth, for a preview `previewWidth` CSS pixels wide of a layer `layerWidth` hundredths wide. */
export function screenScale(previewWidth: number, layerWidth: Hundredths): number {
  return previewWidth / layerWidth;
}

/** The place moved by a pointer delta in CSS pixels, rounded, held inside the page. */
export function dragged(start: Place, dx: number, dy: number, scale: number, layer: Layer): Place {
  return {
    ...start,
    left: clamp(Math.round(start.left + dx / scale), 0, layer.width - start.width),
    top: clamp(Math.round(start.top + dy / scale), 0, layer.height - start.height),
  };
}

/** The smallest side a rule allows, in whole hundredths. */
const leastOf = (rule: PlacementRule) => Math.ceil(rule.minSide * 100);

/**
 * The bottom-right corner moved by a pointer delta: each side at least the rule's smallest, never past an edge, the
 * top-left corner fixed. With `keepShape`, both sides scale by the smaller of the two asked scales, held so both stay
 * within the same bounds.
 */
export function resized(start: Place, dx: number, dy: number, scale: number, layer: Layer, rule: PlacementRule): Place {
  const least = leastOf(rule);
  const askedW = start.width + Math.round(dx / scale);
  const askedH = start.height + Math.round(dy / scale);
  if (!rule.keepShape) {
    return { ...start, width: clamp(askedW, least, layer.width - start.left), height: clamp(askedH, least, layer.height - start.top) };
  }
  const low = Math.max(least / start.width, least / start.height);
  const high = Math.min((layer.width - start.left) / start.width, (layer.height - start.top) / start.height);
  if (high < low) return start;
  const s = clamp(Math.min(askedW / start.width, askedH / start.height), low, high);
  const width = Math.round(start.width * s);
  // With a picture's shape, the height follows the picture, held inside the page and above the smallest side.
  const ratio = (rule as ItemRule).ratio;
  const height = ratio ? clamp(Math.round(width / ratio), least, layer.height - start.top) : Math.round(start.height * s);
  return { ...start, width, height };
}

/**
 * A placement's rule for one item, with the picture's shape it keeps (add-placement-pictures): `ratio` is the picture's
 * width over its height as shown, so the second side is worked out from the picture, never from the box's rounded sides,
 * and repeated resizes do not drift from its shape.
 */
export type ItemRule = PlacementRule & { ratio?: number };

/**
 * The rule for one item (add-placement-pictures, design decision 5): the placement's rule, keeping the picture's shape
 * when the item's box took it (`ratio`, its width over its height), so its handle and typed sizes keep that shape; else
 * as given.
 */
export function itemRule(rule: PlacementRule, ratio: number | undefined): ItemRule {
  return ratio !== undefined && ratio > 0 && Number.isFinite(ratio) ? { ...rule, keepShape: true, ratio } : rule;
}

/** Shown in the chosen item's group while its box keeps its picture's shape, and read with its width and height fields. */
export const keepShapeSentence = "Width and height keep the picture's shape.";

/** The place moved so its middle is at a tap, given in CSS pixels from the page's top-left corner, held inside. */
export function tappedAt(place: Place, x: number, y: number, scale: number, layer: Layer): Place {
  return {
    ...place,
    left: clamp(Math.round(x / scale - place.width / 2), 0, layer.width - place.width),
    top: clamp(Math.round(y / scale - place.height / 2), 0, layer.height - place.height),
  };
}

/** A pointer's position and time, in CSS pixels and milliseconds. */
export type PointerMark = { x: number; y: number; time: number };

/**
 * Whether a press is a tap: it moved less than 8 CSS pixels and was down less than 500 ms. A touch that lands while the
 * page is still scrolling (a scroll within 100 ms before it, `lastScroll`) is never a tap: it only stops the scroll.
 */
export function isTap(start: PointerMark, end: PointerMark, lastScroll?: number): boolean {
  if (lastScroll !== undefined && start.time - lastScroll < 100) return false;
  return Math.hypot(end.x - start.x, end.y - start.y) < 8 && end.time - start.time < 500;
}

/** The handle's target side, in CSS pixels. */
export const handleSide = 44;

/**
 * Where the handle's 44 by 44 target sits, its top-left corner in CSS pixels within the frame: centred on the box's
 * bottom-right corner, moved inward so it lies wholly inside the frame, never cut below 44 px.
 */
export function handleTarget(corner: { x: number; y: number }, frame: { width: number; height: number }): { left: number; top: number } {
  const half = handleSide / 2;
  return {
    // The far limit rounds down, so a frame of a fractional size never has the target reach past its edge.
    left: clamp(Math.round(corner.x - half), 0, Math.max(0, Math.floor(frame.width - handleSide))),
    top: clamp(Math.round(corner.y - half), 0, Math.max(0, Math.floor(frame.height - handleSide))),
  };
}

/** Which edge a box stopped at. */
export type Edge = 'left' | 'right' | 'top' | 'bottom';

const arrows: Readonly<Record<string, { dx: number; dy: number; edge: Edge }>> = {
  ArrowLeft: { dx: -1, dy: 0, edge: 'left' },
  ArrowRight: { dx: 1, dy: 0, edge: 'right' },
  ArrowUp: { dx: 0, dy: -1, edge: 'top' },
  ArrowDown: { dx: 0, dy: 1, edge: 'bottom' },
};

/** An arrow key's move: 1 mm, or 10 mm with Shift, held inside, with the edge it reached that way; null for any other key. */
export function stepped(place: Place, key: string, shift: boolean, layer: Layer): { place: Place; edge: Edge | null } | null {
  const arrow = Object.hasOwn(arrows, key) ? arrows[key] : undefined;
  if (!arrow) return null;
  const step = shift ? steps.large : steps.small;
  const left = clamp(place.left + arrow.dx * step, 0, layer.width - place.width);
  const top = clamp(place.top + arrow.dy * step, 0, layer.height - place.height);
  const at =
    (arrow.edge === 'left' && left === 0) ||
    (arrow.edge === 'top' && top === 0) ||
    (arrow.edge === 'right' && left === layer.width - place.width) ||
    (arrow.edge === 'bottom' && top === layer.height - place.height);
  return { place: { ...place, left, top }, edge: at ? arrow.edge : null };
}

/** Whether a page can take a box at all: both its sides at least the rule's smallest side. */
export function pageTakesBoxes(layer: Layer, rule: PlacementRule): boolean {
  return layer.width >= leastOf(rule) && layer.height >= leastOf(rule);
}

/**
 * A new item on `page`: the rule's starting size, cut to a smaller page, in the middle; or, when an item was already
 * added on that page (`last`), 10 mm down and right of it, held inside, and 10 mm up and left instead when holding it
 * inside would bring it back onto the last. Null on a page narrower or lower than the rule's smallest side.
 */
export function added(page: number, layer: Layer, rule: PlacementRule, last?: Place, kind?: string): Place | null {
  if (!pageTakesBoxes(layer, rule)) return null;
  const least = leastOf(rule);
  // A kind's own starting size when its rule gives one (add-placement-contents), else the placement's.
  const own = kind !== undefined && rule.kinds !== undefined && Object.hasOwn(rule.kinds, kind) ? rule.kinds[kind]?.initial : undefined;
  const initial = own ?? rule.initial;
  const width = Math.min(Math.max(Math.round(initial.width * 100), least), layer.width);
  const height = Math.min(Math.max(Math.round(initial.height * 100), least), layer.height);
  if (!last) return { page, left: Math.floor((layer.width - width) / 2), top: Math.floor((layer.height - height) / 2), width, height };
  const at = (by: number) => ({
    page,
    left: clamp(last.left + by, 0, layer.width - width),
    top: clamp(last.top + by, 0, layer.height - height),
    width,
    height,
  });
  const next = at(steps.large);
  return next.left === last.left && next.top === last.top ? at(-steps.large) : next;
}

/**
 * The painting order of the shown page's boxes, as a z-index for each in list order: smaller areas above larger ones,
 * so a small box on a larger one can be reached by finger, and the chosen box above all. The DOM and Tab order do not change.
 */
export function stackOrder(items: readonly Place[], chosen: number | null): number[] {
  const byArea = items.map((item, index) => ({ index, area: item.width * item.height })).sort((a, b) => b.area - a.area || a.index - b.index);
  const z = new Array<number>(items.length);
  byArea.forEach((entry, rank) => {
    z[entry.index] = rank + 1;
  });
  if (chosen !== null && chosen >= 0 && chosen < items.length) z[chosen] = items.length + 1;
  return z;
}

/** A typed field. */
export type Field = 'left' | 'top' | 'width' | 'height';

/** The range of whole hundredths that fits a field, for the chosen place on its page. */
export function fieldRange(field: Field, place: Place, layer: Layer, rule: PlacementRule): { from: Hundredths; to: Hundredths } {
  const least = leastOf(rule);
  if (field === 'left') return { from: 0, to: layer.width - place.width };
  if (field === 'top') return { from: 0, to: layer.height - place.height };
  if (!rule.keepShape) return field === 'width' ? { from: least, to: layer.width - place.left } : { from: least, to: layer.height - place.top };
  // Keeping the shape, a side's range is also bounded through the other side: the picture's shape when the item keeps one.
  const ratio = (rule as ItemRule).ratio ?? place.width / place.height;
  const maxW = Math.min(layer.width - place.left, (layer.height - place.top) * ratio);
  const minW = Math.max(least, least * ratio);
  if (field === 'width') return { from: Math.ceil(minW), to: Math.floor(maxW) };
  return { from: Math.ceil(minW / ratio), to: Math.floor(maxW / ratio) };
}

/** Tied to a field whose text is not a number. */
export const notANumber = 'Use a number, such as 25 or 25.5.';

/** Tied to a field whose number does not fit: the range that fits, in millimetres to one decimal, rounded inward. */
export function fieldRefused(from: Hundredths, to: Hundredths): string {
  // The smallest and largest tenth of a millimetre that, typed, would fit: exactly the values the field takes.
  const fits = (tenth: number) => {
    const value = hundredthsOf(tenth / 10);
    return value >= from && value <= to;
  };
  let lowTenths = Math.floor((from / perMm) * 10);
  while (!fits(lowTenths) && lowTenths * 10 < (to / perMm) * 100) lowTenths += 1;
  let highTenths = Math.ceil((to / perMm) * 10);
  while (!fits(highTenths) && highTenths > lowTenths) highTenths -= 1;
  const low = lowTenths / 10;
  const high = highTenths / 10;
  return `Use a number from ${low === 0 ? '0' : low.toFixed(1)} to ${high.toFixed(1)}.`;
}

/** A typed value taken: the place it gives, or the sentence for why it was refused. */
export function typedValue(field: Field, text: string, place: Place, layer: Layer, rule: PlacementRule): { place: Place } | { refused: string } {
  const mm = typedMm(text);
  if (mm === null) return { refused: notANumber };
  const range = fieldRange(field, place, layer, rule);
  const value = hundredthsOf(mm);
  if (value < range.from || value > range.to) return { refused: fieldRefused(range.from, range.to) };
  const ratio = (rule as ItemRule).ratio ?? place.width / place.height;
  if (rule.keepShape && field === 'width') return { place: { ...place, width: value, height: Math.round(value / ratio) } };
  if (rule.keepShape && field === 'height') return { place: { ...place, height: value, width: Math.round(value * ratio) } };
  return { place: { ...place, [field]: value } };
}

/**
 * The preview's CSS size and the pixel box asked of the worker: the column's width, narrower when `cssMaxHeight`
 * binds, in the page's shape; the box at the screen's pixel density, each side at most 2,048 and the whole at most
 * 4,000,000 pixels, each side at least 16. The worker fits the page inside the box, keeping its shape.
 */
export function previewBox(cssWidth: number, cssMaxHeight: number, dpr: number, page: { width: number; height: number }): { css: { width: number; height: number }; box: { width: number; height: number } } {
  const ratio = page.height / page.width;
  let width = Math.min(cssWidth, cssMaxHeight / ratio);
  let height = width * ratio;
  if (height > cssMaxHeight) height = cssMaxHeight;
  if (width === cssMaxHeight / ratio) height = cssMaxHeight;
  width = Math.max(1, width);
  height = Math.max(1, Math.min(height, cssMaxHeight));
  const density = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const pw = width * density;
  const ph = height * density;
  const shrink = Math.min(1, 2048 / pw, 2048 / ph, Math.sqrt(4_000_000 / (pw * ph)));
  const side = (value: number) => clamp(Math.floor(value * shrink), 16, 2048);
  return { css: { width, height }, box: { width: side(pw), height: side(ph) } };
}

// ---------------------------------------------------------------------------
// The shared words: drafts for the owner's text review (design.md "Draft words").

type ItemWords = Pick<PlacementOption, 'itemName' | 'itemsName'> & Partial<Pick<PlacementOption, 'itemWithArticle' | 'kinds'>>;
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** An item's number among the items of its kind, counting in the order added, from 1 (add-placement-contents). */
export function itemNumber(contents: readonly Pick<PlacedContent, 'kind'>[], index: number): number {
  const kind = contents[index]?.kind;
  let n = 0;
  for (let at = 0; at <= index && at < contents.length; at += 1) if (contents[at]?.kind === kind) n += 1;
  return n;
}

/**
 * The name and number an item is said by: with kinds and its content, its kind's name and its number within its kind
 * ("label", 2); else the placement's item name and its number among all items ("box", 3), as before.
 */
function itemCalled(option: ItemWords, index: number, contents?: readonly Pick<PlacedContent, 'kind'>[]): { name: string; n: number } {
  const kind = option.kinds && contents ? option.kinds.find((each) => each.value === contents[index]?.kind) : undefined;
  return kind && contents ? { name: kind.name, n: itemNumber(contents, index) } : { name: option.itemName, n: index + 1 };
}

/** The short name shown inside a box and leading its legend: "Label 2", "Box 3". */
export function shortName(option: ItemWords, index: number, contents?: readonly Pick<PlacedContent, 'kind'>[]): string {
  const { name, n } = itemCalled(option, index, contents);
  return `${capital(name)} ${groupedNumber(n)}`;
}

/** "Box 1 on page 3, 20 mm from the left, 240 mm from the top, 50 mm wide, 15 mm tall". `index` from 0, in the order added. */
export function boxName(option: ItemWords, index: number, place: Place, contents?: readonly Pick<PlacedContent, 'kind'>[]): string {
  return `${shortName(option, index, contents)} on page ${groupedNumber(place.page)}, ${mmWords(place.left)} mm from the left, ${mmWords(place.top)} mm from the top, ${mmWords(place.width)} mm wide, ${mmWords(place.height)} mm tall`;
}

/** The typed fields' legend: "Box 2 on page 3". */
export function legendFor(option: ItemWords, index: number, page: number, contents?: readonly Pick<PlacedContent, 'kind'>[]): string {
  return `${shortName(option, index, contents)} on page ${groupedNumber(page)}`;
}

/** The remove button, naming its item: "Remove box 2". */
export function removeLabel(option: ItemWords, index: number, contents?: readonly Pick<PlacedContent, 'kind'>[]): string {
  const { name, n } = itemCalled(option, index, contents);
  return `Remove ${name} ${groupedNumber(n)}`;
}

/** Said after removing: "Box 2 removed." */
export function removedSentence(option: ItemWords, index: number, contents?: readonly Pick<PlacedContent, 'kind'>[]): string {
  return `${shortName(option, index, contents)} removed.`;
}

/**
 * Whether a box's short name is shown inside it: only when the box as drawn is wider and taller than the label with its
 * padding (add-placement-contents, design decision 4), so a thin box is never covered or cut through its letters. A
 * label not yet measured (0 wide) is not shown.
 */
export function nameFits(box: { width: number; height: number }, label: { width: number; height: number }): boolean {
  return label.width > 0 && label.height > 0 && box.width > label.width && box.height > label.height;
}

const counted = (option: ItemWords, count: number) => `${groupedNumber(count)} ${count === 1 ? option.itemName : option.itemsName}`;

/** "No boxes placed yet." / "1 box on this page, 3 boxes in all." / "No boxes on this page, 3 boxes in all." */
export function countLine(option: ItemWords, onPage: number, inAll: number): string {
  if (inAll === 0) return `No ${option.itemsName} placed yet.`;
  const here = onPage === 0 ? `No ${option.itemsName}` : counted(option, onPage);
  return `${here} on this page, ${counted(option, inAll)} in all.`;
}

/** Tied to the add button at the most: "You can place up to 5 boxes." */
export function mostSentence(option: ItemWords, most: number): string {
  return most === 1 ? `You can place ${counted(option, 1)}.` : `You can place up to ${counted(option, most)}.`;
}

/** A page picture's name: "Page 4 of 500". */
export function pageName(page: number, total: number): string {
  return `Page ${groupedNumber(page)} of ${groupedNumber(total)}`;
}

/** Said after a page change: "Page 4 of 500." */
export function pageStatus(page: number, total: number): string {
  return `Page ${groupedNumber(page)} of ${groupedNumber(total)}.`;
}

/** Tied to the page field when its number is not a page: "Use a page number from 1 to 500." */
export function pageRefused(total: number): string {
  return `Use a page number from 1 to ${groupedNumber(total)}.`;
}

/** Said after a move that stopped at an edge: "At the left edge." */
export function edgeSentence(edge: Edge): string {
  return `At the ${edge} edge.`;
}

/** The preview's sentences in the blank paper box. */
export function previewWords(option: ItemWords, page: number, pages: number): { waiting: string; cannotShow: string; cannotRead: string } {
  return {
    waiting: `Getting page ${groupedNumber(page)} ready`,
    cannotShow: `This page could not be shown. You can still place the ${option.itemName} by typing where it goes.`,
    cannotRead: `This page cannot be read, so nothing can be placed on it. ${chooseAnother(pages)}`,
  };
}

/** What to do next when nothing can be placed on the shown page: another page, or, in a one-page file, another file. */
function chooseAnother(pages: number): string {
  return pages > 1 ? 'Choose another page.' : 'Choose another file.';
}

/**
 * Tied to the add button on a page smaller than the smallest box: the chosen kind's own words with their article, else
 * the placement's ("a box", "an image"), so no a/an rule is written in code (add-placement-contents). A draft for the owner.
 */
export function tooSmallSentence(option: Pick<PlacementOption, 'itemWithArticle'>, pages: number, kind?: Pick<PlacementKind, 'withArticle'>): string {
  return `This page is too small to place ${kind?.withArticle ?? option.itemWithArticle} on. ${chooseAnother(pages)}`;
}

/** The typed fields' labels. */
export const fieldLabels: Readonly<Record<Field, string>> = {
  left: 'From the left edge (mm)',
  top: 'From the top edge (mm)',
  width: 'Width (mm)',
  height: 'Height (mm)',
};

/** The page row's words. */
export const pageWords = { previous: 'Previous page', next: 'Next page', label: 'Page', of: (total: number) => `of ${groupedNumber(total)}` } as const;
