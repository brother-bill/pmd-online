import { describe, expect, it } from 'vitest';
import { MARKET_ITEMS, isVaultEligibleItem } from '@singularity/pmd-contracts';
import {
    ITEM_REGISTRY,
    POKE_MONEY_ITEM_ID,
    VAULT_KEY_ITEM_IDS,
    vaultEligibleItems,
} from './item-registry';
import { RANK_TIERS } from './rank.config';
import { MARKET } from './balance.config';

/**
 * What the Trade Post is allowed to carry (doc 24 §5). The eligible set is
 * narrow on purpose — mega stones, evolution items and the key/rescue-reward
 * items — so the market trades in things worth couriering rather than in
 * apples, and `poke_money` is never an item on it (Poké moves as its own
 * `poke` Vault good).
 *
 * The generated contracts table is what api-time reads, so the drift check
 * here is the client half of "both sides agree"; the byte-for-byte guard is
 * `pnpm run validate:market-items`.
 */
describe('vault eligibility (doc 24 §5)', () => {
    it('every mega stone is eligible', () => {
        const stones = Object.values(ITEM_REGISTRY).filter(item => item.megaStone);
        expect(stones.length).toBeGreaterThan(40);
        for (const stone of stones) {
            expect(stone.vaultEligible).toBe(true);
        }
    });

    it('every evolution item is eligible', () => {
        const evolutionItems = Object.values(ITEM_REGISTRY).filter(item => item.evolutionItem);
        expect(evolutionItems.length).toBeGreaterThan(20);
        for (const item of evolutionItems) {
            expect(item.vaultEligible).toBe(true);
        }
    });

    it('every named key / rescue-reward item is eligible', () => {
        for (const id of VAULT_KEY_ITEM_IDS) {
            expect(ITEM_REGISTRY[id]).toBeDefined();
            expect(ITEM_REGISTRY[id].vaultEligible).toBe(true);
        }
    });

    it('Poké is never a tradeable item', () => {
        expect(ITEM_REGISTRY[POKE_MONEY_ITEM_ID].vaultEligible).toBe(false);
        expect(isVaultEligibleItem(POKE_MONEY_ITEM_ID)).toBe(false);
    });

    it('everyday consumables stay off the market', () => {
        for (const id of ['apple_red', 'oran_berry', 'gravelerock', 'blast_seed', 'elixir']) {
            expect(ITEM_REGISTRY[id].vaultEligible).toBeUndefined();
            expect(isVaultEligibleItem(id)).toBe(false);
        }
    });

    it('the generated contracts table matches the registry exactly', () => {
        const registry = vaultEligibleItems();
        expect(MARKET_ITEMS.map(row => row.id)).toEqual(registry.map(item => item.id));
        for (const row of MARKET_ITEMS) {
            const item = ITEM_REGISTRY[row.id];
            expect(item).toBeDefined();
            expect(row.name).toBe(item.name);
            expect(row.category).toBe(item.category);
            // Kecleon Imports' reference price IS the registry price — the
            // "Kecleon Imports asks N" line has to mean something.
            expect(row.importPrice).toBe(item.buyPrice);
            expect(row.exportPrice).toBe(item.sellPrice);
        }
    });

    it('every eligible item has a reference price the sensible-ask hint can use', () => {
        for (const row of MARKET_ITEMS) {
            expect(row.importPrice).toBeGreaterThan(0);
            const min = Math.max(
                MARKET.minPrice,
                Math.floor(row.importPrice * MARKET.minPriceMultiplier),
            );
            const max = Math.min(
                MARKET.maxPrice,
                Math.ceil(row.importPrice * MARKET.maxPriceMultiplier),
            );
            expect(min).toBeLessThan(max);
        }
    });
});

describe('stall slots (doc 24 §6)', () => {
    it('every rank tier declares one', () => {
        for (const tier of RANK_TIERS) {
            expect(tier.stallSlots).toBeGreaterThanOrEqual(1);
        }
    });

    it('never shrinks as the team ranks up', () => {
        for (let i = 1; i < RANK_TIERS.length; i++) {
            expect(RANK_TIERS[i].stallSlots).toBeGreaterThanOrEqual(RANK_TIERS[i - 1].stallSlots);
        }
    });
});
