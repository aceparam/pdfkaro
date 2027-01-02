// CI runs the tests in parallel jobs. These are the rules that keep that from losing a test or a failure; the full check,
// which asks Playwright for its list of tests, runs in CI itself (scripts/check-ci-parts.mjs).

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { splitProblems, workflowProblems } from '../../scripts/check-ci-parts.mjs';

const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');

describe('the parallel jobs of CI', () => {
  it('has every shard, and a last job that waits for every other', () => {
    expect(workflowProblems(workflow)).toEqual([]);
  });

  it.each([
    ['a shard left out', '          - { part: pages, shard: 2/3 }\n', ''],
    ['a shard run twice', '{ shard: 3/3 }', '{ shard: 2/3 }'],
    ['a part written in a way the check cannot read', '{ part: timing, shard: 1/1 }', '{ part: timing }'],
    ['a job the last one does not wait for', 'needs: [site, unit,', 'needs: [site,'],
    ['a last job that can be skipped', '    if: always()\n', ''],
  ])('refuses %s', (_, from, to) => {
    expect(workflow).toContain(from);
    expect(workflowProblems(workflow.replace(from, to))).toHaveLength(1);
  });

  it('refuses a split that loses, repeats or adds a test, or has an empty part', () => {
    expect(splitProblems(['a', 'b', 'c'], [['one', ['a']], ['two', ['b', 'c']]])).toEqual([]);
    expect(splitProblems(['a', 'b'], [['one', ['a']]])).toEqual(['In no part: b']);
    expect(splitProblems(['a', 'b'], [['one', ['a', 'b']], ['two', ['b']]])).toEqual(['In one and two: b']);
    expect(splitProblems(['a'], [['one', ['a', 'b']]])).toEqual(['Only in one: b']);
    expect(splitProblems(['a'], [['one', ['a']], ['two', []]])).toEqual(['two holds no tests.']);
  });
});
