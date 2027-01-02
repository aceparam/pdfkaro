// What the page says when a job fails, and on the line above the bar while it
// runs. Plain functions over the registry's words, tested in Node.

import type { OfficeReason, Progress, TurnedAwayReason } from '../engines/types';
import type { DrawingOption, NewPasswordOption, PictureOption, PlacementOption, TextOption, ToolWidgetWords } from '../tools/registry';
import { fileCount, formatSize, number, progressLine } from './format';
import { chosenPicture, shownOptions, type Choices } from './options';
import type { FailureKind, PictureEntry } from './state';
import { tooManyPicturesSentence, zipLimitSentence } from './zip-limits';

const shared: Record<'memory' | 'engine-load' | 'engine', string> = {
  memory: 'Your browser ran out of memory. Try fewer or smaller files.',
  'engine-load': 'The tool could not be loaded. Check your connection and try again.',
  engine: 'Something went wrong. Try again.',
};

/**
 * What the page says when the page placer's own code could not be fetched (add-page-placement, stage 2 round 2, U5). The
 * code is asked for once per page load and the browser keeps a failed import, so trying again on this page cannot help:
 * the visitor is told to reload, and no button is offered. The published engine-load words stay as they are. A draft for
 * the owner's text review.
 */
export const placerLoadSentence = 'The tool could not be loaded. Check your connection, then reload this page and choose your file again.';

/** What the page says when a new file would grow far past what drawing on it adds (stamp.ts's `OutputLimit`). */
export const outputLimitSentence = 'The new file would be far larger than expected, so it was not made. The file may be damaged. Try another copy of it.';

/**
 * What the page says when a page could not be placed on its new paper safely (pages.ts's `UnsafePage`). Only a crafted
 * file reaches it, so it fails the same on a computer: its own advice. Resize pages is the only tool that raises it, so
 * it names resizing; a later tool that places pages gives its own words.
 */
export const unsafePageSentence = 'A page of this file could not be resized, so no new file was made. The file may be damaged. Try another copy of it.';

/**
 * What the page says when page `page`'s drawing instructions are too large to work on here (content.ts's or
 * thumbnail.ts's `PageTooLarge`): Grayscale PDF converts, Repair PDF repairs (`action`, the tool's `pageTooLargeAction`;
 * every tool that can stop with it names its own, which the registry test checks, so the neutral default is never
 * shown). A genuine dense map or drawing can reach it, so it names deleting the page or splitting the file, not damage.
 * The number is the only thing from the file in it. With no page (PDF.js's bounds passed while opening the file, before
 * any page was asked for), it names no page to delete and asks for the file to be split instead.
 */
export function pageTooLargeSentence(page?: number, action = 'work on'): string {
  if (page !== undefined && Number.isSafeInteger(page) && page >= 1) {
    return `Page ${number(page)} has too much drawing on it to ${action} here. Delete that page, or split the file, and ${action} the rest.`;
  }
  return `A page of this file has too much drawing on it to ${action} here. Split the file, and ${action} the parts one at a time.`;
}

/**
 * What the page says when a repaired file would still fail qpdf's check (Repair PDF's `RepairFailed`). Going back to
 * the file can only fail again, so the failure offers "Choose another file". One wording for "another copy", as in
 * Repair PDF's damaged notice.
 */
export const tooDamagedSentence = 'This file is too damaged to repair. If you have another copy of the file, try that one.';

/** What the page says when the job found a file damaged but the page cannot tell which (never expected: the worker sends its number). */
export const fileDamagedSentence = 'One of the files is damaged and cannot be read. Go back to your files and try them one at a time.';

/** What the page says when a job's files together pass the shared decoding budget (WebP and TIFF to PDF). */
export const overBudgetSentence = 'These files would take this tool past what it can convert in one go. Convert fewer files at a time.';

/** The words for an output past what a tool makes at once, for a tool with none of its own (never expected: the registry test requires them). */
export const outputTooLargeWords = { problem: 'The new file would be too large', advice: 'Try a smaller file.' };

