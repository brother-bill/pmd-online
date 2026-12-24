/**
 * The save's storage (RxDB 17.7.2's Dexie storage, patched by
 * `patches/rxdb@17.7.2.patch`, a port of the 16.21.1 patch) on a page whose
 * `Promise.prototype.then` is not native code. Run with node --test scripts/rxdb-dexie-patch.test.mjs
 * (also `test:rxdb-patch`, part of `pnpm run test`).
 *
 * PMD-ONLINE-4N (2026-12-08): the save failed to open with a bare Dexie
 * `PrematureCommitError`, "Transaction committed too early". Dexie keeps a
 * transaction's zone across a native `await` only through its zone echoes,
 * and it switches those off for the life of the page when, as its module
 * loads, `Promise.prototype.then` is not `[native code]`: a script injected
 * into the page (an extension, an in-app browser) that wraps it. RxDB's
 * stock Dexie storage awaits native promises inside its transaction scopes
 * (`getDocsInDb`'s `await internals`, then `bulkGet`), so on such a page the
 * next Dexie call ran outside the transaction, the transaction committed
 * with nothing in it, and Dexie threw. Unpatched, this file's second test
 * fails at the database's first write: on 16.21.1, and again on stock
 * 17.7.2 (2026-12-20, the bump of doc 74 §8.5), which still awaits native
 * promises in the same six transaction scopes.
 *
 * Its own process (node's test runner gives each file one), because the
 * wrap has to be in place before Dexie's module is evaluated.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';

import { chainedScripts } from './run-scripts.mjs';

const nativeThen = Promise.prototype.then;
// What such a script does: the same behavior, under a function that is not native code.
Promise.prototype.then = function then(onFulfilled, onRejected) {
    return nativeThen.call(this, onFulfilled, onRejected);
};

await import('fake-indexeddb/auto');
// Dexie is rxdb's dependency, not the app's: the copy rxdb imports, by the file its `import` condition names.
const dexieDir = dirname(createRequire(createRequire(import.meta.url).resolve('rxdb')).resolve('dexie/package.json'));
const { default: Dexie } = await import(pathToFileURL(join(dexieDir, 'import-wrapper.mjs')).href);
const { addRxPlugin, createRxDatabase } = await import('rxdb');
const { getRxStorageDexie } = await import('rxdb/plugins/storage-dexie');
const { RxDBMigrationSchemaPlugin } = await import('rxdb/plugins/migration-schema');
addRxPlugin(RxDBMigrationSchemaPlugin);

// RxDB's notice about its premium storages, once per process: not this test's business.
const warn = console.warn;
console.warn = (...args) => (String(args[0]).includes('RxDB Open Core RxStorage') ? undefined : warn(...args));

let names = 0;
const uniqueName = prefix => `${prefix}${++names}x${process.pid}`;

test('the page this file builds is one where Dexie commits a transaction early', async () => {
    // The condition itself, without RxDB: an async scope that awaits a
    // native promise before its Dexie call. If this passes, the wrap above
    // no longer reaches Dexie and the next test proves nothing.
    const db = new Dexie(uniqueName('raw'));
    db.version(1).stores({ rows: 'id' });
    await assert.rejects(
        db.transaction('rw', db.table('rows'), async () => {
            await Promise.resolve();
            await db.table('rows').put({ id: 'a' });
        }),
        { name: 'PrematureCommitError' },
    );
    db.close();
});

const schema = version => ({
    version,
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: { type: 'string', maxLength: 20 },
        n: { type: 'number', minimum: 0, maximum: 100000, multipleOf: 1 },
        even: { type: 'boolean' },
    },
    required: ['id', 'n', 'even'],
    indexes: ['n'],
});

test('the patched storage opens, writes, reads, counts, cleans up and migrates on that page', async () => {
    const storage = getRxStorageDexie();
    const name = uniqueName('save');
    let db = await createRxDatabase({ name, storage, multiInstance: false, allowSlowCount: true });
    await db.addCollections({ things: { schema: schema(0) } });

    const rows = Array.from({ length: 120 }, (_, i) => ({ id: `d${String(i).padStart(4, '0')}`, n: i, even: i % 2 === 0 }));
    assert.equal((await db.things.bulkInsert(rows)).error.length, 0);
    // A conflict is RxDB's answer, not a thrown transaction.
    assert.equal((await db.things.bulkInsert([{ id: 'd0001', n: 1, even: false }])).error.length, 1);

    const page = await db.things.find({ selector: { n: { $gte: 100 } }, sort: [{ n: 'asc' }], limit: 3 }).exec();
    assert.deepEqual(page.map(doc => doc.n), [100, 101, 102]);
    assert.equal(await db.things.count({ selector: { n: { $lt: 10 } } }).exec(), 10);
    assert.equal(await db.things.count({ selector: { even: true } }).exec(), 60);

    await (await db.things.findOne('d0005').exec()).incrementalPatch({ n: 5000 });
    assert.equal((await db.things.findOne('d0005').exec()).n, 5000);
    await (await db.things.findOne('d0006').exec()).remove();
    assert.deepEqual([...(await db.things.findByIds(['d0006', 'd0007']).exec()).keys()], ['d0007']);
    assert.equal(await db.things.storageInstance.cleanup(0), true);
    await db.close();

    // The open after a schema bump: the save's own path (`openSaveDatabase`).
    db = await createRxDatabase({ name, storage, multiInstance: false, allowSlowCount: true });
    await db.addCollections({
        things: { schema: schema(1), autoMigrate: false, migrationStrategies: { 1: doc => ({ ...doc, n: doc.n + 1 }) } },
    });
    assert.equal(await db.things.migrationNeeded(), true);
    await db.things.migratePromise(10);
    assert.equal(await db.things.count().exec(), 119);
    assert.equal((await db.things.findOne('d0000').exec()).n, 1);
    await db.remove();
});

test('pnpm run test runs this file, and the install applies the patch', () => {
    const appRoot = fileURLToPath(new URL('..', import.meta.url));
    const pkg = JSON.parse(readFileSync(join(appRoot, 'package.json'), 'utf8'));
    assert.equal(pkg.scripts['test:rxdb-patch'], 'node --test scripts/rxdb-dexie-patch.test.mjs');
    assert.ok(chainedScripts(pkg.scripts.test).includes('test:rxdb-patch'));
    assert.match(readFileSync(join(appRoot, 'pnpm-workspace.yaml'), 'utf8'), /^ {2}rxdb@17\.7\.2: patches\/rxdb@17\.7\.2\.patch$/m);
});
