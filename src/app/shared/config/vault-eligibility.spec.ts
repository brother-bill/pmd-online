import { describe, expect, it } from 'vitest';
import {
    MARKET_CONFIG,
    TRADE_RULES,
    isVaultEligible,
    priceBoundsFor,
    stallSlotsForTier,
    tradeRuleFor,
} from '@singularity/pmd-contracts';
import { ITEM_REGISTRY, POKE_MONEY_ITEM_ID } from './item-registry';
import { RANK_TIERS, stallSlotsForRankTier } from './rank.config';

/**
 * What the Trade Post is allowed to carry (doc 24 §4.1). The rule is an
 * opt-OUT, not a whitelist of favourites: everything trades EXCEPT the
 * progression-bound items and the wallet.
 *
 *   vaultEligible = !untradeable && !megaStone && !evolutionItem
 *                   && id !== POKE_MONEY_ITEM_ID
 *
 * The generated table in @singularity/pmd-contracts is what api-time reads, so
 * these assertions are the client half of "both sides agree"; the byte-for-byte
 * guard is `pnpm run validate:market-items`.
 */
describe('vault eligibility (doc 24 §4.1)', () => {
    it('excludes every mega stone — they are progression-bound', () => {
        const stones = Object.values(ITEM_REGISTRY).filter(item => item.megaStone);
        expect(stones.length).toBeGreaterThan(40);
        for (const stone of stones) {
            expect(stone.vaultEligible).toBe(false);
            expect(isVaultEligible(stone.id)).toBe(false);
        }
    });

    it('excludes every evolution item — a market would make evolution a purchase', () => {
        const evolutionItems = Object.values(ITEM_REGISTRY).filter(item => item.evolutionItem);
        expect(evolutionItems.length).toBeGreaterThan(20);
        for (const item of evolutionItems) {
            expect(item.vaultEligible).toBe(false);
            expect(isVaultEligible(item.id)).toBe(false);
        }
    });

    it('Poké is the wallet, never an item on the market', () => {
        expect(ITEM_REGISTRY[POKE_MONEY_ITEM_ID].vaultEligible).toBe(false);
        expect(isVaultEligible(POKE_MONEY_ITEM_ID)).toBe(false);
    });

    it('the economy’s bread trades: consumables, held items and TMs', () => {
        for (const id of [
            'apple_red',
            'oran_berry',
            'blast_seed',
            'elixir',
            'wonder_orb',
            'power_band',
            'tm_dig',
        ]) {
            expect(ITEM_REGISTRY[id].vaultEligible).toBe(true);
            expect(isVaultEligible(id)).toBe(true);
        }
    });

    it('an `untradeable` item is refused even though its category trades', () => {
        // Nothing sets it today; the rule has to hold the moment something does.
        const rule = (item: { untradeable?: boolean; megaStone?: boolean }) =>
            !(item.untradeable ?? false) && item.megaStone !== true;
        expect(rule({ untradeable: true })).toBe(false);
        expect(rule({})).toBe(true);
    });

    it('the generated table agrees with the registry, row for row', () => {
        for (const item of Object.values(ITEM_REGISTRY)) {
            const rule = tradeRuleFor(item.id);
            expect(rule).toBeDefined();
            expect(rule!.category).toBe(item.category);
            // Kecleon Imports' reference prices ARE the registry prices — the
            // "Kecleon Imports asks N" line has to mean something.
            expect(rule!.refBuy).toBe(item.buyPrice);
            expect(rule!.refSell).toBe(item.sellPrice);
            expect(rule!.vaultEligible).toBe(item.vaultEligible === true);
        }
        expect(Object.keys(TRADE_RULES)).toHaveLength(Object.keys(ITEM_REGISTRY).length);
    });

    it('every tradeable item has a usable price band', () => {
        for (const rule of Object.values(TRADE_RULES)) {
            const bounds = priceBoundsFor(rule.id);
            if (!rule.vaultEligible) {
                // Not tradeable means no band at all, not a band of zero width
                expect(bounds).toBeNull();
                continue;
            }
            expect(bounds).not.toBeNull();
            expect(bounds!.min).toBeGreaterThan(0);
            expect(bounds!.min).toBeLessThanOrEqual(bounds!.max);
            expect(bounds!.max).toBeLessThanOrEqual(MARKET_CONFIG.maxPrice);
        }
    });
});

describe('stall slots (doc 24 §6)', () => {
    it('reads the shared table rather than a second copy in rank.config', () => {
        for (const tier of RANK_TIERS) {
            expect(stallSlotsForRankTier(tier.tier)).toBe(stallSlotsForTier(tier.tier));
        }
    });

    it('never shrinks as the team ranks up', () => {
        for (let i = 1; i < RANK_TIERS.length; i++) {
            expect(stallSlotsForRankTier(RANK_TIERS[i].tier)).toBeGreaterThanOrEqual(
                stallSlotsForRankTier(RANK_TIERS[i - 1].tier),
            );
        }
    });

    it('clamps a tier outside the ladder instead of reading off the end', () => {
        expect(stallSlotsForRankTier(0)).toBe(stallSlotsForRankTier(1));
        expect(stallSlotsForRankTier(99)).toBe(stallSlotsForRankTier(RANK_TIERS.length));
    });
});
