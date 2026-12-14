import type { PmdPitPartyMember, PmdRosterEntry } from '../../../../core/services/database/database.service';
import { PIT_ENTRY_LEVEL } from '../../../../shared/config/pit-config';
import { normalizeMoveLinks } from './move-links';

/**
 * Run-scoped copies of a roster member, and the move links they carry
 * (doc 30 §1.6; owner 2026-12-04).
 *
 * Some runs do not fight with the roster entry itself but with a COPY that
 * is thrown away at the door: the Pit's level-5 copy, the dojo's level-capped
 * entrant, a first-clear-capped body. Link flags are one boolean per GAP in
 * a moveset, so they only mean something against the moves they were made
 * on. That decides what a copy may carry:
 *
 * - A copy whose moveset differs from the roster's (the Pit rebuilds it from
 *   the species learnset at its entry level) starts with NO links. The
 *   roster's flags would chain moves the player never linked.
 * - A copy that keeps the player's own moves (the dojo's level sync, the
 *   first-clear cap) keeps the player's links, since they are still the
 *   links on those same moves.
 *
 * A Link Box used during the run links the COPY's moves at the normal
 * in-dungeon cost. Those links live on the copy (the turn engine, then the
 * parked Pit snapshot) and end with it. Nothing writes a copy back to the
 * roster (`persistLeader` is gated for the Pit and the dojo), so when the
 * run ends the roster's own links are simply there again, untouched (owner
 * 2026-12-04: restore, do not make the player re-link).
 *
 * The one thing that does reach the roster from a Pit copy is a TM's move,
 * and only by the roster member's own keep-4 rule, asked before the disc
 * is spent (`DungeonScene.stageRosterTeach`, player report 2026-12-05): the
 * copy is never written over the member.
 */

/** Two movesets are the same when they hold the same moves in the same slots. */
function sameMoves(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((move, i) => move === b[i]);
}

/**
 * The links a run copy starts with: the roster's, when the copy fights with
 * the roster's own moves, and none at all when its moveset was rebuilt.
 */
export function runCopyMoveLinks(
    entry: Pick<PmdRosterEntry, 'moves' | 'moveLinks'>,
    copyMoves: readonly string[],
): boolean[] {
    return normalizeMoveLinks(
        copyMoves,
        sameMoves(entry.moves, copyMoves) ? entry.moveLinks : undefined,
    );
}

/**
 * The Pit's copy of a roster entry (pit-config): level `PIT_ENTRY_LEVEL`,
 * no XP, full PP and a fresh moveset for that level, with links per
 * `runCopyMoveLinks`. The held item rides along (items are real in the Pit).
 * The copy shares the roster id so faint-cascade bookkeeping works, but
 * nothing ever writes it back (a TM's move aside, above).
 *
 * A parked Pit run (`parked`, the quicksave's snapshot of this member)
 * resumes its copy where it left off: its level, XP, moves and the links
 * made on them during the run. Never the roster's links, which belong to a
 * different moveset; a snapshot from before links were parked resumes with
 * none.
 */
export async function pitCopyOf(
    entry: PmdRosterEntry,
    parked: PmdPitPartyMember | undefined,
    defaultMoveset: (species: string, level: number) => Promise<string[]>,
    /** The copy's level: the Pit's, or a seeded run's (`seededCopyOf`). */
    level = PIT_ENTRY_LEVEL,
): Promise<PmdRosterEntry> {
    if (parked) {
        const moves = [...parked.moves];
        return {
            ...entry,
            level: parked.level,
            xp: parked.xp,
            pp: undefined,
            moves,
            moveLinks: normalizeMoveLinks(moves, parked.moveLinks),
            heldItem: parked.heldItem ?? null,
        };
    }
    const moves = await defaultMoveset(entry.species, level);
    return {
        ...entry,
        level,
        xp: 0,
        pp: undefined,
        moves,
        moveLinks: runCopyMoveLinks(entry, moves),
    };
}
