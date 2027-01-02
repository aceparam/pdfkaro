// The one place a tool is declared. Pages, the home page list, related
// links, the group hub pages and the sitemap are all generated from this file.
// Data and types only: no logic here.
//
// Keep every import an `import type` line, and use no syntax that Node's type
// stripping refuses (such as `enum`): scripts/check-seo.mjs imports this file
// straight into Node, with no build step, to read the registry with its own code.

import type { CatalogueSlug } from './catalogue';
import type { NamedExtension } from '../widget/format';
import type { LeftReason, OfficeReason, TurnedAwayReason } from '../engines/types';

export type GroupId = 'organise' | 'smaller' | 'to-pdf' | 'from-pdf' | 'edit' | 'protect' | 'read';

/** The address of a group's hub page, at the site root. A published address never changes. */
export type HubSlug = 'organise-pages' | 'make-smaller-and-fix' | 'convert-to-pdf' | 'convert-from-pdf' | 'edit-and-sign' | 'protect' | 'read-and-check';

export type Group = {
  id: GroupId;
  /** The group's link on the home page, and the h1 of its hub page. */
  name: string;
  /** The few words under the group's link on the home page: what its published tools do, and nothing about where files go. Never a held tool's job: there is no launch version. */
  intro: string;
  /** The hub page's address. Declared, not derived, so renaming a group never moves it. */
  slug: HubSlug;
  /** The hub page's title tag: under 60 characters, ending with the brand. */
  title: string;
  /** The hub page's meta description, under 155 characters. */
  description: string;
  /** The one sentence under the hub page's h1. */
  sentence: string;
  /**
   * True when the title, sentence or description says where files go (the device, the browser,
   * uploads). The registry test then requires every published tool in the group to run in the browser.
   */
  claimsDevice: boolean;
  /**
   * The hub words while any of this group's tools is held back from the build (hold-phase-2-tools): they name only what
   * its published tools do. Required for a group with at least one held and one published tool; checked like the
   * group's own words by tests/unit/registry.test.ts.
   */
  launchWords?: { title: string; description: string; sentence: string };
};

/** One URL that a tool serves. Most tools have one; some have several. */
export type ToolPage = {
  /** The URL, at the site root. A published slug never changes. */
  slug: CatalogueSlug;
  /** Link text in lists. */
  name: string;
  /** One line for lists. */
  summary: string;
  /** Title tag: the job first, then the brand, under 60 characters. */
  title: string;
  /** Meta description, under 155 characters. */
  description: string;
  /** The one h1 on the page. */
  heading: string;
  /** What the tool does and where the file goes. */
  sentence: string;
  /** File types this URL accepts, when they differ from the tool's own list. */
  accepts?: string[];
  /** Options already chosen when this URL opens, such as a target size. Engine options only; the engine checks them. */
  preset?: Record<string, string | number | boolean>;
  /**
   * Widget words this URL says differently from the tool's, such as the main button of a
   * page whose preset sets the result's format. Only these keys; `pageWords` in queries.ts merges them.
   */
  words?: PageWords;
};

/** The widget words a page may say differently from its tool's. */
export type PageWords = Partial<Pick<ToolWidgetWords, 'pickerLabel' | 'tooFewFiles' | 'actionLabel' | 'resultNotes' | 'outputExtension'>>;

/**
 * When an option is shown: only while the earlier choice `key` of the same tool holds `value`, or one of several values.
 * The registry test checks that `key` is a choice listed earlier with no condition of its own,
 * that every `value` is one of its values, and that a tool's first option has none.
 */
export type OptionCondition = { key: string; value: string | readonly string[] };

/**
 * A choice of one value from several, drawn as radio buttons. The values each tool accepts are
 * also written in src/widget/option-values.ts, which its engine reads; the registry test checks
 * the two lists are the same.
 */
export type ChoiceOption = {
  kind: 'choice';
  /** The key the engine receives: `position`. No page preset of the tool uses it. */
  key: string;
  /** The group's visible name: "Where the numbers go". */
  legend: string;
  /** The values, in the order shown, each with its label. */
  choices: { value: string; label: string }[];
  /** The value chosen at first, with which the main button works. */
  initial: string;
  /** Shown only while the earlier choice `key` holds `value` (src/widget/options.ts). Left out, always shown. */
  when?: OptionCondition;
};

/**
 * A typed text, one line. It is the job's input: it starts empty, and the main button waits until
 * it holds text. Its most characters and character rule are written once, in
 * src/widget/option-values.ts (`optionTexts`), by tool id and key; the registry holds only its words.
 */
export type TextOption = {
  kind: 'text';
  /** The key the engine receives: `text`. No page preset of the tool uses it. */
  key: string;
  /** The field's visible label: "Watermark text". */
  label: string;
  /** Under the field, read with it: what it takes. "Up to 50 characters, on one line. Use letters from English and other Western European languages, numbers and common marks." */
  hint: string;
  /** Tied to the main button while the field holds no text: "Type the watermark text first." */
  emptySentence: string;
  /** When the engine refuses the text. Left out: "The text could not be used. Check it and try again." */
  refusedSentence?: string;
  /**
   * Said after every refused-characters sentence, whether letters are named or not: the tool's way forward for a
   * text in another script. Sign PDF: "To use other letters, choose “Draw it” or “Use a picture of it” above."
   * Left out, the sentence stands alone (Watermark).
   */
  charactersAdvice?: string;
  /** Shown only while the earlier choice `key` holds `value` (src/widget/options.ts). Left out, always shown. */
  when?: OptionCondition;
};

/**
 * A drawing on a pad, with a finger, a mouse or a pen. It is the job's input: it starts empty, and the
 * main button waits until something is drawn. It needs a pointer, so it is never a tool's first option
 * (the registry test), and its hint names the tool's way to do the job without drawing. Its limits are
 * written once, in src/widget/option-values.ts (`optionDrawings`); the registry holds only its words.
 */
export type DrawingOption = {
  kind: 'drawing';
  /** The key the engine receives: `drawing`. No page preset of the tool uses it. */
  key: string;
  /** Above the box, naming it: "Draw your signature". */
  label: string;
  /** Under the box, describing it: how to draw, and the way to do the job without drawing. */
  hint: string;
  /** The button that empties the box: "Clear the drawing". */
  clearLabel: string;
  /** Tied to the main button while nothing is drawn: "Draw your signature first." */
  emptySentence: string;
  /** When the engine refuses the drawing. Left out: "The drawing could not be used. Clear it and draw again." */
  refusedSentence?: string;
  /** Shown only while the earlier choice `key` holds `value` (src/widget/options.ts). Left out, always shown. */
  when?: OptionCondition;
};

/**
 * One picture the visitor chooses beside the tool's file, such as a picture of a signature. It is the
 * job's input: the main button waits until one is chosen and read. Its types and notice sizes are written
 * once, in src/widget/option-values.ts (`optionPictures`); the registry holds only its words. The picture
 * is not shown: a line names it with its size.
 */
export type PictureOption = {
  kind: 'picture';
  /** The key the engine receives the picture's bytes under: `picture`. No page preset of the tool uses it. */
  key: string;
  /** Above the button, naming the field: "Picture of your signature". */
  label: string;
  /** The button before a pick: "Choose a picture". */
  pickLabel: string;
  /** The button once a picture is chosen: "Choose another picture". */
  againLabel: string;
  /** Under the button, read with it: what it takes and the notice sizes. A size in MB it names is the notice size. */
  hint: string;
  /** What a picture of the wrong type is not: "a JPG or PNG picture", as in "notes.png is not a JPG or PNG picture, so it was not used." */
  acceptsName: string;
  /** Tied to the main button while none is chosen: "Choose a picture of your signature first." */
  emptySentence: string;
  /** When the engine refuses the picture. Left out: "The picture could not be used. Choose another picture." */
  refusedSentence?: string;
  /**
   * The notice's text for a picture over the tool's notice sizes. Left out: "A picture this large makes the new
   * file larger, and a phone may run out of memory. Crop it to the signature, or save a smaller copy. You can still go ahead."
   */
  largeAdvice?: string;
  /** Said after "photo.jpg (24.6 MB) is too large to place on these pages." Left out: "Choose a smaller picture." */
  tooLargeAdvice?: string;
  /**
   * The picture option's own words for a picture past the tool's work budget (fix-sign-picture-budget), said after its
   * name and file size: "bomb.png (10.0 MB) would take too much work to unpack (more than this tool's 512 MB for one
   * picture). …". Its "N MB" is the budget (`pictureWorkLimit`, the registry test). Not the failure kind's words of the
   * same name in src/widget/failures.ts (`overBudgetSentence`, for WebP and TIFF to PDF's job budget).
   */
  overBudgetSentence: string;
  /** Shown only while the earlier choice `key` holds `value` (src/widget/options.ts). Left out, always shown. */
  when?: OptionCondition;
};

/**
 * A password the visitor sets, typed twice in two hidden fields. It is the job's input: both start empty, and the
 * main button waits until both hold the same password its rule takes. Its most characters and character rule are
 * written once, in src/widget/option-values.ts (`optionPasswords`); the registry holds only its words. Its value is
 * never held in the widget's state.
 */
export type NewPasswordOption = {
  kind: 'new-password';
  /** The key the engine receives: Protect's is `newPassword`, never `password`, one letter from the worker's `passwords`. No page preset uses it. */
  key: string;
  /** The first field's label: "New password". */
  label: string;
  /** The second field's label: "Type the new password again". */
  againLabel: string;
  /** Under the first field, read with it, before the fixed note: what it takes. Ends with the rule's own words. */
  hint: string;
  /** Tied to the main button while the first field is empty: "Type a password first." */
  emptySentence: string;
  /** Tied to the main button while the second field is empty or part-typed: "Type the password again to check it." */
  againSentence: string;
  /** When the engine refuses the password. Left out: "The password could not be used. Go back to your file and type it again." */
  refusedSentence?: string;
  /** Shown only while the earlier choice `key` holds `value` (src/widget/options.ts). Left out, always shown. */
  when?: OptionCondition;
};

/**
 * One kind of item a placement offers (add-placement-contents): words only. Whether it holds words, their limit and
 * character rule, and its own starting size are written once in src/widget/option-values.ts, inside the placement's
 * line in `optionPlacements` (`PlacementKindRule`), by `value`.
 */
export type PlacementKind = {
  /** The value sent in each item's content: 'text', 'whiteout'. A lower-case word, unique in the placement. */
  value: string;
  /** One item of this kind, lower case: "text", "whiteout". Its number among items of its kind is added: "Text 2". */
  name: string;
  /** Several, lower case: "texts". */
  names: string;
  /** One, with its article, for a sentence that names one: "a text", "an image". */
  withArticle: string;
  /** The drop-down's words for this kind: "Text". */
  option: string;
  /** Present exactly when the kind's rule holds a text: the chosen item's text field's label and hint. */
  text?: { label: string; hint: string };
  /**
   * A fixed sentence shown in the chosen item's group, under its legend, whenever an item of this kind is chosen, and
   * tied to its box's description (owner, 6 Dec 2026, "Add the sentence"). Words only; never a pop-up, never said by
   * the status region.
   */
  note?: string;
  /**
   * Present exactly when the kind's rule holds a picture rule (add-placement-pictures): the chosen item's picture field's
   * words. Never beside `text`: a kind holds words or a picture.
   */
  picture?: {
    /** Above the button, naming the field: "Picture". */
    label: string;
    /** The button before a pick: "Choose a picture". */
    pickLabel: string;
    /** The button once a picture is chosen: "Choose another picture". */
    againLabel: string;
    /** Under the button, read with it: what it takes and the notice sizes. A size in MB it names is the notice size. */
    hint: string;
    /** What a picture of the wrong type is not: "a JPG or PNG picture". */
    acceptsName: string;
    /** The notice's advice for one picture over the kind's notice sizes. Left out, the shared words. */
    largeAdvice?: string;
  };
};

/**
 * Items placed on the pages of the tool's one PDF, each a box on one page (add-page-placement). It is the job's input:
 * it starts empty, and the main button waits until an item is placed. Its limits are written once, in
 * src/widget/option-values.ts (`optionPlacements`); the registry holds only its words. It works by keyboard and screen
 * reader alone, so it may be a tool's first option. The shared words every placement says (the page row, the typed
 * fields, the box names, the remove button) are written once in src/widget/placement.ts.
 */
export type PlacementOption = {
  kind: 'placement';
  /** The key the engine receives: `places`. No page preset of the tool uses it. */
  key: string;
  /** Names the placement's group: "Where to put the text". */
  label: string;
  /** Between the label and the page row, as a text's sentence sits: how to place, and the keyboard way. */
  hint: string;
  /** One item, lower case, in a box's name, the remove button and sentences: "box", "text box", "signature". */
  itemName: string;
  /** Several items, lower case, for the count line: "boxes", "text boxes", "signatures". */
  itemsName: string;
  /** The add button: "Add a box on this page". */
  addLabel: string;
  /** Tied to the main button while nothing is placed: "Add a box first." */
  emptySentence: string;
  /** When the engine refuses the placement. Left out: "Where the <itemName> goes could not be used. Go back to your file and place it again." */
  refusedSentence?: string;
  /** Shown only while the earlier choice `key` holds `value` (src/widget/options.ts). Left out, always shown. */
  when?: OptionCondition;
  /** One item with its article, for a sentence that names one: "a box" (add-placement-contents; no a/an rule in code). */
  itemWithArticle: string;
  /**
   * The kinds the visitor chooses from, in the drop-down's order (add-placement-contents). Left out: one plain kind,
   * every item named by `itemName`, as before.
   */
  kinds?: readonly PlacementKind[];
  /** With kinds, and only then: the key the items' contents are sent under ("items"), checked as an option key is. */
  contentsKey?: string;
  /** With kinds, and only then: the drop-down's label, "What to add". */
  kindLabel?: string;
  /**
   * With a kind that holds a picture, and only then (add-placement-pictures): the key the items' pictures are sent under
   * ("pictures"), checked as an option key is.
   */
  picturesKey?: string;
};

/**
 * The visitor's own certificate file (.p12 or .pfx) and its password (add-certificate-signing), for a tool that signs with
 * it. The registry holds only words; what a file must be is in src/engines/certificate.ts, whose worker reads it. The file
 * and its password are never held in the widget's state. At most one in a tool, and only where the engine has
 * `inspectCertificate` (the registry test).
 */
export type CertificateOption = {
  kind: 'certificate';
  /** The key the engine receives. No page preset uses it. */
  key: string;
  /** Above the button, naming the field: "Your certificate". */
  label: string;
  /** The button before a pick: "Choose a certificate file". */
  pickLabel: string;
  /** The button once one is chosen: "Choose another certificate". */
  againLabel: string;
  /** Under the button, read with it. */
  hint: string;
  /** Tied to the main button until one is chosen: "Choose your certificate file first." */
  emptySentence: string;
  /** Tied to the main button while its password is asked for: "Type the certificate's password first." */
  passwordSentence: string;
  /** After the file's name, for each reason it cannot be used. */
  problems: Record<'damaged' | 'unsupported' | 'no-key' | 'not-for-signing', string>;
  /** The notices for a certificate whose dates have passed or not started; `{date}` stands for the day. The job still runs. */
  dates: Record<'expired' | 'early', { heading: string; advice: string }>;
  /** Shown only while the earlier choice `key` holds `value` (src/widget/options.ts). Left out, always shown. */
  when?: OptionCondition;
};

/**
 * An option a tool's working area shows once its file has been read, below the file and above
 * the main button, in registry order: a choice, a text, a drawing, a picture, a new password, a placement or a certificate. One with
 * a condition (`when`) is shown, held and sent only while its condition holds.
 */
export type ToolOption = ChoiceOption | TextOption | DrawingOption | PictureOption | NewPasswordOption | PlacementOption | CertificateOption;

/**
 * A form tool's own words (add-form-fields, design decision 10), for a tool whose engine declares `'form-fields'`:
 * required exactly then (the registry test). Every one is plain and not empty.
 */
export type FormFieldsWords = {
  /** The list's heading, which takes focus once the file is read: "Fields in this form". */
  listHeading: string;
  /** Under the heading, only when a standard-font text box is listed: which characters such boxes take. */
  charactersNote: string;
  /** Under a plain-ASCII text box's hint: what it takes. */
  plainAscii: string;
  /** Under a plain-ASCII text box without quote marks: what it takes, naming apostrophes and the ` mark in words. */
  plainAsciiNoQuotes: string;
  /** After "Some characters cannot be used." (or the named letters): the way forward for other letters. */
  charactersAdvice: string;
  /** Tied to the main button while no answer is changed: "Change at least one field first." */
  unchanged: string;
  /** Tied to the main button while every field is left as it is: "None of these fields can be filled here." */
  nothingFillable: string;
  /** A drop-down's first item when nothing is chosen: "No choice". */
  noChoice: string;
  /** The sentence under a field left as it is, for each reason. */
  reasons: Record<LeftReason, string>;
  /** A file with no field to list: the words after its name, and the one thing to try. */
  noFields: { heading: string; advice: string };
  /**
   * `false` for a tool whose boxes belong to the whole file, not to its pages (Edit metadata): no "Page 1" heading, and
   * no page in the main button's sentence. Left out, the fields are grouped under a heading per page.
   */
  pageHeadings?: false;
  /** The advice under the tool's `unsupportedHeading` for each reason a file is turned away. */
  turnedAway: Record<TurnedAwayReason, string>;
  /**
   * The advice for a PDF too large inside to check its page tree (fix-page-tree-counts), in place of the shared advice to
   * print it to a new PDF, which would remove the fields. Optional in the type; the registry test requires it on every
   * form tool.
   */
  treeAdvice?: string;
};

/** The kinds of per-page toggle. What each means is in src/widget/toggles.ts. */
export type ToggleKind = 'cut-after' | 'take' | 'drop' | 'blank-after';

/**
 * The words and rules a tool's widget uses. Everything here is plain text or
 * numbers, because it is passed from the page to the widget island.
 */
