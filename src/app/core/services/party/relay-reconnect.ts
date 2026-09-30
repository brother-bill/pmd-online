import { InjectionToken } from '@angular/core';
import { pauseRelayReconnection, resumeRelayReconnection } from 'trystero';

/**
 * Trystero's own relay-reconnect lock (0.25.2, `@trystero-p2p/core`
 * `utils.mjs`), the only supported way to hurry a relay socket back.
 *
 * What it does, read from the source rather than the README:
 *
 * - A relay socket that closes normally schedules its own reconnect after
 *   `random() × period`, where the period starts at 3.3 s and doubles on
 *   every failure up to 60 s. Nothing outside the socket can shorten a timer
 *   that is already scheduled.
 * - A socket that closes while the lock is held (`pause`) schedules nothing:
 *   it waits on the lock, and `resume` reconnects every waiting socket at
 *   once. Trystero's own `online` / `offline` window listeners are exactly
 *   these two calls.
 *
 * So the nudge on returning to the foreground only reaches sockets that
 * closed while the lock was held, which is why `PartyRejoinService` takes it
 * when the page is hidden. The lock is process-wide and shared with
 * Trystero's offline handling. A token for the reason `JOIN_ROOM` and
 * `RELAY_SOCKETS` are: a spec supplies a fake instead of module-mocking
 * `trystero`.
 */
export interface RelayReconnect {
    pause(): void;
    resume(): void;
}

export const RELAY_RECONNECT = new InjectionToken<RelayReconnect>('trystero relay reconnection', {
    providedIn: 'root',
    // Read at call time, not at injection: a spec that module-mocks
    // `trystero` without these exports still injects the service.
    factory: () => ({ pause: () => pauseRelayReconnection(), resume: () => resumeRelayReconnection() }),
});
