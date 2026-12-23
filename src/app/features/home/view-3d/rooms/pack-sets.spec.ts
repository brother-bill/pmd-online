import type { CatalogPiece } from './pack-room-decor';
import { WARES_ROOMS } from './pack-room-wares';
import { packSetEffect, packSets, setsIn } from './pack-sets';

const [first, second] = WARES_ROOMS.map(room => room.parts[0].file);
const pieces = (file: number, count: number): CatalogPiece[] => Array.from({ length: count }, (_, i) => ({
    name: `R${file}_Chair_${i}`, file, label: `Chair ${i}`, kind: 'Chair', size: [1, 1, 1], picture: `R${file}_Chair_${i}`, repeat: false,
}));
const ids = (file: number, count: number): string[] => pieces(file, count).map(({ picture }) => `${file}/${picture}`);

describe('the sets of the packs', () => {
    const sets = packSets([...pieces(first, 40), ...pieces(second, 13), ...pieces(-1, 5)]);

    it('has one for each room there is furniture of, needing half of it and never more than twelve', () => {
        expect(sets.map(({ room, needed }) => [room.parts[0].file, needed])).toEqual([[first, 12], [second, 7]]);
    });

    it('counts pieces just alike once', () => {
        const [piece] = pieces(first, 1);
        expect(packSets([piece, { ...piece, name: 'another', repeat: true }])[0].wares).toHaveLength(1);
    });

    it('completes at what it needs, the nearest to complete listed first', () => {
        const found = setsIn(sets, new Set([...ids(first, 6), ...ids(second, 7)]));
        expect(found.map(({ set, placed, complete }) => [set.room.parts[0].file, placed, complete])).toEqual([[second, 7, true], [first, 6, false]]);
    });

    it('lists nothing for a bare room', () => {
        expect(setsIn(sets, new Set())).toEqual([]);
    });

    it('names a real sort of room for each effect, and gives every room one', () => {
        for (const room of WARES_ROOMS) expect(Object.keys(packSetEffect({ room }))).toHaveLength(1);
        expect(new Set(WARES_ROOMS.map(room => JSON.stringify(packSetEffect({ room })))).size).toBe(5);
    });
});
