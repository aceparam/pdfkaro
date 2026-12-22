import type { TestInfo } from '@playwright/test';
import { footerLinks, shownFooterLinks } from '../../src/site';
import { hubPages as registryHubs, allPages as registryPages, toolsInBuild } from '../../src/tools/queries';
import { groups, tools } from '../../src/tools/registry';

// The lists below come from the registry and the footer, so a new tool or
// page is checked without anyone remembering to add it here.

/** The two builds (hold-phase-2-tools): the published build in dist/, and the full test build in dist-all/. */
export type Build = 'published' | 'all';

/** The build a test's project reads, from its metadata in playwright.config.ts: the published build unless it says otherwise. */
export function buildOf(testInfo: Pick<TestInfo, 'project'>): Build {
  return testInfo.project.metadata?.build === 'all' ? 'all' : 'published';
}

/** Whether the run tests the upload for Cloudflare Pages, dist-cloudflare/, in the published build's place (E2E_HOST=cloudflare, add-cloudflare-pages-target). */
export const onCloudflare = process.env.E2E_HOST === 'cloudflare';

/** The folders a test can read. */
export type BuildFolder = 'dist' | 'dist-all' | 'dist-cloudflare';

/** The folder of a test's build: dist/ (dist-cloudflare/ when testing the upload) or dist-all/. */
export function buildFolder(testInfo: Pick<TestInfo, 'project'>): BuildFolder {
  if (buildOf(testInfo) === 'all') return 'dist-all';
  return onCloudflare ? 'dist-cloudflare' : 'dist';
}

/** The tools a build publishes, by the site's own rule. */
export const toolsOf = (build: Build) => toolsInBuild(tools, build === 'all');

/**
 * The tag for a test of a tool's page: `{ tag: '@held' }` while the tool is held back from the published build, so it
 * runs only in the full test build's projects, and nothing otherwise. Read from the registry, so releasing a tool moves
 * its tests into the published build with no test edit.
 */
export function heldTag(toolId: string): { tag?: string } {
  return tools.find((tool) => tool.id === toolId)?.held ? { tag: '@held' } : {};
}

/** The tag for a test of the page at this path: a held tool's page gets @held, every other page nothing. */
export function heldTagFor(path: string): { tag?: string } {
  const entry = registryPages(tools).find(({ page }) => `/${page.slug}` === path);
  return entry ? heldTag(entry.tool.id) : {};
}

/** Every held tool's page, as paths. In the published build each answers with the 404 page. */
export const heldPages = registryPages(tools.filter((tool) => tool.held)).map(({ page }) => `/${page.slug}`);

/** Every tool URL in the registry, held ones included: per-page tests are registered for each, tagged by heldTagFor. */
export const toolPages = registryPages(tools).map(({ page }) => `/${page.slug}`);

/** The tool URLs a build publishes. */
export const toolPagesIn = (build: Build) => registryPages(toolsOf(build)).map(({ page }) => `/${page.slug}`);

/** Every meta description in the registry. They must never reach a script. */
export const registryDescriptions = registryPages(tools).map(({ page }) => page.description);

/** The site pages linked from the footer. */
export const sitePages = shownFooterLinks.map((link) => link.href);

/** The site pages not written yet, so not built and not linked: each address answers with the 404 page. */
export const hiddenSitePages = footerLinks.filter((link) => link.hidden).map((link) => link.href);

/** The footer pages that still show an owner placeholder or an agent's draft, and so carry noindex. */
export const unwrittenPages = shownFooterLinks.filter((link) => !link.written).map((link) => link.href);

/** Each group's hub page in a build, for the groups with a tool published there, with its words and what it lists. */
export const hubsIn = (build: Build) => registryHubs(groups, toolsOf(build), tools, '/');

/** Each group's hub page in the published build. */
export const hubs = hubsIn('published');

/** The hub page URLs. */
export const hubPages = hubs.map((hub) => `/${hub.slug}`);

/** Tool URLs whose tool has its widget, and so ships the one island. */
export const widgetPages = registryPages(tools)
  .filter(({ tool }) => tool.widget)
  .map(({ page }) => `/${page.slug}`);

/** An address with no page, which the server answers with the 404 page. */
export const notFoundPage = '/no-such-page';

/** Pages with nothing to interact with yet. Tool pages leave this list when the tool widget arrives. */
export const staticPages = [...toolPages.filter((path) => !widgetPages.includes(path)), ...hubPages, ...sitePages, notFoundPage];

export const allPages = ['/', ...toolPages, ...hubPages, ...sitePages, notFoundPage];

/** Every page a build has. */
export const allPagesIn = (build: Build) => ['/', ...toolPagesIn(build), ...hubsIn(build).map((hub) => `/${hub.slug}`), ...sitePages, notFoundPage];

// Words that SPEC.md bans from every page.
export const bannedWords = [
  'seamless',
  'effortless',
  'powerful',
  'blazing',
  'supercharge',
  'unlock',
  'elevate',
  'revolutionise',
  'all-in-one',
  '100%',
];
