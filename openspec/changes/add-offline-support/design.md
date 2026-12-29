# Design

## Decisions

1. **Off by default.** The site stores nothing on the device today, tests check that on every tool, and the Privacy draft says so. Offline support changes that, so it waits for the owner's words. Turning it on is one build setting.
2. **Kept as used, not all at once.** Keeping every tool at the first visit would fetch several megabytes for someone who wanted one. The opened page, the files it needs and the files its tool fetched are kept.
3. **Pages from the site first, hashed files from the copy.** A visitor online always gets the latest page. A file under `_astro/` has a hash of its contents in its name, so a copy is never out of date.
4. **Only listed files.** The worker answers only a plain `GET`, with no query, for a file its build lists. Everything else goes to the browser untouched. A visitor's file is never requested, so the worker never sees one.
5. **Each page's needs are worked out in the build.** The first visit loads a page's scripts before the worker is there. Asking the browser what was loaded missed scripts still arriving, so the build follows each page's imports and the worker keeps the whole set.
6. **One store for each build.** A new build deletes the old store when it takes over, and the open page is kept again.
7. **A way back.** A missing `sw.js` would leave the old worker running, so `remove` ships one that deletes the copies and itself.

## Known limits

- After the site changes, each tool must be opened once online before it works offline again.
- A tool opened but never used has its page kept, not its engine.
- The browser may delete the copies when the device is short of room, and Safari deletes them after about seven days without a visit.
- With copies kept, the site's own files are asked for less often; which files are asked for still never depends on what a file holds.
- Tested in Chromium only. Firefox, Safari and phones are hand checks.
