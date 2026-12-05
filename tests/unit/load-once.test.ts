// The placer's code is fetched once per page load, never again by a later render or pick, even after a failed fetch,
// so which site files are fetched never depends on the file (add-page-placement, design decision 8).

import { describe, expect, it } from 'vitest';
import { loadOnce } from '../../src/hooks/load-once';

describe('loading once', () => {
  it('calls the import function once across several starts', async () => {
    let calls = 0;
    const load = loadOnce(async () => {
      calls += 1;
      return { default: 'placer' };
    });
    expect(calls).toBe(0);
    const first = load.start();
    const second = load.start();
    expect(first).toBe(second);
    await expect(first).resolves.toEqual({ default: 'placer' });
    await load.start();
    expect(calls).toBe(1);
  });

  it('keeps a rejection and never calls the import function again', async () => {
    let calls = 0;
    const load = loadOnce(async () => {
      calls += 1;
      throw new Error('offline');
    });
    await expect(load.start()).rejects.toThrow('offline');
    await expect(load.start()).rejects.toThrow('offline');
    expect(calls).toBe(1);
    expect(load.failed).toBe(true);
  });

  it('says whether it has been started, without starting it', () => {
    let calls = 0;
    const load = loadOnce(async () => {
      calls += 1;
      return 1;
    });
    expect(load.started).toBe(false);
    void load.start();
    expect(load.started).toBe(true);
    expect(calls).toBe(1);
  });
});
