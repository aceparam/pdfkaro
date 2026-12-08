// The harness tools (add-page-placement, design decision 9): test entries that only the harness build holds, so the
// shared page placement is tested end to end in a browser before any published tool uses it. Never in the registry:
// the harness build injects their pages (astro.config.mjs), and tests/unit/registry.test.ts imports this file
// directly to run the entries through the same placement checks as a published tool.
//
// Every word here is a test word, never shown on the published site (scripts/check-harness.mjs).

import type { PlacementOption, Tool, ToolPage } from '../tools/registry';

/** This module's sentinel: scripts/check-harness.mjs fails if it is ever found under dist/. */
export const harnessSentinel = 'pdfkaro-harness-sentinel-tools';

/** The harness tools' ids and page slugs. */
export type HarnessSlug = 'harness-placement' | 'harness-placement-shape' | 'harness-placement-kinds' | 'harness-placement-pictures';

/** A harness tool: a registry tool whose slug is the harness's own, so the catalogue's slug type is never widened. */
export type HarnessTool = Omit<Tool, 'id' | 'pages' | 'related' | 'nextSteps'> & {
  id: HarnessSlug;
  pages: (Omit<ToolPage, 'slug'> & { slug: HarnessSlug })[];
  related: [];
  nextSteps: [];
};

/** The placement both harness tools show. Test words. */
const placement: PlacementOption = {
  kind: 'placement',
  key: 'places',
  label: 'Where to put the test box',
  hint: 'Test words. Drag a box, or tap the page to move the chosen box there. With a keyboard, press Tab to reach a box and use the arrow keys, or type where it goes in millimetres.',
  itemName: 'box',
  itemsName: 'boxes',
  addLabel: 'Add a box on this page',
  emptySentence: 'Add a box first.',
  itemWithArticle: 'a box',
};

/**
 * The placement the third harness tool shows (add-placement-contents): two kinds, one holding a short text, so items'
 * kinds, contents and words are tested end to end. Test words.
 */
const kindsPlacement: PlacementOption = {
  kind: 'placement',
  key: 'places',
  label: 'Where to put the test items',
  hint: 'Test words. Choose what to add, then drag it, or tap the page to move the chosen item there. With a keyboard, press Tab to reach an item and use the arrow keys, or type where it goes in millimetres.',
  itemName: 'item',
  itemsName: 'items',
  itemWithArticle: 'an item',
  addLabel: 'Add it on this page',
  emptySentence: 'Add an item first.',
  kindLabel: 'What to add',
  contentsKey: 'items',
  kinds: [
    { value: 'box', name: 'box', names: 'boxes', withArticle: 'a box', option: 'Box', note: 'Test words. A box holds no words.' },
    {
      value: 'label',
      name: 'label',
      names: 'labels',
      withArticle: 'a label',
      option: 'Label',
      text: { label: 'Words', hint: 'Test words. Up to 20 characters. Use letters from English and other Western European languages, numbers and common marks.' },
    },
  ],
};

/**
 * The placement the fourth harness tool shows (add-placement-pictures, design decision 10): a plain kind and a kind that
 * holds a picture, so a picture per placed item is tested end to end. Test words.
 */
const picturesPlacement: PlacementOption = {
  kind: 'placement',
  key: 'places',
  label: 'Where to put the test photos',
  hint: 'Test words. Choose what to add, then drag it, or tap the page to move the chosen item there. With a keyboard, press Tab to reach an item and use the arrow keys, or type where it goes in millimetres.',
  itemName: 'item',
  itemsName: 'items',
  itemWithArticle: 'an item',
  addLabel: 'Add it on this page',
  emptySentence: 'Add an item first.',
  kindLabel: 'What to add',
  contentsKey: 'items',
  picturesKey: 'pictures',
  kinds: [
    { value: 'box', name: 'box', names: 'boxes', withArticle: 'a box', option: 'Box' },
    {
      value: 'photo',
      name: 'photo',
      names: 'photos',
      withArticle: 'a photo',
      option: 'Photo',
      picture: {
        label: 'Picture',
        pickLabel: 'Choose a picture',
        againLabel: 'Choose another picture',
        hint: 'Test words. A JPG or PNG picture. One over 8 MB or 16 million pixels still works but makes the file large.',
        acceptsName: 'a JPG or PNG picture',
      },
    },
  ],
};

function harnessTool(id: HarnessSlug, heading: string, shown: PlacementOption = placement): HarnessTool {
  return {
    id,
    group: 'edit',
    runsIn: 'browser',
    phase: 2,
    accepts: ['application/pdf'],
    related: [],
    nextSteps: [],
    pages: [
      {
        slug: id,
        name: 'Test placement',
        summary: 'Test words. Places boxes on the pages of a PDF.',
        title: `${heading} - test page`,
        description: 'Test words. A test page for placing boxes on the pages of a PDF. It is never published.',
        heading,
        sentence: 'Test words. Place boxes on the pages of a PDF. The test engine lists where each box went.',
      },
    ],
    widget: {
      pickerLabel: 'Choose a PDF file',
      addLabel: 'Choose another file',
      dropHint: 'You can also drop a file anywhere on this page, or paste it.',
      acceptsName: 'a PDF',
      actionLabel: 'List the boxes and download',
      writingLabel: 'Writing the test list',
      doneHeading: 'Your test list is ready',
      failedHeading: 'The test list was not made.',
      tooFewFiles: 'Choose a PDF file to place boxes on.',
      outputSuffix: 'boxes',
      outputExtension: 'txt',
      minFiles: 1,
      multiple: false,
      resultPages: 'none',
      items: 'files',
      // A Remove button on the file's row, so the browser tests can remove the file and check its preview's address goes.
      itemControls: true,
      outputs: 'one',
      options: [shown],
      resultNotes: ['Test words. Each line names a box as the test engine read and fitted it.'],
    },
  };
}

/** The harness tools: free boxes, boxes that keep their shape, items of two kinds, and items holding pictures. */
export const harnessTools = [
  harnessTool('harness-placement', 'Test placement'),
  harnessTool('harness-placement-shape', 'Test placement, keeping the shape'),
  harnessTool('harness-placement-kinds', 'Test placement of kinds', kindsPlacement),
  harnessTool('harness-placement-pictures', 'Test placement of photos', picturesPlacement),
] as const satisfies readonly HarnessTool[];
