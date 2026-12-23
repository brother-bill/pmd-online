import { describe, expect, it } from 'vitest';
import { BOARD_REWARD_POOLS, tradeRuleFor } from '@singularity/pmd-contracts';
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
