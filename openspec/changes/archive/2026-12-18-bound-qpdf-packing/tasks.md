## 1. Registry

- [x] 1.1 No registry change. Confirm the registry tests pass unchanged.

## 2. Engine

- [x] 2.1 Add `src/engines/pack.ts` (design decision 2): `packAllowance`, the branded `PackGrant` and `PackAllowance.grant(bytes)`. Add unit tests at the edges: 0 bytes, an exact fit, one byte past, after a refusal, and a non-integer or negative charge counted as over.
- [x] 2.2 In `src/engines/qpdf.ts`, export `quickPack` and `grantedPack`, and make the wrapper's `call` put exactly one of them first: `grantedPack` when `options.pack` holds a grant, `quickPack` otherwise (design decision 1). Check `callWithPassword`, `callWithArgumentFile`, and the tests' own qpdf stand-ins that rebuild `call`.
- [x] 2.3 Make the allowance a required parameter of `writePageUpdate` (not `pageUpdateWriter`, which writes no file), `writePages`, `keepPages`, `writeTurned`, Split PDF's part write, and Repair PDF's sweep and final writes. Each asks a grant for its charge as decision 3's table gives it: the input plus the update when it generates object streams, the update alone otherwise, and for Flatten PDF's and Fill a form's first writes four times the measured field-text work plus 64 B a flattened or redrawn entry (Build decision 9). Each engine's `run` makes one allowance from its input size and passes it down.
- [x] 2.4 Remove `--compression-level=9` from `losslessOptions`. Before each final write, Compress PDF and Compress to a target size count what it packs on their existing listing qpdf (design decision 3: twice the listing, Flate replacements at their unpacked size) and ask a grant. With no listing, they ask none. Add no qpdf instance.
- [x] 2.5 Leave `plainCopy`, `rewrite` and Merge PDF's write without a grant, so they pack at level 1. Note why in a comment at each.

## 3. Engine unit tests

- [x] 3.1 Failing first: the timed tests of design decision 7, with zeros of the same size as each reference. Record each job's and reference's time on `main` and after, and at the ×3.5 phone estimate.
- [x] 3.2 The guard (including `as PackGrant`), the argument-capture test recorded below the wrapper, and the same-instance test (design decision 6). Move the scanner into `tests/unit/engine-code.ts`, keeping the `--check` guard's words. Give each refused form a positive control.
- [x] 3.3 Update the `losslessOptions` pin (`compress-pdf.test.ts:567`) and point `qpdf-json.test.ts:226,277` at the import. Test that a compress write holds a grant on `compress-text.pdf` and none on the 240 MiB shape.
- [x] 3.4 Run every engine's unit tests. Update an exact size or chosen step moved only by the level, with the old and new figures in the commit message. Record any other failure here, and either update this change first ("How work flows" step 3) or leave it for its own change, without moving its expectation.
- [x] 3.5 Run the fixture comparison and the large-file runs of design decision 8. Record every changed output, split into published and held. Apply the stop rule.

## 4. Worker wiring

- [x] 4.1 No worker message changes. Run `npm run build`, `npm run check:worker` (with the new `pack.ts` rule) and `npm run weigh`. Record the changed chunks and the most fetched after a pick.

## 5. Page and page text

- [x] 5.1 No page or page text change. Confirm with grep that no page text names a compression level.

## 6. End-to-end tests

- [x] 6.1 Point `tests/e2e/target-files.ts:26` at `losslessOptions`, and move its cache to `pdfkaro-target-files-v2` (then `-v3`, with the packed file written under a grant: Build decision 6). Run the Compress to a target size e2e specs (`npm run build:all`, the `all-*` projects).
- [x] 6.2 Give Compress PDF's Cancel test its new file (design decision 10), built once per worker, with an updated comment. Run it 5 times in Chromium and record the times.
- [x] 6.3 Run the full e2e suite once (`-- --trace off`) and record the result.

## 7. No-upload test

- [x] 7.1 Run, unchanged, the no-upload tests and `uniform-requests.spec.ts` for every tool listed under Impact, published and held: Merge PDF, Split PDF, Extract pages, Delete pages, Reorder pages, Rotate PDF, Compress PDF, Add page numbers, Watermark, Sign PDF, Protect with a password, Remove a password, Crop PDF, Resize pages, Compress to a target size, Grayscale PDF, Repair PDF, Flatten PDF, Fill a form, Edit PDF. Record that they pass.

## 8. Screenshots

- [x] 8.1 No page changes, so no screenshots. Say so in the pull request.

## 9. Licences and checks

- [x] 9.1 No dependency is added; `LICENSES.md` is unchanged.
- [x] 9.2 Run `npm run lint`, `npm run check`, `npm test`, `npm run check:csp`, `npm run check:seo`, `npm run check:base` and `npm run spec`, and record that they pass.

## 10. Review panel

- [ ] 10.1 Run the review panel, stage 2, and resolve every finding.
- [ ] 10.2 At archive, add a CLAUDE.md entry: the allowance's numbers are the agent's call; `bound-fflate-packing`, `bound-png-embedding` and `bound-object-streams` still block launch; correct entry 68's "Still blocks launch" to match.
