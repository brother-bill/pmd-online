import { describe, expect, it } from 'vitest';
import { SAVE_LIMITS } from '@singularity/pmd-contracts';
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
} from './quick-slots';

/** Eight slots from a partial list, the rest empty. */
function slotsOf(...ids: (string | null)[]): (string | null)[] {
    return Array.from({ length: QUICK_SLOT_COUNT }, (_, i) => ids[i] ?? null);
}

describe('QUICK_SLOT_COUNT', () => {
    it('is one slot per quick-item key', () => {
        expect(QUICK_SLOT_COUNT).toBe(DUNGEON_ITEM_ACTIONS.length);
        expect(QUICK_SLOT_COUNT).toBe(8);
    });
});

describe('parseQuickSlots / serializeQuickSlots', () => {
    it('round-trips an assignment, empty slots included', () => {
        const slots = slotsOf('oran_berry', null, 'reviver_seed', null, null, null, null, 'gravelerock');
        const stored = serializeQuickSlots(slots);
        expect(stored).toBe('oran_berry,,reviver_seed,,,,,gravelerock');
        expect(parseQuickSlots(stored)).toEqual(slots);
    });

    it('round-trips every slot empty and every slot full', () => {
        expect(parseQuickSlots(serializeQuickSlots(emptyQuickSlots()))).toEqual(emptyQuickSlots());
        const full = Object.keys(ITEM_REGISTRY).slice(0, QUICK_SLOT_COUNT);
        expect(parseQuickSlots(serializeQuickSlots(full))).toEqual(full);
    });

    it('reads anything but a string of eight slots as every slot empty, without throwing', () => {
        for (const garbage of [undefined, null, 7, true, {}, ['oran_berry'], '', 'oran_berry', ',,,', 'a,b,c,d,e,f,g,h,i']) {
            const slots = parseQuickSlots(garbage);
            expect(slots).toHaveLength(QUICK_SLOT_COUNT);
            expect(slots.every(s => s === null)).toBe(true);
        }
    });

    it('empties a slot naming an id the registry does not know', () => {
        expect(parseQuickSlots('oran_berry,not_an_item,,,,,,reviver_seed')).toEqual(
            slotsOf('oran_berry', null, null, null, null, null, null, 'reviver_seed'),
        );
    });

    it('keeps the first slot of a duplicate and empties the later one', () => {
        expect(parseQuickSlots('oran_berry,reviver_seed,oran_berry,,,,,')).toEqual(slotsOf('oran_berry', 'reviver_seed'));
    });

    it('never meets the separator inside an item id', () => {
        for (const id of Object.keys(ITEM_REGISTRY)) expect(id).toMatch(/^[a-z0-9_]+$/);
    });

    it('fits the longest eight ids into one synced setting', () => {
        const longest = Object.keys(ITEM_REGISTRY)
            .sort((a, b) => b.length - a.length)
            .slice(0, QUICK_SLOT_COUNT);
        expect(serializeQuickSlots(longest).length).toBeLessThanOrEqual(SAVE_LIMITS.settingValueMax);
    });
});

describe('assignQuickSlot / clearQuickSlot', () => {
    it('fills a slot without touching the array it was given', () => {
        const before = emptyQuickSlots();
        const after = assignQuickSlot(before, 3, 'oran_berry');
        expect(after).toEqual(slotsOf(null, null, null, 'oran_berry'));
        expect(before).toEqual(emptyQuickSlots());
    });

    it('moves an item already in another slot, so it holds one slot at most', () => {
        const slots = slotsOf('oran_berry', 'reviver_seed');
        expect(assignQuickSlot(slots, 5, 'oran_berry')).toEqual(slotsOf(null, 'reviver_seed', null, null, null, 'oran_berry'));
    });

    it('replaces what the slot held', () => {
        expect(assignQuickSlot(slotsOf('oran_berry'), 0, 'reviver_seed')).toEqual(slotsOf('reviver_seed'));
    });

    it('assigning an item to the slot it already holds changes nothing', () => {
        const slots = slotsOf('oran_berry');
        const after = assignQuickSlot(slots, 0, 'oran_berry');
        expect(after).toEqual(slots);
        expect(after).not.toBe(slots);
    });

    it('ignores a slot out of range and an unknown id', () => {
        const slots = slotsOf('oran_berry');
        for (const slot of [-1, QUICK_SLOT_COUNT, 1.5, Number.NaN]) {
            expect(assignQuickSlot(slots, slot, 'reviver_seed')).toEqual(slots);
            expect(clearQuickSlot(slots, slot)).toEqual(slots);
        }
        expect(assignQuickSlot(slots, 2, 'not_an_item')).toEqual(slots);
    });

    it('clears one slot into a new array', () => {
        const slots = slotsOf('oran_berry', 'reviver_seed');
        const after = clearQuickSlot(slots, 0);
        expect(after).toEqual(slotsOf(null, 'reviver_seed'));
        expect(slots).toEqual(slotsOf('oran_berry', 'reviver_seed'));
    });
});

describe('resolveQuickSlots', () => {
    it('is null for an empty slot, always one cell per slot', () => {
        const cells = resolveQuickSlots(emptyQuickSlots(), [{ itemKey: 'oran_berry', count: 3 }]);
        expect(cells).toHaveLength(QUICK_SLOT_COUNT);
        expect(cells.every(c => c === null)).toBe(true);
    });

    it('counts every clean stack of a split item and points at the first', () => {
        const bag: InventoryItem[] = [
            { itemKey: 'apple_red', count: 1 },
            { itemKey: 'gravelerock', count: 99 },
            { itemKey: 'gravelerock', count: 0 },
            { itemKey: 'gravelerock', count: 5, sticky: true },
            { itemKey: 'gravelerock', count: 12 },
        ];
        expect(resolveQuickSlots(slotsOf(null, 'gravelerock'), bag)[1]).toEqual({
            slot: 1,
            itemKey: 'gravelerock',
            bagIndex: 1,
            count: 111,
            throwOnly: true,
            sticky: false,
        });
    });

    it('skips an emptied first stack for the next one with any left', () => {
        const bag: InventoryItem[] = [
            { itemKey: 'oran_berry', count: 0 },
            { itemKey: 'oran_berry', count: 2 },
        ];
        expect(resolveQuickSlots(slotsOf('oran_berry'), bag)[0]).toMatchObject({ bagIndex: 1, count: 2, throwOnly: false });
    });

    it('points at the first sticky stack when only sticky ones are left, with nothing usable', () => {
        const bag: InventoryItem[] = [
            { itemKey: 'apple_red', count: 1 },
            { itemKey: 'oran_berry', count: 2, sticky: true },
            { itemKey: 'oran_berry', count: 4, sticky: true },
        ];
        expect(resolveQuickSlots(slotsOf('oran_berry'), bag)[0]).toEqual({
            slot: 0,
            itemKey: 'oran_berry',
            bagIndex: 1,
            count: 0,
            throwOnly: false,
            sticky: true,
        });
    });

    it('keeps the slot of an item with none left, with no bag index', () => {
        const bag: InventoryItem[] = [{ itemKey: 'apple_red', count: 1 }];
        expect(resolveQuickSlots(slotsOf(null, null, 'reviver_seed'), bag)[2]).toEqual({
            slot: 2,
            itemKey: 'reviver_seed',
            bagIndex: null,
            count: 0,
            throwOnly: false,
            sticky: false,
        });
    });
});
