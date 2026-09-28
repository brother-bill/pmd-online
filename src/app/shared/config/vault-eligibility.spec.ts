import { describe, expect, it } from 'vitest';
import { TRADE_RULES, isVaultEligible, priceBoundsFor, stallSlotsForTier } from '@singularity/pmd-contracts';
import { ITEM_REGISTRY, POKE_MONEY_ITEM_ID } from './item-registry';
import { RANK_TIERS } from './rank.config';

/**
 * What the Trade Post is allowed to carry (doc 24 §5).
 *
 * The eligible set is the CONTRACT'S — `TRADE_RULES` in
 * @singularity/pmd-contracts — because api-time reads that table and refuses
 * anything outside it. Its rule (stated in the generated file's own header)
 * is progression-bound items OUT: no mega stones, no evolution items, and
 * never `poke_money`, which moves as the vault wallet rather than as a stack.
 *
 * What this spec guards is the seam: the server decides what may be traded,
 * the client has to be able to NAME and PRICE every one of those ids. An id
 * in the table that this registry has never heard of renders as a raw
 * `reviver_seed` in Pelipper's mouth, and a reference price that disagrees
 * with the registry makes "Kecleon Imports asks N" a lie.
 */
describe('vault eligibility (doc 24 §5)', () => {
    const eligible = Object.values(TRADE_RULES).filter(rule => rule.vaultEligible);

    it('the contract table is populated (the reader is not looking at an empty object)', () => {
        expect(Object.keys(TRADE_RULES).length).toBeGreaterThan(100);
        expect(eligible.length).toBeGreaterThan(50);
    });

    it('progression-bound items are never tradeable', () => {
        const stones = Object.values(ITEM_REGISTRY).filter(item => item.megaStone);
        const evolutionItems = Object.values(ITEM_REGISTRY).filter(item => item.evolutionItem);
        expect(stones.length).toBeGreaterThan(40);
        expect(evolutionItems.length).toBeGreaterThan(20);
        for (const item of [...stones, ...evolutionItems]) {
            expect(isVaultEligible(item.id)).toBe(false);
        }
    });

    it('Poké is never a tradeable item', () => {
        expect(isVaultEligible(POKE_MONEY_ITEM_ID)).toBe(false);
    });

    it('every id the Post may trade is one this client can name', () => {
        for (const rule of eligible) {
            const item = ITEM_REGISTRY[rule.id];
            expect(item, `${rule.id} is tradeable but absent from ITEM_REGISTRY`).toBeDefined();
            expect(item.category).toBe(rule.category);
        }
    });

    it('the reference prices are the registry prices — "Kecleon Imports asks N" has to mean something', () => {
        for (const rule of Object.values(TRADE_RULES)) {
            const item = ITEM_REGISTRY[rule.id];
            if (!item) continue;
            expect(rule.refBuy).toBe(item.buyPrice);
            expect(rule.refSell).toBe(item.sellPrice);
        }
    });

    it('every tradeable item has a price band the sensible-ask hint can quote', () => {
        for (const rule of eligible) {
            const bounds = priceBoundsFor(rule.id);
            expect(bounds, `${rule.id} is tradeable but has no price band`).not.toBeNull();
            expect(bounds!.min).toBeGreaterThanOrEqual(1);
            expect(bounds!.min).toBeLessThanOrEqual(bounds!.max);
        }
    });
});

describe('stall slots (doc 24 §6) — the Post\'s own rule, stallSlotsForTier', () => {
    it('every rank tier gets at least one', () => {
        for (const tier of RANK_TIERS) {
            expect(stallSlotsForTier(tier.tier)).toBeGreaterThanOrEqual(1);
        }
    });

    it('never shrinks as the team ranks up', () => {
        for (let i = 1; i < RANK_TIERS.length; i++) {
            expect(stallSlotsForTier(RANK_TIERS[i].tier))
                .toBeGreaterThanOrEqual(stallSlotsForTier(RANK_TIERS[i - 1].tier));
        }
    });
});
