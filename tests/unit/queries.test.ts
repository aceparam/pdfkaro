import { describe, expect, it } from 'vitest';
import type { Group, Tool, ToolWidgetWords } from '../../src/tools/registry';
import { acceptsFor, allPages, findPage, groupOf, groupsWithItems, homeGroups, hubLink, hubPages, joinNames, nextStepItems, pageWords, relatedItems, repairLink, showsTool, toolsInBuild } from '../../src/tools/queries';
import { groups as registryGroups, tools as registryTools } from '../../src/tools/registry';
import { sitemapPaths } from '../../src/tools/seo';

const group = (id: Group['id'], name: string, slug: Group['slug']): Group => ({
  id,
  name,
  slug,
  title: `${name} - PDFkaro`,
  description: `${name} description.`,
  sentence: `${name} sentence.`,
  intro: 'A few words.',
  claimsDevice: false,
});

// A made-up registry: one tool with three URLs, one with one URL, and a group left empty.
const groups: Group[] = [
  group('smaller', 'Make smaller and fix', 'make-smaller-and-fix'),
  group('organise', 'Organise pages', 'organise-pages'),
  group('read', 'Read and check', 'read-and-check'),
];

const page = (slug: string, name: string) => ({
  slug,
  name,
  summary: `${name} summary.`,
  title: `${name} - PDFkaro`,
  description: `${name} description.`,
  heading: name,
  sentence: `${name}. Files stay on your device.`,
});

const tools = [
  {
    id: 'compress',
    group: 'smaller',
    runsIn: 'browser',
    phase: 1,
    accepts: ['application/pdf'],
    related: ['merge-pdf', 'split-pdf', 'rotate-pdf', 'repair-pdf'],
    nextSteps: ['merge-pdf', 'split-pdf'],
    pages: [
      page('compress-pdf', 'Compress PDF'),
      { ...page('compress-pdf-to-100kb', 'Compress PDF to 100 KB'), preset: { targetKb: 100 } },
      { ...page('compress-pdf-to-200kb', 'Compress PDF to 200 KB'), preset: { targetKb: 200 }, accepts: ['application/pdf', 'image/jpeg'] },
    ],
  },
  {
    id: 'merge',
    group: 'organise',
    runsIn: 'browser',
    phase: 1,
    accepts: ['application/pdf'],
    related: ['compress-pdf', 'compress-pdf-to-200kb', 'split-pdf', 'rotate-pdf'],
    nextSteps: ['split-pdf', 'compress-pdf-to-200kb', 'compress-pdf'],
    pages: [page('merge-pdf', 'Merge PDF')],
  },
] as Tool[];

describe('queries', () => {
  it('lists every page of every tool', () => {
    expect(allPages(tools).map(({ page }) => page.slug)).toEqual([
      'compress-pdf',
      'compress-pdf-to-100kb',
      'compress-pdf-to-200kb',
      'merge-pdf',
    ]);
  });

  it('gives a tool with three URLs three list items, each with its own name and link', () => {
    const [smaller] = groupsWithItems(groups, tools, '/');
    expect(smaller?.items).toEqual([
      { name: 'Compress PDF', href: '/compress-pdf', summary: 'Compress PDF summary.' },
      { name: 'Compress PDF to 100 KB', href: '/compress-pdf-to-100kb', summary: 'Compress PDF to 100 KB summary.' },
      { name: 'Compress PDF to 200 KB', href: '/compress-pdf-to-200kb', summary: 'Compress PDF to 200 KB summary.' },
    ]);
  });

  it('keeps groups in order and leaves out a group with no tools', () => {
    expect(groupsWithItems(groups, tools, '/').map((group) => group.name)).toEqual([
      'Make smaller and fix',
      'Organise pages',
    ]);
  });

  it('finds a page by slug with its preset and its tool', () => {
    const found = findPage(tools, 'compress-pdf-to-100kb');
    expect(found?.tool.id).toBe('compress');
    expect(found?.page.preset).toEqual({ targetKb: 100 });
    expect(findPage(tools, 'no-such-tool')).toBeUndefined();
  });

  it('uses a page\'s own accepted types when it has them, else the tool\'s', () => {
    expect(acceptsFor(findPage(tools, 'compress-pdf')!)).toEqual(['application/pdf']);
    expect(acceptsFor(findPage(tools, 'compress-pdf-to-200kb')!)).toEqual(['application/pdf', 'image/jpeg']);
  });

  it('links only to related tools that are published, in the order named', () => {
    const merge = tools[1]!;
    expect(relatedItems(tools, merge, '/', merge.pages[0]!).map((item) => item.href)).toEqual(['/compress-pdf', '/compress-pdf-to-200kb']);
  });

  it('gives no related links when none is published', () => {
    const alone = [tools[1]!];
    expect(relatedItems(alone, alone[0]!, '/', alone[0]!.pages[0]!)).toEqual([]);
  });

  it('leaves out the page being built, so a tool of several pages can link its pages to each other', () => {
    const compress = { ...tools[0]!, related: ['compress-pdf', 'compress-pdf-to-100kb', 'merge-pdf', 'split-pdf'] } as Tool;
    const [first, second] = compress.pages;
    expect(relatedItems(tools, compress, '/', first).map((item) => item.href)).toEqual(['/compress-pdf-to-100kb', '/merge-pdf']);
    expect(relatedItems(tools, compress, '/', second).map((item) => item.href)).toEqual(['/compress-pdf', '/merge-pdf']);
  });
});

