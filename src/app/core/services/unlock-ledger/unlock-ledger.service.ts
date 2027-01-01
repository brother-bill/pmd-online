import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
    RecordUnlocksRequestSchema,
    RecordUnlocksResponseSchema,
    UNLOCK_LEDGER_CONFIG,
    UnlockEventSchema,
    pmdSave,
} from '@singularity/pmd-contracts';
import type { UnlockEvent } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { BuildVersionService } from '../build-version/build-version.service';
import { StoryDevStateService } from '../dev-state/story-dev-state.service';
import { SaveService } from '../save/save.service';
import { UnlockLedgerStore } from './unlock-ledger.store';
import type { PmdUnlockLedgerRow } from '../database/database.service';
import { SAVE_SYNC } from '../../../shared/config/balance.config';
import { pmdRoute } from '../../../shared/lib/http/pmd-route';

/**
 * The unlock audit ledger's flush (owner, 2026-09-21).
 *
 * `UnlockLedgerStore` queues; this drains. It is the only thing in the client
 * that talks to `POST /pmd/unlocks`, and it is deliberately as boring as the
 * register's queue drain (doc 28 §5), for the same three reasons:
 *
 *  1. **It never blocks gameplay.** Nothing awaits it, it never throws, and a
 *     server that is down costs a delayed record rather than a delayed unlock.
 *     Progression stays offline (doc 21 §6, OFF-1) and always will.
 *  2. **It never blocks on being signed in.** A signed-out player accumulates
 *     rows and flushes them when they sign in. The ledger is about an ACCOUNT,
 *     so there is nowhere to send a guest's rows until there is an account.
 *  3. **It dequeues only what the server said it holds.** The response names
 *     every settled eventId; anything not named stays queued and goes again.
 *
 * ── The baseline ───────────────────────────────────────────────────────────
 *
 * Every save that predates this feature already holds unlocks nothing
 * recorded, so the first flush from a device leads with a `baseline` event
 * stating what the save already had. The server seeds its ground truth from
 * the earliest one and audits every later row against it — see
 * `checkUnlockLedger`'s header. Without it, the first honest region open on an
 * established account would be flagged for standing on clears the ledger never
 * saw, which is noise, and a ledger whose flags are mostly noise is a ledger
 * nobody reads.
 */
@Injectable({ providedIn: 'root' })
export class UnlockLedgerService {
    private readonly auth = inject(PmdAuthService);
    /** api-time's `/pmd/unlocks`, through its route definition (`pmdRoute`). */
    private readonly http = inject(HttpClient);
    private readonly save = inject(SaveService);
    private readonly store = inject(UnlockLedgerStore);
    private readonly build = inject(BuildVersionService);
    private readonly storyDev = inject(StoryDevStateService);

    /** Collapses concurrent flushes into one; see `flush`. */
    private inFlight: Promise<void> | null = null;

    /**
     * Send what the server has not heard yet. Safe to call at any time and
     * from anywhere: signed out, offline or mid-flush it resolves to a no-op
     * and the queue keeps its rows.
     *
     * Shared rather than queued, like `RegistryService.syncPending`: two
     * callers arriving together (a hub entry and a checkpoint push in the same
     * tick) join one drain instead of racing two, which would have both read
     * the same queue and send the same batch twice.
     */
    flush(): Promise<void> {
        this.inFlight ??= this.drain().finally(() => {
            this.inFlight = null;
        });
        return this.inFlight;
    }

    private async drain(): Promise<void> {
        // The story browser's dev slot unlocks for a save nobody played; its
        // rows stay queued and go with that save when the real one is put back.
        if (this.storyDev.active()) return;
        if (!this.auth.isSignedIn()) return;

        // Never ahead of the baseline: the server judges every row by it.
        if (!(await this.ensureBaseline())) return;

        // One batch per flush, not a loop until empty. The queue only fills at
        // the pace a player unlocks things, and a client that drained a
        // thousand rows in a burst on first sign-in would look exactly like
        // the thing this ledger is for.
        const rows = await this.store.queued(UNLOCK_LEDGER_CONFIG.maxBatch);
        if (rows.length === 0) return;

        const events: UnlockEvent[] = [];
        const unsendable: string[] = [];
        for (const row of rows) {
            const event = toEvent(row);
            if (event) events.push(event);
            else unsendable.push(row.id);
        }
        // A row this build cannot make sense of — a kind a NEWER build wrote,
        // a field the schema no longer accepts — is refused by the server on
        // every attempt, so it is settled rather than retried. Unconditionally,
        // not only when the whole batch is bad: a queue read is bounded at
        // `maxBatch`, so a handful of permanently-bad rows left in it would sit
        // at the front forever and starve everything behind them.
        await this.store.settle(unsendable);
        if (events.length === 0) return;

        const settled = await this.post(events);
        if (settled) await this.store.settle(settled);
    }

