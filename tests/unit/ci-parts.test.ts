// CI runs the tests in parallel jobs. These are the rules that keep that from losing a test or a failure; the full check,
// which asks Playwright for its list of tests, runs in CI itself (scripts/check-ci-parts.mjs).

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { splitProblems, workflowProblems } from '../../scripts/check-ci-parts.mjs';

const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
const testScript: string = JSON.parse(readFileSync('package.json', 'utf8')).scripts.test;

describe('the parallel jobs of CI', () => {
  it('has every shard, whole commands, and a last job that waits for every other', () => {
    expect(workflowProblems(workflow, testScript)).toEqual([]);
  });

  it('runs every Vitest project there is', () => {
    const configs = readFileSync('vitest.config.ts', 'utf8') + readFileSync('vitest.astro.config.ts', 'utf8');
    const named = [...configs.matchAll(/^ +name: '(\w+)',$/gm)].map((match) => match[1]);
    expect([...testScript.matchAll(/--project (\w+)/g)].map((match) => match[1]).sort()).toEqual(named.sort());
  });

  it.each([
    ['a shard left out', '          - { part: pages, shard: 2/3 }\n', ''],
    ['a shard run twice', '{ shard: 3/3 }', '{ shard: 2/3 }'],
    ['a part written in a way the check cannot read', '{ part: timing, shard: 1/1 }', '{ part: timing }'],
    ['a job the last one does not wait for', 'needs: [site, unit,', 'needs: [site,'],
    ['a Vitest project left out', ' --project astro', ''],
    ['the timed tests swapped for others', '--project timed', '--project unit'],
    ['a unit command stuck on one shard', '--project astro --shard=${{ matrix.shard }}', '--project astro --shard=1/3'],
    ['an end-to-end command stuck on one shard', 'e2e -- --shard=${{ matrix.shard }}', 'e2e -- --shard=1/3'],
    ['an end-to-end command that runs some tests only', 'e2e -- --shard', 'e2e -- csp --shard'],
    ['a part stuck on one value', 'E2E_PART: ${{ matrix.part }}', 'E2E_PART: pages'],
    ['a last job that looks at one result', 'join(needs.*.result, \' \')', 'needs.site.result'],
    ['a last job that passes anyway', '|| exit 1', '|| exit 0'],
    ['a job whose failure counts as a pass', '  unit:\n', '  unit:\n    continue-on-error: true\n'],
    ['a step whose failure counts as a pass', 'run: npm run lint\n', 'run: npm run lint || true\n'],
    ['a step that may not run', '      - name: Lint\n', '      - name: Lint\n        if: false\n'],
    ['a job with an unusual name that nothing waits for', '  # The one result', '  Extra_job:\n    runs-on: ubuntu-latest\n\n  # The one result'],
  ])('refuses %s', (_, from, to) => {
    expect(workflow).toContain(from);
    expect(workflowProblems(workflow.replace(from, () => to), testScript)).toHaveLength(1);
  });

  it('refuses a last job that can be skipped, and a command added to npm test alone', () => {
    expect(workflowProblems(workflow.replace('    if: always()\n', ''), testScript)).toContain('checks can be skipped, which would read as a pass.');
    expect(workflowProblems(workflow, `${testScript} && vitest run --project other`)).toEqual(['npm test runs more commands than CI does.']);
  });

  it('counts past nine shards', () => {
    const list = (count: number) => Array.from({ length: count }, (_, at) => `          - { shard: ${at + 1}/${count} }\n`).join('');
    expect(workflowProblems(workflow.replace(list(3), list(12)), testScript)).toEqual([]);
  });

  it('refuses a split that loses, repeats or adds a test, or has an empty part', () => {
    expect(splitProblems(['a', 'b', 'c'], [['one', ['a']], ['two', ['b', 'c']]])).toEqual([]);
    expect(splitProblems(['a', 'b'], [['one', ['a']]])).toEqual(['In no part: b']);
    expect(splitProblems(['a', 'b'], [['one', ['a', 'b']], ['two', ['b']]])).toEqual(['In one and two: b']);
    expect(splitProblems(['a'], [['one', ['a', 'b']]])).toEqual(['Only in one: b']);
    expect(splitProblems(['a'], [['one', ['a']], ['two', []]])).toEqual(['two holds no tests.']);
  });
});
