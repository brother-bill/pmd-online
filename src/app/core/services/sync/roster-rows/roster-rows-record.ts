import { PmdRosterEntrySchema, hashString, type SaveSlotId } from '@singularity/pmd-contracts';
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

/**
 * The fields a roster entry has on the wire, as this build's contract names
 * them. A build whose contract carries one more has it on the device and not
 * in the rows, and no Pokémon changed to say so: the push has to start over,
 * from a whole PUT or by weighing every Pokémon.
 *
 * `as-stored` starts every record from before 2026-12-28 over once: those
 * took a PUT's roster for the server's as it was sent, so a Pokémon the
 * server had left out (another save slot's) was counted as stored for good,
 * and that slot could not join the town.
 */
export const ROSTER_WIRE = hashString([...Object.keys(PmdRosterEntrySchema.shape).sort(), 'as-stored'].join());

export interface RosterRowsRecord {
    readonly account: number;
    /** The slot's generation on the server (`SaveRosterRows.generation`). */
    readonly generation: number;
    /**
     * The local roster schema's version. A migration rewrites the entries the
     * push compares by, so its bases are not the server's any more.
     */
    readonly schema: number;
    /** `ROSTER_WIRE` of the build that started the push. A record from before it was kept reads as none. */
    readonly wire: number;
    /** Names one start of the push. A restore, an import or a whole PUT starts another. */
    readonly epoch: string;
    /** Every Pokémon was weighed against the server once: the checkpoint may be resumed. */
    readonly started: boolean;
    /** Ids the server holds no row for though they were sent (over its cap, another account's). */
    readonly unbacked: readonly string[];
    /** Those of `unbacked` the server called `foreign`: another account's, or another save slot's. */
    readonly foreign: readonly string[];
}

export function rosterRowsKey(slot: SaveSlotId = activeSaveSlot()): string {
    return slotScopedKey(ROSTER_ROWS_KEY, slot);
}

/**
 * The slot's record, or null when there is none this build can read. One from
 * before `foreign` was kept (2026-12-29) does not say why an id is unbacked,
 * so with any there it reads as not started: the push starts over once and
 * the server says it again.
 */
export function readRosterRows(): RosterRowsRecord | null {
    try {
        const parsed: unknown = JSON.parse(localStorage.getItem(rosterRowsKey()) ?? 'null');
        if (!isRecord(parsed)) return null;
        const { account, generation, schema, wire, epoch, started } = parsed;
        if (typeof account !== 'number' || typeof generation !== 'number' || typeof schema !== 'number') return null;
        if (typeof wire !== 'number' || typeof epoch !== 'string') return null;
        const unbacked = idsOf(parsed['unbacked']);
        const reasonKept = Array.isArray(parsed['foreign']) || unbacked.length === 0;
        return {
            account,
            generation,
            schema,
            wire,
            epoch,
            started: started === true && reasonKept,
            unbacked,
            foreign: idsOf(parsed['foreign']),
        };
    } catch {
        return null;
    }
}

function idsOf(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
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
