// The file name of an engine must not become a second place where a tool is
// declared: every browser tool has exactly one engine, and every engine a tool.

import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { EngineModule } from '../../src/engines/types';
import { tools, type Tool } from '../../src/tools/registry';

const engineIds = readdirSync(join(__dirname, '../../src/engines/tools'))
  .filter((name) => name.endsWith('.ts'))
  .map((name) => name.replace(/\.ts$/, ''));

/** The tools among `list` with a picture option whose engine does not export `inspectPicture`, so a picture would never be read. */
function missingPictureReaders(list: readonly Pick<Tool, 'id' | 'widget'>[], engines: Readonly<Record<string, Partial<EngineModule> | undefined>>): string[] {
  return list
    .filter((tool) => (tool.widget?.options ?? []).some((option) => option.kind === 'picture'))
    .filter((tool) => typeof engines[tool.id]?.inspectPicture !== 'function')
    .map((tool) => tool.id);
}

/** The tools among `list` whose form words and engine disagree: words without `'form-fields'` declared, or the reverse. */
function formMismatches(list: readonly Pick<Tool, 'id' | 'widget'>[], engines: Readonly<Record<string, Partial<EngineModule> | undefined>>): string[] {
  return list.filter((tool) => (tool.widget?.formFields !== undefined) !== (engines[tool.id]?.outcomes?.includes('form-fields') === true)).map((tool) => tool.id);
}

describe('engines and the registry', () => {
  it('gives every browser tool in the registry one engine file, named by its id', () => {
    for (const tool of tools.filter((each) => each.runsIn === 'browser')) expect(engineIds).toContain(tool.id);
  });

  it('has no engine file without a browser tool in the registry', () => {
    const browserIds = tools.filter((tool) => tool.runsIn === 'browser').map((tool) => tool.id);
    for (const id of engineIds) expect(browserIds).toContain(id);
  });

  it('gives every browser tool its widget words', () => {
    for (const tool of tools.filter((each) => each.runsIn === 'browser')) expect(tool.widget).toBeDefined();
  });

  it('gives every tool with a picture an engine that reads a picture before the job', async () => {
    const withPicture = tools.filter((tool) => (tool.widget?.options ?? []).some((option) => option.kind === 'picture'));
    const engines: Record<string, Partial<EngineModule>> = {};
    for (const tool of withPicture) engines[tool.id] = (await import(`../../src/engines/tools/${tool.id}.ts`)) as Partial<EngineModule>;
    expect(missingPictureReaders(tools, engines)).toEqual([]);
  });

  it('finds a test entry with a picture whose engine has no picture reader', () => {
    const merge = tools.find((tool) => tool.id === 'merge-pdf');
    if (merge === undefined || merge.widget === undefined) throw new Error('merge-pdf has no widget');
    const entry = {
      id: 'test-picture',
      widget: {
        ...merge.widget,
        options: [
          {
            kind: 'picture' as const,
            key: 'picture',
            label: 'Picture of your signature',
            pickLabel: 'Choose a picture',
            againLabel: 'Choose another picture',
            hint: 'A JPG or PNG picture.',
            acceptsName: 'a JPG or PNG picture',
            emptySentence: 'Choose a picture of your signature first.',
          },
        ],
      },
    };
    const run: EngineModule['run'] = async () => [];
    expect(missingPictureReaders([entry], { 'test-picture': { run } })).toEqual(['test-picture']);
    expect(missingPictureReaders([entry], {})).toEqual(['test-picture']);
    expect(missingPictureReaders([entry], { 'test-picture': { run, inspectPicture: async () => ({ kind: 'damaged' }) } })).toEqual([]);
    expect(missingPictureReaders([merge], {})).toEqual([]);
  });

  it('gives form words to a tool exactly when its engine declares form fields', async () => {
    const engines: Record<string, Partial<EngineModule>> = {};
    for (const tool of tools.filter((each) => each.runsIn === 'browser')) engines[tool.id] = (await import(`../../src/engines/tools/${tool.id}.ts`)) as Partial<EngineModule>;
    expect(formMismatches(tools.filter((each) => each.runsIn === 'browser'), engines)).toEqual([]);
  });

  it('finds a test entry with form words and no declaration, and an engine that declares form fields with no words', () => {
    const flatten = tools.find((tool) => tool.id === 'flatten-pdf');
    if (flatten === undefined || flatten.widget === undefined) throw new Error('flatten-pdf has no widget');
    const reasons = { signature: 'S.', script: 'S.', 'read-only': 'R.', 'cannot-fill-yet': 'C.', 'cannot-check': 'C.' };
    const turnedAway = { 'xfa-only': 'X.', 'too-many-fields': 'T.', 'too-large-to-check': 'T.' };
    const formFields = {
      listHeading: 'Fields in this form',
      charactersNote: 'N.',
      plainAscii: 'P.',
      plainAsciiNoQuotes: 'Not apostrophes.',
      charactersAdvice: 'A.',
      unchanged: 'U.',
      nothingFillable: 'N.',
      noChoice: 'No choice',
      reasons,
      noFields: { heading: 'has no fields.', advice: 'A.' },
      turnedAway,
    };
    const withWords = { id: 'test-form', widget: { ...flatten.widget, formFields } };
    const without = { id: 'test-form', widget: flatten.widget };
    const run: EngineModule['run'] = async () => [];
    expect(formMismatches([withWords], { 'test-form': { run } })).toEqual(['test-form']);
    expect(formMismatches([withWords], { 'test-form': { run, outcomes: ['too-large'] } })).toEqual(['test-form']);
    expect(formMismatches([without], { 'test-form': { run, outcomes: ['form-fields'] } })).toEqual(['test-form']);
    expect(formMismatches([withWords], { 'test-form': { run, outcomes: ['form-fields'] } })).toEqual([]);
    expect(formMismatches([without], { 'test-form': { run } })).toEqual([]);
  });
});
