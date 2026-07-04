/**
 * Recruitment math (design doc 03 §2/§3). Pure functions; probabilities 0..1.
 */

export interface RecruitModifiers {
    /** Team-rank recruit bonus, 0..0.05 (doc 04). */
    rankBonus?: number;
    /** +0.10 when the leader holds a Friend Bow (doc 06). */
    friendBowBonus?: number;
}

/** BST-band base chance for wild recruits: ≤300 → 12%, ≤420 → 8%, ≤540 → 4%. */
export function wildRecruitBase(bst: number): number {
    if (bst <= 300) return 0.12;
    if (bst <= 420) return 0.08;
    if (bst <= 540) return 0.04;
    return 0.02; // above the guardrail (rare high-DL spawns)
}

/**
 * Wild recruitment chance when the team leader lands the KO (doc 03 §3).
 * Level bonus: +0.1% per leader level over the enemy, capped at +5%.
 */
export function wildRecruitChance(
    bst: number,
    leaderLevel: number,
    enemyLevel: number,
    mods: RecruitModifiers = {},
): number {
    const levelBonus = Math.min(0.05, Math.max(0, (leaderLevel - enemyLevel) * 0.001));
    return wildRecruitBase(bst) + levelBonus + (mods.rankBonus ?? 0) + (mods.friendBowBonus ?? 0);
}

/** Boss recruitment on revisit (doc 03 §2): 20% base, hard cap 40%. */
export function bossRecruitChance(mods: RecruitModifiers = {}): number {
    return Math.min(0.4, 0.2 + (mods.rankBonus ?? 0) + (mods.friendBowBonus ?? 0));
}
