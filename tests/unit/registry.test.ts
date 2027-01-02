import { tooDamagedSentence } from '../../src/widget/failures';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { footerLinks } from '../../src/site';
import { groups, tools, type Group, type HubSlug, type DrawingOption, type NewPasswordOption, type PictureOption, type PlacementOption, type TextOption, type Tool, type ToolOption } from '../../src/tools/registry';
import {
  characterRules,
  drawingRule,
  optionDrawings,
  optionPasswords,
  optionPictures,
  optionPlacements,
  optionTexts,
  optionValues,
  passwordCharacters,
  passwordRule,
  pictureRule,
  placementRule,
  sizeTargets,
  textRule,
  type SizeTargetKey,
  type DrawingRule,
  type PasswordRule,
  type PictureRule,
  type PlacementRule,
  type TextRule,
} from '../../src/widget/option-values';
import { passwordAdvice, ruleAdvice } from '../../src/widget/options';
import { maxPlacedItems, pictureWorkLimit } from '../../src/widget/item-limits';
import { toggleRules } from '../../src/widget/toggles';
import { turnRules } from '../../src/widget/turns';
import { acceptsFor, allPages, hubPages, pageWords, relatedItems, toolsInBuild } from '../../src/tools/queries';
import { outputType, type OutputExtension } from '../../src/widget/format';
import { maxNextSteps } from '../../src/widget/next-steps';
import { harnessTools } from '../../src/harness/tools';

const sitePageNames = ['about', 'privacy', 'changes', 'known-problems', 'contact', '404', 'index'];
const pages = allPages(tools);
/** The converters to and from Office files and web pages (add-office-to-pdf, add-pdf-to-office). */
const officeTools = new Set(['word-to-pdf', 'excel-to-pdf', 'powerpoint-to-pdf', 'web-page-to-pdf', 'pdf-to-word', 'pdf-to-excel', 'pdf-to-powerpoint']);

