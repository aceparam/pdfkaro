# Proposal

## Why

The owner judged the site's look "not good" and asked for other directions (4 Dec 2026). Shown four mockups of a tool page and of the home page (refined plain, tool workspace, warm editorial, bold brand colour), the owner chose **"Tool workspace"** and asked for it "for all the pages" (owner, 4 Dec 2026, in the agent session). This is not a tool and takes no catalogue position. It changes `SPEC.md` "Look and feel", "What to build", which the owner's choice now overrides until the next export of `SPEC.md`; `CLAUDE.md` records it under "Owner decisions since the last SPEC.md export".

The chosen look: a cool light-grey page with a white header bar; content in white boxes with a thin edge on a wider (72rem) centred frame; the home page's groups as boxes in a grid of up to three columns; each tool page in two columns on a wide screen, the tool on the left and the text below the tool on the right; everything one column on a phone.

## What the owner saw, and what the agent added

The chosen mockup is saved in `design/chosen-2026-12-04/` (the HTML and the picture of the tool page and the home page, light mode only; no dark mockup was shown). From the mockup: background `#f4f5f7`, white boxes with a `#dde0e5` edge, text `#16181d`, secondary `#5b6170`, a white header bar, a 72rem centred frame, group boxes in three columns, two columns on a tool page (1.6 to 1), one column on a phone.

Added by the agent, to be listed in `CLAUDE.md` under "Decisions the agent made for the owner" so the owner can overturn them:
- Links stay `#0b4fa8` (the mockup used `#1a56c4`; the old colour is darker on white).
- Control edges `#6b7280` (the mockup's `#9aa0aa` is under 3 to 1 on white).
- Corners stay at 4px (the mockup used 6px), within `SPEC.md`'s limit.
- The system font stack stays (the mockup used a Helvetica-first stack; `SPEC.md` asks for system fonts).
- The dark palette, the 64rem two-column breakpoint and the 44rem text box are the agent's.
- No search box in the header (the desktop mockup showed one; see below).

## What Changes

- **Colours (owner's choice).** Page background `#f4f5f7`; boxes `#ffffff` with a 1px `#dde0e5` edge; text `#16181d`, secondary text `#5b6170`; links stay `#0b4fa8`, underlined; the main button stays near-black with white text; control edges `#6b7280` (at least 3 to 1 on white and on the page). A matching dark palette. Corners stay at 4px at most.
- **Frame.** The 44rem left-placed column becomes a centred frame of at most 72rem, 16px gutters on a phone. Reading text (the text pages, a hub's list, the 404 page) stays at most 44rem wide.
- **Header.** A full-width white bar with a bottom line, holding the site name and "All tools" as before. It still scrolls away.
- **Home page.** Same contents in the same order: site name, one sentence, the filter box, every tool under its group with its description. Each group is a white box; the boxes sit in a grid (up to three columns, one on a phone). The filter keeps its behaviour and its place above the groups. No search box in the header (it would need a form or a new script on every page; plainer to leave it).
- **Tool pages.** Heading and sentence across the top. From 64rem wide, two columns: the tool in a white box (about 1.6 parts), the text below the tool (how-to, questions, related tools, the hub link) in a white box beside it (1 part). Below 64rem, the same boxes stacked in the served order. The order of parts in the HTML does not change.
- **Hub, text and 404 pages.** Their content sits in one white box, at most 44rem wide.
- **Tool list items** (home, hub, related tools): each tool's name and description stacked, with a thin line between items.
- **Fonts, sizes, no images, no icons, no motion, no shadows, footer links:** unchanged.

## SPEC.md sections

- "Look and feel", "What to build": Layout ("One column, 44rem … No sidebars, no card grids"), Background, Text, Lines and borders. Overridden by the owner's choice of 4 Dec 2026.
- "Look and feel", the screenshot test and "Banned patterns": still apply. The boxes carry no icons, no shadows and no gradients; the home page has no hero.
- "Tool page anatomy": the seven parts keep their order in the HTML.

## Out of scope

- No change to any tool's behaviour, words, widget logic or engine. The widget's inside (file rows, page grid, result box) keeps its current styles inside the new box.
- No new component, dependency, script or network request.
- `SPEC.md` is not edited (owner's working doc). `design/` screens are not redrawn; `design/README.md` gains a line saying the owner's 4 Dec 2026 choice wins over them.
- The social image (`public/social.png`) is not remade.

## Open decisions and owner questions touched

- The owner's choice overrides "Layout" and the colour rows of "What to build". The agent's decisions of 10 Nov 2026 on control edges, dark colours and column position are replaced by the values here (control edge `#6b7280`, new dark palette, centred frame).
- "Home group headings as links" (owner question) stays as plain headings.
- No other Open decision is touched.

## Processing and network

Styles only. No file is processed differently, no request is added, and no script is added to any page.
