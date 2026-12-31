import { RUN_LOADOUT_LIMITS, RunLoadoutSchema } from '@singularity/pmd-contracts';
import { describe, expect, it } from 'vitest';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { BALANCE } from '../../config/balance.config';
import { bagLimitFor } from '../../config/bag-limits.config';
import {
    addStacked,
    bagOverflow,
    mergeLooseStacks,
    rowSlotsUsed,
    rowsFit,
    setOutExtras,
    slotsForQty,
    slotsUsed,
    spendStacks,
    splitDeepPiles,
    splitIntoStacks,
    stackCapFor,
    type ItemStack,
} from './item-stacking';
import { runItemRows, runItemRowsBeyond } from './run-item-rows';
import { storageCost, storageRoomFor } from './storage-pools';
import { bagRoomFor } from './storage-quantity';

/** The bag's rules with `BALANCE.bagLimits` on and off (doc 104 §3, §7, §8). */
const SEED = 'reviver_seed';
const ORAN = 'oran_berry';
const BAND = 'power_band';
const FULL = BALANCE.itemStackCap;
const LIMIT = bagLimitFor(SEED)!;
const BERRIES = bagLimitFor(ORAN)!;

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
        expect(splitDeepPiles(bag)).toEqual(bag);
        expect(bagOverflow([{ itemId: ORAN, qty: 5000 }], 1)).toEqual([]);
        expect(setOutExtras([{ itemId: ORAN, qty: 5000 }])).toEqual([]);
    });

    it('a pile deeper than a slot spills into stacks of its own, never cut', () => {
        expect(mergeLooseStacks([loose(ORAN, 120), stuck(ORAN, 2)], ORAN)).toEqual([
            loose(ORAN, 99), stuck(ORAN, 2), loose(ORAN, 21),
        ]);
        expect(spendStacks([loose(ORAN, 250)], ORAN, 1).stacks).toEqual([loose(ORAN, 99), loose(ORAN, 99), loose(ORAN, 51)]);
    });
});

