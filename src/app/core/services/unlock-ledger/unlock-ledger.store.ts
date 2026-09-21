import { Injectable, inject } from '@angular/core';
import type { UnlockKind, UnlockPrereqSnapshot, UnlockRunRef } from '@singularity/pmd-contracts';
import { UNLOCK_LEDGER_CONFIG } from '@singularity/pmd-contracts';
import {
    DatabaseService,
    type PmdProfile,
    type PmdUnlockLedgerRow,
} from '../database/database.service';

/**
 * The unlock audit ledger's local outbox (owner, 2026-09-21: "It should be
 * identifiable / logged / can be discovered if someone unlocked something that
 * wasn't available to them at the time").
 *
 * This half touches the database and nothing else. `UnlockLedgerService` owns
 * the flush; the grant sites own the decision to record.
 *
 * ── Why it injects only DatabaseService ────────────────────────────────────
 *
 * Because `SaveService` has to be able to record a rank-up from inside
 * `awardRp`, and a store that injected SaveService back would be a cycle
 * Angular resolves at construction time — the same reason `PendingGrantStore`
 * was split out of `ItemGrantService`. So the snapshot is built from a profile
 * the CALLER already has in hand plus one read of `pmdProgress`, and no other
 * service is in scope here.
 *
 * ── Recording must never be able to break the thing it records ─────────────
 *
 * Every method here swallows its own failures. An unlock is the player's the
 * moment the game grants it; an outbox row is bookkeeping. A quota-exceeded
 * IndexedDB or a corrupt collection must cost a missing audit row and not a
 * lost rank tier, so `record()` returns void and never throws. That is the
 * same posture the register takes on its queue (doc 19 §7: a networked door
 * never becomes an error dialog) applied one layer lower down.
 */
@Injectable({ providedIn: 'root' })
export class UnlockLedgerStore {
    private readonly db = inject(DatabaseService);

    /**
     * Sent rows kept as tombstones before the oldest are pruned.
     *
     * They exist so a flush whose response was dropped does not re-send from a
     * queue that has already forgotten the row — the server would answer
     * `duplicate` either way, but a client that re-sends forever is a client
     * whose outbox never drains. Well above `maxBatch`, so a full flush's worth
     * of tombstones survives the next one.
     */
    static readonly TOMBSTONE_LIMIT = 256;

    /**
     * Build the prerequisite snapshot for an unlock happening RIGHT NOW.
     *
     * At grant time, not at flush time, and that distinction is the whole
     * point of the ledger: a queued event flushed a week later has to carry
     * the state that justified it when it happened. Recomputing at flush would
     * launder a fabricated unlock through a save that has since caught up.
     *
     * The caller passes the profile because the callers that matter most are
     * already holding one inside a `mutateProfile` critical section, and
     * re-reading it here would both cost a round trip and read a DIFFERENT
     * profile than the one the unlock was granted against.
     */
    async snapshot(
        profile: Pick<PmdProfile, 'story' | 'rankPoints'>,
        extra: { run?: UnlockRunRef; origin?: string; homeTier?: number } = {},
    ): Promise<UnlockPrereqSnapshot> {
        // `.catch()` is not enough on its own: a DatabaseService stand-in
        // without the method throws SYNCHRONOUSLY, before there is a promise
        // to attach a handler to. A snapshot is bookkeeping and must never be
        // the thing that breaks a rank-up, so the whole read is guarded.
        const progress = await Promise.resolve()
            .then(() => this.db.getProgress())
            .catch(() => null);
        const beats = Object.entries(profile.story?.beats ?? {})
            .filter(([, done]) => done === true)
            // Gates speak service-level ids (`act1.awakening`); the record
            // stores them under a `spine.` prefix. Stripping here is what lets
            // the server's check compare a beat id against the same beat id.
            .map(([key]) => (key.startsWith('spine.') ? key.slice('spine.'.length) : key));

        return {
            clearedIds: cap(progress?.clearedIds ?? []),
            unlockedIds: cap(progress?.unlockedIds ?? []),
            regionIds: cap(progress?.arrivedRegionIds ?? []),
            beats: cap(beats),
            rankPoints: Math.max(0, Math.floor(profile.rankPoints ?? 0)),
            ...(extra.homeTier === undefined ? {} : { homeTier: extra.homeTier }),
            ...(extra.run === undefined ? {} : { run: extra.run }),
            ...(extra.origin === undefined ? {} : { origin: extra.origin }),
        };
    }

