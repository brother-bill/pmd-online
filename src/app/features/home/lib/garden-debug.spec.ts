import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { WEEDS_FURNITURE_ID } from '../../../shared/config/flower-genetics';
import { gameDayStart } from '@singularity/pmd-contracts';
import { rollGarden } from '../../../shared/lib/garden/garden';
import type { FlowerState } from '../../../shared/lib/garden/garden';
import { HOUR_MS } from '../../../shared/lib/garden/garden-growth';
import { gardenReadout, gardenRollLines, resetGardenRoom } from './garden-debug';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';

/**
 * The F3 Garden panel's readout (owner request 2026-11-04). The rows have to
 * say what the NEXT roll will do, so each prediction here is checked against
 * `rollGarden` itself rather than against a restatement of its rules.
 */

const DAY = '2026-11-04';
const NEXT = '2026-11-05';
/** Noon on DAY in New York: the instant the readout counts its hours from. */
const NOW = gameDayStart(DAY)!.getTime() + 10 * HOUR_MS;

function bed(id: string, x: number, state: FlowerState, furnitureId = 'flowers_town_3'): PlacedItem {
    return { instanceId: id, furnitureId, x, y: 0, rot: 0, layer: 'floor', state };
}

function yard(...placed: PlacedItem[]): RoomLayout {
    return { id: 'yard', w: 8, h: 4, placed };
}

/** One dry roll from DAY to NEXT, no rain. */
function rollDry(room: RoomLayout): RoomLayout {
    return rollGarden({ room, tier: 4, plotSeed: 7, from: DAY, to: NEXT, rain: false }).room;
}

describe('gardenReadout', () => {
    it('lists flowers and crops in reading order, skipping every other piece', () => {
        const rows = gardenReadout([yard(
            // 18 h along: the bud opens in 6 h.
            bed('b', 3, { genes: '111', stage: 'bud', birthDay: DAY, plantedAt: NOW - 18 * HOUR_MS }),
            bed('a', 1, { genes: '011', stage: 'bloom', wateredDay: DAY, birthDay: DAY }, 'flowers_town_1'),
            // A Reviver bed takes 48 h: a sprout 20 h along buds in 12 h and ripens in 28.
            bed('c', 5, { genes: '000', stage: 'sprout', birthDay: DAY, plantedAt: NOW - 20 * HOUR_MS }, 'crop_bed_reviver'),
            { instanceId: 'w', furnitureId: WEEDS_FURNITURE_ID, x: 6, y: 0, rot: 0, layer: 'floor' },
        )], DAY, NOW);
        expect(rows.map(row => [row.instanceId, row.kind, row.species, row.stage])).toEqual([
            ['a', 'flower', 'daisy', 'bloom'],
            ['b', 'flower', 'tulip', 'bud'],
            ['c', 'crop', 'reviver', 'sprout'],
        ]);
        expect(rows[0]).toMatchObject({ wateredToday: true, toNextStageHours: null, toBloomHours: 0, genes: '011' });
        expect(rows[1]).toMatchObject({ wateredToday: false, toNextStageHours: 6, toBloomHours: 6, thirst: null });
        expect(rows[2]).toMatchObject({ colour: null, genes: null, toNextStageHours: 12, toBloomHours: 28, thirst: null });
    });

    it('says when a bed is waiting for a trusted clock to plant it (#4607)', () => {
        const [row] = gardenReadout([yard(bed('a', 1, { genes: '111', stage: 'seed', birthDay: DAY }))], DAY, NOW);
        expect(row).toMatchObject({ plantedAt: null, toNextStageHours: null, toBloomHours: null });
    });

    it('predicts the wilt on the roll that wilts it', () => {
        const lastDrank = '2026-11-02';
        const room = yard(bed('a', 1, { genes: '111', stage: 'bloom', wateredDay: lastDrank, birthDay: lastDrank }));
        const [row] = gardenReadout([room], DAY, NOW);
        expect(row.thirst).toEqual({ kind: 'wilts', inDays: BALANCE.flowerWiltDays - 2 });
        expect(row.thirst!.inDays).toBe(1);
        expect(rollDry(room).placed[0].state?.stage).toBe('wilted');
    });

    it('predicts weeds on the roll that kills a wilt', () => {
        const lastDrank = '2026-11-01';
        const room = yard(bed('a', 1, { genes: '111', stage: 'wilted', wateredDay: lastDrank, birthDay: lastDrank }));
        const [row] = gardenReadout([room], DAY, NOW);
        expect(row.thirst).toEqual({ kind: 'dies', inDays: 1 });
        expect(rollDry(room).placed[0].furnitureId).toBe(WEEDS_FURNITURE_ID);
    });

    it('says nothing is watered today without a day to compare against', () => {
        const [row] = gardenReadout([yard(bed('a', 1, { genes: '111', stage: 'seed', wateredDay: DAY }))], null, NOW);
        expect(row).toMatchObject({ wateredToday: false, dryDays: 0 });
    });
});

