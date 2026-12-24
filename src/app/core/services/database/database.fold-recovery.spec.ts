import { describe, expect, it } from 'vitest';
import {
    INTERNAL_CONTEXT_MIGRATION_STATUS,
    addRxPlugin,
    createRxDatabase,
    getAllCollectionDocuments,
    getPrimaryKeyOfInternalDocument,
    getSingleDocument,
    type RxCollectionCreator,
    type RxDatabase,
    type RxJsonSchema,
    type RxStorage,
    type RxStorageInstance,
} from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { FOLD_FAILED_CODE, SaveDatabaseOpenError, openSaveDatabase, type OpenSaveDatabaseOptions } from './open-save-database';
import { FOLD_ORPHAN_KIND, type FoldOrphan, type FoldStep, type SaveFold } from './save-fold';
import { inProcessLock, noLock, saveTestStorage, uniqueDbName } from './save-database.testing';

addRxPlugin(RxDBMigrationSchemaPlugin);

/**
 * The fold's crash and recovery (doc 74 §7.2), the counterpart of
 * `database.migration-recovery.spec.ts`. Two toy retired collections,
 * `toyAlpha` and `toyBeta`, fold into a toy `toyLocal` shaped as doc 74 §4.2
 * shapes `pmdLocal`: a `kind|ref` key, each kind's row stored verbatim under
 * its kind with its own sub-schema, and a free-form `orphan` slot. Nothing
 * here is one of the six real collections: the fold is generic, and the
 * switch ticket's round-trip spec (§7.1) is where the real ones are folded.
 *
 * A crash is the `onFoldStep` seam throwing at a named step, which leaves on
 * "disk" (the shared memory storage) exactly what a tab dying there would.
 * The one row of §5.5's table no step reaches, a crash INSIDE
 * `removeCollectionStorages`, is a storage that refuses the meta documents'
 * deletion after the storages are gone.
 */

const ALPHA = 'toyAlpha';
const BETA = 'toyBeta';
const LOCAL = 'toyLocal';

type ToyStatus = 'queued' | 'delivering' | 'settled';
interface ToyRow {
    id: string;
    /** Free text in the retired schema; the target's sub-schema allows three values. */
    status: string;
    n?: number;
}

function retiredSchema(version: number): RxJsonSchema<ToyRow> {
    return {
        version,
        primaryKey: 'id',
        type: 'object',
        properties: {
            id: { type: 'string', maxLength: 64 },
            status: { type: 'string' },
            n: { type: 'number' },
        },
        required: ['id', 'status'],
    };
}

const toyRowSchema = {
    type: 'object',
    properties: {
        id: { type: 'string' },
        status: { type: 'string', enum: ['queued', 'delivering', 'settled'] },
        n: { type: 'number' },
    },
    required: ['id', 'status'],
} as const;

const localSchema = {
    version: 0,
    primaryKey: { key: 'key', fields: ['kind', 'ref'], separator: '|' },
    type: 'object',
    properties: {
        key: { type: 'string', maxLength: 150 },
        kind: { type: 'string', maxLength: 16 },
        ref: { type: 'string', maxLength: 128 },
        alpha: toyRowSchema,
        beta: toyRowSchema,
        orphan: { type: 'object' },
    },
    required: ['key', 'kind', 'ref'],
} as unknown as RxJsonSchema<Record<string, unknown>>;

/** §5.3's order for the toy rows: a fold never moves a row back down it. */
const RANK: Record<ToyStatus, number> = { queued: 0, delivering: 1, settled: 2 };
function toyFold(from: string, kind: string): SaveFold {
    return {
        from,
        into: LOCAL,
        kind,
        ref: row => row['id'] as string,
        precedence: row => RANK[row['status'] as ToyStatus] ?? -1,
    };
}
const FOLDS: SaveFold[] = [toyFold(ALPHA, 'alpha'), toyFold(BETA, 'beta')];

const ALPHA_ROWS: ToyRow[] = [
    { id: 'a1', status: 'queued', n: 1 },
    { id: 'a2', status: 'settled', n: 2 },
    { id: 'a3', status: 'delivering', n: 3 },
];
const BETA_ROWS: ToyRow[] = [
    { id: 'b1', status: 'queued', n: 10 },
    { id: 'b2', status: 'settled' },
];

