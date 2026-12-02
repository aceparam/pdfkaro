import { memo, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type MutableRefObject } from 'react';
import { flushSync } from 'react-dom';
import { firstRowCost, firstRows, rowCostOf, rowsForFrame, type PreparedForm } from '../../widget/form-fields';
import { FormFieldList, focusTargetId } from './FormFieldList';

/**
 * A form's rows, drawn over several frames and paced by time: each frame draws as many rows as about 8 ms of the page's
 * own work allows (render, commit and layout, measured on the frame before), at least one, so no batch blocks the page
 * for one long task however heavy its rows (Fill a form's task 6.3). A new form starts again from one row. The pacing
 * lives here, not in the workspace, so each frame renders only this and the list. Focus moves to the first added field
 * once it is drawn; the status line speaks once the whole batch is drawn.
 */
export type PacedProps = Omit<ComponentProps<typeof FormFieldList>, 'drawn'> & {
  drawnRowsRef: MutableRefObject<number>;
  pendingFocusRef: MutableRefObject<number | null>;
  pendingWordsRef: MutableRefObject<string | null>;
  announce(text: string): void;
};

export const PacedFormFields = memo(function PacedFormFields({ drawnRowsRef, pendingFocusRef, pendingWordsRef, announce, ...list }: PacedProps) {
  const { form, shown, answers, base } = list;
  const batchEnd = Math.min(shown, form.fields.length);
  const [rows, setRows] = useState<{ form: PreparedForm | null; drawn: number }>({ form: null, drawn: 0 });
  let rowsNow = rows;
  if (rows.form !== form) {
    rowsNow = { form, drawn: Math.min(firstRows, batchEnd) };
    setRows(rowsNow);
  }
  const drawn = Math.min(rowsNow.drawn, batchEnd);
  // The form being paced, the measured cost per row, the frame being measured (when its rows were asked for, and how
  // many) and the rows the frame before drew. A new form starts again from the first cost and one row.
  const pace = useRef<{ form: PreparedForm | null; cost: number; started: number; added: number; last: number }>({ form: null, cost: firstRowCost, started: 0, added: 0, last: firstRows });
  useEffect(() => {
    if (rows.form !== form || rows.drawn >= batchEnd) return;
    const frame = requestAnimationFrame(() => {
      if (pace.current.form !== form) Object.assign(pace.current, { form, cost: firstRowCost, last: firstRows });
      const count = rowsForFrame(pace.current.cost, pace.current.last);
      pace.current.last = count;
      pace.current.started = performance.now();
      pace.current.added = count;
      // Drawn inside this frame, not in a later task, so the time measured is the rows' work and no wait.
      flushSync(() => setRows((now) => (now.form === form ? { ...now, drawn: Math.min(now.drawn + count, batchEnd) } : now)));
    });
    return () => cancelAnimationFrame(frame);
  }, [form, rows, batchEnd]);
  // Once a frame's rows are committed, layout is done now (read once) so its cost is measured with the render's.
  useLayoutEffect(() => {
    const now = pace.current;
    if (now.added === 0) return;
    void document.body.offsetHeight;
    now.cost = rowCostOf(performance.now() - now.started, now.added, now.cost);
    now.added = 0;
  }, [rows]);
  useEffect(() => {
    drawnRowsRef.current = drawn;
    const n = pendingFocusRef.current;
    if (n !== null && n < drawn) {
      pendingFocusRef.current = null;
      document.getElementById(focusTargetId(base, form, n, answers))?.focus();
    }
    if (pendingWordsRef.current !== null && drawn >= batchEnd) {
      announce(pendingWordsRef.current);
      pendingWordsRef.current = null;
    }
  }, [drawn, batchEnd, form, answers, base, announce, drawnRowsRef, pendingFocusRef, pendingWordsRef]);
  return <FormFieldList {...list} drawn={drawn} />;
});
