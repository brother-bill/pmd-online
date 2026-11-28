import Phaser from 'phaser';
import { whiteFadeAlpha, whiteFlashAlpha, type WhiteFlashShape } from './white-flash-curve';

/**
 * The one white flash, drawn (owner R9; curve and numbers in
 * `white-flash-curve.ts` and `BALANCE.whiteFlash`).
 *
 * It is still the camera's own flash and fade, so it keeps what a camera
 * post-effect gives for free: it ignores zoom, covers only the camera it
 * belongs to and draws over everything in it, and a fade keeps every
 * event `fadeCameraOut` and the fade-in takeover settle on. What changes is
 * the WHITE: Phaser's flash starts at full white and falls off linearly, and
 * its fade is linear too. Both effects update on the scene's `update` event
 * and are read when the camera renders, so a `postupdate` listener in
 * between sets the effect's public `alpha` from the shared curve each frame.
 * The listener goes when the effect ends, when the camera starts another
 * effect of the same kind (that one is not ours to shape), or at shutdown.
 */

/** The part of a camera effect the curve is read off. */
interface RunningEffect {
    readonly progress: number;
    readonly isRunning: boolean;
}

/** The camera effect's alpha, the one value its render reads. */
interface Alpha {
    alpha: number;
}

interface Listeners {
    on(event: string, fn: () => void): unknown;
    once(event: string, fn: () => void): unknown;
    off(event: string, fn: () => void): unknown;
}

/** The half of a Phaser camera a white flash touches (a spec passes a double). */
export interface WhiteFlashCamera extends Listeners {
    readonly scene: { readonly events: Listeners };
    readonly flashEffect: RunningEffect & Alpha;
    /**
     * Phaser's typings mark the fade's `alpha` `@private` (the flash's is
     * public), but it is the same field its render reads; `white-flash.spec.ts`
     * drives the vendor `Fade.js` to pin that.
     */
    readonly fadeEffect: RunningEffect & { readonly direction: boolean };
    flash(duration: number, red: number, green: number, blue: number, force?: boolean): unknown;
}

const CAMERA_EVENTS = Phaser.Cameras.Scene2D.Events;
const SCENE_EVENTS = Phaser.Scenes.Events;

/**
 * Hold `effect.alpha` to `alphaAt(progress)` for the run the camera has just
 * started. Applied once at once, so the frame it starts on is already shaped.
 */
function shapeRun(
    camera: WhiteFlashCamera,
    effect: RunningEffect & Alpha,
    takeovers: readonly string[],
    alphaAt: (progress: number) => number,
    restAlpha?: number,
): void {
    const events = camera.scene.events;
    const apply = (): void => {
        if (!effect.isRunning) {
            stop();
            return;
        }
        effect.alpha = alphaAt(effect.progress);
    };
    const stop = (): void => {
        events.off(SCENE_EVENTS.POST_UPDATE, apply);
        events.off(SCENE_EVENTS.SHUTDOWN, stop);
        for (const event of takeovers) camera.off(event, stop);
        // Phaser's flash puts back the alpha it started from when it ends;
        // a flash cut short at shutdown leaves ours, so put Phaser's back.
        if (restAlpha !== undefined && !effect.isRunning) effect.alpha = restAlpha;
    };
    events.on(SCENE_EVENTS.POST_UPDATE, apply);
    events.once(SCENE_EVENTS.SHUTDOWN, stop);
    for (const event of takeovers) camera.once(event, stop);
    apply();
}

/**
 * Draw one white flash of `shape` on `camera`, restarting one already up.
 * Returns how long it is on screen, ms.
 */
export function playWhiteFlash(camera: WhiteFlashCamera, shape: WhiteFlashShape): number {
    if (shape.totalMs <= 0 || shape.peak <= 0) return 0;
    const effect = camera.flashEffect;
    // Phaser's flash starts from, and ends back on, the alpha it finds: 1,
    // its own default, whatever a flash cut short left there.
    effect.alpha = 1;
    camera.flash(shape.totalMs, 255, 255, 255, true);
    shapeRun(
        camera,
        effect,
        [CAMERA_EVENTS.FLASH_START],
        progress => whiteFlashAlpha(shape, progress * shape.totalMs),
        1,
    );
    return shape.totalMs;
}

/**
 * Put the white fade `camera` has just started (`fadeOut` / `fadeIn` to or
 * from white) on the shared eased curve. Its length and its end (full white,
 * or none) are the caller's.
 */
export function softenWhiteFade(camera: WhiteFlashCamera): void {
    const effect = camera.fadeEffect;
    if (!effect.isRunning) return;
    shapeRun(
        camera,
        effect as typeof effect & Alpha,
        [CAMERA_EVENTS.FADE_OUT_START, CAMERA_EVENTS.FADE_IN_START],
        progress => whiteFadeAlpha(progress, effect.direction),
    );
}
