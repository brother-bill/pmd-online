import { MAX_MOVES } from '../../../../shared/types/pokemon';
import { isRecord } from '../../../../shared/lib/util/is-record';

/**
 * The moves a player picked at the gate for each Pokémon's Pit copy (doc 97
 * §4), remembered on this device like the gate's other preferences
 * (`gate-prefs.ts`), never in the save. One record: roster id to one to four
 * move names, in the slots they were picked for.
 *
 * Every read and write is guarded, so a private window or blocked storage
 * reads as no pick. This file only remembers: whether a pick may be used is
 * `pickedPitMoves` (`run-copy.ts`), asked again on every entry, because the
 * Pokémon can have evolved since.
 */
const PIT_MOVE_PICKS_KEY = 'pmd:pit-move-picks';

/** A stored pick, or null when it is not one to four move names. */
function parsePick(value: unknown): string[] | null {
    if (!Array.isArray(value) || value.length === 0 || value.length > MAX_MOVES) return null;
    const names = value.filter((move): move is string => typeof move === 'string' && move.trim() !== '');
    return names.length === value.length ? names : null;
}

/** Every well-formed pick on this device; a malformed one is left out, the rest stand. */
function readAll(storage: Pick<Storage, 'getItem'> | null): Map<string, string[]> {
    const picks = new Map<string, string[]>();
    try {
        const stored: unknown = JSON.parse(storage?.getItem(PIT_MOVE_PICKS_KEY) ?? 'null');
        if (!isRecord(stored)) return picks;
        for (const [rosterId, value] of Object.entries(stored)) {
            const pick = parsePick(value);
            if (pick) picks.set(rosterId, pick);
        }
    } catch {
        /* blocked or unreadable: no picks */
    }
    return picks;
}

function writeAll(picks: ReadonlyMap<string, readonly string[]>, storage: Pick<Storage, 'setItem'> | null): void {
    try {
        storage?.setItem(PIT_MOVE_PICKS_KEY, JSON.stringify(Object.fromEntries(picks)));
    } catch {
        /* not remembered; the copy enters by the rule for no pick */
    }
}

/** The moves picked for this Pokémon on this device, as stored: unchecked, or null when there is no pick. */
export function readPitMovePick(
    rosterId: string,
    storage: Pick<Storage, 'getItem'> | null = safeStorage(),
): string[] | null {
    return readAll(storage).get(rosterId) ?? null;
}

/**
 * Remember one Pokémon's pick. `rosterIds` is the WHOLE roster, not the
 * party: a pick for anyone outside it is dropped here, so the record never
 * outgrows the roster. Anything but one to four names clears the pick.
 */
export function writePitMovePick(
    rosterId: string,
    moves: readonly string[],
    rosterIds: Iterable<string>,
    storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage(),
): void {
    const onRoster = new Set(rosterIds);
    const picks = new Map([...readAll(storage)].filter(([id]) => onRoster.has(id)));
    const pick = parsePick(moves);
    if (pick) picks.set(rosterId, pick);
    else picks.delete(rosterId);
    writeAll(picks, storage);
}

/** Forget one Pokémon's pick: its copy enters by the rule for no pick again. */
export function clearPitMovePick(
    rosterId: string,
    storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage(),
): void {
    const picks = readAll(storage);
    if (picks.delete(rosterId)) writeAll(picks, storage);
}

function safeStorage(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
}
