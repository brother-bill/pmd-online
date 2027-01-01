/**
 * A road out of a map, from the fade to the handoff, with the one promise
 * that matters: it never ends on a black screen with no way out.
 *
 * Owner prod 2026-11-28: a fresh save that skipped the tutorial walked out of
 * its camp toward the plaza, the camera faded to black, and nothing came
 * back. The handoff had been refused (the square was never registered on
 * that path), the curtain went back up, and the map stayed faded out with
 * its walker locked. Whatever a road waits on (the fade, the 3D camp coming
 * down, a scene class, Phaser accepting the handoff) can fail or hang, so
 * the road is watched from start to finish:
 *
 * - the handoff is refused, or it throws, while the map is still the live
 *   one: give the map back at once;
 * - nothing has handed off within `deadlineMs`: give the map back. A hidden
 *   tab steps no frames and so cannot fade, so its clock waits for the tab
 *   to come back rather than calling a backgrounded tab a failure, and a
 *   handoff already on its way (the next scene's code downloading) is
 *   watched on, since it can still fail and leave the player here;
 * - the map shut down, or Phaser's handoff began: the road worked, and the
 *   next scene (and its curtain, which has its own Retry and way out) owns
 *   the screen.
 *
 * Phaser-free on purpose, so a spec drives every branch with plain promises.
 */

/** Why a road out gave the map back. */
export type DepartureFailure = 'refused' | 'error' | 'timeout';

export interface DepartureSteps {
    /** The fade to black. */
    fade(): Promise<void>;
    /** The handoff itself (`DistrictScene.departTo`). */
    handOff(): Promise<void> | void;
    /** Is the map still running? False once it has shut down. */
    live(): boolean;
    /** Has Phaser's handoff out of the map begun (`BaseScene.handingOff`)? */
    leaving(): boolean;
    /** Is the page hidden (no frames are stepped)? */
    hidden(): boolean;
    /** The road failed: put the map back in the player's hands. Called at most once. */
    giveBack(reason: DepartureFailure, error?: unknown): void;
}

export interface DepartureTimers {
    set(fn: () => void, ms: number): unknown;
    clear(handle: unknown): void;
}

const DOM_TIMERS: DepartureTimers = {
    set: (fn, ms) => setTimeout(fn, ms),
    clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * Run one road out. Resolves once it is settled one way or the other (the
 * handoff began, the map went away, or the map was given back). The returned
 * `cancel` settles it without giving anything back (the map shutting down
 * by some other way).
 */
export function runDeparture(
    steps: DepartureSteps,
    deadlineMs: number,
    timers: DepartureTimers = DOM_TIMERS,
): { readonly done: Promise<void>; cancel(): void } {
    let settled = false;
    let timer: unknown;
    let resolveDone!: () => void;
    const done = new Promise<void>(resolve => { resolveDone = resolve; });
    const finish = (): void => {
        if (settled) return;
        settled = true;
        if (timer !== undefined) timers.clear(timer);
        resolveDone();
    };
    const giveBack = (reason: DepartureFailure, error?: unknown): void => {
        if (settled) return;
        finish();
        steps.giveBack(reason, error);
    };
    /** Did the road work (or stop being this map's)? Then there is nothing to give back. */
    const handedOff = (): boolean => !steps.live() || steps.leaving();
    const arm = (): void => {
        timer = timers.set(() => {
            timer = undefined;
            if (settled) return;
            if (!steps.live()) return finish();
            if (steps.leaving() || steps.hidden()) return arm();
            giveBack('timeout');
        }, deadlineMs);
    };
    arm();
    void (async () => {
        try {
            await steps.fade();
            if (settled) return;
            if (!steps.live()) return finish();
            await steps.handOff();
        } catch (error) {
            if (settled) return;
            if (handedOff()) return finish();
            return giveBack('error', error);
        }
        if (settled) return;
        if (handedOff()) return finish();
        giveBack('refused');
    })();
    return { done, cancel: finish };
}