export type ToolWidgetWords = {
  /** The picker button: "Choose PDF files". */
  pickerLabel: string;
  /** The picker once files are listed: "Add more files". */
  addLabel: string;
  /**
   * A second picker beside the first and beside "Add more", which asks a phone for its camera (Scan to PDF,
   * add-picture-tools design decision 4): "Take a photo". Shown only on a screen used by touch. Left out, no such picker.
   */
  cameraLabel?: string;
  /** Under the picker: "You can also drop files anywhere on this page, or paste them." */
  dropHint: string;
  /** What a refused file is not: "a PDF", as in "notes.txt is not a PDF, so it was not added." */
  acceptsName: string;
  /** Said once after the names of refused files: "To add a picture of another kind, save it as a JPG or PNG first." */
  refusedAdvice?: string;
  /** Said under "… is saved in a way this tool cannot read.": what to do with such a file. Without it, only leaving it out is offered. */
  unsupportedAdvice?: string;
  /**
   * The words after the file's name in the heading for a file the tool turns away as `unsupported`, for a tool that can
   * read such a file but will not work on it (Flatten PDF): "cannot be flattened by this tool.".
   * Left out, the shared "is saved in a way this tool cannot read.".
   */
  unsupportedHeading?: string;
  /**
   * For a converter of Office files or web pages (`'office'` in its engine's `outcomes`, add-office-to-pdf): for each
   * reason it turns a file away, what follows the file's name, and what to do about it. Required exactly then (the
   * registry test), with every reason the engine gives.
   */
  office?: Partial<Record<OfficeReason, { heading: string; advice: string }>>;
  /** What follows the file's name when it cannot be read, for a tool whose files are seldom damaged but may be saved another way (Text to PDF). */
  damagedHeading?: string;
  /** Said under "… is damaged and cannot be read.": what to try with such a file. Without it, only leaving it out is offered. */
  damagedAdvice?: string;
  /** Under the summary of listed files, if the order matters: "They will be joined in this order." */
  listNote?: string;
  /**
   * `false` leaves the page count out of each row and the summary, for a tool
   * whose every file is one page and whose list note says so (Image to PDF).
   * `'when-several'` shows a row's page count only for a file of more than one page ("3 pages, 1.2 MB"; a
   * single picture "300 KB"), and keeps the total in the summary (WebP and TIFF to PDF).
   */
  listPages?: false | 'when-several';
  /**
   * The 20,000-page notice names each such file ("scan.tif has more than 20,000 pages") on a tool that lists several
   * files. Set by WebP and TIFF to PDF alone; every other tool keeps its notice as before (add-heic-webp-tiff-to-pdf, A3).
   */
  namesLongFile?: true;
  /**
   * Words for a HEIC file, known by its first bytes and refused on the page (WebP and TIFF to PDF, the owner's
   * decision of 29 Nov 2026): the words after its name, and the advice said once, for one HEIC or several.
   * Left out, a HEIC gets the tool's ordinary refusal.
   */
  heicRefusal?: { sentence: string; adviceOne: string; adviceMany: string };
  /**
   * Words for a file the engine refuses as too large to convert (`too-large`, WebP and TIFF to PDF). Required exactly
   * when the engine declares the `'too-large'` outcome (the registry test). `row` is the file's row; `pageSide` and
   * `pageMemory` follow "<name> has a page of <W> by <H> pixels." and "<name> has a page of <W> by <H> pixels, which would take
   * about <size> of memory." for a page over the side or the memory limit; `work` follows the name; `pixelsLimit` follows
   * "<name> has <N> million pixels.". Each reason has its own advice; the work budget's depends on whether other
   * files take part of it (`workSharedAdvice`) or the file is over it by itself (`workAloneAdvice`). The page, pixel and
   * shared-budget words are optional, for a tool whose engine gives only reason `work` (Image to PDF, bound-png-embedding);
   * with `workAloneAdvice`, an over-budget job with one file listed names it in the same words.
   */
  tooLarge?: {
    row: string;
    pageSide?: string;
    pageMemory?: string;
    pageAdvice?: string;
    work: string;
    workSharedAdvice?: string;
    workAloneAdvice: string;
    pixelsLimit?: string;
    pixelsAdvice?: string;
  };
  /**
   * Words for a picture this browser cannot decode in its worker (`unsupported` with reason `browser`, WebP and TIFF to
   * PDF). Required exactly when the engine declares the `'unsupported-browser'` outcome (the registry test).
   */
  browserCannot?: { row: string; heading: string; advice: string };
  /**
   * Words for a form tool, whose engine lists a file's form fields (`'form-fields'` in its `outcomes`). Required exactly
   * then; with them the tool takes one file, has no options, lists its items as files with no item controls, toggle or
   * turns, and has an `unsupportedHeading` (the registry test).
   */
  formFields?: FormFieldsWords;
  /**
   * For a tool that shows the file's pages instead of making a new one (View PDF, add-picture-tools design decision 5):
   * the page viewer takes the place of the options and the main button, and there is no job and no result, so the words
   * for those are not shown. Its engine exports `pageWords`; it has no options and no next steps (the registry test).
   */
  viewer?: true;
  /** The main button, named after the result: "Merge and download". */
  actionLabel: string;
  /** While the result is written: "Writing the merged file". */
  writingLabel: string;
  /** Above the result: "Your merged file is ready". */
  doneHeading: string;
  /** When a job fails: "The merge did not finish." */
  failedHeading: string;
  /** Tied to the main button while too few files are listed: "Add at least one more file to merge." */
  tooFewFiles: string;
  /** Put after the first input's name to name the result: "merged". Empty adds no word: "IMG_2041.pdf". */
  outputSuffix: string;
  /**
   * The extension of each output, alone or inside a zip, which the download's type follows.
   * Left out, `pdf`. A page whose preset sets the format says it in its own words (PDF to JPG). `'picture'`: each output
   * is a JPG or a PNG, named by its first bytes, alone or inside the zip (Extract images); anything else fails the job.
   */
  outputExtension?: NamedExtension;
  /** How many files the tool needs before it can run. */
  minFiles: number;
  /**
   * For a tool that takes several files but only so many (Interleave two scans, two): the most it can run with, and the
   * sentence tied to the main button while more are listed. Left out, any number from `minFiles` up.
   */
  maxFiles?: { count: number; sentence: string };
  /** Whether the picker takes several files at once. */
  multiple: boolean;
  /**
   * Where a single result's page count comes from, so the page can say it:
   * the inputs added up, the one input as it was, or not known.
   */
  resultPages: 'sum' | 'input' | 'none';
  /** After running out of memory, the one thing to try. Without it: "Try fewer or smaller files." */
  memoryAdvice?: string;
  /** For a tool that gives several files: the one thing to try when they would not fit in one zip. */
  zipLimitAdvice?: string;
  /**
   * The verb in the sentence for a page with too much drawing on it (`pageTooLargeSentence` in src/widget/failures.ts):
   * "Page 14 has too much drawing on it to repair here. … and repair the rest." Every tool whose engine can stop with
   * `PageTooLarge` names its own (the registry test); left out, the neutral "work on".
   */
  pageTooLargeAction?: string;
  /**
   * The words for a job whose output would pass what the tool makes at once (`OutputTooLarge`, `output-too-large`;
   * `outputTooLargeSentence` in src/widget/failures.ts): "<problem>, more than the 256 MB this tool makes at once. <advice>",
   * or "<problem> at once. <advice>" when the work count stopped it. Every tool whose engine can stop with
   * `OutputTooLarge` gives them (the registry test); left out, neutral words.
   */
  outputTooLarge?: { problem: string; advice: string };
  /**
   * A toggle on each page, for a tool that lists pages. `kind` says what the
   * toggles mean, which decides the option sent to the engine, which pages have
   * none and the line that says what the main button will give. `label` is its
   * visible text. What each kind means, including when it holds the main
   * button back and how many pages the result has, is in src/widget/toggles.ts.
   */
  itemToggle?: { kind: ToggleKind; label: string };
  /** For a tool that lists pages: each page turns, by "Turn left" and "Turn right" under it (Rotate PDF). */
  itemTurns?: true;
  /** For a tool that makes a file smaller: the result shows the input's size beside the new one, "4.2 MB, was 11.8 MB". */
  resultWas?: true;
  /**
   * For a tool whose engine can give no file because the file could not be improved (Compress PDF):
   * the heading shown in place of the result, and the one thing to try. Without it, no file is the engine's failure.
   */
  noSmaller?: { heading: string; advice: string };
  /**
   * For a tool whose every page sets a size the result must fit (Compress to a target size): the page's preset key
   * is always `target`, naming one of `sizeTargets` in src/widget/option-values.ts. A file already at or under it is
   * held from the pick, and the result is measured against it (src/widget/target.ts). `overAdvice` is the one thing
   * to try when the smallest file made is still over the target, with `{target}` standing for the page's label.
   */
  sizeTarget?: { overAdvice: string };
  /**
   * For a tool whose result the page shows as well as the download (PDF file info, Compare two PDFs): its engine gives
   * one text file in the lines of src/widget/report.ts, and the page shows the start of it under Download.
   */
  showsReport?: true;
  /** For a tool whose files have nothing to draw (its engine's `thumbnails` is 'none'): its rows keep no room for a picture. */
  noPictures?: true;
  /** Plain notes shown with the result, such as what was not carried over. */
  resultNotes: string[];
  /**
   * For a compress tool (bound-stream-unpacking, design decision 7): shown first among the result's notes, and after
   * the no-smaller advice, when the engine left some parts of the file as they were (`kept` on the job's result).
   */
  keptNote?: string;
  /** The options the working area shows, in order. Left out, none. */
  options?: ToolOption[];
  /** What the list shows: one item per file, or the pages of one file. */
  items: 'files' | 'pages';
  /** Whether items have Move up, Move down and Remove, and can be dragged. */
  itemControls: boolean;
} & (
  | {
      /** A run gives one file. */
      outputs: 'one';
      partSuffix?: never;
    }
  | {
      /** A run can give several files, which come back as one zip. */
      outputs: 'several';
      /** The word for files inside the zip: "part", as in "report-part-1.pdf". */
      partSuffix: string;
    }
);

export type Tool = {
  id: string;
  group: GroupId;
  /** Where the file is processed. */
  runsIn: 'browser' | 'server';
  /** The build phase in which the tool ships. */
  phase: 1 | 2 | 3;
  /**
   * Held back from the published build (owner, 11 Dec 2026, `hold-phase-2-tools`): no page, listing, link or sitemap
   * entry; built and tested only by the full test build. Delete this line to release the tool.
   */
  held?: true;
  /** File types the tool accepts, as MIME types. */
  accepts: string[];
  /** Four to six related tools, by slug. A page links only to those that are published. */
  related: CatalogueSlug[];
  /**
   * What the result offers next (add-next-steps): at most three catalogue pages, in the order the result lists them,
   * none repeated and none a page of this tool. A result shows only the published ones that take the file the job
   * gave (`nextStepsFor` in src/widget/next-steps.ts), as plain links until files can be handed over between tools.
   * Drafts for the owner's review with the page text (issue #7). Checked by tests/unit/registry.test.ts.
   */
  nextSteps: CatalogueSlug[];
  /** Every URL the tool serves. */
  pages: ToolPage[];
  /** The widget's words. A tool without them has no working widget yet. */
  widget?: ToolWidgetWords;
};

/**
 * The seven groups, in the order the home page shows them. A group gets a hub page once it has a
 * published tool. The hub words (title, description, sentence) are drafts for the owner to review.
 * A tool that joins a group with a hub page updates that group's words in its own change, so the
 * description still names what the group's tools do and still matches each tool page's own words
 * about where files go.
 */
export const groups: Group[] = [
  {
    id: 'organise',
    name: 'Organise pages',
    intro: 'Merge, split, reorder, rotate and crop.',
    slug: 'organise-pages',
    title: 'Organise PDF pages - PDFkaro',
    description:
      'Combine, split, reorder, turn, crop and resize PDF pages, or lay them out to print, in your browser. Files stay on your device and are not uploaded.',
    sentence: 'Tools that combine, split, reorder, crop and resize the pages of a PDF, add blank ones, or lay them out to print.',
    claimsDevice: true,
    // Shown while Pages per sheet and Booklet are held (release-tools).
    launchWords: {
      title: 'Organise PDF pages - PDFkaro',
      description:
        'Combine, split, reorder, turn, crop and resize PDF pages, or add blank ones, in your browser. Files stay on your device and are not uploaded.',
      sentence: 'Tools that combine, split, reorder, crop and resize the pages of a PDF, or add blank ones.',
    },
  },
  {
    id: 'smaller',
    name: 'Make smaller and fix',
    intro: 'Compress, repair, flatten or turn grey.',
    slug: 'make-smaller-and-fix',
    title: 'Make a PDF smaller - PDFkaro',
    // Grey added with Grayscale PDF (add-grayscale-pdf), repair with Repair PDF (add-repair-pdf), flattening with Flatten PDF
    // (add-flatten-pdf, the description shortened to stay under 155 characters), drafts for the owner.
    description: 'Make a PDF smaller, grey, repaired or flattened, in your browser. The file stays on your device and is not uploaded.',
    sentence: 'Tools that make a PDF file smaller, small enough for an upload limit or grey, repair a damaged one, or flatten its forms and comments.',
    claimsDevice: true,
  },
  {
    id: 'to-pdf',
    name: 'Convert to PDF',
    intro: 'From photos, scans, text and Markdown.',
    slug: 'convert-to-pdf',
    title: 'Convert Word, Excel and pictures to PDF - PDFkaro',
    // WebP and TIFF added with WebP and TIFF to PDF (add-heic-webp-tiff-to-pdf), text and Markdown with Text and
    // Markdown to PDF (add-text-tools), drafts for the owner.
    description: 'Turn Word, Excel and PowerPoint files, saved web pages, pictures or text into a PDF. The files stay on your device and are not uploaded.',
    sentence: 'Tools that turn Word, Excel and PowerPoint files, saved web pages, JPG, PNG, WebP and TIFF pictures, text files and Markdown into a PDF.',
    // What the hub says while every converter of Office files and web pages is held back.
    launchWords: {
      title: 'Convert pictures and text to PDF - PDFkaro',
      description: 'Turn JPG, PNG, WebP and TIFF pictures, text files or Markdown into a PDF. The files stay on your device and are not uploaded.',
      sentence: 'Tools that turn JPG, PNG, WebP and TIFF pictures, text files and Markdown into a PDF.',
    },
    claimsDevice: true,
  },
  {
    id: 'from-pdf',
    name: 'Convert from PDF',
    intro: 'To JPG, PNG, text and Markdown.',
    slug: 'convert-from-pdf',
    // Text added with PDF to text (add-pdf-to-text), the pictures inside a PDF with Extract images (add-extract-images),
    // drafts for the owner.
    title: 'Convert a PDF to Word, Excel or pictures - PDFkaro',
    description: 'Turn a PDF into Word, Excel, PowerPoint, pictures or text, in your browser. The file stays on your device and is not uploaded.',
    sentence: 'Tools that turn a PDF into a Word document, an Excel workbook or PowerPoint slides, turn its pages into JPG or PNG pictures, copy out its text, as plain text or Markdown, or save the pictures inside it.',
    // What the hub says while every converter of Office files and web pages is held back.
    launchWords: {
      title: 'Convert a PDF to pictures or text - PDFkaro',
      description: 'Turn a PDF into pictures or text, or save the pictures inside it, in your browser. The file stays on your device and is not uploaded.',
      sentence: 'Tools that turn the pages of a PDF into JPG or PNG pictures, copy out its text, as plain text or Markdown, or save the pictures inside it.',
    },
    claimsDevice: true,
  },
  {
    id: 'edit',
    name: 'Edit and sign',
    intro: 'Fill in, sign, number and add text.',
    slug: 'edit-and-sign',
    title: 'Edit and sign a PDF - PDFkaro',
    description: 'Add page numbers, a header, a signature, text or rectangles to a PDF, fill in a form or edit its bookmarks. The file is not uploaded.',
    sentence: 'Tools that add page numbers, a header, a watermark, a signature, text or rectangles to a PDF, fill in its form, or change its details and bookmarks.',
    claimsDevice: true,
  },
  {
    id: 'protect',
    name: 'Protect',
    intro: 'Add or remove a password, or redact.',
    slug: 'protect',
    // Metadata and blacking out added with Remove metadata (add-details-tools) and Redact PDF (add-picture-tools), signing with Sign with a certificate (add-certificate-signing), drafts for the owner.
    title: 'Protect a PDF or black out words - PDFkaro',
    description: 'Add or remove a PDF password, black out words, remove metadata or sign with a certificate. Files stay on your device. Passwords are not uploaded.',
    sentence: 'Tools that add a password to a PDF, remove a password or restrictions, black out words and pictures, remove its metadata, or sign it with your own certificate.',
    claimsDevice: true,
  },
  {
    // Published since release-tools. Drafts for the owner.
    id: 'read',
    name: 'Read and check',
    intro: 'View, compare, or make scans searchable.',
    slug: 'read-and-check',
    title: 'Read and check a PDF - PDFkaro',
    description: 'Make a scan searchable, read a PDF, see what it holds, or compare the text of two PDFs. The files stay on your device and are not uploaded.',
    sentence: 'Tools that make a scan searchable, show a PDF or what it holds, or compare the text of two PDFs.',
    claimsDevice: true,
  },
];

// A tool is published when it has an entry here and is not held (hold-phase-2-tools). An entry is added in the
// tool's first change. Wording below is a draft for the owner to review.
/**
 * The compress tools' note when some parts were left as they were (bound-stream-unpacking, design decision 7): a draft
 * for the owner's page text review (issue #7).
 */
const keptNote = 'Some parts of this file were left as they were, because compressing them again would take too long.';

