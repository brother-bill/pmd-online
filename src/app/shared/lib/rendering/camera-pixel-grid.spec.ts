import { describe, expect, it } from 'vitest';
import {
    followDungeonLeader,
    hasScreenPixelGrid,
    installScreenPixelGrid,
    removeScreenPixelGrid,
    snapToScreenPixel,
    type FollowingCamera,
} from './camera-pixel-grid';

/**
 * A stand-in for `Phaser.Cameras.Scene2D.Camera` that does the two things
 * this module cares about, the way phaser 4.2.1 does them
 * (`Camera#preRender`, src/cameras/2d/Camera.js:522-640):
 *
 *   - lerps the scroll towards the follow target — continuously, never
 *     floored, whatever `roundPixels` says — and
 *   - bakes that scroll into the view matrix (here just its translation:
 *     `e = -scrollX * zoom`), which is what the frame renders with.
 *
 * No Phaser import: a real camera needs a game, a renderer and a canvas, and
 * none of them would make this assertion truer.
 */
type FakeCamera = FollowingCamera & {
    follow?: { x: number; y: number };
    lerp: number;
    anchor: number;
    matrix: { e: number; f: number; translate(x: number, y: number): unknown };
};

function fakeCamera(zoom = 5): FakeCamera {
    const matrix = {
        e: 0,
        f: 0,
        translate(x: number, y: number) {
            matrix.e += x * cam.zoomX;
            matrix.f += y * cam.zoomY;
            return matrix;
        },
    };
    const cam: FakeCamera = {
        scrollX: 0,
        scrollY: 0,
        zoomX: zoom,
        zoomY: zoom,
        roundPixels: true,
        lerp: 0.1,
        anchor: 0,
        follow: undefined,
        matrix,
        startFollow(target, roundPixels = true, lerpX = 1) {
            cam.follow = target;
            cam.roundPixels = roundPixels;
            cam.lerp = lerpX;
            return cam;
        },
        preRender() {
            if (cam.follow) {
                cam.scrollX += (cam.follow.x - cam.anchor - cam.scrollX) * cam.lerp;
                cam.scrollY += (cam.follow.y - cam.anchor - cam.scrollY) * cam.lerp;
            }
            matrix.e = -cam.scrollX * cam.zoomX;
            matrix.f = -cam.scrollY * cam.zoomY;
        },
    };
    return cam;
}

describe('snapToScreenPixel', () => {
    it('quantises to 1 / zoom of a world pixel', () => {
        expect(snapToScreenPixel(10.17, 5)).toBeCloseTo(10.2, 10);
        expect(snapToScreenPixel(-10.17, 5)).toBeCloseTo(-10.2, 10);
    });

    it('passes a degenerate zoom through rather than dividing by it', () => {
        expect(snapToScreenPixel(10.17, 0)).toBe(10.17);
        expect(snapToScreenPixel(10.17, Number.NaN)).toBe(10.17);
    });
});

describe('installScreenPixelGrid', () => {
    it('leaves the scroll on the screen grid', () => {
        const cam = fakeCamera();
        cam.follow = { x: 100, y: 100 };
        installScreenPixelGrid(cam);
        cam.preRender();
        // 10% of 100 is 10 exactly; walk it forward to a fractional scroll.
        cam.follow = { x: 137, y: 137 };
        cam.preRender();
        expect(cam.scrollX).not.toBe(Math.floor(cam.scrollX));
        expect(Number.isInteger(Math.round(cam.scrollX * 5 * 1e6) / 1e6)).toBe(true);
    });

    it('moves THIS frame\'s matrix with the snap — Phaser 4 baked the unsnapped scroll into it', () => {
        const cam = fakeCamera();
        cam.follow = { x: 137.37, y: 0 };
        installScreenPixelGrid(cam);
        cam.preRender();
        // What the frame renders with is the snapped scroll, on a whole screen px.
        expect(cam.matrix.e).toBeCloseTo(-cam.scrollX * 5, 9);
        expect(Math.abs(cam.matrix.e - Math.round(cam.matrix.e))).toBeLessThan(1e-9);
    });

    it('leaves the scene\'s roundPixels as it set it', () => {
        const cam = fakeCamera();
        installScreenPixelGrid(cam);
        cam.preRender();
        expect(cam.roundPixels).toBe(true);
    });

    it('does not round at a fractional zoom, exactly as Phaser does not', () => {
        const cam = fakeCamera(2.5);
        cam.follow = { x: 137, y: 137 };
        installScreenPixelGrid(cam);
        cam.preRender();
        // The scroll is left continuous rather than snapped to a grid that
        // would not put a texel on a whole screen pixel anyway.
        expect(cam.scrollX).toBeCloseTo(13.7, 10);
    });

    it('honours a camera that asked for no rounding at all', () => {
        const cam = fakeCamera();
        cam.roundPixels = false;
        cam.follow = { x: 137, y: 137 };
        installScreenPixelGrid(cam);
        cam.preRender();
        expect(cam.scrollX).toBeCloseTo(13.7, 10);
    });

    it('is idempotent — a second install does not double-wrap', () => {
        const cam = fakeCamera();
        cam.follow = { x: 137, y: 137 };
        installScreenPixelGrid(cam);
        const once = cam.preRender;
        installScreenPixelGrid(cam);
        expect(cam.preRender).toBe(once);
    });

    it('is per camera — a second camera is untouched by the first install', () => {
        // Specs share module singletons; an `installed` flag in this module
        // would make this pass by accident in one worker and fail in another.
        const a = fakeCamera();
        const b = fakeCamera();
        installScreenPixelGrid(a);
        expect(hasScreenPixelGrid(a)).toBe(true);
        expect(hasScreenPixelGrid(b)).toBe(false);
    });

    it('restores Phaser behaviour when removed — a continuous scroll', () => {
        const cam = fakeCamera();
        cam.follow = { x: 137.37, y: 137 };
        installScreenPixelGrid(cam);
        removeScreenPixelGrid(cam);
        expect(hasScreenPixelGrid(cam)).toBe(false);
        cam.preRender();
        expect(cam.scrollX).toBeCloseTo(13.737, 10);
    });
});

describe('followDungeonLeader', () => {
    it('points the camera at the sprite with the shared lerp and the grid', () => {
        const cam = fakeCamera();
        const sprite = { x: 400, y: 300 };
        followDungeonLeader(cam, sprite, 0.1);
        expect(cam.follow).toBe(sprite);
        expect(cam.roundPixels).toBe(true);
        expect(hasScreenPixelGrid(cam)).toBe(true);
    });

    it('re-arms with the camera\'s own follow offset, never resetting it to 0', () => {
        const calls: unknown[][] = [];
        const cam = Object.assign(fakeCamera(), {
            followOffset: { x: 0, y: -23 },
            startFollow: (...args: unknown[]) => {
                calls.push(args);
            },
        });
        followDungeonLeader(cam, { x: 252, y: 204 }, 0.1);
        expect(calls).toEqual([[{ x: 252, y: 204 }, true, 0.1, 0.1, 0, -23]]);
    });

    it('re-following a new leader keeps the grid (the leader-switch path)', () => {
        const cam = fakeCamera();
        followDungeonLeader(cam, { x: 400, y: 300 }, 0.1);
        const promoted = { x: 424, y: 300 };
        followDungeonLeader(cam, promoted, 0.1);
        expect(cam.follow).toBe(promoted);
        expect(hasScreenPixelGrid(cam)).toBe(true);
    });
});
