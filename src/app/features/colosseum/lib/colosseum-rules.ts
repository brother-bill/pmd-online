/**
 * The rules a bout is fought by (doc 64 §11.7). A sealed bout is replayed
 * from its seed, by a reload and by the settle, so a combat change that
 * would play it to another end gets a number here: the bout keeps the
 * number it was sealed under (`ArmyBoutRecord.rules`), and only bouts
 * sealed from then on fight by the new one.
 *
 * - **1**: every bout sealed before 2026-12-31, which carries no number.
 * - **2** (owner 2026-12-31): two-turn moves as in the dungeon (doc 83
 *   §3.8). A fighter with extra speed keeps its charge through its extra
 *   steps, where the first of them threw it away; one that cannot act on its
 *   turn loses it; and a move shut since it charged does not go off.
 * - **3** (2027-01-01): a strike has one type. Before, a few moves were
 *   rolled as one type and read on the type chart, or by an absorbing
 *   ability, as another: a Tauros breed's Raging Bull, Revelation Dance,
 *   Normalize's and Ion Deluge's hold on the variable-power moves, Liquid
 *   Voice and Galvanize. And a move the calculator has no data for (Cut,
 *   Hold Back, Burn Up, V-create) has its power, where each hit dealt 1.
 *   Steel Roller, Poltergeist, Synchronoise and Sky Drop fail where their
 *   condition is not met, and nobody chooses one there (doc 83 §3.18); they
 *   hit for 1. A bout sealed before keeps both types and the 1
 *   (`DungeonEntity.oldMoveTypes`).
 *
 * `simVersion` cannot tell them apart: its probe fields no such move, and
 * moving it would call off every open run.
 */
export type ColosseumRules = 1 | 2 | 3;

/** What a bout sealed today is fought by. */
export const COLOSSEUM_RULES: ColosseumRules = 3;

/** A bout, or a bank, from before the number was written. */
const UNNUMBERED: ColosseumRules = 1;

export function isColosseumRules(v: unknown): v is ColosseumRules {
    return v === 1 || v === 2 || v === 3;
}

/** The rules a sealed bout or a bank was made under. */
export function rulesOf(made: { readonly rules?: ColosseumRules }): ColosseumRules {
    return made.rules ?? UNNUMBERED;
}
