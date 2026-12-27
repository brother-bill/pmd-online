import { useBagLimits } from '../../../../testing/bag-limits-switch';
import {
    addStacked,
    collapseStacks,
    isStackable,
    mergeLooseStacks,
    slotsForQty,
    slotsUsed,
    spendStacks,
    splitIntoStacks,
    stackCapFor,
} from './item-stacking';
import { BALANCE } from '../../config/balance.config';
import { ITEM_REGISTRY } from '../../config/item-registry';

// The rule while the switch is off: 99 to a slot. With it on: `bag-limits.spec.ts` (doc 104 §8).
useBagLimits(false);

/**
 * Bag stacking (doc 30 §1.4). Before this, `addToInventory` merged every
 * pickup by id with no cap: one slot held 300 Oran Berries, and a scarf and
 * a second scarf shared a slot. Both halves are asserted here, plus the
 * property the persistence layer leans on — that a stack layout is DERIVED
 * from a count, so an over-cap stack is unrepresentable rather than merely
 * unwritten.
 */
describe('item stacking (doc 30 §1.4)', () => {
    const CAP = BALANCE.itemStackCap;

    it('caps a stackable at BALANCE.itemStackCap and a non-stackable at one', () => {
        expect(CAP).toBe(99);
        expect(stackCapFor('oran_berry')).toBe(CAP);
        expect(stackCapFor('power_band')).toBe(1);
        // A held item, a TM and a piece of furniture all cost a slot each
        expect(isStackable('defense_scarf')).toBe(false);
        expect(isStackable('tm_dig')).toBe(false);
        expect(isStackable('oran_berry')).toBe(true);
        expect(isStackable('escape_orb')).toBe(true);
    });

    it('never authors a stackable held item, TM or mega stone', () => {
        for (const def of Object.values(ITEM_REGISTRY)) {
            if (def.category === 'held' || def.category === 'tm' || def.megaStone) {
                expect(def.stackable === true, `${def.id} must not stack`).toBe(false);
            }
        }
    });

    describe('slots', () => {
        it('counts one slot per full stack and one more for the overflow', () => {
            expect(slotsForQty('oran_berry', 0)).toBe(0);
            expect(slotsForQty('oran_berry', 1)).toBe(1);
            expect(slotsForQty('oran_berry', CAP)).toBe(1);
            expect(slotsForQty('oran_berry', CAP + 1)).toBe(2);
            expect(slotsForQty('oran_berry', 120)).toBe(2);
            expect(slotsForQty('oran_berry', CAP * 2)).toBe(2);
        });

        it('charges a non-stackable a slot per copy', () => {
            expect(slotsForQty('power_band', 3)).toBe(3);
        });
    });

    describe('splitIntoStacks', () => {
        it('splits 120 into 99 + 21', () => {
            const stacks = splitIntoStacks('oran_berry', 120);
            expect(stacks.map(s => s.count)).toEqual([CAP, 120 - CAP]);
            expect(slotsUsed(stacks)).toBe(2);
        });

        it('gives a non-stackable one stack per copy', () => {
            expect(splitIntoStacks('power_band', 3)).toEqual([
                { itemKey: 'power_band', count: 1 },
                { itemKey: 'power_band', count: 1 },
                { itemKey: 'power_band', count: 1 },
            ]);
        });

        it('keeps the sticky share in its own stacks, listed first', () => {
            const stacks = splitIntoStacks('oran_berry', 10, 4);
            expect(stacks).toEqual([
                { itemKey: 'oran_berry', count: 4, sticky: true },
                { itemKey: 'oran_berry', count: 6 },
            ]);
        });

        it('cannot produce an over-cap stack for ANY quantity', () => {
            for (const qty of [1, 98, 99, 100, 198, 199, 500, 999]) {
                for (const stack of splitIntoStacks('oran_berry', qty, Math.floor(qty / 3))) {
                    expect(stack.count).toBeLessThanOrEqual(CAP);
                    expect(stack.count).toBeGreaterThan(0);
                }
            }
        });

        it('round-trips through collapseStacks', () => {
            const row = { itemId: 'oran_berry', qty: 250, stickyQty: 40 };
            const back = collapseStacks(splitIntoStacks(row.itemId, row.qty, row.stickyQty));
            expect(back).toEqual([row]);
        });
    });

    describe('addStacked', () => {
        it('splits Escape Orb overflow at BALANCE.itemStackCap', () => {
            const stacks = splitIntoStacks('escape_orb', CAP + 1);

            expect(stacks.map(s => s.count)).toEqual([CAP, 1]);
            expect(slotsUsed(stacks)).toBe(2);
        });

        it('tops up a partial stack for free, then opens a new one', () => {
            const start = splitIntoStacks('oran_berry', 90);
            const { stacks, added } = addStacked(start, 'oran_berry', 20, 16);
            expect(added).toBe(20);
            expect(stacks.map(s => s.count)).toEqual([CAP, 11]);
            expect(slotsUsed(stacks)).toBe(2);
        });

        it('refuses the overflow when the slot cap has no room', () => {
            // A one-slot bag holding a full stack: the 100th berry has
            // nowhere to go, and that refusal IS the bag pressure
            const start = splitIntoStacks('oran_berry', CAP);
            const { stacks, added } = addStacked(start, 'oran_berry', 1, 1);
            expect(added).toBe(0);
            expect(stacks).toEqual(start);
        });

        it('costs a slot per non-stackable copy', () => {
            const { stacks, added } = addStacked([], 'power_band', 3, 2);
            expect(added).toBe(2);
            expect(slotsUsed(stacks)).toBe(2);
        });

        it('never tops up a sticky stack — a fresh pickup stays loose', () => {
            const start = [{ itemKey: 'oran_berry', count: 10, sticky: true }];
            const { stacks, added } = addStacked(start, 'oran_berry', 5, 16);
            expect(added).toBe(5);
            expect(stacks).toEqual([
                { itemKey: 'oran_berry', count: 10, sticky: true },
                { itemKey: 'oran_berry', count: 5 },
            ]);
        });
    });
});

