/**
 * A boss's story reward is paid ONCE per save (owner 2026-12-06, after
 * Explorers of Sky): the Poké a guardian or Keeper hands over after its
 * fight (Bidoof's life savings, "Something glints where the Keeper
 * stood… ({{money}} Poké)") pays on the first clear only. Later clears give
 * the normal floor loot: the clear money, the boss drop and the haul,
 * which `DungeonScene`'s settlement pays on every clear.
 *
 * Two things say a save was already paid:
 *
 *  - the dungeon is in the save's cleared set. That is the migration
 *    ("migrate existing saves as already paid if they have cleared it"),
 *    and it is read, not written: nothing to backfill, and a save restored
 *    from before this rule is covered the moment it loads. It also covers
 *    a first clear that paid nothing (Bidoof's savings refused), so a
 *    refusal is never undone by a revisit's chest.
 *  - the profile flag below, written with the reward itself when a live exit
 *    pays it (`SaveService.claimStoryReward`), before the clear is
 *    recorded. A story run (the back-lanes chase) records no clear, so this
 *    flag is the only record it has.
 *
 * The flag rides the profile's `storyFlags`, as the weekly raid claim does
 * (`raidClaimFlag`): a new save field would need api-time's save schema to
 * move in lockstep, and a story flag syncs today.
 *
 * What it pays follows the boss (owner, Discord feedback 2026-12-09):
 * `bossStoryRewardMoney` of the run's dungeon level, never one figure for
 * every boss.
 */
import { BALANCE } from '../../../shared/config/balance.config';

/**
 * The Poké a boss's story reward is worth at this dungeon level: a smooth
 * curve, `BALANCE.bossStoryRewardBase` · DL^`bossStoryRewardExponent`,
 * rounded to `bossStoryRewardRoundTo` so the line reads as a round sum.
 * Bidoof (DL 3) pays 270 and a DL 100 guardian 6,310, where both paid
 * 1,000. `share` scales a smaller gift (the back-lanes chase's dropped bag
 * is half a guardian's). The level is held to at least 1, and the sum to at
 * least one rounding step.
 */
export function bossStoryRewardMoney(dungeonLevel: number, share = 1): number {
    const level = Math.max(1, Number.isFinite(dungeonLevel) ? dungeonLevel : 1);
    const step = BALANCE.bossStoryRewardRoundTo;
    const raw = BALANCE.bossStoryRewardBase * Math.pow(level, BALANCE.bossStoryRewardExponent) * share;
    return Math.max(step, Math.round(raw / step) * step);
}

/** Profile storyFlag prefix recording a boss story reward as paid. */
export const BOSS_REWARD_PAID_FLAG_PREFIX = 'boss-reward.paid.';

/** The storyFlag recording that this save was paid this dungeon's boss reward. */
export function bossRewardPaidFlag(dungeonId: string): string {
    return `${BOSS_REWARD_PAID_FLAG_PREFIX}${dungeonId}`;
}

/**
 * The storyFlag a dungeon's first-clear rank points leave, written in the
 * same commit (`SaveService.claimStoryReward`). They are paid before the clear
 * is recorded, so a run resumed in between is still a first clear and finds
 * them paid.
 */
export function firstClearRpPaidFlag(dungeonId: string): string {
    return `first-clear.rp.${dungeonId}`;
}

/** What the rule reads from the save. */
export interface BossRewardSave {
    isCleared(dungeonId: string): boolean;
    getStoryFlag(flag: string): Promise<boolean>;
}

/**
 * Whether this save is still owed the dungeon's boss story reward. Ask it
 * BEFORE the run's clear is recorded (the boss floor does: the clear lands
 * at the exit), or the first clear reads as already paid.
 */
export async function bossStoryRewardOwed(dungeonId: string, save: BossRewardSave): Promise<boolean> {
    if (save.isCleared(dungeonId)) return false;
    return !(await save.getStoryFlag(bossRewardPaidFlag(dungeonId)));
}

/**
 * The narrator line said in place of a reward line when the save was paid
 * on an earlier clear. One line for one line, so a party whose members
 * differ (one owed, one paid) still closes the same number of dialogue
 * batches, which is what the host's scene order counts (`scene-sync.ts`).
 */
export const BOSS_REWARD_GIVEN_KEY = 'story.boss-reward.given';

/** The guardian template's chest line when its savings went to an earlier clear. */
export const GUARDIAN_CHEST_EMPTY_KEY = 'story.guardian.chest.empty';

/**
 * The same line on a save that told the guardian to keep its savings
 * (`bidoof-savings` = `refuse`): nothing ever went to the player, so the
 * empty box must not say it did.
 */
export const GUARDIAN_CHEST_KEPT_KEY = 'story.guardian.chest.kept';
