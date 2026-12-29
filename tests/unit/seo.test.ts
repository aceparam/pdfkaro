import { describe, expect, it } from 'vitest';
import { footerLinks, siteName, type FooterLink } from '../../src/site';
import { groups, tools, type Tool } from '../../src/tools/registry';
import { allPages, findPage, hubPages, toolsInBuild } from '../../src/tools/queries';
import { jsonForScript, robotsTxt, sitemapPaths, sitemapXml, toolStructuredData } from '../../src/tools/seo';

const origin = 'https://example.org';

function dataFor(slug: string, base = '/') {
  const found = findPage(tools, slug)!;
  const group = groups.find((each) => each.id === found.tool.group)!;
  return toolStructuredData({ page: found.page, group, origin, base, siteName });
}

describe('toolStructuredData', () => {
  it('gives Merge PDF a WebApplication and a breadcrumb through Organise pages', () => {
    const merge = findPage(tools, 'merge-pdf')!.page;
    expect(dataFor('merge-pdf')).toEqual({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebApplication',
          name: 'Merge PDF',
          description: merge.description,
          url: 'https://example.org/merge-pdf',
          applicationCategory: 'UtilitiesApplication',
          isAccessibleForFree: true,
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'PDFkaro', item: 'https://example.org/' },
            { '@type': 'ListItem', position: 2, name: 'Organise pages', item: 'https://example.org/organise-pages' },
            { '@type': 'ListItem', position: 3, name: 'Merge PDF', item: 'https://example.org/merge-pdf' },
          ],
        },
      ],
    });
  });

  it('names /unlock-pdf "Remove a password", under Protect, with addresses under a sub-path', () => {
    const unlock = findPage(tools, 'unlock-pdf')!.page;
    expect(dataFor('unlock-pdf', '/pdfkaro')).toEqual({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebApplication',
          name: 'Remove a password',
          description: unlock.description,
          url: 'https://example.org/pdfkaro/unlock-pdf',
          applicationCategory: 'UtilitiesApplication',
          isAccessibleForFree: true,
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'PDFkaro', item: 'https://example.org/pdfkaro/' },
            { '@type': 'ListItem', position: 2, name: 'Protect', item: 'https://example.org/pdfkaro/protect' },
            { '@type': 'ListItem', position: 3, name: 'Remove a password', item: 'https://example.org/pdfkaro/unlock-pdf' },
          ],
        },
      ],
    });
  });

  it('holds no rating, review, offer or price on any tool page', () => {
    for (const { page } of allPages(tools)) {
      const text = JSON.stringify(dataFor(page.slug));
      for (const key of ['offers', 'aggregateRating', 'review', 'price', 'ratingValue']) expect(text, page.slug).not.toContain(`"${key}"`);
    }
  });
});

describe('jsonForScript', () => {
  const hostile = '</script><!--&>';
  const merge = tools.find((tool) => tool.id === 'merge-pdf')!;
  const entry: Tool = { ...merge, id: 'test-hostile', pages: [{ ...merge.pages[0]!, name: hostile, description: `Text ${hostile} here.` }] };
  const group = groups.find((each) => each.id === 'organise')!;
  const value = toolStructuredData({ page: entry.pages[0]!, group, origin, base: '/', siteName });
  const text = jsonForScript(value);

  it('leaves no raw <, > or & in the text', () => {
    expect(text).not.toMatch(/[<>&]/);
  });

  it('writes each as its JSON escape, never as an HTML entity', () => {
    expect(text).toContain('\\u003c/script\\u003e\\u003c!--\\u0026\\u003e');
    expect(text).not.toContain('&lt;');
    expect(text).not.toContain('&amp;');
    expect(text).not.toContain('&gt;');
  });

  it('parses back to the same value', () => {
    expect(JSON.parse(text)).toEqual(value);
    expect(JSON.parse(text)['@graph'][0].name).toBe(hostile);
  });

  it('is exactly JSON.stringify with the three replacements', () => {
    expect(jsonForScript({ a: '<b>&' })).toBe('{"a":"\\u003cb\\u003e\\u0026"}');
  });
});

