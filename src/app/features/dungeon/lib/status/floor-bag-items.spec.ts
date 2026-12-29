import { describe, expect, it } from 'vitest';
import { ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import { NO_FLOOR_BOOSTS } from '../../../../shared/lib/items/exclusive-floor-boosts';
import { exclusiveItemHelps } from '../../../../shared/lib/items/exclusive-item-helps';
import { NO_EXCLUSIVE_TEAM } from '../turn-system/dungeon-turn.store';
import { floorBagItems } from './floor-bag-items';

/** What a body's Status panel lists on a floor: only what is doing something to it now. */
describe('floorBagItems', () => {
    const members = [
        { id: 'player', species: 'Charmander', rosterId: 'mon-1' },
        { id: 'ally', species: 'Bulbasaur', rosterId: 'mon-2' },
    ];

    it("lists each body's own items, and says which are in another player's bag", () => {
        const view = { set: [{ item: 'fiery_heart' }, { item: 'grass_silk' }], members, lent: ['grass_silk'] };
        expect(floorBagItems(view, NO_FLOOR_BOOSTS, 'player')).toEqual([{ itemId: 'fiery_heart' }]);
        expect(floorBagItems(view, NO_FLOOR_BOOSTS, 'ally')).toEqual([{ itemId: 'grass_silk', lent: true }]);
    });

    it('lists nothing where the hook is off (a dojo bout), or for a body it does not reach', () => {
        expect(floorBagItems(NO_EXCLUSIVE_TEAM, NO_FLOOR_BOOSTS, 'player')).toEqual([]);
        expect(floorBagItems({ set: [{ item: 'fiery_heart' }], members }, NO_FLOOR_BOOSTS, 'escort-1')).toEqual([]);
    });

    it('lists an item that makes Hidden Stairs likelier only when the run started with it', () => {
        const stairs = Object.values(ITEM_REGISTRY).find(def => def.exclusive?.effect.kind === 'hiddenStairsUp')!;
        const applies = stairs.exclusive!.appliesTo;
        const species = 'species' in applies ? applies.species[0] : '';
        expect(exclusiveItemHelps(stairs.exclusive!, species)).toBe(true);
        const view = { set: [{ item: stairs.id }], members: [{ id: 'player', species, rosterId: null }] };
        expect(floorBagItems(view, NO_FLOOR_BOOSTS, 'player')).toEqual([]);
        expect(floorBagItems(view, { hiddenStairs: true }, 'player')).toEqual([{ itemId: stairs.id }]);
    });
});
