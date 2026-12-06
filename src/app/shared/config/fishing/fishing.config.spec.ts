import { BALANCE } from '../balance.config';
import {
    FISHING_JUNK,
    FISHING_PRIZES,
    FISHING_RODS,
    bestRod,
    contestSpeciesForDayKey,
    rodUnlocked,
    tierWeightFor,
    type RodGateContext,
} from './fishing.config';
import { FISHING_POOLS } from '../../../features/fishing/config/fishing-pools.generated';
import { getItemDef } from '../item-registry';

function ctx(overrides: Partial<RodGateContext> = {}): RodGateContext {
    return { pondUnlocked: true, rankTier: 1, totalCatches: 0, hasLinesBeat: false, ...overrides };
}

describe('fishing config (rods, junk, contest)', () => {
    it('nothing unlocks while the pond is forgotten', () => {
        const locked = ctx({ pondUnlocked: false, rankTier: 9, totalCatches: 999, hasLinesBeat: true });
        expect(rodUnlocked('old', locked)).toBe(false);
        expect(rodUnlocked('good', locked)).toBe(false);
        expect(rodUnlocked('super', locked)).toBe(false);
        expect(bestRod(locked)).toBeNull();
    });

    it('the Old Rod comes with the pond itself', () => {
        expect(rodUnlocked('old', ctx())).toBe(true);
        expect(bestRod(ctx())).toBe('old');
    });

    it('the Good Rod opens on rank tier OR catch count (doc 27 §2)', () => {
        expect(rodUnlocked('good', ctx())).toBe(false);
        expect(rodUnlocked('good', ctx({ rankTier: BALANCE.fishGoodRodRankTier }))).toBe(true);
        expect(rodUnlocked('good', ctx({ totalCatches: BALANCE.fishGoodRodCatches }))).toBe(true);
    });

    it('the Super Rod needs the lines beat AND the catch count', () => {
        expect(rodUnlocked('super', ctx({ totalCatches: BALANCE.fishSuperRodCatches }))).toBe(false);
        expect(rodUnlocked('super', ctx({ hasLinesBeat: true }))).toBe(false);
        expect(
            rodUnlocked(
                'super',
                ctx({ hasLinesBeat: true, totalCatches: BALANCE.fishSuperRodCatches }),
            ),
        ).toBe(true);
    });

    it('bestRod climbs the ladder', () => {
        const maxed = ctx({
            rankTier: 9,
            totalCatches: BALANCE.fishSuperRodCatches,
            hasLinesBeat: true,
        });
        expect(bestRod(maxed)).toBe('super');
        expect(bestRod(ctx({ rankTier: BALANCE.fishGoodRodRankTier }))).toBe('good');
    });

    it('the Old Rod cannot reach the very rare tier; every rod fishes commons', () => {
        expect(tierWeightFor('old', 'veryRare')).toBe(0);
        expect(tierWeightFor('good', 'veryRare')).toBeGreaterThan(0);
        expect(tierWeightFor('super', 'veryRare')).toBeGreaterThan(tierWeightFor('good', 'veryRare'));
        for (const rod of ['old', 'good', 'super'] as const) {
            expect(tierWeightFor(rod, 'common')).toBeGreaterThan(0);
        }
    });

    it('rod and prize defs carry i18n keys, weights are positive', () => {
        for (const rod of FISHING_RODS) {
            expect(rod.nameKey).toMatch(/^story\.fishing\./);
            expect(rod.gateKey).toMatch(/^story\.fishing\./);
        }
        for (const junk of FISHING_JUNK) {
            expect(junk.weight).toBeGreaterThan(0);
            expect(junk.nameKey).toMatch(/^story\.fishing\./);
        }
        for (const prize of FISHING_PRIZES) {
            expect(prize.costTickets).toBeGreaterThan(0);
        }
    });

    it('junk berries are real registry items', () => {
        for (const junk of FISHING_JUNK) {
            for (const itemId of junk.itemIds ?? []) {
                expect(getItemDef(itemId), itemId).toBeDefined();
            }
        }
    });

    it('the material row pays crafting materials, a fixed handful at a time (doc 53 §2.2)', () => {
        const rows = FISHING_JUNK.filter(junk => junk.kind === 'material');
        expect(rows).toHaveLength(1);
        const [row] = rows;
        expect(row.weight).toBe(BALANCE.fishJunkWeights.material);
        expect(row.itemIds).toEqual(['shell', 'wood', 'string']);
        for (const itemId of row.itemIds ?? []) {
            expect(getItemDef(itemId)?.category, itemId).toBe('material');
        }
        expect(row.qty).toBeGreaterThan(0);
    });

    it('the daily contest pick is deterministic per day key, common or uncommon, and open to everyone', () => {
        const pools = { common: FISHING_POOLS.common, uncommon: FISHING_POOLS.uncommon };
        const a = contestSpeciesForDayKey('2026-09-09', pools);
        const b = contestSpeciesForDayKey('2026-09-09', pools);
        expect(a).toEqual(b);
        expect(a).not.toBeNull();
        const eligible = new Set(
            [...FISHING_POOLS.common, ...FISHING_POOLS.uncommon].map(e => e.species),
        );
        expect(eligible.has(a!.species)).toBe(true);
        // Any player can catch it, whatever their progress (owner, 2026-12-06).
        for (let day = 1; day <= 60; day++) {
            const key = `2026-${day <= 30 ? '09' : '10'}-${String(((day - 1) % 30) + 1).padStart(2, '0')}`;
            expect(contestSpeciesForDayKey(key, pools)?.opensAtLevel, key).toBe(0);
        }
        // Different days shuffle the pick (not necessarily every day, but
        // across a month the pick must move — a frozen contest is a bug).
        const month = new Set(
            Array.from({ length: 30 }, (_, i) =>
                contestSpeciesForDayKey(`2026-09-${String(i + 1).padStart(2, '0')}`, pools)?.species,
            ),
        );
        expect(month.size).toBeGreaterThan(1);
    });
});
