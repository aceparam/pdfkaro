import { describe, expect, it } from 'vitest';
import { drawingRefusedSentence, placerLoadSentence, failureSentence, outputTooLargeSentence, pageTooLargeSentence, passwordRefusedSentence, pictureRefusedSentence, pictureTooLargeAdvice, repairLinkLabel, repairSentence, textRefusedSentence, tooDamagedSentence, pixelsAdvice, pixelsHeading, refusedSentence, rowWords, tooLargeNotice, browserNotice, unreadableNotice, workingLine } from '../../src/widget/failures';
import { gridItems, shownItems } from '../../src/widget/items';
import { fitsInOneZip, zipLimitSentence, zipMaxFiles } from '../../src/widget/zip-limits';
import { maxTextBytes } from '../../src/widget/text-limits';
import { initialState, reducer } from '../../src/widget/state';
import type { ToolOption } from '../../src/tools/registry';

describe('the failure sentence', () => {
  it('gives the shared sentences, or the tool own advice after running out of memory', () => {
    expect(failureSentence('engine', {})).toBe('Something went wrong. Try again.');
    expect(failureSentence('memory', {})).toBe('Your browser ran out of memory. Try fewer or smaller files.');
    expect(failureSentence('memory', { memoryAdvice: 'Mark cuts so the file is split into fewer parts, then try again.' })).toBe(
      'Your browser ran out of memory. Mark cuts so the file is split into fewer parts, then try again.',
    );
  });

  it('builds the zip-limit sentences from the limits, with the tool own advice', () => {
    const advice = { zipLimitAdvice: 'Mark cuts so the file is split into fewer parts.' };
    expect(failureSentence('too-many-files', advice)).toBe('This would make more than 65,535 files, more than one zip can hold. Mark cuts so the file is split into fewer parts.');
    expect(failureSentence('zip-too-large', advice)).toBe('This would make a zip over 4 GB, more than one zip can hold. Mark cuts so the file is split into fewer parts.');
    expect(zipLimitSentence('files', 'Try a smaller job.')).toContain(zipMaxFiles.toLocaleString('en-GB'));
    expect(failureSentence('too-many-files', {})).toMatch(/Try a smaller job\.$/);
  });
});

describe('the sentence for pictures past the most one job makes', () => {
  it('names the 1 GB limit and one thing to try, whatever the tool own advice', async () => {
    const { maxOutputBytes } = await import('../../src/widget/zip-limits');
    const sentence = 'The pictures would add up to more than 1 GB, the most this tool makes at once. Use Extract pages or Split PDF first, then convert the parts.';
    expect(failureSentence('too-many-pictures', {})).toBe(sentence);
    expect(failureSentence('too-many-pictures', { memoryAdvice: 'x', zipLimitAdvice: 'y' })).toBe(sentence);
    expect(maxOutputBytes).toBe(1024 ** 3);
  });
});

describe('the sentence for a new file far larger than expected', () => {
  it("says what happened and its own advice, whatever the tool's memory advice", () => {
    const sentence = 'The new file would be far larger than expected, so it was not made. The file may be damaged. Try another copy of it.';
    expect(failureSentence('output-limit', {})).toBe(sentence);
    expect(failureSentence('output-limit', { memoryAdvice: 'Try on a computer, or split the file first and number the parts.' })).toBe(sentence);
  });
});

