import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FilePicker } from '../../src/components/FilePicker/FilePicker';
import { Notice } from '../../src/components/Notice/Notice';
import { PageGrid, sameItem, type GridItem } from '../../src/components/PageGrid/PageGrid';
import { PasswordField } from '../../src/components/PasswordField/PasswordField';
import { heldValue } from '../../src/components/held-value';
import { againPasswordErrorId, againPasswordId, firstPasswordErrorId, NewPasswordField, newPasswordSavingNote, passwordNoteId } from '../../src/components/NewPasswordField/NewPasswordField';
import { passwordStaysSentence } from '../../src/widget/format';
import { ProgressBar } from '../../src/components/ProgressBar/ProgressBar';
import { Result } from '../../src/components/Result/Result';
import { ChoiceGroup } from '../../src/components/ChoiceGroup/ChoiceGroup';
import { errorId, TextField } from '../../src/components/TextField/TextField';
import { DrawingPad } from '../../src/components/DrawingPad/DrawingPad';
import { PictureField, pictureErrorId } from '../../src/components/PictureField/PictureField';
import { readFileSync } from 'node:fs';
import { ToolShell } from '../../src/components/ToolShell/ToolShell';

const noop = () => {};

describe('FilePicker', () => {
  const html = renderToStaticMarkup(<FilePicker label="Choose PDF files" accepts={['application/pdf']} multiple onFiles={noop} />);

  it('is a real file input inside a label, so it works with the keyboard and before the script', () => {
    expect(html).toMatch(/^<label class="button [^"]*"><input [^>]*type="file"/);
    expect(html).toContain('accept="application/pdf"');
    expect(html).toContain('multiple=""');
    expect(html).toContain('Choose PDF files</label>');
  });

  it('takes the plainer look once files are listed', () => {
    expect(renderToStaticMarkup(<FilePicker label="Add more files" accepts={[]} multiple onFiles={noop} look="secondary" />)).toMatch(/^<label class="button-secondary /);
  });

  it('reads no paragraph with the button unless told which, in order, leaving out empty ones', () => {
    expect(html).not.toContain('aria-describedby');
    const described = renderToStaticMarkup(<FilePicker label="Choose a picture" accepts={['image/png']} multiple={false} onFiles={noop} describedBy={['a', null, '', undefined, 'b']} />);
    expect(described).toContain('aria-describedby="a b"');
    expect(renderToStaticMarkup(<FilePicker label="Choose a picture" accepts={[]} multiple={false} onFiles={noop} describedBy={[null]} />)).not.toContain('aria-describedby');
  });
});

describe('PageGrid', () => {
  const items = [
    { id: 'a', title: 'report.pdf', detail: '64 pages, 6.1 MB' },
    { id: 'b', title: 'appendix.pdf', detail: 'Getting ready' },
  ];
  const html = renderToStaticMarkup(<PageGrid items={items} onMove={noop} onRemove={noop} />);

  it('names each button after its file', () => {
    for (const label of ['Move report.pdf up', 'Move report.pdf down', 'Remove report.pdf', 'Move appendix.pdf up', 'Remove appendix.pdf']) {
      expect(html).toContain(`aria-label="${label}"`);
    }
  });

  it('marks the first Move up and the last Move down as unavailable but keeps them as buttons', () => {
    expect(html).toMatch(/aria-label="Move report.pdf up" aria-disabled="true"/);
    expect(html).toMatch(/aria-label="Move appendix.pdf down" aria-disabled="true"/);
    expect(html).not.toMatch(/aria-label="Move report.pdf down" aria-disabled/);
    expect(html).not.toContain(' disabled=');
  });

  it('can be dragged only when there is something to reorder', () => {
    expect(html).toContain('draggable="true"');
    expect(renderToStaticMarkup(<PageGrid items={[items[0]!]} onMove={noop} onRemove={noop} />)).toContain('draggable="false"');
  });

  it('shows blank paper in a hidden slot until a thumbnail is drawn', () => {
    expect(html.match(/<div class="[^"]*slot[^"]*" aria-hidden="true"><div class="[^"]*picture[^"]*"><div class="[^"]*blank[^"]*"><\/div><\/div><\/div>/g)).toHaveLength(2);
    expect(html).not.toContain('<img');
  });

  it('shows a drawn thumbnail as a picture nobody can focus, hear or drag on its own', () => {
    const drawn = renderToStaticMarkup(
      <PageGrid items={[{ ...items[0]!, thumbnail: 'blob:http://localhost/1' }, items[1]!]} onMove={noop} onRemove={noop} />,
    );
    expect(drawn).toMatch(/<div class="[^"]*slot[^"]*" aria-hidden="true"><div class="[^"]*picture[^"]*"><img class="[^"]*thumb[^"]*" src="blob:http:\/\/localhost\/1" alt="" draggable="false"\/><\/div><\/div>/);
    expect(drawn).not.toMatch(/<img[^>]*tabindex/);
    expect(drawn.match(/blank/g)).toHaveLength(1);
  });

  it('shows each item in order with its detail', () => {
    expect(html.indexOf('report.pdf')).toBeLessThan(html.indexOf('appendix.pdf'));
    expect(html).toContain('Getting ready');
  });
});

describe('PageGrid listing the pages of one file', () => {
  const pages = Array.from({ length: 3 }, (_, index) => ({ id: `f1:${index + 1}`, title: `Page ${index + 1}`, detail: '' }));
  const html = renderToStaticMarkup(<PageGrid items={pages} onMove={noop} onRemove={noop} controls={false} layout="grid" />);

  it('lays the pages out as a grid, each named under its picture', () => {
    expect(html).toMatch(/^<ol class="[^"]*grid/);
    expect(html.match(/<li /g)).toHaveLength(3);
    expect(html).toContain('Page 3</div>');
  });

  it('gives pages no buttons and no drag when the tool gives them no controls', () => {
    expect(html).not.toContain('<button');
    expect(html).not.toContain('draggable="true"');
    expect(html).not.toContain('<div class="muted">');
  });
});

describe('PageGrid with pages that move', () => {
  const pages = [3, 1, 2].map((page) => ({ id: `f1:${page}`, title: `Page ${page}`, detail: '' }));
  const html = renderToStaticMarkup(<PageGrid items={pages} onMove={noop} onRemove={noop} layout="grid" />);

  it('gives each page Earlier and Later, stacked, named for the page, and no Remove', () => {
    expect(html.match(/>Earlier</g)).toHaveLength(3);
    expect(html.match(/>Later</g)).toHaveLength(3);
    expect(html).toContain('aria-label="Move page 3 earlier"');
    expect(html).toContain('aria-label="Move page 2 later"');
    expect(html).toMatch(/class="[^"]*pageMoves/);
    expect(html).not.toContain('Remove');
    expect(html).not.toContain('Move up');
  });

  it('marks the first Earlier and the last Later unavailable', () => {
    expect(html).toMatch(/aria-label="Move page 3 earlier" aria-disabled="true"/);
    expect(html).toMatch(/aria-label="Move page 2 later" aria-disabled="true"/);
    expect(html).not.toMatch(/aria-label="Move page 1 (earlier|later)" aria-disabled/);
  });

  it('takes the end from the whole file when only some pages are shown', () => {
    const shown = renderToStaticMarkup(<PageGrid items={pages} onMove={noop} onRemove={noop} layout="grid" total={900} />);
    expect(shown).not.toMatch(/aria-label="Move page 2 later" aria-disabled/);
  });

  it('leaves a list of files with Move up, Move down and Remove', () => {
    const rows = renderToStaticMarkup(<PageGrid items={pages} onMove={noop} onRemove={noop} />);
    expect(rows).toContain('>Move up<');
    expect(rows).toContain('>Remove<');
    expect(rows).not.toContain('>Earlier<');
  });
});

describe('PageGrid with pages that turn', () => {
  const pages = [1, 2, 3].map((page) => ({ id: `f1:${page}`, title: `Page ${page}`, detail: '', thumbnail: `blob:http://localhost/${page}` }));
  const turnsOf: Record<string, number> = { 'f1:3': 1, 'f1:2': 2 };
  const turns = { of: (id: string) => turnsOf[id] ?? 0, caption: (title: string, turn: number) => (turn ? `${title}, turned ${['', 'right', 'half round', 'left'][turn]}` : title), onTurn: noop, stamp: () => 'one' };
  const html = renderToStaticMarkup(<PageGrid items={pages} onMove={noop} onRemove={noop} controls={false} layout="grid" turns={turns} />);

  it('gives each page Turn left and Turn right, named for the page, never unavailable, and no Remove', () => {
    expect(html.match(/>Turn left</g)).toHaveLength(3);
    expect(html.match(/>Turn right</g)).toHaveLength(3);
    expect(html).toContain('aria-label="Turn page 1 left"');
    expect(html).toContain('aria-label="Turn page 3 right"');
    expect(html).not.toContain('aria-disabled');
    expect(html).not.toContain('Remove');
  });

  it('says the turn in the caption, and turns the picture by a class at its own shape', () => {
    expect(html).toContain('Page 3, turned right</div>');
    expect(html).toContain('Page 2, turned half round</div>');
    expect(html).toContain('Page 1</div>');
    expect(html).toMatch(/src="blob:http:\/\/localhost\/3"/);
    expect(html).toMatch(/class="[^"]*turn1[^"]*" src="blob:http:\/\/localhost\/3"/);
    expect(html).toMatch(/class="[^"]*turn2[^"]*" src="blob:http:\/\/localhost\/2"/);
    expect(html).not.toMatch(/style="[^"]*rotate/);
  });
});

describe('PageGrid chunks redraw when an item changes', () => {
  const item: GridItem = { id: 'p1', title: 'Page 1', detail: '', thumbnail: 'blob:http://localhost/1' };

  it('sees two items with the same fields as the same', () => {
    expect(sameItem(item, { ...item })).toBe(true);
  });

  it('sees a new thumbnail, title or detail as a change', () => {
    expect(sameItem(item, { ...item, thumbnail: 'blob:http://localhost/2' })).toBe(false);
    expect(sameItem(item, { ...item, title: 'Page 2' })).toBe(false);
    expect(sameItem(item, { ...item, detail: 'Getting ready' })).toBe(false);
    expect(sameItem({ id: 'p1', title: 'Page 1', detail: '' }, item)).toBe(false);
  });

  it('compares every field, so a field added to GridItem later is never missed', () => {
    const later = { ...item, caption: 'turned right' } as GridItem;
    expect(sameItem(later, { ...later, caption: 'turned left' } as GridItem)).toBe(false);
    expect(sameItem(item, later)).toBe(false);
  });
});

describe('PageGrid with a toggle on each page', () => {
  const pages = Array.from({ length: 3 }, (_, index) => ({ id: `f1:${index + 1}`, title: `Page ${index + 1}`, detail: '' }));
  const toggle = {
    label: 'Cut after',
    name: (title: string) => `Cut after ${title.toLowerCase()}`,
    pressed: new Set(['f1:1']),
    skip: new Set(['f1:3']),
    drawsCut: true,
    onToggle: noop,
  };
  const html = renderToStaticMarkup(<PageGrid items={pages} onMove={noop} onRemove={noop} controls={false} layout="grid" toggle={toggle} />);

  it('gives each page but the skipped one a real button, named for its page, marked pressed or not', () => {
    expect(html.match(/<button/g)).toHaveLength(2);
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*aria-label="Cut after page 1"[^>]*>Cut after<\/button>/);
    expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*aria-label="Cut after page 2"[^>]*>Cut after<\/button>/);
    expect(html).not.toContain('Cut after page 3');
  });

  it('draws a cut line only for a toggle kind that draws one', () => {
    const take = renderToStaticMarkup(<PageGrid items={pages} onMove={noop} onRemove={noop} controls={false} layout="grid" toggle={{ ...toggle, drawsCut: false }} />);
    expect(take).not.toMatch(/<li[^>]*class="[^"]*cut/);
    expect(take).toMatch(/aria-pressed="true"/);
  });

  it('marks the cell with a cut, and lets a page with no toggle take focus from code only', () => {
    expect(html.match(/<li[^>]*class="[^"]*cut/g)).toHaveLength(1);
    expect(html).toMatch(/<li[^>]*tabindex="-1"[^>]*data-id="f1:3"|<li[^>]*data-id="f1:3"[^>]*tabindex="-1"/);
    expect(html).not.toMatch(/<li[^>]*data-id="f1:1"[^>]*tabindex/);
  });
});

