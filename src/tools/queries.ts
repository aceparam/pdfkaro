// Plain functions over the registry. No DOM and no rendering, so they run in
// Node and could be reused by an app with different views.

import { withBase } from '../site';
import type { Group, GroupId, HubSlug, PageWords, Tool, ToolPage, ToolWidgetWords } from './registry';

/** What a list of tools shows for one page. */
export type ListItem = {
  name: string;
  href: string;
  summary: string;
};

export type GroupWithItems = {
  id: GroupId;
  name: string;
  items: ListItem[];
};

export type PageWithTool = {
  tool: Tool;
  page: ToolPage;
};

/**
 * `base` is the site's base path: "/" at the root, or a sub-path for a preview.
 * It has no default, here or below, so that a caller cannot forget it.
 */
export function toListItem(page: ToolPage, base: string): ListItem {
  return { name: page.name, href: withBase(base, `/${page.slug}`), summary: page.summary };
}

/**
 * The tools a build publishes (hold-phase-2-tools): every declared tool that is not held, or every declared tool in the
 * full test build (`allTools`), in registry order. The one rule every page file takes its tools from, through
 * src/tools/published.ts.
 */
export function toolsInBuild(tools: Tool[], allTools: boolean): Tool[] {
  return allTools ? [...tools] : tools.filter((tool) => !tool.held);
}

/** Whether the tool with this id is published in the build whose published tools are given. */
export function showsTool(published: readonly Tool[], id: string): boolean {
  return published.some((tool) => tool.id === id);
}

/** Names joined as a sentence lists them: "", "A", "A and B", "A, B and C". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Every published page, each with the tool that serves it. */
export function allPages(tools: Tool[]): PageWithTool[] {
  return tools.flatMap((tool) => tool.pages.map((page) => ({ tool, page })));
}

export function findPage(tools: Tool[], slug: string): PageWithTool | undefined {
  return allPages(tools).find(({ page }) => page.slug === slug);
}

/** The groups that have at least one published page, in registry order. */
export function groupsWithItems(groups: Group[], tools: Tool[], base: string): GroupWithItems[] {
  return groups
    .map((group) => ({
      id: group.id,
      name: group.name,
      items: tools
        .filter((tool) => tool.group === group.id)
        .flatMap((tool) => tool.pages.map((page) => toListItem(page, base))),
    }))
    .filter((group) => group.items.length > 0);
}

/** A group's hub page: its words, its address and the list it shows. */
export type HubPage = GroupWithItems & {
  slug: HubSlug;
  /** The hub page's address under the base. */
  href: string;
  title: string;
  description: string;
  sentence: string;
};

/**
 * The hub pages to build: one for each group with a published page, in registry order. Built on
 * `groupsWithItems`, so the home page, the routes and the sitemap take which groups show from one rule.
 * `published` is the build's tools; `declared` every tool in the registry. A group with a declared tool that is not
 * published shows its launch words where it has them (hold-phase-2-tools), else its own words.
 */
export function hubPages(groups: Group[], published: Tool[], declared: Tool[], base: string): HubPage[] {
  const byId = new Map(groups.map((group) => [group.id, group]));
  const shownIds = new Set(published.map((tool) => tool.id));
  return groupsWithItems(groups, published, base).map((shown) => {
    const group = byId.get(shown.id)!;
    const partlyHeld = declared.some((tool) => tool.group === group.id && !shownIds.has(tool.id));
    const words = partlyHeld && group.launchWords ? group.launchWords : group;
    return {
      ...shown,
      slug: group.slug,
      href: withBase(base, `/${group.slug}`),
      title: words.title,
      description: words.description,
      sentence: words.sentence,
    };
  });
}

/** A group as the home page shows it: its link, a few words, and the tools the filter box finds. */
export type HomeGroup = GroupWithItems & {
  /** The hub page's address under the base. */
  href: string;
  intro: string;
};

