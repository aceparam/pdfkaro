import { memo, type ReactNode, type Ref } from 'react';
import type { FormField } from '../../engines/types';
import type { FormFieldsWords } from '../../tools/registry';
import type { Answer } from '../../widget/form-answers';
import { alsoOnWords, answerOf, fieldProblem, limitHint, problemSentence, requiredLabel, showMoreFieldsLabel, type AnswerLengths, type Answers, type PreparedForm } from '../../widget/form-fields';
import { number } from '../../widget/format';
import { pressesButton } from '../../widget/keys';
import { heldValue } from '../held-value';
import styles from './FormFieldList.module.css';

type Props = {
  /** Ids and the radio groups' names are built from it: `${base}-f${n}` for field n. Unique on the page. */
  base: string;
  form: PreparedForm;
  /** How many fields are shown, from the first. */
  shown: number;
  /** How many of them are drawn so far: rows are drawn over several frames (Fill a form's task 6.3). Left out, all shown. */
  drawn?: number;
  answers: Answers;
  /** Long text answers' counts, kept beside the answers so none is counted again here. Left out, each is counted. */
  lengths?: AnswerLengths;
  words: FormFieldsWords;
  /** Put on the list heading, so focus can move to it once the file is read. */
  headingRef?: Ref<HTMLHeadingElement>;
  /** The visitor changed field n: a text as typed, a tick, a choice number, or null for "No choice". */
  onAnswer(field: number, value: Answer): void;
  /** Enter in text field n: focus moves on, never the job. */
  onEnter(field: number): void;
  onShowMore(): void;
};

/** The id of field n's control (a text field, check box or drop-down), its radio group, or a left field's label. */
export const fieldId = (base: string, n: number) => `${base}-f${n}`;
/** The id of radio button k of field n. */
export const radioId = (base: string, n: number, k: number) => `${fieldId(base, n)}-c${k}`;
/** The id of the "Show the next … fields" button. */
export const showMoreId = (base: string) => `${base}-more`;

/** Where focus goes for field n: its control, the chosen (else the first) radio button, or a left field's label. */
export function focusTargetId(base: string, form: PreparedForm, n: number, answers: Answers): string {
  const field = form.fields[n];
  if (field?.kind !== 'radio') return fieldId(base, n);
  const answer = answerOf(form, n, answers);
  return radioId(base, n, typeof answer === 'number' ? answer : 0);
}

type RowProps = {
  base: string;
  n: number;
  field: FormField;
  /** What the field shows: the held answer, else what the file holds. */
  answer: Answer;
  /** The text box's problem sentence, between its label and the field; undefined with none. */
  error: string | undefined;
  words: FormFieldsWords;
  onAnswer(field: number, value: Answer): void;
  onEnter(field: number): void;
};

/** The "Also on …" words for a field, with their id, or nothing. */
function alsoOf(base: string, n: number, field: FormField): { id: string; words: string } | null {
  if (!field.alsoOn || field.alsoOn.length === 0) return null;
  return { id: `${fieldId(base, n)}-also`, words: alsoOnWords(field.alsoOn, field.alsoOnMore === true) };
}

/**
 * One field as an ordinary control, drawn again only when its own props change (`memo`), so typing in one field draws
 * only that row. No name but each radio group's page-local one, no form, `autocomplete="off"` on every control; text
 * fields are uncontrolled, so no answer is ever written into a `value` attribute.
 */