describe('next steps', () => {
  const [compress, merge] = tools as [Tool, Tool];

  it('lists only published pages, in the order named, each with its name, address and accepted types', () => {
    expect(nextStepItems(tools, merge, '/')).toEqual([
      { name: 'Compress PDF to 200 KB', href: '/compress-pdf-to-200kb', accepts: ['application/pdf', 'image/jpeg'] },
      { name: 'Compress PDF', href: '/compress-pdf', accepts: ['application/pdf'] },
    ]);
  });

  it('keeps the order the tool names', () => {
    const turned = { ...merge, nextSteps: ['compress-pdf', 'compress-pdf-to-200kb'] } as Tool;
    expect(nextStepItems(tools, turned, '/').map((item) => item.href)).toEqual(['/compress-pdf', '/compress-pdf-to-200kb']);
  });

  it('never lists a page of the tool itself, whichever page is built', () => {
    const own = { ...compress, nextSteps: ['compress-pdf-to-100kb', 'merge-pdf', 'compress-pdf'] } as Tool;
    expect(nextStepItems(tools, own, '/').map((item) => item.href)).toEqual(['/merge-pdf']);
  });

  it('builds addresses under a sub-path base', () => {
    expect(nextStepItems(tools, merge, '/pdfkaro/').map((item) => item.href)).toEqual(['/pdfkaro/compress-pdf-to-200kb', '/pdfkaro/compress-pdf']);
    expect(nextStepItems(tools, compress, '/pdfkaro').map((item) => item.href)).toEqual(['/pdfkaro/merge-pdf']);
  });

  it('gives none when no step is published or none is named', () => {
    expect(nextStepItems([merge], merge, '/')).toEqual([]);
    expect(nextStepItems(tools, { ...merge, nextSteps: [] } as Tool, '/')).toEqual([]);
  });

  it('gives the registry\'s own lists: Merge PDF\'s three, and none for PDF to text', () => {
    const real = (id: string) => registryTools.find((each) => each.id === id)!;
    expect(nextStepItems(registryTools, real('merge-pdf'), '/').map((item) => [item.name, item.href])).toEqual([
      ['Compress PDF', '/compress-pdf'],
      ['Add page numbers', '/add-page-numbers-to-pdf'],
      ['Protect with a password', '/protect-pdf'],
    ]);
    expect(nextStepItems(registryTools, real('pdf-to-text'), '/')).toEqual([]);
    expect(nextStepItems(registryTools, real('pdf-to-images'), '/')).toEqual([{ name: 'Image to PDF', href: '/image-to-pdf', accepts: ['image/jpeg', 'image/png'] }]);
  });
});

describe('page words', () => {
  const widget: ToolWidgetWords = {
    pickerLabel: 'Choose a PDF file',
    addLabel: 'Choose another file',
    dropHint: 'Drop.',
    acceptsName: 'a PDF',
    actionLabel: 'Convert and download',
    writingLabel: 'Writing the zip',
    doneHeading: 'Ready',
    failedHeading: 'Did not finish.',
    tooFewFiles: 'Choose a file.',
    outputSuffix: '',
    minFiles: 1,
    multiple: false,
    resultPages: 'none',
    resultNotes: ['Shared note.'],
    items: 'files',
    itemControls: false,
    outputs: 'several',
    partSuffix: 'page',
  };
  const tool = { ...tools[0]!, widget } as Tool;

  it("gives a page's own button, notes and extension in place of the tool's", () => {
    const page = { ...tool.pages[0]!, words: { actionLabel: 'Convert to JPG and download', resultNotes: ['Own note.'], outputExtension: 'jpg' as const } };
    expect(pageWords(tool, page)).toEqual({ ...widget, actionLabel: 'Convert to JPG and download', resultNotes: ['Own note.'], outputExtension: 'jpg' });
  });

  it("gives the tool's words to a page with none, and nothing for a tool with no widget", () => {
    expect(pageWords(tool, tool.pages[0]!)).toEqual(widget);
    expect(pageWords(tools[1]!, tools[1]!.pages[0]!)).toBeUndefined();
  });

  it('lets a page change no other word, whatever it carries', () => {
    const page = { ...tool.pages[0]!, words: { actionLabel: 'Own button', partSuffix: '../x', minFiles: 0, outputs: 'one' } as never };
    expect(pageWords(tool, page)).toEqual({ ...widget, actionLabel: 'Own button' });
  });
});

