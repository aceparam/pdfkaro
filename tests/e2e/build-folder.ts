// The build folder a helper reads when it is not told (hold-phase-2-tools): the folder of the running test's build,
// dist/ for the published build's projects and dist-all/ for the full test build's, from the project's metadata. Outside
// a test (while files are collected) it is dist/. Kept apart from pages.ts, which unit tests import, so only end-to-end
// code loads Playwright's runner here.

import { test } from '@playwright/test';
import { buildFolder, buildOf, type Build } from './pages';

export function currentBuildFolder(): 'dist' | 'dist-all' {
  try {
    return buildFolder(test.info());
  } catch {
    return 'dist';
  }
}

/** The running test's build: the published build outside a test, or when a project names none. */
export function currentBuild(): Build {
  try {
    return buildOf(test.info());
  } catch {
    return 'published';
  }
}
