import {
    bossDropItem,
    firstClearItem,
    firstClearRp,
    rankForRp,
    rankProgress,
    tiersCrossed,
} from './rank-engine';
import { RANK_TIER_RP, rankTierForRp } from '@singularity/pmd-contracts';
import { RANK_TIERS } from '../../config/rank.config';
import { getItemDef } from '../../config/item-registry';
import { BALANCE } from '../../config/balance.config';
import { DUNGEON_REGISTRY, dungeonLevel } from '../../config/dungeon-registry';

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

    it('counts the total, on the same scale as the next threshold, and never restarts at a rank-up', () => {
        // Just ranked up: Super is reached at exactly 4,000, Ultra at 7,500.
        expect(rankProgress(4000)).toMatchObject({ rpTotal: 4000, rpForNextTier: 7500, progress: 0 });
        // Mid-tier.
        expect(rankProgress(5750)).toMatchObject({ rpTotal: 5750, rpForNextTier: 7500, progress: 0.5 });
        // Guildmaster: nothing left to reach, the total still counts.
        expect(rankProgress(36000)).toMatchObject({ rpTotal: 36000, rpForNextTier: null, progress: 1 });

        // The point before a threshold and the threshold itself are one apart.
        for (const threshold of RANK_TIER_RP.slice(1)) {
            expect(rankProgress(threshold - 1)).toMatchObject({ rpTotal: threshold - 1, rpForNextTier: threshold });
            expect(rankProgress(threshold).rpTotal).toBe(threshold);
        }
    });

    it('bag/storage caps grow with tier', () => {
        expect(rankForRp(0).bagSlots).toBe(28);
        expect(rankForRp(35000).bagSlots).toBe(56);
        expect(rankForRp(0).storageCap).toBe(200);
        expect(rankForRp(35000).storageCap).toBe(1000);
        for (let i = 1; i < RANK_TIERS.length; i++) {
            expect(RANK_TIERS[i].bagSlots).toBeGreaterThan(RANK_TIERS[i - 1].bagSlots);
            expect(RANK_TIERS[i].storageCap).toBeGreaterThan(RANK_TIERS[i - 1].storageCap);
            expect(RANK_TIERS[i].rpNeeded).toBeGreaterThan(RANK_TIERS[i - 1].rpNeeded);
        }
    });

    it('awards first-clear RP and a DL-scaled reward item (doc 03 §1)', () => {
        expect(firstClearRp(3)).toBe(5);
        expect(firstClearRp(100)).toBe(15);
        expect(firstClearItem(3, 1)).toEqual({ itemId: 'reviver_seed', qty: 1 });
        expect(firstClearItem(40, 39)).toEqual({ itemId: 'protein', qty: 1 });
        expect(firstClearItem(90, 92)).toEqual({ itemId: 'joy_seed', qty: 2 });
    });

    it('pays a first-clear Reviver Seed for the first 13 dungeons only (owner 2026-11-04)', () => {
        const cap = BALANCE.firstClearReviverSeedDungeons;
        expect(cap).toBe(13);
        const seeds = DUNGEON_REGISTRY.filter(
            d => firstClearItem(dungeonLevel(d.index), d.index).itemId === 'reviver_seed',
        );
        expect(seeds.map(d => d.index)).toEqual(Array.from({ length: cap }, (_, i) => i + 1));
        // Past the cut the DL table pays, and it never names a seed.
        for (const dl of [1, 14, 15, 34, 35, 55, 75, 100]) {
            expect(firstClearItem(dl, cap + 1).itemId).not.toBe('reviver_seed');
        }
        // A story descent clears a late dungeon at its own capped DL: no seed.
        expect(firstClearItem(dungeonLevel(52), 91).itemId).toBe('protein');
    });

    it('reports every tier crossed by one award', () => {
        const crossed = tiersCrossed(90, 350);
        expect(crossed.map(t => t.name)).toEqual(['Bronze', 'Silver']);
        expect(tiersCrossed(100, 100)).toEqual([]);
    });

    it('boss drops pay a valid registry consumable at every DL and roll (doc 03 §1)', () => {
        for (const dl of [1, 24, 25, 54, 55, 80, 120]) {
            for (const roll of [0, 0.25, 0.5, 0.75, 0.999]) for (const first of [true, false]) {
                const drop = bossDropItem(dl, roll, first);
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
        expect(bossDropItem(5, 0, true).itemId).toBe('oran_berry');
        expect(bossDropItem(40, 0, true).itemId).toBe('sitrus_berry');
        expect(bossDropItem(90, 0, true).itemId).toBe('reviver_seed');
        // out-of-range rolls clamp instead of exploding
        expect(bossDropItem(5, 1.5, true).itemId).toBe('escape_orb');
        expect(bossDropItem(5, -1, true).itemId).toBe('oran_berry');
    });

    it('an early boss pays one Apple, not two (owner 2026-12-09, food supply audit)', () => {
        const rolls = Array.from({ length: 200 }, (_, i) => i / 200);
        for (const dl of [1, 5, 24]) {
            for (const first of [true, false]) {
                const apples = rolls.map(roll => bossDropItem(dl, roll, first)).filter(d => d.itemId === 'apple_red');
                expect(apples.length, `dl ${dl}`).toBeGreaterThan(0);
                for (const drop of apples) expect(drop.qty, `dl ${dl}`).toBe(1);
            }
        }
    });

    it('a boss drops a Reviver Seed only on its first defeat (owner 2026-11-04)', () => {
        expect(BALANCE.reviverSeedSupply.bossDropSeedFirstDefeatOnly).toBe(true);
        const rolls = Array.from({ length: 200 }, (_, i) => i / 200);
        for (const dl of [5, 24, 25, 40, 54, 55, 80, 100]) {
            const first = rolls.map(roll => bossDropItem(dl, roll, true).itemId);
            const revisit = rolls.map(roll => bossDropItem(dl, roll, false).itemId);
            expect(revisit, `dl ${dl}`).not.toContain('reviver_seed');
            // The other entries are the tier's own, unchanged.
            expect(new Set(revisit), `dl ${dl}`).toEqual(new Set(first.filter(id => id !== 'reviver_seed')));
        }
        // A first defeat still can: the seed is in the DL 25+ tiers.
        expect(rolls.map(roll => bossDropItem(40, roll, true).itemId)).toContain('reviver_seed');
        expect(rolls.map(roll => bossDropItem(90, roll, true).itemId)).toContain('reviver_seed');
    });
});
