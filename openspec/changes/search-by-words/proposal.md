# Find a tool by its words

## Why

On 22 Dec 2026 the owner typed "remove password" on the home page of pdfkaro.org and got no tools, though "Remove a password" is listed. The box looks for the phrase as one piece, so the "a" between the words hides the tool. The owner asked for the fix with regression tests. It implements `SPEC.md` "What to build" ("a plain text box that filters the list") and is phase 1 site work.

## What Changes

- When no tool holds the phrase as typed, the box looks for its words one by one: a tool is listed when every typed word begins a word of its name or description, in any order.
- A phrase that finds something today finds exactly the same tools.

## Capabilities

### Modified Capabilities

- `look-and-feel`: the Home page requirement says how the box matches.

## Impact

- `src/tools/filter.ts` and its tests. No page text, layout, request, tool, engine or dependency changes. Every file is still processed in the browser, and what is typed in the box stays in the page.
- Three end-to-end helpers read the built files from the folder under test instead of always `dist/`. Tests only.
