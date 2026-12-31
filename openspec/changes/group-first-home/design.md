# Design

## Context

The hub pages already list each group's tools with their descriptions, and the home page's box already filters every tool. This change shows less until it is asked for.

## Decisions

1. **The same list, hidden, not a second one.** `ToolDirectory` renders each group once: heading, few words, tool list. Nothing typed: the few words show and the list has `hidden`. Something typed: the other way round, with the filter unchanged. The HTML still links to every tool.
2. **Plain links to the hub pages,** not panels that open in place. An opened panel would bring back boxes of different heights, and the picture the owner chose shows links.
3. **Four boxes a row on a wide screen.** The picture had three, which left the seventh alone. Seven sit as four and three from about 1000px wide. Between a phone and that width the last box can still stand alone.
4. **The whole box is the link's target,** by an `::after` over the box, so a phone needs no careful aim. One link, one name for a screen reader, no script. Nothing changes on hover.
5. **The few words sit in the registry** as `intro`: one plain sentence of at most 45 characters, naming jobs the published tools do and nothing about where files go. The registry test checks the form, and the filter test that each of its words, typed in the box, finds a tool of that group. The two held tools are not named.
6. **The count is of pages,** the same as the hub lists: the five compress sizes count as five.

7. **"The list of tools" is now met through the groups.** The header's "All tools", the 404 page's link and the tools' own specs ("listed on the home page") still hold: every tool is in the home page's HTML, and each group's page shows its own.
8. **Archive `search-by-words` first.** Both changes modify the "Home page" requirement. This one carries all of that one's text; in the other order the old wording would come back.
9. **No stage 1 review.** The owner chose from built pictures, so the plan and the work were reviewed together at stage 2.

## Risks

- One more press for a visitor who does not type. The owner was told.
- Search engines may weigh hidden links less. The hub pages link to every tool in plain sight, and the sitemap lists them all.
- The About page said "The home page lists every tool." The owner approved "The home page leads to every tool." (31 Dec 2026), and it is changed here.
