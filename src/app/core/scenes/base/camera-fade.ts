import type Phaser from 'phaser';
import { BALANCE } from '../../../shared/config/balance.config';
import { quietOnCancel } from './scene-load-cancelled';

/**
 * The two safe primitives every scene and cutscene awaits theater through:
 * a camera fade-out that always settles, and a beat deadline that always
 * fires (and is cleared when the beat wins).
 *
 * Deliberately `import type Phaser` only, so a spec can drive both against a
 * camera double without booting the bundle under jsdom. The event names come
 * in as a parameter for the same reason; the app passes
 * `CAMERA_FADE_EVENTS` (`camera-fade-events.ts`), read off the real bundle.
 */

/** The two camera events `fadeCameraOut` settles on. */
export interface CameraFadeEvents {
    /** `Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE`. */
    readonly outComplete: string;
    /** `Phaser.Cameras.Scene2D.Events.FADE_IN_START`. */
    readonly inStart: string;
}

/** What a fade-out fades TO. */
export type FadeColour = 'black' | 'white';

const FADE_RGB: Record<FadeColour, readonly [number, number, number]> = {
    black: [0, 0, 0],
    white: [255, 255, 255],
};

/**
 * Fade a camera out to black (or white), awaitably — and ALWAYS settle.
 *
 * A camera owns exactly one fade effect, and `Camera.fadeIn` restarts it with
 * `force = true` (Phaser's `Fade.start`): a fade-IN begun while a fade-out is
 * mid-flight takes the effect over, and `FADE_OUT_COMPLETE` is then never
 * emitted for the fade it replaced. A promise waiting on that event alone
 * never resolves, and every caller here is mid-transaction when it awaits, so
 * the wedge is not a dropped frame — it is a scene that takes no input again
 * until the page is reloaded (`PlotScene.enterInterior` strands `dialogBusy`
 * and `inputLocked` true; `leaveInterior` strands the player in a room it has
 * already torn down; the café's door exit strands the player behind
 * `inputLocked`).
 *
 * The collision is reachable, not theoretical: `DistrictScene.onCreate` fades
 * the arrival IN as its last act, so anything that fades out while the map is
 * still staging loses its completion event. Walking into your own front door
 * on a cold cache does it, and so did `__pmdTestApi.openPlotHouse`, which
 * retries from the first frame the walker exists — about one run in three,
 * which is how `animated-swatches.spec.ts` failed.
 *
 * So settle on the takeover as well. `FADE_IN_START` is the exact signal that
 * the effect is gone, which beats the dungeon's answer to the same hazard
 * (`DungeonScene.fadeToBlack` backs the event with a `setTimeout`): no wall
 * clock. The screen is fading in rather than solid by then, so the caller's
 * next step lands a beat early — that reads as the room appearing WITH the
 * map instead of after it, which is what the fade was for anyway.
 */
export function fadeCameraOut(
    camera: Phaser.Cameras.Scene2D.Camera,
    ms: number,
    events: CameraFadeEvents,
    colour: FadeColour = 'black',
): Promise<void> {
    return new Promise(resolve => {
        const settle = (): void => {
            camera.off(events.outComplete, settle);
            camera.off(events.inStart, settle);
            resolve();
        };
        // Both subscribed BEFORE the call: `fadeOut` emits FADE_OUT_START
        // inline, and a listener added after it would miss a takeover that
        // arrives in the same tick.
        camera.once(events.outComplete, settle);
        camera.once(events.inStart, settle);
        const [r, g, b] = FADE_RGB[colour];
        camera.fadeOut(ms, r, g, b);
    });
}

/**
 * Await a piece of Phaser theater, but never past `ms`. Tweens, walks and
 * delayedCalls only advance when the game loop steps — on a wedged or
 * starved loop (software-GL CI runners, throttled tabs) they simply never
 * resolve. The deadline is a DOM timer, which keeps firing regardless, so
 * the beat degrades to its dialog-only form (CDK dialogs are
 * Angular-rendered and don't need the game loop at all). Resolves
 * `undefined` on the deadline.
 *
 * The timer is cleared as soon as either side settles, so a beat that
 * finishes on time leaves nothing pending behind it (`open-save-database`'s
 * bound has the same shape). A cancelled step is not bounded away: it
 * rejects as cancelled, so the script stops rather than going on to the next
 * beat on a scene that has shut down.
 */
export function bounded<T>(
    work: Promise<T>,
    ms: number = BALANCE.cutsceneBeatDeadlineMs,
): Promise<T | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<undefined>(resolve => {
        timer = setTimeout(() => resolve(undefined), ms);
    });
    // A step its scene cancelled (`cutscene-run.ts`) stays a cancellation
    // here, as pre-handled as it was: `void bounded(director.panTo(...))`
    // leaves no unhandled rejection behind when the scene goes.
    return quietOnCancel(Promise.race([work, deadline]).finally(() => clearTimeout(timer)));
}
