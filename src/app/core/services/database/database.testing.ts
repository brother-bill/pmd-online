import { signal } from '@angular/core';
import { Subject, concat, defer, map, of } from 'rxjs';
import { DatabaseService } from './database.service';
import { RETIRED_SAVE_COLLECTIONS, type PmdLocalKind } from './database.schema';
import { localKey, toLocalRow, type PmdLocalRow, type PmdLocalRowOf, type PmdLocalStoredDoc } from './local-rows';
/**
 * In-memory stand-in for the RxDB collections SaveService talks to.
 *
 * TEST-ONLY (imported by specs, never by app code). jsdom has no IndexedDB,
 * so the real Dexie storage can't run in the unit suite — but the roster
 * query is a mango query, and a query is exactly the kind of thing that has
 * to be exercised, not assumed. This double implements the operator subset
 * `buildRosterSelector` emits ($in / $ne / $gte / $lte / $lt, plus equality),
 * so a spec can run the SAME query through the database path and through the
 * pure in-memory path and hold them to the same answer.
 *
 * Deliberately small: it covers the calls SaveService actually makes. A miss
 * throws rather than silently returning nothing, so an untested code path
 * announces itself instead of passing by luck.
 */

type Row = Record<string, unknown>;

export interface MangoQuery {
    selector?: Row;
    sort?: Record<string, 'asc' | 'desc'>[];
    skip?: number;
    limit?: number;
}

function matchesOperator(value: unknown, operator: string, operand: unknown): boolean {
    switch (operator) {
        case '$in':
            return (operand as unknown[]).some(o => o === value || (o === null && value === undefined));
        case '$ne':
            return value !== operand;
        case '$gte':
            return typeof value === 'number' && value >= (operand as number);
        case '$gt':
            return typeof value === 'number' && value > (operand as number);
        case '$lte':
            return typeof value === 'number' && value <= (operand as number);
        case '$lt':
            return typeof value === 'number' && value < (operand as number);
        default:
            throw new Error(`FakeCollection: unsupported mango operator ${operator}`);
    }
}

/**
 * A field's value, `a.b` read as a path the way RxDB's queries read it (the
 * `localRows` adapter queries `grant.status`). A key that holds the dot
 * itself is read first.
 */
function readField(row: object, field: string): unknown {
    const fields = row as Row;
    if (field in fields || !field.includes('.')) return fields[field];
    return field.split('.').reduce<unknown>(
        (at, step) => (at !== null && typeof at === 'object' ? (at as Row)[step] : undefined),
        row,
    );
}

export function matchesSelector(row: object, selector: Row = {}): boolean {
    return Object.entries(selector).every(([field, condition]) => {
        const value = readField(row, field);
        if (condition !== null && typeof condition === 'object' && !Array.isArray(condition)) {
            return Object.entries(condition as Row).every(([op, operand]) =>
                matchesOperator(value, op, operand),
            );
        }
        return value === condition;
    });
}

/** Sort with absent fields lowest — the ordering RxDB's storages produce. */
function compareBy(sort: Record<string, 'asc' | 'desc'>[]): (a: Row, b: Row) => number {
    return (a, b) => {
        for (const part of sort) {
            const [field, direction] = Object.entries(part)[0];
            const av = readField(a, field);
            const bv = readField(b, field);
            if (av === bv) continue;
            const rank = (v: unknown) => (v === undefined || v === null ? 0 : v === false ? 1 : v === true ? 2 : 3);
            let cmp: number;
            if (rank(av) !== rank(bv)) cmp = rank(av) - rank(bv);
            else if (typeof av === 'number' && typeof bv === 'number') cmp = av - bv;
            else cmp = String(av).localeCompare(String(bv));
            if (cmp !== 0) return direction === 'desc' ? -cmp : cmp;
        }
        return 0;
    };
}

export interface FakeDoc<T> {
    toJSON(): T;
    remove(): Promise<void>;
    incrementalPatch(patch: Partial<T>): Promise<void>;
    incrementalModify(modify: (current: T) => T): Promise<FakeDoc<T> & T>;
}

export class FakeCollection<T extends Row> {
    constructor(
        private readonly primaryKey: string,
        rows: T[] = [],
    ) {
        this.rows = [...rows];
    }

    rows: T[];

    /** Every write through this double — what RxDB's live queries (`$`) hear. */
    private readonly written = new Subject<void>();

