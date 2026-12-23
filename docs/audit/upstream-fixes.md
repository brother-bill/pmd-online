# Fixes to send upstream: rxdb and Trystero

pmd-online carries a pnpm patch for two public libraries
(`patchedDependencies` in `pnpm-workspace.yaml`). This document holds, for
each, what the newest version does, what has already been reported, and the
text to send.

**Nothing here has been posted.** No fork, branch, issue, comment or pull
request exists on either project. The owner reads this first and posts from
their own account, or decides not to. Checked on 2026-12-23.

| | rxdb | Trystero |
|---|---|---|
| Our patch | `patches/rxdb@16.21.1.patch` (PR #2538) | `patches/@trystero-p2p__nostr@0.26.0.patch` (PR #2247) |
| Newest version | 17.7.2 (`master` at `b7f42bb`) | 0.27.0 (`main` at `d0e72da`) |
| Problem still there? | **Yes**, reproduced in Chromium and Node.js | **Yes, past about a minute.** 0.27.0 allows 60 seconds of skew; a clock further off still fails |
| Already reported? | Twice, both closed without a fix: [#6008](https://github.com/pubkey/rxdb/issues/6008), [#5553](https://github.com/pubkey/rxdb/issues/5553). No pull request | Not as such. [#187](https://github.com/dmotz/trystero/issues/187) shows a user hitting it; that issue was about log noise. No pull request |
| What to send | A pull request: [text](#the-pull-request-text), [diff](#the-diff) | An issue: [text](#the-issue-text). The [proposed change](#the-proposed-change) is ready if they say yes |

## rxdb

### The problem

RxDB's Dexie storage runs `async` functions inside Dexie transactions and
uses `await` between Dexie calls. Dexie can follow its transaction across a
native `await` only while `Promise.prototype.then` is native code. It checks
once, when it loads. If zone.js, a tracing tool, an extension or an in-app
browser has replaced `then`, Dexie turns that support off, the next call runs
outside the transaction, and Dexie throws `PrematureCommitError`. The database
then cannot be opened at all.

### Is it still there in 17.7.2?

Yes. `bulkWrite()`, `findDocumentsById()` and `cleanup()` in
`src/plugins/storage-dexie/rx-storage-instance-dexie.ts` still await inside
the transaction. The same script (create, insert, query, count, delete,
cleanup, remove) in Chromium 148 with real IndexedDB:

| Page | 17.7.2 | 17.7.2 with the diff below |
|---|---|---|
| Nothing patched | works | works |
| `Promise.prototype.then` wrapped in a plain function | `PrematureCommitError` | works |
| zone.js 0.16.4 loaded first | `PrematureCommitError` | works |

A newer Dexie does not help: 17.7.2 pins Dexie 4.4.2, and 4.4.7, the newest,
has the same check.

There is a second, smaller fault in the same plugin, which our patch also
fixes: `query()` sets no `onerror` on its cursor request, so when IndexedDB
fails that request the query never settles.

### What has been reported

- [#6008](https://github.com/pubkey/rxdb/issues/6008) (May 2024) is this
  bug. The reporters traced it to zone.js, loaded by a tracing library. The
  stale bot closed it, asking for a pull request with a test case.
- [#5553](https://github.com/pubkey/rxdb/issues/5553) (January 2024) has the
  same error with zone.js in the stack. The maintainer asked for a
  reproduction test, then closed it.
- No pull request, open or closed, mentions the error. The cursor fault has
  no report that a search of their issues and pull requests finds.

### How this differs from our patch

Ours edits the built files of 16.21.1 and rewrites every transaction. The pull
request is written against their TypeScript and is smaller. The query, count
and attachment transactions make one Dexie call each, and putting each back
to `await` on its own did not fail, so they are left alone. Their rules ask
for a test behind every source change, and there would be none for those.

### Their rules, and how the pull request meets them

From their [contribution page](https://github.com/pubkey/rxdb/blob/master/docs-src/docs/contribution.md),
`AGENTS.md` and pull request template:

| Rule | Here |
|---|---|
| A unit test with every fix | Two, below. Both fail on 17.7.2 and pass with the change |
| Discuss non-trivial changes in an issue first | #6008 is that issue, and it asks for a pull request |
| No files from `dist` or `docs` | None |
| One JSON file per change in `orga/changelog/` | Two; their checker accepts both |
| Lint, type check, build, `test:fast:memory` | All pass. Fast suites: 2,128 tests on memory, 2,131 on Dexie |
| Say if an AI helped, with tool and model | Stated in the text |

Not run: their full `npm run test`, which adds the browser suites (Karma) and
other storages. Their CI runs those.

### The pull request text

Title:

```text
FIX Dexie.js storage: PrematureCommitError when Promise.prototype.then() is patched (zone.js)
```

Body:

````markdown
## This PR contains:
- A BUGFIX
- IMPROVED TESTS

## Describe the problem you have without this PR

Fixes the error from #6008 and #5553.

When something on the page has patched `Promise.prototype.then()` before Dexie.js is imported, the Dexie storage throws on the first write:

```
PrematureCommitError: Transaction committed too early. See http://bit.ly/2kdckMn
```

zone.js does this, and so do tracing tools that load zone.js. A browser extension or an in-app browser can do it too, so an app can hit this for a part of its users without using zone.js itself.

**Cause:** Dexie.js keeps its transaction zone over a native `await` with a workaround that it only enables when `Promise.prototype.then()` is native code. It checks this once, on import. `bulkWrite()`, `findDocumentsById()` and `cleanup()` use `await` inside of the transaction callback. Without the workaround, the Dexie.js call after the `await` runs outside of the transaction, and the transaction commits too early.

**Fix:** These three callbacks now chain the promises of Dexie.js instead of using `await`. This does not depend on the workaround. `getDocsInDb()` takes the resolved state and returns the Dexie.js promise, because awaiting `this.internals` inside of the transaction was one of the native awaits. The other transactions only make a single Dexie.js call and do not have the problem, so I did not change them.

`bulkWrite()` now always calls `bulkPut()` on the docs table, also with an empty array, like it already did for the attachments table.

**Second fix:** `query()` had no `onerror` handler on the cursor request. When IndexedDB failed the request, the query never settled. It now rejects with the error of the request.

### Tests

- `test/unit/dexie-patched-promise.node.ts` patches the Promise, imports RxDB and runs writes, reads, attachments and a cleanup. It runs in its own process via `plugin.test.ts` because Dexie.js checks the Promise only once. It first asserts that plain Dexie.js throws the error, so it cannot succeed without testing anything. Without the fix it fails with the `PrematureCommitError`.
- `rx-storage-dexie.test.ts` has a test for the failing cursor request. Without the fix it runs into the timeout.

I also ran a small script in Chromium 148 with real IndexedDB, once with a wrapped `Promise.prototype.then()` and once with zone.js 0.16.4. Both throw on 17.7.2 and work with this PR.

## Todos
- [x] Tests
- [x] Changelog

## Assisted by
YES, CLAUDE CODE WITH OPUS 5.6
````

### The diff

Against `master` at `b7f42bb35a3482d5794776b47db87680f1632d6d` (17.7.2).
Save it as `rxdb.diff` and run `git apply rxdb.diff` in a clone.

```diff
diff --git a/orga/changelog/fix-dexie-patched-promise.json b/orga/changelog/fix-dexie-patched-promise.json
new file mode 100644
index 0000000..ad5dd7e
--- /dev/null
+++ b/orga/changelog/fix-dexie-patched-promise.json
@@ -0,0 +1,11 @@
+{
+    "$schema": "./schema.json",
+    "text": "FIX Dexie.js storage: writes and reads threw a `PrematureCommitError` when `Promise.prototype.then()` was patched, for example by zone.js",
+    "links": [
+        {
+            "url": "https://github.com/pubkey/rxdb/issues/6008",
+            "linkText": "#6008"
+        }
+    ],
+    "priority": 6
+}
diff --git a/orga/changelog/fix-dexie-query-cursor-error.json b/orga/changelog/fix-dexie-query-cursor-error.json
new file mode 100644
index 0000000..564d93a
--- /dev/null
+++ b/orga/changelog/fix-dexie-query-cursor-error.json
@@ -0,0 +1,6 @@
+{
+    "$schema": "./schema.json",
+    "text": "FIX Dexie.js storage: `query()` never settled when the IndexedDB cursor request failed. It now rejects with the error of the request",
+    "links": [],
+    "priority": 5
+}
diff --git a/src/plugins/storage-dexie/dexie-helper.ts b/src/plugins/storage-dexie/dexie-helper.ts
index 3e84a35..5bc8de1 100644
--- a/src/plugins/storage-dexie/dexie-helper.ts
+++ b/src/plugins/storage-dexie/dexie-helper.ts
@@ -4,6 +4,7 @@ import type {
     RxJsonSchema
 } from '../../types/index.d.ts';
 import { Dexie } from 'dexie';
+import type { PromiseExtended } from 'dexie';
 import type { DexieSettings } from '../../types/index.d.ts';
 import { flatClone, getFromMapOrCreate, getProperty, setOwnProperty, setProperty, toArray, uniqueArray } from '../utils/index.ts';
 import {
@@ -298,14 +299,18 @@ export function getDexieStoreSchema(
 /**
  * Returns all documents in the database.
  * Non-deleted plus deleted ones.
+ *
+ * Runs inside of Dexie.js transactions, so it must return
+ * the promise of Dexie.js and must not await a native one.
+ * @link https://dexie.org/docs/DexieErrors/Dexie.PrematureCommitError
  */
-export async function getDocsInDb<RxDocType>(
-    internals: DexieStorageInternals,
+export function getDocsInDb<RxDocType>(
+    state: Awaited<DexieStorageInternals>,
     docIds: string[]
-): Promise<RxDocumentData<RxDocType>[]> {
-    const state = await internals;
-    const docsInDb = await state.dexieTable.bulkGet(docIds);
-    return docsInDb.map((d: any) => fromDexieToStorage(state.booleanIndexes, d));
+): PromiseExtended<RxDocumentData<RxDocType>[]> {
+    return state.dexieTable.bulkGet(docIds).then(
+        docsInDb => docsInDb.map((d: any) => fromDexieToStorage(state.booleanIndexes, d))
+    );
 }
 
 
diff --git a/src/plugins/storage-dexie/dexie-query.ts b/src/plugins/storage-dexie/dexie-query.ts
index 2d8eb4f..33b0f1f 100644
--- a/src/plugins/storage-dexie/dexie-query.ts
+++ b/src/plugins/storage-dexie/dexie-query.ts
@@ -173,7 +173,8 @@ export async function dexieQuery<RxDocType>(
             const store = tx.objectStore(DEXIE_DOCS_TABLE_NAME);
             const index = getIndexByQueryPlan(store, instance.primaryPath, queryPlanFields);
             const cursorReq = index.openCursor(keyRange);
-            await new Promise<void>(res => {
+            await new Promise<void>((res, rej) => {
+                cursorReq.onerror = () => rej(cursorReq.error);
                 cursorReq.onsuccess = function (e: any) {
                     const cursor = e.target.result;
                     if (cursor) {
diff --git a/src/plugins/storage-dexie/rx-storage-instance-dexie.ts b/src/plugins/storage-dexie/rx-storage-instance-dexie.ts
index 4099712..515e0a7 100644
--- a/src/plugins/storage-dexie/rx-storage-instance-dexie.ts
+++ b/src/plugins/storage-dexie/rx-storage-instance-dexie.ts
@@ -142,13 +142,22 @@ export class RxStorageInstanceDexie<RxDocType> implements RxStorageInstance<
 
         const documentKeys: string[] = documentWrites.map(writeRow => writeRow.document[this.primaryPath] as any);
         let categorized: CategorizeBulkWriteRowsOutput<RxDocType> | undefined;
+
+        /**
+         * A transaction callback that makes more than one Dexie.js call
+         * must chain the promises of Dexie.js instead of using await.
+         * Dexie.js can only keep its transaction zone over a native await
+         * when Promise.prototype.then() is native code. When zone.js or another
+         * script has patched it, the calls after the await run outside of
+         * the transaction, which then throws a PrematureCommitError.
+         * @link https://github.com/pubkey/rxdb/issues/6008
+         */
         await state.dexieDb.transaction(
             'rw',
             state.dexieTable,
             state.dexieAttachmentsTable,
-            async () => {
+            () => getDocsInDb<RxDocType>(state, documentKeys).then(docsInDbWithInternals => {
                 const docsInDbMap = new Map<string, RxDocumentData<RxDocType>>();
-                const docsInDbWithInternals = await getDocsInDb<RxDocType>(this.internals, documentKeys);
                 docsInDbWithInternals.forEach(docWithDexieInternals => {
                     const doc = docWithDexieInternals;
                     if (doc) {
@@ -179,10 +188,6 @@ export class RxStorageInstanceDexie<RxDocType> implements RxStorageInstance<
                 });
                 bulkPutDocs = bulkPutDocs.map(d => fromStorageToDexie(state.booleanIndexes, d));
 
-                if (bulkPutDocs.length > 0) {
-                    await state.dexieTable.bulkPut(bulkPutDocs);
-                }
-
                 // handle attachments
                 const putAttachments: { id: string, data: Blob }[] = [];
                 categorized.attachmentsAdd.forEach(attachment => {
@@ -197,12 +202,14 @@ export class RxStorageInstanceDexie<RxDocType> implements RxStorageInstance<
                         data: attachment.attachmentData.data
                     });
                 });
-                await state.dexieAttachmentsTable.bulkPut(putAttachments);
-                await state.dexieAttachmentsTable.bulkDelete(
-                    categorized.attachmentsRemove.map(attachment => attachmentObjectId(attachment.documentId, attachment.attachmentId))
+                const removeAttachmentIds = categorized.attachmentsRemove.map(
+                    attachment => attachmentObjectId(attachment.documentId, attachment.attachmentId)
                 );
 
-            });
+                return state.dexieTable.bulkPut(bulkPutDocs)
+                    .then(() => state.dexieAttachmentsTable.bulkPut(putAttachments))
+                    .then(() => state.dexieAttachmentsTable.bulkDelete(removeAttachmentIds));
+            }));
 
         categorized = ensureNotFalsy(categorized);
         if (categorized.eventBulk.events.length > 0) {
@@ -228,8 +235,7 @@ export class RxStorageInstanceDexie<RxDocType> implements RxStorageInstance<
         await state.dexieDb.transaction(
             'r',
             state.dexieTable,
-            async () => {
-                const docsInDb = await getDocsInDb<RxDocType>(this.internals, ids);
+            () => getDocsInDb<RxDocType>(state, ids).then(docsInDb => {
                 docsInDb.forEach(documentInDb => {
                     if (
                         documentInDb &&
@@ -238,7 +244,7 @@ export class RxStorageInstanceDexie<RxDocType> implements RxStorageInstance<
                         ret.push(documentInDb);
                     }
                 });
-            });
+            }));
         return ret;
     }
 
@@ -278,19 +284,21 @@ export class RxStorageInstanceDexie<RxDocType> implements RxStorageInstance<
         await state.dexieDb.transaction(
             'rw',
             state.dexieTable,
-            async () => {
+            () => {
                 const maxDeletionTime = now() - minimumDeletedTime;
-                const toRemove = await state.dexieTable
+                return state.dexieTable
                     .where('_meta.lwt')
                     .below(maxDeletionTime)
-                    .toArray();
-                const removeIds: string[] = [];
-                toRemove.forEach((doc: any) => {
-                    if (doc._deleted === '1') {
-                        removeIds.push(doc[this.primaryPath]);
-                    }
-                });
-                await state.dexieTable.bulkDelete(removeIds);
+                    .toArray()
+                    .then(toRemove => {
+                        const removeIds: string[] = [];
+                        toRemove.forEach((doc: any) => {
+                            if (doc._deleted === '1') {
+                                removeIds.push(doc[this.primaryPath]);
+                            }
+                        });
+                        return state.dexieTable.bulkDelete(removeIds);
+                    });
             }
         );
 
diff --git a/test/unit/dexie-patched-promise.node.ts b/test/unit/dexie-patched-promise.node.ts
new file mode 100644
index 0000000..f3fc44d
--- /dev/null
+++ b/test/unit/dexie-patched-promise.node.ts
@@ -0,0 +1,141 @@
+/**
+ * Runs the dexie storage in a JavaScript runtime where
+ * Promise.prototype.then() is not native code, like it is
+ * with zone.js, with tracing tools that use zone.js
+ * or with browser extensions that patch the Promise.
+ * This is run in a separate node-process via plugin.test.ts
+ * because Dexie.js checks the Promise only once, when it is imported.
+ */
+
+import assert from 'assert';
+
+/**
+ * exit with non-zero on unhandledRejection
+ */
+process.on('unhandledRejection', function (err) {
+    console.log('dexie-patched-promise.node.ts: unhandledRejection');
+    console.error(err);
+    process.exit(1);
+});
+
+type DocType = {
+    id: string;
+    age: number;
+};
+
+const run = async function () {
+    const nativeThen = Promise.prototype.then;
+    Promise.prototype.then = function (this: any, onFulfilled: any, onRejected: any) {
+        return nativeThen.call(this, onFulfilled, onRejected);
+    } as any;
+
+    // must be imported after the Promise was patched
+    const { Dexie } = await import('dexie');
+    const { indexedDB, IDBKeyRange } = await import('fake-indexeddb');
+    const {
+        createBlob,
+        createRxDatabase,
+        addRxPlugin,
+        randomToken
+    } = await import('../../plugins/core/index.mjs');
+    const { getRxStorageDexie } = await import('../../plugins/storage-dexie/index.mjs');
+    const { RxDBAttachmentsPlugin } = await import('../../plugins/attachments/index.mjs');
+    addRxPlugin(RxDBAttachmentsPlugin);
+
+    /**
+     * Ensure that the patch above has reached Dexie.js.
+     * Otherwise this test would succeed without testing anything.
+     */
+    const plainDexie = new Dexie(randomToken(10), { indexedDB, IDBKeyRange });
+    plainDexie.version(1).stores({ docs: 'id' });
+    await assert.rejects(
+        () => plainDexie.transaction('rw', plainDexie.table('docs'), async () => {
+            await Promise.resolve();
+            await plainDexie.table('docs').put({ id: 'alice' });
+        }),
+        { name: 'PrematureCommitError' }
+    );
+    plainDexie.close();
+
+    // the hint to the premium storages would be written to stderr
+    console.warn = () => { };
+
+    const db = await createRxDatabase({
+        name: randomToken(10),
+        storage: getRxStorageDexie({ indexedDB, IDBKeyRange })
+    });
+    await db.addCollections({
+        humans: {
+            schema: {
+                version: 0,
+                primaryKey: 'id',
+                type: 'object',
+                properties: {
+                    id: {
+                        type: 'string',
+                        maxLength: 100
+                    },
+                    age: {
+                        type: 'number',
+                        minimum: 0,
+                        maximum: 150,
+                        multipleOf: 1
+                    }
+                },
+                required: ['id', 'age'],
+                indexes: ['age'],
+                attachments: {}
+            }
+        }
+    });
+    const collection = db.humans;
+
+    // bulkWrite()
+    const insertResult = await collection.bulkInsert([
+        { id: 'alice', age: 20 },
+        { id: 'bob', age: 30 },
+        { id: 'carol', age: 40 }
+    ]);
+    assert.deepStrictEqual(insertResult.error, []);
+    const conflictResult = await collection.bulkInsert([{ id: 'alice', age: 21 }]);
+    assert.strictEqual(conflictResult.error.length, 1);
+
+    // query()
+    const foundDocs = await collection.find({
+        selector: { age: { $gt: 25 } },
+        sort: [{ age: 'desc' }]
+    }).exec();
+    assert.deepStrictEqual(foundDocs.map((d: DocType) => d.id), ['carol', 'bob']);
+
+    // count()
+    assert.strictEqual(
+        await collection.count({ selector: { age: { $gt: 25 } } }).exec(),
+        2
+    );
+
+    // getAttachmentData()
+    const alice = await collection.findOne('alice').exec(true);
+    await alice.putAttachment({
+        id: 'note.txt',
+        data: createBlob('foobar', 'text/plain'),
+        type: 'text/plain'
+    });
+    const attachment = alice.getLatest().getAttachment('note.txt');
+    assert.ok(attachment);
+    assert.strictEqual(await attachment.getStringData(), 'foobar');
+    await attachment.remove();
+
+    // findDocumentsById() and cleanup()
+    const storageInstance = collection.storageInstance;
+    await collection.findOne('bob').remove();
+    assert.strictEqual((await storageInstance.findDocumentsById(['alice', 'bob'], false)).length, 1);
+    assert.strictEqual((await storageInstance.findDocumentsById(['alice', 'bob'], true)).length, 2);
+    // the cleanup only purges documents that were deleted at least one millisecond ago
+    await new Promise(res => setTimeout(res, 10));
+    await storageInstance.cleanup(0);
+    assert.strictEqual((await storageInstance.findDocumentsById(['alice', 'bob'], true)).length, 1);
+
+    await db.remove();
+};
+
+run();
diff --git a/test/unit/plugin.test.ts b/test/unit/plugin.test.ts
index e88ebbc..1293ca1 100644
--- a/test/unit/plugin.test.ts
+++ b/test/unit/plugin.test.ts
@@ -169,6 +169,16 @@ describe('plugin.test.js', () => {
             await runInOwnProcess('full.node.js');
         });
     });
+    describe('dexie storage with a patched Promise.prototype.then()', () => {
+        /**
+         * Must run in its own process because Dexie.js
+         * checks Promise.prototype.then() only once, when it is imported.
+         * @link https://github.com/pubkey/rxdb/issues/6008
+         */
+        it('should not throw a PrematureCommitError', async () => {
+            await runInOwnProcess('dexie-patched-promise.node.js');
+        }).timeout(40 * 1000);
+    });
     describe('plugins that wait for the leadership', () => {
         it('the automatic cleanup should run when only the cleanup plugin was added', async () => {
             await runInOwnProcess('cleanup-only.node.js');
diff --git a/test/unit/rx-storage-dexie.test.ts b/test/unit/rx-storage-dexie.test.ts
index 5572f80..396af5a 100644
--- a/test/unit/rx-storage-dexie.test.ts
+++ b/test/unit/rx-storage-dexie.test.ts
@@ -20,7 +20,8 @@ import {
 } from '../../plugins/test-utils/index.mjs';
 import {
     indexedDB as fakeIndexedDB,
-    IDBKeyRange as fakeIDBKeyRange
+    IDBKeyRange as fakeIDBKeyRange,
+    IDBIndex as FakeIDBIndex
 } from 'fake-indexeddb';
 import { wrappedValidateAjvStorage } from '../../plugins/validate-ajv/index.mjs';
 import type { RxJsonSchema } from '../../plugins/core/index.mjs';
@@ -108,6 +109,34 @@ describe('rx-storage-dexie.test.js', () => {
                 await db.close();
             }
         });
+        it('.query() should reject when the IndexedDB cursor request fails', async () => {
+            const db = await createRxDatabase<{ todos: RxCollection<TodoDocType>; }>({
+                name: randomToken(10),
+                storage: getDexieStorage()
+            });
+            await db.addCollections({
+                todos: {
+                    schema: getTodoSchema(['id', 'name', 'assignee'], ['name'])
+                }
+            });
+
+            const originalOpenCursor = FakeIDBIndex.prototype.openCursor;
+            FakeIDBIndex.prototype.openCursor = function () {
+                const request: any = { error: new Error('cursor failed') };
+                setTimeout(() => request.onerror && request.onerror(), 0);
+                return request;
+            };
+            try {
+                await assertThrows(
+                    () => db.todos.find().exec(),
+                    'Error',
+                    'cursor failed'
+                );
+            } finally {
+                FakeIDBIndex.prototype.openCursor = originalOpenCursor;
+            }
+            await db.remove();
+        });
     });
     if (config.storage.name !== 'dexie') {
         return;
```

## Trystero

### The problem

Trystero's Nostr strategy stamps each event with the sender's clock
(`created_at`) and asks relays only for events newer than the receiver's clock
(`since`). A device whose clock is wrong cannot connect: relays refuse its
events or other players' filters drop them. The player sits in a party alone.

### Is it still there in 0.27.0?

Partly fixed. Commit
[`9a4b17d`](https://github.com/dmotz/trystero/commit/9a4b17de41824f428fab52ba07618309fa5e8842),
released in 0.27.0, starts `since` 60 seconds in the past
(`subscribeClockSkewSeconds` in `packages/nostr/src/protocol.ts`), so a
receiver now tolerates about a minute. `created_at` is still `Date.now()`, and
so is the clock behind `since`. That leaves:

| Device clock | What happens in 0.27.0 |
|---|---|
| Within about a minute | Connects. New in 0.27.0 |
| Slow by more | Some relays refuse its events as expired. The rest pass them only to filters that reach back far enough, and 60 seconds does not |
| Fast by more | Its own `since` is in the future, so it hears nobody. Some relays refuse its events too |

This table comes from reading the 0.27.0 source, a unit test that checks the
timestamps it sends, and our relay measurements of 2026-12-04
([doc 52 §8](../design/52-p2p-connectivity.md)), which used 0.26.0. It was not
repeated with two 0.27.0 clients on live relays.

### What has been reported

- [#187](https://github.com/dmotz/trystero/issues/187) (July 2026) asked to
  silence relay warnings such as `invalid: ephemeral event expired`. The
  maintainer said that happens only if the message is late or "the client
  clock was more than a minute off"; the reporter then found their clock was
  1 minute 16 seconds slow. The fix was an option to hide the warnings.
- No issue, pull request or discussion asks for a clock option.

### How the proposal differs from our patch

Our patch adds one global function, `setSignalingClock()`. The proposal is an
option per room, `relayConfig.clock`, beside their other relay options and
with no global state. Rooms on one relay share a subscription, so its `since`
uses the earliest clock among them.

Trystero has no contribution guide. The proposed change passes their build,
type check, lint, format check and Node.js tests (375 passed, 1 skipped). Not
run: their browser tests, which need live relays.

### The issue text

Title:

```text
Nostr: devices with a clock more than a minute off can't connect (proposal: relayConfig.clock)
```

Body:

````markdown
### Problem

A device whose system clock is off by more than about a minute can't connect over the Nostr strategy. `joinRoom()` works, but no peers ever show up, on either side.

0.27.0 helps with small skew, since `subscribeSince()` now reaches back 60 seconds. Past that, both timestamps still come from the device's own `Date.now()`:

- **Slow clock:** `created_at` is in the past. Some relays refuse the event (`invalid: ephemeral event expired`), and the others don't deliver it because it's older than everyone else's `since`.
- **Fast clock:** the device's own `since` is in the future, so it doesn't receive anyone's events. Some relays also refuse its events (`created_at too late`).

We ran into this in a browser game, with a player whose clock was 47 minutes slow. We then published events with a shifted `created_at` to six public relays. From 90 seconds slow, three refused them, and the other three accepted them but delivered them only to a subscription with an older `since`. At 47 minutes fast, three refused them. That was with 0.26.0, but `created_at` works the same way in 0.27.0.

The reporter of #187 had this too: the `ephemeral event expired` warnings came from a clock that was 1m16s slow.

A wider `since` window wouldn't fix it, because relays check `created_at` before any filter applies.

### Proposal

An optional clock per room, defaulting to `Date.now`:

```js
const room = joinRoom(
  {
    appId: 'lobby.example.com',
    relayConfig: {
      // epoch milliseconds, like Date.now
      clock: () => Date.now() + serverOffsetMs
    }
  },
  'lobby-1'
)
```

Many apps can already get the correct time from their own server, so Trystero wouldn't need to work it out. Nothing changes for apps that don't set it.

- `created_at` and `since` use the room's clock. Local timers and relay backoff stay on `Date.now()`.
- Rooms on the same relay share subscriptions, so a shared `REQ` uses the earliest of their clocks for `since`.
- `since` is set when the subscription is sent, so the app should know the offset before it calls `joinRoom()`.

I kept this to Nostr signaling. Shared state and `roles()` in 0.27.0 also compare wall clocks between peers, so they could use the same clock later if you want that.

We've been running a patch with the same effect (a global setter instead of a room option) on 0.26.0. In our end-to-end test, a browser page 47 minutes slow and one 47 minutes fast both connect with it.

I have the change ready against 0.27.0, with tests for a slow and a fast device. Would you take a PR for this, and is `relayConfig.clock` the right place and name for it?

(I used Claude Code to investigate this and to write the change.)
````

### The proposed change

Against `main` at `d0e72da7954c9f920de7df194c37dce4cd92baaf` (0.27.0). The new
test fails on 0.27.0 and passes with the change. Send it only if they agree
to the option. It leaves out one line for the `relayConfig` table in their
`docs/api.md`, because their formatter then rewrites the whole table:

```markdown
| `clock` | `nostr` _(optional)_ | `() => number` | Current time in epoch milliseconds for signaling events (`Date.now` by default). Pass a server-corrected clock so devices with a wrong system time can still connect. |
```

```diff
diff --git a/packages/core/src/index.ts b/packages/core/src/index.ts
index 2c01e12..6c822c4 100644
--- a/packages/core/src/index.ts
+++ b/packages/core/src/index.ts
@@ -42,6 +42,7 @@ export type {
   SessionSignal,
   Signal,
   SignalPeer,
+  SignalingClock,
   SocketClient,
   StrategyAdapter,
   StrategyContext,
diff --git a/packages/core/src/internal-types.ts b/packages/core/src/internal-types.ts
index 8f974b9..b4e9ddc 100644
--- a/packages/core/src/internal-types.ts
+++ b/packages/core/src/internal-types.ts
@@ -32,8 +32,12 @@ export type Timeout = ReturnType<typeof setTimeout>
 
 export type MaybePromise<T> = T | Promise<T>
 
+/** Returns the current time in epoch milliseconds, like `Date.now`. */
+export type SignalingClock = () => number
+
 export type BaseRelayConfig = {
   warnOnRelayFailure?: boolean
+  clock?: SignalingClock
 }
 
 export type UserIdentityPersistence = 'none' | 'local'
@@ -376,6 +380,7 @@ export type TopicSubscriptionContext = {
   rootTopic: string
   selfTopic: string
   peerId: string
+  clock?: SignalingClock
 }
 
 export type TopicPublishContext = {
@@ -385,6 +390,7 @@ export type TopicPublishContext = {
   rootTopic: string
   selfTopic: string
   peerId: string
+  clock?: SignalingClock
 }
 
 export type OfferRecord = {
diff --git a/packages/core/src/topic-strategy.ts b/packages/core/src/topic-strategy.ts
index 3ddae25..079003f 100644
--- a/packages/core/src/topic-strategy.ts
+++ b/packages/core/src/topic-strategy.ts
@@ -1,6 +1,7 @@
 import type {
   BaseRoomConfig,
   JoinRoom,
+  SignalingClock,
   StrategyContext,
   StrategyMessage,
   TopicPublishContext,
@@ -28,13 +29,17 @@ const makeTopicContext = <
   rootTopic: string
   selfTopic: string
   peerId: string
+  clock?: SignalingClock
 } => ({
   kind,
   appId: context.appId,
   roomId: context.roomId,
   rootTopic,
   selfTopic,
-  peerId: context.peerId
+  peerId: context.peerId,
+  ...(context.config.relayConfig?.clock && {
+    clock: context.config.relayConfig.clock
+  })
 })
 
 export default <TRelay, TConfig extends BaseRoomConfig = JoinRoomConfig>({
diff --git a/packages/nostr/src/index.ts b/packages/nostr/src/index.ts
index d64fe3b..88a344b 100644
--- a/packages/nostr/src/index.ts
+++ b/packages/nostr/src/index.ts
@@ -19,6 +19,7 @@ import {
   unrefTimer,
   type JoinRoom,
   type JoinRoomConfig,
+  type SignalingClock,
   type SocketClient,
   type Timeout
 } from '@trystero-p2p/core'
@@ -50,6 +51,7 @@ type RoomSignerEntry = {
 type AnnouncementRecord = {
   readonly payload: string
   readonly getSigner: () => NostrSigner
+  readonly clock: SignalingClock | undefined
 }
 
 type TopicHandler = (topic: string, data: string) => void
@@ -65,7 +67,7 @@ type BatchSyncState =
 
 type BatchState = {
   subIds: string[]
-  topics: Map<string, Set<TopicHandler>>
+  topics: Map<string, Map<TopicHandler, SignalingClock | undefined>>
   flushTimer: Timeout | null
   flushWaiters: Set<() => void>
   sync: BatchSyncState
@@ -218,7 +220,8 @@ const cleanupClientBatcher = (client: SocketClient): void => {
 const batchAdd = (
   client: SocketClient,
   topic: string,
-  handler: TopicHandler
+  handler: TopicHandler,
+  clock?: SignalingClock
 ): void => {
   let batcher = batchers.get(client)
   if (!batcher) {
@@ -237,10 +240,10 @@ const batchAdd = (
   let handlers = batcher.topics.get(topic)
   const isNewTopic = !handlers
   if (!handlers) {
-    handlers = new Set()
+    handlers = new Map()
     batcher.topics.set(topic, handlers)
   }
-  handlers.add(handler)
+  handlers.set(handler, clock)
 
   if (isNewTopic || batcher.sync.phase === 'unsynced') {
     scheduleBatchFlush(client, batcher)
@@ -317,7 +320,11 @@ const flushBatch = (client: SocketClient): void => {
 
   const topics = [...batcher.topics.keys()]
   const chunks: string[][] = []
-  const since = subscribeSince()
+  // Rooms on the same relay share subscriptions, so the filter starts at the
+  // earliest of their clocks.
+  const since = subscribeSince(
+    [...batcher.topics.values()].flatMap(handlers => [...handlers.values()])
+  )
 
   for (let i = 0; i < topics.length; i += maxTopicsPerSubscription) {
     chunks.push(topics.slice(i, i + maxTopicsPerSubscription))
@@ -371,8 +378,8 @@ const resubscribeOnReconnect = (client: SocketClient): void => {
 
 const replayAnnouncements = (client: SocketClient): void => {
   Object.entries(announcementMessages.forRelay(client)).forEach(
-    ([topic, {payload, getSigner}]) => {
-      void publishMessage(client, topic, payload, true, getSigner)
+    ([topic, {payload, getSigner, clock}]) => {
+      void publishMessage(client, topic, payload, true, getSigner, clock)
     }
   )
 }
@@ -400,7 +407,8 @@ const publishMessage = async (
   topic: string,
   payload: string,
   isAnnouncement: boolean,
-  getSigner: () => NostrSigner
+  getSigner: () => NostrSigner,
+  clock?: SignalingClock
 ) => {
   const preBlocked = getPublishBlockedResult(client, isAnnouncement)
   if (preBlocked !== null) {
@@ -414,7 +422,8 @@ const publishMessage = async (
     isAnnouncement
       ? toJson({...fromJson<Record<string, unknown>>(payload), nonce: genId(8)})
       : payload,
-    getSigner()
+    getSigner(),
+    clock
   )
 
   // Feedback or disconnection can arrive while another event is being signed.
@@ -569,7 +578,7 @@ export const joinRoom: JoinRoom<NostrRoomConfig> =
 
                   if (topicTag?.[1]) {
                     const matchedTopic = topicTag[1]
-                    batcher.topics.get(matchedTopic)?.forEach(handler => {
+                    batcher.topics.get(matchedTopic)?.forEach((_, handler) => {
                       handler(matchedTopic, payload.content)
                     })
                   }
@@ -596,7 +605,7 @@ export const joinRoom: JoinRoom<NostrRoomConfig> =
       const handler: TopicHandler = (receivedTopic, data) =>
         void onMessage(receivedTopic, data)
 
-      batchAdd(client, topic, handler)
+      batchAdd(client, topic, handler, context.clock)
 
       const cleanup = (): void => {
         if (released) {
@@ -624,13 +633,17 @@ export const joinRoom: JoinRoom<NostrRoomConfig> =
         : cleanup
     },
 
-    publishTopic: (client, topic, msg, {kind, rootTopic, selfTopic}) => {
+    publishTopic: (client, topic, msg, {kind, rootTopic, selfTopic, clock}) => {
       const payload = typeof msg === 'string' ? msg : toJson(msg)
       const key = getRoomKey(rootTopic, selfTopic)
       const getSigner = () => getRoomSigner(key)
 
       if (kind === 'announce' && batchers.get(client)?.topics.has(topic)) {
-        announcementMessages.forRelay(client)[topic] = {payload, getSigner}
+        announcementMessages.forRelay(client)[topic] = {
+          payload,
+          getSigner,
+          clock
+        }
       }
 
       return publishMessage(
@@ -638,7 +651,8 @@ export const joinRoom: JoinRoom<NostrRoomConfig> =
         topic,
         payload,
         kind === 'announce',
-        getSigner
+        getSigner,
+        clock
       )
     }
   })
diff --git a/packages/nostr/src/protocol.ts b/packages/nostr/src/protocol.ts
index 4882f10..a7326f0 100644
--- a/packages/nostr/src/protocol.ts
+++ b/packages/nostr/src/protocol.ts
@@ -1,5 +1,5 @@
 import {schnorr} from '@noble/secp256k1'
-import {encodeBytes, toJson} from '@trystero-p2p/core'
+import {encodeBytes, toJson, type SignalingClock} from '@trystero-p2p/core'
 
 export type NostrSigner = {
   secretKey: Uint8Array
@@ -23,10 +23,17 @@ const toHex: (bytes: Uint8Array) => string =
     : bytes =>
         Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
 
-const now = (): number => Math.floor(Date.now() / 1000)
+const now = (clock: SignalingClock = Date.now): number =>
+  Math.floor(clock() / 1000)
 
-export const subscribeSince = (): number =>
-  Math.max(0, now() - subscribeClockSkewSeconds)
+export const subscribeSince = (
+  clocks: Iterable<SignalingClock | undefined> = [undefined]
+): number =>
+  Math.max(
+    0,
+    Math.min(...Array.from(clocks, clock => now(clock))) -
+      subscribeClockSkewSeconds
+  )
 
 export const createSigner = (): NostrSigner => {
   const {secretKey, publicKey} = schnorr.keygen()
@@ -44,12 +51,13 @@ export const topicToKind = (topic: string): number => {
 export const createEvent = async (
   topic: string,
   content: string,
-  signer: NostrSigner
+  signer: NostrSigner,
+  clock?: SignalingClock
 ): Promise<string> => {
   const payload = {
     kind: topicToKind(topic),
     tags: [[tag, topic]],
-    created_at: now(),
+    created_at: now(clock),
     content,
     pubkey: signer.pubkey
   }
diff --git a/test/node/nostr-clock.spec.ts b/test/node/nostr-clock.spec.ts
new file mode 100644
index 0000000..a44f7cb
--- /dev/null
+++ b/test/node/nostr-clock.spec.ts
@@ -0,0 +1,89 @@
+import assert from 'node:assert/strict'
+import test from './test.ts'
+import {joinRoom} from '../../packages/nostr/src/index.ts'
+
+type NostrFrame =
+  | ['REQ', string, {since: number}]
+  | ['EVENT', {created_at: number}]
+  | ['CLOSE', string]
+
+class MockWebSocket {
+  static sockets: MockWebSocket[] = []
+
+  readyState = 0
+  sent: NostrFrame[] = []
+  onopen: (() => void) | null = null
+  onclose: (() => void) | null = null
+  onmessage: ((event: {data: string}) => void) | null = null
+  url: string
+
+  constructor(url: string) {
+    this.url = url
+    MockWebSocket.sockets.push(this)
+    setTimeout(() => {
+      this.readyState = 1
+      this.onopen?.()
+    }, 0)
+  }
+
+  send(data: string) {
+    this.sent.push(JSON.parse(data) as NostrFrame)
+  }
+
+  close() {
+    this.readyState = 3
+    this.onclose?.()
+  }
+}
+
+const skewMs = 47 * 60_000
+const realNow = Date.now
+const nowSec = () => Math.floor(realNow() / 1000)
+
+const waitFor = async (check: () => boolean): Promise<void> => {
+  const start = realNow()
+  while (!check()) {
+    if (realNow() - start > 5_000) {
+      throw new Error('timed out waiting for condition')
+    }
+    await new Promise(res => setTimeout(res, 10))
+  }
+}
+
+for (const [name, deviceSkewMs] of [
+  ['slow', -skewMs],
+  ['fast', skewMs]
+] as const) {
+  void test(`Trystero: relayConfig.clock corrects Nostr timestamps on a ${name} device`, async t => {
+    const originalWebSocket = globalThis.WebSocket
+    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket
+    MockWebSocket.sockets.length = 0
+    t.mock.method(Date, 'now', () => realNow() + deviceSkewMs)
+
+    const room = joinRoom(
+      {
+        appId: `nostr-clock-${name}`,
+        relayConfig: {
+          urls: [`wss://nostr-clock-${name}.test`],
+          clock: () => realNow()
+        }
+      },
+      'room'
+    )
+    t.after(async () => {
+      await room.leave().catch(() => {})
+      globalThis.WebSocket = originalWebSocket
+    })
+
+    const frames = () => MockWebSocket.sockets.flatMap(({sent}) => sent)
+    await waitFor(() => frames().some(([type]) => type === 'EVENT'))
+
+    for (const frame of frames()) {
+      if (frame[0] === 'EVENT') {
+        assert.ok(Math.abs(frame[1].created_at - nowSec()) <= 5)
+      } else if (frame[0] === 'REQ') {
+        assert.ok(Math.abs(frame[2].since - (nowSec() - 60)) <= 5)
+      }
+    }
+  })
+}
```

## Dropping our patches afterward

- **rxdb.** Once a 17.x release has the fix, the move to 17 (doc 74) can leave
  the patch behind. `pnpm run test:rxdb-patch` has to pass on what ships.
- **Trystero.** A release with the option replaces `setSignalingClock()` with
  `relayConfig.clock` where the game opens a room. 0.27.0 cannot talk to 0.26
  clients, so moving to it is its own piece of work whatever happens here.

## Open items

- none (the owner decides whether to post the rxdb pull request, from their
  own account)
- none (the owner decides whether to post the Trystero issue, from their own
  account)
