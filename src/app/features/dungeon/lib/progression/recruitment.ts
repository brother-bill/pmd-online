/**
 * Recruitment math (design doc 03 §2/§3; EoS rates from docs/faq/recruitment.txt).
 * Pure functions; probabilities 0..1.
 *
 * NETCODE (doc 10): recruitment is OWNER-AUTHORITATIVE, not shared state. A wild
 * recruit joins the KILLER's own private roster, and `tryWildRecruit` only runs
 * for the local player's KO, on the KO'ing player's own client: through
 * `defeatEntity` for a KO its own engine resolved, and through
 * `settleOwnOrderedKill` for one the floor host resolved and ordered back (a
 * non-host's strike, the host's own throw; doc 55 §4.4). The floor host never
 * rolls for a teammate's KO. The gameplayRng draw is part of that client's own
 * post-generation stream (which already diverges per-client — enemy combat is
 * host-resolved and replicated, so puppets don't roll). No `recruited` protocol
 * event is needed and none should be added: broadcasting a private roster
 * mutation would be wrong. Keep the roll on gameplayRng so solo seeded runs
 * (rescue reproducibility, goldens) stay deterministic.
 *
 * The BOSS offer is the exception: it is rolled once per run, at the
 * clear, and the whole party sees the boss move (or not). That roll is
 * `bossRecruitRoll` — a pure hash of the shared run seed, never the gameplay
 * stream and never `Math.random` — so every client draws the same number.
 * A shiny boss asks with no roll, on a first clear too (doc 03 §2).
 */
import { hashString } from '@singularity/pmd-contracts';
import { unitHash } from '../../../../shared/lib/util/rng';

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

/**
 * The bonuses a recruit roll adds on top of the species' base rate. Every
 * field is a fraction (0.05 = +5 percentage points) and they simply add.
 */
export interface RecruitModifiers {
    /** Team-rank bonus, `RANK_TIERS[].recruitBonus`: 0 at Normal up to 0.05 at Master (doc 04). */
    rankBonus?: number;
    /**
     * The LEADER's held item, `held.recruitBonus` in the item registry. One
     * item, counted once: today only the Friend Bow carries one (+0.10).
     * Callers read it off the leader when they roll, never from a value cached
     * when the item was given (a cached copy counted the bow twice).
     */
    itemBonus?: number;
    /** Leader IQ bonus — Fast Friend +0.05 (doc 16). Wild rolls only. */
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
 * Resolve a species' base recruit data. Uses the authored EoS table (every
 * gen 1-4 species but Arceus, which Explorers of Sky lacks) when present;
 * otherwise a BST/evolution-stage band that mirrors the EoS distribution
 * (BST ≤ 320 8.2%, ≤ 420 6%, ≤ 500 4%, ≤ 540 0.5%, above that -6%; an evolved
 * form takes 10 points off, so every evolved fallback starts negative and
 * needs boosts) — so gen 5+ mons stay on the same curve.
 *
 * There is no legendary case: a gen 5+ legendary or mythical, and Arceus,
 * take the BST band like anyone else (-6% at BST 541 and above).
 * `odds-claims.spec.ts` pins it.
 */
export function recruitBase(
    speciesId: string,
    bst: number,
    table: Record<string, PMDRecruitData>,
    opts: { hasPrevo?: boolean } = {},
): PMDRecruitData {
    const eos = table[speciesId];
    if (eos) return eos;
    let base = bst <= 320 ? 0.082 : bst <= 420 ? 0.06 : bst <= 500 ? 0.04 : bst <= 540 ? 0.005 : -0.06;
    if (opts.hasPrevo) base -= 0.1; // evolved forms need boosts, like the EoS negatives
    return { baseRate: base, boostable: true };
}

/**
 * Wild recruitment chance when the team leader lands the KO (doc 03 §3).
 * EoS model, all additive:
 *
 *   base(species) + level band + rank + held item + Fast Friend
 *
 * clamped to [0,1], so negative-base (evolved) mons only recruit once the
 * bonuses push the sum positive. Fixed mons always join; a non-boostable
 * legendary keeps its base rate and ignores every bonus. The coat never moves
 * this number, and a shiny never uses it: `tryWildRecruit` skips the
 * comparison for a shiny, which always asks (owner, 2026-12-06, #5810).
 *
 * Best case today: Lv 99 (+0.245) + Master rank (+0.05) + Friend Bow (+0.10)
 * + Fast Friend (+0.05) = +0.445 on top of the base rate.
 */