/** The build after the merge: only the target is a collection. */
function creators(): Record<string, RxCollectionCreator> {
    return { [LOCAL]: { schema: structuredClone(localSchema) } };
}

/**
 * The pre-merge build, open on `name`: both retired collections, and a way to
 * write rows into them. The caller closes it.
 */
async function preMergeBuild(name: string, storage: RxStorage<unknown, unknown>) {
    const db = await createRxDatabase({ name, storage, multiInstance: false });
    await db.addCollections({
        [ALPHA]: { schema: retiredSchema(0) },
        [BETA]: { schema: retiredSchema(0) },
    });
    return {
        db,
        async write(alpha: ToyRow[], beta: ToyRow[]) {
            if (alpha.length) await db.collections[ALPHA].bulkInsert(alpha);
            if (beta.length) await db.collections[BETA].bulkInsert(beta);
        },
    };
}

/** A save as the pre-merge build left it, closed: the sample rows, plus `extraAlpha` in toyAlpha. */
async function preMergeSave(name: string, extraAlpha: ToyRow[] = []): Promise<void> {
    const old = await preMergeBuild(name, saveTestStorage('pre-merge'));
    await old.write([...ALPHA_ROWS, ...extraAlpha], BETA_ROWS);
    await old.db.close();
}

function openMerged(name: string, options: Partial<OpenSaveDatabaseOptions> = {}): Promise<RxDatabase> {
    return openSaveDatabase({
        name,
        storage: saveTestStorage('merged'),
        collections: creators(),
        lock: noLock,
        multiInstance: false,
        folds: FOLDS,
        // One row per batch, so a crash at `write` lands mid-copy.
        foldBatchSize: 1,
        ...options,
    });
}

/** Throw at the `nth` time `step` is reached for `from` (1-based). */
function crashAt(step: FoldStep, from: string, nth = 1): OpenSaveDatabaseOptions['onFoldStep'] {
    let seen = 0;
    return (at, folding) => {
        if (at !== step || folding !== from) return;
        seen += 1;
        if (seen === nth) throw new Error(`the tab died at ${step} of ${from}`);
    };
}

/** Every target row, without RxDB's own fields, in key order. */
async function localRows(db: RxDatabase): Promise<Record<string, unknown>[]> {
    const docs = await db.collections[LOCAL].find({ sort: [{ key: 'asc' }] }).exec();
    return docs.map(doc => doc.toJSON() as Record<string, unknown>);
}

/** The retired names' collection meta documents still in the internal store. */
async function retiredMetas(db: RxDatabase): Promise<string[]> {
    return (await getAllCollectionDocuments(db.internalStore))
        .map(meta => `${meta.data.name}-${meta.data.schema.version}`)
        .filter(name => name.startsWith(ALPHA) || name.startsWith(BETA));
}

async function failedOpen(open: Promise<RxDatabase>): Promise<SaveDatabaseOpenError> {
    return open.then(
        async db => {
            await db.close();
            throw new Error('the open was expected to fail');
        },
        (error: unknown) => error as SaveDatabaseOpenError,
    );
}

/** What an uninterrupted fold of `preMergeSave` leaves, for every crash case to be held to. */
async function uninterrupted(): Promise<Record<string, unknown>[]> {
    const name = uniqueDbName('fold-clean');
    await preMergeSave(name);
    const db = await openMerged(name);
    try {
        expect(await retiredMetas(db)).toEqual([]);
        return await localRows(db);
    } finally {
        await db.close();
    }
}

/** Open again: the result is the clean one, and a further open folds nothing and writes nothing. */
async function expectSettled(name: string, expected: Record<string, unknown>[]): Promise<void> {
    const db = await openMerged(name);
    let revisions: string[];
    try {
        expect(await localRows(db)).toEqual(expected);
        expect(await retiredMetas(db)).toEqual([]);
        revisions = (await db.collections[LOCAL].find().exec()).map(doc => doc.revision);
    } finally {
        await db.close();
    }
    // Nothing resurrected: no retired name is found, so no step is reached.
    const steps: string[] = [];
    const again = await openMerged(name, { onFoldStep: (step, from) => void steps.push(`${step}:${from}`) });
    try {
        expect(steps).toEqual([]);
        expect((await again.collections[LOCAL].find().exec()).map(doc => doc.revision)).toEqual(revisions);
    } finally {
        await again.close();
    }
}

