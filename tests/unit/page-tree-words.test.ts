// The page's words for a PDF too large inside to check its page tree, and for a page tree that fails (fix-page-tree-
// counts, task 6.1): the shared heading, advice and row words replace a tool's own unsupported words, a form tool gives
// its own advice from the registry, never the advice to print to a new PDF, and there is no link to Repair PDF; a page
// tree that fails, or a page drawn differently, is the damaged notice with the Repair link.

import { describe, expect, it } from 'vitest';
import { tools, type ToolWidgetWords } from '../../src/tools/registry';
import { repairSentence, treeAdvice, treeHeading, treeRow, unreadableNotice, unsupportedRow } from '../../src/widget/failures';
import { initialState, reducer } from '../../src/widget/state';

const words = (id: string) => tools.find((tool) => tool.id === id)!.widget!;

describe('the too-many-parts notice', () => {
  it('has the draft words, giving no limit and no size', () => {
    expect(treeHeading).toBe('has too many parts inside for this tool to check.');
    expect(treeAdvice).toBe('Open it in a PDF reader, print it to a new PDF, and choose the new file.');
    expect(treeRow).toBe('Too many parts to check');
    for (const text of [treeHeading, treeAdvice, treeRow]) expect(text).not.toMatch(/\d|MB|KB|limit/);
  });

  it.each(['compress-pdf', 'delete-pdf-pages', 'merge-pdf', 'split-pdf', 'repair-pdf', 'pdf-to-images'])('replaces %s\'s own words, with no Repair link', (id) => {
    const notice = unreadableNotice('big.pdf', 'unsupported', words(id), true, undefined, true);
    expect(notice).toEqual({
      heading: 'big.pdf has too many parts inside for this tool to check.',
      advice: 'Open it in a PDF reader, print it to a new PDF, and choose the new file.',
      announcement: 'big.pdf has too many parts inside for this tool to check. Open it in a PDF reader, print it to a new PDF, and choose the new file.',
    });
  });

  it("never gives Remove a password's certificate advice, nor Flatten PDF's cannot-be-flattened heading", () => {
    const unlock = unreadableNotice('big.pdf', 'unsupported', words('unlock-pdf'), false, undefined, true);
    expect(unlock.advice).toBe(treeAdvice);
    expect(unlock.announcement).not.toContain('certificate');
    const flatten = unreadableNotice('big.pdf', 'unsupported', words('flatten-pdf'), false, undefined, true);
    expect(flatten.heading).toBe(`big.pdf ${treeHeading}`);
    expect(flatten.announcement).not.toContain('flattened');
    // Without the reason, each still says its own words.
    expect(unreadableNotice('cert.pdf', 'unsupported', words('unlock-pdf')).announcement).toContain('certificate');
    expect(unreadableNotice('form.pdf', 'unsupported', words('flatten-pdf')).heading).toBe('form.pdf cannot be flattened by this tool.');
  });

  it("gives Fill a form's own advice, never the advice to print to a new PDF", () => {
    const fill = unreadableNotice('big.pdf', 'unsupported', words('fill-pdf-form'), false, undefined, true);
    expect(fill).toEqual({
      heading: `big.pdf ${treeHeading}`,
      advice: 'Open it in a PDF reader to fill it in.',
      announcement: `big.pdf ${treeHeading} Open it in a PDF reader to fill it in.`,
    });
    expect(fill.announcement).not.toContain('print');
  });

  it("takes a stand-in form tool's own advice from its words, never comparing a tool id", () => {
    const fill = words('fill-pdf-form');
    const standIn: Pick<ToolWidgetWords, 'damagedAdvice' | 'unsupportedAdvice' | 'unsupportedHeading' | 'formFields'> = { ...fill, formFields: { ...fill.formFields!, treeAdvice: 'Ask for a copy with fewer pages.' } };
    expect(unreadableNotice('big.pdf', 'unsupported', standIn, false, undefined, true).advice).toBe('Ask for a copy with fewer pages.');
  });

  it('gives the shared row words in place of a tool\'s own', () => {
    expect(unsupportedRow({ tooManyParts: true }, { unsupportedHeading: words('flatten-pdf').unsupportedHeading })).toBe('Too many parts to check');
    expect(unsupportedRow({ tooManyParts: true }, { unsupportedHeading: words('fill-pdf-form').unsupportedHeading })).toBe('Too many parts to check');
    expect(unsupportedRow({ tooManyParts: true, browser: true }, { browserCannot: 'This browser cannot read it' })).toBe('Too many parts to check');
    // Without it, as before.
    expect(unsupportedRow({}, { unsupportedHeading: words('flatten-pdf').unsupportedHeading })).toBe('Cannot be flattened by this tool');
    expect(unsupportedRow({}, {})).toBe('Saved in a way this tool cannot read');
  });
});

describe('the reading outcome in the page state', () => {
  const listed = () => reducer(initialState, { type: 'added', files: [{ id: 'f1', name: 'big.pdf', size: 10 }] } as never);

  it('marks a file turned away as too many parts, and clears it on any other reading', () => {
    const turned = reducer(listed(), { type: 'inspected', id: 'f1', outcome: { kind: 'unsupported', reason: 'too-many-parts' } });
    expect(turned.files[0]).toMatchObject({ status: 'unsupported', tooManyParts: true });
    expect(turned.files[0]!.turnedAway).toBeUndefined();
    const again = reducer(turned, { type: 'inspected', id: 'f1', outcome: { kind: 'damaged' } });
    expect(again.files[0]).toMatchObject({ status: 'damaged' });
    expect(again.files[0]!.tooManyParts).toBeUndefined();
  });

  it('a page tree that fails, or a page drawn differently, is the damaged notice with its Repair link', () => {
    const damaged = reducer(listed(), { type: 'inspected', id: 'f1', outcome: { kind: 'damaged' } });
    expect(damaged.files[0]!.status).toBe('damaged');
    const notice = unreadableNotice('page-tree-lies.pdf', 'damaged', words('delete-pdf-pages'), true);
    expect(notice).toEqual({ heading: 'page-tree-lies.pdf is damaged and cannot be read.', repair: repairSentence, announcement: `page-tree-lies.pdf is damaged and cannot be read. ${repairSentence}` });
  });
});
