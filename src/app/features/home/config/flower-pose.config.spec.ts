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
import { FLOWER_POSE_ROWS, PACK_POSE_ROWS, flowerPoseFor } from './flower-pose.config';
import { PACK_FLOWER_MODEL_BOUNDS, PACK_FLOWER_SPROUT_BOUNDS } from './pack-flower-bounds.generated';
import { FLOWER_LEAN_DEFAULT, PACK_LEAN_ROWS, flowerLeanRange } from './flower-sway.config';
import { flowerSwayFaults, sproutSwayFaults, widestLeanRange } from '../lib/flower-sway';
import { PACK_BUD_SPECIES, packFlowerModelId, packFlowerRow } from '../../../shared/config/pack-flowers.config';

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

describe('the pack flowers hold the same rules (pack-flowers.config.ts)', () => {
    const species = FLOWER_SPECIES.filter(id => id !== 'gracidea');

    for (const id of species) {
        it(`${id}: its wilt, its posed bud and its swing stay in the bed`, () => {
            const bounds = PACK_FLOWER_MODEL_BOUNDS[id];
            const pose = flowerPoseFor(id, true);
            // A bud with a file of its own is never posed. The hyacinth is a clump: a head's nearest tip is another's leaf.
            const posedBud = !PACK_BUD_SPECIES.has(id) && id !== 'hyacinth';
            expect(flowerPoseFaults(bounds, pose).filter(fault => posedBud || !fault.includes(': a bud '))).toEqual([]);
            for (const head of bounds.heads) {
                expect(flowerLeanRange(id, head.name, true), head.name).toEqual(widestLeanRange(bounds, pose, head.name));
            }
            const swing = flowerSwayFaults(bounds, pose, head => flowerLeanRange(id, head, true));
            expect(swing.filter(fault => posedBud || !fault.includes(': a bud '))).toEqual([]);
        });
    }

    it('measured the file each species blooms as, and names only heads it has', () => {
        for (const id of species) {
            const slot = packFlowerModelId(id, 'bloom');
            expect(slot).toBe(`plant_${id}_bloom`);
            expect(PACK_FLOWER_MODEL_BOUNDS[id].file).toBe(`${slot}.phone.glb`);
            const names = PACK_FLOWER_MODEL_BOUNDS[id].heads.map(head => head.name);
            for (const head of [...Object.keys(PACK_POSE_ROWS[id]?.budLiftByHead ?? {}), ...Object.keys(PACK_LEAN_ROWS[id] ?? {})]) {
                expect(names, id).toContain(head);
            }
        }
        expect(sproutSwayFaults(PACK_FLOWER_SPROUT_BOUNDS, FLOWER_LEAN_DEFAULT)).toEqual([]);
    });

    it('gives an open flower its own bud, the lotus its own seed and sprout, and the retired Gracidea nothing', () => {
        expect(packFlowerModelId('daisy', 'bud')).toBe('plant_daisy_bud');
        expect(packFlowerModelId('tulip', 'bud')).toBe('plant_tulip_bloom');
        expect(packFlowerModelId('rose', 'wilted')).toBe('plant_rose_bloom');
        expect(packFlowerModelId('rose', 'seed')).toBe('plant_seed');
        expect(packFlowerModelId('lotus', 'sprout')).toBe('plant_lotus_sprout');
        expect(packFlowerModelId('gracidea', 'bloom')).toBeNull();
        expect(packFlowerRow('plant_seed')).toMatchObject({ tiered: true, scale: 0.5, status: 'shipped' });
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
