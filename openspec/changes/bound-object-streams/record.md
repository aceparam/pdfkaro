# Openings of the visitor's bytes (task 3.5)

Every PDF engine's reading and job on every file in `tests/fixtures/` (34 files), captured below the qpdf wrapper on 19 Dec 2026: the qpdf instances each started, and the calls made on an instance holding the visitor's own bytes (calls on plain copies and outputs are not openings of the visitor's bytes; decision 6). Options are named without their values; no password is recorded. qpdf instance counts equal `main`'s on every engine and fixture apart from `compress-json-bomb.pdf`, which the count now turns away (Build decision 9); on that file and on the crafted shapes over their count, no call is made at all (`opening-engines.test.ts`).

The count itself makes no qpdf call. The one key call (`--json --json-key --show-encryption-key`) is made only on `compress-password.pdf`, the one fixture whose object streams are encrypted, once per reading and once per job that opens the file (Compress to a target size makes none: that file is already under every target), on an instance the reading or job already starts, before any other call on its bytes.

| Engine | Reading: instances | Reading: openings | Job: instances | Job: openings | Calls on the visitor's bytes in jobs (fixtures) |
| --- | --- | --- | --- | --- | --- |
| add-page-numbers | 1 | 0 to 3 | 1 to 4 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| compress-pdf | 1 | 0 to 3 | 1 to 3 | 0 to 5 | `(write)` ×78; `--decode-level --stream-data` ×30; `--json --json-key --show-encryption-key` ×1 |
| compress-to-target | 1 | 0 to 3 | 0 to 4 | 0 to 5 | `(write)` ×12; `--decode-level --stream-data` ×4 |
| crop-pdf | 1 | 0 to 3 | 1 to 4 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| delete-pdf-pages | 1 | 0 to 3 | 1 to 7 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| edit-pdf | 1 | 0 to 3 | 1 to 4 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| extract-images | 1 | 0 to 3 | 1 to 7 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| extract-pdf-pages | 1 | 0 to 3 | 1 to 7 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| fill-pdf-form | 1 to 5 | 0 to 4 | 1 to 7 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| flatten-pdf | 1 to 5 | 0 to 4 | 1 to 7 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| grayscale-pdf | 1 | 0 to 3 | 1 to 5 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| merge-pdf | 1 | 0 to 3 | 1 | 0 to 2 | `--progress --decrypt --remove-unreferenced-resources --pages --` ×33; `--json --json-key --show-encryption-key` ×1 |
| pdf-to-images | 1 | 0 to 3 | 1 | 0 to 3 | `--show-npages` ×33; `(write)` ×30; `--json --json-key --show-encryption-key` ×1 |
| pdf-to-text | 1 | 0 to 3 | 1 | 0 to 3 | `--show-npages` ×33; `(write)` ×30; `--json --json-key --show-encryption-key` ×1 |
| protect-pdf | 1 | 0 to 3 | 1 to 2 | 0 to 2 | `--progress --object-streams --encrypt --user-password --owner-password --bits --` ×33; `--json --json-key --show-encryption-key` ×1 |
| rearrange-pdf-pages | 1 | 0 to 3 | 1 to 3 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| repair-pdf | 1 to 2 | 0 to 4 | 1 to 7 | 0 to 4 | `(write)` ×33; `--decode-level --stream-data` ×30; `--progress --decrypt --object-streams --` ×30; `--json --json-key --show-encryption-key` ×1 |
| resize-pdf | 1 | 0 to 3 | 1 to 4 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| rotate-pdf | 1 | 0 to 3 | 1 to 3 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| sign-pdf | 1 | 0 to 3 | 1 to 4 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| split-pdf | 1 | 0 to 3 | 1 to 1004 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |
| unlock-pdf | 1 | 0 to 3 | 1 to 3 | 0 to 3 | `--json --json-key` ×33; `--progress --decrypt --` ×3; `--json --json-key --show-encryption-key` ×1 |
| watermark-pdf | 1 | 0 to 3 | 1 to 4 | 0 to 2 | `--decrypt --object-streams` ×33; `--json --json-key --show-encryption-key` ×1 |

A reading may spend 4 budgets and a job 8 (decision 6). No reading opens the visitor's bytes more than 4 times and no job more than 5 (Compress PDF on `compress-password.pdf`: the listing, the raw reads and the final write), so on every fixture the allowance is never the limit; it is reached only by shapes built near their budget (`opening-engines.test.ts`, "Compress PDF past its openings"). Split PDF's 1,004 instances are its job on `pages-500.pdf`, one file a page, each written from the plain copy.
