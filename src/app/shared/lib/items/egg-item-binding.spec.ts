import { describe, expect, it } from 'vitest';
import { EOS_EXCLUSIVE_ITEMS } from '../../config/exclusive-items/eos-exclusive-items.generated';
import { EXCLUSIVE_ITEMS_TABLE } from '../../config/exclusive-items/exclusive-item-additions';
import {
    EXCLUSIVE_ITEMS_BY_ID,
    eggItemSourceRow,
    exclusiveItemId,
} from '../../config/exclusive-items/exclusive-item-id';
import { EGG_ITEM_ID } from '../../config/item-registry';
import { eggItemHelps, exclusiveBagEntries, type EggItemBinding } from './egg-item-binding';
import { MAX_EXCLUSIVE_BAG_ENTRIES } from './exclusive-bag-set';
import { RANK_TIERS } from '../../config/rank.config';

const PICHU = { rosterId: 'pichu-egg-1', species: 'Pichu' };
const BINDING: EggItemBinding = { itemId: 'thundershard', rosterId: PICHU.rosterId };

describe('exclusive item ids', () => {
    it('gives every source item its own bag id, none of them the Egg', () => {
        expect(EXCLUSIVE_ITEMS_BY_ID.size).toBe(EXCLUSIVE_ITEMS_TABLE.length);
        expect(EXCLUSIVE_ITEMS_BY_ID.has(EGG_ITEM_ID)).toBe(false);
        expect(exclusiveItemId('Fallen Star')).toBe('fallen_star');
        expect(exclusiveItemId('Mime Jr. Item')).toBe('mime_jr_item');
    });

    it('knows the fifteen egg items, each helping its one baby', () => {
        const eggRows = EOS_EXCLUSIVE_ITEMS.filter(row => row.group === 'egg');
        expect(eggRows).toHaveLength(15);
        for (const row of eggRows) {
            expect(eggItemSourceRow(exclusiveItemId(row.name))).toBe(row);
            expect(row.appliesTo).toEqual({ species: [row.family] });
        }
        expect(eggItemSourceRow('white_silk')).toBeNull();
        expect(eggItemSourceRow('oran_berry')).toBeNull();
    });
});

describe('exclusiveBagEntries (doc 88 §3, doc 91 §6)', () => {
    it('names a non-egg exclusive item once, however many copies', () => {
        expect(exclusiveBagEntries(['white_silk', 'white_silk'], [], [])).toEqual([{ item: 'white_silk' }]);
    });

    it('names an egg item with each team member it is bound to', () => {
        const second: EggItemBinding = { itemId: 'thundershard', rosterId: 'pichu-egg-2' };
        expect(exclusiveBagEntries(['thundershard'], [second, BINDING], ['pichu-egg-2', PICHU.rosterId])).toEqual([
            { item: 'thundershard', rosterId: 'pichu-egg-1' },
            { item: 'thundershard', rosterId: 'pichu-egg-2' },
        ]);
    });

    it('leaves out an egg item with no binding to a member on the team', () => {
        expect(exclusiveBagEntries(['thundershard'], [], [PICHU.rosterId])).toEqual([]);
        expect(exclusiveBagEntries(['thundershard'], [BINDING], ['someone-else'])).toEqual([]);
        expect(exclusiveBagEntries(['thundershard'], [{ itemId: 'fallen_star', rosterId: PICHU.rosterId }], [PICHU.rosterId])).toEqual([]);
    });

    it('leaves out a binding whose item is not in the bag, and every ordinary item', () => {
        expect(exclusiveBagEntries(['oran_berry', EGG_ITEM_ID], [BINDING], [PICHU.rosterId])).toEqual([]);
    });

    it('sends the same set for the same bag, in any order', () => {
        const team = [PICHU.rosterId];
        const a = exclusiveBagEntries(['thundershard', 'white_silk', 'red_silk'], [BINDING, BINDING], team);
        const b = exclusiveBagEntries(['red_silk', 'thundershard', 'white_silk'], [BINDING], team);
        expect(a).toEqual(b);
        expect(a.map(entry => entry.item)).toEqual(['red_silk', 'thundershard', 'white_silk']);
    });

    it('stays under the wire bound for the largest bag and a full team of bound babies', () => {
        const slots = Math.max(...RANK_TIERS.map(tier => tier.bagSlots));
        expect(slots + 8).toBeLessThanOrEqual(MAX_EXCLUSIVE_BAG_ENTRIES);
    });
});

describe('eggItemHelps (doc 91 §6)', () => {
    const owner = exclusiveBagEntries(['thundershard'], [BINDING], [PICHU.rosterId]);

    it('helps the Pokémon the item is bound to', () => {
        expect(eggItemHelps('thundershard', PICHU, owner)).toBe(true);
    });

    it('does not help another Pichu, one with no roster id, or one in another player\'s set', () => {
        expect(eggItemHelps('thundershard', { rosterId: 'wild-pichu', species: 'Pichu' }, owner)).toBe(false);
        expect(eggItemHelps('thundershard', { rosterId: null, species: 'Pichu' }, owner)).toBe(false);
        expect(eggItemHelps('thundershard', PICHU, [])).toBe(false);
    });

    it('stops helping once its Pokémon evolves', () => {
        expect(eggItemHelps('thundershard', { ...PICHU, species: 'Pikachu' }, owner)).toBe(false);
    });

    it('answers false for an item that is not an egg item, or not bound to it', () => {
        expect(eggItemHelps('white_silk', PICHU, [{ item: 'white_silk' }])).toBe(false);
        expect(eggItemHelps('fallen_star', { ...PICHU, species: 'Cleffa' }, owner)).toBe(false);
    });
});