describe('the sentence for an output past what a tool makes at once (PDF to text)', () => {
  const words = { outputTooLarge: { problem: 'This file has too much text to copy', advice: 'Use Split PDF first, then convert the parts.' } };

  it('names the size stop in whole MB with the tool’s words, and the work stop with no size', () => {
    expect(failureSentence('output-too-large', words, {}, {}, null, 256 * 1024 * 1024)).toBe(
      'This file has too much text to copy, more than the 256 MB this tool makes at once. Use Split PDF first, then convert the parts.',
    );
    expect(failureSentence('output-too-large', words)).toBe('This file has too much text to copy at once. Use Split PDF first, then convert the parts.');
    expect(outputTooLargeSentence(maxTextBytes, words.outputTooLarge)).toMatch(/the 256 MB this tool/);
  });

  it('has neutral words for a tool with none of its own (never expected: the registry test requires them)', () => {
    expect(outputTooLargeSentence(256 * 1024 * 1024)).toBe('The new file would be too large, more than the 256 MB this tool makes at once. Try a smaller file.');
    expect(outputTooLargeSentence(undefined)).toBe('The new file would be too large at once. Try a smaller file.');
    // A limit that is not a whole number of MB is said in the site's size words; a bad one names no size.
    expect(outputTooLargeSentence(1500)).toMatch(/more than the 1 KB this tool/);
    expect(outputTooLargeSentence(0)).toBe('The new file would be too large at once. Try a smaller file.');
  });

  it('names a whole number of GiB in GB, and 256 MiB still in MB', () => {
    const pictures = { outputTooLarge: { problem: 'This file has too much in it to copy its pictures out', advice: 'Use Split PDF first, then extract images from the parts.' } };
    expect(failureSentence('output-too-large', pictures, {}, {}, null, 1024 * 1024 * 1024)).toBe(
      'This file has too much in it to copy its pictures out, more than the 1 GB this tool makes at once. Use Split PDF first, then extract images from the parts.',
    );
    expect(failureSentence('output-too-large', pictures)).toBe(
      'This file has too much in it to copy its pictures out at once. Use Split PDF first, then extract images from the parts.',
    );
    expect(outputTooLargeSentence(2 * 1024 * 1024 * 1024)).toMatch(/the 2 GB this tool/);
    expect(outputTooLargeSentence(1536 * 1024 * 1024)).toMatch(/the 1,536 MB this tool/);
    expect(outputTooLargeSentence(256 * 1024 * 1024)).toMatch(/the 256 MB this tool/);
  });

  it('is thrown from one class, in zip-limits.ts, which text-limits.ts still gives', async () => {
    const zipLimits = await import('../../src/widget/zip-limits');
    const textLimits = await import('../../src/widget/text-limits');
    expect(textLimits.OutputTooLarge).toBe(zipLimits.OutputTooLarge);
    expect(new zipLimits.OutputTooLarge(5).name).toBe('OutputTooLarge');
    expect(new zipLimits.OutputTooLarge().limit).toBeUndefined();
  });

  it('leaves the other kinds’ sentences as they were, whatever limit is passed', () => {
    expect(failureSentence('too-many-pictures', words, {}, {}, null, 1024)).toBe(
      'The pictures would add up to more than 1 GB, the most this tool makes at once. Use Extract pages or Split PDF first, then convert the parts.',
    );
    expect(failureSentence('output-limit', words, {}, {}, null, 1024)).toBe(
      'The new file would be far larger than expected, so it was not made. The file may be damaged. Try another copy of it.',
    );
    expect(failureSentence('page-too-large', { ...words, pageTooLargeAction: 'convert' }, {}, {}, 14, 1024)).toBe(
      'Page 14 has too much drawing on it to convert here. Delete that page, or split the file, and convert the rest.',
    );
  });
});

describe('the sentence for a page that could not be placed safely', () => {
  it("says what happened and its own advice, whatever the tool's memory advice", () => {
    const sentence = 'A page of this file could not be resized, so no new file was made. The file may be damaged. Try another copy of it.';
    expect(failureSentence('unsafe-page', {})).toBe(sentence);
    expect(failureSentence('unsafe-page', { memoryAdvice: 'Try on a computer, or split the file first and resize the parts.' })).toBe(sentence);
  });
});

describe('the sentence for a page whose drawing is too large (Grayscale PDF)', () => {
  it('names the page, with a thousands separator, and the advice to delete or split, not damage', () => {
    expect(failureSentence('page-too-large', { pageTooLargeAction: 'convert' }, {}, {}, 14)).toBe(
      'Page 14 has too much drawing on it to convert here. Delete that page, or split the file, and convert the rest.',
    );
    expect(failureSentence('page-too-large', { memoryAdvice: 'Try on a computer.', pageTooLargeAction: 'convert' }, {}, {}, 12_000)).toBe(
      'Page 12,000 has too much drawing on it to convert here. Delete that page, or split the file, and convert the rest.',
    );
    expect(pageTooLargeSentence(14)).not.toMatch(/damaged/);
  });

  it('uses the tool’s own verb when it has one (Repair PDF), and Grayscale PDF’s words are unchanged', () => {
    expect(failureSentence('page-too-large', { pageTooLargeAction: 'repair' }, {}, {}, 14)).toBe(
      'Page 14 has too much drawing on it to repair here. Delete that page, or split the file, and repair the rest.',
    );
    expect(pageTooLargeSentence(14, 'convert')).toBe('Page 14 has too much drawing on it to convert here. Delete that page, or split the file, and convert the rest.');
    // The shared default is neutral; every tool that can stop with it names its own verb (registry test).
    expect(pageTooLargeSentence(14)).toBe('Page 14 has too much drawing on it to work on here. Delete that page, or split the file, and work on the rest.');
  });

  it('names no page when none came', () => {
    // No page to delete is named: the file is to be split instead (stage 2 UX review).
    expect(failureSentence('page-too-large', { pageTooLargeAction: 'convert' })).toBe('A page of this file has too much drawing on it to convert here. Split the file, and convert the parts one at a time.');
    expect(pageTooLargeSentence(undefined, 'crop')).toBe('A page of this file has too much drawing on it to crop here. Split the file, and crop the parts one at a time.');
    expect(failureSentence('page-too-large', { pageTooLargeAction: 'convert' })).not.toMatch(/Delete that page/);
    expect(failureSentence('page-too-large', {}, {}, {}, 0)).not.toMatch(/Page 0/);
  });

  it('is not used for any other kind', () => {
    expect(failureSentence('output-limit', {}, {}, {}, 14)).not.toMatch(/14/);
  });
});

