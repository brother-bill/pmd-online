import { RUN_LOADOUT_LIMITS, RunLoadoutSchema } from '@singularity/pmd-contracts';
import { describe, expect, it } from 'vitest';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { BALANCE } from '../../config/balance.config';
import { bagLimitFor } from '../../config/bag-limits.config';
import {
    addStacked,
    gatherPiles,
    mergeLooseStacks,
    rowSlotsUsed,
    rowsFit,
    slotsForQty,
    slotsUsed,
    spendStacks,
    splitIntoStacks,
    stackCapFor,
    type ItemStack,
} from './item-stacking';
import { runItemRows, runItemRowsBeyond } from './run-item-rows';
import { storageCost, storageRoomFor } from './storage-pools';
import { bagRoomFor } from './storage-quantity';

/** The bag's rules with `BALANCE.bagLimits` on and off (doc 103 §3, §7, §8). */
const SEED = 'reviver_seed';
const ORAN = 'oran_berry';
const BAND = 'power_band';
const FULL = BALANCE.itemStackCap;
const LIMIT = bagLimitFor(SEED)!;

const loose = (itemKey: string, count: number): ItemStack => ({ itemKey, count });
const stuck = (itemKey: string, count: number): ItemStack => ({ itemKey, count, sticky: true });

describe('bag limits off: the bag stacks 99 to a slot', () => {
    useBagLimits(false);

    it('120 Oran Berries are two slots, and nothing stops the next one', () => {
        expect(splitIntoStacks(ORAN, 120)).toEqual([loose(ORAN, 99), loose(ORAN, 21)]);
        expect(slotsForQty(ORAN, 120)).toBe(2);
        expect(addStacked([loose(ORAN, 99)], ORAN, 21, 2)).toEqual({ stacks: [loose(ORAN, 99), loose(ORAN, 21)], added: 21 });
        expect(rowsFit([{ itemId: ORAN, qty: 99 }], ORAN, 21, 2)).toBe(true);
        expect(rowsFit([{ itemId: ORAN, qty: 99 }], ORAN, 21, 1)).toBe(false);
        expect(bagRoomFor([{ itemId: ORAN, qty: 120 }], ORAN, 3)).toBe(78 + 99);
    });

    it('leaves a layout with several piles of one item as it is', () => {
        const bag = [loose(ORAN, 99), stuck(ORAN, 3), loose(ORAN, 21), stuck(ORAN, 4)];
        expect(gatherPiles(bag)).toEqual(bag);
    });

    it('a pile deeper than a slot spills into stacks of its own, never cut', () => {
        expect(mergeLooseStacks([loose(ORAN, 120), stuck(ORAN, 2)], ORAN)).toEqual([
            loose(ORAN, 99), stuck(ORAN, 2), loose(ORAN, 21),
        ]);
        expect(spendStacks([loose(ORAN, 250)], ORAN, 1).stacks).toEqual([loose(ORAN, 99), loose(ORAN, 99), loose(ORAN, 51)]);
    });
});

