// Checks that CI's parallel jobs (.github/workflows/ci.yml) leave no test out. It reads the lists of parts the workflow
// runs, then asks Playwright to list the tests of each part: together they must be the whole suite, each test once.
// It also checks that no shard number is missing, here or for Vitest (which splits its files into shards by itself), and
// that the last job, `checks`, waits for every other job. It runs no test and needs no build and no browser.

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Each job of the workflow: its name and its text. */
export function jobsOf(workflow) {
  const [, text = ''] = workflow.split(/^jobs:\n/m);
  return new Map(text.split(/^ {2}(?=[a-z][\w-]*:\n)/m).slice(1).map((job) => [job.slice(0, job.indexOf(':')), job]));
}

/** The parts a job runs, as its matrix lists them. */
export function partsOf(job) {
  return [...job.matchAll(/^ {10}- \{ (?:part: (\w+), )?shard: (\d+)\/(\d+) \}$/gm)].map(([, part = '', index, count]) => ({ part, index: Number(index), count: Number(count) }));
}

/** What is wrong with the workflow's own lists. */
export function workflowProblems(workflow) {
  const jobs = jobsOf(workflow);
  const problems = [];
  for (const name of ['unit', 'unit-timed', 'e2e']) {
    const job = jobs.get(name) ?? '';
    const parts = partsOf(job);
    // A line this script cannot read must not pass for a list with fewer parts.
    if (parts.length === 0 || parts.length !== (job.match(/^ {10}- /gm) ?? []).length) problems.push(`${name}: the list of parts cannot be read.`);
    for (const part of new Set(parts.map((each) => each.part))) {
      const shards = parts.filter((each) => each.part === part);
      const wanted = Array.from({ length: shards[0].count }, (_, at) => `${at + 1}/${shards[0].count}`).join(' ');
      const found = shards.map((each) => `${each.index}/${each.count}`).sort().join(' ');
      if (found !== wanted) problems.push(`${name} ${part}: the shards are ${found}, not ${wanted}.`);
    }
  }
  const last = jobs.get('checks') ?? '';
  const waits = (/^ {4}needs: \[(.*)\]$/m.exec(last)?.[1] ?? '').split(', ').sort().join(', ');
  const others = [...jobs.keys()].filter((name) => name !== 'checks').sort().join(', ');
  if (waits !== others) problems.push(`checks waits for "${waits}", not for "${others}".`);
  if (!/^ {4}if: always\(\)$/m.test(last)) problems.push('checks can be skipped, which would read as a pass.');
  return problems;
}

/** What is wrong with a split of the whole list of tests. */
export function splitProblems(whole, parts) {
  const problems = [];
  if (whole.length === 0) problems.push('Playwright lists no tests.');
  if (new Set(whole).size !== whole.length) problems.push('Two tests are listed by the same name, so they cannot be told apart.');
  const seen = new Map();
  for (const [name, tests] of parts) {
    if (tests.length === 0) problems.push(`${name} holds no tests.`);
    for (const test of tests) seen.set(test, [...(seen.get(test) ?? []), name]);
  }
  for (const test of whole) if (!seen.has(test)) problems.push(`In no part: ${test}`);
  const known = new Set(whole);
  for (const [test, names] of seen) {
    if (!known.has(test)) problems.push(`Only in ${names.join(', ')}: ${test}`);
    if (names.length > 1) problems.push(`In ${names.join(' and ')}: ${test}`);
  }
  return problems;
}

function listed(part, shard) {
  const env = { ...process.env, CI: '1' };
  delete env.E2E_PART;
  delete env.E2E_HOST;
  if (part) env.E2E_PART = part;
  const args = [join('node_modules', '@playwright', 'test', 'cli.js'), 'test', '--list', '--reporter=list', ...(shard ? [`--shard=${shard}`] : [])];
  const result = spawnSync(process.execPath, args, { env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`Playwright could not list ${part ?? 'the whole suite'}:\n${result.stdout}${result.stderr}`);
  const tests = result.stdout.split('\n').filter((line) => line.startsWith('  [')).map((line) => line.trim());
  const total = Number(/^Total: (\d+) tests? in /m.exec(result.stdout)?.[1]);
  if (total !== tests.length) throw new Error(`Playwright says ${total} tests and lists ${tests.length}.`);
  return tests;
}

function main() {
  const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
  const problems = workflowProblems(workflow);
  if (problems.length === 0) {
    const whole = listed();
    const parts = partsOf(jobsOf(workflow).get('e2e')).map(({ part, index, count }) => [`${part} ${index}/${count}`, listed(part, `${index}/${count}`)]);
    problems.push(...splitProblems(whole, parts));
    console.log(`${whole.length} end-to-end tests: ${parts.map(([name, tests]) => `${name} ${tests.length}`).join(', ')}.`);
  }
  if (problems.length > 0) {
    console.error(problems.slice(0, 50).join('\n'));
    console.error(`${problems.length} problems with the parts in .github/workflows/ci.yml.`);
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
