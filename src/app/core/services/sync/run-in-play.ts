import { InjectionToken } from '@angular/core';

/**
 * Is a dungeon run being played right now (owner, 2026-12-09: "never upload
 * during floor play")? `SyncService` holds its background checkpoint
 * (`markDirty`) while one is: a push mid-floor spends a request on a save the
 * run's own exit push replaces minutes later. The run's deliberate
 * checkpoints (its end, a Rest) push as before, and a held checkpoint goes
 * with the first of them (`SyncService.put` clears the timer it covered).
 *
 * The run is the dungeon feature's (`provideRunInPlay()` beside
 * `DungeonRunService`, called in `app.config.ts`). Without a provider no run
 * is ever in play, which is every spec that builds `SyncService` alone.
 */
export interface RunInPlay {
    inPlay(): boolean;
}

export const RUN_IN_PLAY = new InjectionToken<RunInPlay>('RUN_IN_PLAY', {
    providedIn: 'root',
    factory: () => ({ inPlay: () => false }),
});
