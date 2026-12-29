// The guarded PDF.js worker's address, given by scripts/pdfjs-guard-plugin.mjs (add-thumbnail-cap).
declare module '*?pdfkaro-guarded' {
  const url: string;
  export default url;
}

// The build flags, set only by astro.config.mjs's `define` (and Vitest's), always as boolean constants, under names
// outside import.meta.env so no .env file can replace them past the config's own checks (hold-phase-2-tools, stage 2
// security). The harness build's flag (PDFKARO_HARNESS=1, add-page-placement): false in the published build, so every
// branch on it is folded away; true in the harness build and in Vitest. The full test build's flag (PDFKARO_ALL_TOOLS=1,
// npm run build:all, hold-phase-2-tools): true there, so held tools are published; false in the published build and in
// Vitest. Read only by src/tools/published.ts at build time.
declare const __PDFKARO_HARNESS__: boolean;
declare const __PDFKARO_ALL_TOOLS__: boolean;
// Who serves the build (PDFKARO_HOST, add-cloudflare-pages-target): 'github' or 'cloudflare', checked in astro.config.mjs.
// Read only by src/components/PrivacyDraft/hosts.ts at build time.
declare const __PDFKARO_HOST__: string;

// A language's packed data (add-ocr), given by Vite as a data address (assetsInclude in astro.config.mjs).
declare module '*.gz?inline' {
  const address: string;
  export default address;
}

// Tesseract's compiled module ships no types; what this site uses of it is typed in src/engines/ocr.ts (add-ocr).
declare module 'tesseract.js-core/tesseract-core-simd-lstm.js' {
  const make: unknown;
  export default make;
}