describe('registry', () => {
  it('declares each tool once', () => {
    const ids = tools.map((tool) => tool.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives every page its own slug', () => {
    const slugs = pages.map(({ page }) => page.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('uses lowercase slugs with hyphens that are not site page names', () => {
    for (const { page } of pages) {
      expect(page.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(sitePageNames).not.toContain(page.slug);
    }
  });

  it('says "Your file stays on your device." on a browser tool that takes one file, and "Files stay on your device." on one that takes several', () => {
    // The clause follows the picker's own rule (`multiple`), so a one-file page never speaks of files.
    const clause = (tool: Tool): string | null => {
      if (tool.runsIn !== 'browser' || !tool.widget) return null;
      return tool.widget.multiple ? 'Files stay on your device.' : 'Your file stays on your device.';
    };
    const other = (said: string) => (said === 'Files stay on your device.' ? 'Your file stays on your device.' : 'Files stay on your device.');
    let checked = 0;
    for (const { tool, page } of pages) {
      const said = clause(tool);
      if (said === null) continue;
      checked += 1;
      expect(page.sentence, page.slug).toContain(said);
      expect(page.sentence, page.slug).not.toContain(other(said));
    }
    expect(checked).toBeGreaterThan(30);
  });

  it('places every tool in one of the seven groups', () => {
    expect(groups).toHaveLength(7);
    const groupIds = groups.map((group) => group.id);
    for (const tool of tools) expect(groupIds).toContain(tool.group);
  });

  it('names four to six related tools, none twice; a page never links to itself, and only a tool of several pages names its own', () => {
    for (const tool of tools) {
      expect(tool.related.length).toBeGreaterThanOrEqual(4);
      expect(tool.related.length).toBeLessThanOrEqual(6);
      expect(new Set(tool.related).size).toBe(tool.related.length);
      if (tool.pages.length === 1) expect(tool.related).not.toContain(tool.pages[0]!.slug);
      for (const page of tool.pages) {
        const links = relatedItems(tools, tool, '/', page).map((item) => item.href);
        expect(links).not.toContain(`/${page.slug}`);
        expect(links.length, page.slug).toBeGreaterThanOrEqual(4);
        expect(links.length, page.slug).toBeLessThanOrEqual(6);
      }
    }
  });

  it('keeps titles under 60 characters, ending with the brand, and all different', () => {
    const titles = pages.map(({ page }) => page.title);
    expect(new Set(titles).size).toBe(titles.length);
    for (const title of titles) {
      expect(title.length).toBeLessThan(60);
      expect(title.endsWith(' - PDFkaro')).toBe(true);
    }
  });

  it('keeps descriptions under 155 characters and all different', () => {
    const descriptions = pages.map(({ page }) => page.description);
    expect(new Set(descriptions).size).toBe(descriptions.length);
    for (const description of descriptions) expect(description.length).toBeLessThan(155);
  });

  it('says where the file goes, truthfully for the kind of tool', () => {
    for (const { tool, page } of pages) {
      const words = `${page.sentence} ${page.description}`.toLowerCase();
      if (tool.runsIn === 'browser') {
        // "Files stay" or, for a tool that takes one file, "Your file stays".
        expect(page.sentence.toLowerCase()).toMatch(/stays? on your device/);
      } else {
        expect(page.sentence).toContain('uploaded');
        expect(page.sentence).toContain('deleted within an hour');
        expect(words).not.toMatch(/stays? on your device/);
        expect(words).not.toContain('never leaves');
      }
    }
  });

  it('has no exclamation marks in its wording', () => {
    for (const { page } of pages) {
      expect(Object.values(page).join(' ')).not.toContain('!');
    }
  });

  it('gives Merge PDF its widget words: at least two files, several at once, named after the first file', () => {
    const words = tools.find((tool) => tool.id === 'merge-pdf')?.widget;
    expect(words).toBeDefined();
    expect(words).toMatchObject({ actionLabel: 'Merge and download', outputSuffix: 'merged', minFiles: 2, multiple: true, resultPages: 'sum' });
    // The owner's decisions of 11 Nov 2026 are said with the result.
    expect(words!.resultNotes.join(' ')).toMatch(/first file only/);
    expect(words!.resultNotes.join(' ')).toMatch(/no password and no restrictions/);
  });

  it('gives Split PDF its words: one file, its pages, cut toggles and several files as a zip', () => {
    const words = tools.find((tool) => tool.id === 'split-pdf')?.widget;
    expect(words).toMatchObject({
      actionLabel: 'Split and download',
      outputSuffix: 'split',
      minFiles: 1,
      multiple: false,
      items: 'pages',
      itemControls: false,
      itemToggle: { kind: 'cut-after', label: 'Cut after' },
      outputs: 'several',
      partSuffix: 'part',
      resultPages: 'input',
    });
    // The owner's decisions of 12 Nov 2026 are said with the result.
    expect(words!.resultNotes.join(' ')).toMatch(/bookmarks that point to its own pages/);
    expect(words!.resultNotes.join(' ')).toMatch(/first file only/);
    expect(words!.resultNotes.join(' ')).toMatch(/no password and no restrictions/);
  });

  it('gives every widget a consistent shape: page tools take one file, several outputs need a part word', () => {
    for (const tool of tools) {
      const words = tool.widget;
      if (!words) continue;
      if (words.items === 'pages') expect(words).toMatchObject({ multiple: false, minFiles: 1 });
      if (words.outputs === 'several') expect(words.partSuffix).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      // Page items move only in a tool with no toggle (Reorder pages); Remove acts on files only.
      if (words.items === 'pages' && words.itemControls) expect(words.itemToggle).toBeUndefined();
      // A per-page toggle needs a list of pages.
      if (words.itemToggle) expect(words.items).toBe('pages');
    }
    expect(tools.find((tool) => tool.id === 'merge-pdf')?.widget).toMatchObject({ items: 'files', itemControls: true, outputs: 'one' });
  });

  it('keeps widget words plain: no exclamation marks, and nothing empty', () => {
    for (const tool of tools) {
      if (!tool.widget) continue;
      // An empty output suffix is the one empty word allowed: it adds no word to the name (Image to PDF).
      const { outputSuffix, ...rest } = tool.widget;
      expect(outputSuffix).toMatch(/^([a-z0-9]+(-[a-z0-9]+)*)?$/);
      const text = Object.values(rest).flat().filter((value) => typeof value === 'string') as string[];
      for (const value of text) {
        expect(value.trim().length).toBeGreaterThan(0);
        expect(value).not.toContain('!');
      }
    }
  });
});

describe('catalogue order', () => {
  it('declares tools in the order SPEC.md lists them, so they are built in that order', async () => {
    const { readFileSync } = await import('node:fs');
    const spec = readFileSync('SPEC.md', 'utf8');
    const catalogue = spec.slice(spec.indexOf('## Tool catalogue'), spec.indexOf('## Architecture'));
    // The first address of every row, including a row that lists several ("/compress-pdf-to-100kb, -200kb, …").
    const order = [...catalogue.matchAll(/\| (\/[a-z0-9-]+)[,| ]/g)].map((match) => match[1]!.slice(1));
    // Image to PDF is one tool with three pages (the owner's decision of 13 Nov 2026). Its first page,
    // /jpg-to-pdf, sits under "Convert to PDF", but the owner's tool is Image to PDF, which the
    // export lists at /image2pdf, right after Rotate PDF; so it is counted there.
    // WebP and TIFF to PDF is the catalogue's "HEIC, WebP, TIFF to PDF" row, read by its first address, /heic-to-pdf,
    // which is left out for now by the owner's decision of 29 Nov 2026 (add-heic-webp-tiff-to-pdf).
    const placeOf = (tool: (typeof tools)[number]) => (tool.id === 'images-to-pdf' ? 'image2pdf' : tool.id === 'webp-tiff-to-pdf' ? 'heic-to-pdf' : tool.pages[0]!.slug);
    const positions = tools.map((tool) => order.indexOf(placeOf(tool)));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    // The row that lists several addresses is read by its first: Compress to a target size counts after Compress
    // PDF and before PDF to JPG.
    const target = order.indexOf('compress-pdf-to-100kb');
    expect(target).toBeGreaterThan(order.indexOf('compress-pdf'));
    expect(target).toBeLessThan(order.indexOf('pdf-to-jpg'));
    const ids = tools.map((tool) => tool.id);
    expect(ids.indexOf('compress-to-target')).toBe(ids.indexOf('compress-pdf') + 1);
  });
});

describe('Extract pages', () => {
  it('lists pages with a take toggle and gives one file', () => {
    const words = tools.find((tool) => tool.id === 'extract-pdf-pages')?.widget;
    expect(words).toMatchObject({ items: 'pages', itemControls: false, itemToggle: { kind: 'take', label: 'Take' }, outputs: 'one', outputSuffix: 'extracted', minFiles: 1, multiple: false });
    expect(words!.resultNotes.join(' ')).toMatch(/no password and no restrictions/);
    expect(words!.resultNotes.join(' ')).toMatch(/accessibility tags/);
    expect(words!.resultNotes.join(' ')).toMatch(/form fields, with what was typed in them/);
  });
});

describe('Delete pages', () => {
  it('lists pages with a drop toggle and gives one file, after Extract', () => {
    const words = tools.find((tool) => tool.id === 'delete-pdf-pages')?.widget;
    expect(words).toMatchObject({ items: 'pages', itemControls: false, itemToggle: { kind: 'drop', label: 'Delete' }, outputs: 'one', outputSuffix: 'pages-deleted', minFiles: 1, multiple: false });
    expect(words!.resultNotes.join(' ')).toMatch(/no password and no restrictions/);
    expect(words!.resultNotes.join(' ')).toMatch(/accessibility tags, the names of links inside it and reading threads/);
    expect(words!.resultNotes.join(' ')).toMatch(/form fields, with what was typed in them/);
    const ids = tools.map((tool) => tool.id);
    expect(ids.indexOf('delete-pdf-pages')).toBe(ids.indexOf('extract-pdf-pages') + 1);
  });
});

describe('Reorder pages', () => {
  it('lists pages that move, with no toggle, and gives one file, after Delete', () => {
    const words = tools.find((tool) => tool.id === 'rearrange-pdf-pages')?.widget;
    expect(words).toMatchObject({ items: 'pages', itemControls: true, outputs: 'one', outputSuffix: 'reordered', resultPages: 'input', minFiles: 1, multiple: false });
    expect(words!.itemToggle).toBeUndefined();
    expect(words!.resultNotes.join(' ')).toMatch(/no password and no restrictions/);
    expect(words!.resultNotes.join(' ')).toMatch(/keeps its order/);
    const ids = tools.map((tool) => tool.id);
    expect(ids.indexOf('rearrange-pdf-pages')).toBe(ids.indexOf('delete-pdf-pages') + 1);
  });

  it('a tool has at most one of page moves, page turns and a toggle', () => {
    for (const tool of tools) {
      const words = tool.widget;
      if (words?.items !== 'pages') continue;
      expect([words.itemControls, words.itemTurns === true, words.itemToggle !== undefined].filter(Boolean).length, tool.id).toBeLessThanOrEqual(1);
    }
  });
});

describe('Rotate PDF', () => {
  it('lists pages that turn, with no moves or toggle, and gives one file, after Reorder', () => {
    const words = tools.find((tool) => tool.id === 'rotate-pdf')?.widget;
    expect(words).toMatchObject({ items: 'pages', itemControls: false, itemTurns: true, outputs: 'one', outputSuffix: 'rotated', resultPages: 'input', minFiles: 1, multiple: false });
    expect(words!.itemToggle).toBeUndefined();
    expect(words!.resultNotes.join(' ')).toMatch(/no password and no restrictions/);
    const ids = tools.map((tool) => tool.id);
    expect(ids.indexOf('rotate-pdf')).toBe(ids.indexOf('rearrange-pdf-pages') + 1);
  });
});

describe('Images to PDF', () => {
  const tool = tools.find((each) => each.id === 'images-to-pdf')!;

  it('is one tool with three pages under Convert to PDF, taking JPG and PNG, after the page layout tools', () => {
    expect(tool).toMatchObject({ group: 'to-pdf', runsIn: 'browser', phase: 1, accepts: ['image/jpeg', 'image/png'] });
    expect(tool.pages.map((page) => page.slug)).toEqual(['jpg-to-pdf', 'png-to-pdf', 'image-to-pdf']);
    expect(tool.pages.map((page) => page.name)).toEqual(['JPG to PDF', 'PNG to PDF', 'Image to PDF']);
    for (const page of tool.pages) expect(page.accepts).toBeUndefined();
    const ids = tools.map((each) => each.id);
    // At /image2pdf's catalogue row, the last of "Organise pages", so after Resize pages (/resize-pdf).
    expect(ids.indexOf('images-to-pdf')).toBe(ids.indexOf('interleave-pdf') + 1);
    expect(tool.related).toEqual(['merge-pdf', 'compress-pdf', 'pdf-to-jpg', 'rotate-pdf', 'rearrange-pdf-pages']);
  });

  it('gives each page its own title, heading and sentence', () => {
    expect(tool.pages.map(({ title, heading, sentence }) => ({ title, heading, sentence }))).toEqual([
      { title: 'Convert JPG to PDF in your browser - PDFkaro', heading: 'Convert JPG to PDF', sentence: 'Turn one or more JPG photos into one PDF. Files stay on your device.' },
      { title: 'Convert PNG to PDF in your browser - PDFkaro', heading: 'Convert PNG to PDF', sentence: 'Turn one or more PNG pictures or screenshots into one PDF. Files stay on your device.' },
      {
        title: 'Convert images to PDF in your browser - PDFkaro',
        heading: 'Convert images to PDF',
        sentence: 'Turn JPG and PNG pictures into one PDF, in the order you choose. Files stay on your device.',
      },
    ]);
  });

  it('gives each page a description that names its pictures and says they are not uploaded', () => {
    const [jpg, png, image] = tool.pages.map((page) => page.description);
    expect(jpg).toMatch(/JPG/);
    expect(png).toMatch(/PNG/);
    expect(image).toMatch(/JPG and PNG/);
    for (const description of [jpg, png, image]) {
      expect(description!.length).toBeLessThan(155);
      expect(description).toMatch(/stay on your device and are not uploaded\.$/);
    }
  });

  it('has the widget words of the design', () => {
    expect(tool.widget).toMatchObject({
      pickerLabel: 'Choose pictures',
      addLabel: 'Add more pictures',
      dropHint: 'You can also drop pictures anywhere on this page, or paste them.',
      acceptsName: 'a JPG or PNG picture',
      refusedAdvice: 'To add a picture of another kind, save it as a JPG or PNG first.',
      unsupportedAdvice: 'Open it in a photo app, save a copy as a JPG, and add the copy.',
      damagedAdvice: 'Open it in a photo app, save a copy, and add the copy.',
      listNote: 'Each picture becomes one page, in this order.',
      listPages: false,
      actionLabel: 'Convert and download',
      writingLabel: 'Writing the PDF',
      doneHeading: 'Your PDF is ready',
      failedHeading: 'The conversion did not finish.',
      outputSuffix: '',
      minFiles: 1,
      multiple: true,
      items: 'files',
      itemControls: true,
      outputs: 'one',
      resultPages: 'sum',
      memoryAdvice: 'Try fewer pictures, or smaller ones.',
    });
    expect(tool.widget!.resultNotes).toEqual(['The pictures’ details, such as the camera, the date and the place, are not copied into the PDF.']);
  });

  it('leaves the other tools without the new words, so they are unchanged', () => {
    for (const each of tools) {
      // WebP and TIFF to PDF has Image to PDF's words, and its own (add-heic-webp-tiff-to-pdf, tested below).
      // So have Text and Markdown to PDF, whose files are not PDFs either (add-text-tools), and Scan to PDF (add-picture-tools).
      if (each.id === 'images-to-pdf' || each.id === 'webp-tiff-to-pdf' || each.id === 'scan-to-pdf' || each.id === 'text-to-pdf') continue;
      // And the converters to and from Office files and web pages (add-office-to-pdf, add-pdf-to-office; tested below).
      if (officeTools.has(each.id)) continue;
      expect(each.widget?.refusedAdvice).toBeUndefined();
      expect(each.widget?.listPages).toBeUndefined();
      // Remove a password (Unlock PDF) also names a file it cannot read: one protected with a certificate. Repair PDF
      // names the same, and says what to try with a file it finds no page in.
      // Flatten PDF names a file it reads but will not flatten, with its own heading (add-flatten-pdf).
      if (!['unlock-pdf', 'repair-pdf', 'flatten-pdf', 'certificate-sign'].includes(each.id)) expect(each.widget?.unsupportedAdvice).toBeUndefined();
      // Fill a form names a file it reads but turns away, with each reason's own advice (add-fill-pdf-form).
      // Edit metadata and Edit bookmarks use the same list, so they have one too (add-details-tools).
      if (!['flatten-pdf', 'fill-pdf-form', 'edit-metadata', 'edit-bookmarks', 'certificate-sign'].includes(each.id)) expect(each.widget?.unsupportedHeading).toBeUndefined();
      if (each.id !== 'repair-pdf') expect(each.widget?.damagedAdvice).toBeUndefined();
    }
  });
});

describe('Crop PDF', () => {
  const tool = tools.find((each) => each.id === 'crop-pdf')!;

  it('is the first Phase 2 tool, right after Rotate PDF under "Organise pages", taking one PDF with no options', () => {
    expect(tool).toMatchObject({ group: 'organise', runsIn: 'browser', phase: 2, accepts: ['application/pdf'] });
    expect(tool.related).toEqual(['rotate-pdf', 'resize-pdf', 'split-pdf', 'compress-pdf', 'pdf-to-jpg', 'merge-pdf']);
    const ids = tools.map((each) => each.id);
    expect(ids.indexOf('crop-pdf')).toBe(ids.indexOf('rotate-pdf') + 1);
    expect(tool.pages).toEqual([
      {
        slug: 'crop-pdf',
        name: 'Crop PDF',
        summary: 'Cut the white margins off the pages of a PDF.',
        title: 'Crop PDF margins in your browser - PDFkaro',
        description: 'Cut the white margins off the pages of a PDF. The file stays on your device and is not uploaded.',
        heading: 'Crop PDF margins',
        sentence: 'Cut the white margins off the pages of a PDF. Your file stays on your device.',
      },
    ]);
    expect(tool.widget?.options).toBeUndefined();
  });

  it('has the widget words of the design, with words for no page cut and three notes', () => {
    expect(tool.widget).toMatchObject({
      items: 'files',
      itemControls: false,
      multiple: false,
      minFiles: 1,
      outputSuffix: 'cropped',
      outputs: 'one',
      resultPages: 'input',
      actionLabel: 'Crop and download',
      failedHeading: 'The pages were not cropped.',
      noSmaller: { heading: 'No pages were cropped.' },
    });
    expect(tool.widget!.noSmaller!.advice).toMatch(/cannot be sure where everything on it is/);
    const notes = tool.widget!.resultNotes;
    expect(notes).toHaveLength(3);
    expect(notes[0]).toMatch(/pages the tool cannot measure safely are left as they are/);
    expect(notes[1]).toMatch(/still in the file/);
    expect(notes[1]).toMatch(/some programs can still find, copy or read aloud the text in it/);
    expect(notes[1]).toMatch(/not a way to hide something private/);
    expect(notes[2]).toMatch(/notes, bookmarks/);
    expect(notes[2]).toMatch(/no password and no restrictions/);
    for (const text of [...notes, ...Object.values(tool.widget!.noSmaller!)]) expect(text).not.toContain('!');
  });
});

describe('Resize pages', () => {
  const tool = tools.find((each) => each.id === 'resize-pdf')!;

  it('is the second Phase 2 tool, right after Crop PDF under "Organise pages", taking one PDF', () => {
    expect(tool).toMatchObject({ group: 'organise', runsIn: 'browser', phase: 2, accepts: ['application/pdf'] });
    expect(tool.related).toEqual(['crop-pdf', 'rotate-pdf', 'merge-pdf', 'compress-pdf', 'add-page-numbers-to-pdf']);
    const ids = tools.map((each) => each.id);
    expect(ids.indexOf('resize-pdf')).toBe(ids.indexOf('crop-pdf') + 1);
    expect(tool.pages).toEqual([
      {
        slug: 'resize-pdf',
        name: 'Resize pages to A4 or Letter',
        summary: 'Make every page A4 or Letter size, scaled to fit.',
        title: 'Resize PDF pages to A4 or Letter in your browser - PDFkaro',
        description: 'Make every page of a PDF A4 or Letter size, its content scaled to fit. The file stays on your device and is not uploaded.',
        heading: 'Resize PDF pages to A4 or Letter',
        sentence: 'Make every page of a PDF A4 or Letter size, scaled to fit. Your file stays on your device.',
      },
    ]);
  });

  it('offers one choice, "Paper size", A4 first and chosen at first, then Letter', () => {
    expect(tool.widget!.options).toEqual([
      {
        kind: 'choice',
        key: 'paper',
        legend: 'Paper size',
        initial: 'a4',
        choices: [
          { value: 'a4', label: 'A4, 210 by 297 mm' },
          { value: 'letter', label: 'Letter, 8.5 by 11 inches' },
        ],
      },
    ]);
  });

  it('has the widget words of the design, with words for no page changed and two notes', () => {
    expect(tool.widget).toMatchObject({
      items: 'files',
      itemControls: false,
      multiple: false,
      minFiles: 1,
      outputSuffix: 'resized',
      outputs: 'one',
      resultPages: 'input',
      actionLabel: 'Resize and download',
      writingLabel: 'Writing the resized file',
      doneHeading: 'Your resized file is ready',
      failedHeading: 'The pages were not resized.',
      tooFewFiles: 'Choose a PDF file to resize its pages.',
      memoryAdvice: 'Try on a computer, or split the file first and resize the parts.',
      noSmaller: {
        heading: 'Every page is already the paper size you chose.',
        advice: 'No new file was made. You can use your file as it is. To make the pages the other size, press Start again, choose the file and pick the other size.',
      },
    });
    const notes = tool.widget!.resultNotes;
    expect(notes).toHaveLength(2);
    expect(notes[0]).toMatch(/the same way round as before/);
    expect(notes[0]).toMatch(/Pages that were already that size are left as they are/);
    expect(notes[1]).toMatch(/links, fields and notes move with the page/);
    expect(notes[1]).toMatch(/no password and no restrictions/);
    for (const text of [...notes, ...Object.values(tool.widget!.noSmaller!)]) expect(text).not.toContain('!');
  });

  it('names resizing in the "Organise pages" hub words', () => {
    const group = groups.find((each) => each.id === 'organise')!;
    expect(group.description).toBe('Combine, split, reorder, turn, crop and resize PDF pages, or lay them out to print, in your browser. Files stay on your device and are not uploaded.');
    expect(group.sentence).toBe('Tools that combine, split, reorder, crop and resize the pages of a PDF, add blank ones, or lay them out to print.');
    expect(group.claimsDevice).toBe(true);
  });
});

describe('Compress PDF', () => {
  const tool = tools.find((each) => each.id === 'compress-pdf')!;

  it('is the first row of "Make smaller and fix", after Image to PDF, taking one PDF', () => {
    expect(tool).toMatchObject({ group: 'smaller', runsIn: 'browser', phase: 1, accepts: ['application/pdf'] });
    expect(tool.related).toEqual(['merge-pdf', 'split-pdf', 'delete-pdf-pages', 'jpg-to-pdf', 'pdf-to-jpg', 'compress-pdf-to-200kb']);
    const ids = tools.map((each) => each.id);
    expect(ids.indexOf('compress-pdf')).toBe(ids.indexOf('images-to-pdf') + 1);
    expect(tool.pages).toEqual([
      {
        slug: 'compress-pdf',
        name: 'Compress PDF',
        summary: 'Make a PDF file smaller.',
        title: 'Compress a PDF file in your browser - PDFkaro',
        description: 'Make a PDF file smaller by shrinking its pictures. The file stays on your device and is not uploaded.',
        heading: 'Compress a PDF file',
        sentence: 'Make a PDF smaller. Your file stays on your device.',
      },
    ]);
  });

  it('has the widget words of the design, with the "was" size and the words for no smaller file', () => {
    expect(tool.widget).toMatchObject({
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      items: 'files',
      itemControls: false,
      multiple: false,
      minFiles: 1,
      tooFewFiles: 'Choose a PDF file to compress.',
      actionLabel: 'Compress and download',
      writingLabel: 'Writing the compressed file',
      doneHeading: 'Your compressed file is ready',
      failedHeading: 'The compression did not finish.',
      outputSuffix: 'compressed',
      outputs: 'one',
      resultPages: 'input',
      memoryAdvice: 'Try on a computer, or split the file first and compress the parts.',
      resultWas: true,
      noSmaller: {
        heading: 'This file could not be made smaller.',
        advice: 'It may already be compressed, or its pictures are of a kind this tool leaves alone. The questions below say more.',
      },
    });
    expect(tool.widget!.resultNotes).toEqual([
      'Pictures that were made smaller can look slightly less sharp up close.',
      'Pages, text, links, form fields, bookmarks and attached files are kept. Earlier saved versions stored inside the file are not, and a digital signature will no longer be valid.',
      'If the file had a password or restrictions, it still has them.',
    ]);
    for (const text of Object.values(tool.widget!.noSmaller!)) expect(text).not.toContain('!');
  });

  it('leaves the other tools without the "was" size or the words for no smaller file, so they are unchanged', () => {
    for (const each of tools) {
      if (each.id === 'compress-pdf' || officeTools.has(each.id)) continue;
      // Compress to a target size shows the old size too, and gives no new file when nothing fits or saves 1%.
      if (each.id !== 'compress-to-target') expect(each.widget?.resultWas).toBeUndefined();
      // Remove a password (Unlock PDF) gives no new file for a file with nothing to remove.
      // Crop PDF gives no new file when no page is cut; Resize pages when every page is already the chosen size.
      // Grayscale PDF gives no new file when nothing in the file would be turned grey; Repair PDF when it finds no damage.
      // Flatten PDF when it has nothing to flatten; PDF to text when no text is found; Extract images when no picture can be copied out;
      // PDF to Markdown when no text is found; Text and Markdown to PDF for a file with no words (add-text-tools); OCR when no words were added.
      if (!['unlock-pdf', 'crop-pdf', 'resize-pdf', 'compress-to-target', 'grayscale-pdf', 'repair-pdf', 'flatten-pdf', 'pdf-to-text', 'extract-images', 'pdf-to-markdown', 'text-to-pdf', 'ocr-pdf'].includes(each.id)) expect(each.widget?.noSmaller).toBeUndefined();
    }
  });
});

describe('Compress to a target size', () => {
  const tool = tools.find((each) => each.id === 'compress-to-target')!;
  const sizes = [
    ['100kb', '100 KB'],
    ['200kb', '200 KB'],
    ['500kb', '500 KB'],
    ['1mb', '1 MB'],
    ['2mb', '2 MB'],
  ] as const;

  it('is one Phase 2 tool with five pages, right after Compress PDF under "Make smaller and fix", taking one PDF', () => {
    expect(tool).toMatchObject({ group: 'smaller', runsIn: 'browser', phase: 2, accepts: ['application/pdf'] });
    const ids = tools.map((each) => each.id);
    expect(ids.indexOf('compress-to-target')).toBe(ids.indexOf('compress-pdf') + 1);
    expect(tool.pages.map((page) => page.slug)).toEqual(sizes.map(([key]) => `compress-pdf-to-${key}`));
    expect(tool.related).toEqual(['compress-pdf-to-200kb', 'compress-pdf-to-500kb', 'compress-pdf-to-1mb', 'compress-pdf', 'delete-pdf-pages', 'split-pdf']);
  });

  it('gives each page its target through its preset, and its own words naming its size', () => {
    tool.pages.forEach((page, index) => {
      const [key, label] = sizes[index]!;
      expect(page.preset).toEqual({ target: key });
      expect(page.name).toBe(`Compress PDF to ${label}`);
      expect(page.summary).toBe(`Make a PDF ${label} or smaller, if its pictures allow it.`);
      expect(page.title).toBe(`Compress a PDF to ${label} in your browser - PDFkaro`);
      expect(page.heading).toBe(`Compress a PDF to ${label}`);
      expect(page.sentence).toBe(`Make a PDF ${label} or smaller. Your file stays on your device.`);
      expect(page.words).toEqual({ actionLabel: `Compress to ${label} and download` });
      expect(page.description).toContain(label);
      expect(page.description).toContain('The file stays on your device and is not uploaded.');
      expect(pageWords(tool, page)?.actionLabel).toBe(`Compress to ${label} and download`);
    });
  });

  it('links each page to the others of the design, never to itself', () => {
    const links = (slug: string) => relatedItems(tools, tool, '/', tool.pages.find((page) => page.slug === slug)!).map((item) => item.href);
    expect(links('compress-pdf-to-200kb')).toEqual(['/compress-pdf-to-500kb', '/compress-pdf-to-1mb', '/compress-pdf', '/delete-pdf-pages', '/split-pdf']);
    expect(links('compress-pdf-to-100kb')).toHaveLength(6);
    expect(links('compress-pdf-to-2mb')).toHaveLength(6);
  });

  it('has the widget words of the design: one file as a row, no options, the "was" size, a size target and no smaller file', () => {
    expect(tool.widget).toMatchObject({
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      items: 'files',
      itemControls: false,
      multiple: false,
      minFiles: 1,
      tooFewFiles: 'Choose a PDF file to compress.',
      writingLabel: 'Writing the compressed file',
      doneHeading: 'Your compressed file is ready',
      failedHeading: 'The compression did not finish.',
      outputSuffix: 'compressed',
      outputs: 'one',
      resultPages: 'input',
      memoryAdvice: 'Try on a computer, or split the file first and compress the parts.',
      resultWas: true,
      sizeTarget: {
        overAdvice:
          'To get under {target}, remove pages you do not need, or split the file and send it in parts.',
      },
      noSmaller: {
        heading: 'This file could not be made smaller.',
        advice:
          'Its pictures are already small, or of a kind this tool leaves alone, and text, drawings and fonts keep their quality, so they cannot be made much smaller. To get under the limit, remove pages you do not need, or split the file and send it in parts.',
      },
    });
    expect(tool.widget!.options).toBeUndefined();
    expect(tool.widget!.resultNotes).toEqual([
      'Pictures that were made smaller can look less sharp up close. Text, drawings and fonts keep their quality.',
      'Pages, links, form fields, bookmarks and attached files are kept. Earlier saved versions stored inside the file are not, and a digital signature will no longer be valid.',
      'If the file had a password or restrictions, it still has them.',
    ]);
  });

  it('names upload limits, grey, repair and flattening in the "Make smaller and fix" hub words', () => {
    const smaller = groups.find((group) => group.id === 'smaller')!;
    // Shortened with Flatten PDF (add-flatten-pdf) to stay under 155 characters; upload limits stay in the sentence.
    expect(smaller.description).toBe('Make a PDF smaller, grey, repaired or flattened, in your browser. The file stays on your device and is not uploaded.');
    expect(smaller.description.length).toBeLessThan(155);
    expect(smaller.sentence).toBe('Tools that make a PDF file smaller, small enough for an upload limit or grey, repair a damaged one, or flatten its forms and comments.');
    expect(smaller.claimsDevice).toBe(true);
  });
});

describe('Grayscale PDF', () => {
  const tool = tools.find((each) => each.id === 'grayscale-pdf')!;

  it('is the third row of "Make smaller and fix", right after Compress to a target size, taking one PDF with no options', () => {
    expect(tool).toMatchObject({ group: 'smaller', runsIn: 'browser', phase: 2, accepts: ['application/pdf'] });
    expect(tool.related).toEqual(['compress-pdf', 'compress-pdf-to-1mb', 'pdf-to-jpg', 'watermark-pdf', 'merge-pdf']);
    const ids = tools.map((each) => each.id);
    expect(ids.indexOf('grayscale-pdf')).toBe(ids.indexOf('compress-to-target') + 1);
    expect(tool.pages).toEqual([
      {
        slug: 'grayscale-pdf',
        name: 'Grayscale PDF',
        summary: 'Turn the colours in a PDF grey, keeping its text.',
        title: 'Convert a PDF to grayscale in your browser - PDFkaro',
        description: 'Turn the colours in a PDF grey, keeping its text searchable and its links and forms working. The file stays on your device and is not uploaded.',
        heading: 'Convert a PDF to grayscale',
        sentence: 'Turn the colours in a PDF grey and keep its text. Your file stays on your device.',
      },
    ]);
    expect(tool.widget?.options).toBeUndefined();
  });

  it('has the widget words of the design, with words for nothing turned grey and three notes', () => {
    expect(tool.widget).toMatchObject({
      pickerLabel: 'Choose a PDF file',
      items: 'files',
      itemControls: false,
      multiple: false,
      minFiles: 1,
      outputSuffix: 'grayscale',
      outputs: 'one',
      resultPages: 'input',
      actionLabel: 'Convert to grayscale and download',
      writingLabel: 'Writing the grayscale file',
      doneHeading: 'Your grayscale file is ready',
      failedHeading: 'The file was not converted.',
      tooFewFiles: 'Choose a PDF file to convert to grayscale.',
      memoryAdvice: 'Try on a computer, or split the file first and convert the parts.',
      noSmaller: {
        heading: 'Nothing in this file was turned grey.',
        advice:
          'No new file was made. Its pages may already use only grey, or their colours may be kinds this tool leaves as they are, such as spot colours, Lab colours or JPEG 2000 pictures.',
      },
    });
    expect(tool.widget?.resultWas).toBeUndefined();
    const notes = tool.widget!.resultNotes;
    expect(notes).toHaveLength(2);
    // What stays in colour, the colours kept underneath, the size, and the password.
    expect(notes[0]).toMatch(/A few kinds of colour, such as spot colours, are left as they are; the questions below name them/);
    expect(notes[0]).toMatch(/The text can still be searched/);
    expect(notes[0]).toMatch(/colours in the pages' drawing and pictures are still stored in the file/);
    expect(notes[0]).toMatch(/about the same size/);
    expect(notes[1]).toMatch(/no password and no restrictions/);
    expect(notes[1]).toMatch(/digital signature will no longer be valid/);
    const texts = [...notes, ...Object.values(tool.widget!.noSmaller!)];
    for (const text of texts) {
      expect(text).not.toContain('!');
      // Grey is claimed for office printers only, never for print shops.
      if (/print in grey/.test(text)) expect(text).toMatch(/print in grey on office printers/);
      expect(text).not.toMatch(/print shop|\bpress(es)?\b/i);
    }
  });
});

describe('OCR', () => {
  const tool = tools.find((each) => each.id === 'ocr-pdf')!;

  it('is a published Phase 2 tool under "Read and check", with one page, taking one PDF', () => {
    expect(tool).toMatchObject({ group: 'read', runsIn: 'browser', phase: 2, accepts: ['application/pdf'] });
    expect(tool.held).toBeUndefined();
    expect(tool.pages.map((page) => page.slug)).toEqual(['ocr-pdf']);
    expect(tool.widget).toMatchObject({ outputSuffix: 'searchable', multiple: false, resultPages: 'input' });
  });

  it('offers one choice, the language, English first, the same values as the engine takes', () => {
    const [language, ...others] = tool.widget!.options!;
    expect(others).toEqual([]);
    expect(language).toMatchObject({ kind: 'choice', key: 'language', legend: 'Language of the pages', initial: 'english' });
    expect(language!.kind === 'choice' && language!.choices.map((choice) => choice.value)).toEqual(optionValues['ocr-pdf']!.language);
  });

  it('says words can be wrong, and that hidden words are added', () => {
    const notes = tool.widget!.resultNotes!.join(' ');
    for (const words of ['Some words may be wrong or missing.', 'The words are invisible', 'Pages that already had text', 'no password and no restrictions']) expect(notes).toContain(words);
  });
});

describe('the verb for a page with too much drawing', () => {
  it('is named by every tool whose engine can stop with PageTooLarge or draws through PDF.js, Grayscale PDF as "convert"', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    // An engine can stop with it when its source names it, or when it opens documents through the drawing step, whose
    // PDF.js bounds throw it (add-thumbnail-cap). A value import only: `import type` brings no `openDocument` with it.
    const drawsThroughPdfjs = (source: string) =>
      /^import\s+(?!type\b)\{[^}]*(?<![\w ]type\s)\bopenDocument\b[^}]*\}\s+from\s+'\.\.\/thumbnail';/m.test(source) ||
      // The shared text reading opens them for the tools that read text (page-text.ts, add-text-tools).
      /^import\s+(?!type\b)\{[^}]*\breadText\b[^}]*\}\s+from\s+'\.\.\/page-text';/m.test(source);
    const drawing: string[] = [];
    for (const each of tools.filter((tool) => tool.runsIn === 'browser')) {
      const source = readFileSync(join(__dirname, '../../src/engines/tools', `${each.id}.ts`), 'utf8');
      if (drawsThroughPdfjs(source)) drawing.push(each.id);
      if (/\bPageTooLarge\b/.test(source) || drawsThroughPdfjs(source)) expect(each.widget?.pageTooLargeAction, each.id).toMatch(/^[a-z][a-z ]+[a-z]$/);
    }
    expect(drawing.sort()).toEqual(['compare-pdf', 'crop-pdf', 'ocr-pdf', 'pdf-to-images', 'pdf-to-markdown', 'pdf-to-text', 'redact-pdf']);
    // Type-only imports from the drawing step do not count.
    for (const id of ['compress-pdf', 'compress-to-target', 'webp-tiff-to-pdf']) {
      const source = readFileSync(join(__dirname, '../../src/engines/tools', `${id}.ts`), 'utf8');
      expect(source, id).toMatch(/from '\.\.\/thumbnail'/);
      expect(drawsThroughPdfjs(source), id).toBe(false);
    }
    expect(drawsThroughPdfjs("import { maxImagePixels, openDocument } from '../thumbnail';")).toBe(true);
    expect(drawsThroughPdfjs("import type { openDocument } from '../thumbnail';")).toBe(false);
    expect(drawsThroughPdfjs("import { type openDocument, maxImagePixels } from '../thumbnail';")).toBe(false);
    expect(tools.find((each) => each.id === 'grayscale-pdf')?.widget?.pageTooLargeAction).toBe('convert');
    expect(tools.find((each) => each.id === 'repair-pdf')?.widget?.pageTooLargeAction).toBe('repair');
    expect(tools.find((each) => each.id === 'pdf-to-images')?.widget?.pageTooLargeAction).toBe('convert');
    expect(tools.find((each) => each.id === 'pdf-to-text')?.widget?.pageTooLargeAction).toBe('convert');
    expect(tools.find((each) => each.id === 'crop-pdf')?.widget?.pageTooLargeAction).toBe('crop');
    expect(tools.find((each) => each.id === 'redact-pdf')?.widget?.pageTooLargeAction).toBe('redact');
    expect(tools.find((each) => each.id === 'ocr-pdf')?.widget?.pageTooLargeAction).toBe('read');
  });
});

describe('Repair PDF', () => {
  const tool = tools.find((each) => each.id === 'repair-pdf')!;

  it('is the fourth row of "Make smaller and fix", right after Grayscale PDF, taking one PDF with no options', () => {
    expect(tool).toMatchObject({ group: 'smaller', runsIn: 'browser', phase: 2, accepts: ['application/pdf'] });
    expect(tool.related).toEqual(['compress-pdf', 'merge-pdf', 'split-pdf', 'pdf-to-jpg', 'unlock-pdf']);
    const ids = tools.map((each) => each.id);
    expect(ids.indexOf('repair-pdf')).toBe(ids.indexOf('grayscale-pdf') + 1);
    expect(tool.pages).toEqual([
      {
        slug: 'repair-pdf',
        name: 'Repair PDF',
        summary: 'Recover what can still be read from a damaged PDF.',
        title: 'Repair a damaged PDF in your browser - PDFkaro',
        description: 'Recover what can still be read from a damaged PDF. The file stays on your device and is not uploaded. You get it in a new file.',
        heading: 'Repair a damaged PDF',
        sentence: 'Recover what can still be read from a damaged PDF. Your file stays on your device.',
      },
    ]);
    const page = tool.pages[0]!;
    expect(page.title.length).toBeLessThan(60);
    expect(page.description.length).toBeLessThan(155);
    expect(page.description).toMatch(/in a new file\.$/);
    expect(tool.widget?.options).toBeUndefined();
  });

  it('has the widget words of the design, with words for no damage found, a damaged file and two notes', () => {
    expect(tool.widget).toMatchObject({
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      items: 'files',
      itemControls: false,
      multiple: false,
      minFiles: 1,
      outputSuffix: 'repaired',
      outputs: 'one',
      resultPages: 'input',
      actionLabel: 'Repair and download',
      writingLabel: 'Writing the repaired file',
      doneHeading: 'Your repaired file is ready',
      failedHeading: 'The file was not repaired.',
      tooFewFiles: 'Choose a PDF file to repair.',
      memoryAdvice: 'Try on a computer.',
      pageTooLargeAction: 'repair',
      damagedAdvice: 'No pages could be found in it. If you have another copy of the file, try that one.',
      noSmaller: {
        heading: 'This file has no damage this tool can find.',
        advice: 'No new file was made. You can use your file as it is. If it does not open in one program, try opening it in another.',
      },
    });
    // Remove a password's own sentence, word for word.
    const unlock = tools.find((each) => each.id === 'unlock-pdf')!;
    expect(tool.widget?.unsupportedAdvice).toBe(unlock.widget?.unsupportedAdvice);
    expect(tool.widget?.resultWas).toBeUndefined();
    const notes = tool.widget!.resultNotes;
    expect(notes).toHaveLength(2);
    expect(notes[0]).toMatch(/cannot be brought back/);
    expect(notes[0]).toMatch(/parts of an earlier version may show/);
    expect(notes[0]).toMatch(/Check the new file/);
    expect(notes[1]).toMatch(/digital signature will no longer be valid/);
    expect(notes[1]).toMatch(/no password and no restrictions/);
    // One wording for "another copy", in the damaged notice and the too-damaged sentence alike.
    expect(tool.widget!.damagedAdvice).toContain('If you have another copy of the file, try that one.');
    expect(tooDamagedSentence).toContain('If you have another copy of the file, try that one.');
    const texts = [...notes, ...Object.values(tool.widget!.noSmaller!), tool.widget!.damagedAdvice!, tool.widget!.unsupportedAdvice!, ...Object.values(tool.pages[0]!)];
    for (const text of texts) {
      expect(text).not.toContain('!');
      // No page says "unlock" (the owner's decision of 22 Nov 2026), and nothing promises every file can be repaired.
      expect(String(text)).not.toMatch(/unlock/i);
      expect(String(text)).not.toMatch(/\bany (damaged )?file\b|\bevery (damaged )?file\b|100%/i);
    }
  });
});

describe('Fill a form', () => {
  const tool = tools.find((each) => each.id === 'fill-pdf-form')!;

  it('is the first Phase 2 row of "Edit and sign", right after Sign PDF, taking one PDF with no options', () => {
    expect(tool).toMatchObject({ group: 'edit', runsIn: 'browser', phase: 2, accepts: ['application/pdf'] });
    expect(tool.related).toEqual(['sign-pdf', 'flatten-pdf', 'merge-pdf', 'compress-pdf', 'protect-pdf']);
    const ids = tools.map((each) => each.id);
    expect(ids.indexOf('fill-pdf-form')).toBe(ids.indexOf('sign-pdf') + 1);
    expect(tool.pages).toEqual([
      {
        slug: 'fill-pdf-form',
        name: 'Fill a form',
        summary: "Type into a PDF form's fields, tick its boxes and pick its choices.",
        title: 'Fill in a PDF form in your browser - PDFkaro',
        description: 'Fill in a PDF form: type answers, tick boxes and pick choices, and keep the form working. The file stays on your device and is not uploaded.',
        heading: 'Fill in a PDF form',
        sentence: 'Type into the fields of a PDF form, tick its boxes and pick its choices. Your file stays on your device.',
      },
    ]);
    expect(tool.pages[0]!.title.length).toBeLessThan(60);
    expect(tool.pages[0]!.description.length).toBeLessThan(155);
    expect(tool.widget?.options).toBeUndefined();
    for (const slug of tool.related) expect(tools.some((each) => each.pages.some((page) => page.slug === slug))).toBe(true);
  });

  it('has the widget words of the design: one file, the form words, each turned-away reason’s advice and two notes', () => {
    expect(tool.widget).toMatchObject({
      items: 'files',
      itemControls: false,
      multiple: false,
      minFiles: 1,
      outputSuffix: 'filled',
      outputs: 'one',
      resultPages: 'input',
      actionLabel: 'Fill in and download',
      writingLabel: 'Writing the filled-in form',
      doneHeading: 'Your filled-in form is ready',
      failedHeading: 'The form was not filled in.',
      tooFewFiles: 'Choose a PDF form to fill in.',
      memoryAdvice: 'Try on a computer.',
      unsupportedHeading: 'cannot be filled in by this tool.',
    });
    const form = tool.widget!.formFields!;
    expect(form.listHeading).toBe('Fields in this form');
    expect(form.plainAsciiNoQuotes).toContain('apostrophe');
    expect(form.noFields).toEqual({ heading: 'has no form fields to fill.', advice: 'This tool fills in the fields a form already has. It cannot add new ones.' });
    expect(form.turnedAway['too-many-fields']).toContain('2,000');
    expect(form.turnedAway['too-large-to-check']).toBe('This form is too large for this tool to check. Open it in a PDF reader to fill it in.');
    expect(form.turnedAway['xfa-only']).toContain('XFA');
    expect(tool.widget!.resultNotes).toHaveLength(2);
  });

  it('names filling in a form in the "Edit and sign" hub words, under 155 characters', () => {
    const hub = groups.find((each) => each.id === 'edit')!;
    expect(hub.description).toContain('fill in a form');
    expect(hub.description.length).toBeLessThan(155);
    expect(hub.sentence).toContain('fill in its form');
    expect(hub.claimsDevice).toBe(true);
  });
});

describe('Edit PDF', () => {
  const tool = tools.find((each) => each.id === 'edit-pdf')!;
  const placement = tool.widget!.options![0]! as PlacementOption;

  it('is the fifth row of "Edit and sign", right after Fill a form, a browser tool of phase 2 taking one PDF', () => {
    expect(tools.filter((each) => each.group === 'edit').map((each) => each.id)).toEqual(['add-page-numbers', 'watermark-pdf', 'sign-pdf', 'fill-pdf-form', 'edit-pdf', 'edit-metadata', 'header-footer', 'bates-numbering', 'edit-bookmarks']);
    expect(tool).toMatchObject({ runsIn: 'browser', phase: 2, accepts: ['application/pdf'] });
    expect(tool.widget).toMatchObject({ multiple: false, minFiles: 1, items: 'files', itemControls: false, outputs: 'one', outputSuffix: 'edited', resultPages: 'input' });
    expect(tool.pages.map((page) => page.slug)).toEqual(['edit-pdf']);
  });

  it('has the words of its design, saying "rectangles" and never "boxes" in the summary, sentence, description and hub words', () => {
    const page = tool.pages[0]!;
    expect(page).toMatchObject({ name: 'Edit PDF', title: 'Edit a PDF in your browser - PDFkaro', heading: 'Edit a PDF' });
    expect(page.sentence).toBe("Add text, rectangles, lines, highlights and whiteout on top of a PDF's pages. Your file stays on your device.");
    const hub = groups.find((each) => each.id === 'edit')!;
    for (const words of [page.summary, page.sentence, page.description, hub.description, hub.sentence]) {
      expect(words).toContain('rectangles');
      expect(words).not.toMatch(/\bbox(es)?\b/);
    }
    // The hub's words name the details and bookmark tools too (add-details-tools).
    expect(hub.description).toBe('Add page numbers, a header, a signature, text or rectangles to a PDF, fill in a form or edit its bookmarks. The file is not uploaded.');
    expect(hub.sentence).toBe('Tools that add page numbers, a header, a watermark, a signature, text or rectangles to a PDF, fill in its form, or change its details and bookmarks.');
    expect(page.description.length).toBeLessThan(155);
    expect(page.title.length).toBeLessThan(60);
  });

  it('offers one placement of five kinds, Text first, the whiteout note on whiteout alone, and the rules of its design', () => {
    expect(tool.widget!.options).toHaveLength(1);
    expect(placement).toMatchObject({ kind: 'placement', key: 'places', contentsKey: 'items', kindLabel: 'What to add', label: 'What to add to the pages', addLabel: 'Add to this page', emptySentence: 'Add something to a page first.', itemName: 'item', itemsName: 'items', itemWithArticle: 'an item' });
    expect(placement.hint.endsWith('Whiteout hides what is under it from view but does not remove it from the file.')).toBe(true);
    expect(placement.kinds!.map((kind) => [kind.value, kind.option])).toEqual([['text', 'Text'], ['rectangle', 'Rectangle'], ['line', 'Line'], ['highlight', 'Highlight'], ['whiteout', 'Whiteout']]);
    expect(placement.kinds!.filter((kind) => kind.note).map((kind) => [kind.value, kind.note])).toEqual([
      ['whiteout', 'Whiteout only hides what is under it. The words stay in the file and can still be found or copied. Do not use it to hide private details.'],
    ]);
    expect(placement.kinds!.filter((kind) => kind.text).map((kind) => kind.value)).toEqual(['text']);
    const rule = placementRule('edit-pdf', 'places')!;
    expect(rule).toMatchObject({ maxItems: 100, minSide: 6, keepShape: false });
    expect(rule.kinds!.text!.text).toEqual({ maxLength: 200, characters: 'standard-font' });
  });

  it('puts the whiteout note first among the result notes', () => {
    const [first, second, third] = tool.widget!.resultNotes;
    expect(first).toMatch(/^What is under a whiteout stays in the new file, and anyone who has the file can get it back/);
    expect(first).toContain('Links, form fields with their values, and notes are not covered');
    expect(second).toBe("The items are drawn on the pages. The PDF's own text is not changed.");
    // Stored thumbnails go with what does not stay the same (stage 2, UX).
    expect(third).toContain('Stored page thumbnails were removed from the pages with items.');
    expect(first).not.toContain('thumbnail');
  });
});

describe('Flatten PDF', () => {
  const tool = tools.find((each) => each.id === 'flatten-pdf')!;

  it('is the fifth row of "Make smaller and fix", right after Repair PDF, taking one PDF with no options', () => {
    expect(tool).toMatchObject({ group: 'smaller', runsIn: 'browser', phase: 2, accepts: ['application/pdf'] });
    expect(tool.related).toEqual(['compress-pdf', 'merge-pdf', 'sign-pdf', 'protect-pdf', 'repair-pdf']);
    const ids = tools.map((each) => each.id);
    expect(ids.indexOf('flatten-pdf')).toBe(ids.indexOf('repair-pdf') + 1);
    expect(tool.pages).toEqual([
      {
        slug: 'flatten-pdf',
        name: 'Flatten PDF',
        summary: 'Make form fields and comments a fixed part of the page, so they can no longer be filled in or edited.',
        title: 'Flatten a PDF in your browser - PDFkaro',
        description: 'Make form fields and comments part of the page, so they can no longer be filled in or edited. The file stays on your device and is not uploaded.',
        heading: 'Flatten a PDF',
        sentence: 'Make form fields and comments a fixed part of the page, so they can no longer be filled in or edited. Your file stays on your device.',
      },
    ]);
    const page = tool.pages[0]!;
    expect(page.title.length).toBeLessThan(60);
    expect(page.description.length).toBeLessThan(155);
    expect(tool.widget?.options).toBeUndefined();
  });

  it('has the widget words of the design: its own heading for a file it turns away, no new file, and two notes', () => {
    expect(tool.widget).toMatchObject({
      items: 'files',
      itemControls: false,
      multiple: false,
      minFiles: 1,
      outputSuffix: 'flattened',
      outputs: 'one',
      resultPages: 'input',
      actionLabel: 'Flatten and download',
      writingLabel: 'Writing the flattened file',
      doneHeading: 'Your flattened file is ready',
      failedHeading: 'The file was not flattened.',
      tooFewFiles: 'Choose a PDF file to flatten.',
      memoryAdvice: 'Try on a computer.',
      unsupportedHeading: 'cannot be flattened by this tool.',
      noSmaller: {
        heading: 'There is nothing to flatten in this file.',
        advice: 'No new file was made. It has no form fields, and no comments with a drawing of their own. This tool does not flatten links, bookmarks or attached files.',
      },
    });
    expect(tool.widget?.unsupportedAdvice).toMatch(/print it to a new PDF instead\.$/);
    const notes = tool.widget!.resultNotes;
    expect(notes).toHaveLength(2);
    expect(notes[0]).toMatch(/as they look when printed/);
    expect(notes[0]).toMatch(/Comments with no drawing of their own keep their words/);
    expect(notes[0]).toMatch(/can still be found and copied/);
    expect(notes[0]).toMatch(/Redaction marks not yet applied are kept as marks, and nothing under them is removed\./);
    // The turned-away words claim nothing about the file, as a file too large to check is turned away with them too.
    expect(tool.widget?.unsupportedAdvice).toMatch(/or the file may be too large to check/);
    expect(notes[1]).toMatch(/A digital signature is removed; only its look is kept\./);
    expect(notes[1]).toMatch(/no password and no restrictions/);
    const texts = [...notes, ...Object.values(tool.widget!.noSmaller!), tool.widget!.unsupportedAdvice!, tool.widget!.unsupportedHeading!, ...Object.values(tool.pages[0]!)];
    for (const text of texts) {
      expect(text).not.toContain('!');
      expect(String(text)).not.toMatch(/unlock|seamless|effortless|powerful|100%/i);
      // "comments" throughout; "notes" only for sticky notes, which these words do not name.
      expect(String(text)).not.toMatch(/\bnotes?\b/i);
    }
  });

  it('names flattening in its hub, with a description under 155 characters', () => {
    const hub = groups.find((group) => group.id === 'smaller')!;
    expect(hub.description).toBe('Make a PDF smaller, grey, repaired or flattened, in your browser. The file stays on your device and is not uploaded.');
    expect(hub.description.length).toBeLessThan(155);
    expect(hub.sentence).toMatch(/flatten its forms and comments\.$/);
  });
});

/**
 * What is wrong with a tool's size target: every page of a tool whose words declare one has a preset naming a key of
 * `sizeTargets`, whose label is in the page's heading, sentence, title and main button; no other tool's page sets
 * `target`. Run on every tool, and on entries made wrong on purpose so each check is seen to fail.
 */
function sizeTargetProblems(tool: Pick<Tool, 'id' | 'pages' | 'widget'>): string[] {
  const problems: string[] = [];
  for (const page of tool.pages) {
    const named = page.preset && Object.hasOwn(page.preset, 'target') ? page.preset.target : undefined;
    if (!tool.widget?.sizeTarget) {
      if (named !== undefined) problems.push(`${page.slug}: sets target, but the tool has no size target`);
      continue;
    }
    const target = typeof named === 'string' && Object.hasOwn(sizeTargets, named) ? sizeTargets[named as SizeTargetKey] : undefined;
    if (!target) {
      problems.push(`${page.slug}: the preset names no known target`);
      continue;
    }
    const button = pageWords(tool as Tool, page)?.actionLabel ?? '';
    for (const [name, words] of [['heading', page.heading], ['sentence', page.sentence], ['title', page.title], ['main button', button]] as const) {
      if (!words.includes(target.label)) problems.push(`${page.slug}: the ${name} does not name ${target.label}`);
    }
  }
  return problems;
}

describe('size targets', () => {
  const target = tools.find((each) => each.id === 'compress-to-target')!;
  const compress = tools.find((each) => each.id === 'compress-pdf')!;
  const withPage = (change: Partial<Tool['pages'][number]>, index = 2): Tool => ({
    ...target,
    pages: target.pages.map((page, at) => (at === index ? { ...page, ...change } : page)),
  });

  it('are sound for every tool', () => {
    for (const each of tools) expect(sizeTargetProblems(each), each.id).toEqual([]);
  });

  it('are written once, in thousands, with their labels and the labels in 1024s', () => {
    expect(Object.entries(sizeTargets)).toEqual([
      ['100kb', { bytes: 100_000, label: '100 KB', binary: 102_400 }],
      ['200kb', { bytes: 200_000, label: '200 KB', binary: 204_800 }],
      ['500kb', { bytes: 500_000, label: '500 KB', binary: 512_000 }],
      ['1mb', { bytes: 1_000_000, label: '1 MB', binary: 1_048_576 }],
      ['2mb', { bytes: 2_000_000, label: '2 MB', binary: 2_097_152 }],
    ]);
  });

  it('fail, naming the page, when a page has no target or an unknown one', () => {
    expect(sizeTargetProblems(withPage({ preset: undefined }))).toEqual(['compress-pdf-to-500kb: the preset names no known target']);
    expect(sizeTargetProblems(withPage({ preset: { target: '300kb' } }))).toEqual(['compress-pdf-to-500kb: the preset names no known target']);
    expect(sizeTargetProblems(withPage({ preset: { target: '__proto__' } }))).toEqual(['compress-pdf-to-500kb: the preset names no known target']);
  });

  it('fail when a tool without a size target has a page that sets target', () => {
    const page = { ...compress.pages[0]!, preset: { target: '200kb' } };
    expect(sizeTargetProblems({ ...compress, pages: [page] })).toEqual(['compress-pdf: sets target, but the tool has no size target']);
  });

  it('fail when the heading, sentence, title or main button lacks the label', () => {
    expect(sizeTargetProblems(withPage({ heading: 'Compress a PDF' }))).toEqual(['compress-pdf-to-500kb: the heading does not name 500 KB']);
    expect(sizeTargetProblems(withPage({ sentence: 'Make a PDF smaller. Your file stays on your device.' }))).toEqual(['compress-pdf-to-500kb: the sentence does not name 500 KB']);
    expect(sizeTargetProblems(withPage({ title: 'Compress a PDF in your browser - PDFkaro' }))).toEqual(['compress-pdf-to-500kb: the title does not name 500 KB']);
    expect(sizeTargetProblems(withPage({ words: { actionLabel: 'Compress and download' } }))).toEqual(['compress-pdf-to-500kb: the main button does not name 500 KB']);
    // A label of another page is not this page's label.
    expect(sizeTargetProblems(withPage({ heading: 'Compress a PDF to 200 KB' }))).toEqual(['compress-pdf-to-500kb: the heading does not name 500 KB']);
  });
});

describe('Remove a password (Unlock PDF)', () => {
  const tool = tools.find((each) => each.id === 'unlock-pdf')!;

  it('is the second row of "Protect", right after Protect with a password, taking one PDF, at the catalogue\'s address', () => {
    expect(tool).toMatchObject({ group: 'protect', runsIn: 'browser', phase: 1, accepts: ['application/pdf'] });
    expect(tool.related).toEqual(['protect-pdf', 'compress-pdf', 'merge-pdf', 'split-pdf', 'extract-pdf-pages']);
    const ids = tools.map((each) => each.id);
    expect(ids.indexOf('unlock-pdf')).toBe(ids.indexOf('protect-pdf') + 1);
    expect(tool.pages).toEqual([
      {
        slug: 'unlock-pdf',
        name: 'Remove a password',
        summary: 'Remove print and edit restrictions from a PDF, and its password if you know it.',
        title: 'Remove a password from a PDF in your browser - PDFkaro',
        description: 'Remove print and edit restrictions from a PDF, and its password if you know it. The file and the password are not uploaded.',
        heading: 'Remove a password from a PDF',
        sentence: 'Remove print and edit restrictions from a PDF, and its password if you know it. Your file stays on your device. This site does not upload your file or the password.',
      },
    ]);
    expect(tool.widget?.options).toBeUndefined();
    expect(tool.pages[0]!.preset).toBeUndefined();
  });

  it('has the widget words of the design, with the words for no new file and for a file it cannot read', () => {
    expect(tool.widget).toMatchObject({
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      items: 'files',
      itemControls: false,
      multiple: false,
      minFiles: 1,
      tooFewFiles: 'Choose a PDF file.',
      actionLabel: 'Remove protection and download',
      writingLabel: 'Writing the unprotected file',
      doneHeading: 'Your unprotected file is ready',
      failedHeading: 'The protection was not removed.',
      outputSuffix: 'unprotected',
      outputs: 'one',
      resultPages: 'input',
      memoryAdvice: 'Try on a computer.',
      unsupportedAdvice: 'It is protected in a way this tool cannot remove, such as with a certificate. Ask whoever sent it for a copy without this protection.',
      noSmaller: {
        heading: 'This file has no password or restrictions.',
        advice: 'There was nothing to remove, so no new file was made. You can use your file as it is.',
      },
    });
    expect(tool.widget!.resultNotes).toEqual([
      'The file now opens without a password, and its print, copy and edit restrictions are removed. Anyone who has this copy can open it.',
      'Pages, text, links, form fields, bookmarks and attached files are kept. Earlier saved versions stored inside the file are not, and a digital signature will no longer be valid.',
    ]);
  });

  it('says "unlock" nowhere but its id and address, by the owner\'s decision of 22 Nov 2026', () => {
    const { id, pages, ...rest } = tool;
    const { slug, ...pageWords } = pages[0]!;
    expect(id).toBe('unlock-pdf');
    expect(slug).toBe('unlock-pdf');
    expect(JSON.stringify({ rest, pageWords })).not.toMatch(/unlock/i);
    expect(tool.pages[0]!.title.length).toBeLessThan(60);
    expect(tool.pages[0]!.description.length).toBeLessThan(155);
  });
});

describe('PDF to JPG and PDF to PNG', () => {
  const tool = tools.find((each) => each.id === 'pdf-to-images')!;

  it('is one tool with two pages under Convert from PDF, taking one PDF, after Flatten PDF, each page setting its format', () => {
    expect(tool).toMatchObject({ group: 'from-pdf', runsIn: 'browser', phase: 1, accepts: ['application/pdf'] });
    const ids = tools.map((each) => each.id);
    // The first entry of the next group, after Scan to PDF, the catalogue's last row of "Convert to PDF"
    // (add-picture-tools), which follows Text and Markdown to PDF (add-text-tools), then WebP and TIFF to PDF.
    expect(ids.indexOf('pdf-to-images')).toBe(ids.indexOf('scan-to-pdf') + 1);
    expect(ids.indexOf('scan-to-pdf')).toBe(ids.indexOf('text-to-pdf') + 1);
    // The four Office and web page converters come between them (add-office-to-pdf).
    expect(ids.slice(ids.indexOf('webp-tiff-to-pdf') + 1, ids.indexOf('text-to-pdf'))).toEqual(['word-to-pdf', 'excel-to-pdf', 'powerpoint-to-pdf', 'web-page-to-pdf']);
    expect(ids.indexOf('webp-tiff-to-pdf')).toBe(ids.indexOf('flatten-pdf') + 1);
    expect(tool.pages.map(({ slug, name, preset }) => ({ slug, name, preset }))).toEqual([
      { slug: 'pdf-to-jpg', name: 'PDF to JPG', preset: { format: 'jpg' } },
      { slug: 'pdf-to-png', name: 'PDF to PNG', preset: { format: 'png' } },
    ]);
    for (const page of tool.pages) expect(page.accepts).toBeUndefined();
  });

  it('gives each page the title, heading, sentence and description of the design', () => {
    expect(tool.pages.map(({ title, heading, sentence, description }) => ({ title, heading, sentence, description }))).toEqual([
      {
        title: 'Convert PDF to JPG in your browser - PDFkaro',
        heading: 'Convert PDF to JPG',
        sentence: 'Turn each page of a PDF into a JPG picture. Your file stays on your device.',
        description: 'Turn each page of a PDF into a JPG picture. The file stays on your device and is not uploaded.',
      },
      {
        title: 'Convert PDF to PNG in your browser - PDFkaro',
        heading: 'Convert PDF to PNG',
        sentence: 'Turn each page of a PDF into a PNG picture. Your file stays on your device.',
        description: 'Turn each page of a PDF into a PNG picture. The file stays on your device and is not uploaded.',
      },
    ]);
  });

  it('has the shared widget words of the design: one file listed as a row, several outputs as a zip of pages', () => {
    expect(tool.widget).toMatchObject({
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      items: 'files',
      itemControls: false,
      multiple: false,
      minFiles: 1,
      tooFewFiles: 'Choose a PDF file to convert.',
      outputs: 'several',
      partSuffix: 'page',
      outputSuffix: '',
      resultPages: 'none',
      writingLabel: 'Writing the zip',
      doneHeading: 'Your download is ready',
      failedHeading: 'The conversion did not finish.',
      memoryAdvice: 'Try on a computer, or split the file first and convert the parts.',
      zipLimitAdvice: 'Split the file first, then convert the parts.',
    });
  });

  it("gives each page its own button, result notes and extension, merged over the tool's words", () => {
    const [jpg, png] = tool.pages.map((page) => pageWords(tool, page)!);
    expect(jpg).toMatchObject({ actionLabel: 'Convert to JPG and download', outputExtension: 'jpg', partSuffix: 'page', writingLabel: 'Writing the zip' });
    expect(jpg!.resultNotes).toEqual(['Each page is a JPG picture at 150 pixels to the inch. The PDF itself was not changed.']);
    expect(png).toMatchObject({ actionLabel: 'Convert to PNG and download', outputExtension: 'png', partSuffix: 'page' });
    expect(png!.resultNotes).toEqual(['Each page is a PNG picture at 150 pixels to the inch, without loss. The PDF itself was not changed.']);
  });

  it('links each page to the other and to the tools of the design, never to itself', () => {
    const [jpg, png] = tool.pages;
    expect(relatedItems(tools, tool, '/', jpg).map((item) => item.href)).toEqual(['/pdf-to-png', '/jpg-to-pdf', '/extract-pdf-pages', '/compress-pdf', '/split-pdf']);
    expect(relatedItems(tools, tool, '/', png).map((item) => item.href)).toEqual(['/pdf-to-jpg', '/jpg-to-pdf', '/extract-pdf-pages', '/compress-pdf', '/split-pdf']);
  });

  it('leaves every other tool and page without page words or an output extension, so their outputs stay PDFs', () => {
    for (const each of tools) {
      if (each.id === 'pdf-to-images') continue;
      // PDF to text gives text: its one extension is the tool's own, not a page's (add-pdf-to-text).
      if (each.id === 'pdf-to-text') {
        expect(each.widget?.outputExtension).toBe('txt');
        for (const page of each.pages) expect(page.words).toBeUndefined();
        continue;
      }
      // PDF to Markdown gives Markdown, and the two tools that show a report give it as text (add-text-tools).
      if (['pdf-to-markdown', 'pdf-info', 'compare-pdf'].includes(each.id)) {
        expect(each.widget?.outputExtension).toBe(each.id === 'pdf-to-markdown' ? 'md' : 'txt');
        for (const page of each.pages) expect(page.words).toBeUndefined();
        continue;
      }
      // PDF to Word, Excel and PowerPoint give that program's own kind (add-pdf-to-office).
      if (['pdf-to-word', 'pdf-to-excel', 'pdf-to-powerpoint'].includes(each.id)) {
        expect(each.widget?.outputExtension).toBe({ 'pdf-to-word': 'docx', 'pdf-to-excel': 'xlsx', 'pdf-to-powerpoint': 'pptx' }[each.id]);
        for (const page of each.pages) expect(page.words).toBeUndefined();
        continue;
      }
      // Extract images gives pictures of two kinds, each named by what it holds (add-extract-images, design decision 11).
      if (each.id === 'extract-images') {
        expect(each.widget?.outputExtension).toBe('picture');
        for (const page of each.pages) expect(page.words).toBeUndefined();
        continue;
      }
      expect(each.widget?.outputExtension).toBeUndefined();
      for (const page of each.pages) {
        // Compress to a target size's pages name only their own main button, and still give PDFs.
        if (each.id === 'compress-to-target') {
          expect(Object.keys(page.words ?? {})).toEqual(['actionLabel']);
          continue;
        }
        // Markdown to PDF names its own picker, its own words for no file and its own result notes, and still gives a PDF.
        if (page.slug === 'markdown-to-pdf') {
          expect(Object.keys(page.words ?? {})).toEqual(['pickerLabel', 'tooFewFiles', 'resultNotes']);
          continue;
        }
        expect(page.words).toBeUndefined();
        expect(pageWords(each, page)).toEqual(each.widget);
      }
    }
  });
});

describe('PDF to text (add-pdf-to-text)', () => {
  const tool = tools.find((each) => each.id === 'pdf-to-text')!;

  it('is one tool with one page under Convert from PDF, taking one PDF, right after PDF to JPG and PDF to PNG, in phase 2', () => {
    expect(tool).toMatchObject({ group: 'from-pdf', runsIn: 'browser', phase: 2, accepts: ['application/pdf'] });
    const ids = tools.map((each) => each.id);
    expect(ids.indexOf('pdf-to-text')).toBe(ids.indexOf('pdf-to-images') + 1);
    expect(tool.pages).toHaveLength(1);
    expect(tool.pages[0]).toEqual({
      slug: 'pdf-to-text',
      name: 'PDF to text',
      summary: 'Copy the text of a PDF into a plain text file.',
      title: 'Convert PDF to text in your browser - PDFkaro',
      description: 'Copy the text of a PDF into a plain text file. The file stays on your device and is not uploaded.',
      heading: 'Convert PDF to text',
      sentence: 'Copy the text of a PDF into a plain text file. Your file stays on your device.',
    });
    expect(tool.pages[0]!.title.length).toBeLessThan(60);
    expect(tool.pages[0]!.description.length).toBeLessThan(155);
  });

  it('has the widget words of the design: one file, one text file, no options', () => {
    expect(tool.widget).toMatchObject({
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Convert to text and download',
      writingLabel: 'Writing the text file',
      doneHeading: 'Your text file is ready',
      failedHeading: 'The conversion did not finish.',
      tooFewFiles: 'Choose a PDF file to convert.',
      outputSuffix: '',
      outputExtension: 'txt',
      minFiles: 1,
      multiple: false,
      resultPages: 'none',
      memoryAdvice: 'Try on a computer, or split the file first and convert the parts.',
      outputTooLarge: { problem: 'This file has too much text to copy', advice: 'Use Split PDF first, then convert the parts.' },
      items: 'files',
      itemControls: false,
      outputs: 'one',
      noSmaller: {
        heading: 'No text was found in this file.',
        advice: 'A scan or a photo of pages holds pictures of words, not text. Text in Chinese, Japanese or Korean in some files cannot be read by this tool either.',
      },
    });
    expect(tool.widget!.options).toBeUndefined();
    expect(tool.widget!.resultNotes).toEqual([
      'The PDF itself was not changed.',
      'A page that is a scan or a picture has no text to copy, so the file has only the line with its page number.',
      'Letters in Hindi, Telugu, Arabic and other scripts with joined letters may be missing (each shown as the replacement mark �) or out of order. Check the text before you use it.',
      'A line “Some text on page 3 may be missing” means this tool may not have read all the text on that page, often Chinese, Japanese or Korean.',
    ]);
  });

  it('never says that all of the text was copied', () => {
    const words = JSON.stringify(tool.widget);
    expect(words).not.toMatch(/\ball (of )?(the |its )?text (is|was|has been) (copied|read)|\bevery word\b|\bcomplete\b/i);
  });

  it('shows six related links, to published tools only, never to itself', () => {
    const items = relatedItems(tools, tool, '/', tool.pages[0]!).map((item) => item.href);
    expect(items).toEqual(['/pdf-to-jpg', '/pdf-to-png', '/extract-pdf-pages', '/split-pdf', '/ocr-pdf', '/pdf-to-word']);
  });

  it('is listed on the Convert from PDF hub after PDF to JPG and PDF to PNG, before Extract images, whose words now name the pictures inside a PDF too, still under the limits', () => {
    const hub = hubPages(groups, tools, tools, '/').find((each) => each.slug === 'convert-from-pdf')!;
    expect(hub.items.map((item) => item.name)).toEqual(['PDF to JPG', 'PDF to PNG', 'PDF to text', 'Extract images', 'PDF to Word', 'PDF to Excel', 'PDF to PowerPoint', 'PDF to Markdown']);
    expect(hub.title).toBe('Convert a PDF to Word, Excel or pictures - PDFkaro');
    expect(hub.sentence).toBe('Tools that turn a PDF into a Word document, an Excel workbook or PowerPoint slides, turn its pages into JPG or PNG pictures, copy out its text, as plain text or Markdown, or save the pictures inside it.');
    expect(hub.description).toBe(
      'Turn a PDF into Word, Excel, PowerPoint, pictures or text, in your browser. The file stays on your device and is not uploaded.',
    );
    expect(hub.title.length).toBeLessThan(60);
    expect(hub.description.length).toBeLessThan(155);
  });
});

describe('Extract images (add-extract-images)', () => {
  const tool = tools.find((each) => each.id === 'extract-images')!;

  it('is one tool with one page under Convert from PDF, taking one PDF, right after PDF to text, in phase 2', () => {
    expect(tool).toMatchObject({ group: 'from-pdf', runsIn: 'browser', phase: 2, accepts: ['application/pdf'] });
    const ids = tools.map((each) => each.id);
    expect(ids.indexOf('extract-images')).toBe(ids.indexOf('pdf-to-text') + 1);
    expect(tool.pages).toEqual([
      {
        slug: 'extract-images-from-pdf',
        name: 'Extract images',
        summary: 'Save the pictures inside a PDF as JPG and PNG files.',
        title: 'Extract images from a PDF in your browser - PDFkaro',
        description: 'Save the pictures inside a PDF as JPG and PNG files. The file stays on your device and is not uploaded.',
        heading: 'Extract images from a PDF',
        sentence: 'Save the pictures inside a PDF as JPG and PNG files. Your file stays on your device.',
      },
    ]);
    expect(tool.pages[0]!.title.length).toBeLessThan(60);
    expect(tool.pages[0]!.description.length).toBeLessThan(155);
  });

  it('has the widget words of design decision 1: one file, pictures of two kinds, several outputs zipped, no options', () => {
    expect(tool.widget).toMatchObject({
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'Extract images and download',
      writingLabel: 'Writing the zip',
      doneHeading: 'Your download is ready',
      failedHeading: 'The pictures could not be copied out.',
      tooFewFiles: 'Choose a PDF file to extract images from.',
      outputSuffix: '',
      outputExtension: 'picture',
      partSuffix: 'picture',
      minFiles: 1,
      multiple: false,
      resultPages: 'none',
      memoryAdvice: 'Try on a computer, or split the file first and extract images from the parts.',
      zipLimitAdvice: 'Split the file first, then extract images from the parts.',
      outputTooLarge: { problem: 'This file has too much in it to copy its pictures out', advice: 'Use Split PDF first, then extract images from the parts.' },
      items: 'files',
      itemControls: false,
      outputs: 'several',
      noSmaller: {
        heading: 'No pictures could be copied out of this file.',
        advice: 'Text and drawn shapes are not pictures, and some kinds of picture cannot be copied out (listed below). PDF to JPG can make a picture of each whole page.',
      },
    });
    expect(tool.widget!.options).toBeUndefined();
    expect(tool.widget!.resultNotes).toEqual([
      'The pictures hold the same picture data as in the PDF: JPGs without camera details, other pictures as PNG without loss. Neither keeps a colour profile. The PDF itself was not changed.',
      'Each picture comes out once and whole, at its stored size, possibly sideways. That includes parts a page hides: outside a crop, under a box or a redaction mark not yet applied, or in a hidden layer. Where a page’s drawing could not be read, every picture the page lists comes out, even one it may not show.',
      'Some kinds of pictures are not copied out. The list is below the tool.',
      'Transparency is not kept: see-through parts may show black, white or whatever the file stores there, which can be part of the picture the PDF hides.',
    ]);
  });

  it('never says that every picture was copied out', () => {
    const words = JSON.stringify(tool.widget);
    expect(words).not.toMatch(/\b(all|every) (of )?(the |its )?pictures? (is|are|was|were|has been|have been) (copied|found)|\bcomplete\b/i);
  });

  it('shows six related links, to published tools only, never to itself', () => {
    const items = relatedItems(tools, tool, '/', tool.pages[0]!).map((item) => item.href);
    expect(items).toEqual(['/pdf-to-jpg', '/pdf-to-png', '/pdf-to-text', '/extract-pdf-pages', '/compress-pdf', '/jpg-to-pdf']);
  });
});

describe('the words for an output past what a tool makes at once', () => {
  it('are given by every tool whose engine can stop with OutputTooLarge, PDF to text among them', () => {
    for (const each of tools.filter((tool) => tool.runsIn === 'browser')) {
      const own = readFileSync(`src/engines/tools/${each.id}.ts`, 'utf8');
      // The shared text file stops with it too, for every tool that writes through it (page-text.ts, add-text-tools).
      const source = /from '\.\.\/page-text'/.test(own) ? own + readFileSync('src/engines/page-text.ts', 'utf8') : own;
      if (/\bOutputTooLarge\b/.test(source)) {
        expect(each.widget?.outputTooLarge?.problem, each.id).toMatch(/^[A-Z][^.!]+[^.]$/);
        expect(each.widget?.outputTooLarge?.advice, each.id).toMatch(/^[A-Z][^!]+\.$/);
      }
    }
    expect(readFileSync('src/engines/page-text.ts', 'utf8')).toMatch(/\bnew OutputTooLarge\(/);
    expect(readFileSync('src/engines/tools/pdf-to-text.ts', 'utf8')).toMatch(/from '\.\.\/page-text'/);
  });
});

/**
 * The keys a job is sent for what the page's items say (jobOption in src/hooks/useToolRun.ts): every
 * toggle kind's key, the turns, and `order` for pages that move. An option never uses one, so a
 * choice never replaces them.
 */
const itemKeys = new Set([
  ...Object.values(toggleRules).flatMap((rules) => Object.keys(rules.option([]))),
  ...Object.keys(turnRules.option(null, 1)),
  'order',
]);

type Values = Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;
type Texts = Readonly<Record<string, Readonly<Record<string, TextRule>>>>;
type Drawings = Readonly<Record<string, Readonly<Record<string, DrawingRule>>>>;
type Pictures = Readonly<Record<string, Readonly<Record<string, PictureRule>>>>;
type Passwords = Readonly<Record<string, Readonly<Record<string, PasswordRule>>>>;
type Placements = Readonly<Record<string, Readonly<Record<string, PlacementRule>>>>;

/** Keys the worker itself puts beside the options it hands the engine: an option never uses one. */
const workerKeys = new Set(['passwords']);

/** The keys a form tool's job carries (add-form-fields): no option and no page preset of any tool may use one. */
const formKeys = new Set(['answers', 'fieldCount', 'formKey']);

/** A word the widget shows: not empty, and plain (no exclamation mark). */
const plain = (words: string | undefined) => words !== undefined && words.trim() !== '' && !words.includes('!');

/**
 * What is wrong with a tool's options, as plain sentences; none for a tool whose options are sound.
 * Run on every tool, and on entries made wrong on purpose so each check is seen to fail.
 */
function optionProblems(
  tool: Pick<Tool, 'id' | 'pages' | 'widget'>,
  values: Values,
  texts: Texts = optionTexts,
  drawings: Drawings = optionDrawings,
  pictures: Pictures = optionPictures,
  passwords: Passwords = optionPasswords,
  placements: Placements = optionPlacements,
): string[] {
  const options = tool.widget?.options ?? [];
  const problems: string[] = [];
  const keys = options.map((option) => option.key);
  if (new Set(keys).size !== keys.length) problems.push('an option key is used twice');
  for (const option of options) {
    if (option.kind === 'choice') {
      const listed = option.choices.map((choice) => choice.value);
      if (option.legend.trim() === '' || option.legend.includes('!')) problems.push(`${option.key}: the legend is empty or not plain`);
      if (listed.length < 2) problems.push(`${option.key}: fewer than two values`);
      if (new Set(listed).size !== listed.length) problems.push(`${option.key}: a value is listed twice`);
      if (option.choices.some((choice) => choice.label.trim() === '' || choice.label.includes('!'))) problems.push(`${option.key}: a value has no plain label`);
      if (!listed.includes(option.initial)) problems.push(`${option.key}: the starting value is not among the values`);
      const accepted = Object.hasOwn(values, tool.id) && Object.hasOwn(values[tool.id]!, option.key) ? values[tool.id]![option.key]! : undefined;
      if (!accepted || accepted.length !== listed.length || [...accepted].sort().join('\n') !== [...listed].sort().join('\n')) {
        problems.push(`${option.key}: the values are not those of option-values.ts`);
      }
    } else if (option.kind === 'text') {
      problems.push(...textProblems(tool.id, option, texts));
    } else if (option.kind === 'drawing') {
      problems.push(...drawingProblems(tool.id, option, drawings));
    } else if (option.kind === 'picture') {
      problems.push(...pictureProblems(tool.id, option, pictures));
    } else if (option.kind === 'new-password') {
      problems.push(...newPasswordProblems(tool.id, option, passwords));
    } else if (option.kind === 'placement') {
      problems.push(...placementProblems(tool.id, option, placements));
    } else if (option.kind === 'certificate') {
      if (option !== options[0]) problems.push(`${option.key}: a certificate is not the first option, where focus goes`);
      const words = [option.label, option.pickLabel, option.againLabel, option.hint, option.emptySentence, option.passwordSentence, ...Object.values(option.problems), ...Object.values(option.dates).flatMap((each) => [each.heading, each.advice])];
      if (words.some((each) => !plain(each))) problems.push(`${option.key}: some words are empty or not plain`);
      if (Object.values(option.dates).some((each) => !each.advice.includes('{date}'))) problems.push(`${option.key}: a dates notice does not say the day`);
    } else {
      problems.push(`${(option as { key: string }).key}: unknown kind`);
    }
    if (!/^[a-z][a-zA-Z0-9]*$/.test(option.key)) problems.push(`${option.key}: the key is not a plain word`);
    if (itemKeys.has(option.key)) problems.push(`${option.key}: the key is one the page's items send`);
    if (workerKeys.has(option.key)) problems.push(`${option.key}: the key is one the worker sends`);
    if (formKeys.has(option.key)) problems.push(`${option.key}: the key is one a form tool's job carries`);
    for (const page of tool.pages) {
      if (page.preset && Object.hasOwn(page.preset, option.key)) problems.push(`${option.key}: the preset of ${page.slug} uses the key`);
    }
    // A placement's contents key (add-placement-contents) is checked as an option key is: the job carries it beside them.
    if (option.kind === 'placement' && option.contentsKey !== undefined) {
      const contents = option.contentsKey;
      if (!/^[a-z][a-zA-Z0-9]*$/.test(contents)) problems.push(`${contents}: the contents key is not a plain word`);
      if (itemKeys.has(contents)) problems.push(`${contents}: the contents key is one the page's items send`);
      if (workerKeys.has(contents)) problems.push(`${contents}: the contents key is one the worker sends`);
      if (formKeys.has(contents)) problems.push(`${contents}: the contents key is one a form tool's job carries`);
      if (keys.includes(contents)) problems.push(`${contents}: the contents key is used by another option`);
      const shared = options.filter((each) => each.kind === 'placement' && each.contentsKey === contents).length;
      if (shared > 1 && options.find((each) => each.kind === 'placement' && each.contentsKey === contents) === option) problems.push(`${contents}: the contents key is used by another placement`);
      for (const page of tool.pages) {
        if (page.preset && Object.hasOwn(page.preset, contents)) problems.push(`${contents}: the preset of ${page.slug} uses the contents key`);
      }
    }
    // A placement's pictures key (add-placement-pictures) is checked as an option key is: the job carries it beside them.
    if (option.kind === 'placement' && option.picturesKey !== undefined) {
      const pictures = option.picturesKey;
      if (!/^[a-z][a-zA-Z0-9]*$/.test(pictures)) problems.push(`${pictures}: the pictures key is not a plain word`);
      if (itemKeys.has(pictures)) problems.push(`${pictures}: the pictures key is one the page's items send`);
      if (workerKeys.has(pictures)) problems.push(`${pictures}: the pictures key is one the worker sends`);
      if (formKeys.has(pictures)) problems.push(`${pictures}: the pictures key is one a form tool's job carries`);
      if (keys.includes(pictures)) problems.push(`${pictures}: the pictures key is used by another option`);
      if (pictures === option.contentsKey) problems.push(`${pictures}: the pictures key is the contents key`);
      if (options.some((each) => each !== option && each.kind === 'placement' && (each.contentsKey === pictures || each.picturesKey === pictures))) problems.push(`${pictures}: the pictures key is used by another placement`);
      for (const page of tool.pages) {
        if (page.preset && Object.hasOwn(page.preset, pictures)) problems.push(`${pictures}: the preset of ${page.slug} uses the pictures key`);
      }
    }
  }
  // A preset never uses a form key either, whether or not the tool has options.
  for (const page of tool.pages) {
    for (const key of formKeys) if (page.preset && Object.hasOwn(page.preset, key)) problems.push(`${key}: the preset of ${page.slug} uses a form key`);
  }
  problems.push(...conditionProblems(options));
  // A drawing needs a pointer, so it is never first: focus moves to the first option once the file is read,
  // and a keyboard user meets the tool's other ways before it.
  const first = options[0];
  if (first !== undefined && first.kind === 'drawing') problems.push(`${first.key}: the first option is a drawing`);
  // Every accepted-values line belongs to a choice the registry shows, every text line to a text, and every drawing line to a drawing.
  const kindOf = (key: string) => options.find((option) => option.key === key)?.kind;
  if (Object.hasOwn(values, tool.id)) {
    for (const key of Object.keys(values[tool.id]!)) {
      if (kindOf(key) !== 'choice') problems.push(`${key}: in option-values.ts but not an option of the tool`);
    }
  }
  if (Object.hasOwn(texts, tool.id)) {
    for (const key of Object.keys(texts[tool.id]!)) {
      if (kindOf(key) !== 'text') problems.push(`${key}: in optionTexts but not a text of the tool`);
    }
  }
  if (Object.hasOwn(drawings, tool.id)) {
    for (const key of Object.keys(drawings[tool.id] ?? {})) {
      if (kindOf(key) !== 'drawing') problems.push(`${key}: in optionDrawings but not a drawing of the tool`);
    }
  }
  if (Object.hasOwn(pictures, tool.id)) {
    for (const key of Object.keys(pictures[tool.id] ?? {})) {
      if (kindOf(key) !== 'picture') problems.push(`${key}: in optionPictures but not a picture of the tool`);
    }
  }
  if (Object.hasOwn(passwords, tool.id)) {
    for (const key of Object.keys(passwords[tool.id] ?? {})) {
      if (kindOf(key) !== 'new-password') problems.push(`${key}: in optionPasswords but not a new password of the tool`);
    }
  }
  if (Object.hasOwn(placements, tool.id)) {
    for (const key of Object.keys(placements[tool.id] ?? {})) {
      if (kindOf(key) !== 'placement') problems.push(`${key}: in optionPlacements but not a placement of the tool`);
    }
  }
  return problems;
}

/** What is wrong with one placement: its words, and its line in optionPlacements (add-page-placement). */
function placementProblems(toolId: string, option: PlacementOption, placements: Placements): string[] {
  const problems: string[] = [];
  const words: [string, string | undefined, boolean][] = [
    ['label', option.label, true],
    ['hint', option.hint, true],
    ['itemName', option.itemName, true],
    ['itemsName', option.itemsName, true],
    ['addLabel', option.addLabel, true],
    ['emptySentence', option.emptySentence, true],
    ['refusedSentence', option.refusedSentence, false],
    ['itemWithArticle', option.itemWithArticle, true],
    ['kindLabel', option.kindLabel, option.kinds !== undefined],
  ];
  for (const [name, said, needed] of words) {
    if ((needed || said !== undefined) && !plain(said)) problems.push(`${option.key}: the ${name} is empty or not plain`);
  }
  // Kinds (add-placement-contents): words in the registry, each kind's rule in its line, the same set in both.
  if (option.kinds === undefined) {
    if (option.contentsKey !== undefined) problems.push(`${option.key}: a placement with no kinds has a contents key`);
    if (option.kindLabel !== undefined) problems.push(`${option.key}: a placement with no kinds has a kindLabel`);
  } else {
    if (option.contentsKey === undefined) problems.push(`${option.key}: a placement with kinds has no contents key`);
    if (option.kinds.length === 0) problems.push(`${option.key}: kinds is empty`);
    const values = option.kinds.map((kind) => kind.value);
    if (new Set(values).size !== values.length) problems.push(`${option.key}: a kind value is listed twice`);
    for (const kind of option.kinds) {
      if (!/^[a-z]+$/.test(kind.value)) problems.push(`${option.key}: the kind value "${kind.value}" is not a lower-case word`);
      const kindWords: [string, string | undefined, boolean][] = [
        ['name', kind.name, true],
        ['names', kind.names, true],
        ['withArticle', kind.withArticle, true],
        ['option', kind.option, true],
        ['note', kind.note, false],
      ];
      for (const [name, said, needed] of kindWords) {
        if ((needed || said !== undefined) && !plain(said)) problems.push(`${option.key}: the ${kind.value} kind's ${name} is empty or not plain`);
      }
      if (kind.text !== undefined) {
        if (!plain(kind.text.label)) problems.push(`${option.key}: the ${kind.value} kind's text label is empty or not plain`);
        if (!plain(kind.text.hint)) problems.push(`${option.key}: the ${kind.value} kind's text hint is empty or not plain`);
      }
      // A kind that holds a picture (add-placement-pictures): its words plain, and never beside words of its own.
      if (kind.picture !== undefined) {
        if (kind.text !== undefined) problems.push(`${option.key}: the ${kind.value} kind holds both words and a picture`);
        const pictureWords: [string, string | undefined, boolean][] = [
          ['label', kind.picture.label, true],
          ['pick label', kind.picture.pickLabel, true],
          ['again label', kind.picture.againLabel, true],
          ['hint', kind.picture.hint, true],
          ['accepts name', kind.picture.acceptsName, true],
          ['large advice', kind.picture.largeAdvice, false],
        ];
        for (const [name, said, needed] of pictureWords) {
          if ((needed || said !== undefined) && !plain(said)) problems.push(`${option.key}: the ${kind.value} kind's picture ${name} is empty or not plain`);
        }
      }
    }
  }
  // The pictures key is given exactly when a kind holds a picture.
  const pictureKind = (option.kinds ?? []).some((kind) => kind.picture !== undefined);
  if (pictureKind && option.picturesKey === undefined) problems.push(`${option.key}: a placement with a picture kind has no pictures key`);
  if (!pictureKind && option.picturesKey !== undefined) problems.push(`${option.key}: a placement with no picture kind has a pictures key`);
  const rule = placementRule(toolId, option.key, placements);
  if (rule === undefined) {
    problems.push(`${option.key}: no line in optionPlacements`);
    return problems;
  }
  const ruleKinds = rule.kinds === undefined ? [] : Object.keys(rule.kinds);
  const registryKinds = (option.kinds ?? []).map((kind) => kind.value);
  if ((option.kinds === undefined) !== (rule.kinds === undefined) || ruleKinds.length !== registryKinds.length || !registryKinds.every((value) => rule.kinds !== undefined && Object.hasOwn(rule.kinds, value))) {
    problems.push(`${option.key}: the kinds are not those of optionPlacements`);
  }
  for (const kind of option.kinds ?? []) {
    const kindRule = rule.kinds !== undefined && Object.hasOwn(rule.kinds, kind.value) ? rule.kinds[kind.value] : undefined;
    if (kindRule === undefined) continue;
    if ((kind.text !== undefined) !== (kindRule.text !== undefined)) problems.push(`${option.key}: the ${kind.value} kind's text field and its rule's text do not match`);
    const text = kindRule.text;
    if (text !== undefined) {
      if (!Number.isInteger(text.maxLength) || text.maxLength < 1 || text.maxLength > 1000) problems.push(`${option.key}: the ${kind.value} kind's most characters is not a whole number from 1 to 1,000`);
      if (!Object.hasOwn(characterRules, text.characters)) problems.push(`${option.key}: the ${kind.value} kind's character rule is not known`);
      else if (kind.text !== undefined && Object.hasOwn(ruleAdvice, text.characters) && !kind.text.hint.endsWith(ruleAdvice[text.characters])) {
        problems.push(`${option.key}: the ${kind.value} kind's hint does not end with what its rule takes`);
      }
      for (const match of (kind.text?.hint ?? '').matchAll(/(\d[\d,]*)\s+characters?\b/g)) {
        if (Number(match[1]!.replaceAll(',', '')) !== text.maxLength) problems.push(`${option.key}: the ${kind.value} kind's hint names ${match[1]} characters, not the most characters`);
      }
    }
    if (kindRule.text !== undefined && kindRule.picture !== undefined) problems.push(`${option.key}: the ${kind.value} kind's rule holds both a text and a picture`);
    if ((kind.picture !== undefined) !== (kindRule.picture !== undefined)) problems.push(`${option.key}: the ${kind.value} kind's picture field and its rule's picture do not match`);
    if (kindRule.picture !== undefined) {
      for (const problem of pictureRuleProblems(kindRule.picture, kind.picture?.hint ?? '')) problems.push(`${option.key}: the ${kind.value} kind's ${problem}`);
    }
    const start = kindRule.initial;
    if (start !== undefined && !(start.width >= rule.minSide && start.height >= rule.minSide && Number.isFinite(start.width) && Number.isFinite(start.height))) {
      problems.push(`${option.key}: the ${kind.value} kind's starting size is smaller than the smallest side`);
    }
  }
  if (!Number.isInteger(rule.maxItems) || rule.maxItems < 1 || rule.maxItems > maxPlacedItems) problems.push(`${option.key}: the most items is not a whole number from 1 to 1,000`);
  if (!(rule.minSide >= 1 && rule.minSide <= 144)) problems.push(`${option.key}: the smallest side is not from 1 to 144 points`);
  if (!(rule.initial.width >= rule.minSide && rule.initial.height >= rule.minSide && Number.isFinite(rule.initial.width) && Number.isFinite(rule.initial.height))) {
    problems.push(`${option.key}: the starting size is smaller than the smallest side`);
  }
  if (typeof rule.keepShape !== 'boolean') problems.push(`${option.key}: keepShape is not true or false`);
  return problems;
}

/**
 * What is wrong with a tool that has a placement: it takes one PDF, and its engine leaves its thumbnails to PDF.js,
 * whose set every PDF page already fetches after every pick, so the preview adds no request (`thumbnails` is the
 * engine's own value). None for a tool with no placement.
 */
function placementToolProblems(tool: Pick<Tool, 'accepts' | 'widget'>, thumbnails: 'picture' | undefined): string[] {
  if (!tool.widget?.options?.some((option) => option.kind === 'placement')) return [];
  const problems: string[] = [];
  if (tool.accepts.length !== 1 || tool.accepts[0] !== 'application/pdf') problems.push('a tool with a placement must accept PDF only');
  if (tool.widget.multiple || tool.widget.minFiles !== 1) problems.push('a tool with a placement must take one file');
  if (thumbnails !== undefined) problems.push('a tool with a placement must leave its thumbnails to PDF.js');
  return problems;
}

/** What is wrong with one new password: its words, and its line in optionPasswords. */
function newPasswordProblems(toolId: string, option: NewPasswordOption, passwords: Passwords): string[] {
  const problems: string[] = [];
  const words: [string, string | undefined, boolean][] = [
    ['label', option.label, true],
    ['again label', option.againLabel, true],
    ['hint', option.hint, true],
    ['empty sentence', option.emptySentence, true],
    ['again sentence', option.againSentence, true],
    ['refused sentence', option.refusedSentence, false],
  ];
  for (const [name, said, needed] of words) {
    if ((needed || said !== undefined) && !plain(said)) problems.push(`${option.key}: the ${name} is empty or not plain`);
  }
  const rule = passwordRule(toolId, option.key, passwords);
  if (rule === undefined) {
    problems.push(`${option.key}: no line in optionPasswords`);
    return problems;
  }
  // The format's own limit for a 256-bit key: every reader cuts a longer password to 127 bytes.
  if (!Number.isInteger(rule.maxLength) || rule.maxLength < 1 || rule.maxLength > 127) problems.push(`${option.key}: the most characters is not a whole number from 1 to 127`);
  if (!Object.hasOwn(passwordCharacters, rule.characters)) problems.push(`${option.key}: the character rule is not known`);
  // The hint ends with what the rule takes, in the rule's own words, so the hint and the rule cannot drift apart.
  else if (!option.hint.endsWith(passwordAdvice[rule.characters])) problems.push(`${option.key}: the hint does not end with what its rule takes`);
  // "Up to 127 characters": a hint that names a number of characters names the limit.
  for (const match of option.hint.matchAll(/(\d[\d,]*)\s+characters?\b/g)) {
    if (Number(match[1]!.replaceAll(',', '')) !== rule.maxLength) problems.push(`${option.key}: the hint names ${match[1]} characters, not the most characters`);
  }
  return problems;
}

const megabyte = 1_048_576;
const pictureTypes = new Set(['image/jpeg', 'image/png']);

/** What is wrong with one picture: its words, and its line in optionPictures. */
function pictureProblems(toolId: string, option: PictureOption, pictures: Pictures): string[] {
  const problems: string[] = [];
  const words: [string, string | undefined, boolean][] = [
    ['label', option.label, true],
    ['pick label', option.pickLabel, true],
    ['again label', option.againLabel, true],
    ['hint', option.hint, true],
    ['accepts name', option.acceptsName, true],
    ['empty sentence', option.emptySentence, true],
    ['refused sentence', option.refusedSentence, false],
    ['large advice', option.largeAdvice, false],
    ['too-large advice', option.tooLargeAdvice, false],
  ];
  for (const [name, said, needed] of words) {
    if ((needed || said !== undefined) && !plain(said)) problems.push(`${option.key}: the ${name} is empty or not plain`);
  }
  for (const problem of overBudgetProblems(option.overBudgetSentence)) problems.push(`${option.key}: ${problem}`);
  const rule = pictureRule(toolId, option.key, pictures);
  if (rule === undefined) {
    problems.push(`${option.key}: no line in optionPictures`);
    return problems;
  }
  for (const problem of pictureRuleProblems(rule, option.hint)) problems.push(`${option.key}: ${problem}`);
  return problems;
}

/**
 * What is wrong with a picture option's over-budget words (fix-sign-picture-budget, design decision 7): not empty or
 * plain, ending with a full stop, and naming the work budget as "N MB" with N × 1,048,576 equal to `pictureWorkLimit`,
 * so the words cannot drift from the number.
 */
function overBudgetProblems(sentence: string | undefined): string[] {
  if (!plain(sentence) || sentence === undefined) return ['the over-budget sentence is empty or not plain'];
  const problems: string[] = [];
  if (!sentence.endsWith('.')) problems.push('the over-budget sentence does not end with a full stop');
  const named = [...sentence.matchAll(/\b(\d[\d,]*) MB\b/g)].map((match) => Number(match[1]!.replaceAll(',', '')));
  if (named.length !== 1 || named[0]! * megabyte !== pictureWorkLimit) problems.push(`the over-budget sentence does not name the work budget (${pictureWorkLimit / megabyte} MB) once`);
  return problems;
}

/**
 * What is wrong with a picture rule, and a hint naming its notice size: shared by a picture option and a placement kind
 * that holds a picture (add-placement-pictures), each sentence without its key.
 */
function pictureRuleProblems(rule: PictureRule, hint: string): string[] {
  const problems: string[] = [];
  const types: readonly string[] = rule.types;
  if (types.length < 1 || types.length > 2 || new Set(types).size !== types.length || !types.every((type) => pictureTypes.has(type))) {
    problems.push('the types are not JPG, PNG or both, once each');
  }
  const megabytes = rule.noticeBytes / megabyte;
  if (!Number.isInteger(megabytes) || megabytes < 1 || megabytes > 50) problems.push('the notice size is not a whole number of MB from 1 to 50');
  const millions = rule.noticePixels / 1_000_000;
  if (!Number.isInteger(millions) || millions < 1 || millions > 100) problems.push('the notice pixels are not a whole number of millions from 1 to 100');
  // "One over 8 MB": a hint that names a size in MB names the notice size, so the two cannot drift apart.
  for (const match of hint.matchAll(/(\d[\d,.]*)\s*MB\b/g)) {
    const named = match[1] ?? '';
    if (Number(named.replaceAll(',', '')) !== megabytes) problems.push(`the hint names ${named} MB, not the notice size`);
  }
  return problems;
}

/** What is wrong with one drawing: its words, and its line in optionDrawings. */
function drawingProblems(toolId: string, option: DrawingOption, drawings: Drawings): string[] {
  const problems: string[] = [];
  if (!plain(option.label)) problems.push(`${option.key}: the label is empty or not plain`);
  if (!plain(option.hint)) problems.push(`${option.key}: the hint is empty or not plain`);
  if (!plain(option.clearLabel)) problems.push(`${option.key}: the clear label is empty or not plain`);
  if (!plain(option.emptySentence)) problems.push(`${option.key}: the empty sentence is empty or not plain`);
  if (option.refusedSentence !== undefined && !plain(option.refusedSentence)) problems.push(`${option.key}: the refused sentence is empty or not plain`);
  const rule = drawingRule(toolId, option.key, drawings);
  if (rule === undefined) {
    problems.push(`${option.key}: no line in optionDrawings`);
    return problems;
  }
  if (!Number.isInteger(rule.maxLines) || rule.maxLines < 1 || rule.maxLines > 1000) problems.push(`${option.key}: the most lines is not a whole number from 1 to 1,000`);
  if (!Number.isInteger(rule.maxPoints) || rule.maxPoints < 1 || rule.maxPoints > 100_000) problems.push(`${option.key}: the most points is not a whole number from 1 to 100,000`);
  return problems;
}

/**
 * What is wrong with the tool's conditions: each names a choice listed earlier, with no condition of
 * its own, and one of its values; and the first option has none, so focus after reading has a place.
 */
function conditionProblems(options: readonly ToolOption[]): string[] {
  const problems: string[] = [];
  const first = options[0];
  if (first !== undefined && first.when !== undefined) problems.push(`${first.key}: the first option has a condition`);
  options.forEach((option, index) => {
    const when = option.when;
    if (when === undefined) return;
    const named = options.slice(0, index).find((earlier) => earlier.key === when.key);
    if (named === undefined || named.kind !== 'choice') {
      problems.push(`${option.key}: the condition names no earlier choice`);
      return;
    }
    if (named.when !== undefined) problems.push(`${option.key}: the condition names a choice that has a condition`);
    const values = typeof when.value === 'string' ? [when.value] : when.value;
    if (values.length === 0 || !values.every((value) => named.choices.some((choice) => choice.value === value))) problems.push(`${option.key}: the condition names a value the choice does not have`);
  });
  return problems;
}

/** What is wrong with one text: its words, and its line in optionTexts. */
function textProblems(toolId: string, option: TextOption, texts: Texts): string[] {
  const problems: string[] = [];
  if (!plain(option.label)) problems.push(`${option.key}: the label is empty or not plain`);
  if (!plain(option.hint)) problems.push(`${option.key}: the hint is empty or not plain`);
  if (!plain(option.emptySentence)) problems.push(`${option.key}: the empty sentence is empty or not plain`);
  if (option.refusedSentence !== undefined && !plain(option.refusedSentence)) problems.push(`${option.key}: the refused sentence is empty or not plain`);
  if (option.charactersAdvice !== undefined && !plain(option.charactersAdvice)) problems.push(`${option.key}: the characters advice is empty or not plain`);
  const rule = textRule(toolId, option.key, texts);
  if (rule === undefined) {
    problems.push(`${option.key}: no line in optionTexts`);
    return problems;
  }
  if (!Number.isInteger(rule.maxLength) || rule.maxLength < 1 || rule.maxLength > 200) problems.push(`${option.key}: the most characters is not a whole number from 1 to 200`);
  if (!Object.hasOwn(characterRules, rule.characters)) problems.push(`${option.key}: the character rule is not known`);
  // The plain-letter rules are for form answers only (add-form-fields): a typed text keeps the standard font's rule.
  else if (rule.characters !== 'standard-font') problems.push(`${option.key}: the character rule is for form answers only`);
  // The hint ends with what the rule takes, in the rule's own words, so the hint and the rule cannot drift apart.
  else if (!option.hint.endsWith(ruleAdvice[rule.characters])) problems.push(`${option.key}: the hint does not end with what its rule takes`);
  // "Up to 50 characters": a hint that names a number of characters names the limit, so the two cannot drift apart.
  for (const match of option.hint.matchAll(/(\d[\d,]*)\s+characters?\b/g)) {
    if (Number(match[1]!.replaceAll(',', '')) !== rule.maxLength) problems.push(`${option.key}: the hint names ${match[1]} characters, not the most characters`);
  }
  return problems;
}

describe('options', () => {
  const position: ToolOption = {
    kind: 'choice',
    key: 'position',
    legend: 'Where the numbers go',
    choices: [
      { value: 'bottom-centre', label: 'Bottom, in the middle' },
      { value: 'bottom-right', label: 'Bottom right' },
      { value: 'top-right', label: 'Top right' },
    ],
    initial: 'bottom-centre',
  };
  const merge = tools.find((each) => each.id === 'merge-pdf')!;
  const entry = (options: ToolOption[], preset?: Record<string, string>): Tool => ({
    ...merge,
    id: 'test-options',
    pages: [{ ...merge.pages[0]!, preset }],
    widget: { ...merge.widget!, options },
  });
  const values: Values = { 'test-options': { position: ['top-right', 'bottom-centre', 'bottom-right'] } };

  it('are sound for every tool, and option-values.ts names only tools in the registry', () => {
    for (const tool of tools) expect(optionProblems(tool, optionValues), tool.id).toEqual([]);
    for (const id of Object.keys(optionValues)) expect(tools.map((tool) => tool.id)).toContain(id);
  });

  it('pass for a sound entry, with its values in any order', () => {
    expect(optionProblems(entry([position]), values)).toEqual([]);
  });

  it('fail when a key is used twice', () => {
    expect(optionProblems(entry([position, { ...position, legend: 'Again' }]), values)).toContain('an option key is used twice');
  });

  it('fail with fewer than two values, a value twice or a value with no label', () => {
    const one = { ...position, choices: [position.choices[0]!] };
    expect(optionProblems(entry([one]), { 'test-options': { position: ['bottom-centre'] } })).toContain('position: fewer than two values');
    const twice = { ...position, choices: [...position.choices, position.choices[0]!] };
    expect(optionProblems(entry([twice]), values)).toContain('position: a value is listed twice');
    const unlabelled = { ...position, choices: position.choices.map((choice, index) => (index === 1 ? { ...choice, label: ' ' } : choice)) };
    expect(optionProblems(entry([unlabelled]), values)).toContain('position: a value has no plain label');
  });

  it('fail when the starting value is not among the values', () => {
    expect(optionProblems(entry([{ ...position, initial: 'middle' }]), values)).toContain('position: the starting value is not among the values');
  });

  it('fail when the values are not exactly those of option-values.ts', () => {
    const wrong = 'position: the values are not those of option-values.ts';
    expect(optionProblems(entry([position]), {})).toContain(wrong);
    expect(optionProblems(entry([position]), { 'test-options': { position: ['bottom-centre', 'bottom-right'] } })).toContain(wrong);
    expect(optionProblems(entry([position]), { 'test-options': { position: ['bottom-centre', 'bottom-right', 'top-left'] } })).toContain(wrong);
    expect(optionProblems(entry([position]), { 'test-options': { position: [...values['test-options']!.position!, 'top-left'] } })).toContain(wrong);
    expect(optionProblems(entry([position]), { 'test-options': { position: values['test-options']!.position!, size: ['small'] } })).toContain(
      'size: in option-values.ts but not an option of the tool',
    );
  });

  it("fail when an option key is one the page's items send: after, cuts, pages, turns or order", () => {
    expect([...itemKeys].sort()).toEqual(['after', 'cuts', 'order', 'pages', 'turns']);
    for (const key of itemKeys) {
      expect(optionProblems(entry([{ ...position, key }]), { 'test-options': { [key]: values['test-options']!.position! } })).toContain(
        `${key}: the key is one the page's items send`,
      );
    }
  });

  it('fail when a page preset uses an option key, so a choice never replaces what the page promises', () => {
    expect(optionProblems(entry([position], { position: 'top-right' }), values)).toContain('position: the preset of merge-pdf uses the key');
  });
});

describe('texts', () => {
  const words: TextOption = {
    kind: 'text',
    key: 'text',
    label: 'Watermark text',
    hint: 'Up to 50 characters, on one line. Use letters from English and other Western European languages, numbers and common marks.',
    emptySentence: 'Type the watermark text first.',
  };
  const merge = tools.find((each) => each.id === 'merge-pdf')!;
  const entry = (options: ToolOption[], preset?: Record<string, string>): Tool => ({
    ...merge,
    id: 'test-options',
    pages: [{ ...merge.pages[0]!, preset }],
    widget: { ...merge.widget!, options },
  });
  const texts: Texts = { 'test-options': { text: { maxLength: 50, characters: 'standard-font' } } };

  it('are sound for every tool, and optionTexts names only tools in the registry', () => {
    for (const tool of tools) expect(optionProblems(tool, optionValues, optionTexts), tool.id).toEqual([]);
    for (const id of Object.keys(optionTexts)) expect(tools.map((tool) => tool.id)).toContain(id);
  });

  it('pass for a sound entry, alone, with its own refused sentence, or beside a choice', () => {
    expect(optionProblems(entry([words]), {}, texts)).toEqual([]);
    expect(optionProblems(entry([{ ...words, refusedSentence: 'This watermark text could not be used. Check it and try again.' }]), {}, texts)).toEqual([]);
    const position: ToolOption = { kind: 'choice', key: 'position', legend: 'Where it goes', choices: [{ value: 'top', label: 'Top' }, { value: 'bottom', label: 'Bottom' }], initial: 'top' };
    expect(optionProblems(entry([position, words]), { 'test-options': { position: ['top', 'bottom'] } }, texts)).toEqual([]);
  });

  it('fail when a word is empty or not plain', () => {
    expect(optionProblems(entry([{ ...words, label: ' ' }]), {}, texts)).toContain('text: the label is empty or not plain');
    expect(optionProblems(entry([{ ...words, hint: '' }]), {}, texts)).toContain('text: the hint is empty or not plain');
    expect(optionProblems(entry([{ ...words, emptySentence: 'Type it first!' }]), {}, texts)).toContain('text: the empty sentence is empty or not plain');
    expect(optionProblems(entry([{ ...words, refusedSentence: ' ' }]), {}, texts)).toContain('text: the refused sentence is empty or not plain');
    expect(optionProblems(entry([{ ...words, charactersAdvice: ' ' }]), {}, texts)).toContain('text: the characters advice is empty or not plain');
    expect(optionProblems(entry([{ ...words, charactersAdvice: 'Draw it instead!' }]), {}, texts)).toContain('text: the characters advice is empty or not plain');
    expect(optionProblems(entry([{ ...words, charactersAdvice: 'To sign in another script, draw it.' }]), {}, texts)).toEqual([]);
  });

  it('fail when the key is not a plain word, is used twice, is a preset key or one the items send', () => {
    expect(optionProblems(entry([{ ...words, key: 'the text' }]), {}, { 'test-options': { 'the text': texts['test-options']!.text! } })).toContain(
      'the text: the key is not a plain word',
    );
    expect(optionProblems(entry([words, { ...words, label: 'Again' }]), {}, texts)).toContain('an option key is used twice');
    expect(optionProblems(entry([words], { text: 'Draft' }), {}, texts)).toContain('text: the preset of merge-pdf uses the key');
    expect(optionProblems(entry([{ ...words, key: 'order' }]), {}, { 'test-options': { order: texts['test-options']!.text! } })).toContain(
      "order: the key is one the page's items send",
    );
  });

  it('fail with no line in optionTexts, or a line that belongs to no text', () => {
    expect(optionProblems(entry([words]), {}, {})).toContain('text: no line in optionTexts');
    expect(optionProblems(entry([words]), {}, { 'test-options': { other: texts['test-options']!.text! } })).toContain('text: no line in optionTexts');
    expect(optionProblems(entry([words]), {}, { 'test-options': { ...texts['test-options']!, size: texts['test-options']!.text! } })).toContain(
      'size: in optionTexts but not a text of the tool',
    );
    // A text's key is not a choice's line, and the reverse.
    expect(optionProblems(entry([words]), { 'test-options': { text: ['a', 'b'] } }, texts)).toContain('text: in option-values.ts but not an option of the tool');
    const position: ToolOption = { kind: 'choice', key: 'position', legend: 'Where it goes', choices: [{ value: 'top', label: 'Top' }, { value: 'bottom', label: 'Bottom' }], initial: 'top' };
    expect(
      optionProblems(entry([position]), { 'test-options': { position: ['top', 'bottom'] } }, { 'test-options': { position: texts['test-options']!.text! } }),
    ).toContain('position: in optionTexts but not a text of the tool');
  });

  it('fail when the most characters is not a whole number from 1 to 200, or the rule is not known', () => {
    const limit = 'text: the most characters is not a whole number from 1 to 200';
    const noNumber = { ...words, hint: 'On one line. Use letters from English and other Western European languages, numbers and common marks.' };
    for (const maxLength of [0, 201, 2.5, Number.NaN]) {
      expect(optionProblems(entry([noNumber]), {}, { 'test-options': { text: { maxLength, characters: 'standard-font' } } })).toContain(limit);
    }
    expect(optionProblems(entry([noNumber]), {}, { 'test-options': { text: { maxLength: 200, characters: 'standard-font' } } })).toEqual([]);
    const unknown = { maxLength: 50, characters: 'any' as TextRule['characters'] };
    expect(optionProblems(entry([words]), {}, { 'test-options': { text: unknown } })).toContain('text: the character rule is not known');
    const inherited = { maxLength: 50, characters: 'toString' as TextRule['characters'] };
    expect(optionProblems(entry([words]), {}, { 'test-options': { text: inherited } })).toContain('text: the character rule is not known');
  });

  it('fail when the hint does not end with what its rule takes', () => {
    const wrong = 'text: the hint does not end with what its rule takes';
    expect(optionProblems(entry([{ ...words, hint: 'Up to 50 characters, on one line.' }]), {}, texts)).toContain(wrong);
    expect(optionProblems(entry([{ ...words, hint: `${words.hint} Or anything.` }]), {}, texts)).toContain(wrong);
    expect(optionProblems(entry([words]), {}, texts)).not.toContain(wrong);
  });

  it('fail when the hint names a number of characters other than the most characters', () => {
    expect(optionProblems(entry([words]), {}, { 'test-options': { text: { maxLength: 40, characters: 'standard-font' } } })).toContain(
      'text: the hint names 50 characters, not the most characters',
    );
    const long = { ...words, hint: 'Up to 1,200 characters. Use letters from English and other Western European languages, numbers and common marks.' };
    expect(optionProblems(entry([long]), {}, { 'test-options': { text: { maxLength: 200, characters: 'standard-font' } } })).toContain(
      'text: the hint names 1,200 characters, not the most characters',
    );
  });
});

describe('conditions', () => {
  const way: ToolOption = { kind: 'choice', key: 'way', legend: 'How', choices: [{ value: 'a', label: 'Way a' }, { value: 'b', label: 'Way b' }], initial: 'a' };
  const hint = 'Up to 50 characters, on one line. Use letters from English and other Western European languages, numbers and common marks.';
  const forA: ToolOption = { kind: 'text', key: 'textA', label: 'Text for a', hint, emptySentence: 'Type the text for a first.', when: { key: 'way', value: 'a' } };
  const forB: ToolOption = { kind: 'text', key: 'textB', label: 'Text for b', hint, emptySentence: 'Type the text for b first.', when: { key: 'way', value: 'b' } };
  const size: ToolOption = { kind: 'choice', key: 'size', legend: 'Size', choices: [{ value: 'small', label: 'Small' }, { value: 'large', label: 'Large' }], initial: 'small' };
  const merge = tools.find((each) => each.id === 'merge-pdf');
  if (merge === undefined || merge.widget === undefined) throw new Error('merge-pdf has no widget');
  const mergeWidget = merge.widget;
  const entry = (options: ToolOption[]): Tool => ({ ...merge, id: 'test-options', widget: { ...mergeWidget, options } });
  const values: Values = { 'test-options': { way: ['a', 'b'], size: ['small', 'large'] } };
  const rule: TextRule = { maxLength: 50, characters: 'standard-font' };
  const texts: Texts = { 'test-options': { textA: rule, textB: rule } };

  it('pass for every tool, and for an entry whose texts are shown by an earlier choice', () => {
    for (const tool of tools) expect(optionProblems(tool, optionValues, optionTexts), tool.id).toEqual([]);
    expect(optionProblems(entry([way, forA, forB, size]), values, texts)).toEqual([]);
    expect(optionProblems(entry([way, size, forB, { ...forA, when: { key: 'way', value: 'a' } }]), values, texts)).toEqual([]);
    const sizeForB: ToolOption = { ...size, when: { key: 'way', value: 'b' } };
    expect(optionProblems(entry([way, forA, sizeForB]), values, { 'test-options': { textA: rule } })).toEqual([]);
  });

  it('fail when a condition names no earlier choice: a later one, a text, a missing key or the option itself', () => {
    const wrong = (key: string) => `${key}: the condition names no earlier choice`;
    expect(optionProblems(entry([way, { ...forA, when: { key: 'size', value: 'small' } }, size]), values, { 'test-options': { textA: rule } })).toContain(wrong('textA'));
    expect(optionProblems(entry([way, forA, { ...forB, when: { key: 'textA', value: 'a' } }]), values, texts)).toContain(wrong('textB'));
    expect(optionProblems(entry([way, { ...forA, when: { key: 'nothing', value: 'a' } }]), values, { 'test-options': { textA: rule } })).toContain(wrong('textA'));
    expect(optionProblems(entry([way, { ...size, when: { key: 'size', value: 'small' } }]), values)).toContain(wrong('size'));
  });

  it('fail when a condition names a value the choice does not have', () => {
    expect(optionProblems(entry([way, { ...forA, when: { key: 'way', value: 'c' } }]), values, { 'test-options': { textA: rule } })).toContain(
      'textA: the condition names a value the choice does not have',
    );
    // A list of values (add-details-tools): every one must be the choice's, and there is at least one.
    const withList = (value: readonly string[]) => optionProblems(entry([way, { ...forA, when: { key: 'way', value } }]), { 'test-options': { way: ['a', 'b'] } }, { 'test-options': { textA: rule } });
    expect(withList(['a', 'b'])).toEqual([]);
    expect(withList(['a', 'c'])).toEqual(['textA: the condition names a value the choice does not have']);
    expect(withList([])).toEqual(['textA: the condition names a value the choice does not have']);
  });

  it('fail when a condition names a choice that has a condition of its own', () => {
    const sizeForB: ToolOption = { ...size, when: { key: 'way', value: 'b' } };
    expect(optionProblems(entry([way, sizeForB, { ...forA, when: { key: 'size', value: 'small' } }]), values, { 'test-options': { textA: rule } })).toContain(
      'textA: the condition names a choice that has a condition',
    );
  });

  it('fail when the first option has a condition', () => {
    const problems = optionProblems(entry([{ ...forA, when: { key: 'way', value: 'a' } }, way]), values, { 'test-options': { textA: rule } });
    expect(problems).toContain('textA: the first option has a condition');
  });
});

describe('drawings', () => {
  const way: ToolOption = { kind: 'choice', key: 'way', legend: 'How', choices: [{ value: 'draw', label: 'Draw it' }, { value: 'type', label: 'Type it' }], initial: 'draw' };
  const drawing: DrawingOption = {
    kind: 'drawing',
    key: 'drawing',
    label: 'Draw your signature',
    hint: 'Draw with a finger, a mouse or a pen. To use a keyboard, type your name instead.',
    clearLabel: 'Clear the drawing',
    emptySentence: 'Draw your signature first.',
  };
  const merge = tools.find((each) => each.id === 'merge-pdf');
  if (merge === undefined || merge.widget === undefined) throw new Error('merge-pdf has no widget');
  const mergeWidget = merge.widget;
  const entry = (options: ToolOption[], preset?: Record<string, string>): Tool => ({ ...merge, id: 'test-options', pages: merge.pages.map((page) => ({ ...page, preset })), widget: { ...mergeWidget, options } });
  const values: Values = { 'test-options': { way: ['draw', 'type'] } };
  const rule: DrawingRule = { maxLines: 50, maxPoints: 5000 };
  const drawings: Drawings = { 'test-options': { drawing: rule } };

  it('are sound for every tool, and optionDrawings names only tools in the registry', () => {
    for (const tool of tools) expect(optionProblems(tool, optionValues, optionTexts, optionDrawings), tool.id).toEqual([]);
    for (const id of Object.keys(optionDrawings)) expect(tools.map((tool) => tool.id)).toContain(id);
  });

  it('pass for a sound entry after a choice, with its own refused sentence, or shown by that choice', () => {
    expect(optionProblems(entry([way, drawing]), values, {}, drawings)).toEqual([]);
    expect(optionProblems(entry([way, { ...drawing, refusedSentence: 'This signature could not be used. Clear it and draw again.' }]), values, {}, drawings)).toEqual([]);
    expect(optionProblems(entry([way, { ...drawing, when: { key: 'way', value: 'draw' } }]), values, {}, drawings)).toEqual([]);
  });

  it('fail when a word is empty or not plain', () => {
    expect(optionProblems(entry([way, { ...drawing, label: ' ' }]), values, {}, drawings)).toContain('drawing: the label is empty or not plain');
    expect(optionProblems(entry([way, { ...drawing, hint: '' }]), values, {}, drawings)).toContain('drawing: the hint is empty or not plain');
    expect(optionProblems(entry([way, { ...drawing, clearLabel: 'Clear!' }]), values, {}, drawings)).toContain('drawing: the clear label is empty or not plain');
    expect(optionProblems(entry([way, { ...drawing, emptySentence: 'Draw it first!' }]), values, {}, drawings)).toContain('drawing: the empty sentence is empty or not plain');
    expect(optionProblems(entry([way, { ...drawing, refusedSentence: ' ' }]), values, {}, drawings)).toContain('drawing: the refused sentence is empty or not plain');
  });

  it('fail with no line in optionDrawings, or a line that belongs to no drawing', () => {
    expect(optionProblems(entry([way, drawing]), values, {}, {})).toContain('drawing: no line in optionDrawings');
    expect(optionProblems(entry([way, drawing]), values, {}, { 'test-options': { other: rule } })).toContain('drawing: no line in optionDrawings');
    expect(optionProblems(entry([way, drawing]), values, {}, { 'test-options': { drawing: rule, size: rule } })).toContain('size: in optionDrawings but not a drawing of the tool');
    // A choice's key is not a drawing's line, a drawing's key not a text's line.
    expect(optionProblems(entry([way, drawing]), values, {}, { 'test-options': { drawing: rule, way: rule } })).toContain('way: in optionDrawings but not a drawing of the tool');
    expect(optionProblems(entry([way, drawing]), values, { 'test-options': { drawing: { maxLength: 50, characters: 'standard-font' } } }, drawings)).toContain(
      'drawing: in optionTexts but not a text of the tool',
    );
    // An inherited name is never taken for a tool's or a drawing's line.
    expect(optionProblems(entry([way, { ...drawing, key: 'toString' }]), values, {}, drawings)).toContain('toString: no line in optionDrawings');
  });

  it('fail when the most lines or points is not a whole number within its bounds', () => {
    const lines = 'drawing: the most lines is not a whole number from 1 to 1,000';
    const points = 'drawing: the most points is not a whole number from 1 to 100,000';
    for (const maxLines of [0, 1001, 2.5, Number.NaN]) {
      expect(optionProblems(entry([way, drawing]), values, {}, { 'test-options': { drawing: { ...rule, maxLines } } })).toContain(lines);
    }
    for (const maxPoints of [0, 100_001, 2.5, Number.POSITIVE_INFINITY]) {
      expect(optionProblems(entry([way, drawing]), values, {}, { 'test-options': { drawing: { ...rule, maxPoints } } })).toContain(points);
    }
    expect(optionProblems(entry([way, drawing]), values, {}, { 'test-options': { drawing: { maxLines: 1, maxPoints: 1 } } })).toEqual([]);
    expect(optionProblems(entry([way, drawing]), values, {}, { 'test-options': { drawing: { maxLines: 1000, maxPoints: 100_000 } } })).toEqual([]);
  });

  it('fail when the key is used twice, is a preset key or one the items send', () => {
    expect(optionProblems(entry([way, drawing, { ...drawing, label: 'Again' }]), values, {}, drawings)).toContain('an option key is used twice');
    expect(optionProblems(entry([way, drawing], { drawing: 'yes' }), values, {}, drawings)).toContain(`drawing: the preset of ${merge.pages[0]?.slug ?? ''} uses the key`);
    expect(optionProblems(entry([way, { ...drawing, key: 'turns' }]), values, {}, { 'test-options': { turns: rule } })).toContain("turns: the key is one the page's items send");
  });

  it('fail when the first option is a drawing, alone or before a choice', () => {
    expect(optionProblems(entry([drawing]), {}, {}, drawings)).toContain('drawing: the first option is a drawing');
    expect(optionProblems(entry([drawing, way]), values, {}, drawings)).toContain('drawing: the first option is a drawing');
    expect(optionProblems(entry([way, drawing]), values, {}, drawings)).not.toContain('drawing: the first option is a drawing');
  });
});

describe('certificates (add-certificate-signing)', () => {
  const sign = tools.find((each) => each.id === 'certificate-sign')!;
  const option = sign.widget!.options![0] as Extract<ToolOption, { kind: 'certificate' }>;
  const wrong = (options: ToolOption[]) => optionProblems({ ...sign, widget: { ...sign.widget!, options } as Tool['widget'] }, {});

  it('is published, and sound as the registry has it', () => {
    expect(sign).toMatchObject({ group: 'protect', phase: 3, runsIn: 'browser' });
    expect(sign.held).toBeUndefined();
    expect(optionProblems(sign, {})).toEqual([]);
  });

  it('fails with empty words, a notice with no day, a key in use, or another option before it', () => {
    expect(wrong([{ ...option, problems: { ...option.problems, 'no-key': '' } }])).toContain('certificate: some words are empty or not plain');
    expect(wrong([{ ...option, dates: { ...option.dates, early: { heading: 'Early.', advice: 'Not yet.' } } }])).toContain('certificate: a dates notice does not say the day');
    expect(wrong([{ ...option, key: 'passwords' }])).toContain('passwords: the key is one the worker sends');
    expect(wrong([{ kind: 'choice', key: 'a', legend: 'A', choices: [], initial: '' }, option])).toContain('certificate: a certificate is not the first option, where focus goes');
  });
});

describe('pictures', () => {
  const way: ToolOption = { kind: 'choice', key: 'way', legend: 'How', choices: [{ value: 'draw', label: 'Draw it' }, { value: 'picture', label: 'Use a picture' }], initial: 'draw' };
  const picture: PictureOption = {
    kind: 'picture',
    key: 'picture',
    label: 'Picture of your signature',
    pickLabel: 'Choose a picture',
    againLabel: 'Choose another picture',
    hint: 'A JPG or PNG picture. One over 8 MB or 16 million pixels makes the signed file large.',
    acceptsName: 'a JPG or PNG picture',
    emptySentence: 'Choose a picture of your signature first.',
    overBudgetSentence: "would take too much work to unpack (more than this tool's 512 MB for one picture). Save a copy with fewer pixels.",
  };
  const merge = tools.find((each) => each.id === 'merge-pdf');
  if (merge === undefined || merge.widget === undefined) throw new Error('merge-pdf has no widget');
  const mergeWidget = merge.widget;
  const entry = (options: ToolOption[], preset?: Record<string, string>): Tool => ({ ...merge, id: 'test-options', pages: merge.pages.map((page) => ({ ...page, preset })), widget: { ...mergeWidget, options } });
  const values: Values = { 'test-options': { way: ['draw', 'picture'] } };
  const rule: PictureRule = { types: ['image/jpeg', 'image/png'], noticeBytes: 8 * 1_048_576, noticePixels: 16_000_000 };
  const pictures: Pictures = { 'test-options': { picture: rule } };
  const check = (options: ToolOption[], table: Pictures = pictures, preset?: Record<string, string>) =>
    optionProblems(entry(options, preset), options.includes(way) ? values : {}, {}, {}, table);

  it('are sound for every tool, and optionPictures names only tools in the registry', () => {
    for (const tool of tools) expect(optionProblems(tool, optionValues, optionTexts, optionDrawings, optionPictures), tool.id).toEqual([]);
    for (const id of Object.keys(optionPictures)) expect(tools.map((tool) => tool.id)).toContain(id);
  });

  it('pass for a sound entry: first, after a choice, with a condition, or with its own words', () => {
    expect(check([picture])).toEqual([]);
    expect(check([way, { ...picture, when: { key: 'way', value: 'picture' } }])).toEqual([]);
    expect(
      check([way, { ...picture, refusedSentence: 'This picture could not be used. Choose another picture.', largeAdvice: 'Save a smaller copy. You can still go ahead.', tooLargeAdvice: 'Crop it to the signature, or save a smaller copy.' }]),
    ).toEqual([]);
    expect(check([picture], { 'test-options': { picture: { ...rule, types: ['image/png'] } } })).toEqual([]);
  });

  it('fail when a word is empty or not plain', () => {
    expect(check([{ ...picture, label: ' ' }])).toContain('picture: the label is empty or not plain');
    expect(check([{ ...picture, pickLabel: '' }])).toContain('picture: the pick label is empty or not plain');
    expect(check([{ ...picture, againLabel: 'Again!' }])).toContain('picture: the again label is empty or not plain');
    expect(check([{ ...picture, hint: '' }])).toContain('picture: the hint is empty or not plain');
    expect(check([{ ...picture, acceptsName: ' ' }])).toContain('picture: the accepts name is empty or not plain');
    expect(check([{ ...picture, emptySentence: 'Choose one!' }])).toContain('picture: the empty sentence is empty or not plain');
    expect(check([{ ...picture, refusedSentence: ' ' }])).toContain('picture: the refused sentence is empty or not plain');
    expect(check([{ ...picture, largeAdvice: '' }])).toContain('picture: the large advice is empty or not plain');
    expect(check([{ ...picture, tooLargeAdvice: 'Smaller!' }])).toContain('picture: the too-large advice is empty or not plain');
  });

  it('fail when the over-budget sentence is empty, has no full stop, or names a budget other than pictureWorkLimit', () => {
    const empty = 'picture: the over-budget sentence is empty or not plain';
    const stop = 'picture: the over-budget sentence does not end with a full stop';
    const budget = 'picture: the over-budget sentence does not name the work budget (512 MB) once';
    expect(pictureWorkLimit).toBe(512 * megabyte);
    expect(check([{ ...picture, overBudgetSentence: '' }])).toContain(empty);
    expect(check([{ ...picture, overBudgetSentence: ' ' }])).toContain(empty);
    expect(check([{ ...picture, overBudgetSentence: 'would take too much work (512 MB)' }])).toContain(stop);
    expect(check([{ ...picture, overBudgetSentence: 'would take too much work to unpack (more than 256 MB).' }])).toContain(budget);
    expect(check([{ ...picture, overBudgetSentence: 'would take too much work to unpack.' }])).toContain(budget);
    expect(check([{ ...picture, overBudgetSentence: 'would take 512 MB, not 8 MB.' }])).toContain(budget);
  });

  it("Sign PDF's picture has its over-budget words, ending with a full stop and naming the 512 MB work budget", () => {
    const sign = tools.find((each) => each.id === 'sign-pdf')!;
    const option = sign.widget!.options!.find((each): each is PictureOption => each.kind === 'picture')!;
    expect(option.overBudgetSentence).toBe("would take too much work to unpack (more than this tool's 512 MB for one picture). Crop it to the signature, or save a copy with fewer pixels.");
    expect(overBudgetProblems(option.overBudgetSentence)).toEqual([]);
    // Changed alone, either side fails: the words with another number, or the number under the same words.
    expect(overBudgetProblems(option.overBudgetSentence.replace('512', '256'))).not.toEqual([]);
    expect(overBudgetProblems(option.overBudgetSentence.replace('512 MB', '1,024 MB'))).not.toEqual([]);
    expect(option.hint).toBe('A JPG or PNG picture. One over 8 MB or 16 million pixels makes the signed file large. A very large PNG may be turned away. A picture with a see-through background works best.');
  });

  it('fail with no line in optionPictures, or a line that belongs to no picture', () => {
    expect(check([picture], {})).toContain('picture: no line in optionPictures');
    expect(check([picture], { 'test-options': { other: rule } })).toContain('picture: no line in optionPictures');
    expect(check([picture], { 'test-options': { picture: rule, size: rule } })).toContain('size: in optionPictures but not a picture of the tool');
    expect(check([way, picture], { 'test-options': { picture: rule, way: rule } })).toContain('way: in optionPictures but not a picture of the tool');
    // An inherited name is never taken for a tool's or a picture's line.
    expect(check([{ ...picture, key: 'toString' }])).toContain('toString: no line in optionPictures');
  });

  it('fail when the types are not JPG, PNG or both, once each', () => {
    const wrong = 'picture: the types are not JPG, PNG or both, once each';
    const typesOf = (types: readonly string[]): Pictures => ({ 'test-options': { picture: { ...rule, types: types as PictureRule['types'] } } });
    for (const types of [[], ['image/jpeg', 'image/jpeg'], ['image/gif'], ['image/jpeg', 'image/png', 'image/webp'], ['application/pdf']]) {
      expect(check([picture], typesOf(types)), types.join(' ')).toContain(wrong);
    }
    expect(check([picture], typesOf(['image/jpeg']))).not.toContain(wrong);
  });

  it('fail when a notice size is not within its bounds', () => {
    const bytes = 'picture: the notice size is not a whole number of MB from 1 to 50';
    const pixels = 'picture: the notice pixels are not a whole number of millions from 1 to 100';
    const noSize = { ...picture, hint: 'A JPG or PNG picture.' };
    for (const noticeBytes of [0, 51 * 1_048_576, 8_000_000, 1.5 * 1_048_576, Number.NaN]) {
      expect(check([noSize], { 'test-options': { picture: { ...rule, noticeBytes } } })).toContain(bytes);
    }
    for (const noticePixels of [0, 101_000_000, 16_500_000, Number.NaN]) {
      expect(check([noSize], { 'test-options': { picture: { ...rule, noticePixels } } })).toContain(pixels);
    }
    expect(check([noSize], { 'test-options': { picture: { ...rule, noticeBytes: 1_048_576, noticePixels: 1_000_000 } } })).toEqual([]);
    expect(check([noSize], { 'test-options': { picture: { ...rule, noticeBytes: 50 * 1_048_576, noticePixels: 100_000_000 } } })).toEqual([]);
  });

  it('fail when the hint names a size in MB other than the notice size', () => {
    expect(check([picture], { 'test-options': { picture: { ...rule, noticeBytes: 10 * 1_048_576 } } })).toContain('picture: the hint names 8 MB, not the notice size');
    expect(check([picture])).not.toContain('picture: the hint names 8 MB, not the notice size');
  });

  it('fail when the key is used twice, is a preset key, one the items send, or passwords', () => {
    expect(check([picture, { ...picture, label: 'Again' }])).toContain('an option key is used twice');
    expect(check([picture], pictures, { picture: 'yes' })).toContain(`picture: the preset of ${merge.pages[0]?.slug ?? ''} uses the key`);
    expect(check([{ ...picture, key: 'order' }], { 'test-options': { order: rule } })).toContain("order: the key is one the page's items send");
    expect(check([{ ...picture, key: 'passwords' }], { 'test-options': { passwords: rule } })).toContain('passwords: the key is one the worker sends');
  });
});

describe('the worker keys', () => {
  it('fail for an option of any kind keyed passwords, which the worker sends beside the options', () => {
    const merge = tools.find((each) => each.id === 'merge-pdf');
    if (merge === undefined || merge.widget === undefined) throw new Error('merge-pdf has no widget');
    const choice: ToolOption = { kind: 'choice', key: 'passwords', legend: 'Which', choices: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }], initial: 'a' };
    const tool: Tool = { ...merge, id: 'test-options', widget: { ...merge.widget, options: [choice] } };
    expect(optionProblems(tool, { 'test-options': { passwords: ['a', 'b'] } })).toContain('passwords: the key is one the worker sends');
  });
});

