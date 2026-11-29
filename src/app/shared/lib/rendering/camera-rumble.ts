import Phaser from 'phaser';
import { cameraRumbleEnvelope, cameraRumbleOffset, type CameraRumbleShape } from './camera-rumble-curve';

/**
 * The one camera rumble, drawn (owner playtest 2026-11-29; curve and
 * numbers in `camera-rumble-curve.ts` and `BALANCE.cameraRumble`).
 *
 * It is still the camera's own shake, so it keeps what that gives for free:
 * it moves everything the camera draws (the weather and the story's
 * screen-pinned layers with the world, so nothing slides against the floor),
 * it is not clamped by the camera's bounds, and it starts and completes on
 * the camera's events. What changes is the OFFSET. Phaser's jumps to a new
 * random point every frame at full strength, scaled by the zoom twice (the
 * effect multiplies it by the zoom and the camera's matrix scales it
 * again). Here the shake is started at intensity 0, and a `postupdate`
 * listener (after the camera manager's `update` has written Phaser's zero,
 * before the render reads it) writes the curve's offset, in whole canvas
 * px, divided by the zoom the matrix multiplies it by. The listener goes
 * when the shake ends, when anything else starts a shake on the camera, or
 * at shutdown.
 *
 * Never stacked: while a rumble runs, one no stronger is dropped and a
 * stronger one takes over from the level the first had reached.
 */

interface Listeners {
    on(event: string, fn: () => void): unknown;
    once(event: string, fn: () => void): unknown;
    off(event: string, fn: () => void): unknown;
}

/**
 * Phaser's shake effect as the rumble drives it. Its typings mark the
 * offsets `@private`, but they are the fields its `preRender` translates
 * the camera by; `camera-rumble.spec.ts` drives the vendor `Shake.js` to pin
 * that.
 */
interface ShakeEffect {
    readonly isRunning: boolean;
    readonly progress: number;
    _offsetX: number;
    _offsetY: number;
}

/** The half of a Phaser camera a rumble touches (a spec passes a double). */
export interface RumbleCamera extends Listeners {
    readonly scene: { readonly events: Listeners };
    readonly zoom: number;
    readonly shakeEffect: unknown;
    shake(duration: number, intensity: number, force?: boolean): unknown;
}

/** What a camera is rumbling with now, so a second ask can be weighed against it. */
interface Running {
    readonly shape: CameraRumbleShape;
    readonly fromLevel: number;
    readonly effect: ShakeEffect;
}

const running = new WeakMap<RumbleCamera, Running>();

const CAMERA_EVENTS = Phaser.Cameras.Scene2D.Events;
const SCENE_EVENTS = Phaser.Scenes.Events;

/** The level, 0..1 of its own peak, the camera's rumble is at now; 0 when none runs. */
function levelNow(camera: RumbleCamera): { shape: CameraRumbleShape; level: number } | null {
    const now = running.get(camera);
    if (!now?.effect.isRunning) return null;
    return { shape: now.shape, level: cameraRumbleEnvelope(now.shape, now.effect.progress * now.shape.totalMs, now.fromLevel) };
}

/**
 * Rumble `camera` with `shape`. Returns how long it is on screen, ms, or 0
 * when it was dropped (a rumble at least as strong is running).
 */
export function playCameraRumble(camera: RumbleCamera, shape: CameraRumbleShape): number {
    if (shape.totalMs <= 0 || shape.amplitudePx <= 0) return 0;
    const current = levelNow(camera);
    if (current && current.shape.amplitudePx >= shape.amplitudePx) return 0;
    const fromLevel = current ? (current.level * current.shape.amplitudePx) / shape.amplitudePx : 0;

    // Our own start emits SHAKE_START before the listener below is on, so
    // only a shake somebody ELSE starts takes the camera back.
    camera.shake(shape.totalMs, 0, true);
    const effect = camera.shakeEffect as ShakeEffect;
    const run: Running = { shape, fromLevel, effect };
    running.set(camera, run);

    const events = camera.scene.events;
    const apply = (): void => {
        if (!effect.isRunning || running.get(camera) !== run) {
            stop();
            return;
        }
        const offset = cameraRumbleOffset(shape, effect.progress * shape.totalMs, fromLevel);
        const zoom = camera.zoom || 1;
        // Whole canvas px, so pixel art never smears between two of them.
        effect._offsetX = Math.round(offset.x) / zoom;
        effect._offsetY = Math.round(offset.y) / zoom;
    };
    const stop = (): void => {
        events.off(SCENE_EVENTS.POST_UPDATE, apply);
        events.off(SCENE_EVENTS.SHUTDOWN, stop);
        camera.off(CAMERA_EVENTS.SHAKE_START, stop);
        if (running.get(camera) === run) running.delete(camera);
    };
    events.on(SCENE_EVENTS.POST_UPDATE, apply);
    events.once(SCENE_EVENTS.SHUTDOWN, stop);
    camera.once(CAMERA_EVENTS.SHAKE_START, stop);
    apply();
    return shape.totalMs;
}
