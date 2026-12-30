// What the page does with the text tools' outcomes (add-text-tools): the characters a text file holds that cannot be
// written, from the worker's message to the notice, and a drawing-free tool's thumbnails.

import { describe, expect, it } from 'vitest';
import type { EngineModule } from '../../src/engines/types';
import { charactersNotice, unsupportedRow } from '../../src/widget/failures';
import { initialState, reducer } from '../../src/widget/state';
import { drawSet } from '../../src/workers/libraries';
import { isInspectOutcome } from '../../src/workers/messages';
import { declared } from '../../src/workers/worker-core';

const outcome = (over: Record<string, unknown> = {}) => ({ kind: 'unsupported', reason: 'characters', characters: [0x928, 0x1f600], more: 3, ...over });
const engine = (outcomes?: EngineModule['outcomes']) => ({ loads: { read: [], job: [] }, run: async () => [], ...(outcomes ? { outcomes } : {}) }) as unknown as EngineModule;

describe('characters a text file holds that cannot be written', () => {
  it('pass the worker check only in their exact shape, and only for an engine that declares them', () => {
    expect(isInspectOutcome(outcome())).toBe(true);
    for (const wrong of [
      { characters: [] },
      { characters: [1, 2, 3, 4, 5, 6] },
      { characters: ['a'] },
      { characters: [0x110000] },
      { characters: [-1] },
      { characters: [1.5] },
      { characters: 'abc' },
      { more: -1 },
      { more: undefined },
      { name: 'notes.txt' },
    ])
      expect(isInspectOutcome(outcome(wrong)), JSON.stringify(wrong)).toBe(false);
    expect(isInspectOutcome({ kind: 'unsupported', characters: [1], more: 0 })).toBe(false);
    expect(declared(engine(['characters']), outcome() as never)).toBe(true);
    expect(declared(engine(), outcome() as never)).toBe(false);
  });

  it('name the characters that can be seen, give the number of the others, and count the rest', () => {
    const words = { unsupportedAdvice: 'Take them out.' };
    expect(charactersNotice('notes.txt', { points: [0x928, 0x94d, 0x7], more: 2 }, words)).toEqual({
      heading: 'notes.txt holds characters this tool cannot write yet: \u2068\u0928\u2069, U+094D, U+0007 and 2 more.',
      advice: 'Take them out.',
      announcement: 'notes.txt holds characters this tool cannot write yet: \u2068\u0928\u2069, U+094D, U+0007 and 2 more. Take them out.',
    });
    expect(charactersNotice('a.txt', { points: [0x416], more: 0 }, {}).heading).toBe('a.txt holds characters this tool cannot write yet: \u2068\u0416\u2069.');
    expect(unsupportedRow({ characters: {} }, {} as never)).toBe('Holds characters this tool cannot write yet');
  });

  it('stay on the file until it is read again', () => {
    let state = reducer(initialState, { type: 'added', files: [{ id: 'a', name: 'notes.txt', size: 9 }] } as never);
    state = reducer(state, { type: 'inspected', id: 'a', outcome: outcome() } as never);
    expect(state.files[0]).toMatchObject({ status: 'unsupported', characters: { points: [0x928, 0x1f600], more: 3 } });
    state = reducer(state, { type: 'inspected', id: 'a', outcome: { kind: 'ready', pages: 1 } } as never);
    expect(state.files[0]!.characters).toBeUndefined();
  });
});

describe('a tool whose files have nothing to draw', () => {
  it('fetches no drawing code', () => {
    expect(drawSet({ thumbnails: 'none' } as never)).toEqual([]);
    expect(drawSet({} as never)).toEqual(['pdfjs']);
  });
});

describe('rows with no picture', () => {
  it('are asked for by exactly the tools whose engine draws none', async () => {
    const { tools } = await import('../../src/tools/registry');
    for (const tool of tools) {
      const engine = (await import(`../../src/engines/tools/${tool.id}.ts`)) as EngineModule;
      expect(tool.widget?.noPictures === true, tool.id).toBe(engine.thumbnails === 'none');
    }
  });
});