describe('new passwords', () => {
  // Protect's key, `newPassword`: never `password`, one letter from the worker's `passwords`.
  const password: NewPasswordOption = {
    kind: 'new-password',
    key: 'newPassword',
    label: 'New password',
    againLabel: 'Type the new password again',
    hint: `Up to 127 characters. ${passwordAdvice['printable-ascii']}`,
    emptySentence: 'Type a password first.',
    againSentence: 'Type the password again to check it.',
  };
  const way: ToolOption = { kind: 'choice', key: 'way', legend: 'How', choices: [{ value: 'lock', label: 'Lock it' }, { value: 'keep', label: 'Keep it' }], initial: 'lock' };
  const merge = tools.find((each) => each.id === 'merge-pdf');
  if (merge === undefined || merge.widget === undefined) throw new Error('merge-pdf has no widget');
  const mergeWidget = merge.widget;
  const entry = (options: ToolOption[], preset?: Record<string, string>): Tool => ({ ...merge, id: 'test-options', pages: merge.pages.map((page) => ({ ...page, preset })), widget: { ...mergeWidget, options } });
  const values: Values = { 'test-options': { way: ['lock', 'keep'] } };
  const rule: PasswordRule = { maxLength: 127, characters: 'printable-ascii' };
  const passwords: Passwords = { 'test-options': { newPassword: rule } };
  const check = (options: ToolOption[], table: Passwords = passwords, preset?: Record<string, string>) =>
    optionProblems(entry(options, preset), options.includes(way) ? values : {}, {}, {}, {}, table);

  it('are sound for every tool, and optionPasswords names only tools in the registry', () => {
    for (const tool of tools) expect(optionProblems(tool, optionValues, optionTexts, optionDrawings, optionPictures, optionPasswords), tool.id).toEqual([]);
    for (const id of Object.keys(optionPasswords)) expect(tools.map((tool) => tool.id)).toContain(id);
  });

  it('pass for a sound entry keyed newPassword: first, after a choice, with a condition, or with its own refused sentence', () => {
    expect(password.key).toBe('newPassword');
    expect(check([password])).toEqual([]);
    expect(check([way, { ...password, when: { key: 'way', value: 'lock' } }])).toEqual([]);
    expect(check([{ ...password, refusedSentence: 'This password could not be used. Go back to your file and type it again.' }])).toEqual([]);
    expect(check([{ ...password, hint: passwordAdvice['printable-ascii'] }], { 'test-options': { newPassword: { maxLength: 1, characters: 'printable-ascii' } } })).toEqual([]);
  });

  it('fail when a word is empty or not plain', () => {
    expect(check([{ ...password, label: ' ' }])).toContain('newPassword: the label is empty or not plain');
    expect(check([{ ...password, againLabel: '' }])).toContain('newPassword: the again label is empty or not plain');
    expect(check([{ ...password, hint: '' }])).toContain('newPassword: the hint is empty or not plain');
    expect(check([{ ...password, emptySentence: 'Type one!' }])).toContain('newPassword: the empty sentence is empty or not plain');
    expect(check([{ ...password, againSentence: ' ' }])).toContain('newPassword: the again sentence is empty or not plain');
    expect(check([{ ...password, refusedSentence: '' }])).toContain('newPassword: the refused sentence is empty or not plain');
  });

  it('fail with no line in optionPasswords, or a line that belongs to no new password', () => {
    expect(check([password], {})).toContain('newPassword: no line in optionPasswords');
    expect(check([password], { 'test-options': { other: rule } })).toContain('newPassword: no line in optionPasswords');
    expect(check([password], { 'test-options': { newPassword: rule, size: rule } })).toContain('size: in optionPasswords but not a new password of the tool');
    expect(check([way, password], { 'test-options': { newPassword: rule, way: rule } })).toContain('way: in optionPasswords but not a new password of the tool');
    // A new password's key is not a text's line, and the reverse.
    expect(optionProblems(entry([password]), {}, { 'test-options': { newPassword: { maxLength: 50, characters: 'standard-font' } } }, {}, {}, passwords)).toContain(
      'newPassword: in optionTexts but not a text of the tool',
    );
    // An inherited name is never taken for a tool's or a password's line.
    expect(check([{ ...password, key: 'toString' }])).toContain('toString: no line in optionPasswords');
  });

  it('fail when the most characters is not a whole number from 1 to 127, or the rule is not known', () => {
    const limit = 'newPassword: the most characters is not a whole number from 1 to 127';
    const noNumber = { ...password, hint: passwordAdvice['printable-ascii'] };
    for (const maxLength of [0, 128, 2.5, Number.NaN]) {
      expect(check([noNumber], { 'test-options': { newPassword: { maxLength, characters: 'printable-ascii' } } }), String(maxLength)).toContain(limit);
    }
    expect(check([noNumber], { 'test-options': { newPassword: { maxLength: 127, characters: 'printable-ascii' } } })).toEqual([]);
    for (const characters of ['any', 'standard-font', 'toString']) {
      expect(check([password], { 'test-options': { newPassword: { maxLength: 127, characters: characters as PasswordRule['characters'] } } })).toContain(
        'newPassword: the character rule is not known',
      );
    }
  });

  it('fail when the hint does not end with what its rule takes, or names another number of characters', () => {
    const wrong = 'newPassword: the hint does not end with what its rule takes';
    expect(check([{ ...password, hint: 'Up to 127 characters.' }])).toContain(wrong);
    expect(check([{ ...password, hint: `${password.hint} Or anything.` }])).toContain(wrong);
    expect(check([password])).not.toContain(wrong);
    expect(check([password], { 'test-options': { newPassword: { maxLength: 64, characters: 'printable-ascii' } } })).toContain(
      'newPassword: the hint names 127 characters, not the most characters',
    );
  });

  it('fail when the key is not a plain word, is used twice, is a preset key, one the items send, or passwords', () => {
    expect(check([{ ...password, key: 'new password' }], { 'test-options': { 'new password': rule } })).toContain('new password: the key is not a plain word');
    expect(check([password, { ...password, label: 'Again' }])).toContain('an option key is used twice');
    expect(check([password], passwords, { newPassword: 'x' })).toContain(`newPassword: the preset of ${merge.pages[0]?.slug ?? ''} uses the key`);
    expect(check([{ ...password, key: 'pages' }], { 'test-options': { pages: rule } })).toContain("pages: the key is one the page's items send");
    expect(check([{ ...password, key: 'passwords' }], { 'test-options': { passwords: rule } })).toContain('passwords: the key is one the worker sends');
  });
});