describe('PasswordField', () => {
  const html = renderToStaticMarkup(<PasswordField fileName="secret.pdf" onSubmit={noop} onLeaveOut={noop} />);

  it('has a labelled password field that names the file, and the note', () => {
    expect(html).toMatch(/<label for="([^"]+)">Password for secret.pdf<\/label><input id="\1" type="password"/);
    expect(html).toContain('The password stays in your browser. It is not sent anywhere.');
  });

  it('sits in no form and has no name, so it can never be sent to an address', () => {
    expect(html).not.toContain('<form');
    expect(html).not.toContain('name=');
  });

  it("starts its note with the shared sentence, so both password fields say it in the same words", () => {
    expect(passwordStaysSentence).toBe('The password stays in your browser.');
    expect(html).toContain(`>${passwordStaysSentence} It is not sent anywhere.</p>`);
    expect(html).toMatch(/autocomplete="off"/i);
  });

  it('ties a wrong-password message to the field', () => {
    const wrong = renderToStaticMarkup(<PasswordField fileName="secret.pdf" error="That password did not open the file." onSubmit={noop} onLeaveOut={noop} />);
    const describedBy = wrong.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(wrong).toContain('aria-invalid="true"');
    expect(wrong).toMatch(new RegExp(`<p id="${describedBy}"[^>]*><strong[^>]*>That password did not open the file. </strong>`));
  });
});

describe('Result', () => {
  const html = renderToStaticMarkup(
    <Result heading="Your merged file is ready" file={{ name: 'report-merged.pdf', detail: '11.6 MB, 120 pages', href: 'blob:abc' }} notes={['Bookmarks come from the first file only.']} onStartAgain={noop} />,
  );

  it('offers the file under its name, and starts nothing by itself', () => {
    expect(html).toContain('<a class="button ');
    expect(html).toContain('href="blob:abc" download="report-merged.pdf">Download</a>');
    expect(html).toContain('11.6 MB, 120 pages');
  });

  it('has a heading focus can move to, the notes and Start again', () => {
    expect(html).toContain('<h2 tabindex="-1"');
    expect(html).toContain('Bookmarks come from the first file only.');
    expect(html).toContain('>Start again</button>');
  });

  it('shows "was" and the old size when given them', () => {
    const was = renderToStaticMarkup(
      <Result heading="Your compressed file is ready" file={{ name: 'report-compressed.pdf', detail: '4.2 MB, was 11.8 MB, 64 pages', href: 'blob:abc' }} notes={[]} onStartAgain={noop} />,
    );
    expect(was).toContain('4.2 MB, was 11.8 MB, 64 pages');
  });

  it('with no new file: the sentence and its advice tied to the heading, Start again, and no Download', () => {
    const none = renderToStaticMarkup(
      <Result
        heading="This file could not be made smaller."
        advice="It may already be compressed, or its pictures are of a kind this tool leaves alone. The questions below say more."
        notes={['Pictures that were made smaller can look slightly less sharp up close.']}
        onStartAgain={noop}
      />,
    );
    const describedBy = none.match(/<h2 [^>]*aria-describedby="([^"]+)"/)?.[1];
    expect(describedBy).toBeTruthy();
    expect(none).toContain('tabindex="-1"');
    expect(none).toMatch(new RegExp(`<p id="${describedBy}"[^>]*>It may already be compressed`));
    expect(none).not.toContain('Download');
    expect(none).not.toContain('<a ');
    // The notes are about a new file, so none is shown.
    expect(none).not.toContain('less sharp');
    expect(none).toContain('>Start again</button>');
  });

  it('with no new file: a sentence after the advice, tied to the heading after the advice (bound-stream-unpacking, stage 2)', () => {
    const kept = 'Some parts of this file were left as they were, because compressing them again would take too long.';
    const none = renderToStaticMarkup(
      <Result heading="This file could not be made smaller." advice="It may already be compressed." notes={['less sharp']} afterAdvice={kept} onStartAgain={noop} />,
    );
    const describedBy = none.match(/<h2 [^>]*aria-describedby="([^"]+)"/)?.[1];
    const [adviceId, keptId, ...rest] = describedBy?.split(' ') ?? [];
    expect(rest).toEqual([]);
    expect(keptId).toBeDefined();
    expect(keptId).not.toBe(adviceId);
    expect(none).toMatch(new RegExp(`<p id="${adviceId}"[^>]*>It may already be compressed\\.</p><p id="${keptId}"[^>]*>${kept}</p>`));
    // With no advice, the sentence alone describes the heading.
    const alone = renderToStaticMarkup(<Result heading="This file could not be made smaller." notes={[]} afterAdvice={kept} onStartAgain={noop} />);
    const aloneId = alone.match(/<h2 [^>]*aria-describedby="([^"]+)"/)?.[1];
    expect(alone).toMatch(new RegExp(`<p id="${aloneId}"[^>]*>${kept}</p>`));
    expect(none).not.toContain('less sharp');
    // With a file, it is not shown: the note goes among the file's notes.
    const withFile = renderToStaticMarkup(
      <Result heading="Done" file={{ name: 'a.pdf', detail: '1 KB', href: 'blob:x' }} notes={[]} afterAdvice={kept} onStartAgain={noop} />,
    );
    expect(withFile).not.toContain('left as they were');
  });
});

describe('ProgressBar and Notice', () => {
  it('reports progress in whole percent, kept between 0 and 100', () => {
    expect(renderToStaticMarkup(<ProgressBar fraction={0.4} label="Merging" />)).toContain('aria-valuenow="40"');
    expect(renderToStaticMarkup(<ProgressBar fraction={3} label="Merging" />)).toContain('aria-valuenow="100"');
    expect(renderToStaticMarkup(<ProgressBar fraction={-1} label="Merging" />)).toContain('aria-valuenow="0"');
  });

  it('gives a notice a heading focus can move to, and announces nothing by itself', () => {
    const html = renderToStaticMarkup(<Notice heading="appendix.pdf is damaged and cannot be read." />);
    expect(html).toContain('<h2 tabindex="-1"');
    expect(html).not.toMatch(/role="(alert|status)"/);
  });
});

describe('ChoiceGroup, a choice of a test entry', () => {
  const option = {
    kind: 'choice' as const,
    key: 'position',
    legend: 'Where the numbers go',
    choices: [
      { value: 'bottom-centre', label: 'Bottom, in the middle' },
      { value: 'bottom-right', label: 'Bottom right' },
      { value: 'top-right', label: 'Top right' },
    ],
    initial: 'bottom-centre',
  };
  const html = renderToStaticMarkup(<ChoiceGroup option={option} value="bottom-right" name="r1-position" onChoose={noop} />);

  it('is a fieldset named by its legend, with no ARIA role added', () => {
    expect(html).toMatch(/^<fieldset class="[^"]*choiceGroup[^"]*"><legend class="[^"]*legend[^"]*">Where the numbers go<\/legend>/);
    expect(html).not.toContain('role=');
    expect(html).not.toContain('aria-');
  });

  it('gives each value one native radio button in its own label, sharing one name, in order', () => {
    expect(html.match(/<label class="[^"]*choice[^"]*"><input type="radio" name="r1-position"( checked="")? value="[a-z-]+"\/><span>[^<]+<\/span><\/label>/g)).toHaveLength(3);
    expect(html.indexOf('Bottom, in the middle')).toBeLessThan(html.indexOf('Bottom right'));
    expect(html.indexOf('Bottom right')).toBeLessThan(html.indexOf('Top right'));
  });

  it('shows the chosen value checked, and only that one', () => {
    expect(html.match(/checked=""/g)).toHaveLength(1);
    expect(html).toMatch(/checked="" value="bottom-right"/);
  });

  it('says the value chosen when a radio button changes, and puts the focus ref on the chosen one only', () => {
    const chosen: string[] = [];
    const ref = { current: null };
    const group = ChoiceGroup({ option, value: 'bottom-centre', name: 'r1-position', onChoose: (value) => chosen.push(value), chosenRef: ref });
    const labels = (group.props as { children: ReactElement[] }).children[1] as unknown as ReactElement<{ children: ReactElement[] }>[];
    const inputs = labels.map((label) => label.props.children[0] as ReactElement<{ onChange(): void; value: string }>);
    inputs[2]!.props.onChange();
    inputs[0]!.props.onChange();
    expect(chosen).toEqual(['top-right', 'bottom-centre']);
    expect(inputs.map((input) => (input as unknown as { props: { ref?: unknown } }).props.ref)).toEqual([ref, undefined, undefined]);
  });
});

describe("ChoiceGroup with Add page numbers' entry", async () => {
  const { tools } = await import('../../src/tools/registry');
  const { chosenValue } = await import('../../src/widget/options');
  const option = tools.find((tool) => tool.id === 'add-page-numbers')!.widget!.options![0]!;
  // An option is now a choice or a text; Add page numbers' first option is a choice.
  if (option.kind !== 'choice') throw new Error('Add page numbers lists a choice first');
  // As the workspace draws it before anything is chosen: the option's starting value.
  const html = renderToStaticMarkup(<ChoiceGroup option={option} value={chosenValue(option, {})} name="r2-position" onChoose={noop} />);

  it('is named "Where the numbers go", with its six places in order, and "Bottom centre" chosen', () => {
    expect(html).toContain('<legend class="');
    expect(html).toContain('>Where the numbers go</legend>');
    const labels = [...html.matchAll(/<span>([^<]+)<\/span>/g)].map((match) => match[1]);
    expect(labels).toEqual(['Bottom left', 'Bottom centre', 'Bottom right', 'Top left', 'Top centre', 'Top right']);
    expect(html.match(/type="radio" name="r2-position"/g)).toHaveLength(6);
    expect(html.match(/checked=""/g)).toHaveLength(1);
    expect(html).toMatch(/checked="" value="bottom-centre"/);
  });
});

describe('TextField, a text of a test entry', () => {
  const option = {
    kind: 'text' as const,
    key: 'text',
    label: 'Watermark text',
    hint: 'Up to 50 characters, on one line. Use letters from English and other Western European languages, numbers and common marks.',
    emptySentence: 'Type the watermark text first.',
  };
  const html = renderToStaticMarkup(<TextField option={option} id="r3-text" raw="Draft" onType={noop} onEnter={noop} />);
  const sentence = 'Ł and ź cannot be used.';
  const wrong = renderToStaticMarkup(<TextField option={option} id="r3-text" raw="Łódź" error={sentence} onType={noop} onEnter={noop} />);
  const input = (markup: string) => markup.match(/<input [^>]*\/>/)?.[0] ?? '';

  it("uses the site's field style, with a visible label tied to the field", () => {
    expect(html).toMatch(/^<div class="field field-short [^"]+"><label for="r3-text">Watermark text<\/label><input /);
    expect(input(html)).toContain('id="r3-text"');
  });

  it('is one line of text with no name, no form, no length cap, no form memory and no spell checking, and labels Enter "Go"', () => {
    const field = input(html);
    expect(field).toContain('type="text"');
    // HTML attribute names are read without regard to case; React writes these in camel case.
    expect(field).toMatch(/\sautocomplete="off"/i);
    expect(field).toMatch(/\sspellcheck="false"/i);
    expect(field).toMatch(/\senterkeyhint="go"/i);
    expect(field).toContain('value="Draft"');
    expect(field).not.toMatch(/\sname=/);
    expect(field).not.toMatch(/maxlength/i);
    expect(html).not.toContain('<form');
  });

  it('with nothing wrong: no sentence, not invalid, and the hint read with the field', () => {
    expect(input(html)).not.toContain('aria-invalid');
    expect(input(html)).toContain('aria-describedby="r3-text-hint"');
    expect(html).not.toContain(errorId('r3-text'));
    expect(html).toMatch(/<\/label><input [^>]*\/><p id="r3-text-hint" class="[^"]+">Up to 50 characters/);
  });

  it('with something wrong: the sentence between the label and the field, invalid, and read before the hint', () => {
    expect(errorId('r3-text')).toBe('r3-text-error');
    expect(wrong).toMatch(/<\/label><p id="r3-text-error" class="[^"]+">Ł and ź cannot be used\.<\/p><input /);
    expect(input(wrong)).toContain('aria-invalid="true"');
    expect(input(wrong)).toContain('aria-describedby="r3-text-error r3-text-hint"');
    expect(wrong.indexOf('r3-text-error')).toBeLessThan(wrong.indexOf('<input'));
    expect(wrong.indexOf('id="r3-text-hint"')).toBeGreaterThan(wrong.indexOf('<input'));
  });

  it('passes on what is typed, does what the main button does on Enter only, and puts the focus ref on the field', () => {
    const typed: string[] = [];
    let entered = 0;
    const ref = { current: null };
    const field = TextField({ option, id: 'r3-text', raw: '', onType: (value) => typed.push(value), onEnter: () => (entered += 1), focusRef: ref });
    const children = (field.props as { children: (ReactElement | null)[] }).children;
    const inputs = children.filter((child): child is ReactElement => child !== null && child.type === 'input');
    expect(inputs).toHaveLength(1);
    const props = inputs[0]?.props as {
      onChange(event: { currentTarget: { value: string } }): void;
      onKeyDown(event: { key: string; keyCode?: number; nativeEvent: { isComposing: boolean }; preventDefault(): void }): void;
    };
    expect((inputs[0] as unknown as { props: { ref?: unknown } }).props.ref).toBe(ref);
    props.onChange({ currentTarget: { value: ' Draft copy ' } });
    expect(typed).toEqual([' Draft copy ']);
    let prevented = 0;
    const prevent = () => (prevented += 1);
    props.onKeyDown({ key: 'a', nativeEvent: { isComposing: false }, preventDefault: prevent });
    expect([entered, prevented]).toEqual([0, 0]);
    // The Enter that confirms an input method's or a phone keyboard's word does nothing here.
    props.onKeyDown({ key: 'Enter', nativeEvent: { isComposing: true }, preventDefault: prevent });
    props.onKeyDown({ key: 'Enter', keyCode: 229, nativeEvent: { isComposing: false }, preventDefault: prevent });
    expect([entered, prevented]).toEqual([0, 0]);
    props.onKeyDown({ key: 'Enter', keyCode: 13, nativeEvent: { isComposing: false }, preventDefault: prevent });
    expect([entered, prevented]).toEqual([1, 1]);
  });
});

