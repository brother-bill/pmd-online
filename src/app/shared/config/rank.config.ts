import { stallSlotsForTier } from '@singularity/pmd-contracts';

/**
 * Team-rank ladder (design doc 04). Tuning is data-only — the rank engine
 * reads this table and nothing else.
 */
export interface RankTier {
    tier: number;
    name: string;
    /** Cumulative rank points required to reach this tier. */
    rpNeeded: number;
    bagSlots: number;
    storageCap: number;
    /** rankRecruitBonus from doc 03 (fractional, e.g. 0.02 = +2%). */
    recruitBonus: number;
    /** One-time money paid on reaching the tier. */
    rewardMoney: number;
    /** One-time items granted on reaching the tier (doc 04 tier-reward column). */
    rewardItems: readonly { itemId: string; qty: number }[];
    /** Badge glyph until CDN badge sprites are audited (doc 04 asset plan). */
    badge: string;
    /** Quick Chat phrases this tier adds (doc 23 §5) — full ids like
     *  'social.cheer', resolved against quick-chat.config. Data-only. */
    unlocksPhrases?: readonly string[];
}

export const RANK_TIERS: readonly RankTier[] = [
    { tier: 1, name: 'Normal', rpNeeded: 0, bagSlots: 16, storageCap: 64, recruitBonus: 0, rewardMoney: 0, rewardItems: [], badge: '⚪' },
    { tier: 2, name: 'Bronze', rpNeeded: 100, bagSlots: 20, storageCap: 96, recruitBonus: 0.005, rewardMoney: 500, rewardItems: [{ itemId: 'reviver_seed', qty: 2 }], badge: '🥉', unlocksPhrases: ['social.cheer', 'combat.nice-hit'] },
    { tier: 3, name: 'Silver', rpNeeded: 300, bagSlots: 24, storageCap: 128, recruitBonus: 0.01, rewardMoney: 1000, rewardItems: [{ itemId: 'power_band', qty: 1 }], badge: '🥈', unlocksPhrases: ['combat.got-it', 'navigation.lets-split-up'] },
    { tier: 4, name: 'Gold', rpNeeded: 800, bagSlots: 28, storageCap: 192, recruitBonus: 0.015, rewardMoney: 2000, rewardItems: [{ itemId: 'friend_bow', qty: 1 }], badge: '🥇', unlocksPhrases: ['items.sharing-loot', 'social.lets-play-again'] },
    { tier: 5, name: 'Diamond', rpNeeded: 2000, bagSlots: 32, storageCap: 256, recruitBonus: 0.02, rewardMoney: 4000, rewardItems: [{ itemId: 'wonder_orb', qty: 1 }, { itemId: 'luminous_orb', qty: 1 }, { itemId: 'all_mach_orb', qty: 1 }], badge: '💎', unlocksPhrases: ['social.haha'] },
    { tier: 6, name: 'Super', rpNeeded: 4000, bagSlots: 36, storageCap: 320, recruitBonus: 0.025, rewardMoney: 6000, rewardItems: [], badge: '🌟' },
    { tier: 7, name: 'Ultra', rpNeeded: 7500, bagSlots: 40, storageCap: 384, recruitBonus: 0.03, rewardMoney: 10000, rewardItems: [{ itemId: 'joy_ribbon', qty: 1 }], badge: '⚡' },
    { tier: 8, name: 'Hyper', rpNeeded: 12000, bagSlots: 44, storageCap: 448, recruitBonus: 0.04, rewardMoney: 15000, rewardItems: [], badge: '🔥' },
    { tier: 9, name: 'Master', rpNeeded: 20000, bagSlots: 48, storageCap: 512, recruitBonus: 0.05, rewardMoney: 25000, rewardItems: [], badge: '👑' },
    { tier: 10, name: 'Guildmaster', rpNeeded: 35000, bagSlots: 56, storageCap: 999, recruitBonus: 0.05, rewardMoney: 0, rewardItems: [], badge: '🏆' },
];

/**
 * Trade Post stall slots for a tier (doc 24 §6) — how many listings a team may
 * keep open at once.
 *
 * Derived from `MARKET_CONFIG.stallSlotsByTier` rather than added as a column
 * here. The server enforces the cap, so a second hand-written table in the
 * client is a number that can disagree with the one being enforced — and it
 * did: T6b's first pass said 1 slot at Normal where the contract says 3.
 */
export function stallSlotsForRankTier(tier: number): number {
    return stallSlotsForTier(tier);
}

/** RP award baselines (doc 04). Bulletin RP rides the mission payload
 * (board-gen REWARD_TABLE in @singularity/pmd-contracts). */
export const RP_AWARDS = {
    /** Player-rescue job — the marquee co-op act. */
    playerRescue: 30,
    /** Dungeon first clear: 5 + DL ÷ 10. */
    firstClearBase: 5,
    firstClearDlDivisor: 10,
} as const;