describe('group hub pages', () => {
  // catalogue.ts is a type, so its slugs are read as text, as catalogue.test.ts does. The pattern matches every
  // quoted name in the file, a few more than the catalogue's slugs, which only widens what is refused.
  const catalogueSlugs = [...readFileSync('src/tools/catalogue.ts', 'utf8').matchAll(/\| '([^']+)'/g)].map((match) => match[1] ?? '');
  // Addresses a hub page may never take: every footer page (so a new one is covered with no second list), 404 and the two crawler files.
  const reserved = [...footerLinks.map((link) => link.href.slice(1)), '404', 'sitemap.xml', 'robots.txt'];
  const deviceWords = /device|browser|upload|never leaves|not sent/i;

  /** Everything wrong with the groups' hub words and addresses, as plain lines naming the group. */
  function groupProblems(all: Group[], published: Tool[]): string[] {
    const problems: string[] = [];
    const slugs = all.map((group) => group.slug);
    if (new Set(slugs).size !== slugs.length) problems.push('a hub address is used twice');
    for (const group of all) {
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(group.slug)) problems.push(`${group.name}: the address is not lowercase with hyphens`);
      if (catalogueSlugs.includes(group.slug)) problems.push(`${group.name}: the address is a catalogue slug`);
      if (reserved.includes(group.slug)) problems.push(`${group.name}: the address is a site page or a crawler file`);
      if (group.title.length >= 60 || !group.title.endsWith(' - PDFkaro')) problems.push(`${group.name}: the title is 60 characters or more, or does not end with the brand`);
      if (group.description.length >= 155) problems.push(`${group.name}: the description is 155 characters or more`);
      for (const words of [group.title, group.description, group.sentence]) {
        if (words.trim() === '' || words.includes('!')) problems.push(`${group.name}: a hub word is empty or has an exclamation mark`);
      }
      if (group.intro.trim() === '' || group.intro.length > 45 || !/[^.!]\.$/.test(group.intro) || group.intro.includes('!')) problems.push(`${group.name}: the few words on the home page are empty, over 45 characters, or not one plain sentence`);
      if (deviceWords.test(group.intro)) problems.push(`${group.name}: the few words on the home page say where files go`);
      const claims = deviceWords.test([group.title, group.sentence, group.description].join(' '));
      if (claims && !group.claimsDevice) problems.push(`${group.name}: its words say where files go, but it does not declare claimsDevice`);
      if (group.claimsDevice) {
        const server = published.filter((tool) => tool.group === group.id && tool.runsIn !== 'browser').map((tool) => tool.id);
        if (server.length > 0) problems.push(`${group.name}: its words claim the device, but ${server.join(', ')} does not run in the browser`);
      }
    }
    const pageWordsOf = (key: 'title' | 'description') => [
      ...allPages(published).map(({ page }) => page[key]),
      ...all.filter((group) => published.some((tool) => tool.group === group.id)).map((group) => group[key]),
    ];
    for (const key of ['title', 'description'] as const) {
      const words = pageWordsOf(key);
      if (new Set(words).size !== words.length) problems.push(`a ${key} is shared by two tool or hub pages`);
    }
    return problems;
  }

  const organise = groups.find((group) => group.id === 'organise')!;
  const others = groups.filter((group) => group.id !== 'organise');
  const withOrganise = (change: Partial<Group>) => [{ ...organise, ...change }, ...others];

  it('are sound for every group', () => {
    expect(groupProblems(groups, tools)).toEqual([]);
  });

  it('use the agent\'s default addresses, the group name at the root, until the owner answers', () => {
    expect(groups.map((group) => group.slug)).toEqual([
      'organise-pages',
      'make-smaller-and-fix',
      'convert-to-pdf',
      'convert-from-pdf',
      'edit-and-sign',
      'protect',
      'read-and-check',
    ]);
  });

  it('fail when an address is a tool slug, a site page or a crawler file, or is used twice', () => {
    expect(groupProblems(withOrganise({ slug: 'merge-pdf' as HubSlug }), tools)).toContain('Organise pages: the address is a catalogue slug');
    // An unpublished catalogue slug is refused too.
    expect(groupProblems(withOrganise({ slug: 'pdf-viewer' as HubSlug }), tools)).toContain('Organise pages: the address is a catalogue slug');
    for (const slug of ['about', 'contact', '404', 'sitemap.xml', 'robots.txt']) {
      expect(groupProblems(withOrganise({ slug: slug as HubSlug }), tools), slug).toContain('Organise pages: the address is a site page or a crawler file');
    }
    expect(groupProblems(withOrganise({ slug: 'protect' }), tools)).toContain('a hub address is used twice');
    expect(groupProblems(withOrganise({ slug: 'Organise_Pages' as HubSlug }), tools)).toContain('Organise pages: the address is not lowercase with hyphens');
  });

  it('fail on a long title, a title without the brand or a long description', () => {
    expect(groupProblems(withOrganise({ title: `${'x'.repeat(50)} - PDFkaro` }), tools)).toContain(
      'Organise pages: the title is 60 characters or more, or does not end with the brand',
    );
    expect(groupProblems(withOrganise({ title: 'Organise PDF pages' }), tools)).toContain(
      'Organise pages: the title is 60 characters or more, or does not end with the brand',
    );
    expect(groupProblems(withOrganise({ description: 'x'.repeat(155) }), tools)).toContain('Organise pages: the description is 155 characters or more');
  });

  it('fail when a hub title or description repeats a tool page\'s', () => {
    const merge = tools.find((tool) => tool.id === 'merge-pdf')!.pages[0]!;
    expect(groupProblems(withOrganise({ title: merge.title }), tools)).toContain('a title is shared by two tool or hub pages');
    expect(groupProblems(withOrganise({ description: merge.description }), tools)).toContain('a description is shared by two tool or hub pages');
  });

  it('fail when words say where files go but the group does not declare it', () => {
    expect(groupProblems(withOrganise({ sentence: 'Tools that work in your browser.', claimsDevice: false, description: 'Organise.' }), tools)).toContain(
      'Organise pages: its words say where files go, but it does not declare claimsDevice',
    );
    for (const words of ['Files are not uploaded.', 'Your file never leaves.', 'It is not sent anywhere.', 'On your device.']) {
      expect(groupProblems(withOrganise({ sentence: words, description: 'Organise.', claimsDevice: false }), tools), words).toContain(
        'Organise pages: its words say where files go, but it does not declare claimsDevice',
      );
    }
  });

  it('fail, naming the group, for home page words that are empty, too long, shouted or about where files go', () => {
    const shape = 'Organise pages: the few words on the home page are empty, over 45 characters, or not one plain sentence';
    for (const intro of ['', '   ', 'Merge!', 'Merge and split', 'Merge, split, reorder, rotate, crop, resize and more.']) {
      expect(groupProblems(withOrganise({ intro }), tools), intro).toContain(shape);
    }
    for (const intro of ['Merge in your browser.', 'Files stay on your device.', 'Nothing is uploaded.']) {
      expect(groupProblems(withOrganise({ intro }), tools), intro).toContain('Organise pages: the few words on the home page say where files go');
    }
  });

  it('fail, naming the group, when a server tool joins a group whose words claim the device', () => {
    const merge = tools.find((tool) => tool.id === 'merge-pdf')!;
    const server: Tool = { ...merge, id: 'test-server-tool', runsIn: 'server', pages: [{ ...merge.pages[0]!, slug: 'word-to-pdf', title: 'Test - PDFkaro', description: 'Test.' }] };
    expect(groupProblems(groups, [...tools, server])).toContain(
      'Organise pages: its words claim the device, but test-server-tool does not run in the browser',
    );
  });

  // hold-phase-2-tools: the groups as the published build shows them, each partly held group with its launch words.
  const shownGroups = (all: Group[], declared: Tool[], published: Tool[]): Group[] =>
    all.map((group) => {
      const partlyHeld = declared.some((tool) => tool.group === group.id && !published.includes(tool));
      return partlyHeld && group.launchWords ? { ...group, ...group.launchWords } : group;
    });

  /** Everything wrong with what is held, as plain lines naming the tool or group (hold-phase-2-tools). */
  function heldProblems(all: Group[], declared: Tool[]): string[] {
    const problems: string[] = [];
    const published = toolsInBuild(declared, false);
    for (const tool of declared) {
      if (tool.held && tool.phase === 1) problems.push(`${tool.id}: a Phase 1 tool is held`);
      for (const page of tool.pages) if ((page.slug as string) === 'all') problems.push(`${tool.id}: a page's slug is "all", the preview's full-build folder`);
    }
    for (const group of all) {
      const inGroup = declared.filter((tool) => tool.group === group.id);
      const someHeld = inGroup.some((tool) => !published.includes(tool));
      const somePublished = inGroup.some((tool) => published.includes(tool));
      if (someHeld && somePublished && !group.launchWords) problems.push(`${group.name}: has held and published tools but no launch words`);
    }
    return problems;
  }

  describe('held tools (hold-phase-2-tools)', () => {
    const launch = toolsInBuild(tools, false);
    const withGroup = (id: string, change: Partial<Group>) => groups.map((group) => (group.id === id ? { ...group, ...change } : group));

    it('are sound: no Phase 1 tool is held, no page is called "all", and every partly held group has launch words', () => {
      expect(heldProblems(groups, tools)).toEqual([]);
    });

    it('fail, naming the tool, when a Phase 1 tool is marked held', () => {
      const merge = tools.find((tool) => tool.id === 'merge-pdf')!;
      expect(heldProblems(groups, tools.map((tool) => (tool === merge ? { ...merge, held: true as const } : tool)))).toContain('merge-pdf: a Phase 1 tool is held');
    });

    it('fail, naming the tool, when a page slug is "all"', () => {
      const merge = tools.find((tool) => tool.id === 'merge-pdf')!;
      const odd = { ...merge, pages: [{ ...merge.pages[0]!, slug: 'all' as never }] };
      expect(heldProblems(groups, tools.map((tool) => (tool === merge ? odd : tool)))).toContain(`merge-pdf: a page's slug is "all", the preview's full-build folder`);
    });

    it('fail, naming the group, when a group with held and published tools has no launch words', () => {
      expect(heldProblems(withGroup('organise', { launchWords: undefined }), tools)).toContain('Organise pages: has held and published tools but no launch words');
      // A group whose tools are all held needs none: it has no hub page in the published build.
      const allHeld = tools.map((tool) => (tool.group === 'protect' ? { ...tool, held: true as const, phase: 2 as const } : tool));
      expect(heldProblems(groups, allHeld).filter((line) => line.startsWith('Protect'))).toEqual([]);
    });

    it('meet every hub rule with the launch words in the published build, and the own words in the full build', () => {
      expect(groupProblems(shownGroups(groups, tools, launch), launch)).toEqual([]);
      expect(groupProblems(groups, tools)).toEqual([]);
    });

    it('fail the hub rules when launch words break them', () => {
      expect(groupProblems(shownGroups(withGroup('organise', { launchWords: { ...organise.launchWords!, title: 'Organise PDF pages' } }), tools, launch), launch)).toContain(
        'Organise pages: the title is 60 characters or more, or does not end with the brand',
      );
      expect(groupProblems(shownGroups(withGroup('organise', { launchWords: { ...organise.launchWords!, description: 'x'.repeat(155) } }), tools, launch), launch)).toContain(
        'Organise pages: the description is 155 characters or more',
      );
      const merge = tools.find((tool) => tool.id === 'merge-pdf')!.pages[0]!;
      expect(groupProblems(shownGroups(withGroup('organise', { launchWords: { ...organise.launchWords!, title: merge.title } }), tools, launch), launch)).toContain(
        'a title is shared by two tool or hub pages',
      );
      expect(groupProblems(shownGroups(withGroup('organise', { launchWords: { ...organise.launchWords!, sentence: 'In your browser.' }, claimsDevice: false, title: 'Organise - PDFkaro', description: 'Organise.', sentence: 'Organise.' }), tools, launch), launch)).toContain(
        'Organise pages: its words say where files go, but it does not declare claimsDevice',
      );
    });

    it('show the launch words on the partly held groups in the published build, and every group’s own words in the full build', () => {
      const launchHubs = hubPages(groups, launch, tools, '/');
      expect(groups.filter((each) => each.launchWords).map((each) => each.id)).toEqual(['organise', 'to-pdf', 'from-pdf']);
      for (const group of groups) {
        const own = { title: group.title, description: group.description, sentence: group.sentence };
        expect(launchHubs.find((hub) => hub.id === group.id), group.id).toMatchObject(group.launchWords ?? own);
        expect(hubPages(groups, tools, tools, '/').find((hub) => hub.id === group.id), group.id).toMatchObject(own);
      }
      // The launch words promise neither of the held jobs.
      expect(Object.values(groups.find((each) => each.id === 'organise')!.launchWords!).join(' ')).not.toMatch(/booklet|per sheet|on one sheet/i);
      for (const id of ['to-pdf', 'from-pdf']) expect(Object.values(groups.find((each) => each.id === id)!.launchWords!).join(' '), id).not.toMatch(/word|excel|powerpoint|web page/i);
    });
  });
});


