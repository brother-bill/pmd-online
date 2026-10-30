import * as THREE from 'three';

import { COLOSSEUM_3D } from '../../shared/config/colosseum-3d.config';
import { TILE } from '../../core/scenes/colosseum/colosseum-layout';
import type { MirrorSprite } from './colosseum-3d-mirror';

/**
 * The 3D arena's camera (prototype): a fixed heading, looking north into
 * the pit from above the south stands, as the 2D view looks down on it.
 * The heading never turns, so every sprite row the 2D game picks (a fighter
 * facing up-right, a crowd facing the pit) reads the same from here.
 *
 * It does what the 2D camera does, in 3D: between bouts it frames the pit
 * and its apron inside the room the HUD leaves; while a bout plays it
 * follows the standing fighters, never closer than the bout's zoom ceiling.
 * And it settles on a SPRITE SCALE: the distance is chosen so one texel at
 * the framed point is exactly one of the clean steps (`scaleSteps`), the
 * way the 2D camera picks its zoom from steps.
 */

/** A rectangle of ground (tiles) and how high above it must stay in frame. */
export interface GroundRect {
    x0: number;
    z0: number;
    x1: number;
    z1: number;
    /** Tiles above the ground that must also fit (heads, bars). */
    top: number;
}

/** A part of the canvas, as fractions of it (0..1, y down), the picture may use. */
export interface ViewRect {
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface CameraGoal {
    target: THREE.Vector3;
    distance: number;
    /** Screen px per texel this distance gives at the target (a clean step). */
    scale: number;
}

const C = COLOSSEUM_3D.camera;

/** The direction the camera looks (unit), fixed. */
export function lookDirection(out = new THREE.Vector3()): THREE.Vector3 {
    const pitch = THREE.MathUtils.degToRad(C.pitchDeg);
    return out.set(0, -Math.sin(pitch), -Math.cos(pitch));
}

/** Screen px per world unit at `distance` along the view axis, for a canvas `heightPx` tall. */
export function pxPerWorld(distance: number, heightPx: number, fovDeg = C.fovDeg): number {
    return heightPx / (2 * distance * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
}

/** The distance that draws one texel `scale` px tall at the target. */
export function distanceForScale(scale: number, heightPx: number, fovDeg = C.fovDeg): number {
    const pxPerUnit = scale / COLOSSEUM_3D.worldPerTexel;
    return heightPx / (2 * pxPerUnit * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
}

/** The largest clean step not over `scale` (the smallest step when none is). */
export function snapScale(scale: number, steps: readonly number[] = COLOSSEUM_3D.scaleSteps): number {
    let best = steps[0]!;
    for (const s of steps) if (s <= scale + 1e-6) best = s;
    return best;
}

const scratch = {
    cam: new THREE.PerspectiveCamera(),
    v: new THREE.Vector3(),
    dir: new THREE.Vector3(),
};

/** Place `camera` for a target and distance (fixed heading). */
export function placeCamera(camera: THREE.PerspectiveCamera, target: THREE.Vector3, distance: number): void {
    const dir = lookDirection(scratch.dir);
    camera.position.copy(target).addScaledVector(dir, -distance);
    camera.lookAt(target);
    camera.updateMatrixWorld(true);
}

/** NDC box of the rect's eight corners seen from (target, distance). */
function projectedBox(rect: GroundRect, target: THREE.Vector3, distance: number, aspect: number): { x0: number; x1: number; y0: number; y1: number } {
    const cam = scratch.cam;
    cam.fov = C.fovDeg;
    cam.aspect = aspect;
    cam.near = 0.1;
    cam.far = 1000;
    cam.updateProjectionMatrix();
    placeCamera(cam, target, distance);
    const box = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
    for (const x of [rect.x0, rect.x1]) {
        for (const z of [rect.z0, rect.z1]) {
            for (const y of [0, rect.top]) {
                const p = scratch.v.set(x, y, z).project(cam);
                box.x0 = Math.min(box.x0, p.x);
                box.x1 = Math.max(box.x1, p.x);
                box.y0 = Math.min(box.y0, p.y);
                box.y1 = Math.max(box.y1, p.y);
            }
        }
    }
    return box;
}

/**
 * Frame `rect` inside `view` of a canvas `canvasPx` big: the target and the
 * distance at which it fits, then pushed out to the nearest clean sprite
 * scale (never closer than `maxScale`), and re-centred.
 */
export function frameRect(
    rect: GroundRect,
    view: ViewRect,
    canvasPx: { w: number; h: number },
    opts: { maxScale?: number; minScale?: number } = {},
): CameraGoal {
    const aspect = canvasPx.w / Math.max(1, canvasPx.h);
    // The view's NDC box (y up).
    const vx0 = view.x * 2 - 1;
    const vx1 = (view.x + view.w) * 2 - 1;
    const vy1 = 1 - view.y * 2;
    const vy0 = 1 - (view.y + view.h) * 2;
    const target = new THREE.Vector3((rect.x0 + rect.x1) / 2, 0, (rect.z0 + rect.z1) / 2);
    let distance = 60;
    const right = new THREE.Vector3(1, 0, 0);
    // The ground direction that moves the picture up: north (-z).
    for (let i = 0; i < 8; i++) {
        const box = projectedBox(rect, target, distance, aspect);
        const k = Math.max((box.x1 - box.x0) / (vx1 - vx0), (box.y1 - box.y0) / (vy1 - vy0));
        distance *= k;
        const after = projectedBox(rect, target, distance, aspect);
        const units = (2 * distance * Math.tan(THREE.MathUtils.degToRad(C.fovDeg) / 2));
        const dx = ((after.x0 + after.x1) / 2 - (vx0 + vx1) / 2) / 2 * units * aspect;
        const dy = ((after.y0 + after.y1) / 2 - (vy0 + vy1) / 2) / 2 * units;
        target.addScaledVector(right, dx);
        // A screen-up shift is a move north on the ground, longer by the pitch.
        target.z -= dy / Math.sin(THREE.MathUtils.degToRad(C.pitchDeg));
    }
    // To a clean scale at the target.
    const fit = pxPerWorld(distance, canvasPx.h) * COLOSSEUM_3D.worldPerTexel;
    let scale = snapScale(Math.min(fit, opts.maxScale ?? Infinity));
    if (opts.minScale !== undefined) scale = Math.max(scale, snapScale(opts.minScale));
    const snapped = distanceForScale(scale, canvasPx.h);
    // Re-centre at the snapped distance (the rect now sits inside with room).
    for (let i = 0; i < 3; i++) {
        const box = projectedBox(rect, target, snapped, aspect);
        const units = (2 * snapped * Math.tan(THREE.MathUtils.degToRad(C.fovDeg) / 2));
        target.x += ((box.x0 + box.x1) / 2 - (vx0 + vx1) / 2) / 2 * units * aspect;
        target.z -= (((box.y0 + box.y1) / 2 - (vy0 + vy1) / 2) / 2 * units) / Math.sin(THREE.MathUtils.degToRad(C.pitchDeg));
    }
    return { target, distance: snapped, scale };
}

/**
 * The ground box round the standing fighters' feet (tiles), or null when
 * none stands. `sprites` are what the mirror read (`readMirror`), `standing`
 * the presenter's own `alive` for an id, and `feetPx` how far below a
 * fighter sprite's origin its feet are. Standing is never the sprite's
 * alpha: the hit flash blinks a struck body out three times, and a box that
 * dropped it on each blink swung the camera to the other fighters and back
 * on every hit (owner 2026-10-29: "the screen shakes and it's jarring").
 */
export function standingBox(
    sprites: readonly Pick<MirrorSprite, 'obj' | 'role' | 'id'>[],
    standing: (id: string) => boolean,
    feetPx: number,
): { x0: number; z0: number; x1: number; z1: number } | null {
    let box: { x0: number; z0: number; x1: number; z1: number } | null = null;
    for (const s of sprites) {
        if (s.role !== 'fighter' || !s.id || !standing(s.id)) continue;
        const x = s.obj.x / TILE;
        const z = (s.obj.y + feetPx) / TILE;
        box = box ? { x0: Math.min(box.x0, x), z0: Math.min(box.z0, z), x1: Math.max(box.x1, x), z1: Math.max(box.z1, z) } : { x0: x, z0: z, x1: x, z1: z };
    }
    return box;
}

/** Exponential approach: the share of the way to close after `dt` seconds. */
export function settle(dt: number, sec = C.settleSec): number {
    return 1 - Math.exp(-dt / Math.max(1e-3, sec / 3));
}
