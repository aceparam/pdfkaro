// A guard on the tests themselves (fix-page-tree-counts stage 2 round 2): a test stand-in that replaces `qpdf.call`
// and passes on to the real qpdf must pass on its second argument, the options, too. The memory bound on a file's own
// bytes (`growth`, `maxListingGrowth`) travels there, so a one-argument stand-in silently runs the engine with the
// bound off, and a test through it no longer tests what ships. Stand-ins that never reach qpdf (fixed answers, a
// thrown error) are left alone.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const folder = __dirname;

/** The index just past the bracket that closes the one at `start`, skipping quoted text. */
function closing(text: string, start: number): number {
  const pairs: Record<string, string> = { '(': ')', '{': '}', '[': ']' };
  const stack: string[] = [];
  for (let at = start; at < text.length; at++) {
    const char = text[at]!;
    if (char === "'" || char === '"' || char === '`') {
      for (at++; at < text.length && text[at] !== char; at++) if (text[at] === '\\') at++;
      continue;
    }
    if (pairs[char]) stack.push(pairs[char]!);
    else if (char === stack[stack.length - 1]) {
      stack.pop();
      if (stack.length === 0) return at + 1;
    }
  }
  return text.length;
}

/** The parameter names of a parameter list's text, types and defaults left out. */
function parameterNames(list: string): string[] {
  const inner = list.replace(/^\(|\)$/g, '').replace(/<[^<>]*>/g, '');
  return inner
    .split(',')
    .map((part) => part.trim().split(/[?:=\s]/)[0]!)
    .filter(Boolean);
}

export type StandIn = { file: string; line: number; text: string; problem?: string };

/** Every `qpdf.call` stand-in in a source text, and what is wrong with it if it reaches qpdf without the options. */
export function standIns(file: string, text: string): StandIn[] {
  const found: StandIn[] = [];
  const start = /(?:\.call\s*=|(?<![\w.])call\s*:)\s*(\([^()]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=()]+)?=>\s*/g;
  for (let match = start.exec(text); match; match = start.exec(text)) {
    const bodyAt = match.index + match[0].length;
    const first = text[bodyAt];
    const end = first === '{' || first === '(' ? closing(text, bodyAt) : text.indexOf('\n', bodyAt);
    const body = text.slice(bodyAt, end === -1 ? text.length : end);
    const line = text.slice(0, match.index).split('\n').length;
    const entry: StandIn = { file, line, text: text.slice(match.index, Math.min(end, match.index + 160)) };
    // It passes on to the real qpdf when it calls the saved `call` or `real.call`.
    if (/(?<![\w.])call\(|\breal\.call\(/.test(body)) {
      const names = parameterNames(match[1]!);
      if (names.length < 2) entry.problem = 'takes no options';
      else if (!new RegExp(`call\\((?:[^;]*?)\\b${names[1]}\\b`).test(body)) entry.problem = `does not pass ${names[1]} on`;
    }
    found.push(entry);
  }
  return found;
}

describe('qpdf.call stand-ins in the unit tests', () => {
  it('pass the options on whenever they reach the real qpdf', () => {
    const files = readdirSync(folder).filter((name) => /\.ts$/.test(name) && name !== 'qpdf-stand-ins.test.ts');
    const all = files.flatMap((name) => standIns(name, readFileSync(join(folder, name), 'utf8')));
    // The scan finds the stand-ins it is meant to judge (recordingTools, the page-tree tests, Protect, Remove a password…).
    expect(all.filter((each) => each.problem === undefined).length).toBeGreaterThan(10);
    expect(all.filter((each) => each.problem !== undefined).map(({ file, line, problem }) => `${file}:${line} ${problem}`)).toEqual([]);
  });

  it('catches a one-argument stand-in and one that drops its options, and lets fixed answers through', () => {
    const text = [
      'qpdf.call = (args: string[]) => {',
      '  seen.push(args);',
      '  return call(args);',
      '};',
      'const x = { call: (args: string[], options?: Options) => real.call(args) };',
      'const y = { call: () => ({ code: 0, out: "", printed: "" }) };',
      'qpdf.call = (args, options) => (args.includes("--show-npages") ? call(args, options) : { code: 2 });',
    ].join('\n');
    expect(standIns('sample.ts', text).map(({ line, problem }) => [line, problem])).toEqual([
      [1, 'takes no options'],
      [5, 'does not pass options on'],
      [6, undefined],
      [7, undefined],
    ]);
  });
});
