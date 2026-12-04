# Tasks

## 1. Owner decision and records

- [ ] 1.1 Add "Tool workspace look (4 Dec 2026)" to `CLAUDE.md`, "Owner decisions since the last SPEC.md export", and note in "Decisions the agent made for the owner" that the control edge, dark colours and column position are replaced.
- [ ] 1.2 Add a line to `design/README.md` that the owner's 4 Dec 2026 choice wins over the screens' layout and colours.

## 2. Styles

- [ ] 2.1 Rewrite the tokens in `src/styles/site.css` (design decision 1), add `.box`, the new `.page` frame and the header bar layout.
- [ ] 2.2 Add `tests/unit/palette.test.ts` checking the contrast ratios of design decision 1 in light and dark.
- [ ] 2.3 `Base.astro`: `layout` prop (`text` default, `tool`, `directory`); header bar outside `.page`.
- [ ] 2.4 `SiteHeader` and `SiteFooter` styles for the bar and the wider frame.
- [ ] 2.5 `ToolDirectory`: `.groups` grid, each group a `.box`; home passes `layout="directory"`.
- [ ] 2.6 `ToolShell`: `.workspace` with the tool box and the below box (decision 6); `[slug].astro` tool pages pass `layout="tool"`.
- [ ] 2.7 `ToolList`: stacked items with lines between (decision 7).
- [ ] 2.8 Check every component CSS Module for hard-coded colours or fills that look wrong on white, and fix them through tokens only.

## 3. Checks

- [ ] 3.1 `npm run lint`, `npm run check`, `npm test`, `npm run build`, `npm run weigh` (record before and after), `npm run check:worker`, `npm run check:base`, `npm run check:csp`, `npm run check:seo`, `npm run e2e -- --trace off`, `npm run spec`.
- [ ] 3.2 Screenshots at 360px and 1280px (and 1024px for a page grid tool and Sign PDF) of home, Merge PDF empty and with files, Rotate PDF with a file, Sign PDF, a hub page, Privacy and the 404 page, in light and dark.
- [ ] 3.3 Check every changed page against "Banned patterns" in `SPEC.md`.

## 4. Review

- [ ] 4.1 Run the review panel stage 2 and resolve its findings.