/**
 * A limit in the site's size words, given whole when it is a whole number of GB or MB: 1 GiB is "1 GB" (not "1,024 MB"),
 * 256 MiB "256 MB" (not "256.0 MB").
 */
function limitSize(bytes: number): string {
  const gb = bytes / 1024 ** 3;
  if (Number.isInteger(gb) && gb >= 1) return `${number(gb)} GB`;
  const mb = bytes / (1024 * 1024);
  return Number.isInteger(mb) && mb >= 1 ? `${number(mb)} MB` : formatSize(bytes);
}

/**
 * What the page says when a job's output would pass what the tool makes at once (zip-limits.ts's `OutputTooLarge`): one
 * shared template filled with the tool's own words (`outputTooLarge`), as `pageTooLargeSentence` is. With `limit` (the
 * size stop, in bytes): "<problem>, more than the 256 MB this tool makes at once. <advice>". Without (the work stop, which
 * can come well before that size is held): "<problem> at once. <advice>". The limit is the only number in it.
 */
export function outputTooLargeSentence(limit: number | undefined, words: { problem: string; advice: string } = outputTooLargeWords): string {
  const sized = limit !== undefined && Number.isSafeInteger(limit) && limit >= 1;
  return sized ? `${words.problem}, more than the ${limitSize(limit)} this tool makes at once. ${words.advice}` : `${words.problem} at once. ${words.advice}`;
}

/** What the page says when the engine refuses a text, for a tool with no words of its own for it. */
export const textRefusedSentence = 'The text could not be used. Check it and try again.';

/** What the page says when the engine refuses a drawing, for a tool with no words of its own for it. */
export const drawingRefusedSentence = 'The drawing could not be used. Clear it and draw again.';

/** What the page says when the engine refuses a picture, for a tool with no words of its own for it. */
export const pictureRefusedSentence = 'The picture could not be used. Choose another picture.';

/** What the page says when the engine refuses a new password, for a tool with no words of its own for it. It never holds the password. */
export const passwordRefusedSentence = 'The password could not be used. Go back to your file and type it again.';

/** What the page says when a form engine refuses the job's answers (`AnswerRefused`). It holds nothing of any answer. A draft for the owner. */
export const answerRefusedSentence = 'An answer could not be used. Go back to your file and check the fields.';

/** The step after "… is too large to place on these pages.", for a tool with no words of its own for it. */
export const pictureTooLargeAdvice = 'Choose a smaller picture.';

/**
 * When an engine refuses a placement the page sent (add-page-placement): fixed words built from the item's name, never a
 * page size or a value sent. A draft for the owner's text review. Written here, not in src/widget/placement.ts, so the
 * placer's lazy chunk is not pulled into the workspace for it.
 */
export function placementRefusedSentence(itemName: string): string {
  return `Where the ${itemName} goes could not be used. Go back to your file and place it again.`;
}

/**
 * The one sentence for a failure: what happened, and the one thing to try, in the tool's own words where it has them.
 * `pictures` (the state's) names the chosen picture when the engine finds it too large; the worker's error carries nothing of it.
 * `page` (the state's `failedPage`) is the page a `page-too-large` failure names; `limit` (`failedLimit`) the size an
 * `output-too-large` failure names, null for the work stop. `listed` is the names of the files listed: with one, an
 * `over-budget` failure names it, in a tool with too-large words.
 */