describe('rollGarden rain option', () => {
    it('rains on every boundary when true and on none when false', () => {
        // Planted four hours before the first boundary (#4607): rain's boost
        // on that night is what makes it a sprout there.
        const plantedAt = gameDayStart('2026-11-02')!.getTime() - 4 * HOUR_MS;
        const room = yard(bed('a', 1, { genes: '111', stage: 'seed', birthDay: '2026-11-01', plantedAt }));
        const wet = rollGarden({ room, tier: 4, plotSeed: 7, from: '2026-11-01', to: '2026-11-02', rain: true });
        expect(wet.rainDays).toEqual(['2026-11-01']);
        expect(wet.room.placed[0].state).toMatchObject({ stage: 'sprout', wateredDay: '2026-11-01' });
        const dry = rollGarden({ room, tier: 4, plotSeed: 7, from: '2026-11-01', to: '2026-11-02', rain: false });
        expect(dry.rainDays).toEqual([]);
        expect(dry.room.placed[0].state).toMatchObject({ stage: 'seed' });
        expect(dry.room.placed[0].state?.wateredDay).toBeUndefined();
    });
});

describe('gardenRollLines', () => {
    it('says each event, rain first, and marks a colour new to the Ledger', () => {
        expect(gardenRollLines({
            dayKey: NEXT,
            rained: true,
            events: [
                { kind: 'grew', instanceId: 'a', species: 'tulip', colour: 'red', stage: 'sprout' },
                { kind: 'bloomed', instanceId: 'b', species: 'tulip', colour: 'yellow', stage: 'bloom' },
                { kind: 'bloomed', instanceId: 'c', species: 'tulip', colour: 'red', stage: 'bloom', dayKey: DAY },
                { kind: 'seeded', instanceId: 'd', species: 'tulip', colour: 'white', cell: { x: 2, y: 1 } },
                { kind: 'wilted', instanceId: 'e', species: 'daisy', colour: 'white' },
                { kind: 'died', instanceId: 'f', species: 'daisy', colour: 'white' },
            ],
            firstBlooms: [{ species: 'tulip', colour: 'yellow' }],
        })).toEqual([
            `${NEXT}: it rained (every plant drank)`,
            `${NEXT}: red tulip grew to sprout`,
            `${NEXT}: yellow tulip bloomed (NEW color for the Ledger)`,
            `${DAY}: red tulip bloomed`,
            `${NEXT}: bred a white tulip seedling at 2,1`,
            `${NEXT}: white daisy wilted (water it today to save it)`,
            `${NEXT}: white daisy died to weeds`,
        ]);
    });
});

describe('resetGardenRoom', () => {
    it('sends every bed back to an unwatered seed of today, genes kept, other pieces untouched', () => {
        const sofa: PlacedItem = { instanceId: 's', furnitureId: 'sofa', x: 0, y: 2, rot: 0, layer: 'object' };
        const room = yard(bed('a', 1, { genes: '121', stage: 'bloom', wateredDay: DAY, birthDay: '2026-10-01' }), sofa);
        const reset = resetGardenRoom(room, DAY);
        expect(reset.placed[0].state).toEqual({ genes: '121', stage: 'seed', birthDay: DAY });
        expect(reset.placed[1]).toBe(sofa);
        expect(resetGardenRoom(reset, DAY)).toBe(reset);
        // #4607: a mound planted now when the clock is trusted.
        const planted = resetGardenRoom(room, DAY, NOW);
        expect(planted.placed[0].state).toEqual({ genes: '121', stage: 'seed', birthDay: DAY, plantedAt: NOW });
        expect(resetGardenRoom(planted, DAY, NOW)).toBe(planted);
    });
});
