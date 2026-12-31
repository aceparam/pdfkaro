# Tasks

- [x] 1. The two lines and their guards
- [ ] 2. Checks, browser tests, screenshots, review panel
- [x] 3. `CLAUDE.md`
- [x] 4. Two tests that failed on machine speed, found while checking this change: the packed test PDF over 2 MB puts one screenful on a page, so its preview is quick to draw; the encrypted copy in `opening-timed-ready.test.ts` is timed in fifteen rounds. No limit changed.
- [x] 4b. Two more from GitHub's checks: a certificate file with no check value of its own, called damaged for about one wrong password in 256 (the `certificate-sign` spec's "The wrong password" already asks for the right words); and the end-to-end timing checks, which ran in pairs, now run one at a time. No limit changed.
- [ ] 5. After merging, archive after `group-first-home` and `green-look`; `group-first-home`'s "Home page" requirement is over 500 characters, so split it first