describe('sitemapPaths', () => {
  // The launch build's hubs; Read and check joins them only in the full test build, with View PDF (add-picture-tools).
  const sixHubs = ['/organise-pages', '/make-smaller-and-fix', '/convert-to-pdf', '/convert-from-pdf', '/edit-and-sign', '/protect'];
  const hubs = hubPages(groups, tools, tools, '/');
  const paths = sitemapPaths(hubs, tools, footerLinks);
  const written = footerLinks.filter((each) => each.written).map((link) => link.href);

  it('lists the home page, a hub page for each group with a tool, every tool page and, last, each written footer page', () => {
    expect(paths[0]).toBe('/');
    expect(paths.slice(1, 8)).toEqual([...sixHubs, '/read-and-check']);
    for (const { page } of allPages(tools)) expect(paths).toContain(`/${page.slug}`);
    expect(paths).toHaveLength(1 + 7 + allPages(tools).length + written.length);
    expect(written).toEqual(['/about']);
    expect(paths.slice(-written.length)).toEqual(written);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('leaves out Read and check while its tools are held, the 404 page and every footer page not yet written', () => {
    const launched = toolsInBuild(tools, false);
    expect(sitemapPaths(hubPages(groups, launched, tools, '/'), launched, footerLinks)).not.toContain('/read-and-check');
    expect(paths).not.toContain('/404');
    for (const link of footerLinks.filter((each) => !each.written)) expect(paths).not.toContain(link.href);
  });

  it('lists, in each build, the home page, the hubs with a tool in that build and the pages that build publishes, and no held page in the published build (hold-phase-2-tools)', () => {
    for (const all of [false, true]) {
      const published = toolsInBuild(tools, all);
      const built = sitemapPaths(hubPages(groups, published, tools, '/'), published, footerLinks);
      // "Read and check" has only held tools (add-text-tools), so its hub is in the full test build alone.
      const hubPaths = ['/organise-pages', '/make-smaller-and-fix', '/convert-to-pdf', '/convert-from-pdf', '/edit-and-sign', '/protect', ...(all ? ['/read-and-check'] : [])];
      // Counts derived from the rule, never pinned.
      expect(built, String(all)).toHaveLength(1 + hubPaths.length + allPages(published).length + written.length);
      expect(built.slice(1, 1 + hubPaths.length), String(all)).toEqual(hubPaths);
      if (!all) expect(built).not.toContain('/read-and-check');
      for (const link of footerLinks.filter((each) => !each.written)) expect(built).not.toContain(link.href);
    }
    const launch = sitemapPaths(hubPages(groups, toolsInBuild(tools, false), tools, '/'), toolsInBuild(tools, false), footerLinks);
    for (const tool of tools.filter((each) => each.held)) for (const page of tool.pages) expect(launch, page.slug).not.toContain(`/${page.slug}`);
  });

  it('lists a footer page once it is written', () => {
    const changesWritten: FooterLink[] = footerLinks.map((link) => (link.href === '/changes' ? { ...link, written: true, hidden: false } : link));
    const withChanges = sitemapPaths(hubs, tools, changesWritten);
    expect(withChanges.slice(-2)).toEqual(['/about', '/changes']);
    expect(withChanges).not.toContain('/privacy');
  });
});

describe('sitemapXml', () => {
  it('is a urlset of loc entries in the sitemaps namespace', () => {
    expect(sitemapXml(['https://example.org/', 'https://example.org/merge-pdf'])).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        '  <url><loc>https://example.org/</loc></url>\n' +
        '  <url><loc>https://example.org/merge-pdf</loc></url>\n' +
        '</urlset>\n',
    );
  });

  it('escapes an & and other XML characters in an address', () => {
    const xml = sitemapXml(["https://example.org/a&b<c>'\""]);
    expect(xml).toContain('<loc>https://example.org/a&amp;b&lt;c&gt;&apos;&quot;</loc>');
  });
});

describe('robotsTxt', () => {
  it('allows every crawler and names the sitemap at the root', () => {
    expect(robotsTxt(origin, '/')).toBe('User-agent: *\nAllow: /\n\nSitemap: https://example.org/sitemap.xml\n');
  });

  it('names the sitemap under a sub-path', () => {
    expect(robotsTxt(origin, '/pdfkaro')).toBe('User-agent: *\nAllow: /\n\nSitemap: https://example.org/pdfkaro/sitemap.xml\n');
  });
});
