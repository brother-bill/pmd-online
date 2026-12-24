import type { HttpClient } from '@angular/common/http';
import {
    RosterChangesResponseSchema,
    canonicalJson,
    pmdRoster,
    rosterEntryHash,
    type RosterChangeResult,
    type RosterRow,
    type RosterRowChange,
    type SaveSlotId,
} from '@singularity/pmd-contracts';
import type { RxCollection, WithDeleted } from 'rxdb';
import { RxReplicationState } from 'rxdb/plugins/replication';
import { filter, firstValueFrom, race, Subject, take, timer } from 'rxjs';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { PmdApiSession } from '../../../../shared/lib/http/pmd-api';
import { pmdRoute } from '../../../../shared/lib/http/pmd-route';
import { retryAfterDelayMs } from '../../../../shared/lib/http/retry-after';
import type { PmdRosterEntry } from '../../database/database.service';
import { isAccountMismatch } from '../save-account';
import { isSuperseded } from '../save-revision';
import { RosterBases, batchChanges, planChange, settle, wireEntry, type RosterDoc, type RosterWrite } from './roster-row-changes';

/**
 * The roster's push, over RxDB's replication plugin (doc 96 §6.1): a chunk of
 * its own, fetched the first time a signed-in player meets a server that
 * keeps rows, so the plugin never reaches the boot chunk. `RosterRowsService`
 * decides when it runs; this is one run of it.
 *
 * RxDB finds the changed documents (its checkpoint is a document's last write
 * time and id), keeps the state the server last had of each one, retries, and
 * writes an adopted row into the collection. The handler here turns a batch
 * into `POST /pmd/roster/changes` and the answers back.
 *
 * Three things are arranged around the plugin:
 *
 * - **`RxReplicationState` itself, not `replicateRxCollection`**, with
 *   `toggleOnDocumentVisible` said to be on. The function would add a
 *   listener that PAUSES a hidden tab, and a paused push answers "no
 *   conflicts" for a batch it never sent, which records it as pushed. Without
 *   the flag the plugin fires a fake `mousemove` every 20 seconds to keep the
 *   tab awake. Neither is wanted, and nothing here pauses it.
 * - **No leader election.** Every tab of the slot runs its own over the same
 *   bookkeeping: the server answers a change sent twice `unchanged`, and a
 *   leader frozen in the background would hold every row back.
 * - **`waitBeforePersist`** is set on the running state (the plugin has no
 *   option for it): the wait that makes a burst of writes one batch.
 */

/** What a run asks of `RosterRowsService`. */
export interface RosterRowsHost {
    /** Is this run still the push of the save on the device, for the account signed in? Asked before every send. */
    current(): boolean;
    /** Should a batch nobody is waiting for wait longer (floor play, a hidden page)? */
    busy(): boolean;
    /** Resolves when a batch may leave: at once, or when the PUT in flight is over. */
    clear(): Promise<void>;
    /** The unbacked ids changed. */
    unbackedChanged(ids: ReadonlySet<string>): void;
    /** The server's roster is full: these were not backed up. */
    full(count: number): void;
    /** These left the slot elsewhere: take them off the roster. Answers the ids the save keeps all the same. */
    drop(rows: readonly RosterRow[]): Promise<readonly string[]>;
    /** The server's rows replaced these entries. */
    adopted(pairs: readonly { before: RosterDoc; after: PmdRosterEntry }[]): Promise<void>;
    /**
     * This run is over, by an answer: the session is not ours (`signed-out`),
     * the slot was replaced (`superseded`), the server keeps no rows
     * (`unsupported`), or something this build cannot mend (`broken`).
     */
    ended(why: RosterRowsEnd, error?: unknown): void;
}

export type RosterRowsEnd = 'signed-out' | 'superseded' | 'unsupported' | 'broken';

export interface RosterRowsRun {
    readonly collection: RxCollection<PmdRosterEntry>;
    readonly http: HttpClient;
    readonly session: PmdApiSession;
    readonly account: number;
    readonly slot: SaveSlotId;
    readonly generation: number;
    /** A first start: forget what an earlier run wrote down about the server. */
    readonly fresh: boolean;
    readonly agreed: ReadonlyMap<string, string>;
    readonly unbacked: ReadonlySet<string>;
    /** Local ids re-keyed to a register id: their delete says `adopted`. */
    readonly rekeyed: ReadonlySet<string>;
    readonly host: RosterRowsHost;
}

