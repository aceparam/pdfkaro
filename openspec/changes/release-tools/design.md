# Design

## Decisions

1. **What the owner's words cover.** They answer a list that named releasing every tool but two, the Privacy page and the merge, so the agent finishes the page and releases the tools. The page does not say the owner checked it. The report gives the owner its full text and asks them to read it before the upload, which is the step that publishes it.
2. **Two tools stay held.** Pages per sheet and Booklet can close a phone's tab on a large file. They return when the memory is fixed. The known limits of the other tools are said on their pages, and none stays held for them.
3. **The Privacy page claims only what is checked.** That requests do not depend on the file is tested in Chrome, so the page says so and says Firefox and Safari are not yet checked, as it already does of the security rule in Safari. It names no person and no contact, as the owner asked for About.
4. **Cloudflare.** Its words hold whether or not Network Error Logging is on: the page says Cloudflare "may ask". `DEPLOY.md` still asks the owner to switch it off. Nothing on the page depends on a setting being changed first, but Web Analytics must stay off.
5. **Tests.** Only expected lists change. Where a test used a really held tool as its example, it now marks a tool held itself, so the rules stay checked whichever tools are held.

## Risks

- Safari, iPhones, Android phones, Adobe Reader and screen readers are not tested by hand (issue #7). To go back, use the earlier deployment in Cloudflare.
