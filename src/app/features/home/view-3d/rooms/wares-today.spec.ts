import { describe, expect, it } from 'vitest';

import { daysUntilRoom, roomsToday, type WareRoom } from './wares-today';

const SHOWROOMS = 5;
const ROOMS: readonly WareRoom[] = Array.from({ length: 160 }, (_, i) => ({ file: i + 1, kind: `kind ${i % 12}` }));
const dayKey = (n: number): string => new Date(Date.UTC(2026, 11, 21 + n)).toISOString().slice(0, 10);
const on = (n: number, rooms = ROOMS): number[] => roomsToday(rooms, dayKey(n), SHOWROOMS);

describe('which rooms stand in the shop today', () => {
    it('is the same for everyone, whatever order the list is in, and changes with the day', () => {
        expect(on(0, [...ROOMS].reverse())).toEqual(on(0));
        expect(on(0)).not.toEqual(on(1));
    });

    it('fills every showroom, with rooms of different kinds', () => {
        for (let n = 0; n < 40; n++) {
            expect(new Set(on(n)).size, `day ${n}`).toBe(SHOWROOMS);
            expect(new Set(on(n).map(file => ROOMS[file - 1].kind)).size, `day ${n}`).toBeGreaterThanOrEqual(SHOWROOMS - 1);
        }
    });

    it('has had every room within two cycles, from any day', () => {
        const cycle = ROOMS.length / SHOWROOMS;
        for (const from of [0, 17]) {
            const seen = new Set(Array.from({ length: cycle * 2 - 1 }, (_, n) => on(from + n)).flat());
            expect(seen.size).toBe(ROOMS.length);
        }
    });

    it('says when a room is back', () => {
        expect(daysUntilRoom(ROOMS, on(0)[0], dayKey(0), SHOWROOMS)).toBe(0);
        for (const { file } of ROOMS.filter(room => !on(0).includes(room.file)).slice(0, 12)) {
            const wait = daysUntilRoom(ROOMS, file, dayKey(0), SHOWROOMS)!;
            expect(on(wait)).toContain(file);
            expect(on(wait - 1)).not.toContain(file);
        }
        expect(daysUntilRoom(ROOMS, 9999, dayKey(0), SHOWROOMS)).toBeNull();
    });

    it('has no rooms on a day that is none, or of an empty list', () => {
        expect(roomsToday(ROOMS, 'tomorrow', SHOWROOMS)).toEqual([]);
        expect(roomsToday([], dayKey(0), SHOWROOMS)).toEqual([]);
    });
});
