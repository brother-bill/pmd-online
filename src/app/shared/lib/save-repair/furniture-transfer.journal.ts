import { Injectable, inject } from '@angular/core';
import {
    DatabaseService,
    type PmdFurnitureTransfer,
    type PmdFurnitureTransferDirection,
    type PmdFurnitureTransferOutcome,
} from '../../../core/services/database/database.service';
import { localRows } from '../../../core/services/database/local-rows';

/**
 * The in-flight furniture transfer ledger (`pmdLocal` kind `transfer`, the
 * `pmdFurnitureTransfers` collection until doc 74's switch) and nothing else — the same split as PendingGrantStore, and for the same
 * reason: SaveService writes rows here, so this half may touch the database
 * and nothing more. The repair that reads the rows lives in
 * FurnitureTransferRecovery, which injects SaveService back.
 *
 * The ordering rule it enforces: a transfer is RECORDED before its first
 * write and settled after its last. Anything left `open` was interrupted
 * between them, and doc 22 §5.4's compensating writes cannot help — they
 * only ever ran when the second write refused, never when the process died.
 */
@Injectable({ providedIn: 'root' })
export class FurnitureTransferJournal {
    private readonly db = inject(DatabaseService);

    /** Settled rows kept as a trail for the next bug report; older ones go. */
    static readonly TOMBSTONE_LIMIT = 32;

    /** One row per placement per direction, so a row is its own transfer's name. */
    static idFor(direction: PmdFurnitureTransferDirection, instanceId: string): string {
        return `furniture:${direction}:${instanceId}`;
    }

    /**
     * Record a transfer that is about to start, and hand back its id.
     *
     * Upsert, not insert: an instance can legitimately make the same trip
     * twice (place, pick up, undo the pick-up), and the earlier row for that
     * trip is a settled tombstone by then. An OPEN row under the same id
     * would mean a previous attempt that never finished — only possible
     * across a process death, and `recover()` runs before the editor can
     * start another transfer.
     */
    async open(transfer: {
        itemId: string;
        direction: PmdFurnitureTransferDirection;
        instanceId: string;
        expectOwned: number;
    }): Promise<string> {
        const collections = await this.db.collections();
        const id = FurnitureTransferJournal.idFor(transfer.direction, transfer.instanceId);
        const row: PmdFurnitureTransfer = {
            id,
            itemId: transfer.itemId,
            direction: transfer.direction,
            instanceId: transfer.instanceId,
            expectOwned: transfer.expectOwned,
            status: 'open',
            createdAt: new Date().toISOString(),
        };
        await localRows(collections.pmdLocal, 'transfer').upsert(row);
        return id;
    }

    /**
     * Close a transfer out. Never throws: a settle that fails would turn a
     * completed transfer into a phantom repair on the next load, and the
     * caller is usually inside the `finally` of the transfer it is closing.
     */
    async settle(id: string, outcome: PmdFurnitureTransferOutcome): Promise<void> {
        try {
            const collections = await this.db.collections();
            const doc = await localRows(collections.pmdLocal, 'transfer').findOne(id);
            if (!doc || doc.status !== 'open') return;
            await doc.incrementalPatch({
                status: 'settled',
                outcome,
                settledAt: new Date().toISOString(),
            });
            await this.prune();
        } catch {
            // Left open: the next load reads the world and finds nothing to
            // repair, which is the harmless half of being wrong here.
        }
    }

    /** Every unfinished transfer, oldest first — repair order is arrival order. */
    async pending(): Promise<PmdFurnitureTransfer[]> {
        const collections = await this.db.collections();
        const docs = await localRows(collections.pmdLocal, 'transfer').find({ status: 'open' });
        return docs
            .map(d => d.toJSON() as PmdFurnitureTransfer)
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    }

    /**
     * Drop every row. For a save RESTORE, which replaces the home and the
     * inventory wholesale: an open row's `expectOwned` was counted against
     * the save being replaced, so repairing against the new one would move a
     * piece on the strength of a number from a different save.
     */
    async clear(): Promise<void> {
        const collections = await this.db.collections();
        for (const doc of await localRows(collections.pmdLocal, 'transfer').find()) {
            await doc.remove();
        }
    }

    private async prune(keep = FurnitureTransferJournal.TOMBSTONE_LIMIT): Promise<void> {
        const collections = await this.db.collections();
        const docs = await localRows(collections.pmdLocal, 'transfer').find({ status: 'settled' });
        if (docs.length <= keep) return;
        const stale = docs
            .map(doc => ({ doc, at: (doc.toJSON() as PmdFurnitureTransfer).settledAt ?? '' }))
            .sort((a, b) => b.at.localeCompare(a.at))
            .slice(keep);
        for (const { doc } of stale) await doc.remove();
    }
}
