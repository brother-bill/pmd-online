import { rankTierForRp } from '@singularity/pmd-contracts';
import type { RankTier } from '../../config/rank.config';
import { RANK_TIERS, RP_AWARDS } from '../../config/rank.config';
import { BALANCE } from '../../config/balance.config';

/**
 * The tier reached with `rp` cumulative rank points — the server's own
 * `rankTierForRp`, so the client can never name a different tier than the
 * one api-time attests.
 */
export function rankForRp(rp: number): RankTier {
    return RANK_TIERS[rankTierForRp(rp) - 1];
}

export interface RankProgress {
    tier: RankTier;
    nextTier: RankTier | null;
    /** 0..1 toward the next tier (1 at Guildmaster). */
    progress: number;
    /** Every rank point the team has. It does not restart at a rank-up. */
    rpTotal: number;
    /**
     * The total that reaches the next tier (null at Guildmaster): the same
     * cumulative count as `rpTotal`, so the two can be shown side by side.
     */
    rpForNextTier: number | null;
}

export function rankProgress(rp: number): RankProgress {
    const tier = rankForRp(rp);
    const nextTier = RANK_TIERS.find(t => t.tier === tier.tier + 1) ?? null;
    if (!nextTier) {
        return { tier, nextTier: null, progress: 1, rpTotal: rp, rpForNextTier: null };
    }
    const span = nextTier.rpNeeded - tier.rpNeeded;
    return {
        tier,
        nextTier,
        progress: Math.min(1, (rp - tier.rpNeeded) / span),
        rpTotal: rp,
        rpForNextTier: nextTier.rpNeeded,
    };
}

// Bulletin-mission RP is rolled per notice by `rollBoardReward`
// (libs/pmd-shared/pmd-contracts board-rewards.ts): the star's base RP times the
// target floor's depth bonus and a seeded jitter. The mission payload carries
// its own reward; nothing recomputes it here (doc 04).

/** RP for a dungeon first clear at the given dungeon level. */
export function firstClearRp(dungeonLevel: number): number {
    return RP_AWARDS.firstClearBase + Math.floor(dungeonLevel / RP_AWARDS.firstClearDlDivisor);
}

/**
 * Rank points docked for walking off with a Kecleon's wares (doc 30 §1.3):
 * per 100 Poké stolen, rounded up, capped.
 */
export function shopTheftRpPenalty(stolenValue: number): number {
    return Math.min(
        BALANCE.kecleonTheftRpPenaltyCap,
        Math.ceil((stolenValue / 100) * BALANCE.kecleonTheftRpPenaltyPer100),
    );
}

/**
 * First-clear reward item (doc 03 §1 victory rewards): a Reviver Seed for
 * the first `BALANCE.firstClearReviverSeedDungeons` dungeons of the unlock
 * chain (owner 2026-11-04), then scaled by dungeon level. `dungeonIndex` is
 * the registry index of the dungeon cleared; 0 (the tutorial's own def) is
 * the start of the chain.
 */
export function firstClearItem(dungeonLevel: number, dungeonIndex: number): { itemId: string; qty: number } {
    if (dungeonIndex <= BALANCE.firstClearReviverSeedDungeons) return { itemId: 'reviver_seed', qty: 1 };
    if (dungeonLevel < 35) return { itemId: 'max_elixir', qty: 1 };
    if (dungeonLevel < 55) return { itemId: 'protein', qty: 1 };
    if (dungeonLevel < 75) return { itemId: 'joy_seed', qty: 1 };
    return { itemId: 'joy_seed', qty: 2 };
}

/** DL-tiered boss drop pools (doc 03 §1): consumables only — repeatable
 *  clears must never out-earn the one-shot first-clear reward. Exported for
 *  the item manifest (doc 43, the Dev tools' "where it comes from"); only
 *  `bossDropItem` draws from it. */
export const BOSS_DROP_POOLS: readonly { maxDl: number; pool: readonly { itemId: string; qty: number }[] }[] = [
    {
        maxDl: 25,
        pool: [
            { itemId: 'oran_berry', qty: 2 },
            // One Apple, not two (owner 2026-12-09, food supply audit,
            // `docs/audit/food-supply.md`): an early run needs no food at
            // Explorers of Sky's drain, and this drop paid it on every clear.
            { itemId: 'apple_red', qty: 1 },
            { itemId: 'blast_seed', qty: 1 },
            { itemId: 'escape_orb', qty: 1 },
        ],
    },
    {
        maxDl: 55,
        pool: [
            { itemId: 'sitrus_berry', qty: 1 },
            { itemId: 'big_apple', qty: 1 },
            { itemId: 'max_elixir', qty: 1 },
            { itemId: 'reviver_seed', qty: 1 },
        ],
    },
    {
        maxDl: Infinity,
        pool: [
            { itemId: 'reviver_seed', qty: 1 },
            { itemId: 'sitrus_berry', qty: 2 },
            { itemId: 'max_elixir', qty: 2 },
            { itemId: 'joy_seed', qty: 1 },
        ],
    },
];

/**
 * Boss drop on EVERY boss defeat (first clear and revisits alike, doc 03 §1)
 * — bosses always pay out something, unlike the one-time first-clear item.
 * `roll` is a [0,1) random; callers pass gameplayRng() (or any source —
 * drops are per-player local, no MP determinism requirement).
 *
 * `firstDefeat` is whether this is the first defeat of the dungeon's boss
 * (its first clear). On a revisit the Reviver Seed entry is out of the pool
 * (`BALANCE.reviverSeedSupply.bossDropSeedFirstDefeatOnly`, owner
 * 2026-11-04) and the same roll picks among the tier's other entries.
 */
export function bossDropItem(
    dungeonLevel: number,
    roll: number,
    firstDefeat: boolean,
): { itemId: string; qty: number } {
    const tier = BOSS_DROP_POOLS.find(t => dungeonLevel < t.maxDl) ?? BOSS_DROP_POOLS[0];
    const pool =
        !firstDefeat && BALANCE.reviverSeedSupply.bossDropSeedFirstDefeatOnly
            ? tier.pool.filter(entry => entry.itemId !== 'reviver_seed')
            : tier.pool;
    const index = Math.min(pool.length - 1, Math.max(0, Math.floor(roll * pool.length)));
    return { ...pool[index] };
}

/** Tiers crossed when RP moves oldRp → newRp (rank-ups happen in the hub). */
export function tiersCrossed(oldRp: number, newRp: number): RankTier[] {
    const oldTier = rankForRp(oldRp).tier;
    const newTier = rankForRp(newRp).tier;
    return RANK_TIERS.filter(t => t.tier > oldTier && t.tier <= newTier);
}
