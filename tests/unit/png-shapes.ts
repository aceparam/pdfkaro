// The crafted PNG shapes of bound-png-embedding (design decision 10, tasks 3.3 and 3.4), each beside its reference: the
// same picture kind and size with every sample zero. Shared by the measurements and the timed tests.

import { deflateSync } from 'node:zlib';
import { join, png, palette } from './png-image-helpers';

/** A small fixed random source, so every run makes the same files. */
export function random(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 4294967296;
  };
}

const channelsOf: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** The Adam7 passes' sizes for a picture, or the one plain pass. */
function passes(width: number, height: number, interlaced: boolean): [number, number][] {
  if (!interlaced) return [[width, height]];
  const steps: [number, number, number, number][] = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];
  return steps.map(([x, y, dx, dy]) => [Math.ceil((width - x) / dx), Math.ceil((height - y) / dy)] as [number, number]).filter(([w, h]) => w > 0 && h > 0);
}

/** Filtered rows (filter 0) where every row of a pass is `row(rowBytes)`, the same row each time when `same`. */
function rawOf(width: number, height: number, colourType: number, depth: number, interlaced: boolean, row: (bytes: number, y: number) => Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [];
  for (const [w, h] of passes(width, height, interlaced)) {
    const bytes = Math.ceil((w * channelsOf[colourType]! * depth) / 8);
    const out = new Uint8Array((bytes + 1) * h);
    for (let y = 0; y < h; y++) out.set(row(bytes, y), y * (bytes + 1) + 1);
    parts.push(out);
  }
  return join(...parts);
}

export type ShapeName =
  | 'two-valued grey'
  | 'two-valued RGB'
  | 'two-valued RGBA'
  | 'palette 1-bit tRNS random'
  | 'palette 1-bit tRNS random interlaced'
  | '16-bit RGBA two-valued'
  | '16-bit RGBA two-valued interlaced'
  | 'grey tRNS two-valued'
  | 'zeros RGBA'
  | 'two letters RGBA'
  | 'photo-like RGB'
  | 'stored random RGB'
  | 'junk after RGB';

type Spec = { colourType: number; depth: number; interlaced?: boolean; trns?: Uint8Array; plte?: number; level?: number; stored?: boolean; junk?: number; row: (next: () => number) => (bytes: number, y: number) => Uint8Array };

/** Every row the same: `bytes` of 0 and 255 at random. */
const sameTwoValued = (next: () => number) => {
  let made: Uint8Array | undefined;
  return (bytes: number) => {
    if (!made || made.length !== bytes) {
      made = new Uint8Array(bytes);
      for (let at = 0; at < bytes; at++) made[at] = next() < 0.5 ? 0 : 255;
    }
    return made;
  };
};
const randomBytes = (next: () => number) => (bytes: number) => Uint8Array.from({ length: bytes }, () => (next() * 256) | 0);
const twoLetters = (next: () => number) => (bytes: number) => Uint8Array.from({ length: bytes }, () => (next() < 0.5 ? 97 : 98));
const zeros = () => (bytes: number) => new Uint8Array(bytes);
/** Noise around a slow gradient, as a camera sensor gives. */
const photo = (next: () => number) => (bytes: number, y: number) => Uint8Array.from({ length: bytes }, (_, x) => ((x / 13 + y / 7 + next() * 24) | 0) & 255);

export const shapes: Record<ShapeName, Spec> = {
  'two-valued grey': { colourType: 0, depth: 8, row: sameTwoValued },
  'two-valued RGB': { colourType: 2, depth: 8, row: sameTwoValued },
  'two-valued RGBA': { colourType: 6, depth: 8, row: sameTwoValued },
  'palette 1-bit tRNS random': { colourType: 3, depth: 1, plte: 2, trns: new Uint8Array([0]), row: randomBytes },
  'palette 1-bit tRNS random interlaced': { colourType: 3, depth: 1, plte: 2, trns: new Uint8Array([0]), interlaced: true, row: randomBytes },
  '16-bit RGBA two-valued': { colourType: 6, depth: 16, row: sameTwoValued },
  '16-bit RGBA two-valued interlaced': { colourType: 6, depth: 16, interlaced: true, row: sameTwoValued },
  'grey tRNS two-valued': { colourType: 0, depth: 8, trns: new Uint8Array([0, 0]), row: sameTwoValued },
  'zeros RGBA': { colourType: 6, depth: 8, row: zeros },
  'two letters RGBA': { colourType: 6, depth: 8, row: twoLetters },
  'photo-like RGB': { colourType: 2, depth: 8, row: photo, level: 6 },
  'stored random RGB': { colourType: 2, depth: 8, row: randomBytes, stored: true },
  'junk after RGB': { colourType: 2, depth: 8, row: sameTwoValued, junk: 1 },
};

/** A shape's PNG of `width` × `height`, or its reference (every sample zero) when `reference`. */
export function shapePng(name: ShapeName, width: number, height = width, reference = false, seed = 11): Uint8Array {
  const spec = shapes[name];
  const next = random(seed);
  const raw = rawOf(width, height, spec.colourType, spec.depth, spec.interlaced === true, reference ? zeros() : spec.row(next));
  const zlib = spec.stored && !reference ? deflateSync(raw, { level: 0 }) : deflateSync(raw, { level: spec.level ?? 9 });
  return png({
    width,
    height,
    colourType: spec.colourType,
    depth: spec.depth,
    interlace: spec.interlaced ? 1 : 0,
    zlib,
    palette: spec.plte ? palette(spec.plte) : undefined,
    trns: spec.trns,
    junk: spec.junk ? new Uint8Array(spec.junk) : undefined,
  });
}