describe('the line above the bar', () => {
  it('says Starting for a tool that gives several files, then the files as they come, then the writing label', () => {
    const words = { writingLabel: 'Putting the files into one zip', outputs: 'several' as const };
    expect(workingLine(null, words, 1)).toBe('Starting');
    expect(workingLine({ stage: 'working', unit: 'file', done: 3, total: 12 }, words, 1)).toBe('File 3 of 12');
    expect(workingLine({ stage: 'writing', percent: 100 }, words, 1)).toBe('Putting the files into one zip');
    expect(workingLine(null, { writingLabel: 'x', outputs: 'one' }, 3)).toBe('Starting on 3 files');
  });
});

describe('what fits in one zip, counted exactly', () => {
  it('counts files and bytes, names included', () => {
    expect(fitsInOneZip(['a.pdf'], [10])).toEqual({ fits: true });
    expect(fitsInOneZip(Array.from({ length: zipMaxFiles + 1 }, (_, n) => `${n}`), [])).toEqual({ fits: false, reason: 'files' });
    expect(fitsInOneZip(['a.pdf', 'b.pdf'], [0x80000000, 0x80000000])).toEqual({ fits: false, reason: 'bytes' });
  });
});

describe('the items the thumbnail queue walks', () => {
  it('are only the pages shown, so a file of 120,000 pages costs one batch', () => {
    let state = reducer(initialState, { type: 'added', files: [{ id: 'f1', name: 'a.pdf', size: 1 }] });
    state = reducer(state, { type: 'inspected', id: 'f1', outcome: { kind: 'ready', pages: 120_000 } });
    expect(shownItems(state, 'pages')).toHaveLength(500);
    expect(shownItems(reducer(state, { type: 'shown-more' }), 'pages')).toHaveLength(1000);
    expect(gridItems(state, 'files')).toHaveLength(1);
  });
});

describe('files turned away for their type', () => {
  it('names each, then gives the tool advice once', () => {
    const words = { acceptsName: 'a JPG or PNG picture', refusedAdvice: 'To add a picture of another kind, save it as a JPG or PNG first.' };
    expect(refusedSentence(['notes.jpg'], words)).toBe(
      'notes.jpg is not a JPG or PNG picture, so it was not added. To add a picture of another kind, save it as a JPG or PNG first.',
    );
    expect(refusedSentence(['a.txt', 'b.pdf'], words)).toBe(
      'a.txt is not a JPG or PNG picture, so it was not added. b.pdf is not a JPG or PNG picture, so it was not added. To add a picture of another kind, save it as a JPG or PNG first.',
    );
    expect(refusedSentence([], words)).toBe('');
  });

  it('says what it always said for a tool with no advice', () => {
    expect(refusedSentence(['notes.txt'], { acceptsName: 'a PDF' })).toBe('notes.txt is not a PDF, so it was not added.');
  });
});

describe('a file that cannot be read', () => {
  const pictures = { damagedAdvice: 'Open it in a photo app, save a copy, and add the copy.', unsupportedAdvice: 'Open it in a photo app, save a copy as a JPG, and add the copy.' };

  it('says a damaged file is damaged, with the tool advice, heard together', () => {
    expect(unreadableNotice('broken.png', 'damaged', pictures)).toEqual({
      heading: 'broken.png is damaged and cannot be read.',
      advice: 'Open it in a photo app, save a copy, and add the copy.',
      announcement: 'broken.png is damaged and cannot be read. Open it in a photo app, save a copy, and add the copy.',
    });
  });

  it('says how to save an unsupported file again', () => {
    expect(unreadableNotice('odd.jpg', 'unsupported', pictures)).toEqual({
      heading: 'odd.jpg is saved in a way this tool cannot read.',
      advice: 'Open it in a photo app, save a copy as a JPG, and add the copy.',
      announcement: 'odd.jpg is saved in a way this tool cannot read. Open it in a photo app, save a copy as a JPG, and add the copy.',
    });
  });

  it('uses the tool own unsupported heading when it has one (Flatten PDF), and never for a damaged file', () => {
    const words = { unsupportedHeading: 'cannot be flattened by this tool.', unsupportedAdvice: 'Print it to a new PDF instead.' };
    expect(unreadableNotice('form.pdf', 'unsupported', words)).toEqual({
      heading: 'form.pdf cannot be flattened by this tool.',
      advice: 'Print it to a new PDF instead.',
      announcement: 'form.pdf cannot be flattened by this tool. Print it to a new PDF instead.',
    });
    expect(unreadableNotice('form.pdf', 'damaged', words).heading).toBe('form.pdf is damaged and cannot be read.');
  });

  it('says the heading alone for a tool with no advice, as the PDF tools always did', () => {
    // Text to PDF: a sound file saved another way is not called damaged.
    expect(unreadableNotice('old.txt', 'damaged', { damagedHeading: 'is not saved in a way this tool can read.' }).heading).toBe('old.txt is not saved in a way this tool can read.');
    expect(rowWords('is not saved in a way this tool can read.')).toBe('Not saved in a way this tool can read');
    expect(unreadableNotice('report.pdf', 'damaged', {})).toEqual({ heading: 'report.pdf is damaged and cannot be read.', announcement: 'report.pdf is damaged and cannot be read.' });
  });

  it('adds the sentence about Repair PDF, said last, when the notice links to it, and only for a damaged file', () => {
    expect(repairSentence).toBe('Repair PDF may be able to recover it. On that page, choose the file again.');
    expect(repairLinkLabel).toBe('Go to Repair PDF');
    expect(unreadableNotice('appendix.pdf', 'damaged', {}, true)).toEqual({
      heading: 'appendix.pdf is damaged and cannot be read.',
      repair: repairSentence,
      announcement: `appendix.pdf is damaged and cannot be read. ${repairSentence}`,
    });
    expect(unreadableNotice('appendix.pdf', 'damaged', { damagedAdvice: 'Try another copy.' }, true).announcement).toBe(`appendix.pdf is damaged and cannot be read. Try another copy. ${repairSentence}`);
    expect(unreadableNotice('odd.pdf', 'unsupported', {}, true)).toEqual({ heading: 'odd.pdf is saved in a way this tool cannot read.', announcement: 'odd.pdf is saved in a way this tool cannot read.' });
    expect(unreadableNotice('appendix.pdf', 'damaged', {}, false).repair).toBeUndefined();
  });
});

