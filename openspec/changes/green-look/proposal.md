# A green look, a logo and a clearer search box

## Why

The owner found the site "very simple and light weight" and asked whether it should be more modern and animated (31 December 2026). The agent advised against animation and offered four small changes in pictures, in blue and in green. The owner chose: "Build look B in green".

## What Changes

- One green for links, the main button, the progress bar, focus outlines and the logo, in place of the blue links and the black button. Dark mode gets a lighter green.
- A logo in the header beside the site name, a page with a tick, and the same logo as the browser tab's icon in place of the blank one.
- A larger white search box on the home page, with an example inside.
- Group names on the home page and the site name lose their underline. A group's box changes colour under the mouse.
- The page background takes a trace of green, and the home page's heading and sentence are larger, as in the picture.
- No animation, no web font, no new dependency.

It departs from `SPEC.md` "What to build" (link colour, links always underlined, main button, corners, no icons) on the owner's word.

## Impact

- Specs: `look-and-feel`. Its "A blank site icon" requirement goes.
- Code: `src/styles/site.css`, `SiteHeader`, `ToolDirectory`, `src/pages/index.astro`, `public/favicon.ico`, `scripts/site-icon.mjs`, their tests, `CLAUDE.md`, `design/`. No engine, worker or request changes.
- Built on `group-first-home`, which merges and is archived first.
