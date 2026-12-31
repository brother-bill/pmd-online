import type { DexNoRepair } from '../database/dex-no-repair';
import { signal } from '@angular/core';
import { Subject, concat, defer, map, of } from 'rxjs';
import { DatabaseService } from '../database/database.service';
import type { PmdProgress } from '../database/database.service';
import { FakeLocalCollection, matchesSelector, type MangoQuery } from '../database/database.testing';
import type { PmdLocalKind } from '../database/database.schema';

/**
 * TEST-ONLY (imported by specs, never by app code): an in-memory database
 * the REAL `SaveService` can build a save blob from and restore one into,
 * with the real save barrier (`replaceSave`, `withSaveMutation`) borrowed
 * from `DatabaseService`. The cloud-save specs that need the real import
 * and the real blob (`save-round-trip.spec.ts`, `sync.playtime.spec.ts`)
 * share it.
 *
 * The opaque extras (`pmdHome`, `pmdTownRecords`) are absent until a spec
 * registers them in `extras`, as in a build without those collections.
 */

type Row = Record<string, unknown>;

/** Enough of RxCollection for SaveService: find/findOne/insert/upsert + doc ops. */
export class FakeCollection {
    private readonly byId = new Map<string, Row>();
    /** Every write, synchronously — what RxDB's live queries (`$`) hear. */
    private readonly written = new Subject<void>();

    constructor(private readonly primaryKey: string) {}

    private wrap(row: Row) {
        return {
            ...row,
            toJSON: () => ({ ...row }),
            remove: () => {
                this.byId.delete(String(row[this.primaryKey]));
                this.written.next();
                return Promise.resolve();
            },
            incrementalPatch: (patch: Row) => {
                Object.assign(row, patch);
                this.written.next();
                return Promise.resolve();
            },
            // What the modifier returns is stored, whole, as RxDB does.
            incrementalModify: (modify: (current: Row) => Row) => {
                const next = { ...modify({ ...row }) };
                this.byId.set(String(row[this.primaryKey]), next);
                this.written.next();
                return Promise.resolve(this.wrap(next));
            },
        };
    }

    /** Every row, for `FakeLocalCollection`'s view (doc 74). */
    get rows(): Row[] {
        return [...this.byId.values()];
    }

    find(query: MangoQuery = {}) {
        const matched = [...this.byId.values()].filter(r => matchesSelector(r, query.selector));
        return { exec: () => Promise.resolve(matched.slice(0, query.limit ?? matched.length).map(r => this.wrap(r))) };
    }

    /** RxDB's `count()`: what `SaveService.canAddToRoster` reads (doc 93 §5.3). */
    count(query: MangoQuery = {}) {
        return { exec: () => Promise.resolve([...this.byId.values()].filter(r => matchesSelector(r, query.selector)).length) };
    }

    findOne(id: string) {
        const read = () => {
            const row = this.byId.get(id);
            return row ? this.wrap(row) : null;
        };
        return {
            exec: () => Promise.resolve(read()),
            $: defer(() => concat(of(read()), this.written.pipe(map(read)))),
        };
    }

    insert(doc: Row) {
        this.byId.set(String(doc[this.primaryKey]), { ...doc });
        this.written.next();
        return Promise.resolve(this.wrap(doc));
    }

    bulkInsert(docs: readonly Row[]) {
        for (const doc of docs) this.byId.set(String(doc[this.primaryKey]), { ...doc });
        this.written.next();
        return Promise.resolve({ success: docs.map(doc => this.wrap(doc)), error: [] });
    }

    bulkRemove(docs: readonly Row[]) {
        for (const doc of docs) this.byId.delete(String(doc[this.primaryKey]));
        this.written.next();
        return Promise.resolve({ success: docs, error: [] });
    }

    upsert(doc: Row) {
        this.byId.set(String(doc[this.primaryKey]), { ...doc });
        this.written.next();
        return Promise.resolve(this.wrap(doc));
    }

    get size() {
        return this.byId.size;
    }

    /** Every row gone: the database thrown away (`FakeDatabaseService.recreate`). */
    empty(): void {
        this.byId.clear();
    }
}

