import { describe, expect, it } from 'vitest';

import { CAMP_3D } from '../../../features/home/config/camp-3d.config';
import { HOME_3D_STAGE } from '../../../features/home/config/home-3d-stage.config';
import { HOME_3D } from '../../config/home-3d.config';
import { ActorSteadyScale, steadyScaleDistance, stickyTexelScale, texelScreenPx } from './pmd-actor-scale';
import { integerTexelScale } from './pmd-billboard-math';

/**
 * The size an actor's sprite is drawn at in a stage set (owner film,
 * 2026-11-27: "when pikachu is walking to the right, his sprite gets smaller
 * slightly which is jarring"). No three.js: a stage camera is `dist` from
 * its pivot, `polar` from straight down, and an actor stands `dz` world
 * units behind (-) or in front (+) of the pivot.
 */
const rad = (deg: number) => (deg * Math.PI) / 180;
const WORLD_PER_TEXEL = HOME_3D.worldPerTexel;

/** The camera's distance to feet `dz` off the pivot along the view's depth, `rise` the pivot's height over the ground. */
function distanceTo(dist: number, polar: number, dz: number, rise = 0): number {
    return Math.hypot(dist * Math.cos(polar) + rise, dist * Math.sin(polar) - dz);
}

const CAMP = { polar: CAMP_3D.camera.pitch, fov: rad(CAMP_3D.view.cameraFovDeg), rise: CAMP_3D.view.pivotRise, ...CAMP_3D.camera };
const ROOM = { polar: HOME_3D_STAGE.pitch, fov: rad(HOME_3D.cameraFovDeg), rise: 0, ...HOME_3D_STAGE };

describe('texelScreenPx', () => {
    it('is what integerTexelScale rounds', () => {
        for (const dist of [3, 6.2, 8.5, 15]) {
            expect(Math.max(1, Math.round(texelScreenPx(1 / 24, dist, rad(35), 1080)))).toBe(integerTexelScale(1 / 24, dist, rad(35), 1080));
        }
    });
});

describe('stickyTexelScale', () => {
    it('rounds with no history, and never below 1', () => {
        expect(stickyTexelScale(6.4, 0, 0.1)).toBe(6);
        expect(stickyTexelScale(6.6, 0, 0.1)).toBe(7);
        expect(stickyTexelScale(0.2, 0, 0.1)).toBe(1);
        expect(stickyTexelScale(6.6, 6.3, 0.1)).toBe(7);
    });

    it('holds the scale it had until the size is past the boundary by the hysteresis, both ways', () => {
        expect(stickyTexelScale(6.55, 6, 0.1)).toBe(6);
        expect(stickyTexelScale(6.61, 6, 0.1)).toBe(7);
        expect(stickyTexelScale(6.45, 7, 0.1)).toBe(7);
        expect(stickyTexelScale(6.39, 7, 0.1)).toBe(6);
        // A jump of more than a step lands on the rounded size, not one step along.
        expect(stickyTexelScale(9.2, 6, 0.1)).toBe(9);
    });

    it('never dithers on a size resting at a boundary', () => {
        let scale = stickyTexelScale(6.4, 0, 0.1);
        const seen = new Set<number>();
        for (let i = 0; i < 200; i++) {
            scale = stickyTexelScale(6.5 + Math.sin(i * 1.7) * 0.05, scale, 0.1);
            seen.add(scale);
        }
        expect([...seen]).toEqual([6]);
    });

    it('keeps what it had for a size that is not a number', () => {
        expect(stickyTexelScale(Number.NaN, 5, 0.1)).toBe(5);
        expect(stickyTexelScale(Number.NaN, 0, 0.1)).toBe(1);
    });
});

describe('steadyScaleDistance', () => {
    it('is the reference at a share of 0, the actor\'s own at 1, and the geometric mean of the two at a half', () => {
        expect(steadyScaleDistance(12, 8, 0)).toBe(8);
        expect(steadyScaleDistance(12, 8, 1)).toBe(12);
        expect(steadyScaleDistance(12, 8, 0.5)).toBeCloseTo(Math.sqrt(12 * 8), 9);
        expect(steadyScaleDistance(12, 8, 7)).toBe(12);
        expect(steadyScaleDistance(12, 8, -1)).toBe(8);
    });
});

