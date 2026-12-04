import { defineConfig } from 'vitest/config';

export default defineConfig({
  // As in astro.config.mjs: PDF.js's Type 1 fonts and decoders are bundled as data.
  assetsInclude: ['**/*.pfb', '**/*.wasm'],
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    // PDF.js's worker guarded as the site ships it (scripts/pdfjs-guard.mjs): written once per run, loaded only when PDF.js asks for it (tests/unit/setup-pdfjs.ts).
    globalSetup: ['tests/unit/global-pdfjs.ts'],
    setupFiles: ['tests/unit/setup-pdfjs.ts'],
  },
});
