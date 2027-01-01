import type { HttpClient } from '@angular/common/http';
import {
    RosterChangesResponseSchema,
    canonicalJson,
    pmdRoster,
    type RosterChangeResult,
    type RosterRow,
    type RosterRowChange,
    type SaveSlotId,
} from '@singularity/pmd-contracts';
import { getAssumedMasterState, type RxCollection, type RxStorageInstanceReplicationState, type WithDeleted } from 'rxdb';
import { RxReplicationState } from 'rxdb/plugins/replication';
import { filter, firstValueFrom, race, Subject, take, timer } from 'rxjs';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { PmdApiSession } from '../../../../shared/lib/http/pmd-api';
import { pmdRoute } from '../../../../shared/lib/http/pmd-route';
import { retryAfterDelayMs } from '../../../../shared/lib/http/retry-after';
import type { PmdRosterEntry } from '../../database/database.service';
import { isAccountMismatch } from '../save-account';
import type { SaveCorrectionEntry } from '../save-correction';
import { isSuperseded } from '../save-revision';
import { rosterEntryDoc, withRosterLocal } from '../../save/roster-entry-doc';
import {
    RosterBases,
    batchChanges,
    fillChange,
    filledResult,
    mergeRoster,
    planChange,
    sameText,
    settle,
    wireEntry,
    type RosterDoc,
    type RosterWrite,
} from './roster-row-changes';
import { pullRosterRows, type RosterRowsRead } from './roster-rows-read';
import type { RosterMerge, WireRoster } from './roster-rows-sync';

/**
 * The roster's push and its incremental pull, over RxDB's replication plugin
 * (doc 96 §6.1, §13): a chunk of
 * its own, fetched the first time a signed-in player meets a server that
 * keeps rows, so the plugin never reaches the boot chunk. `RosterRowsService`
 * decides when it runs; this is one run of it.
 *
 * RxDB finds the changed documents (its checkpoint is a document's last write
 * time and id), keeps the state the server last had of each one, retries, and
 * writes an adopted row into the collection. The handler here turns a batch
 * into `POST /pmd/roster/changes` and the answers back. The other way, `pull`
 * reads what other devices changed (`GET /pmd/roster`), and RxDB writes it
 * into the collection unless the Pokémon has a change here that is not up
 * yet: the push settles that one (`settle`).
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
    /** The unbacked ids changed, or which of them are `foreign`. */
    unbackedChanged(ids: ReadonlySet<string>, foreign: ReadonlySet<string>): void;
    /** The server's roster is full: these were not backed up. */
    full(count: number): void;
    /** The server stored these values otherwise than sent, and the rows it answered are adopted. */
    corrected(entries: readonly SaveCorrectionEntry[]): void;
    /** The server took a change to a sealed Pokémon: its register's copy of it (the mirror) moved. */
    sealedPushed(): void;
    /** These left the slot elsewhere: take them off the roster. Answers the ids the save keeps all the same. */
    drop(rows: readonly RosterRow[]): Promise<readonly string[]>;
    /** The server's rows were written into the roster: over `before`, or as a new Pokémon (null). */
    adopted(pairs: readonly RosterAdoption[]): Promise<void>;
    /** A pull is in the roster whole: every row read, and every Pokémon that left gone. */
    pulled(): void;
    /** Has the server said it holds rows after `since`? */
    behind(since: number): boolean;
    /** Rows are about to change the roster (`RosterRowsListener.pulling`). */
    pulling(): Promise<(merge: RosterMerge) => void>;
    /**
     * Keep the save from being replaced until `written` settles, so rows of one
     * save are never written into the next. False when it already was.
     */
    holdSave(written: Promise<unknown>): Promise<boolean>;
    /**
     * This run is over, by an answer: the session is not ours (`signed-out`),
     * the slot was replaced (`superseded`), the server keeps no rows
     * (`unsupported`), or something this build cannot mend (`broken`).
     */
    ended(why: RosterRowsEnd, error?: unknown): void;
}

