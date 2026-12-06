import { CAMP_3D } from '../../config/camp-3d.config';
import type { PlotExitFact, PlotPoint } from '../../services/plot-scene-source';
import { CAMP_EXIT_SHAFT, camp3dExitAt, campExitMouth, shaftHitDistance, type CampExitHitSource } from './camp-3d-exit-hit';
import type { Camp3dRay } from './camp-3d-walk-pick';

/**
 * The camp's way home in 3D as a click target (owner report 2026-12-06: the
 * West Road's exit to Pokémon Square was "a tiny click target"). The Forest
 * camp's road home, straight off its map (`public/maps/forest.json`'s `hub`,
 * 8 x 16 px at (383, 304)) and its road patch as `exitSigns` cuts it.
 */
const PER_PX = CAMP_3D.worldPerPx;
const FOREST_HOME: PlotExitFact = { dir: 'right', trigger: { x: 383, y: 304, w: 8, h: 16 }, path: { x: 343, y: 304, w: 40, h: 16 } };

function flatCamp(exits: readonly PlotExitFact[] = [FOREST_HOME], height = 0): CampExitHitSource {
    return { exits, worldPerPx: PER_PX, heightAt: () => height };
}

/** A ray from `from` (world) aimed at `to` (world). */
function ray(from: [number, number, number], to: [number, number, number]): Camp3dRay {
    return {
        origin: { x: from[0], y: from[1], z: from[2] },
        direction: { x: to[0] - from[0], y: to[1] - from[1], z: to[2] - from[2] },
    };
}

/** A lens over the camp looking down at a plot px from the south-west, as the camp's camera does. */
function lookingAt(at: PlotPoint, groundY = 0): Camp3dRay {
    const x = at.x * PER_PX;
    const z = at.y * PER_PX;
    return ray([x - 6, groundY + 9, z + 8], [x, groundY, z]);
}

function inRect(at: PlotPoint, rect: { x: number; y: number; w: number; h: number }): boolean {
    return at.x >= rect.x && at.x <= rect.x + rect.w && at.y >= rect.y && at.y <= rect.y + rect.h;
}

describe('campExitMouth', () => {
    it("is the Forest's whole road mouth: the patch, the trigger and the trail into the bank, twice the road's width", () => {
        // 343 (the patch's start) to 411 (the trigger's middle, 387, plus the
        // trail's 24 px), and 32 px across, centered on the road's 312.
        expect(campExitMouth(FOREST_HOME)).toEqual({ x: 343, y: 296, w: 68, h: 32 });
    });

    it('holds what the 2D click hits (the trigger and the patch) inside it, for every direction', () => {
        const exits: PlotExitFact[] = [
            FOREST_HOME,
            { dir: 'left', trigger: { x: 0, y: 100, w: 8, h: 16 }, path: { x: 8, y: 100, w: 40, h: 16 } },
            { dir: 'down', trigger: { x: 100, y: 400, w: 24, h: 8 }, path: { x: 100, y: 360, w: 24, h: 40 } },
            { dir: 'up', trigger: { x: 100, y: 0, w: 56, h: 8 }, path: { x: 100, y: 8, w: 56, h: 40 } },
            // The Cliff's long road home: as wide across as it is drawn.
            { dir: 'right', trigger: { x: 775, y: 248, w: 8, h: 216 }, path: { x: 735, y: 248, w: 40, h: 216 } },
        ];
        for (const exit of exits) {
            const mouth = campExitMouth(exit);
            for (const rect of [exit.trigger, exit.path]) {
                expect(mouth.x).toBeLessThanOrEqual(rect.x);
                expect(mouth.y).toBeLessThanOrEqual(rect.y);
                expect(mouth.x + mouth.w).toBeGreaterThanOrEqual(rect.x + rect.w);
                expect(mouth.y + mouth.h).toBeGreaterThanOrEqual(rect.y + rect.h);
            }
            const across = exit.dir === 'left' || exit.dir === 'right' ? mouth.h : mouth.w;
            expect(across).toBeGreaterThanOrEqual(CAMP_3D.exit.hit.minAcrossPx);
        }
        expect(campExitMouth(exits[4]).h).toBe(216);
    });
});