export function failureSentence(
  kind: FailureKind,
  words: Pick<ToolWidgetWords, 'memoryAdvice' | 'zipLimitAdvice' | 'options' | 'pageTooLargeAction' | 'outputTooLarge' | 'tooLarge'>,
  choices: Choices = {},
  pictures: Readonly<Record<string, PictureEntry>> = {},
  page: number | null = null,
  limit: number | null = null,
  listed: readonly string[] = [],
): string {
  if (kind === 'too-many-files' || kind === 'zip-too-large') {
    return zipLimitSentence(kind === 'too-many-files' ? 'files' : 'bytes', words.zipLimitAdvice ?? 'Try a smaller job.');
  }
  // PDF to JPG and PDF to PNG stop at maxOutputBytes (zip-limits.ts), so the tab is not ended.
  if (kind === 'too-many-pictures') return tooManyPicturesSentence();
  // Only a broken or crafted file reaches the drawing step's budget, so it fails the same on a computer: its own advice.
  if (kind === 'output-limit') return outputLimitSentence;
  if (kind === 'unsafe-page') return unsafePageSentence;
  // The worker sends the page with this kind; without one (never expected), the sentence names no page.
  if (kind === 'page-too-large') return pageTooLargeSentence(page ?? undefined, words.pageTooLargeAction);
  if (kind === 'too-damaged') return tooDamagedSentence;
  // One file listed, in a tool with too-large words: the file named, in the same words as its reading refusal (bound-png-embedding).
  if (kind === 'over-budget') {
    const own = words.tooLarge;
    return listed.length === 1 && own?.work && own.workAloneAdvice ? `${listed[0]} ${own.work} ${own.workAloneAdvice}` : overBudgetSentence;
  }
  if (kind === 'file-damaged') return fileDamagedSentence;
  if (kind === 'output-too-large') return outputTooLargeSentence(limit ?? undefined, words.outputTooLarge);
  if (kind === 'answer-refused') return answerRefusedSentence;
  // A placement the engine refused: the first shown placement's own words, else fixed words built from its item's name.
  if (kind === 'placement-refused') {
    const placement = shownOptions(words.options, choices).find((option): option is PlacementOption => option.kind === 'placement');
    return placement?.refusedSentence ?? placementRefusedSentence(placement?.itemName ?? 'item');
  }
  // The page should never send a text the engine refuses; if the two disagree, the first shown text's own words, else the shared ones.
  // A hidden text is never sent, so its words never apply (shownOptions decides what is shown, in one place).
  if (kind === 'text-refused') {
    const text = shownOptions(words.options, choices).find((option): option is TextOption => option.kind === 'text');
    return text?.refusedSentence ?? textRefusedSentence;
  }
  // The same for a drawing: the first shown drawing's own words, else the shared ones.
  if (kind === 'drawing-refused') {
    const drawing = shownOptions(words.options, choices).find((option): option is DrawingOption => option.kind === 'drawing');
    return drawing?.refusedSentence ?? drawingRefusedSentence;
  }
  // The same for a picture: the first shown picture's own words, else the shared ones.
  if (kind === 'picture-refused') {
    const picture = shownOptions(words.options, choices).find((option): option is PictureOption => option.kind === 'picture');
    return picture?.refusedSentence ?? pictureRefusedSentence;
  }
  // The same for a new password: the first shown new password's own words, else the shared ones. Never the password itself.
  if (kind === 'password-refused') {
    const password = shownOptions(words.options, choices).find((option): option is NewPasswordOption => option.kind === 'new-password');
    return password?.refusedSentence ?? passwordRefusedSentence;
  }
  // The picture alone would pass the new file's size budget: named with its size from the page's own state.
  if (kind === 'picture-too-large') {
    const shown = shownOptions(words.options, choices).filter((option): option is PictureOption => option.kind === 'picture');
    const option = shown.find((each) => chosenPicture(each, pictures) !== undefined) ?? shown[0];
    const entry = option ? chosenPicture(option, pictures) : undefined;
    const advice = option?.tooLargeAdvice ?? pictureTooLargeAdvice;
    const said = entry ? `${entry.name} (${formatSize(entry.size)})` : 'The picture';
    return `${said} is too large to place on these pages. ${advice}`;
  }
  if (kind === 'memory' && words.memoryAdvice) return `Your browser ran out of memory. ${words.memoryAdvice}`;
  return shared[kind];
}

