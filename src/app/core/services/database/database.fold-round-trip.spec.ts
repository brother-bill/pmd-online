import { afterEach, describe, expect, it } from 'vitest';
import {
    OPEN_COLLECTIONS,
    addRxPlugin,
    createRxDatabase,
    getAllCollectionDocuments,
    type RxCollectionCreator,
    type RxDatabase,
    type RxJsonSchema,
} from 'rxdb';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { RETIRED_SAVE_COLLECTIONS, type PmdLocalKind } from './database.schema';
import { saveCollections, saveFolds } from './database.service';
import { localRows, type PmdLocalCollection, type PmdLocalRowOf } from './local-rows';
import { openSaveDatabase } from './open-save-database';
import type { FoldOrphan } from './save-fold';
import { noLock, saveTestStorage, uniqueDbName } from './save-database.testing';
import { LOCAL_SAMPLES, SAVE_SAMPLES } from './save-samples.testing';
import { RETIRED_SAVE_SCHEMAS } from './save-schema.fixture';

addRxPlugin(RxDBMigrationSchemaPlugin);

/**
 * The switch's gate (doc 74 §7.1): a save the pre-merge build wrote, all
 * fifteen collections of it, opened by today's build through
 * `openSaveDatabase` with `saveCollections()` and `saveFolds()`, exactly as
 * `DatabaseService` opens it.
 *
 * The pre-merge save is built from the nine surviving collections at
 * today's schemas (none of them moved: `generate:save-schema-fixture`
 * recorded no new previous version for any) and the six retired ones at the
 * schema git last held for each (the fixture's retired section). It is
 * written in two batches of at most 13 open collections, each closed before
 * the next, so the same spec builds that save under rxdb 17's cap and must
 * pass unchanged there as the bump's gate (§8.5).
 *
 * The fold engine's crash and recovery cases are `database.fold-recovery.spec.ts`,
 * over toy collections; this is the real six, with real rows.
 */

type Doc = Record<string, unknown>;

/** rxdb 17's free tier opens no more collections than this at once (doc 74 §1). */
const COLLECTION_CAP = 13;
const logger = { info: () => undefined };

/** The nine collections that stay, at today's schemas and strategies. */
function survivingCreators(): Record<string, RxCollectionCreator> {
    const { pmdLocal: _merged, ...surviving } = saveCollections(logger) as unknown as Record<string, RxCollectionCreator>;
    return surviving;
}

function identityStrategies(version: number): Record<number, (doc: Doc) => Doc> {
    return Object.fromEntries(Array.from({ length: version }, (_, i) => [i + 1, (doc: Doc) => doc]));
}

/** A retired collection as the pre-merge build registered it, at `version` (its stored one unless given). */
function retiredCreator(name: string, version?: number): RxCollectionCreator {
    const schema = structuredClone(RETIRED_SAVE_SCHEMAS[name].schema) as unknown as RxJsonSchema<Doc>;
    const at = version ?? schema.version;
    return {
        schema: { ...schema, version: at },
        // Dev-mode refuses a collection without one strategy per version
        // (COL12), and whether dev-mode is on in this worker depends on which
        // spec ran first. Nothing migrates here.
        migrationStrategies: identityStrategies(at),
        autoMigrate: false,
    };
}

const AT = '2026-12-01T00:00:00.000Z';
const grant = (id: string, status: string, extra: Doc = {}): PmdLocalRowOf['grant'] =>
    ({ id, itemId: 'oran-berry', qty: 2, source: 'loot', status, createdAt: AT, ...extra }) as PmdLocalRowOf['grant'];

/**
 * The retired rows the pre-merge save holds, by kind: the round-trip
 * samples, plus what §7.1 asks for besides — a grant in each status, a
 * settled trade with numeric times, the unlock baseline, the install row and
 * two quiz answers.
 */
