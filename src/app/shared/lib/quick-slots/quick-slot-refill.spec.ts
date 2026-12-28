import { describe, expect, it } from 'vitest';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { bagLimitFor } from '../../config/bag-limits.config';
import { BALANCE } from '../../config/balance.config';
import { EGG_ITEM_ID } from '../../config/item-registry';
import { rowSlotsUsed, setOutExtras, type SlotRow } from '../items/item-stacking';
import { planQuickSlotRefill } from './quick-slot-refill';
import { QUICK_SLOT_COUNT } from './quick-slots';

const SEED = 'reviver_seed';
const LOOKALIKE = 'reviser_seed';
const BERRY = 'oran_berry';
const BAND = 'power_band';
const SEEDS = bagLimitFor(SEED)!;
const BERRIES = bagLimitFor(BERRY)!;

const slotsOf = (...ids: (string | null)[]) => Array.from({ length: QUICK_SLOT_COUNT }, (_, i) => ids[i] ?? null);
const row = (itemId: string, qty: number, stickyQty = 0): SlotRow => ({ itemId, qty, stickyQty });

/** The bag once the plan is done. */
function after(bag: readonly SlotRow[], filled: readonly { itemId: string; qty: number }[]): SlotRow[] {
    const rows = bag.map(entry => ({ ...entry }));
    for (const { itemId, qty } of filled) {
        const held = rows.find(entry => entry.itemId === itemId);
        if (held) held.qty += qty;
        else rows.push({ itemId, qty });
    }
    return rows;
}

describe('planQuickSlotRefill', () => {
    describe('limits on', () => {
        useBagLimits(true);

        it('tops each item up to one stack, copies in the bag counted, in quick-slot order', () => {
            const bag = [row(SEED, 4)];
            const plan = planQuickSlotRefill(slotsOf(null, BERRY, SEED), bag, [row(SEED, 50), row(BERRY, 99)], 20);
            expect(plan).toEqual({
                slotted: 2,
                filled: [{ itemId: BERRY, qty: BERRIES }, { itemId: SEED, qty: SEEDS - 4 }],
                noStorage: [],
                noRoom: [],
            });
            // A run sets out with all of it, and could not with one more
            const filled = after(bag, plan.filled);
            expect(setOutExtras(filled)).toEqual([]);
            expect(setOutExtras(filled.map(entry => ({ ...entry, qty: entry.qty + 1 })))).toHaveLength(2);
        });

        it('takes what storage has, waiting copies too, and says it fell short', () => {
            const stored = [{ itemId: SEED, qty: 2, lockedQty: 3 }];
            expect(planQuickSlotRefill(slotsOf(SEED, BERRY), [], stored, 20)).toEqual({
                slotted: 2, filled: [{ itemId: SEED, qty: 5 }], noStorage: [SEED, BERRY], noRoom: [],
            });
        });

        it('gives an earlier slot the last free bag slot, and still tops up a stack that has one', () => {
            const bag = [row(BERRY, 5)];
            const stored = [row(SEED, 99), row('max_elixir', 99), row(BERRY, 99)];
            expect(planQuickSlotRefill(slotsOf('max_elixir', SEED, BERRY), bag, stored, 2)).toEqual({
                slotted: 3,
                filled: [{ itemId: 'max_elixir', qty: bagLimitFor('max_elixir') }, { itemId: BERRY, qty: BERRIES - 5 }],
                noStorage: [],
                noRoom: [SEED],
            });
        });

        it('adds nothing to a bag already over its slots', () => {
            const bag = [row(BAND, 4), row(BERRY, 5)];
            expect(planQuickSlotRefill(slotsOf(BERRY), bag, [row(BERRY, 99)], 4)).toMatchObject({ filled: [], noRoom: [BERRY] });
        });

        it('takes one copy of an item that does not stack, and none when the bag has one', () => {
            const stored = [row(BAND, 6)];
            expect(planQuickSlotRefill(slotsOf(BAND), [], stored, 20).filled).toEqual([{ itemId: BAND, qty: 1 }]);
            expect(planQuickSlotRefill(slotsOf(BAND), [row(BAND, 1)], stored, 20)).toEqual({ slotted: 1, filled: [], noStorage: [], noRoom: [] });
        });

        it('does not count stuck copies, as at setting out, but does count their slots', () => {
            const bag = [row(SEED, SEEDS, SEEDS)];
            expect(planQuickSlotRefill(slotsOf(SEED), bag, [row(SEED, 99)], 2).filled).toEqual([{ itemId: SEED, qty: SEEDS }]);
            expect(setOutExtras(after(bag, [{ itemId: SEED, qty: SEEDS }]))).toEqual([]);
            expect(planQuickSlotRefill(slotsOf(SEED), bag, [row(SEED, 99)], 1).noRoom).toEqual([SEED]);
        });

        it('never swaps a lookalike for its original, in the bag or in storage', () => {
            expect(planQuickSlotRefill(slotsOf(SEED), [row(LOOKALIKE, 3)], [row(LOOKALIKE, 99)], 20)).toEqual({
                slotted: 1, filled: [], noStorage: [SEED], noRoom: [],
            });
            // One the player slotted fills to the same number as its original
            expect(planQuickSlotRefill(slotsOf(LOOKALIKE), [row(SEED, 3)], [row(LOOKALIKE, 99)], 20).filled)
                .toEqual([{ itemId: LOOKALIKE, qty: SEEDS }]);
        });

        it('leaves more than a stack alone', () => {
            expect(planQuickSlotRefill(slotsOf(SEED), [row(SEED, SEEDS + 3)], [row(SEED, 9)], 20).filled).toEqual([]);
        });

        it('has nothing to do for empty slots or the Egg', () => {
            const nothing = { slotted: 0, filled: [], noStorage: [], noRoom: [] };
            expect(planQuickSlotRefill(slotsOf(), [], [row(SEED, 9)], 20)).toEqual(nothing);
            expect(planQuickSlotRefill(slotsOf(EGG_ITEM_ID), [], [], 20)).toEqual(nothing);
        });

        it('never plans past the bag\'s slots, whatever they are', () => {
            const items = [SEED, BERRY, BAND, 'escape_orb', 'max_elixir', 'apple_red', 'leppa_berry', LOOKALIKE];
            const bag = [row(SEED, 2, 1), row(BAND, 2), row('apple_red', 1)];
            for (let cap = 0; cap <= 14; cap++) {
                const { filled } = planQuickSlotRefill(slotsOf(...items), bag, items.map(id => row(id, 99)), cap);
                const used = rowSlotsUsed(after(bag, filled));
                expect(used, `${cap} slots`).toBeLessThanOrEqual(Math.max(cap, rowSlotsUsed(bag)));
            }
        });
    });

    describe('limits off', () => {
        useBagLimits(false);

        it('fills to the 99 a bag slot holds then', () => {
            expect(planQuickSlotRefill(slotsOf(SEED), [row(SEED, 4)], [row(SEED, 200)], 20).filled)
                .toEqual([{ itemId: SEED, qty: BALANCE.itemStackCap - 4 }]);
        });
    });
});