/** The line above the bar while a job runs. A tool that gives several files counts its parts once they come, not the file it was given. */
export function workingLine(progress: Progress | null, words: Pick<ToolWidgetWords, 'writingLabel' | 'outputs'>, listed: number): string {
  if (progress) return progressLine(progress, words.writingLabel);
  return words.outputs === 'several' ? 'Starting' : `Starting on ${fileCount(listed)}`;
}

/**
 * What the page says about files turned away for being of the wrong type, with the tool's advice said once after them.
 * `heic` marks, file by file beside `names` (never by name, as two files can share one), the files known as HEIC by their first bytes: for a tool with HEIC words, they are said
 * first, one sentence each, then the HEIC advice once (for one or several), then the ordinary sentences and advice.
 * A tool without HEIC words says every name the ordinary way, as before.
 */
export function refusedSentence(
  names: readonly string[],
  words: Pick<ToolWidgetWords, 'acceptsName' | 'refusedAdvice' | 'heicRefusal'>,
  heic: readonly boolean[] = [],
): string {
  if (names.length === 0) return '';
  const heicWords = words.heicRefusal;
  const heicNames = heicWords ? names.filter((_, index) => heic[index] === true) : [];
  const others = heicWords ? names.filter((_, index) => heic[index] !== true) : names;
  const lines: string[] = [];
  if (heicWords && heicNames.length > 0) {
    lines.push(...heicNames.map((name) => `${name} ${heicWords.sentence}`), heicNames.length === 1 ? heicWords.adviceOne : heicWords.adviceMany);
  }
  if (others.length > 0) {
    lines.push(...others.map((name) => `${name} is not ${words.acceptsName}, so it was not added.`), ...(words.refusedAdvice ? [words.refusedAdvice] : []));
  }
  return lines.join(' ');
}

/** Why a file is too large to convert: a page past its bounds, its own work past the budget, the listed files' shared budget, or too many pixels to decode. */
export type TooLargeReason =
  | { reason: 'page'; width: number; height: number; limit: 'side' }
  | { reason: 'page'; width: number; height: number; limit: 'memory'; bytes: number }
  | { reason: 'work' }
  | { reason: 'shared' }
  | { reason: 'pixels'; pixels: number };

/**
 * The heading, advice, row words and announcement for a file too large to convert, from the tool's `tooLarge` words.
 * Sizes are said in pixels. Only a tool whose engine declares `too-large` reaches it, and it has the words (the
 * registry test); without them (never expected) the shared words for a file that cannot be read are used.
 */
export function tooLargeNotice(
  name: string,
  why: TooLargeReason,
  words: Pick<ToolWidgetWords, 'tooLarge'>,
): { heading: string; advice?: string; row: string; announcement: string } {
  const own = words.tooLarge;
  // A tool's words may give only some reasons (Image to PDF gives only `work`); a reason with none gets the shared words (never expected).
  const cannot = () => {
    const heading = `${name} is saved in a way this tool cannot read.`;
    return { heading, row: 'Saved in a way this tool cannot read', announcement: heading };
  };
  if (!own) return cannot();
  let heading: string;
  let advice: string;
  if (why.reason === 'page') {
    if (!own.pageSide || !own.pageMemory || !own.pageAdvice) return cannot();
    const page = `${name} has a page of ${number(why.width)} by ${number(why.height)} pixels`;
    // The page's own memory in the site's size words (format.ts: 1,024-based MB), beside the limit (stage 2 round 2).
    heading = why.limit === 'side' ? `${page}. ${own.pageSide}` : `${page}, which would take about ${formatSize(why.bytes)} of memory. ${own.pageMemory}`;
    advice = own.pageAdvice;
  } else if (why.reason === 'pixels') {
    if (!own.pixelsLimit || !own.pixelsAdvice) return cannot();
    heading = `${name} has ${millionsOver(why.pixels)} million pixels. ${own.pixelsLimit}`;
    advice = own.pixelsAdvice;
  } else {
    const chosen = why.reason === 'shared' ? own.workSharedAdvice : own.workAloneAdvice;
    if (!chosen) return cannot();
    heading = `${name} ${own.work}`;
    advice = chosen;
  }
  return { heading, advice, row: own.row, announcement: `${heading} ${advice}` };
}

