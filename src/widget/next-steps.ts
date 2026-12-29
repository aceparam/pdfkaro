// The result's next steps (add-next-steps): which of a page's next steps a finished job's file can go to, and the words
// shown above them. A plain rule with no DOM, so it is tested in Node and read by the e2e helper.
//
// Until files can be handed over between tools (add-tool-handover), each step is a plain link: the visitor downloads
// the file and chooses it on the next page (owner, 7 Dec 2026, "Plain links now").

import type { NextStepItem } from '../tools/queries';
import { outputType, type OutputExtension } from './format';

/** The most next steps a result lists. */
export const maxNextSteps = 3;

/** A next step as the result draws it: the tool page's registry name and its plain address. */
export type NextStepLink = { name: string; href: string };

/** Draft words for the owner's review with the page text (issue #7): the heading above the next steps. */
export const nextStepsHeading = 'Do something else with this file';

/** Draft words for the owner's review with the page text (issue #7): the sentence between the heading and the links. */
export const nextStepsSentence = 'Download the file first. Then open one of these tools and choose the file there.';

/**
 * The next steps a result shows for a file of `extension`: those of `steps` (the page's list, built at build time by
 * `nextStepItems`) whose accepted types include the file's type, in order, at most three. None for a zip (owner, 12 Nov
 * 2026, "A zip result shows no next steps for now"); a text or Markdown file gets none because no tool that gives one names a step (registry.ts).
 */
export function nextStepsFor(steps: readonly NextStepItem[], extension: OutputExtension | 'zip'): NextStepLink[] {
  if (extension === 'zip') return [];
  const type = outputType(extension);
  return steps
    .filter((step) => step.accepts.includes(type))
    .slice(0, maxNextSteps)
    .map(({ name, href }) => ({ name, href }));
}
