# Design

## Decisions

1. **The words are the owner's and are not edited.** What makes each true:

   | Words | Why they are true | Checked by |
   | --- | --- | --- |
   | "Your files are not uploaded", "nothing you open is uploaded" | No published tool sends a file | Each tool's no-upload test |
   | "every tool works in your browser" | Every published tool has `runsIn: 'browser'` | The server guards in `site.test.ts` and `privacy-page.test.ts` |
   | "There's no account" | The site has no sign-in, and nothing to sign in to | Reading the code; the no-storage checks |
   | "there are no tracking scripts" | Every script comes from the site itself, and none of them reports on visitors | The Content Security Policy, `home.spec.ts`, and `check:live` for anything added by the host |

2. **A server tool stops the build** while either line stands, and the message says to ask the owner for new words.
3. **`check:live` keeps the last claim honest on the real site:** Cloudflare can add its own analytics script by a setting, and the check fails if a page differs from the build.

4. **No stage 1 review:** the owner supplied the words.

## Risks

- The lines say nothing of the IP addresses the host sees. The Privacy page does, under "Who serves the site".
