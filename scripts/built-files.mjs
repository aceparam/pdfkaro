// Which built files a page reaches before a pick, and which load only after one, written once (add-page-placement):
// scripts/page-weight.mjs adds the first up and fails on any file in neither list; scripts/check-harness.mjs takes both
// as the only built scripts the published site may hold, so its list is never kept by hand.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';

// Files that load only after the visitor picks a file. Each is named by the
// base name the bundler gives it, followed only by its content hash, so a
// new file cannot slip in under a broad pattern. Each has a reason.
// Every engine in src/engines/tools/, by its tool id, so a new engine cannot be forgotten.
export const engineIds = readdirSync(join('src', 'engines', 'tools'))
  .filter((name) => name.endsWith('.ts'))
  .map((name) => name.replace(/\.ts$/, ''));

/** The languages OCR has data for, by Tesseract's names: one file each in src/workers/ocr-data/. */
export const ocrLanguages = readdirSync(join('src', 'workers', 'ocr-data'))
  .filter((name) => /^ocr-[a-z]+\.ts$/.test(name))
  .map((name) => name.slice('ocr-'.length, -'.ts'.length));

const loadedLaterList = [
  { name: 'ToolWorkspace', type: 'js', why: 'the tool widget after a pick: the list, problems, progress and the result' },
  { name: 'FilePicker', type: 'css', why: "a copy of the picker's styles, which the workspace chunk links; the page already has them" },
  { name: 'PagePlacer', type: 'js', why: 'the page placer (add-page-placement), fetched once at the first pick on a tool whose options hold a placement, whatever the file holds' },
  { name: 'PagePlacer', type: 'css', why: "the page placer's own stylesheet, linked by the workspace with the placer's code at the first pick on a tool with a placement, whatever the file" },
  { name: 'PageViewer', type: 'js', why: 'the page viewer (View PDF, add-picture-tools), fetched once at the first pick on that tool, whatever the file holds' },
  { name: 'PageViewer', type: 'css', why: "the page viewer's own stylesheet, linked with its code at the first pick on that tool, whatever the file" },
  { name: 'ItemPictureSlot', type: 'js', why: "a placed item's picture field (add-placement-pictures), fetched once at the first pick, with the placer, on a tool whose placement has a kind that holds a picture, whatever the file holds; no published tool has one yet" },
  { name: 'ItemPictureSlot', type: 'css', why: "the item picture field's own stylesheet, linked with its code at the first pick on such a tool, whatever the file" },
  { name: 'tool.worker', type: 'js', why: 'the one tool worker, started after a pick' },
  { name: 'plain', type: 'js', why: 'the plain copy, outline and write steps (keepPages, writePages, writeTurned) the page engines share; the bundler gives them a file of their own' },
  { name: 'inspect', type: 'js', why: 'reads one PDF before a job; shared by the engines, so the bundler gives it a file of its own' },
  { name: 'page-resources', type: 'js', why: "whether qpdf may drop unused resources when it selects pages (page-resources.ts, bound-final-check), which the Split PDF, Extract pages and Delete pages engines import, so it is fetched with any of them at every pick on their pages, whatever the file; the bundler gives it a file of its own since three engines import it" },
  { name: 'qpdf', type: 'js', why: 'the qpdf wrapper, and qpdf compiled to WebAssembly, which the worker loads' },
  { name: 'thumbnail', type: 'js', why: "draws a page thumbnail, started with PDF.js after every pick on a PDF tool's page, whatever the file, whole pages for PDF to JPG and PNG, measures pages for Crop PDF and reads a page's text for PDF to text" },
  { name: 'pdf', type: 'js', why: "PDF.js, which the worker starts after every pick on a PDF tool's page, damaged, protected and wrong-kind files included, once the reading libraries have loaded" },
  { name: 'pdf.worker.min', type: 'mjs', why: "PDF.js's own worker with PDFkaro's bounds on its work added at build time (scripts/pdfjs-guard-plugin.mjs), started by the tool worker in the same step as PDF.js, after every pick on a PDF tool's page" },
  { name: 'certificates', type: 'js', why: "node-forge's certificate-file reading, loaded by the worker only on Sign with a certificate's page (add-certificate-signing), after a pick" },
  { name: 'pdfjs-data', type: 'js', why: "PDF.js's fonts and decoders, one fixed set, loaded with PDF.js after every pick on a PDF tool's page" },
  { name: 'fflate', type: 'js', why: "fflate's inflater, deflater and zip step: loaded at every pick on Image to PDF, Sign PDF, Fill a form and Flatten PDF, and at the start of every job of Split, Compress, PDF to JPG and PNG, Image to PDF, Sign PDF, Extract images, Fill a form and Flatten PDF, whatever the file; pdf-lib imports it" },
  { name: 'picture', type: 'js', why: "reads a JPG or PNG without decoding it, for Image to PDF and Sign PDF's signature picture, and walks and rebuilds JPGs for Extract images; shared by their engines and Image to PDF's thumbnails" },
  { name: 'zlib', type: 'js', why: "the shared zlib steps (zlib.ts): fetched with the picture reader (Image to PDF, its thumbnails and Sign PDF), the picture steps (Compress PDF and Compress to a target size), Grayscale PDF's and Repair PDF's jobs, Extract images' engine, WebP and TIFF to PDF's engine and the shared decoder (Fill a form and Flatten PDF) at every pick, whatever the file; it holds the one streaming zlib writer (fix-zlib-writer); the bundler gives it a file of its own since Grayscale imports it without the picture reader" },
  { name: 'places', type: 'js', why: "the placement checks (places.ts), which Edit PDF's and Redact PDF's engines import, so it is fetched with either engine at every pick on their pages, whatever the file; a file of its own since two engines import it (add-picture-tools)" },
  { name: 'picture-pages', type: 'js', why: "how a JPG or PNG becomes an A4 page (picture-pages.ts), which Image to PDF's and WebP and TIFF to PDF's engines import, so it is fetched with either engine at every pick on their pages, whatever the file; a file of its own since two engines import it" },
  { name: 'picture-thumbnail', type: 'js', why: "draws a picture's thumbnail with the browser's image decoder, started after every pick on Image to PDF's pages, whatever the file" },
  { name: 'pdflib', type: 'js', why: "pdf-lib, which the worker loads at the start of every Image to PDF, Add page numbers, Watermark or Sign PDF job, before the engine reads the file, and after every pick and at every job on Repair PDF's page, whatever the file" },
  { name: 'stamp', type: 'js', why: 'the drawing step (stamp.ts) that Add page numbers, Watermark and Sign PDF share; a file of its own' },
  { name: 'pages', type: 'js', why: 'reads every page and writes the page update (pages.ts), shared by the drawing step, Crop PDF and Resize pages; the bundler gives it a file of its own' },
  { name: 'sheets', type: 'js', why: "the step that puts pages on sheets (sheets.ts, add-page-layout-tools), which Pages per sheet's and Booklet's engines import, so it is fetched with either engine at every pick on their pages, whatever the file" },
  { name: 'shrink', type: 'js', why: "the picture steps (shrink.ts, with the resampling) that Compress PDF and Compress to a target size share; the bundler gives them a file of their own" },
  { name: 'content', type: 'js', why: "the content reader (content.ts), which Grayscale PDF's engine uses to edit drawing instructions, Repair PDF's sweep uses to judge damaged streams and Extract images uses to find the pictures pages draw; the bundler gives it a file of its own since several engines import it" },
  { name: 'decode', type: 'js', why: "the shared drawing decoder (decode.ts), which the content reader and the form-field rules import, so it is fetched with Grayscale PDF's, Repair PDF's, Extract images', Fill a form's and Flatten PDF's engines at every pick, whatever the file; a file of its own, named in astro.config.mjs, since Flatten PDF brings it without the tokenizer (fix-field-drawing-reads)" },
  { name: 'fields', type: 'js', why: "the form-field rules (fields.ts), which Flatten PDF's and Fill a form's engines import, so it is fetched with either engine at every pick on their pages, whatever the file; a file of its own since two engines import it (add-fill-pdf-form, task 0.1)" },
  { name: 'marks', type: 'js', why: "the mark cleaning (src/widget/marks.ts), which PDF to text's engine and the form-field rules (fields.ts) import, so it is fetched with PDF to text's, Flatten PDF's and Fill a form's engines at every pick, whatever the file; a file of its own since two built files import it (add-fill-pdf-form)" },
  { name: 'page-text', type: 'js', why: "the text reading (page-text.ts) that PDF to text, PDF to Markdown and Compare two PDFs share, so it is fetched with any of the three engines at every pick on their pages, whatever the file; the bundler gives it a file of its own (add-text-tools)" },
  { name: 'page-parts', type: 'js', why: "the page reading, page layout and Office file writing (page-parts.ts, page-layout.ts, office-write.ts, add-pdf-to-office), which PDF to Word's, PDF to Excel's and PDF to PowerPoint's engines import, so it is fetched with any of the three at every pick on their pages, whatever the file" },
  { name: 'text-flow', type: 'js', why: "the Office file reading, page setting and PDF writing (zip-read.ts, xml.ts, ooxml.ts, text-flow.ts, pdf-draw.ts, add-office-to-pdf), which Word's, Excel's, PowerPoint's and Web page to PDF's engines import, so it is fetched with any of the four at every pick on their pages, whatever the file" },
  { name: 'word-styles', type: 'js', why: "paragraph and run looks (word-styles.ts, add-office-to-pdf), which Word to PDF's and PowerPoint to PDF's engines import, so it is fetched with either engine at every pick, whatever the file" },
  { name: 'ocr-text', type: 'js', why: "words written to be found and not seen (ocr-text.ts), which Make a scan searchable's engine and the Office converters' PDF writing import, so it is fetched with any of them at every pick, whatever the file" },
  { name: 'report', type: 'js', why: "the report's lines (src/widget/report.ts) that Page count and file info and Compare two PDFs write, so it is fetched with either engine at every pick on their pages, whatever the file; the page's own reading of a report is built into the page's code (add-text-tools)" },
  { name: 'ccitt', type: 'js', why: "the fax decoder (ccitt.ts) with the shared picture and work budgets (src/widget/budget.ts), which WebP and TIFF to PDF's and Extract images' engines import, so it is fetched with either engine at every pick on their pages, whatever the file; a file of its own since two engines import it, named for the fax decoder in astro.config.mjs" },
  { name: 'option-values', type: 'js', why: "each tool's accepted option values and its rules for texts, drawings, pictures and new passwords (option-values.ts), which Resize pages, Add page numbers, Watermark, Sign PDF and Protect's engines read; the bundler gives them a file of their own" },
  { name: 'document', type: 'js', why: "the one read and write of a file's dictionaries (document.ts, add-details-tools), which Edit metadata's, Edit bookmarks' and Remove metadata's engines import, so it is fetched with either engine, whatever the file" },
  { name: 'edge-text', type: 'js', why: "the line of text at a page's edge (edge-text.ts, add-details-tools), which Header and footer's and Bates numbering's engines import, so it is fetched with either engine, whatever the file" },
  { name: 'form-answers', type: 'js', why: "the engines' check of a form list's answers (src/widget/form-answers.ts), which Fill a form's, Edit metadata's and Edit bookmarks' engines import, so it is fetched with either engine, whatever the file" },
  { name: 'ocr', type: 'js', why: "Tesseract's loader and licence (add-ocr), which the worker loads at the start of every OCR job, whatever the file" },
  { name: 'tesseract-core-simd-lstm', type: 'js', why: "Tesseract's own script, which starts its WebAssembly, loaded with the ocr chunk at the start of every OCR job" },
  ...ocrLanguages.map((language) => ({ name: `ocr-${language}`, type: 'js', why: `Tesseract's data for one language (${language}), as one script, fetched by an OCR job only when the visitor picked a language read with it, whatever the file` })),
  ...engineIds.map((id) => ({ name: id, type: 'js', why: `the ${id} engine, which the worker loads` })),
].map((entry) => ({ ...entry, pattern: new RegExp(`^_astro/${entry.name.replaceAll('.', '\\.')}[.-][A-Za-z0-9_-]{8}\\.${entry.type}$`) }));

