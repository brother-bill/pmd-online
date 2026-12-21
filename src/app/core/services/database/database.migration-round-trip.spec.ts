import { describe, expect, it } from 'vitest';
import { createRxDatabase, type RxCollectionCreator, type RxJsonSchema } from 'rxdb';
import { saveCollections } from './database.service';
import { openSaveDatabase } from './open-save-database';
import { noLock, saveTestStorage, uniqueDbName } from './save-database.testing';
import { SAVE_SCHEMA_FIXTURE, type SaveSchemaFixtureEntry } from './save-schema.fixture';
import { schemaFingerprint } from './schema-fingerprint';
import type { PmdLocalCollection } from './local-rows';
import { LOCAL_KINDS, LOCAL_SAMPLES, SAVE_SAMPLES, insertLocalSample, localSampleRow } from './save-samples.testing';

/**
 * What a returning player does the day a schema version ships: a save written
 * by the PREVIOUS build, opened by this one.
 *
 * `database.schema-migrations.spec.ts` checks a strategy EXISTS for every
 * version. This checks the newest one WORKS: for each save collection, a
 * document is written with the previous version's schema (as committed — git
 * is read by `pnpm run generate:save-schema-fixture`) into a real RxDB, and
 * the database is opened exactly the way `DatabaseService` opens it, with
 * today's `saveCollections()` through `openSaveDatabase`. It must open,
 * migrate, and hand the document back intact. With pmdTownRecords' strategy 6
 * removed (#436), its case fails with DM4.
 *
 * Only the latest step is covered, on purpose (owner 2026-09-28: no real
 * users yet, so guard the latest and future migrations without a fixture of
 * every schema ever shipped). The first case is what makes it cover the
 * FUTURE ones: change a schema and it fails until the fixture is regenerated,
 * which moves "previous" to the version just shipped — so the new migration
 * is under test with no further work. The generator refuses a schema changed
 * without a version bump (RxDB DB6 for every existing save).
 *
 * Most strategies are the identity (each version only ADDED optional
 * fields), so "intact" means equal. A migration that genuinely reshapes a
 * document writes its expected value out in `MIGRATED` below — the spec
 * grows at that point, it is not loosened.
 */

const logger = { info: () => undefined };
const creators = saveCollections(logger) as unknown as Record<string, RxCollectionCreator>;

type Doc = Record<string, unknown>;
type PreviousSchema = NonNullable<SaveSchemaFixtureEntry['previous']>['schema'];

/**
 * The documents each collection's case writes, carrying every field today's
 * schema declares (`save-samples.testing.ts`): one per collection, and one
 * per kind for `pmdLocal` (doc 74 §7.4). The previous version's save gets
 * them with the fields that version did not have yet taken out — a save
 * from back then simply could not hold them. A new collection needs a row
 * there, a new `pmdLocal` kind one in `LOCAL_SAMPLES`; the spec says so.
 */
const SAMPLES: Record<string, Doc[]> = {
    ...Object.fromEntries(Object.entries(SAVE_SAMPLES).map(([collection, doc]) => [collection, [doc]])),
    pmdLocal: LOCAL_KINDS.map(kind => localSampleRow(kind) as unknown as Doc),
};

/**
 * What the newest step makes of the previous version's document, for the
 * collections whose newest strategy is not the identity.
 */
const MIGRATED: Record<string, (doc: Doc) => Doc> = {
    // v2: the claim record's `items` is `rewardItemIds`, same ids.
    pmdMissions: doc => {
        const { claim, ...rest } = doc;
        if (!('items' in (claim as Doc))) return doc;
        const { items, ...paid } = claim as Doc;
        return { ...rest, claim: { ...paid, rewardItemIds: items } };
    },
};

/**
 * A field a previous version held under another name, written the way that
 * build wrote it (keyed `collection vN`, so it lapses once the fixture's
 * previous version moves on). `MIGRATED` states what today's build makes of it.
 */
const AS_PREVIOUSLY_WRITTEN: Record<string, (doc: Doc) => Doc> = {
    // pmdMissions v1 named the claim's item ids `items`.
    'pmdMissions v1': ({ claim, ...doc }) => {
        const { rewardItemIds, ...paid } = claim as Doc;
        return { ...doc, claim: { ...paid, items: rewardItemIds } };
    },
};

/** The samples as a save written with `schema` could have held them. */
function docsFor(collection: string, schema: PreviousSchema): Doc[] {
    return SAMPLES[collection].map(sample => {
        const doc = Object.fromEntries(Object.entries(sample).filter(([key]) => key in schema.properties));
        return AS_PREVIOUSLY_WRITTEN[`${collection} v${schema.version}`]?.(doc) ?? doc;
    });
}

/** The field a schema keys its documents by: `id`, or a composite key's own field (`pmdLocal`'s `key`). */
function primaryPath(schema: { primaryKey: unknown }): string {
    const key = schema.primaryKey;
    return typeof key === 'string' ? key : (key as { key: string }).key;
}

