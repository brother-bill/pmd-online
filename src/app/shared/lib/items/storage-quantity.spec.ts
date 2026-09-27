import { bagRoomFor, clampQty, pickerMax, planBagDeposit, stepQty } from './storage-quantity';
import { rowsFit } from './item-stacking';
import { BALANCE } from '../../config/balance.config';

/**
 * Kangaskhan's quantity picker and whole-bag deposit (owner playtest
 * 2026-09-27). The picker's bound has to be the SAME answer the save
 * service gives when the move lands, or the counter offers a number it
 * then refuses — so `bagRoomFor` is held to `rowsFit` at its edge.
 */
describe('storage quantity (picker + whole-bag deposit)', () => {
    const CAP = BALANCE.itemStackCap;

    describe('bagRoomFor', () => {
        it('counts the partial clean stack plus a full stack per free slot', () => {
            // 90 berries = one slot with 9 spare; 3 slots of a 4-slot bag used
            const rows = [
                { itemId: 'oran_berry', qty: 90 },
                { itemId: 'power_band', qty: 2 },
            ];
            expect(bagRoomFor(rows, 'oran_berry', 4)).toBe(9 + CAP);
            // A non-stackable takes one per free slot and nothing more
            expect(bagRoomFor(rows, 'power_band', 4)).toBe(1);
        });

        it('never tops up a stuck pile', () => {
            // 90 berries, all stuck: the spare room in that stack is not room
            const rows = [{ itemId: 'oran_berry', qty: 90, stickyQty: 90 }];
            expect(bagRoomFor(rows, 'oran_berry', 1)).toBe(0);
            expect(bagRoomFor(rows, 'oran_berry', 2)).toBe(CAP);
        });

        it('gives nothing to a bag already over its cap', () => {
            const rows = [
                { itemId: 'power_band', qty: 3 },
                { itemId: 'oran_berry', qty: 5 },
            ];
            expect(bagRoomFor(rows, 'oran_berry', 3)).toBe(0);
        });

        it('agrees with rowsFit at its edge: the room fits, one more does not', () => {
            const bags = [
                [],
                [{ itemId: 'oran_berry', qty: 120 }],
                [{ itemId: 'oran_berry', qty: 99, stickyQty: 4 }, { itemId: 'power_band', qty: 1 }],
                [{ itemId: 'escape_orb', qty: 7 }],
            ];
            for (const rows of bags) {
                for (const itemId of ['oran_berry', 'escape_orb', 'power_band']) {
                    for (const cap of [3, 5, 16]) {
                        const room = bagRoomFor(rows, itemId, cap);
                        if (room > 0) expect(rowsFit(rows, itemId, room, cap)).toBe(true);
                        expect(rowsFit(rows, itemId, room + 1, cap)).toBe(false);
                    }
                }
            }
        });
    });

    describe('pickerMax', () => {
        it('is the movable count clamped to the room', () => {
            expect(pickerMax(12, 200)).toBe(12);
            expect(pickerMax(12, 5)).toBe(5);
        });

        it('reads one when there is no room, so the refusal can say why', () => {
            expect(pickerMax(12, 0)).toBe(1);
            expect(pickerMax(12, -3)).toBe(1);
        });

        it('reads zero when nothing can move at all', () => {
            expect(pickerMax(0, 50)).toBe(0);
        });
    });

    describe('stepQty / clampQty', () => {
        it('steps by one and by the big step, clamped to 1…max', () => {
            expect(stepQty(1, 1, 12)).toBe(2);
            expect(stepQty(1, -1, 12)).toBe(1);
            expect(stepQty(5, BALANCE.storageQtyBigStep, 12)).toBe(12);
            expect(stepQty(5, -BALANCE.storageQtyBigStep, 12)).toBe(1);
            expect(stepQty(3, BALANCE.storageQtyBigStep, 40)).toBe(3 + BALANCE.storageQtyBigStep);
        });

        it('holds a picked amount under a bound that shrank', () => {
            expect(clampQty(9, 4)).toBe(4);
            expect(clampQty(0, 4)).toBe(1);
            expect(clampQty(3, 0)).toBe(0);
        });
    });

    describe('planBagDeposit', () => {
        it('moves every loose copy when it all fits, and leaves stuck copies', () => {
            const plan = planBagDeposit(
                [
                    { itemId: 'oran_berry', qty: 12, stickyQty: 2 },
                    { itemId: 'apple', qty: 3, stickyQty: 3 },
                    { itemId: 'power_band', qty: 1 },
                ],
                100,
            );
            expect(plan.moves).toEqual([
                { itemId: 'oran_berry', qty: 10 },
                { itemId: 'power_band', qty: 1 },
            ]);
            expect(plan.leftover).toBe(0);
            expect(plan.sticky).toBe(5);
        });

        it('stops at the cap, cutting through a pile, and counts what did not fit', () => {
            const plan = planBagDeposit(
                [
                    { itemId: 'oran_berry', qty: 12 },
                    { itemId: 'escape_orb', qty: 5 },
                    { itemId: 'power_band', qty: 1 },
                ],
                15,
            );
            expect(plan.moves).toEqual([
                { itemId: 'oran_berry', qty: 12 },
                { itemId: 'escape_orb', qty: 3 },
            ]);
            expect(plan.leftover).toBe(3);
        });

        it('moves nothing into a full vault', () => {
            const plan = planBagDeposit([{ itemId: 'oran_berry', qty: 12 }], 0);
            expect(plan.moves).toEqual([]);
            expect(plan.leftover).toBe(12);
        });
    });
});