const RETIRED_ROWS: { [K in PmdLocalKind]: PmdLocalRowOf[K][] } = {
    grant: [
        LOCAL_SAMPLES.grant,
        grant('rank:silver:prize', 'delivering', { outcome: 'storage', expectQty: 7 }),
        grant('mission:m9:reward', 'settled', { outcome: 'bag', settledAt: '2026-12-01T00:01:00.000Z' }),
    ],
    unlock: [
        LOCAL_SAMPLES.unlock,
        {
            id: '00000000-0000-4000-8000-0000000000b0',
            kind: 'baseline',
            unlockId: 'baseline',
            occurredAt: AT,
            snapshot: { clearedIds: [] },
            status: 'sent',
            sentAt: '2026-12-01T00:00:05.000Z',
        },
    ],
    transfer: [
        LOCAL_SAMPLES.transfer,
        { ...LOCAL_SAMPLES.transfer, id: 'furniture:to-inventory:inst-2', direction: 'to-inventory', instanceId: 'inst-2', status: 'settled', outcome: 'completed', settledAt: AT },
    ],
    trade: [
        LOCAL_SAMPLES.trade,
        { ...LOCAL_SAMPLES.trade, id: 'CCCCCCCCCCCCCCCCCCCCCC', role: 'partner', phase: 'done', createdAt: 1_764_547_200_000, settledAt: 1_764_547_260_000 },
    ],
    install: [LOCAL_SAMPLES.install],
    quiz: [LOCAL_SAMPLES.quiz, { id: 'q2_1727000000500', questionId: 'q2', selectedOption: 0, timestamp: '2026-01-02T03:04:06.000Z' }],
};

const kindOf = (name: string): PmdLocalKind => RETIRED_SAVE_COLLECTIONS.find(retired => retired.name === name)!.kind;

/** The most collections open at once since `track` was called, over what was open then. */
function trackOpenCollections(): { peak(): number; stop(): void } {
    const before = OPEN_COLLECTIONS.size;
    let peak = before;
    const add = OPEN_COLLECTIONS.add.bind(OPEN_COLLECTIONS);
    OPEN_COLLECTIONS.add = value => {
        const result = add(value);
        peak = Math.max(peak, OPEN_COLLECTIONS.size);
        return result;
    };
    return {
        // Other spec files in this worker may hold databases open (vitest runs
        // with `isolate: false`), so the count is what THIS open added.
        peak: () => peak - before,
        stop: () => {
            OPEN_COLLECTIONS.add = add;
        },
    };
}

/** One batch of the pre-merge build: open, write, close. Returns the most collections it held open. */
async function writeBatch(name: string, creators: Record<string, RxCollectionCreator>, rows: Record<string, Doc[]>): Promise<number> {
    const open = trackOpenCollections();
    const db = await createRxDatabase({ name, storage: saveTestStorage('pre-merge'), multiInstance: false });
    try {
        await db.addCollections(creators);
        for (const [collection, docs] of Object.entries(rows)) await db.collections[collection].bulkInsert(docs);
    } finally {
        await db.close();
        open.stop();
    }
    return open.peak();
}

/** The pre-merge save, all fifteen collections, in two batches. Returns each batch's peak. */
async function preMergeSave(name: string): Promise<number[]> {
    const surviving = survivingCreators();
    const retired = Object.fromEntries(Object.keys(RETIRED_SAVE_SCHEMAS).map(collection => [collection, retiredCreator(collection)]));
    return [
        await writeBatch(name, surviving, Object.fromEntries(Object.keys(surviving).map(collection => [collection, [SAVE_SAMPLES[collection]]]))),
        await writeBatch(name, retired, Object.fromEntries(Object.keys(retired).map(collection => [collection, RETIRED_ROWS[kindOf(collection)] as unknown as Doc[]]))),
    ];
}

let opened: RxDatabase[] = [];
afterEach(async () => {
    await Promise.all(opened.map(db => db.close()));
    opened = [];
});

