import { SuspendedRunStateSchema, type SaveSlotId, type SuspendedRunState } from '@singularity/pmd-contracts';
import { isRecord } from '../../../shared/lib/util/is-record';
import { activeSaveSlot, slotScopedKey } from '../save-slots/save-slot-pointer';

/**
 * What this device knows about its slot's server copy of a Rest and leave
 * (#6247; contract: `PutSaveRequest.suspendedRun`, `SaveResponse.suspendedRun`,
 * `DELETE /pmd/save/suspended-run`). One record per slot, under the account
 * it was written for: another account's record reads as none.
 *
 * - `owed`: Rest and leave's run state, not yet stored. Every PUT carries it
 *   until one lands (`SyncService.putOnce`), so a failed upload is sent again
 *   by the retries, by the next checkpoint or by the next page's reconcile.
 *   `rowKey` is the parked row it describes (`suspendedRunKey`): once that
 *   row is gone or rewritten (the run resumed, ended or was abandoned), the
 *   state describes nothing any more and is dropped unsent.
 * - `held`: the run the server holds for this slot, as last heard.
 * - `ended`: a held run this device has seen end (no parked row of its
 *   activity left), until the server confirms it forgot it. A page that
 *   closed before the DELETE landed sends it again on the next load, and
 *   never rebuilds the run from the stale record meanwhile.
 *
 * localStorage, not RxDB, for `last-synced.ts`'s reason: a restore wipes and
 * refills every collection, and this record has to outlive one.
 */
export const SUSPENDED_RUN_LEDGER_KEY = 'pmd.sync.suspendedRun';

/** A record by its activity and stamp: the server's `dungeonId` and `suspendedAt`. */
export interface SuspendedRunMark {
    readonly dungeonId: string;
    readonly suspendedAt: string;
}

export interface SuspendedRunLedger {
    readonly userId: number;
    readonly owed?: { readonly state: SuspendedRunState; readonly rowKey: string };
    readonly held?: SuspendedRunMark;
    readonly ended?: SuspendedRunMark;
}

/** `userId`'s ledger for `slot`, or an empty one. */
export function readSuspendedRunLedger(userId: number, slot: SaveSlotId = activeSaveSlot()): SuspendedRunLedger {
    try {
        const parsed = parseLedger(localStorage.getItem(slotScopedKey(SUSPENDED_RUN_LEDGER_KEY, slot)));
        return parsed && parsed.userId === userId ? parsed : { userId };
    } catch {
        return { userId };
    }
}

/** Writes `ledger`, or removes the record when it says nothing. */
export function writeSuspendedRunLedger(ledger: SuspendedRunLedger, slot: SaveSlotId = activeSaveSlot()): void {
    const key = slotScopedKey(SUSPENDED_RUN_LEDGER_KEY, slot);
    try {
        if (!ledger.owed && !ledger.held && !ledger.ended) localStorage.removeItem(key);
        else localStorage.setItem(key, JSON.stringify(ledger));
    } catch {
        /* storage full or disabled: the state goes with this page's pushes only */
    }
}

export function sameMark(a: SuspendedRunMark | undefined, b: SuspendedRunMark | undefined): boolean {
    return !!a && !!b && a.dungeonId === b.dungeonId && a.suspendedAt === b.suspendedAt;
}

export function markOf(run: SuspendedRunMark): SuspendedRunMark {
    return { dungeonId: run.dungeonId, suspendedAt: run.suspendedAt };
}

function parseLedger(raw: string | null): SuspendedRunLedger | null {
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || typeof value['userId'] !== 'number') return null;
    const owed = parseOwed(value['owed']);
    const held = parseMark(value['held']);
    const ended = parseMark(value['ended']);
    return {
        userId: value['userId'],
        ...(owed ? { owed } : {}),
        ...(held ? { held } : {}),
        ...(ended ? { ended } : {}),
    };
}

function parseOwed(value: unknown): SuspendedRunLedger['owed'] {
    if (!isRecord(value) || typeof value['rowKey'] !== 'string') return undefined;
    const state = SuspendedRunStateSchema.safeParse(value['state']);
    return state.success ? { state: state.data, rowKey: value['rowKey'] } : undefined;
}

function parseMark(value: unknown): SuspendedRunMark | undefined {
    if (!isRecord(value) || typeof value['dungeonId'] !== 'string' || typeof value['suspendedAt'] !== 'string') {
        return undefined;
    }
    return { dungeonId: value['dungeonId'], suspendedAt: value['suspendedAt'] };
}
