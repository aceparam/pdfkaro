// The harness build guard (add-page-placement, design decision 9). The harness tools (src/harness/) exist only in a
// separate test build (PDFKARO_HARNESS=1, npm run build:harness); the published build must never emit a module of
// theirs. This plugin is registered on both the page bundles (`vite.plugins`) and the tool worker's bundle
// (`vite.worker.plugins`), since the harness engine is reached only through the worker, which `vite.plugins` does not
// see. It looks at what is emitted (`generateBundle`), not what is loaded: the bundler may load a module behind a dead
// branch before tree-shaking it away.
//
// - guard (the published build): fails the build if any emitted chunk's rendered modules, or its facade, lie under
//   src/harness/.
// - report (the harness build): records which harness modules were emitted, by bundle, so the harness integration can
//   fail the harness build unless src/harness/engine.ts is in a worker chunk and src/harness/page.astro in a page
//   chunk: a positive control, so a bundler change that stops filling `chunk.modules` cannot let the guard pass silently.

/** Whether a module id lies under src/harness/. */
export function isHarnessModule(id) {
  return typeof id === 'string' && id.replaceAll('\\', '/').includes('/src/harness/');
}

/** The harness modules a bundle emitted: rendered modules with code, and facades. */
export function harnessModulesIn(bundle) {
  const found = new Set();
  for (const output of Object.values(bundle)) {
    if (output.type !== 'chunk') continue;
    if (isHarnessModule(output.facadeModuleId)) found.add(output.facadeModuleId.replaceAll('\\', '/'));
    for (const [id, info] of Object.entries(output.modules ?? {})) {
      if (isHarnessModule(id) && (info?.renderedLength ?? 0) > 0) found.add(id.replaceAll('\\', '/'));
    }
  }
  return [...found];
}

/** What the report mode saw, by bundle kind, for the harness integration's check. */
export const harnessReport = { page: new Set(), worker: new Set(), chunks: { page: 0, worker: 0 } };

/**
 * The plugin, for one bundle kind (`'page'` or `'worker'`): in `guard` mode it fails the build on any harness module;
 * in `report` mode it records them.
 */
export function harnessGuard({ mode, bundle: kind }) {
  return {
    name: `pdfkaro-harness-guard-${kind}`,
    apply: 'build',
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter((output) => output.type === 'chunk');
      harnessReport.chunks[kind] += chunks.filter((chunk) => Object.keys(chunk.modules ?? {}).length > 0).length;
      const found = harnessModulesIn(bundle);
      if (mode === 'guard') {
        if (found.length > 0) this.error(`harness-guard: the published build emitted harness modules: ${found.join(', ')}`);
        return;
      }
      for (const id of found) harnessReport[kind].add(id);
    },
  };
}

/** The harness build's positive control: what must have been seen, or why the build fails. */
export function reportProblems(report = harnessReport) {
  const problems = [];
  if (report.chunks.page === 0 || report.chunks.worker === 0) problems.push('no chunk listed its modules, so the guard could not see them');
  if (![...report.worker].some((id) => id.endsWith('/src/harness/engine.ts'))) problems.push('src/harness/engine.ts was not seen in a worker chunk');
  if (![...report.page].some((id) => id.endsWith('/src/harness/page.astro') || id.includes('/src/harness/page.astro?'))) problems.push("the harness page's code was not seen in a page chunk");
  return problems;
}