/**
 * A storage whose internal store refuses the removal of collection meta
 * documents once: the tab died inside `removeCollectionStorages`, after
 * every version's storage was removed and before its meta documents were.
 */
function diesBetweenStorageAndMetaRemoval(): RxStorage<unknown, unknown> {
    const base = saveTestStorage('crash-in-removal');
    let armed = true;
    return {
        ...base,
        async createStorageInstance(params) {
            const instance = (await base.createStorageInstance(params)) as RxStorageInstance<unknown, unknown, unknown>;
            const bulkWrite = instance.bulkWrite.bind(instance);
            instance.bulkWrite = (rows, context) => {
                if (armed && context === 'rx-database-remove-collection-all') {
                    armed = false;
                    return Promise.reject(new Error('the tab died between the storage and its meta documents'));
                }
                return bulkWrite(rows, context);
            };
            return instance;
        },
    } as RxStorage<unknown, unknown>;
}

describe('save fold recovery (doc 74 §5.5, §7.2)', () => {
    it('an uninterrupted fold copies every row under its kind and removes the retired names', async () => {
        const rows = await uninterrupted();
        expect(rows).toEqual([
            ...ALPHA_ROWS.map(row => ({ key: `alpha|${row.id}`, kind: 'alpha', ref: row.id, alpha: row })),
            ...BETA_ROWS.map(row => ({ key: `beta|${row.id}`, kind: 'beta', ref: row.id, beta: row })),
        ]);
    });

    describe('every row of §5.5\'s table ends identical to an uninterrupted fold', () => {
        const cases: { when: string; crash: () => Partial<OpenSaveDatabaseOptions> }[] = [
            {
                when: 'before the first read',
                crash: () => ({ onFoldStep: crashAt('read', ALPHA) }),
            },
            {
                when: 'during the insert',
                crash: () => ({ onFoldStep: crashAt('write', ALPHA) }),
            },
            {
                when: 'after the insert, before the removal',
                crash: () => ({ onFoldStep: crashAt('remove', ALPHA) }),
            },
            {
                when: 'during the removal (storage gone, meta document left)',
                crash: () => ({ storage: diesBetweenStorageAndMetaRemoval() }),
            },
            {
                when: 'between two retired names',
                crash: () => ({ onFoldStep: crashAt('folded', ALPHA) }),
            },
        ];

        for (const { when, crash } of cases) {
            it(`the tab dies ${when}`, async () => {
                const expected = await uninterrupted();
                const name = uniqueDbName('fold-crash');
                await preMergeSave(name);

                const failure = await failedOpen(openMerged(name, crash()));
                expect(failure).toBeInstanceOf(SaveDatabaseOpenError);
                expect(failure).toMatchObject({ code: FOLD_FAILED_CODE, collection: ALPHA });

                await expectSettled(name, expected);
            });
        }
    });

    it('a failure is FOLD_FAILED naming the retired collection, closes the database, and the next open retries and succeeds', async () => {
        const expected = await uninterrupted();
        const name = uniqueDbName('fold-failed');
        await preMergeSave(name);

        const failure = await failedOpen(openMerged(name, { onFoldStep: crashAt('read', BETA) }));
        expect(failure).toBeInstanceOf(SaveDatabaseOpenError);
        expect(failure.code).toBe('FOLD_FAILED');
        expect(failure.collection).toBe(BETA);
        expect(failure.detail).toContain('the tab died at read of toyBeta');
        expect((failure.source as Error).message).toContain('the tab died');

        // Closed on the way out: the same name opens again in this "tab"
        // (RxDB refuses a second live database of one name with DB8). Alpha
        // was folded before the failure; beta is folded now.
        const reads: string[] = [];
        const retried = await openMerged(name, { onFoldStep: (step, from) => void reads.push(`${step}:${from}`) });
        try {
            expect(reads.filter(r => r.startsWith('read:'))).toEqual([`read:${BETA}`]);
            expect(await localRows(retried)).toEqual(expected);
        } finally {
            await retried.close();
        }
    });

    it('a fold slower than the timeout ends in a reported failure, not a hang, and the next open folds', async () => {
        const expected = await uninterrupted();
        const name = uniqueDbName('fold-stuck');
        await preMergeSave(name);
        const failure = await failedOpen(
            openMerged(name, {
                migrationTimeoutMs: 50,
                onFoldStep: (step, from) => (step === 'write' && from === ALPHA ? new Promise<void>(() => undefined) : undefined),
            }),
        );
        expect(failure).toMatchObject({ code: FOLD_FAILED_CODE, collection: ALPHA });
        expect(failure.detail).toContain('did not finish within 50ms');

        await expectSettled(name, expected);
    });

    it('a tab still open on the pre-merge build while this one folds: its next write rejects', async () => {
        const expected = await uninterrupted();
        const name = uniqueDbName('fold-old-tab');
        // Tab 1, the pre-merge build, stays open with the player's save in it.
        const oldTab = await preMergeBuild(name, saveTestStorage('old-build'));
        await oldTab.write(ALPHA_ROWS, BETA_ROWS);

        // Tab 2, this build, opens the same database and folds it.
        const newTab = await openMerged(name, { storage: saveTestStorage('new-build') });
        try {
            expect(await localRows(newTab)).toEqual(expected);
            // The fold removed the storage the old tab is still writing to.
            await expect(oldTab.db.collections[ALPHA].insert({ id: 'a9', status: 'queued' })).rejects.toThrow();
        } finally {
            await newTab.close();
            await oldTab.db.close().catch(() => undefined);
        }
    });

    it('a pre-merge build booted after the merge: its writes are folded back by precedence, never backwards', async () => {
        const name = uniqueDbName('fold-rollback');
        await preMergeSave(name);
        await (await openMerged(name)).close();

        // The old build recreates its collections empty and writes to them.
        const old = await preMergeBuild(name, saveTestStorage('rollback'));
        await old.write(
            [
                { id: 'a1', status: 'settled', n: 1 }, // further along: replaces queued
                { id: 'a2', status: 'queued', n: 2 }, // behind: settled stays settled
                { id: 'a3', status: 'delivering', n: 99 }, // equal rank: the existing row is kept
                { id: 'a4', status: 'queued', n: 4 }, // new: inserted
            ],
            [],
        );
        await old.db.close();

        const db = await openMerged(name);
        try {
            expect(await localRows(db)).toEqual([
                { key: 'alpha|a1', kind: 'alpha', ref: 'a1', alpha: { id: 'a1', status: 'settled', n: 1 } },
                { key: 'alpha|a2', kind: 'alpha', ref: 'a2', alpha: { id: 'a2', status: 'settled', n: 2 } },
                { key: 'alpha|a3', kind: 'alpha', ref: 'a3', alpha: { id: 'a3', status: 'delivering', n: 3 } },
                { key: 'alpha|a4', kind: 'alpha', ref: 'a4', alpha: { id: 'a4', status: 'queued', n: 4 } },
                ...BETA_ROWS.map(row => ({ key: `beta|${row.id}`, kind: 'beta', ref: row.id, beta: row })),
            ]);
            expect(await retiredMetas(db)).toEqual([]);
        } finally {
            await db.close();
        }
    });

    it('an invalid retired row becomes one orphan and one report, even across a crash, and the boot succeeds', async () => {
        const name = uniqueDbName('fold-orphan');
        const lost: ToyRow = { id: 'a-lost', status: 'lost', n: 7 };
        await preMergeSave(name, [lost]);
        const reports: FoldOrphan[] = [];

        // The orphan is written, then the tab dies before the removal.
        const failure = await failedOpen(
            openMerged(name, { onFoldOrphan: orphan => reports.push(orphan), onFoldStep: crashAt('remove', ALPHA) }),
        );
        expect(failure.code).toBe(FOLD_FAILED_CODE);

        const db = await openMerged(name, { onFoldOrphan: orphan => reports.push(orphan) });
        try {
            const orphans = (await localRows(db)).filter(row => row['kind'] === FOLD_ORPHAN_KIND);
            expect(orphans).toHaveLength(1);
            const [orphan] = orphans;
            expect(orphan['ref']).toMatch(/^toyAlpha:[0-9a-z]+$/);
            expect(orphan[FOLD_ORPHAN_KIND]).toMatchObject({ from: ALPHA, raw: lost });
            expect(reports).toEqual([
                expect.objectContaining({ from: ALPHA, into: LOCAL, kind: 'alpha', ref: orphan['ref'] }),
            ]);
            expect(reports[0].reason).toContain('refused it as alpha');
            // Every valid row was still filed under its kind.
            expect((await localRows(db)).filter(row => row['kind'] === 'alpha').map(row => row['ref'])).toEqual(['a1', 'a2', 'a3']);
            expect(await retiredMetas(db)).toEqual([]);
        } finally {
            await db.close();
        }
    });

    it('two tabs of this build: one folds while the other waits on the lock, then folds nothing', async () => {
        const expected = await uninterrupted();
        const name = uniqueDbName('fold-two-tabs');
        await preMergeSave(name);
        const reads: string[] = [];
        const lock = inProcessLock();
        const [tabA, tabB] = await Promise.all(
            ['tab-a', 'tab-b'].map(tab =>
                openMerged(name, {
                    storage: saveTestStorage(tab),
                    lock,
                    onFoldStep: (step, from) => void (step === 'read' && reads.push(`${tab}:${from}`)),
                }),
            ),
        );
        try {
            expect(lock.held).toEqual([`${name}:open`, `${name}:open`]);
            expect(reads).toEqual([`tab-a:${ALPHA}`, `tab-a:${BETA}`]);
            for (const tab of [tabA, tabB]) expect(await localRows(tab)).toEqual(expected);
        } finally {
            await Promise.all([tabA.close(), tabB.close()]);
        }
    });

    it('reads every stored version, lowest first, so the higher version wins; and the removal takes the migration-status documents', async () => {
        const name = uniqueDbName('fold-versions');
        // toyAlpha: a migration to v1 interrupted, so v0 and v1 are both stored,
        // with a1 in each. toyBeta: migrated to v1, which leaves its status document.
        // rxdb 17 refuses a write while a migration is pending (COL25), which
        // rxdb 16 allowed, so toyAlpha's v1 row is written first, before its
        // v0 storage exists: the same stored state.
        const identity = { 1: (doc: unknown) => doc };
        const alphaV1 = await createRxDatabase({ name, storage: saveTestStorage('v1-alpha'), multiInstance: false });
        await alphaV1.addCollections({ [ALPHA]: { schema: retiredSchema(1), migrationStrategies: identity, autoMigrate: false } });
        await alphaV1.collections[ALPHA].insert({ id: 'a1', status: 'queued', n: 2 });
        await alphaV1.close();
        const v0 = await createRxDatabase({ name, storage: saveTestStorage('v0'), multiInstance: false });
        await v0.addCollections({ [ALPHA]: { schema: retiredSchema(0) }, [BETA]: { schema: retiredSchema(0) } });
        await v0.collections[ALPHA].bulkInsert([{ id: 'a1', status: 'queued', n: 1 }, { id: 'a2', status: 'queued' }]);
        await v0.collections[BETA].insert({ id: 'b1', status: 'settled' });
        await v0.close();
        const v1 = await createRxDatabase({ name, storage: saveTestStorage('v1'), multiInstance: false });
        await v1.addCollections({ [BETA]: { schema: retiredSchema(1), migrationStrategies: identity, autoMigrate: false } });
        await v1.collections[BETA].migratePromise();
        await v1.close();

        const statusId = getPrimaryKeyOfInternalDocument(`${BETA}-v-1`, INTERNAL_CONTEXT_MIGRATION_STATUS);
        const db = await openMerged(name);
        try {
            expect(await localRows(db)).toEqual([
                { key: 'alpha|a1', kind: 'alpha', ref: 'a1', alpha: { id: 'a1', status: 'queued', n: 2 } },
                { key: 'alpha|a2', kind: 'alpha', ref: 'a2', alpha: { id: 'a2', status: 'queued' } },
                { key: 'beta|b1', kind: 'beta', ref: 'b1', beta: { id: 'b1', status: 'settled' } },
            ]);
            expect(await retiredMetas(db)).toEqual([]);
            // rxdb 17's `removeCollectionStorages` deletes the name's status
            // documents with its meta documents (16 left them). Harmless: a
            // status document is only written by a migration, and the fold
            // left no older meta of this name for any build to migrate from.
            const status = (await getSingleDocument(db.internalStore, statusId)) as { data: { status: string } } | undefined;
            expect(status).toBeUndefined();
        } finally {
            await db.close();
        }
    });

    it('a save with nothing to fold opens with no step reached', async () => {
        const steps: string[] = [];
        const db = await openMerged(uniqueDbName('fold-new'), { onFoldStep: step => void steps.push(step) });
        try {
            expect(steps).toEqual([]);
            expect(await localRows(db)).toEqual([]);
        } finally {
            await db.close();
        }
    });
});
