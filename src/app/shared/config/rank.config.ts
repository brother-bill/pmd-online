import { RANK_TIER_RP } from '@singularity/pmd-contracts';

/**
 * Team-rank ladder (design doc 04). Tuning is data-only — the rank engine
 * reads this table and nothing else.
 *
 * Two columns are the SERVER's and are not typed here: the RP threshold of
 * each tier (`RANK_TIER_RP` in @singularity/pmd-contracts, which api-time
 * attests ranks with — `rpNeeded` below is filled in from it) and the Trade
 * Post stall slots (`stallSlotsForTier()`, same lib, which the Post enforces).
 * A client copy of either drifted once: this table said 1 stall slot at
 * Normal while the server allowed 3, and 12 at Guildmaster while it capped
 * at 10.
 */

/**
 * One tier's badge, in the ONE shape every surface draws from (doc 04
 * §Badges).
 *
 * `image` names a flat `item/<image>.png` on the CDN; `glyph` is the emoji
 * drawn when there is no image — and the plain-text form a log line or a
 * chat wire wants whatever the art situation is, so it is never empty.
 *
 * **Art, 2026-10-04:** six tiers got a badge — `Rank_Badge_Normal`,
 * `_Bronze`, `_Silver`, `_Gold`, `_Diamond` and `_Master` (PixelLab, 16x16,
 * styled from the dump's item sprites, uploaded to `item/`). The other four,
 * `_Super`, `_Ultra`, `_Hyper` and `_Guildmaster`, followed on 2026-11-18
 * (PixelLab, 16x16, styled after those six), so every tier has art. Before that
 * the CDN carried no rank badge art at all (a one-off audit of
 * 2026-09-21, doc 04 §Badges), and the shape was an `icon/` strip key + frame for a set
 * that never arrived; one image per tier is what was drawn, so that is the
 * shape now. A tier gains art by naming its image below —
 * `rank-badge.spec.ts` holds the key to the tier's name, and
 * `pnpm run audit:items` HEAD-checks it on the CDN.
 */
export interface RankBadge {
    /**
     * Emoji fallback, and the text form. Unique per tier — the pre-`rankTier`
     * multiplayer wire sent this glyph and nothing else, and
     * `rankBadgeView()` still reads a tier back out of it.
     */
    readonly glyph: string;
    /** `item/` texture key (`Rank_Badge_Bronze.None`); null only for a glyph that names no known tier. */
    readonly image: string | null;
}

/** A badge with no art: only a glyph off the wire that names no tier of ours (`rankBadgeView`). */
const glyphBadge = (glyph: string): RankBadge => ({ glyph, image: null });

/** A tier's badge with its own `item/` image; the glyph stays its text form. */
const artBadge = (glyph: string, image: string): RankBadge => ({ glyph, image });

export interface RankTier {
    tier: number;
    name: string;
    /**
     * Cumulative rank points required to reach this tier — `RANK_TIER_RP`
     * from @singularity/pmd-contracts, never typed in the table below.
     */
    rpNeeded: number;
    /** Bag slots, one per stack (doc 104 §4: bigger at every rank but the last). */
    bagSlots: number;
    /**
     * Kangaskhan's limit, in SPACES counted as the bag counts slots: a stack
     * of up to 99 is one, each copy of an item that does not stack is one
     * (doc 57 §1, owner 2026-12-06). It was counted per copy until then
     * (80 at Normal, #2307; 999 at Guildmaster), and the ladder came down
     * with the unit so that storage is still a choice (48 to 256). On
     * 2026-12-09 the owner raised every tier by about a third (doc 57 §2):
     * four Normal bags of the time (16 slots) at Normal, the same 64 that
     * Explorers of Sky starts Kangaskhan at, and at Guildmaster about one and
     * a half piles of every item kind she takes (~220), still short of the
     * thousand that would never fill.
     */
    storageCap: number;
    /** rankRecruitBonus from doc 03 (fractional, e.g. 0.02 = +2%). */
    recruitBonus: number;
    /** One-time money paid on reaching the tier. */
    rewardMoney: number;
    /** One-time items granted on reaching the tier (doc 04 tier-reward column). */
    rewardItems: readonly { itemId: string; qty: number }[];
    /**
     * The story quest (`StoryQuestDef.id`) reaching this tier opens, the
     * first time only (`rankQuestFlag`). Gold's pays the Friend Bow the tier
     * used to give outright (owner 2026-12-23).
     */
    opensQuest?: string;
    /**
     * This tier's badge — art when there is art, glyph until then. The one
     * definition; no surface may carry its own copy of the emoji.
     */
    badge: RankBadge;
    /** Quick Chat phrases this tier adds (doc 23 §5) — full ids like
     *  'social.cheer', resolved against quick-chat.config. Data-only. */
    unlocksPhrases?: readonly string[];
}

