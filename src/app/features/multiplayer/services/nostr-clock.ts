import {
    DestroyRef,
    InjectionToken,
    inject,
    makeEnvironmentProviders,
    provideAppInitializer,
    type EnvironmentProviders,
} from '@angular/core';
import { setSignalingClock } from 'trystero';
import { GAME_CLOCK, type GameClock } from '../../../core/services/clock/game-clock';

/**
 * The clock Trystero's Nostr signaling runs on (doc 52 §8).
 *
 * Trystero stamps every signaling event it publishes with the SENDER's clock
 * (`created_at`) and asks the relays only for events at or after the
 * SUBSCRIBER's (`since`). On a device whose own clock is off, both go wrong:
 *
 * - **Slow** (a player 47 minutes behind, 2026-12-04): the relays that run
 *   strfry refuse the event outright ("ephemeral event expired", past 60 s),
 *   and the others pass it on only to a subscription whose `since` is at
 *   least that old. Every other player's is "now", so the offer and the
 *   answer never arrive: the joiner sits alone in the party and the host
 *   never sees them.
 * - **Fast**: some relays refuse an event from the future ("created_at too
 *   late"), and the device's own `since` is in the future, so it hears
 *   nobody else's events until its clock catches up with theirs.
 *
 * `docs/audit/probe-signaling-skew.mjs` measured both on the pinned relays.
 * Widening `since` on everybody's subscriptions would fix neither: a strfry
 * relay refuses the stale event before any filter sees it, and a fast
 * device's future `since` is its own.
 *
 * So the skewed device corrects itself. Trystero 0.27 reads `Date.now()`
 * directly, which is why `@trystero-p2p/nostr` carries a pnpm patch
 * (`patches/@trystero-p2p__nostr@0.27.0.patch`, `setSignalingClock`, re-read
 * on every Trystero upgrade). `provideNostrClock()` points it at the
 * game's clock: api-time's instant once `ServerClock` has synced, the
 * device's own before that or offline, which is no worse than before.
 *
 * Trystero 0.27 sets `since` 60 seconds back by itself. That covers two
 * devices a little apart, not one 47 minutes behind: its events are still
 * refused as expired. The patch corrects the instant both are read from, and
 * the 60 seconds stay on top.
 */
export type NostrClockSink = (clock: (() => number) | null) => void;

export const NOSTR_CLOCK_SINK = new InjectionToken<NostrClockSink>('NOSTR_CLOCK_SINK', {
    providedIn: 'root',
    // Read at call time, not at injection: a spec that module-mocks `trystero` without the export still injects this.
    factory: () => clock => setSignalingClock(clock),
});

/**
 * Trystero's Nostr timestamps come from `GAME_CLOCK`. Provided once, in
 * `app.config.ts`; without it they are this device's `Date.now()`.
 */
export function provideNostrClock(): EnvironmentProviders {
    return makeEnvironmentProviders([
        provideAppInitializer(() => {
            const clock = inject(GAME_CLOCK);
            const sink = inject(NOSTR_CLOCK_SINK);
            sink(() => clock.now().getTime());
            inject(DestroyRef).onDestroy(() => sink(null));
        }),
    ]);
}

/**
 * Resolves once the game clock has asked the server (whatever it answered)
 * or after `boundMs`, whichever is first; never rejects. A party join awaits
 * it before opening the room, because the room's subscriptions take their
 * `since` when they are made: a device that is fast and joins before the
 * first sync keeps a future `since` until a relay reconnects.
 */
export function clockSettled(clock: Pick<GameClock, 'trusted' | 'ensureSynced'>, boundMs: number): Promise<void> {
    if (clock.trusted()) return Promise.resolve();
    return new Promise<void>(resolve => {
        const timer = setTimeout(resolve, boundMs);
        void clock.ensureSynced().catch(() => false).then(() => {
            clearTimeout(timer);
            resolve();
        });
    });
}
