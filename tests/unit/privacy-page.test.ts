// Guards on the words of the Privacy page draft (src/components/PrivacyDraft/PrivacyDraft.astro, shown by
// src/pages/privacy.astro). Each sentence is checked against the code before each release, by the table in design.md
// of add-privacy-draft; these tests watch the sentences a test can watch, so the page cannot quietly drift from the
// code. The draft follows the build (hold-phase-2-tools, design decision 7), so it is rendered with Astro's container
// API once for each build, the published build and the full test build, and every guard reads what that build ships,
// judged against that build's published tools. A comment in the component is not rendered, so it can neither satisfy
// nor break a guard. This file runs in the `astro` project of vitest.config.ts (vitest.astro.config.ts).

import { readFileSync } from 'node:fs';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { describe, expect, it } from 'vitest';
import { hosts, hostWords } from '../../src/components/PrivacyDraft/hosts';
import PrivacyDraft from '../../src/components/PrivacyDraft/PrivacyDraft.astro';
import { tools as registryTools, type Tool, type ToolOption } from '../../src/tools/registry';
import { showsTool, toolsInBuild } from '../../src/tools/queries';
import { draftSentence } from '../../src/site';
import { bannedWords } from '../e2e/pages';
import { privacyPhrases } from './privacy-phrases';
import { serverTools } from './server-tools';

type Section = { title: string; text: string; paragraphs: string[] };

/** Plain text: tags removed, spaces collapsed. */
function plain(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/ ([.,:;)])/g, '$1')
    .trim();
}

/** Rendered markup with its comments removed. */
function body(html: string): string {
  return html.replace(/<!--[\s\S]*?-->/g, '');
}

function sections(markup: string): Section[] {
  return markup
    .split('<h2>')
    .slice(1)
    .map((chunk) => {
      const [title = '', rest = ''] = chunk.split('</h2>');
      const paragraphs = [...rest.matchAll(/<p>([\s\S]*?)<\/p>/g)].map((match) => plain(match[1] ?? ''));
      return { title: plain(title), text: plain(rest), paragraphs };
    });
}

/** The draft as one build renders it: its markup, its plain text and its sections. */
type Draft = { label: string; host: keyof typeof hosts; published: Tool[]; markup: string; pageText: string; pageSections: Section[] };

const container = await AstroContainer.create();

async function render(label: string, published: Tool[], host: keyof typeof hosts = 'github'): Promise<Draft> {
  const markup = body(await container.renderToString(PrivacyDraft, { props: { published, host: hosts[host] } }));
  return { label, host, published, markup, pageText: plain(markup), pageSections: sections(markup) };
}

const drafts: Draft[] = [await render('the published build', toolsInBuild(registryTools, false)), await render('the full test build', toolsInBuild(registryTools, true))];
// The same two served by Cloudflare (add-cloudflare-pages-target): every guard below runs on all four. The launch upload
// is the first; the second keeps the held tools' words ready for their release.
const cloudflareDrafts: Draft[] = [
  await render('the published build for Cloudflare', toolsInBuild(registryTools, false), 'cloudflare'),
  await render('every tool for Cloudflare', toolsInBuild(registryTools, true), 'cloudflare'),
];

// The page of a build with only the Phase 1 tools, as the site first shipped: the words that show only with a later tool
// must still drop out cleanly, whichever tools are held.
const phaseOne = await render('the Phase 1 tools', registryTools.filter((tool) => tool.phase === 1));

/** Every phrase problem of a text for a build's published tools: phrases of tools it leaves out, and missing phrases of tools it shows. */
function phraseProblems(text: string, published: readonly Tool[]): string[] {
  const problems: string[] = [];
  for (const [id, phrases] of Object.entries(privacyPhrases)) {
    const shown = showsTool(published, id);
    for (const phrase of phrases) {
      if (shown && !text.includes(phrase)) problems.push(`${id} is published, but the draft lacks "${phrase}"`);
      if (!shown && text.includes(phrase)) problems.push(`${id} is not published, but the draft says "${phrase}"`);
    }
  }
  return problems;
}

/** The sentence the draft gains in both builds (hold-phase-2-tools, design decision 7). */
const siteWideSentence =
  'On every tool page, a file that cannot be used when you choose it starts no job, so when a job’s programs are fetched, GitHub can tell that your file was not turned away. Nothing of the file’s contents, name or size goes with them.';

