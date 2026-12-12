import { describe, expect, it } from 'vitest';
import { BOARD_REWARD_POOLS, tradeRuleFor } from '@singularity/pmd-contracts';
import { ITEM_REGISTRY, getItemDef } from './item-registry';
import { SHOP_PRICING, dailyShopCandidates } from './shops/shop.config';
import { allTms, tmStallPool } from './shops/tm-stall.config';

/**
 * A retired item (`ItemDef.retired`, owner 2026-12-12) is sold and found
 * nowhere, but its definition stays: a saved bag that holds one still loads,
 * the player can still use it, and a counter still buys it back. Heat Wave's
 * TM is the first (doc 06 section 3.10). Electivire's list is held in
 * `tm-tutor.spec.ts` and the wiki's tables in `wiki.content.spec.ts`.
 */
describe('retired items', () => {
    const retired = Object.values(ITEM_REGISTRY).filter(item => item.retired);

    it('keeps Heat Wave\'s TM defined, usable and worth something to sell back', () => {
        const disc = getItemDef('tm_heat_wave');
        expect(disc?.retired).toBe(true);
        expect(disc?.category).toBe('tm');
        expect(disc?.effect).toEqual({ kind: 'teach-move', move: 'Heat Wave' });
        expect(SHOP_PRICING['tm_heat_wave']?.sellPrice).toBe(650);
        expect(retired.map(item => item.id)).toEqual(['tm_heat_wave']);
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
