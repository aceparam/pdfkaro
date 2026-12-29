# Add offline support, switched off

## Why

`SPEC.md` "Privacy, limits and security" asks that, from phase 2, a service worker keeps tool pages and engines so browser tools work with no connection. The owner asked on 29 Dec 2026 for every remaining feature.

## What changes

- A build made with `PDFKARO_OFFLINE=on` carries a service worker (`sw.js`) and one small script on every page that starts it.
- A tool that was opened and used once opens and works again with no connection.
- `PDFKARO_OFFLINE=remove` makes a build that takes the worker and its copies off visitors' devices.
- With the setting unset, every build is as before. No published build sets it.

## Impact

- New: `scripts/offline.mjs`, `scripts/offline/`, `tests/offline/`, `tests/unit/offline.test.ts`, `playwright.offline.config.ts`; one step in `astro.config.mjs`.
- No engine, page or word changes. Before it is switched on, the owner must approve words on the Privacy page: it keeps copies on the visitor's device, and those copies show which tools were opened.