export interface RosterAdoption {
    readonly before: PmdRosterEntry | null;
    readonly after: PmdRosterEntry;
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
    /** A first start: the roster on the device is the server's as read up to here. 0: it may not be. */
    readonly since: number;
    readonly agreed: ReadonlyMap<string, string>;
    readonly unbacked: ReadonlySet<string>;
    readonly foreign: ReadonlySet<string>;
    /** Local ids re-keyed to a register id: their delete says `adopted`. */
    readonly rekeyed: ReadonlySet<string>;
    readonly host: RosterRowsHost;
}

/** RxDB's pull checkpoint: the last row read (`RosterPage.nextSince`). */
interface RosterCheckpoint {
    readonly since: number;
}

type ProtocolState = RxStorageInstanceReplicationState<PmdRosterEntry>;

/** How often one pull starts over because a push of this device's crossed it. */
const PULL_TRIES = 3;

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
    private readonly state: RxReplicationState<PmdRosterEntry, RosterCheckpoint>;
    private readonly bases: RosterBases;
    private readonly unbacked: Set<string>;
    /** Those of `unbacked` the server called another account's, or another save slot's. */
    private readonly foreign: Set<string>;
    private closed = false;
    private failures = 0;
    private lastSentAt = 0;
    /** A batch that got no answer, or the end of the run: whoever waits on a flush stops waiting. */
    private readonly trouble = new Subject<void>();
    private window: { readonly opened: Promise<void>; readonly open: () => void; timer: ReturnType<typeof setTimeout> } | null = null;
    /** How many flushes are running: nothing waits for company then. */
    private flushing = 0;
    private readonly adoptions: RosterAdoption[] = [];
    private adopting: Promise<void> = Promise.resolve();
    /** Every row up to here is on this device. */
    private since: number;
    /** The highest row an answer to a push made this device take, ahead of the pull that reads the rest. */
    private heard = 0;
    /** A pull is being written: Pokémon that left are gone before the ones that arrived are in. */
    private writing = false;
    /** The next pull asks, whether or not the server is known to hold more. */
    private asked = false;
    /** One more at each push request's start and at its end. */
    private pushes = 0;
    /**
     * RxDB's push queue as it was last seen empty. Its `active` flag alone can
     * say false with a batch on its way: a wait for company that ends after
     * another pass took its change finds nothing to do, and says so.
     */
    private quiet: Promise<unknown> | null = null;
    /** This build cannot read what the server answers a pull with. The push goes on. */
    private unreadable = false;

    constructor(private readonly run: RosterRowsRun) {
        this.unbacked = new Set(run.unbacked);
        this.foreign = new Set(run.foreign);
        this.since = run.since;
        this.bases = new RosterBases(run.agreed, this.unbacked);
        this.state = new RxReplicationState<PmdRosterEntry, RosterCheckpoint>(
            `pmd-roster-rows-${run.account}-${run.slot}-${run.generation}`,
            run.collection as RxCollection<PmdRosterEntry, unknown, unknown, unknown>,
            '_deleted',
            {
                // `pull` reads to the end by itself. A full batch would make
                // RxDB ask again at once, inside the hold on the save.
                batchSize: Number.MAX_SAFE_INTEGER,
                handler: checkpoint => this.pull(checkpoint),
                // Kept by RxDB with the push's own: a later run goes on from it.
                ...(run.fresh ? { initialCheckpoint: { since: run.since } } : {}),
            },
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
            internal.events.active.up.pipe(filter(active => !active)).subscribe(() => {
                const { up } = internal.streamQueue;
                void up.then(() => (this.quiet = up));
            });
            internal.events.processed.down.subscribe(({ previous, document }) => {
                if (document._deleted) return;
                const before = previous && !previous._deleted ? plainEntry(previous as RosterDoc) : null;
                this.adoptions.push({ before, after: plainEntry(document as RosterDoc) });
            });
            internal.events.active.up.pipe(filter(active => !active)).subscribe(() => this.tellAdopted());
            internal.events.active.down.pipe(filter(active => !active)).subscribe(() => this.tellAdopted());
            // The push's half of it: the first pull may wait on a slow link
            // without making a save PUT wait with it.
            return await this.weighed(internal);
        } catch (error) {
            if (!this.closed) this.end('broken', error);
            return false;
        }
    }

    /** Has this run ended? */
    get over(): boolean {
        return this.closed;
    }

    /**
     * Is the roster here one the server held at one moment, give or take this
     * device's own changes? Not while a pull is being written, nor after a
     * single row won over a change from here and the rows beside it are unread.
     */
    whole(): boolean {
        return !this.writing && this.heard <= this.since;
    }

    /** Nothing is waiting to be sent, and nothing being sent. */
    idle(): boolean {
        const internal = this.state.internalReplicationState;
        return (
            !this.closed &&
            this.failures === 0 &&
            !!internal &&
            !internal.events.active.up.getValue() &&
            this.quiet === internal.streamQueue.up
        );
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
                if ((await Promise.race([internal.streamQueue.up, expired])) === false) return false;
                // Adopted rows can move party slots, which is a change too.
                await Promise.race([this.adopting, expired]);
                if (this.idle()) return true;
            }
            return false;
        } finally {
            this.flushing--;
        }
    }

    /**
     * Read what other devices changed: when the server is known to hold more
     * than this device has read, or in any case when `asked`.
     */
    catchUp(asked = false): void {
        // RxDB looks for changes to push at the same time, and those wait too.
        if (this.closed || !this.state.internalReplicationState || this.run.host.busy()) return;
        if (!asked && !this.run.host.behind(this.since)) return;
        this.asked ||= asked;
        this.state.reSync();
    }

    /** End the run. Nothing leaves from this call on; its checkpoint stays for the next one. */
    close(): Promise<void> {
        if (!this.closed) {
            this.closed = true;
            // A batch in its retry wait looks again at once, and finds it over.
            // Not 0: RxDB throws on that, outside its own error handling.
            this.state.retryTime = 1;
            this.trouble.next();
            this.trouble.complete();
            this.window?.open();
        }
        return this.state.cancel().catch(() => undefined);
    }

    private whenClosed(): Promise<false> {
        return firstValueFrom(this.trouble.pipe(filter(() => this.closed)), { defaultValue: undefined }).then(() => false as const);
    }

    /** Every Pokémon was weighed against the server once (true), or the run is over. */
    private weighed(internal: ProtocolState): Promise<boolean> {
        return Promise.race([firstValueFrom(internal.firstSyncDone.up.pipe(filter(done => done))), this.whenClosed()]);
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
        // Told off what the server first said: a row filled in after it carries no clamps.
        const corrections = correctionsOf(rows, results);
        const winners = await this.apply(rows, await this.fill(rows, results, kept), kept);
        if (corrections.length > 0) this.run.host.corrected(corrections);
        return winners;
    }

    /**
     * Rows that won over a change from here and leave out what this device
     * knows of the Pokémon (`fillChange`): written again with it, on top of
     * the server's word. Kept on the device alone it would never leave: RxDB
     * takes an adopted row for what the server holds.
     */
    private async fill(
        rows: readonly RosterWrite[],
        results: readonly RosterChangeResult[],
        kept: Set<string>,
    ): Promise<readonly RosterChangeResult[]> {
        const local = new Map(rows.map(row => [row.newDocumentState.id, row.newDocumentState]));
        const fills = new Map<string, { readonly change: RosterRowChange; readonly row: RosterRow }>();
        for (const result of results) {
            const settled = settle(result);
            if (settled.kind !== 'adopt' || !('row' in result) || !result.row) continue;
            const change = await fillChange(settled.server, withRosterLocal(settled.doc, local.get(result.id)));
            if (change) fills.set(result.id, { change, row: result.row });
        }
        const answers = new Map<string, RosterChangeResult>();
        for (const batch of batchChanges([...fills.values()].map(fill => fill.change), BALANCE.rosterRows.batchSize)) {
            for (const answer of await this.send(batch, kept)) {
                const { change, row } = fills.get(answer.id)!;
                answers.set(answer.id, filledResult(change, answer, row));
            }
        }
        return results.map(result => answers.get(result.id) ?? result);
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
        this.pushes++;
        try {
            return await this.post(batch);
        } finally {
            this.pushes++;
        }
    }

    private async post(batch: readonly RosterRowChange[]): Promise<Sent> {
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
        const before = this.unbackedNow();
        const winners: WithDeleted<PmdRosterEntry>[] = [];
        const gone: RosterRow[] = [];
        let full = 0;
        let sealed = false;
        for (const id of kept) this.unbacked.add(id);
        for (const result of results) {
            const { id } = result;
            const settled = settle(result);
            if (settled.kind === 'unbacked') {
                this.leaveUnbacked(id, settled.why === 'foreign');
                if (settled.why === 'full') full++;
                continue;
            }
            sealed ||= movedMirror(result, sent.get(id));
            this.backedAgain(id);
            if (settled.kind === 'drop' && !sent.get(id)?._deleted) gone.push(settled.row);
            if (settled.kind !== 'adopt') continue;
            if ('row' in result && result.row) this.heard = Math.max(this.heard, result.row.seq);
            const local = sent.get(id);
            const doc = withRosterLocal(settled.doc, local);
            await this.bases.adopted(doc, settled.server);
            // The same Pokémon in the server's spelling: nothing to write, and
            // RxDB would forget the answer if it were handed over as a conflict.
            const own = local && !local._deleted ? wireEntry(local) : null;
            const theirs = wireEntry(doc);
            if (own && theirs && canonicalJson(own) === canonicalJson(theirs)) continue;
            winners.push({ ...doc, _deleted: false });
        }
        // Removed through the save, which fills a vacated leader slot; the
        // delete that makes finds a tombstone and changes nothing.
        if (gone.length > 0) for (const id of await this.run.host.drop(gone)) this.leaveUnbacked(id, false);
        if (this.unbackedNow() !== before) this.run.host.unbackedChanged(this.unbacked, this.foreign);
        if (full > 0) this.run.host.full(full);
        if (sealed) this.run.host.sealedPushed();
        return winners;
    }

    /** `id` stays on this device with no row, by the server's word on it now. */
    private leaveUnbacked(id: string, foreign: boolean): void {
        this.unbacked.add(id);
        if (foreign) this.foreign.add(id);
        else this.foreign.delete(id);
    }

    private backedAgain(id: string): void {
        this.unbacked.delete(id);
        this.foreign.delete(id);
    }

    /** Both sets as one text, to see whether an answer changed either. */
    private unbackedNow(): string {
        return [this.unbacked, this.foreign].map(ids => [...ids].sort().join()).join('|');
    }

    // ─── the pull ───

    /**
     * RxDB's pull handler: the rows after `checkpoint`, and where the next pull
     * starts. Nothing, when there is nothing to ask or no answer: the push must
     * not wait on a pull, and the next `catchUp` asks again.
     *
     * RxDB writes a pulled row only over a Pokémon whose last write the server
     * is known to have, so the first pull waits until the push has weighed
     * every Pokémon.
     */
    private async pull(checkpoint: RosterCheckpoint | undefined): Promise<{ checkpoint: RosterCheckpoint | undefined; documents: WithDeleted<PmdRosterEntry>[] }> {
        const { host } = this.run;
        const nothing = { checkpoint, documents: [] };
        const internal = this.state.internalReplicationState as ProtocolState;
        if (!(await this.weighed(internal))) throw new RosterRowsRetry('over');
        this.since = Math.max(this.since, checkpoint?.since ?? 0);
        const { asked } = this;
        this.asked = false;
        if (this.unreadable || host.busy() || !(asked || host.behind(this.since))) return nothing;
        let filled = false;
        for (let tries = 0; tries < PULL_TRIES; tries++) {
            const { pushes } = this;
            // A read from 0 leaves tombstones out: what the server had and
            // does not answer with is gone.
            let had = this.since === 0 ? await this.backed(internal) : null;
            let read = await pullRosterRows(this.run, this.since);
            if (read.kind === 'too-old') {
                had = await this.backed(internal);
                read = await pullRosterRows(this.run, 0);
            }
            if (this.closed || !host.current()) {
                void this.close();
                throw new RosterRowsRetry('over');
            }
            if (read.kind !== 'read') {
                this.notPulled(read.kind);
                return nothing;
            }
            // Read before a change of this device's own landed: an older word
            // about that Pokémon than the one just given.
            if (this.pushes !== pushes) continue;
            // Once a pull: a server that will not take it is not asked in a circle.
            if (filled || !(await this.fillPulled(read.rows))) return this.deliver(internal, read, had);
            filled = true;
        }
        return nothing;
    }

    /**
     * `fill` for rows that are read: an older build wrote one, and left out
     * what this device knows. True when any was sent, and the rows are then
     * read again.
     */
    private async fillPulled(rows: ReadonlyMap<string, RosterRow>): Promise<boolean> {
        const here = await this.run.collection.findByIds([...rows.keys()]).exec();
        const changes: RosterRowChange[] = [];
        for (const { id, entry } of rows.values()) {
            const own = here.get(id);
            const change = entry && own && (await fillChange(entry, withRosterLocal(rosterEntryDoc(entry), own.toJSON() as PmdRosterEntry)));
            if (change) changes.push(change);
        }
        if (changes.length === 0) return false;
        await this.run.host.clear();
        const kept = new Set<string>();
        for (const batch of batchChanges(changes, BALANCE.rosterRows.batchSize)) await this.send(batch, kept);
        return true;
    }

    private notPulled(why: Exclude<RosterRowsRead['kind'], 'read'>): void {
        if (why === 'superseded') this.end('superseded');
        else if (why === 'signed-out' || why === 'not-ours') this.end('signed-out');
        else if (why === 'unreadable') this.unreadable = true;
    }

    /** The Pokémon here that the server is known to hold. */
    private async backed(internal: ProtocolState): Promise<string[]> {
        const ids = (await this.run.collection.find().exec()).map(doc => doc.id);
        const assumed = await getAssumedMasterState(internal, ids);
        return ids.filter(id => assumed[id] && !assumed[id]!.docData._deleted && !this.unbacked.has(id));
    }

    private async deliver(
        internal: ProtocolState,
        read: Extract<RosterRowsRead, { kind: 'read' }>,
        had: readonly string[] | null,
    ): Promise<{ checkpoint: RosterCheckpoint; documents: WithDeleted<PmdRosterEntry>[] }> {
        const { host, collection, slot, generation } = this.run;
        const absent = (had ?? []).filter(id => !read.rows.has(id));
        const here = await collection.findByIds([...read.rows.keys(), ...absent]).exec();
        const assumed = await getAssumedMasterState(internal, [...here.keys()]);
        /** Is the Pokémon here with nothing about it still to send? The push asks the server about any other. */
        const settled = (id: string) => {
            const local = here.get(id);
            const known = assumed[id]?.docData;
            const [own, theirs] = [local && wireEntry(local.toJSON()), known && !known._deleted ? wireEntry(known) : null];
            return !!own && !!theirs && sameText(own, theirs);
        };
        const before = this.unbackedNow();

        const arrived: WireRoster = [];
        const documents: WithDeleted<PmdRosterEntry>[] = [];
        const gone: RosterRow[] = [];
        let changed = false;
        for (const row of read.rows.values()) {
            if (row.entry) {
                const own = here.get(row.id);
                // This device's own changes come back here too.
                const doc = withRosterLocal(rosterEntryDoc(row.entry), own?.toJSON() as PmdRosterEntry | undefined);
                await this.bases.adopted(doc, row.entry);
                this.backedAgain(row.id);
                documents.push({ ...doc, _deleted: false });
                const theirs = wireEntry(doc);
                const ours = own ? wireEntry(own.toJSON()) : null;
                if (!theirs || (ours && sameText(ours, theirs))) continue;
                changed = true;
                arrived.push(theirs);
            } else if (settled(row.id)) {
                // Another account's (or slot's): it stays, as beside a PUT (`settle`).
                if (row.deletedReason === 'foreign') this.leaveUnbacked(row.id, true);
                else gone.push(row);
            }
        }
        for (const id of absent) {
            if (!settled(id)) continue;
            // The register still knows a sealed one, so the server is asked
            // about it with its next change instead.
            if (here.get(id)?.registered) this.leaveUnbacked(id, false);
            else gone.push({ id, slot, generation, seq: read.since, entry: null });
        }

        const pulled = changed || gone.length > 0 ? await host.pulling() : null;
        this.writing = pulled !== null;
        // Through the save, which fills a vacated leader slot.
        for (const { id } of gone) this.bases.gone(id);
        const stay = gone.length > 0 ? await host.drop(gone) : [];
        for (const id of stay) this.leaveUnbacked(id, false);
        if (this.unbackedNow() !== before) host.unbackedChanged(this.unbacked, this.foreign);

        // Tombstones of what is not here: nothing to write, but a pull that
        // hands RxDB no document at all does not move its checkpoint.
        const tombstones = [...read.rows.values()].filter(row => !row.entry).map(row => row.id);
        for (const doc of await collection.storageInstance.findDocumentsById(tombstones, true)) {
            if (doc._deleted) documents.push({ ...plainEntry(doc as RosterDoc), _deleted: true });
        }

        const written = firstValueFrom(internal.events.active.down.pipe(filter(active => !active)), { defaultValue: false }).then(() =>
            // Ended meanwhile: a write already on its way still lands.
            internal.events.canceled.getValue() ? internal.streamQueue.down : undefined,
        );
        if (!(await host.holdSave(written)) || this.closed) {
            void this.close();
            throw new RosterRowsRetry('over');
        }
        this.since = Math.max(this.since, read.since);
        if (pulled) {
            const left = new Set(gone.map(row => row.id).filter(id => !stay.includes(id)));
            void written.then(() => {
                this.writing = false;
                if (this.closed) return;
                // After the party's slots are put right (`adopted`).
                void this.adopting.then(() => host.pulled());
                pulled(roster => mergeRoster(roster, arrived, left));
                // Have the push see those deletes now, as nothing to send: only
                // this page knows (`RosterBases.gone`), and the next would send them.
                if (left.size > 0) this.window?.open();
            });
        }
        return { checkpoint: { since: read.since }, documents };
    }

    private tellAdopted(): void {
        if (this.adoptions.length === 0) return;
        const pairs = this.adoptions.splice(0);
        this.adopting = this.adopting.then(() => this.run.host.adopted(pairs));
    }
}

/**
 * Did `result` leave the register's mirror of a sealed Pokémon as this device
 * sent it? `unchanged` too: a first try whose answer was lost had moved it. A
 * delete never does (the register row stays until it is released).
 */
function movedMirror(result: RosterChangeResult, sent: RosterDoc | undefined): boolean {
    return result.outcome !== 'conflict' && result.outcome !== 'refused' && sent?._deleted !== true && sent?.registered === true;
}

/**
 * The values the server clamped in these Pokémon, as a save's own clamps are
 * told (`save-correction.ts`): a row's paths start at the entry, a save's at
 * its place in the roster, which names nothing here.
 */
function correctionsOf(rows: readonly RosterWrite[], results: readonly RosterChangeResult[]): SaveCorrectionEntry[] {
    const sent = new Map(rows.map(row => [row.newDocumentState.id, row.newDocumentState]));
    return results.flatMap(result => {
        if (result.outcome !== 'adjusted') return [];
        const entry = sent.get(result.id);
        const subject = entry ? entry.nickname || entry.species : null;
        return (result.clamps ?? []).map(clamp => ({ ...clamp, path: `roster.0.${clamp.path}`, subject }));
    });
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
