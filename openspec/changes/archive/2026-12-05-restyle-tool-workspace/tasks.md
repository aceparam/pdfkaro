# Tasks

## 1. Owner decision and records

- [x] 1.1 Add "Tool workspace look (4 Dec 2026)" to `CLAUDE.md`, "Owner decisions since the last SPEC.md export", and note in "Decisions the agent made for the owner" that the control edge, dark colours and column position are replaced.
- [x] 1.2 Add a line to `design/README.md` that the owner's 4 Dec 2026 choice, saved in `design/chosen-2026-12-04/`, wins over the screens' layout and colours.
- [x] 1.3 In `CLAUDE.md`: list the agent-added values (proposal, "What the owner saw") under "Decisions the agent made for the owner"; mark the 10 Nov control edge, dark colours and column position as replaced; say "No white fill for inputs" still holds, with inputs now on white boxes; add to "Questions waiting for the owner" a request to update the working doc's "Look and feel" Layout and colour rows; note the social image still uses the old background.
- [ ] 1.4 `.claude/agents/ux-designer.md` still names the 44rem column and the old colours. Agent files are not changed without the owner: the stage 2 brief tells the ux-designer about the 4 Dec 2026 override, and the pull request asks the owner whether to update the file.
- [x] 1.5 At archive, update the Purpose line of `openspec/specs/look-and-feel/spec.md` ("one plain column") to match.

## 2. Styles

- [x] 2.1 Rewrite the tokens in `src/styles/site.css` (design decision 1), add `--paper`, `.box`, the `.frame` frame (renamed from `.page`), the `[hidden] { display: none !important; }` rule and the header bar layout.
- [x] 2.2 Add `tests/unit/palette.test.ts` checking the contrast ratios of design decision 1 in light and dark.
- [x] 2.3 `Base.astro`: `layout` prop (`text` default, `wide`); header bar outside `.frame`.
- [x] 2.4 `SiteHeader` and `SiteFooter` styles for the bar and the wider frame.
- [x] 2.5 `ToolDirectory`: `.groups` grid, each group a `.box`; home passes `layout="wide"`.
- [x] 2.6 `ToolShell`: `.workspace` with the tool box and the below box (decision 6); `[slug].astro` tool pages pass `layout="wide"`.
- [x] 2.7 `ToolList`: stacked items with lines between (decision 7).
- [x] 2.8 Check every component CSS Module for hard-coded colours or fills that look wrong on white, and fix them through tokens only; `PageGrid`'s thumbnail paper uses `--paper`.
- [x] 2.9 Found when building (design decision 6): at 1024px "Turn left"/"Turn right" wrapped under six 80px cells, so `PageGrid`'s smallest cell goes from 5rem to 5.5rem (five cells at 1024px, three at 360px, six at 1280px).
- [x] 2.10 Found in CI (design decision 3): on a phone a box runs to the screen's edges with the content at the 16px gutter, so tools keep their 328px width at 360px.

## 3. Checks

- [x] 3.1 `npm run lint`, `npm run check`, `npm test`, `npm run build`, `npm run weigh` (record before and after), `npm run check:worker`, `npm run check:base`, `npm run check:csp`, `npm run check:seo`, `npm run e2e -- --trace off`, `npm run spec`.
- [x] 3.2 Screenshots at 360px and 1280px (and 1024px for a page grid tool and Sign PDF) of home (and home filtered so a group hides), Merge PDF empty and with files, Rotate PDF, Reorder pages and Extract pages with a file (buttons under thumbnails, no sideways overflow), Sign PDF (drawing pad usable at 360px), Remove a password (the longest heading; picker visible without scrolling at 360px), a hub page, Privacy and the 404 page, in light and dark.
- [x] 3.3 Check every changed page against "Banned patterns" in `SPEC.md`, and have the ux-designer judge the home page's first row of three group boxes against the screenshot test; if it reads as a startup page, ask the owner rather than change the grid.

## 4. Review

- [x] 4.1 Run the review panel stage 2 and resolve its findings.
