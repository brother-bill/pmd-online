import { describe, expect, it } from 'vitest';

import { mayFieldLocalAllies } from './coop-allies';

/**
 * Who may put a local-only ally on the floor (doc 10 §1, doc 51 §3 E): the
 * whole truth table. Only solo says yes.
 */
describe('mayFieldLocalAllies', () => {
    const cases: [partyRun: boolean, sessionActive: boolean, peerCount: number, allowed: boolean][] = [
        // Solo: no latch, no party with peers.
        [false, false, 0, true],
        [false, true, 0, true], // a party of one — nobody to desync
        [false, false, 2, true], // stale peers without a session are not a party
        // A party with peers present right now, latch not yet set.
        [false, true, 1, false],
        [false, true, 3, false],
        // The latch holds on its own — the link blip, the emptied peer list.
        [true, true, 0, false],
        [true, false, 0, false],
        [true, true, 2, false],
        [true, false, 2, false],
    ];

    it.each(cases)('partyRun=%s sessionActive=%s peers=%i → %s', (partyRun, sessionActive, peerCount, allowed) => {
        expect(mayFieldLocalAllies({ partyRun, sessionActive, peerCount })).toBe(allowed);
    });
});