export const FieldRow = memo(function FieldRow({ base, n, field, answer, error, words, onAnswer, onEnter }: RowProps) {
  const id = fieldId(base, n);
  const label = requiredLabel(field.label, field.required);
  const also = alsoOf(base, n, field);
  const alsoLine = also ? (
    <p id={also.id} className={styles.note}>
      {also.words}
    </p>
  ) : null;
  switch (field.kind) {
    case 'text': {
      const hintId = `${id}-hint`;
      const errorId = `${id}-error`;
      const plain = field.characters === 'plain-ascii' ? words.plainAscii : field.characters === 'plain-ascii-no-quotes' ? words.plainAsciiNoQuotes : null;
      const describedBy = [error ? errorId : null, hintId, also?.id].filter(Boolean).join(' ');
      return (
        <div className={`field ${styles.row}`}>
          <label htmlFor={id} className={styles.label}>
            {label}
          </label>
          {error ? (
            <p id={errorId} className={styles.error}>
              {error}
            </p>
          ) : null}
          <input
            ref={heldValue(typeof answer === 'string' ? answer : '')}
            id={id}
            type="text"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="next"
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            onChange={(event) => onAnswer(n, event.currentTarget.value)}
            onKeyDown={(event) => {
              // Not the Enter that confirms a word in an input method or a phone keyboard's suggestion.
              if (pressesButton(event)) {
                event.preventDefault();
                onEnter(n);
              }
            }}
          />
          <p id={hintId} className={styles.note}>
            {plain ? `${limitHint(field.maxLength)} ${plain}` : limitHint(field.maxLength)}
          </p>
          {alsoLine}
        </div>
      );
    }
    case 'check':
      return (
        <div className={styles.row}>
          <div className={styles.check}>
            <input
              id={id}
              type="checkbox"
              autoComplete="off"
              checked={answer === true}
              aria-describedby={also?.id}
              onChange={(event) => onAnswer(n, event.currentTarget.checked)}
            />
            <label htmlFor={id} className={styles.label}>
              {label}
            </label>
          </div>
          {alsoLine}
        </div>
      );
    case 'radio':
      return (
        <fieldset id={id} className={`${styles.row} ${styles.group}`} aria-describedby={also?.id}>
          <legend className={styles.legend}>{label}</legend>
          {field.choices.map((choice, k) => (
            <div key={k} className={styles.choice}>
              <input
                id={radioId(base, n, k)}
                type="radio"
                name={id}
                value={String(k)}
                autoComplete="off"
                checked={answer === k}
                onChange={() => onAnswer(n, k)}
              />
              <label htmlFor={radioId(base, n, k)}>{choice}</label>
            </div>
          ))}
          {alsoLine}
        </fieldset>
      );
    case 'choice':
      return (
        <div className={`${styles.row} ${styles.selectRow}`}>
          <label htmlFor={id} className={styles.label}>
            {label}
          </label>
          <select
            id={id}
            className={styles.select}
            autoComplete="off"
            value={typeof answer === 'number' ? String(answer) : ''}
            aria-describedby={also?.id}
            onChange={(event) => {
              const value = event.currentTarget.value;
              onAnswer(n, value === '' ? null : Number(value));
            }}
          >
            {field.chosen === null ? <option value="">{words.noChoice}</option> : null}
            {field.choices.map((choice, k) => (
              <option key={k} value={String(k)}>
                {choice}
              </option>
            ))}
          </select>
          {alsoLine}
        </div>
      );
    case 'left':
      // No control and no Tab stop: the label takes focus only from a script, after "Show the next …".
      return (
        <div className={styles.row}>
          <p id={id} tabIndex={-1} className={styles.leftLabel}>
            {label}
          </p>
          <p className={styles.note}>{words.reasons[field.why]}</p>
          {alsoLine}
        </div>
      );
  }
});

/**
 * A form's fields as a plain list in the column (add-form-fields, design decision 9): a heading that takes focus, the
 * character note when a standard-font text box is listed, then the shown fields grouped under a heading per page, and
 * "Show the next … fields" while more remain. No hooks but `memo`; its rules are in src/widget/form-fields.ts.
 */
export function FormFieldList({ base, form, shown, drawn, answers, lengths, words, headingRef, onAnswer, onEnter, onShowMore }: Props) {
  const batch = Math.min(shown, form.fields.length);
  const last = Math.min(drawn ?? batch, batch);
  const groups: { page: number; rows: ReactNode[] }[] = [];
  for (let n = 0; n < last; n += 1) {
    const field = form.fields[n]!;
    let group = groups[groups.length - 1];
    if (!group || group.page !== field.page) {
      group = { page: field.page, rows: [] };
      groups.push(group);
    }
    const problem = field.kind === 'text' ? fieldProblem(form, n, answers, lengths) : null;
    const error = problem && field.kind === 'text' ? problemSentence(problem, field, words) : undefined;
    group.rows.push(<FieldRow key={n} base={base} n={n} field={field} answer={answerOf(form, n, answers)} error={error} words={words} onAnswer={onAnswer} onEnter={onEnter} />);
  }
  return (
    <div className={styles.list}>
      <h2 ref={headingRef} tabIndex={-1} className={styles.heading}>
        {words.listHeading}
      </h2>
      {form.hasStandardText ? <p className={styles.note}>{words.charactersNote}</p> : null}
      {groups.map((group) => (
        <div key={group.page} className={styles.page}>
          {words.pageHeadings === false ? null : <h3 className={styles.pageHeading}>{`Page ${number(group.page)}`}</h3>}
          {group.rows}
        </div>
      ))}
      {last === batch && batch < form.fields.length ? (
        <div className={styles.more}>
          <button id={showMoreId(base)} type="button" className="button-secondary" onClick={onShowMore}>
            {showMoreFieldsLabel(batch, form.fields.length)}
          </button>
        </div>
      ) : null}
    </div>
  );
}
