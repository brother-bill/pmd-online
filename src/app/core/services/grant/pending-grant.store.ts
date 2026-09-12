import { Injectable, inject } from '@angular/core';
import { DatabaseService, type PmdGrantOutcome, type PmdPendingGrant } from '../database/database.service';

/**
 * The owed-grant ledger (pmdPendingGrants) and nothing else.
 *
 * Split out from ItemGrantService so SaveService can queue a rank-up prize
 * without injecting the service that injects SaveService back. This half
 * touches only the database; placement, the make-room dialog and the drain
 * live in ItemGrantService.
 *
 * The ordering rule this exists to enforce: a forced grant is RECORDED
 * before it is credited. Every other pay-once bound in the save records
 * first and credits second (`status: 'claimed'`, the coin-flip row,
 * `markCleared`), which meant a reload between the two lost the item with
 * the ledger insisting it had been paid. A queued row survives that reload.
 */
@Injectable({ providedIn: 'root' })
export class PendingGrantStore {
    private readonly db = inject(DatabaseService);

    /** Settled rows kept as tombstones; older ones are pruned on settle. */
    static readonly TOMBSTONE_LIMIT = 64;

    /**
     * Record an owed grant under a caller-minted deterministic id.
     *
     * - `queued`    — newly owed, deliver it.
     * - `duplicate` — already owed (a second confirm press, a re-entered
     *                 flow): the FIRST row is the one that gets delivered.
     * - `settled`   — this id was already paid or declined. Refusing here is
     *                 what makes a replayed grant id a no-op rather than a
     *                 second reward.
     */
    async enqueue(grant: {
        id: string;
        itemId: string;
        qty?: number;
        source?: string;
    }): Promise<'queued' | 'duplicate' | 'settled'> {
        const qty = Math.max(1, Math.floor(grant.qty ?? 1));
        const collections = await this.db.collections();
        const existing = await collections.pmdPendingGrants.findOne(grant.id).exec();
        if (existing) return existing.status === 'settled' ? 'settled' : 'duplicate';
        const row: PmdPendingGrant = {
            id: grant.id,
            itemId: grant.itemId,
            qty,
            status: 'queued',
            createdAt: new Date().toISOString(),
            ...(grant.source ? { source: grant.source } : {}),
        };
        try {
            await collections.pmdPendingGrants.insert(row);
        } catch {
            // Two writers raced the same id — the loser reads the winner's
            // row rather than minting a second grant. (The insert is the
            // atomic bound; this branch is the whole reason it is an
            // insert and not an upsert.)
            const raced = await collections.pmdPendingGrants.findOne(grant.id).exec();
            return raced?.status === 'settled' ? 'settled' : 'duplicate';
        }
        return 'queued';
    }

    /** Everything still owed, oldest first (delivery order is arrival order). */
    async queued(): Promise<PmdPendingGrant[]> {
        const collections = await this.db.collections();
        const docs = await collections.pmdPendingGrants.find({ selector: { status: 'queued' } }).exec();
        return docs
            .map(d => d.toJSON() as PmdPendingGrant)
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    }

    async get(id: string): Promise<PmdPendingGrant | null> {
        const collections = await this.db.collections();
        const doc = await collections.pmdPendingGrants.findOne(id).exec();
        return doc ? (doc.toJSON() as PmdPendingGrant) : null;
    }

    /**
     * Close a grant out. Returns false when the row is missing or ALREADY
     * settled — that return is the exactly-once gate every caller checks
     * before it credits, so two racing deliveries can only pay one.
     */
    async settle(id: string, outcome: PmdGrantOutcome): Promise<boolean> {
        const collections = await this.db.collections();
        const doc = await collections.pmdPendingGrants.findOne(id).exec();
        if (!doc || doc.status !== 'queued') return false;
        await doc.incrementalPatch({
            status: 'settled',
            outcome,
            settledAt: new Date().toISOString(),
        });
        await this.prune();
        return true;
    }

    /**
     * Keep the settled tail bounded. Tombstones exist so a replayed grant id
     * is refused after delivery, not forever — grant ids are minted from the
     * event that caused them, so a collision past the newest 64 would need a
     * flow the caller's own once-bound (mission status, clear record, coin
     * row) already refuses.
     */
    private async prune(keep = PendingGrantStore.TOMBSTONE_LIMIT): Promise<void> {
        const collections = await this.db.collections();
        const docs = await collections.pmdPendingGrants
            .find({ selector: { status: 'settled' } })
            .exec();
        if (docs.length <= keep) return;
        const stale = docs
            .map(doc => ({ doc, at: (doc.toJSON() as PmdPendingGrant).settledAt ?? '' }))
            .sort((a, b) => b.at.localeCompare(a.at))
            .slice(keep);
        for (const { doc } of stale) await doc.remove();
    }
}