describe('the Privacy page in both builds (hold-phase-2-tools)', () => {
  const [launch, full] = drafts as [Draft, Draft];

  it('is no longer a marked draft, and does not say the owner checked its words', () => {
    for (const draft of [...drafts, ...cloudflareDrafts]) {
      expect(draft.pageText, draft.label).not.toContain(draftSentence);
      expect(draft.pageText, draft.label).not.toMatch(/person who runs|has checked/i);
    }
  });

  it('renders the full build with every tool and the launch build with the tools it publishes', () => {
    expect(full.published).toHaveLength(registryTools.length);
    expect(launch.published.some((tool) => tool.held)).toBe(false);
  });

  it('holds no phrase of a tool its build leaves out, and every phrase of each tool it publishes', () => {
    for (const draft of drafts) expect(phraseProblems(draft.pageText, draft.published), draft.label).toEqual([]);
  });

  it('trips when a held tool\'s paragraph shows in a build that leaves the tool out', () => {
    const without = (...ids: string[]) => registryTools.filter((tool) => !ids.includes(tool.id));
    expect(phraseProblems(full.pageText, without('repair-pdf'))).toContain('repair-pdf is not published, but the draft says "link to Repair PDF"');
    expect(phraseProblems(full.pageText, without('pdf-to-text'))).toContain('pdf-to-text is not published, but the draft says "a text file"');
    expect(phraseProblems(phaseOne.pageText, full.published)).toContain('edit-pdf is published, but the draft lacks "whiteout"');
  });

  it('names every tool of a later phase in the phrase table, so none is missed', () => {
    for (const tool of registryTools.filter((each) => each.phase > 1)) expect(privacyPhrases[tool.id], tool.id).toBeDefined();
  });

  it('holds the site-wide sentences in both builds', () => {
    for (const draft of drafts) expect(draft.pageText, draft.label).toContain(siteWideSentence);
    for (const draft of drafts) expect(draft.pageText, draft.label).toContain('used to name the new file. A zip file records the time of the job.');
  });

  it('leaves no empty paragraph, stray comma or doubled space where words were left out', () => {
    for (const draft of drafts) {
      expect(draft.markup, draft.label).not.toMatch(/<(p|li)>\s*<\/\1>/);
      expect(draft.pageText, draft.label).not.toMatch(/ ,|,,|, \.| {2}|\( /);
    }
  });

  it('says only what the Phase 1 tools do where later tools add words', () => {
    expect(phaseOne.pageText).toContain('neither is any password, text, drawing or picture you give a tool.');
    expect(phaseOne.pageText).toContain('To read a PDF or draw its pages, the tool’s worker starts a second worker');
    expect(phaseOne.pageText).toContain('In tools that show every page of one file, the workers keep the file open');
    expect(phaseOne.pageText).toContain('No link is shown for a zip or a job that gave no new file.');
    expect(phaseOne.pageText).toContain('On Compress PDF and Remove a password, a job gives a new file only when there was something to change');
  });
});

describe('the host the Privacy page names (add-cloudflare-pages-target)', () => {
  it('names GitHub nowhere when Cloudflare serves the build, and Cloudflare nowhere when GitHub does', () => {
    for (const draft of cloudflareDrafts) expect(draft.pageText, draft.label).not.toMatch(/github/i);
    for (const draft of drafts) expect(draft.pageText, draft.label).not.toMatch(/cloudflare/i);
  });

  it('keeps the preview\'s words about GitHub Pages', () => {
    for (const { pageText } of drafts) {
      expect(pageText).toContain('There are no accounts. The site sets no cookies and writes nothing to your browser’s storage. There are no adverts');
      expect(pageText).toContain('own address, which on GitHub Pages is shared by every site of the same GitHub account. The site’s tests');
      expect(pageText).toContain('This site is served by GitHub Pages, a service run by GitHub. Each time');
      expect(pageText).toContain('the programs are about 10 minutes old, or if');
    }
  });

  it('differs between hosts only in the words hosts.ts holds', () => {
    cloudflareDrafts.forEach((draft, index) => {
      let text = draft.pageText;
      for (const words of [hosts.cloudflare.cookies, ...hosts.cloudflare.ownDoings.map((each) => ` ${each}`)]) {
        expect(text.split(words)).toHaveLength(2);
        text = text.replace(words, '');
      }
      text = text
        .replace('this site’s own address.', `this site’s own address${hosts.github.sharedAddress}.`)
        .replace(hosts.cloudflare.copiesAge, hosts.github.copiesAge)
        .replaceAll('Cloudflare', 'GitHub');
      expect(text).toBe(drafts[index]!.pageText);
    });
  });

  it('puts what Cloudflare does on its own straight after the paragraph that names it, its counts first', () => {
    for (const draft of cloudflareDrafts) {
      const paragraphs = draft.pageSections.find((each) => each.title === 'Who serves the site')!.paragraphs;
      expect(paragraphs[0]).toMatch(/Your files are not sent to Cloudflare\.$/);
      const own = hosts.cloudflare.ownDoings;
      expect(own).toHaveLength(3);
      expect(paragraphs.slice(1, 1 + own.length)).toEqual(own);
      expect(paragraphs[1 + own.length]).toMatch(/^From your browser’s requests, Cloudflare/);
    }
  });

  it('gives the age of copies that the uploaded headers set', () => {
    const headers = readFileSync('deploy/cloudflare/_headers', 'utf8');
    expect(headers).toMatch(/\/_astro\/\*\n {2}Cache-Control: public, max-age=86400\n/);
    expect(hosts.cloudflare.copiesAge).toBe('about a day old');
  });

  it('has no words for a host it does not know', () => {
    expect(() => hostWords('elsewhere')).toThrow('elsewhere');
    expect(() => hostWords('constructor')).toThrow('constructor');
  });
});

for (const draft of [...drafts, ...cloudflareDrafts]) {
const { pageText, pageSections } = draft;
const published = draft.published;
/** A guard sentence, naming the company that serves this build where it says GitHub. */
const by = (words: string) => words.replaceAll('GitHub', hosts[draft.host].name);
const shows = (id: string) => showsTool(published, id);
// A tool's own guards are registered only in a build that publishes the tool, so each runs once per build that ships its
// words and none is reported as skipped where the words are rightly absent (the phrase guard above checks that).
const describeWhere = (id: string) => (shows(id) ? describe : ((() => undefined) as unknown as typeof describe));
const itWhere = (id: string) => (shows(id) ? it : ((() => undefined) as unknown as typeof it));

function section(title: string): Section {
  const found = pageSections.find((each) => each.title === title);
  if (!found) throw new Error(`The Privacy page has no section "${title}".`);
  return found;
}

/** The sentences that say every tool works in the browser, and the phrase that says nothing is uploaded. */
const browserOnlySentences = ['Every tool on this site does its work inside your browser, on your device.', 'No tool on this site runs on a server today.'];
/** The owner's line under the heading (31 Dec 2026). */
const topLine = 'Your files stay on your device: every tool works in your browser, and nothing you open is uploaded.';
const browserOnlyClaims = [...browserOnlySentences, topLine, 'not uploaded'];

/**
 * While the page says every tool runs in the browser, every published tool must; and while every published
 * tool does, the page must keep at least one of the two sentences, so this guard cannot switch off by rewording.
 */
function serverProblem(text: string, tools: readonly Pick<Tool, 'id' | 'runsIn'>[]): string | null {
  const server = serverTools(tools);
  const claims = browserOnlyClaims.filter((claim) => text.includes(claim));
  if (server.length > 0 && claims.length > 0) {
    return (
      `The Privacy page says every tool runs in the browser, but ${server.join(', ')} do not. ` +
      'Stop this change: update the Privacy page to say what happens to files sent to the server, and ask the owner to review it.'
    );
  }
  if (server.length === 0 && !browserOnlySentences.some((sentence) => text.includes(sentence))) {
    return `Every published tool runs in the browser, but the Privacy page no longer holds either of: ${browserOnlySentences.map((each) => `"${each}"`).join(', ')}. Keep one, so the server guard still watches the page.`;
  }
  return null;
}

/** The pages whose tools can keep shared resources only left-out pages showed (bound-final-check, departure 9), by tool. */
const keptResourcesPages = ['split-pdf', 'extract-pdf-pages', 'delete-pdf-pages'];
/** The three pages' tools are named by their pages' slugs. */
const keptResourcesTool: Record<string, string> = Object.fromEntries(keptResourcesPages.map((slug) => [slug, slug]));
/** A page's name, as the registry gives it (the Privacy draft names each shown tool this way). */
const pageName = (published: readonly Tool[], slug: string) => published.flatMap((tool) => tool.pages).find((page) => page.slug === slug)?.name ?? slug;
/** Each page's sentence, and the draft's. */
const keptResourcesSentences: Record<string, string> = {
  'split-pdf': 'When pages share pictures, fonts and drawings, a new file can keep some that only other files’ pages show, mostly in large files.',
  'extract-pdf-pages': 'When pages share pictures, fonts and drawings, the new file can bring along some that only the other pages showed, mostly in large files.',
  'delete-pdf-pages': 'When pages share pictures, fonts and drawings, the new file can keep some that only the deleted pages showed, mostly in large files.',
};
const keptResourcesDraft = 'a new file can keep some that only pages you left out showed, mostly in large files.';

/**
 * The kept-resources guard (bound-stream-unpacking, design decision 8): while Split PDF, Extract pages or Delete pages
 * is published, its page and the Privacy draft say that a new file can keep shared pictures, fonts and drawings that only
 * left-out pages showed. Gives one sentence naming each page that no longer says so.
 */
function keptResourcesProblems(pages: Record<string, string>, draftText: string, published: readonly Tool[]): string[] {
  const problems: string[] = [];
  const shown = keptResourcesPages.filter((slug) => showsTool(published, keptResourcesTool[slug]!));
  for (const slug of shown) {
    // Markdown smart quotes: the page source may hold a straight apostrophe where the sentence has a curly one.
    const source = pages[slug]!.replaceAll("'", '’');
    if (!source.includes(keptResourcesSentences[slug]!)) problems.push(`The ${slug} page no longer says that a new file can keep shared pictures, fonts and drawings.`);
  }
  if (shown.length > 0 && !draftText.includes(keptResourcesDraft)) problems.push('The Privacy page no longer says that a new file can keep shared pictures, fonts and drawings.');
  // The draft's sentence names each shown tool by its page name (stage 2, privacy).
  const at = draftText.indexOf(keptResourcesDraft);
  if (at >= 0) {
    const sentence = draftText.slice(draftText.lastIndexOf('. ', at) + 1, at + keptResourcesDraft.length);
    for (const slug of shown) {
      const name = pageName(published, slug);
      if (!sentence.includes(name)) problems.push(`The Privacy page's kept-resources sentence no longer names ${name}.`);
    }
  }
  return problems;
}

/**
 * The tools a section must name: those with an option of one of `kinds`, plus `alsoIds`. A tool is named when the
 * section holds one of its page names. Gives the tools to add to the section and those to take out of it.
 */
function namesProblem(text: string, tools: readonly Pick<Tool, 'id' | 'pages' | 'widget'>[], kinds: ToolOption['kind'][], alsoIds: string[] = []): string | null {
  const nameOf = (tool: Pick<Tool, 'pages'>) => tool.pages[0]?.name ?? '';
  const wanted = tools.filter((tool) => alsoIds.includes(tool.id) || (tool.widget?.options ?? []).some((option) => kinds.includes(option.kind)));
  const named = tools.filter((tool) => tool.pages.some((page) => text.includes(page.name)));
  const missing = wanted.filter((tool) => !named.includes(tool)).map(nameOf);
  const extra = named.filter((tool) => !wanted.includes(tool)).map(nameOf);
  if (missing.length === 0 && extra.length === 0) return null;
  return (
    'Update the Privacy page: ' +
    [missing.length > 0 ? `name ${missing.join(', ')}` : '', extra.length > 0 ? `stop naming ${extra.join(', ')}` : ''].filter(Boolean).join('; ') +
    ', and say what the page does with what they are given.'
  );
}

describe(`the Privacy page, ${draft.label}`, () => {
  it('has the sections the privacy spec asks for, in order', () => {
    expect(pageSections.map((each) => each.title)).toEqual([
      'In short',
      'What happens to your file',
      'How long the page holds your file',
      'Passwords',
      'Text, drawings and pictures',
      'Scripts and the home page',
      'What your browser may do',
      'What the page may load and send',
      'Who serves the site',
    ]);
  });

  it('opens with the owner\'s line, straight under the heading', () => {
    expect(pageText.replace(/^\s*Privacy\s*/, '').startsWith(topLine)).toBe(true);
  });

  describe('server guard', () => {
    it('holds: every published tool runs in the browser, and the page says so', () => {
      // Thrown with its own words, so the failure says what to do.
      const problem = serverProblem(pageText, published);
      if (problem) throw new Error(problem);
    });

    it('trips as soon as a published tool runs on the server, and says to ask the owner', () => {
      const problem = serverProblem(pageText, [...published, { id: 'word-to-pdf', runsIn: 'server' }]);
      expect(problem).toContain('word-to-pdf');
      expect(problem).toContain('update the Privacy page');
      expect(problem).toContain('ask the owner');
    });

    it('trips on "not uploaded" alone', () => {
      expect(serverProblem('Your files are not uploaded.', [{ id: 'word-to-pdf', runsIn: 'server' }])).toContain('word-to-pdf');
    });

    it('trips on the line at the top alone', () => {
      expect(serverProblem(topLine, [{ id: 'word-to-pdf', runsIn: 'server' }])).toContain('word-to-pdf');
    });

    it('trips when both browser-only sentences are gone, so it cannot switch off silently', () => {
      let text = pageText;
      for (const sentence of browserOnlySentences) text = text.replace(sentence, '');
      expect(serverProblem(text, published)).toContain('no longer holds either');
    });

    it('does not trip for a page that makes no claim about where files go, beside a server tool', () => {
      expect(serverProblem('Some tools upload files.', [{ id: 'word-to-pdf', runsIn: 'server' }])).toBeNull();
    });
  });

  describe('words guard', () => {
    itWhere('word-to-pdf')('says what the converters to and from Office files fetch, keep and leave out, by their pages’ names', () => {
      for (const sentence of [
        'Word to PDF, Excel to PDF, PowerPoint to PDF and Web page to PDF make the PDF in the page and its worker, and your file is not sent anywhere.',
        'They open no address in the file: a linked picture is not fetched, and a saved web page is read as text and not opened as a page.',
        'PDF to Word, PDF to Excel and PDF to PowerPoint make the new file in the page and its workers, and neither your PDF nor its words are sent anywhere.',
        'A file’s setting that forbids copying text is not followed.',
      ]) expect(pageText.replace(/\s+/g, ' ')).toContain(sentence);
      for (const id of ['word-to-pdf', 'excel-to-pdf', 'powerpoint-to-pdf', 'web-page-to-pdf', 'pdf-to-word', 'pdf-to-excel', 'pdf-to-powerpoint']) expect(pageText).toContain(registryTools.find((tool) => tool.id === id)!.pages[0]!.name);
    });

    it('makes no absolute claim', () => {
      const absolute = /100\s*%|\bnever\b|\bsecure(ly)?\b|\bguarantee|\bsafe(ly)?\b|\bprivate\b|\bcompletely\b|\btotally\b|\babsolutely\b|\balways\b|military|bank-grade|\banonymous/i;
      expect(pageText.match(absolute)?.[0] ?? null).toBeNull();
    });

    it('holds no banned word, no exclamation mark and no address', () => {
      const lower = pageText.toLowerCase();
      for (const word of bannedWords) expect(lower, `banned word "${word}"`).not.toContain(word);
      expect(pageText).not.toContain('!');
      expect(pageText).not.toContain('@');
    });
  });

  describe('Kept details guard', () => {
    // What a new file can carry is said on the Privacy page and on the tool pages that keep or leave out the details
    // (tests/unit/merge-pdf.test.ts and rearrange-pdf-pages.test.ts "the document details"; tests/e2e/pdf-to-images.spec.ts, no text chunk or APP1).
    const tool = (slug: string) => readFileSync(new URL(`../../src/content/tools/${slug}.md`, import.meta.url), 'utf8');
    const text = () => section('What happens to your file').text;

    it('Merge PDF: the title, author and other details come from the first file, on both pages', () => {
      expect(text()).toContain('In Merge PDF, the title, author, other details and attached files come from the first file.');
      expect(tool('merge-pdf')).toContain('Bookmarks and attached files come from the first file only, and so do the title, author and other details.');
    });

    it('Reorder pages: the new file keeps its title, author and other details, on both pages', () => {
      expect(text()).toContain('A new PDF can carry the old file’s title, author and other details');
      expect(tool('rearrange-pdf-pages')).toContain('The file keeps its title, author and other details');
    });

    it('Split PDF, Extract pages and Delete pages: kept shared resources are named on each page and in the draft (bound-stream-unpacking, decision 8)', () => {
      const pages = Object.fromEntries(keptResourcesPages.map((slug) => [slug, tool(slug).replaceAll("'", '’')]));
      expect(keptResourcesProblems(pages, text(), published)).toEqual([]);
      // Taking the sentence out of any one of them fails, naming that page.
      for (const slug of keptResourcesPages) {
        if (!showsTool(published, keptResourcesTool[slug]!)) continue;
        const without = { ...pages, [slug]: pages[slug]!.replace(keptResourcesSentences[slug]!, '') };
        expect(keptResourcesProblems(without, text(), published), slug).toEqual([`The ${slug} page no longer says that a new file can keep shared pictures, fonts and drawings.`]);
      }
      if (keptResourcesPages.some((slug) => showsTool(published, keptResourcesTool[slug]!))) {
        expect(keptResourcesProblems(pages, text().replace(keptResourcesDraft, ''), published)).toEqual(['The Privacy page no longer says that a new file can keep shared pictures, fonts and drawings.']);
      }
      // Taking one page's name out of the draft's sentence fails, naming that page.
      for (const slug of keptResourcesPages) {
        if (!showsTool(published, keptResourcesTool[slug]!)) continue;
        const name = pageName(published, slug);
        expect(text(), slug).toContain(name);
        const whole = text();
        const at = whole.indexOf(keptResourcesDraft);
        const from = whole.lastIndexOf('. ', at) + 1;
        const without = whole.slice(0, from) + whole.slice(from, at).replace(name, 'another tool') + whole.slice(at);
        expect(keptResourcesProblems(pages, without, published), slug).toContain(`The Privacy page's kept-resources sentence no longer names ${name}.`);
      }
    });

    it('PDF to JPG and PDF to PNG: the pictures hold no title, author or date, on all three pages', () => {
      expect(text()).toContain('Pictures from PDF to JPG and PDF to PNG hold only the drawn page');
      const answer = 'No. Each picture holds only the drawn page, with no title, author or date from the file. Form fields are drawn with what was typed in them, and notes and stamps as the page shows them.';
      for (const slug of ['pdf-to-jpg', 'pdf-to-png']) {
        expect(tool(slug), slug).toContain('### Is anything else put into the pictures?');
        expect(tool(slug), slug).toContain(answer);
      }
    });
  });

  describeWhere('crop-pdf')('Crop PDF guard', () => {
    it('says that what Crop PDF cuts off stays in the file, as the tool page and its result say', () => {
      const sentence = 'Crop PDF does not remove what it cuts off. It stays in the new file, where anyone who has the file can get it back, and some programs can still find, copy or read aloud the text in it.';
      expect(section('What happens to your file').text).toContain(sentence);
      const toolText = readFileSync(new URL('../../src/content/tools/crop-pdf.md', import.meta.url), 'utf8');
      for (const words of ['still in the file', 'Anyone who has the file can get it back', 'some programs can still find, copy or read aloud the text in it', 'not a way to hide something private'])
        expect(toolText).toContain(words);
    });
  });

  describeWhere('redact-pdf')('Redact PDF guard', () => {
    it('says what is gone, what stays and what is not hidden, as the tool page does', () => {
      const text = section('What happens to your file').text;
      for (const words of ['what the box covers is not in the new file', 'A page that uses the same stored picture or drawing becomes a picture too', 'Words you did not cover, on any page, stay', 'The new file is named after your file.']) expect(text).toContain(words);
      const toolText = readFileSync(new URL('../../src/content/tools/redact-pdf.md', import.meta.url), 'utf8');
      for (const words of ['Bookmarks, attached files, scripts, form fields, comments, accessibility tags, page labels, layer names', "The file's name is not changed", 'Anything without a box over it', 'Pages cut from one wide sheet can each hold the whole sheet']) expect(toolText).toContain(words);
      expect(section('Text, drawings and pictures').text).toContain('Redact PDF asks where to put each black box.');
    });
  });
  describeWhere('pdf-viewer')('View PDF guard', () => {
    it('says that no file is made and how long the page, its words and a password are held', () => {
      const text = section('How long the page holds your file').text;
      expect(text).toContain('and in View PDF, the workers keep the file open');
      for (const words of ['View PDF makes no new file.', 'the picture and the words of one page of your file at a time', 'until you replace the file or leave the page']) expect(text).toContain(words);
    });
  });
  describeWhere('edit-pdf')('Edit PDF guard', () => {
    const edit = registryTools.find((tool) => tool.id === 'edit-pdf');
    const name = edit?.pages[0]?.name ?? 'Edit PDF';

    it('names Edit PDF as the registry does, while it is published', () => {
      expect(edit).toBeDefined();
      expect(pageText).toContain(`${name} does not remove what a whiteout covers.`);
    });

    it('says what is under a whiteout stays, that anyone who has the file can get it back, what is not covered, and that stored thumbnails go, as the tool page and its result say', () => {
      const text = section('What happens to your file').text;
      const sentences = [
        'What is under a whiteout stays in the new file, where anyone who has the file can get it back: ordinary PDF readers can find, select and copy the covered text, and screen readers read it aloud.',
        'Links, form fields with their values, and notes are not covered, and still show and work.',
        'Stored page thumbnails are removed from the pages with items.',
      ];
      for (const sentence of sentences) expect(text).toContain(sentence);
      const toolText = readFileSync(new URL('../../src/content/tools/edit-pdf.md', import.meta.url), 'utf8');
      for (const words of ['anyone who has the file can get it back', 'find, select and copy the covered text', 'Links, form fields with their values, and notes are not covered', 'Stored page thumbnails are removed'])
        expect(toolText).toContain(words);
      expect(edit!.widget!.resultNotes[0]).toContain('anyone who has the file can get it back');
      expect(edit!.widget!.resultNotes[2]).toContain('Stored page thumbnails were removed');
    });

    it('widens the kept-open sentence to a tool that shows one page large, and names Start again among the preview address’s moments', () => {
      const text = section('How long the page holds your file').text;
      expect(text).toContain('In tools that show every page of one file, or one page large to place things on it, and in View PDF, the workers keep the file open');
      expect(text).toContain('In the other tools, the workers keep nothing open between one picture and the next.');
      const preview = section('How long the page holds your file').paragraphs.find((paragraph) => paragraph.includes('temporary address'));
      expect(preview).toBeDefined();
      // Edit PDF lists its one file with no Remove button, so replacing it is the way it goes (add-edit-pdf, departure).
      // Kept through a job, so "Go back to your file" shows the page again, also while a password is asked again.
      expect(preview).toContain('keeps that address while a job runs and after the new file is made');
      for (const moment of ['when you show another page of the file', 'when you choose another file in its place', 'when you press “Start again”', 'when you leave the page']) expect(preview).toContain(moment);
    });

    it('says where its places and words go, and when they are kept and forgotten', () => {
      const text = section('Text, drawings and pictures').text;
      expect(text).toContain(`${name} asks where to put each item and the words of each text.`);
      for (const words of [
        'used only by the page and by the tool’s fresh worker that writes the new file',
        'through Cancel, a failed job and “Go back to your file”, and after the new file is made',
        'when you choose another file in its place, when you press “Start again”, when the file is read again, and when you leave the page',
        // The same file read again after a result, its password typed again, keeps them (src/widget/state.ts, askedAgain).
        'with one exception: after the new file is made, if you go back to a file that has a password and type its password again, they are kept.',
      ])
        expect(text).toContain(words);
      expect(section('In short').text).toContain('or where you place things on a page');
    });
  });

  describeWhere('grayscale-pdf')('Grayscale PDF guard', () => {
    it('says that Grayscale PDF keeps the colours of the pages’ drawing and pictures in the new file, as the tool page and its result say', () => {
      const sentence = 'Grayscale PDF shows colours in grey but keeps the colours of the pages’ drawing and pictures in the new file, where a program can still read them.';
      expect(section('What happens to your file').text).toContain(sentence);
      const toolText = readFileSync(new URL('../../src/content/tools/grayscale-pdf.md', import.meta.url), 'utf8');
      for (const words of ['the colours in the pages’ drawing and pictures stay stored underneath', 'the colours in the pages’ drawing and pictures are still in the file']) expect(toolText).toContain(words);
      const notes = registryTools.find((tool) => tool.id === 'grayscale-pdf')!.widget!.resultNotes.join(' ');
      expect(notes).toContain("The colours in the pages' drawing and pictures are still stored in the file");
    });
  });

  describeWhere('repair-pdf')('Repair PDF guard', () => {
    // add-repair-pdf, design section 13 and its owner question 11: the link, what following it tells GitHub, the
    // program fetched on its page, the qpdf request count, and an earlier version in a repaired file.
    const repair = registryTools.find((tool) => tool.id === 'repair-pdf');

    it('names Repair PDF as the registry does', () => {
      expect(repair?.pages[0]?.name).toBe('Repair PDF');
    });

    it('says what following the damaged notice’s link tells GitHub, that nothing of the file goes with it, and that the file is chosen again', () => {
      const link = section('Who serves the site').paragraphs.find((paragraph) => paragraph.includes('link to Repair PDF'));
      expect(link).toBeDefined();
      for (const words of ['a damaged file was chosen', 'on which tool page', 'Nothing of your file goes with it', 'not its name and not a password', 'You choose the file again']) expect(link).toContain(words);
    });

    it('says what the number of requests for the PDF program can tell, and that the reading program is fetched whatever the file', () => {
      expect(section('Who serves the site').text).toContain('whether your file could be read in the usual way, and roughly how many parts it holds');
      expect(section('What happens to your file').text).toContain('On the Repair PDF page, the program that reads damaged files is fetched after you choose a file, whatever the file holds.');
    });

    it('says a repaired file can hold parts of an earlier version, as the result notes and the page text say', () => {
      expect(section('What happens to your file').text).toContain('A file made by Repair PDF can hold parts of an earlier saved version of your file, when its last save was lost in the damage.');
      expect(repair!.widget!.resultNotes.join(' ')).toContain('parts of an earlier version may show');
      expect(readFileSync(new URL('../../src/content/tools/repair-pdf.md', import.meta.url), 'utf8')).toContain('the new file can show parts of the earlier version');
    });
  });

  describe('next steps guard', () => {
    // add-next-steps, design decision 7 (the owner's "Keep, say so" and "Link Image to PDF", 7 Dec 2026): what following
    // a next step can tell GitHub, one guard per statement, and the Repair paragraph reworded the same way.
    const absolute = /100\s*%|\bnever\b|\bsecure(ly)?\b|\bguarantee|\bsafe(ly)?\b|\bprivate\b|\bcompletely\b|\btotally\b|\babsolutely\b|\balways\b|military|bank-grade|\banonymous/i;
    const nextParagraph = () => section('Who serves the site').paragraphs.find((each) => each.startsWith('Under the result of a job that gave one file'));
    const repairParagraph = () => section('Who serves the site').paragraphs.find((each) => each.includes('link to Repair PDF'));
    const pictureSentences = [
      'On PDF to JPG and PNG, one picture means your file had one page.',
      'On Extract images, it means your file held exactly one picture this tool copies; the link is the same for a JPG and a PNG.',
    ];
    // The single-picture sentences the given tools need: each picture tool's, while it is among them and names a step
    // (hold-phase-2-tools: Extract images' sentence shows only where it is published).
    const pictureToolIds = ['pdf-to-images', 'extract-images'];
    const wantedPictureSentences = (tools: readonly Pick<Tool, 'id' | 'nextSteps'>[]) =>
      pictureSentences.filter((_, index) => tools.some((tool) => tool.id === pictureToolIds[index] && tool.nextSteps.length > 0));
    // Tools that give no new file when there is nothing to change, but whose single-file meaning has its own sentence.
    const ownSentence = new Set(['extract-images', 'compress-to-target', 'text-to-pdf', 'word-to-pdf', 'excel-to-pdf', 'powerpoint-to-pdf', 'web-page-to-pdf']);
    const changeWords = by('a job gives a new file only when there was something to change, so following a link there can tell GitHub that your file had something to change');
    const unlockWords = 'on Remove a password, that it had a password or restrictions.';
    const linking = by('Your browser could leave out the address it sends, but GitHub could still link the requests by your IP address and their timing.');

    /**
     * What is wrong with the next-steps paragraph for these tools: missing while a tool names a step, kept when none does,
     * and the single-picture sentences missing while PDF to JPG and PNG or Extract images names one.
     */
    function nextStepsProblem(paragraph: string | undefined, tools: readonly Pick<Tool, 'id' | 'nextSteps' | 'pages' | 'widget'>[]): string | null {
      const any = tools.some((tool) => tool.nextSteps.length > 0);
      if (!any) return paragraph ? 'No tool names a next step: remove or reword the next-steps paragraph.' : null;
      if (!paragraph) return 'Tools name next steps, but the Privacy page has no next-steps paragraph.';
      if (wantedPictureSentences(tools).some((sentence) => !paragraph.includes(sentence))) return 'A picture tool names a next step, but the single-picture sentence is missing.';
      const changing = tools.filter((tool) => tool.widget?.noSmaller && tool.nextSteps.length > 0 && !ownSentence.has(tool.id));
      if (changing.length > 0) {
        const sentence = paragraph.split(/(?<=\.) /).find((each) => each.includes(changeWords));
        const missing = changing.filter((tool) => !sentence?.includes(tool.pages[0]!.name));
        if (missing.length > 0) return `A tool that gives no new file when there is nothing to change names a next step, but the something-to-change sentence does not name ${missing.map((tool) => tool.pages[0]!.name).join(', ')}.`;
        if (changing.some((tool) => tool.id === 'unlock-pdf') && !sentence!.includes(unlockWords)) return 'Remove a password names a next step, but the sentence does not say it had a password or restrictions.';
      }
      return null;
    }

    it('says a next step shows only when a job gave one file, never for a zip, text or no new file', () => {
      expect(nextParagraph()).toContain('Under the result of a job that gave one file, some tools link to other tools.');
      expect(nextParagraph()).toContain(shows('pdf-to-word') ? 'No link is shown for a zip, a text file, a Word, Excel or PowerPoint file or a job that gave no new file.' : shows('pdf-to-text') ? 'No link is shown for a zip, a text file or a job that gave no new file.' : 'No link is shown for a zip or a job that gave no new file.');
    });

    it('says one file on Split PDF means one page', () => {
      expect(nextParagraph()).toContain('On Split PDF, one file means your file had one page.');
      expect(registryTools.find((tool) => tool.id === 'split-pdf')?.pages[0]?.name).toBe('Split PDF');
    });

    itWhere('compress-to-target')('says the links on a Compress to a target size page show whether or not the target was reached', () => {
      expect(nextParagraph()).toContain('On the Compress PDF to 100 KB, 200 KB, 500 KB, 1 MB and 2 MB pages the links show whether or not the file reached that size, so following one says nothing about that.');
      const target = registryTools.find((tool) => tool.id === 'compress-to-target')!;
      expect(target.pages.map((page) => page.name)).toEqual(['Compress PDF to 100 KB', 'Compress PDF to 200 KB', 'Compress PDF to 500 KB', 'Compress PDF to 1 MB', 'Compress PDF to 2 MB']);
    });

    itWhere('word-to-pdf')('says a link on the Office and web page converters means the file held something to convert', () => {
      const names = ['word-to-pdf', 'excel-to-pdf', 'powerpoint-to-pdf', 'web-page-to-pdf'].map((id) => registryTools.find((tool) => tool.id === id)!.pages[0]!.name);
      expect(nextParagraph()).toContain(`On ${names.slice(0, 3).join(', ')} and ${names[3]}, it means your file held something to convert.`);
    });

    itWhere('text-to-pdf')('says a link on the Text to PDF and Markdown to PDF pages means the file had words that could be written', () => {
      expect(nextParagraph()).toContain('On Text to PDF and Markdown to PDF, it means your file held words, and only letters the tool can write.');
      expect(registryTools.find((tool) => tool.id === 'text-to-pdf')?.pages.map((page) => page.name)).toEqual(['Text to PDF', 'Markdown to PDF']);
    });

    it('says the time of the request tells roughly when the job finished', () => {
      expect(nextParagraph()).toContain('from the time of the request, roughly when the job finished');
    });

    it('says GitHub can tell "for example through the address", in both paragraphs where Repair PDF is published', () => {
      expect(nextParagraph()).toContain(by('GitHub can tell, for example through the address your browser sends with the request, that a job on that tool page gave one file'));
      if (shows('repair-pdf')) expect(repairParagraph()).toContain('for example through the address your browser sends with the request, on which tool page');
      else expect(repairParagraph()).toBeUndefined();
    });

    it('says leaving out the address would not stop requests being linked by IP address and timing, in both paragraphs where Repair PDF is published', () => {
      expect(nextParagraph()).toContain(linking);
      if (shows('repair-pdf')) expect(repairParagraph()).toContain(linking);
    });

    it('says nothing of the file goes with it, and the downloaded file is chosen again', () => {
      expect(nextParagraph()).toContain('Nothing of your file goes with it: not its contents, not its name and not a password.');
      expect(nextParagraph()).toContain('You choose the downloaded file again on the new page.');
    });

    it('holds the single-picture sentence of each published picture tool that names a step, and fails without it', () => {
      expect(nextStepsProblem(nextParagraph(), published)).toBeNull();
      expect(wantedPictureSentences(published).length).toBe(shows('extract-images') ? 2 : 1);
      const without = pictureSentences.reduce((text, sentence) => text.replace(sentence, ''), nextParagraph() ?? '');
      expect(nextStepsProblem(without, published)).toBe('A picture tool names a next step, but the single-picture sentence is missing.');
      const noPictureSteps = published.map((tool) => (tool.id === 'pdf-to-images' || tool.id === 'extract-images' ? { ...tool, nextSteps: [] } : tool));
      expect(nextStepsProblem(without, noPictureSteps)).toBeNull();
    });

    it('fails when a tool that gives no new file with nothing to change names a step and the something-to-change sentence leaves it out', () => {
      const sentence = nextParagraph()!.split(/(?<=\.) /).find((each) => each.includes(changeWords));
      expect(sentence).toBeDefined();
      // Built by the page's own rule, filtered to this build's tools (hold-phase-2-tools, design decision 7).
      const changing = published.filter((tool) => tool.widget?.noSmaller && tool.nextSteps.length > 0 && !ownSentence.has(tool.id));
      const allNames = ['Compress PDF', 'Crop PDF', 'Resize pages to A4 or Letter', 'Grayscale PDF', 'Repair PDF', 'Flatten PDF', 'Make a scan searchable (OCR)', 'Remove a password'];
      expect(changing.map((tool) => tool.pages[0]!.name).sort()).toEqual(allNames.filter((name) => published.some((tool) => tool.pages[0]!.name === name)).sort());
      for (const tool of changing) expect(sentence).toContain(tool.pages[0]!.name);
      for (const name of allNames.filter((each) => !changing.some((tool) => tool.pages[0]!.name === each))) expect(sentence).not.toContain(name);
      const without = nextParagraph()!.replace(sentence!, '');
      expect(nextStepsProblem(without, published)).toBe(
        `A tool that gives no new file when there is nothing to change names a next step, but the something-to-change sentence does not name ${changing.map((tool) => tool.pages[0]!.name).join(', ')}.`,
      );
      expect(nextStepsProblem(nextParagraph()!.replace(unlockWords, ''), published)).toBe('Remove a password names a next step, but the sentence does not say it had a password or restrictions.');
      const noChangingSteps = published.map((tool) => (tool.widget?.noSmaller && !ownSentence.has(tool.id) ? { ...tool, nextSteps: [] } : tool));
      expect(nextStepsProblem(without, noChangingSteps)).toBeNull();
    });

    it('fails, saying to remove or reword it, when no tool names a next step but the paragraph is still there', () => {
      const none = published.map((tool) => ({ ...tool, nextSteps: [] }));
      expect(nextStepsProblem(nextParagraph(), none)).toBe('No tool names a next step: remove or reword the next-steps paragraph.');
      expect(nextStepsProblem(undefined, none)).toBeNull();
      expect(nextStepsProblem(undefined, published)).toBe('Tools name next steps, but the Privacy page has no next-steps paragraph.');
    });

    it('makes no absolute claim and holds no banned word in either paragraph', () => {
      for (const paragraph of [nextParagraph(), ...(shows('repair-pdf') ? [repairParagraph()] : [])]) {
        expect(paragraph).toBeDefined();
        expect(paragraph!.match(absolute)?.[0] ?? null).toBeNull();
        const lower = paragraph!.toLowerCase();
        for (const word of bannedWords) expect(lower, `banned word "${word}"`).not.toContain(word);
        expect(paragraph).not.toContain('!');
      }
    });
  });

  describeWhere('flatten-pdf')('Flatten PDF guard', () => {
    // add-flatten-pdf, design decision 13 and its owner question 10.
    it('names Flatten PDF as the registry does', () => {
      expect(registryTools.find((tool) => tool.id === 'flatten-pdf')?.pages[0]?.name).toBe('Flatten PDF');
    });

    it('says what a flattened file keeps, as the tool page and its result say', () => {
      const paragraph = section('What happens to your file').paragraphs.find((each) => each.startsWith('Flatten PDF'));
      expect(paragraph).toBeDefined();
      for (const words of ['the part of a long field value that its box hid', 'Text under a drawn mark, such as a black box, stays and can be found and copied', 'Redaction marks not yet applied are kept as marks; nothing under them is removed, and the text can still be found and copied', 'Comments with no drawing of their own stay as comments, with their words and author', 'What is in a hidden layer stays in the file', 'Scripts, the document’s details, attached files, links and bookmarks stay too', 'Earlier saved versions stored inside the file are not kept'])
        expect(paragraph).toContain(words);
      const toolText = readFileSync(new URL('../../src/content/tools/flatten-pdf.md', import.meta.url), 'utf8');
      for (const words of ['Text under a drawn black box or highlight can still be found and copied', 'Redaction marks that have not been applied are kept as marks: nothing under them is removed', 'stay as comments with their words and author']) expect(toolText).toContain(words);
      const notes = registryTools.find((tool) => tool.id === 'flatten-pdf')!.widget!.resultNotes.join(' ');
      expect(notes).toContain('Text under a drawn mark, such as a black box, and the hidden part of a long field value can still be found and copied. Redaction marks not yet applied are kept as marks, and nothing under them is removed.');
    });

    it('says what the number of requests for the PDF program can tell, at read time and in a job, and what starting a job tells', () => {
      const paragraph = section('Who serves the site').paragraphs.find((each) => each.startsWith('On the Flatten PDF page'));
      expect(paragraph).toBeDefined();
      for (const words of [
        'whether your file was damaged, waiting for its password or too large to check',
        'whether a job’s file had anything to flatten',
        'It does not depend on how many form fields or comments your file has',
        by('Starting a job tells GitHub that your file was not turned away'),
        'Nothing of your file is sent',
      ])
        expect(paragraph).toContain(words);
    });
  });

  describeWhere('fill-pdf-form')('Fill a form guard', () => {
    // add-fill-pdf-form, design decision 13, with add-form-fields' privacy facts.
    const tool = registryTools.find((each) => each.id === 'fill-pdf-form');

    it('names Fill a form as the registry does, while it is published', () => {
      expect(tool?.pages[0]?.name).toBe('Fill a form');
    });

    it('lists form answers among what is not uploaded', () => {
      expect(section('In short').text).toContain('neither is any password, text, form answer, drawing or picture you give a tool');
    });

    it('says what the filled file holds, as the tool page and its result say', () => {
      const paragraph = section('What happens to your file').paragraphs.find((each) => each.startsWith('Fill a form'));
      expect(paragraph).toBeDefined();
      for (const words of [
        'as the field’s value and drawn in its box',
        'Where an answer is longer than its box, the whole answer is still kept as the field’s value, though the box shows only part of it',
        'Every other field keeps its value as it was, including fields that are hidden',
        'The new file has no password and no restrictions',
        'If the form was also made with Adobe’s XFA, that part is removed, with its copy of the old answers',
        'Earlier saved versions stored inside the file are not kept',
        'Signature data stays in the file',
        'Scripts and submit buttons stay too: opened in a PDF reader that runs them, the form can send its answers where it says',
      ])
        expect(paragraph).toContain(words);
      const notes = tool!.widget!.resultNotes.join(' ');
      expect(notes).toContain("that part was removed so every reader shows your answers");
      expect(notes).toContain('The new file has no password and no restrictions');
    });

    it('says what is shown, where answers go, when they are kept and forgotten, and what the browser may do', () => {
      const text = section('Text, drawings and pictures').text;
      for (const words of [
        'shows your form’s own field names, tooltips, current values and choices on the page',
        'are not sent anywhere',
        'used only by the page and by the tool’s fresh worker that writes the new file, which gets them with the job; the second worker does not get them',
        'keeps your answers through Cancel, a failed job, “Go back to your file” and after the new file is made',
        'It forgets them when you press “Start again”, when you remove or replace the file, when the file is read again, and when you leave the page, with one exception: after the new file is made, if you go back to a file that has a password and type its password again, and it is the same form, your answers are kept',
        'asks your browser not to remember or suggest answers, but some browsers may still offer details they have saved, which may be copied to your browser account',
        'may name up to three of its characters, on the page only',
      ])
        expect(text).toContain(words);
      // It does not claim the answers are wiped at the exact moment the page is left.
      expect(text).not.toMatch(/as soon as you leave|the moment you leave|immediately/i);
      // The old wording, which hid the exception, is gone.
      expect(text).not.toContain('read again as a different form');
    });

    it('says what the number of requests for the PDF program can tell, and what starting a job tells', () => {
      const paragraph = section('Who serves the site').paragraphs.find((each) => each.startsWith('On the Fill a form page'));
      expect(paragraph).toBeDefined();
      for (const words of ['whether your file was damaged, waiting for its password or too large inside to check when you chose it', 'It does not depend on how many form fields your file has', by('Starting a job tells GitHub that your file had a field to fill and that you changed one'), by('During a job, the number of requests can also tell GitHub whether the file was turned away before the new file was written'), 'Nothing of your file or your answers is sent'])
        expect(paragraph).toContain(words);
    });
  });

  describeWhere('pdf-to-text')('PDF to text guard', () => {
    // add-pdf-to-text, design decision 11, with the crop-box correction measured at its task 3.2.
    const tool = registryTools.find((each) => each.id === 'pdf-to-text');

    it('names PDF to text as the registry does, while it is published', () => {
      expect(tool?.pages[0]?.name).toBe('PDF to text');
    });

    it('says the text file is made on the device and not sent, which hidden text it holds and what it leaves out', () => {
      const paragraph = section('What happens to your file').paragraphs.find((each) => each.startsWith('PDF to text'));
      expect(paragraph).toBeDefined();
      for (const words of [
        'makes its text file in the page and its workers',
        'The file and its text are not sent anywhere',
        'invisible',
        'white',
        'covered',
        'under redaction marks not yet applied',
        'in hidden layers',
        'Text placed outside the part of a page that shows, such as text an earlier crop hid, is usually left out, but accent and vowel marks, and letters at or across the edge, can still come out: a crop does not remove text',
        'It holds no form field values, comments, title, author, bookmarks or attached files',
        'A file’s setting that forbids copying text is not followed',
      ])
        expect(paragraph).toContain(words);
      // As the tool page says.
      const toolText = readFileSync(new URL('../../src/content/tools/pdf-to-text.md', import.meta.url), 'utf8');
      // Never that a crop hides text outright (stage 2 privacy: combining marks and edge letters still come out).
      expect(paragraph).not.toMatch(/crop hid, is left out/);
      for (const words of ['this tool copies that text out', 'such as text an earlier crop hid, is usually left out', 'a crop does not remove text, so do not rely on it to hide text', 'This tool copies the text even from a file that is set to forbid copying. Copy only text you are allowed to.'])
        expect(toolText).toContain(words);
    });

    it('says the second worker also reads text', () => {
      expect(section('What happens to your file').text).toContain('To read a PDF, draw its pages or read its text, the tool’s worker starts a second worker');
    });
  });

  describeWhere('ocr-pdf')('OCR guard', () => {
    // add-ocr, design decision 4.
    it('names OCR as the registry does, and says where the words go', () => {
      const name = registryTools.find((each) => each.id === 'ocr-pdf')?.pages[0]?.name;
      const paragraph = section('What happens to your file').paragraphs.find((each) => each.startsWith(name!));
      expect(paragraph).toBeDefined();
      for (const words of ['in the tool’s worker', 'language data that come from this site', 'anyone who has the file can find and copy them', 'are not sent anywhere', 'Part of a page hidden by a crop is not read']) expect(paragraph).toContain(words);
    });

    it('says following a link under the result tells that a page had no text', () => {
      expect(section('Who serves the site').text).toContain('on Make a scan searchable (OCR), that it had a page with no text on which words were read;');
    });

    it('says the host can tell which language was picked, and that it does not follow the file', () => {
      const paragraph = section('Who serves the site').paragraphs.find((each) => each.startsWith('When you make a scan searchable'));
      expect(paragraph).toContain(by('GitHub can tell which language that was'));
      expect(paragraph).toContain('the same data is asked for whatever the file holds');
    });
  });

  describeWhere('extract-images')('Extract images guard', () => {
    // add-extract-images, design decision 10: each sentence of its paragraph, and the requests sentence.
    const tool = registryTools.find((each) => each.id === 'extract-images');

    it('names Extract images as the registry does, while it is published', () => {
      expect(tool?.pages[0]?.name).toBe('Extract images');
    });

    it('says the pictures are made on the device and not sent, what they hold, what they can show and what is not followed', () => {
      const paragraph = section('What happens to your file').paragraphs.find((each) => each.startsWith('Extract images'));
      expect(paragraph).toBeDefined();
      for (const words of [
        'makes its picture files in the page and its workers',
        'They are not sent anywhere',
        'JPG pictures are copied without the camera details, dates, places, comments, thumbnails and colour profiles stored inside them',
        'PNG pictures hold only the picture',
        'A picture comes out whole, including parts a page hides',
        'under a box or a redaction mark not yet applied',
        'parts a mask makes see-through',
        'Where a page’s drawing cannot be read, every picture the page lists comes out, even one it may not show',
        'A file’s setting that forbids copying is not followed',
      ])
        expect(paragraph).toContain(words);
      // As the tool page says.
      const toolText = readFileSync(new URL('../../src/content/tools/extract-images-from-pdf.md', import.meta.url), 'utf8');
      for (const words of ['under a box or a redaction mark not yet applied', 'every picture the page lists comes out, even one it may not show', 'This tool copies pictures even from a file that is set to forbid copying.'])
        expect(toolText).toContain(words);
    });

    it('says what the number of requests during a job can tell GitHub, and that nothing of the file is sent', () => {
      const paragraph = section('Who serves the site').paragraphs.find((each) => each.startsWith('On the Extract images page'));
      expect(paragraph).toBeDefined();
      for (const words of [
        'whether your file had pictures this tool copies',
        'roughly how much picture data and how many pictures it holds',
        // Palette batches (stage 2, privacy).
        'whether some of the pictures it copies keep their colours in a separate table',
        'whether a limit stopped the job',
        // Drawing batches, cut at 32 MiB or 20,000 streams for each level of forms, read with or without pictures.
        'roughly how much drawing its pages hold',
        'how deeply its drawings nest',
        'even when it has no pictures',
        'Nothing of your file is sent',
      ])
        expect(paragraph).toContain(words);
    });
  });

  describeWhere('compress-to-target')('target size guard', () => {
    // add-compress-to-target, design decision 11: a file at or under a target page's size starts no job, so whether a
    // job's programs are fetched there depends on the file's size, and the page says so in both places.
    const target = registryTools.find((tool) => tool.id === 'compress-to-target');
    const labels = (target?.pages ?? []).map((page) => /to (.+)$/.exec(page.name)?.[1] ?? '');

    it('says a held file starts no job, and what GitHub can then tell, naming every target page', () => {
      const held = section('What happens to your file').paragraphs.find((paragraph) => paragraph.includes('starts no job'));
      const seen = section('Who serves the site').paragraphs.find((paragraph) => paragraph.includes('larger than that page’s size'));
      expect(labels).toHaveLength(5);
      for (const paragraph of [held, seen]) {
        expect(paragraph).toBeDefined();
        expect(paragraph).toContain('Compress PDF to');
        for (const label of labels) expect(paragraph).toContain(label);
      }
      expect(seen).toContain('It cannot tell the file’s contents, its name or its exact size.');
    });
  });

  describe('policy guard', () => {
    const policy = section('What the page may load and send');

    it('says the policy has not yet been checked in Safari', () => {
      // This sentence may go only once the issue #7 hand check (the policy reaches PDF.js's worker in Safari) is
      // done, in a change that also edits this guard.
      expect(policy.text).toContain('It has not yet been checked in Safari.');
    });

    it('names no worker in its unconditional claim, and names workers only where the tests check them', () => {
      expect(policy.paragraphs[0]).toBeDefined();
      expect(policy.paragraphs[0]).not.toMatch(/worker/i);
      for (const paragraph of policy.paragraphs) {
        if (/worker/i.test(paragraph)) expect(paragraph).toMatch(/^In Chrome and Firefox/);
      }
    });

    it('says what the policy does not stop', () => {
      const stop = policy.paragraphs.find((paragraph) => paragraph.startsWith('The rule does not stop'));
      expect(stop).toBeDefined();
      for (const named of ['following a link', 'opening another page', 'WebRTC', 'DNS prefetch', 'this site’s own address']) expect(stop).toContain(named);
    });
  });

  describe('names guard', () => {
    it('names exactly the tools that take text, drawings or pictures', () => {
      // A form tool (add-fill-pdf-form) takes typed answers through its form words, not an option: named by id.
      const formTools = published.filter((tool) => tool.widget?.formFields).map((tool) => tool.id);
      // A placement (add-edit-pdf) takes where things go and, with kinds, typed words: Edit PDF is named there too.
      const problem = namesProblem(section('Text, drawings and pictures').text, published, ['text', 'drawing', 'picture', 'placement'], formTools);
      if (problem) throw new Error(problem);
    });

    it('names exactly the tools that take a new password or a certificate, and Remove a password', () => {
      // Remove a password (id unlock-pdf) is the one tool whose job is the input file's own password, which every
      // tool asks for when a PDF needs one; it has no option for it, so it is listed by id.
      const problem = namesProblem(section('Passwords').text, published, ['new-password', 'certificate'], ['unlock-pdf']);
      if (problem) throw new Error(problem);
    });

    it('trips when a tool gains a text option, and names it', () => {
      const merge = registryTools.find((tool) => tool.id === 'merge-pdf')!;
      const withText = { ...merge, widget: { ...merge.widget!, options: [{ kind: 'text' as const, key: 'text', label: 'Text', hint: 'Hint.', emptySentence: 'Type.' }] } };
      const tools = registryTools.map((tool) => (tool.id === 'merge-pdf' ? withText : tool));
      expect(namesProblem(section('Text, drawings and pictures').text, tools, ['text', 'drawing', 'picture'])).toContain('name Merge PDF');
    });

    it('trips when a named tool is renamed', () => {
      const tools = registryTools.map((tool) => (tool.id === 'watermark-pdf' ? { ...tool, pages: tool.pages.map((page) => ({ ...page, name: 'Add a watermark' })) } : tool));
      expect(namesProblem(section('Text, drawings and pictures').text, tools, ['text', 'drawing', 'picture'])).toContain('name Add a watermark');
    });
  });
});
}