/**
 * Which stack pays (player report 2026-12-17, owner 2026-12-19): with Oran
 * Berries at x99 and x1, eating from the x1 took one off the x99 and left
 * both stacks standing, and a drop did the same.
 */
describe('spendStacks — the picked stack, then the smallest, then a merge', () => {
    const CAP = BALANCE.itemStackCap;
    const oran = (count: number, sticky = false) =>
        sticky ? { itemKey: 'oran_berry', count, sticky } : { itemKey: 'oran_berry', count };

    it('spends the picked x1 of x99 + x1, leaving one full stack', () => {
        const spent = spendStacks([oran(CAP), oran(1)], 'oran_berry', 1, 1);
        expect(spent).toEqual({ stacks: [oran(CAP)], removed: 1 });
    });

    it('takes from the smallest stack when nothing was picked', () => {
        const apple = { itemKey: 'apple', count: 2 };
        expect(spendStacks([oran(CAP), apple, oran(1)], 'oran_berry', 1).stacks).toEqual([
            oran(CAP),
            apple,
        ]);
        // Smallest first, the overflow on a tie, so the earlier stack stays put
        expect(spendStacks([oran(40), oran(30), oran(30)], 'oran_berry', 30).stacks).toEqual([
            oran(70),
        ]);
    });

    it('merges split partials after a spend off the big stack: x99 + x1 picked at the x99 is x99', () => {
        expect(spendStacks([oran(CAP), oran(1)], 'oran_berry', 1, 0).stacks).toEqual([oran(CAP)]);
        // …and one that cannot become one stack fills the first and keeps the rest
        expect(spendStacks([oran(CAP), oran(50)], 'oran_berry', 1, 1).stacks).toEqual([
            oran(CAP),
            oran(49),
        ]);
    });

    it('carries what the picked stack cannot pay to the smallest others', () => {
        const spent = spendStacks([oran(CAP), oran(3), oran(10)], 'oran_berry', 5, 1);
        expect(spent.removed).toBe(5);
        // 3 off the picked x3, 2 off the x10, then poured together
        expect(spent.stacks).toEqual([oran(CAP), oran(8)]);
    });

    it('ignores a stale index: another item, a sticky pile, or past the end', () => {
        const apple = { itemKey: 'apple', count: 2 };
        const bag = [apple, oran(5), oran(2)];
        expect(spendStacks(bag, 'oran_berry', 1, 0).stacks).toEqual([apple, oran(6)]);
        expect(spendStacks(bag, 'oran_berry', 1, 9).stacks).toEqual([apple, oran(6)]);
        expect(spendStacks([oran(4, true), oran(3)], 'oran_berry', 1, 0)).toEqual({
            stacks: [oran(4, true), oran(2)],
            removed: 1,
        });
    });

    it('never spends a sticky pile, and says how many it could take', () => {
        const spent = spendStacks([oran(4, true), oran(1)], 'oran_berry', 3);
        expect(spent).toEqual({ stacks: [oran(4, true)], removed: 1 });
    });

    it('takes the picked copy of an item that does not stack, the others staying in place', () => {
        const band = { itemKey: 'power_band', count: 1 };
        const apple = { itemKey: 'apple', count: 1 };
        expect(spendStacks([band, apple, band], 'power_band', 1, 0).stacks).toEqual([apple, band]);
        expect(spendStacks([band, apple, band], 'power_band', 1, 2).stacks).toEqual([band, apple]);
    });

    it('does not touch the stacks it was handed', () => {
        const bag = [oran(CAP), oran(1)];
        spendStacks(bag, 'oran_berry', 1, 1);
        expect(bag).toEqual([oran(CAP), oran(1)]);
    });
});

describe('mergeLooseStacks', () => {
    const CAP = BALANCE.itemStackCap;

    it('pours clean partials of one item into the earlier stack, freeing a slot', () => {
        const stacks = [
            { itemKey: 'oran_berry', count: 98 },
            { itemKey: 'apple', count: 1 },
            { itemKey: 'oran_berry', count: 1 },
        ];
        const merged = mergeLooseStacks(stacks, 'oran_berry');
        expect(merged).toEqual([
            { itemKey: 'oran_berry', count: CAP },
            { itemKey: 'apple', count: 1 },
        ]);
        expect(slotsUsed(merged)).toBe(slotsUsed(stacks) - 1);
    });

    it('leaves sticky piles and other items alone', () => {
        const stacks = [
            { itemKey: 'oran_berry', count: 3, sticky: true },
            { itemKey: 'oran_berry', count: 2 },
            { itemKey: 'pecha_berry', count: 1 },
            { itemKey: 'oran_berry', count: 2 },
        ];
        expect(mergeLooseStacks(stacks, 'oran_berry')).toEqual([
            { itemKey: 'oran_berry', count: 3, sticky: true },
            { itemKey: 'oran_berry', count: 4 },
            { itemKey: 'pecha_berry', count: 1 },
        ]);
    });
});
