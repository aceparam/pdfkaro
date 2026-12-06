import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react';
import type { PlacementOption } from '../../tools/registry';
import type { HeldContent } from '../../widget/held-content';
import type { Place, PlacementRule } from '../../widget/option-values';
import {
  added,
  boxName,
  countLine,
  dragged,
  edgeSentence,
  entersValue,
  fieldLabels,
  handleSide,
  handleTarget,
  isTap,
  itemRule,
  keepShapeSentence,
  layerOf,
  legendFor,
  mmOf,
  mostSentence,
  nameFits,
  pageName,
  pageTakesBoxes,
  pageRefused,
  pageStatus,
  pageWords,
  previewBox,
  previewWords,
  removedSentence,
  removeLabel,
  resized,
  screenScale,
  shortName,
  stackOrder,
  stepped,
  tappedAt,
  tooSmallSentence,
  typedValue,
  type Field,
  type Layer,
  type PointerMark,
} from '../../widget/placement';
import stylesheet from './PagePlacer.css?url';

/**
 * The placer's stylesheet, as its own file, linked by the workspace when the placer's code arrives (add-page-placement,
 * design decision 8). Not a CSS Module: Astro links every CSS Module an island can reach, lazy ones included, on every
 * tool and hub page before a pick, which would add about 0.9 KB to each. Its class names carry a `pp-` prefix of their own.
 */
export const placerStylesheet = stylesheet;

/** The placer's class names, written out, in PagePlacer.css. */
const styles = {
  placement: 'pp-placement',
  label: 'pp-label',
  note: 'pp-note',
  error: 'pp-error',
  pages: 'pp-pages',
  pageField: 'pp-pageField',
  control: 'pp-control',
  pageInput: 'pp-pageInput',
  stage: 'pp-stage',
  paper: 'pp-paper',
  picture: 'pp-picture',
  waiting: 'pp-waiting',
  box: 'pp-box',
  chosen: 'pp-chosen',
  handle: 'pp-handle',
  fields: 'pp-fields',
  field: 'pp-field',
  number: 'pp-number',
  name: 'pp-name',
  measure: 'pp-measure',
  kind: 'pp-kind',
  count: 'pp-count',
  kindNote: 'pp-kindNote',
  keep: 'pp-keep',
} as const;

/** What the page shows of the chosen page's preview: still drawn, drawn, not drawn (with its size), or its size unread. */
export type PreviewView = {
  page: number;
  status: 'waiting' | 'drawn' | 'cannot-show' | 'cannot-read';
  /** The picture's `blob:` address, once drawn. */
  url?: string;
  /** The page's size as shown, in points, once known. */
  points?: { width: number; height: number };
};

type Props = {
  option: PlacementOption;
  /** The placement's id, unique on the page. Its parts take ids built from it. */
  id: string;
  /** The tool's rule for this placement (option-values.ts). */
  rule: PlacementRule;
  /** How many pages the file has. */
  pages: number;
  /** The items placed, from the widget's state. */
  places: readonly Place[];
  /** The preview of the shown page, from useToolRun. */
  preview: PreviewView | null;
  /**
   * What each item holds, item i for place i (add-placement-contents), for a placement with kinds; left out, none. The
   * placer keeps it in step with the places on add and remove, and never reads or changes an item's words.
   */
  contents?: readonly HeldContent[];
  /** Told once per finished move, size change, add or remove: the places and, with kinds, the contents in step with them. */
  onChange(places: readonly Place[], contents?: readonly HeldContent[]): void;
  /** Told whenever the chosen item changes (a press, focus, add, remove, a page change): its index, or null for none shown. */
  onChoose?(index: number | null): void;
  /**
   * The slot for the chosen item's own fields, drawn by the workspace (the placer imports nothing from its chunk), shown
   * in the chosen item's group after its legend and note, before the place fields, when its kind holds words. `focus` is
   * true once, on the render after an item of such a kind is added, so the field takes focus.
   */
  itemFields?(index: number, focus: boolean): ReactNode;
  /** Asks for the page's preview at a pixel box: on a new page, and when the preview's width changes by more than a quarter. */
  onAskPreview(page: number, box: { width: number; height: number }): void;
  /** A typed value that does not fit, with its sentence, holds the main button; null lets it go. */
  onHold(sentence: string | null): void;
  /** Says a sentence once in the status region. */
  onAnnounce(text: string): void;
  /** The id the sentence of a typed field that holds a value that does not fit takes, which the main button points at too. */
  errorId: string;
  /** Put on the first control (the kind drop-down with kinds, else the add button), so focus can move to it once the file is read. */
  focusRef?: RefObject<HTMLElement | null>;
  /**
   * Beside the places (add-placement-pictures): for each item whose box keeps its picture's shape, the picture's width
   * over its height, so its handle and typed sizes keep it and its group says so; undefined for any other. Left out, none does.
   */
  keepsShape?: readonly (number | undefined)[];
};

