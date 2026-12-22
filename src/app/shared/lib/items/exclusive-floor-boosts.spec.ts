import { BALANCE } from '../../config/balance.config';
import { EXCLUSIVE_ITEMS_BY_ID } from '../../config/exclusive-items/exclusive-item-id';
import {
    floorBoostItems,
    floorBoostsOf,
    hasFloorBoosts,
    hiddenStairsChanceFor,
    kecleonShopPercentFor,
} from './exclusive-floor-boosts';

/** What the bags raise on a run's floors (doc 88 §8, EX-6d), pure. */
describe('floor boosts', () => {
    it('names the nine floor items among a bag, once each, sorted', () => {
        expect(floorBoostItems(['value_ruff', 'oran_berry', 'ditto_torc', 'value_ruff', 'heal_pendant'])).toEqual(['ditto_torc', 'value_ruff']);
        expect(floorBoostItems(EXCLUSIVE_ITEMS_BY_ID.keys())).toHaveLength(9);
    });

    it('counts an item only when it helps somebody on the team, and two of a kind once', () => {
        expect(floorBoostsOf(['ditto_torc'], ['Ditto'])).toEqual({ kecleonShop: true });
        expect(floorBoostsOf(['ditto_torc'], ['Pikachu', 'Eevee'])).toEqual({});
        expect(floorBoostsOf(['ditto_torc', 'licky_scarf', 'value_ruff'], ['Ditto', 'Lickitung', 'Donphan'])).toEqual({
            kecleonShop: true,
            hiddenStairs: true,
        });
        expect(floorBoostsOf(['no_such_item', 'oran_berry'], ['Ditto'])).toEqual({});
        expect(hasFloorBoosts({})).toBe(false);
        expect(hasFloorBoosts({ hiddenStairs: true })).toBe(true);
    });

    it('raises each chance by EoS\'s 0x133, a shop\'s percent rounded down, and leaves the rest alone', () => {
        expect(hiddenStairsChanceFor(false)).toBe(BALANCE.hiddenStairsChance);
        expect(hiddenStairsChanceFor(true)).toBeCloseTo(BALANCE.hiddenStairsChance * 1.199, 4);
        expect(kecleonShopPercentFor(20, false)).toBe(20);
        expect(kecleonShopPercentFor(20, true)).toBe(23);
        // A floor that never has a shop still never has one.
        expect(kecleonShopPercentFor(0, true)).toBe(0);
    });
});
