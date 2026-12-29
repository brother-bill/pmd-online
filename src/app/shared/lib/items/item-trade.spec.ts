import { FURNITURE_REFUNDS, FURNITURE_SWAPS } from '../../config/furniture-swaps.config';
import { EGG_ITEM_ID, ITEM_REGISTRY, LINK_BOX_ITEM_ID, POKE_MONEY_ITEM_ID, SEALED_KEY_ITEM_ID, WATERING_CAN_ID } from '../../config/item-registry';
import type { ItemCategoryId } from '../../config/item-registry';
import { isTradeable, TRADE_CATEGORY_RULES, type TradeRule } from './item-trade';

/**
 * Doc 54 §2, with the owner's §10 answers of 2026-10-04 (held and furniture
 * yes, tools no). Changing a row here is changing what players can hand each
 * other, so this table is pinned whole rather than spot-checked.
 */
const EXPECTED: Record<ItemCategoryId, TradeRule> = {
    material: 'yes',
    food: 'yes',
    berry: 'yes',
    seed: 'yes',
    drink: 'yes',
    orb: 'yes',
    tm: 'yes',
    throwable: 'yes',
    held: 'yes',
    furniture: 'yes',
    tool: 'never',
    key: 'never',
    box: 'never',
    egg: 'never',
    exclusive: 'never',
};

describe('TRADE_CATEGORY_RULES', () => {
    it('is the doc 54 §2 table, every category decided', () => {
        expect(TRADE_CATEGORY_RULES).toEqual(EXPECTED);
    });

    it('covers every category an item actually uses', () => {
        for (const def of Object.values(ITEM_REGISTRY)) {
            expect(TRADE_CATEGORY_RULES[def.category], def.id).toBeDefined();
        }
    });
});

describe('isTradeable', () => {
    it('follows the category table for every registered item, Poké, the old furniture and the forme items aside', () => {
        for (const def of Object.values(ITEM_REGISTRY)) {
            const expected = def.id !== POKE_MONEY_ITEM_ID && !def.replaced && !def.formeFor && EXPECTED[def.category] === 'yes';
            expect(isTradeable(def.id), def.id).toBe(expected);
        }
    });

    it('never trades Poké, even though its category is tradeable', () => {
        expect(ITEM_REGISTRY[POKE_MONEY_ITEM_ID].category).toBe('throwable');
        expect(isTradeable(POKE_MONEY_ITEM_ID)).toBe(false);
    });

    it('refuses key items, the deposit box, tools, the Egg and exclusive items', () => {
        expect(isTradeable(SEALED_KEY_ITEM_ID)).toBe(false);
        expect(isTradeable(EGG_ITEM_ID)).toBe(false);
        // Doc 88 §9 Q5: off the market, as Explorers of Sky has none for them.
        expect(isTradeable('grass_silk')).toBe(false);
        expect(isTradeable(LINK_BOX_ITEM_ID)).toBe(false);
        expect(isTradeable(WATERING_CAN_ID)).toBe(false);
        const box = Object.values(ITEM_REGISTRY).find(def => def.category === 'box');
        expect(box).toBeDefined();
        expect(isTradeable(box?.id ?? '')).toBe(false);
    });

    it('trades materials, held items and furniture', () => {
        expect(isTradeable('wood')).toBe(true);
        expect(isTradeable('power_band')).toBe(true);
        const furniture = Object.values(ITEM_REGISTRY).find(def => def.category === 'furniture' && !def.replaced);
        expect(isTradeable(furniture?.id ?? '')).toBe(true);
    });

    it('trades no old piece of furniture the art packs\' replaced: each is converted once, in the save it is in', () => {
        const replaced = Object.values(ITEM_REGISTRY).filter(def => def.replaced).map(({ id }) => id);
        expect(replaced.sort()).toEqual([...FURNITURE_SWAPS, ...FURNITURE_REFUNDS].map(([id]) => id).sort());
        expect(replaced.filter(isTradeable)).toEqual([]);
        expect(isTradeable('crafting_table')).toBe(true);
    });

    it('refuses unknown ids, including prototype keys', () => {
        for (const id of ['', 'not_an_item', 'constructor', '__proto__', 'toString', 'hasOwnProperty']) {
            expect(isTradeable(id), id).toBe(false);
        }
    });
});
