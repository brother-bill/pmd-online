import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { RUN_LOADOUT_LIMITS, RunLoadoutSchema } from '@singularity/pmd-contracts';
import { runItemRows, runItemRowsBeyond } from './run-item-rows';

// The rule while the switch is off: 99 to a slot. With it on: `bag-limits.spec.ts` (doc 104 §8).
useBagLimits(false);

/** A run bag on the wire (#6247): the loadout a run grant carries, and a Rest and leave's bag and loot. */
describe('runItemRows', () => {
    it('lists the bag slot by slot, in bag order, as the contract takes it', () => {
        const rows = runItemRows([
            { itemKey: 'oran_berry', count: 99 },
            { itemKey: 'oran_berry', count: 4 },
            { itemKey: 'power_band', count: 1 },
            { itemKey: 'power_band', count: 1 },
        ]);
        expect(rows).toEqual([
            { itemId: 'oran_berry', qty: 99 },
            { itemId: 'oran_berry', qty: 4 },
            { itemId: 'power_band', qty: 1 },
            { itemId: 'power_band', qty: 1 },
        ]);
        expect(RunLoadoutSchema.safeParse(rows).success).toBe(true);
    });

    it('an empty bag is an empty loadout, which is not "no loadout"', () => {
        expect(runItemRows([])).toEqual([]);
    });

    it('leaves out what the contract would refuse, so the run grant is never a 400 for it', () => {
        const rows = runItemRows([
            { itemKey: '', count: 3 },
            { itemKey: 'oran_berry', count: 0 },
            { itemKey: 'x'.repeat(RUN_LOADOUT_LIMITS.itemIdChars + 1), count: 1 },
            { itemKey: 'reviver_seed', count: 2.7 },
            ...Array.from({ length: RUN_LOADOUT_LIMITS.rows + 5 }, () => ({ itemKey: 'power_band', count: 1 })),
        ]);
        expect(rows[0]).toEqual({ itemId: 'reviver_seed', qty: 2 });
        expect(rows).toHaveLength(RUN_LOADOUT_LIMITS.rows);
        expect(RunLoadoutSchema.safeParse(rows).success).toBe(true);
    });
});

describe('runItemRowsBeyond', () => {
    it('is what the bag holds beyond what the run carried in, in slots', () => {
        const carriedIn = [{ itemId: 'oran_berry', qty: 6 }, { itemId: 'power_band', qty: 1 }];
        const bag = [
            { itemId: 'oran_berry', qty: 99 },
            { itemId: 'oran_berry', qty: 10 },
            { itemId: 'power_band', qty: 1 },
            { itemId: 'power_band', qty: 1 },
            { itemId: 'power_band', qty: 1 },
        ];
        expect(runItemRowsBeyond(bag, carriedIn)).toEqual([
            { itemId: 'oran_berry', qty: 99 },
            { itemId: 'oran_berry', qty: 4 },
            { itemId: 'power_band', qty: 1 },
            { itemId: 'power_band', qty: 1 },
        ]);
    });

    it('counts nothing used up as loot, and nothing at all for a bag smaller than its entry', () => {
        expect(runItemRowsBeyond([{ itemId: 'oran_berry', qty: 2 }], [{ itemId: 'oran_berry', qty: 6 }])).toEqual([]);
    });
});
