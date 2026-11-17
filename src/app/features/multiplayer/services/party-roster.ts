import { InjectionToken, type Provider } from '@angular/core';

import { PartySessionService } from './party-session.service';

/**
 * Who is in the party right now: the part of the session a list of
 * teammates reads.
 *
 * A menu that only names the people online injects `PARTY_ROSTER`, not
 * `PartySessionService`: the session is the rooms, the relay and the save
 * behind them. The app (`providePartyRoster()` in `app.config.ts`) says the
 * roster is the session's. Without that provider nobody is in a party, which
 * is what a menu's spec wants.
 */
export interface PartyRoster {
    isActive(): boolean;
    peers(): readonly { readonly peerId: string; readonly name: string; readonly species: string }[];
}

const NO_PARTY: PartyRoster = { isActive: () => false, peers: () => [] };

export const PARTY_ROSTER = new InjectionToken<PartyRoster>('PARTY_ROSTER', {
    providedIn: 'root',
    factory: () => NO_PARTY,
});

/** The roster is the live party session's. Provided once, in `app.config.ts`. */
export function providePartyRoster(): Provider {
    return { provide: PARTY_ROSTER, useExisting: PartySessionService };
}