/** The home page's groups: the same groups, tools and order as `groupsWithItems`, each with its hub page's address and its few words. */
export function homeGroups(groups: Group[], published: Tool[], base: string): HomeGroup[] {
  return groupsWithItems(groups, published, base).map((shown) => {
    const group = groups.find((each) => each.id === shown.id)!;
    return { ...shown, href: hubLink(group, base).href, intro: group.intro };
  });
}

/** The group a tool belongs to. Throws for a group that is not in the registry. */
export function groupOf(groups: Group[], tool: Tool): Group {
  const group = groups.find((each) => each.id === tool.group);
  if (!group) throw new Error(`Tool ${tool.id} names a group that is not in the registry.`);
  return group;
}

/** The link to a group's hub page, as a tool page shows it. */
export function hubLink(group: Group, base: string): { name: string; href: string } {
  return { name: group.name, href: withBase(base, `/${group.slug}`) };
}

/** The published pages for a list of slugs, in the order named; a slug with no page is left out. */
function publishedPages(tools: Tool[], slugs: readonly ToolPage['slug'][]): PageWithTool[] {
  const published = new Map(allPages(tools).map((entry) => [entry.page.slug, entry]));
  return slugs.flatMap((slug) => {
    const entry = published.get(slug);
    return entry ? [entry] : [];
  });
}

/**
 * The related tools of a tool that are published, in the order the tool names them. A tool with
 * several pages may name its own other pages; `current`, the page being built, is never linked.
 */
export function relatedItems(tools: Tool[], tool: Tool, base: string, current: ToolPage): ListItem[] {
  return publishedPages(tools, tool.related)
    .filter(({ page }) => page.slug !== current.slug)
    .map(({ page }) => toListItem(page, base));
}

/** A next step as a tool page is given it: the step's registry name, its plain address under the base, and what it accepts. */
export type NextStepItem = {
  name: string;
  href: string;
  accepts: string[];
};

/**
 * The next steps a tool's result may offer (add-next-steps): its `nextSteps` that are published, in the order named,
 * never a page of `tool` itself. Built at build time; the result shows those that take the file the job gave
 * (`nextStepsFor` in src/widget/next-steps.ts).
 */
export function nextStepItems(tools: Tool[], tool: Tool, base: string): NextStepItem[] {
  const own = new Set(tool.pages.map((page) => page.slug));
  return publishedPages(tools, tool.nextSteps)
    .filter(({ page }) => !own.has(page.slug))
    .map((entry) => ({ name: entry.page.name, href: toListItem(entry.page, base).href, accepts: acceptsFor(entry) }));
}

/** The id of the tool every PDF tool's damaged notice links to, once it is published. */
export const repairToolId = 'repair-pdf';

/**
 * The address of Repair PDF's page, under the base, for the damaged notice of `tool`: a plain address from the
 * registry with nothing of any file in it. Undefined when Repair PDF is not published, when `tool` does not take
 * PDFs, and on Repair PDF itself.
 */
export function repairLink(tools: Tool[], tool: Tool, base: string): string | undefined {
  if (tool.id === repairToolId || !tool.accepts.includes('application/pdf')) return undefined;
  const repair = allPages(tools).find((entry) => entry.tool.id === repairToolId);
  return repair ? toListItem(repair.page, base).href : undefined;
}

/** The keys of the widget words a page may say differently from its tool's. */
export const pageWordKeys = ['actionLabel', 'resultNotes', 'outputExtension'] as const satisfies readonly (keyof PageWords)[];

/**
 * The widget words for one page: the tool's, with the page's own words in place of
 * them for the keys a page may change, and no others. Undefined for a tool with no widget.
 */
export function pageWords(tool: Tool, page: ToolPage): ToolWidgetWords | undefined {
  if (!tool.widget) return undefined;
  const own: Partial<PageWords> = {};
  const take = <K extends keyof PageWords>(key: K) => {
    const value = page.words?.[key];
    if (value !== undefined) own[key] = value;
  };
  for (const key of pageWordKeys) take(key);
  return { ...tool.widget, ...own };
}

/** The file types a page accepts: its own list if it has one, else the tool's. */
export function acceptsFor({ tool, page }: PageWithTool): string[] {
  return page.accepts ?? tool.accepts;
}
