import {
    addStacked,
    collapseStacks,
    isStackable,
    slotsForQty,
    slotsUsed,
    splitIntoStacks,
    stackCapFor,
} from './item-stacking';
import { BALANCE } from '../../config/balance.config';
import { ITEM_REGISTRY } from '../../config/item-registry';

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