/** Thrown at the plugin for a batch to be sent again; never reported. */
class RosterRowsRetry extends Error {
    override readonly name = 'RosterRowsRetry';
}

type Sent =
    | { readonly kind: 'answered'; readonly results: readonly RosterChangeResult[] }
    | { readonly kind: 'too-large' }
    | { readonly kind: 'retry'; readonly afterMs: number | null }
    | { readonly kind: 'end'; readonly why: RosterRowsEnd; readonly error?: unknown };

export class RosterRowsReplication {
    private readonly state: RxReplicationState<PmdRosterEntry, never>;
    private readonly bases: RosterBases;
    private readonly unbacked: Set<string>;
    private closed = false;
    private failures = 0;
    private lastSentAt = 0;
    /** A batch that got no answer, or the end of the run: whoever waits on a flush stops waiting. */
    private readonly trouble = new Subject<void>();
    private window: { readonly opened: Promise<void>; readonly open: () => void; timer: ReturnType<typeof setTimeout> } | null = null;
    /** How many flushes are running: nothing waits for company then. */
    private flushing = 0;
    private readonly adoptions: { before: RosterDoc; after: PmdRosterEntry }[] = [];
    private adopting: Promise<void> = Promise.resolve();

    constructor(private readonly run: RosterRowsRun) {
        this.unbacked = new Set(run.unbacked);
        this.bases = new RosterBases(run.agreed, this.unbacked);
        this.state = new RxReplicationState<PmdRosterEntry, never>(
            `pmd-roster-rows-${run.account}-${run.slot}-${run.generation}`,
            run.collection as RxCollection<PmdRosterEntry, unknown, unknown, unknown>,
            '_deleted',
            undefined,
            { batchSize: BALANCE.rosterRows.batchSize, handler: rows => this.push(rows as unknown as RosterWrite[]) },
            true,
            BALANCE.rosterRows.retryMs[0],
            true,
            true,
        );
    }

    /**
     * Start, and resolve true once every Pokémon has been weighed against the
     * server; false when the run ended first.
     */
    async begin(): Promise<boolean> {
        try {
            if (this.run.fresh) await this.forgetBookkeeping();
            if (this.closed) return false;
            this.state.error$.subscribe(error => {
                if (!this.closed && !isRetry(error)) this.end('broken', error);
            });
            await this.state.start();
            const internal = this.state.internalReplicationState;
            if (this.closed || !internal) return false;
            internal.input.waitBeforePersist = () => this.company();
            internal.events.resolvedConflicts.subscribe(({ input, output }) => {
                if (!output._deleted) {
                    this.adoptions.push({ before: input.newDocumentState as RosterDoc, after: plainEntry(output as RosterDoc) });
                }
            });
            internal.events.active.up.pipe(filter(active => !active)).subscribe(() => this.tellAdopted());
            const begun = this.state.awaitInitialReplication().then(() => true);
            return await Promise.race([begun, this.whenClosed()]);
        } catch (error) {
            if (!this.closed) this.end('broken', error);
            return false;
        }
    }

    /** Has this run ended? */
    get over(): boolean {
        return this.closed;
    }

    /** Nothing is waiting to be sent, and nothing being sent. */
    idle(): boolean {
        const internal = this.state.internalReplicationState;
        return !this.closed && this.failures === 0 && !!internal && !internal.events.active.up.getValue();
    }

    /** Send what is waiting now. True once every change is up, false when that took over `ms`, or cannot be done. */
    async flush(ms: number): Promise<boolean> {
        const internal = this.state.internalReplicationState;
        if (!internal) return false;
        const over = race(timer(ms), this.trouble).pipe(take(1));
        const expired = firstValueFrom(over, { defaultValue: undefined }).then(() => false);
        this.flushing++;
        this.window?.open();
        try {
            // A batch in its retry wait goes nowhere until that is over.
            while (!this.closed && this.failures === 0) {
                const quiet = firstValueFrom(internal.events.active.up.pipe(filter(active => !active)), { defaultValue: true });
                if (!(await Promise.race([quiet.then(() => true), expired]))) return false;
                // Adopted rows can move party slots, which is a change too.
                await Promise.race([this.adopting, expired]);
                if (this.idle()) return true;
            }
            return false;
        } finally {
            this.flushing--;
        }
    }

    /** End the run. Nothing leaves from this call on; its checkpoint stays for the next one. */
    close(): Promise<void> {
        if (!this.closed) {
            this.closed = true;
            // A batch in its retry wait looks again at once, and finds it over.
            this.state.retryTime = 0;
            this.trouble.next();
            this.trouble.complete();
            this.window?.open();
        }
        return this.state.cancel().catch(() => undefined);
    }

