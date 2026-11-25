import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { CAMP_3D_VFX } from '../../config/camp-3d-vfx.config';
import { CampFire, campFireCrowd } from './camp-3d-fire-host';
import type { CampTimeOfDay } from './camp-time-of-day';

/**
 * A cluster of fires stays warm at night (the fire follow-up, 2026-11-25):
 * four fires within three cells lit the Forest's sand near-white
 * (`after-burning-pieces/camp-3d-forest-lit-night-start.jpg`). Each fire
 * counts the fires near it (`campFireCrowd`), and `CampFire.step` holds its
 * light to its share of `CAMP_3D_VFX.fire.crowd.cap` night fires. One fire,
 * or two apart, and every cluster by day, burn as before.
 */

/** A yard cell, world units (16 plot px at 1/32). */
const CELL = 0.5;
const { crowd, light, timeFactor } = CAMP_3D_VFX.fire;

/** Fires at those cells (x, z), crowded, stepped once at `time` under reduced motion (flicker held at 0.9). */
function fires(cells: readonly (readonly [number, number])[], time: CampTimeOfDay): CampFire[] {
    const out = cells.map(([x, z], i) => new CampFire(new THREE.Vector3(x * CELL, 0, z * CELL), i + 1));
    for (const fire of out) fire.setTimeOfDay(time);
    campFireCrowd(out);
    for (const fire of out) fire.step(0, true);
    return out;
}

/** What a fire's light is with no crowd at all. */
const alone = (time: CampTimeOfDay) => light.intensity * timeFactor[time] * 0.9;
const total = (list: readonly CampFire[]) => list.reduce((sum, fire) => sum + fire.light.intensity, 0);

describe('a cluster of fires stays warm at night (campFireCrowd)', () => {
    it('leaves one fire as it was, at every time of day', () => {
        for (const time of ['day', 'golden', 'night'] as const) {
            const [fire] = fires([[0, 0]], time);
            expect(fire.crowd).toBe(1);
            expect(fire.light.intensity).toBeCloseTo(alone(time), 9);
            fire.dispose();
        }
    });

    it('leaves two fires two cells or more apart as they were, even at night', () => {
        for (const apart of [2, 3, 6, 12]) {
            const pair = fires([[0, 0], [apart, 0]], 'night');
            for (const fire of pair) expect(fire.light.intensity, `${apart} cells`).toBeCloseTo(alone('night'), 9);
            pair.forEach(fire => fire.dispose());
        }
        // Past the radius they do not count each other at all.
        const far = fires([[0, 0], [0, crowd.radius / CELL + 1]], 'night');
        expect(far.map(fire => fire.crowd)).toEqual([1, 1]);
        far.forEach(fire => fire.dispose());
    });

    it('holds four fires within three cells to the cap at night: their sum no more than cap fires, where it was nearly three', () => {
        // The Forest's lit yard: the dressing's campfire and three placed ones, packed by the leader.
        const cluster = [[0, 0], [1, 0], [0, 1], [2, 1]] as const;
        const night = fires(cluster, 'night');
        const before = night.reduce((sum, fire) => sum + alone('night') * fire.crowd, 0) / night.length;
        const after = night.reduce((sum, fire) => sum + fire.light.intensity * fire.crowd, 0) / night.length;
        // The light each fire's ground gets, on average: ~2.7 night fires' worth before, the cap's now.
        expect(before / alone('night')).toBeGreaterThan(2.5);
        expect(after / alone('night')).toBeLessThanOrEqual(crowd.cap + 1e-9);
        for (const fire of night) expect(fire.light.intensity * fire.crowd).toBeLessThanOrEqual(alone('night') * crowd.cap + 1e-9);
        // Still a fire's worth and more: warm, not put out.
        expect(total(night)).toBeGreaterThan(alone('night') * crowd.cap);
        night.forEach(fire => fire.dispose());
    });

    it('leaves the same cluster as it was by day and at golden hour', () => {
        for (const time of ['day', 'golden'] as const) {
            const cluster = fires([[0, 0], [1, 0], [0, 1], [2, 1]], time);
            for (const fire of cluster) expect(fire.light.intensity, time).toBeCloseTo(alone(time), 9);
            cluster.forEach(fire => fire.dispose());
        }
    });

    it('counts itself 1 and a neighbor less with distance, 0 from the radius out', () => {
        const pair = fires([[0, 0], [crowd.radius / CELL / 2, 0]], 'night');
        // Half the radius apart: each counts the other a half, which is exactly the cap.
        for (const fire of pair) expect(fire.crowd).toBeCloseTo(1.5, 9);
        pair.forEach(fire => fire.dispose());
    });
});
