import { InjectionToken, inject, makeEnvironmentProviders, provideAppInitializer, type EnvironmentProviders } from '@angular/core';
import { gameDayKey } from '@singularity/pmd-contracts';

import { ServerClock } from './server-clock.service';

/**
 * The clock the game reads: api-time's instant while the server has
 * answered, this device's own otherwise.
 *
 * A reader injects `GAME_CLOCK`, never `ServerClock`: the server clock is
 * the one that syncs, re-syncs and rolls the day over, and it is the app
 * (`provideGameClock()` in `app.config.ts`) that says the game runs on it.
 * Without that provider the token is the device's clock, untrusted, which is
 * what a spec or a tool that never talks to the server wants.
 */
export interface GameClock {
    /** The current instant (the device's while untrusted). */
    now(): Date;
    /** Today's game day key, e.g. `2026-10-04`. */
    gameDay(): string;
    /** `now()` came from the server; false offline or before the first sync. */
    trusted(): boolean;
    /** Sync unless already trusted. Resolves `trusted()`; never rejects. */
    ensureSynced(): Promise<boolean>;
    /**
     * Server minus this device's own clock at the last answer, ms (positive:
     * the device is slow); null before the server has answered.
     */
    deviceOffsetMs(): number | null;
}

const DEVICE_CLOCK: GameClock = {
    now: () => new Date(),
    gameDay: () => gameDayKey(new Date()),
    trusted: () => false,
    ensureSynced: () => Promise.resolve(false),
    deviceOffsetMs: () => null,
};

export const GAME_CLOCK = new InjectionToken<GameClock>('GAME_CLOCK', {
    providedIn: 'root',
    factory: () => DEVICE_CLOCK,
});

/**
 * The game runs on the server's clock, and the clock starts keeping time at
 * boot. Provided once, in `app.config.ts`.
 */
export function provideGameClock(): EnvironmentProviders {
    return makeEnvironmentProviders([
        { provide: GAME_CLOCK, useExisting: ServerClock },
        provideAppInitializer(() => inject(ServerClock).start()),
    ]);
}