function identityStrategies(version: number): Record<number, (doc: Doc) => Doc> {
    return Object.fromEntries(Array.from({ length: version }, (_, i) => [i + 1, (doc: Doc) => doc]));
}

/**
 * Write `docs` into `collection` exactly as the previous build did: a database
 * holding that version's schema, closed again the way a closed tab leaves it.
 */
async function writeWithPreviousBuild(name: string, collection: string, schema: PreviousSchema, docs: Doc[]) {
    const old = await createRxDatabase({ name, storage: saveTestStorage(), multiInstance: false });
    await old.addCollections({
        [collection]: {
            schema: structuredClone(schema) as RxJsonSchema<Doc>,
            // Nothing migrates: at the time, this WAS the newest version. The
            // strategies are there because RxDB's dev-mode refuses a collection
            // without exactly one per version (COL12), and whether dev-mode is
            // registered in this worker depends on which spec ran first.
            migrationStrategies: identityStrategies(schema.version),
            autoMigrate: false,
        },
    });
    await old.collections[collection].bulkInsert(docs);
    await old.close();
}

/** Every collection that has a previous version to come from. */
const CASES = Object.entries(SAVE_SCHEMA_FIXTURE)
    .filter(([, entry]) => entry.previous !== null)
    .map(([collection, entry]) => ({
        label: `${collection} v${entry.previous!.version} → v${entry.version}`,
        collection,
        previous: entry.previous!.schema,
    }));

describe("save migrations: the previous version of every save opens with today's build", () => {
    it('the fixture matches today\'s schemas (else: pnpm run generate:save-schema-fixture)', () => {
        const stale = Object.entries(creators)
            .filter(([collection, creator]) => {
                const entry = SAVE_SCHEMA_FIXTURE[collection];
                return (
                    !entry ||
                    entry.version !== creator.schema.version ||
                    entry.fingerprint !== schemaFingerprint(creator.schema)
                );
            })
            .map(([collection]) => collection);
        // A schema changed. Regenerate the fixture — which also puts the new
        // migration under test, and refuses a change that kept its version.
        expect(stale).toEqual([]);
    });

    it('every collection has a sample document, and pmdLocal one per kind', () => {
        expect(Object.keys(creators).filter(collection => !SAMPLES[collection]?.length)).toEqual([]);
        // pmdLocalSchema's sub-objects are its kinds; the orphan is the fold's, not a kind.
        const kinds = Object.keys(creators['pmdLocal'].schema.properties).filter(field => !['key', 'kind', 'ref', 'orphan'].includes(field));
        expect(Object.keys(LOCAL_SAMPLES).sort()).toEqual(kinds.sort());
    });

    it('pmdLocal v0: one row per kind is written and read back through localRows on today\'s build', async () => {
        // No previous version yet, so no case below: this is the sample
        // set the first pmdLocal bump will migrate (doc 74 §7.4).
        const name = uniqueDbName('rt-pmdLocal');
        const database = await openSaveDatabase({
            name,
            storage: saveTestStorage(),
            collections: saveCollections(logger) as unknown as Record<string, RxCollectionCreator>,
            lock: noLock,
            multiInstance: false,
        });
        try {
            const pmdLocal = database.collections['pmdLocal'] as unknown as PmdLocalCollection;
            for (const kind of LOCAL_KINDS) await insertLocalSample(pmdLocal, kind);
            const stored = (await database.collections['pmdLocal'].find().exec()).map(doc => doc.toJSON() as Doc);
            expect(stored.sort((a, b) => String(a['key']).localeCompare(String(b['key'])))).toEqual(
                [...SAMPLES['pmdLocal']].sort((a, b) => String(a['key']).localeCompare(String(b['key']))),
            );
        } finally {
            await database.close();
        }
    });

    it.each(CASES)('$label: opens, migrates and reads back intact', async ({ collection, previous }) => {
        const name = uniqueDbName(`rt-${collection}`);
        const docs = docsFor(collection, previous);
        await writeWithPreviousBuild(name, collection, previous, docs);

        const reset: unknown[] = [];
        const database = await openSaveDatabase({
            name,
            storage: saveTestStorage(),
            collections: saveCollections(logger) as unknown as Record<string, RxCollectionCreator>,
            lock: noLock,
            multiInstance: false,
            onMigrationReset: r => reset.push(r),
        });
        try {
            const current = database.collections[collection];
            expect(await current.migrationNeeded()).toBe(false);
            for (const doc of docs) {
                const found = await current.findOne(String(doc[primaryPath(previous)])).exec();
                expect(found, 'the document survived the migration').not.toBeNull();
                const expected = MIGRATED[collection]?.(doc) ?? doc;
                expect(found!.toJSON()).toEqual(expected);
                // ...and invents no field the previous build did not write: a
                // v18 run row comes back with no `storyGuest`, which is what
                // tells the scene the row was parked before v19 (bug #7010).
                expect(Object.keys(found!.toJSON()).sort()).toEqual(Object.keys(expected).sort());
            }
            expect(reset).toEqual([]);
        } finally {
            await database.close();
        }
    });
});
