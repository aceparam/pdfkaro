// The field and comment drawings of every fixture, as the form tools' drawing reads see them after the plain copy
// (fix-field-drawing-reads, task 1.2): for each fixture qpdf opens, its plain copy, the resolver over its objects and
// every stream an annotation's /AP names (/N, /D and /R, appearance states included), in page and /Annots order.

import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { resolverFor, type Resolver } from '../../src/engines/fields';
import { readPages } from '../../src/engines/pages';
import { plainCopy } from '../../src/engines/plain';
import { isDict, isRef } from '../../src/engines/qpdf-json';
import type { EngineTools } from '../../src/engines/types';
import { fixture, password } from './stamp-helpers';

export type FixtureDrawings = { name: string; plain: Uint8Array; resolver: Resolver; ids: string[] };

/** Every fixture's drawings, skipping files qpdf cannot open or read (damaged, not a PDF, past the reading caps). */
export async function fixtureDrawings(tools: EngineTools): Promise<FixtureDrawings[]> {
  const names = readdirSync(join(__dirname, '../fixtures')).filter((name) => name.endsWith('.pdf')).sort();
  const found: FixtureDrawings[] = [];
  for (const name of names) {
    let plain: Uint8Array;
    try {
      plain = (await plainCopy(tools, fixture(name), /password/.test(name) ? password : undefined)).plain;
    } catch {
      continue;
    }
    let read;
    try {
      read = await readPages(tools, plain, { objects: true });
    } catch {
      continue;
    }
    const resolver = resolverFor(read);
    const { resolve, streamDict } = resolver;
    const ids: string[] = [];
    const seen = new Set<string>();
    const add = (value: unknown) => {
      if (isRef(value) && streamDict(value) && !seen.has(value)) {
        seen.add(value);
        ids.push(value);
      }
    };
    for (const page of read.pages) {
      const annots = resolve(page.dict['/Annots']);
      if (!Array.isArray(annots)) continue;
      for (const each of annots) {
        const annotation = resolve(each);
        const ap = isDict(annotation) ? resolve(annotation['/AP']) : undefined;
        if (!isDict(ap)) continue;
        for (const key of ['/N', '/D', '/R']) {
          const value = ap[key];
          add(value);
          const states = streamDict(value) ? undefined : resolve(value);
          if (isDict(states)) for (const state of Object.values(states)) add(state);
        }
      }
    }
    found.push({ name, plain, resolver, ids });
  }
  return found;
}
