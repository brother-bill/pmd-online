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
    /** One-time money paid on reaching the tier (items land with doc 06). */
    rewardMoney: number;
    /** Badge glyph until CDN badge sprites are audited (doc 04 asset plan). */
    badge: string;
}

export const RANK_TIERS: readonly RankTier[] = [
    { tier: 1, name: 'Normal', rpNeeded: 0, bagSlots: 16, storageCap: 64, recruitBonus: 0, rewardMoney: 0, badge: '⚪' },
    { tier: 2, name: 'Bronze', rpNeeded: 100, bagSlots: 20, storageCap: 96, recruitBonus: 0.005, rewardMoney: 500, badge: '🥉' },
    { tier: 3, name: 'Silver', rpNeeded: 300, bagSlots: 24, storageCap: 128, recruitBonus: 0.01, rewardMoney: 1000, badge: '🥈' },
    { tier: 4, name: 'Gold', rpNeeded: 800, bagSlots: 28, storageCap: 192, recruitBonus: 0.015, rewardMoney: 2000, badge: '🥇' },
    { tier: 5, name: 'Diamond', rpNeeded: 2000, bagSlots: 32, storageCap: 256, recruitBonus: 0.02, rewardMoney: 4000, badge: '💎' },
    { tier: 6, name: 'Super', rpNeeded: 4000, bagSlots: 36, storageCap: 320, recruitBonus: 0.025, rewardMoney: 6000, badge: '🌟' },
    { tier: 7, name: 'Ultra', rpNeeded: 7500, bagSlots: 40, storageCap: 384, recruitBonus: 0.03, rewardMoney: 10000, badge: '⚡' },
    { tier: 8, name: 'Hyper', rpNeeded: 12000, bagSlots: 44, storageCap: 448, recruitBonus: 0.04, rewardMoney: 15000, badge: '🔥' },
    { tier: 9, name: 'Master', rpNeeded: 20000, bagSlots: 48, storageCap: 512, recruitBonus: 0.05, rewardMoney: 25000, badge: '👑' },
    { tier: 10, name: 'Guildmaster', rpNeeded: 35000, bagSlots: 56, storageCap: 999, recruitBonus: 0.05, rewardMoney: 0, badge: '🏆' },
];

/** RP award baselines (doc 04). */
export const RP_AWARDS = {
    /** Bulletin mission: 10 × difficulty (1–5). */
    bulletinPerDifficulty: 10,
    /** Player-rescue job — the marquee co-op act. */
    playerRescue: 30,
    /** Dungeon first clear: 5 + DL ÷ 10. */
    firstClearBase: 5,
    firstClearDlDivisor: 10,
} as const;