describe("TextField with Watermark's entry", async () => {
  const { tools } = await import('../../src/tools/registry');
  const { optionsHold, optionsToSend } = await import('../../src/widget/options');
  const widget = tools.find((tool) => tool.id === 'watermark-pdf')!.widget!;
  const option = widget.options![0]!;
  if (option.kind !== 'text') throw new Error('Watermark lists a text first');
  // As the workspace draws it once the file is read: empty.
  const html = renderToStaticMarkup(<TextField option={option} id="r4-text" raw="" onType={noop} onEnter={noop} />);
  const field = html.match(/<input [^>]*\/>/)?.[0] ?? '';

  it('is the only option: "Watermark text", empty, with its hint read with it', () => {
    expect(widget.options).toHaveLength(1);
    expect(option.key).toBe('text');
    expect(html).toContain('<label for="r4-text">Watermark text</label>');
    expect(field).toContain('value=""');
    expect(field).not.toContain('aria-invalid');
    expect(field).toContain('aria-describedby="r4-text-hint"');
    expect(html).toContain('>Up to 50 characters, on one line. Use letters from English and other Western European languages, numbers and common marks.</p>');
  });

  it('holds the main button back while empty or only spaces, with "Type the watermark text first.", and sends nothing then', () => {
    for (const raw of [undefined, '', '   ']) {
      const choices: Record<string, string> = raw === undefined ? {} : { text: raw };
      expect(optionsHold('watermark-pdf', widget.options, choices)).toEqual({ key: 'text', kind: 'empty', sentence: 'Type the watermark text first.' });
    }
    expect(optionsHold('watermark-pdf', widget.options, { text: 'Draft for review' })).toBeNull();
    expect(optionsToSend(widget.options, { text: 'Draft for review' })).toEqual({ text: 'Draft for review' });
  });

  it('refuses "मसौदा", "Łódź" and 63 characters with their sentences, and takes "Brouillon – à relire"', () => {
    expect(optionsHold('watermark-pdf', widget.options, { text: 'मसौदा' })).toEqual({ key: 'text', kind: 'characters', sentence: 'Some characters cannot be used.' });
    expect(optionsHold('watermark-pdf', widget.options, { text: 'Łódź' })).toEqual({ key: 'text', kind: 'characters', sentence: 'Ł and ź cannot be used.' });
    expect(optionsHold('watermark-pdf', widget.options, { text: 'x'.repeat(63) })).toEqual({ key: 'text', kind: 'too-long', sentence: 'This text has 63 characters. Use 50 or fewer.' });
    expect(optionsHold('watermark-pdf', widget.options, { text: 'Brouillon – à relire' })).toBeNull();
  });
});

describe('Enter in a typed field (TextField and PasswordField)', async () => {
  const { pressesButton } = await import('../../src/widget/keys');

  it('presses the button on Enter, but not on the Enter that confirms a composed word, or another key', () => {
    expect(pressesButton({ key: 'Enter', keyCode: 13, nativeEvent: { isComposing: false } })).toBe(true);
    expect(pressesButton({ key: 'Enter', nativeEvent: { isComposing: true } })).toBe(false);
    expect(pressesButton({ key: 'Enter', keyCode: 229, nativeEvent: { isComposing: false } })).toBe(false);
    expect(pressesButton({ key: 'Process', keyCode: 229 })).toBe(false);
    expect(pressesButton({ key: 'a', keyCode: 65, nativeEvent: { isComposing: false } })).toBe(false);
  });
});

// No render harness (no jsdom): the pad's pointer handlers and effects are not run here. Its rules are
// plain functions (tests/unit/drawing.test.ts); Sign PDF's end-to-end test is the first browser test of the pad.
describe('DrawingPad, a drawing of a test entry', () => {
  const option = {
    kind: 'drawing' as const,
    key: 'drawing',
    label: 'Draw your signature',
    hint: 'Draw with a finger, a mouse or a pen. To use a keyboard, type your name instead.',
    clearLabel: 'Clear the drawing',
    emptySentence: 'Draw your signature first.',
  };
  const rule = { maxLines: 50, maxPoints: 5000 };
  const html = renderToStaticMarkup(<DrawingPad option={option} id="r5-drawing" drawing={[]} rule={rule} onDraw={noop} onClear={noop} />);
  const canvas = html.match(/<canvas [^>]*>/)?.[0] ?? '';
  const button = html.match(/<button [^>]*>[^<]*<\/button>/)?.[0] ?? '';

  it('is the label, the box, the hint and the Clear button, in that order', () => {
    expect(html).toMatch(
      /^<div class="[^"]+"><p id="r5-drawing-label" class="[^"]+">Draw your signature<\/p><canvas [^>]*><\/canvas><p id="r5-drawing-hint" class="[^"]+">Draw with a finger, a mouse or a pen\. To use a keyboard, type your name instead\.<\/p><div class="actions"><button /,
    );
    expect(html).not.toContain('<label');
    expect(html).not.toContain('<form');
  });

  it('names the box by its label and describes it by its hint, as a picture, with no Tab stop', () => {
    expect(canvas).toContain('role="img"');
    expect(canvas).toContain('aria-labelledby="r5-drawing-label"');
    expect(canvas).toContain('aria-describedby="r5-drawing-hint"');
    expect(canvas).not.toMatch(/tabindex/i);
  });

  it('has a Clear button in the tool\'s words, a plain button described by the hint', () => {
    expect(button).toContain('type="button"');
    expect(button).toContain('class="button-secondary"');
    expect(button).toContain('aria-describedby="r5-drawing-hint"');
    expect(button).toMatch(/>Clear the drawing<\/button>$/);
  });

  it('takes touch for itself in its CSS Module: no scroll or zoom, no text selection, no long-press menu, the control edge and 4px corners at 5 to 2, at most 60% of a short screen tall, and the column\'s width where the small viewport unit is missing', () => {
    const css = readFileSync(new URL('../../src/components/DrawingPad/DrawingPad.module.css', import.meta.url), 'utf8');
    const box = css.match(/\.box \{([^}]*)\}/)?.[1] ?? '';
    for (const rule of [
      'touch-action: none;',
      'user-select: none;',
      '-webkit-user-select: none;',
      '-webkit-touch-callout: none;',
      // The column's width, or 150% of the screen's small height, so at 5 to 2 it is never more than 60% of it (a phone turned sideways).
      'width: min(100%, 150svh);',
      'aspect-ratio: 5 / 2;',
      'border: 1px solid var(--control);',
      'border-radius: 4px;',
      'background: transparent;',
      'color: var(--text);',
    ]) {
      expect(box, rule).toContain(rule);
    }
    // A browser without the small viewport unit drops that width, and still gives the box the column's width.
    expect(css.replace(/\/\*[\s\S]*?\*\//g, '')).toMatch(/@supports not \(width: 1svh\) \{\s*\.box \{\s*width: 100%;\s*\}\s*\}/);
    expect(css.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/shadow|gradient|animation|transition/);
  });

  it('never makes a picture or a data address of the canvas, and never writes to storage', () => {
    const source = readFileSync(new URL('../../src/components/DrawingPad/DrawingPad.tsx', import.meta.url), 'utf8');
    const rules = readFileSync(new URL('../../src/widget/drawing.ts', import.meta.url), 'utf8');
    for (const code of [source, rules]) {
      for (const word of ['toDataURL', 'toBlob', 'getImageData', 'convertToBlob', 'transferToImageBitmap', 'localStorage', 'sessionStorage', 'indexedDB', 'console.', 'data:']) {
        expect(code, word).not.toContain(word);
      }
    }
  });

  it('prevents the context menu on the box, and starts, moves and ends lines on pointer events, ended by cancel or lost capture too', () => {
    const source = readFileSync(new URL('../../src/components/DrawingPad/DrawingPad.tsx', import.meta.url), 'utf8');
    for (const wiring of ['onPointerDown={start}', 'onPointerMove={move}', 'onPointerUp={end}', 'onPointerCancel={end}', 'onLostPointerCapture={end}', 'onContextMenu={(event) => event.preventDefault()}']) {
      expect(source, wiring).toContain(wiring);
    }
    expect(source).toContain('setPointerCapture');
    expect(source).toContain('event.isPrimary');
    expect(source).toContain('getCoalescedEvents');
    expect(source).toContain('devicePixelRatio');
    expect(source).toContain('ResizeObserver');
    expect(source).toContain('prefers-color-scheme');
  });
});

describe('PictureField, a picture of a test entry', () => {
  const option = {
    kind: 'picture' as const,
    key: 'picture',
    label: 'Picture of your signature',
    pickLabel: 'Choose a picture',
    againLabel: 'Choose another picture',
    hint: 'A JPG or PNG picture. One over 8 MB or 16 million pixels makes the signed file large.',
    acceptsName: 'a JPG or PNG picture',
    emptySentence: 'Choose a picture of your signature first.',
    overBudgetSentence: "would take too much work to unpack (more than this tool's 512 MB for one picture). Save a copy with fewer pixels.",
  };
  const types = ['image/jpeg', 'image/png'] as const;
  const draw = (more: { picked?: boolean; chosen?: string | null; error?: string | null }) =>
    renderToStaticMarkup(<PictureField option={option} id="r5-picture" types={types} picked={more.picked ?? false} chosen={more.chosen} error={more.error} onPick={noop} />);
  const input = (markup: string) => markup.match(/<input [^>]*\/>/)?.[0] ?? '';
  const before = draw({});
  const reading = draw({ picked: true, chosen: 'signature.png, Getting ready.' });
  const ready = draw({ picked: true, chosen: 'signature.png, 120 KB.' });
  const problems = [
    'notes.png is not a JPG or PNG picture, so it was not used. No picture is chosen.',
    'broken.png is damaged and cannot be read. Choose another picture.',
    'arithmetic.jpg is saved in a way this tool cannot read. Open it in a photo app, save a copy, and choose the copy.',
  ];

  it('before a pick: the label, a secondary button for one picture of the tool types, and the hint, in that order', () => {
    // Not the site's `field` class, whose rules would make the button bold and full width and undo the hidden input's size.
    expect(before).toMatch(/^<div class="[^"]+"><p id="r5-picture-label" class="[^"]+">Picture of your signature<\/p><label class="button-secondary [^"]+"><input /);
    expect(before).not.toMatch(/class="field[ "]/);
    expect(before).toContain('Choose a picture</label>');
    expect(before).toMatch(/<\/label><p id="r5-picture-hint" class="[^"]+">A JPG or PNG picture\./);
    const field = input(before);
    expect(field).toContain('type="file"');
    expect(field).toContain('accept="image/jpeg,image/png"');
    expect(field).not.toContain('multiple');
    expect(field).toContain('id="r5-picture"');
    expect(field).toContain('aria-describedby="r5-picture-label r5-picture-hint"');
  });

  it('while read and once ready: the line naming it, the button "Choose another picture", read in order', () => {
    expect(reading).toContain('<p id="r5-picture-chosen" class="');
    expect(reading).toContain('signature.png, Getting ready.</p>');
    expect(ready).toContain('signature.png, 120 KB.</p>');
    expect(ready).toContain('Choose another picture</label>');
    expect(input(ready)).toContain('aria-describedby="r5-picture-label r5-picture-chosen r5-picture-hint"');
    expect(ready.indexOf('r5-picture-chosen')).toBeLessThan(ready.indexOf('<input'));
  });

  it('after a wrong pick the button reads its first words again, as no picture is chosen', () => {
    const refused = draw({ picked: false, error: problems[0] });
    expect(refused).toContain('Choose a picture</label>');
    expect(draw({ picked: true, error: problems[1] })).toContain('Choose another picture</label>');
  });

  it.each(problems)('with a problem, the sentence between the label and the button, read before the hint: %s', (sentence) => {
    const html = draw({ picked: true, error: sentence });
    expect(pictureErrorId('r5-picture')).toBe('r5-picture-error');
    expect(html).toMatch(/<\/p><p id="r5-picture-error" class="[^"]+">/);
    expect(html).toContain(`${sentence.replaceAll('<', '&lt;')}</p>`);
    expect(html.indexOf('r5-picture-error')).toBeLessThan(html.indexOf('<label'));
    expect(input(html)).toContain('aria-describedby="r5-picture-label r5-picture-error r5-picture-hint"');
    expect(html).not.toContain('r5-picture-chosen');
  });

  it('never shows the picture, and shows a hostile name as text', () => {
    for (const html of [before, reading, ready]) {
      expect(html).not.toContain('<img');
      expect(html).not.toContain('blob:');
      expect(html).not.toContain('<canvas');
    }
    const hostile = draw({ picked: true, chosen: '<img src=x onerror=alert(1)>.png, 1 KB' });
    expect(hostile).not.toContain('<img');
    expect(hostile).toContain('&lt;img src=x onerror=alert(1)&gt;.png, 1 KB');
  });

  it('passes on the one picture chosen, and puts the focus ref on the file input', () => {
    const picked: File[] = [];
    const ref = { current: null };
    const field = PictureField({ option, id: 'r5-picture', types, picked: false, onPick: (file) => picked.push(file), focusRef: ref });
    const children = (field.props as { children: (ReactElement | null)[] }).children;
    const picker = children.find((child): child is ReactElement => child !== null && child.type === FilePicker);
    const props = picker?.props as { onFiles(files: File[]): void; inputRef: unknown; multiple: boolean };
    expect(props.inputRef).toBe(ref);
    expect(props.multiple).toBe(false);
    const one = new File(['x'], 'signature.png');
    props.onFiles([one, new File(['y'], 'other.png')]);
    props.onFiles([]);
    expect(picked).toEqual([one]);
  });

  it('takes its look from its own stylesheet: the label as field labels, the sentence bold in the text colour, a long name wrapping', () => {
    const css = readFileSync(new URL('../../src/components/PictureField/PictureField.module.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.picture\s*{\s*margin-top: 1\.5rem;\s*margin-bottom: 0\.75rem;/);
    expect(css).toMatch(/\.label\s*{[^}]*font-weight: 700;/);
    expect(css).toMatch(/\.error\s*{[^}]*font-weight: 700;[^}]*color: var\(--text\);[^}]*overflow-wrap: anywhere;/);
    expect(css).toMatch(/\.chosen\s*{[^}]*overflow-wrap: anywhere;/);
    expect(css).toMatch(/\.note\s*{[^}]*color: var\(--muted\);/);
    expect(css).not.toMatch(/shadow|gradient|border-radius: (?:[5-9]|\d{2})/);
  });
});