describe('shaftHitDistance', () => {
    const foot = { x: 0, y: 0, z: 0 };
    const shaft = { radius: 0.5, height: 3 };

    it('meets the side of the shaft where a level ray first touches it', () => {
        expect(shaftHitDistance(ray([-5, 1, 0], [5, 1, 0]), foot, shaft)).toBeCloseTo(4.5, 6);
    });

    it('meets its top from above, and misses over it, beside it or under its foot', () => {
        expect(shaftHitDistance(ray([0, 10, 0], [0, 0, 0]), foot, shaft)).toBeCloseTo(7, 6);
        expect(shaftHitDistance(ray([-5, 4, 0], [5, 4, 0]), foot, shaft)).toBeNull();
        expect(shaftHitDistance(ray([-5, 1, 2], [5, 1, 2]), foot, shaft)).toBeNull();
        expect(shaftHitDistance(ray([-5, -1, 0], [5, -1, 0]), foot, shaft)).toBeNull();
        // Aimed away from it.
        expect(shaftHitDistance(ray([-5, 1, 0], [-10, 1, 0]), foot, shaft)).toBeNull();
    });
});

describe('camp3dExitAt', () => {
    it("takes a click anywhere on the road mouth, not just the 2D trigger's 8 px strip, onto the road patch the plot's click test reads", () => {
        // The trigger, the patch, the trail in the bank and the road's verges.
        for (const at of [{ x: 387, y: 312 }, { x: 350, y: 310 }, { x: 405, y: 312 }, { x: 370, y: 298 }, { x: 370, y: 326 }]) {
            const tap = camp3dExitAt(lookingAt(at), at, flatCamp());
            expect(tap, `${at.x}, ${at.y}`).not.toBeNull();
            expect(tap!.piece).toBeNull();
            // `DistrictScene.clickTargetAt` hits an exit on its trigger or its patch.
            expect(inRect(tap!.point, FOREST_HOME.path)).toBe(true);
        }
    });

    it("keeps the camp's own ground: a click off the mouth is no exit", () => {
        for (const at of [{ x: 330, y: 312 }, { x: 370, y: 290 }, { x: 370, y: 334 }, { x: 200, y: 200 }]) {
            expect(camp3dExitAt(lookingAt(at), at, flatCamp()), `${at.x}, ${at.y}`).toBeNull();
        }
    });

    it('takes a click on the gold shaft over the ground behind it, onto the road', () => {
        const foot = { x: 387 * PER_PX, z: 312 * PER_PX };
        // Level at mid-height through the shaft, landing on ground well past the mouth.
        const through = ray([foot.x - 6, 1.5, foot.z], [foot.x + 6, 1.4, foot.z]);
        const behind = { x: 387 + 300, y: 312 };
        const tap = camp3dExitAt(through, behind, flatCamp());
        expect(tap).not.toBeNull();
        expect(inRect(tap!.point, FOREST_HOME.path)).toBe(true);
        // And with nothing behind it at all (the sky).
        expect(camp3dExitAt(through, null, flatCamp())).not.toBeNull();
    });

    it('stands the shaft on the ground the walker stands on, as the beacon is drawn', () => {
        const foot = { x: 387 * PER_PX, z: 312 * PER_PX };
        // Level at y 1.5: on ground at 0 it passes through the shaft; on ground raised to 2 it passes under its foot.
        const level = ray([foot.x - 6, 1.5, foot.z], [foot.x + 6, 1.5, foot.z]);
        expect(camp3dExitAt(level, null, flatCamp([FOREST_HOME], 0))).not.toBeNull();
        expect(camp3dExitAt(level, null, flatCamp([FOREST_HOME], 2))).toBeNull();
    });

    it('lets ground nearer the lens than the shaft keep its click', () => {
        const foot = { x: 387 * PER_PX, z: 312 * PER_PX };
        const through = ray([foot.x - 6, 1.5, foot.z], [foot.x + 6, 1.4, foot.z]);
        // A rise between the lens and the shaft, far off the mouth.
        const nearer = { x: (foot.x - 3) / PER_PX, y: 312 };
        expect(camp3dExitAt(through, nearer, flatCamp())).toBeNull();
    });

    it('is the drawn beacon, padded', () => {
        expect(CAMP_EXIT_SHAFT.radius).toBeGreaterThan(CAMP_3D.exit.beacon.radius);
        expect(CAMP_EXIT_SHAFT.height).toBe(CAMP_3D.exit.beacon.height);
    });

    it('is nothing on a camp with no road of its own', () => {
        const at = { x: 387, y: 312 };
        expect(camp3dExitAt(lookingAt(at), at, flatCamp([]))).toBeNull();
    });
});