describe('WebP and TIFF to PDF (add-heic-webp-tiff-to-pdf)', () => {
  it('is the only tool whose 20,000-page notice names the file, so every other tool keeps its notice as on main (stage 2, architect A3)', () => {
    expect(tools.filter((tool) => tool.widget?.namesLongFile).map((tool) => tool.id)).toEqual(['webp-tiff-to-pdf']);
  });

  it('writes the page memory limit in the site’s size words, from the one limit in tiff.ts', async () => {
    const { tiffBounds } = await import('../../src/engines/tiff');
    const words = tools.find((tool) => tool.id === 'webp-tiff-to-pdf')!.widget!;
    // format.ts counts MB in 1,024s, so 256 MiB is "256 MB".
    expect(words.tooLarge!.pageMemory).toBe(`This tool can convert pages that take up to ${tiffBounds.pageBytes / (1024 * 1024)} MB.`);
  });

  it('writes the pixel limit in its words from the one limit in budget.ts', async () => {
    const { pixelBudget } = await import('../../src/widget/budget');
    const words = tools.find((tool) => tool.id === 'webp-tiff-to-pdf')!.widget!;
    expect(words.tooLarge!.pixelsLimit).toBe(`This tool can convert pictures of up to ${pixelBudget / 1_000_000} million pixels.`);
  });

  const tool = tools.find((each) => each.id === 'webp-tiff-to-pdf')!;

  it('is one tool with two pages under Convert to PDF, taking WebP, TIFF, JPG and PNG, with no HEIC page', () => {
    expect(tool).toMatchObject({ group: 'to-pdf', runsIn: 'browser', phase: 2, accepts: ['image/webp', 'image/tiff', 'image/jpeg', 'image/png'] });
    expect(tool.pages.map((page) => page.slug)).toEqual(['webp-to-pdf', 'tiff-to-pdf']);
    expect(tool.pages.map((page) => page.name)).toEqual(['WebP to PDF', 'TIFF to PDF']);
    expect(tools.flatMap((each) => each.pages.map((page) => page.slug))).not.toContain('heic-to-pdf');
    for (const page of tool.pages) expect(page.accepts).toBeUndefined();
  });

  it('gives each page its words, titles under 60 characters and descriptions under 155', () => {
    expect(tool.pages.map(({ title, heading, sentence, summary }) => ({ title, heading, sentence, summary }))).toEqual([
      { title: 'Convert WebP to PDF in your browser - PDFkaro', heading: 'Convert WebP to PDF', sentence: 'Turn one or more WebP pictures into one PDF. Files stay on your device.', summary: 'Turn WebP pictures into one PDF.' },
      {
        title: 'Convert TIFF to PDF in your browser - PDFkaro',
        heading: 'Convert TIFF to PDF',
        sentence: 'Turn TIFF scans and faxes into one PDF, every page included. Files stay on your device.',
        summary: 'Turn TIFF scans and faxes into one PDF.',
      },
    ]);
    for (const page of tool.pages) {
      expect(page.title.length).toBeLessThan(60);
      expect(page.description.length).toBeLessThan(155);
      expect(page.description).toMatch(/stay on your device and are not uploaded/);
    }
  });

  it('carries the HEIC, too-large and browser words, and lists page counts only for files of several pages', () => {
    const words = tool.widget!;
    expect(words.listPages).toBe('when-several');
    expect(words.listNote).toBe('Each picture, and each page of a TIFF, becomes one page, in this order.');
    expect(words.unsupportedAdvice).toBe('Open it in a photo or scanning app, save a copy as a PNG or JPG, and add the copy.');
    expect(words.heicRefusal?.sentence).toBe('is a HEIC photo, which this tool cannot read.');
    expect(words.tooLarge?.row).toBe('Too large to convert');
    expect(words.browserCannot?.row).toBe('Cannot be read in this browser');
  });

  it('has words for too-large and browser outcomes exactly when an engine declares them', async () => {
    const { readdirSync } = await import('node:fs');
    for (const name of readdirSync('src/engines/tools').filter((each) => each.endsWith('.ts'))) {
      const id = name.slice(0, -3);
      const engine = (await import(`../../src/engines/tools/${name}`)) as { outcomes?: readonly string[] };
      const words = tools.find((each) => each.id === id)?.widget;
      expect(words?.tooLarge !== undefined, `${id} tooLarge`).toBe(engine.outcomes?.includes('too-large') === true);
      expect(words?.browserCannot !== undefined, `${id} browserCannot`).toBe(engine.outcomes?.includes('unsupported-browser') === true);
      // The shared budget's words (the work sentence and its advice when others take part of it) come with its outcome.
      if (engine.outcomes?.includes('shared-budget')) expect(words?.tooLarge?.workSharedAdvice, `${id} workSharedAdvice`).toBeDefined();
    }
  });

  it('has a first-bytes check for every type any tool accepts', async () => {
    const { hasFirstBytesCheck } = await import('../../src/widget/accept');
    for (const each of tools) for (const type of [...each.accepts, ...each.pages.flatMap((page) => page.accepts ?? [])]) expect(hasFirstBytesCheck(type), `${each.id} ${type}`).toBe(true);
  });

  it('updates the Convert to PDF hub words', () => {
    const hub = groups.find((group) => group.id === 'to-pdf')!;
    expect(hub.sentence).toBe('Tools that turn Word, Excel and PowerPoint files, saved web pages, JPG, PNG, WebP and TIFF pictures, text files and Markdown into a PDF.');
    expect(hub.launchWords!.sentence).toBe('Tools that turn JPG, PNG, WebP and TIFF pictures, text files and Markdown into a PDF.');
    expect(hub.description.length).toBeLessThan(155);
  });
});

