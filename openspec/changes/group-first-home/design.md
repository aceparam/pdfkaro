# Design

## Context

The hub pages already list each group's tools with their descriptions, and the home page's box already filters every tool. This change shows less until it is asked for.

## Decisions

1. **The same list, hidden, not a second one.** `ToolDirectory` renders each group once: heading, few words, tool list. Nothing typed: the few words show and the list has `hidden`. Something typed: the other way round, with the filter unchanged. The HTML still links to every tool.
2. **Plain links to the hub pages,** not panels that open in place. An opened panel would bring back boxes of different heights, and the picture the owner chose shows links.
3. **Four boxes a row on a wide screen.** The picture had three, which left the seventh alone. At 15rem a box, seven sit as four and three at 1280px, two a row on a tablet, one on a phone.
4. **The whole box is the link's target,** by an `::after` over the box, so a phone needs no careful aim. One link, one name for a screen reader, no script. Nothing changes on hover.
5. **The few words sit in the registry** as `intro`: one plain sentence of at most 45 characters, naming jobs the published tools do and nothing about where files go. The registry test checks the form. The two held tools are not named.
6. **The count is of pages,** the same as the hub lists: the five compress sizes count as five.

## Risks

- One more press for a visitor who does not type. The owner was told.
- Search engines may weigh hidden links less. The hub pages link to every tool in plain sight, and the sitemap lists them all.
- The About page says "The home page lists every tool." It is the owner's text and is not changed here. The owner is asked for new words.