describe('the notice for a very large picture', () => {
  it('names the picture and its pixels in millions, rounded down', () => {
    expect(pixelsHeading('huge.png', 16_000 * 16_000)).toBe('huge.png has 256 million pixels');
    expect(pixelsHeading('big.png', 50_999_999)).toBe('big.png has 50 million pixels');
    expect(pixelsHeading('vast.png', 2_147_000_000)).toBe('vast.png has 2,147 million pixels');
    expect(pixelsAdvice).toBe('Converting it may be slow, and a phone may run out of memory. You can still go ahead.');
  });

  it('says the job may run out of memory with the tool words', () => {
    expect(failureSentence('memory', { memoryAdvice: 'Try fewer pictures, or smaller ones.' })).toBe('Your browser ran out of memory. Try fewer pictures, or smaller ones.');
  });
});

describe('the running count of outputs that Split and PDF to JPG share', async () => {
  const { outputTally, TooBigForZip, TooManyPictures, zipMaxFiles: most } = await import('../../src/widget/zip-limits');

  it('refuses at once more outputs than one zip can hold', () => {
    expect(() => outputTally(most + 1)).toThrow(TooBigForZip);
    expect(() => outputTally(most)).not.toThrow();
  });

  it('throws once the outputs pass what one zip holds, only when there are several', () => {
    const several = outputTally(3, { zipBytes: () => 100 });
    several.add(60);
    expect(() => several.add(41)).toThrow(expect.objectContaining({ name: 'TooBigForZip', reason: 'bytes' }));
    const one = outputTally(1, { zipBytes: () => 100 });
    expect(() => one.add(1000)).not.toThrow();
  });

  it("throws TooManyPictures once the outputs pass the tool's own cap, for one output too", () => {
    const one = outputTally(1, { most: 100 });
    one.add(100);
    expect(() => one.add(1)).toThrow(TooManyPictures);
    const several = outputTally(5, { most: 10 });
    expect(() => several.add(11)).toThrow(expect.objectContaining({ name: 'TooManyPictures' }));
  });
});

describe('the sentence for a text the engine refused', () => {
  const text = {
    kind: 'text' as const,
    key: 'text',
    label: 'Watermark text',
    hint: 'Up to 50 characters, on one line.',
    emptySentence: 'Type the watermark text first.',
  };
  const position = { kind: 'choice' as const, key: 'position', legend: 'Where', choices: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }], initial: 'a' };

  it('says what happened and what to try, in the shared words or the first text\'s own', () => {
    expect(textRefusedSentence).toBe('The text could not be used. Check it and try again.');
    expect(failureSentence('text-refused', {})).toBe(textRefusedSentence);
    expect(failureSentence('text-refused', { options: [position, text] })).toBe(textRefusedSentence);
    const own = 'This watermark text could not be used. Check it and try again.';
    expect(failureSentence('text-refused', { options: [position, { ...text, refusedSentence: own }] })).toBe(own);
    expect(failureSentence('text-refused', { options: [{ ...text, refusedSentence: own }, { ...text, key: 'other', refusedSentence: 'Not this.' }] })).toBe(own);
  });

  it('uses the words of the text that is shown, never a hidden one', () => {
    const forA = { ...text, key: 'textA', refusedSentence: 'A could not be used.', when: { key: 'position', value: 'a' } };
    const forB = { ...text, key: 'textB', refusedSentence: 'B could not be used.', when: { key: 'position', value: 'b' } };
    const options = [position, forA, forB];
    expect(failureSentence('text-refused', { options })).toBe('A could not be used.');
    expect(failureSentence('text-refused', { options }, { position: 'a' })).toBe('A could not be used.');
    expect(failureSentence('text-refused', { options }, { position: 'b' })).toBe('B could not be used.');
  });

  it('leaves the other failures as they were for a tool with a text', () => {
    expect(failureSentence('engine', { options: [text] })).toBe('Something went wrong. Try again.');
  });
});

