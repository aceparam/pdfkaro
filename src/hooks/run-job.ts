// The step of a job from sending it to the worker to reading its outcome, as a
// plain function, so a Node test with a made-up client can check what it does
// with a new password; and `JobTurn`, which job is the page's. The plain code in
// src/hooks/: useToolRun's `start` calls them, then does the dispatches and makes
// the download's address.

import type { Progress } from '../engines/types';
import { finishedAs, type FailureKind } from '../widget/state';
import { ToolError, type RunResult } from '../workers/client';
import type { CertificateChoice, ItemPictures, ZipNaming } from '../workers/messages';

/** What a job ended with: one output (a file or a zip of `parts` files), no new file, a failure, or Cancel. */
export type JobOutcome =
  | { kind: 'file'; output: Uint8Array; parts?: number; kept?: true }
  | { kind: 'no-new-file'; kept?: true }
  | { kind: 'failed'; failure: FailureKind; page?: number; file?: number; limit?: number }
  | { kind: 'cancelled' };

export type Job = {
  /** The page's client, or a made-up one in a test. */
  client: {
    run(files: Blob[], passwords: (string | undefined)[], options: Record<string, unknown>, onProgress: (progress: Progress) => void, zip?: ZipNaming, pictures?: Record<string, Blob>, itemPictures?: ItemPictures, certificate?: CertificateChoice): Promise<RunResult>;
  };
  inputs: Blob[];
  /** Each input's own password, in order. */
  passwords: (string | undefined)[];
  /** Everything the engine is sent besides the files, a new password's first field among them. */
  options: Record<string, unknown>;
  zip?: ZipNaming;
  pictures?: Record<string, Blob>;
  /** The placed items' pictures (add-placement-pictures), sent by reference beside the files. */
  itemPictures?: ItemPictures;
  /** The certificate file chosen for the tool, with its password (add-certificate-signing). */
  certificate?: CertificateChoice;
  /** Whether the tool has words for a job that gives no new file (`noSmaller`). */
  hasNoSmallerWords: boolean;
  onProgress(progress: Progress): void;
  /** Forgets every new password the page holds. Called here, as soon as the job has finished with a file or with no new file. */
  forgetNewPasswords(): void;
  /**
   * Forgets every input file's own password the page holds, and a certificate file with its password, at the same moment: no result screen can use them
   * (none goes back to the files), and "Start again" would forget them anyway.
   */
  forgetInputPasswords(): void;
};

/**
 * Runs one job and gives its outcome. A job that finished with a file, or with no new file for a tool with words
 * for that, forgets the new passwords and the input files' own passwords before it returns: a password is held no
 * longer than the job needs. A failure, a run that throws and Cancel keep them, so the visitor need not type them
 * again ("Go back to your file").
 */
export async function runJob(job: Job): Promise<JobOutcome> {
  try {
    const { outputs, parts, kept } = await job.client.run(job.inputs, job.passwords, job.options, job.onProgress, job.zip, job.pictures, job.itemPictures, job.certificate);
    const output = outputs[0];
    // No file is "no smaller", for a tool with words for it; for any other tool, the engine's failure.
    const shown = finishedAs(output !== undefined, job.hasNoSmallerWords);
    // The job has finished with a file or with no new file: a password is held no longer than the job needs.
    if (shown !== 'engine-failure') {
      job.forgetNewPasswords();
      job.forgetInputPasswords();
    }
    if (shown === 'no-new-file') return { kind: 'no-new-file', ...(kept ? { kept } : {}) };
    if (shown === 'engine-failure' || !output) return { kind: 'failed', failure: 'engine' };
    return { kind: 'file', output, parts, ...(kept ? { kept } : {}) };
  } catch (error) {
    if (error instanceof ToolError && error.kind === 'cancelled') return { kind: 'cancelled' };
    if (error instanceof ToolError && error.kind !== 'cancelled') {
      if (error.page !== undefined) return { kind: 'failed', failure: error.kind, page: error.page };
      if (error.file !== undefined) return { kind: 'failed', failure: error.kind, file: error.file };
      if (error.limit !== undefined) return { kind: 'failed', failure: error.kind, limit: error.limit };
      return { kind: 'failed', failure: error.kind };
    }
    return { kind: 'failed', failure: 'engine' };
  }
}

/**
 * The tokens of placed items' pictures the page still holds a copy of though no item names them any more (add-placement-
 * pictures, design decision 2): their item was removed, a new picture was chosen for it, or the file was replaced,
 * removed or read again. useToolRun forgets each, and ends a read still running for one. A plain function, tested in Node.
 */
export function forgetItemFiles(held: Iterable<string>, itemPictures: Readonly<Record<string, unknown>>): string[] {
  return [...held].filter((token) => /^item-\d+$/.test(token) && !Object.hasOwn(itemPictures, token));
}

/**
 * Which job is the page's, held outside React state so it changes at once (stage 2, code C3): `begin` at the main
 * button, `end` on Start again and unmount, `cancel` on Cancel. Once a job has made its file (`produced`), Cancel does
 * nothing: the file exists and its passwords are already forgotten, so the result is shown (design decision 17).
 */
export class JobTurn {
  private turn = 0;
  private made = false;

  /** A new job: the one before it is no longer current. */
  begin(): number {
    this.turn += 1;
    this.made = false;
    return this.turn;
  }

  /** Job `turn` has made its file; a late word from an older job changes nothing. */
  produced(turn: number): void {
    if (turn === this.turn) this.made = true;
  }

  /** Cancel: ends the current job unless it has made its file. Gives whether it ended it. */
  cancel(): boolean {
    if (this.made) return false;
    this.turn += 1;
    return true;
  }

  /** Start again or unmount: no job is current. */
  end(): void {
    this.turn += 1;
    this.made = false;
  }

  isCurrent(turn: number): boolean {
    return turn === this.turn;
  }
}
