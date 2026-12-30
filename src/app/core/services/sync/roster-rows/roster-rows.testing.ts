import { signal } from '@angular/core';
import {
    ROSTER_ROWS,
    ROSTER_ROW_ERRORS,
    RosterChangesRequestSchema,
    rosterEntryHash,
    type PmdSaveBlob,
    type RosterChangeResult,
    type RosterChangesRequest,
    type RosterRow,
    type RosterRowChange,
    type SaveClamp,
} from '@singularity/pmd-contracts';
import { addRxPlugin, createRxDatabase, randomToken, type RxDatabase } from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';
import type { SaveApiRequest } from '../../../../../testing/fake-pmd-save';
import type { PmdApiAnswer } from '../../../../../testing/pmd-api-testing';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DatabaseService, saveCollections } from '../../database/database.service';
import { validatedSaveStorage } from '../../database/save-validation';

/**
 * TEST-ONLY. The two ends the roster's row push runs between: a real RxDB
 * save (memory storage, the app's own collections and validation), and an
 * api-time that keeps rows by the contract's rules.
 */

addRxPlugin(RxDBMigrationSchemaPlugin);

type Entry = PmdSaveBlob['roster'][number];

/** One slot's rows, answering both `/pmd/roster` routes as the contract says (`roster-rows.ts`). */
export class FakeRosterServer {
    generation = 0;
    cap = 1_000;
    readonly rows = new Map<string, RosterRow>();
    /** Every batch that arrived, answered or not. */
    readonly batches: RosterChangesRequest[] = [];
    /** Answers instead of the rules, one per request, while there are any. */
    readonly refuse: (PmdApiAnswer | 'offline')[] = [];
    /** Holds each answer back until it resolves. */
    gate: Promise<unknown> | null = null;
    /** How many of the next batches are taken with their answer lost on the way. */
    loseAnswers = 0;
    /** What the server does to an entry it takes (`clampRosterEntry`); nothing, unless a spec says. */
    clamp: ((entry: Entry) => { entry: Entry; clamps: SaveClamp[] }) | null = null;
    /** The highest `seq` the slot holds. */
    seq = 0;

    /** The account the session's cookies are for. */
    account = 696;
    /** Registered Pokémon another save slot of the account holds: never stored in this one. */
    readonly otherSlot = new Set<string>();
    /** Registered to another account: never stored, whichever slot sends it. */
    readonly anotherAccount = new Set<string>();
    /** Rows to a page, whatever the request allows: a spec's roster is small. */
    pageSize: number = ROSTER_ROWS.maxPage;
    /** Tombstones below this are swept: a `since` under it is answered 410. */
    floorSeq = 0;
    /** The `since` of every page asked for, answered or not. */
    readonly pulls: number[] = [];
    /** Answers instead of the rules, one per page, while there are any. */
    readonly refusePulls: (PmdApiAnswer | 'offline' | null)[] = [];
    /** Runs once a page has been read and before it is answered. */
    pageRead: (() => unknown) | null = null;

    /** What every save answer says of the rows. */
    get said() {
        return { generation: this.generation, seq: this.seq };
    }

    respond({ method, url, body }: SaveApiRequest): Promise<PmdApiAnswer | 'offline'> {
        return method === 'GET' ? this.page(new URL(url, 'https://api.test').searchParams) : this.answer(body);
    }

    private async page(query: URLSearchParams): Promise<PmdApiAnswer | 'offline'> {
        const since = Number(query.get('since') ?? 0);
        const limit = Math.min(this.pageSize, Number(query.get('limit') ?? ROSTER_ROWS.maxPage));
        this.pulls.push(since);
        const refusal = this.refusePulls.shift();
        if (refusal) return refusal;
        if (Number(query.get('generation')) !== this.generation) {
            return { status: 409, body: { code: 'save.superseded', generation: this.generation } };
        }
        if (since > 0 && since < this.floorSeq) return { status: 410, body: { code: ROSTER_ROW_ERRORS.sinceTooOld } };
        const after = [...this.rows.values()].filter(row => row.seq > since).sort((a, b) => a.seq - b.seq);
        const read = after.slice(0, limit);
        const body = {
            slot: 1, generation: this.generation, accountId: this.account,
            rows: read.filter(row => since > 0 || row.entry),
            nextSince: read.at(-1)?.seq ?? since,
            hasMore: after.length > read.length,
            floorSeq: this.floorSeq,
        };
        await this.pageRead?.();
        return { body };
    }

    get changes(): RosterRowChange[] {
        return this.batches.flatMap(batch => batch.changes);
    }

    entry(id: string): Entry | null | undefined {
        return this.rows.get(id)?.entry;
    }

    put(entry: Entry | null, id = entry!.id, deletedReason: RosterRow['deletedReason'] = 'client'): RosterRow {
        const row: RosterRow = {
            id, slot: 1, generation: this.generation, seq: ++this.seq, entry,
            ...(entry ? {} : { deletedReason }),
        };
        this.rows.set(id, row);
        return row;
    }

