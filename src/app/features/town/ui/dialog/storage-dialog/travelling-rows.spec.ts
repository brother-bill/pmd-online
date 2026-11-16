import type { MinecraftTraveller, TravellingPokemon } from '@singularity/pmd-contracts';
import {
    TRAVELLING_FILTER_KEY,
    readTravellingFilter,
    rowMatches,
    storeTravellingFilter,
    travellingRows,
} from './travelling-rows';

/** The Travelling tab's merge and filter, without a TestBed (owner, 2026-10-20). */

const brobot = (brobotId: string, registerId: string | null): TravellingPokemon => ({
    brobotId,
    species: 'Pikachu',
    dexNo: 25,
    shiny: false,
    gender: null,
    brobotLevel: 10,
    pmdLevel: 10,
    levelCapped: false,
    moves: [],
    state: registerId ? 'in-minecraft' : 'in-brobot',
    registerId,
    canMove: registerId === null,
    blockedReason: registerId ? 'in-minecraft' : null,
});

const minecraft = (registerId: string): MinecraftTraveller => ({
    registerId,
    transferId: null,
    state: 'in-minecraft',
    species: 'Eevee',
    dexNo: 133,
    shiny: false,
    gender: null,
    level: 10,
    pmdLevel: 10,
    levelCapped: false,
    nickname: null,
});

describe('travellingRows', () => {
    it("puts brobot's rows first, then Minecraft's, each badged by origin", () => {
        const rows = travellingRows([brobot('b1', null)], [minecraft('m1')]);
        expect(rows.map(row => [row.key, row.counter, row.origin])).toEqual([
            ['brobot:b1', 'brobot', 'brobot'],
            ['minecraft:m1', 'minecraft', 'minecraft'],
        ]);
    });

    it('shows a brobot Pokémon held by Minecraft once, as the Minecraft row, badged brobot', () => {
        const rows = travellingRows([brobot('b1', 'reg-1'), brobot('b2', null)], [minecraft('reg-1')]);
        expect(rows.map(row => [row.key, row.origin])).toEqual([
            ['brobot:b2', 'brobot'],
            ['minecraft:reg-1', 'brobot'],
        ]);
    });

    it("keeps brobot's own row while Minecraft does not list it", () => {
        const rows = travellingRows([brobot('b1', 'reg-1')], []);
        expect(rows.map(row => row.key)).toEqual(['brobot:b1']);
    });
});

describe('rowMatches', () => {
    // brobot's own row, the brobot Pokémon now in Minecraft, and one of Minecraft's alone.
    const [brobotRow, brobotInMinecraft, minecraftRow] = travellingRows(
        [brobot('b1', null), brobot('b2', 'reg-2')],
        [minecraft('reg-2'), minecraft('m3')],
    );

    it('All shows everything', () => {
        expect(brobotRow.key).toBe('brobot:b1');
        expect(brobotInMinecraft.key).toBe('minecraft:reg-2');
        expect(minecraftRow.key).toBe('minecraft:m3');
        expect([brobotRow, brobotInMinecraft, minecraftRow].every(row => rowMatches(row, 'all'))).toBe(true);
    });

    it("brobot shows every brobot Pokémon; Minecraft shows everything Minecraft's counter acts on", () => {
        expect(rowMatches(brobotRow, 'brobot')).toBe(true);
        expect(rowMatches(brobotRow, 'minecraft')).toBe(false);
        expect(rowMatches(brobotInMinecraft, 'brobot')).toBe(true);
        expect(rowMatches(brobotInMinecraft, 'minecraft')).toBe(true);
        expect(rowMatches(minecraftRow, 'brobot')).toBe(false);
        expect(rowMatches(minecraftRow, 'minecraft')).toBe(true);
    });
});

describe('the remembered filter', () => {
    it('is All until a chip is lit, then the lit chip', () => {
        expect(readTravellingFilter()).toBe('all');
        storeTravellingFilter('minecraft');
        expect(localStorage.getItem(TRAVELLING_FILTER_KEY)).toBe('minecraft');
        expect(readTravellingFilter()).toBe('minecraft');
    });

    it('reads anything else as All, and survives blocked storage', () => {
        localStorage.setItem(TRAVELLING_FILTER_KEY, 'twitch');
        expect(readTravellingFilter()).toBe('all');
        const blocked = {
            getItem: () => {
                throw new Error('SecurityError');
            },
            setItem: () => {
                throw new Error('QuotaExceededError');
            },
        };
        expect(readTravellingFilter(blocked)).toBe('all');
        expect(() => storeTravellingFilter('brobot', blocked)).not.toThrow();
    });
});
