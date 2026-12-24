import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import {
    OPEN_COLLECTIONS,
    RXDB_VERSION,
    addRxPlugin,
    getAllCollectionDocuments,
    type RxCollectionCreator,
    type RxDatabase,
    type RxStorage,
} from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageDexie } from 'rxdb/plugins/storage-dexie';
import {
    RXDB_VERSION as RXDB_VERSION_16,
    addRxPlugin as addRxPlugin16,
    createRxDatabase as createRxDatabase16,
    type RxCollectionCreator as RxCollectionCreator16,
} from 'rxdb16';
import { RxDBMigrationSchemaPlugin as RxDBMigrationSchemaPlugin16 } from 'rxdb16/plugins/migration-schema';
import { wrappedValidateZSchemaStorage as wrappedValidateZSchemaStorage16 } from 'rxdb16/plugins/validate-z-schema';
import { RETIRED_SAVE_COLLECTIONS, type PmdLocalKind } from './database.schema';
import { saveCollections, saveFolds } from './database.service';
import { localRows, type PmdLocalCollection, type PmdLocalRowOf } from './local-rows';
import { openSaveDatabase } from './open-save-database';
import type { FoldOrphan } from './save-fold';
import { noLock, uniqueDbName } from './save-database.testing';
import { LOCAL_SAMPLES, SAVE_SAMPLES } from './save-samples.testing';
import { RETIRED_SAVE_SCHEMAS } from './save-schema.fixture';
import { validatedSaveStorage } from './save-validation';

/**
 * The rxdb 17 bump's cross-version check (doc 74 §7.5). REMOVE this file,
 * the `rxdb16` devDependency and the `rxdb@16>*` overrides in
 * `pnpm-workspace.yaml` one release after the bump: by then every save a
 * 16 build wrote that is still in play has been opened by a 17 build once.
 *
 * `database.fold-round-trip.spec.ts` (§7.1) builds its pre-merge save with
 * whichever rxdb is installed, over the memory storage. This one is the only
 * check that crosses the two versions' storage code. RxDB 16.21.1 (the
 * test-only `rxdb16` alias, its own Dexie 4.0) writes a real pre-merge
 * save, all fifteen collections, into IndexedDB (fake-indexeddb). RxDB 17
 * (the app's, its own Dexie 4.4, with the app's Dexie patch) then opens that
 * same IndexedDB through today's `openSaveDatabase`, with `saveCollections()`
 * and `saveFolds()` over the storage the app builds (`validatedSaveStorage`
 * around `getRxStorageDexie`), and folds it. What has to hold is what a
 * returning player needs from the first 17 boot: the database token 16 wrote
 * is accepted, each of the nine surviving collections opens at its stored
 * schema with no DB6 and no migration, every row reads back unchanged, and
 * every retired row lands in `pmdLocal` under its kind.
 *
 * The other direction (a save created under 17 meeting a 16 build, DM5) is
 * not supported and not tested: there is no return to 16 (doc 74 §6.3).
 */

type Doc = Record<string, unknown>;

/**
 * rxdb16's storage on its own Dexie (4.0), beside rxdb 17's (4.4). Dexie's
 * import wrapper keeps ONE Dexie per realm under `Symbol.for('Dexie')` and
 * throws "Two different versions of Dexie loaded in the same app" when a
 * second version evaluates. Each copy keeps the class it evaluated with, so
 * the symbol is lifted for the length of this one import and 17's is put
 * back: rxdb 17's storage, already loaded by the static import above, and
 * any spec after this one in the worker see only their own.
 */
const DEXIE = Symbol.for('Dexie');
const realm = globalThis as unknown as Record<symbol, unknown>;
const dexie17 = realm[DEXIE];
delete realm[DEXIE];
const { getRxStorageDexie: getRxStorageDexie16 } = await import('rxdb16/plugins/storage-dexie').finally(() => {
    realm[DEXIE] = dexie17;
});

addRxPlugin(RxDBMigrationSchemaPlugin);
// The pre-merge build registered the migration plugin too; rxdb16's plugin
// registry is its own module's, so this touches nothing of rxdb 17's.
addRxPlugin16(RxDBMigrationSchemaPlugin16);