describe("Sign PDF's entry, drawn by ChoiceGroup, TextField, DrawingPad and PictureField", async () => {
  const { tools } = await import('../../src/tools/registry');
  const { chosenValue, optionsHold, optionsToSend, picturesToSend, shownOptions } = await import('../../src/widget/options');
  const { drawingRule, pictureRule } = await import('../../src/widget/option-values');
  const widget = tools.find((tool) => tool.id === 'sign-pdf')!.widget!;
  const options = widget.options!;
  const [source, name, drawing, picture, page, position] = options;
  if (source?.kind !== 'choice' || name?.kind !== 'text' || drawing?.kind !== 'drawing' || picture?.kind !== 'picture' || page?.kind !== 'choice' || position?.kind !== 'choice') {
    throw new Error('Sign PDF lists its six options in the order of the design');
  }

  it('once the file is read: "How to add your signature" with "Type your name" chosen, the field "Your name", "Last page" and "Bottom right"; the pad and the picture field hidden', () => {
    expect(shownOptions(options, {}).map((option) => option.key)).toEqual(['source', 'name', 'page', 'position']);
    const how = renderToStaticMarkup(<ChoiceGroup option={source} value={chosenValue(source, {})} name="r9-source" onChoose={noop} />);
    expect(how).toContain('<legend');
    expect(how).toContain('How to add your signature</legend>');
    expect([...how.matchAll(/<span>([^<]*)<\/span>/g)].map((match) => match[1])).toEqual(['Type your name', 'Draw it', 'Use a picture of it']);
    expect(how).toMatch(/<input type="radio" name="r9-source" checked="" value="type"\/>/);
    const field = renderToStaticMarkup(<TextField option={name} id="r9-name" raw="" onType={noop} onEnter={noop} />);
    expect(field).toContain('<label for="r9-name">Your name</label>');
    expect(field).toContain('>Up to 50 characters, on one line. Use letters from English and other Western European languages, numbers and common marks.</p>');
    for (const [option, chosen, labels] of [
      [page, 'last', ['Last page', 'First page', 'Every page']],
      [position, 'bottom-right', ['Bottom left', 'Bottom centre', 'Bottom right', 'Top left', 'Top centre', 'Top right']],
    ] as const) {
      const html = renderToStaticMarkup(<ChoiceGroup option={option} value={chosenValue(option, {})} name={`r9-${option.key}`} onChoose={noop} />);
      expect(chosenValue(option, {})).toBe(chosen);
      expect([...html.matchAll(/<span>([^<]*)<\/span>/g)].map((match) => match[1])).toEqual(labels);
    }
    expect(renderToStaticMarkup(<ChoiceGroup option={page} value="last" name="r9-page" onChoose={noop} />)).toContain('Which pages to sign</legend>');
    expect(renderToStaticMarkup(<ChoiceGroup option={position} value="bottom-right" name="r9-position" onChoose={noop} />)).toContain('Where on the page</legend>');
  });

  it('the main button waits with each way\'s sentence until the way chosen has a signature, and only that way\'s input is sent', () => {
    const file = new File(['x'], 'qz7sig.png', { type: 'image/png' });
    const ready = { picture: { name: 'qz7sig.png', size: 1, pixels: 1, status: 'ready' as const } };
    expect(optionsHold('sign-pdf', options, {})).toEqual({ key: 'name', kind: 'empty', sentence: 'Type your name first.' });
    expect(optionsHold('sign-pdf', options, { source: 'draw' })).toEqual({ key: 'drawing', kind: 'empty', sentence: 'Draw your signature first.' });
    expect(optionsHold('sign-pdf', options, { source: 'picture' })).toEqual({ key: 'picture', kind: 'empty', sentence: 'Choose a picture of your signature first.' });
    const all = { name: 'Jane Doe', drawing: [[1, 2, 3, 4]] };
    expect(optionsHold('sign-pdf', options, all)).toBeNull();
    expect(optionsHold('sign-pdf', options, { ...all, source: 'draw' })).toBeNull();
    expect(optionsHold('sign-pdf', options, { ...all, source: 'picture' }, { pictures: ready })).toBeNull();
    expect(optionsToSend(options, all)).toEqual({ source: 'type', name: 'Jane Doe', page: 'last', position: 'bottom-right' });
    expect(optionsToSend(options, { ...all, source: 'draw' })).toEqual({ source: 'draw', drawing: [[1, 2, 3, 4]], page: 'last', position: 'bottom-right' });
    expect(optionsToSend(options, { ...all, source: 'picture' })).toEqual({ source: 'picture', page: 'last', position: 'bottom-right' });
    const held = new Map([['picture', file]]);
    expect(picturesToSend(options, { source: 'picture' }, ready, held)).toEqual({ picture: file });
    expect(picturesToSend(options, { source: 'type' }, ready, held)).toEqual({});
    // A refused letter names it, followed by the tool's way forward.
    expect(optionsHold('sign-pdf', options, { name: 'Łukasz' })?.sentence).toBe('Ł cannot be used. To use other letters, choose “Draw it” or “Use a picture of it” above.');
  });

  it('the pad: "Draw your signature", its hint naming typing as the keyboard way, and "Clear the drawing"; the picture field: its label, button and hint', () => {
    const pad = renderToStaticMarkup(<DrawingPad option={drawing} id="r9-drawing" drawing={[]} rule={drawingRule('sign-pdf', 'drawing')!} onDraw={noop} onClear={noop} />);
    expect(pad).toContain('>Draw your signature</p>');
    expect(pad).toContain('>Use a finger, a mouse or a pen in the box. To use a keyboard, choose “Type your name” above.</p>');
    expect(pad).toContain('>Clear the drawing</button>');
    const field = renderToStaticMarkup(<PictureField option={picture} id="r9-picture" types={pictureRule('sign-pdf', 'picture')!.types} picked={false} onPick={noop} />);
    expect(field).toContain('>Picture of your signature</p>');
    expect(field).toContain('Choose a picture');
    expect(field).toContain('accept="image/jpeg,image/png"');
    expect(field).toContain('>A JPG or PNG picture. One over 8 MB or 16 million pixels makes the signed file large. A very large PNG may be turned away. A picture with a see-through background works best.</p>');
    expect(field).not.toContain('<img');
  });
});

