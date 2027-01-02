import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Progress } from '../../engines/types';
import type { NextStepItem } from '../../tools/queries';
import type { DrawingOption, PlacementOption, ToolWidgetWords } from '../../tools/registry';
import { loadOnce } from '../../hooks/load-once';
import { createToolWorker } from '../../hooks/tool-worker';
import { useFileDrop } from '../../hooks/useFileDrop';
import { useToolRun } from '../../hooks/useToolRun';
import { fileCount, formatSize, number, pageCount, progressLine, resultDetail, resultNotesFor, showMoreLabel, shownAnnouncement } from '../../widget/format';
import { browserNotice, charactersNotice, failureSentence, officeNotice, pixelsAdvice, placerLoadSentence, pixelsHeading, refusedSentence, repairLinkLabel, rowWords, tooLargeNotice, unreadableNotice, unsupportedRow, workingLine } from '../../widget/failures';
import { gridItems, pageOf } from '../../widget/items';
import { nextStepsFor } from '../../widget/next-steps';
import {
  certificateLine,
  certificateNotice,
  certificateProblem,
  chosenPicture,
  chosenValue,
  drawnLines,
  enterAction,
  firstPasswordAccepted,
  focusMovesToOptions,
  holdErrorId,
  holdsUnderButton,
  optionsHold,
  optionsShown,
  pictureLine,
  placedContents,
  placedItems,
  heldItemName,
  itemPictureOf,
  pictureNotice,
  picturePicked,
  pictureSentence,
  readyKey,
  shownOptions,
  textSentence,
  typedPasswords,
  typedText,
  type Held,
  type NewPasswordField as PasswordFieldName,
  type OptionHold,
} from '../../widget/options';
import { cleanText, drawingRule, pictureRule, placementErrorId, placementRule, textProblem, type Drawing, type TextRule } from '../../widget/option-values';
import type { HeldContent } from '../../widget/held-content';
import { orderSummary } from '../../widget/order';
import { allAnnouncement, turnAnnouncement, turnCaption, turnChunk, turnedAll, turnedPage, turnOf, turnRules, turnsVersion, type Turns } from '../../widget/turns';
import { toggledMarks, toggleRules } from '../../widget/toggles';
import { allReady, canRun, currentProblem, hugeFiles, isLarge, isManyPages, isNoNewFile, isUnreadable, manyPages, manyPagesFiles, manyPagesHeading, pageBatch, totals, type FileEntry } from '../../widget/state';
import { heldFile, heldSentence, overAdviceFor, overHeading, overResult, pageTarget, underHeading } from '../../widget/target';
import { longAnswerLength, type Answer } from '../../widget/form-answers';
import { fieldProblem, fieldToSay, firstAdded, formHold, needsChangeSentence, nextTarget, problemSentence, shownFieldsAnnouncement, type FormHold, type SaidField } from '../../widget/form-fields';
import { fieldBatch } from '../../widget/form-limits';
import { ChoiceGroup } from '../ChoiceGroup/ChoiceGroup';
import { focusTargetId, showMoreId } from '../FormFieldList/FormFieldList';
import { PacedFormFields } from '../FormFieldList/PacedFormFields';
import { DrawingPad } from '../DrawingPad/DrawingPad';
import { FilePicker } from '../FilePicker/FilePicker';
import { againPasswordErrorId, againPasswordId, firstPasswordErrorId, NewPasswordField } from '../NewPasswordField/NewPasswordField';
import { Notice } from '../Notice/Notice';
import { PageGrid, type GridItem } from '../PageGrid/PageGrid';
import { PasswordField } from '../PasswordField/PasswordField';
import { PictureField, pictureErrorId } from '../PictureField/PictureField';
import { ProgressBar } from '../ProgressBar/ProgressBar';
import { Result } from '../Result/Result';
import { errorId, TextField } from '../TextField/TextField';
import styles from './ToolWorkspace.module.css';

type Props = {
  toolId: string;
  accepts: string[];
  words: ToolWidgetWords;
  /** The page's preset, passed on to every job. */
  preset?: Record<string, string | number | boolean>;
  /** Repair PDF's address, for the damaged notice's link; undefined where no link is shown. */
  repairHref?: string;
  /** The page's next steps from the registry; the result shows those that take the file the job gave (add-next-steps). */
  nextSteps?: NextStepItem[];
  firstFiles: File[];
  /**
   * Called when no file is left, so the widget shows the picker alone again.
   * `message` is shown under the picker, such as why a file was turned away.
   */
  onEmpty(message?: string): void;
};

/**
 * The page placer's code (add-page-placement, design decision 8): its own chunk, fetched once per page load at the first
 * pick on a tool whose options hold a placement, whatever the file holds, and never fetched again by a later render or
 * pick, even after it fails; a failure is the engine-load failure, for every file alike.
 */
const placerLoad = loadOnce(async () => {
  const module = await import('../PagePlacer/PagePlacer');
  await linkStylesheet(module.placerStylesheet);
  return module;
});

/**
 * Links the placer's stylesheet, once, and waits for it, so the placer is never drawn without its styles; a stylesheet
 * that fails to load fails the placer's load as its code would. Same origin only, as the Content Security Policy allows.
 */
function linkStylesheet(href: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.onload = () => resolve();
    link.onerror = () => reject(new Error('The stylesheet did not load.'));
    document.head.appendChild(link);
  });
}
const noHold = () => {};
/** A page with no next steps (the harness page): one empty list, so the default never changes between renders. */
const noNextSteps: NextStepItem[] = [];
type Placer = typeof import('../PagePlacer/PagePlacer').PagePlacer;
/** What the certificate field offers in the system's chooser: by extension too, as few systems know the type. */
const certificateTypes = ['.p12', '.pfx', 'application/x-pkcs12'];
/** By the certificate's password field, and said, after a wrong one. */
const wrongCertificatePassword = 'That password did not open the certificate. Check it and try again.';

/** A placed item's picture field (add-placement-pictures): its own chunk and stylesheet, fetched with the placer's by a tool whose placement has a kind that holds a picture. */
const slotLoad = loadOnce(async () => {
  const module = await import('../ItemPictureSlot/ItemPictureSlot');
  await linkStylesheet(module.slotStylesheet);
  return module;
});
/** The page viewer (View PDF, add-picture-tools design decision 5): its own chunk and stylesheet, fetched at the pick by a tool whose words say `viewer`. */
const viewerLoad = loadOnce(async () => {
  const module = await import('../PageViewer/PageViewer');
  await linkStylesheet(module.viewerStylesheet);
  return module;
});
type Viewer = typeof import('../PageViewer/PageViewer').PageViewer;
type SlotModule = typeof import('../ItemPictureSlot/ItemPictureSlot');

/** The id of a placed item's words field, from the placement's own id and the item's index (add-placement-contents). */
const itemWordsId = (placementId: string, index: number) => `${placementId}-words-${index}`;

/** What is wrong with an item's words, shown by its field: the text's own sentence, nothing while it is only empty. */
function itemWordsError(raw: string, rule: TextRule | undefined): string | undefined {
  if (rule === undefined) return undefined;
  const problem = textProblem(cleanText(raw), rule);
  return problem === null || problem.kind === 'empty' ? undefined : textSentence({ emptySentence: '' }, rule, problem);
}

/**
 * A placed item's words field, drawn by the workspace in the placer's slot (the placer imports nothing from this chunk):
 * a TextField whose Enter only takes the value, taking focus once when the placer asks (the render after the item is added).
 */
function ItemWordsField({ id, words, raw, error, focus, onType }: { id: string; words: { label: string; hint: string }; raw: string; error?: string; focus: boolean; onType(value: string): void }) {
  const ref = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (focus) ref.current?.focus();
  }, [focus]);
  return <TextField option={words} id={id} raw={raw} error={error} enter="value" onType={onType} onEnter={noHold} focusRef={ref} />;
}

/** How many pages are put on the page first (about a screenful), and how many are added each frame after. */
const drawFirst = 30;
const drawStep = 100;

/** The row words a tool gives its own refusals: too large, and a browser that cannot read a file (WebP and TIFF to PDF). */
type RowWords = { damagedHeading?: string; unsupportedHeading?: string; tooLarge?: string; browserCannot?: string; office?: ToolWidgetWords['office'] };

/**
 * What a file's row says beside its name. `listPages: false` leaves the page count out, for a tool whose every file is
 * one page; `'when-several'` shows it only for a file of more than one page. A file held as already under the page's
 * target (`held`) shows its size, never that it needs a password.
 */
function detailFor(file: FileEntry, listPages: boolean | 'when-several' = true, held = false, own: RowWords = {}): string {
  if (file.checking) return 'Trying the password';
  if (held && file.status !== 'ready') return formatSize(file.size);
  // Over the shared budget only because of other files: the tool's own row words for a file too large to convert.
  if (file.shared) return own.tooLarge ?? 'Saved in a way this tool cannot read';
  switch (file.status) {
    case 'reading':
      return 'Getting ready';
    case 'ready':
      if (listPages === 'when-several') return (file.pages ?? 0) > 1 ? `${pageCount(file.pages!)}, ${formatSize(file.size)}` : formatSize(file.size);
      return listPages ? `${pageCount(file.pages ?? 0)}, ${formatSize(file.size)}` : formatSize(file.size);
    case 'too-large':
      return own.tooLarge ?? 'Saved in a way this tool cannot read';
    case 'needs-password':
    case 'wrong-password':
      return 'Needs a password';
    case 'damaged':
      return own.damagedHeading ? rowWords(own.damagedHeading) : 'Damaged and cannot be read';
    case 'unsupported':
      return unsupportedRow(file, own);
  }
}