describe('hubPages', () => {
  it('gives the same groups as groupsWithItems, in the same order, with the same items', () => {
    const hubs = hubPages(groups, tools, tools, '/');
    const shown = groupsWithItems(groups, tools, '/');
    expect(hubs.map((hub) => hub.id)).toEqual(shown.map((each) => each.id));
    expect(hubs.map((hub) => hub.items)).toEqual(shown.map((each) => each.items));
  });

  it('leaves out a group with no published page', () => {
    expect(hubPages(groups, tools, tools, '/').map((hub) => hub.slug)).toEqual(['make-smaller-and-fix', 'organise-pages']);
  });

  it("carries each group's words and its address under the base", () => {
    const [smaller] = hubPages(groups, tools, tools, '/pdfkaro');
    expect(smaller).toMatchObject({
      name: 'Make smaller and fix',
      slug: 'make-smaller-and-fix',
      href: '/pdfkaro/make-smaller-and-fix',
      title: 'Make smaller and fix - PDFkaro',
      description: 'Make smaller and fix description.',
      sentence: 'Make smaller and fix sentence.',
    });
    expect(smaller?.items[0]?.href).toBe('/pdfkaro/compress-pdf');
    expect(hubPages(groups, tools, tools, '/')[0]?.href).toBe('/make-smaller-and-fix');
  });

  it('gives the home page the same groups and tools, each with its hub page\'s address and its few words, and no other hub words', () => {
    const home = homeGroups(groups, tools, '/pdfkaro');
    expect(home.map(({ id, name, items }) => ({ id, name, items }))).toEqual(groupsWithItems(groups, tools, '/pdfkaro'));
    expect(home.map((each) => each.href)).toEqual(hubPages(groups, tools, tools, '/pdfkaro').map((hub) => hub.href));
    for (const each of home) {
      expect(each.intro).toBe('A few words.');
      expect(Object.keys(each).sort()).toEqual(['href', 'id', 'intro', 'items', 'name']);
    }
  });
});

describe('groupOf and hubLink', () => {
  it("find the tool's group and link to its hub page under the base", () => {
    const group = groupOf(groups, tools[1]!);
    expect(group.id).toBe('organise');
    expect(hubLink(group, '/')).toEqual({ name: 'Organise pages', href: '/organise-pages' });
    expect(hubLink(group, '/pdfkaro')).toEqual({ name: 'Organise pages', href: '/pdfkaro/organise-pages' });
  });

  it('throw for a tool whose group is not in the registry', () => {
    expect(() => groupOf(groups.slice(0, 1), tools[1]!)).toThrow(/merge/);
  });
});

describe('the damaged notice’s link to Repair PDF', () => {
  const merge = registryTools.find((tool) => tool.id === 'merge-pdf')!;
  const repair = registryTools.find((tool) => tool.id === 'repair-pdf')!;
  const images = registryTools.find((tool) => tool.id === 'images-to-pdf')!;

  it('gives Repair PDF’s address under the base, with nothing else in it, once it is published', () => {
    expect(repairLink(registryTools, merge, '/')).toBe('/repair-pdf');
    expect(repairLink(registryTools, merge, '/pdfkaro/')).toBe('/pdfkaro/repair-pdf');
  });

  it('gives none while Repair PDF is not published', () => {
    expect(repairLink(registryTools.filter((tool) => tool.id !== 'repair-pdf'), merge, '/')).toBeUndefined();
  });

  it('gives none for a tool that does not take PDFs, and none on Repair PDF itself', () => {
    expect(repairLink(registryTools, images, '/')).toBeUndefined();
    expect(repairLink(registryTools, repair, '/')).toBeUndefined();
  });

  it('gives every other PDF tool the same address', () => {
    for (const tool of registryTools.filter((each) => each.accepts.includes('application/pdf') && each.id !== 'repair-pdf')) {
      expect(repairLink(registryTools, tool, '/'), tool.id).toBe('/repair-pdf');
    }
  });
});

