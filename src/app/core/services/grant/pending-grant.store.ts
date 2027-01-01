import { PmdAuthService } from '../auth/pmd-auth.service';
import { Injectable, inject } from '@angular/core';
import { DatabaseService, tutorialSkipGrantOwner, type PmdGrantOutcome, type PmdPendingGrant } from '../database/database.service';
import { localRows } from '../database/local-rows';
import { hadReward, owedFlag } from '../save/owed-upload';

/**
 * The owed-grant ledger (`pmdLocal` kind `grant`, the `pmdPendingGrants`
 * collection until doc 74's switch) and nothing else.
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
    private readonly auth = inject(PmdAuthService);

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
    async enqueue(
        grant: {
            id: string;
            itemId: string;
            qty?: number;
            source?: string;
        },
        owned?: () => boolean,
    ): Promise<'queued' | 'duplicate' | 'settled'> {
        if (tutorialSkipGrantOwner(grant.id) !== null) {
            const generation = this.db.saveGeneration, account = this.auth.accountVersion, signedIn = this.auth.isSignedIn();
            return (await this.db.withSaveMutation(generation, () => this.auth.accountVersion === account && this.auth.isSignedIn() === signedIn,
                owned => this.enqueueOwned(grant, owned))) ?? 'settled';
        }
        return this.admit(owned, admitted => this.enqueueOwned(grant, admitted), 'settled');
    }

    /**
     * An ordinary grant's write, admitted only while the save it was owed in
     * is still the one open: through the save queue (`withSaveMutation`),
     * so a reset or restore that wipes the save waits for a write already
     * running and refuses one that has not started, instead of a stale
     * document being patched into the new save (RxError CONFLICT: a won
     * run's haul rows, queued → delivering, after `resetSave`, e2e
     * 2026-11-04). `owned` is the caller's own capture (save generation,
     * account); without one the write is the unguarded old path. Resolves
     * `refused` when the save moved on. Never nest it inside a held queue.
     */
    private async admit<T>(owned: (() => boolean) | undefined, write: (owned: () => boolean) => Promise<T>, refused: T): Promise<T> {
        if (!owned) return write(() => true);
        const result = await this.db.withSaveMutation(this.db.saveGeneration, owned, write);
        return result === null ? refused : result;
    }

    /** Internal producer already holds the save queue; do not nest admission. */
    async enqueueOwned(grant: { id: string; itemId: string; qty?: number; source?: string }, owned: () => boolean): Promise<'queued' | 'duplicate' | 'settled'> {
        const qty = Math.max(1, Math.floor(grant.qty ?? 1));
        const collections = await this.db.collections();
        const existing = await localRows(collections.pmdLocal, 'grant').findOne(grant.id);
        if (!owned()) return 'settled';
        if (existing) return existing.status === 'settled' ? 'settled' : 'duplicate';
        if (await this.hadElsewhere(grant.id)) return 'settled';
        if (!owned()) return 'settled';
        if (tutorialSkipGrantOwner(grant.id) !== null && !(await this.db.tutorialSkipGrantCanEnqueue({ ...grant, qty }))) return 'settled';
        if (!owned()) return 'settled';
        const row: PmdPendingGrant = {
            id: grant.id,
            itemId: grant.itemId,
            qty,
            status: 'queued',
            createdAt: new Date().toISOString(),
            ...(grant.source ? { source: grant.source } : {}),
        };
        try {
            await localRows(collections.pmdLocal, 'grant').insert(row);
        } catch (error) {
            // Two writers raced the same id — the loser reads the winner's
            // row rather than minting a second grant. (The insert is the
            // atomic bound; this branch is the whole reason it is an
            // insert and not an upsert.)
            const raced = await localRows(collections.pmdLocal, 'grant').findOne(grant.id);
            if (!raced) throw error;
            return raced.status === 'settled' ? 'settled' : 'duplicate';
        }
        return 'queued';
    }

    /**
     * Everything still owed, oldest first (delivery order is arrival order).
     * Includes `delivering` rows — a row left in that state is a delivery
     * the tab died in the middle of, and it is owed until someone resolves
     * which side of the write the death landed on.
     */
    async queued(): Promise<PmdPendingGrant[]> {
        const collections = await this.db.collections();
        const docs = await localRows(collections.pmdLocal, 'grant').find({ status: { $in: ['queued', 'delivering'] } });
        const admitted = await Promise.all(docs.map(async doc =>
            tutorialSkipGrantOwner(doc.id) === null || await this.db.tutorialSkipGrantDeliverable(doc.id) ? doc : null));
        return admitted.filter(doc => doc !== null)
            .map(d => d.toJSON() as PmdPendingGrant)
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    }

    /** Every row, the settled ones too. */
    async all(): Promise<PmdPendingGrant[]> {
        const collections = await this.db.collections();
        return (await localRows(collections.pmdLocal, 'grant').find()).map(doc => doc.toJSON());
    }

    /**
     * The row under `id`. A reward this save had on another device, whose
     * ledger has the row, reads as settled in storage (`hadReward`), which is
     * where the copy that came here has it or had it.
     */
    async get(id: string): Promise<PmdPendingGrant | null> {
        const collections = await this.db.collections();
        const doc = await localRows(collections.pmdLocal, 'grant').findOne(id);
        if (doc) return doc.toJSON() as PmdPendingGrant;
        return (await this.hadElsewhere(id)) ? { id, itemId: '', qty: 1, status: 'settled', outcome: 'storage', createdAt: '' } : null;
    }

    /** Does the save itself say it has had this reward, with no row of it here? */
    private async hadElsewhere(id: string): Promise<boolean> {
        const profile = await (await this.db.collections()).pmdProfile.findOne('main').exec();
        return hadReward(profile?.storyFlags ?? {}, id);
    }

    /**
     * Claim a row for delivery, recording WHERE the item is about to go and
     * what the destination stack should read AFTERWARDS.
     *
     * This is the crash-window closure. The item write and the settle are
     * two separate IndexedDB transactions with no way to join them, so a tab
     * that dies between them leaves a row that is either already paid or not
     * — and guessing wrong duplicates the reward or loses it, both of which
     * the owner ruled out. `expectQty` turns the guess into a read: on
     * resume, the destination stack either reached that number or it did
     * not. Nothing else can have moved it, because the page was dead and the
     * drain runs before any gameplay does.
     *
     * Returns false when the row is not `queued` — another tab already has
     * it, and only one of them may credit.
     */
    async markDelivering(
        id: string,
        destination: 'bag' | 'storage',
        expectQty: number,
        owned?: () => boolean,
    ): Promise<boolean> {
        if (tutorialSkipGrantOwner(id) === null && owned) {
            return this.admit(owned, admitted => this.markDeliveringOwned(id, destination, expectQty, admitted), false);
        }
        return this.markDeliveringOwned(id, destination, expectQty, () => true);
    }

    private async markDeliveringOwned(
        id: string,
        destination: 'bag' | 'storage',
        expectQty: number,
        owned: () => boolean,
    ): Promise<boolean> {
        if (tutorialSkipGrantOwner(id) !== null && !(await this.db.tutorialSkipGrantDeliverable(id))) return false;
        const collections = await this.db.collections();
        const doc = await localRows(collections.pmdLocal, 'grant').findOne(id);
        if (!owned() || !doc || doc.status !== 'queued') return false;
        if (tutorialSkipGrantOwner(id) !== null) {
            // Pin one side even if two recovery instances read queued together.
            const updated = await doc.incrementalModify(current => current.status === 'queued'
                ? { ...current, status: 'delivering', outcome: destination, expectQty } : current);
            return updated.status === 'delivering';
        }
        await doc.incrementalPatch({ status: 'delivering', outcome: destination, expectQty });
        return true;
    }

    /**
     * Part of a grant has landed (doc 104 §7): `qty` copies are still owed,
     * and the row stays queued for them. The caller holds the save queue.
     */
    async leaveOwed(id: string, qty: number): Promise<void> {
        const collections = await this.db.collections();
        const doc = await localRows(collections.pmdLocal, 'grant').findOne(id);
        if (doc?.status === 'queued') await doc.incrementalPatch({ qty });
    }

    /** Hand a claimed-but-unlanded row back for a fresh attempt. */
    async requeue(id: string, owned?: () => boolean): Promise<void> {
        await this.admit(owned, async admitted => {
            const collections = await this.db.collections();
            const doc = await localRows(collections.pmdLocal, 'grant').findOne(id);
            if (!admitted() || !doc || doc.status !== 'delivering') return;
            await doc.incrementalPatch({ status: 'queued', outcome: undefined, expectQty: undefined });
        }, undefined);
    }

    /**
     * Close a grant out. Returns false when the row is missing or ALREADY
     * settled — that return is the exactly-once gate every caller checks
     * before it credits, so two racing deliveries can only pay one.
     */
    async settle(id: string, outcome: PmdGrantOutcome, guard?: () => boolean): Promise<boolean> {
        const reserved = tutorialSkipGrantOwner(id) !== null;
        if (!reserved && guard) return this.admit(guard, admitted => this.settleOwned(id, outcome, admitted), false);
        return this.settleOwned(id, outcome, guard ?? (() => true));
    }

    private async settleOwned(id: string, outcome: PmdGrantOutcome, owned: () => boolean): Promise<boolean> {
        const reserved = tutorialSkipGrantOwner(id) !== null;
        const generation = this.db.saveGeneration, account = this.auth.accountVersion, signedIn = this.auth.isSignedIn();
        const active = () => !reserved || (owned() && this.db.saveGeneration === generation && this.auth.accountVersion === account && this.auth.isSignedIn() === signedIn);
        if ((reserved && !(await this.db.tutorialSkipGrantDeliverable(id))) || !active()) return false;
        const collections = await this.db.collections();
        const doc = await localRows(collections.pmdLocal, 'grant').findOne(id);
        if (!active() || !owned() || !doc || (doc.status !== 'queued' && doc.status !== 'delivering')) return false;
        if (reserved) {
            let settled = false;
            // No nested Database queue: the delivery caller may own it already.
            // Recheck the captured owner INSIDE the actual RxDB row mutation.
            await doc.incrementalModify(current => {
                settled = active() && (current.status === 'queued' || current.status === 'delivering');
                return settled ? { ...current, status: 'settled', outcome, settledAt: new Date().toISOString() } : current;
            });
            if (!settled) return false;
        } else {
            await doc.incrementalPatch({ status: 'settled', outcome, settledAt: new Date().toISOString() });
        }
        await this.prune();
        return true;
    }

    /**
     * After a restore: forget the story quest rewards this device settled for
     * quests the restored save has not turned in (`claimed` holds the ones it
     * has). A settled row refuses its grant id for good, so without this the
     * quest, turned in again on the restored save, would pay everything but
     * its item. Rows still owed are left alone. The caller holds the save.
     */
    async reopenStoryRewards(claimed: ReadonlySet<string>): Promise<void> {
        const collections = await this.db.collections();
        for (const doc of await localRows(collections.pmdLocal, 'grant').find({ status: 'settled' })) {
            const missionId = /^mission:(story-.+):reward$/.exec(doc.id)?.[1];
            if (missionId && !claimed.has(missionId)) await doc.remove();
        }
    }

    /** Forget every row, owed or settled, that `over` names: a restore brought back what it speaks for. The caller holds the save. */
    async forget(over: (row: PmdPendingGrant) => boolean): Promise<void> {
        const collections = await this.db.collections();
        for (const doc of await localRows(collections.pmdLocal, 'grant').find()) {
            if (over(doc.toJSON())) await doc.remove();
        }
    }

    /**
     * After a restore of this save: what the restored copy counted in storage
     * (`owed-upload.ts`, by its story flags) is no longer owed here. Settled,
     * not removed, so its id is still refused. The caller holds the save.
     */
    async settleCounted(flags: Readonly<Record<string, boolean>>): Promise<void> {
        const collections = await this.db.collections();
        for (const doc of await localRows(collections.pmdLocal, 'grant').find({ status: { $in: ['queued', 'delivering'] } })) {
            if (flags[owedFlag(doc)]) await doc.incrementalPatch({ status: 'settled', outcome: 'storage', settledAt: new Date().toISOString() });
        }
    }

    /**
     * Another save is coming in: the ledger becomes that save's (`rows`, kept
     * beside it, or none). The old save's rows are with its own copy, which
     * counts what it was owed. A trade's stay, closed: the trade ledger stays
     * on the device too and asks by these ids whether it has paid. The caller
     * holds the save.
     */
    async changeSave(rows: readonly PmdPendingGrant[]): Promise<void> {
        const collections = await this.db.collections();
        const ledger = localRows(collections.pmdLocal, 'grant');
        for (const doc of await ledger.find()) {
            if (!doc.id.startsWith('trade:')) await doc.remove();
            else if (doc.status !== 'settled') await doc.incrementalPatch({ status: 'settled', outcome: 'storage', settledAt: new Date().toISOString() });
        }
        for (const row of rows) if (!(await ledger.findOne(row.id))) await ledger.insert(row);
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
        const docs = await localRows(collections.pmdLocal, 'grant').find({ status: 'settled' });
        if (docs.length <= keep) return;
        const stale = docs
            .map(doc => ({ doc, at: (doc.toJSON() as PmdPendingGrant).settledAt ?? '' }))
            .sort((a, b) => b.at.localeCompare(a.at))
            .slice(keep);
        for (const { doc } of stale) await doc.remove();
    }
}
