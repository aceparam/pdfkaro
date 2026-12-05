// The guarded PDF.js worker's address, given by scripts/pdfjs-guard-plugin.mjs (add-thumbnail-cap).
declare module '*?pdfkaro-guarded' {
  const url: string;
  export default url;
}

// Set only by the harness build (PDFKARO_HARNESS=1, astro.config.mjs), always as a constant: false in the published
// build, so every branch on it is folded away; true in the harness build and in Vitest (add-page-placement).
interface ImportMetaEnv {
  readonly PDFKARO_HARNESS: boolean;
}