/** One shared empty list of contents. */
const noContents: readonly HeldContent[] = Object.freeze([]);
/** The short name's inset inside its box, on each side, in CSS pixels (PagePlacer.css's `.pp-name` left and top). */
const nameInset = 2;


/** The frame's gutter around the page, in CSS pixels: wider than a box's focus ring's full reach of 7 px. */
const gutter = 8;
/** A page's shape until its size is known. */
const a4 = { width: 595.276, height: 841.89 };
const fields: readonly Field[] = ['left', 'top', 'width', 'height'];

/** A drag in progress: in a ref, never in state, so a move costs no render. */
type Drag = { pointer: number; index: number; mode: 'move' | 'resize'; start: Place; x: number; y: number; now: Place; moved: boolean; frame: number; dx: number; dy: number };

/**
 * One page of the tool's one PDF, shown large, with the items placed on it as boxes, and four ways to place one, each
 * enough alone: drag a box (or its corner handle) with a mouse, a pen or one finger; tap the page to move the chosen box
 * there; move a focused box with the arrow keys; type where it goes in millimetres. Every place is said in words. The
 * page row chooses the page on a file of any length; nothing lists every page. Rules are plain functions in
 * src/widget/placement.ts; this holds wiring only. It never reads the picture back and writes nothing to storage.
 */
