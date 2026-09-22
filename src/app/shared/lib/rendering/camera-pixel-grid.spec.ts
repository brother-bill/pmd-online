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
 * this module cares about, the way phaser 3.90.0 does them
 * (`Camera.preRender`, src/cameras/2d/Camera.js:489):
 *
 *   - lerps the scroll towards the follow target, then
 *   - `Math.floor`s it to a whole WORLD pixel if `roundPixels` is set, and
 *   - publishes `renderRoundPixels` for the batcher.
 *
 * No Phaser import: a real camera needs a game, a renderer and a canvas, and
 * none of them would make this assertion truer.
 */
function fakeCamera(zoom = 5): FollowingCamera & { follow?: { x: number; y: number } } {
    const cam: FollowingCamera & {
        follow?: { x: number; y: number };
        lerp: number;
        anchor: number;
    } = {
        scrollX: 0,
        scrollY: 0,
        zoomX: zoom,
        zoomY: zoom,
        roundPixels: true,
        renderRoundPixels: true,
        lerp: 0.1,
        anchor: 0,
        follow: undefined,
        startFollow(target, roundPixels = true, lerpX = 1) {
            cam.follow = target;
            cam.roundPixels = roundPixels;
            cam.lerp = lerpX;
            return cam;
        },
        preRender() {
            cam.renderRoundPixels =
                cam.roundPixels && Number.isInteger(cam.zoomX) && Number.isInteger(cam.zoomY);
            if (cam.follow) {
                cam.scrollX += (cam.follow.x - cam.anchor - cam.scrollX) * cam.lerp;
                cam.scrollY += (cam.follow.y - cam.anchor - cam.scrollY) * cam.lerp;
            }
            if (cam.roundPixels) {
                cam.scrollX = Math.floor(cam.scrollX);
                cam.scrollY = Math.floor(cam.scrollY);
            }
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
    it('leaves the scroll on the screen grid instead of the world grid', () => {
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

    it('keeps sprite rounding on — that half of roundPixels is wanted', () => {
        const cam = fakeCamera();
        installScreenPixelGrid(cam);
        cam.preRender();
        expect(cam.renderRoundPixels).toBe(true);
        expect(cam.roundPixels).toBe(true);
    });

    it('does not round at a fractional zoom, exactly as Phaser does not', () => {
        const cam = fakeCamera(2.5);
        cam.follow = { x: 137, y: 137 };
        installScreenPixelGrid(cam);
        cam.preRender();
        expect(cam.renderRoundPixels).toBe(false);
        // …and the scroll is left continuous rather than snapped to a grid
        // that would not put a texel on a whole screen pixel anyway.
        expect(cam.scrollX).toBeCloseTo(13.7, 10);
    });

    it('honours a camera that asked for no rounding at all', () => {
        const cam = fakeCamera();
        cam.roundPixels = false;
        cam.follow = { x: 137, y: 137 };
        installScreenPixelGrid(cam);
        cam.preRender();
        expect(cam.renderRoundPixels).toBe(false);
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

    it('restores Phaser behaviour when removed', () => {
        const cam = fakeCamera();
        cam.follow = { x: 137, y: 137 };
        installScreenPixelGrid(cam);
        removeScreenPixelGrid(cam);
        expect(hasScreenPixelGrid(cam)).toBe(false);
        cam.preRender();
        expect(cam.scrollX).toBe(Math.floor(cam.scrollX));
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

    it('re-following a new leader keeps the grid (the leader-switch path)', () => {
        const cam = fakeCamera();
        followDungeonLeader(cam, { x: 400, y: 300 }, 0.1);
        const promoted = { x: 424, y: 300 };
        followDungeonLeader(cam, promoted, 0.1);
        expect(cam.follow).toBe(promoted);
        expect(hasScreenPixelGrid(cam)).toBe(true);
    });
});
