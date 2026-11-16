import { InjectionToken, Injector, inject } from '@angular/core';

import { ServerClock } from '../../../core/services/clock/server-clock.service';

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

/**
 * `ServerClock`, resolved LAZILY like the party transport: `RhythmService` is
 * injected by every solo-run spec, and constructing the session must not
 * stand up the auth service behind the clock.
 */
export const RHYTHM_SERVER_TIME = new InjectionToken<RhythmServerTime>('RHYTHM_SERVER_TIME', {
    providedIn: 'root',
    factory: () => {
        const injector = inject(Injector);
        let clock: ServerClock | null = null;
        const get = (): ServerClock => (clock ??= injector.get(ServerClock));
        return {
            nowMs: () => get().now().getTime(),
            trusted: () => get().trusted(),
            ensureSynced: () => get().ensureSynced(),
        };
    },
});