describe('bag limits on: a slot holds the limit, and the next copy opens a new one', () => {
    useBagLimits(true);

    it('opens another stack while a slot is free, and takes what fits when they run out', () => {
        expect(addStacked([loose(SEED, LIMIT)], SEED, 1, 16)).toEqual({ stacks: [loose(SEED, LIMIT), loose(SEED, 1)], added: 1 });
        expect(addStacked([loose(SEED, LIMIT - 2)], SEED, 25, 3)).toEqual({
            stacks: [loose(SEED, LIMIT), loose(SEED, LIMIT), loose(SEED, LIMIT)],
            added: 22,
        });
        expect(addStacked([loose(SEED, LIMIT)], SEED, 1, 1).added).toBe(0);
    });

    it('stuck copies keep slots of their own', () => {
        const bag = [stuck(SEED, 4)];
        expect(addStacked(bag, SEED, 1, 1).added).toBe(0);
        expect(addStacked(bag, SEED, 12, 3).stacks).toEqual([stuck(SEED, 4), loose(SEED, LIMIT), loose(SEED, 2)]);
        expect(rowSlotsUsed([{ itemId: SEED, qty: 26, stickyQty: 4 }])).toBe(4);
    });

    it('a use pours the stacks of one item together, and no copy is cut', () => {
        expect(spendStacks([loose(SEED, LIMIT), loose(SEED, LIMIT), loose(SEED, 3)], SEED, 1, 0).stacks)
            .toEqual([loose(SEED, LIMIT), loose(SEED, LIMIT), loose(SEED, 2)]);
        expect(mergeLooseStacks([loose(SEED, 25)], SEED)).toEqual([loose(SEED, LIMIT), loose(SEED, LIMIT), loose(SEED, 5)]);
    });

    it('a bag that needs more slots than it has keeps its copies and takes nothing until it fits', () => {
        const over = splitIntoStacks(SEED, 3 * LIMIT + 1);
        expect(slotsUsed(over)).toBe(4);
        // Not even onto the stack of one, which has room
        expect(addStacked(over, SEED, 1, 3)).toEqual({ stacks: over, added: 0 });
        expect(addStacked(over, SEED, 1, 4).added).toBe(1);
        const used = spendStacks(over, SEED, 1).stacks;
        expect(addStacked(used, SEED, 1, 3).added).toBe(0);
        expect(addStacked(spendStacks(used, SEED, 1).stacks, SEED, 1, 3).added).toBe(1);
    });

    it('lays a bag from before the limits out in stacks of them, in place, and touches no other item', () => {
        const bag = [loose(ORAN, 3 * BERRIES + 5), stuck(ORAN, BERRIES + 5), loose(BAND, 1), loose(ORAN, BERRIES - 5), loose(SEED, 6), loose(SEED, 6), loose(BAND, 1)];
        expect(splitDeepPiles(bag)).toEqual([
            ...Array.from({ length: 4 }, () => loose(ORAN, BERRIES)),
            stuck(ORAN, BERRIES), stuck(ORAN, 5),
            loose(BAND, 1), loose(SEED, 6), loose(SEED, 6), loose(BAND, 1),
        ]);
    });

    describe('bagOverflow: what a town bag sends to storage', () => {
        it('nothing while the stacks fit', () => {
            expect(bagOverflow([{ itemId: SEED, qty: 3 * LIMIT }, { itemId: BAND, qty: 2 }], 5)).toEqual([]);
        });

        it('the extra stacks of whatever takes the most slots, the part stack first', () => {
            const rows = [{ itemId: SEED, qty: 45 }, { itemId: ORAN, qty: 2 * BERRIES + 10 }, { itemId: 'key', qty: 1 }];
            // 5 + 3 + 1 slots: 5 of the Seeds, then 10 more
            expect(bagOverflow(rows, 8)).toEqual([{ itemId: SEED, qty: 5 }]);
            expect(bagOverflow(rows, 7)).toEqual([{ itemId: SEED, qty: 15 }]);
            // Level at three stacks each: the lower row gives first
            expect(bagOverflow(rows, 6)).toEqual([{ itemId: SEED, qty: 15 }, { itemId: ORAN, qty: 10 }]);
        });

        it('keeps a stack of every item for as long as it can, then drops from the end', () => {
            const rows = [{ itemId: SEED, qty: 30 }, { itemId: ORAN, qty: BERRIES }, { itemId: 'key', qty: 1 }];
            expect(bagOverflow(rows, 3)).toEqual([{ itemId: SEED, qty: 20 }]);
            expect(bagOverflow(rows, 2)).toEqual([{ itemId: SEED, qty: 20 }, { itemId: 'key', qty: 1 }]);
        });

        it('leaves stuck copies and what may not leave', () => {
            expect(bagOverflow([{ itemId: SEED, qty: 25, stickyQty: 15 }], 1)).toEqual([{ itemId: SEED, qty: 10 }]);
            expect(bagOverflow([{ itemId: SEED, qty: 30 }, { itemId: ORAN, qty: 1 }], 1, id => id !== SEED)).toEqual([{ itemId: ORAN, qty: 1 }]);
        });
    });

    it('an item that does not stack still costs a slot a copy', () => {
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
            [{ itemId: SEED, qty: 25, stickyQty: 3 }],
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

describe('what a team setting out leaves behind (doc 104 §7)', () => {
    useBagLimits(true);

    it.each([
        { town: 30, inRun: 0, left: 20 },
        { town: 12, inRun: 0, left: 2 },
        { town: LIMIT, inRun: 0, left: 0 },
        // Going back to a parked run: its own copies count
        { town: 6, inRun: 4, left: 0 },
        { town: 9, inRun: 4, left: 3 },
        { town: 5, inRun: LIMIT + 2, left: 5 },
    ])('$town Reviver Seeds in town and $inRun in the run: $left stay out', ({ town, inRun, left }) => {
        expect(setOutExtras([{ itemId: SEED, qty: town }], splitIntoStacks(SEED, inRun))).toEqual(left ? [{ itemId: SEED, qty: left }] : []);
    });

    it('is one list over every item, each against its own limit and a lookalike against its original\'s', () => {
        expect(setOutExtras([
            { itemId: SEED, qty: 11 }, { itemId: 'reviser_seed', qty: 11 }, { itemId: ORAN, qty: BERRIES - 1 }, { itemId: 'escape_orb', qty: 4 },
        ])).toEqual([{ itemId: SEED, qty: 1 }, { itemId: 'reviser_seed', qty: 1 }, { itemId: 'escape_orb', qty: 1 }]);
    });

    it('held items and whatever else does not stack all go in', () => {
        expect(setOutExtras([{ itemId: BAND, qty: 7 }, { itemId: 'tm_dig', qty: 3 }, { itemId: 'cleanse_orb', qty: 4 }])).toEqual([]);
    });

    it('stuck copies go in beside a stack of loose ones, and count toward nothing', () => {
        expect(setOutExtras([{ itemId: SEED, qty: 40, stickyQty: 25 }])).toEqual([{ itemId: SEED, qty: 5 }]);
        expect(setOutExtras([{ itemId: SEED, qty: 40, stickyQty: 40 }])).toEqual([]);
        expect(setOutExtras([{ itemId: SEED, qty: 8 }], [stuck(SEED, LIMIT)])).toEqual([]);
    });
});

describe.each([false, true])('what the switch must not touch (bag limits %s)', enabled => {
    useBagLimits(enabled);

    it('storage and trades count in stacks of 99', () => {
        expect(stackCapFor(SEED)).toBe(FULL);
        expect(storageCost(SEED, 100)).toBe(2);
        expect(storageCost(BAND, 3)).toBe(3);
        expect(storageCost(SEED, 0)).toBe(0);
        const caps = { kangaskhan: 2, home: 0, materials: 0, exclusive: 0 };
        expect(storageRoomFor([{ itemId: SEED, qty: 100 }], SEED, caps)).toBe(98);
    });

    it('a run is reported in rows of 99 at most, every copy of a pile counted', () => {
        const rows = runItemRows([loose(SEED, 250), loose(ORAN, 99), loose(BAND, 1)]);
        expect(rows).toEqual([
            { itemId: SEED, qty: 99 }, { itemId: SEED, qty: 99 }, { itemId: SEED, qty: 52 },
            { itemId: ORAN, qty: 99 }, { itemId: BAND, qty: 1 },
        ]);
        expect(RunLoadoutSchema.safeParse(rows).success).toBe(true);
        const gained = new Map<string, number>();
        for (const { itemId, qty } of runItemRowsBeyond(rows, [{ itemId: SEED, qty: 99 }, { itemId: SEED, qty: 1 }])) {
            gained.set(itemId, (gained.get(itemId) ?? 0) + qty);
        }
        expect([...gained]).toEqual([[SEED, 150], [ORAN, 99], [BAND, 1]]);
    });

    it.runIf(enabled)('a bag of more stacks than the report has rows goes in rows of 99, with no copy left out', () => {
        const seeds = Array.from({ length: RUN_LOADOUT_LIMITS.rows + 10 }, () => loose(SEED, LIMIT));
        const rows = runItemRows(seeds);
        expect(rows.length).toBeLessThan(RUN_LOADOUT_LIMITS.rows);
        expect(rows.reduce((sum, row) => sum + row.qty, 0)).toBe(seeds.length * LIMIT);
    });

    it('a pile past the row bound stops at it', () => {
        const rows = runItemRows([loose(SEED, 1_000_000), ...Array.from({ length: 400 }, () => loose(BAND, 1))]);
        expect(rows.length).toBeLessThanOrEqual(RUN_LOADOUT_LIMITS.rows);
        expect(rows.every(row => row.qty <= FULL)).toBe(true);
    });
});
