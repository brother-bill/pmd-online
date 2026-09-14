import type Phaser from 'phaser';
import {
    animatedObject,
    animatedObjectRepeat,
    type AnimatedObject,
} from '../../../config/animated-objects.config';
import type { SheetLoaderService } from './sheet-loader.service';

/**
 * One animated `objects/` strip, mounted as a prop (design doc 30 §3.2, A6).
 *
 * The square and the plot both want the same four things — load the sheet,
 * make a sprite, start it on a frame of ITS OWN so a bed of flowers does not
 * sway in lockstep, and stand still under the reduced-motion opt-out — so
 * they share this rather than each growing their own copy.
 *
 * Nothing here throws or rejects. An animated prop is decoration on a path
 * that is already running (a room being redrawn after an editor commit, a
 * square being staged); a missing sheet draws nothing and the scene carries
 * on, which is the same contract `SheetLoaderService` itself keeps.
 */

/** A loaded strip, ready to mount. `anim` is null if registration failed. */
export interface AnimatedPropHandle {
    /** Namespaced atlas key (`sheet:objects:<key>`). */
    texture: string;
    /** Frame 0 of row 0 — what a still prop shows. */
    stillFrame: string;
    /** Registered animation key, or null when the atlas has no animation. */
    anim: string | null;
    /** Frames in the strip, from the manifest — never typed in the game. */
    frames: number;
    spec: AnimatedObject;
}

/**
 * The frame name the sheet generator emits for row 0, column 0. Every flat
 * category shares the `<key>_<row:03d>_<col:03d>.png` scheme (doc 30 §3).
 */
export function stillFrameName(sheetKey: string): string {
    return `${sheetKey}_000_000.png`;
}

/**
 * Load a strip's atlas and register its animation at the rate this sheet is
 * played at. Resolves false for a still square, an unknown key, or a 404.
 */
export async function ensureAnimatedProp(
    scene: Phaser.Scene,
    loader: SheetLoaderService,
    sheetKey: string,
): Promise<boolean> {
    const spec = animatedObject(sheetKey);
    if (!spec) return false;
    return loader.ensureLoaded(
        scene,
        'objects',
        sheetKey,
        spec.fps,
        animatedObjectRepeat(spec),
    );
}

/**
 * The handle for an ALREADY loaded strip — the synchronous half, for callers
 * (the interior set) that redraw inside a signal effect and cannot await.
 * Returns null until `ensureAnimatedProp` has resolved for this key.
 */
export function animatedPropHandle(
    scene: Phaser.Scene,
    loader: SheetLoaderService,
    sheetKey: string,
): AnimatedPropHandle | null {
    const spec = animatedObject(sheetKey);
    const sheet = loader.get('objects', sheetKey);
    if (!spec || !sheet) return null;
    const texture = loader.textureKey('objects', sheetKey);
    if (!scene.textures.exists(texture)) return null;
    return {
        texture,
        stillFrame: stillFrameName(sheetKey),
        anim: loader.resolveAnim(
            scene,
            'objects',
            sheetKey,
            'down',
            spec.fps,
            animatedObjectRepeat(spec),
        ),
        frames: Math.max(1, sheet.frames_per_row),
        spec,
    };
}

/**
 * Start a prop's sprite playing.
 *
 * `phase` is an arbitrary integer the caller derives from something stable
 * about the instance (its cell, its index in the ambient table) — NOT a
 * random number: the same room must redraw the same way after an editor
 * commit, and two players standing in the same square see the same flowers.
 * It is measured in frames, and turned into a start DELAY rather than a
 * start frame, which matters: a looping Phaser animation restarts at frame 0
 * on every repeat, so `startFrame` would stagger the first cycle and let the
 * whole bed snap back into lockstep one cycle later. Delaying the start
 * shifts the clock instead, and the offset survives every loop. The cost is
 * that a prop holds frame 0 for up to one cycle before it begins, which on a
 * swaying flower is indistinguishable from a flower that is not swaying yet.
 *
 * Under the app's reduced-motion opt-out the prop holds frame 0 (doc 30 A6
 * §5): the square still has flowers in it, they just do not move.
 */
export function playAnimatedProp(
    sprite: Phaser.GameObjects.Sprite,
    handle: AnimatedPropHandle,
    options: { phase?: number; reducedMotion?: boolean } = {},
): void {
    if (options.reducedMotion || !handle.anim) {
        sprite.setFrame(handle.stillFrame);
        return;
    }
    // A negative phase would delay by a negative time.
    const phase = (((options.phase ?? 0) % handle.frames) + handle.frames) % handle.frames;
    sprite.play({
        key: handle.anim,
        delay: Math.round((phase * 1000) / handle.spec.fps),
    });
}
