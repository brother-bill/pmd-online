import { signal } from '@angular/core';
import { Subject, concat, defer, map, of } from 'rxjs';
import { DatabaseService } from './database.service';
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

interface MangoQuery {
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

export function matchesSelector(row: object, selector: Row = {}): boolean {
    const fields = row as Row;
    return Object.entries(selector).every(([field, condition]) => {
        const value = fields[field];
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
            const av = a[field];
            const bv = b[field];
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
                        Object.assign(row, patch);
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

    async upsert(row: T): Promise<void> {
        const index = this.rows.findIndex(r => r[this.primaryKey] === row[this.primaryKey]);
        if (index >= 0) this.rows[index] = { ...row };
        else this.rows.push({ ...row });
        this.written.next();
    }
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
    /** What `DatabaseService.getProgress()` answers; absent = a fresh save. */
    progress?: Row;
} = {}) {
    const collections = {
        pmdRoster: new FakeCollection('id', seed.roster ?? []),
        pmdProfile: new FakeCollection('id', seed.profile ?? []),
        pmdRunState: new FakeCollection('id', seed.runStates ?? []),
        pmdBag: new FakeCollection('itemId', seed.bag ?? []),
        pmdStorage: new FakeCollection('itemId', seed.storage ?? []),
        pmdMissions: new FakeCollection('id', seed.missions ?? []),
        pmdTownRecords: new FakeCollection('id', seed.townRecords ?? []),
        pmdPendingGrants: new FakeCollection('id', seed.pendingGrants ?? []),
        pmdHome: new FakeCollection('id', seed.home ?? []),
        pmdFurnitureTransfers: new FakeCollection('id', seed.furnitureTransfers ?? []),
        pmdTrades: new FakeCollection('id', seed.trades ?? []),
        pmdInstall: new FakeCollection('id', seed.install ?? []),
        pmdUnlockLedger: new FakeCollection('id', seed.unlockLedger ?? []),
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
            recreated: () => false,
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