    /**
     * An RxDocument-ish handle. A Proxy (rather than a plain object) so field
     * reads like `doc.itemId` work alongside the document methods, which is
     * how SaveService uses these handles.
     */
    private wrap(row: T): FakeDoc<T> & T {
        const remove = async (): Promise<void> => {
            this.rows = this.rows.filter(r => r !== row);
            this.written.next();
        };
        return new Proxy({} as FakeDoc<T> & T, {
            get: (_target, prop: string) => {
                if (prop === 'toJSON') return () => ({ ...row });
                if (prop === 'remove') return remove;
                if (prop === 'incrementalModify') {
                    return async (modify: (current: T) => T) => {
                        // RxDB stores what the modifier returns, whole: a key it
                        // leaves out is gone (a cleared `arrivedAs`), not kept.
                        const next = modify({ ...row });
                        for (const key of Object.keys(row)) {
                            if (!(key in next)) delete (row as Record<string, unknown>)[key];
                        }
                        Object.assign(row, next);
                        this.written.next();
                        return this.wrap(row);
                    };
                }
                if (prop === 'incrementalPatch') {
                    return async (patch: Partial<T>) => {
                        // As rxdb 17's: an `undefined` value deletes its key.
                        for (const [key, value] of Object.entries(patch)) {
                            if (value === undefined) delete (row as Record<string, unknown>)[key];
                            else (row as Record<string, unknown>)[key] = value;
                        }
                        this.written.next();
                    };
                }
                return row[prop];
            },
        });
    }

    findOne(id: string) {
        const read = () => {
            const row = this.rows.find(r => r[this.primaryKey] === id);
            return row ? this.wrap(row) : null;
        };
        return {
            exec: async () => read(),
            // RxDB's `$`: the doc now (null when absent), then after writes.
            // Any write re-reads, not only this doc's — a live query may
            // repeat itself, and a reader of one has to cope with that anyway.
            $: defer(() => concat(of(read()), this.written.pipe(map(read)))),
        };
    }

    find(query: MangoQuery = {}) {
        return {
            exec: async () => {
                let matched = this.rows.filter(r => matchesSelector(r, query.selector));
                if (query.sort) matched = [...matched].sort(compareBy(query.sort));
                const skip = query.skip ?? 0;
                const limit = query.limit ?? matched.length;
                return matched.slice(skip, skip + limit).map(r => this.wrap(r));
            },
        };
    }

    count(query: MangoQuery = {}) {
        return {
            exec: async () => this.rows.filter(r => matchesSelector(r, query.selector)).length,
        };
    }

    async insert(row: T): Promise<void> {
        if (this.rows.some(r => r[this.primaryKey] === row[this.primaryKey])) {
            throw new Error(`FakeCollection: duplicate primary key ${String(row[this.primaryKey])}`);
        }
        this.rows.push({ ...row });
        this.written.next();
    }

    /** RxDB's: a row the collection already holds is an error in the answer, never a throw. */
    async bulkInsert(rows: readonly T[]): Promise<{ error: { documentId: string; status: number }[] }> {
        const error: { documentId: string; status: number }[] = [];
        for (const row of rows) {
            await this.insert(row).catch(() => error.push({ documentId: String(row[this.primaryKey]), status: 409 }));
        }
        return { error };
    }

    async bulkRemove(docs: readonly { remove(): Promise<unknown> }[]): Promise<{ error: never[] }> {
        for (const doc of docs) await doc.remove();
        return { error: [] };
    }

    async upsert(row: T): Promise<void> {
        const index = this.rows.findIndex(r => r[this.primaryKey] === row[this.primaryKey]);
        if (index >= 0) this.rows[index] = { ...row };
        else this.rows.push({ ...row });
        this.written.next();
    }
}

/** A document of a per-kind fake collection, as `FakeLocalCollection` uses it. */
export interface FakeKindDoc {
    toJSON(): Row;
    remove(): Promise<unknown>;
    incrementalModify(modify: (current: Row) => Row): Promise<FakeKindDoc>;
}

/**
 * What `FakeLocalCollection` needs of a per-kind fake collection: this
 * file's `FakeCollection`, or the restore double's (`restore-db.testing.ts`).
 */
export interface FakeKindCollection {
    readonly rows: readonly Row[];
    findOne(id: string): { exec(): Promise<FakeKindDoc | null> };
    find(query?: MangoQuery): { exec(): Promise<FakeKindDoc[]> };
    insert(row: Row): Promise<unknown>;
    upsert(row: Row): Promise<unknown>;
}

/**
 * The fake `pmdLocal` (doc 74 §4.2): a view over the six local-only fake
 * collections, one per kind, so `localRows(fake.collections.pmdLocal, kind)`
 * and `fake.collections.pmdPendingGrants` (and its siblings) are the same
 * rows. The six names stay on the fake although the save no longer opens
 * them: they are where the store specs seed and read each kind's rows.
 *
 * The rows live in the per-kind collections, not here, because that is what
 * the store specs hold: about 20 of them keep `fake.collections.<name>.rows`
 * (the live array, and the live row objects in it) across the writes they
 * assert on, and some spy on a collection's `insert` or `findOne`. The
 * stores read and write `localRows(pmdLocal, kind)` since the switch (doc
 * 74 §8.4), which lands in those collections, so none of those specs needed
 * an edit. The adapter is the one the game runs on (`local-rows.ts`);
 * `local-rows.spec.ts` holds it to a real RxDB over a plain `FakeCollection`.
 *
 * It answers the adapter's own calls: a key `kind|ref`, and a selector
 * carrying `kind` plus `<kind>.<field>` conditions. Anything else throws.
 * There are no orphan rows here: the fold that writes them runs on real
 * storage.
 */