/** The ladder as authored: every column but the server's `rpNeeded`. */
const RANK_TIER_ROWS: readonly Omit<RankTier, 'rpNeeded'>[] = [
    { tier: 1, name: 'Normal', bagSlots: 28, storageCap: 64, recruitBonus: 0, rewardMoney: 0, rewardItems: [], badge: artBadge('⚪', 'Rank_Badge_Normal.None') },
    { tier: 2, name: 'Bronze', bagSlots: 32, storageCap: 80, recruitBonus: 0.005, rewardMoney: 500, rewardItems: [{ itemId: 'reviver_seed', qty: 2 }], badge: artBadge('🥉', 'Rank_Badge_Bronze.None'), unlocksPhrases: ['social.cheer', 'combat.nice-hit'] },
    { tier: 3, name: 'Silver', bagSlots: 36, storageCap: 96, recruitBonus: 0.01, rewardMoney: 1000, rewardItems: [{ itemId: 'power_band', qty: 1 }], badge: artBadge('🥈', 'Rank_Badge_Silver.None'), unlocksPhrases: ['combat.got-it', 'navigation.lets-split-up'] },
    { tier: 4, name: 'Gold', bagSlots: 40, storageCap: 128, recruitBonus: 0.015, rewardMoney: 2000, rewardItems: [], opensQuest: 'skitty-first-day', badge: artBadge('🥇', 'Rank_Badge_Gold.None'), unlocksPhrases: ['items.sharing-loot', 'social.lets-play-again'] },
    { tier: 5, name: 'Diamond', bagSlots: 42, storageCap: 160, recruitBonus: 0.02, rewardMoney: 4000, rewardItems: [{ itemId: 'wonder_orb', qty: 1 }, { itemId: 'luminous_orb', qty: 1 }, { itemId: 'all_mach_orb', qty: 1 }], badge: artBadge('💎', 'Rank_Badge_Diamond.None'), unlocksPhrases: ['social.haha'] },
    { tier: 6, name: 'Super', bagSlots: 44, storageCap: 192, recruitBonus: 0.025, rewardMoney: 6000, rewardItems: [], badge: artBadge('🌟', 'Rank_Badge_Super.None') },
    { tier: 7, name: 'Ultra', bagSlots: 46, storageCap: 224, recruitBonus: 0.03, rewardMoney: 10000, rewardItems: [{ itemId: 'joy_ribbon', qty: 1 }], badge: artBadge('⚡', 'Rank_Badge_Ultra.None') },
    { tier: 8, name: 'Hyper', bagSlots: 48, storageCap: 256, recruitBonus: 0.04, rewardMoney: 15000, rewardItems: [], badge: artBadge('🔥', 'Rank_Badge_Hyper.None') },
    { tier: 9, name: 'Master', bagSlots: 52, storageCap: 288, recruitBonus: 0.05, rewardMoney: 25000, rewardItems: [], badge: artBadge('👑', 'Rank_Badge_Master.None') },
    { tier: 10, name: 'Guildmaster', bagSlots: 56, storageCap: 320, recruitBonus: 0.05, rewardMoney: 0, rewardItems: [], badge: artBadge('🏆', 'Rank_Badge_Guildmaster.None') },
];

/**
 * The ladder every surface reads: the authored rows with `rpNeeded` taken
 * from the contracts' thresholds, row `i` ↔ `RANK_TIER_RP[i]`
 * (`rank-engine.spec.ts` holds the two lengths equal).
 */
export const RANK_TIERS: readonly RankTier[] = RANK_TIER_ROWS.map((row, i) => ({
    ...row,
    rpNeeded: RANK_TIER_RP[i],
}));

/**
 * What a surface needs to put one badge on screen: the art (or glyph), and
 * the tier IN WORDS. The name is not decoration — the glyph was doing the
 * job of naming the tier and doing it badly (a screen reader says "white
 * circle" for Normal), so `label` is the accessible name of every badge the
 * UI draws, art or no art.
 */
export interface RankBadgeView {
    /** 1..10, or 0 for a peer whose rank we could not name. */
    readonly tier: number;
    /** 'Bronze', or '' when unknown. */
    readonly name: string;
    readonly badge: RankBadge;
    /** `aria-label` — 'Bronze Rank'; '' when there is no tier to announce. */
    readonly label: string;
}

/**
 * Reverse index for the pre-`rankTier` wire (below). Derived from the table,
 * so the glyphs still have exactly one definition; a frozen const, never
 * mutated, so it is safe as a module singleton in a shared vitest worker.
 */
const TIER_BY_GLYPH = new Map(RANK_TIERS.map(tier => [tier.badge.glyph, tier]));

/**
 * Resolve a badge for a tier number, with the glyph as the fallback key.
 *
 * Multiplayer presence, chat and published home cards all used to carry the
 * rank as a bare GLYPH STRING and nothing else; they now send `rankTier`
 * beside it. A peer on an older build sends no tier, and this is where they
 * are still named: the glyphs are unique per tier, so one came back out of
 * the old field. A glyph this build does not know (a future tier, a hostile
 * peer) draws as itself and announces nothing, which is the honest outcome —
 * far better than guessing a rank for someone.
 *
 * Returns null when there is nothing at all to draw.
 */
export function rankBadgeView(tier: number, glyph = ''): RankBadgeView | null {
    const known = RANK_TIERS.find(t => t.tier === tier) ?? TIER_BY_GLYPH.get(glyph);
    if (known) {
        return {
            tier: known.tier,
            name: known.name,
            badge: known.badge,
            label: `${known.name} Rank`,
        };
    }
    if (!glyph) return null;
    return { tier: 0, name: '', badge: glyphBadge(glyph), label: '' };
}

/**
 * RP award baselines (doc 04). Bulletin RP rides the mission payload: the
 * board rolls it with `rollBoardReward` (board-rewards.ts in
 * @singularity/pmd-contracts), a star's base RP scaled by the target floor
 * and a seeded jitter, and api-time re-rolls the board to check it.
 */
export const RP_AWARDS = {
    /** Player-rescue job — the marquee co-op act. */
    playerRescue: 30,
    /** Dungeon first clear: 5 + DL ÷ 10. */
    firstClearBase: 5,
    firstClearDlDivisor: 10,
} as const;
