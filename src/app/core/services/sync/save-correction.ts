import type { PmdSaveBlob, SaveClamp } from '@singularity/pmd-contracts';
import { getItemDef } from '../../../shared/config/item-registry';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * The values `PUT /pmd/save` clamped in a save this device pushed
 * (`SaveResponse.adjusted`), kept until the player has been told.
 *
 * The client adopts the stored save at once (`SyncService`), and that can
 * reload the page (a save replaced under a running scene,
 * `reloadIfRestoredInPlay`), so the list is parked in localStorage first:
 * the "some values were corrected" notice is shown after the reload, and a
 * second clamped push before the player has read it adds to the same list.
 * The player-notices feature shows it and clears it when it is closed.
 */
export const SAVE_CORRECTION_KEY = 'pmd:save-correction';

/** At most this many clamps are kept; a save with more than this is told the first ones. */
export const SAVE_CORRECTION_MAX_CLAMPS = 50;

/**
 * One corrected value, as the notice reads it: the server's clamp, and the
 * name of what it was about (a Pokémon's nickname or species for a
 * `roster.N…` path, an item's name for a `bag.N…` or `storage.N…` one),
 * looked up in the save as pushed, because after the adoption the index
 * may name another row. Null when the path names no row.
 */
export interface SaveCorrectionEntry extends SaveClamp {
    readonly subject: string | null;
}

/** The corrections waiting to be told, and the account whose save they were made to. */
export interface SaveCorrection {
    readonly userId: number;
    readonly clamps: readonly SaveCorrectionEntry[];
}

/** `clamps` with the subject each one names in `sent`, the save as it was pushed. */
export function correctionEntries(clamps: readonly SaveClamp[], sent: PmdSaveBlob): SaveCorrectionEntry[] {
    return clamps.map(clamp => ({ ...clamp, subject: subjectOf(clamp.path, sent) }));
}

function subjectOf(path: string, sent: PmdSaveBlob): string | null {
    const [list, index] = path.split('.');
    const row = Number(index);
    if (!Number.isInteger(row) || row < 0) return null;
    if (list === 'roster') {
        const entry = sent.roster[row];
        return entry ? entry.nickname || entry.species : null;
    }
    if (list === 'bag' || list === 'storage') {
        const item = (list === 'bag' ? sent.bag : sent.storage)[row];
        return item ? (getItemDef(item.itemId)?.name ?? item.itemId) : null;
    }
    return null;
}

/**
 * Add `entries` to what is waiting for `userId`. Another account's waiting
 * list is replaced: it was about a save this device no longer plays as that
 * account, and its owner is told nothing by this one.
 */
export function mergeSaveCorrection(
    waiting: SaveCorrection | null,
    userId: number,
    entries: readonly SaveCorrectionEntry[],
): SaveCorrection {
    const kept = waiting?.userId === userId ? waiting.clamps : [];
    return { userId, clamps: [...kept, ...entries].slice(0, SAVE_CORRECTION_MAX_CLAMPS) };
}

export function readSaveCorrection(storage: Storage | null = localStore()): SaveCorrection | null {
    try {
        const raw = storage?.getItem(SAVE_CORRECTION_KEY);
        return raw ? parseSaveCorrection(JSON.parse(raw)) : null;
    } catch {
        return null;
    }
}

export function writeSaveCorrection(correction: SaveCorrection | null, storage: Storage | null = localStore()): void {
    try {
        if (correction === null) storage?.removeItem(SAVE_CORRECTION_KEY);
        else storage?.setItem(SAVE_CORRECTION_KEY, JSON.stringify(correction));
    } catch {
        // Storage refused (private mode, full): the notice is still shown on this page.
    }
}

/** A parked record as read back, or null for anything that is not one. */
export function parseSaveCorrection(value: unknown): SaveCorrection | null {
    if (!isRecord(value) || !Number.isInteger(value['userId']) || !Array.isArray(value['clamps'])) return null;
    const clamps = value['clamps'].flatMap(parseEntry);
    return clamps.length > 0 ? { userId: value['userId'] as number, clamps } : null;
}

function parseEntry(value: unknown): SaveCorrectionEntry[] {
    if (!isRecord(value) || typeof value['path'] !== 'string' || value['path'] === '') return [];
    const before = value['before'];
    const after = value['after'];
    if (!isClampValue(before) || !isClampValue(after)) return [];
    const subject = typeof value['subject'] === 'string' ? value['subject'] : null;
    return [{ path: value['path'], before, after, subject }];
}

function isClampValue(value: unknown): value is SaveClamp['before'] {
    return value === null || ['number', 'string', 'boolean'].includes(typeof value);
}

function localStore(): Storage | null {
    try {
        return globalThis.localStorage ?? null;
    } catch {
        return null;
    }
}
