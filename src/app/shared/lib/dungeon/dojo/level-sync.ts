import type { PmdRosterEntry } from '../../../../core/services/database/database.service';

/**
 * Level sync (doc 25 §5.1) — what a dojo entrant actually is, in one place.
 *
 * A bout fights COPIES, and level sync is a **temporary level cap and
 * nothing else**: a copy over the cap drops to it, and everything the
 * player built — the four moves it knows, its IQ, its held item — comes
 * with it. It used to re-derive the moveset from the species learnset at
 * the cap, which silently threw away the moves the player chose (playtest,
 * 2026-09-12: "it's changing the movesets I have"). The owner's call was
 * that the effort put into a build is what the mat should measure, so the
 * derivation is gone: what is capped is the LEVEL, which is the number the
 * damage calc and `createEntityStats` take as a plain input.
 *
 * `levelCap: null` means no sync at all (the open mat — see
 * `DungeonRunService.dojoUnrestricted`), and is the same code path with
 * nothing to clamp.
 *
 * The rule lives here rather than in dungeon.scene so the briefing a player
 * reads BEFORE the bout and the party that walks onto the mat are computed
 * by the same function. A preview that can drift from the thing it previews
 * is worse than no preview: it teaches a rule the game then breaks.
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
    /**
     * The moves the copy fights with — ALWAYS the player's own. Kept on the
     * row (rather than read off the entry by the UI) because it is the
     * promise this module makes: level sync never rewrites a moveset.
     */
    moves: readonly string[];
    /** The copy fights below its real level. */
    levelSynced: boolean;
}

/**
 * What level sync will do to one roster member under `levelCap`
 * (`null` = no cap, the open mat).
 */
export function levelSyncRow(entry: PmdRosterEntry, levelCap: number | null): LevelSyncRow {
    const synced = levelCap !== null && entry.level > levelCap;
    return {
        rosterId: entry.id,
        species: entry.species,
        dexNo: entry.dexNo,
        ownLevel: entry.level,
        fightLevel: synced ? levelCap : entry.level,
        moves: [...entry.moves],
        levelSynced: synced,
    };
}

/** The same thing for a whole party, in party order (leader first). */
export function previewLevelSync(
    party: readonly PmdRosterEntry[],
    levelCap: number | null,
): LevelSyncRow[] {
    return party.map(entry => levelSyncRow(entry, levelCap));
}

/** Does any member of this preview get capped at all? */
export function anySynced(rows: readonly LevelSyncRow[]): boolean {
    return rows.some(row => row.levelSynced);
}

/**
 * The entrant itself: a plain COPY of the roster entry (never the frozen
 * RxDB doc), carrying the row's level and the player's own moves. PP is
 * dropped so the copy enters rested, and a capped copy enters with no XP
 * banked toward a level it is not allowed to reach. The saved entry is
 * untouched — `persistLeader` is gated off in dojo mode, and the copy is
 * thrown away at the door.
 */
export function entrantFromSyncRow(entry: PmdRosterEntry, row: LevelSyncRow): PmdRosterEntry {
    if (!row.levelSynced) return { ...entry, pp: undefined, moves: [...row.moves] };
    return {
        ...entry,
        level: row.fightLevel,
        xp: 0,
        pp: undefined,
        moves: [...row.moves],
    };
}

/** Roster entry → dojo entrant, in one step. */
export function applyLevelSync(entry: PmdRosterEntry, levelCap: number | null): PmdRosterEntry {
    return entrantFromSyncRow(entry, levelSyncRow(entry, levelCap));
}