describe('NewPasswordField, a new password of a test entry', () => {
  const option = {
    kind: 'new-password' as const,
    key: 'newPassword',
    label: 'New password',
    againLabel: 'Type the new password again',
    hint: 'Up to 127 characters. Use English letters without accents, numbers, spaces and marks such as @, # and -.',
    emptySentence: 'Type a password first.',
    againSentence: 'Type the password again to check it.',
  };
  const html = renderToStaticMarkup(<NewPasswordField option={option} id="r5-pw" first="open" again="op" onType={noop} onEnter={noop} onFirstBlur={noop} />);
  const inputs = (markup: string) => markup.match(/<input [^>]*\/>/g) ?? [];
  const characters = 'Some characters cannot be used. Use only the characters listed under the box.';
  const mismatch = 'The two passwords are not the same. Type the password again in this box.';
  const firstWrong = renderToStaticMarkup(<NewPasswordField option={option} id="r5-pw" first="café" again="" firstError={characters} onType={noop} onEnter={noop} onFirstBlur={noop} />);
  const againWrong = renderToStaticMarkup(<NewPasswordField option={option} id="r5-pw" first="open" again="opex" againError={mismatch} onType={noop} onEnter={noop} onFirstBlur={noop} />);

  it('is two labelled fields, one under the other, in the site field style', () => {
    expect(html).toMatch(/<div class="field field-short"><label for="r5-pw">New password<\/label><input /);
    expect(html).toMatch(/<div class="field field-short [^"]+"><label for="r5-pw-again">Type the new password again<\/label><input /);
    expect(againPasswordId('r5-pw')).toBe('r5-pw-again');
    expect(inputs(html)).toHaveLength(2);
    expect(inputs(html)[0]).toContain('id="r5-pw"');
    expect(inputs(html)[1]).toContain('id="r5-pw-again"');
  });

  it('keeps both hidden, for a password being set, with no name, no form and no length cap, and labels Enter "Next" then "Go"', () => {
    for (const field of inputs(html)) {
      expect(field).toContain('type="password"');
      expect(field).toMatch(/\sautocomplete="new-password"/i);
      expect(field).not.toMatch(/\sname=/);
      expect(field).not.toMatch(/maxlength/i);
    }
    expect(inputs(html)[0]).toMatch(/\senterkeyhint="next"/i);
    expect(inputs(html)[1]).toMatch(/\senterkeyhint="go"/i);
    expect(html).not.toContain('<form');
  });

  it('never writes what is typed into a value attribute: both fields are uncontrolled', () => {
    for (const markup of [html, firstWrong, againWrong]) {
      for (const field of inputs(markup)) expect(field).not.toMatch(/\svalue=/);
      for (const typed of ['open', 'op', 'café', 'opex']) expect(markup).not.toContain(`"${typed}"`);
    }
  });

  it('puts only the hint under the first field, the shared note as its own paragraph after the second, and reads both with the first', () => {
    expect(passwordNoteId('r5-pw')).toBe('r5-pw-note');
    expect(inputs(html)[0]).toContain('aria-describedby="r5-pw-hint r5-pw-note"');
    expect(inputs(html)[1]).not.toContain('aria-describedby');
    const hint = html.match(/<p id="r5-pw-hint" class="[^"]+">([^<]*)<\/p>/)?.[1] ?? '';
    expect(hint).toBe(option.hint);
    const note = html.match(/<p id="r5-pw-note" class="[^"]+">([^<]*)<\/p>/)?.[1] ?? '';
    expect(note).toBe(`${passwordStaysSentence} ${newPasswordSavingNote}`);
    // In order: the first field, its hint, the second field, the note; nothing else between the two fields.
    expect(html.indexOf('id="r5-pw-hint"')).toBeGreaterThan(html.indexOf('id="r5-pw"'));
    expect(html.indexOf('id="r5-pw-hint"')).toBeLessThan(html.indexOf('id="r5-pw-again"'));
    expect(html.indexOf('id="r5-pw-note"')).toBeGreaterThan(html.indexOf('id="r5-pw-again"'));
    expect(html).toMatch(/<p id="r5-pw-hint" class="[^"]+">[^<]*<\/p><\/div><div class="field field-short [^"]+"><label for="r5-pw-again">/);
    expect(html).toMatch(/<input [^>]*id="r5-pw-again"[^>]*\/><\/div><p id="r5-pw-note" class="[^"]+">[^<]*<\/p><\/div>$/);
  });

  it("says the browser may offer to save or suggest it and copy it to the browser account, and never that it goes nowhere", () => {
    expect(newPasswordSavingNote).toBe(
      'This site does not send it anywhere. Your browser may offer to save it or to suggest one. A saved password is kept by your browser and may be copied to your browser account.',
    );
    expect(html).toContain(passwordStaysSentence);
    expect(html).toContain('offer to save it or to suggest one');
    expect(html).toContain('browser account');
    expect(html).not.toContain('It is not sent anywhere');
  });

  it('with nothing wrong: no sentence and neither field invalid', () => {
    expect(html).not.toContain('aria-invalid');
    expect(html).not.toContain(firstPasswordErrorId('r5-pw'));
    expect(html).not.toContain(againPasswordErrorId('r5-pw'));
  });

  it("with the first field wrong: its sentence between its label and the field, invalid, read before the hint, and nothing typed in it", () => {
    expect(firstPasswordErrorId('r5-pw')).toBe('r5-pw-error');
    expect(firstWrong).toMatch(/<label for="r5-pw">New password<\/label><p id="r5-pw-error" class="[^"]+">Some characters cannot be used\. Use only the characters listed under the box\.<\/p><input /);
    expect(inputs(firstWrong)[0]).toContain('aria-invalid="true"');
    expect(inputs(firstWrong)[0]).toContain('aria-describedby="r5-pw-error r5-pw-hint r5-pw-note"');
    expect(inputs(firstWrong)[1]).not.toContain('aria-invalid');
    expect(firstWrong).not.toContain('café');
  });

  it('with the two different: the sentence on the second field, between its label and the field, invalid', () => {
    expect(againPasswordErrorId('r5-pw')).toBe('r5-pw-again-error');
    expect(againWrong).toMatch(/<label for="r5-pw-again">Type the new password again<\/label><p id="r5-pw-again-error" class="[^"]+">The two passwords are not the same\. Type the password again in this box\.<\/p><input /);
    expect(inputs(againWrong)[1]).toContain('aria-invalid="true"');
    expect(inputs(againWrong)[1]).toContain('aria-describedby="r5-pw-again-error"');
    expect(inputs(againWrong)[0]).not.toContain('aria-invalid');
    expect(inputs(againWrong)[0]).toContain('aria-describedby="r5-pw-hint r5-pw-note"');
  });

  it('passes on what is typed with its field, does what the main button does on Enter only, tells of leaving the first field, and puts the focus ref on it', () => {
    const typed: [string, string][] = [];
    const entered: string[] = [];
    let blurred = 0;
    const ref = { current: null };
    const element = NewPasswordField({
      option,
      id: 'r5-pw',
      first: '',
      again: '',
      onType: (field, value) => typed.push([field, value]),
      onEnter: (field) => entered.push(field),
      onFirstBlur: () => (blurred += 1),
      focusRef: ref,
    });
    const fields = (element.props as { children: ReactElement[] }).children;
    const inputOf = (field: ReactElement) =>
      ((field.props as { children: (ReactElement | null)[] }).children.find((child) => child !== null && child.type === 'input') as ReactElement & {
        props: {
          ref?: unknown;
          onChange(event: { currentTarget: { value: string } }): void;
          onKeyDown(event: { key: string; keyCode?: number; nativeEvent: { isComposing: boolean }; preventDefault(): void }): void;
          onBlur?(): void;
        };
      });
    const first = inputOf(fields[0]!);
    const again = inputOf(fields[1]!);
    // The focus ref is handed the first field by its callback ref; the second has its own and no focus ref.
    const node = { value: '' } as HTMLInputElement;
    (first.props.ref as (node: HTMLInputElement | null) => void)(node);
    expect(ref.current).toBe(node);
    (again.props.ref as (node: HTMLInputElement | null) => void)({ value: '' } as HTMLInputElement);
    expect(ref.current).toBe(node);
    for (const input of [first, again]) expect(input.props).not.toHaveProperty('value');
    for (const input of [first, again]) expect(input.props).not.toHaveProperty('defaultValue');
    first.props.onChange({ currentTarget: { value: 'open ' } });
    again.props.onChange({ currentTarget: { value: 'op' } });
    expect(typed).toEqual([
      ['first', 'open '],
      ['again', 'op'],
    ]);
    let prevented = 0;
    const prevent = () => (prevented += 1);
    first.props.onKeyDown({ key: 'a', nativeEvent: { isComposing: false }, preventDefault: prevent });
    first.props.onKeyDown({ key: 'Enter', nativeEvent: { isComposing: true }, preventDefault: prevent });
    again.props.onKeyDown({ key: 'Enter', keyCode: 229, nativeEvent: { isComposing: false }, preventDefault: prevent });
    expect([entered, prevented]).toEqual([[], 0]);
    first.props.onKeyDown({ key: 'Enter', keyCode: 13, nativeEvent: { isComposing: false }, preventDefault: prevent });
    again.props.onKeyDown({ key: 'Enter', keyCode: 13, nativeEvent: { isComposing: false }, preventDefault: prevent });
    expect([entered, prevented]).toEqual([['first', 'again'], 2]);
    first.props.onBlur?.();
    expect(blurred).toBe(1);
    expect(again.props.onBlur).toBeUndefined();
  });
});

describe("NewPasswordField with Protect's entry", async () => {
  const { tools } = await import('../../src/tools/registry');
  const { optionsHold, optionsToSend } = await import('../../src/widget/options');
  const widget = tools.find((tool) => tool.id === 'protect-pdf')!.widget!;
  const option = widget.options![0]!;
  if (option.kind !== 'new-password') throw new Error('Protect lists a new password first');
  // As the workspace draws it once the file is read: both fields empty.
  const html = renderToStaticMarkup(<NewPasswordField option={option} id="r7-pw" first="" again="" onType={noop} onEnter={noop} onFirstBlur={noop} />);
  const hint = 'If you forget this password, no one can open the file or get it back. A short password is easy to guess. Up to 127 characters. Use English letters without accents, numbers, spaces and marks such as @, # and -.';

  it('is the only option: "New password" and "Type the new password again", empty, the hint under the first and the note under the second', () => {
    expect(widget.options).toHaveLength(1);
    expect(option.key).toBe('newPassword');
    expect(html).toContain('<label for="r7-pw">New password</label>');
    expect(html).toContain('<label for="r7-pw-again">Type the new password again</label>');
    expect(html).not.toMatch(/\svalue=/);
    expect(html).toContain(`<p id="r7-pw-hint" class="${html.match(/<p id="r7-pw-hint" class="([^"]+)"/)?.[1]}">${hint.replaceAll('&', '&amp;')}</p>`);
    expect(html.indexOf('id="r7-pw-note"')).toBeGreaterThan(html.indexOf('id="r7-pw-again"'));
    expect(html).toContain(`${passwordStaysSentence} ${newPasswordSavingNote}`);
  });

  it('holds the main button with "Type a password first." while empty, then the second sentence, then works and sends the first field only', () => {
    const held = (first: string, again: string) => ({ newPasswords: { newPassword: { first, again } } });
    expect(optionsHold('protect-pdf', widget.options, {}, held('', ''))).toEqual({ key: 'newPassword', kind: 'empty', sentence: 'Type a password first.', field: 'first' });
    expect(optionsHold('protect-pdf', widget.options, {}, held('Kv4 #%@ wq9', ''))?.sentence).toBe('Type the password again to check it.');
    expect(optionsHold('protect-pdf', widget.options, {}, held('Kv4 #%@ wq9', 'Kv4 #%@ wq9'))).toBeNull();
    expect(optionsToSend(widget.options, {}, held('Kv4 #%@ wq9', 'Kv4 #%@ wq9'))).toEqual({ newPassword: 'Kv4 #%@ wq9' });
    expect(optionsHold('protect-pdf', widget.options, {}, held('x'.repeat(128), ''))?.sentence).toBe('This password is too long. Use 127 characters or fewer.');
    expect(optionsHold('protect-pdf', widget.options, {}, held('café', ''))?.kind).toBe('characters');
  });
});

describe('the held value of an uncontrolled password field', () => {
  const option = {
    kind: 'new-password' as const,
    key: 'newPassword',
    label: 'New password',
    againLabel: 'Type the new password again',
    hint: 'Up to 127 characters.',
    emptySentence: 'Type a password first.',
    againSentence: 'Type the password again to check it.',
  };
  const refsOf = (first: string, again: string) => {
    const element = NewPasswordField({ option, id: 'r6-pw', first, again, onType: noop, onEnter: noop, onFirstBlur: noop });
    // The two fields' boxes; the shared note after them is a paragraph.
    const fields = (element.props as { children: ReactElement[] }).children.slice(0, 2);
    return fields.map(
      (field) =>
        ((field.props as { children: (ReactElement | null)[] }).children.find((child) => child !== null && child.type === 'input') as ReactElement & {
          props: { ref: (node: HTMLInputElement | null) => void };
        }).props.ref,
    );
  };

  it('leaves the field alone while what it shows is what is held, as when typing', () => {
    const node = { value: 'open ses' } as HTMLInputElement;
    let writes = 0;
    const watched = new Proxy(node, { set: (target, key, value) => ((writes += 1), Reflect.set(target, key, value)) });
    refsOf('open ses', '')[0]!(watched);
    expect(writes).toBe(0);
    expect(node.value).toBe('open ses');
  });

  it('empties both fields when the password is forgotten', () => {
    const first = { value: 'open sesame' } as HTMLInputElement;
    const again = { value: 'open sesame' } as HTMLInputElement;
    const [firstRef, againRef] = refsOf('', '');
    firstRef!(first);
    againRef!(again);
    expect([first.value, again.value]).toEqual(['', '']);
  });

  it('shows what is held when the field is drawn again, as after Cancel, and hands the field to an object or function ref', () => {
    const node = { value: '' } as HTMLInputElement;
    const object: { current: HTMLInputElement | null } = { current: null };
    heldValue('kept', object)(node);
    expect(node.value).toBe('kept');
    expect(object.current).toBe(node);
    const seen: (HTMLInputElement | null)[] = [];
    heldValue('kept', (each) => void seen.push(each))(null);
    expect(seen).toEqual([null]);
  });
});

describe('PasswordField is uncontrolled', () => {
  it('writes no value attribute, so a typed password is never in the markup', () => {
    const html = renderToStaticMarkup(<PasswordField fileName="secret.pdf" onSubmit={noop} onLeaveOut={noop} />);
    expect(html.match(/<input [^>]*\/>/)?.[0]).not.toMatch(/\svalue=/);
    // It keeps what is typed in state, which no test here can fill in without a render harness, so its source is
    // read: the input is given neither `value` nor `defaultValue`, the two props React writes into the attribute.
    const source = readFileSync(new URL('../../src/components/PasswordField/PasswordField.tsx', import.meta.url), 'utf8');
    const input = source.slice(source.indexOf('<input'), source.indexOf('/>', source.indexOf('<input')));
    expect(input).toContain('type="password"');
    expect(input).not.toMatch(/\bvalue=/);
    expect(input).not.toMatch(/defaultValue=/);
  });
});