/** Today's open, as `DatabaseService.initDatabase` does it. */
async function openToday(name: string, orphans: FoldOrphan[] = []): Promise<RxDatabase> {
    const db = await openSaveDatabase({
        name,
        storage: saveTestStorage('today'),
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

const pmdLocalOf = (db: RxDatabase) => db.collections['pmdLocal'] as unknown as PmdLocalCollection;

/** Every row of `kind`, by id. */
async function rowsOf(db: RxDatabase, kind: PmdLocalKind): Promise<Doc[]> {
    const docs = await localRows(pmdLocalOf(db), kind).find();
    return docs.map(doc => doc.toJSON() as unknown as Doc).sort((a, b) => String(a['id']).localeCompare(String(b['id'])));
}

const byId = (rows: readonly Doc[]) => [...rows].sort((a, b) => String(a['id']).localeCompare(String(b['id'])));

async function retiredMetas(db: RxDatabase): Promise<string[]> {
    const names = new Set(RETIRED_SAVE_COLLECTIONS.map(retired => retired.name));
    return (await getAllCollectionDocuments(db.internalStore))
        .map(meta => (meta as unknown as { data: { name: string } }).data.name)
        .filter(collection => names.has(collection));
}

describe('the fold round trip (doc 74 §7.1): a pre-merge save opened by the switch', () => {
    it('builds the pre-merge save in two batches, neither past the cap', async () => {
        const peaks = await preMergeSave(uniqueDbName('fold-rt-batches'));
        expect(peaks).toEqual([9, 6]);
        for (const peak of peaks) expect(peak).toBeLessThanOrEqual(COLLECTION_CAP);
    });

    it('folds every retired row into pmdLocal under its kind, unchanged, and leaves the nine untouched', async () => {
        const name = uniqueDbName('fold-rt');
        await preMergeSave(name);
        const orphans: FoldOrphan[] = [];
        const open = trackOpenCollections();
        let db: RxDatabase;
        try {
            db = await openToday(name, orphans);
        } finally {
            open.stop();
        }

        // Ten collections open, the six retired ones never as collections.
        expect(open.peak()).toBeLessThanOrEqual(COLLECTION_CAP);
        expect(open.peak()).toBe(10);
        expect(Object.keys(db.collections).sort()).toEqual(Object.keys(saveCollections(logger)).sort());

        for (const kind of Object.keys(RETIRED_ROWS) as PmdLocalKind[]) {
            expect(await rowsOf(db, kind), kind).toEqual(byId(RETIRED_ROWS[kind] as unknown as Doc[]));
        }
        for (const [collection, sample] of Object.entries(SAVE_SAMPLES)) {
            const docs = (await db.collections[collection].find().exec()).map(doc => doc.toJSON() as Doc);
            expect(docs, collection).toEqual([sample]);
        }
        // Only kind rows: nothing failed its sub-schema.
        expect(orphans).toEqual([]);
        expect((await db.collections['pmdLocal'].find().exec()).map(doc => (doc.toJSON() as Doc)['kind'])).not.toContain('orphan');
        expect(await retiredMetas(db)).toEqual([]);
    });

    it('a second open folds nothing and writes nothing', async () => {
        const name = uniqueDbName('fold-rt-again');
        await preMergeSave(name);
        const first = await openToday(name);
        const revisions = async (db: RxDatabase) =>
            Object.fromEntries((await db.collections['pmdLocal'].find().exec()).map(doc => [doc.primary, doc.revision]));
        const before = await revisions(first);
        expect(Object.keys(before)).toHaveLength(Object.values(RETIRED_ROWS).flat().length);
        await closeToday(first);

        const second = await openToday(name);
        expect(await revisions(second)).toEqual(before);
        expect(await retiredMetas(second)).toEqual([]);
    });

    it('a quizAnswers migration left half done: v0 and v1 both stored, and the v1 row wins', async () => {
        const name = uniqueDbName('fold-rt-quiz');
        // The pre-merge build at v0 wrote two answers, then a build at v1
        // opened it, never finished migrating, and wrote the shared answer
        // again at v1. rxdb 16 allowed that write; rxdb 17 refuses any write
        // while a migration is pending (COL25), so the v1 row is written
        // FIRST, before the v0 storage exists, and the v0 rows after it. What
        // is stored is the same. The cross-version spec writes it in the real
        // order, with rxdb 16 (doc 74 §7.5).
        await writeBatch(name, { quizAnswers: retiredCreator('quizAnswers', 1) }, {
            quizAnswers: [{ id: 'q-shared', questionId: 'q1', selectedOption: 3, timestamp: '2026-12-02T00:00:00.000Z' }],
        });
        await writeBatch(name, { quizAnswers: retiredCreator('quizAnswers', 0) }, {
            quizAnswers: [
                { id: 'q-shared', questionId: 'q1', selectedOption: 1, timestamp: AT },
                { id: 'q-v0-only', questionId: 'q2', selectedOption: 2, timestamp: AT },
            ],
        });

        const db = await openToday(name);
        expect(await rowsOf(db, 'quiz')).toEqual([
            { id: 'q-shared', questionId: 'q1', selectedOption: 3, timestamp: '2026-12-02T00:00:00.000Z' },
            { id: 'q-v0-only', questionId: 'q2', selectedOption: 2, timestamp: AT },
        ]);
        expect(await retiredMetas(db)).toEqual([]);
    });
});
