import {
    bossDropItem,
    firstClearItem,
    firstClearRp,
    rankForRp,
    rankProgress,
    tiersCrossed,
} from './rank-engine';
import { RANK_TIER_RP, rankTierForRp } from '@singularity/pmd-contracts';
import { RANK_TIERS } from '../../../config/rank.config';
import { getItemDef } from '../../../config/item-registry';

describe('rank engine (doc 04)', () => {
    it('maps RP to the canon tier thresholds', () => {
        expect(rankForRp(0).name).toBe('Normal');
        expect(rankForRp(99).name).toBe('Normal');
        expect(rankForRp(100).name).toBe('Bronze');
        expect(rankForRp(300).name).toBe('Silver');
        expect(rankForRp(800).name).toBe('Gold');
        expect(rankForRp(2000).name).toBe('Diamond');
        expect(rankForRp(35000).name).toBe('Guildmaster');
        expect(rankForRp(999999).name).toBe('Guildmaster');
    });

    it('has one tier per contracts threshold, each reached at exactly that RP', () => {
        expect(RANK_TIERS.length).toBe(RANK_TIER_RP.length);
        expect(RANK_TIERS.map(tier => tier.rpNeeded)).toEqual(RANK_TIER_RP);
    });

    it('names the same tier as the server rankTierForRp does on both sides of every boundary', () => {
        for (const threshold of RANK_TIER_RP) {
            for (const rp of [threshold - 1, threshold, threshold + 1]) {
                expect(rankForRp(rp).tier, `rp ${rp}`).toBe(rankTierForRp(rp));
            }
        }
        expect(rankForRp(-5).tier).toBe(rankTierForRp(-5));
        expect(rankForRp(Number.MAX_SAFE_INTEGER).tier).toBe(RANK_TIERS.length);
    });

    it('tracks progress toward the next tier', () => {
        const p = rankProgress(200); // Bronze (100) → Silver (300)
        expect(p.tier.name).toBe('Bronze');
        expect(p.nextTier?.name).toBe('Silver');
        expect(p.progress).toBeCloseTo(0.5, 10);

        const max = rankProgress(50000);
        expect(max.nextTier).toBeNull();
        expect(max.progress).toBe(1);
    });

    it('bag/storage caps grow with tier', () => {
        expect(rankForRp(0).bagSlots).toBe(16);
        expect(rankForRp(35000).bagSlots).toBe(56);
        expect(rankForRp(35000).storageCap).toBe(999);
        for (let i = 1; i < RANK_TIERS.length; i++) {
            expect(RANK_TIERS[i].bagSlots).toBeGreaterThan(RANK_TIERS[i - 1].bagSlots);
            expect(RANK_TIERS[i].rpNeeded).toBeGreaterThan(RANK_TIERS[i - 1].rpNeeded);
        }
    });

    it('awards first-clear RP and a DL-scaled reward item (doc 03 §1)', () => {
        expect(firstClearRp(3)).toBe(5);
        expect(firstClearRp(100)).toBe(15);
        expect(firstClearItem(3)).toEqual({ itemId: 'reviver_seed', qty: 1 });
        expect(firstClearItem(40)).toEqual({ itemId: 'protein', qty: 1 });
        expect(firstClearItem(90)).toEqual({ itemId: 'joy_seed', qty: 2 });
    });

    it('reports every tier crossed by one award', () => {
        const crossed = tiersCrossed(90, 350);
        expect(crossed.map(t => t.name)).toEqual(['Bronze', 'Silver']);
        expect(tiersCrossed(100, 100)).toEqual([]);
    });

    it('boss drops pay a valid registry consumable at every DL and roll (doc 03 §1)', () => {
        for (const dl of [1, 24, 25, 54, 55, 80, 120]) {
            for (const roll of [0, 0.25, 0.5, 0.75, 0.999]) {
                const drop = bossDropItem(dl, roll);
                expect(drop.qty).toBeGreaterThan(0);
                const def = getItemDef(drop.itemId);
                expect(def, `${drop.itemId} (dl ${dl}, roll ${roll}) must exist`).toBeTruthy();
                // Consumables only — a repeatable drop must never hand out
                // held items, TMs, or evolution gear
                expect(['held', 'tm']).not.toContain(def!.category);
            }
        }
    });

    it('boss drop tiers scale with dungeon level', () => {
        // roll 0 picks the first pool entry of each tier deterministically
        expect(bossDropItem(5, 0).itemId).toBe('oran_berry');
        expect(bossDropItem(40, 0).itemId).toBe('sitrus_berry');
        expect(bossDropItem(90, 0).itemId).toBe('reviver_seed');
        // out-of-range rolls clamp instead of exploding
        expect(bossDropItem(5, 1.5).itemId).toBe('escape_orb');
        expect(bossDropItem(5, -1).itemId).toBe('oran_berry');
    });
});