/**
 * A refused picture's pixels in millions: rounded down, but below 101 million given to a tenth, rounded up, so a picture
 * just over the 100 million limit never reads "100 million" (stage 2, code C4).
 */
function millionsOver(pixels: number): string {
  if (pixels >= 101_000_000) return number(Math.floor(pixels / 1_000_000));
  const tenths = Math.ceil(pixels / 100_000);
  return tenths % 10 === 0 ? number(tenths / 10) : (tenths / 10).toFixed(1);
}

/** The heading, advice, row words and announcement for a picture this browser cannot decode in its worker. */
export function browserNotice(name: string, words: Pick<ToolWidgetWords, 'browserCannot'>): { heading: string; advice?: string; row: string; announcement: string } {
  const own = words.browserCannot;
  if (!own) {
    const heading = `${name} is saved in a way this tool cannot read.`;
    return { heading, row: 'Saved in a way this tool cannot read', announcement: heading };
  }
  const heading = `${name} ${own.heading}`;
  return { heading, advice: own.advice, row: own.row, announcement: `${heading} ${own.advice}` };
}

/**
 * What the damaged notice says before its link to Repair PDF, until files can be handed over between tools in memory
 * (the owner's decision of 28 Nov 2026, "Plain link now"), and the link's words.
 */
export const repairSentence = 'Repair PDF may be able to recover it. On that page, choose the file again.';
export const repairLinkLabel = 'Go to Repair PDF';

/**
 * The draft words for a PDF too large inside to check its page tree (fix-page-tree-counts, design decision 6), for the
 * owner's text review: the heading after the file's name, the shared advice, and the file row. A form tool gives its own
 * advice instead (`formFields.treeAdvice`), as printing to a new PDF removes the fields it is there to fill. They give
 * no limit and no size (owner, 7 Dec 2026, "Accept").
 */
export const treeHeading = 'has too many parts inside for this tool to check.';
export const treeAdvice = 'Open it in a PDF reader, print it to a new PDF, and choose the new file.';
export const treeRow = 'Too many parts to check';

/** A tool's `unsupportedHeading` ("has form fields … flatten.") as a row's words: capitalised, with no full stop and no leading "is". */
export const rowWords = (heading: string) => {
  const words = heading.replace(/^is /, '').replace(/\.$/, '');
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
};

/**
 * What an unreadable file's row says beside its name when the tool cannot read it (status `unsupported`): the shared
 * words for a PDF too large inside to check its page tree (fix-page-tree-counts), in place of the tool's own; a
 * browser that cannot decode it, in the tool's words; a tool that reads such a file but will not work on it, its
 * heading's words as a row (Flatten PDF); otherwise the shared words.
 */
export function unsupportedRow(file: { tooManyParts?: true; office?: OfficeReason; browser?: true; characters?: object }, own: { unsupportedHeading?: string; browserCannot?: string; office?: ToolWidgetWords['office'] }): string {
  const office = file.office && own.office?.[file.office];
  if (office) return rowWords(office.heading);
  if (file.tooManyParts) return treeRow;
  if (file.characters) return 'Holds characters this tool cannot write yet';
  if (file.browser && own.browserCannot) return own.browserCannot;
  return own.unsupportedHeading ? rowWords(own.unsupportedHeading) : 'Saved in a way this tool cannot read';
}

/** The heading and advice for an Office file or web page a converter turns away (add-office-to-pdf): the tool's own words for the reason, or undefined when it has none. */
export function officeNotice(name: string, reason: OfficeReason, words: Pick<ToolWidgetWords, 'office'>): { heading: string; advice: string; announcement: string } | undefined {
  const own = words.office?.[reason];
  return own && { heading: `${name} ${own.heading}`, advice: own.advice, announcement: `${name} ${own.heading} ${own.advice}` };
}