/**
 * What is wrong with a form tool's words and inputs (add-form-fields, the tool-registry delta), as plain sentences;
 * none for a tool without form words. Run on every tool, and on entries made wrong on purpose.
 */
function formProblems(tool: Pick<Tool, 'id' | 'widget'>): string[] {
  const words = tool.widget;
  const form = words?.formFields;
  if (!words || !form) return [];
  const problems: string[] = [];
  const single: [string, string | undefined][] = [
    ['list heading', form.listHeading],
    ['characters note', form.charactersNote],
    ['plain-ASCII sentence', form.plainAscii],
    ['no-quotes sentence', form.plainAsciiNoQuotes],
    ['characters advice', form.charactersAdvice],
    ['unchanged sentence', form.unchanged],
    ['nothing-fillable sentence', form.nothingFillable],
    ['no-choice item', form.noChoice],
    ['no-fields heading', form.noFields?.heading],
    ['no-fields advice', form.noFields?.advice],
    // A form tool's own advice for a PDF too large inside to check (fix-page-tree-counts): required on every form tool.
    ['too-many-parts advice', form.treeAdvice],
  ];
  for (const [name, text] of single) if (!plain(text)) problems.push(`the ${name} is empty or not plain`);
  for (const reason of ['signature', 'script', 'read-only', 'cannot-fill-yet', 'cannot-check']) {
    const text = form.reasons && Object.hasOwn(form.reasons, reason) ? (form.reasons as Record<string, string>)[reason] : undefined;
    if (!plain(text)) problems.push(`the ${reason} reason is missing, empty or not plain`);
  }
  for (const reason of ['xfa-only', 'too-many-fields', 'too-large-to-check']) {
    const text = form.turnedAway && Object.hasOwn(form.turnedAway, reason) ? (form.turnedAway as Record<string, string>)[reason] : undefined;
    if (!plain(text)) problems.push(`the ${reason} advice is missing, empty or not plain`);
  }
  if (!plain(words.unsupportedHeading)) problems.push('no turned-away heading');
  if (!/apostrophe/i.test(form.plainAsciiNoQuotes ?? '')) problems.push('the no-quotes sentence does not name apostrophes');
  if (words.multiple || words.minFiles !== 1) problems.push('a form tool takes more than one file');
  if ((words.options ?? []).length > 0) problems.push('a form tool has options');
  if (words.items !== 'files') problems.push('a form tool lists pages');
  if (words.itemControls) problems.push('a form tool has item controls');
  if (words.itemToggle) problems.push('a form tool has an item toggle');
  if (words.itemTurns) problems.push('a form tool has item turns');
  return problems;
}