describe('bag limits on: one limit and one slot for each item', () => {
    useBagLimits(true);

    it('takes copies up to the limit, across the whole bag, and no more', () => {
        expect(addStacked([], SEED, LIMIT, 16)).toEqual({ stacks: [loose(SEED, LIMIT)], added: LIMIT });
        const short = addStacked([loose(SEED, LIMIT - 2)], SEED, 5, 16);
        expect(short).toEqual({ stacks: [loose(SEED, LIMIT)], added: 2 });
        expect(addStacked(short.stacks, SEED, 1, 16).added).toBe(0);
    });

    it('stuck copies keep a slot of their own and count toward the limit', () => {
        const bag = [stuck(SEED, 4)];
        expect(addStacked(bag, SEED, 99, 16)).toEqual({
            stacks: [stuck(SEED, 4), loose(SEED, LIMIT - 4)],
            added: LIMIT - 4,
        });
        expect(addStacked(bag, SEED, 1, 1).added).toBe(0);
        expect(splitIntoStacks(SEED, 9, 4)).toEqual([stuck(SEED, 4), loose(SEED, 5)]);
        expect(rowSlotsUsed([{ itemId: SEED, qty: 9, stickyQty: 4 }])).toBe(2);
    });

    it('a pile over its limit is one slot, keeps every copy it is not asked for, and takes none', () => {
        const over = [loose(SEED, 250)];
        expect(slotsUsed(over)).toBe(1);
        expect(splitIntoStacks(SEED, 250)).toEqual(over);
        expect(rowSlotsUsed([{ itemId: SEED, qty: 250 }])).toBe(1);
        expect(spendStacks(over, SEED, 1)).toEqual({ stacks: [loose(SEED, 249)], removed: 1 });
        expect(mergeLooseStacks(over, SEED)).toEqual(over);
        expect(addStacked(over, SEED, 1, 16)).toEqual({ stacks: over, added: 0 });
        // One under the limit again takes one again
        expect(addStacked([loose(SEED, LIMIT - 1)], SEED, 1, 16).added).toBe(1);
    });

    it('lets copies past the limit in only when told to, and still under the slot cap', () => {
        expect(addStacked([loose(SEED, 40)], SEED, 3, 1, { pastLimit: true }).stacks).toEqual([loose(SEED, 43)]);
        expect(addStacked([loose(ORAN, 1)], SEED, 40, 1, { pastLimit: true }).added).toBe(0);
    });

    it('gathers the piles of a bag from before the limits, in place', () => {
        const bag = [loose(ORAN, 99), stuck(ORAN, 3), loose(BAND, 1), loose(ORAN, 21), stuck(ORAN, 4), loose(BAND, 1)];
        expect(gatherPiles(bag)).toEqual([loose(ORAN, 120), stuck(ORAN, 7), loose(BAND, 1), loose(BAND, 1)]);
    });

    it('an item that does not stack still costs a slot a copy, with no other limit', () => {
        expect(slotsForQty(BAND, 3)).toBe(3);
        expect(addStacked([], BAND, 5, 4).added).toBe(4);
        expect(bagRoomFor([], BAND, 4)).toBe(4);
    });

    it('bagRoomFor is the last quantity rowsFit takes', () => {
        const bags = [
            [],
            [{ itemId: SEED, qty: 3 }],
            [{ itemId: SEED, qty: 6, stickyQty: 6 }],
            [{ itemId: SEED, qty: LIMIT }],
            [{ itemId: SEED, qty: 250 }, { itemId: BAND, qty: 2 }],
        ];
        for (const rows of bags) {
            for (const itemId of [SEED, ORAN, BAND]) {
                for (const cap of [1, 2, 3, 16]) {
                    const room = bagRoomFor(rows, itemId, cap);
                    const at = JSON.stringify({ rows, itemId, cap, room });
                    expect(Number.isFinite(room) && room >= 0, at).toBe(true);
                    if (room > 0) expect(rowsFit(rows, itemId, room, cap), at).toBe(true);
                    expect(rowsFit(rows, itemId, room + 1, cap), at).toBe(false);
                }
            }
        }
    });
});

describe.each([false, true])('what the switch must not touch (bag limits %s)', enabled => {
    useBagLimits(enabled);

    it('storage and trades count in stacks of 99', () => {
        expect(stackCapFor(SEED)).toBe(FULL);
        expect(storageCost(SEED, 100)).toBe(2);
        expect(storageCost(BAND, 3)).toBe(3);
        expect(storageCost(SEED, 0)).toBe(0);
        const caps = { kangaskhan: 2, home: 0, materials: 0 };
        expect(storageRoomFor([{ itemId: SEED, qty: 100 }], SEED, caps)).toBe(98);
    });

    it('a run is reported in rows of 99 at most, every copy of a pile counted', () => {
        const rows = runItemRows([loose(SEED, 250), loose(ORAN, 99), loose(BAND, 1)]);
        expect(rows).toEqual([
            { itemId: SEED, qty: 99 }, { itemId: SEED, qty: 99 }, { itemId: SEED, qty: 52 },
            { itemId: ORAN, qty: 99 }, { itemId: BAND, qty: 1 },
        ]);
        expect(RunLoadoutSchema.safeParse(rows).success).toBe(true);
        expect(runItemRowsBeyond(rows, [{ itemId: SEED, qty: 99 }, { itemId: SEED, qty: 1 }])).toEqual([
            { itemId: SEED, qty: 99 }, { itemId: SEED, qty: 51 },
            { itemId: ORAN, qty: 99 }, { itemId: BAND, qty: 1 },
        ]);
    });

    it('a pile past the row bound stops at it', () => {
        const rows = runItemRows([loose(SEED, 1_000_000), ...Array.from({ length: 400 }, () => loose(BAND, 1))]);
        expect(rows).toHaveLength(RUN_LOADOUT_LIMITS.rows);
        expect(rows.every(row => row.qty <= FULL)).toBe(true);
    });
});
