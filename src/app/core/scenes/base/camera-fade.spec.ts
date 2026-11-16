import { afterEach, describe, expect, it, vi } from 'vitest';
import { bounded, fadeCameraOut } from './camera-fade';
import { fadeCameraToBlack } from '../../../features/town/scenes/district/district-plumbing';
import { BALANCE } from '../../../shared/config/balance.config';
import { PHASER_EVENTS } from '../../../../testing/phaser.mock';

/**
 * The camera-fade event names, from the one place that keeps Phaser's
 * constants verbatim (reaching for `Phaser.Cameras.…` would import the real
 * bundle, which throws under jsdom). The app passes the bundle's own values
 * (`CAMERA_FADE_EVENTS`) into the same helper.
 */
const FADE = {
    outComplete: PHASER_EVENTS.Cameras.Scene2D.Events.FADE_OUT_COMPLETE,
    outStart: PHASER_EVENTS.Cameras.Scene2D.Events.FADE_OUT_START,
    inStart: PHASER_EVENTS.Cameras.Scene2D.Events.FADE_IN_START,
};

/**
 * A camera double with real emitter semantics for the one pair of events
 * the fade helper listens to — plus `fadeOut`/`fadeIn` that behave the way
 * `Phaser.Cameras.Scene2D.Effects.Fade` does: ONE effect, and a `fadeIn`
 * force-restarts it, so the fade-out it replaced never completes.
 */
function fakeCamera() {
    const listeners = new Map<string, (() => void)[]>();
    let running: 'out' | 'in' | null = null;
    const emit = (event: string): void => {
        const fns = listeners.get(event) ?? [];
        listeners.set(event, []);
        for (const fn of fns) fn();
    };
    return {
        fades: { out: 0, in: 0 },
        /** The RGB of the last `fadeOut`. */
        outColour: null as [number, number, number] | null,
        once(event: string, fn: () => void) {
            listeners.set(event, [...(listeners.get(event) ?? []), fn]);
            return this;
        },
        off(event: string, fn: () => void) {
            listeners.set(event, (listeners.get(event) ?? []).filter(l => l !== fn));
            return this;
        },
        fadeOut(_ms: number, r: number, g: number, b: number) {
            this.fades.out++;
            this.outColour = [r, g, b];
            running = 'out';
            emit(FADE.outStart);
            return this;
        },
        /** The arrival fade at the end of `DistrictScene.onCreate`. */
        fadeIn() {
            this.fades.in++;
            running = 'in';
            emit(FADE.inStart);
            return this;
        },
        /** The effect finishing on its own. */
        finishFadeOut() {
            if (running !== 'out') return;
            running = null;
            emit(FADE.outComplete);
        },
        /** Listeners still subscribed for either fade event. */
        pending() {
            return (
                (listeners.get(FADE.outComplete) ?? []).length +
                (listeners.get(FADE.inStart) ?? []).length
            );
        },
    };
}

describe('fadeCameraOut', () => {
    it('settles on its own completion and leaves no listener behind', async () => {
        const camera = fakeCamera();
        let settled = false;
        const fade = fadeCameraOut(camera as never, 300, FADE).then(() => {
            settled = true;
        });
        expect(camera.fades.out).toBe(1);
        expect(camera.outColour).toEqual([0, 0, 0]);
        expect(settled).toBe(false);
        camera.finishFadeOut();
        await fade;
        expect(settled).toBe(true);
        expect(camera.pending()).toBe(0);
    });

    it('settles when a fade-in takes the effect over mid-fade-out', async () => {
        // The regression: `DistrictScene.onCreate` fades the arrival IN as its
        // last act. A camera owns ONE fade effect and `fadeIn` force-restarts
        // it, so FADE_OUT_COMPLETE is never emitted for the fade it replaced —
        // and a promise waiting only on that event never resolves. That wedged
        // `PlotScene.enterInterior` with `dialogBusy`/`inputLocked` stuck true,
        // and the café's door exit the same way.
        const camera = fakeCamera();
        let settled = false;
        const fade = fadeCameraOut(camera as never, 300, FADE).then(() => {
            settled = true;
        });
        camera.fadeIn();
        await fade;
        expect(settled).toBe(true);
        expect(camera.pending()).toBe(0);
        // …and the late completion of the fade it replaced settles nothing
        // twice — the listeners came off with the first one.
        camera.finishFadeOut();
        expect(camera.pending()).toBe(0);
    });

    it('fades to white when asked, with the same takeover guard', async () => {
        // `CutsceneDirector.fadeToWhite` — the boss transition's wash.
        const camera = fakeCamera();
        const fade = fadeCameraOut(camera as never, 600, FADE, 'white');
        expect(camera.outColour).toEqual([255, 255, 255]);
        camera.fadeIn();
        await fade;
        expect(camera.pending()).toBe(0);
    });

    it('is still what the districts call fadeCameraToBlack', () => {
        expect(fadeCameraToBlack).toBe(fadeCameraOut);
    });
});

describe('bounded', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('returns the work, and clears its deadline timer when the work wins', async () => {
        vi.useFakeTimers();
        const result = bounded(Promise.resolve('beat'));
        expect(vi.getTimerCount()).toBe(1);
        await expect(result).resolves.toBe('beat');
        // The leak this replaced: four copies raced a bare setTimeout and
        // never cleared it, so every finished beat left an 8s timer behind.
        expect(vi.getTimerCount()).toBe(0);
    });

    it('clears the timer when the work rejects, and passes the rejection on', async () => {
        vi.useFakeTimers();
        const result = bounded(Promise.reject(new Error('torn down')));
        await expect(result).rejects.toThrow('torn down');
        expect(vi.getTimerCount()).toBe(0);
    });

    it('gives up with undefined at the BALANCE deadline when the work never settles', async () => {
        vi.useFakeTimers();
        let outcome: string | undefined = 'pending';
        const result = bounded(new Promise<string>(() => undefined)).then(v => {
            outcome = v;
        });
        await vi.advanceTimersByTimeAsync(BALANCE.cutsceneBeatDeadlineMs - 1);
        expect(outcome).toBe('pending');
        await vi.advanceTimersByTimeAsync(1);
        await result;
        expect(outcome).toBeUndefined();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('takes an explicit deadline over the default', async () => {
        vi.useFakeTimers();
        let done = false;
        const result = bounded(new Promise<void>(() => undefined), 50).then(() => {
            done = true;
        });
        await vi.advanceTimersByTimeAsync(50);
        await result;
        expect(done).toBe(true);
    });
});
