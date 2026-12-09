# Design

## Decisions

1. **A valid see-through icon, not an empty file.** Both pass Lighthouse's `errors-in-console` in Chromium. A 16 by 16, 32-bit ICO with every alpha value 0 and every mask bit set is valid in every browser, so none has a failed decode to report; it is 1,150 bytes and packs to a few dozen. It is linked with `<link rel="icon">` from `Base.astro`, the one layout every page uses, through `withBase` so a preview under a sub-path finds it.
2. **The device clause is checked, not generated.** `registry.ts` holds data only and each page's sentence is written by hand, so the seven sentences are corrected in place and a registry test derives the expected clause from `widget.multiple`: one file, "Your file stays on your device."; several, "Files stay on your device.". A new tool with the wrong clause fails the test.
3. **One length test for every page.** `page-text-length.test.ts` counts as `edit-pdf-text.test.ts` does (the body after the front matter, split on white space, pieces holding a letter or digit) and also requires one text file per published page.
4. **Long-task checks copy the PDF to PNG pattern** (a `longtask` observer installed after the island hydrates, the 500-page fixture, every task over 100 ms reported), in the `performance` project.

## Rules for the code

No engine, worker or registry structure changes. Nothing new loads after a pick, and WebAssembly is fetched as before.

## Page budget

About +21 to +28 B gzip per page from the link tag; `/sign-pdf` stays the heaviest at 81.1 KB.

## Threats

- **The icon** is a static file of the site's own, same origin, allowed by `img-src 'self'`; `check:csp` passes. It carries nothing of a visitor's file.
- **Hostile files, oversized files and file names:** not touched.