    private whenClosed(): Promise<false> {
        return firstValueFrom(this.trouble.pipe(filter(() => this.closed)), { defaultValue: undefined }).then(() => false as const);
    }

    private end(why: RosterRowsEnd, error?: unknown): void {
        void this.close();
        this.run.host.ended(why, error);
    }

    /**
     * Drop what an earlier run recorded as the server's: its checkpoint would
     * skip Pokémon, and its states are not what the server holds now. Emptied
     * through a storage instance of its own, which is how the plugin opens it.
     */
    private async forgetBookkeeping(): Promise<void> {
        const { database } = this.run.collection;
        const { collectionName, schema } = await this.state.metaInfoPromise;
        const bookkeeping = await database.storage.createStorageInstance({
            databaseName: database.name,
            collectionName,
            databaseInstanceToken: database.token,
            multiInstance: database.multiInstance,
            options: {},
            schema,
            devMode: false,
        });
        await bookkeeping.remove();
    }

    // ─── when a batch leaves ───

    /**
     * RxDB calls this for every local write and holds it until this resolves:
     * all of a burst wait on one window, and leave together.
     */
    private company(): Promise<void> {
        if (this.closed || this.flushing > 0) return Promise.resolve();
        if (!this.window) {
            let resolve!: () => void;
            const opened = new Promise<void>(settled => (resolve = settled));
            const open = () => {
                if (this.window?.opened === opened) {
                    clearTimeout(this.window.timer);
                    this.window = null;
                }
                resolve();
            };
            const { settleMs, gapMs } = BALANCE.rosterRows;
            const due = () => {
                if (this.window?.opened !== opened) return;
                if (this.run.host.busy()) this.window.timer = setTimeout(due, gapMs);
                else open();
            };
            const wait = Math.max(settleMs, this.lastSentAt + gapMs - Date.now());
            this.window = { opened, open, timer: setTimeout(due, wait) };
        }
        return this.window.opened;
    }

    // ─── a batch ───

    /** RxDB's push handler: resolves to the server states that win over the ones sent. */
    private async push(rows: readonly RosterWrite[]): Promise<WithDeleted<PmdRosterEntry>[]> {
        await this.run.host.clear();
        const changes: RosterRowChange[] = [];
        const unreadable: string[] = [];
        for (const row of rows) {
            const planned = await planChange(row, this.bases, this.run.rekeyed);
            if (planned.kind === 'change') changes.push(planned.change);
            else if (planned.kind === 'unreadable') unreadable.push(planned.id);
        }
        // An entry the contract refuses fails the whole save's parse too, and
        // that is where the player hears of it. Its next change is tried again.
        const kept = new Set(unreadable);
        const results: RosterChangeResult[] = [];
        for (const batch of batchChanges(changes, BALANCE.rosterRows.batchSize)) {
            results.push(...(await this.send(batch, kept)));
        }
        return this.apply(rows, results, kept);
    }

    /**
     * One request, or two halves of it when the server finds it too large. A
     * single change it finds too large stays on the device (`kept`).
     */
    private async send(batch: readonly RosterRowChange[], kept: Set<string>): Promise<readonly RosterChangeResult[]> {
        // Asked at the last moment: the save on the device, or whose it is,
        // may have changed while the batch waited.
        if (this.closed) throw new RosterRowsRetry('over');
        if (!this.run.host.current()) {
            void this.close();
            throw new RosterRowsRetry('over');
        }
        const sent = await this.request(batch);
        // The answer is about a save this device no longer holds.
        if (this.closed || !this.run.host.current()) {
            void this.close();
            throw new RosterRowsRetry('over');
        }
        this.lastSentAt = Date.now();
        switch (sent.kind) {
            case 'answered':
                this.failures = 0;
                return sent.results;
            case 'too-large': {
                if (batch.length === 1) {
                    kept.add(batch[0]!.id);
                    return [];
                }
                const half = Math.ceil(batch.length / 2);
                return [...(await this.send(batch.slice(0, half), kept)), ...(await this.send(batch.slice(half), kept))];
            }
            case 'end':
                this.end(sent.why, sent.error);
                throw new RosterRowsRetry(sent.why);
            case 'retry': {
                const { retryMs } = BALANCE.rosterRows;
                const wait = retryMs[Math.min(this.failures, retryMs.length - 1)]!;
                this.failures++;
                this.state.retryTime = Math.max(wait, sent.afterMs ?? 0);
                this.trouble.next();
                throw new RosterRowsRetry('no answer');
            }
        }
    }

