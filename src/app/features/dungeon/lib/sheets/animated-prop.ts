import type Phaser from 'phaser';
import {
    animatedObject,
    animatedObjectRepeat,
    type AnimatedObject,
} from '../../../../shared/config/animated-objects.config';
import type { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';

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
    /**
     * Frame 0 of EVERY row, top to bottom — `[stillFrame]` for a one-row
     * strip. A style wall (`home-style.config.ts`) is one 24×48 picture, but
     * the sheet pipeline cuts a single column twice as tall as it is wide
     * into two 24×24 rows ("vertical strip inferred"), so the column is only
     * whole when every row is drawn.
     */
    rowFrames: readonly string[];
    /** Registered animation key, or null when the atlas has no animation. */
    anim: string | null;
    /** Frames in the strip, from the manifest — never typed in the game. */
    frames: number;
    spec: AnimatedObject;
}

/**
 * The frame name the sheet generator emits for column 0 of a row (row 0 by
 * default). Every flat category shares the `<key>_<row:03d>_<col:03d>.png`
 * scheme (doc 30 §3).
 */
export function stillFrameName(sheetKey: string, row = 0): string {
    return `${sheetKey}_${row.toString().padStart(3, '0')}_000.png`;
}

/**
 * Load a strip's atlas and register its animation at the rate the CALLER
 * states. Resolves false for an unknown key or a 404.
 *
 * The rate is a parameter rather than a lookup because since D3 (doc 31
 * §2.2) not every animated strip is a prop: a wallpaper or a floor is an
 * `objects/` sheet too, and its rate lives on the swatch row — there is no
 * furniture row for a wall to hang an `ANIMATED_OBJECTS` entry off.
 */
export async function ensureSheetStrip(
    scene: Phaser.Scene,
    loader: SheetLoaderService,
    sheetKey: string,
    spec: AnimatedObject,
): Promise<boolean> {
    return loader.ensureLoaded(
        scene,
        'objects',
        sheetKey,
        spec.fps,
        animatedObjectRepeat(spec),
    );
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
    return ensureSheetStrip(scene, loader, sheetKey, spec);
}

/**
 * The handle for an ALREADY loaded strip, at a stated rate — the synchronous
 * half, for callers (the interior set) that redraw inside a signal effect and
 * cannot await. Returns null until `ensureSheetStrip` has resolved.
 */