export function wildRecruitChance(
    speciesId: string,
    bst: number,
    leaderLevel: number,
    table: Record<string, PMDRecruitData>,
    opts: { hasPrevo?: boolean } = {},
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
        (mods.itemBonus ?? 0) +
        (mods.iqBonus ?? 0);
    return Math.max(0, Math.min(1, chance));
}

/**
 * Which knockouts of a wild Pokémon roll the recruit chance (doc 03 §3).
 * The wiki's Recruiting topic writes its rule line from this table, and
 * `recruit-knockouts.spec.ts` plays every row through the real
 * `TurnEngine` (a real strike, the thrown-item, trap and status-tick
 * faints) and fails when the engine and a row disagree, so the page
 * cannot drift from the game (owner 2026-12-19).
 *
 * The rule is the leader's finishing blow, whatever it was. A foe that
 * only ever took regular attacks recruits like any other: there is no
 * "a move must have hit it" condition, and Explorers of Sky has none
 * either. Its `RecruitCheck` (pret/pmd-sky, `src/dungeon_recruitment.c`)
 * asks for the leader's blow, the foe beside the leader and in sight, and
 * the rate roll; Bulbapedia's "Recruitment" lists the same. The EoS rule
 * about regular attacks is EXP: a foe no move hit pays half
 * (`monster::exp_yield`), which this game keeps as
 * `BALANCE.regularOnlyExpScale`.
 */
export const RECRUIT_KNOCKOUTS = [
    { blow: 'leader-move', recruits: true },
    { blow: 'leader-thrown-item', recruits: true },
    { blow: 'leader-regular-attacks-only', recruits: true },
    { blow: 'partner', recruits: false },
    { blow: 'status', recruits: false },
    { blow: 'trap', recruits: false },
] as const satisfies readonly { blow: string; recruits: boolean }[];

export type RecruitKnockout = (typeof RECRUIT_KNOCKOUTS)[number]['blow'];

/**
 * Boss recruitment on revisit (doc 03 §2): 20% base + rank + the leader's
 * held item, hard cap 40%. No level band, and the boss roll passes no IQ
 * bonus, so today's best is 0.20 + 0.05 + 0.10 = 35%. A shiny boss never
 * rolls: it always asks, on a first clear too.
 */
export function bossRecruitChance(mods: RecruitModifiers = {}): number {
    return Math.min(
        0.4,
        0.2 +
            (mods.rankBonus ?? 0) +
            (mods.itemBonus ?? 0) +
            (mods.iqBonus ?? 0),
    );
}

/**
 * The boss revisit roll (doc 03 §2), in [0, 1): a hash of the run seed and
 * the dungeon, so every member of a party draws the SAME number with no
 * message sent — the run seed is what the run-start broadcast already
 * carried. The boss offers itself when the roll is under
 * `bossRecruitChance`.
 *
 * Not `gameplayRng`: by the clear every client has spent a different number
 * of draws from it (doc 55 §1.2). Not `Math.random`: two peers disagreed
 * about whether the boss joined (#1958). Solo, the run seed is a fresh
 * random one, so the odds are exactly the old `Math.random` odds.
 *
 * The threshold stays each player's own — rank and the leader's held item
 * are personal, and the boss joins each player's private roster. With one
 * shared roll the outcomes are nested: whoever is offered the boss, everyone
 * with at least their chance is offered it too.
 */
export function bossRecruitRoll(runSeed: number, dungeonId: string): number {
    return unitHash(runSeed, hashString(`boss-recruit:${dungeonId}`));
}

/**
 * Is the boss offer open to this player, once the shared roll (or a
 * shiny coat) has said the boss asks? (owner, 2026-12-20, #7036; doc 03 §2.)
 *
 * Solo, always: a boss asks even when the player already has one of its
 * species, in either coat. In a party, a member who already has a boss of
 * that species (`SaveService.hasBossRecruit`, which counts raid and Pit
 * prizes too) is passed over, and the members without one are asked. The
 * roll itself stays shared; only who is asked differs per client.
 */
export function bossOfferOpen(opts: { owned: boolean; inParty: boolean }): boolean {
    return !(opts.owned && opts.inParty);
}
