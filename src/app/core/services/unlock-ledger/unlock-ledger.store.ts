import { Injectable, inject } from '@angular/core';
import type {
    PrizeSource,
    UnlockKind,
    UnlockPrereqSnapshot,
    UnlockRunRef,
} from '@singularity/pmd-contracts';
import { DEFAULT_SAVE_SLOT, UNLOCK_LEDGER_CONFIG } from '@singularity/pmd-contracts';
import {
    DatabaseService,
    type PmdProfile,
    type PmdProgress,
    type PmdUnlockLedgerRow,
} from '../database/database.service';
import { localRows } from '../database/local-rows';
import { backfillUnlockedIds } from '../progress/progress.service';
import { mintId } from '../../../shared/lib/util/mint-id';
import { activeSaveSlot } from '../save-slots/save-slot-pointer';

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
 * Every database call here goes through `budgeted`, which answers a fallback
 * if the work throws, rejects, or never comes back. An unlock is the player's
 * the moment the game grants it; an outbox row is bookkeeping. A
 * quota-exceeded IndexedDB, a corrupt collection or a database that never
 * finished opening must cost a missing audit row and not a lost rank tier —
 * and the never-settling case is the one a plain try/catch misses, which is
 * why the bound is there and not just the catch. Same posture the register
 * takes on its queue (doc 19 §7: a networked door never becomes an error
 * dialog), applied one layer lower down.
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
     * How long any one database call here may take before it is abandoned.
     *
     * "Never breaks the caller" is not honoured by a try/catch alone: a
     * promise that never SETTLES breaks a caller worse than one that throws,
     * because `markBeat` and `awardRp` await these and a hang there is a beat
     * that never gets marked. `DatabaseService.collections()` waits on a
     * `ready` promise that an initialisation failure never resolves, so the
     * hang is reachable — jsdom with no IndexedDB reaches it every time.
     *
     * Two seconds is far beyond a healthy IndexedDB write and far short of a
     * player noticing. Past it, the audit row is the thing that is lost, which
     * is the failure this whole class is written to prefer.
     */
    static readonly DB_BUDGET_MS = 2_000;

    /** Waits before each new try of a progress read that failed (`snapshot`). Short: a rank-up or a beat waits them out. */
    static readonly READ_AGAIN_MS: readonly number[] = [50, 250];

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
        extra: {
            run?: UnlockRunRef;
            prizeSource?: PrizeSource;
            /** The tier owned, or null for "no home yet" — see the contract field. */
            homeTier?: number | null;
        } = {},
        /** The save's progress, when the caller has read it (`progress`). */
        known?: PmdProgress,
    ): Promise<UnlockPrereqSnapshot> {
        // Guarded three ways, because a snapshot must never be the thing that
        // breaks a rank-up: a stand-in without the method throws SYNCHRONOUSLY
        // (before there is a promise to attach a handler to), a real failure
        // rejects, and an unopened database neither — see `DB_BUDGET_MS`.
        // One that fails is asked again within the same budget: the row is a
        // statement about now, and `[]` says "nothing cleared", not "unknown".
        // Past it the row goes in with empty lists all the same. The check
        // flags what a row claims, never what it leaves out, and a grant with
        // no row at all would flag the honest ones after it. Filling the lists
        // in later is what the ledger must not do (above).
        const progress = known ?? (await this.budgeted(() => this.progressAskedAgain(), null));
        const beats = Object.entries(profile.story?.beats ?? {})
            .filter(([, done]) => done === true)
            // Gates speak service-level ids (`act1.awakening`); the record
            // stores them under a `spine.` prefix. Stripping here is what lets
            // the server's check compare a beat id against the same beat id.
            .map(([key]) => (key.startsWith('spine.') ? key.slice('spine.'.length) : key));

        // The doors the game actually treats as open. A progress doc with no
        // `unlockedIds` — a pre-web save, a fresh one, or the F3 reset, which
        // leaves it absent on purpose — is read through the same lazy
        // backfill `ProgressService` applies, so the snapshot never claims
        // fewer open dungeons than the player can walk into. Reading the raw
        // field sent `[]` for those saves, and a baseline stating `[]` makes
        // the next clear of any backfilled door — Tiny Woods on a fresh save,
        // whatever the chain bound opened after an F3 reset — a
        // `clear-without-unlock`.
        const unlockedIds = progress
            ? (progress.unlockedIds ?? [
                  ...backfillUnlockedIds(progress.highestUnlockedIndex, progress.clearedIds),
              ])
            : [];

        const slot = activeSaveSlot();
        return {
            clearedIds: cap(progress?.clearedIds ?? []),
            unlockedIds: cap(unlockedIds),
            regionIds: cap(progress?.arrivedRegionIds ?? []),
            beats: cap(beats),
            rankPoints: Math.max(0, Math.floor(profile.rankPoints ?? 0)),
            ...(extra.homeTier === undefined ? {} : { homeTier: extra.homeTier }),
            ...(extra.run === undefined ? {} : { run: extra.run }),
            ...(extra.prizeSource === undefined ? {} : { prizeSource: extra.prizeSource }),
            // Which save slot, for the operator reading the ledger; slot 1 says
            // nothing, as every row before slots did.
            ...(slot === DEFAULT_SAVE_SLOT ? {} : { slot }),
        };
    }

    /**
     * The save's progress, or null while it cannot be read. A grant goes into
     * the ledger either way; the baseline, which is stated once and never
     * corrected, waits for it.
     */
    async progress(): Promise<PmdProgress | null> {
        return this.budgeted<PmdProgress | null>(() => this.db.getProgress(), null);
    }

    private progressAskedAgain(waits = UnlockLedgerStore.READ_AGAIN_MS): Promise<PmdProgress> {
        const [wait, ...later] = waits;
        const read = this.db.getProgress();
        if (wait === undefined) return read;
        return read.catch(async () => {
            await new Promise(resolve => setTimeout(resolve, wait));
            return this.progressAskedAgain(later);
        });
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
        options: { occurredAt?: string; isActive?: () => boolean } = {},
    ): Promise<void> {
        if (options.isActive?.() === false) return;
        const row: PmdUnlockLedgerRow = {
            id: mintId('ev-'),
            kind,
            unlockId: unlockId.slice(0, 96),
            // Now, unless the caller says when the unlock LANDED. The server
            // orders a player's history by this stamp, so a grant path that
            // persists its unlock before it gets here (`markBeat`) passes the
            // instant it wrote — otherwise a row written in the gap, whose
            // snapshot already shows the unlock, sorts ahead of it.
            occurredAt: options.occurredAt ?? new Date().toISOString(),
            snapshot: snapshot as unknown as Record<string, unknown>,
            status: 'queued',
        };
        // See the class docblock: a missing audit row is the acceptable failure
        // here, and a thrown (or never-settling) one inside `awardRp` is not.
        await this.budgeted(async () => {
            const collections = await this.db.collections();
            // Budget expiry can release the caller while preparation still
            // runs. A retired owner must not append a false grant later.
            if (options.isActive?.() === false) return;
            await localRows(collections.pmdLocal, 'unlock').insert(row);
        }, undefined);
    }

    /**
     * Has this device ever stated its cold-start baseline? Null when that
     * cannot be read: neither "yes", which would send rows ahead of it, nor
     * "no", which would emit another one every session.
     */
    async hasBaseline(): Promise<boolean | null> {
        return this.budgeted<boolean | null>(async () => {
            const collections = await this.db.collections();
            // `find(...).limit(1)` rather than `findOne` by selector: the
            // primary key here is the eventId, so there is no id to look a
            // baseline up by — it is identified by its KIND, and only a query
            // can ask that. Queued or sent both count; the question is whether
            // this device has ever stated one, not whether it landed.
            const found = await localRows(collections.pmdLocal, 'unlock').find({ kind: 'baseline' }, { limit: 1 });
            return found.length > 0;
        }, null);
    }

    /** Everything still owed, oldest first — flush order is arrival order. */
    async queued(limit: number = UNLOCK_LEDGER_CONFIG.maxBatch): Promise<PmdUnlockLedgerRow[]> {
        return this.budgeted(async () => {
            const collections = await this.db.collections();
            const docs = await localRows(collections.pmdLocal, 'unlock').find({ status: 'queued' });
            return docs
                .map(doc => doc.toJSON() as PmdUnlockLedgerRow)
                .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id))
                .slice(0, limit);
        }, [] as PmdUnlockLedgerRow[]);
    }

    /**
     * Mark what the server confirmed it holds. Rows become tombstones rather
     * than disappearing; `prune` keeps the tail bounded.
     */
    async settle(eventIds: readonly string[]): Promise<void> {
        if (eventIds.length === 0) return;
        // Unsettled rows are re-sent on the next flush; the server answers
        // `duplicate` and settles them then. Nothing is lost by failing here.
        await this.budgeted(async () => {
            const collections = await this.db.collections();
            const sentAt = new Date().toISOString();
            for (const id of eventIds) {
                const doc = await localRows(collections.pmdLocal, 'unlock').findOne(id);
                if (!doc || doc.status === 'sent') continue;
                await doc.incrementalPatch({ status: 'sent', sentAt });
            }
            await this.prune();
        }, undefined);
    }

    /**
     * Run `work`, and answer `fallback` if it throws, rejects, or simply never
     * comes back inside `DB_BUDGET_MS`.
     *
     * The synchronous-throw case is real and easy to miss: `work()` is called
     * inside the promise chain rather than before it, so a stand-in whose
     * method does not exist rejects here instead of blowing past the guard.
     */
    private async budgeted<T>(work: () => Promise<T>, fallback: T): Promise<T> {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            return await Promise.race([
                Promise.resolve().then(work),
                new Promise<T>(resolve => {
                    timer = setTimeout(() => resolve(fallback), UnlockLedgerStore.DB_BUDGET_MS);
                }),
            ]);
        } catch {
            return fallback;
        } finally {
            // Always cleared: a pending timer would keep a test worker (and a
            // closing tab) alive for two seconds after the work already landed.
            if (timer !== undefined) clearTimeout(timer);
        }
    }

    /**
     * Keep the tombstone tail bounded. The baseline is NEVER pruned: it is the
     * durable marker that says this device has already stated its cold start,
     * and losing it would have every reinstall-free session emit another one.
     */
    private async prune(keep = UnlockLedgerStore.TOMBSTONE_LIMIT): Promise<void> {
        const collections = await this.db.collections();
        const docs = await localRows(collections.pmdLocal, 'unlock').find({ status: 'sent' });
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