    /** What an unmarked PUT does (doc 96 §5.1). */
    storeWhole(roster: readonly Entry[]): void {
        const listed = new Set(roster.map(entry => entry.id));
        for (const [id, row] of this.rows) if (row.entry && !listed.has(id)) this.put(null, id, 'put');
        for (const entry of roster) this.put(entry);
    }

    async answer(body: unknown): Promise<PmdApiAnswer | 'offline'> {
        const request = RosterChangesRequestSchema.parse(body);
        this.batches.push(request);
        const refusal = this.refuse.shift();
        await this.gate;
        if (refusal) return refusal;
        if (request.generation !== this.generation) return { status: 409, body: { code: 'save.superseded', generation: this.generation } };
        const results: RosterChangeResult[] = [];
        for (const change of request.changes) results.push(await this.apply(change));
        if (this.loseAnswers > 0) {
            this.loseAnswers--;
            return 'offline';
        }
        return { body: { slot: request.slot, generation: this.generation, seq: this.seq, results } };
    }

    private async apply(change: RosterRowChange): Promise<RosterChangeResult> {
        const { id } = change;
        const row = this.rows.get(id);
        const held = row?.entry ? await rosterEntryHash(row.entry) : null;
        if (change.op === 'delete') {
            if (!row?.entry) return { id, outcome: 'unchanged', seq: row?.seq ?? 0 };
            if (change.baseHash !== held) return { id, outcome: 'conflict', row };
            return { id, outcome: 'applied', seq: this.put(null, id, change.reason ?? 'client').seq };
        }
        if (this.otherSlot.has(id) || this.anotherAccount.has(id)) {
            const tombstone = row && !row.entry ? row : this.put(null, id, 'foreign');
            return { id, outcome: 'refused', code: ROSTER_ROW_ERRORS.foreign, row: tombstone };
        }
        if (row && held === (await rosterEntryHash(change.entry))) return { id, outcome: 'unchanged', seq: row.seq };
        if (row && !row.entry) {
            const code = row.deletedReason === 'brobot' ? ROSTER_ROW_ERRORS.away
                : row.deletedReason === 'foreign' ? ROSTER_ROW_ERRORS.foreign : ROSTER_ROW_ERRORS.deleted;
            return { id, outcome: 'refused', code, row };
        }
        if (change.baseHash !== held) {
            // No row, and a device that names one it has seen: not a game state the contract gives a row for.
            if (!row) throw new Error(`${id}: a base hash for a row the server never had`);
            return { id, outcome: 'conflict', row };
        }
        if (!row && [...this.rows.values()].filter(other => other.entry).length >= this.cap) {
            return { id, outcome: 'refused', code: ROSTER_ROW_ERRORS.cap };
        }
        if (this.clamp) {
            const { entry, clamps } = this.clamp(change.entry);
            return { id, outcome: 'adjusted', row: this.put(entry), clamps };
        }
        return { id, outcome: 'applied', seq: this.put(change.entry).seq };
    }
}

export const rosterSaveStorage = validatedSaveStorage(getRxStorageMemory());
let opened: RxDatabase[] = [];

/** A `DatabaseService` over a real RxDB save with nothing in it; the same `name` again is another page on it. */
export async function openRosterSave(name = `roster_rows_${randomToken(10)}`): Promise<{ db: DatabaseService; close(): Promise<void>; name: string }> {
    const database = await createRxDatabase({
        name,
        storage: rosterSaveStorage,
        multiInstance: false,
        allowSlowCount: true,
    });
    await database.addCollections(saveCollections({ info: () => {} }));
    opened.push(database);
    // The service's own barrier and reads, with no Dexie under them.
    const db = Object.assign(Object.create(DatabaseService.prototype), {
        database,
        ready: Promise.resolve(),
        saveEpoch: signal(0),
        saveOperations: Promise.resolve(),
        replaceListeners: new Set(),
        recreated: () => false,
        levelCapRepair: () => null,
        dexNoRepair: () => null,
        logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
    }) as DatabaseService;
    return { db, name, close: async () => { await database.close(); } };
}

export async function closeRosterSaves(): Promise<void> {
    const databases = opened;
    opened = [];
    for (const database of databases) if (!database.closed) await database.close();
}

/** The push's waits, short enough for a spec on the real clock. Returns the restore. */
export function fastRosterRows(change: Partial<Record<keyof typeof BALANCE.rosterRows, unknown>> = {}): () => void {
    const before = { ...BALANCE.rosterRows };
    Object.assign(BALANCE.rosterRows, { settleMs: 15, gapMs: 15, putWaitMs: 1_000, retryMs: [15, 15, 15, 15], ...change });
    return () => { Object.assign(BALANCE.rosterRows, before); };
}