    private async request(batch: readonly RosterRowChange[]): Promise<Sent> {
        const { http, session, account, slot, generation } = this.run;
        const res = await pmdRoute(
            pmdRoster.pmdPushRosterChanges,
            { body: { slot, generation, expectedAccountId: account, changes: [...batch] } },
            { http, schema: RosterChangesResponseSchema, timeoutMs: BALANCE.rosterRows.requestTimeoutMs, session },
        );
        if (res.ok) {
            const { data } = res;
            const about = new Set(data.results.map(result => result.id));
            // Not this batch's answer: sent again, which the server takes for the replay it is.
            if (data.slot !== slot || data.generation !== generation || batch.some(change => !about.has(change.id))) {
                return { kind: 'retry', afterMs: null };
            }
            return { kind: 'answered', results: data.results };
        }
        if (res.refusal === 'signed-out') return { kind: 'end', why: 'signed-out' };
        if (res.refusal !== 'refused' || res.status === 408) {
            return { kind: 'retry', afterMs: res.refusal === 'rate-limited' ? retryAfterDelayMs(res.retryAfter, 0) : null };
        }
        if (res.status === 409 && isSuperseded(res.body)) return { kind: 'end', why: 'superseded' };
        if (res.status === 409 && isAccountMismatch(res.body)) return { kind: 'end', why: 'signed-out' };
        if (res.status === 404 || res.status === 405) return { kind: 'end', why: 'unsupported' };
        if (res.status === 413) return { kind: 'too-large' };
        return { kind: 'end', why: 'broken', error: new Error(`roster rows refused with ${res.status}`) };
    }

    private async apply(
        rows: readonly RosterWrite[],
        results: readonly RosterChangeResult[],
        kept: ReadonlySet<string>,
    ): Promise<WithDeleted<PmdRosterEntry>[]> {
        const sent = new Map(rows.map(row => [row.newDocumentState.id, row.newDocumentState]));
        const before = [...this.unbacked].sort().join();
        const winners: WithDeleted<PmdRosterEntry>[] = [];
        const gone: RosterRow[] = [];
        let full = 0;
        for (const id of kept) this.unbacked.add(id);
        for (const result of results) {
            const { id } = result;
            const settled = settle(result);
            if (settled.kind === 'unbacked') {
                this.unbacked.add(id);
                if (settled.full) full++;
                continue;
            }
            this.unbacked.delete(id);
            if (settled.kind === 'drop' && !sent.get(id)?._deleted) gone.push(settled.row);
            if (settled.kind !== 'adopt') continue;
            this.bases.adopted(settled.doc, settled.server, await rosterEntryHash(settled.server));
            // The same Pokémon in the server's spelling: nothing to write, and
            // RxDB would forget the answer if it were handed over as a conflict.
            const local = sent.get(id);
            const own = local && !local._deleted ? wireEntry(local) : null;
            const theirs = wireEntry(settled.doc);
            if (own && theirs && canonicalJson(own) === canonicalJson(theirs)) continue;
            winners.push({ ...settled.doc, _deleted: false });
        }
        // Removed through the save, which fills a vacated leader slot; the
        // delete that makes finds a tombstone and changes nothing.
        if (gone.length > 0) for (const id of await this.run.host.drop(gone)) this.unbacked.add(id);
        if ([...this.unbacked].sort().join() !== before) this.run.host.unbackedChanged(this.unbacked);
        if (full > 0) this.run.host.full(full);
        return winners;
    }

    private tellAdopted(): void {
        if (this.adoptions.length === 0) return;
        const pairs = this.adoptions.splice(0);
        this.adopting = this.adopting.then(() => this.run.host.adopted(pairs));
    }
}

/** RxDB's own fields off a stored document. */
function plainEntry(doc: RosterDoc): PmdRosterEntry {
    const { _deleted, _meta, _rev, _attachments, ...entry } = doc as RosterDoc & Record<'_meta' | '_rev' | '_attachments', unknown>;
    return entry;
}

function isRetry(error: unknown): boolean {
    const errors = (error as { parameters?: { errors?: readonly { name?: string }[] } } | null)?.parameters?.errors;
    return !!errors?.some(inner => inner.name === 'RosterRowsRetry');
}
