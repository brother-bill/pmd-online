import type { SaveSlotId } from '@singularity/pmd-contracts';
import { isRecord } from '../../../../shared/lib/util/is-record';
import { activeSaveSlot, slotScopedKey } from '../../save-slots/save-slot-pointer';

/**
 * What this device remembers about pushing a slot's roster as rows (doc 96
 * §6.1), beside RxDB's own checkpoint, which says how far the push has got
 * but not whether it still belongs to the save on the device.
 *
 * localStorage, not RxDB, for `save-revision.ts`'s reason: replacing the save
 * wipes the collections, and this has to be gone BEFORE that wipe starts. A
 * push that finds no record, or another epoch's, sends nothing, in this tab
 * and in every other tab of the slot.
 */
export const ROSTER_ROWS_KEY = 'pmd.sync.rosterRows';

export interface RosterRowsRecord {
    readonly account: number;
    /** The slot's generation on the server (`SaveRosterRows.generation`). */
    readonly generation: number;
    /**
     * The local roster schema's version. A migration rewrites the entries the
     * push compares by, so its bases are not the server's any more.
     */
    readonly schema: number;
    /** Names one start of the push. A restore, an import or a whole PUT starts another. */
    readonly epoch: string;
    /** Every Pokémon was weighed against the server once: the checkpoint may be resumed. */
    readonly started: boolean;
    /** Ids the server holds no row for though they were sent (over its cap, another account's). */
    readonly unbacked: readonly string[];
}

export function rosterRowsKey(slot: SaveSlotId = activeSaveSlot()): string {
    return slotScopedKey(ROSTER_ROWS_KEY, slot);
}

export function readRosterRows(): RosterRowsRecord | null {
    try {
        const parsed: unknown = JSON.parse(localStorage.getItem(rosterRowsKey()) ?? 'null');
        if (!isRecord(parsed)) return null;
        const { account, generation, schema, epoch, started, unbacked } = parsed;
        if (typeof account !== 'number' || typeof generation !== 'number' || typeof schema !== 'number') return null;
        if (typeof epoch !== 'string') return null;
        return {
            account,
            generation,
            schema,
            epoch,
            started: started === true,
            unbacked: Array.isArray(unbacked) ? unbacked.filter((id): id is string => typeof id === 'string') : [],
        };
    } catch {
        return null;
    }
}

/** False when the browser would not keep it: the push then does not start. */
export function writeRosterRows(record: RosterRowsRecord): boolean {
    try {
        localStorage.setItem(rosterRowsKey(), JSON.stringify(record));
        return true;
    } catch {
        return false;
    }
}

export function clearRosterRows(): void {
    try {
        localStorage.removeItem(rosterRowsKey());
    } catch {
        /* storage disabled: nothing was ever written */
    }
}
