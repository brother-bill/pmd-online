import type { RankTier } from '../../../config/rank.config';
import { RANK_TIERS, RP_AWARDS } from '../../../config/rank.config';

/** The tier reached with `rp` cumulative rank points. */
export function rankForRp(rp: number): RankTier {
    let current = RANK_TIERS[0];
    for (const tier of RANK_TIERS) {
        if (rp >= tier.rpNeeded) current = tier;
    }
    return current;
}

export interface RankProgress {
    tier: RankTier;
    nextTier: RankTier | null;
    /** 0..1 toward the next tier (1 at Guildmaster). */
    progress: number;
    rpIntoTier: number;
    rpForNextTier: number | null;
}

export function rankProgress(rp: number): RankProgress {
    const tier = rankForRp(rp);
    const nextTier = RANK_TIERS.find(t => t.tier === tier.tier + 1) ?? null;
    if (!nextTier) {
        return { tier, nextTier: null, progress: 1, rpIntoTier: rp - tier.rpNeeded, rpForNextTier: null };
    }
    const span = nextTier.rpNeeded - tier.rpNeeded;
    return {
        tier,
        nextTier,
        progress: Math.min(1, (rp - tier.rpNeeded) / span),
        rpIntoTier: rp - tier.rpNeeded,
        rpForNextTier: nextTier.rpNeeded,
    };
}

/** RP for a bulletin mission of the given difficulty (doc 04). */
export function bulletinMissionRp(difficulty: number): number {
    return RP_AWARDS.bulletinPerDifficulty * Math.max(1, Math.min(5, difficulty));
}

/** RP for a dungeon first clear at the given dungeon level. */
export function firstClearRp(dungeonLevel: number): number {
    return RP_AWARDS.firstClearBase + Math.floor(dungeonLevel / RP_AWARDS.firstClearDlDivisor);
}

/** Tiers crossed when RP moves oldRp → newRp (rank-ups happen in the hub). */
export function tiersCrossed(oldRp: number, newRp: number): RankTier[] {
    const oldTier = rankForRp(oldRp).tier;
    const newTier = rankForRp(newRp).tier;
    return RANK_TIERS.filter(t => t.tier > oldTier && t.tier <= newTier);
}