/** rxdb 17's free tier opens no more collections than this at once (doc 74 §1). */
const COLLECTION_CAP = 13;
const logger = { info: () => undefined };

const AT = '2026-12-01T00:00:00.000Z';

/** The retired rows the pre-merge save holds, by kind: the shared samples plus a settled one where a kind has a status. */
const RETIRED_ROWS: { [K in PmdLocalKind]: PmdLocalRowOf[K][] } = {
    grant: [
        LOCAL_SAMPLES.grant,
        { ...LOCAL_SAMPLES.grant, id: 'mission:m9:reward', status: 'settled', outcome: 'bag', settledAt: AT } as PmdLocalRowOf['grant'],
    ],
    unlock: [LOCAL_SAMPLES.unlock],
    transfer: [LOCAL_SAMPLES.transfer],
    trade: [
        LOCAL_SAMPLES.trade,
        { ...LOCAL_SAMPLES.trade, id: 'CCCCCCCCCCCCCCCCCCCCCC', role: 'partner', phase: 'done', createdAt: 1_764_547_200_000, settledAt: 1_764_547_260_000 },
    ],
    install: [LOCAL_SAMPLES.install],
    quiz: [LOCAL_SAMPLES.quiz, { id: 'q2_1727000000500', questionId: 'q2', selectedOption: 0, timestamp: '2026-01-02T03:04:06.000Z' }],
};

const kindOf = (name: string): PmdLocalKind => RETIRED_SAVE_COLLECTIONS.find(retired => retired.name === name)!.kind;

function identityStrategies(version: number): Record<number, (doc: Doc) => Doc> {
    return Object.fromEntries(Array.from({ length: version }, (_, i) => [i + 1, (doc: Doc) => doc]));
}

/**
 * The pre-merge build's fifteen collections: the nine that stay at today's
 * schemas (none moved with the switch) and the six retired ones at the
 * schema git last held for each.
 */
function preMergeCreators(): Record<string, RxCollectionCreator16> {
    const { pmdLocal: _merged, ...surviving } = saveCollections(logger) as unknown as Record<string, RxCollectionCreator16>;
    const retired = Object.fromEntries(
        Object.entries(RETIRED_SAVE_SCHEMAS).map(([name, entry]) => {
            const schema = structuredClone(entry.schema) as unknown as RxCollectionCreator16['schema'];
            return [name, { schema, migrationStrategies: identityStrategies(schema.version), autoMigrate: false }];
        }),
    );
    return { ...surviving, ...retired };
}

/** RxDB 16.21.1 writes the pre-merge save into `indexedDB`, all fifteen collections at once, then closes it. */
async function writePreMergeSave(name: string, indexedDB: IDBFactory): Promise<void> {
    const creators = preMergeCreators();
    // Fifteen at once: under 16's cap of sixteen, as the pre-merge build opened them.
    expect(Object.keys(creators)).toHaveLength(15);
    const rows = Object.fromEntries(
        Object.keys(creators).map(collection => [
            collection,
            collection in RETIRED_SAVE_SCHEMAS ? (RETIRED_ROWS[kindOf(collection)] as unknown as Doc[]) : [SAVE_SAMPLES[collection]],
        ]),
    );
    await write16(name, indexedDB, creators, rows);
}

/** RxDB 16.21.1 opens `collections` on `indexedDB`, writes `rows` and closes. */
async function write16(name: string, indexedDB: IDBFactory, collections: Record<string, RxCollectionCreator16>, rows: Record<string, Doc[]>): Promise<void> {
    const storage = wrappedValidateZSchemaStorage16({ storage: getRxStorageDexie16({ indexedDB, IDBKeyRange }) });
    const db = await createRxDatabase16({ name, storage, multiInstance: false });
    try {
        await db.addCollections(collections);
        for (const [collection, docs] of Object.entries(rows)) expect((await db.collections[collection].bulkInsert(docs)).error, collection).toEqual([]);
    } finally {
        await db.close();
    }
}

