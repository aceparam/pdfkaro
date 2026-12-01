## MODIFIED Requirements

### Requirement: Output names

Output names SHALL be built from the input name, so that `report.pdf` becomes `report-merged.pdf`. Several outputs SHALL download as one zip named from the input, holding numbered files. A tool whose outputs are not PDFs SHALL give each its own extension, also inside a zip, and the download SHALL carry that file type. A tool whose outputs are pictures of either kind, JPG or PNG, SHALL name each `.jpg` or `.png` by what it holds, alone or inside the zip, and the download of a single one SHALL carry that kind's type. A name SHALL hold no path and no character that common systems refuse in file names. (SPEC.md: Details that apply everywhere)

#### Scenario: One output

- **WHEN** `report.pdf` is rotated
- **THEN** the result is named from `report` with a suffix for the job

#### Scenario: Several outputs

- **WHEN** a split produces five files
- **THEN** Download gives one zip holding the five files

#### Scenario: The files inside a zip

- **WHEN** a split of `report.pdf` produces three files
- **THEN** the zip is `report-split.zip` and holds `report-part-1.pdf`, `report-part-2.pdf` and `report-part-3.pdf`, in order

#### Scenario: Outputs that are pictures

- **WHEN** a 12-page `report.pdf` is turned into JPG pictures
- **THEN** the zip is `report.zip` and holds `report-page-01.jpg` to `report-page-12.jpg`, in order, numbered to the width of the total (500 pages give `report-page-001.jpg`); a one-page file gives `report.jpg`, downloaded as a JPG, not a PDF

#### Scenario: Outputs that are pictures of two kinds

- **WHEN** the pictures inside `report.pdf` are extracted, a JPG, a PNG and a JPG in that order
- **THEN** the zip is `report.zip` and holds `report-picture-1.jpg`, `report-picture-2.png` and `report-picture-3.jpg`, numbered in order, padded to the width of the total (twelve give `report-picture-01` to `report-picture-12`); a file with one PNG picture gives `report.png`, downloaded as a PNG
- **AND** an output of such a tool that is neither a JPG nor a PNG fails the job instead of being named

#### Scenario: An output that is text

- **WHEN** `report.pdf` is turned into text
- **THEN** the result is `report.txt`, downloaded as plain text in UTF-8 (`text/plain;charset=utf-8`), not a PDF

#### Scenario: A name with characters some systems refuse

- **WHEN** the input is named `a:b*c?.pdf` or `../x.pdf`
- **THEN** the result and every file inside a zip are named without `:`, `*`, `?`, `"`, `<`, `>`, `|`, slashes or a leading dot
