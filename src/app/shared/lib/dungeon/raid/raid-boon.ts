import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { BALANCE } from '../../../config/balance.config';
import { raidBoonApplies, raidBoonLevel } from '../../../config/raid-config';
import { getDefaultMoveset } from '../turn-system/entity-stats-factory';

/**
 * The Summit's Boon (doc 18 §4) — what a raid entrant actually is, in one
 * place.
 *
 * A weekly raid does not scale to the party: mobs ramp 60→68 and the boss
 * sits at 78, which is the endgame calibrated for a player around dungeon
 * 80 — while the mode is OFFERED from the first clear of the game, roughly
 * 57 levels above the player's head. Measured (doc 18 §1), a level-20
 * player is worth 8% of a raid member, and because boss HP is set by body
 * count rather than contribution, inviting them makes the fight 38% HARDER
 * for the veteran who came to carry them. The mode punished its own social
 * design.
 *
 * The fix is one-directional and on the PLAYER side: inside a raid only,
 * each member's team is CONSTRUCTED at a raised level. The enemy side is
 * untouched — same mobs, same boss, same HP curve, same enrage phase — so
 * nothing new has to be replicated, agreed on, or arbitrated (doc 18 §4
 * "Determinism story"). A boon'd player is still five levels under the mob
 * band and twenty-three under the boss: the felt difficulty is "punching
 * above your weight, and you know it", and what fills the remaining gap is
 * everything a veteran EARNED rather than levelled — held items, IQ skills,
 * a bag deep enough for Reviver Seeds, move choice.
 *
 * Mirrors `dojo/level-sync.ts` deliberately, including the reason that
 * module exists: the rule lives here rather than inside `dungeon.scene` so
 * the party that walks into the raid and any preview of it are computed by
 * the same function. Two differences from level sync are the whole point of
 * this one:
 * - it only ever raises (level sync only ever caps), and
 * - it DOES lend a moveset. Level sync deliberately keeps the player's own
 *   four moves, because what the mat measures is the build you made. A raid
 *   boon must lend them: doc 18 §4's contribution arithmetic assumes
 *   comparable move base power, and a level-55 statline swinging four
 *   40-BP level-20 moves lands back under the break-even the floor was
 *   derived from. "Ship both halves or neither."
 *
 * Nothing here is persisted. A boon'd entrant is a COPY, exactly like a pit
 * or dojo one, and `persistLeader` is gated for it — see
 * `BALANCE.raidBoonWritesProgression`.
 */
export interface RaidBoonRow {
    /** Roster id of the member this copy is made from. */
    rosterId: string;
    species: string;
    dexNo: number;
    /** The level on the saved roster entry. Never written to by a raid. */
    ownLevel: number;
    /** The level the copy fights at — never below `ownLevel`. */
    fightLevel: number;
    /** The boon raised this member (false = a veteran, fighting as themselves). */
    boonApplied: boolean;
    /** The boon is lending this member a moveset it does not really know. */
    movesLent: boolean;
}

/** What the boon will do to one roster member. */
export function raidBoonRow(entry: PmdRosterEntry): RaidBoonRow {
    const boonApplied = raidBoonApplies(entry.level);
    return {
        rosterId: entry.id,
        species: entry.species,
        dexNo: entry.dexNo,
        ownLevel: entry.level,
        fightLevel: raidBoonLevel(entry.level),
        boonApplied,
        movesLent: boonApplied && BALANCE.raidBoonLendsMoveset,
    };
}

/** The same thing for a whole party, in party order (leader first). */
export function previewRaidBoon(party: readonly PmdRosterEntry[]): RaidBoonRow[] {
    return party.map(raidBoonRow);
}

/** Does the boon raise anybody in this preview at all? */
export function anyBoonApplied(rows: readonly RaidBoonRow[]): boolean {
    return rows.some(row => row.boonApplied);
}

/**
 * The entrant itself: a plain COPY of the roster entry (never the frozen
 * RxDB doc) carrying the row's level and, when the boon raised it, the
 * moveset it would know there.
 *
 * This is where doc 18 §4's "exactly two construction sites" are reached.
 * The copy's `level` is what the scene hands to `createEntityStats` for the
 * leader and every ally, and `getDefaultMoveset` is called right here at the
 * same number — so the statline and the kit can never be resolved at two
 * different levels, which is the one way this mechanism could go wrong
 * quietly.
 *
 * A member the boon did not raise is returned unchanged except for `pp`
 * (every entrant enters rested): they are not borrowing anything, so
 * re-deriving their moveset would silently throw away the four moves they
 * chose — the exact bug level sync was fixed for on 2026-09-12.
 *
 * `xp: 0` on a boon'd copy for the reason the dojo's capped copy does it:
 * the copy enters with no XP banked toward a level it does not really hold.
 * In-run levelling then works normally from the boon level (and xpYield's
 * receiver term is the boon level too, which damps the under-levelled
 * catch-up bonus from ~2.7× to ~1.3× — doc 18 §4 "XP", for free). None of
 * it is written back.
 */
export async function entrantFromBoonRow(
    entry: PmdRosterEntry,
    row: RaidBoonRow,
): Promise<PmdRosterEntry> {
    if (!row.boonApplied) return { ...entry, pp: undefined };
    return {
        ...entry,
        level: row.fightLevel,
        xp: 0,
        pp: undefined,
        moves: row.movesLent
            ? await getDefaultMoveset(entry.species, row.fightLevel)
            : [...entry.moves],
    };
}

/** Roster entry → raid entrant, in one step. */
export async function applyRaidBoon(entry: PmdRosterEntry): Promise<PmdRosterEntry> {
    return entrantFromBoonRow(entry, raidBoonRow(entry));
}