/** The retired `quizAnswers` as a build at `version` registered it. */
function quizAt(version: number): RxCollectionCreator16 {
    const schema = { ...structuredClone(RETIRED_SAVE_SCHEMAS['quizAnswers'].schema), version } as unknown as RxCollectionCreator16['schema'];
    return { schema, migrationStrategies: identityStrategies(version), autoMigrate: false };
}

/** The most collections open at once during `work`, over what was open before it. */
async function peakOpenCollections<T>(work: () => Promise<T>): Promise<{ result: T; peak: number }> {
    const before = OPEN_COLLECTIONS.size;
    let peak = before;
    const add = OPEN_COLLECTIONS.add.bind(OPEN_COLLECTIONS);
    OPEN_COLLECTIONS.add = value => {
        const result = add(value);
        peak = Math.max(peak, OPEN_COLLECTIONS.size);
        return result;
    };
    try {
        return { result: await work(), peak: peak - before };
    } finally {
        OPEN_COLLECTIONS.add = add;
    }
}

beforeEach(() => {
    // Expected noise, restored after each test by the setup file: RxDB's
    // notice about its premium storages, and Dexie 4.0 saying it closes the
    // connections rxdb16's storage keeps after its database closed, so that
    // the fold's removal can delete the retired IndexedDB databases.
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

let opened: RxDatabase[] = [];
afterEach(async () => {
    await Promise.all(opened.map(db => db.close()));
    opened = [];
});

/** Today's open, over the storage `DatabaseService` builds, on the same IndexedDB. */
async function openToday(name: string, indexedDB: IDBFactory, orphans: FoldOrphan[] = []): Promise<RxDatabase> {
    const db = await openSaveDatabase({
        name,
        storage: validatedSaveStorage(getRxStorageDexie({ indexedDB, IDBKeyRange })) as RxStorage<unknown, unknown>,
        collections: saveCollections(logger) as unknown as Record<string, RxCollectionCreator>,
        folds: saveFolds(),
        onFoldOrphan: orphan => orphans.push(orphan),
        lock: noLock,
        multiInstance: false,
    });
    opened.push(db);
    return db;
}

async function closeToday(db: RxDatabase): Promise<void> {
    opened = opened.filter(open => open !== db);
    await db.close();
}

const byId = (rows: readonly Doc[]) => [...rows].sort((a, b) => String(a['id']).localeCompare(String(b['id'])));

async function rowsOf(db: RxDatabase, kind: PmdLocalKind): Promise<Doc[]> {
    const docs = await localRows(db.collections['pmdLocal'] as unknown as PmdLocalCollection, kind).find();
    return byId(docs.map(doc => doc.toJSON() as unknown as Doc));
}

async function retiredMetas(db: RxDatabase): Promise<string[]> {
    const names = new Set(RETIRED_SAVE_COLLECTIONS.map(retired => retired.name));
    return (await getAllCollectionDocuments(db.internalStore))
        .map(meta => (meta as unknown as { data: { name: string } }).data.name)
        .filter(collection => names.has(collection));
}

/** The IndexedDB databases RxDB's Dexie storage holds for `name`'s collections, by collection. */
async function dexieCollections(indexedDB: IDBFactory, name: string): Promise<string[]> {
    const prefix = `rxdb-dexie-${name}--`;
    return (await indexedDB.databases())
        .map(database => database.name ?? '')
        .filter(database => database.startsWith(prefix))
        .map(database => database.slice(database.lastIndexOf('--') + 2))
        .sort();
}

describe('a save rxdb 16 wrote, opened and folded by rxdb 17 (doc 74 §7.5)', () => {
    it('crosses versions: the writer is 16.21.1 and the reader is the app\'s 17', () => {
        expect(RXDB_VERSION_16).toBe('16.21.1');
        expect(RXDB_VERSION).toMatch(/^17\./);
    });

    it('opens the nine at their stored schemas, folds the six into pmdLocal, every row unchanged', async () => {
        const name = uniqueDbName('cross-version');
        const indexedDB = new IDBFactory();
        await writePreMergeSave(name, indexedDB);
        expect(await dexieCollections(indexedDB, name)).toEqual(expect.arrayContaining(Object.keys(RETIRED_SAVE_SCHEMAS)));

        const orphans: FoldOrphan[] = [];
        const { result: db, peak } = await peakOpenCollections(() => openToday(name, indexedDB, orphans));

        expect(peak).toBe(10);
        expect(peak).toBeLessThanOrEqual(COLLECTION_CAP);
        expect(Object.keys(db.collections).sort()).toEqual(Object.keys(saveCollections(logger)).sort());
        for (const [collection, sample] of Object.entries(SAVE_SAMPLES)) {
            const docs = (await db.collections[collection].find().exec()).map(doc => doc.toJSON() as Doc);
            expect(docs, collection).toEqual([sample]);
        }
        for (const kind of Object.keys(RETIRED_ROWS) as PmdLocalKind[]) {
            expect(await rowsOf(db, kind), kind).toEqual(byId(RETIRED_ROWS[kind] as unknown as Doc[]));
        }
        expect(orphans).toEqual([]);
        expect(await retiredMetas(db)).toEqual([]);
        // The retired collections' own IndexedDB databases are gone with them.
        const left = await dexieCollections(indexedDB, name);
        for (const retired of Object.keys(RETIRED_SAVE_SCHEMAS)) expect(left, retired).not.toContain(retired);
        expect(left).toContain('pmdLocal');
    });

    it('a quizAnswers migration rxdb 16 left half done, written in its own order: the v1 row wins', async () => {
        // The case `database.fold-round-trip.spec.ts` can only build v1 first
        // on rxdb 17, which refuses a write while a migration is pending
        // (COL25). rxdb 16 let a build at v1 write over an unmigrated v0.
        const name = uniqueDbName('cross-version-quiz');
        const indexedDB = new IDBFactory();
        await write16(name, indexedDB, { quizAnswers: quizAt(0) }, {
            quizAnswers: [
                { id: 'q-shared', questionId: 'q1', selectedOption: 1, timestamp: AT },
                { id: 'q-v0-only', questionId: 'q2', selectedOption: 2, timestamp: AT },
            ],
        });
        await write16(name, indexedDB, { quizAnswers: quizAt(1) }, {
            quizAnswers: [{ id: 'q-shared', questionId: 'q1', selectedOption: 3, timestamp: '2026-12-02T00:00:00.000Z' }],
        });
        // One IndexedDB database per stored version, beside the internal store.
        expect(await dexieCollections(indexedDB, name)).toEqual(['_rxdb_internal', 'quizAnswers', 'quizAnswers']);

        const db = await openToday(name, indexedDB);
        expect(await rowsOf(db, 'quiz')).toEqual([
            { id: 'q-shared', questionId: 'q1', selectedOption: 3, timestamp: '2026-12-02T00:00:00.000Z' },
            { id: 'q-v0-only', questionId: 'q2', selectedOption: 2, timestamp: AT },
        ]);
        expect(await retiredMetas(db)).toEqual([]);
        expect(await dexieCollections(indexedDB, name)).not.toContain('quizAnswers');
    });

    it('a second rxdb 17 open of that save folds nothing and writes nothing', async () => {
        const name = uniqueDbName('cross-version-again');
        const indexedDB = new IDBFactory();
        await writePreMergeSave(name, indexedDB);
        const revisions = async (db: RxDatabase) =>
            Object.fromEntries(
                await Promise.all(
                    Object.keys(db.collections).map(async collection => [
                        collection,
                        Object.fromEntries((await db.collections[collection].find().exec()).map(doc => [doc.primary, doc.revision])),
                    ]),
                ),
            ) as Record<string, Record<string, string>>;

        const first = await openToday(name, indexedDB);
        const before = await revisions(first);
        expect(Object.keys(before['pmdLocal'])).toHaveLength(Object.values(RETIRED_ROWS).flat().length);
        await closeToday(first);

        const second = await openToday(name, indexedDB);
        expect(await revisions(second)).toEqual(before);
        expect(await retiredMetas(second)).toEqual([]);
    });
});
