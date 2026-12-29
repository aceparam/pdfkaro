import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { keyAction, nextSize, pageLabel, pageRefusal, pictureBox, sizeLabel, sizes, typedPage, viewerWords } from '../../widget/viewer';
import stylesheet from './PageViewer.css?url';

/** Its own file, linked with the viewer's code after a pick, as the page placer's is: a CSS Module would be linked on every tool page. */
export const viewerStylesheet = stylesheet;

/** The shown page as useToolRun gives it: still being drawn, drawn, or not drawn; its words once read. */
export type ViewedPage = {
  page: number;
  status: 'waiting' | 'drawn' | 'cannot-show' | 'cannot-read';
  url?: string;
  points?: { width: number; height: number };
  words?: { text: string; cut: boolean; unsure: boolean };
};

type Props = {
  id: string;
  fileName: string;
  pages: number;
  view: ViewedPage | null;
  onAsk(page: number, box: { width: number; height: number }): void;
  onAnnounce(text: string): void;
  /** Put on the page itself, so focus can move to it once the file is read. */
  focusRef?: RefObject<HTMLElement | null>;
};

/**
 * Shows one PDF a page at a time (View PDF, add-picture-tools design decision 5): Previous, Next, a page number, bigger
 * and smaller, and the page's words as text below its picture. One picture is held at a time. Rules are in
 * src/widget/viewer.ts; this holds wiring only.
 */
export function PageViewer({ id, fileName, pages, view, onAsk, onAnnounce, focusRef }: Props) {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(1);
  const [typed, setTyped] = useState('1');
  const [refused, setRefused] = useState(false);
  const [frame, setFrame] = useState({ width: 0, density: 1 });
  const stageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => setFrame((now) => (now.width === stage.clientWidth && now.density === window.devicePixelRatio ? now : { width: stage.clientWidth, density: window.devicePixelRatio }));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  // Asked for on a new page or size, and when the viewer's width changes by more than a tenth, as a scroll bar never does.
  const asked = useRef({ page: 0, width: 0 });
  useEffect(() => {
    if (frame.width <= 0) return;
    const box = pictureBox(frame.width * size, frame.density);
    if (asked.current.page === page && Math.abs(asked.current.width - box.width) <= asked.current.width / 10) return;
    asked.current = { page, width: box.width };
    onAsk(page, box);
  }, [page, size, frame, onAsk]);

  const show = (next: number) => {
    setRefused(false);
    setTyped(String(next));
    if (next === page) return;
    setPage(next);
    stageRef.current?.scrollTo(0, 0);
    onAnnounce(pageLabel(next, pages));
  };
  const turn = (by: 1 | -1) => {
    if (page + by >= 1 && page + by <= pages) show(page + by);
  };
  const scale = (by: 1 | -1) => {
    const next = nextSize(size, by);
    if (next === size) return;
    setSize(next);
    onAnnounce(sizeLabel(next));
  };
  const take = () => {
    const next = typedPage(typed, pages);
    if (next !== null) show(next);
    else if (!refused) {
      setRefused(true);
      onAnnounce(pageRefusal(pages));
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    const wide = event.target === stage && stage !== null && stage.scrollWidth > stage.clientWidth;
    const action = keyAction(event, event.target instanceof HTMLInputElement, wide);
    if (action === null) return;
    event.preventDefault();
    if (action === 'previous' || action === 'next') turn(action === 'next' ? 1 : -1);
    else scale(action === 'bigger' ? 1 : -1);
  };

  const now = view?.page === page ? view : null;
  const points = now?.points ?? { width: 595, height: 842 };
  const words = now?.words;
  const text = words?.text ?? '';
  const settled = now !== null && now.status !== 'waiting';

  return (
    // The keys work from any of the viewer's own controls; each has its button too.
    <div className="pv" onKeyDown={onKeyDown}>
      <div className="pv-bar">
        <button type="button" className="button-secondary" aria-disabled={page <= 1 || undefined} onClick={() => turn(-1)}>
          {viewerWords.previous}
        </button>
        <button type="button" className="button-secondary" aria-disabled={page >= pages || undefined} onClick={() => turn(1)}>
          {viewerWords.next}
        </button>
        <span className="pv-page">
          <label htmlFor={`${id}-page`}>{viewerWords.pageField}</label>
          <input
            id={`${id}-page`}
            className="pv-input"
            type="text"
            inputMode="numeric"
            enterKeyHint="go"
            autoComplete="off"
            value={typed}
            aria-invalid={refused || undefined}
            aria-describedby={`${id}-of${refused ? ` ${id}-refused` : ''}`}
            onChange={(event) => setTyped(event.currentTarget.value)}
            onBlur={take}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) take();
            }}
          />
          <span id={`${id}-of`}>of {pages}</span>
        </span>
      </div>
      {refused ? (
        <p id={`${id}-refused`} className="pv-refused">
          {pageRefusal(pages)}
        </p>
      ) : null}
      <div className="pv-bar">
        <button type="button" className="button-secondary" aria-disabled={size === sizes[0] || undefined} onClick={() => scale(-1)}>
          {viewerWords.smaller}
        </button>
        <span className="pv-size">{sizeLabel(size)}</span>
        <button type="button" className="button-secondary" aria-disabled={size === sizes[sizes.length - 1] || undefined} onClick={() => scale(1)}>
          {viewerWords.bigger}
        </button>
      </div>
      <p id={`${id}-keys`} className="pv-note">
        {viewerWords.keys}
      </p>
      {/* It scrolls, so it takes the keyboard. */}
      <div
        ref={(node) => {
          stageRef.current = node;
          if (focusRef) focusRef.current = node;
        }}
        className="pv-stage"
        role="group"
        tabIndex={0}
        aria-label={`${pageLabel(page, pages)}, ${fileName}`}
        aria-describedby={`${id}-keys`}
      >
        <div className="pv-paper" style={{ width: `${size * 100}%`, aspectRatio: `${points.width} / ${points.height}` }}>
          {now?.url ? <img className="pv-picture" src={now.url} alt={`Picture of page ${page}. ${viewerWords.words} are below it.`} /> : <p className="pv-waiting">{settled ? viewerWords.cannot : viewerWords.waiting}</p>}
        </div>
      </div>
      <details className="pv-words">
        <summary>{viewerWords.words}</summary>
        {!settled ? <p>{viewerWords.waiting}</p> : null}
        {settled && !words ? <p>{viewerWords.wordsFailed}</p> : null}
        {words && text === '' ? <p>{words.unsure ? viewerWords.unsure : viewerWords.noWords}</p> : null}
        {text !== '' ? (
          <p className="pv-text" dir="auto">
            {text}
          </p>
        ) : null}
        {words?.cut ? <p>{viewerWords.cut}</p> : null}
        {words?.unsure && text !== '' ? <p>{viewerWords.unsure}</p> : null}
        {text.includes('\uFFFD') ? <p>{viewerWords.marked}</p> : null}
      </details>
    </div>
  );
}