    /**
     * Queue one unlock. Fire-and-forget by contract: never throws, never
     * blocks, and a duplicate id is a no-op rather than a second row.
     *
     * The id is minted HERE, once, and persisted with the row — the register's
     * rule (doc 28 §5). A key minted at send time would make a reconnect after
     * a half-delivered flush record the same unlock twice.
     */
    async record(
        kind: UnlockKind,
        unlockId: string,
        snapshot: UnlockPrereqSnapshot,
    ): Promise<void> {
        try {
            const collections = await this.db.collections();
            const row: PmdUnlockLedgerRow = {
                id: newEventId(),
                kind,
                unlockId: unlockId.slice(0, 96),
                occurredAt: new Date().toISOString(),
                snapshot: snapshot as unknown as Record<string, unknown>,
                status: 'queued',
            };
            await collections.pmdUnlockLedger.insert(row);
        } catch {
            // See the class docblock: a missing audit row is the acceptable
            // failure here, and a thrown one inside `awardRp` is not.
        }
    }

    /** Has this device ever stated its cold-start baseline? */
    async hasBaseline(): Promise<boolean> {
        try {
            const collections = await this.db.collections();
            // `find(...).limit(1)` rather than `findOne` by selector: the
            // primary key here is the eventId, so there is no id to look a
            // baseline up by — it is identified by its KIND, and only a query
            // can ask that. Queued or sent both count; the question is whether
            // this device has ever stated one, not whether it landed.
            const found = await collections.pmdUnlockLedger
                .find({ selector: { kind: 'baseline' }, limit: 1 })
                .exec();
            return found.length > 0;
        } catch {
            // Unknown reads as "yes" so a broken collection cannot make every
            // session emit another baseline at the server.
            return true;
        }
    }

    /** Everything still owed, oldest first — flush order is arrival order. */
    async queued(limit: number = UNLOCK_LEDGER_CONFIG.maxBatch): Promise<PmdUnlockLedgerRow[]> {
        try {
            const collections = await this.db.collections();
            const docs = await collections.pmdUnlockLedger
                .find({ selector: { status: 'queued' } })
                .exec();
            return docs
                .map(doc => doc.toJSON() as PmdUnlockLedgerRow)
                .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id))
                .slice(0, limit);
        } catch {
            return [];
        }
    }

    /**
     * Mark what the server confirmed it holds. Rows become tombstones rather
     * than disappearing; `prune` keeps the tail bounded.
     */
    async settle(eventIds: readonly string[]): Promise<void> {
        if (eventIds.length === 0) return;
        try {
            const collections = await this.db.collections();
            const sentAt = new Date().toISOString();
            for (const id of eventIds) {
                const doc = await collections.pmdUnlockLedger.findOne(id).exec();
                if (!doc || doc.status === 'sent') continue;
                await doc.incrementalPatch({ status: 'sent', sentAt });
            }
            await this.prune();
        } catch {
            // Unsettled rows are re-sent on the next flush; the server answers
            // `duplicate` and settles them then. Nothing is lost by failing here.
        }
    }

    /**
     * Keep the tombstone tail bounded. The baseline is NEVER pruned: it is the
     * durable marker that says this device has already stated its cold start,
     * and losing it would have every reinstall-free session emit another one.
     */
    private async prune(keep = UnlockLedgerStore.TOMBSTONE_LIMIT): Promise<void> {
        const collections = await this.db.collections();
        const docs = await collections.pmdUnlockLedger
            .find({ selector: { status: 'sent' } })
            .exec();
        const prunable = docs.filter(doc => doc.kind !== 'baseline');
        if (prunable.length <= keep) return;
        const stale = prunable
            .map(doc => ({ doc, at: (doc.toJSON() as PmdUnlockLedgerRow).sentAt ?? '' }))
            .sort((a, b) => b.at.localeCompare(a.at))
            .slice(keep);
        for (const { doc } of stale) await doc.remove();
    }
}

/**
 * Cap an id list at the contract's ceiling. Over the cap the server's Zod
 * schema would reject the whole event, so a truncated snapshot — which reads
 * as "fewer prerequisites claimed", i.e. never MORE credible — beats a flush
 * that 400s and strands the queue behind it.
 */
function cap(ids: readonly string[]): string[] {
    return ids.length > UNLOCK_LEDGER_CONFIG.maxSnapshotIds
        ? [...ids].slice(0, UNLOCK_LEDGER_CONFIG.maxSnapshotIds)
        : [...ids];
}

/** A fresh event id. `randomUUID` where it exists; a bounded fallback else. */
function newEventId(): string {
    const uuid = globalThis.crypto?.randomUUID;
    if (typeof uuid === 'function') return globalThis.crypto.randomUUID();
    return `ev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
