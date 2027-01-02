import { defineConfig } from 'vitest/config';

export default defineConfig({
  // As in astro.config.mjs: PDF.js's Type 1 fonts and decoders are bundled as data.
  assetsInclude: ['**/*.pfb', '**/*.wasm', '**/*.gz'],
  test: {
    projects: [
      {
        extends: true,
        // The harness build's flag, true here so unit tests see the harness tool's placement line (add-page-placement,
        // decisions 2 and 9, option (a)). That the published build folds it away is proven by the build guard and
        // check:harness, never by Vitest. The full test build's flag (hold-phase-2-tools), false here: unit tests pass
        // toolsInBuild either value themselves. Set on this project only, so the Astro project's config, which reads
        // the real environment, never sees them.
        define: { __PDFKARO_HARNESS__: 'true', __PDFKARO_ALL_TOOLS__: 'false', __PDFKARO_HOST__: '"github"' },
        test: {
          name: 'unit',
          environment: 'node',
          include: ['tests/unit/**/*.test.{ts,tsx}'],
          // Rendered through Astro's own pipeline, in the project below.
          // The timed tests run in their own project, one file at a time (below).
          exclude: ['tests/unit/privacy-page.test.ts', 'tests/unit/png-timed-*.test.ts', 'tests/unit/opening-timed-*.test.ts', 'tests/unit/redact-timed-*.test.ts', 'tests/unit/pdf-info-timed.test.ts'],
          // PDF.js's worker guarded as the site ships it (scripts/pdfjs-guard.mjs): written once per run, loaded only when PDF.js asks for it (tests/unit/setup-pdfjs.ts).
          globalSetup: ['tests/unit/global-pdfjs.ts'],
          setupFiles: ['tests/unit/setup-pdfjs.ts'],
        },
      },
      // bound-png-embedding's timed tests (design decision 10) and bound-object-streams' (design decision 9): each holds a job to a ceiling in seconds, so they run one
      // file at a time after the rest of the suite (`npm test`), or in CI on machines of their own, never beside
      // other heavy files, whose load is not the engine's time. The ceilings are unchanged.
      {
        extends: true,
        define: { __PDFKARO_HARNESS__: 'true', __PDFKARO_ALL_TOOLS__: 'false', __PDFKARO_HOST__: '"github"' },
        test: {
          name: 'timed',
          environment: 'node',
          include: ['tests/unit/png-timed-*.test.ts', 'tests/unit/opening-timed-*.test.ts', 'tests/unit/redact-timed-*.test.ts', 'tests/unit/pdf-info-timed.test.ts'],
          fileParallelism: false,
          globalSetup: ['tests/unit/global-pdfjs.ts'],
          setupFiles: ['tests/unit/setup-pdfjs.ts'],
        },
      },
      // The Privacy page's body rendered with Astro's container API, once for each build (hold-phase-2-tools, design decision 7).
      './vitest.astro.config.ts',
    ],
  },
});
