import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { COLOSSEUM_3D } from '../../shared/config/colosseum-3d.config';
import { TILE } from '../../core/scenes/colosseum/colosseum-layout';
import type { MirrorSprite } from './colosseum-3d-mirror';
import { distanceForScale, frameRect, lookDirection, placeCamera, pxPerWorld, settle, snapScale, standingBox, type ViewRect } from './colosseum-3d-camera';

const CANVAS = { w: 1920, h: 1080 };
const FULL: ViewRect = { x: 0, y: 0, w: 1, h: 1 };

/** The rect's eight corners on screen (px, y down) from a goal. */
function screenBox(rect: { x0: number; z0: number; x1: number; z1: number; top: number }, goal: ReturnType<typeof frameRect>) {
    const cam = new THREE.PerspectiveCamera(COLOSSEUM_3D.camera.fovDeg, CANVAS.w / CANVAS.h, 0.1, 1000);
    placeCamera(cam, goal.target, goal.distance);
    const box = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
    for (const x of [rect.x0, rect.x1]) {
        for (const z of [rect.z0, rect.z1]) {
            for (const y of [0, rect.top]) {
                const p = new THREE.Vector3(x, y, z).project(cam);
                const sx = (p.x * 0.5 + 0.5) * CANVAS.w;
                const sy = (0.5 - p.y * 0.5) * CANVAS.h;
                box.x0 = Math.min(box.x0, sx);
                box.x1 = Math.max(box.x1, sx);
                box.y0 = Math.min(box.y0, sy);
                box.y1 = Math.max(box.y1, sy);
            }
        }
    }
    return box;
}

describe('the Colosseum 3D camera', () => {
    it('looks north and down at the pitch', () => {
        const d = lookDirection();
        expect(d.x).toBe(0);
        expect(d.z).toBeLessThan(0);
        expect(THREE.MathUtils.radToDeg(Math.asin(-d.y))).toBeCloseTo(COLOSSEUM_3D.camera.pitchDeg, 6);
    });

    it('turns a sprite scale into a distance and back', () => {
        const d = distanceForScale(2, 1080);
        expect(pxPerWorld(d, 1080) * COLOSSEUM_3D.worldPerTexel).toBeCloseTo(2, 9);
    });

    it('snaps down to a clean step', () => {
        expect(snapScale(2.4)).toBe(2);
        expect(snapScale(2.5)).toBe(2.5);
        expect(snapScale(0.3)).toBe(COLOSSEUM_3D.scaleSteps[0]);
    });

    it('frames a rect inside the room the HUD leaves, at a clean step', () => {
        const rect = { x0: 10, z0: 10, x1: 44, z1: 30, top: 2.2 };
        const view: ViewRect = { x: 0, y: 72 / 1080, w: (1920 - 560) / 1920, h: (1080 - 72 - 16) / 1080 };
        const goal = frameRect(rect, view, CANVAS);
        expect(COLOSSEUM_3D.scaleSteps).toContain(goal.scale);
        const box = screenBox(rect, goal);
        expect(box.x0).toBeGreaterThanOrEqual(-0.5);
        expect(box.x1).toBeLessThanOrEqual(1920 - 560 + 0.5);
        expect(box.y0).toBeGreaterThanOrEqual(72 - 0.5);
        expect(box.y1).toBeLessThanOrEqual(1080 - 16 + 0.5);
        // Centred in that room.
        expect((box.x0 + box.x1) / 2).toBeCloseTo((1920 - 560) / 2, 0);
        expect((box.y0 + box.y1) / 2).toBeCloseTo(72 + (1080 - 72 - 16) / 2, 0);
    });

    it('never comes closer than the ceiling, nor further than the floor', () => {
        const tiny = { x0: 20, z0: 20, x1: 22, z1: 21, top: 2.2 };
        expect(frameRect(tiny, FULL, CANVAS, { maxScale: 3 }).scale).toBe(3);
        const huge = { x0: 0, z0: 0, x1: 200, z1: 120, top: 2.2 };
        expect(frameRect(huge, FULL, CANVAS, { minScale: 1.5 }).scale).toBe(1.5);
    });

    it('settles exponentially, and fully at once for a long frame', () => {
        expect(settle(0)).toBe(0);
        expect(settle(1 / 60)).toBeGreaterThan(0);
        expect(settle(1 / 60)).toBeLessThan(0.2);
        expect(settle(5)).toBeCloseTo(1, 6);
    });
});

describe('the Colosseum 3D action camera on a hit', () => {
    const FEET = 8;
    /** A fighter sprite as the mirror reads it, at tile (tx, ty). */
    const fighter = (id: string, tx: number, ty: number, alpha = 1): MirrorSprite => ({
        role: 'fighter',
        id,
        obj: { type: 'Sprite', name: `colosseum-${id}`, visible: true, alpha, depth: 100, x: tx * TILE, y: ty * TILE },
    });

    it('keeps a struck fighter in frame through its hit flash, so the camera does not swing', () => {
        const standing = () => true;
        const before = standingBox([fighter('r0', 3, 5), fighter('b0', 9, 6)], standing, FEET);
        // Each blink of the flash puts the struck body at alpha 0; it still stands.
        const blinkedOut = standingBox([fighter('r0', 3, 5), fighter('b0', 9, 6, 0)], standing, FEET);
        expect(blinkedOut).toEqual(before);
        expect(before).toEqual({ x0: 3, z0: 5 + FEET / TILE, x1: 9, z1: 6 + FEET / TILE });
    });

    it('lets a fighter go once the presenter has it fallen, and frames nobody when none stands', () => {
        const sprites = [fighter('r0', 3, 5), fighter('b0', 9, 6)];
        expect(standingBox(sprites, id => id === 'r0', FEET)).toEqual({ x0: 3, z0: 5 + FEET / TILE, x1: 3, z1: 5 + FEET / TILE });
        expect(standingBox(sprites, () => false, FEET)).toBeNull();
    });

    it('frames only fighters, not props, hosts or particles', () => {
        const host: MirrorSprite = { role: 'host', obj: { ...fighter('h', 20, 1).obj, name: 'host' } };
        expect(standingBox([fighter('r0', 3, 5), host], () => true, FEET)).toEqual({ x0: 3, z0: 5 + FEET / TILE, x1: 3, z1: 5 + FEET / TILE });
    });
});
