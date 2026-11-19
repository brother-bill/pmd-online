import { describe, expect, it } from 'vitest';

import { FLOWER_SPECIES } from '../../../shared/config/flower-genetics';
import { MODEL_REGISTRY, modelFilePath } from '../../../shared/config/model-registry';
import { FLOWER_HEAD_NODE } from '../view-3d/camp/camp-3d-flower';
import {
    FLOWER_CELL_HALF,
    budHeadSpan,
    flowerPoseFaults,
    wiltedHeadExtent,
    type FlowerHeadBounds,
    type FlowerModelBounds,
} from '../lib/flower-pose-fit';
import { FLOWER_MODEL_BOUNDS } from './flower-model-bounds.generated';
import { FLOWER_POSE_ROWS, flowerPoseFor } from './flower-pose.config';

/**
 * Every species' bud and wilt stay in the bed, over the numbers measured
 * off the CDN's phone-tier files (`scripts/measure-flower-models.ts`, which
 * rewrites the table and prints the pose a re-exported file needs). Nothing
 * here fetches the CDN.
 */
describe('a flower\'s pose stays in its bed (FLOWER_POSE_ROWS over the measured models)', () => {
    it('has measured bounds for every species, from the file the camp loads at phone tier', () => {
        for (const species of FLOWER_SPECIES) {
            const bounds = FLOWER_MODEL_BOUNDS[species];
            expect(bounds, species).toBeDefined();
            expect(bounds.file).toBe(modelFilePath(MODEL_REGISTRY[`flower_${species}_bloom`], 'phone'));
            expect(bounds.heads.length, species).toBeGreaterThan(0);
            for (const head of bounds.heads) expect(FLOWER_HEAD_NODE.test(head.name), `${species} ${head.name}`).toBe(true);
        }
    });

    for (const species of FLOWER_SPECIES) {
        it(`${species}: no petal below the ground or outside the cell at a wilt, and a bud on its stem`, () => {
            expect(flowerPoseFaults(FLOWER_MODEL_BOUNDS[species], flowerPoseFor(species))).toEqual([]);
        });
    }

    it('names in a per-head lift only heads the file has', () => {
        for (const [species, row] of Object.entries(FLOWER_POSE_ROWS)) {
            const names = FLOWER_MODEL_BOUNDS[species as keyof typeof FLOWER_MODEL_BOUNDS].heads.map(head => head.name);
            for (const head of Object.keys(row?.budLiftByHead ?? {})) expect(names, species).toContain(head);
        }
    });
});

describe('the pose rule itself', () => {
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

    it('turns a head as rotateX does: a positive angle tips its top toward +Z', () => {
        const turned = wiltedHeadExtent(head(), 90);
        // The top (y 0.4) lands at z +0.4 from the pivot; the front edge (z +0.2) at y -0.2.
        expect(turned.maxZ).toBeCloseTo(0.4, 9);
        expect(turned.minY).toBeCloseTo(0.3, 9);
    });

    it('finds a wilt that swings through the ground or out of the cell', () => {
        const low = head({ pivot: [0, 0.1, 0] });
        expect(flowerPoseFaults(model(low), { wiltDegrees: 80, budScale: 0.4, budLift: 0.3 }).join()).toContain('below the ground');
        const forward = head({ pivot: [0, 0.5, 0.3] });
        expect(flowerPoseFaults(model(forward), { wiltDegrees: 45, budScale: 0.4, budLift: 0.3 }).join()).toContain('outside the cell');
        expect(FLOWER_CELL_HALF).toBe(0.5);
    });

    it('finds a bud that floats over its stem, or sinks into it', () => {
        expect(flowerPoseFaults(model(head()), { wiltDegrees: 0, budScale: 0.4, budLift: 0.2 }).join()).toContain('floats');
        expect(flowerPoseFaults(model(head()), { wiltDegrees: 0, budScale: 0.4, budLift: 0 }).join()).toContain('sinks');
        expect(flowerPoseFaults(model(head()), { wiltDegrees: 0, budScale: 0.4, budLift: 0.1 })).toEqual([]);
        expect(budHeadSpan(head(), { wiltDegrees: 0, budScale: 0.4, budLift: 0.1 })).toEqual({ bottom: 0.6, top: 0.76 });
    });

    it('holds a hanging bell by its top, and reads a head\'s own lift', () => {
        const bell = head({ yz: [[0, -0.1], [0, 0.1], [-0.3, 0.1], [-0.3, -0.1]], stemTip: 0.1, stemGap: 0.02 });
        expect(flowerPoseFaults(model(bell), { wiltDegrees: 15, budScale: 0.4, budLift: 0 })).toEqual([]);
        expect(flowerPoseFaults(model(bell), { wiltDegrees: 15, budScale: 0.4, budLift: 0.2 }).join()).toContain('hangs');
        const second = head({ name: 'head_2', stemTip: 0.8 });
        const pose = { wiltDegrees: 0, budScale: 0.4, budLift: 0.1, budLiftByHead: { head_2: 0.3 } };
        expect(flowerPoseFaults(model(head(), second), pose)).toEqual([]);
    });
});
