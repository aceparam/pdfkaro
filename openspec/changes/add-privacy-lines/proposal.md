# Two plain lines on privacy

## Why

The owner asked whether files stay on the device and whether the site meets the GDPR, and then gave two lines to add word for word, with no "GDPR compliant" claim (31 December 2026).

## What Changes

- Home page, under "Every PDF job, done in your browser.": "Your files are not uploaded. There's no account, and there are no tracking scripts."
- Privacy page, under the heading: "Your files stay on your device: every tool works in your browser, and nothing you open is uploaded." Everything else on the page stays.

## Impact

- Specs: `privacy`. The home page's list in `group-first-home` names the line.
- Code: `src/site.ts`, `src/pages/index.astro`, `src/styles/site.css`, `PrivacyDraft.astro`, tests. No request, storage or engine change.
