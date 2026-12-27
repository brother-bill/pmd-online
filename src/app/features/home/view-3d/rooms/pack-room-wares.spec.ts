import { WARE_PRICES } from '@singularity/pmd-contracts';
import { WARE_ROOM_TABLE } from '@singularity/pmd-contracts/ware-rooms';
import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../../../shared/config/balance.config';
import { STAND_IN_LOOK } from './home-looks';
import type { CatalogPiece } from './pack-room-decor';
import { PACK_ROOM_EXTRAS } from './pack-room-extras';
import { ROLLED_ROOMS, WARES_ROOMS, alike, roomKinds, sameRoom, warePrice, waresRoom } from './pack-room-wares';

const piece = (name: string, file: number, size: readonly [number, number, number]): CatalogPiece => ({ name, file, label: name, kind: name, size, picture: name, repeat: false });
const SOFA = piece('R1_Sofa_1', 1, [2.6, 0.9, 0.9]);
const CUP = piece('R1_Cup_1', 1, [0.1, 0.1, 0.15]);
const COUCH = piece('R7_Couch_1', 7, [2.7, 1.4, 0.8]);
const BIG_COUCH = piece('R9_Couch_1', 9, [3.4, 2.2, 0.9]);
const ALL = [CUP, SOFA, BIG_COUCH, COUCH];

describe('the pack as wares', () => {
    it('sells what stands in a furnished room, and nothing of the packs that are only on show', () => {
        for (const file of [1, 20, 101, 201, 301, 401]) expect(waresRoom(file)?.parts[0].file, String(file)).toBe(file);
        expect(WARES_ROOMS.every(({ parts }) => parts.length === 1)).toBe(true);
        expect(PACK_ROOM_EXTRAS.filter(({ parts: [part] }) => waresRoom(part.file))).toEqual([]);
    });

    it('has the server\'s rooms and prices, or it would refuse what the shop offers (pnpm run generate:ware-rooms)', () => {
        const byFile = <T extends { readonly file: number }>(rooms: readonly T[]): T[] => [...rooms].sort((a, b) => a.file - b.file);
        expect(byFile(ROLLED_ROOMS)).toEqual(byFile(WARE_ROOM_TABLE.rooms).map(({ file, kind }) => ({ file, kind })));
        const { decor, small, medium, large } = BALANCE.furniturePriceBand;
        expect(WARE_PRICES).toEqual({ decor: decor.buy, small: small.buy, medium: medium.buy, large: large.buy, look: BALANCE.wallpaperPrice });
        // What stands in for a room's own wall and floor is sold with the room.
        expect([WARE_ROOM_TABLE.walls.includes(STAND_IN_LOOK.Wall), WARE_ROOM_TABLE.floors.includes(STAND_IN_LOOK.Floor)]).toEqual([true, true]);
    });

    it('lists a piece that stands in its room several times once', () => {
        const again = { ...CUP, name: 'R1_Cup_2', picture: CUP.name, repeat: true };
        expect(sameRoom([...ALL, again], 1)).toEqual([SOFA, CUP]);
        expect(roomKinds([...ALL, again], 1)).toEqual([{ piece: SOFA, stands: 1 }, { piece: CUP, stands: 2 }]);
        expect(alike([SOFA, { ...COUCH, repeat: true }], SOFA)).toEqual([]);
    });

    it('asks the game\'s own price bands, less for what lies flat', () => {
        const { decor, medium, large } = BALANCE.furniturePriceBand;
        expect(warePrice(SOFA)).toBe(large.buy);
        expect(warePrice(CUP)).toBe(decor.buy);
        expect(warePrice(piece('rug', 1, [2, 1.5, 0.02]))).toBe(medium.buy);
    });

    it('lists a room biggest first, and others like a piece nearest in size first', () => {
        expect(sameRoom(ALL, 1)).toEqual([SOFA, CUP]);
        expect(alike(ALL, SOFA)).toEqual([COUCH, BIG_COUCH]);
    });
});
