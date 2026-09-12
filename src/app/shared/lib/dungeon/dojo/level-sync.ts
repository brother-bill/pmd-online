import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { getDefaultMoveset } from '../turn-system/entity-stats-factory';

/**
 * Level sync (doc 25 §5.1) — what a dojo entrant actually is, in one place.
 *
 * A bout fights COPIES. Under the ruleset's cap a copy is you: same level,
 * same four moves. Over the cap the copy drops to the cap and fights with
 * the moveset its SPECIES knows at that level — which is the part players
 * were discovering by noticing their moves had changed mid-bout, because
 * nothing ever said it out loud (playtest, 2026-09-12).
 *
 * The derivation lives here rather than in dungeon.scene so the briefing a
 * player reads BEFORE the bout and the party that walks onto the mat are
 * computed by the same function. A preview that can drift from the thing it
 * previews is worse than no preview: it teaches a rule the game then breaks.
 *
 * NOTE on `movesDerived` vs `levelSynced`: today one implies the other (a
 * copy at or under the cap keeps its own moves; a capped copy never does).
 * They are separate fields because *whether* an over-cap copy should keep
 * its real moves is an open design question — doc 25 §5.1 says level sync is
 * a "temporary level cap; real moves and items retained", which this code
 * does not currently do. Whichever way that lands, the UI already says which
 * of the two happened instead of assuming.
 */
export interface LevelSyncRow {
    /** Roster id of the member this copy is made from. */
    rosterId: string;
    species: string;
    dexNo: number;
    /** The level on the saved roster entry. Never written to by a bout. */
    ownLevel: number;
    /** The level the copy fights at. */
    fightLevel: number;
    /** The four moves you taught it, in roster order. */
    ownMoves: readonly string[];
    /** The moves the copy actually fights with. */
    fightMoves: readonly string[];
    /** The copy fights below its real level. */
    levelSynced: boolean;
    /** `fightMoves` came from the species learnset, not from `ownMoves`. */
    movesDerived: boolean;
}

/**
 * What level sync will do to one roster member under `levelCap`. Async
 * because the derived moveset comes from the learnset data.
 */
export async function levelSyncRow(
    entry: PmdRosterEntry,
    levelCap: number,
): Promise<LevelSyncRow> {
    const synced = entry.level > levelCap;
    const base = {
        rosterId: entry.id,
        species: entry.species,
        dexNo: entry.dexNo,
        ownLevel: entry.level,
        ownMoves: [...entry.moves],
    };
    if (!synced) {
        return {
            ...base,
            fightLevel: entry.level,
            fightMoves: [...entry.moves],
            levelSynced: false,
            movesDerived: false,
        };
    }
    return {
        ...base,
        fightLevel: levelCap,
        fightMoves: await getDefaultMoveset(entry.species, levelCap),
        levelSynced: true,
        movesDerived: true,
    };
}

/** The same thing for a whole party, in party order (leader first). */
export function previewLevelSync(
    party: readonly PmdRosterEntry[],
    levelCap: number,
): Promise<LevelSyncRow[]> {
    return Promise.all(party.map(entry => levelSyncRow(entry, levelCap)));
}

/** Does any member of this preview get changed at all? */
export function anySynced(rows: readonly LevelSyncRow[]): boolean {
    return rows.some(row => row.levelSynced || row.movesDerived);
}

/**
 * The entrant itself: a plain COPY of the roster entry (never the frozen
 * RxDB doc), carrying the row's level and moves. PP is dropped so the copy
 * enters rested, and a capped copy enters with no XP banked toward a level
 * it is not allowed to reach. The saved entry is untouched — `persistLeader`
 * is gated off in dojo mode, and the copy is thrown away at the door.
 */
export function entrantFromSyncRow(entry: PmdRosterEntry, row: LevelSyncRow): PmdRosterEntry {
    if (!row.levelSynced && !row.movesDerived) {
        return { ...entry, pp: undefined, moves: [...row.fightMoves] };
    }
    return {
        ...entry,
        level: row.fightLevel,
        xp: 0,
        pp: undefined,
        moves: [...row.fightMoves],
    };
}

/** Roster entry → dojo entrant, in one step. */
export async function applyLevelSync(
    entry: PmdRosterEntry,
    levelCap: number,
): Promise<PmdRosterEntry> {
    return entrantFromSyncRow(entry, await levelSyncRow(entry, levelCap));
}