export class FakeDatabaseService {
    // Use the real ownership primitive, initialized exactly like the service.
    private readonly saveEpoch = signal(0);
    private saveOperations: Promise<unknown> = Promise.resolve();
    get saveGeneration(): number { return this.saveEpoch(); }
    readonly withSaveMutation = DatabaseService.prototype.withSaveMutation;
    readonly replaceSave = DatabaseService.prototype.replaceSave;
    readonly saveSettled = DatabaseService.prototype.saveSettled;
    readonly clearRunState = DatabaseService.prototype.clearRunState;
    /** The expedition board's read, and the sync prompt's (its parked runs). */
    readonly listRunStates = DatabaseService.prototype.listRunStates;
    /** A park, and what the dungeon marks on it as the floor goes on (owner 2026-12-19, 2026-12-23). */
    readonly saveRunState = DatabaseService.prototype.saveRunState;
    readonly getRunState = DatabaseService.prototype.getRunState;
    readonly noteRunCoatTaken = DatabaseService.prototype.noteRunCoatTaken;
    readonly closeRunRecruitAsk = DatabaseService.prototype.closeRunRecruitAsk;
    /** What a run holds of the wallet, as it comes out (`save/sos-wallet.ts`). */
    readonly setFrozenWallet = DatabaseService.prototype.setFrozenWallet;
    /** An SOS given up (`SaveService.settleFrozenCollapse`). */
    readonly identifyFrozenCollapse = DatabaseService.prototype.identifyFrozenCollapse;
    readonly clearFrozenCollapse = DatabaseService.prototype.clearFrozenCollapse;
    readonly noteRunBossTaken = DatabaseService.prototype.noteRunBossTaken;
    readonly noteRunLateNumber = DatabaseService.prototype.noteRunLateNumber;
    /** Private on the service, which `saveRunState` calls. */
    readonly writeRunState = (DatabaseService.prototype as unknown as { writeRunState: (state: object) => Promise<void> }).writeRunState;
    /** A finished run's row, as its bag sets out for home (`SaveService.settleRunBag`). */
    readonly writeSettlingRun = DatabaseService.prototype.writeSettlingRun;
    readonly clearTutorialSkipGrants = DatabaseService.prototype.clearTutorialSkipGrants;
    /** The sync prompt's write of the cloud copy's parked runs (`SyncService.adoptCloudRuns`). */
    readonly adoptRunStates = DatabaseService.prototype.adoptRunStates;
    /** What `adoptRunStates` notes a refused row on. */
    readonly logger = { warn: (): void => undefined };
    readonly ready = Promise.resolve();

    /** What the open mended (`dex-no-repair.ts`): nothing, unless a spec says so. */
    dexNoRepair: () => DexNoRepair | null = () => null;
    private thrownAway = false;
    /** What `SyncService` asks before deciding: has this database been thrown away (`recreate`)? */
    recreated(): boolean {
        return this.thrownAway;
    }

    /** The local save thrown away and an empty one opened (a new save for an account, a new guest game). */
    async recreate(): Promise<boolean> {
        for (const collection of Object.values(this.store)) collection.empty();
        this.thrownAway = true;
        return true;
    }

    readonly store: Record<string, FakeCollection> = {
        pmdProfile: new FakeCollection('id'),
        pmdRunState: new FakeCollection('id'),
        pmdPendingGrants: new FakeCollection('id'),
        pmdRoster: new FakeCollection('id'),
        pmdBag: new FakeCollection('itemId'),
        pmdStorage: new FakeCollection('itemId'),
        pmdMissions: new FakeCollection('id'),
        pmdProgress: new FakeCollection('id'),
        // A restore drops the in-flight transfer ledger: its rows describe
        // the save being replaced (doc 22 §5.4).
        pmdFurnitureTransfers: new FakeCollection('id'),
        // The trade ledger (doc 54 §4.1) is local-only and a restore keeps
        // it: its rows are promises to another player, not facts about the
        // save being replaced.
        pmdTrades: new FakeCollection('id'),
        pmdUnlockLedger: new FakeCollection('id'),
        pmdInstall: new FakeCollection('id'),
        quizAnswers: new FakeCollection('id'),
    };

    /**
     * The save's local-only rows (doc 74): a view over the six per-kind
     * collections above, which is where a spec seeds and reads them.
     */
    private readonly pmdLocal = new FakeLocalCollection(
        Object.fromEntries(
            ([
                ['grant', 'pmdPendingGrants'],
                ['unlock', 'pmdUnlockLedger'],
                ['transfer', 'pmdFurnitureTransfers'],
                ['trade', 'pmdTrades'],
                ['install', 'pmdInstall'],
                ['quiz', 'quizAnswers'],
            ] as const).map(([kind, name]) => [kind, this.store[name]]),
        ) as Record<PmdLocalKind, FakeCollection>,
    );

    /**
     * Read by every restore, registered or not: the home tier sets home
     * storage's limit, which `importBlob`'s closing rebalance is held to
     * (doc 57). Only `collections()` sees it, so `optionalCollection` still
     * answers null until a test registers the extra.
     */
    private readonly homeFallback = new FakeCollection('id');

    /** Collections a later ticket registers (doc 22 home, doc 19 §8 records). */
    readonly extras: Record<string, FakeCollection> = {};

    /** An extra a test registered stands in for the store's copy, as in `optionalCollection`. */
    collections() {
        return Promise.resolve({ pmdHome: this.homeFallback, ...this.store, pmdLocal: this.pmdLocal, ...this.extras });
    }

    optionalCollection(name: string) {
        return Promise.resolve(this.extras[name] ?? this.store[name] ?? null);
    }

    async getProgress(): Promise<PmdProgress> {
        const existing = await this.store['pmdProgress'].findOne('main').exec();
        if (existing) return existing.toJSON() as unknown as PmdProgress;
        const fresh: PmdProgress = {
            id: 'main',
            highestUnlockedIndex: 1,
            clearedIds: [],
            updatedAt: '2026-09-10T00:00:00.000Z',
        };
        await this.store['pmdProgress'].insert(fresh as unknown as Row);
        return fresh;
    }
}
