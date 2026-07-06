import {
    firstClearItem,
    firstClearRp,
    rankForRp,
    rankProgress,
    tiersCrossed,
} from './rank-engine';
import { RANK_TIERS } from '../../../config/rank.config';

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
});
