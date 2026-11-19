import { describe, expect, it } from 'vitest';

import { FLOWER_SPECIES } from '../../../shared/config/flower-genetics';
import { MODEL_REGISTRY, flowerModelId, modelFilePath } from '../../../shared/config/model-registry';
import {
    flowerSwayFaults,
    flowerSwaySpan,
    leanedExtent,
    sproutSwayFaults,
    widestLeanRange,
} from '../lib/flower-sway';
import type { FlowerHeadBounds, FlowerLeanRange, FlowerModelBounds } from '../lib/flower-pose-fit';
import { FLOWER_MODEL_BOUNDS, FLOWER_SPROUT_BOUNDS } from './flower-model-bounds.generated';
import { flowerPoseFor } from './flower-pose.config';
import { FLOWER_LEAN_DEFAULT, FLOWER_LEAN_ROWS, FLOWER_SWAY, flowerLeanRange } from './flower-sway.config';

/**
 * Every head stays in its bed at the sway's extreme, over the numbers
 * measured off the CDN's phone-tier files (`scripts/measure-flower-models.ts`
 * stores each head's (x, y) hull and the sprout's, and prints the lean
 * range each head allows after a re-export). Nothing here fetches the CDN.
 */
describe('a flower\'s sway stays in its bed (FLOWER_LEAN_ROWS over the measured models)', () => {
    for (const species of FLOWER_SPECIES) {
        it(`${species}: no petal past the cell's side or below the ground at either end of any head's swing, bloom or bud`, () => {
            expect(flowerSwayFaults(FLOWER_MODEL_BOUNDS[species], flowerPoseFor(species), head => flowerLeanRange(species, head))).toEqual([]);
        });
    }

    it('gives each listed head the widest range the rule allows, and lists only heads that need one', () => {
        for (const species of FLOWER_SPECIES) {
            const bounds = FLOWER_MODEL_BOUNDS[species];
            for (const head of bounds.heads) {
                expect(flowerLeanRange(species, head.name), `${species} ${head.name}`)
                    .toEqual(widestLeanRange(bounds, flowerPoseFor(species), head.name));
            }
        }
    });

    it('names in a row only heads the file has, each range holding rest', () => {
        for (const [species, row] of Object.entries(FLOWER_LEAN_ROWS)) {
            const names = FLOWER_MODEL_BOUNDS[species as keyof typeof FLOWER_MODEL_BOUNDS].heads.map(head => head.name);
            for (const [head, range] of Object.entries(row ?? {})) {
                expect(names, species).toContain(head);
                expect(range[0]).toBeLessThanOrEqual(0);
                expect(range[1]).toBeGreaterThanOrEqual(0);
                expect(range).not.toEqual(FLOWER_LEAN_DEFAULT);
            }
        }
    });

    it('stores each head\'s (x, y) hull over the same vertices as its (y, z) hull', () => {
        for (const species of FLOWER_SPECIES) {
            for (const head of FLOWER_MODEL_BOUNDS[species].heads) {
                const xs = head.xy.map(([x]) => x);
                const fromXy = head.xy.map(([, y]) => y);
                const fromYz = head.yz.map(([y]) => y);
                expect(Math.min(...fromXy), `${species} ${head.name}`).toBeCloseTo(Math.min(...fromYz), 2);
                expect(Math.max(...fromXy), `${species} ${head.name}`).toBeCloseTo(Math.max(...fromYz), 2);
                expect(Math.min(...xs)).toBeCloseTo(head.x[0], 2);
                expect(Math.max(...xs)).toBeCloseTo(head.x[1], 2);
            }
        }
    });

    it('holds the sprout, sheared whole about its feet, inside its cell, from the file the camp loads at phone tier', () => {
        expect(flowerModelId('daisy', 'sprout')).toBe('flower_sprout');
        expect(FLOWER_SPROUT_BOUNDS.file).toBe(modelFilePath(MODEL_REGISTRY['flower_sprout'], 'phone'));
        expect(sproutSwayFaults(FLOWER_SPROUT_BOUNDS, FLOWER_LEAN_DEFAULT)).toEqual([]);
    });
});

describe('the sway rule itself', () => {
    const head = (over: Partial<FlowerHeadBounds> = {}): FlowerHeadBounds => ({
        name: 'head',
        pivot: [0, 0.5, 0],
        x: [-0.2, 0.2],
        yz: [[0, -0.2], [0, 0.2], [0.4, 0.2], [0.4, -0.2]],
        xy: [[-0.2, 0], [0.2, 0], [0.2, 0.4], [-0.2, 0.4]],
        stemTip: 0.6,
        stemGap: 0.01,
        ...over,
    });
    const model = (...heads: FlowerHeadBounds[]): FlowerModelBounds => ({ file: 'models/x.phone.glb', bytes: 1, heads });
    const pose = { wiltDegrees: 0, budScale: 0.4, budLift: 0.1 };
    const all = (range: FlowerLeanRange) => () => range;

    it('turns a hull as rotateZ does: a positive lean tips its top toward -X', () => {
        const turned = leanedExtent([[0, 0], [0, 1]], 90);
        expect(turned.minX).toBeCloseTo(-1, 12);
        expect(turned.maxX).toBeCloseTo(0, 12);
    });

    it('finds a head that a lean swings past the cell\'s side, and only on the side it leans to', () => {
        // Its right edge at 0.5: a lean toward -X is free, one toward +X leaves the cell.
        const edge = head({ pivot: [0.3, 0.5, 0] });
        expect(flowerSwayFaults(model(edge), pose, all([-FLOWER_SWAY.degrees.max, 0])).join()).toContain('outside the cell');
        expect(flowerSwayFaults(model(edge), pose, all([0, FLOWER_SWAY.degrees.max]))).toEqual([]);
        // Toward +X only what the rule's rounding slack (`FLOWER_FIT_TOLERANCE`) allows: half a degree here.
        expect(widestLeanRange(model(edge), pose, 'head')).toEqual([-0.5, FLOWER_SWAY.degrees.max]);
    });

    it('finds a low head that a lean dips below the ground', () => {
        const low = head({ pivot: [0, 0.005, 0], xy: [[-0.2, 0], [0.2, 0], [0, 0.1]] });
        expect(flowerSwayFaults(model(low), { ...pose, budLift: 0 }, all(FLOWER_LEAN_DEFAULT)).join()).toContain('below the ground');
    });

    it('cuts a span to the head\'s own swing, and always holds rest', () => {
        expect(flowerSwaySpan([-6, 6], 4, 1)).toEqual([-4, 4]);
        expect(flowerSwaySpan([-1, 6], 4, 0.5)).toEqual([-1, 2]);
        expect(flowerSwaySpan([-6, 0.5], 4, 1)).toEqual([-4, 0.5]);
        expect(flowerSwaySpan([-6, 6], 4, 0)).toEqual([0, 0]);
    });
});
