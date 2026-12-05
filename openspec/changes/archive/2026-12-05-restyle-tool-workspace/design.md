# Design

## Context

Styles today live in `src/styles/site.css` (one global stylesheet, `site` layer) and CSS Modules beside each component. `Base.astro` wraps every page in `.page` (44rem). This change rewrites the tokens and the frame, and gives pages a way to say which layout they use.

## Decisions

1. **Tokens.** In `site.css`:

   | Token | Light | Dark |
   | --- | --- | --- |
   | `--bg` | `#f4f5f7` | `#121316` |
   | `--surface` (new) | `#ffffff` | `#1c1e22` |
   | `--text` | `#16181d` | `#eceef1` |
   | `--muted` | `#5b6170` | `#a3a8b3` |
   | `--link` | `#0b4fa8` | `#8ab4f0` |
   | `--line` | `#dde0e5` | `#30333a` |
   | `--control` | `#6b7280` | `#8b919c` |
   | `--button-bg` / `--button-text` | `#16181d` / `#fff` | `#eceef1` / `#121316` |

   Every text pair, `--link` included (it is also the focus outline), is at least 4.5 to 1 on both `--bg` and `--surface`; `--control` at least 3 to 1 on both. A unit test (`tests/unit/palette.test.ts`) reads the tokens from `site.css` and checks these ratios, so the palette cannot drift below them.

2. **Frame.** `.page` is renamed `.frame` and becomes `max-width: 72rem; margin: 0 auto; padding: 0 1rem` (1.5rem from 48rem). The header becomes a full-width bar outside `.frame`, with an inner `.frame` row, so its white band runs edge to edge. Not sticky.

3. **Boxes.** One class, `.box`: `--surface` fill, `1px solid var(--line)`, `border-radius: 4px`, padding `1.25rem`. Below 30rem a box runs to the screen's edges (negative margins equal to the frame's 1rem gutter, no side edges or corners, padding 1.25rem 1rem), so its content keeps the 16px gutter and a tool has the same width as before the boxes (328px on a 360px screen). Found in CI: with 0.75rem padding inside the gutter, Protect's password hint wrapped one more line in DejaVu Sans and the label under it moved past the test's 200px. No shadow.

4. **Layouts.** `Base.astro` gains a `layout` prop: `'text'` (default; the slot inside one `.box` with `max-width: 44rem`, at the left edge of the frame, in line with the header's site name) or `'wide'` (the slot as is; `ToolShell` and `ToolDirectory` place their own boxes). Home and tool pages pass `wide`; hub, text and 404 pages keep `text`. The frame class is `.frame` (renamed from `.page`, used for the header row too). An `h2` or `h1` that comes first in a box drops its top margin.

5. **Home.** `ToolDirectory` wraps the group sections in a `.groups` grid: `grid-template-columns: repeat(auto-fill, minmax(min(100%, 18rem), 1fr)); gap: 1.25rem; align-items: start`. Each group section is a `.box`; its `h2` sits at the top of the box. A group hidden by the filter keeps `hidden`, so the grid closes up. The filter field stays above the grid, at most 28rem wide.

6. **Tool page.** `ToolShell` puts the heading and sentence first, then a `.workspace` element holding the tool `.box` and the below `.box`. From 64rem: `display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr); gap: 1.75rem; align-items: start`. Below: one column, `gap: 1.25rem`. The tool box at 72rem is about 41rem of content, close to today's 44rem, and about 32rem at 1024px. The widgets' own `max-width: 30rem` rules look at the screen, not the box, so at 1024px they use wide styles in about 32rem; this is checked with screenshots at 1024px (Risks), and no internal widget change is planned unless they show a fault. Found when building: at 1024px a page grid fitted six 80px cells in the tool box, and "Turn left" and "Turn right" wrapped onto two lines; the grid's smallest cell goes from 5rem to 5.5rem (five cells at 1024px, still three a row at 360px, six at 1280px), with no other widget change.

7. **Tool lists.** `ToolList` items: name then description on its own line (`display: block` for both at every width), a line between shown items only: `li:not([hidden]) ~ li { border-top: 1px solid var(--line) }`, so the filter never leaves a stray line when it hides a first item. The link keeps its 0.5625rem padding. Touch target of the link stays at least 44px tall.

8. **Inner boxes inside a white box.** Widget parts that draw their own edge (result box, notices, page cells) keep `--line` edges; parts that fill with `--bg` keep that fill, which now reads as a light grey well on white. No component colour is hard-coded; a grep for `#` colours in `src/components/**/*.css` must find none outside tokens, with one named exception: the page paper behind each thumbnail (`PageGrid.module.css`, `background: #fff`) stays white in both modes, so a page with a transparent background never shows dark grey. It moves to a fixed `--paper: #fff` token that dark mode does not change. Boxes never change on hover. `.box` and the grid children set no `display`, and `site.css` adds `[hidden] { display: none !important; }` so the filter's `hidden` always wins. No width is written as a `style` attribute (`check:csp`).

9. **What does not change.** Font stack, 17px and 1.55, heading sizes, underline on links, main button shape, focus outline, no motion. The home page keeps "nothing else". Page order in HTML is unchanged, so screen reader and keyboard order are unchanged.

## Page weight

CSS only; expected under +1.5 KB gzip on every page. Measured with `npm run weigh` before and after and recorded in the pull request. No WebAssembly timing change.

## Threats

None new: no parsing, no request, no script, no dependency. The Content Security Policy is unaffected (no inline style; `check:csp` runs as before).

## Risks

- A widget part may look cramped at 41rem or between 64rem and 72rem. Mitigation: screenshots at 1024px as well as 360px and 1280px of a page grid tool and Sign PDF.
- Tests that read layout (Rotate's slowed-CPU timing test, thumbnail visibility tests) may shift with a narrower tool column. Mitigation: run the full e2e suite; any change of behaviour is a defect in this change, not a reason to edit a test's threshold.
