import { DUNGEON_ITEM_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import type { InventoryItem } from '../turn-system';
import {
    QUICK_SLOT_COUNT,
    assignQuickSlot,
    clearQuickSlot,
    emptyQuickSlots,
    parseQuickSlots,
    resolveQuickSlots,
    serializeQuickSlots,
    type QuickSlotAssignment,
} from './quick-slots';

/** Eight slots with `filled` laid over the start of them. */
function slots(...filled: QuickSlotAssignment[]): QuickSlotAssignment[] {
    return Array.from({ length: QUICK_SLOT_COUNT }, (_, i) => filled[i] ?? null);
}

describe('quick slot count', () => {
    it('is one slot per quick-item key', () => {
        expect(QUICK_SLOT_COUNT).toBe(DUNGEON_ITEM_ACTIONS.length);
        expect(QUICK_SLOT_COUNT).toBe(8);
    });

    it('stores ids the separator cannot split: every registry id is letters, digits and underscores', () => {
        const odd = Object.keys(ITEM_REGISTRY).filter(id => !/^[a-z0-9_]+$/.test(id));
        expect(odd).toEqual([]);
    });
});

describe('parseQuickSlots / serializeQuickSlots', () => {
    it('round-trips, empty slots included', () => {
        const value = slots('oran_berry', null, 'blast_seed', null, null, null, null, 'iron_thorn');
        const stored = serializeQuickSlots(value);
        expect(stored).toBe('oran_berry,,blast_seed,,,,,iron_thorn');
        expect(parseQuickSlots(stored)).toEqual(value);
        expect(serializeQuickSlots(parseQuickSlots(stored))).toBe(stored);
    });

    it('round-trips eight empty slots', () => {
        expect(serializeQuickSlots(emptyQuickSlots())).toBe(',,,,,,,');
        expect(parseQuickSlots(',,,,,,,')).toEqual(emptyQuickSlots());
    });

    it.each([
        ['nothing stored', undefined],
        ['null', null],
        ['a number', 42],
        ['a boolean', true],
        ['an array', ['oran_berry']],
        ['an object', { 0: 'oran_berry' }],
        ['an empty string', ''],
        ['too few slots', 'oran_berry,blast_seed'],
        ['too many slots', 'oran_berry,,,,,,,,'],
    ])('reads %s as eight empty slots, without throwing', (_name, value) => {
        const parsed = parseQuickSlots(value);
        expect(parsed).toHaveLength(QUICK_SLOT_COUNT);
        expect(parsed).toEqual(emptyQuickSlots());
    });

    it('empties a slot naming an id the registry does not know', () => {
        expect(parseQuickSlots('oran_berry,not_an_item,,,,,,Oran_Berry')).toEqual(slots('oran_berry'));
    });

    it('keeps the first slot of a duplicated item and empties the later one', () => {
        expect(parseQuickSlots(',oran_berry,blast_seed,oran_berry,,,,blast_seed')).toEqual(
            slots(null, 'oran_berry', 'blast_seed'),
        );
    });

    it('serializes a short or long array as exactly eight slots', () => {
        expect(serializeQuickSlots(['oran_berry'])).toBe('oran_berry,,,,,,,');
        expect(parseQuickSlots(serializeQuickSlots([...slots(), 'blast_seed']))).toEqual(emptyQuickSlots());
    });
});

describe('assignQuickSlot / clearQuickSlot', () => {
    it('fills a slot and returns a new array', () => {
        const before = emptyQuickSlots();
        const after = assignQuickSlot(before, 2, 'oran_berry');
        expect(after).toEqual(slots(null, null, 'oran_berry'));
        expect(before).toEqual(emptyQuickSlots());
        expect(after).not.toBe(before);
    });

    it('moves an item already in another slot, so it holds one slot at most', () => {
        const before = slots('oran_berry', 'blast_seed');
        const after = assignQuickSlot(before, 5, 'oran_berry');
        expect(after).toEqual(slots(null, 'blast_seed', null, null, null, 'oran_berry'));
        expect(before).toEqual(slots('oran_berry', 'blast_seed'));
    });

    it('replaces what the slot held', () => {
        expect(assignQuickSlot(slots('oran_berry'), 0, 'blast_seed')).toEqual(slots('blast_seed'));
    });

    it('assigning an item to the slot it is in changes nothing', () => {
        expect(assignQuickSlot(slots('oran_berry'), 0, 'oran_berry')).toEqual(slots('oran_berry'));
    });

    it('changes nothing for a slot out of range or an unknown id', () => {
        const before = slots('oran_berry');
        for (const slot of [-1, QUICK_SLOT_COUNT, 1.5, Number.NaN]) {
            expect(assignQuickSlot(before, slot, 'blast_seed')).toEqual(before);
            expect(clearQuickSlot(before, slot)).toEqual(before);
        }
        expect(assignQuickSlot(before, 1, 'not_an_item')).toEqual(before);
    });

    it('clears one slot and returns a new array', () => {
        const before = slots('oran_berry', 'blast_seed');
        const after = clearQuickSlot(before, 0);
        expect(after).toEqual(slots(null, 'blast_seed'));
        expect(before).toEqual(slots('oran_berry', 'blast_seed'));
    });
});

describe('resolveQuickSlots', () => {
    it('is one cell per slot, null for an empty one', () => {
        const cells = resolveQuickSlots(emptyQuickSlots(), [{ itemKey: 'oran_berry', count: 3 }]);
        expect(cells).toHaveLength(QUICK_SLOT_COUNT);
        expect(cells.every(cell => cell === null)).toBe(true);
    });

    it('adds up every clean stack and points at the first with any left', () => {
        const bag: InventoryItem[] = [
            { itemKey: 'blast_seed', count: 2 },
            { itemKey: 'oran_berry', count: 0 },
            { itemKey: 'oran_berry', count: 5, sticky: true },
            { itemKey: 'oran_berry', count: 99 },
            { itemKey: 'oran_berry', count: 4 },
        ];
        expect(resolveQuickSlots(slots(null, 'oran_berry'), bag)[1]).toEqual({
            slot: 1,
            itemKey: 'oran_berry',
            bagIndex: 3,
            count: 103,
            throwOnly: false,
            sticky: false,
        });
    });

    it('points at the first sticky stack when only sticky ones are left, so the refusal still fires', () => {
        const bag: InventoryItem[] = [
            { itemKey: 'oran_berry', count: 1 },
            { itemKey: 'blast_seed', count: 2, sticky: true },
            { itemKey: 'blast_seed', count: 1, sticky: true },
        ];
        expect(resolveQuickSlots(slots('blast_seed'), bag)[0]).toEqual({
            slot: 0,
            itemKey: 'blast_seed',
            bagIndex: 1,
            count: 0,
            throwOnly: false,
            sticky: true,
        });
    });

    it('keeps the slot of an item the bag no longer holds, pointing nowhere', () => {
        expect(resolveQuickSlots(slots(null, null, 'oran_berry'), [{ itemKey: 'blast_seed', count: 1 }])[2]).toEqual({
            slot: 2,
            itemKey: 'oran_berry',
            bagIndex: null,
            count: 0,
            throwOnly: false,
            sticky: false,
        });
    });

    it('marks throw-only ammunition', () => {
        const cell = resolveQuickSlots(slots('iron_thorn'), [{ itemKey: 'iron_thorn', count: 7 }])[0];
        expect(cell).toEqual(expect.objectContaining({ bagIndex: 0, count: 7, throwOnly: true, sticky: false }));
    });
});
