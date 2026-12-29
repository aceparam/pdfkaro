import { useEffect, useRef, type RefObject } from 'react';
import { acceptAttribute } from '../../widget/accept';
import styles from './FilePicker.module.css';

type Props = {
  /** The button's words: "Choose PDF files". */
  label: string;
  /** File types to offer in the chooser, such as "application/pdf"; WebP and TIFF add their extensions (`acceptAttribute`). */
  accepts: string[];
  multiple: boolean;
  onFiles(files: File[]): void;
  /** The main button look, or the plainer look used once files are listed. */
  look?: 'main' | 'secondary';
  /** Lets a parent move focus to the picker. */
  inputRef?: RefObject<HTMLInputElement | null>;
  id?: string;
  /** Ids of the paragraphs read with the button, in order, joined into its `aria-describedby`. Empty ones are left out. */
  describedBy?: readonly (string | null | undefined)[];
  /** Asks a phone for one photo from its back camera; shown only on a screen used by touch. */
  camera?: boolean;
};

/**
 * A real file input inside a label that looks like a button. It works with the
 * keyboard, and files chosen before the page's script has loaded are taken as
 * soon as it has. The input is emptied after each pick, so it never holds files.
 */
export function FilePicker({ label, accepts, multiple, onFiles, look = 'main', inputRef, id, describedBy, camera }: Props) {
  const ownRef = useRef<HTMLInputElement | null>(null);
  const ref = inputRef ?? ownRef;

  const take = (input: HTMLInputElement) => {
    const picked = Array.from(input.files ?? []);
    input.value = '';
    if (picked.length > 0) onFiles(picked);
  };

  // A pick from the input is handed on in a task of its own (add-heic-webp-tiff-to-pdf, design decision 17): the
  // browser's own work for a large pick (about 150 ms for 200 files on a slowed CPU) runs in the task that fires
  // `change`, so nothing of ours is added to it. The files are copied and the input emptied at once; leaving the
  // page or removing the picker before that task runs drops the pick.
  const pending = useRef(new Set<ReturnType<typeof setTimeout>>());
  const takeLater = (input: HTMLInputElement) => {
    const picked = Array.from(input.files ?? []);
    input.value = '';
    if (picked.length === 0) return;
    const timer = setTimeout(() => {
      pending.current.delete(timer);
      onFiles(picked);
    }, 0);
    pending.current.add(timer);
  };
  useEffect(() => {
    const waiting = pending.current;
    const drop = () => {
      for (const timer of waiting) clearTimeout(timer);
      waiting.clear();
    };
    window.addEventListener('pagehide', drop);
    return () => {
      window.removeEventListener('pagehide', drop);
      drop();
    };
  }, []);

  // Files chosen before the script loaded are already in the input.
  useEffect(() => {
    if (ref.current && (ref.current.files?.length ?? 0) > 0) take(ref.current);
    // Run once, when the picker wakes up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const described = (describedBy ?? []).filter((each): each is string => typeof each === 'string' && each !== '').join(' ');

  return (
    <label className={`${look === 'main' ? 'button' : 'button-secondary'} ${styles.picker}${camera ? ` ${styles.camera}` : ''}`}>
      <input
        ref={ref}
        id={id}
        className={styles.input}
        type="file"
        accept={acceptAttribute(accepts)}
        multiple={multiple}
        capture={camera ? 'environment' : undefined}
        aria-describedby={described || undefined}
        onChange={(event) => takeLater(event.currentTarget)}
      />
      {label}
    </label>
  );
}
