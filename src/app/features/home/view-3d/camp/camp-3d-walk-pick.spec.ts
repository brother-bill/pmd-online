import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_3D_GROUND_MARCH, camp3dGroundAt, type Camp3dGroundSource, type Camp3dRay } from './camp-3d-walk-pick';

/**
 * Click to walk on the 3D camp (owner 2026-11-21): where a click's ray meets
 * the camp's ground, as the plot px the 2D walk plans in. The camp's scale is
 * `CAMP_3D.worldPerPx` (a world unit is 32 plot px), x east and z south.
 */
const PER_PX = CAMP_3D.worldPerPx;

function flat(height = 0): Camp3dGroundSource {
    return { worldPerPx: PER_PX, heightAt: () => height };
}

/** A ray from `from` (world) aimed at `to` (world). */
function ray(from: [number, number, number], to: [number, number, number]): Camp3dRay {
    return {
        origin: { x: from[0], y: from[1], z: from[2] },
        direction: { x: to[0] - from[0], y: to[1] - from[1], z: to[2] - from[2] },
    };
}

describe('camp3dGroundAt', () => {
    it('puts a ray straight down onto the plot px under the lens', () => {
        const at = camp3dGroundAt(ray([5, 10, 7], [5, 0, 7]), flat());
        expect(at!.x).toBeCloseTo(5 / PER_PX, 2);
        expect(at!.y).toBeCloseTo(7 / PER_PX, 2);
    });

    it('meets flat ground where a slanted ray crosses its height, not the zero plane', () => {
        // From (0, 8, 0) down to (8, 0, 4): on ground at height 2 it lands
        // three quarters of the way, at (6, 2, 3).
        const at = camp3dGroundAt(ray([0, 8, 0], [8, 0, 4]), flat(2));
        expect(at!.x).toBeCloseTo(6 / PER_PX, 1);
        expect(at!.y).toBeCloseTo(3 / PER_PX, 1);
    });

    it('stops at the first rise in the way rather than the ground behind it', () => {
        // A bank between x = 4 and x = 6 under the ray from (0, 3, 0) to
        // (12, 0, 0), which is at y = 2 at x = 4 and y = 1.5 at x = 6. One
        // unit high, the ray clears it and lands on the flat at x = 12; two
        // units high, the bank's near face stops it at x = 4.
        const bank = (height: number): Camp3dGroundSource => ({
            worldPerPx: PER_PX,
            heightAt: x => (x >= 4 && x <= 6 ? height : 0),
        });
        expect(camp3dGroundAt(ray([0, 3, 0], [12, 0, 0]), bank(1))!.x).toBeCloseTo(12 / PER_PX, 0);
        expect(camp3dGroundAt(ray([0, 3, 0], [12, 0, 0]), bank(2))!.x).toBeCloseTo(4 / PER_PX, 0);
    });

    it('follows a slope: the crossing is where the ray and the ground are level', () => {
        // Ground rising to the east, h = x / 4; a ray down from (0, 6, 0)
        // along (1, -1, 0) meets it where 6 - x = x / 4: x = 4.8.
        const slope: Camp3dGroundSource = { worldPerPx: PER_PX, heightAt: x => x / 4 };
        const at = camp3dGroundAt({ origin: { x: 0, y: 6, z: 0 }, direction: { x: 1, y: -1, z: 0 } }, slope);
        expect(at!.x * PER_PX).toBeCloseTo(4.8, 2);
        expect(at!.y).toBeCloseTo(0, 5);
    });

    it('answers a point past the plot too: the walk goes to the nearest spot it can stand on', () => {
        const at = camp3dGroundAt(ray([-2, 4, -2], [-4, 0, -4]), flat());
        expect(at!.x).toBeLessThan(0);
        expect(at!.y).toBeLessThan(0);
    });

    it('is null for a ray at the sky, one level with the ground, one past its reach, and one from under the ground', () => {
        expect(camp3dGroundAt(ray([0, 5, 0], [0, 9, 3]), flat())).toBeNull();
        expect(camp3dGroundAt(ray([0, 5, 0], [9, 5, 0]), flat())).toBeNull();
        // Down so shallowly it meets the ground past `maxWorld`.
        const far = CAMP_3D_GROUND_MARCH.maxWorld * 2;
        expect(camp3dGroundAt(ray([0, 1, 0], [far, 0, 0]), flat())).toBeNull();
        expect(camp3dGroundAt(ray([0, 1, 0], [0, -5, 0]), flat(3))).toBeNull();
        expect(camp3dGroundAt({ origin: { x: 0, y: 1, z: 0 }, direction: { x: 0, y: 0, z: 0 } }, flat())).toBeNull();
    });
});
