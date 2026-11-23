/**
 * What a spec reads instead of a zone painting: the derived facts the
 * generator wrote under `src/testing/fixtures/zone-pixels/` (sizes, hashes,
 * sampled classes, masks, the numbers a rule computed over the pixels), never
 * the picture. See `README.md` beside this file for how they are made and
 * regenerated.
 *
 * Nothing here reads `docs/reference/`; `no-art-reads.spec.ts` holds every
 * spec to that.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { PixelBuffer } from '../../app/core/scenes/district-kit/district-water-mask';

const FIXTURES = ['.', 'apps/pmd-online'].map(base => resolve(process.cwd(), base, 'src/testing/fixtures/zone-pixels'))
    .find(existsSync) ?? resolve(process.cwd(), 'src/testing/fixtures/zone-pixels');

/**
 * A fixture by name, parsed. Read from disk rather than imported, so a large
 * mask never becomes a literal type the compiler has to infer.
 */
export function loadPixelFixture<T>(name: string): T {
    return JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), 'utf8')) as T;
}

/**
 * Run-length code for a row-major mask or label map: `[value, count, value,
 * count, ...]`. A one-bit mask of a whole painting is a few hundred numbers.
 */
export function encodeRuns(values: ArrayLike<number>): number[] {
    const runs: number[] = [];
    for (let i = 0; i < values.length;) {
        const value = values[i]!;
        let end = i + 1;
        while (end < values.length && values[end] === value) end++;
        runs.push(value, end - i);
        i = end;
    }
    return runs;
}

export function decodeRuns(runs: readonly number[]): Uint8Array {
    let length = 0;
    for (let i = 1; i < runs.length; i += 2) length += runs[i]!;
    const out = new Uint8Array(length);
    for (let i = 0, at = 0; i < runs.length; i += 2) {
        out.fill(runs[i]!, at, at + runs[i + 1]!);
        at += runs[i + 1]!;
    }
    return out;
}

/** One painting's decoded facts (`paintings.json`, every pinned still). */
export interface PaintingFacts {
    key: string;
    width: number;
    height: number;
    /** The file's own IHDR bit depth and color type (8 and 6: RGBA). */
    bitDepth: number;
    colorType: number;
    /** Alpha as runs (`encodeRuns`); every painting but a handful is `[255, width * height]`. */
    alpha: number[];
}

let paintings: Map<string, PaintingFacts> | undefined;

/** A painting's facts by CDN key (`feature/zone/<slug>.png`) or Rescue Team slug. */
export function paintingFacts(keyOrSlug: string): PaintingFacts {
    paintings ??= new Map(loadPixelFixture<{ paintings: PaintingFacts[] }>('paintings').paintings.map(row => [row.key, row]));
    const key = keyOrSlug.includes('/') ? keyOrSlug : `feature/zone/${keyOrSlug}.png`;
    const facts = paintings.get(key);
    if (!facts) throw new Error(`${key} is not in fixtures/zone-pixels/paintings.json`);
    return facts;
}

/**
 * A pixel buffer of a painting's size and real alpha, standing in for its
 * colors. For a renderer whose claim depends on the size and on which pixels
 * are painted (glints, budgets, region counts), never on what color they
 * are: a claim about the painting's colors reads its own derived fixture.
 *
 * `fill: 'gray'` (the default) paints every channel 128. `fill: 'pattern'`
 * gives each pixel its own color from its position, a hash, not the art, so
 * a claim that a renderer copied the RIGHT pixels (an atlas against a
 * direct bake, a crop's offset) still fails when it copies the wrong ones.
 */
export function standInPainting(keyOrSlug: string, fill: 'gray' | 'pattern' = 'gray'): PixelBuffer & { data: Uint8ClampedArray } {
    const facts = paintingFacts(keyOrSlug);
    const alpha = decodeRuns(facts.alpha);
    if (alpha.length !== facts.width * facts.height) throw new Error(`${facts.key}: alpha runs cover ${alpha.length} px, not ${facts.width}x${facts.height}`);
    const data = new Uint8ClampedArray(alpha.length * 4);
    for (let p = 0; p < alpha.length; p++) {
        if (fill === 'pattern') {
            const hash = Math.imul(p ^ (p >>> 7), 0x9e3779b1) >>> 0;
            data[p * 4] = hash & 0xff;
            data[p * 4 + 1] = (hash >>> 8) & 0xff;
            data[p * 4 + 2] = (hash >>> 16) & 0xff;
        } else {
            data[p * 4] = data[p * 4 + 1] = data[p * 4 + 2] = 128;
        }
        data[p * 4 + 3] = alpha[p]!;
    }
    return { width: facts.width, height: facts.height, data };
}
