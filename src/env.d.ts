// The guarded PDF.js worker's address, given by scripts/pdfjs-guard-plugin.mjs (add-thumbnail-cap).
declare module '*?pdfkaro-guarded' {
  const url: string;
  export default url;
}