export function PagePlacer({ option, id, rule, pages, places, contents = noContents, preview, onChange, onChoose, itemFields, onAskPreview, onHold, onAnnounce, errorId, focusRef, keepsShape }: Props) {
  const keepId = `${id}-keep-shape`;
  /** The rule for item `index`: keeping its shape while its box keeps its picture's. */
  const ruleOf = (index: number) => itemRule(rule, keepsShape?.[index]);
  const labelId = `${id}-label`;
  const hintId = `${id}-hint`;
  const pageId = `${id}-page`;
  const ofId = `${id}-of`;
  const pageErrorId = `${id}-page-error`;
  const mostId = `${id}-most`;
  const fieldErrorId = errorId;
  const kindId = `${id}-kind`;
  const kindNoteId = `${id}-kind-note`;
  // Kinds (add-placement-contents): the drop-down's value is view state, never sent; the first kind at first.
  const kinds = option.kinds;
  const [kindValue, setKindValue] = useState(() => kinds?.[0]?.value ?? '');
  const addKind = kinds?.find((kind) => kind.value === kindValue) ?? kinds?.[0];
  // The contents passed back with every change, in step with the places; none for a placement with no kinds.
  const sentContents = kinds ? contents : undefined;
  // The item whose words field takes focus on the next render, once (the render after it is added).
  const [wordsFocus, setWordsFocus] = useState<number | null>(null);
  // Each short name's drawn size, measured once per name and mount by one hidden span, with the box's inset.
  const measureRef = useRef<HTMLSpanElement | null>(null);
  const [nameSizes, setNameSizes] = useState<ReadonlyMap<string, { width: number; height: number }>>(() => new Map());

  const [page, setPage] = useState(1);
  const [pageText, setPageText] = useState('1');
  const [pageError, setPageError] = useState<string | null>(null);
  // The chosen item, by its index in `places`: the first added on the shown page at first, or none.
  const firstOn = useCallback((on: number, list: readonly Place[]) => {
    const index = list.findIndex((place) => place.page === on);
    return index < 0 ? null : index;
  }, []);
  const [chosen, setChosen] = useState<number | null>(() => firstOn(1, places));
  // Choosing an item lets go of a words field's one focus, so choosing it again later never moves focus into the field.
  const choose = (index: number | null) => {
    setChosen(index);
    setWordsFocus(null);
  };
  // What the fields hold as typed, for the place they were typed against; a new place shows its own values.
  const [typed, setTyped] = useState<{ place: Place; texts: Record<Field, string> } | null>(null);
  const [fieldError, setFieldError] = useState<{ field: Field; sentence: string } | null>(null);
  const [frameWidth, setFrameWidth] = useState(0);
  const [maxHeight, setMaxHeight] = useState(560);
  const [density, setDensity] = useState(1);
  // A box's name while it holds focus: unchanged by keyboard moves, so screen readers read the place once (the status region).
  const [frozen, setFrozen] = useState<{ index: number; name: string } | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const boxRefs = useRef(new Map<number, HTMLButtonElement>());
  const handleRef = useRef<HTMLSpanElement | null>(null);
  const ownAddRef = useRef<HTMLButtonElement | null>(null);
  // With kinds the drop-down comes first and takes the first focus; the add button keeps its own ref.
  const addRef = (kinds ? ownAddRef : (focusRef ?? ownAddRef)) as RefObject<HTMLButtonElement | null>;
  const dragRef = useRef<Drag | null>(null);
  const tapRef = useRef<{ pointer: number; mark: PointerMark; touch: boolean } | null>(null);
  const lastScroll = useRef<number | undefined>(undefined);
  const keyMove = useRef<{ index: number; place: Place; timer: number; edge: string | null } | null>(null);
  const pendingFocus = useRef<number | 'add' | null>(null);
  const asked = useRef<{ page: number; width: number; density: number } | null>(null);

  const points = preview && preview.page === page ? preview.points : undefined;
  const status = preview && preview.page === page ? preview.status : 'waiting';
  const layer: Layer | null = points ? layerOf(points) : null;
  const shape = points ?? a4;
  const css = previewBox(Math.max(1, frameWidth - 2 * gutter), maxHeight, density, shape).css;
  const scale = layer ? screenScale(css.width, layer.width) : 0;
  const words = previewWords(option, page, pages);
  const onPage = useMemo(() => places.map((place, index) => ({ place, index })).filter((entry) => entry.place.page === page), [places, page]);
  const z = useMemo(() => stackOrder(onPage.map((entry) => entry.place), onPage.findIndex((entry) => entry.index === chosen)), [onPage, chosen]);
  const chosenPlace = chosen !== null && places[chosen]?.page === page ? places[chosen] : undefined;
  const texts: Record<Field, string> =
    typed && chosenPlace && typed.place === chosenPlace
      ? typed.texts
      : chosenPlace
        ? { left: mmOf(chosenPlace.left), top: mmOf(chosenPlace.top), width: mmOf(chosenPlace.width), height: mmOf(chosenPlace.height) }
        : { left: '', top: '', width: '', height: '' };
  const setText = (field: Field, value: string) => {
    if (chosenPlace) setTyped({ place: chosenPlace, texts: { ...texts, [field]: value } });
  };
  const atMost = places.length >= rule.maxItems;
  // A page smaller than the smallest box takes none: the add button is marked unavailable, with a sentence (stage 2, C6).
  const tooSmall = layer !== null && status !== 'cannot-read' && !pageTakesBoxes(layer, rule);
  const canAdd = !atMost && layer !== null && status !== 'cannot-read' && !tooSmall;
  const tooSmallId = `${id}-too-small`;
  // The chosen item's kind, shown on this page, with kinds.
  const shownChosen = chosenPlace && chosen !== null && status !== 'cannot-read' ? chosen : null;
  const chosenKind = kinds && shownChosen !== null ? kinds.find((kind) => kind.value === contents[shownChosen]?.kind) : undefined;

  // The workspace is told the chosen item, so a sentence about its words can point at its field.
  useEffect(() => {
    onChoose?.(shownChosen);
  }, [shownChosen, onChoose]);
  useEffect(() => () => onChoose?.(null), [onChoose]);
  // The short names on this page, each measured once per mount by the hidden span: its width, its height and the inset.
  const shownNames = kinds ? onPage.map(({ index }) => shortName(option, index, contents)) : [];
  const namesKey = shownNames.join('\n');
  useLayoutEffect(() => {
    const measurer = measureRef.current;
    if (!measurer || namesKey === '') return;
    const missing = [...new Set(namesKey.split('\n'))].filter((name) => !nameSizes.has(name));
    if (missing.length === 0) return;
    const next = new Map(nameSizes);
    for (const name of missing) {
      measurer.textContent = name;
      next.set(name, { width: measurer.offsetWidth + 2 * nameInset, height: measurer.offsetHeight + 2 * nameInset });
    }
    measurer.textContent = '';
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a label's drawn size can only be read from the page, after layout
    setNameSizes(next);
  }, [namesKey, nameSizes]);

  // The frame's width, the window's height (75% of it bounds the preview) and the screen's pixel density, followed live.
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => {
      setFrameWidth(stage.clientWidth);
      setMaxHeight(Math.max(120, Math.round(window.innerHeight * 0.75)));
      setDensity(window.devicePixelRatio || 1);
    };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(stage);
    window.addEventListener('resize', measure);
    const resolution = window.matchMedia?.(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    resolution?.addEventListener('change', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      resolution?.removeEventListener('change', measure);
    };
  }, []);

  // A scroll just before a touch makes that touch stop the scroll, never a tap.
  useEffect(() => {
    const scrolled = (event: Event) => {
      lastScroll.current = event.timeStamp;
    };
    window.addEventListener('scroll', scrolled, { passive: true, capture: true });
    return () => window.removeEventListener('scroll', scrolled, { capture: true });
  }, []);

  // The preview is asked for on a new page, and again when its width changes by more than a quarter or the density changes.
  useEffect(() => {
    if (frameWidth <= 0) return;
    const width = Math.max(1, frameWidth - 2 * gutter);
    const last = asked.current;
    if (last && last.page === page && last.density === density && Math.abs(width - last.width) <= last.width / 4) return;
    asked.current = { page, width, density };
    // The bounding box the page is fitted into: exactly the size it is shown at, whatever its shape.
    onAskPreview(page, previewBox(width, maxHeight, density, { width, height: maxHeight }).box);
  }, [page, frameWidth, maxHeight, density, onAskPreview]);

  // A held typed value is let go when the placer goes, and a keyboard move still waiting to be told is dropped with it.
  useEffect(
    () => () => {
      onHold(null);
      if (keyMove.current) window.clearTimeout(keyMove.current.timer);
      keyMove.current = null;
    },
    [onHold],
  );

  // Focus moved after a render: to a new box, the next box after a remove, or the add button.
  useEffect(() => {
    const target = pendingFocus.current;
    if (target === null) return;
    pendingFocus.current = null;
    if (target === 'add') addRef.current?.focus();
    else boxRefs.current.get(target)?.focus();
  });

  const clearFieldError = () => {
    if (fieldError) {
      setFieldError(null);
      onHold(null);
    }
  };

  /** Paints one box (and, for the box being moved, its handle) at a place, through the CSSOM, with no render. */
  function paint(index: number, place: Place, withHandle: boolean) {
    const element = boxRefs.current.get(index);
    if (!element || !scale) return;
    element.style.transform = `translate(${place.left * scale}px, ${place.top * scale}px)`;
    element.style.width = `${place.width * scale}px`;
    element.style.height = `${place.height * scale}px`;
    if (withHandle && handleRef.current) {
      const target = handleTarget({ x: (place.left + place.width) * scale + gutter, y: (place.top + place.height) * scale + gutter }, { width: css.width + 2 * gutter, height: css.height + 2 * gutter });
      handleRef.current.style.transform = `translate(${target.left - gutter}px, ${target.top - gutter}px)`;
    }
  }

  const withPlace = (index: number, place: Place) => places.map((each, at) => (at === index ? place : each));

  const choosePage = (next: number) => {
    if (next === page) return;
    setPage(next);
    setPageText(String(next));
    setPageError(null);
    clearFieldError();
    choose(firstOn(next, places));
    onAnnounce(pageStatus(next, pages));
  };

  const takePageText = () => {
    const typed = pageText.trim();
    const value = /^\d{1,9}$/.test(typed) ? Number(typed) : Number.NaN;
    if (!(value >= 1 && value <= pages)) {
      setPageError(pageRefused(pages));
      return;
    }
    setPageError(null);
    choosePage(value);
  };

  const say = (index: number, place: Place, edge: string | null = null) => {
    const name = boxName(option, index, place, contents);
    onAnnounce(edge ? `${name}. ${edge}` : name);
  };

  // ---- Pointer: drag a box or its handle.
  const startDrag = (event: ReactPointerEvent<HTMLElement>, index: number, mode: Drag['mode']) => {
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0) || !layer) return;
    // A second pointer while dragging puts the box back (handled on the stage); this one starts nothing.
    if (dragRef.current) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const start = places[index]!;
    dragRef.current = { pointer: event.pointerId, index, mode, start, x: event.clientX, y: event.clientY, now: start, moved: false, frame: 0, dx: 0, dy: 0 };
    tapRef.current = null;
    if (chosen !== index) {
      clearFieldError();
      choose(index);
    }
  };

  const moveDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointer !== event.pointerId || !layer) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    drag.dx = dx;
    drag.dy = dy;
    drag.now = drag.mode === 'move' ? dragged(drag.start, dx, dy, scale, layer) : resized(drag.start, dx, dy, scale, layer, ruleOf(drag.index));
    drag.moved = drag.moved || Math.hypot(dx, dy) >= 1;
    // One paint per animation frame, however many pointer events arrive.
    if (drag.frame === 0) {
      drag.frame = requestAnimationFrame(() => {
        drag.frame = 0;
        if (dragRef.current === drag) paint(drag.index, drag.now, true);
      });
    }
  };

  const endDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    dragRef.current = null;
    if (drag.frame) cancelAnimationFrame(drag.frame);
    if (!drag.moved) return;
    // The item's place changed while it was dragged (its picture was read and its box took the picture's shape,
    // add-placement-pictures): the drag is applied to the new place, under the item's rule now, so the reshape is kept.
    const current = places[drag.index];
    if (current && layer && current !== drag.start) {
      drag.now = drag.mode === 'move' ? dragged(current, drag.dx, drag.dy, scale, layer) : resized(current, drag.dx, drag.dy, scale, layer, ruleOf(drag.index));
    }
    paint(drag.index, drag.now, true);
    // A place set outside the fields lets go of any refused typed value: the fields show the new place (stage 2, C2).
    clearFieldError();
    onChange(withPlace(drag.index, drag.now), sentContents);
    say(drag.index, drag.now);
    // A pointer move updates a focused box's name at once.
    if (frozen?.index === drag.index) setFrozen({ index: drag.index, name: boxName(option, drag.index, drag.now, contents) });
  };

  /** A drag cut short (pointer cancelled, capture lost, a second finger): the box goes back to where it began. */
  const cancelDrag = () => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    if (drag.frame) cancelAnimationFrame(drag.frame);
    paint(drag.index, drag.start, true);
  };

  // ---- Pointer: a tap on the page moves the chosen box there.
  const stageDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current) {
      // A second pointer during a drag: the box goes back, and the browser's own zoom has the two fingers.
      cancelDrag();
      return;
    }
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
    tapRef.current = { pointer: event.pointerId, mark: { x: event.clientX, y: event.clientY, time: event.timeStamp }, touch: event.pointerType === 'touch' };
  };

  const stageUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const tap = tapRef.current;
    tapRef.current = null;
    if (!tap || tap.pointer !== event.pointerId || !layer || chosen === null || !chosenPlace) return;
    // Only a touch can be the one that stops a scroll; a mouse click or a pen tap is never taken for it.
    if (!isTap(tap.mark, { x: event.clientX, y: event.clientY, time: event.timeStamp }, tap.touch ? lastScroll.current : undefined)) return;
    const paper = event.currentTarget.querySelector(`.${styles.paper}`)?.getBoundingClientRect();
    if (!paper) return;
    const place = tappedAt(chosenPlace, event.clientX - paper.left, event.clientY - paper.top, scale, layer);
    clearFieldError();
    onChange(withPlace(chosen, place), sentContents);
    say(chosen, place);
  };

  // ---- Keyboard: arrow keys on a focused box.
  const commitKeys = useCallback(() => {
    const move = keyMove.current;
    if (!move) return;
    keyMove.current = null;
    window.clearTimeout(move.timer);
    // As a drag or a tap: a refused typed value is let go once the box has moved.
    setFieldError(null);
    onHold(null);
    onChange(
      places.map((each, at) => (at === move.index ? move.place : each)),
      sentContents,
    );
    onAnnounce(move.edge ? `${boxName(option, move.index, move.place, contents)}. ${move.edge}` : boxName(option, move.index, move.place, contents));
  }, [onChange, onAnnounce, onHold, option, places, contents, sentContents]);

  const keyOnBox = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!layer) return;
    const from = keyMove.current?.index === index ? keyMove.current.place : places[index]!;
    const step = stepped(from, event.key, event.shiftKey, layer);
    if (!step) return;
    event.preventDefault();
    if (keyMove.current && keyMove.current.index !== index) commitKeys();
    const timer = keyMove.current ? keyMove.current.timer : 0;
    window.clearTimeout(timer);
    keyMove.current = { index, place: step.place, edge: step.edge ? edgeSentence(step.edge) : null, timer: window.setTimeout(commitKeys, 500) };
    paint(index, step.place, index === chosen);
  };

  // ---- Typing.
  const takeField = (field: Field) => {
    if (chosen === null || !chosenPlace || !layer) return;
    const result = typedValue(field, texts[field], chosenPlace, layer, ruleOf(chosen));
    if ('refused' in result) {
      setFieldError({ field, sentence: result.refused });
      onHold(result.refused);
      return;
    }
    clearFieldError();
    if (result.place.left === chosenPlace.left && result.place.top === chosenPlace.top && result.place.width === chosenPlace.width && result.place.height === chosenPlace.height) {
      setTyped(null);
      return;
    }
    onChange(withPlace(chosen, result.place), sentContents);
    say(chosen, result.place);
  };

  // ---- Add and remove.
  const add = () => {
    if (!canAdd || !layer) return;
    let last: Place | undefined;
    for (let at = places.length - 1; at >= 0; at -= 1) {
      if (places[at]!.page === page) {
        last = places[at];
        break;
      }
    }
    const place = added(page, layer, rule, last, addKind?.value);
    if (!place) return;
    clearFieldError();
    const index = places.length;
    choose(index);
    if (addKind?.text || addKind?.picture) {
      // An item that holds words or a picture: focus goes to its field, drawn by the workspace in the slot.
      setWordsFocus(index);
    } else {
      pendingFocus.current = index;
    }
    onChange([...places, place], addKind ? [...contents, addKind.text ? { kind: addKind.value, text: '' } : { kind: addKind.value }] : undefined);
  };

  const remove = () => {
    if (chosen === null || !chosenPlace) return;
    const index = chosen;
    const left = places.filter((_, at) => at !== index);
    // Focus goes to the next box on the page, else the one before, else the add button.
    const after = onPage.find((entry) => entry.index > index);
    const before = [...onPage].reverse().find((entry) => entry.index < index);
    const next = after ? after.index - 1 : before ? before.index : null;
    clearFieldError();
    choose(next);
    pendingFocus.current = next ?? 'add';
    // Its content goes with it, so item i still holds place i's.
    onChange(left, sentContents ? sentContents.filter((_, at) => at !== index) : undefined);
    onAnnounce(removedSentence(option, index, contents));
  };

  const nameOf = (index: number, place: Place) => (frozen?.index === index ? frozen.name : boxName(option, index, place, contents));
  /** The short name inside a box ("Label 2"), only when the box as drawn is larger than it (add-placement-contents). */
  const shortNameIn = (index: number, place: Place) => {
    const name = shortName(option, index, contents);
    const size = nameSizes.get(name);
    if (!size || !nameFits({ width: place.width * scale, height: place.height * scale }, size)) return null;
    return (
      <span className={styles.name} aria-hidden="true">
        {name}
      </span>
    );
  };

  const removeButton = () =>
    chosenPlace && chosen !== null && status !== 'cannot-read' ? (
      <button type="button" className="button-secondary" onClick={remove}>
        {removeLabel(option, chosen, contents)}
      </button>
    ) : null;

  /** The add button, with the remove button beside it when there are no kinds (as before), and the sentence tied to it. */
  const addRow = (withRemove: boolean) => (
    <>
      <div className="actions">
        <button
          ref={addRef}
          type="button"
          className="button-secondary"
          aria-disabled={!canAdd}
          aria-describedby={atMost ? mostId : tooSmall ? tooSmallId : undefined}
          onClick={add}
        >
          {option.addLabel}
        </button>
        {withRemove ? removeButton() : null}
      </div>
      {atMost ? (
        <p id={mostId} className={styles.note}>
          {mostSentence(option, rule.maxItems)}
        </p>
      ) : tooSmall ? (
        <p id={tooSmallId} className={styles.note}>
          {tooSmallSentence(option, pages, addKind)}
        </p>
      ) : null}
    </>
  );

  /**
   * The chosen item's group: its legend, with kinds its kind's note and the slot for its words, the four place fields
   * and, with kinds, its remove button last.
   */
  const fieldsGroup = (withRemove: boolean) =>
    chosenPlace && chosen !== null && layer && status !== 'cannot-read' ? (
      <fieldset className={styles.fields}>
        <legend>{legendFor(option, chosen, page, contents)}</legend>
        {chosenKind?.note ? (
          <p id={kindNoteId} className={`${styles.note} ${styles.kindNote}`}>
            {chosenKind.note}
          </p>
        ) : null}
        {(chosenKind?.text || chosenKind?.picture) && itemFields ? itemFields(chosen, wordsFocus === chosen) : null}
        {keepsShape?.[chosen] ? (
          <p id={keepId} className={`${styles.note} ${styles.keep}`}>
            {keepShapeSentence}
          </p>
        ) : null}
        {fields.map((field) => (
          <span key={field} className={styles.field}>
            <label htmlFor={`${id}-${field}`}>{fieldLabels[field]}</label>
            {/* What is wrong, between the label and its field, as a typed text's sentence sits, where a phone keyboard does not hide it. */}
            {fieldError?.field === field ? (
              <p id={fieldErrorId} className={styles.error}>
                {fieldError.sentence}
              </p>
            ) : null}
            <input
              id={`${id}-${field}`}
              className={`${styles.control} ${styles.number}`}
              type="text"
              inputMode="decimal"
              enterKeyHint="done"
              autoComplete="off"
              spellCheck={false}
              value={texts[field]}
              aria-invalid={fieldError?.field === field ? true : undefined}
              aria-describedby={[keepsShape?.[chosen] && (field === 'width' || field === 'height') ? keepId : '', fieldError?.field === field ? fieldErrorId : ''].filter(Boolean).join(' ') || undefined}
              onChange={(event) => setText(field, event.currentTarget.value)}
              onBlur={() => takeField(field)}
              onKeyDown={(event) => {
                // Enter only takes the value; it never starts the job.
                if (entersValue(event)) {
                  event.preventDefault();
                  takeField(field);
                }
              }}
            />
          </span>
        ))}
        {withRemove ? <div className="actions">{removeButton()}</div> : null}
      </fieldset>
    ) : null;

  const handleAt = chosenPlace && scale ? handleTarget({ x: (chosenPlace.left + chosenPlace.width) * scale + gutter, y: (chosenPlace.top + chosenPlace.height) * scale + gutter }, { width: css.width + 2 * gutter, height: css.height + 2 * gutter }) : null;

  return (
    <div className={styles.placement} role="group" aria-labelledby={labelId}>
      <p id={labelId} className={styles.label}>
        {option.label}
      </p>
      <p id={hintId} className={styles.note}>
        {option.hint}
      </p>
      <div className={styles.pages}>
        <button type="button" className="button-secondary" aria-disabled={page <= 1} onClick={() => page > 1 && choosePage(page - 1)}>
          {pageWords.previous}
        </button>
        <span className={styles.pageField}>
          <label htmlFor={pageId}>{pageWords.label}</label>
          <input
            id={pageId}
            className={`${styles.control} ${styles.pageInput}`}
            type="text"
            inputMode="numeric"
            enterKeyHint="go"
            autoComplete="off"
            spellCheck={false}
            value={pageText}
            aria-invalid={pageError ? true : undefined}
            aria-describedby={pageError ? `${ofId} ${pageErrorId}` : ofId}
            onChange={(event) => setPageText(event.currentTarget.value)}
            onBlur={takePageText}
            onKeyDown={(event) => {
              if (entersValue(event)) {
                event.preventDefault();
                takePageText();
              }
            }}
          />
          <span id={ofId}>{pageWords.of(pages)}</span>
        </span>
        <button type="button" className="button-secondary" aria-disabled={page >= pages} onClick={() => page < pages && choosePage(page + 1)}>
          {pageWords.next}
        </button>
      </div>
      {pageError ? (
        <p id={pageErrorId} className={styles.error}>
          {pageError}
        </p>
      ) : null}
      <div
        ref={stageRef}
        className={styles.stage}
        onPointerDown={stageDown}
        onPointerUp={stageUp}
        onPointerCancel={() => {
          tapRef.current = null;
        }}
      >
        <div className={styles.paper} style={{ width: `${css.width}px`, height: `${css.height}px` }}>
          {status === 'drawn' && preview?.url ? (
            <img className={styles.picture} src={preview.url} alt={pageName(page, pages)} draggable={false} />
          ) : (
            <p className={styles.waiting}>{status === 'cannot-show' ? words.cannotShow : status === 'cannot-read' ? words.cannotRead : words.waiting}</p>
          )}
          {layer && status !== 'cannot-read'
            ? onPage.map(({ place, index }, at) => (
                <button
                  key={index}
                  ref={(element) => {
                    if (element) boxRefs.current.set(index, element);
                    else boxRefs.current.delete(index);
                  }}
                  type="button"
                  className={index === chosen ? `${styles.box} ${styles.chosen}` : styles.box}
                  aria-label={nameOf(index, place)}
                  aria-describedby={index === shownChosen && chosenKind?.note ? `${hintId} ${kindNoteId}` : hintId}
                  style={{ transform: `translate(${place.left * scale}px, ${place.top * scale}px)`, width: `${place.width * scale}px`, height: `${place.height * scale}px`, zIndex: z[at] }}
                  onFocus={() => {
                    setFrozen({ index, name: boxName(option, index, place, contents) });
                    if (chosen !== index) {
                      clearFieldError();
                      choose(index);
                    }
                  }}
                  onBlur={() => {
                    commitKeys();
                    setFrozen(null);
                  }}
                  onKeyDown={(event) => keyOnBox(event, index)}
                  onPointerDown={(event) => startDrag(event, index, 'move')}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={cancelDrag}
                  onLostPointerCapture={(event) => {
                    if (dragRef.current?.pointer === event.pointerId) cancelDrag();
                  }}
                  onContextMenu={(event) => event.preventDefault()}
                >
                  {kinds ? shortNameIn(index, place) : null}
                </button>
              ))
            : null}
          {handleAt && chosen !== null ? (
            <span
              ref={handleRef}
              className={styles.handle}
              aria-hidden="true"
              style={{ transform: `translate(${handleAt.left - gutter}px, ${handleAt.top - gutter}px)`, width: `${handleSide}px`, height: `${handleSide}px`, zIndex: onPage.length + 2 }}
              onPointerDown={(event) => startDrag(event, chosen, 'resize')}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={cancelDrag}
              onLostPointerCapture={(event) => {
                if (dragRef.current?.pointer === event.pointerId) cancelDrag();
              }}
              onContextMenu={(event) => event.preventDefault()}
            />
          ) : null}
        </div>
      </div>
      <p className={kinds ? `${styles.note} ${styles.count}` : styles.note}>{countLine(option, onPage.length, places.length)}</p>
      {kinds ? (
        <>
          {/* With kinds, the add row comes before the chosen item's group, so a second item is added without scrolling past the first one's fields. */}
          <span className={styles.field}>
            <label htmlFor={kindId}>{option.kindLabel}</label>
            <select
              id={kindId}
              ref={focusRef as RefObject<HTMLSelectElement | null> | undefined}
              className={`${styles.control} ${styles.kind}`}
              value={addKind?.value ?? ''}
              onChange={(event) => setKindValue(event.currentTarget.value)}
            >
              {kinds.map((kind) => (
                <option key={kind.value} value={kind.value}>
                  {kind.option}
                </option>
              ))}
            </select>
          </span>
          {addRow(false)}
          {fieldsGroup(true)}
        </>
      ) : (
        <>
          {fieldsGroup(false)}
          {addRow(true)}
        </>
      )}
      {/* Measures each short name once, unseen. */}
      {kinds ? <span ref={measureRef} className={`${styles.name} ${styles.measure}`} aria-hidden="true" /> : null}
    </div>
  );
}

export default PagePlacer;
