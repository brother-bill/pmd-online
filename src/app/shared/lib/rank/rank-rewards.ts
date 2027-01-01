import type { RankTier } from '../../config/rank.config';
import { RANK_TIERS } from '../../config/rank.config';
import { rankForRp, tiersCrossed } from './rank-engine';

/**
 * Tier rewards pay once per save (owner 2026-12-19). Before this, a team
 * that lost rank points to Kecleon theft (`SaveService.penalizeRp`) and
 * dropped a tier was paid that tier's money again on the climb back, so a
 * theft and a rescue were a money farm (Discord #bugs, 2026-12-18).
 *
 * The record is one profile flag per tier, `rank-paid:<tier>`, written in
 * the same commit as the tier's money. A save from before the record has no
 * flags, so `penalizeRp` writes the flag of every tier the team holds before
 * it docks a point: a tier can only be lost after it is recorded.
 */
export const RANK_TIER_PAID_PREFIX = 'rank-paid:';

export function rankTierPaidFlag(tier: number): string {
    return `${RANK_TIER_PAID_PREFIX}${tier}`;
}

/**
 * The profile flag that opens a tier's quest (`RankTier.opensQuest`). Written
 * in the same commit as the tier's money and never taken back, so it travels
 * with the save, and a team docked below the tier keeps the quest. A save
 * that reached the tier before the quest existed has no flag, and so is
 * never offered it: it was given the item itself.
 */
export function rankQuestFlag(questId: string): string {
    return `rank-quest:${questId}`;
}

/**
 * Gold's Friend Bow as builds before 2026-12-23 gave it: a row in the grant
 * ledger, which stays on the device that queued it. Nothing queues a new one
 * except the replay of a turn-in one of those builds committed.
 */
export const OLD_GOLD_GIFT = {
    grantId: 'rank:4:friend_bow',
    itemId: 'friend_bow',
    qty: 1,
    tier: 4,
    questId: 'skitty-first-day',
} as const;

/**
 * What a still-undelivered old Gold gift is worth to the save now open:
 *
 * - `owed`: the save reached Gold and was never offered the quest. Deliver it.
 * - `replaced`: the save has the quest, which pays the bow. Drop the gift.
 * - `waiting`: the save has not reached Gold (an older or another save was
 *   restored over the one that did). Its own Gold will open the quest.
 */
export function oldGoldGiftState(
    profile: { readonly rankPoints: number; readonly storyFlags: Readonly<Record<string, boolean>> },
): 'owed' | 'replaced' | 'waiting' {
    if (profile.storyFlags[rankQuestFlag(OLD_GOLD_GIFT.questId)] === true) return 'replaced';
    return highestTierReached(profile.rankPoints, profile.storyFlags) >= OLD_GOLD_GIFT.tier ? 'owed' : 'waiting';
}

/**
 * A tier the rank points crossed. `repeat` marks a tier whose money and
 * items were paid on an earlier climb: the team gets
 * `BALANCE.rankRepeatReward` for it instead, and the ceremony says so.
 */
export type RankUp = RankTier & { readonly repeat?: true };

export interface RankUps {
    /** Every tier crossed, in order; a repeat carries `repeat: true`. */
    readonly rankUps: RankUp[];
    /** The money of the tiers crossed for the first time. */
    readonly money: number;
    /** The flags to write with that money: one per first-time tier, and one per quest such a tier opens. */
    readonly paidFlags: Record<string, true>;
}

/** The tiers `oldRp → newRp` crosses, split by whether `flags` say they were paid. */
export function rankUpsFor(oldRp: number, newRp: number, flags: Readonly<Record<string, boolean>>): RankUps {
    const rankUps: RankUp[] = [];
    const paidFlags: Record<string, true> = {};
    let money = 0;
    for (const tier of tiersCrossed(oldRp, newRp)) {
        if (flags[rankTierPaidFlag(tier.tier)] === true) {
            rankUps.push({ ...tier, repeat: true });
            continue;
        }
        rankUps.push(tier);
        money += tier.rewardMoney;
        paidFlags[rankTierPaidFlag(tier.tier)] = true;
        if (tier.opensQuest) paidFlags[rankQuestFlag(tier.opensQuest)] = true;
    }
    return { rankUps, money, paidFlags };
}

/**
 * The paid flags a team at `rp` holds but has not recorded: every tier above
 * Normal up to its own (Normal pays nothing and is never crossed). Empty
 * when they are all there, so a caller can skip the write.
 */
export function unrecordedHeldTierFlags(rp: number, flags: Readonly<Record<string, boolean>>): Record<string, true> {
    const held = rankForRp(rp).tier;
    return Object.fromEntries(
        RANK_TIERS.filter(tier => tier.tier > 1 && tier.tier <= held && flags[rankTierPaidFlag(tier.tier)] !== true).map(
            tier => [rankTierPaidFlag(tier.tier), true as const],
        ),
    );
}

/**
 * The highest tier this team has ever held: today's, or a higher one its paid
 * flags record from before a Kecleon theft. For what a rank gives for good
 * (the Gold rank's gift), never for what the current rank allows.
 */
export function highestTierReached(rp: number, flags: Readonly<Record<string, boolean>>): number {
    const paid = RANK_TIERS.filter(tier => flags[rankTierPaidFlag(tier.tier)] === true).map(tier => tier.tier);
    return Math.max(rankForRp(rp).tier, ...paid);
}

/** The grant id of a repeat tier's small reward; `key` names the award (a mission, a story flag, a minted id). */
export function rankRepeatGrantId(tier: number, key: string): string {
    return `rank-repeat:${tier}:${key}`;
}