export class FakeLocalCollection {
    constructor(private readonly byKind: Readonly<Record<PmdLocalKind, FakeKindCollection>>) {}

    /** Every kind's rows as `pmdLocal` documents, fresh copies. */
    get rows(): PmdLocalRow[] {
        return (Object.keys(this.byKind) as PmdLocalKind[]).flatMap(kind =>
            this.byKind[kind].rows.map(row => toLocalRow(kind, { ...row } as unknown as PmdLocalRowOf[typeof kind])));
    }

    private kindOf(row: PmdLocalRow): PmdLocalKind {
        this.collectionOf(row.kind);
        return row.kind as PmdLocalKind;
    }

    private collectionOf(kind: unknown): FakeKindCollection {
        if (typeof kind !== 'string' || !Object.hasOwn(this.byKind, kind)) {
            throw new Error(`FakeLocalCollection: no ${String(kind)} rows in the fake`);
        }
        return this.byKind[kind as PmdLocalKind];
    }

    /** A per-kind document, read as the `pmdLocal` document holding it. */
    private stored(kind: PmdLocalKind, doc: FakeKindDoc): PmdLocalStoredDoc {
        const asLocal = (row: Row): PmdLocalRow => toLocalRow(kind, row as unknown as PmdLocalRowOf[typeof kind]);
        return {
            toJSON: () => asLocal(doc.toJSON()),
            incrementalModify: async modify => this.stored(kind, await doc.incrementalModify(row => {
                const next = modify(asLocal(row));
                if (next.kind !== kind || next.ref !== row['id']) {
                    throw new Error(`FakeLocalCollection: a modify moved ${kind}|${String(row['id'])} to ${next.kind}|${next.ref}`);
                }
                return { ...(next[kind] as unknown as Row) };
            })),
            remove: () => doc.remove(),
        };
    }

    findOne(key: string): { exec(): Promise<PmdLocalStoredDoc | null> } {
        const bar = key.indexOf('|');
        const kind = key.slice(0, bar) as PmdLocalKind;
        const collection = this.collectionOf(bar < 0 ? undefined : kind);
        return {
            exec: async () => {
                const doc = await collection.findOne(key.slice(bar + 1)).exec();
                return doc ? this.stored(kind, doc) : null;
            },
        };
    }

    /**
     * The adapter's query: `kind` and that kind's fields. With no selector at
     * all, every row of every kind, as RxDB answers a bare `find()` (a spec
     * that reads every collection whole, `map-stage-save.spec.ts`).
     */
    find(query: { selector?: Row; limit?: number } = {}): { exec(): Promise<PmdLocalStoredDoc[]> } {
        if (!query.selector || Object.keys(query.selector).length === 0) {
            return {
                exec: async () => {
                    const kinds = Object.keys(this.byKind) as PmdLocalKind[];
                    const all = (await Promise.all(kinds.map(async kind =>
                        (await this.byKind[kind].find().exec()).map(doc => this.stored(kind, doc))))).flat();
                    return all.slice(0, query.limit ?? all.length);
                },
            };
        }
        const { kind, ...fields } = query.selector;
        const collection = this.collectionOf(kind);
        const selector: Row = {};
        for (const [field, condition] of Object.entries(fields)) {
            const prefix = `${String(kind)}.`;
            if (!field.startsWith(prefix)) throw new Error(`FakeLocalCollection: ${field} is not a field of a ${String(kind)} row`);
            selector[field.slice(prefix.length)] = condition;
        }
        return {
            exec: async () => {
                const docs = await collection.find({ selector, ...(query.limit === undefined ? {} : { limit: query.limit }) }).exec();
                return docs.map(doc => this.stored(kind as PmdLocalKind, doc));
            },
        };
    }

    private rowOf(row: PmdLocalRow): Row {
        const sub = row[this.kindOf(row)] as unknown as Row | undefined;
        if (!sub || sub['id'] !== row.ref || row.key !== localKey(row.kind, row.ref)) {
            throw new Error(`FakeLocalCollection: ${row.key} is not a ${row.kind} row keyed by its id`);
        }
        return sub;
    }

    async insert(row: PmdLocalRow): Promise<void> {
        await this.collectionOf(row.kind).insert(this.rowOf(row));
    }

    async upsert(row: PmdLocalRow): Promise<void> {
        await this.collectionOf(row.kind).upsert(this.rowOf(row));
    }
}