/**
 * The heading and advice for a text file holding characters the tool cannot write (add-text-tools): the first few named,
 * each as itself when it can be seen on its own, else by its number, and how many more kinds there are.
 */
export function charactersNotice(name: string, found: { points: number[]; more: number }, words: Pick<ToolWidgetWords, 'unsupportedAdvice'>): { heading: string; advice?: string; announcement: string } {
  // Kept apart from the sentence, so a right-to-left letter does not turn it round.
  const named = found.points.map((point) => {
    const character = String.fromCodePoint(point);
    return /^[\p{L}\p{N}\p{P}\p{S}]$/u.test(character) ? `\u2068${character}\u2069` : `U+${point.toString(16).toUpperCase().padStart(4, '0')}`;
  });
  if (found.more > 0) named.push(`${number(found.more)} more`);
  const last = named.pop()!;
  const heading = `${name} holds characters this tool cannot write yet: ${named.length > 0 ? `${named.join(', ')} and ` : ''}${last}.`;
  const advice = words.unsupportedAdvice;
  return { heading, ...(advice ? { advice } : {}), announcement: [heading, advice].filter(Boolean).join(' ') };
}

/**
 * The heading, the one thing to try, and the words a screen reader hears, for a file that cannot be read:
 * damaged, or saved in a way the tool cannot read. The advice is the tool's own, from the registry; a tool
 * with none (the PDF tools) says the heading alone, as it always did. `repair` is true when the notice links to
 * Repair PDF (a damaged file, on a tool given its address): the sentence before the link is said last. `tree` is true
 * for a PDF too large inside to check (the `too-many-parts` reason): the shared heading and advice replace the tool's
 * own unsupported words, a form tool's `treeAdvice` replaces the advice, and there is no Repair link.
 */
export function unreadableNotice(
  name: string,
  status: 'damaged' | 'unsupported',
  words: Pick<ToolWidgetWords, 'damagedAdvice' | 'damagedHeading' | 'unsupportedAdvice' | 'unsupportedHeading' | 'formFields'>,
  repair = false,
  turnedAway?: TurnedAwayReason,
  tree = false,
): { heading: string; advice?: string; repair?: string; announcement: string } {
  if (status === 'unsupported' && tree) {
    const treeHeadingText = `${name} ${treeHeading}`;
    const advice = words.formFields?.treeAdvice ?? treeAdvice;
    return { heading: treeHeadingText, advice, announcement: `${treeHeadingText} ${advice}` };
  }
  const heading =
    status === 'damaged' ? `${name} ${words.damagedHeading ?? 'is damaged and cannot be read.'}` : `${name} ${words.unsupportedHeading ?? 'is saved in a way this tool cannot read.'}`;
  // A form tool that turned the file away for a named reason gives that reason's own advice (add-form-fields).
  const ownAdvice = status === 'unsupported' && turnedAway && words.formFields && Object.hasOwn(words.formFields.turnedAway, turnedAway) ? words.formFields.turnedAway[turnedAway] : undefined;
  const advice = status === 'damaged' ? words.damagedAdvice : (ownAdvice ?? words.unsupportedAdvice);
  const linked = repair && status === 'damaged' ? repairSentence : undefined;
  const announcement = [heading, advice, linked].filter(Boolean).join(' ');
  return { heading, ...(advice ? { advice } : {}), ...(linked ? { repair: linked } : {}), announcement };
}

/** The heading of the notice for a very large picture, with its pixels in millions, rounded down: "huge.png has 256 million pixels". */
export function pixelsHeading(name: string, pixels: number): string {
  return `${name} has ${number(Math.floor(pixels / 1_000_000))} million pixels`;
}

/** What the notice for a very large picture says under its heading. */
export const pixelsAdvice = 'Converting it may be slow, and a phone may run out of memory. You can still go ahead.';
