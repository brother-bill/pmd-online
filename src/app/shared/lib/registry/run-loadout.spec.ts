import { RUN_LOADOUT_LIMITS, RunLoadoutSchema } from '@singularity/pmd-contracts';
import { runLoadout, runLoot } from './run-loadout';

describe('run loadout (#6247): the bag a run carries, as api-time hears it', () => {
    it('one row per stack, in bag order: a stackable item split over slots stays split', () => {
        const rows = runLoadout([
            { itemKey: 'oran-berry', count: 99 },
            { itemKey: 'oran-berry', count: 4 },
            { itemKey: 'reviver-seed', count: 1 },
            { itemKey: 'gold-ribbon', count: 1 },
        ]);
        expect(rows).toEqual([
            { itemId: 'oran-berry', qty: 99 },
            { itemId: 'oran-berry', qty: 4 },
            { itemId: 'reviver-seed', qty: 1 },
            { itemId: 'gold-ribbon', qty: 1 },
        ]);
        expect(RunLoadoutSchema.safeParse(rows).success).toBe(true);
    });

    it('an empty bag is an empty loadout, which says "nothing carried" rather than nothing', () => {
        expect(runLoadout([])).toEqual([]);
    });

    it('always fits the wire: empty stacks, bad ids and counts are left out, counts and rows are bounded', () => {
        const rows = runLoadout([
            { itemKey: '', count: 3 },
            { itemKey: 'apple', count: 0 },
            { itemKey: 'apple', count: Number.NaN },
            { itemKey: 'x'.repeat(RUN_LOADOUT_LIMITS.itemIdChars + 1), count: 1 },
            { itemKey: 'apple', count: 2.7 },
            { itemKey: 'apple', count: 1e9 },
        ]);
        expect(rows).toEqual([
            { itemId: 'apple', qty: 2 },
            { itemId: 'apple', qty: RUN_LOADOUT_LIMITS.rowQtyMax },
        ]);
        const huge = runLoadout(Array.from({ length: RUN_LOADOUT_LIMITS.rows + 40 }, () => ({ itemKey: 'apple', count: 1 })));
        expect(huge).toHaveLength(RUN_LOADOUT_LIMITS.rows);
        expect(RunLoadoutSchema.safeParse(huge).success).toBe(true);
    });

    it('a full 56-slot bag is about 1 to 2 KB on the wire', () => {
        const bag = Array.from({ length: 56 }, (_, i) => ({ itemKey: `item-number-${i}`, count: 99 }));
        const bytes = JSON.stringify(runLoadout(bag)).length;
        expect(bytes).toBeGreaterThan(1000);
        expect(bytes).toBeLessThan(2500);
    });

    it('loot is what the bag holds beyond what was carried in, per item; what was used up is not loot', () => {
        const entry = runLoadout([
            { itemKey: 'oran-berry', count: 6 },
            { itemKey: 'apple', count: 2 },
        ]);
        const bag = runLoadout([
            { itemKey: 'oran-berry', count: 9 },
            { itemKey: 'apple', count: 1 },
            { itemKey: 'reviver-seed', count: 2 },
        ]);
        expect(runLoot(bag, entry)).toEqual([
            { itemId: 'oran-berry', qty: 3 },
            { itemId: 'reviver-seed', qty: 2 },
        ]);
        expect(runLoot(entry, entry)).toEqual([]);
    });
});