export function sheetStripHandle(
    scene: Phaser.Scene,
    loader: SheetLoaderService,
    sheetKey: string,
    spec: AnimatedObject,
): AnimatedPropHandle | null {
    const sheet = loader.get('objects', sheetKey);
    if (!sheet) return null;
    const texture = loader.textureKey('objects', sheetKey);
    if (!scene.textures.exists(texture)) return null;
    return {
        texture,
        stillFrame: stillFrameName(sheetKey),
        rowFrames: Array.from({ length: Math.max(1, sheet.rows) }, (_, row) =>
            stillFrameName(sheetKey, row),
        ),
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
    return spec ? sheetStripHandle(scene, loader, sheetKey, spec) : null;
}

/**
 * The A6 phase rule, in one place (doc 30 §3.2, doc 31 §2.2).
 *
 * The start offset for anything animated that sits on a CELL: a placed prop,
 * and since D3 every cell of an animated wallpaper or floor. Derived from the
 * cell and nothing else — not a random draw, not a counter, not the object's
 * index in a list:
 *
 *  - a room is redrawn from scratch after every editor commit, and a bed of
 *    flowers that re-rolled its phase would ripple every time you put down a
 *    chair;
 *  - a VISITOR computes it from the snapshot's cells, so the owner and the
 *    guest see the same wall moving the same way.
 *
 * The two coefficients are coprime and different, which is what stops whole
 * diagonals of a floor from sharing a phase.
 */
export function cellPhase(x: number, y: number): number {
    return x * 3 + y * 5;
}

/**
 * Which way a strip played by use is running (`AnimatedObject.onUse`): its
 * verb taken (`'opening'`: forward, then the last frame held) or its use
 * over (`'closing'`: backward, ending back on frame 0). The names are the
 * 3D frame's effect kinds for the same runs (`WalkEffectKind`).
 */
export type UsedStripMotion = 'opening' | 'closing';

/**
 * The frame a strip played by use shows `elapsedMs` into a motion: the one
 * rule both views follow, so the 3D diary and the 2D one open on the same
 * beat. Frame 0 shows for its first `1000 / fps` ms, as a Phaser animation
 * starts on it. Reduce Motion skips the motion and shows where it ends: an
 * open diary is open, which is the state the player asked for, not
 * decoration (the camera's eases snap the same way).
 */
export function usedStripFrame(
    motion: UsedStripMotion,
    elapsedMs: number,
    frames: number,
    fps: number,
    reducedMotion: boolean,
): number {
    const last = Math.max(0, Math.floor(frames) - 1);
    const steps = reducedMotion || !(fps > 0) || !Number.isFinite(elapsedMs)
        ? last
        : Math.min(last, Math.max(0, Math.floor((elapsedMs * fps) / 1000)));
    return motion === 'opening' ? steps : last - steps;
}

/** A strip drawn on a placed piece, as a 3D view steps it (`Home3dStrips`). */
export interface PieceStrip {
    /** The piece's instance id. */
    readonly key?: string;
    readonly frames: number;
    readonly play: { readonly fps: number; readonly onUse?: true };
}

/**
 * The frame a piece's used strip shows at `nowMs` from a list of runs (a
 * 3D frame's effects, `opening` and `closing`, each stamped `startedMs`),
 * or undefined for a strip not played by use and for a used one no run
 * names (by its `key`), which holds frame 0. It lives here, beside
 * `usedStripFrame`, so the 3D views' lazy chunk carries one call rather
 * than the lookup (`home-3d-chunk.spec.ts` holds that chunk to its size).
 */
export function usedStripFrameAt(
    runs: readonly { readonly kind: string; readonly instanceId?: string; readonly startedMs: number }[] | undefined,
    strip: PieceStrip,
    nowMs: number,
    reducedMotion: boolean,
): number | undefined {
    if (!strip.play.onUse || strip.key === undefined) return undefined;
    const run = runs?.find(effect => effect.instanceId === strip.key && (effect.kind === 'opening' || effect.kind === 'closing'));
    return run && usedStripFrame(run.kind as UsedStripMotion, nowMs - run.startedMs, strip.frames, strip.play.fps, reducedMotion);
}

/** How long one run of a used strip lasts, ms: every frame for `1000 / fps` (0 without a rate). */
export function usedStripMs(frames: number, fps: number): number {
    return fps > 0 ? Math.round((Math.max(1, Math.floor(frames)) * 1000) / fps) : 0;
}

/**
 * Run a used strip's sprite one way (`usedStripFrame`'s motion): forward
 * on its own registered animation, which ends held on the last frame, or
 * backward on the same animation, ending on frame 0. Reduce Motion, or a
 * strip with no animation, sets the end frame at once.
 */
export function playUsedStrip(
    sprite: Phaser.GameObjects.Sprite,
    handle: AnimatedPropHandle,
    motion: UsedStripMotion,
    reducedMotion: boolean,
): void {
    if (reducedMotion || !handle.anim) {
        sprite.anims?.stop();
        const last = Math.max(0, handle.frames - 1);
        sprite.setFrame(motion === 'opening' ? usedStripEndFrame(handle, last) : handle.stillFrame);
        return;
    }
    if (motion === 'opening') sprite.play(handle.anim);
    else sprite.playReverse(handle.anim);
}

/** Column `index` of row 0 of a strip: the sheet generator's frame name (`stillFrameName`'s scheme). */
function usedStripEndFrame(handle: AnimatedPropHandle, index: number): string {
    return handle.stillFrame.replace(/_000\.png$/, `_${index.toString().padStart(3, '0')}.png`);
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
    // A strip played by use (the diary) waits on its verb: `playUsedStrip`.
    if (options.reducedMotion || !handle.anim || handle.spec.onUse) {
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
