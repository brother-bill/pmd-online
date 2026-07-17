/**
 * Recruitment math (design doc 03 §2/§3; EoS rates from docs/faq/recruitment.txt).
 * Pure functions; probabilities 0..1.
 *
 * NETCODE (doc 10): recruitment is OWNER-AUTHORITATIVE, not shared state. A wild
 * recruit joins the KILLER's own private roster, and `tryWildRecruit` only runs
 * for the local player's KO. The gameplayRng draw is part of that client's own
 * post-generation stream (which already diverges per-client — enemy combat is
 * host-resolved and replicated, so puppets don't roll). No `recruited` protocol
 * event is needed and none should be added: broadcasting a private roster
 * mutation would be wrong. Keep the roll on gameplayRng so solo seeded runs
 * (rescue reproducibility, goldens) stay deterministic.
 */

/** Per-species EoS recruit data (generated from the FAQ table). */
export interface PMDRecruitData {
    /** Base recruit rate as a SIGNED fraction (evolved forms are negative). */
    baseRate: number;
    /** First-recruit "answer Yes to the quiz" doubled rate, if any. */
    doubledRate?: number;
    /** false for legendaries whose rate can't be raised by items/level. */
    boostable: boolean;
    /** true for "will always join your team" (100%) mons. */
    fixed?: boolean;
}

export interface RecruitModifiers {
    /** Team-rank recruit bonus, 0..0.05 (doc 04). */
    rankBonus?: number;
    /** +0.05 when the leader holds a Friend Bow (EoS). */
    friendBowBonus?: number;
    /** Held recruit-item bonus — Amber Tear +0.15, Golden Mask +0.201, type Treasure +0.20. */
    itemBonus?: number;
    /** Leader IQ recruit bonus — Fast Friend +0.05 (doc 16). */
    iqBonus?: number;
}

/**
 * EoS leader-level bands (additive): L1-29 +0, 30-39 +5%, 40-49 +7.5%,
 * 50-98 +12.5%, 99-100 +24.5%.
 */
export function recruitLevelBand(leaderLevel: number): number {
    if (leaderLevel >= 99) return 0.245;
    if (leaderLevel >= 50) return 0.125;
    if (leaderLevel >= 40) return 0.075;
    if (leaderLevel >= 30) return 0.05;
    return 0;
}

/**
 * Resolve a species' base recruit data. Uses the authored EoS table (gen 1-4)
 * when present; otherwise a BST/evolution-stage band that mirrors the EoS
 * distribution (unevolved ≈ 8.2%, evolved forms go negative and need boosts,
 * legendaries low-but-boostable) — so gen 5+ mons stay on the same curve.
 */
export function recruitBase(
    speciesId: string,
    bst: number,
    table: Record<string, PMDRecruitData>,
    opts: { isLegendary?: boolean; hasPrevo?: boolean } = {},
): PMDRecruitData {
    const eos = table[speciesId];
    if (eos) return eos;
    if (opts.isLegendary) return { baseRate: 0.02, boostable: true };
    let base = bst <= 320 ? 0.082 : bst <= 420 ? 0.06 : bst <= 500 ? 0.04 : bst <= 540 ? 0.005 : -0.06;
    if (opts.hasPrevo) base -= 0.1; // evolved forms need boosts, like the EoS negatives
    return { baseRate: base, boostable: true };
}

/**
 * Wild recruitment chance when the team leader lands the KO (doc 03 §3).
 * EoS model: base(species) + level band, plus rank/Friend-Bow/item bonuses when
 * the species is boostable. Fixed mons always join; the result is clamped to
 * [0,1] so negative-base mons only recruit once boosts push the sum positive.
 */
export function wildRecruitChance(
    speciesId: string,
    bst: number,
    leaderLevel: number,
    table: Record<string, PMDRecruitData>,
    opts: { isLegendary?: boolean; hasPrevo?: boolean } = {},
    mods: RecruitModifiers = {},
): number {
    const rec = recruitBase(speciesId, bst, table, opts);
    if (rec.fixed) return 1;
    // "Cannot be boosted" legendaries hold their fixed rate — neither the level
    // band nor items/rank apply.
    if (!rec.boostable) return Math.max(0, Math.min(1, rec.baseRate));
    const chance =
        rec.baseRate +
        recruitLevelBand(leaderLevel) +
        (mods.rankBonus ?? 0) +
        (mods.friendBowBonus ?? 0) +
        (mods.itemBonus ?? 0) +
        (mods.iqBonus ?? 0);
    return Math.max(0, Math.min(1, chance));
}

/** Boss recruitment on revisit (doc 03 §2): 20% base, hard cap 40%. */
export function bossRecruitChance(mods: RecruitModifiers = {}): number {
    return Math.min(
        0.4,
        0.2 +
            (mods.rankBonus ?? 0) +
            (mods.friendBowBonus ?? 0) +
            (mods.itemBonus ?? 0) +
            (mods.iqBonus ?? 0),
    );
}