describe('the sentence for a drawing the engine refused', () => {
  const drawing = {
    kind: 'drawing' as const,
    key: 'drawing',
    label: 'Draw your signature',
    hint: 'Draw with a finger, a mouse or a pen. To use a keyboard, type your name instead.',
    clearLabel: 'Clear the drawing',
    emptySentence: 'Draw your signature first.',
  };
  const way = { kind: 'choice' as const, key: 'way', legend: 'How', choices: [{ value: 'draw', label: 'Draw' }, { value: 'type', label: 'Type' }], initial: 'draw' };

  it("says what happened and what to try, in the shared words or the first shown drawing's own", () => {
    expect(drawingRefusedSentence).toBe('The drawing could not be used. Clear it and draw again.');
    expect(failureSentence('drawing-refused', {})).toBe(drawingRefusedSentence);
    expect(failureSentence('drawing-refused', { options: [way, drawing] })).toBe(drawingRefusedSentence);
    const own = 'This signature could not be used. Clear it and draw again.';
    expect(failureSentence('drawing-refused', { options: [way, { ...drawing, refusedSentence: own }] })).toBe(own);
    const hidden = { ...drawing, refusedSentence: own, when: { key: 'way', value: 'draw' } };
    expect(failureSentence('drawing-refused', { options: [way, hidden] }, { way: 'type' })).toBe(drawingRefusedSentence);
    expect(failureSentence('drawing-refused', { options: [way, hidden] }, { way: 'draw', drawing: [[1, 1]] })).toBe(own);
  });

  it("is not a text's sentence, and a text's is not a drawing's", () => {
    const text = { kind: 'text' as const, key: 'text', label: 'Name', hint: 'Your name.', emptySentence: 'Type it first.', refusedSentence: 'The name could not be used.' };
    expect(failureSentence('drawing-refused', { options: [way, text, drawing] })).toBe(drawingRefusedSentence);
    expect(failureSentence('text-refused', { options: [way, { ...drawing, refusedSentence: 'Not this.' }] })).toBe(textRefusedSentence);
  });
});

describe('a picture the engine refuses or finds too large', () => {
  const way: ToolOption = { kind: 'choice', key: 'way', legend: 'How', choices: [{ value: 'type', label: 'Type it' }, { value: 'picture', label: 'Use a picture' }], initial: 'type' };
  const picture = {
    kind: 'picture',
    key: 'picture',
    label: 'Picture of your signature',
    pickLabel: 'Choose a picture',
    againLabel: 'Choose another picture',
    hint: 'A JPG or PNG picture.',
    acceptsName: 'a JPG or PNG picture',
    emptySentence: 'Choose a picture of your signature first.',
    overBudgetSentence: "would take too much work to unpack (more than this tool's 512 MB for one picture). Save a copy with fewer pixels.",
  } as const;
  const photo = { picture: { name: 'photo.jpg', size: Math.round(24.6 * 1_048_576), pixels: 40_000_000, status: 'ready' as const } };

  it('says the shared sentence, or the first shown picture own words, when refused', () => {
    expect(pictureRefusedSentence).toBe('The picture could not be used. Choose another picture.');
    expect(failureSentence('picture-refused', {})).toBe(pictureRefusedSentence);
    expect(failureSentence('picture-refused', { options: [picture] })).toBe(pictureRefusedSentence);
    const own = 'This signature picture could not be used. Choose another picture.';
    expect(failureSentence('picture-refused', { options: [{ ...picture, refusedSentence: own }] })).toBe(own);
    const hidden = { ...picture, refusedSentence: own, when: { key: 'way', value: 'picture' } };
    expect(failureSentence('picture-refused', { options: [way, hidden] })).toBe(pictureRefusedSentence);
    expect(failureSentence('picture-refused', { options: [way, hidden] }, { way: 'picture' })).toBe(own);
  });

  it('names the chosen picture and its size from the page own state, with the tool step', () => {
    expect(failureSentence('picture-too-large', { options: [picture] }, {}, photo)).toBe('photo.jpg (24.6 MB) is too large to place on these pages. Choose a smaller picture.');
    expect(pictureTooLargeAdvice).toBe('Choose a smaller picture.');
    const tooLargeAdvice = 'Crop it to the signature, or save a smaller copy.';
    expect(failureSentence('picture-too-large', { options: [{ ...picture, tooLargeAdvice }] }, {}, photo)).toBe(
      'photo.jpg (24.6 MB) is too large to place on these pages. Crop it to the signature, or save a smaller copy.',
    );
  });

  it('says the picture is too large without a name when none is chosen', () => {
    expect(failureSentence('picture-too-large', { options: [picture] })).toBe('The picture is too large to place on these pages. Choose a smaller picture.');
    expect(failureSentence('picture-too-large', {})).toBe('The picture is too large to place on these pages. Choose a smaller picture.');
  });
});