/** Everything after the first pick: the list, problems, progress, the result. */
/**
 * Its children as they were while `held`: React does not render them again. While a job runs the list is hidden, not
 * unmounted (design decision 17), and is held, so its rows are not rendered again on each step of progress.
 */
const KeptAsWas = memo(
  function KeptAsWas({ children }: { held: boolean; children: ReactNode }) {
    return <>{children}</>;
  },
  (_, next) => next.held,
);

export default function ToolWorkspace({ toolId, accepts, words, preset, repairHref, nextSteps = noNextSteps, firstFiles, onEmpty }: Props) {
  const [announcement, setAnnouncementText] = useState('Getting ready');
  // The same words twice in a row would not change the page, so a screen
  // reader would not say them again; a no-break space tells the two apart.
  const setAnnouncement = useCallback((text: string) => {
    setAnnouncementText((current) => (current === text ? `${text}\u00a0` : text));
  }, []);
  const lastProgressAnnounced = useRef(0);

  const announceProgress = useCallback(
    (progress: Progress) => {
      const now = Date.now();
      if (now - lastProgressAnnounced.current < 1000) return;
      lastProgressAnnounced.current = now;
      // Progress that has not moved on is not said again.
      setAnnouncementText(progressLine(progress, words.writingLabel));
    },
    [words.writingLabel],
  );

  const run = useToolRun({ toolId, accepts, words, preset, createWorker: createToolWorker, onProgress: announceProgress });
  const listPagesSetting: boolean | 'when-several' = words.listPages === 'when-several' ? 'when-several' : words.listPages !== false;
  const rowOwn: RowWords = useMemo(
    () => ({ damagedHeading: words.damagedHeading, unsupportedHeading: words.unsupportedHeading, tooLarge: words.tooLarge?.row, browserCannot: words.browserCannot?.row, office: words.office }),
    [words.damagedHeading, words.unsupportedHeading, words.tooLarge, words.browserCannot, words.office],
  );
  const { state, result, thumbnails } = run;
  // The size a page sets the result to fit (Compress to a target size), and the one file when it is already at or
  // under it: held from the pick, with no password asked, its sentence tied to the main button.
  const target = useMemo(() => pageTarget(words, preset), [words, preset]);
  const held = heldFile(state.files, target);
  const heldWords = held && target ? heldSentence(held.name, target) : null;

  const summaryRef = useRef<HTMLParagraphElement | null>(null);
  const mainRef = useRef<HTMLButtonElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const resultRef = useRef<HTMLHeadingElement | null>(null);
  const failedRef = useRef<HTMLHeadingElement | null>(null);
  const damagedRef = useRef<HTMLHeadingElement | null>(null);
  // The unreadable notice's own button ("Leave this file out" or "Choose another file").
  const leaveRef = useRef<HTMLButtonElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);
  const addRef = useRef<HTMLInputElement | null>(null);
  // The first option's focus target, where focus goes once the file has been read: a choice's chosen radio button, or a text's field.
  const optionRef = useRef<HTMLInputElement | null>(null);
  const optionName = useId();

  // The first files: add them once, then move focus to the summary.
  const refusedText = useCallback(
    (names: string[], heic: readonly boolean[] = []) => refusedSentence(names, words, heic),
    [words],
  );
  // A tool that takes one file keeps the first of several dropped or pasted, and says so.
  const [leftOut, setLeftOut] = useState<string[]>([]);
  const leftOutText = useCallback(
    (names: string[]) => (names.length === 0 ? '' : `This tool takes one file, so ${names.join(', ')} ${names.length === 1 ? 'was' : 'were'} not added.`),
    [],
  );
  // Tell the widget when the last file has gone. Not before the first files have
  // arrived: on the first render the list is still empty.
  const hadFiles = useRef(false);

  const add = useCallback(
    (files: File[]) => {
      void run.addFiles(files).then(({ added, refused, heic, leftOut, ended }) => {
        // A wrong-kind wait ended by Remove goes back to the picker as removing the last file does; one ended by the
        // page being cleared says nothing.
        if (ended === 'removed') onEmpty();
        if (ended) return;
        setLeftOut(leftOut);
        const said = [refused.length > 0 ? refusedText(refused, heic) : '', leftOutText(leftOut)].filter(Boolean).join(' ');
        if (!said) return;
        // Nothing was added and nothing was listed before: back to the picker, which says why.
        if (added === 0 && !hadFiles.current) onEmpty(said);
        else setAnnouncement(said);
      });
    },
    [run, refusedText, leftOutText, onEmpty, setAnnouncement],
  );

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    add(firstFiles);
  }, [firstFiles, add]);

  useFileDrop(add, state.step === 'listing');

  useEffect(() => {
    if (state.step !== 'empty') hadFiles.current = true;
    else if (hadFiles.current) onEmpty();
  }, [state.step, onEmpty]);

  // A pick that took no file: focus goes to its "Getting ready" line, as it goes to the summary after any pick.
  const waitingNow = run.waiting !== null;
  useEffect(() => {
    if (waitingNow) summaryRef.current?.focus();
  }, [waitingNow]);

  // Focus follows the step: the summary, Cancel, the result, the failure, or back to the main button.
  const previousStep = useRef(state.step);
  // A file asking for its password again, after "Go back to your file" from a result (Fill a form, stage 2 UX).
  const askedAgainNow = state.files.some((file) => file.askedAgain && (file.status === 'needs-password' || file.status === 'wrong-password'));
  useEffect(() => {
    const from = previousStep.current;
    previousStep.current = state.step;
    // A one-file tool that lists its file as a row has no summary line, so focus goes to the main button.
    if (state.step === 'listing' && from === 'empty') (summaryRef.current ?? mainRef.current)?.focus();
    if (state.step === 'done') resultRef.current?.focus();
    if (state.step === 'failed') failedRef.current?.focus();
    // Back from a job: the main button, or, when a file the job found damaged holds it back (so it is not drawn), that
    // file's notice's own button, never the page body (stage 2, U2).
    if (state.step === 'listing' && (from === 'working' || from === 'failed')) (mainRef.current ?? leaveRef.current)?.focus();
    // "Go back to your file" from a result: the main button, or, for a protected file asking for its password again,
    // nothing here: the password field takes focus with its own notice, since the result held focus and is gone.
    if (state.step === 'listing' && from === 'done' && !askedAgainNow) (mainRef.current ?? leaveRef.current)?.focus();
    // Cancel takes focus once the browser has drawn the working step, not in the same task: focus lays the page out at
    // once, and with a long form's rows just hidden that took 33 to 36 ms at CPU ×4 on top of the job's start (Fill a
    // form's task 6.3). Left undone if the step has moved on by then.
    if (state.step !== 'working') return;
    let later = 0;
    const frame = requestAnimationFrame(() => {
      later = window.setTimeout(() => cancelRef.current?.focus(), 0);
    });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(later);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change of step moves focus; `askedAgainNow` is read as it stood then
  }, [state.step]);

  // Problems, one at a time in list order. A file whose password is being tried
  // stays the problem until the answer comes back.
  const problem = held ? undefined : currentProblem(state);
  const problemKey = problem ? `${problem.id}:${problem.status}${problem.shared ? ':shared' : ''}${problem.checking ? ':checking' : ''}` : '';
  // A file that cannot be read: its heading and the tool's advice, worked out once per render.
  const unreadableWords: { heading: string; advice?: string; repair?: string; announcement: string } | undefined = !problem
    ? undefined
    : problem.shared
      ? tooLargeNotice(problem.name, { reason: 'shared' }, words)
      : problem.status === 'too-large' && problem.tooLarge
        ? tooLargeNotice(problem.name, problem.tooLarge, words)
        : problem.status === 'unsupported' && problem.browser
          ? browserNotice(problem.name, words)
          : problem.office && words.office?.[problem.office]
            ? officeNotice(problem.name, problem.office, words)
          : problem.status === 'unsupported' && problem.characters
            ? charactersNotice(problem.name, problem.characters, words)
          : problem.status === 'damaged' || problem.status === 'unsupported'
            ? unreadableNotice(problem.name, problem.status, words, repairHref !== undefined, problem.turnedAway, problem.tooManyParts === true)
            : undefined;
  const unreadableSaid = unreadableWords?.announcement;
  const previousProblem = useRef('');
  useEffect(() => {
    const before = previousProblem.current;
    previousProblem.current = problemKey;
    if (problemKey === before || problem?.checking) return;
    // A password was right: the field goes away, so focus moves on to what comes next.
    const [beforeId, beforeStatus] = before.split(':');
    const opened = beforeStatus?.endsWith('password') === true && state.files.some((file) => file.id === beforeId && file.status === 'ready');
    // A file over the shared budget that fits again after another left: say it is listed as ready.
    const back = before.endsWith(':shared') ? state.files.find((file) => file.id === beforeId && file.status === 'ready' && !file.shared) : undefined;
    if (back && problem?.id !== back.id) {
      setAnnouncement(`${back.name}, ${detailFor(back, listPagesSetting, false, rowOwn)}.`);
      if (!problem) return;
    }
    if (!problem) {
      // The problem has gone, so its words leave the status line too.
      if (before) setAnnouncementText('');
      if (opened) mainRef.current?.focus();
      return;
    }
    if (problem.status === 'wrong-password') {
      passwordRef.current?.focus();
      setAnnouncement(`That password did not open ${problem.name}.`);
      return;
    }
    // Where focus is decides how the visitor hears about it, so this has to run after the page has drawn.
    if (problem.status === 'needs-password') {
      const onSummary = document.activeElement === summaryRef.current || document.activeElement === document.body;
      if (onSummary || opened) passwordRef.current?.focus();
      else setAnnouncement(`${problem.name} needs a password.`);
      return;
    }
    if (opened) {
      damagedRef.current?.focus();
      return;
    }
    // The heading and the advice are said together.
    if (unreadableSaid) setAnnouncement(unreadableSaid);
  }, [problem, problemKey, state.files, setAnnouncement, unreadableSaid, listPagesSetting, rowOwn]);

  // A tool with options: once a new set of files has been read, focus moves to the first option (a choice's
  // chosen radio button, or a text's field), if it is still where the widget put it or on the page body. The status line still
  // says the file's line. Cancel and "Go back to your file" keep the key, so focus stays on the main button.
  const options = useMemo(() => words.options ?? [], [words.options]);
  const showOptions = options.length > 0 && optionsShown(state);
  // The placer's chunk, started at mount (the first pick) for a tool with a placement, before the file is read.
  const hasPlacement = options.some((option) => option.kind === 'placement');
  const hasPictureKind = options.some((option) => option.kind === 'placement' && option.picturesKey !== undefined);
  const [Placer, setPlacer] = useState<Placer | null>(null);
  const [slotModule, setSlotModule] = useState<SlotModule | null>(null);
  const [placerFailed, setPlacerFailed] = useState(false);
  const [Viewer, setViewer] = useState<Viewer | null>(null);
  const viewer = words.viewer === true;
  const runFailLoad = run.failLoad;
  useEffect(() => {
    if (!hasPlacement && !viewer) return;
    let live = true;
    const failed = () => live && setPlacerFailed(true);
    // The viewer failing to load is said as the placer's failure is.
    if (viewer) viewerLoad.start().then((module) => live && setViewer(() => module.PageViewer), failed);
    if (!hasPlacement) return () => void (live = false);
    placerLoad.start().then((module) => live && setPlacer(() => module.PagePlacer), failed);
    // The picture field's code too, at the same pick, whatever the file holds; it failing is the placer's failure.
    if (hasPictureKind) slotLoad.start().then((module) => live && setSlotModule(module), failed);
    return () => {
      live = false;
    };
  }, [hasPlacement, hasPictureKind, viewer]);
  // The placer's code could not be fetched: every time the page is back on its file (the pick, "Go back to your file",
  // another file), it shows the engine-load failure again, whatever the file holds, never a placement left on "Getting
  // ready" (stage 2, C3). The code is never asked for again (load-once).
  useEffect(() => {
    if (placerFailed && state.step === 'listing') runFailLoad();
  }, [placerFailed, state.step, runFailLoad]);
  // A placement's refused typed value, by key: it holds the main button with that field's sentence.
  const [placementErrors, setPlacementErrors] = useState<Readonly<Record<string, string>>>({});
  // One holder per placement key, kept the same between renders, so the placer's own clean-up runs only when it goes.
  const placementHolds = useMemo(() => {
    const holds = new Map<string, (sentence: string | null) => void>();
    for (const option of options) {
      if (option.kind !== 'placement') continue;
      const key = option.key;
      holds.set(key, (sentence: string | null) =>
        setPlacementErrors((now) => {
          if (sentence === null) {
            if (!Object.hasOwn(now, key)) return now;
            const next = { ...now };
            delete next[key];
            return next;
          }
          return now[key] === sentence ? now : { ...now, [key]: sentence };
        }),
      );
    }
    return holds;
  }, [options]);
  // A placed item's words sentence said once, when it first appears or changes kind, by item, kind and how many items
  // there are (add-placement-contents), so after a removal another item with the same problem is said again.
  const itemWordsSaid = useRef<Record<string, string>>({});
  // The placer reports each change of its chosen item (an add, a removal, another item, the placer gone on "Start
  // again"): the remembered sentence is forgotten, so it is said again next time (stage 2, code 3).
  // Each placed item's picture's answer is said once, by its token and status, whichever item is chosen (add-placement-pictures).
  const itemPictureSaid = useRef(new Set<string>());
  const forgetItemWords = useCallback(() => {
    itemWordsSaid.current = {};
  }, []);
  // The placer's first control: where focus goes once the file is read when the placement is the first option.
  const placerFocusRef = useRef<HTMLElement | null>(null);
  const focusPending = useRef(false);
  // The options drawn: those whose condition holds, in registry order, so one shown by a choice comes after the
  // options before it. Changing the choice neither moves focus nor says anything; the next Tab reaches the option
  // now shown. The first option has no condition (the registry test), so optionRef always has a target.
  const drawnOptions = useMemo(() => shownOptions(options, state.choices), [options, state.choices]);
  // A form tool (add-form-fields): the listed file's form once it has been read, the list's heading or, for a file with
  // no fields, the no-fields notice's heading taking focus by the same rule as the first option. Kept while a job runs,
  // so the list stays mounted, hidden and held (`KeptAsWas`, design decision 17) and is not drawn again after Cancel.
  const formWords = words.formFields;
  const form = formWords && (optionsShown(state) || state.step === 'working') && state.form !== null && state.files.some((file) => file.id === state.form?.fileId) ? state.form : null;
  const formHasFields = form !== null && form.fields.length > 0;
  const formHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const noFieldsRef = useRef<HTMLHeadingElement | null>(null);
  const filesRead = readyKey(state);
  const filesReadBefore = useRef('');
  useEffect(() => {
    // A tool of several files with options (Scan to PDF): focus stays with the list, so adding a picture never moves it.
    if (!filesRead || words.multiple) return;
    const before = filesReadBefore.current;
    filesReadBefore.current = filesRead;
    const active = document.activeElement;
    const free = active === null || active === document.body || active === mainRef.current || active === summaryRef.current;
    // Not in a tool that lists pages, whose options sit below them.
    if (!focusMovesToOptions((showOptions && words.items !== 'pages') || form !== null || viewer, filesRead, before, free)) return;
    if (form !== null) (formHasFields ? formHeadingRef : noFieldsRef).current?.focus();
    else if (optionRef.current) optionRef.current.focus();
    else if (placerFocusRef.current) placerFocusRef.current.focus();
    // The placer's chunk has not arrived yet: its add button takes focus as soon as it is drawn.
    else if (hasPlacement || viewer) focusPending.current = true;
  }, [filesRead, showOptions, form, formHasFields, hasPlacement, viewer, words.items, words.multiple]);
  useEffect(() => {
    if (!(Placer || Viewer) || !focusPending.current) return;
    focusPending.current = false;
    const active = document.activeElement;
    if (active === null || active === document.body || active === mainRef.current || active === summaryRef.current) placerFocusRef.current?.focus();
  }, [Placer, Viewer]);

  // The keys of the new passwords whose first field is still being typed: focus is in it and nothing has asked for
  // its sentence since the last key. A space at the end of such a field holds the main button quietly, so typing
  // "open sesame" never flashes a sentence through "open ". Added on each key in the first field; removed when focus
  // leaves it, on Enter in either field and on a press of the main button.
  const [typing, setTyping] = useState<ReadonlySet<string>>(() => new Set());
  const withTyping = (key: string, on: boolean): ReadonlySet<string> => {
    if (typing.has(key) === on) return typing;
    const next = new Set(typing);
    if (on) next.add(key);
    else next.delete(key);
    return next;
  };
  // "Start again" and removing the last file forget the new passwords (useToolRun), so nothing is being typed either.
  const startAgain = () => {
    if (typing.size > 0) setTyping(new Set());
    run.clear();
  };
  // Kept the same between renders while the files are, as run.removeFile is, so the page grid is not drawn again for it.
  const runRemoveFile = run.removeFile;
  const removeFile = useCallback(
    (id: string) => {
      if (state.files.every((file) => file.id === id)) setTyping((now) => (now.size > 0 ? new Set() : now));
      runRemoveFile(id);
    },
    [state.files, runRemoveFile],
  );

  // What the rules read besides the choices: the pictures chosen, the new passwords as typed, and which are being typed.
  // Its own dependencies are those the hold depends on, so the memo below follows the same values as before.
  const heldNow = useCallback(
    (changes: Partial<Held> = {}): Held => ({ pictures: state.pictures, certificate: state.certificate, newPasswords: run.newPasswords, typing, placementErrors, itemPictures: state.itemPictures, itemPictureSentence: slotModule?.itemPictureSentence, ...changes }),
    [state.pictures, state.certificate, run.newPasswords, typing, placementErrors, state.itemPictures, slotModule],
  );

  // A shown text that holds the main button back: empty, too long, or with characters its rule does not take.
  // Memoised, so a long paste is not cleaned and checked again on every thumbnail's render.
  // A shown picture holds it too, until one is chosen and read, and while the one chosen cannot be used; and a
  // shown new password, until both its fields hold the same password its rule takes.
  const hold = useMemo(() => optionsHold(toolId, options, state.choices, heldNow()), [toolId, options, state.choices, heldNow]);
  const fieldId = (key: string) => `${optionName}-${key}`;
  // The paragraph under the main button that says why it waits.
  const whyNotId = `${toolId}-why-not`;
  // Too long or refused characters, a picture's problem, or a new password's field problem: the sentence is shown by
  // the field, and tied to the main button from there.
  const fieldHold = showOptions && hold && !holdsUnderButton(hold) ? hold : null;
  const holdKey = (each: OptionHold) => `${each.key}:${each.field ?? ''}:${each.kind}`;
  const fieldHoldKey = fieldHold ? holdKey(fieldHold) : '';
  // Says a field's sentence once, when it first appears or changes field or kind, for the option `key` just used.
  const sayNewFieldHold = (key: string, next: OptionHold | null) => {
    if (next && !holdsUnderButton(next) && next.key === key && holdKey(next) !== fieldHoldKey) setAnnouncement(next.sentence);
  };
  // Typing in a text's field. The sentence by the field is said once by the status line when it first appears
  // or changes kind; not again for each character typed past the limit, and nothing when it goes, or for an
  // empty text, which is tied to the main button from the start. Focus never moves for it.
  const typeText = (key: string, value: string) => {
    run.setOption(key, value);
    sayNewFieldHold(key, optionsHold(toolId, options, { ...state.choices, [key]: value }, heldNow()));
  };
  // Typing in a new password's field: as for a text. A key in the first field marks it as being typed again. The
  // password itself is never said: every sentence is fixed words.
  const typeNewPassword = (key: string, field: PasswordFieldName, value: string) => {
    run.setNewPassword(key, field, value);
    const nextTyping = field === 'first' ? withTyping(key, true) : typing;
    if (nextTyping !== typing) setTyping(nextTyping);
    const now = typedPasswords({ key }, run.newPasswords);
    const newPasswords = { ...run.newPasswords, [key]: { ...now, [field]: value } };
    sayNewFieldHold(key, optionsHold(toolId, options, state.choices, heldNow({ newPasswords, typing: nextTyping })));
  };
  // Focus left a new password's first field: a space at its end is now shown by the field, and said once.
  const leaveFirstPassword = (key: string) => {
    const nextTyping = withTyping(key, false);
    if (nextTyping === typing) return;
    setTyping(nextTyping);
    sayNewFieldHold(key, optionsHold(toolId, options, state.choices, heldNow({ typing: nextTyping })));
  };

  // A picture: the line naming it is said once when it is ready ("signature.png, 120 KB."), and each problem's
  // sentence once when it appears. Each pick gives a new entry, so the same file picked again is said again.
  // Focus never moves for it: it stays on the button.
  const pictureSaid = useRef<Record<string, unknown>>({});
  useEffect(() => {
    if (!showOptions) return;
    for (const option of drawnOptions) {
      if (option.kind !== 'picture') continue;
      const entry = chosenPicture(option, state.pictures);
      if (entry === undefined || entry.status === 'reading' || pictureSaid.current[option.key] === entry) continue;
      pictureSaid.current[option.key] = entry;
      const said = entry.status === 'ready' ? pictureLine(entry) : pictureSentence(option, entry);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the worker's answer reaches the page through the state, so it is said here
      if (said) setAnnouncement(said);
    }
  }, [showOptions, drawnOptions, state.pictures, setAnnouncement]);
  // A certificate: the line naming whom it signs as, or what is wrong, is said once when the worker answers. Its password
  // field takes focus when it is asked for or refused, as a protected file's does; once the certificate opens, focus goes
  // back to its button, which reads the line.
  const certificateField = useRef<HTMLInputElement | null>(null);
  const certificateSaid = useRef<unknown>(null);
  useEffect(() => {
    const entry = state.certificate;
    const option = drawnOptions.find((each) => each.kind === 'certificate');
    if (!showOptions || !option || entry === null || entry.status === 'reading' || entry.checking || certificateSaid.current === entry) return;
    certificateSaid.current = entry;
    if (entry.status === 'needs-password' || entry.status === 'wrong-password') certificateField.current?.focus();
    else if (document.activeElement === document.body) optionRef.current?.focus();
    const said = entry.status === 'wrong-password' ? wrongCertificatePassword : (certificateProblem(option, entry) ?? certificateLine(entry));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the worker's answer reaches the page through the state, so it is said here
    if (said) setAnnouncement(said);
  }, [showOptions, drawnOptions, state.certificate, setAnnouncement]);
  const pictureNoticeId = (key: string) => `${fieldId(key)}-notice`;
  const pictureNotices = showOptions
    ? drawnOptions.flatMap((option) => {
        const notice =
          option.kind === 'certificate'
            ? certificateNotice(option, state.certificate)
            : option.kind === 'picture'
              ? pictureNotice(option, chosenPicture(option, state.pictures), pictureRule(toolId, option.key))
              : null;
        return notice ? [{ key: option.key, notice }] : [];
      })
    : [];
  // A drawing: the widget is told once per finished line. When a line fills the drawing, the status line says
  // so once; the pad takes no more lines until it is cleared, so it is not said again. An empty drawing's
  // sentence is tied to the main button, as an empty text's is.
  const draw = (key: string, drawing: Drawing, full: boolean) => {
    run.setDrawing(key, drawing);
    if (full) setAnnouncement('The drawing is full. Clear it to start again.');
  };
  const clearDrawing = (option: DrawingOption) => {
    // Clear on an empty pad changes nothing, so it says nothing (UX, stage 2).
    if (drawnLines(option, state.choices).length === 0) return;
    run.setDrawing(option.key, []);
    setAnnouncement('The drawing is cleared.');
  };

  const count = totals(state);
  const askingPassword = problem?.status === 'needs-password' || problem?.status === 'wrong-password';
  const unreadable = isUnreadable(problem);
  const listPages = listPagesSetting;
  // Very large pictures, each with a notice tied to the main button (Image to PDF).
  const huge = hugeFiles(state);
  const hugeId = (file: FileEntry) => `${toolId}-pixels-${file.id}`;

  const pages = words.items === 'pages';
  const entries = useMemo(() => gridItems({ files: state.files, order: state.order }, words.items, state.shown), [state.files, state.order, words.items, state.shown]);
  const items: GridItem[] = useMemo(() => {
    const byId = new Map(state.files.map((file) => [file.id, file]));
    return entries.map((entry) => {
      const file = byId.get(entry.fileId);
      return { id: entry.id, title: entry.title, detail: pages || !file ? '' : detailFor(file, listPages, held?.id === file.id, rowOwn), thumbnail: thumbnails[entry.id] };
    });
  }, [entries, state.files, thumbnails, pages, listPages, held, rowOwn]);
  // A tool that lists pages has one file, shown on its own line above them.
  const onlyFile = pages ? state.files[0] : undefined;
  // A tool that takes one file and lists it as a row (Compress PDF): the row says it all, so no summary line above it.
  const oneFileRow = !pages && !words.multiple && state.files.length === 1;
  const soleFile = onlyFile ?? (oneFileRow ? state.files[0] : undefined);

  // Pages are put on the page a screenful first, then 100 a frame, so that 500 at once never
  // block the page for more than 100 ms on a slow phone. A list of files is drawn whole.
  const [drawn, setDrawn] = useState(drawFirst);
  const drawnFor = useRef<string | undefined>(undefined);
  if (drawnFor.current !== onlyFile?.id) {
    drawnFor.current = onlyFile?.id;
    if (drawn !== drawFirst) setDrawn(drawFirst);
  }
  useEffect(() => {
    if (!pages || drawn >= items.length) return;
    const frame = requestAnimationFrame(() => setDrawn((count) => count + drawStep));
    return () => cancelAnimationFrame(frame);
  }, [pages, drawn, items.length]);
  const gridItemsDrawn = useMemo(() => (pages ? items.slice(0, drawn) : items), [pages, items, drawn]);

  // When that file has been read and its pages or its row appear, say what the line now says; for a file held as
  // already under the page's target, its sentence too, whether or not it needs a password.
  const soleHeld = soleFile !== undefined && held?.id === soleFile.id;
  const onlyReady = soleFile && (soleFile.status === 'ready' || soleHeld) && !soleFile.checking ? `${soleFile.id}:${detailFor(soleFile, true, soleHeld)}:${soleHeld}` : '';
  const announcedReady = useRef('');
  useEffect(() => {
    if (!onlyReady || !soleFile || announcedReady.current === onlyReady) return;
    announcedReady.current = onlyReady;
    setAnnouncement([`${soleFile.name}, ${detailFor(soleFile, true, soleHeld)}.`, soleHeld ? heldWords : null].filter(Boolean).join(' '));
  }, [onlyReady, soleFile, soleHeld, heldWords, setAnnouncement]);

  // A toggle on each page, such as Split's cuts or Extract's choice. What it means comes from toggles.ts.
  const itemToggle = words.itemToggle;
  const rules = itemToggle ? toggleRules[itemToggle.kind] : undefined;
  const filePages = onlyFile?.status === 'ready' && !onlyFile.checking ? (onlyFile.pages ?? 0) : 0;
  const marks = state.marks;
  const pressed = useMemo(() => new Set(onlyFile ? marks.map((page) => `${onlyFile.id}:${page}`) : []), [marks, onlyFile]);
  const skip = useMemo(
    () => new Set(onlyFile && rules ? rules.skip(filePages).map((page) => `${onlyFile.id}:${page}`) : []),
    [onlyFile, rules, filePages],
  );
  const toggle = useMemo(
    () =>
      itemToggle && rules
        ? {
            label: itemToggle.label,
            name: (title: string) => `${itemToggle.label} ${title.toLowerCase()}`,
            pressed,
            skip,
            drawsCut: rules.drawsCut,
            onToggle: (id: string) => {
              const page = pageOf(id);
              const marked = !marks.includes(page);
              run.toggleMark(page);
              setAnnouncement(rules.announce(filePages, toggledMarks(marks, page), page, marked));
            },
          }
        : undefined,
    [itemToggle, rules, pressed, skip, marks, run, filePages, setAnnouncement],
  );

  // A tool whose pages move (Reorder pages): moves by the page, and the line that says whether the order changed.
  const pageMoves = pages && words.itemControls;
  const orderLine = useMemo(() => (pageMoves && filePages > 0 ? orderSummary(state.order, filePages) : null), [pageMoves, filePages, state.order]);
  const onMove = useCallback(
    (id: string, to: number) => {
      if (!pageMoves) return run.moveFile(id, to);
      run.movePage(pageOf(id), to);
    },
    [pageMoves, run],
  );

  // A tool whose pages turn (Rotate PDF): each page's turn, read by PageGrid inside its map so a turn
  // draws only the cells it changes, and the line that says how many pages will be turned.
  const pageTurns = pages && words.itemTurns === true;
  const turnLine = useMemo(() => (pageTurns && filePages > 0 ? turnRules.summary(state.turns, filePages) : null), [pageTurns, filePages, state.turns]);
  const turnsBlocked = pageTurns && filePages > 0 ? turnRules.blocked(state.turns, filePages) : null;
  // "Turn every page" changes every drawn cell's picture and caption. To keep each frame short on a
  // slow phone, the new turns reach the drawn cells one chunk (`turnChunk`, 50) a frame: pages up to `front` show the new
  // turns, pages beyond it the turns from before the press. Rotate never moves pages, so a page's
  // number is its place in the grid.
  const [turnFront, setTurnFront] = useState<{ before: Turns | null; front: number } | null>(null);
  useEffect(() => {
    if (!turnFront) return;
    // Each frame moves the front on; once it has passed the drawn cells, the batching ends.
    const frame = requestAnimationFrame(() => setTurnFront((now) => (now && now.front < drawn ? { ...now, front: now.front + turnChunk } : null)));
    return () => cancelAnimationFrame(frame);
  }, [turnFront, drawn]);
  const turns = useMemo(
    () =>
      pageTurns
        ? {
            of: (id: string) => {
              const page = pageOf(id);
              return turnOf(turnFront && page > turnFront.front ? turnFront.before : state.turns, page);
            },
            caption: turnCaption,
            // A chunk of pages shows the new turns, the turns from before the press, or (only while
            // the front is inside it) a mix; its stamp changes only when what it shows does.
            stamp: (firstId: string, lastId: string) => {
              const first = pageOf(firstId);
              const last = pageOf(lastId);
              // The stamp is the version of the turns the chunk shows, so a chunk that keeps showing the same
              // turns (the ones from before the press, beyond the front) is not drawn again.
              if (!turnFront || last <= turnFront.front) return `${turnsVersion(state.turns)}`;
              if (first > turnFront.front) return `${turnsVersion(turnFront.before)}`;
              return `front:${turnFront.front}:${turnsVersion(state.turns)}`;
            },
            onTurn: (id: string, _title: string, by: 1 | -1) => {
              const page = pageOf(id);
              // A single turn while the front is moving draws every cell with the current turns.
              setTurnFront(null);
              run.turnPage(page, by);
              setAnnouncement(turnAnnouncement(page, turnOf(turnedPage(state.turns, page, by), page)));
            },
          }
        : undefined,
    [pageTurns, state.turns, turnFront, run, setAnnouncement],
  );
  const turnEveryPage = (by: 1 | -1) => {
    // The front starts before the first page, so the press itself changes no cell and the first chunk
    // is drawn in the next frame. The press can already lay out the whole grid once (focus leaving a
    // page does), and drawing the first chunk in the same task laid it out a second time.
    setTurnFront({ before: turnFront ? turnFront.before : state.turns, front: 0 });
    run.turnAll(by);
    setAnnouncement(allAnnouncement(turnedAll(state.turns, by), by));
  };

  // The main button: too few files, or, once a page tool's pages are shown, what its toggle kind still needs.
  const tooFew = state.files.length < words.minFiles;
  // Too many files, in a tool that takes only so many (Interleave two scans): the button waits, with the tool's sentence.
  const tooMany = words.maxFiles !== undefined && state.files.length > words.maxFiles.count ? words.maxFiles.sentence : null;
  const blocked = tooMany ?? (rules && filePages > 0 ? rules.blocked(filePages, marks, state.choices) : turnsBlocked);
  // A form tool's own hold: no fields, nothing to fill, an answer with a problem, or nothing changed. Until its file has
  // been read (no form yet), its main button waits as canRun says.
  const formHoldNow: FormHold | null = formWords && state.form ? formHold(state.form, state.answers, state.answerLengths) : null;
  const formTied =
    form && formWords && formHoldNow
      ? formHoldNow.kind === 'nothing-fillable'
        ? formWords.nothingFillable
        : formHoldNow.kind === 'unchanged'
          ? formWords.unchanged
          : formHoldNow.kind === 'answer'
            ? needsChangeSentence(form.fields[formHoldNow.field]?.label ?? '', form.fields[formHoldNow.field]?.page ?? 1, formWords.pageHeadings)
            : null
      : null;
  const noFieldsId = `${toolId}-no-fields`;
  const ready = canRun(state, words.minFiles, blocked === null) && hold === null && !held && (!formWords || (state.form !== null && formHoldNow === null));
  // An empty text's sentence goes under the main button once its field is shown, after too few files and the toggles' sentence.
  // A picture still being read says so there too, as does a new password not yet typed twice.
  const tiedFor = (each: OptionHold | null) =>
    tooFew ? words.tooFewFiles : (heldWords ?? blocked ?? formTied ?? (showOptions && each && holdsUnderButton(each) ? each.sentence : null));
  const tiedSentence = tiedFor(hold);
  const holdIds = {
    tied: whyNotId,
    text: (key: string) => errorId(fieldId(key)),
    picture: (key: string) => pictureErrorId(fieldId(key)),
    firstPassword: (key: string) => firstPasswordErrorId(fieldId(key)),
    againPassword: (key: string) => againPasswordErrorId(fieldId(key)),
    placement: (key: string) => placementErrorId(fieldId(key)),
  };
  const fieldHoldId = fieldHold ? holdErrorId(fieldHold, options, holdIds) : null;
  // Each placed item as the picture field and its notices read it (add-placement-pictures): its picture's entry, name and rule.
  const pictureItems = (option: PlacementOption) => {
    const contents = placedContents(option, state.choices);
    const places = placedItems(option, state.choices);
    const rules = placementRule(toolId, option.key)?.kinds;
    return contents.map((content, index) => {
      const kind = option.kinds?.find((each) => each.value === content.kind);
      return { entry: itemPictureOf(option, content, state.itemPictures), name: heldItemName(option.kinds ?? [], contents, index, places[index]?.page ?? 1, false), rule: rules?.[content.kind]?.picture, largeAdvice: kind?.picture?.largeAdvice };
    });
  };
  // Each item picture's answer said once by the status region, with the item's name, whichever item is chosen.
  useEffect(() => {
    const option = options.find((each): each is PlacementOption => each.kind === 'placement' && each.picturesKey !== undefined);
    if (!option || !slotModule) return;
    const contents = placedContents(option, state.choices);
    const places = placedItems(option, state.choices);
    contents.forEach((content, index) => {
      const entry = itemPictureOf(option, content, state.itemPictures);
      const key = `${content.picture}:${entry?.status}`;
      const words = option.kinds?.find((kind) => kind.value === content.kind)?.picture;
      const said = entry && words && !itemPictureSaid.current.has(key) ? slotModule.itemPictureSaid(heldItemName(option.kinds ?? [], contents, index, places[index]?.page ?? 1), words.acceptsName, entry) : null;
      if (said === null) return;
      itemPictureSaid.current.add(key);
      setAnnouncement(said);
    });
  }, [options, slotModule, state.choices, state.itemPictures, setAnnouncement]);
  // One notice above the main button for placed items' very large pictures (design decision 9), in the field's module.
  const pictureOption = showOptions ? drawnOptions.find((option): option is PlacementOption => option.kind === 'placement' && option.picturesKey !== undefined) : undefined;
  const itemsNotice = pictureOption && slotModule ? slotModule.itemPicturesNotice(pictureItems(pictureOption)) : null;
  const itemsNoticeId = `${toolId}-item-pictures`;
  const describedBy = [tiedSentence ? whyNotId : null, form && !formHasFields ? noFieldsId : null, fieldHoldId, ...huge.map(hugeId), ...pictureNotices.map(({ key }) => pictureNoticeId(key)), itemsNotice ? itemsNoticeId : null]
    .filter(Boolean)
    .join(' ');
  // A placed item's words field (add-placement-contents), drawn in the placer's slot for the chosen item when its kind
  // holds words. Typing sets the contents, the places given again as they are, in one action.
  const itemWordsSlot = (option: PlacementOption, index: number, focus: boolean): ReactNode => {
    const places = placedItems(option, state.choices);
    const contents = placedContents(option, state.choices);
    const content = contents[index];
    // An item whose kind holds a picture (add-placement-pictures): the lazy picture field, its words and sentences from here.
    const picture = option.kinds?.find((kind) => kind.value === content?.kind)?.picture;
    if (picture && content) {
      if (!slotModule) return <p>Getting ready</p>;
      const item = pictureItems(option)[index]!;
      return (
        <slotModule.ItemPictureSlot key={index} words={picture} id={`${fieldId(option.key)}-picture-${index}`} types={item.rule?.types ?? []} item={item}
          Picker={FilePicker} focus={focus} onPick={(file) => void run.pickItemPicture(option.key, index, file)} />
      );
    }
    const words = option.kinds?.find((kind) => kind.value === content?.kind)?.text;
    const rules = placementRule(toolId, option.key)?.kinds;
    const rule = content && rules && Object.hasOwn(rules, content.kind) ? rules[content.kind]?.text : undefined;
    if (!content || !words || !option.contentsKey) return null;
    const contentsKey = option.contentsKey;
    const id = itemWordsId(fieldId(option.key), index);
    const raw = typeof content.text === 'string' ? content.text : '';
    const type = (value: string) => {
      const items: HeldContent[] = contents.map((each, at) => (at === index ? { kind: each.kind, text: value } : each));
      run.setPlacement(option.key, places, { key: contentsKey, items });
      // Its sentence is said once when it first appears or changes kind, never for each character, nothing when it goes.
      const problem = rule ? textProblem(cleanText(value), rule) : null;
      const said = problem && problem.kind !== 'empty' ? `${contents.length}:${index}:${problem.kind}` : '';
      if (said !== '' && itemWordsSaid.current[option.key] !== said) setAnnouncement(itemWordsError(value, rule) ?? '');
      itemWordsSaid.current[option.key] = said;
    };
    return <ItemWordsField key={id} id={id} words={words} raw={raw} error={itemWordsError(raw, rule)} focus={focus} onType={type} />;
  };

  // The main button's press, and Enter in a text's field: starts the job only when the button works. A press also
  // ends the typing of any new password, so a space at the end of one is shown by its field.
  const pressMain = () => {
    if (typing.size > 0) setTyping(new Set());
    if (ready) void run.start();
  };
  // Enter in a text's field: as the main button when it works; else the reason it waits is said, on every press.
  const enterInField = () => {
    const action = enterAction(ready, [tiedSentence, fieldHold?.sentence]);
    if (action.kind === 'start') pressMain();
    else if (action.kind === 'say') setAnnouncement(action.sentence);
  };
  // Enter in a new password's field: the same, once its first field is no longer counted as being typed, so a
  // space at its end is shown and is the reason said. In the first field, once it holds a password its rule takes,
  // Enter moves focus to the second field instead, as its phone key "Next" says.
  const enterInPassword = (key: string, field: PasswordFieldName) => {
    const nextTyping = withTyping(key, false);
    if (nextTyping !== typing) setTyping(nextTyping);
    const next = optionsHold(toolId, options, state.choices, heldNow({ typing: nextTyping }));
    const nextReady = canRun(state, words.minFiles, blocked === null) && next === null;
    const nextField = showOptions && next && !holdsUnderButton(next) ? next : null;
    const accepted = field === 'first' && firstPasswordAccepted(toolId, { key }, heldNow());
    const action = enterAction(nextReady, [tiedFor(next), nextField?.sentence], accepted);
    if (action.kind === 'start') void run.start();
    else if (action.kind === 'next-field') document.getElementById(againPasswordId(fieldId(key)))?.focus();
    else if (action.kind === 'say') setAnnouncement(action.sentence);
  };

  // More pages: focus goes to the first new page, which sits where the button was.
  const [focusId, setFocusId] = useState<string | null>(null);
  const moreToShow = pages && onlyFile && filePages > state.shown;
  const showMore = () => {
    if (!onlyFile) return;
    setFocusId(`${onlyFile.id}:${state.shown + 1}`);
    run.showMore();
    setAnnouncement(shownAnnouncement(state.shown + pageBatch, filePages));
  };

  // A form's handlers, kept the same between renders so only the row typed in is drawn again: they read the form, the
  // answers and how many fields are shown through refs.
  const formBase = `${toolId}-form`;
  // How many rows the paced list has drawn so far (PacedFormFields), read by Enter and "Show the next …".
  const drawnRows = useRef(0);
  const formNow = useRef({ form: state.form, answers: state.answers });
  const formWordsRef = useRef(formWords);
  useEffect(() => {
    formNow.current = { form: state.form, answers: state.answers };
    formWordsRef.current = formWords;
  }, [state.form, state.answers, formWords]);
  // The field sentence last said, with its form, so it is said once when it first appears or changes field or kind, and
  // said again on a new form (a file replaced in place or read again keeps this workspace mounted).
  const saidField = useRef<SaidField>(null);
  const runSetAnswer = run.setAnswer;
  const answerField = useCallback(
    (n: number, value: Answer) => {
      const { form: current } = formNow.current;
      const field = current?.fields[n];
      // A long text is counted here, once, and its count kept beside it in the state for every later check.
      const length = field?.kind === 'text' && typeof value === 'string' ? longAnswerLength(value, field) : undefined;
      runSetAnswer(n, value, length);
      const own = formWordsRef.current;
      if (!current || !field || field.kind !== 'text' || !own) return;
      const problem = fieldProblem(current, n, { [String(n)]: value }, length === undefined ? undefined : { [String(n)]: length });
      const next = fieldToSay(saidField.current, current, n, problem);
      saidField.current = next.said;
      if (next.say && problem) setAnnouncement(problemSentence(problem, field, own));
    },
    [runSetAnswer, setAnnouncement],
  );
  // Enter in a text field moves on, never starting the job: the next field that can be filled, "Show the next …", or the main button.
  const enterInFormField = useCallback(
    (n: number) => {
      const { form: current, answers } = formNow.current;
      if (!current) return;
      const target = nextTarget(current.fields, drawnRows.current, n);
      if (target === 'main') mainRef.current?.focus();
      else if (target === 'more') document.getElementById(showMoreId(formBase))?.focus();
      else document.getElementById(focusTargetId(formBase, current, target, answers))?.focus();
    },
    [formBase],
  );
  // "Show the next … fields": focus moves to the first field added, and the status line says how many are shown.
  // Focus moves once the first added row is drawn; the status line speaks once the whole batch is drawn.
  const pendingFormFocus = useRef<number | null>(null);
  const pendingShownWords = useRef<string | null>(null);
  const runShowMoreFields = run.showMoreFields;
  const showMoreFields = useCallback(() => {
    const { form: current } = formNow.current;
    const shown = drawnRows.current;
    if (!current) return;
    pendingFormFocus.current = firstAdded(current.fields, shown) ?? null;
    pendingShownWords.current = shownFieldsAnnouncement(shown + fieldBatch, current.fields.length);
    runShowMoreFields();
  }, [runShowMoreFields]);

  const others = state.files.length - 1;
  const everyReady = allReady(state);
  const anyReady = state.files.some((file) => file.status === 'ready');

  // A job that gave no new file, for a tool with words for it: its sentence and advice, Start again, no Download.
  if (state.step === 'done' && isNoNewFile(state.result) && words.noSmaller) {
    return (
      <Result
        heading={words.noSmaller.heading}
        advice={words.noSmaller.advice}
        notes={[]}
        afterAdvice={state.result.kept ? words.keptNote : undefined}
        onStartAgain={startAgain}
        headingRef={resultRef}
      />
    );
  }

  if (state.step === 'done' && state.result && !isNoNewFile(state.result) && result) {
    // The next steps that take the file the job gave: none for a zip or text (add-next-steps, decision 3).
    const steps = nextStepsFor(nextSteps, state.result.extension);
    // A result measured against the page's target: under it, its own heading and the shared line; over it, the
    // heading, a sentence naming its size and the target, the tool's advice, and the line with the same size.
    if (target && words.sizeTarget && state.result.was !== undefined) {
      const over = state.result.size > target.bytes ? overResult({ size: state.result.size, was: state.result.was, pages: state.result.pages }, target) : null;
      return (
        <Result
          heading={over ? overHeading(target) : underHeading(target)}
          sentence={over?.sentence}
          advice={over ? overAdviceFor(words.sizeTarget.overAdvice, target) : undefined}
          file={{ name: state.result.name, detail: over ? over.detail : resultDetail(state.result), href: result.url }}
          notes={resultNotesFor(words, state.result.kept)}
          nextSteps={steps}
          onStartAgain={startAgain}
          headingRef={resultRef}
        />
      );
    }
    // A zip says how many files it holds; a PDF, how many pages; a tool that makes files smaller, the old size.
    return (
      <Result
        heading={words.doneHeading}
        file={{ name: state.result.name, detail: resultDetail(state.result), href: result.url }}
        report={result.report}
        reportFiles={words.multiple ? state.files.map((file) => file.name) : undefined}
        notes={resultNotesFor(words, state.result.kept)}
        nextSteps={steps}
        // A form tool's way back to its answers, kept after the result (Fill a form, stage 2 UX), and a placement tool's
        // back to its items and their words (Edit PDF, add-edit-pdf decision 9); the same control as after a failure.
        onBack={formWords || hasPlacement ? run.backToFiles : undefined}
        onStartAgain={startAgain}
        headingRef={resultRef}
      />
    );
  }

  const grid = items.length > 0 ? (
        <PageGrid
          items={gridItemsDrawn}
          controls={words.itemControls}
          layout={pages ? 'grid' : 'rows'}
          onMove={onMove}
          total={pageMoves ? filePages : undefined}
          noPictures={words.noPictures}
          turns={turns}
          onRemove={removeFile}
          onMoved={(title, place, of) => setAnnouncement(`${title} moved to place ${number(place)} of ${number(of)}.`)}
          onVisible={run.showThumbnail}
          toggle={toggle}
          focusId={focusId}
          onFocused={() => setFocusId(null)}
        />
  ) : null;
  return (
    <div>
      <p role="status" className="visually-hidden">
        {announcement}
      </p>

      {run.waiting && state.step === 'empty' ? (
        // The files of a pick that took none, while the tool's files load; then the picker says why.
        <div className={styles.fileLine}>
          {run.waiting.length === 1 ? (
            <p ref={summaryRef} tabIndex={-1} className={styles.fileName}>
              <span className={styles.name}>{run.waiting[0]!.name}</span>
              <span className="muted">, Getting ready</span>
            </p>
          ) : (
            <p ref={summaryRef} tabIndex={-1} className={styles.fileName}>
              {fileCount(run.waiting.length)}
              <span className="muted">, Getting ready</span>
            </p>
          )}
          <button
            type="button"
            className={`button-secondary ${styles.small}`}
            aria-label={run.waiting.length === 1 ? `Remove ${run.waiting[0]!.name}` : `Remove ${fileCount(run.waiting.length)}`}
            onClick={run.removeWaiting}
          >
            Remove
          </button>
        </div>
      ) : null}

      {state.step === 'failed' && state.failure && placerFailed && state.failure === 'engine-load' ? (
        // The placer's code could not be fetched: it is never asked for again on this page load, so a button back to the
        // file would only show this again (stage 2 round 2, U5). The words say to reload, and there is no button.
        <Notice heading={words.failedHeading} headingRef={failedRef}>
          <p>{placerLoadSentence}</p>
        </Notice>
      ) : state.step === 'failed' && state.failure ? (
        <Notice heading={words.failedHeading} headingRef={failedRef}>
          <p>{failureSentence(state.failure, words, state.choices, state.pictures, state.failedPage, state.failedLimit, state.files.map((file) => file.name))}</p>
          <div>
            {state.failure === 'too-damaged' ? (
              // Going back to a file too damaged to repair can only fail again: the file is removed, and the picker,
              // shown again with no file left, takes focus.
              <button type="button" className="button-secondary" onClick={() => state.files.forEach((file) => removeFile(file.id))}>
                Choose another file
              </button>
            ) : (
              <button type="button" className="button-secondary" onClick={run.backToFiles}>
                {words.multiple ? 'Go back to your files' : 'Go back to your file'}
              </button>
            )}
          </div>
        </Notice>
      ) : null}

      {state.step === 'working' ? (
        <div className={styles.working}>
          <p className={styles.progressLine}>
            {workingLine(state.progress, words, state.files.length)}
          </p>
          <ProgressBar fraction={state.fraction} label={words.actionLabel} />
          <div className="actions">
            <button ref={cancelRef} type="button" className="button-secondary" onClick={run.cancel}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {/* Kept mounted and hidden while a job runs (design decision 17): unmounting many drawn rows in the main
          button's task blocked the page; a hidden block is cheap to unmount on the next step, or shown again on Cancel. */}
      {state.step === 'listing' || state.step === 'working' ? (
        <div className={styles.listing} hidden={state.step === 'working'}>
          {onlyFile ? (
            <div className={styles.fileLine}>
              <p ref={summaryRef} tabIndex={-1} className={styles.fileName}>
                <span className={styles.name}>{onlyFile.name}</span>
                <span className="muted">, {detailFor(onlyFile, true, false, rowOwn)}</span>
              </p>
              <button
                type="button"
                className={`button-secondary ${styles.small}`}
                aria-label={`Remove ${onlyFile.name}`}
                onClick={() => removeFile(onlyFile.id)}
              >
                Remove
              </button>
            </div>
          ) : oneFileRow ? null : (
            <p ref={summaryRef} tabIndex={-1} className={styles.summary}>
              {fileCount(count.files)}
              {everyReady && listPages ? `, ${pageCount(count.pages)}` : ''}, {formatSize(count.size)}.
              {words.listNote && anyReady && state.files.length > 1 ? ` ${words.listNote}` : ''}
            </p>
          )}

          {state.refused.length > 0 && (
            <p className={styles.refused}>
              {refusedText(state.refused, state.refusedHeic)}
            </p>
          )}
          {leftOut.length > 0 && <p className={styles.refused}>{leftOutText(leftOut)}</p>}

          {rules && filePages > 0 ? <p className={styles.toggleSummary}>{rules.summary(filePages, marks, state.choices)}</p> : null}
          {orderLine ? <p className={styles.toggleSummary}>{orderLine}</p> : null}
          {turnLine ? <p className={styles.toggleSummary}>{turnLine}</p> : null}
          {turnLine && filePages > 1 ? (
            <div className={styles.turnAll}>
              <button type="button" className="button-secondary" onClick={() => turnEveryPage(-1)}>
                Turn every page left
              </button>
              <button type="button" className="button-secondary" onClick={() => turnEveryPage(1)}>
                Turn every page right
              </button>
            </div>
          ) : null}

          {pages && items.length > 0 && !askingPassword && !unreadable ? (
            <a
              href={`#${toolId}-main`}
              className={styles.skip}
              onClick={(event) => {
                event.preventDefault();
                mainRef.current?.focus({ preventScroll: true });
                mainRef.current?.scrollIntoView({ block: 'center' });
              }}
            >
              Skip to the main button
            </a>
          ) : null}

          <KeptAsWas held={state.step === 'working'}>{grid}</KeptAsWas>

          {moreToShow ? (
            <div className={styles.more}>
              <button type="button" className="button-secondary" onClick={showMore}>
                {showMoreLabel(state.shown, filePages, pageBatch)}
              </button>
            </div>
          ) : null}

          {showOptions
            ? drawnOptions.map((option, index) =>
                option.kind === 'drawing' ? (
                  // Never first (the registry test), so never the focus target. With no rule (which the registry
                  // test forbids) it takes no lines, and holds the main button back.
                  <DrawingPad
                    key={option.key}
                    option={option}
                    id={fieldId(option.key)}
                    drawing={drawnLines(option, state.choices)}
                    rule={drawingRule(toolId, option.key) ?? { maxLines: 0, maxPoints: 0 }}
                    onDraw={(drawing, full) => draw(option.key, drawing, full)}
                    onClear={() => clearDrawing(option)}
                  />
                ) : option.kind === 'choice' ? (
                  <ChoiceGroup
                    key={option.key}
                    option={option}
                    value={chosenValue(option, state.choices)}
                    name={fieldId(option.key)}
                    onChoose={(value) => run.setOption(option.key, value)}
                    chosenRef={index === 0 ? optionRef : undefined}
                  />
                ) : option.kind === 'picture' ? (
                  // Its types come from its line in optionPictures; with none (which the registry test forbids) the
                  // chooser offers nothing named and every pick is turned away, so the main button waits.
                  <PictureField
                    key={option.key}
                    option={option}
                    id={fieldId(option.key)}
                    types={pictureRule(toolId, option.key)?.types ?? []}
                    picked={picturePicked(chosenPicture(option, state.pictures))}
                    chosen={pictureLine(chosenPicture(option, state.pictures))}
                    error={(() => {
                      const entry = chosenPicture(option, state.pictures);
                      return entry ? pictureSentence(option, entry) : null;
                    })()}
                    onPick={(file) => void run.pickPicture(option.key, file)}
                    focusRef={index === 0 ? optionRef : undefined}
                  />
                ) : option.kind === 'certificate' ? (
                  // The picture field's own parts, for a file of another kind; the worker says what it is. Always the
                  // first option (the registry test), so it is where focus goes once the PDF is read.
                  <div key={option.key}>
                    <PictureField
                      option={option}
                      id={fieldId(option.key)}
                      types={certificateTypes}
                      picked={state.certificate !== null}
                      chosen={certificateLine(state.certificate)}
                      error={state.certificate ? certificateProblem(option, state.certificate) : null}
                      onPick={(file) => void run.pickCertificate(option.key, file)}
                      focusRef={optionRef}
                    />
                    {state.certificate && (state.certificate.status === 'needs-password' || state.certificate.status === 'wrong-password') ? (
                      <PasswordField
                        fileName={state.certificate.name}
                        error={state.certificate.status === 'wrong-password' ? wrongCertificatePassword : undefined}
                        onSubmit={(password) => void run.submitCertificatePassword(password)}
                        onLeaveOut={() => {
                          run.removeCertificate();
                          optionRef.current?.focus();
                        }}
                        inputRef={certificateField}
                        openLabel="Open the certificate"
                        leaveLabel="Leave this certificate out"
                      />
                    ) : null}
                  </div>
                ) : option.kind === 'placement' ? (
                  // Its code is its own chunk, started at the first pick; until it arrives the area waits, with no
                  // control to press. With no rule (which the registry test forbids) it holds the main button back.
                  Placer ? (
                    <Placer
                      key={option.key}
                      option={option}
                      id={fieldId(option.key)}
                      rule={placementRule(toolId, option.key) ?? { maxItems: 0, minSide: 1, initial: { width: 1, height: 1 }, keepShape: false }}
                      pages={state.files[0]?.pages ?? 0}
                      places={placedItems(option, state.choices)}
                      contents={option.kinds ? placedContents(option, state.choices) : undefined}
                      preview={run.preview}
                      onChange={(places, contents) => run.setPlacement(option.key, places, contents && option.contentsKey ? { key: option.contentsKey, items: contents } : undefined)}
                      onChoose={option.kinds ? forgetItemWords : undefined}
                      itemFields={option.kinds ? (index, focus) => itemWordsSlot(option, index, focus) : undefined}
                      keepsShape={option.picturesKey ? placedContents(option, state.choices).map((each) => { const entry = itemPictureOf(option, each, state.itemPictures); return entry?.shaped && entry.shown ? entry.shown.width / entry.shown.height : undefined; }) : undefined}
                      onAskPreview={run.askPreview}
                      onHold={placementHolds.get(option.key) ?? noHold}
                      onAnnounce={setAnnouncement}
                      errorId={placementErrorId(fieldId(option.key))}
                      focusRef={index === 0 ? placerFocusRef : undefined}
                    />
                  ) : (
                    <p key={option.key}>Getting ready</p>
                  )
                ) : option.kind === 'new-password' ? (
                  // Its rule comes from its line in optionPasswords; with none (which the registry test forbids) it always
                  // holds the main button back, so nothing unchecked is sent.
                  <NewPasswordField
                    key={option.key}
                    option={option}
                    id={fieldId(option.key)}
                    {...typedPasswords(option, run.newPasswords)}
                    firstError={fieldHold?.key === option.key && fieldHold.field === 'first' ? fieldHold.sentence : undefined}
                    againError={fieldHold?.key === option.key && fieldHold.field === 'again' ? fieldHold.sentence : undefined}
                    onType={(field, value) => typeNewPassword(option.key, field, value)}
                    onEnter={(field) => enterInPassword(option.key, field)}
                    onFirstBlur={() => leaveFirstPassword(option.key)}
                    focusRef={index === 0 ? optionRef : undefined}
                  />
                ) : (
                  <TextField
                    key={option.key}
                    option={option}
                    id={fieldId(option.key)}
                    raw={typedText(option, state.choices)}
                    error={fieldHold?.key === option.key ? fieldHold.sentence : undefined}
                    onType={(value) => typeText(option.key, value)}
                    onEnter={enterInField}
                    focusRef={index === 0 ? optionRef : undefined}
                  />
                ),
              )
            : null}

          {pictureNotices.map(({ key, notice }) => (
            <div key={key} id={pictureNoticeId(key)}>
              <Notice heading={notice.heading}>
                <p>{notice.advice}</p>
              </Notice>
            </div>
          ))}

          {itemsNotice ? (
            <div id={itemsNoticeId}>
              <Notice heading={itemsNotice.heading}>
                <p>{itemsNotice.advice}</p>
              </Notice>
            </div>
          ) : null}

          {askingPassword && problem ? (
            <PasswordField
              key={problem.id}
              fileName={problem.name}
              error={problem.status === 'wrong-password' ? 'That password did not open the file. Check it and try again.' : undefined}
              onSubmit={(password) => void run.submitPassword(problem.id, password)}
              onLeaveOut={() => {
                removeFile(problem.id);
                summaryRef.current?.focus();
              }}
              inputRef={passwordRef}
              leaveLabel={others > 0 ? 'Leave this file out' : 'Choose another file'}
            />
          ) : null}

          {problem && unreadableWords ? (
            <Notice heading={unreadableWords.heading} headingRef={damagedRef}>
              {unreadableWords.advice ? <p>{unreadableWords.advice}</p> : null}
              <div>
                <button
                  ref={leaveRef}
                  type="button"
                  className="button-secondary"
                  onClick={() => {
                    removeFile(problem.id);
                    summaryRef.current?.focus();
                  }}
                >
                  {others > 0 ? 'Leave this file out' : 'Choose another file'}
                </button>
              </div>
              {unreadableWords.repair && repairHref ? (
                // After the button, so a stray press never costs Merge PDF its other files; a plain link in the same
                // tab, with nothing of the file in its address.
                <div className={styles.repair}>
                  <p>{unreadableWords.repair}</p>
                  <p>
                    <a className={styles.repairLink} href={repairHref}>
                      {repairLinkLabel}
                    </a>
                  </p>
                </div>
              ) : null}
            </Notice>
          ) : null}

          {(pages || !words.multiple) && !viewer && isManyPages(state) ? (
            <Notice heading={`This file has more than ${number(manyPages)} pages`}>
              <p>The job may take a long time. You can still go ahead.</p>
            </Notice>
          ) : null}
          {/* A tool that lists several files and asks for it names each such file (WebP and TIFF to PDF alone). */}
          {!pages && words.multiple && words.namesLongFile
            ? manyPagesFiles(state).map((file) => (
                <Notice key={`many-${file.id}`} heading={manyPagesHeading(file.name)}>
                  <p>The job may take a long time. You can still go ahead.</p>
                </Notice>
              ))
            : null}

          {huge.map((file) => (
            <div key={file.id} id={hugeId(file)}>
              <Notice heading={pixelsHeading(file.name, file.pixels)}>
                <p>{pixelsAdvice}</p>
              </Notice>
            </div>
          ))}

          {isLarge(state) && !askingPassword ? (
            <Notice heading={pages || !words.multiple ? 'This file is more than 100 MB' : 'These files add up to more than 100 MB'}>
              <p>{viewer ? 'Its pages may be slow to show, and a phone may run out of memory.' : 'The job may be slow, and a phone may run out of memory. You can still go ahead.'}</p>
            </Notice>
          ) : null}

          {form && formWords && formHasFields ? (
            <KeptAsWas held={state.step === 'working'}>
              <PacedFormFields
                base={formBase}
                form={form}
                shown={state.fieldsShown}
                answers={state.answers}
                lengths={state.answerLengths}
                words={formWords}
                headingRef={formHeadingRef}
                onAnswer={answerField}
                onEnter={enterInFormField}
                onShowMore={showMoreFields}
                drawnRowsRef={drawnRows}
                pendingFocusRef={pendingFormFocus}
                pendingWordsRef={pendingShownWords}
                announce={setAnnouncement}
              />
            </KeptAsWas>
          ) : null}
          {form && formWords && !formHasFields && soleFile ? (
            <Notice heading={`${soleFile.name} ${formWords.noFields.heading}`} headingRef={noFieldsRef} headingId={noFieldsId}>
              <p>{formWords.noFields.advice}</p>
            </Notice>
          ) : null}

          {viewer && Viewer && soleFile?.status === 'ready' ? (
            <Viewer key={soleFile.id} id={`${toolId}-viewer`} fileName={soleFile.name} pages={soleFile.pages ?? 1} view={run.preview} onAsk={run.askPreview} onAnnounce={setAnnouncement} focusRef={placerFocusRef} />
          ) : null}

          {!askingPassword && !unreadable ? (
            <div className={`actions ${styles.apart}`}>
              {pages ? null : (
                <FilePicker label={words.addLabel} accepts={accepts} multiple={words.multiple} onFiles={add} look="secondary" inputRef={addRef} />
              )}
              {words.cameraLabel ? <FilePicker label={words.cameraLabel} accepts={accepts} multiple={false} onFiles={add} look="secondary" camera /> : null}
              {/* A viewer has no job, so no main button. */}
              {viewer ? null : (
                <button
                  ref={mainRef}
                  id={`${toolId}-main`}
                  type="button"
                  className="button"
                  aria-disabled={ready ? undefined : true}
                  aria-describedby={describedBy || undefined}
                  onClick={pressMain}
                >
                  {words.actionLabel}
                </button>
              )}
              {tiedSentence ? (
                <p id={whyNotId} className={styles.tooFew}>
                  {tiedSentence}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