export const tools: Tool[] = [
  {
    id: 'merge-pdf',
    group: 'organise',
    runsIn: 'browser',
    phase: 1,
    accepts: ['application/pdf'],
    related: ['split-pdf', 'rearrange-pdf-pages', 'rotate-pdf', 'compress-pdf', 'jpg-to-pdf'],
    nextSteps: ['compress-pdf', 'add-page-numbers-to-pdf', 'protect-pdf'],
    pages: [
      {
        slug: 'merge-pdf',
        name: 'Merge PDF',
        summary: 'Combine several PDFs into one.',
        title: 'Merge PDF files in your browser - PDFkaro',
        description:
          'Combine several PDF files into one, in the order you choose. The files stay on your device and are not uploaded.',
        heading: 'Merge PDF files',
        sentence: 'Combine several PDFs into one. Files stay on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose PDF files',
      addLabel: 'Add more files',
      dropHint: 'You can also drop files anywhere on this page, or paste them.',
      acceptsName: 'a PDF',
      listNote: 'They will be joined in this order.',
      actionLabel: 'Merge and download',
      writingLabel: 'Writing the merged file',
      doneHeading: 'Your merged file is ready',
      failedHeading: 'The merge did not finish.',
      tooFewFiles: 'Add at least one more file to merge.',
      outputSuffix: 'merged',
      minFiles: 2,
      multiple: true,
      resultPages: 'sum',
      // Both by the owner's decisions of 11 Nov 2026.
      items: 'files',
      itemControls: true,
      outputs: 'one',
      resultNotes: [
        'Bookmarks and attachments come from the first file only.',
        'The merged file has no password and no restrictions, even if a file you chose had them.',
      ],
    },
  },
  {
    id: 'split-pdf',
    group: 'organise',
    runsIn: 'browser',
    phase: 1,
    accepts: ['application/pdf'],
    related: ['merge-pdf', 'extract-pdf-pages', 'delete-pdf-pages', 'rearrange-pdf-pages', 'rotate-pdf'],
    nextSteps: ['compress-pdf', 'merge-pdf', 'rotate-pdf'],
    pages: [
      {
        slug: 'split-pdf',
        name: 'Split PDF',
        summary: 'Cut one PDF into several.',
        title: 'Split a PDF file in your browser - PDFkaro',
        description: 'Cut one PDF into several files at the pages you choose, or one file per page. The file stays on your device and is not uploaded.',
        heading: 'Split a PDF file',
        sentence: 'Cut one PDF into several. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Split and download',
      writingLabel: 'Putting the files into one zip',
      doneHeading: 'Your files are ready',
      failedHeading: 'The split did not finish.',
      tooFewFiles: 'Choose a PDF file to split.',
      outputSuffix: 'split',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Mark cuts so the file is split into fewer parts, then try again.',
      zipLimitAdvice: 'Mark cuts so the file is split into fewer parts.',
      items: 'pages',
      itemControls: false,
      itemToggle: { kind: 'cut-after', label: 'Cut after' },
      outputs: 'several',
      partSuffix: 'part',
      // The owner's decisions of 12 Nov 2026.
      resultNotes: [
        'Each file keeps the bookmarks that point to its own pages. Files attached to the document go with the first file only.',
        'The new files have no password and no restrictions, even if the file you chose had them.',
      ],
    },
  },
  {
    id: 'extract-pdf-pages',
    group: 'organise',
    runsIn: 'browser',
    phase: 1,
    accepts: ['application/pdf'],
    related: ['split-pdf', 'delete-pdf-pages', 'merge-pdf', 'rearrange-pdf-pages', 'rotate-pdf'],
    nextSteps: ['compress-pdf', 'merge-pdf', 'rotate-pdf'],
    pages: [
      {
        slug: 'extract-pdf-pages',
        name: 'Extract pages',
        summary: 'Copy chosen pages into a new PDF.',
        title: 'Extract pages from a PDF in your browser - PDFkaro',
        description: 'Copy the pages you choose from a PDF into a new file. The file stays on your device and is not uploaded.',
        heading: 'Extract pages from a PDF',
        sentence: 'Copy the pages you choose into a new PDF. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Extract and download',
      writingLabel: 'Writing the new file',
      doneHeading: 'Your new file is ready',
      failedHeading: 'The new file was not made.',
      tooFewFiles: 'Choose a PDF file to take pages from.',
      outputSuffix: 'extracted',
      minFiles: 1,
      multiple: false,
      // The result's page count comes from the take toggle (src/widget/toggles.ts), not from here.
      resultPages: 'none',
      items: 'pages',
      itemControls: false,
      itemToggle: { kind: 'take', label: 'Take' },
      outputs: 'one',
      // The owner's decisions of 13 Nov 2026.
      resultNotes: [
        'The new file keeps the bookmarks that point to its pages, and the files attached to the document.',
        "It also keeps the document's details, accessibility tags, the names of links inside it and reading threads whole. These can describe or name pages you did not take. In a file with accessibility tags, they can also bring along those pages' form fields, with what was typed in them, their notes, and their links with the web addresses they open.",
        'The new file has no password and no restrictions, even if the file you chose had them.',
      ],
    },
  },
  {
    id: 'delete-pdf-pages',
    group: 'organise',
    runsIn: 'browser',
    phase: 1,
    accepts: ['application/pdf'],
    related: ['extract-pdf-pages', 'split-pdf', 'rearrange-pdf-pages', 'rotate-pdf', 'merge-pdf'],
    nextSteps: ['compress-pdf', 'add-page-numbers-to-pdf', 'merge-pdf'],
    pages: [
      {
        slug: 'delete-pdf-pages',
        name: 'Delete pages',
        summary: 'Remove chosen pages from a PDF.',
        title: 'Delete pages from a PDF in your browser - PDFkaro',
        description: 'Remove the pages you choose from a PDF. The file stays on your device and is not uploaded.',
        heading: 'Delete pages from a PDF',
        sentence: 'Remove the pages you choose from a PDF. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Delete and download',
      writingLabel: 'Writing the new file',
      doneHeading: 'Your new file is ready',
      failedHeading: 'The new file was not made.',
      tooFewFiles: 'Choose a PDF file to delete pages from.',
      outputSuffix: 'pages-deleted',
      minFiles: 1,
      multiple: false,
      // The result's page count comes from the drop toggle (src/widget/toggles.ts), not from here.
      resultPages: 'none',
      items: 'pages',
      itemControls: false,
      itemToggle: { kind: 'drop', label: 'Delete' },
      outputs: 'one',
      // The owner's decisions of 13 Nov 2026.
      resultNotes: [
        'The new file keeps the bookmarks that point to its pages, and the files attached to the document.',
        "It also keeps the document's details, accessibility tags, the names of links inside it and reading threads whole. These can describe or name the pages you deleted. In a file with accessibility tags, they can also keep those pages' form fields, with what was typed in them, their notes, and their links with the web addresses they open.",
        'The new file has no password and no restrictions, even if the file you chose had them.',
      ],
    },
  },
  {
    id: 'rearrange-pdf-pages',
    group: 'organise',
    runsIn: 'browser',
    phase: 1,
    accepts: ['application/pdf'],
    related: ['delete-pdf-pages', 'extract-pdf-pages', 'rotate-pdf', 'split-pdf', 'merge-pdf'],
    nextSteps: ['add-page-numbers-to-pdf', 'compress-pdf', 'merge-pdf'],
    pages: [
      {
        slug: 'rearrange-pdf-pages',
        name: 'Reorder pages',
        summary: 'Put the pages of a PDF in a new order.',
        title: 'Reorder the pages of a PDF in your browser - PDFkaro',
        description: 'Put the pages of a PDF in the order you want. The file stays on your device and is not uploaded.',
        heading: 'Reorder the pages of a PDF',
        sentence: 'Put the pages of a PDF in the order you want. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Reorder and download',
      writingLabel: 'Writing the new file',
      doneHeading: 'Your new file is ready',
      failedHeading: 'The new file was not made.',
      tooFewFiles: 'Choose a PDF file to reorder.',
      outputSuffix: 'reordered',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      items: 'pages',
      // The pages move: "Earlier" and "Later" under each, and drag.
      itemControls: true,
      outputs: 'one',
      // The owner's decision of 13 Nov 2026 on passwords; the rest is left as it was.
      resultNotes: [
        'The new file keeps every page, and its bookmarks still point to the same pages, wherever they now are. Files attached to the document are kept.',
        'The list of bookmarks keeps its order. In a file with accessibility tags, a screen reader may still read the pages in their original order.',
        'The new file has no password and no restrictions, even if the file you chose had them.',
      ],
    },
  },
  {
    id: 'rotate-pdf',
    group: 'organise',
    runsIn: 'browser',
    phase: 1,
    accepts: ['application/pdf'],
    related: ['rearrange-pdf-pages', 'delete-pdf-pages', 'extract-pdf-pages', 'split-pdf', 'merge-pdf'],
    nextSteps: ['compress-pdf', 'merge-pdf', 'rearrange-pdf-pages'],
    pages: [
      {
        slug: 'rotate-pdf',
        name: 'Rotate PDF',
        summary: 'Turn the pages of a PDF.',
        title: 'Rotate PDF pages in your browser - PDFkaro',
        description: 'Turn one page or every page of a PDF. The file stays on your device and is not uploaded.',
        heading: 'Rotate PDF pages',
        sentence: 'Turn one page or every page of a PDF. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Turn and download',
      writingLabel: 'Writing the new file',
      doneHeading: 'Your new file is ready',
      failedHeading: 'The new file was not made.',
      tooFewFiles: 'Choose a PDF file to turn its pages.',
      outputSuffix: 'rotated',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      items: 'pages',
      itemControls: false,
      itemTurns: true,
      outputs: 'one',
      // The owner's decision of 13 Nov 2026 on passwords; only each page's turn changes.
      resultNotes: [
        "Pages, text, links, form fields, bookmarks, attached files, hidden text and the document's details are kept. Earlier saved versions stored inside the file are not, and a digital signature will no longer be valid.",
        'The new file has no password and no restrictions, even if the file you chose had them.',
      ],
    },
  },
  {
    // The first Phase 2 tool, built before the Phase 1 gate by the owner's decision of 23 Nov 2026. It cuts white
    // margins by itself, each page to its own content (the owner's decisions of 23 Nov 2026): no options. Only each
    // cut page's /CropBox changes (src/engines/tools/crop-pdf.ts).
    id: 'crop-pdf',
    group: 'organise',
    runsIn: 'browser',
    phase: 2,
    accepts: ['application/pdf'],
    related: ['rotate-pdf', 'resize-pdf', 'split-pdf', 'compress-pdf', 'pdf-to-jpg', 'merge-pdf'],
    nextSteps: ['resize-pdf', 'compress-pdf', 'merge-pdf'],
    pages: [
      {
        slug: 'crop-pdf',
        name: 'Crop PDF',
        summary: 'Cut the white margins off the pages of a PDF.',
        title: 'Crop PDF margins in your browser - PDFkaro',
        description: 'Cut the white margins off the pages of a PDF. The file stays on your device and is not uploaded.',
        heading: 'Crop PDF margins',
        sentence: 'Cut the white margins off the pages of a PDF. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Crop and download',
      writingLabel: 'Writing the cropped file',
      doneHeading: 'Your cropped file is ready',
      failedHeading: 'The pages were not cropped.',
      tooFewFiles: 'Choose a PDF file to crop its pages.',
      outputSuffix: 'cropped',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Try on a computer, or split the file first and crop the parts.',
      // A backstop: a page past PDF.js's bounds is left as it is (add-thumbnail-cap), so this is not expected to show.
      pageTooLargeAction: 'crop',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      // Page text, a draft for the owner's review like the result notes. No page cut, for whatever reason, gives no file.
      noSmaller: {
        heading: 'No pages were cropped.',
        advice:
          'No new file was made. This tool cuts only white margins, and leaves a page as it is when it cannot be sure where everything on it is. Pages with grey or dark edges, such as many scans, are left too. You can use your file as it is.',
      },
      // Passwords are dropped, as for every page tool (the owner's decision of 13 Nov 2026, extended to Crop by default).
      resultNotes: [
        'Each page is cut to what is drawn on it, with a small margin left. Blank pages, pages with no white margin, and pages the tool cannot measure safely are left as they are.',
        'What was cut off is still in the file. Anyone who has the file can get it back, and some programs can still find, copy or read aloud the text in it. Cropping is not a way to hide something private.',
        "Pages, text, links, form fields, notes, bookmarks, attached files and the document's details are kept. Earlier saved versions stored inside the file are not, and a digital signature will no longer be valid. The new file has no password and no restrictions, even if the file you chose had them.",
      ],
    },
  },
  {
    // The second Phase 2 tool. Every page becomes A4 or Letter, the same way round as shown, its content scaled to
    // fit and centred (the owner's decisions of 24 Nov 2026). Each page's own content is wrapped, never rewritten;
    // annotations, beads and destinations move with it (src/engines/tools/resize-pdf.ts).
    id: 'resize-pdf',
    group: 'organise',
    runsIn: 'browser',
    phase: 2,
    accepts: ['application/pdf'],
    related: ['crop-pdf', 'rotate-pdf', 'merge-pdf', 'compress-pdf', 'add-page-numbers-to-pdf'],
    nextSteps: ['add-page-numbers-to-pdf', 'compress-pdf', 'merge-pdf'],
    pages: [
      {
        slug: 'resize-pdf',
        name: 'Resize pages to A4 or Letter',
        summary: 'Make every page A4 or Letter size, scaled to fit.',
        title: 'Resize PDF pages to A4 or Letter in your browser - PDFkaro',
        description: 'Make every page of a PDF A4 or Letter size, its content scaled to fit. The file stays on your device and is not uploaded.',
        heading: 'Resize PDF pages to A4 or Letter',
        sentence: 'Make every page of a PDF A4 or Letter size, scaled to fit. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Resize and download',
      writingLabel: 'Writing the resized file',
      doneHeading: 'Your resized file is ready',
      failedHeading: 'The pages were not resized.',
      tooFewFiles: 'Choose a PDF file to resize its pages.',
      outputSuffix: 'resized',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Try on a computer, or split the file first and resize the parts.',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      // The values are also listed in src/widget/option-values.ts, which the engine reads. A4 first (the owner, 24 Nov 2026).
      options: [
        {
          kind: 'choice',
          key: 'paper',
          legend: 'Paper size',
          initial: 'a4',
          choices: [
            { value: 'a4', label: 'A4, 210 by 297 mm' },
            { value: 'letter', label: 'Letter, 8.5 by 11 inches' },
          ],
        },
      ],
      // Page text, a draft for the owner's review like the result notes. Every page already the chosen size gives no file.
      noSmaller: {
        heading: 'Every page is already the paper size you chose.',
        advice: 'No new file was made. You can use your file as it is. To make the pages the other size, press Start again, choose the file and pick the other size.',
      },
      // Passwords are dropped, as for every page tool (the owner's decision of 13 Nov 2026, extended to Resize by default).
      resultNotes: [
        'Each page is now the paper size you chose, the same way round as before. What is on it is made smaller or larger to fit, keeping its shape, and centred, so a page of another shape has white space at two edges. Pages that were already that size are left as they are.',
        "Text, links, form fields, notes, bookmarks, attached files and the document's details are kept, and links, fields and notes move with the page. Earlier saved versions stored inside the file are not, and a digital signature will no longer be valid. The new file has no password and no restrictions, even if the file you chose had them.",
      ],
    },
  },
  {
    // Batch A of the page layout tools (add-page-layout-tools). Each blank page is the size and way round of the page
    // before it; qpdf puts them in, so everything else in the file is left as it was (src/engines/tools/add-blank-pages.ts).
    id: 'add-blank-pages',
    group: 'organise',
    runsIn: 'browser',
    phase: 3,
    accepts: ['application/pdf'],
    related: ['rearrange-pdf-pages', 'delete-pdf-pages', 'merge-pdf', 'add-page-numbers-to-pdf', 'pdf-booklet'],
    nextSteps: ['add-page-numbers-to-pdf', 'compress-pdf', 'merge-pdf'],
    pages: [
      {
        slug: 'add-pages-to-pdf',
        name: 'Insert blank pages',
        summary: 'Put blank pages between the pages of a PDF.',
        title: 'Insert blank pages in a PDF in your browser - PDFkaro',
        description: 'Put blank pages between the pages of a PDF, or before the first. The file stays on your device and is not uploaded.',
        heading: 'Insert blank pages in a PDF',
        sentence: 'Put blank pages where you choose in a PDF. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Insert and download',
      writingLabel: 'Writing the new file',
      doneHeading: 'Your new file is ready',
      failedHeading: 'The blank pages were not inserted.',
      tooFewFiles: 'Choose a PDF file to put blank pages in.',
      outputSuffix: 'blank-pages',
      minFiles: 1,
      multiple: false,
      // The result's page count comes from the toggle kind (src/widget/toggles.ts), not from here.
      resultPages: 'none',
      items: 'pages',
      itemControls: false,
      itemToggle: { kind: 'blank-after', label: 'Blank page after' },
      outputs: 'one',
      // The values are also listed in src/widget/option-values.ts, which the engine reads; toggles.ts reads this key too.
      options: [
        {
          kind: 'choice',
          key: 'first',
          legend: 'Blank page before page 1',
          initial: 'no',
          choices: [
            { value: 'no', label: 'No' },
            { value: 'yes', label: 'Yes' },
          ],
        },
      ],
      resultNotes: [
        'Each blank page is the size of the page before it. Your own pages, and their links, form fields, bookmarks and attached files, are kept.',
        'Page numbers already printed on your pages do not change. A digital signature will no longer be valid. The new file has no password and no restrictions, even if the file you chose had them.',
      ],
    },
  },
  {
    // Several pages on one sheet, kept as text and drawings (src/engines/sheets.ts, shared with Booklet).
    id: 'pages-per-sheet',
    group: 'organise',
    runsIn: 'browser',
    phase: 3,
    held: true,
    accepts: ['application/pdf'],
    related: ['pdf-booklet', 'resize-pdf', 'crop-pdf', 'compress-pdf', 'merge-pdf'],
    nextSteps: ['compress-pdf', 'add-page-numbers-to-pdf', 'merge-pdf'],
    pages: [
      {
        slug: 'pdf-pages-per-sheet',
        name: 'Pages per sheet',
        summary: 'Put 2, 4, 6 or 9 pages on each sheet.',
        title: 'Put several PDF pages on one sheet - PDFkaro',
        description: 'Put 2, 4, 6 or 9 pages of a PDF on each A4 or Letter sheet. The file stays on your device and is not uploaded.',
        heading: 'Put several PDF pages on one sheet',
        sentence: 'Put 2, 4, 6 or 9 pages of a PDF on each sheet of paper. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Make sheets and download',
      writingLabel: 'Writing the new file',
      doneHeading: 'Your sheets are ready',
      failedHeading: 'The sheets were not made.',
      tooFewFiles: 'Choose a PDF file to put on sheets.',
      outputSuffix: 'sheets',
      minFiles: 1,
      multiple: false,
      resultPages: 'none',
      memoryAdvice: 'Try on a computer, or split the file first and work on the parts.',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      // The values are also listed in src/widget/option-values.ts, which the engine reads.
      options: [
        {
          kind: 'choice',
          key: 'count',
          legend: 'Pages on each sheet',
          initial: '2',
          choices: [
            { value: '2', label: '2' },
            { value: '4', label: '4' },
            { value: '6', label: '6' },
            { value: '9', label: '9' },
          ],
        },
        {
          kind: 'choice',
          key: 'paper',
          legend: 'Paper size',
          initial: 'a4',
          choices: [
            { value: 'a4', label: 'A4, 210 by 297 mm' },
            { value: 'letter', label: 'Letter, 8.5 by 11 inches' },
          ],
        },
      ],
      resultNotes: [
        'The pages run left to right, then down. They are not turned into pictures, so text you could select and search before, you still can.',
        'Links, bookmarks and accessibility tags are not kept. Form fields and notes are drawn as they would print, and can no longer be filled in or opened. A note with no drawing of its own is left out. A redaction mark that was never applied is also left out, so what it was meant to cover shows.',
        'Attached files are kept. The new file has no password and no restrictions, even if the file you chose had them.',
      ],
    },
  },
  {
    // Two pages a side in saddle-stitch order (src/engines/tools/pdf-booklet.ts).
    id: 'pdf-booklet',
    group: 'organise',
    runsIn: 'browser',
    phase: 3,
    held: true,
    accepts: ['application/pdf'],
    related: ['pdf-pages-per-sheet', 'add-pages-to-pdf', 'rearrange-pdf-pages', 'resize-pdf', 'merge-pdf'],
    nextSteps: ['compress-pdf', 'protect-pdf'],
    pages: [
      {
        slug: 'pdf-booklet',
        name: 'Booklet',
        summary: 'Set out the pages of a PDF to print and fold as a booklet.',
        title: 'Make a booklet from a PDF in your browser - PDFkaro',
        description: 'Set out the pages of a PDF two to a side, ready to print, fold and staple. The file stays on your device and is not uploaded.',
        heading: 'Make a booklet from a PDF',
        sentence: 'Set out the pages of a PDF to print, fold and staple as a booklet. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Make booklet and download',
      writingLabel: 'Writing the booklet',
      doneHeading: 'Your booklet is ready to print',
      failedHeading: 'The booklet was not made.',
      tooFewFiles: 'Choose a PDF file to make a booklet from.',
      outputSuffix: 'booklet',
      minFiles: 1,
      multiple: false,
      resultPages: 'none',
      memoryAdvice: 'Try on a computer, or split the file first and work on the parts.',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      // The values are also listed in src/widget/option-values.ts, which the engine reads.
      options: [
        {
          kind: 'choice',
          key: 'paper',
          legend: 'Paper size',
          initial: 'a4',
          choices: [
            { value: 'a4', label: 'A4, 210 by 297 mm' },
            { value: 'letter', label: 'Letter, 8.5 by 11 inches' },
          ],
        },
      ],
      resultNotes: [
        'Print on both sides of the paper and choose to flip on the short edge. Keep the sheets in order, then fold the whole stack in half.',
        'The pages will look out of order on screen. They read in order once folded.',
        'Links, bookmarks and accessibility tags are not kept. Form fields and notes are drawn as they would print, and can no longer be filled in or opened. A note with no drawing of its own is left out. A redaction mark that was never applied is also left out, so what it was meant to cover shows.',
        'Attached files are kept. The new file has no password and no restrictions, even if the file you chose had them.',
      ],
    },
  },
  {
    // The fronts and the backs of a stack scanned one side at a time, put together page by page: Merge PDF's write in
    // another order (src/engines/tools/interleave-pdf.ts). The first tool that takes exactly two files.
    id: 'interleave-pdf',
    group: 'organise',
    runsIn: 'browser',
    phase: 3,
    accepts: ['application/pdf'],
    related: ['merge-pdf', 'rearrange-pdf-pages', 'delete-pdf-pages', 'rotate-pdf', 'split-pdf'],
    nextSteps: ['rearrange-pdf-pages', 'delete-pdf-pages', 'compress-pdf'],
    pages: [
      {
        slug: 'alternate-mix-pdf',
        name: 'Interleave two scans',
        summary: 'Put scanned fronts and backs together, page by page.',
        title: 'Interleave two scans in your browser - PDFkaro',
        description: 'Put a PDF of fronts and a PDF of backs together, page by page. The files stay on your device and are not uploaded.',
        heading: 'Interleave two scans',
        sentence: 'Put a PDF of fronts and a PDF of backs together, page by page. Files stay on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose two PDF files',
      addLabel: 'Add a file',
      dropHint: 'You can also drop files anywhere on this page, or paste them.',
      acceptsName: 'a PDF',
      listNote: 'The first file is the fronts, the second the backs.',
      actionLabel: 'Interleave and download',
      writingLabel: 'Writing the new file',
      doneHeading: 'Your new file is ready',
      failedHeading: 'The files were not put together.',
      tooFewFiles: 'Choose two files, the fronts first and then the backs.',
      outputSuffix: 'interleaved',
      minFiles: 2,
      maxFiles: { count: 2, sentence: 'This works on two files. Remove the ones you do not need.' },
      multiple: true,
      resultPages: 'sum',
      items: 'files',
      itemControls: true,
      outputs: 'one',
      // The values are also listed in src/widget/option-values.ts, which the engine reads. Last page first, as a scanner
      // gives the backs of a stack that was turned over.
      options: [
        {
          kind: 'choice',
          key: 'second',
          legend: 'Order of the second file',
          initial: 'last-first',
          choices: [
            { value: 'last-first', label: 'Last page first, as when you turn the stack over to scan the backs' },
            { value: 'first-first', label: 'First page first' },
          ],
        },
      ],
      resultNotes: [
        'The pages take turns: one from the first file, one from the second. If one file had more pages, the rest of its pages are at the end.',
        'Bookmarks and attachments come from the first file only. The new file has no password and no restrictions, even if a file you chose had them.',
      ],
    },
  },
  {
    // One tool with three pages, by the owner's decision of 13 Nov 2026. It sits at
    // /image2pdf's place in catalogue order ("Organise pages", after Rotate PDF), but
    // all three pages are listed under "Convert to PDF", where people look for a conversion.
    id: 'images-to-pdf',
    group: 'to-pdf',
    runsIn: 'browser',
    phase: 1,
    accepts: ['image/jpeg', 'image/png'],
    related: ['merge-pdf', 'compress-pdf', 'pdf-to-jpg', 'rotate-pdf', 'rearrange-pdf-pages'],
    nextSteps: ['compress-pdf', 'merge-pdf', 'add-page-numbers-to-pdf'],
    pages: [
      {
        slug: 'jpg-to-pdf',
        name: 'JPG to PDF',
        summary: 'Turn JPG photos into one PDF.',
        title: 'Convert JPG to PDF in your browser - PDFkaro',
        description: 'Turn JPG photos into one PDF, in the order you choose. The photos stay on your device and are not uploaded.',
        heading: 'Convert JPG to PDF',
        sentence: 'Turn one or more JPG photos into one PDF. Files stay on your device.',
      },
      {
        slug: 'png-to-pdf',
        name: 'PNG to PDF',
        summary: 'Turn PNG pictures and screenshots into one PDF.',
        title: 'Convert PNG to PDF in your browser - PDFkaro',
        description: 'Turn PNG pictures and screenshots into one PDF. The pictures stay on your device and are not uploaded.',
        heading: 'Convert PNG to PDF',
        sentence: 'Turn one or more PNG pictures or screenshots into one PDF. Files stay on your device.',
      },
      {
        slug: 'image-to-pdf',
        name: 'Image to PDF',
        summary: 'Turn JPG and PNG pictures into one PDF.',
        title: 'Convert images to PDF in your browser - PDFkaro',
        description: 'Turn JPG and PNG pictures into one PDF, in the order you choose. The pictures stay on your device and are not uploaded.',
        heading: 'Convert images to PDF',
        sentence: 'Turn JPG and PNG pictures into one PDF, in the order you choose. Files stay on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose pictures',
      addLabel: 'Add more pictures',
      dropHint: 'You can also drop pictures anywhere on this page, or paste them.',
      acceptsName: 'a JPG or PNG picture',
      refusedAdvice: 'To add a picture of another kind, save it as a JPG or PNG first.',
      unsupportedAdvice: 'Open it in a photo app, save a copy as a JPG, and add the copy.',
      damagedAdvice: 'Open it in a photo app, save a copy, and add the copy.',
      // A file past the picture work budget by itself (bound-png-embedding): drafts for the owner's text review.
      tooLarge: {
        row: 'Too large to convert',
        work: 'would take this tool past what it can convert in one go.',
        workAloneAdvice: 'Save a copy with fewer pixels, and add the copy.',
      },
      listNote: 'Each picture becomes one page, in this order.',
      listPages: false,
      actionLabel: 'Convert and download',
      writingLabel: 'Writing the PDF',
      doneHeading: 'Your PDF is ready',
      failedHeading: 'The conversion did not finish.',
      tooFewFiles: 'Choose a picture to convert.',
      // The extension changes, so no word is added: IMG_2041.jpg gives IMG_2041.pdf.
      outputSuffix: '',
      minFiles: 1,
      multiple: true,
      resultPages: 'sum',
      memoryAdvice: 'Try fewer pictures, or smaller ones.',
      items: 'files',
      itemControls: true,
      outputs: 'one',
      resultNotes: ['The pictures’ details, such as the camera, the date and the place, are not copied into the PDF.'],
    },
  },
  {
    // The first row of "Make smaller and fix". Our own recompression on qpdf, by the owner's decision of 13 Nov 2026.
    id: 'compress-pdf',
    group: 'smaller',
    runsIn: 'browser',
    phase: 1,
    accepts: ['application/pdf'],
    related: ['merge-pdf', 'split-pdf', 'delete-pdf-pages', 'jpg-to-pdf', 'pdf-to-jpg', 'compress-pdf-to-200kb'],
    nextSteps: ['merge-pdf', 'split-pdf', 'protect-pdf'],
    pages: [
      {
        slug: 'compress-pdf',
        name: 'Compress PDF',
        summary: 'Make a PDF file smaller.',
        title: 'Compress a PDF file in your browser - PDFkaro',
        description: 'Make a PDF file smaller by shrinking its pictures. The file stays on your device and is not uploaded.',
        heading: 'Compress a PDF file',
        sentence: 'Make a PDF smaller. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Compress and download',
      writingLabel: 'Writing the compressed file',
      doneHeading: 'Your compressed file is ready',
      failedHeading: 'The compression did not finish.',
      tooFewFiles: 'Choose a PDF file to compress.',
      outputSuffix: 'compressed',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Try on a computer, or split the file first and compress the parts.',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      resultWas: true,
      // Page text, a draft for the owner's review like the result notes.
      noSmaller: {
        heading: 'This file could not be made smaller.',
        advice: 'It may already be compressed, or its pictures are of a kind this tool leaves alone. The questions below say more.',
      },
      // Passwords are kept: Compress PDF is not among the page tools that drop them (13 Nov 2026).
      resultNotes: [
        'Pictures that were made smaller can look slightly less sharp up close.',
        'Pages, text, links, form fields, bookmarks and attached files are kept. Earlier saved versions stored inside the file are not, and a digital signature will no longer be valid.',
        'If the file had a password or restrictions, it still has them.',
      ],
      // Page text, a draft for the owner's review (bound-stream-unpacking, issue #7).
      keptNote,
    },
  },
  {
    // The second row of "Make smaller and fix", a Phase 2 tool: one tool with five pages, each page setting its target
    // through its preset (SPEC.md, "one tool with preset pages"), by the agent's choice, as PDF to JPG and PNG set their
    // format. Pictures only, the smallest file given and said, lossless pictures kept lossless (owner, 24 Nov 2026).
    id: 'compress-to-target',
    group: 'smaller',
    runsIn: 'browser',
    phase: 2,
    accepts: ['application/pdf'],
    // Each page links to the others listed here but never to itself (relatedItems in queries.ts).
    related: ['compress-pdf-to-200kb', 'compress-pdf-to-500kb', 'compress-pdf-to-1mb', 'compress-pdf', 'delete-pdf-pages', 'split-pdf'],
    nextSteps: ['fill-pdf-form', 'sign-pdf', 'protect-pdf'],
    pages: [
      {
        slug: 'compress-pdf-to-100kb',
        name: 'Compress PDF to 100 KB',
        summary: 'Make a PDF 100 KB or smaller, if its pictures allow it.',
        title: 'Compress a PDF to 100 KB in your browser - PDFkaro',
        description:
          'Make a PDF 100 KB or smaller for a strict upload limit, by shrinking its pictures step by step. The file stays on your device and is not uploaded.',
        heading: 'Compress a PDF to 100 KB',
        sentence: 'Make a PDF 100 KB or smaller. Your file stays on your device.',
        preset: { target: '100kb' },
        words: { actionLabel: 'Compress to 100 KB and download' },
      },
      {
        slug: 'compress-pdf-to-200kb',
        name: 'Compress PDF to 200 KB',
        summary: 'Make a PDF 200 KB or smaller, if its pictures allow it.',
        title: 'Compress a PDF to 200 KB in your browser - PDFkaro',
        description:
          'Get a scanned PDF down to 200 KB or smaller for an online form, by shrinking its pictures. The file stays on your device and is not uploaded.',
        heading: 'Compress a PDF to 200 KB',
        sentence: 'Make a PDF 200 KB or smaller. Your file stays on your device.',
        preset: { target: '200kb' },
        words: { actionLabel: 'Compress to 200 KB and download' },
      },
      {
        slug: 'compress-pdf-to-500kb',
        name: 'Compress PDF to 500 KB',
        summary: 'Make a PDF 500 KB or smaller, if its pictures allow it.',
        title: 'Compress a PDF to 500 KB in your browser - PDFkaro',
        description:
          'Make a PDF 500 KB or smaller, shrinking only its pictures and keeping text and drawings as they are. The file stays on your device and is not uploaded.',
        heading: 'Compress a PDF to 500 KB',
        sentence: 'Make a PDF 500 KB or smaller. Your file stays on your device.',
        preset: { target: '500kb' },
        words: { actionLabel: 'Compress to 500 KB and download' },
      },
      {
        slug: 'compress-pdf-to-1mb',
        name: 'Compress PDF to 1 MB',
        summary: 'Make a PDF 1 MB or smaller, if its pictures allow it.',
        title: 'Compress a PDF to 1 MB in your browser - PDFkaro',
        description:
          'Bring a PDF of photos or scans to 1 MB or smaller by shrinking its pictures until it fits. The file stays on your device and is not uploaded.',
        heading: 'Compress a PDF to 1 MB',
        sentence: 'Make a PDF 1 MB or smaller. Your file stays on your device.',
        preset: { target: '1mb' },
        words: { actionLabel: 'Compress to 1 MB and download' },
      },
      {
        slug: 'compress-pdf-to-2mb',
        name: 'Compress PDF to 2 MB',
        summary: 'Make a PDF 2 MB or smaller, if its pictures allow it.',
        title: 'Compress a PDF to 2 MB in your browser - PDFkaro',
        description:
          'Make a large PDF 2 MB or smaller, with pictures kept as sharp as the size allows. The file stays on your device and is not uploaded.',
        heading: 'Compress a PDF to 2 MB',
        sentence: 'Make a PDF 2 MB or smaller. Your file stays on your device.',
        preset: { target: '2mb' },
        words: { actionLabel: 'Compress to 2 MB and download' },
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      // Each page names its own button, with its own size, above.
      actionLabel: 'Compress and download',
      writingLabel: 'Writing the compressed file',
      // Never shown: every page has a target, and the result's heading is measured against it (src/widget/target.ts).
      doneHeading: 'Your compressed file is ready',
      failedHeading: 'The compression did not finish.',
      tooFewFiles: 'Choose a PDF file to compress.',
      // A name with the size would be false over the target.
      outputSuffix: 'compressed',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Try on a computer, or split the file first and compress the parts.',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      resultWas: true,
      // Page text, a draft for the owner's review like the result notes.
      sizeTarget: {
        overAdvice:
          'To get under {target}, remove pages you do not need, or split the file and send it in parts.',
      },
      noSmaller: {
        heading: 'This file could not be made smaller.',
        advice:
          'Its pictures are already small, or of a kind this tool leaves alone, and text, drawings and fonts keep their quality, so they cannot be made much smaller. To get under the limit, remove pages you do not need, or split the file and send it in parts.',
      },
      // Passwords are kept, as Compress PDF keeps them (open owner question "Compress PDF keeps passwords").
      resultNotes: [
        'Pictures that were made smaller can look less sharp up close. Text, drawings and fonts keep their quality.',
        'Pages, links, form fields, bookmarks and attached files are kept. Earlier saved versions stored inside the file are not, and a digital signature will no longer be valid.',
        'If the file had a password or restrictions, it still has them.',
      ],
      // Page text, a draft for the owner's review (bound-stream-unpacking, issue #7).
      keptNote,
    },
  },
  {
    // The third row of "Make smaller and fix", a Phase 2 tool. Colours are shown and printed grey through grey stand-in
    // colour spaces, text kept, the original values left in the file (the owner's decisions of 24 Nov 2026, "Everything,
    // kept as text" and "Yes, looks and prints grey"); src/engines/tools/grayscale-pdf.ts.
    id: 'grayscale-pdf',
    group: 'smaller',
    runsIn: 'browser',
    phase: 2,
    accepts: ['application/pdf'],
    related: ['compress-pdf', 'compress-pdf-to-1mb', 'pdf-to-jpg', 'watermark-pdf', 'merge-pdf'],
    nextSteps: ['compress-pdf', 'merge-pdf', 'protect-pdf'],
    pages: [
      {
        slug: 'grayscale-pdf',
        name: 'Grayscale PDF',
        summary: 'Turn the colours in a PDF grey, keeping its text.',
        title: 'Convert a PDF to grayscale in your browser - PDFkaro',
        description: 'Turn the colours in a PDF grey, keeping its text searchable and its links and forms working. The file stays on your device and is not uploaded.',
        heading: 'Convert a PDF to grayscale',
        sentence: 'Turn the colours in a PDF grey and keep its text. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Convert to grayscale and download',
      writingLabel: 'Writing the grayscale file',
      doneHeading: 'Your grayscale file is ready',
      failedHeading: 'The file was not converted.',
      tooFewFiles: 'Choose a PDF file to convert to grayscale.',
      outputSuffix: 'grayscale',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Try on a computer, or split the file first and convert the parts.',
      pageTooLargeAction: 'convert',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      // Page text, a draft for the owner's review like the result notes. Nothing turned grey gives no file.
      noSmaller: {
        heading: 'Nothing in this file was turned grey.',
        advice:
          'No new file was made. Its pages may already use only grey, or their colours may be kinds this tool leaves as they are, such as spot colours, Lab colours or JPEG 2000 pictures.',
      },
      // Passwords are dropped, as for every page tool (the owner's decision of 13 Nov 2026, extended by default).
      resultNotes: [
        "Pages now show in grey, and print in grey on office printers. The text can still be searched. The colours in the pages' drawing and pictures are still stored in the file, and it stays about the same size. A few kinds of colour, such as spot colours, are left as they are; the questions below name them.",
        "Links, form fields, notes, bookmarks, attached files and the document's details are kept. Earlier saved versions stored inside the file are not, and a digital signature will no longer be valid. The new file has no password and no restrictions, even if the file you chose had them.",
      ],
    },
  },
  {
    // The fourth row of "Make smaller and fix". A file qpdf reads is written again by qpdf; any other is read by our own
    // pre-pass and pdf-lib's reader under guards, then written and checked by qpdf; passwords are dropped (the owner's
    // decisions of 28 Nov 2026). The words are drafts for the owner's review.
    id: 'repair-pdf',
    group: 'smaller',
    runsIn: 'browser',
    phase: 2,
    accepts: ['application/pdf'],
    related: ['compress-pdf', 'merge-pdf', 'split-pdf', 'pdf-to-jpg', 'unlock-pdf'],
    nextSteps: ['compress-pdf', 'merge-pdf', 'split-pdf'],
    pages: [
      {
        slug: 'repair-pdf',
        name: 'Repair PDF',
        summary: 'Recover what can still be read from a damaged PDF.',
        title: 'Repair a damaged PDF in your browser - PDFkaro',
        description: 'Recover what can still be read from a damaged PDF. The file stays on your device and is not uploaded. You get it in a new file.',
        heading: 'Repair a damaged PDF',
        sentence: 'Recover what can still be read from a damaged PDF. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      // One wording for "another copy" here and in the too-damaged sentence (tooDamagedSentence in failures.ts).
      damagedAdvice: 'No pages could be found in it. If you have another copy of the file, try that one.',
      // Remove a password's sentence, for a file protected with a certificate or in a way the reader does not know.
      unsupportedAdvice: 'It is protected in a way this tool cannot remove, such as with a certificate. Ask whoever sent it for a copy without this protection.',
      actionLabel: 'Repair and download',
      writingLabel: 'Writing the repaired file',
      doneHeading: 'Your repaired file is ready',
      failedHeading: 'The file was not repaired.',
      tooFewFiles: 'Choose a PDF file to repair.',
      outputSuffix: 'repaired',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Try on a computer.',
      pageTooLargeAction: 'repair',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      // A file with no damage this tool can find gives no new file (owner question 4 of add-repair-pdf, default).
      noSmaller: {
        heading: 'This file has no damage this tool can find.',
        advice: 'No new file was made. You can use your file as it is. If it does not open in one program, try opening it in another.',
      },
      // Passwords are dropped (the owner's decision of 28 Nov 2026, "Drop them").
      resultNotes: [
        "The new file holds every page and part that could be read. Anything lost in the damage, such as missing pages, text or pictures, cannot be brought back. If the file's last save was lost, parts of an earlier version may show. Check the new file before you rely on it.",
        "Links, form fields, bookmarks, attached files and the document's details that could be read are kept. Earlier saved versions stored inside the file are not, and a digital signature will no longer be valid. The new file has no password and no restrictions, even if the file you chose had them.",
      ],
    },
  },
  {
    // The fifth row of "Make smaller and fix". Form fields and comments with their own drawing are drawn into the page as
    // printed and removed, by qpdf with our own steps around it; fields qpdf would draw wrongly are turned away; comments
    // with no drawing keep their words; signature data is removed (the owner's decisions of 28 and 29 Nov 2026). The
    // words are drafts for the owner's review.
    id: 'flatten-pdf',
    group: 'smaller',
    runsIn: 'browser',
    phase: 2,
    accepts: ['application/pdf'],
    related: ['compress-pdf', 'merge-pdf', 'sign-pdf', 'protect-pdf', 'repair-pdf'],
    nextSteps: ['compress-pdf', 'merge-pdf', 'protect-pdf'],
    pages: [
      {
        slug: 'flatten-pdf',
        name: 'Flatten PDF',
        summary: 'Make form fields and comments a fixed part of the page, so they can no longer be filled in or edited.',
        title: 'Flatten a PDF in your browser - PDFkaro',
        description: 'Make form fields and comments part of the page, so they can no longer be filled in or edited. The file stays on your device and is not uploaded.',
        heading: 'Flatten a PDF',
        sentence: 'Make form fields and comments a fixed part of the page, so they can no longer be filled in or edited. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      // A file this tool reads but will not flatten (design decision 11 of add-flatten-pdf).
      unsupportedHeading: 'cannot be flattened by this tool.',
      unsupportedAdvice:
        'It may have fields that cannot be drawn the way your PDF reader shows them yet. For example, fields with letters outside Western European ones, fields of several lines, centred text, or password fields. A page may also have too many comments, or the file may be too large to check. Open it in your PDF reader and print it to a new PDF instead.',
      actionLabel: 'Flatten and download',
      writingLabel: 'Writing the flattened file',
      doneHeading: 'Your flattened file is ready',
      failedHeading: 'The file was not flattened.',
      tooFewFiles: 'Choose a PDF file to flatten.',
      outputSuffix: 'flattened',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Try on a computer.',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      noSmaller: {
        heading: 'There is nothing to flatten in this file.',
        advice: 'No new file was made. It has no form fields, and no comments with a drawing of their own. This tool does not flatten links, bookmarks or attached files.',
      },
      // Passwords are dropped, as for every page tool (the owner's decision of 13 Nov 2026, extended by default).
      resultNotes: [
        'Form fields and comments that have their own drawing are now part of the page, as they look when printed. The words written in those comments, other than what is drawn on the page, are not kept. Comments with no drawing of their own keep their words. Text under a drawn mark, such as a black box, and the hidden part of a long field value can still be found and copied. Redaction marks not yet applied are kept as marks, and nothing under them is removed.',
        "Links, attached files, bookmarks and the document's details are kept. In a file with accessibility tags, a screen reader may not read the drawn field values. A digital signature is removed; only its look is kept. The new file has no password and no restrictions, even if the file you chose had them.",
      ],
    },
  },
  {
    // The catalogue's "HEIC, WebP, TIFF to PDF", built as WebP and TIFF to PDF: HEIC is left out for now and
    // /heic-to-pdf is not published (the owner's decision of 29 Nov 2026). Its pages also take JPG and PNG. The limits
    // on decoded pixels and work (the owner's decision of 30 Nov 2026) are written in src/engines/tiff.ts and
    // src/widget/budget.ts. Wording below is a draft for the owner to review.
    id: 'webp-tiff-to-pdf',
    group: 'to-pdf',
    runsIn: 'browser',
    phase: 2,
    accepts: ['image/webp', 'image/tiff', 'image/jpeg', 'image/png'],
    related: ['jpg-to-pdf', 'merge-pdf', 'compress-pdf', 'pdf-to-jpg', 'rotate-pdf'],
    nextSteps: ['compress-pdf', 'merge-pdf', 'add-page-numbers-to-pdf'],
    pages: [
      {
        slug: 'webp-to-pdf',
        name: 'WebP to PDF',
        summary: 'Turn WebP pictures into one PDF.',
        title: 'Convert WebP to PDF in your browser - PDFkaro',
        description: 'Turn WebP pictures into one PDF, in the order you choose. The pictures stay on your device and are not uploaded.',
        heading: 'Convert WebP to PDF',
        sentence: 'Turn one or more WebP pictures into one PDF. Files stay on your device.',
      },
      {
        slug: 'tiff-to-pdf',
        name: 'TIFF to PDF',
        summary: 'Turn TIFF scans and faxes into one PDF.',
        title: 'Convert TIFF to PDF in your browser - PDFkaro',
        description: 'Turn TIFF scans and faxes into one PDF, every page included. The files stay on your device and are not uploaded.',
        heading: 'Convert TIFF to PDF',
        sentence: 'Turn TIFF scans and faxes into one PDF, every page included. Files stay on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose pictures',
      addLabel: 'Add more pictures',
      dropHint: 'You can also drop pictures anywhere on this page, or paste them.',
      acceptsName: 'a WebP, TIFF, JPG or PNG picture',
      refusedAdvice: 'To add a picture of another kind, save it as a JPG or PNG first.',
      heicRefusal: {
        sentence: 'is a HEIC photo, which this tool cannot read.',
        adviceOne: 'Open it in a photo app, save a copy as a JPG, and add the copy.',
        adviceMany: 'Open them in a photo app, save copies as JPGs, and add the copies.',
      },
      unsupportedAdvice: 'Open it in a photo or scanning app, save a copy as a PNG or JPG, and add the copy.',
      damagedAdvice: 'Open it in a photo app, save a copy, and add the copy.',
      tooLarge: {
        row: 'Too large to convert',
        pageSide: 'This tool can convert pages of up to 65,535 pixels across and down.',
        pageMemory: 'This tool can convert pages that take up to 256 MB.',
        pageAdvice: 'Open it in a scanning app, save a smaller copy, and add the copy.',
        work: 'would take this tool past what it can convert in one go.',
        workSharedAdvice: 'Convert it on its own, or in a second PDF.',
        workAloneAdvice: 'Open it in a scanning app, save it as several smaller files, and add those.',
        pixelsLimit: 'This tool can convert pictures of up to 100 million pixels.',
        pixelsAdvice: 'Open it in a photo app, save a smaller copy, and add the copy.',
      },
      browserCannot: { row: 'Cannot be read in this browser', heading: 'cannot be read in this browser.', advice: 'Try another browser, or save it as a PNG or JPG first.' },
      listNote: 'Each picture, and each page of a TIFF, becomes one page, in this order.',
      listPages: 'when-several',
      namesLongFile: true,
      actionLabel: 'Convert and download',
      writingLabel: 'Writing the PDF',
      doneHeading: 'Your PDF is ready',
      failedHeading: 'The conversion did not finish.',
      tooFewFiles: 'Choose a picture to convert.',
      // The extension changes, so no word is added: scan.tif gives scan.pdf.
      outputSuffix: '',
      minFiles: 1,
      multiple: true,
      resultPages: 'sum',
      memoryAdvice: 'Try fewer pictures, or smaller ones.',
      items: 'files',
      itemControls: true,
      outputs: 'one',
      resultNotes: ['The pictures’ details, such as the camera, the date and the place, are not copied into the PDF.'],
    },
  },
  {
    // Word to PDF (add-office-to-pdf): our own reading and page setting, in the browser.
    id: 'word-to-pdf',
    group: 'to-pdf',
    runsIn: 'browser',
    phase: 2,
    held: true,
    accepts: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    related: ['excel-to-pdf', 'powerpoint-to-pdf', 'html-to-pdf', 'text-to-pdf', 'pdf-to-word', 'merge-pdf'],
    nextSteps: ['compress-pdf', 'merge-pdf', 'protect-pdf'],
    pages: [
      {
        slug: 'word-to-pdf',
        name: 'Word to PDF',
        summary: 'Turn a Word document (.docx) into a PDF.',
        title: 'Convert Word to PDF in your browser - PDFkaro',
        description: 'Turn a Word document into a PDF, with its headings, tables and pictures. The file stays on your device and is not uploaded.',
        heading: 'Convert Word to PDF',
        sentence: 'Turn a Word document into a PDF. It can look a little different from Word’s own. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a Word document',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a Word document',
      damagedAdvice: 'Open it in Word, save a new copy, and choose the copy.',
      office: {
        'old-office': { heading: 'is in an older Word format, or has a password.', advice: 'Open it in Word, save a copy as a Word document (.docx) with no password, and choose the copy.' },
        'other-office': { heading: 'is not a Word document.', advice: 'For a workbook use Excel to PDF. For slides use PowerPoint to PDF.' },
        'large-office': { heading: 'has too much inside for this tool to convert.', advice: 'Split it into smaller documents and convert them one at a time.' },
      },
      listPages: false,
      noPictures: true,
      actionLabel: 'Convert to PDF and download',
      writingLabel: 'Writing the PDF',
      doneHeading: 'Your PDF is ready',
      failedHeading: 'The conversion did not finish.',
      tooFewFiles: 'Choose a Word document to convert.',
      // The extension changes, so no word is added.
      outputSuffix: '',
      minFiles: 1,
      multiple: false,
      resultPages: 'none',
      memoryAdvice: 'Try on a computer, or split the document and convert the parts.',
      outputTooLarge: { problem: 'This file has too much inside to convert', advice: 'Split it into smaller documents and convert them one at a time.' },
      items: 'files',
      itemControls: false,
      outputs: 'one',
      noSmaller: { heading: 'There is nothing to convert in this file.', advice: 'No PDF was made. Check that you chose the right file.' },
      resultNotes: [
        'Check the PDF before you send it. Charts, SmartArt, comments and some kinds of picture are left out, and lines and pages can break in other places than in Word.',
        'Letters your device has no font for show as empty boxes.',
      ],
    },
  },
  {
    // Excel to PDF (add-office-to-pdf): each sheet on pages of its own, its numbers as the workbook last saved them.
    id: 'excel-to-pdf',
    group: 'to-pdf',
    runsIn: 'browser',
    phase: 2,
    held: true,
    accepts: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    related: ['word-to-pdf', 'powerpoint-to-pdf', 'html-to-pdf', 'pdf-to-excel', 'merge-pdf', 'compress-pdf'],
    nextSteps: ['compress-pdf', 'merge-pdf', 'protect-pdf'],
    pages: [
      {
        slug: 'excel-to-pdf',
        name: 'Excel to PDF',
        summary: 'Turn an Excel workbook or spreadsheet (.xlsx) into a PDF.',
        title: 'Convert Excel to PDF in your browser - PDFkaro',
        description: 'Turn an Excel workbook into a PDF, each sheet on a new page. The file stays on your device and is not uploaded.',
        heading: 'Convert Excel to PDF',
        sentence: 'Turn an Excel workbook into a PDF, each sheet on a new page. It can look a little different from Excel’s own. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose an Excel workbook',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'an Excel workbook',
      damagedAdvice: 'Open it in Excel, save a new copy, and choose the copy.',
      office: {
        'old-office': { heading: 'is in an older Excel format, or has a password.', advice: 'Open it in Excel, save a copy as an Excel workbook (.xlsx) with no password, and choose the copy.' },
        'other-office': { heading: 'is not an Excel workbook.', advice: 'For a document use Word to PDF. For slides use PowerPoint to PDF.' },
        'large-office': { heading: 'has too much inside for this tool to convert.', advice: 'Split it into smaller workbooks and convert them one at a time.' },
      },
      listPages: false,
      noPictures: true,
      actionLabel: 'Convert to PDF and download',
      writingLabel: 'Writing the PDF',
      doneHeading: 'Your PDF is ready',
      failedHeading: 'The conversion did not finish.',
      tooFewFiles: 'Choose an Excel workbook to convert.',
      // The extension changes, so no word is added.
      outputSuffix: '',
      minFiles: 1,
      multiple: false,
      resultPages: 'none',
      memoryAdvice: 'Try on a computer, or split the workbook and convert the parts.',
      outputTooLarge: { problem: 'This file has too much inside to convert', advice: 'Split it into smaller workbooks and convert them one at a time.' },
      items: 'files',
      itemControls: false,
      outputs: 'one',
      noSmaller: { heading: 'There is nothing to convert in this file.', advice: 'No PDF was made. Check that you chose the right file.' },
      resultNotes: [
        'Check the PDF before you send it. Charts, some kinds of picture and hidden sheets are left out. Numbers are as the workbook last saved them.',
        'Letters your device has no font for show as empty boxes.',
      ],
    },
  },
  {
    // PowerPoint to PDF (add-office-to-pdf): one page a slide.
    id: 'powerpoint-to-pdf',
    group: 'to-pdf',
    runsIn: 'browser',
    phase: 2,
    held: true,
    accepts: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
    related: ['word-to-pdf', 'excel-to-pdf', 'html-to-pdf', 'pdf-to-powerpoint', 'merge-pdf', 'compress-pdf'],
    nextSteps: ['compress-pdf', 'merge-pdf', 'protect-pdf'],
    pages: [
      {
        slug: 'powerpoint-to-pdf',
        name: 'PowerPoint to PDF',
        summary: 'Turn a PowerPoint presentation (.pptx) into a PDF, one page a slide.',
        title: 'Convert PowerPoint to PDF in your browser - PDFkaro',
        description: 'Turn a PowerPoint presentation into a PDF, one page a slide. The file stays on your device and is not uploaded.',
        heading: 'Convert PowerPoint to PDF',
        sentence: 'Turn a presentation into a PDF, one page a slide. It can look a little different from PowerPoint’s own. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PowerPoint presentation',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PowerPoint presentation',
      damagedAdvice: 'Open it in PowerPoint, save a new copy, and choose the copy.',
      office: {
        'old-office': { heading: 'is in an older PowerPoint format, or has a password.', advice: 'Open it in PowerPoint, save a copy as a PowerPoint presentation (.pptx) with no password, and choose the copy.' },
        'other-office': { heading: 'is not a PowerPoint presentation.', advice: 'For a document use Word to PDF. For a workbook use Excel to PDF.' },
        'large-office': { heading: 'has too much inside for this tool to convert.', advice: 'Split it into smaller presentations and convert them one at a time.' },
      },
      listPages: false,
      noPictures: true,
      actionLabel: 'Convert to PDF and download',
      writingLabel: 'Writing the PDF',
      doneHeading: 'Your PDF is ready',
      failedHeading: 'The conversion did not finish.',
      tooFewFiles: 'Choose a PowerPoint presentation to convert.',
      // The extension changes, so no word is added.
      outputSuffix: '',
      minFiles: 1,
      multiple: false,
      resultPages: 'none',
      memoryAdvice: 'Try on a computer, or split the presentation and convert the parts.',
      outputTooLarge: { problem: 'This file has too much inside to convert', advice: 'Split it into smaller presentations and convert them one at a time.' },
      items: 'files',
      itemControls: false,
      outputs: 'one',
      noSmaller: { heading: 'There is nothing to convert in this file.', advice: 'No PDF was made. Check that you chose the right file.' },
      resultNotes: [
        'Check the PDF before you send it. Charts, SmartArt, some kinds of picture, hidden slides, speaker notes and animations are left out.',
        'Letters your device has no font for show as empty boxes.',
      ],
    },
  },
  {
    // Web page to PDF (add-office-to-pdf): a page saved as a file, read as text by our own code and never opened as a page.
    id: 'web-page-to-pdf',
    group: 'to-pdf',
    runsIn: 'browser',
    phase: 3,
    held: true,
    accepts: ['text/html'],
    related: ['word-to-pdf', 'markdown-to-pdf', 'text-to-pdf', 'jpg-to-pdf', 'merge-pdf', 'compress-pdf'],
    nextSteps: ['compress-pdf', 'merge-pdf', 'protect-pdf'],
    pages: [
      {
        slug: 'html-to-pdf',
        name: 'Web page to PDF',
        summary: 'Turn a saved web page or website file (HTML) into a PDF.',
        title: 'Convert a saved web page (HTML) to PDF - PDFkaro',
        description: 'Turn a web page saved as an HTML or MHTML file into a plain PDF. The file stays on your device and is not uploaded.',
        heading: 'Convert a saved web page to PDF',
        sentence: 'Turn a web page you have saved as a file into a plain PDF. It cannot open a web address. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a saved web page',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a saved web page',
      damagedAdvice: 'Open the page in your browser, save it again, and choose the new file.',
      office: {
        'large-office': { heading: 'has too much inside for this tool to convert.', advice: 'Open it in your browser, choose Print, and save it as a PDF there.' },
        'web-archive': { heading: 'is a Safari web archive, which this tool cannot read.', advice: 'Open it in Safari, choose Print, and save it as a PDF there.' },
      },
      listPages: false,
      noPictures: true,
      actionLabel: 'Convert to PDF and download',
      writingLabel: 'Writing the PDF',
      doneHeading: 'Your PDF is ready',
      failedHeading: 'The conversion did not finish.',
      tooFewFiles: 'Choose a saved web page to convert.',
      // The extension changes, so no word is added.
      outputSuffix: '',
      minFiles: 1,
      multiple: false,
      resultPages: 'none',
      memoryAdvice: 'Try on a computer, or print the page to a PDF from your browser.',
      outputTooLarge: { problem: 'This file has too much inside to convert', advice: 'Open it in your browser, choose Print, and save it as a PDF there.' },
      items: 'files',
      itemControls: false,
      outputs: 'one',
      // The values are also listed in src/widget/option-values.ts, which the engine reads.
      options: [
        {
          kind: 'choice',
          key: 'paper',
          legend: 'Paper size',
          initial: 'a4',
          choices: [
            { value: 'a4', label: 'A4, 210 by 297 mm' },
            { value: 'letter', label: 'Letter, 8.5 by 11 inches' },
          ],
        },
      ],
      noSmaller: { heading: 'There are no words in this saved page.', advice: 'Some pages load their words only when they are online. Open the page in your browser, choose Print, and save it as a PDF.' },
      resultNotes: [
        'Check the PDF before you send it. It holds the page’s words, tables and links, not its look, and can show words the page hides. Pictures that are not inside the file are left out.',
        'Letters your device has no font for show as empty boxes.',
      ],
    },
  },
  {
    // Text or Markdown to PDF (add-text-tools): one tool with two pages, each setting how the file is read through its
    // preset. Western European letters only until issue #20; a file with others is turned away, naming them.
    id: 'text-to-pdf',
    group: 'to-pdf',
    runsIn: 'browser',
    phase: 3,
    accepts: ['text/plain', 'text/markdown'],
    related: ['text-to-pdf', 'markdown-to-pdf', 'pdf-to-text', 'pdf-to-markdown', 'merge-pdf', 'add-page-numbers-to-pdf'],
    nextSteps: ['add-page-numbers-to-pdf', 'merge-pdf', 'protect-pdf'],
    pages: [
      {
        slug: 'text-to-pdf',
        name: 'Text to PDF',
        summary: 'Turn a plain text file into a PDF.',
        title: 'Convert text to PDF in your browser - PDFkaro',
        description: 'Turn a plain text file into a PDF with A4 or Letter pages. The file stays on your device and is not uploaded.',
        heading: 'Convert text to PDF',
        sentence: 'Turn a plain text file into a PDF you can print. Your file stays on your device.',
        preset: { format: 'text' },
      },
      {
        slug: 'markdown-to-pdf',
        name: 'Markdown to PDF',
        summary: 'Turn a Markdown file into a PDF with headings and lists.',
        title: 'Convert Markdown to PDF in your browser - PDFkaro',
        description: 'Turn a Markdown file into a PDF with headings, lists and links. The file stays on your device and is not uploaded.',
        heading: 'Convert Markdown to PDF',
        sentence: 'Turn a Markdown file into a PDF with headings, lists and links. Your file stays on your device.',
        preset: { format: 'markdown' },
        words: {
          pickerLabel: 'Choose a Markdown file',
          tooFewFiles: 'Choose a Markdown file to convert.',
          resultNotes: [
            'Pictures are not put into the PDF, only their descriptions. Tables are kept as they were typed.',
            'The PDF has no title or author, and its headings are not marked for screen readers.',
          ],
        },
      },
    ],
    widget: {
      pickerLabel: 'Choose a text file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a text file',
      refusedAdvice: 'To convert a document from a word processor, save it as plain text (UTF-8) first.',
      unsupportedAdvice: 'It can write English and most Western European languages for now, not other scripts or emoji. Take those characters out, or print the file to PDF from the program that opens it.',
      damagedHeading: 'is not saved in a way this tool can read.',
      damagedAdvice: 'It may be saved in an older encoding. Open it in a text editor, save it as UTF-8, and choose it again.',
      listPages: false,
      noPictures: true,
      actionLabel: 'Convert and download',
      writingLabel: 'Writing the PDF',
      doneHeading: 'Your PDF is ready',
      failedHeading: 'The conversion did not finish.',
      tooFewFiles: 'Choose a text file to convert.',
      // The extension changes, so no word is added: notes.txt gives notes.pdf.
      outputSuffix: '',
      minFiles: 1,
      multiple: false,
      resultPages: 'none',
      memoryAdvice: 'Split the text into smaller files and convert them one at a time.',
      outputTooLarge: { problem: 'This file would make more than 10,000 pages', advice: 'Split the text into smaller files and convert them one at a time.' },
      items: 'files',
      itemControls: false,
      outputs: 'one',
      // The values are also listed in src/widget/option-values.ts, which the engine reads.
      options: [
        {
          kind: 'choice',
          key: 'paper',
          legend: 'Paper size',
          initial: 'a4',
          choices: [
            { value: 'a4', label: 'A4, 210 by 297 mm' },
            { value: 'letter', label: 'Letter, 8.5 by 11 inches' },
          ],
        },
      ],
      noSmaller: { heading: 'There are no words in this file.', advice: 'No PDF was made. Check that you chose the right file.' },
      resultNotes: ['The PDF has no title or author, and it is not marked up for screen readers.'],
    },
  },
  {
    // Scan to PDF (add-picture-tools, design decision 4): photos of pages from the phone's camera or its pictures.
    id: 'scan-to-pdf',
    group: 'to-pdf',
    runsIn: 'browser',
    phase: 3,
    accepts: ['image/jpeg', 'image/png'],
    related: ['jpg-to-pdf', 'merge-pdf', 'compress-pdf', 'rotate-pdf', 'rearrange-pdf-pages'],
    nextSteps: ['compress-pdf', 'merge-pdf', 'add-page-numbers-to-pdf'],
    pages: [
      {
        slug: 'scan-to-pdf',
        name: 'Scan to PDF',
        summary: 'Turn photos of paper pages into one PDF.',
        title: 'Scan to PDF with a phone camera - PDFkaro',
        description: 'Take photos of paper pages and turn them into one PDF, one page each. The photos stay on your device and are not uploaded.',
        heading: 'Scan to PDF',
        sentence: 'Take a photo of each paper page and turn the photos into one PDF. Files stay on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose pictures',
      addLabel: 'Add more pictures',
      cameraLabel: 'Take a photo',
      dropHint: 'On a phone, “Take a photo” opens the camera. You can also choose photos you have already taken, drop them on this page, or paste them.',
      acceptsName: 'a JPG or PNG picture',
      refusedAdvice: 'To add a picture of another kind, save it as a JPG or PNG first.',
      unsupportedAdvice: 'Open it in a photo app, save a copy as a JPG, and add the copy.',
      damagedAdvice: 'Open it in a photo app, save a copy, and add the copy.',
      tooLarge: {
        row: 'Too large to convert',
        work: 'would take this tool past what it can convert in one go.',
        workAloneAdvice: 'Save a copy with fewer pixels, and add the copy.',
        pixelsLimit: 'This tool can convert pictures of up to 100 million pixels.',
        pixelsAdvice: 'Open it in a photo app, save a smaller copy, and add the copy.',
      },
      listNote: 'Each picture becomes one page, in this order.',
      listPages: false,
      options: [
        {
          kind: 'choice',
          key: 'look',
          legend: 'How the pages should look',
          initial: 'taken',
          choices: [
            { value: 'taken', label: 'As taken, in colour' },
            { value: 'black-white', label: 'Black and white, for pages of text' },
          ],
        },
      ],
      actionLabel: 'Convert and download',
      writingLabel: 'Writing the PDF',
      doneHeading: 'Your PDF is ready',
      failedHeading: 'The conversion did not finish.',
      tooFewFiles: 'Choose a picture to convert.',
      // The extension changes, so no word is added: IMG_2041.jpg gives IMG_2041.pdf.
      outputSuffix: '',
      minFiles: 1,
      multiple: true,
      resultPages: 'sum',
      memoryAdvice: 'Try fewer pictures, or smaller ones.',
      items: 'files',
      itemControls: true,
      outputs: 'one',
      resultNotes: ['The pages are pictures, so the words on them cannot be searched or copied.', 'The photos’ details, such as the camera, the date and the place, are not copied into the PDF.'],
    },
  },
  {
    // The first two rows of "Convert from PDF", one tool with two pages by the agent's choice, after the
    // owner's Image to PDF decision (13 Nov 2026). Each page sets the format through its preset.
    id: 'pdf-to-images',
    group: 'from-pdf',
    runsIn: 'browser',
    phase: 1,
    accepts: ['application/pdf'],
    // Each page links to the other; a page never links to itself (relatedItems in queries.ts).
    related: ['pdf-to-jpg', 'pdf-to-png', 'jpg-to-pdf', 'extract-pdf-pages', 'compress-pdf', 'split-pdf'],
    nextSteps: ['image-to-pdf'],
    pages: [
      {
        slug: 'pdf-to-jpg',
        name: 'PDF to JPG',
        summary: 'Turn each page of a PDF into a JPG picture.',
        title: 'Convert PDF to JPG in your browser - PDFkaro',
        description: 'Turn each page of a PDF into a JPG picture. The file stays on your device and is not uploaded.',
        heading: 'Convert PDF to JPG',
        sentence: 'Turn each page of a PDF into a JPG picture. Your file stays on your device.',
        preset: { format: 'jpg' },
        words: {
          actionLabel: 'Convert to JPG and download',
          outputExtension: 'jpg',
          resultNotes: ['Each page is a JPG picture at 150 pixels to the inch. The PDF itself was not changed.'],
        },
      },
      {
        slug: 'pdf-to-png',
        name: 'PDF to PNG',
        summary: 'Turn each page of a PDF into a PNG picture.',
        title: 'Convert PDF to PNG in your browser - PDFkaro',
        description: 'Turn each page of a PDF into a PNG picture. The file stays on your device and is not uploaded.',
        heading: 'Convert PDF to PNG',
        sentence: 'Turn each page of a PDF into a PNG picture. Your file stays on your device.',
        preset: { format: 'png' },
        words: {
          actionLabel: 'Convert to PNG and download',
          outputExtension: 'png',
          resultNotes: ['Each page is a PNG picture at 150 pixels to the inch, without loss. The PDF itself was not changed.'],
        },
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      // Each page names its own button, result notes and extension, above.
      actionLabel: 'Convert and download',
      writingLabel: 'Writing the zip',
      doneHeading: 'Your download is ready',
      failedHeading: 'The conversion did not finish.',
      tooFewFiles: 'Choose a PDF file to convert.',
      // The extension changes, so no word is added: report.pdf gives report.jpg, or report.zip for several pages.
      outputSuffix: '',
      minFiles: 1,
      multiple: false,
      resultPages: 'none',
      memoryAdvice: 'Try on a computer, or split the file first and convert the parts.',
      zipLimitAdvice: 'Split the file first, then convert the parts.',
      // PDF.js's bounds (add-thumbnail-cap): a page with too much drawing on it stops the job.
      pageTooLargeAction: 'convert',
      items: 'files',
      itemControls: false,
      outputs: 'several',
      partSuffix: 'page',
      resultNotes: [],
    },
  },
  {
    // The first Phase 2 row of "Convert from PDF" (add-pdf-to-text): the text of every page, read by PDF.js, as one
    // plain UTF-8 file. OCR PDF and PDF to Word are linked once they are published.
    id: 'pdf-to-text',
    group: 'from-pdf',
    runsIn: 'browser',
    phase: 2,
    accepts: ['application/pdf'],
    related: ['pdf-to-jpg', 'pdf-to-png', 'extract-pdf-pages', 'split-pdf', 'ocr-pdf', 'pdf-to-word'],
    nextSteps: [],
    pages: [
      {
        slug: 'pdf-to-text',
        name: 'PDF to text',
        summary: 'Copy the text of a PDF into a plain text file.',
        title: 'Convert PDF to text in your browser - PDFkaro',
        description: 'Copy the text of a PDF into a plain text file. The file stays on your device and is not uploaded.',
        heading: 'Convert PDF to text',
        sentence: 'Copy the text of a PDF into a plain text file. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Convert to text and download',
      writingLabel: 'Writing the text file',
      doneHeading: 'Your text file is ready',
      failedHeading: 'The conversion did not finish.',
      tooFewFiles: 'Choose a PDF file to convert.',
      // The extension changes, so no word is added: report.pdf gives report.txt.
      outputSuffix: '',
      outputExtension: 'txt',
      minFiles: 1,
      multiple: false,
      resultPages: 'none',
      memoryAdvice: 'Try on a computer, or split the file first and convert the parts.',
      // PDF.js's bounds (add-thumbnail-cap): a page with too much drawing on it stops the job.
      pageTooLargeAction: 'convert',
      // The engine's OutputTooLarge (src/widget/zip-limits.ts), through outputTooLargeSentence in src/widget/failures.ts.
      outputTooLarge: { problem: 'This file has too much text to copy', advice: 'Use Split PDF first, then convert the parts.' },
      items: 'files',
      itemControls: false,
      outputs: 'one',
      noSmaller: {
        heading: 'No text was found in this file.',
        advice: 'A scan or a photo of pages holds pictures of words, not text. Text in Chinese, Japanese or Korean in some files cannot be read by this tool either.',
      },
      resultNotes: [
        'The PDF itself was not changed.',
        'A page that is a scan or a picture has no text to copy, so the file has only the line with its page number.',
        'Letters in Hindi, Telugu, Arabic and other scripts with joined letters may be missing (each shown as the replacement mark �) or out of order. Check the text before you use it.',
        'A line “Some text on page 3 may be missing” means this tool may not have read all the text on that page, often Chinese, Japanese or Korean.',
      ],
    },
  },
  {
    // The fourth row of "Convert from PDF" (add-extract-images): the pictures each page draws, found by reading its
    // drawing instructions, each once, in page order, as JPG or PNG files holding the stored picture data. The owner's
    // decisions B1 to B5 of 1 Dec 2026: as stored, no mask; kinds a JPG or PNG cannot hold as stored left out and named;
    // camera details removed from JPGs; the pictures the pages show; over 100 million pixels left out.
    id: 'extract-images',
    group: 'from-pdf',
    runsIn: 'browser',
    phase: 2,
    accepts: ['application/pdf'],
    related: ['pdf-to-jpg', 'pdf-to-png', 'pdf-to-text', 'extract-pdf-pages', 'compress-pdf', 'jpg-to-pdf'],
    nextSteps: ['image-to-pdf'],
    pages: [
      {
        slug: 'extract-images-from-pdf',
        name: 'Extract images',
        summary: 'Save the pictures inside a PDF as JPG and PNG files.',
        title: 'Extract images from a PDF in your browser - PDFkaro',
        description: 'Save the pictures inside a PDF as JPG and PNG files. The file stays on your device and is not uploaded.',
        heading: 'Extract images from a PDF',
        sentence: 'Save the pictures inside a PDF as JPG and PNG files. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Extract images and download',
      writingLabel: 'Writing the zip',
      doneHeading: 'Your download is ready',
      failedHeading: 'The pictures could not be copied out.',
      tooFewFiles: 'Choose a PDF file to extract images from.',
      // The extension changes, so no word is added: report.pdf gives report.jpg or report.png, or report.zip for several.
      outputSuffix: '',
      // Each output is a JPG or a PNG, named by its first bytes (pictureExtension in src/widget/format.ts).
      outputExtension: 'picture',
      minFiles: 1,
      multiple: false,
      resultPages: 'none',
      memoryAdvice: 'Try on a computer, or split the file first and extract images from the parts.',
      zipLimitAdvice: 'Split the file first, then extract images from the parts.',
      // The engine's OutputTooLarge (src/widget/zip-limits.ts), through outputTooLargeSentence in src/widget/failures.ts.
      outputTooLarge: { problem: 'This file has too much in it to copy its pictures out', advice: 'Use Split PDF first, then extract images from the parts.' },
      items: 'files',
      itemControls: false,
      outputs: 'several',
      partSuffix: 'picture',
      noSmaller: {
        heading: 'No pictures could be copied out of this file.',
        advice: 'Text and drawn shapes are not pictures, and some kinds of picture cannot be copied out (listed below). PDF to JPG can make a picture of each whole page.',
      },
      resultNotes: [
        'The pictures hold the same picture data as in the PDF: JPGs without camera details, other pictures as PNG without loss. Neither keeps a colour profile. The PDF itself was not changed.',
        'Each picture comes out once and whole, at its stored size, possibly sideways. That includes parts a page hides: outside a crop, under a box or a redaction mark not yet applied, or in a hidden layer. Where a page’s drawing could not be read, every picture the page lists comes out, even one it may not show.',
        'Some kinds of pictures are not copied out. The list is below the tool.',
        'Transparency is not kept: see-through parts may show black, white or whatever the file stores there, which can be part of the picture the PDF hides.',
      ],
    },
  },
  {
    // PDF to Word (add-pdf-to-office): paragraphs, lists and tables worked out from where the words stand.
    id: 'pdf-to-word',
    group: 'from-pdf',
    runsIn: 'browser',
    phase: 2,
    held: true,
    accepts: ['application/pdf'],
    related: ['pdf-to-excel', 'pdf-to-powerpoint', 'pdf-to-text', 'ocr-pdf', 'word-to-pdf', 'split-pdf'],
    nextSteps: [],
    pages: [
      {
        slug: 'pdf-to-word',
        name: 'PDF to Word',
        summary: 'Turn a PDF into a Word document (.docx) you can edit.',
        title: 'Convert PDF to Word in your browser - PDFkaro',
        description: 'Turn a PDF into a Word document you can edit, with its headings, tables and pictures. The file stays on your device and is not uploaded.',
        heading: 'Convert PDF to Word',
        sentence: 'Turn a PDF into a Word document you can edit. It works best on simple pages. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Convert to Word and download',
      writingLabel: 'Writing the Word document',
      doneHeading: 'Your Word document is ready',
      failedHeading: 'The conversion did not finish.',
      tooFewFiles: 'Choose a PDF file to convert.',
      // The extension changes, so no word is added: report.pdf gives report.docx.
      outputSuffix: '',
      outputExtension: 'docx',
      minFiles: 1,
      multiple: false,
      resultPages: 'none',
      memoryAdvice: 'Try on a computer, or split the file first and convert the parts.',
      pageTooLargeAction: 'convert',
      outputTooLarge: { problem: 'This file would make a document too large', advice: 'Use Split PDF first, then convert the parts.' },
      items: 'files',
      itemControls: false,
      outputs: 'one',
      noSmaller: { heading: 'No words were found in this PDF.', advice: 'It may be a scan, which holds pictures of words. Use Make a scan searchable first, then convert the new file here. Some Chinese, Japanese and Korean text cannot be read either.' },
      resultNotes: [
        'Read it through beside the PDF. Headings, columns and tables are worked out from where the words stand, so some may be wrong. A scanned page comes out as a picture.',
        'A page with many letters this tool cannot read, in Hindi, Telugu, Arabic and some other scripts, comes out as a picture too. Words under a shape or a picture, such as a black box, can be copied. Some Chinese, Japanese and Korean text cannot be read at all, and is then missing.',
      ],
    },
  },
  {
    // PDF to Excel (add-pdf-to-office): a sheet a page, tables in cells, no formulas.
    id: 'pdf-to-excel',
    group: 'from-pdf',
    runsIn: 'browser',
    phase: 3,
    held: true,
    accepts: ['application/pdf'],
    related: ['pdf-to-word', 'pdf-to-powerpoint', 'pdf-to-text', 'ocr-pdf', 'excel-to-pdf', 'split-pdf'],
    nextSteps: [],
    pages: [
      {
        slug: 'pdf-to-excel',
        name: 'PDF to Excel',
        summary: 'Put the tables in a PDF into an Excel spreadsheet (.xlsx).',
        title: 'Convert PDF to Excel in your browser - PDFkaro',
        description: 'Put the tables in a PDF into an Excel workbook, a sheet for each page. The file stays on your device and is not uploaded.',
        heading: 'Convert PDF to Excel',
        sentence: 'Put the tables in a PDF into an Excel workbook. It works best on simple tables. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Convert to Excel and download',
      writingLabel: 'Writing the Excel workbook',
      doneHeading: 'Your Excel workbook is ready',
      failedHeading: 'The conversion did not finish.',
      tooFewFiles: 'Choose a PDF file to convert.',
      // The extension changes, so no word is added: report.pdf gives report.xlsx.
      outputSuffix: '',
      outputExtension: 'xlsx',
      minFiles: 1,
      multiple: false,
      resultPages: 'none',
      memoryAdvice: 'Try on a computer, or split the file first and convert the parts.',
      pageTooLargeAction: 'convert',
      outputTooLarge: { problem: 'This file would make a workbook too large', advice: 'Use Split PDF first, then convert the parts.' },
      items: 'files',
      itemControls: false,
      outputs: 'one',
      noSmaller: { heading: 'No words were found in this PDF.', advice: 'It may be a scan, which holds pictures of words. Use Make a scan searchable first, then convert the new file here. Some Chinese, Japanese and Korean text cannot be read either.' },
      resultNotes: [
        'Check the numbers against the PDF. A comma is read as a thousands mark and a point as the decimal mark. Pictures and scanned pages are left out.',
        'Letters in Hindi, Telugu, Arabic and some other scripts may be missing or out of order. Words under a shape or a picture, such as a black box, can be copied. Some Chinese, Japanese and Korean text cannot be read at all, and is then missing.',
      ],
    },
  },
  {
    // PDF to PowerPoint (add-pdf-to-office): a slide a page, its words in text boxes over a picture of the rest.
    id: 'pdf-to-powerpoint',
    group: 'from-pdf',
    runsIn: 'browser',
    phase: 3,
    held: true,
    accepts: ['application/pdf'],
    related: ['pdf-to-word', 'pdf-to-excel', 'pdf-to-jpg', 'powerpoint-to-pdf', 'split-pdf', 'ocr-pdf'],
    nextSteps: [],
    pages: [
      {
        slug: 'pdf-to-powerpoint',
        name: 'PDF to PowerPoint',
        summary: 'Turn the pages of a PDF into PowerPoint slides (.pptx).',
        title: 'Convert PDF to PowerPoint in your browser - PDFkaro',
        description: 'Turn each page of a PDF into a PowerPoint slide whose words you can edit. The file stays on your device and is not uploaded.',
        heading: 'Convert PDF to PowerPoint',
        sentence: 'Turn each page of a PDF into a slide whose words you can edit. It works best on simple pages. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Convert to PowerPoint and download',
      writingLabel: 'Writing the presentation',
      doneHeading: 'Your presentation is ready',
      failedHeading: 'The conversion did not finish.',
      tooFewFiles: 'Choose a PDF file to convert.',
      // The extension changes, so no word is added: report.pdf gives report.pptx.
      outputSuffix: '',
      outputExtension: 'pptx',
      minFiles: 1,
      multiple: false,
      resultPages: 'none',
      memoryAdvice: 'Try on a computer, or split the file first and convert the parts.',
      pageTooLargeAction: 'convert',
      outputTooLarge: { problem: 'This file would make more than 1,000 slides, or too large a presentation', advice: 'Use Split PDF first, then convert the parts.' },
      items: 'files',
      itemControls: false,
      outputs: 'one',
      resultNotes: [
        'Words can be edited. Drawings and pictures are one picture behind them. A scanned page is a picture only.',
        'A page with many letters this tool cannot read keeps its words as a picture. Words under a shape or a picture, such as a black box, can come out on the slide. Some Chinese, Japanese and Korean text cannot be read at all, and is then missing.',
      ],
    },
  },
  {
    // PDF to Markdown (add-text-tools): PDF to text's reading, with headings told by the size of their letters.
    id: 'pdf-to-markdown',
    group: 'from-pdf',
    runsIn: 'browser',
    phase: 3,
    accepts: ['application/pdf'],
    related: ['pdf-to-text', 'markdown-to-pdf', 'pdf-to-jpg', 'extract-pdf-pages', 'split-pdf'],
    nextSteps: [],
    pages: [
      {
        slug: 'pdf-to-markdown',
        name: 'PDF to Markdown',
        summary: 'Copy the text of a PDF into a Markdown file, with its headings and lists.',
        title: 'Convert PDF to Markdown in your browser - PDFkaro',
        description: 'Copy the text of a PDF into a Markdown file, with headings, paragraphs and lists. The file stays on your device and is not uploaded.',
        heading: 'Convert PDF to Markdown',
        sentence: 'Copy the text of a PDF into a Markdown file, with its headings and lists. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Convert to Markdown and download',
      writingLabel: 'Writing the Markdown file',
      doneHeading: 'Your Markdown file is ready',
      failedHeading: 'The conversion did not finish.',
      tooFewFiles: 'Choose a PDF file to convert.',
      // The extension changes, so no word is added: report.pdf gives report.md.
      outputSuffix: '',
      outputExtension: 'md',
      minFiles: 1,
      multiple: false,
      resultPages: 'none',
      memoryAdvice: 'Try on a computer, or split the file first and convert the parts.',
      pageTooLargeAction: 'convert',
      outputTooLarge: { problem: 'This file has too much text to copy', advice: 'Use Split PDF first, then convert the parts.' },
      items: 'files',
      itemControls: false,
      outputs: 'one',
      noSmaller: {
        heading: 'No text was found in this file.',
        advice: 'A scan or a photo of pages holds pictures of words, not text. Text in Chinese, Japanese or Korean in some files cannot be read by this tool either.',
      },
      resultNotes: [
        'The PDF itself was not changed.',
        'Headings, paragraphs and lists are worked out from the size and place of the letters, so some may be wrong. Read the file through before you use it.',
        'Tables, columns, bold and italic letters, links and pictures are not marked. Their words are kept as plain text.',
        'Letters in Hindi, Telugu, Arabic and other scripts with joined letters may be missing (each shown as the replacement mark �) or out of order.',
      ],
    },
  },
  {
    // The first row of "Edit and sign", and the first tool that draws on the visitor's pages (src/engines/stamp.ts).
    id: 'add-page-numbers',
    group: 'edit',
    runsIn: 'browser',
    phase: 1,
    accepts: ['application/pdf'],
    // Watermark and Sign PDF are linked once they are published.
    related: ['merge-pdf', 'rearrange-pdf-pages', 'delete-pdf-pages', 'watermark-pdf', 'sign-pdf', 'compress-pdf'],
    nextSteps: ['compress-pdf', 'protect-pdf', 'sign-pdf'],
    pages: [
      {
        slug: 'add-page-numbers-to-pdf',
        name: 'Add page numbers',
        summary: 'Number the pages of a PDF.',
        title: 'Add page numbers to a PDF in your browser - PDFkaro',
        description: 'Put a page number on every page of a PDF, at the top or bottom. The file stays on your device and is not uploaded.',
        heading: 'Add page numbers to a PDF',
        sentence: 'Put a number on every page of a PDF. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Add numbers and download',
      writingLabel: 'Writing the numbered file',
      doneHeading: 'Your numbered file is ready',
      failedHeading: 'The numbers were not added.',
      tooFewFiles: 'Choose a PDF file to number its pages.',
      outputSuffix: 'numbered',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Try on a computer, or split the file first and number the parts.',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      // The values are also listed in src/widget/option-values.ts, which the engine reads.
      options: [
        {
          kind: 'choice',
          key: 'position',
          legend: 'Where the numbers go',
          initial: 'bottom-centre',
          choices: [
            { value: 'bottom-left', label: 'Bottom left' },
            { value: 'bottom-centre', label: 'Bottom centre' },
            { value: 'bottom-right', label: 'Bottom right' },
            { value: 'top-left', label: 'Top left' },
            { value: 'top-centre', label: 'Top centre' },
            { value: 'top-right', label: 'Top right' },
          ],
        },
      ],
      // Page tools drop passwords and restrictions (13 Nov 2026), and the decision names Add page numbers.
      resultNotes: [
        'Each page has its number. Text, links, form fields, bookmarks and attached files are kept. Earlier saved versions stored inside the file are not, and a digital signature will no longer be valid.',
        'The new file has no password and no restrictions, even if the file you chose had them.',
      ],
    },
  },
  {
    id: 'watermark-pdf',
    group: 'edit',
    runsIn: 'browser',
    phase: 1,
    accepts: ['application/pdf'],
    // Sign PDF and Protect are linked once they are published.
    related: ['add-page-numbers-to-pdf', 'sign-pdf', 'protect-pdf', 'merge-pdf', 'compress-pdf', 'rotate-pdf'],
    nextSteps: ['compress-pdf', 'protect-pdf', 'add-page-numbers-to-pdf'],
    pages: [
      {
        slug: 'watermark-pdf',
        name: 'Watermark',
        summary: 'Put your own text across every page of a PDF.',
        title: 'Add a watermark to a PDF in your browser - PDFkaro',
        description: 'Put a text watermark across every page of a PDF, in your browser. The file stays on your device and is not uploaded.',
        heading: 'Add a watermark to a PDF',
        sentence: 'Put your own text across every page of a PDF. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Add watermark and download',
      writingLabel: 'Writing the watermarked file',
      doneHeading: 'Your watermarked file is ready',
      failedHeading: 'The watermark was not added.',
      tooFewFiles: 'Choose a PDF file to add a watermark.',
      outputSuffix: 'watermarked',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Try on a computer, or split the file first and add the watermark to each part.',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      // The text's most characters and character rule are in src/widget/option-values.ts, which the engine reads.
      options: [
        {
          kind: 'text',
          key: 'text',
          label: 'Watermark text',
          hint: 'Up to 50 characters, on one line. Use letters from English and other Western European languages, numbers and common marks.',
          emptySentence: 'Type the watermark text first.',
          refusedSentence: 'The watermark text could not be used. Check it and try again.',
        },
      ],
      // Page tools drop passwords and restrictions (13 Nov 2026), and the decision names Watermark.
      resultNotes: [
        'The watermark is on every page. Text, links, form fields, bookmarks and attached files are kept. Earlier saved versions stored inside the file are not, and a digital signature will no longer be valid.',
        'The new file has no password and no restrictions, even if the file you chose had them.',
      ],
    },
  },
  {
    // The third row of "Edit and sign": the visitor's signature, typed, drawn or from a picture, on the first, last or every page.
    id: 'sign-pdf',
    group: 'edit',
    runsIn: 'browser',
    phase: 1,
    accepts: ['application/pdf'],
    // Protect is linked once it is published.
    related: ['watermark-pdf', 'add-page-numbers-to-pdf', 'protect-pdf', 'merge-pdf', 'compress-pdf', 'jpg-to-pdf'],
    nextSteps: ['compress-pdf', 'protect-pdf', 'merge-pdf'],
    pages: [
      {
        slug: 'sign-pdf',
        name: 'Sign PDF',
        summary: 'Put your signature on a PDF.',
        title: 'Sign a PDF in your browser - PDFkaro',
        description: 'Add your signature to a PDF: type your name, draw it or use a picture. The file stays on your device and is not uploaded.',
        heading: 'Sign a PDF',
        sentence: 'Put your signature on a PDF: type your name, draw it, or use a picture of it. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Sign and download',
      writingLabel: 'Writing the signed file',
      doneHeading: 'Your signed file is ready',
      failedHeading: 'The signature was not added.',
      tooFewFiles: 'Choose a PDF file to sign.',
      outputSuffix: 'signed',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Try on a computer, or sign the last page only.',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      // The values, the name's rule, the drawing's limits and the picture's rule are in src/widget/option-values.ts, which the engine reads.
      // Only the input of the way chosen is shown, holds the main button and is sent (src/widget/options.ts).
      options: [
        {
          kind: 'choice',
          key: 'source',
          legend: 'How to add your signature',
          initial: 'type',
          choices: [
            { value: 'type', label: 'Type your name' },
            { value: 'draw', label: 'Draw it' },
            { value: 'picture', label: 'Use a picture of it' },
          ],
        },
        {
          kind: 'text',
          key: 'name',
          when: { key: 'source', value: 'type' },
          label: 'Your name',
          hint: 'Up to 50 characters, on one line. Use letters from English and other Western European languages, numbers and common marks.',
          charactersAdvice: 'To use other letters, choose “Draw it” or “Use a picture of it” above.',
          emptySentence: 'Type your name first.',
          refusedSentence: 'Your name could not be used. Check it and try again.',
        },
        {
          kind: 'drawing',
          key: 'drawing',
          when: { key: 'source', value: 'draw' },
          label: 'Draw your signature',
          hint: 'Use a finger, a mouse or a pen in the box. To use a keyboard, choose “Type your name” above.',
          clearLabel: 'Clear the drawing',
          emptySentence: 'Draw your signature first.',
        },
        {
          kind: 'picture',
          key: 'picture',
          when: { key: 'source', value: 'picture' },
          label: 'Picture of your signature',
          pickLabel: 'Choose a picture',
          againLabel: 'Choose another picture',
          acceptsName: 'a JPG or PNG picture',
          // Draft words, for the owner's page text review (fix-sign-picture-budget, owner questions 1 and 3).
          hint: 'A JPG or PNG picture. One over 8 MB or 16 million pixels makes the signed file large. A very large PNG may be turned away. A picture with a see-through background works best.',
          largeAdvice:
            'A picture this large makes the signed file larger, and a phone may run out of memory. Crop it to the signature, or save a smaller copy. You can still go ahead.',
          tooLargeAdvice: 'Crop it to the signature, or save a smaller copy.',
          overBudgetSentence: "would take too much work to unpack (more than this tool's 512 MB for one picture). Crop it to the signature, or save a copy with fewer pixels.",
          emptySentence: 'Choose a picture of your signature first.',
        },
        {
          kind: 'choice',
          key: 'page',
          legend: 'Which pages to sign',
          initial: 'last',
          choices: [
            { value: 'last', label: 'Last page' },
            { value: 'first', label: 'First page' },
            { value: 'every', label: 'Every page' },
          ],
        },
        {
          kind: 'choice',
          key: 'position',
          legend: 'Where on the page',
          initial: 'bottom-right',
          choices: [
            { value: 'bottom-left', label: 'Bottom left' },
            { value: 'bottom-centre', label: 'Bottom centre' },
            { value: 'bottom-right', label: 'Bottom right' },
            { value: 'top-left', label: 'Top left' },
            { value: 'top-centre', label: 'Top centre' },
            { value: 'top-right', label: 'Top right' },
          ],
        },
      ],
      // Page tools drop passwords and restrictions (13 Nov 2026), and the decision names Sign PDF.
      resultNotes: [
        'Your signature is drawn on the page. It is not a digital signature.',
        'Text, links, form fields, bookmarks and attached files are kept. Earlier saved versions stored inside the file are not, and a digital signature already in the file will no longer be valid.',
        'The new file has no password and no restrictions, even if the file you chose had them.',
      ],
    },
  },
  {
    // The first Phase 2 row of "Edit and sign": a form's fields listed as plain inputs, filled with qpdf's own field
    // drawing, the form kept (the owner's decisions of 1 Dec 2026: a plain list; text, ticks and choices; keep the form;
    // Western European letters, plain ASCII where the font draws only that; list boxes listed and left for now; qpdf;
    // XFA removed; "Ship now, draw next", so several-line, comb, centred and right-aligned boxes are drawn by the engine
    // itself, while drop-downs are drawn by qpdf as before; and of 2 Dec 2026: straight quotes refused where qpdf would
    // curl them). The words are drafts for the owner's review.
    id: 'fill-pdf-form',
    group: 'edit',
    runsIn: 'browser',
    phase: 2,
    accepts: ['application/pdf'],
    related: ['sign-pdf', 'flatten-pdf', 'merge-pdf', 'compress-pdf', 'protect-pdf'],
    nextSteps: ['sign-pdf', 'flatten-pdf', 'compress-pdf'],
    pages: [
      {
        slug: 'fill-pdf-form',
        name: 'Fill a form',
        summary: "Type into a PDF form's fields, tick its boxes and pick its choices.",
        title: 'Fill in a PDF form in your browser - PDFkaro',
        description: 'Fill in a PDF form: type answers, tick boxes and pick choices, and keep the form working. The file stays on your device and is not uploaded.',
        heading: 'Fill in a PDF form',
        sentence: 'Type into the fields of a PDF form, tick its boxes and pick its choices. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      // A file this tool reads but turns away; each reason's own advice is in formFields.turnedAway below.
      unsupportedHeading: 'cannot be filled in by this tool.',
      actionLabel: 'Fill in and download',
      writingLabel: 'Writing the filled-in form',
      doneHeading: 'Your filled-in form is ready',
      failedHeading: 'The form was not filled in.',
      tooFewFiles: 'Choose a PDF form to fill in.',
      outputSuffix: 'filled',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Try on a computer.',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      formFields: {
        listHeading: 'Fields in this form',
        charactersNote: 'Typed answers can use letters from English and other Western European languages, numbers and common marks.',
        plainAscii: 'This field takes English letters, numbers and common marks only.',
        plainAsciiNoQuotes: 'This field takes English letters, numbers and common marks only, but not apostrophes or the backtick (`).',
        charactersAdvice: 'Other letters cannot be typed here yet.',
        unchanged: 'Change at least one field first.',
        nothingFillable: 'None of these fields can be filled here.',
        noChoice: 'No choice',
        reasons: {
          signature: 'A signature field. Left as it is. You can sign it in a PDF reader afterwards.',
          script: 'This field runs a script. Left as it is. You can fill it in a PDF reader afterwards.',
          'read-only': 'The form does not allow changes to this field.',
          'cannot-fill-yet': 'This tool cannot fill this kind of field yet. Left as it is. You can fill it in a PDF reader afterwards.',
          'cannot-check': 'This field cannot be filled here. Left as it is. You can fill it in a PDF reader afterwards.',
        },
        noFields: { heading: 'has no form fields to fill.', advice: 'This tool fills in the fields a form already has. It cannot add new ones.' },
        turnedAway: {
          'xfa-only': "It is a form made with Adobe's XFA alone, which this tool cannot read. Open it in Adobe Acrobat Reader to fill it in.",
          'too-many-fields': 'It has more than 2,000 fields, more than this tool can list. Open it in a PDF reader to fill it in.',
          'too-large-to-check': 'This form is too large for this tool to check. Open it in a PDF reader to fill it in.',
        },
        // A draft for the owner's text review (fix-page-tree-counts): printing to a new PDF would remove the fields.
        treeAdvice: 'Open it in a PDF reader to fill it in.',
      },
      // Passwords and restrictions are dropped, as for the page tools (13 Nov 2026), by default (question 2).
      resultNotes: [
        'The form still works: you can change these answers later in your PDF reader. Fields this tool did not fill are left as they were.',
        "If the form was also made with Adobe's XFA, that part was removed so every reader shows your answers. A digital signature in the file is no longer valid. The new file has no password and no restrictions, even if the file you chose had them.",
      ],
    },
  },
  {
    // Edit PDF (add-edit-pdf): text, rectangles, lines, highlights and whiteout placed on the pages of one PDF and drawn
    // above each page's own content by the shared drawing step. By the owner's decisions of 5 and 6 Dec 2026: built on
    // drag-and-place; published before images ("Publish now, images later"); no colour choice; highlights drawn into
    // the page; and a fixed sentence under every whiteout item ("Add the sentence"). The kinds' rules (the text's limit
    // and letters, each kind's starting size) are in src/widget/option-values.ts. Every word here is a draft for the
    // owner's review.
    id: 'edit-pdf',
    group: 'edit',
    runsIn: 'browser',
    phase: 2,
    accepts: ['application/pdf'],
    related: ['sign-pdf', 'fill-pdf-form', 'watermark-pdf', 'add-page-numbers-to-pdf', 'flatten-pdf', 'compress-pdf'],
    nextSteps: ['sign-pdf', 'compress-pdf', 'protect-pdf'],
    pages: [
      {
        slug: 'edit-pdf',
        name: 'Edit PDF',
        summary: 'Add text, rectangles, lines, highlights or whiteout to a PDF.',
        title: 'Edit a PDF in your browser - PDFkaro',
        description: 'Add text, rectangles, lines, highlights and whiteout to the pages of a PDF. The file stays on your device and is not uploaded.',
        heading: 'Edit a PDF',
        sentence: "Add text, rectangles, lines, highlights and whiteout on top of a PDF's pages. Your file stays on your device.",
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Edit and download',
      writingLabel: 'Writing the edited file',
      doneHeading: 'Your edited file is ready',
      failedHeading: 'The changes were not made.',
      tooFewFiles: 'Choose a PDF file to edit.',
      outputSuffix: 'edited',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Try on a computer, or with fewer items.',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      options: [
        {
          kind: 'placement',
          key: 'places',
          label: 'What to add to the pages',
          hint: 'Choose what to add and press Add to this page. Drag it into place, or tap the page to move the chosen item there. With a keyboard, press Tab to reach an item and use the arrow keys, or type where it goes in millimetres. Whiteout hides what is under it from view but does not remove it from the file.',
          itemName: 'item',
          itemsName: 'items',
          itemWithArticle: 'an item',
          addLabel: 'Add to this page',
          emptySentence: 'Add something to a page first.',
          kindLabel: 'What to add',
          contentsKey: 'items',
          kinds: [
            {
              value: 'text',
              name: 'text',
              names: 'texts',
              withArticle: 'a text',
              option: 'Text',
              text: {
                label: 'Words',
                // Ends with what the text rule takes, in the rule's own words (the registry test).
                hint: "Up to 200 characters, on one line. The words fill the box's height unless they are too long for its width. To make them larger, make the box wider or use fewer words. Use letters from English and other Western European languages, numbers and common marks.",
              },
            },
            { value: 'rectangle', name: 'rectangle', names: 'rectangles', withArticle: 'a rectangle', option: 'Rectangle' },
            { value: 'line', name: 'line', names: 'lines', withArticle: 'a line', option: 'Line' },
            { value: 'highlight', name: 'highlight', names: 'highlights', withArticle: 'a highlight', option: 'Highlight' },
            {
              value: 'whiteout',
              name: 'whiteout',
              names: 'whiteouts',
              withArticle: 'a whiteout',
              option: 'Whiteout',
              note: 'Whiteout only hides what is under it. The words stay in the file and can still be found or copied. Do not use it to hide private details.',
            },
          ],
        },
      ],
      // The whiteout note first, whatever was placed (owner, 6 Dec 2026). Page tools drop passwords and restrictions (13 Nov 2026).
      resultNotes: [
        'What is under a whiteout stays in the new file, and anyone who has the file can get it back: ordinary PDF readers can find, select and copy the covered text, and screen readers read it aloud. Links, form fields with their values, and notes are not covered, and still show and work.',
        "The items are drawn on the pages. The PDF's own text is not changed.",
        'Text, links, form fields, bookmarks and attached files are kept. Earlier saved versions stored inside the file are not, and a digital signature already in the file will no longer be valid. Stored page thumbnails were removed from the pages with items.',
        'The new file has no password and no restrictions, even if the file you chose had them.',
      ],
    },
  },
  {
    // Edit metadata (add-details-tools, design decision 5): a PDF's title, author, subject and keywords in the shared
    // form list's boxes, written into its information dictionary and its XMP record. Every word here is a draft for
    // the owner's review.
    id: 'edit-metadata',
    group: 'edit',
    runsIn: 'browser',
    phase: 2,
    accepts: ['application/pdf'],
    related: ['remove-pdf-metadata', 'pdf-bookmarks', 'edit-pdf', 'protect-pdf', 'merge-pdf', 'compress-pdf'],
    nextSteps: ['protect-pdf', 'compress-pdf', 'pdf-bookmarks'],
    pages: [
      {
        slug: 'edit-pdf-metadata',
        name: 'Edit metadata',
        summary: 'Change the title, author, subject and keywords of a PDF.',
        title: 'Edit PDF metadata in your browser - PDFkaro',
        description: 'See and change the title, author, subject and keywords stored in a PDF. The file stays on your device and is not uploaded.',
        heading: 'Edit PDF metadata',
        sentence: 'See and change the title, author, subject and keywords stored in a PDF. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      unsupportedHeading: 'cannot be changed by this tool.',
      actionLabel: 'Save details and download',
      writingLabel: 'Writing the file with its new details',
      doneHeading: 'Your file with its new details is ready',
      failedHeading: 'The details were not changed.',
      tooFewFiles: 'Choose a PDF file to change its details.',
      outputSuffix: 'details',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Try on a computer.',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      // The boxes are the shared form list's: four texts, any script's letters, up to 1,000 characters each.
      formFields: {
        listHeading: 'Details of this file',
        charactersNote: 'Any letters can be used.',
        plainAscii: 'This detail takes English letters, numbers and common marks only.',
        plainAsciiNoQuotes: 'This detail takes English letters, numbers and common marks only, but not apostrophes or the backtick (`).',
        charactersAdvice: 'Hidden characters, such as ones that turn text round, cannot be used.',
        unchanged: 'Change at least one detail first.',
        nothingFillable: 'None of these details can be changed here.',
        noChoice: 'No choice',
        reasons: {
          signature: 'Left as it is.',
          script: 'Left as it is.',
          'read-only': 'Left as it is.',
          'cannot-fill-yet': 'Left as it is.',
          'cannot-check': 'This detail is too long to show here, or is not stored as text. Left as it is.',
        },
        noFields: { heading: 'has no details to change.', advice: 'Try another copy of the file.' },
        turnedAway: {
          'xfa-only': 'This tool cannot read its details.',
          'too-many-fields': 'It has more details than this tool can list.',
          'too-large-to-check': 'This file is too large inside for this tool to check.',
        },
        treeAdvice: 'Open it in a PDF reader, print it to a new PDF, and try that copy. The copy will not have the old details, so type them again.',
        // The details belong to the whole file, so no page is named.
        pageHeadings: false,
      },
      // Passwords and restrictions are dropped, as for the page tools (13 Nov 2026).
      resultNotes: [
        'The title, author, subject and keywords are stored in both places a PDF keeps them. The pages, form fields, bookmarks and attached files are not changed.',
        "The file's longer metadata record (XMP) was replaced by a short one with these details only. Anything else it held, such as a PDF/A mark, is gone. The dates and the names of the programs that made the file are kept.",
        'Earlier saved versions stored inside the file are not kept, and a digital signature will no longer be valid. The new file has no password and no restrictions, even if the file you chose had them.',
      ],
    },
  },
  {
    // Header and footer (add-details-tools, design decision 3): a line of the visitor's text at the top edge, the bottom
    // edge or both, of every page. Every word here is a draft for the owner's review.
    id: 'header-footer',
    group: 'edit',
    runsIn: 'browser',
    phase: 3,
    accepts: ['application/pdf'],
    related: ['add-page-numbers-to-pdf', 'bates-numbering', 'watermark-pdf', 'edit-pdf', 'sign-pdf', 'merge-pdf'],
    nextSteps: ['compress-pdf', 'add-page-numbers-to-pdf', 'protect-pdf'],
    pages: [
      {
        slug: 'add-header-footer-to-pdf',
        name: 'Header and footer',
        summary: 'Put your own line of text at the top or bottom of every page.',
        title: 'Add a header or footer to a PDF in your browser - PDFkaro',
        description: 'Put a line of text at the top or bottom of every page of a PDF, or both. The file stays on your device and is not uploaded.',
        heading: 'Add a header or footer to a PDF',
        sentence: 'Put your own line of text at the top of every page, at the bottom, or both. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Add text and download',
      writingLabel: 'Writing the file with its new text',
      doneHeading: 'Your file is ready',
      failedHeading: 'The text was not added.',
      tooFewFiles: 'Choose a PDF file to add a header or footer.',
      outputSuffix: 'header-footer',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Try on a computer, or split the file first and add the text to each part.',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      // The texts' most characters and character rule, and the values, are in src/widget/option-values.ts, which the engine reads.
      options: [
        {
          kind: 'choice',
          key: 'where',
          legend: 'What to add',
          initial: 'header',
          choices: [
            { value: 'header', label: 'A header, at the top' },
            { value: 'footer', label: 'A footer, at the bottom' },
            { value: 'both', label: 'Both' },
          ],
        },
        {
          kind: 'text',
          key: 'header',
          label: 'Header text',
          hint: 'Up to 100 characters, on one line. Use letters from English and other Western European languages, numbers and common marks.',
          emptySentence: 'Type the header text first.',
          refusedSentence: 'The header text could not be used. Check it and try again.',
          when: { key: 'where', value: ['header', 'both'] },
        },
        {
          kind: 'choice',
          key: 'headerPlace',
          legend: 'Where the header goes',
          initial: 'centre',
          choices: [
            { value: 'left', label: 'Left' },
            { value: 'centre', label: 'Centre' },
            { value: 'right', label: 'Right' },
          ],
          when: { key: 'where', value: ['header', 'both'] },
        },
        {
          kind: 'text',
          key: 'footer',
          label: 'Footer text',
          hint: 'Up to 100 characters, on one line. Use letters from English and other Western European languages, numbers and common marks.',
          emptySentence: 'Type the footer text first.',
          refusedSentence: 'The footer text could not be used. Check it and try again.',
          when: { key: 'where', value: ['footer', 'both'] },
        },
        {
          kind: 'choice',
          key: 'footerPlace',
          legend: 'Where the footer goes',
          initial: 'centre',
          choices: [
            { value: 'left', label: 'Left' },
            { value: 'centre', label: 'Centre' },
            { value: 'right', label: 'Right' },
          ],
          when: { key: 'where', value: ['footer', 'both'] },
        },
      ],
      // Passwords and restrictions are dropped, as for the page tools (13 Nov 2026).
      resultNotes: [
        'Your text is on every page, on top of what was there. Text, links, form fields, bookmarks and attached files are kept.',
        'Earlier saved versions stored inside the file are not kept, and a digital signature will no longer be valid.',
        'The new file has no password and no restrictions, even if the file you chose had them.',
      ],
    },
  },
  {
    // Bates numbering (add-details-tools, design decision 4): the first number as typed, counting up by one a page, at one
    // of six places. Every word here is a draft for the owner's review.
    id: 'bates-numbering',
    group: 'edit',
    runsIn: 'browser',
    phase: 3,
    accepts: ['application/pdf'],
    related: ['add-page-numbers-to-pdf', 'add-header-footer-to-pdf', 'merge-pdf', 'watermark-pdf', 'protect-pdf'],
    nextSteps: ['protect-pdf', 'compress-pdf', 'split-pdf'],
    pages: [
      {
        slug: 'bates-numbering',
        name: 'Bates numbering',
        summary: 'Put a number such as ABC000123 on every page, counting up.',
        title: 'Add Bates numbers to a PDF in your browser - PDFkaro',
        description: 'Stamp every page of a PDF with a number such as ABC000123 that goes up by one. The file stays on your device and is not uploaded.',
        heading: 'Add Bates numbers to a PDF',
        sentence: 'Put a number such as ABC000123 on every page, going up by one from page to page. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Add numbers and download',
      writingLabel: 'Writing the numbered file',
      doneHeading: 'Your numbered file is ready',
      failedHeading: 'The numbers were not added.',
      tooFewFiles: 'Choose a PDF file to number its pages.',
      outputSuffix: 'bates',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Try on a computer, or split the file first and number the parts.',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      // The text's rules and the values are in src/widget/option-values.ts, which the engine reads.
      options: [
        {
          kind: 'text',
          key: 'first',
          label: 'First number, with any letters before it',
          hint: 'It goes on page 1, and each page after it gets the next number: ABC000123, ABC000124 and so on. End it with a number. Up to 40 characters. Use letters from English and other Western European languages, numbers and common marks.',
          emptySentence: 'Type the first number first.',
          refusedSentence: 'The first number could not be used. Check it and try again.',
        },
        {
          kind: 'choice',
          key: 'position',
          legend: 'Where the numbers go',
          initial: 'bottom-right',
          choices: [
            { value: 'bottom-left', label: 'Bottom left' },
            { value: 'bottom-centre', label: 'Bottom centre' },
            { value: 'bottom-right', label: 'Bottom right' },
            { value: 'top-left', label: 'Top left' },
            { value: 'top-centre', label: 'Top centre' },
            { value: 'top-right', label: 'Top right' },
          ],
        },
      ],
      // Passwords and restrictions are dropped, as for the page tools (13 Nov 2026).
      resultNotes: [
        'Every page has its own number, one more than the page before. To number another file after this one, look at the number on the last page and start with the next.',
        'Text, links, form fields, bookmarks and attached files are kept. Earlier saved versions stored inside the file are not, and a digital signature will no longer be valid.',
        'The new file has no password and no restrictions, even if the file you chose had them.',
      ],
    },
  },
  {
    // Edit bookmarks (add-details-tools, design decision 6): each bookmark's title in a box of the shared form list, under
    // its page, and an empty box a page to add one. Every word here is a draft for the owner's review.
    id: 'edit-bookmarks',
    group: 'edit',
    runsIn: 'browser',
    phase: 3,
    accepts: ['application/pdf'],
    related: ['edit-pdf-metadata', 'split-pdf', 'merge-pdf', 'add-page-numbers-to-pdf', 'rearrange-pdf-pages'],
    nextSteps: ['split-pdf', 'compress-pdf', 'edit-pdf-metadata'],
    pages: [
      {
        slug: 'pdf-bookmarks',
        name: 'Edit bookmarks',
        summary: 'Rename, remove or add the bookmarks of a PDF.',
        title: 'Edit PDF bookmarks in your browser - PDFkaro',
        description: 'Rename or remove the bookmarks of a PDF, or add a bookmark to any page. The file stays on your device and is not uploaded.',
        heading: 'Edit PDF bookmarks',
        sentence: 'Rename or remove the bookmarks in a PDF, or add a new one to any page. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      unsupportedHeading: 'cannot be changed by this tool.',
      actionLabel: 'Save bookmarks and download',
      writingLabel: 'Writing the file with its new bookmarks',
      doneHeading: 'Your file with its new bookmarks is ready',
      failedHeading: 'The bookmarks were not changed.',
      tooFewFiles: 'Choose a PDF file to change its bookmarks.',
      outputSuffix: 'bookmarks',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Try on a computer.',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      // The boxes are the shared form list's: a title for each bookmark, and an empty box for each page.
      formFields: {
        listHeading: 'Bookmarks in this file',
        charactersNote: 'Any letters can be used.',
        plainAscii: 'This title takes English letters, numbers and common marks only.',
        plainAsciiNoQuotes: 'This title takes English letters, numbers and common marks only, but not apostrophes or the backtick (`).',
        charactersAdvice: 'Hidden characters, such as ones that turn text round, cannot be used.',
        unchanged: 'Change, empty or add at least one bookmark first.',
        nothingFillable: 'None of these bookmarks can be changed here.',
        noChoice: 'No choice',
        reasons: {
          signature: 'Left as it is.',
          script: 'Left as it is.',
          'read-only': 'Left as it is.',
          'cannot-fill-yet': 'Left as it is.',
          'cannot-check': 'This title is too long to show here, or is not stored as text. Left as it is.',
        },
        noFields: { heading: 'has no page to add a bookmark to.', advice: 'Try another copy of the file.' },
        turnedAway: {
          'xfa-only': 'This tool cannot read its bookmarks.',
          'too-many-fields': 'Its pages and bookmarks together come to more than 2,000, more than this tool can list. Split the file first, and change the bookmarks of the parts.',
          'too-large-to-check': 'Its list of bookmarks is damaged, or the file is too large inside for this tool to check.',
        },
        treeAdvice: 'Its bookmarks cannot be changed here. A PDF editor on a computer may be able to.',
      },
      // Passwords and restrictions are dropped, as for the page tools (13 Nov 2026).
      resultNotes: [
        'Bookmarks you did not change keep their title, their page and their place in the list. If you emptied a title, that bookmark is gone, and the ones inside it moved up to its place.',
        'The pages, links, form fields and attached files are not changed. Earlier saved versions stored inside the file are not kept, and a digital signature will no longer be valid.',
        'The new file has no password and no restrictions, even if the file you chose had them.',
      ],
    },
  },
  {
    // The first row of "Protect": a password needed to open the file, set with qpdf at 256-bit AES.
    id: 'protect-pdf',
    group: 'protect',
    runsIn: 'browser',
    phase: 1,
    accepts: ['application/pdf'],
    related: ['unlock-pdf', 'compress-pdf', 'sign-pdf', 'watermark-pdf', 'merge-pdf', 'split-pdf'],
    nextSteps: ['compress-pdf'],
    pages: [
      {
        slug: 'protect-pdf',
        name: 'Protect with a password',
        summary: 'Add a password that is needed to open a PDF.',
        title: 'Protect a PDF with a password in your browser - PDFkaro',
        // Neither this nor the sentence claims the password stays on the device: the browser may offer to save it.
        description: 'Add a password to a PDF so it cannot be opened without it. The file and the password are not uploaded.',
        heading: 'Protect a PDF with a password',
        sentence: 'Add a password that is needed to open a PDF. Your file stays on your device. This site does not upload your file or the password.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Protect and download',
      writingLabel: 'Writing the protected file',
      doneHeading: 'Your protected file is ready',
      failedHeading: 'The password was not added.',
      tooFewFiles: 'Choose a PDF file to protect.',
      outputSuffix: 'protected',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Try on a computer.',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      // The password's most characters and character rule are in src/widget/option-values.ts, which the engine reads.
      // The hint and the result notes are page text, a draft for the owner's review.
      options: [
        {
          kind: 'new-password',
          key: 'newPassword',
          label: 'New password',
          againLabel: 'Type the new password again',
          hint: 'If you forget this password, no one can open the file or get it back. A short password is easy to guess. Up to 127 characters. Use English letters without accents, numbers, spaces and marks such as @, # and -.',
          emptySentence: 'Type a password first.',
          againSentence: 'Type the password again to check it.',
        },
      ],
      // The old password and restrictions are replaced: the agent's reading, an owner question.
      resultNotes: [
        'The file now opens only with the password you typed. Keep it somewhere safe: if it is forgotten, no one can open the file.',
        'Pages, text, links, form fields, bookmarks and attached files are kept. Earlier saved versions stored inside the file are not, and a digital signature will no longer be valid.',
        'If the file you chose had a password or restrictions, the new password replaces them, and the file has no restrictions.',
      ],
    },
  },
  {
    // The second row of "Protect": the catalogue's Unlock PDF. By the owner's decision of 22 Nov 2026 the address and
    // id keep the word, and no page says it: the tool is named "Remove a password". qpdf writes the file decrypted,
    // with only a password the visitor typed; restrictions need none. Page text, a draft for the owner's review.
    id: 'unlock-pdf',
    group: 'protect',
    runsIn: 'browser',
    phase: 1,
    accepts: ['application/pdf'],
    related: ['protect-pdf', 'compress-pdf', 'merge-pdf', 'split-pdf', 'extract-pdf-pages'],
    nextSteps: ['compress-pdf', 'merge-pdf', 'split-pdf'],
    pages: [
      {
        slug: 'unlock-pdf',
        name: 'Remove a password',
        summary: 'Remove print and edit restrictions from a PDF, and its password if you know it.',
        title: 'Remove a password from a PDF in your browser - PDFkaro',
        description: 'Remove print and edit restrictions from a PDF, and its password if you know it. The file and the password are not uploaded.',
        heading: 'Remove a password from a PDF',
        sentence: 'Remove print and edit restrictions from a PDF, and its password if you know it. Your file stays on your device. This site does not upload your file or the password.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Remove protection and download',
      writingLabel: 'Writing the unprotected file',
      doneHeading: 'Your unprotected file is ready',
      failedHeading: 'The protection was not removed.',
      tooFewFiles: 'Choose a PDF file.',
      outputSuffix: 'unprotected',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Try on a computer.',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      // A file encrypted in a way qpdf cannot open, such as with a certificate (the engine's inspector).
      unsupportedAdvice: 'It is protected in a way this tool cannot remove, such as with a certificate. Ask whoever sent it for a copy without this protection.',
      // A file with no password and no restrictions gives no new file (owner, 22 Nov 2026).
      noSmaller: {
        heading: 'This file has no password or restrictions.',
        advice: 'There was nothing to remove, so no new file was made. You can use your file as it is.',
      },
      resultNotes: [
        'The file now opens without a password, and its print, copy and edit restrictions are removed. Anyone who has this copy can open it.',
        'Pages, text, links, form fields, bookmarks and attached files are kept. Earlier saved versions stored inside the file are not, and a digital signature will no longer be valid.',
      ],
    },
  },
  {
    // The third row of "Protect" (add-picture-tools): pages with a black box are replaced by a picture of themselves
    // with the box painted in, and everything that can repeat a hidden word is left out of the new file. The placement's
    // rule is in src/widget/option-values.ts. Every word here is a draft for the owner's review.
    id: 'redact-pdf',
    group: 'protect',
    runsIn: 'browser',
    phase: 2,
    accepts: ['application/pdf'],
    related: ['protect-pdf', 'edit-pdf', 'delete-pdf-pages', 'extract-pdf-pages', 'compress-pdf'],
    nextSteps: ['protect-pdf', 'compress-pdf'],
    pages: [
      {
        slug: 'redact-pdf',
        name: 'Redact PDF',
        summary: 'Black out parts of a page, so what is under the box is removed.',
        title: 'Redact a PDF in your browser - PDFkaro',
        description: 'Put black boxes over words or pictures in a PDF. What is under them is removed from the new file. The file is not uploaded.',
        heading: 'Redact a PDF',
        sentence: 'Put black boxes over what must not be seen. What is under them is removed, not only covered. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Redact and download',
      writingLabel: 'Writing the redacted file',
      doneHeading: 'Your redacted file is ready',
      failedHeading: 'The file was not redacted.',
      tooFewFiles: 'Choose a PDF file to redact.',
      outputSuffix: 'redacted',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Try on a computer, or use Split PDF first and redact the parts.',
      pageTooLargeAction: 'redact',
      // The engine's OutputTooLarge (src/widget/zip-limits.ts), through outputTooLargeSentence in src/widget/failures.ts.
      outputTooLarge: { problem: 'The pages with boxes make pictures that are too large together', advice: 'Use Split PDF first, then redact the parts.' },
      items: 'files',
      itemControls: false,
      outputs: 'one',
      options: [
        {
          kind: 'placement',
          key: 'places',
          label: 'Where to put the black boxes',
          hint: 'Go to a page and press Add a box to this page. Drag the box over what must be hidden, or tap the page to move the chosen box there, and drag its corner to change its size. With a keyboard, press Tab to reach a box and use the arrow keys, or type where it goes in millimetres. On a phone, spread two fingers on the page to see it larger. Cover each place a word is shown: only what is under a box is hidden.',
          itemName: 'box',
          itemsName: 'boxes',
          itemWithArticle: 'a box',
          addLabel: 'Add a box to this page',
          emptySentence: 'Add a box to a page first.',
        },
      ],
      resultNotes: [
        'Open the new file and look at every page before you send it. Words you did not cover are still there.',
        'Each page with a box is now a picture, so its text cannot be searched, selected or read aloud. A page that uses the same stored picture or drawing, or that this tool could not read with certainty, was made a picture too.',
        "Bookmarks, attached files, form fields, comments and the document's title, author and other details were removed, as they can repeat what was hidden. On pages without a box, fields and comments are drawn into the page, and links to web pages still work.",
        'The new file has no password and no restrictions, even if the file you chose had them. Your own file is not changed.',
      ],
    },
  },
  {
    // Remove metadata (add-details-tools, design decision 7): what a PDF stores about itself, taken out; the pages look the
    // same. Every word here is a draft for the owner's review.
    id: 'remove-metadata',
    group: 'protect',
    runsIn: 'browser',
    phase: 2,
    accepts: ['application/pdf'],
    related: ['edit-pdf-metadata', 'protect-pdf', 'unlock-pdf', 'flatten-pdf', 'compress-pdf', 'merge-pdf'],
    nextSteps: ['protect-pdf', 'compress-pdf'],
    pages: [
      {
        slug: 'remove-pdf-metadata',
        name: 'Remove metadata',
        summary: 'Take out the title, author, dates and other details stored in a PDF.',
        title: 'Remove PDF metadata in your browser - PDFkaro',
        description: 'Take out the title, author, dates, program names and photo details stored in a PDF. The file stays on your device and is not uploaded.',
        heading: 'Remove PDF metadata',
        sentence: 'Take out the title, author, dates and other details a PDF stores about itself. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Remove metadata and download',
      writingLabel: 'Writing the file without its metadata',
      doneHeading: 'Your file without its metadata is ready',
      failedHeading: 'The metadata was not removed.',
      tooFewFiles: 'Choose a PDF file to remove its metadata.',
      outputSuffix: 'no-metadata',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Try on a computer, or split the file first and do each part.',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      // Passwords and restrictions are dropped, as for the page tools (13 Nov 2026).
      resultNotes: [
        'Removed: the title, author, subject, keywords, dates and program names; every longer metadata record (XMP); the old file ID; stored page thumbnails; data programs kept with a page; and, in most JPG pictures, camera details, places, dates and comments.',
        'Still in the file: everything the pages show, comments and form fields with any names and dates in them, bookmarks, tags, attached files with their own details, scripts, and details inside other kinds of picture. Look through the file before you share it.',
        'Earlier saved versions stored inside the file are not kept, and a digital signature will no longer be valid. A PDF/A mark is gone too. The new file has no password and no restrictions, even if the file you chose had them.',
      ],
    },
  },
  {
    // "Protect": a digital signature made with the visitor's own certificate file, added after the file's own bytes
    // (src/engines/incremental.ts). Page text, a draft for the owner's review.
    id: 'certificate-sign',
    group: 'protect',
    runsIn: 'browser',
    phase: 3,
    accepts: ['application/pdf'],
    related: ['sign-pdf', 'protect-pdf', 'unlock-pdf', 'flatten-pdf', 'fill-pdf-form', 'compress-pdf'],
    // Every tool that gives a PDF writes it again, which breaks the signature, so none is offered here.
    nextSteps: ['pdf-to-jpg'],
    pages: [
      {
        slug: 'digitally-sign-pdf',
        name: 'Sign with a certificate',
        summary: 'Add a digital signature to a PDF with your own certificate file.',
        title: 'Sign a PDF with your certificate file - PDFkaro',
        description: 'Add a digital signature to a PDF with your own .p12 or .pfx certificate. The PDF, the certificate and its password are not uploaded.',
        heading: 'Sign a PDF with a certificate',
        sentence:
          'Add a digital signature to a PDF with your own certificate file. Your file stays on your device. This site does not upload the PDF, the certificate or its password.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Sign and download',
      writingLabel: 'Writing the signed file',
      doneHeading: 'Your signed file is ready',
      failedHeading: 'The file was not signed.',
      tooFewFiles: 'Choose a PDF file to sign.',
      outputSuffix: 'signed',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Try on a computer.',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      unsupportedHeading: 'cannot be signed by this tool.',
      unsupportedAdvice:
        'It is protected with a certificate, or it already has a digital signature that this tool would break: one that allows no changes, or one in a file with a password or restrictions. Ask whoever sent it for a copy without these.',
      options: [
        {
          kind: 'certificate',
          key: 'certificate',
          label: 'Your certificate',
          pickLabel: 'Choose a certificate file',
          againLabel: 'Choose another certificate',
          hint: 'A file ending in .p12 or .pfx that holds your certificate and its private key. It is used on this page only and is not sent anywhere.',
          emptySentence: 'Choose your certificate file first.',
          passwordSentence: 'Open your certificate with its password first.',
          problems: {
            damaged: 'could not be read. Choose a .p12 or .pfx certificate file.',
            unsupported: 'uses a kind of key or protection this tool cannot read. Save it again from the program that made it, or ask whoever gave it to you for an RSA certificate.',
            'no-key': 'holds no private key that goes with its certificate, so it cannot sign. Export it again with its private key.',
            'not-for-signing': 'holds a certificate that is not meant for signing documents. Choose another certificate.',
          },
          dates: {
            expired: {
              heading: 'This certificate has expired.',
              advice: 'It was valid until {date}. You can still sign with it, but PDF readers may show the signature as not valid.',
            },
            early: {
              heading: 'This certificate is not valid yet.',
              advice: 'It is valid from {date}. You can still sign with it, but PDF readers may show the signature as not valid.',
            },
          },
        },
      ],
      resultNotes: [
        'The signature covers the whole file. If the file is changed after this, PDF readers can tell. Other tools on this site write the file again, which breaks the signature.',
        "Nothing is drawn on the pages. PDF readers show the signature in their signature panel. Whether they trust it depends on who issued your certificate.",
        'Your certificate, with your name and anything else in it, is now part of the file. Your private key and its password are not.',
        'If the file you chose had a password or restrictions, the signed file has none.',
      ],
    },
  },
  {
    // The first row of "Read and check" (add-ocr): Tesseract reads each page that has no text, in the browser, and the words
    // go into the new file as an invisible layer over the page's picture. The values are also in option-values.ts, which the
    // engine reads; which language data the browser fetches follows the visitor's choice, never the file.
    id: 'ocr-pdf',
    group: 'read',
    runsIn: 'browser',
    phase: 2,
    accepts: ['application/pdf'],
    related: ['pdf-to-text', 'rotate-pdf', 'split-pdf', 'compress-pdf', 'jpg-to-pdf'],
    nextSteps: ['pdf-to-text', 'compress-pdf', 'split-pdf'],
    pages: [
      {
        slug: 'ocr-pdf',
        name: 'Make a scan searchable (OCR)',
        summary: 'Read the words in a scanned PDF, so you can search and copy them.',
        title: 'OCR: make a scanned PDF searchable - PDFkaro',
        description: 'Read the words in a scanned PDF with OCR, so you can search and copy them. The file stays on your device and is not uploaded.',
        heading: 'Make a scanned PDF searchable',
        sentence: 'Read the words in a scanned PDF (OCR), so you can search and copy them. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Read the pages and download',
      writingLabel: 'Writing the searchable file',
      doneHeading: 'Your searchable file is ready',
      failedHeading: 'The pages were not read.',
      tooFewFiles: 'Choose a scanned PDF file to read.',
      outputSuffix: 'searchable',
      minFiles: 1,
      multiple: false,
      resultPages: 'input',
      memoryAdvice: 'Try on a computer, or split the file first and read the parts.',
      // PDF.js's bounds (add-thumbnail-cap): a page with too much drawing on it stops the job.
      pageTooLargeAction: 'read',
      // The engine's OutputTooLarge (src/widget/zip-limits.ts), through outputTooLargeSentence in src/widget/failures.ts.
      outputTooLarge: { problem: 'This file has too many words to add', advice: 'Use Split PDF first, then read the parts.' },
      items: 'files',
      itemControls: false,
      outputs: 'one',
      options: [
        {
          kind: 'choice',
          key: 'language',
          legend: 'Language of the pages',
          initial: 'english',
          choices: [
            { value: 'english', label: 'English' },
            { value: 'hindi', label: 'Hindi, with any English words' },
            { value: 'telugu', label: 'Telugu, with any English words' },
            { value: 'spanish', label: 'Spanish' },
            { value: 'french', label: 'French' },
            { value: 'german', label: 'German' },
          ],
        },
      ],
      noSmaller: {
        heading: 'No words were added.',
        advice: 'No new file was made. Every page already has text, or no words could be read on the pages that have none. If the pages are in another language, press Start again, choose the file and pick that language.',
      },
      resultNotes: [
        'Some words may be wrong or missing. Check any name, number or date before you rely on it.',
        'The words are invisible, over their places in the picture, so the pages look the same as before. Pages that already had text, and pages where no words were found, are left as they were.',
        "Links, form fields, notes, bookmarks, attached files and the document's details are kept. Earlier saved versions stored inside the file are not, and a digital signature will no longer be valid. The new file has no password and no restrictions, even if the file you chose had them.",
      ],
    },
  },
  {
    // The first tool of "Read and check" (add-text-tools): what a PDF holds and says about itself, shown on the page and
    // given as a text file.
    id: 'pdf-info',
    group: 'read',
    runsIn: 'browser',
    phase: 2,
    accepts: ['application/pdf'],
    related: ['compare-pdf', 'pdf-to-text', 'compress-pdf', 'unlock-pdf', 'protect-pdf'],
    nextSteps: [],
    pages: [
      {
        slug: 'pdf-info',
        name: 'Page count and file info',
        summary: 'See the page count, page sizes and details of a PDF.',
        title: 'Check a PDF’s page count and details - PDFkaro',
        description: 'See a PDF’s page count, page sizes, title, author, dates and restrictions. The file stays on your device and is not uploaded.',
        heading: 'Check a PDF’s page count and details',
        sentence: 'See how many pages a PDF has, their sizes, and what the file says about itself. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Show the file’s details',
      writingLabel: 'Writing the list',
      doneHeading: 'The file’s details',
      failedHeading: 'The file could not be checked to the end.',
      tooFewFiles: 'Choose a PDF file to check.',
      // The extension changes too: report.pdf gives report-info.txt.
      outputSuffix: 'info',
      outputExtension: 'txt',
      minFiles: 1,
      multiple: false,
      resultPages: 'none',
      showsReport: true,
      items: 'files',
      itemControls: false,
      outputs: 'one',
      resultNotes: ['The PDF itself was not changed. Download gives this list as a text file.', 'A signature is only counted here, not checked. This list does not say whether it is valid.'],
    },
  },
  {
    // Compare two PDFs (add-text-tools): the text of two files as wholes, so a page put in or taken out is found once.
    id: 'compare-pdf',
    group: 'read',
    runsIn: 'browser',
    phase: 3,
    accepts: ['application/pdf'],
    related: ['pdf-info', 'pdf-to-text', 'merge-pdf', 'extract-pdf-pages'],
    nextSteps: [],
    pages: [
      {
        slug: 'compare-pdf',
        name: 'Compare two PDFs',
        summary: 'See which lines of text differ between two PDFs.',
        title: 'Compare the text of two PDFs - PDFkaro',
        description: 'See which lines of text were added or removed between two PDFs, and on which pages. Both files stay on your device and are not uploaded.',
        heading: 'Compare two PDFs',
        sentence: 'See which lines of text were removed or added between two PDFs. Files stay on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose two PDF files',
      addLabel: 'Add another file',
      dropHint: 'You can also drop files anywhere on this page, or paste them.',
      acceptsName: 'a PDF',
      listNote: 'The first file is taken as the older one. Its lines are “Removed” and the second file’s are “Added”.',
      actionLabel: 'Compare and show',
      writingLabel: 'Writing the list',
      doneHeading: 'The comparison is ready',
      failedHeading: 'The comparison did not finish.',
      tooFewFiles: 'Choose two PDF files to compare.',
      outputSuffix: 'compared',
      outputExtension: 'txt',
      minFiles: 2,
      maxFiles: { count: 2, sentence: 'This tool compares two files. Remove the others first.' },
      multiple: true,
      resultPages: 'none',
      memoryAdvice: 'Try on a computer, or compare only some of the pages with Extract pages first.',
      pageTooLargeAction: 'compare',
      outputTooLarge: { problem: 'These files have too much text to compare', advice: 'Use Split PDF first, then compare the parts.' },
      showsReport: true,
      items: 'files',
      itemControls: true,
      outputs: 'one',
      resultNotes: [
        'Only text is compared. Pictures, drawings, fonts, colours and layout are not.',
        'The text file has the same list. It says “first file” and “second file”, not their names.',
      ],
    },
  },
  {
    id: 'pdf-viewer',
    group: 'read',
    runsIn: 'browser',
    phase: 3,
    accepts: ['application/pdf'],
    related: ['pdf-to-text', 'pdf-to-jpg', 'rotate-pdf', 'edit-pdf', 'compress-pdf'],
    // It gives no file, so it has nothing to hand on.
    nextSteps: [],
    pages: [
      {
        slug: 'pdf-viewer',
        name: 'View PDF',
        summary: 'Read a PDF on this page, a page at a time.',
        title: 'View a PDF in your browser - PDFkaro',
        description: 'Open a PDF and read it a page at a time, bigger or smaller, with the words of each page as text. The file is not uploaded.',
        heading: 'View a PDF',
        sentence: 'Read a PDF on this page, a page at a time. Your file stays on your device.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      viewer: true,
      actionLabel: 'View PDF',
      writingLabel: 'Getting the page ready',
      doneHeading: 'Your file is open',
      failedHeading: 'The file could not be shown.',
      tooFewFiles: 'Choose a PDF file to view.',
      outputSuffix: '',
      minFiles: 1,
      multiple: false,
      resultPages: 'none',
      items: 'files',
      itemControls: false,
      outputs: 'one',
      resultNotes: [],
    },
  },
];