describe("Remove a password's entry, drawn by Result and Notice", async () => {
  const { tools } = await import('../../src/tools/registry');
  const { unreadableNotice } = await import('../../src/widget/failures');
  const widget = tools.find((tool) => tool.id === 'unlock-pdf')!.widget!;

  it('a file given back: its name, size and pages, Download, the two notes and Start again', () => {
    const html = renderToStaticMarkup(
      <Result heading={widget.doneHeading} file={{ name: 'password-unprotected.pdf', detail: '6 KB, 3 pages', href: 'blob:abc' }} notes={widget.resultNotes ?? []} onStartAgain={noop} />,
    );
    expect(html).toContain('Your unprotected file is ready');
    expect(html).toContain('download="password-unprotected.pdf">Download</a>');
    for (const note of widget.resultNotes!) expect(html).toContain(note.replaceAll("'", '&#x27;'));
    expect(html).toContain('>Start again</button>');
    expect(html.toLowerCase()).not.toContain('unlock');
  });

  it('nothing to remove: the sentence and its advice, no Download and no notes', () => {
    const html = renderToStaticMarkup(<Result heading={widget.noSmaller!.heading} advice={widget.noSmaller!.advice} notes={[]} onStartAgain={noop} />);
    expect(html).toContain('This file has no password or restrictions.');
    expect(html).toContain('There was nothing to remove, so no new file was made. You can use your file as it is.');
    expect(html).not.toContain('Download');
    expect(html).toContain('>Start again</button>');
  });

  it('a file protected with a certificate: named as one this tool cannot read, with the advice, never as damaged', () => {
    const notice = unreadableNotice('certified.pdf', 'unsupported', widget);
    expect(notice).toEqual({
      heading: 'certified.pdf is saved in a way this tool cannot read.',
      advice: 'It is protected in a way this tool cannot remove, such as with a certificate. Ask whoever sent it for a copy without this protection.',
      announcement:
        'certified.pdf is saved in a way this tool cannot read. It is protected in a way this tool cannot remove, such as with a certificate. Ask whoever sent it for a copy without this protection.',
    });
    expect(renderToStaticMarkup(<Notice heading={notice.heading} />)).toContain('certified.pdf is saved in a way this tool cannot read.');
    expect(unreadableNotice('broken.pdf', 'damaged', widget)).toEqual({ heading: 'broken.pdf is damaged and cannot be read.', announcement: 'broken.pdf is damaged and cannot be read.' });
  });
});

describe('ToolShell', () => {
  const related = [
    { name: 'Split PDF', href: '/split-pdf', summary: 'Cut one PDF into several.' },
    { name: 'Rotate PDF', href: '/rotate-pdf', summary: 'Turn the pages of a PDF.' },
  ];
  const group = { name: 'Organise pages', href: '/organise-pages' };

  it('links to the group\'s hub page once, after the related tools, as a tap link', () => {
    const html = renderToStaticMarkup(<ToolShell heading="Merge PDF files" sentence="Combine." related={related} group={group} />);
    const link = '<a class="tap" href="/organise-pages">All tools in Organise pages</a>';
    expect(html.split(link)).toHaveLength(2);
    expect(html.indexOf(link)).toBeGreaterThan(html.indexOf('href="/rotate-pdf"'));
    expect(html).toContain('<h2>Related tools</h2>');
  });

  it('shows the hub link on a page with no related tools and no text below', () => {
    const html = renderToStaticMarkup(<ToolShell heading="Merge PDF files" sentence="Combine." group={group} />);
    expect(html).toContain('All tools in Organise pages');
    expect(html).not.toContain('Related tools');
    expect(html).toContain('<section');
  });

  it('draws no section and no hub link without a group, related tools or text below', () => {
    const html = renderToStaticMarkup(<ToolShell heading="Merge PDF files" sentence="Combine." />);
    expect(html).not.toContain('<section');
    expect(html).not.toContain('All tools in');
  });

  it('gives the related list role="list"', () => {
    const html = renderToStaticMarkup(<ToolShell heading="Merge PDF files" sentence="Combine." related={related} group={group} />);
    expect(html).toMatch(/<ul[^>]* role="list"/);
  });
});

