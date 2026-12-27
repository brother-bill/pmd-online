import type { PmdPitPartyMember, PmdRosterEntry } from '../../../../core/services/database/database.service';
import { PIT_ENTRY_LEVEL } from '../../../../shared/config/pit-config';
import { ownDexNo } from '../../../../shared/lib/roster/roster-dex-no';
import { MAX_MOVES } from '../../../../shared/types/pokemon';
import { normalizeMoveLinks } from './move-links';
import { readPitMovePick } from './pit-move-picks';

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
 * - A copy whose moveset differs from the roster's (the moves picked for it
 *   at the Pit's gate, or the species learnset at the entry level when the
 *   player's own moves are not all learnable by then) starts with NO links. The
 *   roster's flags would chain moves the player never linked.
 * - A copy that keeps the player's own moves (the dojo's level sync, the
 *   first-clear cap, a Pit copy whose moves are all learnable by its level)
 *   keeps the player's links, since they are still the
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

/** @pkmn's `toID`: the identity a move name is compared by. */
export function moveId(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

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
 * The moves a level-`level` copy may keep from the roster: the player's own
 * moveset, as it stands and in its slots, when the species could know EVERY
 * move in it by that level (`learnableBy`, the relearner's stock,
 * `relearnableMoves`); `null` otherwise, and the copy takes the level's
 * default (owner 2026-12-19, Discord "First Feedback Post": a species that
 * learns its whole list at level 1 was stuck with the last four rows of it).
 *
 * All or nothing, never a mix: one TM, egg or higher-level move and the whole
 * set falls back, so no copy fights with a move it could not know at the
 * door, and the set the player chose is never shuffled into a half-default
 * one. An empty moveset keeps nothing either.
 */
export async function keptPitMoves(
    entry: Pick<PmdRosterEntry, 'species' | 'moves'>,
    level: number,
    learnableBy: (species: string, level: number) => Promise<string[]>,
): Promise<string[] | null> {
    if (entry.moves.length === 0) return null;
    const learnable = new Set((await learnableBy(entry.species, level)).map(moveId));
    return entry.moves.every(move => learnable.has(moveId(move))) ? [...entry.moves] : null;
}

/**
 * The moves picked at the gate (doc 97 §4), in the slots they were picked
 * for, when the pick may be used: one to four moves, none twice, every one
 * of them in `learnable` (what the species could know by the copy's level).
 * `null` otherwise. All or nothing, like `keptPitMoves`: a Pokémon that
 * evolved past one picked move enters as if nothing was picked, never with
 * the rest of the pick topped up from somewhere else.
 */
export function pickedPitMoves(pick: readonly string[] | null, learnable: readonly string[]): string[] | null {
    if (!pick || pick.length === 0 || pick.length > MAX_MOVES) return null;
    const ids = pick.map(moveId);
    if (new Set(ids).size !== ids.length) return null;
    const known = new Set(learnable.map(moveId));
    return ids.every(id => known.has(id)) ? [...pick] : null;
}

/**
 * The Pit's copy of a roster entry (pit-config): level `PIT_ENTRY_LEVEL`,
 * no XP and full PP. When `learnableBy` is given, its moves are the ones the
 * player picked at the gate (`pickedPitMoves`), else the player's own when
 * the species could know them all at that level (`keptPitMoves`). Failing
 * both, they are the level's default moveset. Links per `runCopyMoveLinks`,
 * so kept moves keep their links. The held item rides along (items are real
 * in the Pit). The copy shares the roster id so faint-cascade bookkeeping
 * works, but nothing ever writes it back (a TM's move aside, above).
 *
 * A seeded run's copy (`seededCopyOf`) passes no `learnableBy`, so no pick
 * is even read: its daily starts every player's team on that level's
 * learnset (doc 87 §4.1).
 *
 * The pick is read here, not handed over by the gate, because a teammate
 * following a leader into the Pit never passes the gate: their own client
 * builds their copy here, from the pick on their own device.
 *
 * A parked Pit run (`parked`, the quicksave's snapshot of this member)
 * resumes its copy where it left off: its species, level, XP, moves and the
 * links made on them during the run. The species is the snapshot's too, so a
 * member that evolved in town since is still what it was in the run (owner
 * 2026-12-22: "the paused team plays exactly as it was"). Never the
 * roster's links, which belong to a different moveset; a snapshot from
 * before links were parked resumes with none. What it holds is the one thing
 * town can change: the scene reads the roster's slots into the snapshot first
 * (`handsAtResume`, `save/parked-hands.ts`).
 */
export async function pitCopyOf(
    entry: PmdRosterEntry,
    parked: PmdPitPartyMember | undefined,
    defaultMoveset: (species: string, level: number) => Promise<string[]>,
    /** The copy's level: the Pit's, or a seeded run's (`seededCopyOf`). */
    level = PIT_ENTRY_LEVEL,
    /** What the species could know by `level`; absent, the copy always takes the default. */
    learnableBy?: (species: string, level: number) => Promise<string[]>,
    /** The moves picked for this roster id at the gate, unchecked; asked only with `learnableBy`. */
    pickOf: (rosterId: string) => readonly string[] | null = rosterId => readPitMovePick(rosterId),
): Promise<PmdRosterEntry> {
    if (parked) {
        const moves = [...parked.moves];
        return {
            ...entry,
            species: parked.species,
            dexNo: ownDexNo(parked),
            level: parked.level,
            xp: parked.xp,
            pp: undefined,
            moves,
            moveLinks: normalizeMoveLinks(moves, parked.moveLinks),
            heldItem: parked.heldItem ?? null,
        };
    }
    const pick = learnableBy ? pickOf(entry.id) : null;
    const picked = learnableBy && pick ? pickedPitMoves(pick, await learnableBy(entry.species, level)) : null;
    const kept = learnableBy && !picked ? await keptPitMoves(entry, level, learnableBy) : null;
    const moves = picked ?? kept ?? (await defaultMoveset(entry.species, level));
    return {
        ...entry,
        level,
        xp: 0,
        pp: undefined,
        moves,
        moveLinks: runCopyMoveLinks(entry, moves),
    };
}

/**
 * The roster rows a paused Pit run is resumed on, leader first, as its
 * quicksave lists them (`snapshotPitParty`): the run's own members, wherever
 * the town has put them since (owner 2026-12-22). Reading the town's leader
 * and party instead turned a paused Frosmoth into the Bulbasaur leading in
 * town, at level 5, and the next quicksave kept it (player report
 * 2026-12-14).
 *
 * `partySlot` is the member's place in the RUN. These are plain copies for
 * `pitCopyOf`, and nothing writes them back.
 *
 * A member no longer on the roster (released, or moved to another game) is
 * rebuilt from the snapshot alone: it plays the run out, and has no row for
 * anything to be written to.
 */
export function pausedPitTeam(
    parked: readonly PmdPitPartyMember[],
    roster: readonly PmdRosterEntry[],
): PmdRosterEntry[] {
    return parked.map((member, partySlot) => {
        const own = roster.find(row => row.id === member.rosterId);
        if (own) return { ...own, partySlot };
        return {
            id: member.rosterId,
            species: member.species,
            dexNo: ownDexNo(member),
            level: member.level,
            xp: member.xp,
            moves: [...member.moves],
            heldItem: member.heldItem ?? null,
            partySlot,
            isBossRecruit: false,
            recruitedAt: '1970-01-01T00:00:00.000Z',
        };
    });
}
