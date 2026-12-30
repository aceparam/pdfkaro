import { describe, expect, it } from 'vitest';
import { readReport, ReportWriter, reportValue, shownLetters, shownRows } from '../../src/widget/report';

describe('a report the page shows and the visitor downloads', () => {
  it('reads back what an engine wrote', () => {
    const bytes = new ReportWriter().entry('Pages', '3').entry('Sizes', 'A4: 2 pages', 'Letter: 1 page').heading('Page 2').entry('Removed', 'was: here').entry('Removed', 'and here.').entry('Added', '').gap().sentence('That is all.').finish();
    expect(new TextDecoder().decode(bytes)).toBe('Pages: 3\nSizes: A4: 2 pages\n  Letter: 1 page\n\nPage 2\nRemoved: was: here\nRemoved: and here.\nAdded: \n\nThat is all.\n');
    expect(readReport(bytes)).toEqual({
      more: false,
      rows: [
        { kind: 'entry', label: 'Pages', values: ['3'] },
        { kind: 'entry', label: 'Sizes', values: ['A4: 2 pages', 'Letter: 1 page'] },
        { kind: 'heading', text: 'Page 2' },
        { kind: 'entry', label: 'Removed', values: ['was: here', 'and here.'] },
        { kind: 'entry', label: 'Added', values: [''] },
        { kind: 'sentence', text: 'That is all.' },
      ],
    });
  });

  it('shows only the first part of a long report, and says there is more', () => {
    const long = new ReportWriter();
    for (let at = 0; at < 400_000; at++) long.entry('Added', `line ${at}`);
    const { rows, more } = readReport(long.finish());
    expect(more).toBe(true);
    expect(rows).toHaveLength(1);
    expect((rows[0] as { values: string[] }).values).toHaveLength(shownRows);
    const wide = readReport(new ReportWriter().entry('Added', 'x'.repeat(5_000)).finish());
    expect(wide.more).toBe(true);
    expect((wide.rows[0] as { values: string[] }).values[0]).toHaveLength(shownLetters + 1);
    expect(readReport(new ReportWriter().entry('Added', 'é'.repeat(600_000)).finish())).toEqual({ rows: [], more: true });
  });

  it('keeps words from a file on one line, with controls marked', () => {
    expect(reportValue(' two\n lines\u0000 \u202Eback ')).toBe('two lines\uFFFD \uFFFDback');
    expect(reportValue('abcdef', 3)).toBe('abc\u2026');
  });
});