describe('form words (add-form-fields)', () => {
  const flatten = tools.find((each) => each.id === 'flatten-pdf')!;
  const form = {
    listHeading: 'Fields in this form',
    charactersNote: 'Text boxes take letters from English and other Western European languages, numbers and common marks.',
    plainAscii: 'This box takes English letters without accents, numbers and common marks.',
    plainAsciiNoQuotes: 'This box takes English letters without accents, numbers and common marks, but not apostrophes or the ` mark.',
    charactersAdvice: 'Other letters cannot be put in this box yet.',
    unchanged: 'Change at least one field first.',
    nothingFillable: 'None of these fields can be filled here.',
    noChoice: 'No choice',
    reasons: {
      signature: 'A signature field. Use Sign PDF for a signature.',
      script: 'This field runs a script, so it is left as it is.',
      'read-only': 'This field cannot be changed.',
      'cannot-fill-yet': 'This tool cannot fill this kind of field yet.',
      'cannot-check': 'This field could not be checked, so it is left as it is.',
    },
    noFields: { heading: 'has no form fields this tool can find.', advice: 'Choose another file.' },
    turnedAway: {
      'xfa-only': 'This form was made with XFA alone, which this tool cannot fill.',
      'too-many-fields': 'This form has more fields than this tool can list.',
      'too-large-to-check': 'Parts of this form are too large to check.',
    },
    treeAdvice: 'Open it in a PDF reader to fill it in.',
  };
  const entry = (changes: Partial<NonNullable<Tool['widget']>> = {}, words: Partial<typeof form> = {}): Tool => ({
    ...flatten,
    id: 'test-form',
    widget: { ...flatten.widget!, unsupportedHeading: 'cannot be filled by this tool.', formFields: { ...form, ...words }, ...changes } as NonNullable<Tool['widget']>,
  });

  it('are sound for every tool, and a sound test entry passes', () => {
    for (const tool of tools) expect(formProblems(tool), tool.id).toEqual([]);
    expect(formProblems(entry())).toEqual([]);
  });

  it('fail for words that are empty, not plain, or missing a reason', () => {
    expect(formProblems(entry({}, { listHeading: ' ' }))).toContain('the list heading is empty or not plain');
    expect(formProblems(entry({}, { unchanged: 'Change something!' }))).toContain('the unchanged sentence is empty or not plain');
    const fourReasons: Partial<typeof form.reasons> = { ...form.reasons };
    delete fourReasons.signature;
    expect(formProblems(entry({}, { reasons: fourReasons as typeof form.reasons }))).toContain('the signature reason is missing, empty or not plain');
    const twoReasons: Partial<typeof form.turnedAway> = { ...form.turnedAway };
    delete twoReasons['xfa-only'];
    expect(formProblems(entry({}, { turnedAway: twoReasons as typeof form.turnedAway }))).toContain('the xfa-only advice is missing, empty or not plain');
    expect(formProblems(entry({}, { noFields: { heading: 'has no fields.', advice: '' } }))).toContain('the no-fields advice is empty or not plain');
    // A form tool with no advice of its own for a file too large inside to check (fix-page-tree-counts).
    expect(formProblems(entry({}, { treeAdvice: undefined }))).toContain('the too-many-parts advice is empty or not plain');
  });

  it('fail with no turned-away heading, or a no-quotes sentence that does not name apostrophes', () => {
    expect(formProblems(entry({ unsupportedHeading: undefined }))).toContain('no turned-away heading');
    expect(formProblems(entry({}, { plainAsciiNoQuotes: 'This box takes English letters without accents.' }))).toContain('the no-quotes sentence does not name apostrophes');
  });

  it('fail for a form tool of two files, with an option, listing pages, or with item controls, a toggle or turns', () => {
    expect(formProblems(entry({ multiple: true }))).toContain('a form tool takes more than one file');
    expect(formProblems(entry({ minFiles: 2 }))).toContain('a form tool takes more than one file');
    const choice: ToolOption = { kind: 'choice', key: 'which', legend: 'Which', choices: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }], initial: 'a' };
    expect(formProblems(entry({ options: [choice] }))).toContain('a form tool has options');
    expect(formProblems(entry({ items: 'pages' }))).toContain('a form tool lists pages');
    expect(formProblems(entry({ itemControls: true }))).toContain('a form tool has item controls');
    expect(formProblems(entry({ itemToggle: { kind: 'take', label: 'Take' } }))).toContain('a form tool has an item toggle');
    expect(formProblems(entry({ itemTurns: true }))).toContain('a form tool has item turns');
  });

  it("refuses answers, fieldCount and formKey as any tool's option key or page preset key", () => {
    const merge = tools.find((each) => each.id === 'merge-pdf')!;
    for (const key of formKeys) {
      const choice: ToolOption = { kind: 'choice', key, legend: 'Which', choices: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }], initial: 'a' };
      const withOption: Tool = { ...merge, id: 'test-options', widget: { ...merge.widget!, options: [choice] } };
      expect(optionProblems(withOption, { 'test-options': { [key]: ['a', 'b'] } })).toContain(`${key}: the key is one a form tool's job carries`);
      const withPreset: Tool = { ...merge, id: 'test-options', pages: [{ ...merge.pages[0]!, preset: { [key]: 'x' } }] };
      expect(optionProblems(withPreset, {})).toContain(`${key}: the preset of ${merge.pages[0]!.slug} uses a form key`);
    }
  });

  it('refuses the plain-letter rules for a typed text', () => {
    const merge = tools.find((each) => each.id === 'merge-pdf')!;
    const text: TextOption = {
      kind: 'text',
      key: 'text',
      label: 'Watermark text',
      hint: 'Up to 50 characters, on one line. Use letters from English and other Western European languages, numbers and common marks.',
      emptySentence: 'Type the watermark text first.',
    };
    const tool: Tool = { ...merge, id: 'test-options', widget: { ...merge.widget!, options: [text] } };
    for (const characters of ['plain-ascii', 'plain-ascii-no-quotes']) {
      expect(optionProblems(tool, {}, { 'test-options': { text: { maxLength: 50, characters: characters as TextRule['characters'] } } })).toContain(
        'text: the character rule is for form answers only',
      );
    }
    expect(optionProblems(tool, {}, { 'test-options': { text: { maxLength: 50, characters: 'standard-font' } } })).toEqual([]);
  });
});

describe('placements (add-page-placement)', async () => {
  const { harnessTools } = await import('../../src/harness/tools');
  const { optionPlacements } = await import('../../src/widget/option-values');
  type Placements = typeof optionPlacements;
  const placement: PlacementOption = {
    kind: 'placement',
    key: 'places',
    label: 'Where to put the text',
    hint: 'Drag a box, or type where it goes.',
    itemName: 'box',
    itemsName: 'boxes',
    addLabel: 'Add a box on this page',
    emptySentence: 'Add a box first.',
    itemWithArticle: 'a box',
  };
  const way: ToolOption = { kind: 'choice', key: 'way', legend: 'How', choices: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }], initial: 'a' };
  const watermark = tools.find((each) => each.id === 'watermark-pdf');
  if (watermark === undefined || watermark.widget === undefined) throw new Error('watermark-pdf has no widget');
  const base = watermark.widget;
  const entry = (options: ToolOption[], change: Partial<Tool> = {}, widget: Partial<typeof base> = {}): Tool =>
    ({ ...watermark, id: 'test-place', ...change, widget: { ...base, ...widget, options } }) as Tool;
  const rule = { maxItems: 3, minSide: 12, initial: { width: 144, height: 48 }, keepShape: false };
  const placements: Placements = { 'test-place': { places: rule } };
  const problems = (tool: Tool, table: Placements = placements, thumbnails?: 'picture') =>
    [...optionProblems(tool, tool.widget?.options?.some((option) => option.key === 'way') ? { ...optionValues, 'test-place': { way: ['a', 'b'] } } : optionValues, optionTexts, optionDrawings, optionPictures, optionPasswords, table), ...placementToolProblems(tool, thumbnails)];

  it('are sound for every tool and both harness tools, and optionPlacements names only those', () => {
    for (const tool of tools) expect(problems(tool, optionPlacements), tool.id).toEqual([]);
    for (const tool of harnessTools) expect(problems(tool as unknown as Tool, optionPlacements), tool.id).toEqual([]);
    const known = [...tools.map((tool) => tool.id), ...harnessTools.map((tool) => tool.id)];
    for (const id of Object.keys(optionPlacements)) expect(known).toContain(id);
    // Edit PDF and Redact PDF have a placement (add-edit-pdf, add-picture-tools).
    expect(tools.filter((tool) => tool.widget?.options?.some((option) => option.kind === 'placement')).map((tool) => tool.id)).toEqual(['edit-pdf', 'redact-pdf']);
  });

  it('pass for a sound entry, first or after a choice, with its own refused sentence', () => {
    expect(problems(entry([placement]))).toEqual([]);
    expect(problems(entry([way, placement]), placements)).toEqual([]);
    expect(problems(entry([{ ...placement, refusedSentence: 'Where the box goes could not be used.' }]))).toEqual([]);
  });

  it('fail when a word is empty or not plain', () => {
    for (const name of ['label', 'hint', 'itemName', 'itemsName', 'addLabel', 'emptySentence'] as const) {
      expect(problems(entry([{ ...placement, [name]: ' ' }]))).toContain(`places: the ${name} is empty or not plain`);
      expect(problems(entry([{ ...placement, [name]: 'Yes!' }]))).toContain(`places: the ${name} is empty or not plain`);
    }
    expect(problems(entry([{ ...placement, refusedSentence: '' }]))).toContain('places: the refusedSentence is empty or not plain');
  });

  it('fail with no line in optionPlacements, or a line that belongs to no placement', () => {
    expect(problems(entry([placement]), {})).toContain('places: no line in optionPlacements');
    expect(problems(entry([placement]), { 'test-place': { places: rule, other: rule } })).toContain('other: in optionPlacements but not a placement of the tool');
    expect(problems(entry([{ ...placement, key: 'toString' }]), placements)).toContain('toString: no line in optionPlacements');
  });

  it('fail when the rule is out of its bounds', () => {
    const most = 'places: the most items is not a whole number from 1 to 1,000';
    const least = 'places: the smallest side is not from 1 to 144 points';
    const start = 'places: the starting size is smaller than the smallest side';
    const shape = 'places: keepShape is not true or false';
    for (const maxItems of [0, 1001, 1.5, Number.NaN]) expect(problems(entry([placement]), { 'test-place': { places: { ...rule, maxItems } } })).toContain(most);
    for (const minSide of [0.5, 145, Number.NaN, Number.POSITIVE_INFINITY]) expect(problems(entry([placement]), { 'test-place': { places: { ...rule, minSide } } })).toContain(least);
    expect(problems(entry([placement]), { 'test-place': { places: { ...rule, initial: { width: 11, height: 48 } } } })).toContain(start);
    expect(problems(entry([placement]), { 'test-place': { places: { ...rule, initial: { width: 144, height: Number.NaN } } } })).toContain(start);
    expect(problems(entry([placement]), { 'test-place': { places: { ...rule, keepShape: 'yes' as unknown as boolean } } })).toContain(shape);
    expect(problems(entry([placement]), { 'test-place': { places: { maxItems: 1, minSide: 1, initial: { width: 1, height: 1 }, keepShape: true } } })).toEqual([]);
    expect(problems(entry([placement]), { 'test-place': { places: { maxItems: 1000, minSide: 144, initial: { width: 144, height: 144 }, keepShape: false } } })).toEqual([]);
  });

  it('fail unless the tool takes one PDF and draws its thumbnails with PDF.js', () => {
    expect(problems(entry([placement], { accepts: ['application/pdf', 'image/png'] }))).toContain('a tool with a placement must accept PDF only');
    expect(problems(entry([placement], {}, { multiple: true }))).toContain('a tool with a placement must take one file');
    expect(problems(entry([placement], {}, { minFiles: 2 }))).toContain('a tool with a placement must take one file');
    expect(problems(entry([placement]), placements, 'picture')).toContain("a tool with a placement must leave its thumbnails to PDF.js");
    // A tool with none is never asked.
    expect(placementToolProblems(entry([way], { accepts: ['image/png'] }), 'picture')).toEqual([]);
  });

  it('fail when the key is used twice, by a preset, or by the items', () => {
    expect(problems(entry([placement, { ...placement }]))).toContain('an option key is used twice');
    expect(problems(entry([placement], { pages: watermark.pages.map((page) => ({ ...page, preset: { places: 'x' } })) }))).toContain(`places: the preset of ${watermark.pages[0]!.slug} uses the key`);
    expect(problems(entry([{ ...placement, key: 'order' }]), { 'test-place': { order: rule } })).toContain("order: the key is one the page's items send");
  });
});

describe('placement kinds (add-placement-contents)', async () => {
  const { harnessTools } = await import('../../src/harness/tools');
  type Placements = typeof optionPlacements;
  const kinds: PlacementOption['kinds'] = [
    { value: 'box', name: 'box', names: 'boxes', withArticle: 'a box', option: 'Box', note: 'A box holds no words.' },
    { value: 'label', name: 'label', names: 'labels', withArticle: 'a label', option: 'Label', text: { label: 'Words', hint: `Up to 20 characters. ${ruleAdvice['standard-font']}` } },
  ];
  const placement: PlacementOption = {
    kind: 'placement',
    key: 'places',
    label: 'Where to put the items',
    hint: 'Drag an item, or type where it goes.',
    itemName: 'item',
    itemsName: 'items',
    itemWithArticle: 'an item',
    addLabel: 'Add it on this page',
    emptySentence: 'Add an item first.',
    kinds,
    contentsKey: 'items',
    kindLabel: 'What to add',
  };
  const plainPlacement: PlacementOption = {
    kind: 'placement',
    key: 'places',
    label: 'Where to put the box',
    hint: 'Drag a box.',
    itemName: 'box',
    itemsName: 'boxes',
    itemWithArticle: 'a box',
    addLabel: 'Add a box on this page',
    emptySentence: 'Add a box first.',
  };
  const way: ToolOption = { kind: 'choice', key: 'way', legend: 'How', choices: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }], initial: 'a' };
  const watermark = tools.find((each) => each.id === 'watermark-pdf');
  if (watermark === undefined || watermark.widget === undefined) throw new Error('watermark-pdf has no widget');
  const base = watermark.widget;
  const entry = (options: ToolOption[], change: Partial<Tool> = {}): Tool => ({ ...watermark, id: 'test-place', ...change, widget: { ...base, options } }) as Tool;
  const kindRules: PlacementRule['kinds'] = { box: { initial: { width: 72, height: 72 } }, label: { text: { maxLength: 20, characters: 'standard-font' } } };
  const rule: PlacementRule = { maxItems: 3, minSide: 12, initial: { width: 144, height: 48 }, keepShape: false, kinds: kindRules };
  const plainRule: PlacementRule = { maxItems: 3, minSide: 12, initial: { width: 144, height: 48 }, keepShape: false };
  const table = (each: PlacementRule = rule): Placements => ({ 'test-place': { places: each } });
  const problems = (tool: Tool, placements: Placements = table()) =>
    optionProblems(tool, tool.widget?.options?.some((option) => option.key === 'way') ? { ...optionValues, 'test-place': { way: ['a', 'b'] } } : optionValues, optionTexts, optionDrawings, optionPictures, optionPasswords, placements);
  const withKind = (index: number, change: Record<string, unknown>) => ({ ...placement, kinds: kinds.map((kind, at) => (at === index ? { ...kind, ...change } : kind)) });

  it('are sound for a sound entry and for the three harness tools, the third checked by importing it', () => {
    expect(problems(entry([placement]))).toEqual([]);
    expect(problems(entry([way, placement]))).toEqual([]);
    expect(problems(entry([plainPlacement]), table(plainRule))).toEqual([]);
    expect(harnessTools.map((tool) => tool.id)).toEqual(['harness-placement', 'harness-placement-shape', 'harness-placement-kinds', 'harness-placement-pictures']);
    for (const tool of harnessTools) expect(problems(tool as unknown as Tool, optionPlacements), tool.id).toEqual([]);
    // Edit PDF, with kinds, and Redact PDF, with none, are the tools with a placement, and both are sound.
    const published = tools.filter((tool) => tool.widget?.options?.some((option) => option.kind === 'placement'));
    expect(published.map((tool) => tool.id)).toEqual(['edit-pdf', 'redact-pdf']);
    for (const tool of published) expect(problems(tool, optionPlacements), tool.id).toEqual([]);
  });

  it('fail when a kind word is empty or not plain', () => {
    for (const name of ['name', 'names', 'withArticle', 'option', 'note'] as const) {
      expect(problems(entry([withKind(0, { [name]: ' ' })]))).toContain(`places: the box kind's ${name} is empty or not plain`);
      expect(problems(entry([withKind(0, { [name]: 'Yes!' })]))).toContain(`places: the box kind's ${name} is empty or not plain`);
    }
    expect(problems(entry([withKind(1, { text: { label: '', hint: kinds[1]!.text!.hint } })]))).toContain("places: the label kind's text label is empty or not plain");
    expect(problems(entry([withKind(1, { text: { label: 'Words', hint: 'Go!' } })]))).toContain("places: the label kind's text hint is empty or not plain");
    // A note is optional: left out, nothing is wrong.
    expect(problems(entry([withKind(0, { note: undefined })]))).toEqual([]);
  });

  it('fail when the item name with its article, or the drop-down label, is missing or not plain', () => {
    expect(problems(entry([{ ...placement, itemWithArticle: '' }]))).toContain('places: the itemWithArticle is empty or not plain');
    expect(problems(entry([{ ...plainPlacement, itemWithArticle: 'a box!' }]), table(plainRule))).toContain('places: the itemWithArticle is empty or not plain');
    expect(problems(entry([{ ...placement, kindLabel: undefined }]))).toContain('places: the kindLabel is empty or not plain');
    expect(problems(entry([{ ...placement, kindLabel: 'Pick!' }]))).toContain('places: the kindLabel is empty or not plain');
  });

  it('fail when kind values are not unique lower-case words, or there are none', () => {
    expect(problems(entry([withKind(1, { value: 'box' })]))).toContain('places: a kind value is listed twice');
    for (const value of ['Box', 'two words', '', 'box1', 'é']) expect(problems(entry([withKind(0, { value })]), table({ ...rule, kinds: { [value]: {}, label: kindRules!.label! } }))).toContain(`places: the kind value "${value}" is not a lower-case word`);
    expect(problems(entry([{ ...placement, kinds: [] }]), table({ ...rule, kinds: {} }))).toContain('places: kinds is empty');
  });

  it('fail when the registry and the module line name different kinds', () => {
    expect(problems(entry([placement]), table({ ...rule, kinds: { box: {} } }))).toContain('places: the kinds are not those of optionPlacements');
    expect(problems(entry([placement]), table({ ...rule, kinds: { ...kindRules, extra: {} } }))).toContain('places: the kinds are not those of optionPlacements');
    expect(problems(entry([placement]), table(plainRule))).toContain('places: the kinds are not those of optionPlacements');
    // Only own keys count.
    expect(problems(entry([withKind(0, { value: 'tostring' })]), table({ ...rule, kinds: { label: kindRules!.label! } }))).toContain('places: the kinds are not those of optionPlacements');
  });

  it('fail when a kind holds a text field exactly when its rule does not hold a text rule, or the text rule is out of bounds', () => {
    expect(problems(entry([withKind(0, { text: { label: 'Words', hint: `Up to 20 characters. ${ruleAdvice['standard-font']}` } })]))).toContain("places: the box kind's text field and its rule's text do not match");
    expect(problems(entry([withKind(1, { text: undefined })]))).toContain("places: the label kind's text field and its rule's text do not match");
    for (const maxLength of [0, 1001, 2.5, Number.NaN]) {
      expect(problems(entry([placement]), table({ ...rule, kinds: { ...kindRules, label: { text: { maxLength, characters: 'standard-font' } } } }))).toContain("places: the label kind's most characters is not a whole number from 1 to 1,000");
    }
    expect(problems(entry([withKind(1, { text: { label: 'Words', hint: `Up to 1,000 characters. ${ruleAdvice['standard-font']}` } })]), table({ ...rule, kinds: { ...kindRules, label: { text: { maxLength: 1000, characters: 'standard-font' } } } }))).toEqual([]);
    expect(problems(entry([placement]), table({ ...rule, kinds: { ...kindRules, label: { text: { maxLength: 20, characters: 'emoji' as 'standard-font' } } } }))).toContain("places: the label kind's character rule is not known");
    expect(problems(entry([withKind(1, { text: { label: 'Words', hint: 'Up to 20 characters.' } })]))).toContain("places: the label kind's hint does not end with what its rule takes");
    expect(problems(entry([withKind(1, { text: { label: 'Words', hint: `Up to 30 characters. ${ruleAdvice['standard-font']}` } })]))).toContain("places: the label kind's hint names 30 characters, not the most characters");
  });

  it("fail when a kind's own starting size is smaller than the smallest side", () => {
    expect(problems(entry([placement]), table({ ...rule, kinds: { ...kindRules, box: { initial: { width: 11, height: 72 } } } }))).toContain("places: the box kind's starting size is smaller than the smallest side");
    expect(problems(entry([placement]), table({ ...rule, kinds: { ...kindRules, box: { initial: { width: 72, height: Number.NaN } } } }))).toContain("places: the box kind's starting size is smaller than the smallest side");
    expect(problems(entry([placement]), table({ ...rule, kinds: { ...kindRules, box: { initial: { width: 12, height: 12 } } } }))).toEqual([]);
  });

  it('fail when the contents key is missing, not a plain word, or one another part of the job uses', () => {
    expect(problems(entry([{ ...placement, contentsKey: undefined }]))).toContain('places: a placement with kinds has no contents key');
    expect(problems(entry([{ ...placement, contentsKey: 'two words' }]))).toContain('two words: the contents key is not a plain word');
    expect(problems(entry([{ ...placement, contentsKey: 'passwords' }]))).toContain('passwords: the contents key is one the worker sends');
    for (const key of ['cuts', 'pages', 'turns', 'order']) expect(problems(entry([{ ...placement, contentsKey: key }])), key).toContain(`${key}: the contents key is one the page's items send`);
    for (const key of ['answers', 'fieldCount', 'formKey']) expect(problems(entry([{ ...placement, contentsKey: key }])), key).toContain(`${key}: the contents key is one a form tool's job carries`);
    expect(problems(entry([way, { ...placement, contentsKey: 'way' }]))).toContain('way: the contents key is used by another option');
    expect(problems(entry([{ ...placement, contentsKey: 'places' }]))).toContain('places: the contents key is used by another option');
    expect(problems(entry([placement], { pages: watermark.pages.map((page) => ({ ...page, preset: { items: 'x' } })) }))).toContain(`items: the preset of ${watermark.pages[0]!.slug} uses the contents key`);
    // Two placements in one tool never share a contents key (stage 2, code 4).
    const second = { ...placement, key: 'more' };
    const both = { 'test-place': { places: rule, more: rule } };
    expect(problems(entry([placement, second]), both)).toContain('items: the contents key is used by another placement');
    expect(problems(entry([placement, { ...second, contentsKey: 'moreItems' }]), both)).toEqual([]);
  });

  it('fail when a placement with no kinds gives a contents key, a drop-down label, or its module line gives kinds', () => {
    expect(problems(entry([{ ...plainPlacement, contentsKey: 'items' }]), table(plainRule))).toContain('places: a placement with no kinds has a contents key');
    expect(problems(entry([{ ...plainPlacement, kindLabel: 'What to add' }]), table(plainRule))).toContain('places: a placement with no kinds has a kindLabel');
    expect(problems(entry([plainPlacement]), table(rule))).toContain('places: the kinds are not those of optionPlacements');
  });
});

