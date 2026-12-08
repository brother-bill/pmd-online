import { Injectable, signal } from '@angular/core';

/**
 * The Helper badge (#5812): other players see "Helper" on the wearer's
 * player card and beside their name in the Zosma roster.
 *
 * Only the owner grants Helper (owner, 2026-12-08); a player cannot choose
 * it. The grant will come from a server flag on the account (the sibling
 * ticket), and until that lands the badge is off for everyone, so `on` is
 * always false. Whatever the withdrawn Settings opt-in left in
 * localStorage is ignored.
 *
 * This class stays the one source presence reads: it travels as presence
 * `helper` (0/1, a `WORLD_PRESENCE_KEYS` entry), which `PartySessionService`
 * re-announces whenever `on` changes.
 */
@Injectable({ providedIn: 'root' })
export class HelperBadgeService {
    /** Whether this player wears the Helper badge: nobody does yet. */
    readonly on = signal(false).asReadonly();
}