describe('the build rule (hold-phase-2-tools)', () => {
  const realGroups = registryGroups;
  const launch = toolsInBuild(registryTools, false);
  const full = toolsInBuild(registryTools, true);
  const held = registryTools.filter((tool) => tool.held);
  const pageCount = (list: readonly Tool[]) => allPages([...list]).length;

  it('leaves out held tools in the published build and keeps every tool in the full build, in registry order', () => {
    expect(full).toEqual(registryTools);
    expect(full).not.toBe(registryTools);
    expect(launch).toEqual(registryTools.filter((tool) => !tool.held));
    expect(pageCount(launch)).toBe(pageCount(registryTools) - pageCount(held));
    expect(launch.some((tool) => tool.held)).toBe(false);
    // Held as the owner was told; every other tool was released on 30 Dec 2026 (release-tools). The seven converters to
    // and from Office files and web pages, built since, wait for the owner's word (add-office-to-pdf, add-pdf-to-office).
    expect(held.map((tool) => tool.id)).toEqual(['pages-per-sheet', 'pdf-booklet', 'word-to-pdf', 'excel-to-pdf', 'powerpoint-to-pdf', 'web-page-to-pdf', 'pdf-to-word', 'pdf-to-excel', 'pdf-to-powerpoint']);
  });

  it('chooses the launch words only while a group has a declared tool out of the build', () => {
    const organise = realGroups.find((each) => each.id === 'organise')!;
    const launchHub = hubPages(realGroups, launch, registryTools, '/').find((hub) => hub.id === 'organise')!;
    expect(launchHub).toMatchObject(organise.launchWords!);
    expect(launchHub.items.map((item) => item.href)).toContain('/crop-pdf');
    for (const slug of ['/pdf-pages-per-sheet', '/pdf-booklet']) expect(launchHub.items.map((item) => item.href)).not.toContain(slug);
    const fullHub = hubPages(realGroups, full, registryTools, '/').find((hub) => hub.id === 'organise')!;
    expect(fullHub).toMatchObject({ title: organise.title, description: organise.description, sentence: organise.sentence });
    // A group with no launch words keeps its own words even while partly held.
    const plain = realGroups.map((each) => (each.id === 'organise' ? { ...each, launchWords: undefined } : each));
    expect(hubPages(plain, launch, registryTools, '/').find((hub) => hub.id === 'organise')).toMatchObject({ sentence: organise.sentence });
  });

  it('gives no PDF tool a Repair address where Repair PDF is held, and every one of them one where it is published', () => {
    const withoutRepair = toolsInBuild(registryTools.map((tool) => (tool.id === 'repair-pdf' ? { ...tool, held: true as const } : tool)), false);
    const pdfTools = registryTools.filter((each) => each.accepts.includes('application/pdf') && each.id !== 'repair-pdf');
    for (const tool of pdfTools) {
      expect(repairLink(withoutRepair, tool, '/'), tool.id).toBeUndefined();
      expect(repairLink(launch, tool, '/'), tool.id).toBe('/repair-pdf');
      expect(repairLink(full, tool, '/'), tool.id).toBe('/repair-pdf');
    }
  });

  it('publishes a released tool with no other edit: Pages per sheet with its mark removed', () => {
    const released = registryTools.map((tool) => {
      if (tool.id !== 'pages-per-sheet') return tool;
      const copy = { ...tool };
      delete copy.held;
      return copy;
    });
    const published = toolsInBuild(released, false);
    expect(allPages(published).map((entry) => entry.page.slug)).toContain('pdf-pages-per-sheet');
    const hub = hubPages(realGroups, published, released, '/').find((each) => each.id === 'organise')!;
    expect(hub.items.map((item) => item.href)).toContain('/pdf-pages-per-sheet');
    const paths = sitemapPaths(hubPages(realGroups, published, released, '/'), published, []);
    expect(paths).toContain('/pdf-pages-per-sheet');
    // The other held tool stays held.
    expect(allPages(published).map((entry) => entry.page.slug)).not.toContain('pdf-booklet');
  });

  it('tells whether a tool is published in a build', () => {
    expect(showsTool(launch, 'merge-pdf')).toBe(true);
    expect(showsTool(launch, 'pdf-booklet')).toBe(false);
    expect(showsTool(full, 'pdf-booklet')).toBe(true);
    expect(showsTool([], 'merge-pdf')).toBe(false);
  });

  it('joins names as a sentence lists them', () => {
    expect(joinNames([])).toBe('');
    expect(joinNames(['A'])).toBe('A');
    expect(joinNames(['A', 'B'])).toBe('A and B');
    expect(joinNames(['A', 'B', 'C', 'D'])).toBe('A, B, C and D');
  });
});