describe('a new password the engine refuses', () => {
  const way: ToolOption = { kind: 'choice', key: 'way', legend: 'How', choices: [{ value: 'lock', label: 'Lock it' }, { value: 'keep', label: 'Keep it' }], initial: 'lock' };
  const password: ToolOption = {
    kind: 'new-password',
    key: 'newPassword',
    label: 'New password',
    againLabel: 'Type the new password again',
    hint: 'Up to 127 characters.',
    emptySentence: 'Type a password first.',
    againSentence: 'Type the password again to check it.',
  };

  it("says the shared sentence, with its next step, or the first shown new password's own words", () => {
    expect(passwordRefusedSentence).toBe('The password could not be used. Go back to your file and type it again.');
    expect(failureSentence('password-refused', {})).toBe(passwordRefusedSentence);
    expect(failureSentence('password-refused', { options: [password] })).toBe(passwordRefusedSentence);
    const own = 'This password could not be used. Go back to your file and type it again.';
    expect(failureSentence('password-refused', { options: [{ ...password, refusedSentence: own }] })).toBe(own);
    const hidden = { ...password, refusedSentence: own, when: { key: 'way', value: 'lock' } };
    expect(failureSentence('password-refused', { options: [way, hidden] }, { way: 'keep' })).toBe(passwordRefusedSentence);
    expect(failureSentence('password-refused', { options: [way, hidden] }, { way: 'lock' })).toBe(own);
  });

  it("is not a text's sentence, and holds nothing typed: the page has nothing of the password to say", () => {
    const text: ToolOption = { kind: 'text', key: 'text', label: 'Name', hint: 'Your name.', emptySentence: 'Type it first.', refusedSentence: 'The name could not be used.' };
    expect(failureSentence('password-refused', { options: [text, password] })).toBe(passwordRefusedSentence);
    expect(failureSentence('text-refused', { options: [{ ...password, refusedSentence: 'Not this.' }] })).toBe(textRefusedSentence);
    // The choices never hold a password, and even a value typed under its key is not said.
    expect(failureSentence('password-refused', { options: [password] }, { newPassword: 'Qz7#Kw' })).not.toContain('Qz7');
  });
});

describe('a file too damaged to repair (Repair PDF)', () => {
  it('says so with one wording for another copy, and nothing from the file', () => {
    expect(tooDamagedSentence).toBe('This file is too damaged to repair. If you have another copy of the file, try that one.');
    expect(failureSentence('too-damaged', {})).toBe(tooDamagedSentence);
    expect(failureSentence('too-damaged', { memoryAdvice: 'Try on a computer.' })).toBe(tooDamagedSentence);
  });
});

describe('WebP and TIFF to PDF refusal words (add-heic-webp-tiff-to-pdf)', () => {
  const heicRefusal = {
    sentence: 'is a HEIC photo, which this tool cannot read.',
    adviceOne: 'Open it in a photo app, save a copy as a JPG, and add the copy.',
    adviceMany: 'Open them in a photo app, save copies as JPGs, and add the copies.',
  };
  const words = { acceptsName: 'a WebP, TIFF, JPG or PNG picture', refusedAdvice: 'To add a picture of another kind, save it as a JPG or PNG first.', heicRefusal };

  it('says one sentence per HEIC, then the HEIC advice once, then the ordinary sentences and advice', () => {
    expect(refusedSentence(['IMG_0042.HEIC'], words, [true])).toBe(
      'IMG_0042.HEIC is a HEIC photo, which this tool cannot read. Open it in a photo app, save a copy as a JPG, and add the copy.',
    );
    expect(refusedSentence(['a.heic', 'notes.tif', 'b.heic'], words, [true, false, true])).toBe(
      'a.heic is a HEIC photo, which this tool cannot read. b.heic is a HEIC photo, which this tool cannot read. ' +
        'Open them in a photo app, save copies as JPGs, and add the copies. ' +
        'notes.tif is not a WebP, TIFF, JPG or PNG picture, so it was not added. To add a picture of another kind, save it as a JPG or PNG first.',
    );
  });

  it('gives a HEIC the ordinary refusal on a tool without HEIC words, word for word as before', () => {
    const plain = { acceptsName: 'a JPG or PNG picture', refusedAdvice: 'To add a picture of another kind, save it as a JPG or PNG first.' };
    // Matched by file, not by name: two files of one name, a HEIC and a text file, each said its own way (stage 2).
    expect(refusedSentence(['photo.tif', 'photo.tif'], words, [true, false])).toBe(
      'photo.tif is a HEIC photo, which this tool cannot read. Open it in a photo app, save a copy as a JPG, and add the copy. ' +
        'photo.tif is not a WebP, TIFF, JPG or PNG picture, so it was not added. To add a picture of another kind, save it as a JPG or PNG first.',
    );
    expect(refusedSentence(['IMG_0042.HEIC'], plain, [true])).toBe(refusedSentence(['IMG_0042.HEIC'], plain));
    expect(refusedSentence(['IMG_0042.HEIC'], plain)).toBe(
      'IMG_0042.HEIC is not a JPG or PNG picture, so it was not added. To add a picture of another kind, save it as a JPG or PNG first.',
    );
  });
});

