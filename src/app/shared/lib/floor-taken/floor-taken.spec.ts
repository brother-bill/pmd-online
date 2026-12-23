import { describe, expect, it } from 'vitest';

import {
    FLOOR_TAKEN_MAX,
    bazaarRowsSold,
    isRoomEntry,
    isSharedEntry,
    sharedFloorTaken,
    takenInRoom,
    withBazaarRowsSold,
    withPartyFloorTaken,
    withTakenInRoom,
} from './floor-taken';

/** The strings of `PmdRunState.lootedTiles` (owner 2026-12-23); what they do is `detour-after-sos.spec.ts`'s. */
describe('floor-taken', () => {
    it('keeps each room\'s tiles apart, and from the floor\'s', () => {
        const floor = ['3,4', 'shelf:2'];
        const both = withTakenInRoom(withTakenInRoom(floor, 'room', ['3,4']), 'chamber', ['1,1', '2,1']);
        expect(both).toEqual(['3,4', 'shelf:2', 'room@3,4', 'chamber@1,1', 'chamber@2,1']);
        expect(takenInRoom(both, 'room')).toEqual(['3,4']);
        expect(takenInRoom(both, 'chamber')).toEqual(['1,1', '2,1']);
        expect(takenInRoom(both, 'bazaar')).toEqual([]);
        // Said again, not added to
        expect(withTakenInRoom(both, 'chamber', ['1,1'])).toEqual(['3,4', 'shelf:2', 'room@3,4', 'chamber@1,1']);
    });

    it('counts the bazaar\'s rows sold, and a damaged count as none', () => {
        expect(bazaarRowsSold([])).toBe(0);
        expect(withBazaarRowsSold(['bazaar@1,1', 'bazaar-sold:1'], 2)).toEqual(['bazaar@1,1', 'bazaar-sold:2']);
        expect(bazaarRowsSold(['bazaar@1,1', 'bazaar-sold:2'])).toBe(2);
        expect(withBazaarRowsSold(['bazaar-sold:1'], 0)).toEqual([]);
        for (const bad of ['bazaar-sold:', 'bazaar-sold:x', 'bazaar-sold:-1']) expect(bazaarRowsSold([bad])).toBe(0);
    });

    it('tells a room\'s entries from the floor\'s, and what a party may share from what it may not', () => {
        for (const entry of ['room@3,4', 'chamber@12,7', 'bazaar@1,1']) {
            expect(isRoomEntry(entry), entry).toBe(true);
            expect(isSharedEntry(entry), entry).toBe(true);
        }
        for (const entry of ['3,4', 'shelf:0']) {
            expect(isRoomEntry(entry), entry).toBe(false);
            expect(isSharedEntry(entry), entry).toBe(true);
        }
        expect(isRoomEntry('bazaar-sold:2')).toBe(true);
        expect(isSharedEntry('bazaar-sold:2')).toBe(false);
        for (const entry of ['', '3', '3,4,5', '-1,2', 'shelf:', 'shelf:x', 'room@', 'attic@3,4', 'room@3,4 ', '1234,1']) {
            expect(isSharedEntry(entry), entry).toBe(false);
        }
    });

    it('shares only what every member\'s parser takes', () => {
        expect(sharedFloorTaken({
            lootedTiles: ['3,4', 'who knows', 'bazaar-sold:2', 'room@1,1'],
            trapUses: { '9,3': 2, 'x': 1, '1,1': 0, '2,2': 1.5, '4,4': 100 },
        })).toEqual({ lootedTiles: ['3,4', 'room@1,1'], trapUses: { '9,3': 2 } });
        expect(sharedFloorTaken({})).toEqual({ lootedTiles: [], trapUses: {} });
        const many = Array.from({ length: FLOOR_TAKEN_MAX + 5 }, () => '1,1');
        expect(sharedFloorTaken({ lootedTiles: many }).lootedTiles).toHaveLength(FLOOR_TAKEN_MAX);
    });

    it('takes the party\'s record whole, and our own purchases with it', () => {
        const party = { lootedTiles: ['3,4'], trapUses: { '9,3': 1 } };
        expect(withPartyFloorTaken(party, ['8,8', 'room@1,1', 'bazaar-sold:2'])).toEqual({
            lootedTiles: ['3,4', 'bazaar-sold:2'], trapUses: { '9,3': 1 },
        });
        expect(withPartyFloorTaken(party, undefined)).toEqual(party);
    });
});
