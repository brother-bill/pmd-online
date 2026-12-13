import { InjectionToken } from '@angular/core';

/**
 * May this player go online right now (join a party, join Zosma)?
 *
 * The answer is the player-notices feature's (`providePlayerNotices()`
 * beside `PlayerNoticesService`, called in `app.config.ts`): a notice from
 * an admin that waits for the player's acknowledgment
 * (`PlayerNotice.mustAcknowledge`) and has not had it, or a ban in force
 * (`OnlineStanding.ban`), closes online play. `PartySessionService` asks it
 * before it opens a party or a world room, and a refused join calls
 * `explain()`, which puts the notice (or the ban) in front of the player.
 *
 * Without a provider online play is always open, which is every spec that
 * builds the party session alone, and a guest (no standing to read).
 */
export interface OnlinePlayGate {
    /** True while online play is closed to this player. */
    blocked(): boolean;
    /** Show the player why it is closed. Does nothing while it is open. */
    explain(): void;
}

export const ONLINE_PLAY_GATE = new InjectionToken<OnlinePlayGate>('ONLINE_PLAY_GATE', {
    providedIn: 'root',
    factory: () => ({ blocked: () => false, explain: () => undefined }),
});
