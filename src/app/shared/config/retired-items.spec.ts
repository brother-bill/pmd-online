import { describe, expect, it } from 'vitest';
import { BOARD_REWARD_POOLS, isGiftPlainItem, isRescueGiftItemId, tradeRuleFor } from '@singularity/pmd-contracts';
import { ITEM_REGISTRY, getItemDef } from './item-registry';
import { SHOP_PRICING, dailyShopCandidates } from './shops/shop.config';
import { allTms, tmStallPool } from './shops/tm-stall.config';

/**
 * A retired item (`ItemDef.retired`, owner 2026-12-12) is sold and found
 * nowhere, but its definition stays: a saved bag that holds one still loads,
 * the player can still use it, and a counter still buys it back. Heat Wave's
 * TM was the first (doc 06 section 3.10), and came back the same day as a
 * Scarlet and Violet TM (section 3.11). The Gracidea's three beds are the
 * ones retired today (owner 2026-12-22). Electivire's list is held in
 * `tm-tutor.spec.ts` and the wiki's tables in `wiki.content.spec.ts`.
 */
describe('retired items', () => {
    const retired = Object.values(ITEM_REGISTRY).filter(item => item.retired);

    it('retires the Gracidea alone: Heat Wave\'s TM is back on sale under the id a saved bag holds', () => {
        expect(retired.map(item => item.id)).toEqual(['flowers_gracidea_1', 'flowers_gracidea_2', 'flowers_gracidea_wild']);
        const disc = getItemDef('tm_heat_wave');
        expect(disc?.retired).toBeUndefined();
        expect(disc?.category).toBe('tm');
        expect(disc?.effect).toEqual({ kind: 'teach-move', move: 'Heat Wave' });
        expect(disc?.shopWeight).toBe(1);
        expect(SHOP_PRICING['tm_heat_wave']?.sellPrice).toBe(650);
        expect(dailyShopCandidates('tms').map(([id]) => id)).toContain('tm_heat_wave');
        expect(allTms().map(item => item.id)).toContain('tm_heat_wave');
        expect(tradeRuleFor('tm_heat_wave')?.vaultEligible).toBe(true);
    });

    it('rolls a retired item at no counter, stocks it on no stall and drops it on no floor', () => {
        const rolled = new Set([...dailyShopCandidates('items'), ...dailyShopCandidates('tms')].map(([id]) => id));
        const stalls = new Set([...tmStallPool(100), ...allTms().map(item => item.id)]);
        for (const item of retired) {
            expect(item.shopWeight, item.id).toBe(0);
            expect(item.stallWeight, item.id).toBe(0);
            expect(item.floorLoot, item.id).toBeFalsy();
            expect(rolled.has(item.id), item.id).toBe(false);
            expect(stalls.has(item.id), item.id).toBe(false);
        }
    });

    it('never mints a retired item into a Vault or a board reward, but keeps its market prices', () => {
        const pooled = new Set(Object.values(BOARD_REWARD_POOLS).flat());
        for (const item of retired) {
            const rule = tradeRuleFor(item.id);
            expect(rule?.vaultEligible, item.id).toBe(false);
            expect(rule?.refSell, item.id).toBe(item.sellPrice);
            expect(pooled.has(item.id), item.id).toBe(false);
        }
    });
});

/** pmd-contracts' generated lists: red means they are older than this registry, and are generated again with the release. */
describe('the old furniture the art packs\' replaced, on the server\'s lists', () => {
    /** Joined them on 2026-12-29, and the lists are not made anew yet (`LISTED_UNTIL_NEXT_TABLE`, generate-market-items.ts): one the server hands out is converted on arrival. */
    const waiting = 'crafting_table';
    const replaced = Object.values(ITEM_REGISTRY).filter(item => item.replaced && item.id !== waiting).map(({ id }) => id);

    it('is neither sold on the market, handed out by the board, given by an admin nor sent as a rescue\'s thanks', () => {
        const pooled = new Set(Object.values(BOARD_REWARD_POOLS).flat());
        expect(replaced.length).toBeGreaterThan(300);
        expect(replaced.filter(id => tradeRuleFor(id)?.vaultEligible)).toEqual([]);
        expect(replaced.filter(id => pooled.has(id))).toEqual([]);
        expect(replaced.filter(isGiftPlainItem)).toEqual([]);
        expect(replaced.filter(isRescueGiftItemId)).toEqual([]);
    });
});
