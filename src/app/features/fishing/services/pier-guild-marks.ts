import { InjectionToken, type Type } from '@angular/core';

import type { GhostGuild } from '../../multiplayer/lib/town-peers';
import type { PeerPresence } from '../../multiplayer/services/party-session.service';

/**
 * The Guild by an angler's name (doc 102 §4 idea 5): the town knows it and
 * is above this feature, so it fills this in (`providePierGuildMarks`). By
 * default nobody wears one.
 */
export interface PierGuildMarks {
    /** What to put by this peer's name, or null for no Guild. */
    of(peer: PeerPresence): GhostGuild | null;
    /** Draws a Guild's emblem from its one input, `emblem`, 1em square. */
    readonly emblem: Type<unknown> | null;
}

export const PIER_GUILD_MARKS = new InjectionToken<PierGuildMarks>('PIER_GUILD_MARKS', {
    providedIn: 'root',
    factory: () => ({ of: () => null, emblem: null }),
});
