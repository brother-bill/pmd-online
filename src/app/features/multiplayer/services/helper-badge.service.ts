import { Injectable, signal } from '@angular/core';

/** Where the choice is kept: this device, like the other Settings rows. */
export const HELPER_BADGE_STORAGE_KEY = 'pmd:helper-badge';

/**
 * The opt-in Helper badge (#5812, owner 2026-12-06): a player who offers to
 * help newer players turns it on in Settings → Account, and other players
 * see "Helper" on their player card and beside their name in the Zosma
 * roster. The game's half of the self-assign Helper role on the Discord
 * server.
 *
 * Off until the player turns it on, and self-declared: a badge, not a
 * permission, so nothing checks it and it grants nothing. It travels as
 * presence `helper` (0/1, a `WORLD_PRESENCE_KEYS` entry, so strangers in
 * Zosma see it too), which `PartySessionService` re-announces whenever it
 * changes.
 *
 * Kept per device in localStorage, beside the other Settings rows; a
 * corrupted or blocked store reads as off.
 */
@Injectable({ providedIn: 'root' })
export class HelperBadgeService {
    private readonly _on = signal(readStored());

    /** Whether this player wears the Helper badge. */
    readonly on = this._on.asReadonly();

    set(on: boolean): void {
        this._on.set(on);
        try {
            if (on) localStorage.setItem(HELPER_BADGE_STORAGE_KEY, '1');
            else localStorage.removeItem(HELPER_BADGE_STORAGE_KEY);
        } catch {
            /* storage full or blocked: the choice lasts this session */
        }
    }
}

function readStored(): boolean {
    try {
        return localStorage.getItem(HELPER_BADGE_STORAGE_KEY) === '1';
    } catch {
        return false;
    }
}