describe('too-large and browser notices (add-heic-webp-tiff-to-pdf)', () => {
  const words = {
    tooLarge: {
      row: 'Too large to convert',
      pageSide: 'This tool can convert pages of up to 65,535 pixels across and down.',
      pageMemory: 'This tool can convert pages that take up to 256 MB.',
      pageAdvice: 'Open it in a scanning app, save a smaller copy, and add the copy.',
      work: 'would take this tool past what it can convert in one go.',
      workSharedAdvice: 'Convert it on its own, or in a second PDF.',
      workAloneAdvice: 'Open it in a scanning app, save it as several smaller files, and add those.',
      pixelsLimit: 'This tool can convert pictures of up to 100 million pixels.',
      pixelsAdvice: 'Open it in a photo app, save a smaller copy, and add the copy.',
    },
    browserCannot: { row: 'Cannot be read in this browser', heading: 'cannot be read in this browser.', advice: 'Try another browser, or save it as a PNG or JPG first.' },
  };

  it('names a page that is too large in pixels, and the limit it passed (stage 2, ux U1)', () => {
    expect(tooLargeNotice('scan.tif', { reason: 'page', width: 70000, height: 1, limit: 'side' }, words)).toEqual({
      heading: 'scan.tif has a page of 70,000 by 1 pixels. This tool can convert pages of up to 65,535 pixels across and down.',
      advice: 'Open it in a scanning app, save a smaller copy, and add the copy.',
      row: 'Too large to convert',
      announcement:
        'scan.tif has a page of 70,000 by 1 pixels. This tool can convert pages of up to 65,535 pixels across and down. Open it in a scanning app, save a smaller copy, and add the copy.',
    });
    // The page's own memory in the site's size words (format.ts: 1,024-based MB), beside the limit (stage 2 round 2).
    expect(tooLargeNotice('scan.tif', { reason: 'page', width: 60000, height: 60000, limit: 'memory', bytes: 450_000_000 }, words).heading).toBe(
      'scan.tif has a page of 60,000 by 60,000 pixels, which would take about 429.2 MB of memory. This tool can convert pages that take up to 256 MB.',
    );
    expect(tooLargeNotice('scan.tif', { reason: 'page', width: 12000, height: 9000, limit: 'memory', bytes: 324_000_000 }, words).heading).toBe(
      'scan.tif has a page of 12,000 by 9,000 pixels, which would take about 309.0 MB of memory. This tool can convert pages that take up to 256 MB.',
    );
  });

  it('chooses the work-budget advice by case', () => {
    expect(tooLargeNotice('scan.tif', { reason: 'work' }, words).advice).toBe('Open it in a scanning app, save it as several smaller files, and add those.');
    expect(tooLargeNotice('scan.tif', { reason: 'shared' }, words)).toMatchObject({
      heading: 'scan.tif would take this tool past what it can convert in one go.',
      advice: 'Convert it on its own, or in a second PDF.',
    });
  });

  it('never reads "100 million" for a picture just over the limit (stage 2, code C4)', () => {
    expect(tooLargeNotice('edge.webp', { reason: 'pixels', pixels: 100_000_001 }, words).heading).toBe(
      'edge.webp has 100.1 million pixels. This tool can convert pictures of up to 100 million pixels.',
    );
    expect(tooLargeNotice('edge.webp', { reason: 'pixels', pixels: 100_950_000 }, words).heading).toMatch(/^edge\.webp has 101 million pixels\./);
    expect(tooLargeNotice('edge.webp', { reason: 'pixels', pixels: 100_400_000 }, words).heading).toMatch(/^edge\.webp has 100\.4 million pixels\./);
    expect(tooLargeNotice('edge.webp', { reason: 'pixels', pixels: 101_000_000 }, words).heading).toMatch(/^edge\.webp has 101 million pixels\./);
  });

  it('names a picture over 100 million pixels, rounded down', () => {
    expect(tooLargeNotice('huge.webp', { reason: 'pixels', pixels: 268_402_689 }, words)).toMatchObject({
      heading: 'huge.webp has 268 million pixels. This tool can convert pictures of up to 100 million pixels.',
      advice: 'Open it in a photo app, save a smaller copy, and add the copy.',
    });
  });

  it('says a browser cannot read a picture, with its own row words', () => {
    expect(browserNotice('cover.webp', words)).toEqual({
      heading: 'cover.webp cannot be read in this browser.',
      advice: 'Try another browser, or save it as a PNG or JPG first.',
      row: 'Cannot be read in this browser',
      announcement: 'cover.webp cannot be read in this browser. Try another browser, or save it as a PNG or JPG first.',
    });
  });
});

describe('damage found while converting, when the page cannot tell which file (stage 2 round 2)', () => {
  it('says what to do with what the visitor can see', () => {
    expect(failureSentence('file-damaged', {})).toBe('One of the files is damaged and cannot be read. Go back to your files and try them one at a time.');
  });
});

describe('the shared budget failure (add-heic-webp-tiff-to-pdf)', () => {
  it('says the files together are too much, and what to try', () => {
    expect(failureSentence('over-budget', {})).toBe('These files would take this tool past what it can convert in one go. Convert fewer files at a time.');
  });
});

