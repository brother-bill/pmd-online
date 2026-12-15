import { WORLD_PUBLIC_ROOMS, type WorldRosterEntry } from '@singularity/pmd-contracts';
import { worldRoomCounts } from './world-room-population';

/** Room population from the world roster (doc 50 §15, #6462). */

function entry(id: string, room: WorldRosterEntry['room'], extra: Partial<WorldRosterEntry> = {}): WorldRosterEntry {
    return { id, alias: `Player ${id}`, room, ...extra };
}

describe('worldRoomCounts', () => {
    it('gives every public room a count, 0 for an empty roster', () => {
        const counts = worldRoomCounts([]);
        expect(Object.keys(counts).sort()).toEqual([...WORLD_PUBLIC_ROOMS].sort());
        for (const room of WORLD_PUBLIC_ROOMS) expect(counts[room]).toBe(0);
    });

    it('counts no one who is away or in no room', () => {
        const counts = worldRoomCounts([
            entry('a', null, { away: 'tiny-woods' }),
            entry('b', null),
        ]);
        for (const room of WORLD_PUBLIC_ROOMS) expect(counts[room]).toBe(0);
    });

    it('counts each entry in its own room, the player themselves included', () => {
        // `self` is the player's own entry (`worldSelfId`): the room's
        // population counts them like anyone else.
        const counts = worldRoomCounts([
            entry('self', 'hub'),
            entry('b', 'hub'),
            entry('c', 'hub'),
            entry('d', 'north'),
            entry('e', 'restaurant'),
            entry('f', 'restaurant'),
            entry('g', 'region:evensong'),
            entry('h', null, { away: 'tiny-woods' }),
        ]);
        expect(counts.hub).toBe(3);
        expect(counts.north).toBe(1);
        expect(counts.south).toBe(0);
        expect(counts.club).toBe(0);
        expect(counts.restaurant).toBe(2);
        expect(counts['region:evensong']).toBe(1);
        expect(Object.values(counts).reduce((sum, n) => sum + n, 0)).toBe(7);
    });
});
