// The guarded PDF.js worker's address, given by scripts/pdfjs-guard-plugin.mjs (add-thumbnail-cap).
declare module '*?pdfkaro-guarded' {
  const url: string;
  export default url;
}

// Set only by the harness build (PDFKARO_HARNESS=1, astro.config.mjs), always as a constant: false in the published
// build, so every branch on it is folded away; true in the harness build and in Vitest (add-page-placement).
interface ImportMetaEnv {
  readonly PDFKARO_HARNESS: boolean;
  // Set only by the full test build (PDFKARO_ALL_TOOLS=1, npm run build:all, hold-phase-2-tools), always as a constant:
  // true there, so held tools are published; false in the published build and in Vitest. Read only by
  // src/tools/published.ts at build time.
  readonly PDFKARO_ALL_TOOLS: boolean;
}