describe('form failures and turned-away files (add-form-fields)', () => {
  it('says an answer could not be used, holding nothing of it', () => {
    expect(failureSentence('answer-refused', {})).toBe('An answer could not be used. Go back to your file and check the fields.');
  });

  it("gives each turned-away reason its own advice under the tool's heading", () => {
    const turnedAway = { 'xfa-only': 'Made with XFA alone.', 'too-many-fields': 'Too many fields.', 'too-large-to-check': 'Too large to check.' };
    const words = { unsupportedHeading: 'cannot be filled by this tool.', unsupportedAdvice: 'Shared advice.', formFields: { turnedAway } as never };
    for (const reason of ['xfa-only', 'too-many-fields', 'too-large-to-check'] as const) {
      expect(unreadableNotice('form.pdf', 'unsupported', words, false, reason)).toEqual({
        heading: 'form.pdf cannot be filled by this tool.',
        advice: turnedAway[reason],
        announcement: `form.pdf cannot be filled by this tool. ${turnedAway[reason]}`,
      });
    }
    // With no reason, or for a damaged file, the shared advice as before.
    expect(unreadableNotice('form.pdf', 'unsupported', words).advice).toBe('Shared advice.');
    expect(unreadableNotice('form.pdf', 'damaged', { ...words, damagedAdvice: 'Damaged advice.' }, false, 'xfa-only').advice).toBe('Damaged advice.');
  });
});

describe('a placement the engine refused (add-page-placement)', () => {
  const placement: ToolOption = {
    kind: 'placement',
    key: 'places',
    label: 'Where to put the box',
    hint: 'Drag it.',
    itemName: 'text box',
    itemsName: 'text boxes',
    addLabel: 'Add a text box on this page',
    emptySentence: 'Add a text box first.',
    itemWithArticle: 'a text box',
  };
  it("is said in the item's own words, or the tool's own sentence, with no number in it", () => {
    expect(failureSentence('placement-refused', { options: [placement] })).toBe('Where the text box goes could not be used. Go back to your file and place it again.');
    expect(failureSentence('placement-refused', { options: [{ ...placement, refusedSentence: 'Own words.' }] })).toBe('Own words.');
    expect(failureSentence('placement-refused', {})).toBe('Where the item goes could not be used. Go back to your file and place it again.');
    expect(failureSentence('placement-refused', { options: [placement] })).not.toMatch(/\d/);
  });
});

describe("the placer's code failing to load (add-page-placement, stage 2 round 2, U5)", () => {
  it('says to reload, since asking again on the same page load cannot help, and differs from the published engine-load words', () => {
    expect(placerLoadSentence).toBe('The tool could not be loaded. Check your connection, then reload this page and choose your file again.');
    expect(failureSentence('engine-load', { failedHeading: 'x' } as never)).toBe('The tool could not be loaded. Check your connection and try again.');
  });
});

describe('the picture work budget’s words (bound-png-embedding, task 2.9)', () => {
  const imageWords = { tooLarge: { row: 'Too large to convert', work: 'would take this tool past what it can convert in one go.', workAloneAdvice: 'Save a copy with fewer pixels, and add the copy.' } };

  it('names the one file listed, in its reading refusal’s words', () => {
    expect(failureSentence('over-budget', imageWords, {}, {}, null, null, ['scan.png'])).toBe(
      'scan.png would take this tool past what it can convert in one go. Save a copy with fewer pixels, and add the copy.',
    );
  });

  it('keeps the shared sentence with several files listed, or with no too-large words', () => {
    const shared = failureSentence('over-budget', {});
    expect(failureSentence('over-budget', imageWords, {}, {}, null, null, ['a.png', 'b.png'])).toBe(shared);
    expect(failureSentence('over-budget', {}, {}, {}, null, null, ['a.png'])).toBe(shared);
    expect(failureSentence('over-budget', imageWords)).toBe(shared);
  });

  it('gives a lone file refused at reading its row and words', () => {
    expect(tooLargeNotice('scan.png', { reason: 'work' }, imageWords)).toEqual({
      heading: 'scan.png would take this tool past what it can convert in one go.',
      advice: 'Save a copy with fewer pixels, and add the copy.',
      row: 'Too large to convert',
      announcement: 'scan.png would take this tool past what it can convert in one go. Save a copy with fewer pixels, and add the copy.',
    });
  });

  it('falls back to the shared words for a reason the tool gives no words for', () => {
    const fallback = { heading: 'scan.png is saved in a way this tool cannot read.', row: 'Saved in a way this tool cannot read', announcement: 'scan.png is saved in a way this tool cannot read.' };
    expect(tooLargeNotice('scan.png', { reason: 'pixels', pixels: 200_000_000 }, imageWords)).toEqual(fallback);
    expect(tooLargeNotice('scan.png', { reason: 'page', width: 70000, height: 1, limit: 'side' }, imageWords)).toEqual(fallback);
    expect(tooLargeNotice('scan.png', { reason: 'shared' }, imageWords)).toEqual(fallback);
  });
});
