# Design

## Context

The pictures the owner chose from are in `design/chosen-2026-12-31/`: `look-b-home.png` and `look-b-merge-pdf.png`, under "B: green".

## Decisions

1. **One green, `#0b6b50`,** through the two tokens that exist, `--link` and `--button-bg`, so every page follows. Text on it and it on every background pass 4.5 to 1, checked by `palette.test.ts`.
2. **Dark mode, not in the pictures:** `#7fcfae` for links and the main button, with near-black text on the button. The agent's choice.
3. **The logo is three shapes in the header's own HTML,** coloured by the stylesheet, hidden from screen readers because the name stands beside it. No request, and the Content Security Policy is unchanged.
4. **The tab icon is drawn from the header's shapes and the stylesheet's green** by `scripts/site-icon.mjs`, by hand, at 16 and 32 pixels. The address stays `/favicon.ico`. A browser that kept the blank icon may show it for some days.
5. **The example is a placeholder, never the label.** "What do you need to do?" stays above the box. A test measures that the whole example fits at 360px.
6. **Underlines go only from the site name and the group names,** which are bold, alone and in a place of their own. Every other link keeps its underline, so no link in text is told by colour alone.
7. **The change under the mouse is instant,** with no movement or shadow, and only on devices with a mouse.
8. **The search box's corners are 8px,** as the picture shows. Every other corner stays at 4px.
9. **The social image keeps its plain look.** It holds black text on grey, and the pictures did not cover it.
10. **No stage 1 review.** The owner chose from pictures, so the plan and the work are reviewed together at stage 2.

## Risks

- Green can read as "done" beside a finished job. The owner was told and chose it. The words on the result page carry the meaning.