describe('placement pictures (add-placement-pictures)', async () => {
  const { harnessTools } = await import('../../src/harness/tools');
  type Placements = typeof optionPlacements;
  const photoWords = {
    label: 'Picture',
    pickLabel: 'Choose a picture',
    againLabel: 'Choose another picture',
    hint: 'A JPG or PNG picture. One over 8 MB or 16 million pixels still works but makes the file large.',
    acceptsName: 'a JPG or PNG picture',
  };
  const kinds: PlacementOption['kinds'] = [
    { value: 'box', name: 'box', names: 'boxes', withArticle: 'a box', option: 'Box' },
    { value: 'photo', name: 'photo', names: 'photos', withArticle: 'a photo', option: 'Photo', picture: photoWords },
  ];
  const placement: PlacementOption = {
    kind: 'placement',
    key: 'places',
    label: 'Where to put the photos',
    hint: 'Drag an item, or type where it goes.',
    itemName: 'item',
    itemsName: 'items',
    itemWithArticle: 'an item',
    addLabel: 'Add it on this page',
    emptySentence: 'Add an item first.',
    kinds,
    contentsKey: 'items',
    kindLabel: 'What to add',
    picturesKey: 'pictures',
  };
  const way: ToolOption = { kind: 'choice', key: 'way', legend: 'How', choices: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }], initial: 'a' };
  const watermark = tools.find((each) => each.id === 'watermark-pdf');
  if (watermark === undefined || watermark.widget === undefined) throw new Error('watermark-pdf has no widget');
  const base = watermark.widget;
  const entry = (options: ToolOption[], change: Partial<Tool> = {}): Tool => ({ ...watermark, id: 'test-place', ...change, widget: { ...base, options } }) as Tool;
  const photoRule: PictureRule = { types: ['image/jpeg', 'image/png'], noticeBytes: 8 * megabyte, noticePixels: 16_000_000 };
  const kindRules: PlacementRule['kinds'] = { box: {}, photo: { picture: photoRule, initial: { width: 144, height: 144 } } };
  const rule: PlacementRule = { maxItems: 100, minSide: 12, initial: { width: 144, height: 48 }, keepShape: false, kinds: kindRules };
  const table = (each: PlacementRule = rule): Placements => ({ 'test-place': { places: each } });
  const withPhoto = (change: Record<string, unknown>) => table({ ...rule, kinds: { ...kindRules, photo: { ...kindRules!.photo!, ...change } } });
  const problems = (tool: Tool, placements: Placements = table()) =>
    optionProblems(tool, tool.widget?.options?.some((option) => option.key === 'way') ? { ...optionValues, 'test-place': { way: ['a', 'b'] } } : optionValues, optionTexts, optionDrawings, optionPictures, optionPasswords, placements);
  const withKind = (change: Record<string, unknown>) => ({ ...placement, kinds: kinds.map((kind, at) => (at === 1 ? { ...kind, ...change } : kind)) });

  it('are sound for a sound entry and for the fourth harness tool, checked by importing it, and for no published tool', () => {
    expect(problems(entry([placement]))).toEqual([]);
    expect(problems(entry([way, placement]))).toEqual([]);
    const fourth = harnessTools.find((tool) => tool.id === 'harness-placement-pictures');
    expect(fourth).toBeDefined();
    for (const tool of harnessTools) expect(problems(tool as unknown as Tool, optionPlacements), tool.id).toEqual([]);
    // No published tool has a kind that holds a picture yet (add-edit-pdf-images adds Edit PDF's).
    const withPictures = tools.filter((tool) => tool.widget?.options?.some((option) => option.kind === 'placement' && option.kinds?.some((kind) => kind.picture !== undefined)));
    expect(withPictures).toEqual([]);
    for (const tool of tools) {
      for (const option of tool.widget?.options ?? []) if (option.kind === 'placement') expect(option.picturesKey, tool.id).toBeUndefined();
    }
  });

  it('fail when a kind holds both words and a picture, in the registry or in its rule', () => {
    const text = { label: 'Words', hint: `Up to 20 characters. ${ruleAdvice['standard-font']}` };
    expect(problems(entry([withKind({ text })]), withPhoto({ text: { maxLength: 20, characters: 'standard-font' } }))).toContain('places: the photo kind holds both words and a picture');
    expect(problems(entry([withKind({ text })]), withPhoto({ text: { maxLength: 20, characters: 'standard-font' } }))).toContain("places: the photo kind's rule holds both a text and a picture");
  });

  it('fail when a kind holds picture words exactly when its rule holds no picture rule', () => {
    expect(problems(entry([withKind({ picture: undefined })]))).toContain("places: the photo kind's picture field and its rule's picture do not match");
    expect(problems(entry([placement]), withPhoto({ picture: undefined }))).toContain("places: the photo kind's picture field and its rule's picture do not match");
  });

  it('fail when a picture word is empty or not plain', () => {
    const named: [keyof typeof photoWords | 'largeAdvice', string][] = [
      ['label', 'label'],
      ['pickLabel', 'pick label'],
      ['againLabel', 'again label'],
      ['hint', 'hint'],
      ['acceptsName', 'accepts name'],
      ['largeAdvice', 'large advice'],
    ];
    for (const [key, name] of named) {
      expect(problems(entry([withKind({ picture: { ...photoWords, [key]: ' ' } })])), key).toContain(`places: the photo kind's picture ${name} is empty or not plain`);
      expect(problems(entry([withKind({ picture: { ...photoWords, [key]: 'Go!' } })])), key).toContain(`places: the photo kind's picture ${name} is empty or not plain`);
    }
    expect(problems(entry([withKind({ picture: { ...photoWords, largeAdvice: 'Save a smaller copy.' } })]))).toEqual([]);
  });

  it('fail when the types or notice sizes are out of bounds, or the hint names another size', () => {
    for (const types of [[], ['image/jpeg', 'image/jpeg'], ['image/webp'], ['image/jpeg', 'image/png', 'image/gif']]) {
      expect(problems(entry([placement]), withPhoto({ picture: { ...photoRule, types } })), types.join()).toContain("places: the photo kind's the types are not JPG, PNG or both, once each");
    }
    for (const noticeBytes of [0, 51 * megabyte, 1.5 * megabyte]) {
      expect(problems(entry([placement]), withPhoto({ picture: { ...photoRule, noticeBytes } }))).toContain("places: the photo kind's the notice size is not a whole number of MB from 1 to 50");
    }
    for (const noticePixels of [0, 101_000_000, 1_500_000]) {
      expect(problems(entry([placement]), withPhoto({ picture: { ...photoRule, noticePixels } }))).toContain("places: the photo kind's the notice pixels are not a whole number of millions from 1 to 100");
    }
    expect(problems(entry([withKind({ picture: { ...photoWords, hint: 'A JPG or PNG picture. One over 9 MB still works.' } })]))).toContain("places: the photo kind's the hint names 9 MB, not the notice size");
    expect(problems(entry([placement]), withPhoto({ picture: { ...photoRule, types: ['image/png'] } }))).toEqual([]);
  });

  it('fail when the most items passes the shared item cap', () => {
    expect(maxPlacedItems).toBe(1000);
    expect(problems(entry([placement]), table({ ...rule, maxItems: maxPlacedItems + 1 }))).toContain('places: the most items is not a whole number from 1 to 1,000');
    expect(problems(entry([placement]), table({ ...rule, maxItems: maxPlacedItems }))).toEqual([]);
  });

  it('fail when the pictures key is missing with a picture kind, or given with none', () => {
    expect(problems(entry([{ ...placement, picturesKey: undefined }]))).toContain('places: a placement with a picture kind has no pictures key');
    const noPicture: PlacementOption = { ...placement, kinds: [kinds[0]!] };
    expect(problems(entry([noPicture]), table({ ...rule, kinds: { box: {} } }))).toContain('places: a placement with no picture kind has a pictures key');
    expect(problems(entry([{ ...noPicture, picturesKey: undefined }]), table({ ...rule, kinds: { box: {} } }))).toEqual([]);
  });

  it('fail when the pictures key is not a plain word, or one another part of the job uses', () => {
    expect(problems(entry([{ ...placement, picturesKey: 'two words' }]))).toContain('two words: the pictures key is not a plain word');
    expect(problems(entry([{ ...placement, picturesKey: 'passwords' }]))).toContain('passwords: the pictures key is one the worker sends');
    for (const key of ['cuts', 'pages', 'turns', 'order']) expect(problems(entry([{ ...placement, picturesKey: key }])), key).toContain(`${key}: the pictures key is one the page's items send`);
    for (const key of ['answers', 'fieldCount', 'formKey']) expect(problems(entry([{ ...placement, picturesKey: key }])), key).toContain(`${key}: the pictures key is one a form tool's job carries`);
    expect(problems(entry([{ ...placement, picturesKey: 'places' }]))).toContain('places: the pictures key is used by another option');
    expect(problems(entry([{ ...placement, picturesKey: 'items' }]))).toContain('items: the pictures key is the contents key');
    expect(problems(entry([way, { ...placement, picturesKey: 'way' }]))).toContain('way: the pictures key is used by another option');
    expect(problems(entry([placement], { pages: watermark.pages.map((page) => ({ ...page, preset: { pictures: 'x' } })) }))).toContain(`pictures: the preset of ${watermark.pages[0]!.slug} uses the pictures key`);
    const second = { ...placement, key: 'more', contentsKey: 'moreItems', picturesKey: 'morePictures' };
    const both = { 'test-place': { places: rule, more: rule } };
    expect(problems(entry([placement, second]), both)).toEqual([]);
    expect(problems(entry([placement, { ...second, picturesKey: 'pictures' }]), both)).toContain('pictures: the pictures key is used by another placement');
    expect(problems(entry([placement, { ...second, contentsKey: 'pictures' }]), both)).toContain('pictures: the pictures key is used by another placement');
  });
});

/**
 * What is wrong with a tool's next steps (add-next-steps, design decision 6), each problem naming the tool and, for a
 * page's own check, the page. For the tool: at most three steps, none twice, none a page of its own. For each page,
 * judged by its own output extension (a PDF by default; `'picture'` is a JPG or a PNG; a zip is never counted, as it
 * gets no next steps): every published step accepts a kind of file the page can give; a page that can give a PDF has a
 * published step; a page that can give a picture names Image to PDF, and that page is published. Run on every tool, and on copies made wrong on
 * purpose so each check is seen to fail.
 */
function nextStepProblems(tool: Tool, all: readonly Tool[]): string[] {
  const problems: string[] = [];
  const steps = tool.nextSteps;
  const own = new Set(tool.pages.map((page) => page.slug));
  if (steps.length > maxNextSteps) problems.push(`${tool.id}: names ${steps.length} next steps, more than three`);
  if (new Set(steps).size !== steps.length) problems.push(`${tool.id}: names a next step twice`);
  for (const slug of steps) if (own.has(slug)) problems.push(`${tool.id}: names its own page ${slug} as a next step`);
  const published = new Map(allPages([...all]).map((entry) => [entry.page.slug, entry]));
  for (const page of tool.pages) {
    const named = pageWords(tool, page)?.outputExtension ?? 'pdf';
    const gives: OutputExtension[] = named === 'picture' ? ['jpg', 'png'] : [named];
    const types = gives.map((extension) => outputType(extension));
    const shown = steps.filter((slug) => published.has(slug) && !own.has(slug));
    for (const slug of shown) {
      if (!acceptsFor(published.get(slug)!).some((type) => types.includes(type))) {
        problems.push(`${tool.id} ${page.slug}: next step ${slug} takes none of what the page gives (${gives.join(', ')})`);
      }
    }
    // A viewer gives no file (View PDF), so it names no step at all.
    if (tool.widget?.viewer) {
      if (steps.length > 0) problems.push(`${tool.id}: gives no file but names a next step`);
      continue;
    }
    if (gives.includes('pdf') && shown.length === 0) problems.push(`${tool.id} ${page.slug}: gives a PDF but names no published next step`);
    if (gives.some((extension) => extension === 'jpg' || extension === 'png') && !shown.includes('image-to-pdf')) {
      problems.push(`${tool.id} ${page.slug}: gives a picture but does not name a published Image to PDF`);
    }
  }
  return problems;
}

describe('next steps', () => {
  const byId = (id: string) => tools.find((each) => each.id === id)!;
  const swap = (changed: Tool): Tool[] => tools.map((each) => (each.id === changed.id ? changed : each));
  const problemsOf = (changed: Tool, all: Tool[] = swap(changed)) => nextStepProblems(changed, all);

  it('are sound for every tool', () => {
    for (const each of tools) expect(nextStepProblems(each, tools), each.id).toEqual([]);
  });

  it('are sound in the published build: every launch page that gives a PDF names a step published there (hold-phase-2-tools)', () => {
    const launch = toolsInBuild(tools, false);
    for (const each of launch) expect(nextStepProblems(each, launch), each.id).toEqual([]);
    // A launch tool whose only steps are held names no published step in that build.
    const rotate = { ...byId('rotate-pdf'), nextSteps: ['pdf-booklet'] } as Tool;
    const withRotate = launch.map((each) => (each.id === rotate.id ? rotate : each));
    expect(nextStepProblems(rotate, withRotate)).toEqual(['rotate-pdf rotate-pdf: gives a PDF but names no published next step']);
  });

  it('are named by every published tool, as a list, and harness tools name none', () => {
    for (const each of tools) expect(Array.isArray(each.nextSteps), each.id).toBe(true);
    for (const each of harnessTools) expect(each.nextSteps).toEqual([]);
  });

  it('are the drafts of design decision 4', () => {
    const lists = Object.fromEntries(tools.map((each) => [each.id, each.nextSteps]));
    expect(lists).toEqual({
      'merge-pdf': ['compress-pdf', 'add-page-numbers-to-pdf', 'protect-pdf'],
      'split-pdf': ['compress-pdf', 'merge-pdf', 'rotate-pdf'],
      'extract-pdf-pages': ['compress-pdf', 'merge-pdf', 'rotate-pdf'],
      'delete-pdf-pages': ['compress-pdf', 'add-page-numbers-to-pdf', 'merge-pdf'],
      'rearrange-pdf-pages': ['add-page-numbers-to-pdf', 'compress-pdf', 'merge-pdf'],
      'rotate-pdf': ['compress-pdf', 'merge-pdf', 'rearrange-pdf-pages'],
      'crop-pdf': ['resize-pdf', 'compress-pdf', 'merge-pdf'],
      'resize-pdf': ['add-page-numbers-to-pdf', 'compress-pdf', 'merge-pdf'],
      'images-to-pdf': ['compress-pdf', 'merge-pdf', 'add-page-numbers-to-pdf'],
      'compress-pdf': ['merge-pdf', 'split-pdf', 'protect-pdf'],
      'compress-to-target': ['fill-pdf-form', 'sign-pdf', 'protect-pdf'],
      'grayscale-pdf': ['compress-pdf', 'merge-pdf', 'protect-pdf'],
      'repair-pdf': ['compress-pdf', 'merge-pdf', 'split-pdf'],
      'flatten-pdf': ['compress-pdf', 'merge-pdf', 'protect-pdf'],
      'webp-tiff-to-pdf': ['compress-pdf', 'merge-pdf', 'add-page-numbers-to-pdf'],
      'scan-to-pdf': ['compress-pdf', 'merge-pdf', 'add-page-numbers-to-pdf'],
      'text-to-pdf': ['add-page-numbers-to-pdf', 'merge-pdf', 'protect-pdf'],
      'pdf-to-images': ['image-to-pdf'],
      'pdf-to-text': [],
      'extract-images': ['image-to-pdf'],
      'pdf-to-markdown': [],
      'add-page-numbers': ['compress-pdf', 'protect-pdf', 'sign-pdf'],
      'watermark-pdf': ['compress-pdf', 'protect-pdf', 'add-page-numbers-to-pdf'],
      'sign-pdf': ['compress-pdf', 'protect-pdf', 'merge-pdf'],
      'fill-pdf-form': ['sign-pdf', 'flatten-pdf', 'compress-pdf'],
      'edit-pdf': ['sign-pdf', 'compress-pdf', 'protect-pdf'],
      'edit-metadata': ['protect-pdf', 'compress-pdf', 'pdf-bookmarks'],
      'header-footer': ['compress-pdf', 'add-page-numbers-to-pdf', 'protect-pdf'],
      'bates-numbering': ['protect-pdf', 'compress-pdf', 'split-pdf'],
      'edit-bookmarks': ['split-pdf', 'compress-pdf', 'edit-pdf-metadata'],
      'protect-pdf': ['compress-pdf'],
      'unlock-pdf': ['compress-pdf', 'merge-pdf', 'split-pdf'],
      'add-blank-pages': ['add-page-numbers-to-pdf', 'compress-pdf', 'merge-pdf'],
      'pages-per-sheet': ['compress-pdf', 'add-page-numbers-to-pdf', 'merge-pdf'],
      'pdf-booklet': ['compress-pdf', 'protect-pdf'],
      'interleave-pdf': ['rearrange-pdf-pages', 'delete-pdf-pages', 'compress-pdf'],
      'remove-metadata': ['protect-pdf', 'compress-pdf'],
      'redact-pdf': ['protect-pdf', 'compress-pdf'],
      'pdf-viewer': [],
      'pdf-info': [],
      'compare-pdf': [],
      'ocr-pdf': ['pdf-to-text', 'compress-pdf', 'split-pdf'],
      'certificate-sign': ['pdf-to-jpg'],
      'word-to-pdf': ['compress-pdf', 'merge-pdf', 'protect-pdf'],
      'excel-to-pdf': ['compress-pdf', 'merge-pdf', 'protect-pdf'],
      'powerpoint-to-pdf': ['compress-pdf', 'merge-pdf', 'protect-pdf'],
      'web-page-to-pdf': ['compress-pdf', 'merge-pdf', 'protect-pdf'],
      'pdf-to-word': [],
      'pdf-to-excel': [],
      'pdf-to-powerpoint': [],
    });
  });

  it('fail on a fourth step, a repeat or one of the tool\'s own pages, naming the tool', () => {
    const merge = byId('merge-pdf');
    expect(problemsOf({ ...merge, nextSteps: ['compress-pdf', 'add-page-numbers-to-pdf', 'protect-pdf', 'split-pdf'] })).toEqual([
      'merge-pdf: names 4 next steps, more than three',
    ]);
    expect(problemsOf({ ...merge, nextSteps: ['compress-pdf', 'compress-pdf'] })).toEqual(['merge-pdf: names a next step twice']);
    expect(problemsOf({ ...merge, nextSteps: ['compress-pdf', 'merge-pdf'] })).toEqual(['merge-pdf: names its own page merge-pdf as a next step']);
    const target = byId('compress-to-target');
    expect(problemsOf({ ...target, nextSteps: ['sign-pdf', 'compress-pdf-to-1mb'] })).toEqual([
      'compress-to-target: names its own page compress-pdf-to-1mb as a next step',
    ]);
  });

  it('fail on a step a page\'s output cannot reach, judged page by page', () => {
    // PDF to text gives text, which no published tool takes.
    expect(problemsOf({ ...byId('pdf-to-text'), nextSteps: ['merge-pdf'] })).toEqual([
      'pdf-to-text pdf-to-text: next step merge-pdf takes none of what the page gives (txt)',
    ]);
    // A step taking JPG only fails on /pdf-to-png and not on /pdf-to-jpg.
    const images = byId('images-to-pdf');
    const jpgOnly = { ...images, pages: images.pages.map((page) => (page.slug === 'jpg-to-pdf' ? { ...page, accepts: ['image/jpeg'] } : page)) };
    const toImages = { ...byId('pdf-to-images'), nextSteps: ['image-to-pdf', 'jpg-to-pdf'] } as Tool;
    const all = tools.map((each) => (each.id === images.id ? jpgOnly : each.id === toImages.id ? toImages : each));
    expect(problemsOf(toImages, all)).toEqual(['pdf-to-images pdf-to-png: next step jpg-to-pdf takes none of what the page gives (png)']);
    // A PDF tool naming a picture tool.
    expect(problemsOf({ ...byId('merge-pdf'), nextSteps: ['compress-pdf', 'jpg-to-pdf'] })).toEqual([
      'merge-pdf merge-pdf: next step jpg-to-pdf takes none of what the page gives (pdf)',
    ]);
  });

  it('fail when a page that gives a PDF names no published step, and pass on an unpublished one alone for text', () => {
    expect(problemsOf({ ...byId('rotate-pdf'), nextSteps: [] })).toEqual(['rotate-pdf rotate-pdf: gives a PDF but names no published next step']);
    // A catalogue page with no registry entry is never linked, so naming only such pages is naming none.
    expect(problemsOf({ ...byId('rotate-pdf'), nextSteps: ['pdf-to-pdfa'] })).toEqual(['rotate-pdf rotate-pdf: gives a PDF but names no published next step']);
    expect(problemsOf({ ...byId('rotate-pdf'), nextSteps: ['pdf-to-pdfa', 'compress-pdf'] })).toEqual([]);
    expect(problemsOf({ ...byId('pdf-to-text'), nextSteps: [] })).toEqual([]);
    const target = byId('compress-to-target');
    expect(problemsOf({ ...target, nextSteps: [] })).toEqual(target.pages.map((page) => `compress-to-target ${page.slug}: gives a PDF but names no published next step`));
  });

  it('fail when a page that gives a picture does not name Image to PDF', () => {
    expect(problemsOf({ ...byId('pdf-to-images'), nextSteps: [] })).toEqual([
      'pdf-to-images pdf-to-jpg: gives a picture but does not name a published Image to PDF',
      'pdf-to-images pdf-to-png: gives a picture but does not name a published Image to PDF',
    ]);
    expect(problemsOf({ ...byId('extract-images'), nextSteps: ['jpg-to-pdf'] })).toEqual([
      'extract-images extract-images-from-pdf: gives a picture but does not name a published Image to PDF',
    ]);
    // Named but not published: the result would link nothing, so the rule still fails.
    const unpublished = tools.map((each) => (each.id === 'images-to-pdf' ? { ...each, pages: each.pages.filter((page) => page.slug !== 'image-to-pdf') } : each));
    expect(problemsOf(byId('extract-images'), unpublished)).toEqual([
      'extract-images extract-images-from-pdf: gives a picture but does not name a published Image to PDF',
    ]);
  });
});

describe('the page layout tools (add-page-layout-tools)', () => {
  const tool = (id: string) => tools.find((each) => each.id === id)!;
  const ids = ['add-blank-pages', 'pages-per-sheet', 'pdf-booklet', 'interleave-pdf'];

  it('are the last four of "Organise pages", in catalogue order, each with one page, the two that use much memory held back', () => {
    const order = tools.map((each) => each.id);
    expect(order.slice(order.indexOf('resize-pdf') + 1, order.indexOf('resize-pdf') + 5)).toEqual(ids);
    for (const id of ids) expect(tool(id)).toMatchObject({ group: 'organise', runsIn: 'browser', phase: 3 });
    expect(ids.map((id) => tool(id).held ?? false)).toEqual([false, true, true, false]);
    expect(ids.map((id) => tool(id).pages.map((page) => page.slug))).toEqual([['add-pages-to-pdf'], ['pdf-pages-per-sheet'], ['pdf-booklet'], ['alternate-mix-pdf']]);
  });

  it('start with choices that work, but for blank pages, where the visitor must choose a place', () => {
    const initial = (id: string) => Object.fromEntries(tool(id).widget!.options!.map((option) => [option.key, 'initial' in option ? option.initial : undefined]));
    expect(ids.map(initial)).toEqual([{ first: 'no' }, { count: '2', paper: 'a4' }, { paper: 'a4' }, { second: 'last-first' }]);
    expect(tool('add-blank-pages').widget!.itemToggle).toEqual({ kind: 'blank-after', label: 'Blank page after' });
  });

  it('only Interleave and Compare have a most-files rule: exactly two', () => {
    expect(tools.filter((each) => each.widget?.maxFiles).map((each) => each.id)).toEqual(['interleave-pdf', 'compare-pdf']);
    expect(tool('interleave-pdf').widget).toMatchObject({ minFiles: 2, maxFiles: { count: 2 }, multiple: true, itemControls: true });
  });

  it('say what is lost and how to print', () => {
    for (const id of ['pages-per-sheet', 'pdf-booklet']) {
      const notes = tool(id).widget!.resultNotes.join(' ');
      expect(notes).toContain('Links, bookmarks and accessibility tags are not kept.');
      expect(notes).toContain('A redaction mark that was never applied is also left out');
    }
    expect(tool('pdf-booklet').widget!.resultNotes[0]).toContain('flip on the short edge');
    expect(tool('interleave-pdf').widget!.resultNotes[0]).toContain('the rest of its pages are at the end');
    for (const id of ids) expect(tool(id).widget!.resultNotes.join(' ')).toContain('no password and no restrictions');
  });
});

describe('the converters to and from Office files and web pages', () => {
  const found = tools.filter((tool) => officeTools.has(tool.id));

  it('are seven tools with a page each, in catalogue order, held until the owner releases them', () => {
    expect(found.map((tool) => [tool.id, tool.group, tool.phase, tool.held, tool.pages.map((page) => page.slug)])).toEqual([
      ['word-to-pdf', 'to-pdf', 2, true, ['word-to-pdf']],
      ['excel-to-pdf', 'to-pdf', 2, true, ['excel-to-pdf']],
      ['powerpoint-to-pdf', 'to-pdf', 2, true, ['powerpoint-to-pdf']],
      ['web-page-to-pdf', 'to-pdf', 3, true, ['html-to-pdf']],
      ['pdf-to-word', 'from-pdf', 2, true, ['pdf-to-word']],
      ['pdf-to-excel', 'from-pdf', 3, true, ['pdf-to-excel']],
      ['pdf-to-powerpoint', 'from-pdf', 3, true, ['pdf-to-powerpoint']],
    ]);
  });

  it('have words for each way an Office file is turned away exactly when the engine can turn it away', async () => {
    for (const tool of tools) {
      if (!tool.widget) continue;
      const engine = (await import(`../../src/engines/tools/${tool.id}.ts`)) as { outcomes?: readonly string[] };
      expect(tool.widget.office !== undefined, tool.id).toBe(engine.outcomes?.includes('office') ?? false);
      for (const words of Object.values(tool.widget.office ?? {})) {
        expect(words.heading).toMatch(/^(is|has) .*\.$/);
        expect(words.advice).toMatch(/\.$/);
      }
    }
    const reasons = (id: string) => Object.keys(found.find((tool) => tool.id === id)!.widget!.office!).sort();
    for (const id of ['word-to-pdf', 'excel-to-pdf', 'powerpoint-to-pdf']) expect(reasons(id)).toEqual(['large-office', 'old-office', 'other-office']);
    expect(reasons('web-page-to-pdf')).toEqual(['large-office', 'web-archive']);
  });

  it('say what the copy leaves out or may change, and every one of them stays on the device', () => {
    for (const tool of found) {
      expect(tool.widget!.resultNotes!.length, tool.id).toBeGreaterThan(0);
      for (const page of tool.pages) expect(page.sentence, tool.id).toContain('Your file stays on your device.');
      expect(tool.widget!.multiple).toBe(false);
    }
  });
});