describe('the config both views read (HOME_3D.actorSteadySize)', () => {
    it('holds every actor at the view\'s one size, with a hysteresis under half a step', () => {
        expect(HOME_3D.actorSteadySize.depthShare).toBe(0);
        expect(HOME_3D.actorSteadySize.hysteresisPx).toBeGreaterThan(0);
        expect(HOME_3D.actorSteadySize.hysteresisPx).toBeLessThan(0.5);
    });
});

describe.each([
    ['the camp', CAMP, [-3.75, -1, -0.35, 0, 0.35, 1, 3.75]],
    ['the room', ROOM, [-2.5, -1.5, -0.5, 0, 0.5, 1.5, 2.5]],
] as const)('ActorSteadyScale in %s', (_name, view, depths) => {
    const HEIGHTS = [1080, 1688, 480];
    const DISTANCES = [view.minDistance, view.startDistance, view.maxDistance];

    it('BEFORE: sized by its own distance, a walker changed size across the depths it walks', () => {
        // The old rule, kept here as the measure of what the steady size removes.
        const sizes = depths.map(dz => integerTexelScale(WORLD_PER_TEXEL, distanceTo(view.startDistance, view.polar, dz, view.rise), view.fov, 1080));
        expect(new Set(sizes).size).toBeGreaterThan(2);
        expect(Math.max(...sizes) / Math.min(...sizes)).toBeGreaterThan(1.5);
    });

    it('draws every actor at one whole scale wherever it stands: nearest over farthest is exactly 1', () => {
        for (const height of HEIGHTS) {
            for (const dist of DISTANCES) {
                const steady = new ActorSteadyScale(HOME_3D.actorSteadySize);
                steady.step(WORLD_PER_TEXEL, dist, view.fov, height);
                const sizes = depths.map(dz => {
                    const own = distanceTo(dist, view.polar, dz, view.rise);
                    // What `PmdBillboard.update` does with `scaleDistance`.
                    return stickyTexelScale(texelScreenPx(WORLD_PER_TEXEL, steady.distanceFor(own), view.fov, height), 0, steady.hysteresisPx);
                });
                expect(new Set(sizes).size).toBe(1);
                expect(sizes[0]).toBe(steady.pxPerTexel);
                expect(Number.isInteger(sizes[0])).toBe(true);
                // The size an actor standing ON the pivot always had: nothing changes there.
                expect(sizes[0]).toBe(integerTexelScale(WORLD_PER_TEXEL, dist, view.fov, height));
            }
        }
    });

    it('holds through a walk: the camera trailing its walker by a dead zone and an ease never changes the size', () => {
        const steady = new ActorSteadyScale(HOME_3D.actorSteadySize);
        const seen = new Set<number>();
        for (let frame = 0; frame < 240; frame++) {
            steady.step(WORLD_PER_TEXEL, view.startDistance, view.fov, 1080);
            // The walker wanders up to a world unit either side of the pivot in depth.
            const own = distanceTo(view.startDistance, view.polar, Math.sin(frame / 20), view.rise);
            seen.add(stickyTexelScale(texelScreenPx(WORLD_PER_TEXEL, steady.distanceFor(own), view.fov, 1080), [...seen].at(-1) ?? 0, steady.hysteresisPx));
        }
        expect(seen.size).toBe(1);
    });

    it('changes only with the zoom, in whole steps, and does not dither where a zoom rests on a boundary', () => {
        const steady = new ActorSteadyScale(HOME_3D.actorSteadySize);
        const sizes: number[] = [];
        for (let dist = view.minDistance; dist <= view.maxDistance; dist += 0.01) {
            steady.step(WORLD_PER_TEXEL, dist, view.fov, 1080);
            sizes.push(steady.pxPerTexel);
        }
        // Zooming out only ever shrinks it, a step at a time.
        for (let i = 1; i < sizes.length; i++) {
            expect(sizes[i]).toBeLessThanOrEqual(sizes[i - 1]);
            expect(sizes[i - 1] - sizes[i]).toBeLessThanOrEqual(1);
        }
        // Rest the zoom exactly on the 6-to-5 boundary and wobble it by a thousandth: one size.
        const boundary = WORLD_PER_TEXEL * 1080 / (2 * Math.tan(view.fov / 2) * 5.5);
        const rested = new ActorSteadyScale(HOME_3D.actorSteadySize);
        rested.step(WORLD_PER_TEXEL, boundary * 0.98, view.fov, 1080);
        const held = new Set<number>();
        for (let i = 0; i < 100; i++) {
            rested.step(WORLD_PER_TEXEL, boundary * (1 + Math.sin(i * 2.3) * 0.001), view.fov, 1080);
            held.add(rested.pxPerTexel);
        }
        expect([...held]).toEqual([6]);
    });

    it('says how many times its true size a body is drawn, so its head mark and its shadow follow it', () => {
        const steady = new ActorSteadyScale(HOME_3D.actorSteadySize);
        steady.step(WORLD_PER_TEXEL, view.startDistance, view.fov, 1080);
        for (const dz of depths) {
            const own = distanceTo(view.startDistance, view.polar, dz, view.rise);
            // Drawn px a texel over the perspective px a texel there.
            expect(steady.worldScaleAt(own)).toBeCloseTo(steady.pxPerTexel / texelScreenPx(WORLD_PER_TEXEL, own, view.fov, 1080), 9);
            // 28 texels of head, lifted by it, project to 28 texels of drawn sprite: screen px = world / worldPerPx there.
            const worldPerPx = (2 * own * Math.tan(view.fov / 2)) / 1080;
            expect((HOME_3D.chatHeadWorld * steady.worldScaleAt(own)) / worldPerPx).toBeCloseTo(28 * steady.pxPerTexel, 6);
        }
        // Farther than the pivot it is drawn bigger than perspective, nearer smaller, and on it as it always was.
        expect(steady.worldScaleAt(distanceTo(view.startDistance, view.polar, depths[0], view.rise))).toBeGreaterThan(1);
        expect(steady.worldScaleAt(distanceTo(view.startDistance, view.polar, depths.at(-1)!, view.rise))).toBeLessThan(1);
    });

    it('is the actor\'s own size before its first step, and at a depth share of 1 (the old rule)', () => {
        const unset = new ActorSteadyScale(HOME_3D.actorSteadySize);
        expect(unset.distanceFor(7.3)).toBe(7.3);
        expect(unset.worldScaleAt(7.3)).toBe(1);
        const old = new ActorSteadyScale({ depthShare: 1, hysteresisPx: 0 });
        old.step(WORLD_PER_TEXEL, view.startDistance, view.fov, 1080);
        for (const dz of depths) {
            const own = distanceTo(view.startDistance, view.polar, dz, view.rise);
            // Within the half step the reference's own rounding moved it by.
            expect(Math.abs(texelScreenPx(WORLD_PER_TEXEL, old.distanceFor(own), view.fov, 1080) - texelScreenPx(WORLD_PER_TEXEL, own, view.fov, 1080)))
                .toBeLessThan(0.5 * (view.startDistance / own) + 1e-9);
        }
    });

    it('at a share between, gives back part of the depth in whole steps', () => {
        const half = new ActorSteadyScale({ depthShare: 0.5, hysteresisPx: 0.1 });
        half.step(WORLD_PER_TEXEL, view.startDistance, view.fov, 1080);
        const far = distanceTo(view.startDistance, view.polar, depths[0], view.rise);
        const near = distanceTo(view.startDistance, view.polar, depths.at(-1)!, view.rise);
        expect(half.pxAt(far)).toBeLessThanOrEqual(half.pxPerTexel);
        expect(half.pxAt(near)).toBeGreaterThanOrEqual(half.pxPerTexel);
        expect(half.pxAt(near) / half.pxAt(far)).toBeLessThan(
            integerTexelScale(WORLD_PER_TEXEL, near, view.fov, 1080) / integerTexelScale(WORLD_PER_TEXEL, far, view.fov, 1080),
        );
    });
});