/**
 * `collections` with a fake `pmdLocal` over whichever of the six retired
 * collections it carries (doc 74), an empty one standing in for each kind it
 * does not: for a spec that hand-builds its own collection map rather than
 * using `fakeDatabaseService`. The rows stay in the per-kind collections the
 * spec seeds and reads. `pmdLocal` is not enumerable, so a spec that walks
 * every collection (a before/after snapshot) sees each row once, where it
 * put it.
 */
export function withFakeLocal<C extends Record<string, unknown>>(collections: C): C & { readonly pmdLocal: FakeLocalCollection } {
    const byKind = Object.fromEntries(RETIRED_SAVE_COLLECTIONS.map(({ name, kind }) =>
        [kind, (collections[name] as FakeKindCollection | undefined) ?? new FakeCollection<Row>('id')]));
    const pmdLocal = new FakeLocalCollection(byKind as Record<PmdLocalKind, FakeKindCollection>);
    return Object.defineProperty({ ...collections }, 'pmdLocal', { value: pmdLocal, enumerable: false }) as C & { readonly pmdLocal: FakeLocalCollection };
}

/** A DatabaseService stand-in carrying the collections SaveService uses. */
export function fakeDatabaseService(seed: {
    roster?: Row[];
    profile?: Row[];
    runStates?: Row[];
    bag?: Row[];
    storage?: Row[];
    missions?: Row[];
    townRecords?: Row[];
    pendingGrants?: Row[];
    home?: Row[];
    furnitureTransfers?: Row[];
    trades?: Row[];
    install?: Row[];
    unlockLedger?: Row[];
    quizAnswers?: Row[];
    /** What `DatabaseService.getProgress()` answers; absent = a fresh save. */
    progress?: Row;
} = {}) {
    // The six local-only collections, which the fake's pmdLocal reads as one
    // (doc 74 §4.2).
    const localOnly = {
        pmdPendingGrants: new FakeCollection('id', seed.pendingGrants ?? []),
        pmdUnlockLedger: new FakeCollection('id', seed.unlockLedger ?? []),
        pmdFurnitureTransfers: new FakeCollection('id', seed.furnitureTransfers ?? []),
        pmdTrades: new FakeCollection('id', seed.trades ?? []),
        pmdInstall: new FakeCollection('id', seed.install ?? []),
        quizAnswers: new FakeCollection('id', seed.quizAnswers ?? []),
    };
    const collections = {
        pmdRoster: new FakeCollection('id', seed.roster ?? []),
        pmdProfile: new FakeCollection('id', seed.profile ?? []),
        pmdRunState: new FakeCollection('id', seed.runStates ?? []),
        pmdBag: new FakeCollection('itemId', seed.bag ?? []),
        pmdStorage: new FakeCollection('itemId', seed.storage ?? []),
        pmdMissions: new FakeCollection('id', seed.missions ?? []),
        pmdTownRecords: new FakeCollection('id', seed.townRecords ?? []),
        pmdHome: new FakeCollection('id', seed.home ?? []),
        // Empty: `getProgress` below answers reads. Here for the wipe
        // `resetSave` makes of every collection it names, which refuses a
        // name the save does not have.
        pmdProgress: new FakeCollection('id', []),
        ...localOnly,
        pmdLocal: new FakeLocalCollection({
            grant: localOnly.pmdPendingGrants,
            unlock: localOnly.pmdUnlockLedger,
            transfer: localOnly.pmdFurnitureTransfers,
            trade: localOnly.pmdTrades,
            install: localOnly.pmdInstall,
            quiz: localOnly.quizAnswers,
        }),
    };
    return {
        collections,
        ready: Promise.resolve(),
        async collections_(): Promise<typeof collections> {
            return collections;
        },
        // The shape SaveService injects
        service: Object.assign(Object.create(DatabaseService.prototype) as DatabaseService, {
            // Object.create skips constructor field initializers: use the real
            // barrier with the same fresh queue/generation state as production.
            ...Object.fromEntries([['saveOperations', Promise.resolve()], ['saveEpoch', signal(0)]]),
            collections: async () => collections,
            listRunStates: async () => collections.pmdRunState.rows,
            // The save opened (this double always does) and was never
            // thrown away by the recovery screen.
            openFailure: () => null,
            recreated: () => false, dexNoRepair: () => null,
            // The unlock audit ledger's snapshot reads progress (owner
            // 2026-09-21). Present here so a spec that seeds a save with
            // clears gets a snapshot that names them, rather than one the
            // store quietly emptied when the read failed.
            getProgress: async () => ({
                id: 'main',
                highestUnlockedIndex: 1,
                clearedIds: [],
                unlockedIds: [],
                arrivedRegionIds: [],
                ...(seed.progress ?? {}),
            }),
        }),
    };
}