    /**
     * Emit the cold-start statement once per device, ahead of everything else.
     *
     * It goes through the same queue as any other event — so an offline first
     * session still records it, and so it carries the same idempotency — but
     * it is written here rather than at a grant site because there is no grant
     * behind it. It states a starting position, which is a thing that is true
     * before anything happens.
     *
     * False while it is not stated, because something it needs could not be
     * read: everything stays queued, and the next flush tries again.
     */
    private async ensureBaseline(): Promise<boolean> {
        const stated = await this.store.hasBaseline();
        if (stated !== false) return stated === true;
        const profile = await this.save.getProfile().catch(() => null);
        if (!profile) return false;
        // The home is stated too, explicitly: a tier, or null for none. A
        // baseline that left it out read as "owns no home" on the server, and
        // the first deed an established home-owner bought after it was
        // flagged `home-tier-skipped` (2026-09-23). A home that cannot be
        // read is left UNSTATED rather than guessed — the server treats that
        // as "not told", which costs a check rather than an honest player.
        const home = await Promise.resolve()
            .then(() => this.save.getHome())
            .catch(() => null);
        const homeTier = home ? (home.tier ?? null) : undefined;
        const progress = await this.store.progress();
        if (!progress) return false;
        await this.store.record(
            'baseline',
            'baseline',
            await this.store.snapshot(profile, homeTier === undefined ? {} : { homeTier }, progress),
        );
        return (await this.store.hasBaseline()) === true;
    }

    private async post(events: UnlockEvent[]): Promise<string[] | null> {
        // The deploy's own stamp (`version.json`, e.g. `2026.09.23+abc1234`),
        // so an operator can tell builds apart. It replaced a hand-bumped
        // `environment.clientVersion` that was never bumped: every row since
        // the ledger shipped said `pmd-0.0.1`. `load()` is the boot's own
        // fetch, shared and never rejecting, so this only waits when a flush
        // beats it; a build with no stamp reports `dev`.
        await this.build.load();
        const body = RecordUnlocksRequestSchema.safeParse({
            clientVersion: this.build.version().slice(0, CLIENT_VERSION_MAX),
            events,
        });
        // Local validation against the exact schema the server enforces, for
        // the same reason `buildSaveBlob` parses before it PUTs: a 400 on a
        // batch strands every row behind it, and a shape we can see is wrong
        // here is one we never had to learn about from a round trip.
        if (!body.success) return null;

        const res = await pmdRoute(
            pmdSave.pmdRecordUnlocks,
            // Parsed against the contract's own schema just above.
            { body: body.data },
            { http: this.http, schema: RecordUnlocksResponseSchema, timeoutMs: SAVE_SYNC.unlocksTimeoutMs, session: this.auth },
        );
        // Offline, refused or unreadable: the rows stay queued and the next
        // flush carries them.
        return res.ok ? res.data.settled : null;
    }
}

/** `RecordUnlocksRequestSchema.clientVersion`'s ceiling; over it, the batch 400s. */
const CLIENT_VERSION_MAX = 32;

/**
 * A stored row as the wire wants it, or null when this build cannot make sense
 * of it. Parsing rather than casting because the row came out of a free-form
 * RxDB object that a LATER build may have written — and a row we cannot
 * validate is one the server would reject, so it is better recognised here.
 */
function toEvent(row: PmdUnlockLedgerRow): UnlockEvent | null {
    const parsed = UnlockEventSchema.safeParse({
        eventId: row.id,
        kind: row.kind,
        unlockId: row.unlockId,
        occurredAt: row.occurredAt,
        snapshot: row.snapshot,
    });
    return parsed.success ? parsed.data : null;
}
