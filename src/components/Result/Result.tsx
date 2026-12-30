import { useId, type Ref } from 'react';
import { nextStepsHeading, nextStepsSentence, type NextStepLink } from '../../widget/next-steps';
import type { ReportView } from '../../widget/report';
import { Report } from '../Report/Report';
import styles from './Result.module.css';

type Props = {
  heading: string;
  /**
   * The new file: its name, "11.6 MB, 120 pages" or "4.2 MB, was 11.8 MB, 64 pages", and its address.
   * Left out when the job gave none, because the file could not be improved.
   */
  file?: { name: string; detail: string; href: string };
  /**
   * With no file: the one thing to try, said with the heading. With a file still over the page's target: the one
   * thing to try, after the sentence.
   */
  advice?: string;
  /** With a file still over the page's target: the sentence naming its size and the target, said with the heading. */
  sentence?: string;
  /** For a tool whose result the page shows (PDF file info, Compare two PDFs): the new text file's words, after Download. */
  report?: ReportView;
  /** With a report on more than one file: their names, in the order the report counts them. */
  reportFiles?: string[];
  /** Shown with a file only: a new file's notes are about that file. */
  notes: string[];
  /**
   * With no file: one more sentence after the advice (a compress tool's kept note, bound-stream-unpacking). Left out,
   * none.
   */
  afterAdvice?: string;
  /**
   * Tool pages that take the new file (add-next-steps), as plain links: shown after the notes under a small heading and
   * a sentence saying to download the file first. Left out or empty, nothing is shown; never with no file.
   */
  nextSteps?: NextStepLink[];
  /** A way back to the listed file with what was given kept (Fill a form's answers): "Go back to your file". Left out, none. */
  onBack?(): void;
  onStartAgain(): void;
  headingRef?: Ref<HTMLHeadingElement>;
};

/**
 * The finished file, or the words for a job that gave none. Nothing downloads
 * until the visitor presses Download, and with no file there is no Download.
 */
export function Result({ heading, file, advice, sentence, report, reportFiles, notes, afterAdvice, nextSteps = [], onBack, onStartAgain, headingRef }: Props) {
  const adviceId = useId();
  const sentenceId = useId();
  const afterId = useId();
  // With no file, the advice, then the sentence after it, are tied to the heading, so focus on the heading says them
  // all; over the target, the sentence.
  const noFile = [advice ? adviceId : undefined, afterAdvice ? afterId : undefined].filter((id) => id !== undefined).join(' ');
  const describedBy = file ? (sentence ? sentenceId : undefined) : noFile || undefined;
  return (
    <section className={styles.result}>
      <h2 ref={headingRef} tabIndex={-1} className={styles.heading} aria-describedby={describedBy}>
        {heading}
      </h2>
      {file ? (
        <>
          {sentence ? (
            <p id={sentenceId} className={styles.sentence}>
              {sentence}
            </p>
          ) : null}
          {sentence && advice ? <p className={styles.note}>{advice}</p> : null}
          <div>
            <div className={styles.name}>{file.name}</div>
            <div className="muted">{file.detail}</div>
          </div>
          <a className={`button ${styles.download}`} href={file.href} download={file.name}>
            Download
          </a>
          {notes.map((note) => (
            <p key={note} className={styles.note}>
              {note}
            </p>
          ))}
          {/* After the notes: a report can be thousands of pixels long, and its limits must be read first. */}
          {report ? <Report report={report} files={reportFiles} /> : null}
          {nextSteps.length > 0 ? (
            // Plain links in the same tab, holding nothing of the file, until files can be handed over between tools.
            // The list's role is kept because Safari drops it from a list with no markers.
            <div className={styles.next}>
              <h3 className={styles.nextHeading}>{nextStepsHeading}</h3>
              <p className={styles.note}>{nextStepsSentence}</p>
              <ul className={styles.nextList} role="list">
                {nextSteps.map((step) => (
                  <li key={step.href}>
                    <a className="tap" href={step.href}>
                      {step.name}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      ) : (
        <>
          {advice ? (
            <p id={adviceId} className={styles.note}>
              {advice}
            </p>
          ) : null}
          {afterAdvice ? (
            <p id={afterId} className={styles.note}>
              {afterAdvice}
            </p>
          ) : null}
        </>
      )}
      {onBack ? (
        <div>
          <button type="button" className="button-secondary" onClick={onBack}>
            Go back to your file
          </button>
        </div>
      ) : null}
      <div>
        <button type="button" className="button-secondary" onClick={onStartAgain}>
          Start again
        </button>
      </div>
    </section>
  );
}
