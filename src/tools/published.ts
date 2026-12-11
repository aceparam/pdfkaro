// The one place a page file takes the tools its build publishes (hold-phase-2-tools, design decision 2). The published
// build leaves out every tool marked `held: true`; the full test build (PDFKARO_ALL_TOOLS=1, npm run build:all)
// publishes every declared tool. Lint refuses the registry's `tools` value in page, layout and component files.

import { tools } from './registry';
import { toolsInBuild } from './queries';

/** Every declared tool, held ones included, for words that depend on what is held (hub launch words). */
export const declaredTools = tools;

/** The tools this build publishes. */
export const publishedTools = toolsInBuild(tools, import.meta.env.PDFKARO_ALL_TOOLS);
