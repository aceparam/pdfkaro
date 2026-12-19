// The lint rule that keeps Web Crypto out of engines (bound-object-streams, task 4.1): each spelling refused in an
// engine file, and allowed in the tool worker, which fills `tools.decryptAesCbc`.

import { ESLint } from 'eslint';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '../..');
const eslint = new ESLint({ cwd: root });

async function refused(code: string, filePath: string): Promise<boolean> {
  const [result] = await eslint.lintText(code, { filePath: join(root, filePath) });
  return result!.messages.some((message) => message.ruleId === 'no-restricted-globals');
}

describe('engines use no Web Crypto', () => {
  for (const spelling of ['crypto.subtle', 'globalThis.crypto', 'self.crypto', 'crypto']) {
    it(`refuses ${spelling} in an engine`, async () => {
      expect(await refused(`export const made = ${spelling};\n`, 'src/engines/opening.ts')).toBe(true);
    }, 60_000);
  }

  it('allows the tool worker to fill the key (positive control)', async () => {
    expect(await refused('export const made = crypto.subtle;\n', 'src/workers/tool.worker.ts')).toBe(false);
  }, 60_000);
});
