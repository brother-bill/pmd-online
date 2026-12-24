import { BALANCE } from '../../config/balance.config';
import {
    forgetParty,
    notePartyPeerId,
    recallParty,
    rememberParty,
    restoreParty,
    touchParty,
} from './remembered-party';

/**
 * The stored party code is the only thing that survives a reload, and every
 * rule about it is a rule about NOT lying to the player: a code from
 * yesterday is not offered, a half-written record is the same as none, and
 * leaving forgets.
 *
 * `localStorage` is reset per test by `src/testing/worker-state.setup.ts`, so
 * nothing here hand-rolls cleanup (see the app CLAUDE.md note on worker
 * state) — these tests would otherwise leak into each other, since the module
 * deliberately keeps no state of its own.
 */
describe('remembered party (reload → rejoin)', () => {
    const NOW = 1_700_000_000_000;

    it('remembers a code and reads it back', () => {
        rememberParty('QK7PW3', NOW);
        expect(recallParty(NOW)).toEqual({ code: 'QK7PW3', at: NOW });
    });

    it('normalizes what it stores, so a typed code and a generated one match', () => {
        rememberParty(' qk7pw3 ', NOW);
        expect(recallParty(NOW)?.code).toBe('QK7PW3');
    });

    it('refuses a code that is not a share code at all', () => {
        rememberParty('nope', NOW);
        expect(recallParty(NOW)).toBeNull();
    });

    it('drops a code older than the TTL, and clears it rather than re-reading it', () => {
        rememberParty('QK7PW3', NOW);
        const tooLate = NOW + BALANCE.partyRejoinTtlMs + 1;
        expect(recallParty(tooLate)).toBeNull();
        // Cleared, not merely filtered: the next boot must not pay the wait
        // for the same dead code all over again.
        expect(recallParty(NOW)).toBeNull();
    });

    it('keeps a code that is exactly at the TTL edge', () => {
        rememberParty('QK7PW3', NOW);
        expect(recallParty(NOW + BALANCE.partyRejoinTtlMs)?.code).toBe('QK7PW3');
    });

    it('forgets on leaving', () => {
        rememberParty('QK7PW3', NOW);
        forgetParty();
        expect(recallParty(NOW)).toBeNull();
    });

    it('treats a hand-edited or half-written record as no record', () => {
        localStorage.setItem('pmd.party.rejoin', '{"code":"QK7PW3"');
        expect(recallParty(NOW)).toBeNull();
        localStorage.setItem('pmd.party.rejoin', '{"code":"QK7PW3"}');
        expect(recallParty(NOW)).toBeNull();
        localStorage.setItem('pmd.party.rejoin', '["QK7PW3",0]');
        expect(recallParty(NOW)).toBeNull();
    });

    describe('the tile a dungeon rejoin aims for', () => {
        it('rides the heartbeat and refreshes the TTL with it', () => {
            rememberParty('QK7PW3', NOW);
            const later = NOW + BALANCE.partyRejoinTtlMs;
            touchParty({ floor: 3, x: 12, y: 7 }, later);
            // Still alive a moment before a second full TTL — the touch moved
            // the clock, which is what keeps a long expedition's code valid.
            const muchLater = later + BALANCE.partyRejoinTtlMs;
            expect(recallParty(muchLater)).toEqual({
                code: 'QK7PW3',
                at: later,
                spot: { floor: 3, x: 12, y: 7 },
            });
        });

        it('is dropped the moment we are not on a floor any more', () => {
            rememberParty('QK7PW3', NOW);
            touchParty({ floor: 3, x: 12, y: 7 }, NOW);
            touchParty(null, NOW);
            expect(recallParty(NOW)?.spot).toBeUndefined();
        });

        it('does not survive a different party', () => {
            rememberParty('QK7PW3', NOW);
            touchParty({ floor: 3, x: 12, y: 7 }, NOW);
            rememberParty('AB2CD3', NOW);
            expect(recallParty(NOW)).toEqual({ code: 'AB2CD3', at: NOW });
        });

        it('refuses a spot that is not whole tiles on a real floor', () => {
            rememberParty('QK7PW3', NOW);
            localStorage.setItem(
                'pmd.party.rejoin',
                JSON.stringify({ code: 'QK7PW3', at: NOW, spot: { floor: 0, x: 1.5, y: -2 } }),
            );
            // The code is still good; only the unusable aim is discarded.
            expect(recallParty(NOW)).toEqual({ code: 'QK7PW3', at: NOW });
        });

        it('keeps the spot when the same party is re-remembered', () => {
            rememberParty('QK7PW3', NOW);
            touchParty({ floor: 3, x: 12, y: 7 }, NOW);
            rememberParty('QK7PW3', NOW + 1000);
            expect(recallParty(NOW + 1000)?.spot).toEqual({ floor: 3, x: 12, y: 7 });
        });
    });

    describe('the peer ids we held in it', () => {
        it('are kept in order through a heartbeat and a rejoin, each once', () => {
            rememberParty('QK7PW3', NOW);
            notePartyPeerId('first');
            touchParty({ floor: 3, x: 12, y: 7 }, NOW);
            touchParty(null, NOW);
            rememberParty('QK7PW3', NOW);
            notePartyPeerId('second');
            notePartyPeerId('second');
            expect(recallParty(NOW)?.peerIds).toEqual(['first', 'second']);
        });

        it('take back the ones a leave on the way in forgot, and stay few', () => {
            rememberParty('QK7PW3', NOW);
            notePartyPeerId('now', ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
            expect(recallParty(NOW)?.peerIds).toEqual(['b', 'c', 'd', 'e', 'f', 'g', 'h', 'now']);
        });

        it('go with the party, and need one', () => {
            notePartyPeerId('nobody');
            expect(recallParty(NOW)).toBeNull();
            rememberParty('QK7PW3', NOW);
            notePartyPeerId('first');
            rememberParty('AB2CD3', NOW);
            expect(recallParty(NOW)).toEqual({ code: 'AB2CD3', at: NOW });
        });

        it('leave out what is no id', () => {
            localStorage.setItem('pmd.party.rejoin', JSON.stringify({ code: 'QK7PW3', at: NOW, peerIds: ['a', 7, '', null] }));
            expect(recallParty(NOW)?.peerIds).toEqual(['a']);
        });
    });

    it('restores a read-and-cleared party without extending its life', () => {
        rememberParty('QK7PW3', NOW);
        const remembered = recallParty(NOW)!;
        forgetParty();
        restoreParty(remembered);
        // Same timestamp, so a run of unreachable-signaling boots cannot keep
        // a dead code alive forever by retrying it.
        expect(recallParty(NOW)).toEqual({ code: 'QK7PW3', at: NOW });
        expect(recallParty(NOW + BALANCE.partyRejoinTtlMs + 1)).toBeNull();
    });
});
