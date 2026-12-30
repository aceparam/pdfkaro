// The phrases of the Privacy draft that describe each held tool (hold-phase-2-tools, design decision 7). A build that
// does not publish a tool must hold none of its phrases, and a build that publishes it must hold all of them
// (tests/unit/privacy-page.test.ts, judged on each build's rendered text; tests/e2e/site.spec.ts, on the launch page).
// Keyed by tool id, so a tool released later keeps its row and its phrases simply start to show. Each phrase appears on
// the page only in that tool's own paragraphs, sentences or phrases.

export const privacyPhrases: Record<string, readonly string[]> = {
  'crop-pdf': ['Crop PDF'],
  'resize-pdf': ['Resize pages to A4 or Letter'],
  'add-blank-pages': ['Insert blank pages'],
  'pages-per-sheet': ['Pages per sheet'],
  'pdf-booklet': ['Booklet'],
  'interleave-pdf': ['Interleave two scans'],
  'compress-to-target': ['Compress PDF to 100 KB', '200 KB, 500 KB, 1 MB and 2 MB', 'larger than that page’s size', 'whether or not the file reached that size'],
  'grayscale-pdf': ['Grayscale PDF', 'shows colours in grey'],
  'repair-pdf': [
    'Repair PDF',
    'the program that reads damaged files',
    'link to Repair PDF',
    'a damaged file was chosen',
    'an earlier saved version of your file',
    'could be read in the usual way',
  ],
  'flatten-pdf': ['Flatten PDF', 'anything to flatten'],
  'scan-to-pdf': ['Scan to PDF'],
  'webp-tiff-to-pdf': ['WebP', 'TIFF', 'HEIC'],
  'pdf-to-text': ['PDF to text', 'a text file', 'read its text'],
  'pdf-to-markdown': ['PDF to Markdown'],
  'pdf-info': ['Page count and file info'],
  'compare-pdf': ['Compare two PDFs'],
  'text-to-pdf': ['Text to PDF', 'Markdown to PDF'],
  'ocr-pdf': ['OCR', 'make a scan searchable', 'the language you picked'],
  'extract-images': ['Extract images', 'exactly one picture this tool copies'],
  'fill-pdf-form': ['Fill a form', 'form answer', 'field names', 'your answers'],
  'pdf-viewer': ['View PDF'],
  'edit-pdf': ['Edit PDF', 'where you place things', 'whiteout', 'each item', 'one page large'],
  'edit-metadata': ['Edit metadata', 'only those four details'],
  'header-footer': ['Header and footer', 'at the top, the bottom or both'],
  'bates-numbering': ['Bates numbering', 'the first number'],
  'edit-bookmarks': ['Edit bookmarks', 'your file’s bookmarks'],
  'remove-metadata': ['Remove metadata', 'how much JPG picture data'],
  'redact-pdf': ['Redact PDF', 'where you place things', 'painted black', 'one page large'],
  'certificate-sign': ['Sign with a certificate', 'your certificate file', 'the key that signs', 'no other site is asked'],
};