describe('FormFieldList, the fields of a test form (add-form-fields)', async () => {
  const { FormFieldList, FieldRow, fieldId, focusTargetId, radioId } = await import('../../src/components/FormFieldList/FormFieldList');
  const { prepareForm } = await import('../../src/widget/form-fields');
  type Field = import('../../src/engines/types').FormField;
  const words = {
    listHeading: 'Fields in this form',
    charactersNote: 'Text boxes take Western European letters.',
    plainAscii: 'This box takes English letters without accents.',
    plainAsciiNoQuotes: 'This box takes English letters without accents, but not apostrophes or the ` mark.',
    charactersAdvice: 'Other letters cannot be put in this box yet.',
    unchanged: 'Change at least one field first.',
    nothingFillable: 'None of these fields can be filled here.',
    noChoice: 'No choice',
    reasons: { signature: 'A signature field.', script: 'Runs a script.', 'read-only': 'Cannot be changed.', 'cannot-fill-yet': 'Cannot be filled yet.', 'cannot-check': 'Could not be checked.' },
    noFields: { heading: 'has no form fields.', advice: 'Choose another file.' },
    turnedAway: { 'xfa-only': 'XFA alone.', 'too-many-fields': 'Too many.', 'too-large-to-check': 'Too large.' },
  };
  const base = 'fill-pdf-form-form';
  const fields: Field[] = [
    { kind: 'text', label: 'Name', page: 1, value: 'MARKED-value', maxLength: 9, characters: 'standard-font', required: true, alsoOn: [3, 5] },
    { kind: 'check', label: 'Agree', page: 1, checked: true },
    { kind: 'radio', label: 'Size', page: 1, choices: ['Small', 'Large'], chosen: 0 },
    { kind: 'choice', label: 'State', page: 1, choices: ['A', 'B', 'C'], chosen: null },
    { kind: 'choice', label: 'Country', page: 2, choices: ['X', 'Y'], chosen: 1 },
    { kind: 'text', label: 'Email', page: 2, value: '', maxLength: 50, characters: 'plain-ascii' },
    { kind: 'text', label: 'Surname', page: 2, value: '', maxLength: 50, characters: 'plain-ascii-no-quotes' },
    { kind: 'left', label: '<b>Sign</b> here', page: 3, why: 'signature' },
  ];
  const form = prepareForm('a', fields, '0123456789abcdef');
  const draw = (answers: Record<string, string | boolean | number | null> = {}, shown = 200, list = form) =>
    renderToStaticMarkup(<FormFieldList base={base} form={list} shown={shown} answers={answers} words={words} onAnswer={noop} onEnter={noop} onShowMore={noop} />);
  const html = draw({ 0: 'MARKED-a' });

  it('opens with a focusable h2 and the character note, then an h3 per page', () => {
    expect(html).toMatch(/^<div[^>]*><h2 tabindex="-1"[^>]*>Fields in this form<\/h2><p[^>]*>Text boxes take Western European letters\.<\/p>/);
    expect([...html.matchAll(/<h3[^>]*>([^<]*)<\/h3>/g)].map((match) => match[1])).toEqual(['Page 1', 'Page 2', 'Page 3']);
  });

  it('keeps one heading for a page whose fields run past a batch', () => {
    const many = prepareForm('a', Array.from({ length: 450 }, (_, index): Field => ({ kind: 'check', label: `C${index}`, page: 1, checked: false })), '0123456789abcdef');
    const first = draw({}, 200, many);
    expect(first.match(/<h3/g)).toHaveLength(1);
    expect(first).toContain('Show the next 200 fields');
    expect(first.match(/type="checkbox"/g)).toHaveLength(200);
    expect(draw({}, 400, many).match(/<h3/g)).toHaveLength(1);
    expect(draw({}, 400, many)).toContain('Show the next 50 fields');
    expect(draw({}, 600, many)).not.toContain('Show the next');
  });

  it('shows the character note only when a standard-font text box is listed', () => {
    const plainOnly = prepareForm('a', [fields[5]!, fields[6]!], '0123456789abcdef');
    expect(draw({}, 200, plainOnly)).not.toContain(words.charactersNote);
  });

  it('shows the character note for an any-letters box, and no page heading where the words ask for none (add-details-tools)', () => {
    const list = prepareForm('a', [{ kind: 'text', label: 'Title', page: 1, value: '', maxLength: 1000, characters: 'any-letters' }], '0123456789abcdef');
    const drawn = (pageHeadings?: false) =>
      renderToStaticMarkup(<FormFieldList base={base} form={list} shown={200} answers={{}} words={{ ...words, pageHeadings }} onAnswer={noop} onEnter={noop} onShowMore={noop} />);
    expect(drawn()).toContain(words.charactersNote);
    expect(drawn()).toContain('>Page 1</h3>');
    expect(drawn(false)).not.toContain('<h3');
    expect(drawn(false)).toContain('Title</label>');
  });

  it('draws each kind as an ordinary control', () => {
    expect(html).toContain(`<label for="${fieldId(base, 0)}" class="`);
    expect(html).toContain('Name (required)</label>');
    expect(html).toMatch(new RegExp(`<input id="${fieldId(base, 1)}" type="checkbox" autoComplete="off" checked=""`));
    expect(html).toMatch(/<fieldset id="[^"]*-f2"[^>]*><legend[^>]*>Size<\/legend>/);
    expect(html).toContain(`<select id="${fieldId(base, 3)}"`);
    expect(html).toMatch(/<option value="" selected="">No choice<\/option><option value="0">A<\/option>/);
    // "No choice" only when nothing is chosen.
    expect(html).toMatch(new RegExp(`<select id="${fieldId(base, 4)}"[^>]*><option value="0">X</option><option value="1" selected="">Y</option></select>`));
    expect(html).toContain('This box takes English letters without accents.');
    expect(html).toContain('but not apostrophes or the ` mark.');
    expect(html).toContain('Up to 9 characters.');
  });

  it('gives no name but each radio group a page-local one, and every radio its choice number as value; no form', () => {
    const names = [...html.matchAll(/ name="([^"]*)"/g)].map((match) => match[1]);
    expect(names).toEqual([`${base}-f2`, `${base}-f2`]);
    for (const name of names) expect(name).toMatch(new RegExp(`^${base}-f\\d+$`));
    expect([...html.matchAll(/type="radio"[^>]* value="([^"]*)"/g)].map((match) => match[1])).toEqual(['0', '1']);
    expect(html).not.toContain('<form');
  });

  it('puts autocomplete="off" on every input and select, and no value, maxlength or required on a text field', () => {
    const controls = [...html.matchAll(/<(input|select)\b[^>]*>/g)].map((match) => match[0]);
    expect(controls.length).toBe(8); // three text fields, a check box, two radio buttons, two drop-downs
    for (const control of controls) expect(control).toContain('autoComplete="off"');
    const texts = controls.filter((control) => control.includes('type="text"'));
    expect(texts).toHaveLength(3);
    for (const text of texts) {
      expect(text).not.toMatch(/ value=/);
      expect(text).not.toMatch(/maxlength/i);
      expect(text).toContain('spellCheck="false"');
      expect(text).toContain('enterKeyHint="next"');
    }
    expect(html).not.toContain('MARKED');
    expect(html).not.toMatch(/required=|aria-required/);
  });

  it('describes a text field by its problem, then its hint, then its "Also on" words', () => {
    const typed = draw({ 0: 'a'.repeat(10) });
    const id = fieldId(base, 0);
    expect(typed).toContain(`aria-describedby="${id}-error ${id}-hint ${id}-also"`);
    expect(typed).toContain('This answer has 10 characters. Use 9 or fewer.');
    expect(typed).toMatch(new RegExp(`<label for="${id}"[^>]*>Name \\(required\\)</label><p id="${id}-error"`));
    expect(html).toContain(`aria-describedby="${id}-hint ${id}-also"`);
    expect(html).toContain('Also on pages 3 and 5');
  });

  it('draws a left field as text with its reason, no control, and a hostile label as text', () => {
    expect(html).toContain(`<p id="${fieldId(base, 7)}" tabindex="-1" class="`);
    expect(html).toContain('&lt;b&gt;Sign&lt;/b&gt; here</p>');
    expect(html).toContain('A signature field.');
    expect(html).not.toContain('<b>Sign</b>');
  });

  it('memoises each row, and puts focus on a radio group by its chosen button', () => {
    expect((FieldRow as unknown as { $$typeof: symbol }).$$typeof).toBe(Symbol.for('react.memo'));
    expect(focusTargetId(base, form, 2, {})).toBe(radioId(base, 2, 0));
    expect(focusTargetId(base, form, 2, { 2: 1 })).toBe(radioId(base, 2, 1));
    expect(focusTargetId(base, form, 0, {})).toBe(fieldId(base, 0));
    expect(focusTargetId(base, form, 7, {})).toBe(fieldId(base, 7));
  });
});

describe('PagePlacer, a placement of a test entry (add-page-placement)', async () => {
  const { PagePlacer } = await import('../../src/components/PagePlacer/PagePlacer');
  const { placementErrorId } = await import('../../src/widget/option-values');
  const option = {
    kind: 'placement' as const,
    key: 'places',
    label: 'Where to put the box',
    hint: 'Drag a box, or type where it goes.',
    itemName: 'box',
    itemsName: 'boxes',
    addLabel: 'Add a box on this page',
    emptySentence: 'Add a box first.',
    itemWithArticle: 'a box',
  };
  const rule = { maxItems: 3, minSide: 12, initial: { width: 144, height: 48 }, keepShape: false };
  const points = { width: 595.276, height: 841.89 };
  const draw = (places: { page: number; left: number; top: number; width: number; height: number }[], preview: Parameters<typeof PagePlacer>[0]['preview']) =>
    renderToStaticMarkup(
      <PagePlacer option={option} id="r1-places" rule={rule} pages={500} places={places} preview={preview} onChange={noop} onAskPreview={noop} onHold={noop} onAnnounce={noop} errorId={placementErrorId('r1-places')} />,
    );
  const empty = draw([], { page: 1, status: 'waiting', points });
  const one = draw([{ page: 1, left: 5669, top: 68031, width: 14173, height: 4252 }], { page: 1, status: 'drawn', url: 'blob:x', points });

  it('is a group named by its label, with the hint between the label and the page row', () => {
    expect(empty).toMatch(/^<div class="[^"]+" role="group" aria-labelledby="r1-places-label"><p id="r1-places-label" class="[^"]+">Where to put the box<\/p><p id="r1-places-hint" class="[^"]+">Drag a box, or type where it goes\.<\/p>/);
    expect(empty.indexOf('r1-places-hint')).toBeLessThan(empty.indexOf('Previous page'));
    expect(empty).not.toContain('<form');
    expect(empty).not.toMatch(/ name="/);
  });

  it('has a page row: Previous and Next marked unavailable, never disabled, and the page field read with its total', () => {
    expect(empty).toMatch(/<button type="button" class="button-secondary" aria-disabled="true">Previous page<\/button>/);
    expect(empty).toMatch(/<button type="button" class="button-secondary" aria-disabled="false">Next page<\/button>/);
    expect(empty).not.toMatch(/disabled=""/);
    expect(empty).toMatch(/<label for="r1-places-page">Page<\/label><input id="r1-places-page"[^>]*aria-describedby="r1-places-of"/);
    expect(empty).toContain('<span id="r1-places-of">of 500</span>');
    expect(empty).toMatch(/id="r1-places-page"[^>]*autoComplete="off"|id="r1-places-page"[^>]*autocomplete="off"/);
  });

  it('shows the waiting sentence as text in the blank paper box, with no picture element', () => {
    expect(empty).toContain('Getting page 1 ready</p>');
    expect(empty).not.toContain('<img');
    expect(draw([], { page: 1, status: 'cannot-show', points })).toContain('This page could not be shown. You can still place the box by typing where it goes.');
    const unread = draw([], { page: 1, status: 'cannot-read' });
    expect(unread).toContain('This page cannot be read, so nothing can be placed on it. Choose another page.');
    expect(unread).toMatch(/aria-disabled="true">Add a box on this page<\/button>/);
  });

  it('shows the picture once there is one, named by its page, never draggable', () => {
    expect(one).toMatch(/<img class="[^"]+" src="blob:x" alt="Page 1 of 500" draggable="false"/);
  });

  it('says nothing is placed yet, and offers the add button, with no fields and no remove button', () => {
    expect(empty).toContain('No boxes placed yet.');
    expect(empty).toMatch(/<button type="button" class="button-secondary"[^>]*>Add a box on this page<\/button>/);
    expect(empty).not.toContain('<fieldset');
    expect(empty).not.toContain('Remove box');
  });

  it('draws each box as a button named by its item, page and place, described by the hint, and the handle hidden from screen readers', () => {
    expect(one).toMatch(/<button type="button" class="[^"]+" aria-label="Box 1 on page 1, 20 mm from the left, 240 mm from the top, 50 mm wide, 15 mm tall" aria-describedby="r1-places-hint"/);
    expect(one).toMatch(/<span class="[^"]+" aria-hidden="true"[^>]*><\/span>/);
  });

  it('gives the chosen item its fields under a legend naming it, and a remove button naming it', () => {
    expect(one).toContain('<legend>Box 1 on page 1</legend>');
    for (const label of ['From the left edge (mm)', 'From the top edge (mm)', 'Width (mm)', 'Height (mm)']) expect(one).toContain(`>${label}</label>`);
    expect(one).toMatch(/inputMode="decimal"|inputmode="decimal"/);
    expect(one).toContain('value="20.0"');
    expect(one).toContain('value="240.0"');
    expect(one).toContain('value="50.0"');
    expect(one).toContain('value="15.0"');
    expect(one).toMatch(/>Remove box 1<\/button>/);
    expect(one).toContain('1 box on this page, 1 box in all.');
    expect(placementErrorId('r1-places')).toBe('r1-places-field-error');
  });

  it('marks the add button unavailable at the most, with the sentence tied to it', () => {
    const full = draw(
      [1, 2, 3].map((n) => ({ page: 1, left: 1000 * n, top: 1000, width: 5000, height: 1500 })),
      { page: 1, status: 'drawn', url: 'blob:x', points },
    );
    expect(full).toMatch(/aria-disabled="true" aria-describedby="r1-places-most">Add a box on this page<\/button>/);
    expect(full).toContain('id="r1-places-most"');
    expect(full).toContain('You can place up to 3 boxes.');
  });

  it('takes touch for its boxes and handle only, with no shadow, hover, transition or animation, and every control at least 44 px', () => {
    const raw = readFileSync(new URL('../../src/components/PagePlacer/PagePlacer.css', import.meta.url), 'utf8');
    const css = raw.replace(/\/\*[\s\S]*?\*\//g, '');
    const block = (selector: string) => css.match(new RegExp(`${selector.replace('.', '\\.pp-')} \\{([^}]*)\\}`))?.[1] ?? '';
    expect(block('.box')).toContain('touch-action: pinch-zoom;');
    expect(block('.handle')).toContain('touch-action: pinch-zoom;');
    expect(css.match(/touch-action/g)).toHaveLength(2);
    expect(css).not.toMatch(/shadow|gradient|animation|transition|:hover/);
    expect(css).toContain('var(--place-dark)');
    expect(css).toContain('var(--place-light)');
    expect(css).not.toMatch(/#[0-9a-f]{3,6}\b/i);
    // The frame's gutter is wider than the focus ring's full reach of 7 px, and nothing scrolls sideways.
    expect(block('.stage')).toContain('padding: 8px;');
    expect(block('.stage')).toContain('overflow: clip;');
    for (const control of ['.control', '.number']) expect(block(control), control).toMatch(/min-height: (2\.75|3)rem;/);
    expect(css).toMatch(/border-radius: 4px;/);
    expect(css).not.toMatch(/border-radius: ([5-9]|\d\d)px/);
  });

  it('keeps every rule of its stylesheet under its own pp- prefix, and draws the page edge, not a frame line (stage 2, A2 and U1)', () => {
    const css = readFileSync(new URL('../../src/components/PagePlacer/PagePlacer.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = [...css.matchAll(/(^|\})\s*([^{}@][^{}]*)\{/g)].flatMap((match) => match[2]!.split(',').map((each) => each.trim())).filter(Boolean);
    expect(selectors.length).toBeGreaterThan(20);
    for (const selector of selectors) expect(selector, selector).toMatch(/^\.pp-/);
    const block = (selector: string) => css.match(new RegExp(`\\${selector} \\{([^}]*)\\}`))?.[1] ?? '';
    expect(block('.pp-paper')).toContain('outline: 1px solid var(--line);');
    expect(block('.pp-stage')).not.toMatch(/border:/);
    // One field per line at every width: no grid that would give the legend a cell.
    expect(css).not.toMatch(/grid-template-columns/);
    expect(css).toMatch(/\.pp-placement \.button-secondary\[aria-disabled='true'\] \{[^}]*color: var\(--muted\);/);
  });

  it('marks the add button unavailable on a page smaller than the smallest box, with the sentence tied to it (stage 2, C6)', () => {
    const small = draw([], { page: 1, status: 'drawn', url: 'blob:x', points: { width: 10, height: 841.89 } });
    expect(small).toMatch(/aria-disabled="true" aria-describedby="r1-places-too-small">Add a box on this page<\/button>/);
    expect(small).toContain('This page is too small to place a box on. Choose another page.');
  });

  it('never makes a picture of the page, reads one back, or writes to storage', () => {
    const source = readFileSync(new URL('../../src/components/PagePlacer/PagePlacer.tsx', import.meta.url), 'utf8');
    const rules = readFileSync(new URL('../../src/widget/placement.ts', import.meta.url), 'utf8');
    for (const code of [source, rules]) {
      for (const word of ['toDataURL', 'toBlob', 'getImageData', 'convertToBlob', 'localStorage', 'sessionStorage', 'indexedDB', 'console.', 'data:']) expect(code, word).not.toContain(word);
    }
  });

  it('starts drags on pointer events, with capture, one primary pointer, ended by cancel or lost capture, and the menu prevented on boxes', () => {
    const source = readFileSync(new URL('../../src/components/PagePlacer/PagePlacer.tsx', import.meta.url), 'utf8');
    for (const wiring of ['setPointerCapture', 'event.isPrimary', 'onPointerCancel', 'onLostPointerCapture', 'requestAnimationFrame', 'onContextMenu']) expect(source, wiring).toContain(wiring);
    // Enter in a field only takes its value: the job is never started from here.
    expect(source).not.toContain('onStart');
  });
});

describe('PagePlacer with a picture kind (add-placement-pictures)', async () => {
  const { PagePlacer } = await import('../../src/components/PagePlacer/PagePlacer');
  const { harnessTools } = await import('../../src/harness/tools');
  const option = harnessTools[3]!.widget!.options![0] as import('../../src/tools/registry').PlacementOption;
  const rule = { maxItems: 100, minSide: 12, initial: { width: 144, height: 48 }, keepShape: false, kinds: { box: {}, photo: { picture: { types: ['image/jpeg' as const, 'image/png' as const], noticeBytes: 8 << 20, noticePixels: 16_000_000 } } } };
  const preview = { page: 1, status: 'drawn' as const, url: 'blob:x', points: { width: 595.276, height: 841.89 } };
  const photo = { page: 1, left: 1000, top: 1000, width: 14400, height: 10800 };
  const slots: number[] = [];
  const draw = (contents: { kind: string; picture?: string }[], keepsShape?: (number | undefined)[]) =>
    renderToStaticMarkup(
      <PagePlacer
        option={option}
        id="r1-places"
        rule={rule}
        pages={3}
        places={contents.map(() => photo)}
        contents={contents}
        preview={preview}
        onChange={noop}
        itemFields={(index) => {
          slots.push(index);
          return <div data-slot={index}>slot</div>;
        }}
        onAskPreview={noop}
        onHold={noop}
        onAnnounce={noop}
        errorId="e"
        keepsShape={keepsShape}
      />,
    );

  it('draws the slot for a photo after its legend, and the keep-shape sentence tied to width and height only while it keeps its shape', () => {
    slots.length = 0;
    const free = draw([{ kind: 'photo', picture: 'item-1' }]);
    expect(free).toMatch(/<legend>Photo 1 on page 1<\/legend><div data-slot="0">slot<\/div><span class="pp-field">/);
    expect(free).not.toContain('keep the picture');
    expect(slots).toEqual([0]);
    const kept = draw([{ kind: 'photo', picture: 'item-1' }], [4 / 3]);
    expect(kept).toMatch(/<div data-slot="0">slot<\/div><p id="r1-places-keep-shape" class="pp-note pp-keep">Width and height keep the picture&#x27;s shape\.<\/p><span class="pp-field"><label for="r1-places-left">/);
    expect(kept).toMatch(/id="r1-places-width"[^>]*aria-describedby="r1-places-keep-shape"/);
    expect(kept).toMatch(/id="r1-places-height"[^>]*aria-describedby="r1-places-keep-shape"/);
    expect(kept).not.toMatch(/id="r1-places-left"[^>]*aria-describedby/);
    // A box draws no slot.
    slots.length = 0;
    draw([{ kind: 'box' }]);
    expect(slots).toEqual([]);
  });
});

describe('PagePlacer with kinds (add-placement-contents)', async () => {
  const { PagePlacer } = await import('../../src/components/PagePlacer/PagePlacer');
  const { placementErrorId } = await import('../../src/widget/option-values');
  const { harnessTools } = await import('../../src/harness/tools');
  const kindsOption = harnessTools[2]!.widget!.options![0] as import('../../src/tools/registry').PlacementOption;
  const plainOption = harnessTools[0]!.widget!.options![0] as import('../../src/tools/registry').PlacementOption;
  const rule = { maxItems: 5, minSide: 12, initial: { width: 144, height: 48 }, keepShape: false, kinds: { box: { initial: { width: 72, height: 72 } }, label: { text: { maxLength: 20, characters: 'standard-font' as const } } } };
  const points = { width: 595.276, height: 841.89 };
  const preview = { page: 1, status: 'drawn' as const, url: 'blob:x', points };
  const at = (n: number) => ({ page: 1, left: 1000 * n, top: 1000, width: 7200, height: 7200 });
  const slots: [number, boolean][] = [];
  const draw = (option: typeof kindsOption, places: ReturnType<typeof at>[], contents?: { kind: string; text?: string }[]) =>
    renderToStaticMarkup(
      <PagePlacer
        option={option}
        id="r1-places"
        rule={rule}
        pages={3}
        places={places}
        contents={contents}
        preview={preview}
        onChange={noop}
        onChoose={noop}
        itemFields={(index, focus) => {
          slots.push([index, focus]);
          return <div data-slot={index}>slot</div>;
        }}
        onAskPreview={noop}
        onHold={noop}
        onAnnounce={noop}
        errorId={placementErrorId('r1-places')}
      />,
    );

  it('offers a labelled native drop-down of the kinds, in order, the first chosen, before the add button', () => {
    const empty = draw(kindsOption, [], []);
    expect(empty).toMatch(/<label for="r1-places-kind">What to add<\/label><select id="r1-places-kind" class="[^"]+"><option value="box" selected="">Box<\/option><option value="label">Label<\/option><\/select>/);
    expect(empty.indexOf('No items placed yet.')).toBeLessThan(empty.indexOf('r1-places-kind'));
    expect(empty.indexOf('r1-places-kind')).toBeLessThan(empty.indexOf('Add it on this page'));
    expect(empty).not.toMatch(/<select[^>]* name=/);
  });

  it('puts the add row before the chosen item\'s group with kinds, its note under the legend tied to the box, then the slot, the place fields and the remove button last', () => {
    slots.length = 0;
    const two = draw(kindsOption, [at(1), at(2)], [{ kind: 'box' }, { kind: 'label', text: 'Paid' }]);
    // The first item on the page is chosen: box 1, with its kind's note and no slot.
    expect(two.indexOf('Add it on this page')).toBeLessThan(two.indexOf('<fieldset'));
    expect(two).toMatch(/<legend>Box 1 on page 1<\/legend><p id="r1-places-kind-note" class="[^"]+">Test words\. A box holds no words\.<\/p><span class="pp-field"><label for="r1-places-left">/);
    expect(two).toMatch(/aria-label="Box 1 on page 1, [^"]*" aria-describedby="r1-places-hint r1-places-kind-note"/);
    expect(two).toMatch(/aria-label="Label 1 on page 1, [^"]*" aria-describedby="r1-places-hint"/);
    expect(slots).toEqual([]);
    expect(two.indexOf('>Height (mm)</label>')).toBeLessThan(two.indexOf('>Remove box 1</button>'));
    expect(two.indexOf('>Remove box 1</button>')).toBeLessThan(two.indexOf('</fieldset>'));
    // A label chosen first: its slot after its legend, before the place fields, asked with no focus.
    const label = draw(kindsOption, [at(2), at(1)], [{ kind: 'label', text: 'Paid' }, { kind: 'box' }]);
    expect(label).toMatch(/<legend>Label 1 on page 1<\/legend><div data-slot="0">slot<\/div><span class="pp-field"><label for="r1-places-left">/);
    expect(label).not.toContain('r1-places-kind-note');
    expect(slots).toEqual([[0, false]]);
  });

  it('keeps the old order with no kinds: the fields, then the add and remove buttons together, and no drop-down', () => {
    const plain = draw(plainOption, [at(1)]);
    expect(plain).not.toContain('<select');
    expect(plain.indexOf('</fieldset>')).toBeLessThan(plain.indexOf('Add a box on this page'));
    expect(plain).toMatch(/>Add a box on this page<\/button><button type="button" class="button-secondary">Remove box 1<\/button><\/div>/);
    expect(plain).not.toContain('pp-name');
  });

  it('measures the short names with one hidden copy, never read, and only with kinds', () => {
    const two = draw(kindsOption, [at(1)], [{ kind: 'box' }]);
    expect(two).toMatch(/<span class="pp-name pp-measure" aria-hidden="true"><\/span>/);
  });

  it("says the too-small sentence with the chosen kind's own article", () => {
    const small = renderToStaticMarkup(
      <PagePlacer option={kindsOption} id="r1-places" rule={rule} pages={1} places={[]} contents={[]} preview={{ page: 1, status: 'drawn', url: 'blob:x', points: { width: 10, height: 841.89 } }} onChange={noop} onAskPreview={noop} onHold={noop} onAnnounce={noop} errorId="e" />,
    );
    expect(small).toContain('This page is too small to place a box on. Choose another file.');
  });
});

describe('TextField taking its value on Enter (add-placement-contents)', () => {
  const option = { label: 'Words', hint: 'Up to 20 characters.' };
  it('says "done" on a phone keyboard and only takes the value, never the main button, still with no suggestions, name or form', () => {
    const html = renderToStaticMarkup(<TextField option={option} id="r9-words" raw="" enter="value" onType={noop} onEnter={noop} />);
    expect(html).toMatch(/enterKeyHint="done"|enterkeyhint="done"/);
    expect(html).toMatch(/autoComplete="off"|autocomplete="off"/);
    expect(html).toMatch(/spellCheck="false"|spellcheck="false"/);
    expect(html).not.toMatch(/ name=|<form/);
    let entered = 0;
    let prevented = 0;
    const field = TextField({ option, id: 'r9-words', raw: '', enter: 'value', onType: noop, onEnter: () => (entered += 1) });
    const input = (field.props as { children: (ReactElement | null)[] }).children.find((child): child is ReactElement => child !== null && child.type === 'input');
    const props = input?.props as { onKeyDown(event: { key: string; keyCode?: number; nativeEvent: { isComposing: boolean }; preventDefault(): void }): void };
    props.onKeyDown({ key: 'Enter', keyCode: 13, nativeEvent: { isComposing: false }, preventDefault: () => (prevented += 1) });
    expect([entered, prevented]).toEqual([0, 1]);
    // While a word is being composed, Enter is left alone.
    props.onKeyDown({ key: 'Enter', nativeEvent: { isComposing: true }, preventDefault: () => (prevented += 1) });
    expect(prevented).toBe(1);
  });

  it('is unchanged for every published text field: "go", and Enter does what the main button does', () => {
    const html = renderToStaticMarkup(<TextField option={option} id="r9-words" raw="" onType={noop} onEnter={noop} />);
    expect(html).toMatch(/enterKeyHint="go"|enterkeyhint="go"/);
  });
});

describe('ItemPictureSlot, a placed item\'s picture (add-placement-pictures)', async () => {
  const slot = await import('../../src/components/ItemPictureSlot/ItemPictureSlot');
  const { ItemPictureSlot } = slot;
  const format = await import('../../src/widget/format');
  const options = await import('../../src/widget/options');
  const words = { label: 'Picture', pickLabel: 'Choose a picture', againLabel: 'Choose another picture', hint: 'A JPG or PNG picture.', acceptsName: 'a JPG or PNG picture' };
  const option = { kind: 'picture' as const, key: 'picture', emptySentence: 'Choose one first.', overBudgetSentence: 'would take too much work to unpack (more than 512 MB).', ...words };
  const types = ['image/jpeg', 'image/png'] as const;
  const rule = { noticeBytes: 8 << 20, noticePixels: 16_000_000 };
  const withoutClasses = (html: string) => html.replace(/ class="[^"]*"/g, '');
  type Entry = import('../../src/components/ItemPictureSlot/ItemPictureSlot').SlotEntry;
  const draw = (entry: Entry | undefined) =>
    renderToStaticMarkup(<ItemPictureSlot words={words} id="r1-places-picture-1" types={types} item={{ entry, name: 'photo 1 on page 1', rule }} Picker={FilePicker} focus={false} onPick={noop} />);
  const states: [Entry | undefined, { picked: boolean; chosen: string | null; error: string | null }][] = [
    [undefined, { picked: false, chosen: null, error: null }],
    [{ name: 'wide.jpg', size: 51_140, status: 'reading' }, { picked: true, chosen: 'wide.jpg, Getting ready.', error: null }],
    [{ name: 'wide.jpg', size: 51_140, status: 'ready', pixels: 3_000_000 }, { picked: true, chosen: 'wide.jpg, 50 KB.', error: null }],
    [{ name: 'broken.png', size: 10, status: 'damaged' }, { picked: true, chosen: null, error: 'broken.png is damaged and cannot be read. Choose another picture.' }],
    [{ name: 'notes.txt', size: 10, status: 'refused' }, { picked: false, chosen: null, error: 'notes.txt is not a JPG or PNG picture, so it was not used. No picture is chosen.' }],
  ];

  it("has PictureField's markup for the same words, in every state, with its own classes and PictureField's lines", () => {
    for (const [entry, expected] of states) {
      const html = draw(entry);
      const field = renderToStaticMarkup(<PictureField option={option} id="r1-places-picture-1" types={types} {...expected} onPick={noop} />);
      expect(withoutClasses(html), JSON.stringify(entry)).toBe(withoutClasses(field));
      expect(html).toMatch(/^<div class="ips-picture"><p id="r1-places-picture-1-label" class="ips-label">Picture<\/p>/);
      // The same line as options.ts's for a picture option.
      if (entry && (entry.status === 'ready' || entry.status === 'reading')) expect(slot.itemPictureLine(entry)).toBe(options.pictureLine({ name: entry.name, size: entry.size, status: entry.status }));
    }
  });

  it("gives the status sentence for each answer, with the item's name, and none while it is read", () => {
    expect(slot.itemPictureSaid('Photo 2 on page 3', 'a JPG or PNG picture', { name: 'wide.jpg', size: 51_140, status: 'ready', pixels: 3_000_000, shaped: true })).toBe(
      "Photo 2 on page 3: wide.jpg, 50 KB. Its box now has the picture's shape. Width and height keep the picture's shape.",
    );
    expect(slot.itemPictureSaid('Photo 1 on page 1', 'a JPG or PNG picture', { name: 'narrow.png', size: 213, status: 'ready', pixels: 20_000 })).toBe('Photo 1 on page 1: narrow.png, 213 bytes.');
    expect(slot.itemPictureSaid('Photo 1 on page 1', 'a JPG or PNG picture', { name: 'broken.png', size: 10, status: 'damaged' })).toBe('Photo 1 on page 1: broken.png is damaged and cannot be read. Choose another picture.');
    expect(slot.itemPictureSaid('Photo 1 on page 1', 'a JPG or PNG picture', { name: 'wide.jpg', size: 1, status: 'reading' })).toBeNull();
  });

  it('shows the notice for a very large picture after the hint, and never an image or address', () => {
    const html = draw({ name: 'huge.jpg', size: 2000, status: 'ready', pixels: 256_000_000 });
    expect(html).toMatch(/<p id="r1-places-picture-1-hint" class="ips-note">A JPG or PNG picture\.<\/p><div class="ips-notice"><p class="ips-heading">huge\.jpg is 2 KB, with 256 million pixels\.<\/p><p>A picture this large makes the new file larger, and a phone may run out of memory\. Save a smaller copy\. You can still go ahead\.<\/p><\/div><\/div>$/);
    expect(html).not.toMatch(/<img|<canvas|blob:/);
  });

  it('keeps its own copies of the size and number rules in step with format.ts and options.ts', () => {
    for (const bytes of [0, 1023, 1024, 51_140, 1024 ** 2 - 1, 24.6 * 1024 ** 2, 34_358_756_359]) expect(slot.sizeWords(bytes)).toBe(format.formatSize(bytes));
    for (const pixels of [1, 999_999, 1_000_000, 16_550_000, 256_000_000, 4_294_836_225]) {
      const expected = options.pictureNotice({ largeAdvice: 'x' }, { name: 'p', size: 1e9, status: 'ready', pixels }, { noticeBytes: 1, noticePixels: 1 })!.heading;
      expect(`p is ${format.formatSize(1e9)}, with ${slot.pixelsWords(pixels)} pixels.`).toBe(expected);
    }
  });

  it('keeps its styles in its own stylesheet, every class with the ips- prefix, and imports nothing from the workspace', () => {
    const css = readFileSync(new URL('../../src/components/ItemPictureSlot/ItemPictureSlot.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const classes = [...css.matchAll(/\.([A-Za-z][\w-]*)/g)].map((match) => match[1]);
    expect(classes.length).toBeGreaterThan(5);
    for (const name of classes) expect(name).toMatch(/^ips-/);
    const source = readFileSync(new URL('../../src/components/ItemPictureSlot/ItemPictureSlot.tsx', import.meta.url), 'utf8');
    expect(source).not.toMatch(/module\.css/);
    const imports = [...source.matchAll(/^import\s+(?!type\b).*?from\s+'([^']+)'/gm)].map((match) => match[1]);
    expect(imports).toEqual(['react', './ItemPictureSlot.css?url']);
  });
});
