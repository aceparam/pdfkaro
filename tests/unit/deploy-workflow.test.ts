// The workflow that puts the live site on Cloudflare (add-cloudflare-deploy-workflow): started by hand only, and the job
// that holds the token runs nothing that could change under it. Read as text, so no YAML package is needed.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const workflow = readFileSync('.github/workflows/deploy-cloudflare.yml', 'utf8');

/** Every rule the workflow breaks. */
function problems(text: string): string[] {
  const found: string[] = [];
  // Whole-line comments may name what the rules refuse.
  const code = text.replace(/^\s*#.*\n/gm, '');
  const at = code.indexOf('\n  deploy:\n');
  const before = code.slice(0, at);
  const deploy = code.slice(at);
  if (at < 0) found.push('no deploy job');
  if (!/^on:\n {2}workflow_dispatch:\n\n(?! )/m.test(code)) found.push('another trigger');
  if (/\bsecrets\b/.test(before)) found.push('a secret outside the deploy job');
  if (/actions\/checkout/.test(deploy)) found.push('a checkout beside the token');
  for (const [, ref] of deploy.matchAll(/uses: \S+@(\S+)/g)) if (!/^[0-9a-f]{40}$/.test(ref)) found.push('a movable action beside the token');
  if (!deploy.includes("    if: github.ref == 'refs/heads/main'\n")) found.push('another branch');
  if (!deploy.includes('      name: cloudflare-production\n')) found.push('another environment');
  if (!/command: pages deploy dist-cloudflare --project-name=pdfkaro --branch=main /.test(deploy)) found.push('another upload');
  if (!code.includes('  checks:\n    needs: main-only\n    uses: ./.github/workflows/ci.yml\n') || !code.includes('  build:\n    needs: checks\n') || !deploy.startsWith('\n  deploy:\n    needs: build\n')) found.push('the checks can be passed by');
  if (!/SITE_ORIGIN: https:\/\/pdfkaro\.org\n\s+run: npm run build:cloudflare\n/.test(before)) found.push('another build');
  return found;
}

describe('the deploy workflow', () => {
  it('keeps its rules', () => {
    expect(problems(workflow)).toEqual([]);
  });

  const cases: [string, string, string][] = [
    ['another trigger', '  workflow_dispatch:\n', '  workflow_dispatch:\n  push:\n    branches: [main]\n'],
    ['a secret outside the deploy job', '        run: npm ci\n', '        run: npm ci\n        env:\n          T: ${{ secrets.CLOUDFLARE_API_TOKEN }}\n'],
    ['a checkout beside the token', '      - name: Get the built folder\n', '      - uses: actions/checkout@d3f86a106a0bac45b974a628896c90dbdf5c8093\n      - name: Get the built folder\n'],
    ['a movable action beside the token', 'actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093', 'actions/download-artifact@v4'],
    ['another branch', "    if: github.ref == 'refs/heads/main'\n", ''],
    ['another environment', 'name: cloudflare-production', 'name: production'],
    ['another upload', '--branch=main', '--branch=preview'],
    ['the checks can be passed by', '    needs: checks\n', '    needs: main-only\n'],
    ['another build', 'npm run build:cloudflare\n', 'npm run build:cloudflare -- --all-tools\n'],
  ];
  it.each(cases)('would catch %s', (rule, from, to) => {
    expect(workflow).toContain(from);
    expect(problems(workflow.replace(from, to))).toEqual([rule]);
  });
});
