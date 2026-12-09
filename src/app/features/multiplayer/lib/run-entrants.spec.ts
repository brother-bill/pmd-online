import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { assignArenaSlots, assignSpawnTiles } from './mp-spawn';
import {
    bossHpMultiplier,
    entrantPeers,
    runEntrants,
    spawnRankIds,
    type EntrantPresence,
} from './run-entrants';

/**
 * The dungeon counts the run's entrants, not the party (doc 50 §7a.5).
 *
 * The party below is three: `ana` and `bea` went down, `cat` answered Stay
 * and is standing in the Guild Grounds. Every assertion is made from BOTH
 * entrants' screens, because each of these numbers is one every client
 * computes for itself, and two clients with two answers is the desync.
 */

const party: Record<string, EntrantPresence> = {
    ana: { peerId: 'ana', location: 'dungeon' },
    bea: { peerId: 'bea', location: 'dungeon' },
    cat: { peerId: 'cat', location: 'north' },
};

/** What `session.peers()` returns on one member's screen: everyone else. */
const peersSeenBy = (selfId: string) => Object.values(party).filter(p => p.peerId !== selfId);

const open = () => true;

describe('run entrants — a party of 3 with one member in town', () => {
    it('is the two who went down, the same list on both their screens', () => {
        expect(runEntrants('ana', peersSeenBy('ana'))).toEqual(['ana', 'bea']);
        expect(runEntrants('bea', peersSeenBy('bea'))).toEqual(['ana', 'bea']);
    });

    it('scales the boss for 2, exactly as a party of 2 would', () => {
        for (const self of ['ana', 'bea']) {
            const extraMembers = entrantPeers(peersSeenBy(self)).length;
            expect(extraMembers).toBe(1);
            expect(bossHpMultiplier({ extraMembers, isSwarm: false, isRaid: false })).toBe(
                BALANCE.bossHpMultiplier + BALANCE.bossHpPerExtraMember,
            );
            expect(bossHpMultiplier({ extraMembers, isSwarm: false, isRaid: true })).toBe(
                BALANCE.raidBossHpMultiplier + BALANCE.raidBossHpPerExtraMember,
            );
        }
        // …where the whole party would have fought a boss built for three.
        expect(bossHpMultiplier({ extraMembers: 2, isSwarm: false, isRaid: false })).toBeGreaterThan(
            bossHpMultiplier({ extraMembers: 1, isSwarm: false, isRaid: false }),
        );
    });

    it('hands out 2 spawn ranks once the party is under way — two tiles, the seed and the next', () => {
        const seed = { x: 5, y: 5 };
        for (const self of ['ana', 'bea']) {
            const ids = spawnRankIds(self, peersSeenBy(self), false);
            expect(ids).toEqual(['ana', 'bea']);
            const tiles = assignSpawnTiles(ids, seed, open);
            expect(tiles.size).toBe(2);
            expect(tiles.get('ana')).toEqual(seed);
            expect(tiles.get('bea')).not.toEqual(seed);
            expect(tiles.has('cat')).toBe(false);
        }
    });

    it('holds a boss arena slot only for the two', () => {
        const slots = [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 1 }];
        const formation = assignArenaSlots(runEntrants('ana', peersSeenBy('ana')), slots, open);
        expect([...formation.keys()]).toEqual(['ana', 'bea']);
    });

    it('ranks the whole party on the floor it sets off onto, where nobody knows yet who is coming', () => {
        // The starter builds that floor while members in town are still
        // loading or reading Follow / Stay — presence says "town" for all of
        // them. Leaving them out would unseed the round roster (the join race),
        // so a stayer's tile is reserved there and simply stays empty.
        expect(spawnRankIds('ana', peersSeenBy('ana'), true)).toEqual(['ana', 'bea', 'cat']);
    });
});

describe('who counts as an entrant', () => {
    it('is anyone whose presence says dungeon, on any floor — a member a flight of stairs behind still counts', () => {
        const peers: EntrantPresence[] = [
            { peerId: 'b', location: 'dungeon' },
            { peerId: 'c', location: 'hub' },
            { peerId: 'd', location: 'restaurant' },
            { peerId: 'e', location: 'club' },
            { peerId: 'f', location: 'plot' },
            { peerId: 'g', location: 'south' },
        ];
        expect(runEntrants('a', peers)).toEqual(['a', 'b']);
    });

    it('reads an older peer with no location as in the dungeon, as the floor sweep does', () => {
        expect(runEntrants('a', [{ peerId: 'b' }])).toEqual(['a', 'b']);
    });

    it('is only yourself when you went down alone', () => {
        expect(runEntrants('z', [{ peerId: 'a', location: 'hub' }])).toEqual(['z']);
        expect(bossHpMultiplier({ extraMembers: 0, isSwarm: false, isRaid: false })).toBe(
            BALANCE.bossHpMultiplier,
        );
    });

    it('leaves a swarm at ×1 whatever the crowd', () => {
        expect(bossHpMultiplier({ extraMembers: 5, isSwarm: true, isRaid: false })).toBe(1);
    });

    it('puts an opening boss facing a leader and partner at 2.25× (BALANCE.openingBossHpScale, owner 2026-12-06 and 12-09)', () => {
        for (const dungeonId of ['frosty-forest', 'mt-thunder', 'mt-blaze', 'western-cave']) {
            expect(bossHpMultiplier({ extraMembers: 1, isSwarm: false, isRaid: false, dungeonId })).toBeCloseTo(2.25, 3);
            // Still grows with the crowd, in the same proportion.
            expect(bossHpMultiplier({ extraMembers: 3, isSwarm: false, isRaid: false, dungeonId })).toBeCloseTo(
                0.5 * (BALANCE.bossHpMultiplier + 3 * BALANCE.bossHpPerExtraMember), 9,
            );
        }
        // Every other dungeon, and a raid, keep the plain multiplier.
        expect(bossHpMultiplier({ extraMembers: 1, isSwarm: false, isRaid: false, dungeonId: 'buried-relic' })).toBe(
            BALANCE.bossHpMultiplier + BALANCE.bossHpPerExtraMember,
        );
        expect(bossHpMultiplier({ extraMembers: 1, isSwarm: false, isRaid: true, dungeonId: 'frosty-forest' })).toBe(
            BALANCE.raidBossHpMultiplier + BALANCE.raidBossHpPerExtraMember,
        );
    });
});