/** Every built file named in `loadedLater`, each with its pattern. */
export function loadedLaterEntries() {
  return loadedLaterList;
}

export function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

/** Turns a URL found in a file into a path inside `dist`, or null if it is not a local script or stylesheet. */
function resolve(dist, url, fromFile, base = '/') {
  let clean = url.split(/[?#]/)[0];
  // Under a sub-path (check:base), a root address starts with the base, which the folder does not hold.
  if (base !== '/' && clean.startsWith(`${base}/`)) clean = clean.slice(base.length);
  if (!/\.(?:css|js|mjs)$/.test(clean) || /^[a-z]+:/i.test(clean) || clean.startsWith('//')) return null;
  return clean.startsWith('/') ? join(dist, clean) : join(dirname(fromFile), clean);
}

/** Files a script pulls in as soon as it runs: static imports, with either kind of quote. */
function staticImports(dist, file, base = '/') {
  const source = readFileSync(file, 'utf8');
  const found = [];
  for (const match of source.matchAll(/(?:\bfrom|\bimport)\s*["']([^"']+)["']/g)) {
    const path = resolve(dist, match[1], file, base);
    if (path) found.push(path);
  }
  return found;
}

/** Every file a page loads: its own HTML, stylesheets, scripts, and what those scripts import. */
export function pageFiles(dist, htmlFile, base = '/') {
  const html = readFileSync(htmlFile, 'utf8');
  const files = new Set([htmlFile]);
  const queue = [];
  const attribute = /(?:href|src|component-url|renderer-url|before-hydration-url)\s*=\s*["']([^"']+)["']/g;
  for (const match of html.matchAll(attribute)) {
    const path = resolve(dist, match[1], htmlFile, base);
    if (path) queue.push(path);
  }
  while (queue.length > 0) {
    const file = queue.pop();
    if (files.has(file)) continue;
    if (!existsSync(file)) {
      console.error(`${htmlFile} loads ${file}, which is not in ${dist}/.`);
      process.exit(1);
    }
    files.add(file);
    if (/\.m?js$/.test(file)) queue.push(...staticImports(dist, file, base));
  }
  return [...files];
}

