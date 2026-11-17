import { InjectionToken, inject } from '@angular/core';

import { GAME_CLOCK } from '../../../core/services/clock/game-clock';

/**
 * The Stadium's view of the server's clock (doc 26 §10.6): what a shared
 * run's timeline is published in when both ends have it.
 *
 * `ServerClock` is one `/pmd/daily` sample, good to about ±RTT/2, re-synced
 * every few minutes — and each re-sync may STEP `now()`. That is accurate
 * enough for a song (every player is judged against their own audio, and
 * other players' hits are keyed by note index, not by arrival), but a step
 * mid-song is a jump in the timeline. So `RhythmSessionService` reads this
 * once per run, freezes `nowMs() - RhythmClock.now()`, and never reads it
 * again until the next run.
 *
 * Injected so the multi-client spec can give every fake client its own
 * server time, with its own error and trust.
 */
export interface RhythmServerTime {
    /** The server's instant, epoch ms (this device's clock while untrusted). */
    nowMs(): number;
    /** `nowMs()` came from the server; false offline or before the first sync. */
    trusted(): boolean;
    /** Sync unless already trusted. Resolves `trusted()`; never rejects. */
    ensureSynced(): Promise<boolean>;
}

/** The game's clock, in the shape a run reads it. */
export const RHYTHM_SERVER_TIME = new InjectionToken<RhythmServerTime>('RHYTHM_SERVER_TIME', {
    providedIn: 'root',
    factory: () => {
        const clock = inject(GAME_CLOCK);
        return {
            nowMs: () => clock.now().getTime(),
            trusted: () => clock.trusted(),
            ensureSynced: () => clock.ensureSynced(),
        };
    },
});
