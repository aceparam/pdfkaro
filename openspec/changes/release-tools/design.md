# Design

## Decisions

1. **What the owner's words cover.** They answer a list that named releasing every tool but two, the Privacy page and the merge, so the agent finishes the page and releases the tools. The page does not say the owner checked it. The report gives the owner its full text and asks them to read it before uploading to pdfkaro.org. A push to the working branch or `main` that passes the checks shows the same pages on the public preview, with `noindex`, before that.
2. **Released before the hand checks: a departure from `SPEC.md`.** "Definition of done" and the Phase 1 gate ask for checks in PDF readers, browsers, phones and screen readers, and the owner's review of page text. They are still open (issue #7). All 41 tools are published without them on the owner's answer. No tool is called done and no gate is passed; the report names what is unchecked.
3. **Two tools stay held, and two let memory go sooner.** Pages per sheet and Booklet stay held because the owner was told so; they hold the plain copy for the whole job. Stage 2 found Insert blank pages and Interleave two scans worse (peak Node maxRSS on a 110 MB file 1.51 GB each, two 110 MB files 2.23 GB). Their joining step is now a function of its own, so its copies and its qpdf are let go before the last write: 1.29 GB and 1.07 to 1.29 GB, level with Extract pages (1.29 GB), which is already live, and 1.51 GB on two such files. Same output sizes.
4. **The Privacy page claims only what is checked.** That requests do not depend on the file is tested in Chrome, so the page says so and says Firefox and Safari are not yet checked, as it already does of the security rule in Safari. It names no person and no contact, as the owner asked for About.
5. **Cloudflare.** Its words hold whether or not Network Error Logging is on: the page says Cloudflare "may ask". `DEPLOY.md` still asks the owner to switch it off. Nothing on the page depends on a setting being changed first, but Web Analytics must stay off.
6. **Tests.** Only expected lists change. Where a test used a really held tool as its example, it now marks a tool held itself, so the rules stay checked whichever tools are held.

## Risks

- Safari, iPhones, Android phones, Adobe Reader and screen readers are not tested by hand (issue #7). To go back, use the earlier deployment in Cloudflare.
