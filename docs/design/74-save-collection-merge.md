# 74 — Fifteen save collections into ten, for RxDB 17's free tier

_Provenance: automated job 5243, 2026-11-06, from the operator's 2026-11-05
decision (job 5195): rxdb 17's free tier caps open collections at 13,
pmd-online opens 15 (COL23), and there will be no license-limit patch and no
premium plugin. Job 5210 closed the audit findings on 16.21.1 with the
`rxdb>firebase` and `rxdb>ajv` overrides in `pnpm-workspace.yaml`.
**Status: built** (2026-12-20, §8.4's and §8.5's as-built notes): the save
opens ten collections, a pre-merge save is folded on its first open, and the
app is on rxdb 17.7.2 with the Dexie patch ported and §7.5's cross-version
check. The bump's pull request merges only after the switch has gone out in
a production deploy on 16.21.1 (§6.1).
The owner approved §9 on #7231 on 2026-12-20: "approve doc 74 §9 as written
(one pmdLocal, keep quizAnswers rows, fix-forward rollback, no return to
RxDB 16)". §9 records the three answers, §6.3 the decision on DM5, and §8 the
six tickets filed under #7231. Line numbers were read at `8c8419dd` and will
drift._

---

## §0 The decision in five lines

1. The six **local-only** collections become **kinds of rows in one new
   collection, `pmdLocal`** (v0): `pmdPendingGrants`, `pmdUnlockLedger`,
   `pmdFurnitureTransfers`, `pmdTrades`, `pmdInstall`, `quizAnswers`. Each
   row is stored verbatim under its kind's own sub-schema, so today's
   validation is kept.
2. The nine collections the game syncs or depends on most stay exactly as
   they are, at the same versions. No schema bump, no migration strategy, and
   no change to the cloud blob, pmd-contracts or api-time.
3. **15 → 10 open collections**, which leaves 3 free under the cap. From then
   on, a new local-only record is a new `pmdLocal` kind, not a new collection.
4. Existing saves are **folded** on their first open by the new build, inside
   `openSaveDatabase` and before `ready`. The fold reads the retired
   collections' raw storage, writes into `pmdLocal` with insert-if-absent,
   and deletes each retired storage only after its copy has landed. The
   retired storage is the only progress marker, so a crash at any point just
   reruns the fold. It works the same under rxdb 16 and 17, because it never
   opens a retired collection as an `RxCollection`.
5. Rollback: an emergency redeploy of a pre-merge build is safe to open and
   destroys nothing. Its cost is that in-flight local rows are hidden until
   the merge build comes back and folds again. The rxdb 17 bump only follows
   once this has shipped, and after the bump there is no return to 16
   (§6.3).

---

## §1 What the cap actually counts

I checked this in the source of both versions, `node_modules/rxdb` 16.21.1
and the published 17.6.0 tarball, rather than taking it from the changelog:

- `NON_PREMIUM_COLLECTION_LIMIT` is `16` in 16.21.1 and `13` in 17.6.0
  (`plugins/utils/utils-premium.js`).
- It is checked in `RxCollectionBase.prepare()` (`rx-collection.js`)
  against `OPEN_COLLECTIONS`, a **module-level `Set`**. That makes it one
  count per JavaScript realm, across every `RxDatabase` in the page.
  **Moving rows into a second database would not help.** Neither would
  a second save slot's database, if one were ever open beside the first.
- In 17.6.0 a collection that finds the set at 13 or more waits up to
  60 × 30 ms for it to drop, then throws COL23 if it is still above 13. A
  14th collection can sometimes get in after a 1.8 s stall, and a 15th
  cannot. **13 is the only number that is safe.**
- These do **not** count: the database's internal store, the old-version
  storages that the `migration-schema` plugin opens while it migrates (it
  calls `storage.createStorageInstance`, not `createRxCollection`), and
  storages opened by `removeCollectionStorages`. The fold in §5 relies on
  this.
- RxDB local documents (`localDocuments: true`) do not count either. They
  have no schema and no queries, though, and §3 rejects them for that
  reason.
- The unit suite runs vitest with `isolate: false`, so `OPEN_COLLECTIONS` is
  shared by every spec file in a worker. The suite already works around the
  cap of 16. The second test in `database.migration-recovery.spec.ts`
  ("two tabs of this build") opens town records only, because two full
  saves would be past COL23.

Both versions export the helpers this design uses from the `rxdb` entry
point, with the same signatures: `getAllCollectionDocuments`,
`removeCollectionStorages`, `getChangedDocumentsSince` and
`OPEN_COLLECTIONS`. The Dexie table name is also unchanged:
`rxdb-dexie-<db>--<schemaVersion>--<collection>`.

---

## §2 Today's fifteen

`saveCollections()` (`core/services/database/database.service.ts:720`), typed
by `DatabaseCollections` (`:686`), schemas in `database.schema.ts`. Doc 09
§1's table lists fourteen of them; `pmdInstall` came later (#3524).

| # | Collection | Ver. | Key | Rows | In the cloud blob | `resetSave` | `importBlob` | Code that touches it (non-spec) |
|---|---|---|---|---|---|---|---|---|
| 1 | `pmdProfile` | 6 | `id` (`main`) | 1 | `profile` | wiped | replaced | SaveService, deed/thank-you readers, 9 files |
| 2 | `pmdProgress` | 2 | `id` (`main`) | 1 | `progress` | wiped | replaced | DatabaseService, ProgressService, 7 files |
| 3 | `pmdRoster` | 10 | `id` | ≤ 1,000 | `roster` | wiped | replaced | SaveService, home residents, 7 files |
| 4 | `pmdBag` | 2 | `itemId` | ~tens | `bag` | wiped | replaced | 9 files |
| 5 | `pmdStorage` | 3 | `itemId` | ~hundreds | `storage` | wiped | replaced | 7 files |
| 6 | `pmdMissions` | 0 | `id` | ≤ 8 | `missions` | wiped | replaced | 5 files |
| 7 | `pmdTownRecords` | 8 | `id` (`main`) | 1 | `townRecords` (opaque) | wiped | replaced | 22 files |
| 8 | `pmdHome` | 2 | `id` (`main`) | 1 | `home` (opaque) | wiped | replaced | 18 files |
| 9 | `pmdRunState` | 13 | `id` (activity) | ~few | — | wiped | wiped | DatabaseService only |
| 10 | `pmdPendingGrants` | 0 | `id` (≤128) | queued + 64 tombstones | — | wiped | skip grants cleared | `PendingGrantStore` |
| 11 | `pmdUnlockLedger` | 0 | `id` (≤64) | queued + 256 sent | — | wiped | kept | `UnlockLedgerStore` |
| 12 | `pmdFurnitureTransfers` | 0 | `id` (≤128) | open + 32 tombstones | — | wiped | cleared | `FurnitureTransferJournal` |
| 13 | `pmdTrades` | 0 | `id` (≤64) | open + 90 days settled | — | wiped | kept | `TradeLedgerService` |
| 14 | `pmdInstall` | 0 | `id` (`main`) | 1 | — | **kept** | kept | `InstallIdService` |
| 15 | `quizAnswers` | 1 | `id` (≤100) | ~10 per quiz taken | — | **kept** | kept | written by `PersonalityQuizScene`, **never read** |

Rows 10–15 have four things in common. None of them is in the sync blob.
All are at version 0 or 1, with identity strategies. Each is reached
through a single store or service. Each holds either an in-flight journal
(rows a reload reads to roll something forward) or a device fact. That
makes them the cheapest to move and the least harmful to get wrong: a cloud
restore never carried any of them.

---

## §3 Options

| Option | Merge | Open | Free under 13 | Verdict |
|---|---|---|---|---|
| **A** | rows 10–15 → `pmdLocal` | **10** | **3** | **Chosen** (owner, 2026-12-20, §9 Q1). It also gives a structural rule: local-only = a `pmdLocal` kind. |
| B | 10–13 → `pmdLedger`, 14–15 → `pmdDevice` | 11 | 2 | Works. It is two fold targets for one fewer free slot, and the boundary between "ledger" and "device" is a judgment the next feature has to make again. |
| C | Only enough to reach 13 (e.g. grants + transfers, install + quiz) | 13 | 0 | Rejected. The next new collection is COL23 for every player. |
| D | A, but drop `quizAnswers` instead of carrying it | 10 | 3 | Possible, since nothing reads it. Deleting player data is the owner's call, though, and the owner kept the rows (§9 Q2). Carrying it costs one kind. |

Rejected, with reasons:

- **Merging the synced singletons** (profile, progress, home, town records)
  into one collection, one document each. It is feasible, but it puts four
  schemas with their own histories (v6, v2, v2, v8) behind one version
  number. Every future profile field would then migrate the home too, and
  the fold would run over the most valuable data in the save instead of
  the least.
- **`pmdBag` + `pmdStorage` → one item collection.** It is the hottest
  write path, 39 files with their specs, and both sides are synced.
  It removes only one collection.
- **`pmdRunState` into `pmdLocal`.** It is local-only, but it has 13
  versions and is still growing. Its frequent bumps would carry every
  ledger's rows through each migration with it.
- **A second `RxDatabase` for the local rows.** The cap is per realm (§1),
  so it would change nothing.
- **RxDB local documents** for `pmdInstall`/`quizAnswers`. They would not
  count against the cap, but they have no schema validation, no queries,
  no `schemaFingerprint`/fixture coverage, and add another plugin. They
  stay in reserve if headroom is ever needed again.
- **A license, a patch to the limit, or a premium plugin.** Excluded by the
  operator (2026-11-05).

---

## §4 The new layout

### §4.1 Every current collection and where it goes

| Today | After | Version after | Change |
|---|---|---|---|
| `pmdProfile` | `pmdProfile` | 6 | none |
| `pmdProgress` | `pmdProgress` | 2 | none |
| `pmdRoster` | `pmdRoster` | 10 | none |
| `pmdBag` | `pmdBag` | 2 | none |
| `pmdStorage` | `pmdStorage` | 3 | none |
| `pmdMissions` | `pmdMissions` | 0 | none |
| `pmdTownRecords` | `pmdTownRecords` | 8 | none |
| `pmdHome` | `pmdHome` | 2 | none |
| `pmdRunState` | `pmdRunState` | 13 | none |
| `pmdPendingGrants` | `pmdLocal`, kind `grant` | `pmdLocal` v0 | folded, then retired |
| `pmdUnlockLedger` | `pmdLocal`, kind `unlock` | `pmdLocal` v0 | folded, then retired |
| `pmdFurnitureTransfers` | `pmdLocal`, kind `transfer` | `pmdLocal` v0 | folded, then retired |
| `pmdTrades` | `pmdLocal`, kind `trade` | `pmdLocal` v0 | folded, then retired |
| `pmdInstall` | `pmdLocal`, kind `install` | `pmdLocal` v0 | folded, then retired |
| `quizAnswers` | `pmdLocal`, kind `quiz` | `pmdLocal` v0 | folded, then retired |

Ten collections, nine of them untouched. Their stored schema hashes do not
move, so `generate:save-schema-fixture` records no new previous version for
any of them, and no returning save runs an RxDB migration on synced data.

### §4.2 `pmdLocal` v0

```ts
/** Local-only rows (doc 74): never in the sync blob, one kind per former collection. */
export const pmdLocalSchema = {
    version: 0,
    primaryKey: { key: 'key', fields: ['kind', 'ref'], separator: '|' },
    type: 'object',
    properties: {
        key: { type: 'string', maxLength: 150 },
        /** 'grant' | 'unlock' | 'transfer' | 'trade' | 'install' | 'quiz' | 'orphan' */
        kind: { type: 'string', maxLength: 16 },
        /** The row's own id: what its collection used to key it by. */
        ref: { type: 'string', maxLength: 128 },
        grant:    { type: 'object', properties: { /* pmdPendingGrantSchema.properties */ },       required: [/* its required */] },
        unlock:   { type: 'object', properties: { /* pmdUnlockLedgerSchema.properties */ },      required: [/* … */] },
        transfer: { type: 'object', properties: { /* pmdFurnitureTransferSchema.properties */ }, required: [/* … */] },
        trade:    { type: 'object', properties: { /* pmdTradeSchema.properties */ },             required: [/* … */] },
        install:  { type: 'object', properties: { /* pmdInstallSchema.properties */ },           required: [/* … */] },
        quiz:     { type: 'object', properties: { /* quizAnswerSchema.properties */ },           required: [/* … */] },
        /** A retired row the fold could not file under its kind (§5.4). Free-form, never read by the game. */
        orphan:   { type: 'object' },
    },
    required: ['key', 'kind', 'ref'],
    indexes: ['kind'],
};
```

- **Each row is stored verbatim under its kind**, with its own `id` included
  (`ref === row.id`). `doc.toJSON()[kind]` is exactly today's
  `PmdPendingGrant` / `PmdTrade` / …, so the types in `database.service.ts`
  stay as they are. Each sub-schema keeps its own `required` list, which
  the save's validator enforces on nested objects, so per-kind validation
  survives the merge. A flat union of every kind's fields would have lost
  it. It would also have clashed on types (`createdAt` is an ISO string on
  grants and transfers but epoch ms on trades) and on names (the unlock
  row's own `kind`).
- **The validator is z-schema, not ajv** (corrected 2026-12-20). This doc
  was written when the save's storage validated with rxdb's `validate-ajv`;
  since #1482 (2026-11-18) every write goes through `validatedSaveStorage`
  in `save-validation.ts`, which is rxdb's `validate-z-schema` (ajv compiled
  each schema with `new Function`, which the site's CSP does not allow), and
  `save-validation.spec.ts` holds the two to the same verdict. Checked
  against rxdb 16.21.1's `validate-z-schema` on 2026-12-20, with a `grant`
  sub-object under the composite shape above:
  - a `grant` missing its required `status` is refused (`Missing required
    property: status`, path `#/grant`), so z-schema enforces a nested
    `required` as ajv did;
  - a row of kind `grant` with no `grant` sub-object at all **passes**,
    because nothing in the schema ties `kind` to its sub-object.

  The schema ticket (§8.3) proves the first in a spec, through
  `saveSchemaValidator` for each of the six kinds, and closes the second:
  either `localRows` is the only writer and a spec pins that every row it
  writes carries its kind's sub-object, or the schema says so in a form
  z-schema and RxDB's schema checks both accept. Its as-built notes say
  which.
- The sub-schemas are written out in `database.schema.ts`, built from the
  same `properties` objects as the six retired schemas, which become
  non-exported constants. The retired schemas themselves (version,
  primaryKey) are no longer needed in code: the fold reads each stored
  collection's schema from the internal store (§5.2). The spec fixture
  keeps them (§7.1).
- `kind` is a closed vocabulary with no `|` in it, so a key splits
  unambiguously at its first `|` whatever the `ref` contains. The index on
  `kind` costs nothing at v0. The largest kind is about 300 rows (unlock:
  queued plus 256 sent), so a scan would have been fine too.
- Every top-level name was checked against RxDB's reserved document
  properties (none of `key kind ref grant unlock transfer trade install quiz
  orphan` is one), and none is in the composite key except `kind`/`ref`.

### §4.3 How the stores read it: `localRows(kind)`

One adapter, `core/services/database/local-rows.ts`, so each of the six
store or service files changes only where it gets its collection:

```ts
localRows(collection, 'grant') → {
    findOne(ref): Promise<LocalRowDoc<'grant'> | null>;
    find(selector?): Promise<LocalRowDoc<'grant'>[]>;  // { status: 'queued' } → { kind: 'grant', 'grant.status': 'queued' }
    insert(row): Promise<void>;                         // { key, kind: 'grant', ref: row.id, grant: row }
    upsert(row): Promise<void>;
}
LocalRowDoc<K> = { toJSON(): RowOf<K>; incrementalPatch(p); incrementalModify(fn); remove(); }
```

`incrementalPatch` becomes an `incrementalModify` of the sub-object, and it
must behave exactly like the call it replaces, `undefined`-valued keys
included (`PendingGrantStore` resets a claim with `{ outcome: undefined,
expectQty: undefined }`). Each store's existing spec proves this, run
unchanged against the adapter. `FakeCollection` in `database.testing.ts`
gets the same adapter, so the spec files that seed `pendingGrants`,
`trades`, `install` … keep their seeds.

### §4.4 The rules that come with it

- **Wiping by kind.** `resetSave` wipes `grant unlock transfer trade` and
  keeps `install` and `quiz` (what it keeps today). `importBlob` keeps
  clearing transfers and tutorial-skip grants through their stores, as
  today. Any wipe of `pmdLocal` names its kinds, so a new kind is never
  wiped by accident.
- **Sync.** `pmdLocal` never enters `PmdSaveBlob`. `OPAQUE_EXTRA_COLLECTIONS`
  (`save.service.ts:178`) does not change.
- **A new local-only record is a new kind**, which needs a sub-schema and
  therefore a `pmdLocal` version bump with one strategy. Every strategy
  switches on `doc.kind` and returns the other kinds untouched. A
  `pmdLocal` bump migrates every row of every kind, which is a few hundred
  local rows.
- **A new synced record** goes on an existing document (a free-form field
  on `pmdTownRecords` or `pmdHome`, as before), not into a new collection.
- **The retired names are permanent.** `RETIRED_SAVE_COLLECTIONS` is a
  constant, and a spec fails if any `saveCollections()` key reuses one. A
  reused name would be folded into `pmdLocal` on its own first open.
- **The cap is a spec.** `Object.keys(saveCollections()).length ≤ 13`, plus
  the largest `OPEN_COLLECTIONS.size` seen during a real
  `openSaveDatabase` ≤ 13 (§7.3). CLAUDE.md's save-schema bullet gets one
  line saying so.

---

## §5 How an existing save migrates: the fold

### §5.1 Where it runs

`openSaveDatabase` (`open-save-database.ts:252`) gains a `folds` option,
which `DatabaseService` fills from `saveCollections`' companion
`saveFolds()`. The fold runs inside the open lock, **after** `addCollections`
and the per-collection migrations, so `pmdLocal` is open and current, and
**before** the function returns. `ready` therefore never resolves on a
half-folded save, and no game code can write to `pmdLocal` while the fold
is running.

Each fold is `{ from: 'pmdTrades', into: 'pmdLocal', kind: 'trade', ref:
row => row.id }`, plus `{ precedence }` (§5.3). The same machinery would
run an unfold (§6.2), so it should not be written as specific to these six.

### §5.2 Steps, for each retired name in a fixed order

Order: `quizAnswers`, `pmdInstall`, `pmdUnlockLedger`, `pmdFurnitureTransfers`,
`pmdTrades`, `pmdPendingGrants`. Grants go last, so a failure partway leaves
the owed items in their own collection longest.

1. `getAllCollectionDocuments(database.internalStore)`, filtered to
   `data.name === from`. If nothing is found, this name has nothing to fold
   (a new save, or one already folded), so go on to the next. This
   internal-store read is the fold's whole cost on every boot after the
   first.
2. For each meta document, **lowest schema version first**:
   `database.storage.createStorageInstance({ collectionName: from, schema:
   meta.data.schema, … })`, the stored schema rather than a copy from code.
   That is what the `migration-schema` plugin does for an old version, and
   it is not an `RxCollection`, so it does not count against the cap. Read
   every non-deleted document in batches with `getChangedDocumentsSince`,
   then close the instance. Several versions exist only if a migration was
   interrupted, for example `quizAnswers` v0 and v1. A higher version's row
   wins an id collision.
3. Map each row to `{ kind, ref, [kind]: row }` and validate it against the
   kind's sub-schema, with `saveSchemaValidator` (`save-validation.ts`),
   the same z-schema check the storage runs on every write. A row that
   fails validation becomes an `orphan`
   instead (§5.4). `bulkInsert` into `pmdLocal`. A 409 means a row with that
   key is already there, and §5.3 decides between the two.
4. Only after the writes have resolved:
   `removeCollectionStorages(database.storage, database.internalStore,
   database.token, database.name, from, multiInstance, undefined,
   database.hashFunction)`. This removes every version's storage, then the
   meta documents, in that order.
5. **Leave the retired name's migration-status documents alone**
   (`from-v-N`). `resetFailedMigrations`' own comment explains why: RxDB
   inserts a missing status doc with no `previous`, and an insert over a
   *deleted* one is a 409 that its status writer retries forever. A
   pre-merge build that later opens this save (§6.1) would hit that.
   **Changed by the rxdb 17 bump (§8.5):** 17's `removeCollectionStorages`
   deletes the name's status documents along with its meta documents, so on
   17 the fold cannot leave them. That is harmless. A status document is only
   written by a migration, and after the fold no older meta of the name is
   left for any build to migrate from.

The whole fold is bounded by `SAVE_MIGRATION_TIMEOUT_MS`, like a migration.
A throw closes the database (`closeOrRelease`) and rejects with
`SaveDatabaseOpenError`. Its code is `FOLD_FAILED`, and its `collection` is
the retired name. `DatabaseService` already sends that to Sentry with the
`save_db.code`/`save_db.collection` tags, and the recovery dialog already
shows it. A successful fold reports nothing, because Sentry's free tier is
errors only and one event per returning player would spend the quota.

### §5.3 Conflicts: a fold never moves a row backwards

The first fold of a save never conflicts, because `pmdLocal` was created
empty in the same open. A conflict needs one of §5.5's other-build cases.
When one happens, the incoming row replaces the existing one only if it is
**strictly further along**:

| Kind | Order (low → high) | Equal rank |
|---|---|---|
| `grant` | `queued` < `delivering` < `settled` | keep existing |
| `transfer` | `open` < `settled` | keep existing |
| `unlock` | `queued` < `sent` | keep existing |
| `trade` | `escrowing`/`committing` < `escrowed`/`committed` < `done`/`refunded`/`reclaimed`/`void` | keep existing |
| `install` | — | keep existing: the id already posted to api-time stays the install's id |
| `quiz` | — | keep existing (same id, same answer) |

So a settled grant can never be made owed again, which is the
double-payment this ledger exists to prevent.

### §5.4 Orphans: content never blocks the boot

A retired row that does not validate as its kind is stored as `{ kind:
'orphan', ref: '<from>:<hashString(row)>', orphan: { from, raw, foldedAt } }`.
It is reported once (`captureMessage`, level warning, fingerprint
`['save-db-fold-orphan', from]`) and never read by the game. Rows
written through the validating storage (ajv until #1482 on 2026-11-18,
z-schema since, held to the same verdict) cannot fail their own schema,
so this should never happen. The point is the alternative: a fold that
throws on content fails every boot the same way, which is the boot loop
`open-save-database.ts`'s header describes. A fold that deletes the row
would lose a player's owed item without a trace. The `ref` is deterministic,
so a re-run files the same orphan once.

### §5.5 Crash safety

The fold keeps no progress record of its own. **The retired storage is the
marker, and it is deleted last.** Unlike a migration, there is no status
document that could be left in ERROR and replayed (the 2026-09-28 incident).

| The tab dies… | Left on disk | Next boot |
|---|---|---|
| before the first read | the pre-merge save + an empty `pmdLocal` | the fold runs from the start |
| during `bulkInsert` | some or all of that name's rows in `pmdLocal` (Dexie writes a batch in one transaction) | rereads, conflicts are equal rows ("keep existing"), the rest are inserted |
| after the insert, before the removal | a full copy + the retired storage, intact | the same: every row is an equal conflict, then the removal |
| during the removal (storage gone, meta doc left) | a meta doc for an empty storage | opens it empty, copies nothing, removes the meta doc |
| between two retired names | the earlier names folded and gone | continues with the next name |

In every row, `ready` never resolved, so nothing else wrote to `pmdLocal`
in between. `watchSaveConnection` ignores the Dexie closes the fold causes,
because no save is open yet ("counts a Dexie close only while a save is
open", `save-database-closed.spec.ts`).

Other tabs and other builds. These are the cases that make §5.3 necessary:

- **A tab still open on the pre-merge build** while this one folds. The
  removal is broadcast (`multiInstance`), the old tab's collection closes
  under it, and it gets the existing "save closed, reload" prompt (#3123).
  That is the same thing every schema bump already does to an old tab
  (`database.migration-recovery.spec.ts` test "(a)"). It also has the same
  window: a write the old tab makes between the fold's read and its removal
  is lost. The window is milliseconds, and it is the same window RxDB's
  own migration has.
- **A pre-merge build booted after the merge** (a service-worker-cached
  tab, or §6.1's redeploy). It recreates its six collections empty and
  writes to them. The merge build's next boot finds them again, folds them
  with §5.3's precedence, and removes them, so nothing written in either
  build is lost. A re-minted install id loses to the original.
- **Two tabs of the merge build.** The open lock serializes them. The second
  finds no retired meta documents and folds nothing (as "two tabs of this
  build" in the recovery spec shows for migrations).

### §5.6 Permanence

The fold stays in the code. A save last opened before the merge can come
back months later: on another save slot (each slot's database folds on its
own first open), or on a laptop that was off. After a save has been folded,
the fold costs one internal-store read per boot. It never needs to be
removed for the rxdb 17 bump, because it opens no retired collection
(§1).

---

## §6 Rollback

### §6.1 Before the rxdb 17 bump (the merge build is on 16.21.1)

**Rule: once the merge has shipped, fixes go forward.** If a pre-merge
image really has to be redeployed in an emergency:

- **It opens.** It creates its six collections empty (15 on rxdb 16 is under
  that version's 16). It never asks for `pmdLocal`, so RxDB leaves that
  storage alone, and nothing is deleted.
- **While it is live**, players lose access to, but not the data of, their
  owed grants (they are not offered), unfinished trades and furniture
  transfers (not rolled forward), and the unlock outbox (paused). Their
  install id is re-minted, so api-time counts each player who boots it as a
  new trainer. Quiz answers go to the old collection.
- **When the merge build returns**, it folds whatever the old build wrote
  (§5.5). No progress is lost and nothing is paid twice.
- **One residual risk.** A player who restores from the cloud *on the old
  build*, with a furniture transfer open, gets back a `transfer` row that
  the old `importBlob` could not clear. When the merge build returns, it
  repairs that row against the restored save's numbers, which can move one
  piece wrongly. It needs a rollback window, a cloud restore and an open
  transfer at the same time. Accepted, and stated here so nobody finds it
  later.

### §6.2 Undoing the merge itself

This is not built in advance. If the merge has to be reversed rather than
fixed, the reversal is a forward build on rxdb 16: an **unfold** using §5's
machinery the other way, from `pmdLocal` by kind into six collections, then
removing `pmdLocal`. The same crash-safety argument applies. It only fits
under 16's cap, so it is only possible before the 17 bump.

### §6.3 After the rxdb 17 bump

17 opens a database whose storage token was written by 16
(`isDatabaseStateVersionCompatibleWithDatabaseCode`, 17.6.0, accepts
`16 → 17`), and it does not rewrite the token. 16 refuses a token written by
17 (DM5). So a 16 build would still open every save that was created
under 16, while a save **created** under 17 (a new player, or a recovery
`recreate`) would fail with DM5 and land on the recovery dialog. Only the
token was checked, not the data format.

**Decided (owner, 2026-12-20, #7231): there is no return to 16 after the
bump.** Once a 17 build has shipped, fixes go forward on 17 and no 16 build
is redeployed. A save created under 17 that meets a 16 build is not
supported: nothing is built for the DM5 path, and the recovery dialog it
would land on is not a planned route back. The bump ticket (§8.5) records
that in its own as-built notes. §6.1 and §6.2 apply only between the merge
and the bump.

**Recorded at the bump (2026-12-20, rxdb 17.7.2): a save created under 17
is not supported on a 16 build (DM5).** Re-read in 17.7.2's
`isDatabaseStateVersionCompatibleWithDatabaseCode`: a 16 token still opens
under 17, and 17 never rewrites it, which §7.5 checks. A 16 build refuses a
17 token. Nothing was built for that path.

---

## §7 Tests

### §7.1 The fold round-trip: a 16.x save opened by the new schema

There will be a new `database.fold-round-trip.spec.ts`, beside
`database.migration-round-trip.spec.ts`, using the same `saveTestStorage`
and `openSaveDatabase`:

1. **Build a pre-merge save.** Use the 15 collections at their last pre-merge
   schemas: today's nine from `SAVE_SCHEMA_FIXTURE`, and the six retired
   ones from a new `retired` section that `generate:save-schema-fixture`
   reads from git, which is the last committed schema of each export that
   no longer exists. Open them **in two batches of at most 13** and close
   each batch, so the spec can build that save under rxdb 17 as well. Insert
   the round-trip spec's existing samples for all 15. Add, for the six:
   grants in each status, a trade with numeric `createdAt`/`settledAt`, an
   unlock `baseline` row, the install row, and two quiz answers.
2. **Open it** with today's `saveCollections()`/`saveFolds()` through
   `openSaveDatabase`.
3. **Assert:**
   - every retired row reads back through `localRows(kind)` deep-equal to
     what was inserted;
   - every surviving collection's rows are unchanged;
   - no internal-store collection meta document remains for any retired
     name;
   - the largest `OPEN_COLLECTIONS.size` seen during the open is ≤ 13;
   - a second open writes nothing (`pmdLocal` revisions unchanged).
4. **The interrupted `quizAnswers` case.** Leave both a v0 and a v1 storage
   behind. The v1 row wins.

The spec does not depend on the rxdb version. On 16.21.1 it is the merge
ticket's gate, and it must pass **unchanged** on 17 as the bump ticket's
gate. *As landed (§8.5):* every assertion did, but case 4's fixture could
not. rxdb 17 refuses a write to a collection while its migration is pending
(COL25), and 16 did not, so the spec now writes the v1 row first and the v0
rows after it. The stored state is the same. §7.5 writes this case in its
real order, with rxdb 16.

### §7.2 Crash and recovery, the counterpart of `database.migration-recovery.spec.ts`

There will be a new `database.fold-recovery.spec.ts`, using a `folds` seam
that can throw at a named step:

- one test for each row of §5.5's table: throw at that step, reopen, and
  the result is identical to an uninterrupted fold, with no duplicates and
  nothing resurrected;
- a throw is `SaveDatabaseOpenError('FOLD_FAILED', <retired name>)`, the
  database is closed, and the next open retries and succeeds (no replayed
  state);
- a pre-merge tab open during the fold: its next write rejects, as in
  test "(a)";
- a pre-merge build's writes after the merge are folded back by §5.3's
  precedence. That includes a settled grant that stays settled against a
  queued copy, and an install id that keeps the original;
- an invalid retired row becomes one orphan and one report, and the boot
  succeeds;
- a fold slower than the timeout ends in a reported failure, not a hang.

### §7.3 The cap guard

`save-collection-cap.spec.ts`: `saveCollections()` has at most 13 keys, none
of them in `RETIRED_SAVE_COLLECTIONS`. Its message names this doc and §4.4's
rule.

### §7.4 What changes in existing specs

- `database.migration-round-trip.spec.ts`: `SAMPLES` loses the six retired
  keys and gains `pmdLocal`, one row per kind.
- `database.schema.spec.ts`: the six "fresh collection at version 0" blocks
  move to `pmdLocal`'s sub-schemas, with the same assertions.
- The store specs (`pending-grant`, `unlock-ledger`,
  `furniture-transfer.journal`, `trade-ledger`, `install-id`) run unchanged
  against the adapter. They are the proof that §4.3 changes no behavior.

### §7.5 The cross-version check (the bump ticket, not the merge)

§7.1 builds the pre-merge save with whichever rxdb is installed. The bump
ticket adds a version-crossing check. A test-only `rxdb16` npm alias
(`npm:rxdb@16.21.1`) writes a real pre-merge save into Dexie over
`fake-indexeddb`. Neither the alias nor `fake-indexeddb` is in the
workspace today; both would be new dev dependencies. rxdb 17 then opens and
folds that save. This is the only check that crosses the two versions'
storage code, and it can be removed one release after the bump.

*As landed (§8.5):* `database.cross-version.spec.ts`. `fake-indexeddb`
was already a devDependency by then (`save-database-closed-mid-write.spec.ts`
uses it), so `rxdb16` was the only new one. rxdb16 writes all fifteen
collections at once, under 16's cap, through its own Dexie storage (Dexie
4.0) on one `IDBFactory`. rxdb 17 (Dexie 4.4, patched) then opens that
`IDBFactory` through `openSaveDatabase` over the app's own storage chain
(`validatedSaveStorage` around `getRxStorageDexie`). The spec checks four
things. The database token 16 wrote is accepted. The nine collections open
at their stored schemas with no migration, and every row reads back
unchanged. Every retired row lands in `pmdLocal` (ten collections open at
the peak). The retired collections' IndexedDB databases are deleted. A
second open writes nothing, and §7.1's half-done `quizAnswers` case is
written in its real order (v0, then a v1 write over the unmigrated v0, which
only 16 allows). Dexie refuses two versions in one realm (its import wrapper
keeps one under `Symbol.for('Dexie')`), so the spec lifts that symbol for
the one import of rxdb16's storage. Its header says to remove the file, the
alias and the `rxdb@16>*` overrides one release after the bump (§10).

### §7.6 e2e

No new browser test. The fold is engine work with no seam beyond
IndexedDB. The unit suite's Dexie-like storage covers that, and
`persistence`'s @smoke reload opens a post-merge save on every deploy. Automated
jobs cannot run Playwright anyway.

---

## §8 Implementation tickets (filed under #7231)

The owner's approval on 2026-12-20 filed six tickets under #7231, to be
built in this order. Each starts only once the one before it has landed;
§8.5 starts only once §8.4 is **deployed**.

### §8.1 Record the approval (docs only)

This doc's status, §9's answers, §6.3's decision, this section and the
Open items, plus doc 74's row in `README.md`. No code.

### §8.2 The fold engine (built 2026-12-20, #3152)

Add the `folds` option to `openSaveDatabase`, the `FOLD_FAILED` code, the
generic fold (§5.2–§5.5), and §7.2's spec. A toy retired collection is
enough to test it. No player-visible change.

As built: `save-fold.ts`, the `folds` / `onFoldOrphan` options of
`openSaveDatabase`, `FOLD_FAILED_CODE` and `database.fold-recovery.spec.ts`
over toy collections. Nothing registers a fold yet. A fold's `precedence`
is a rank (`row => number`), and the incoming copy replaces the stored one
only when its rank is strictly higher. The `retired` section of
`generate:save-schema-fixture` moved to the switch (§8.4), because §7.1's
round trip is its only reader.

### §8.3 `pmdLocal` schema and adapter

`pmdLocalSchema` with its six sub-schemas (§4.2), `localRows` (§4.3) and
the `FakeCollection` adapter, each with its spec (the six retired
collections' blocks in `database.schema.spec.ts` move over in §8.4). The schema is written and tested
but not yet registered in `saveCollections()`, so no player opens it. This
ticket also proves §4.2's two z-schema findings: a nested `required` is
enforced for every kind, and a row with no sub-object for its kind cannot
be written.

As built (2026-12-20): `pmdLocalSchema`, `RETIRED_SAVE_COLLECTIONS` (the
six names in §5.2's fold order, each with its kind and §5.3's ranks) and
`foldRank`, which turns a kind's ranks into `SaveFold.precedence` (a status
this build does not rank is NaN, so the stored row stays), all in
`database.schema.ts`; `localRows` in `local-rows.ts`, whose docs also carry
the row's own fields (`doc.status`), as an RxDocument's did. The second
finding is closed by the adapter, not the schema: a `oneOf` over the kinds
is a keyword `save-validation.spec.ts` refuses, so `database.schema.spec.ts`
pins that a kind row with no sub-object still validates, and
`local-rows.spec.ts` that every row `localRows` writes carries its kind's
sub-object. `localRows` is the only writer the switch may use. The fake
`pmdLocal` (`FakeLocalCollection` in `database.testing.ts`) is a view over
the six per-kind fake collections rather than the other way round: the
store specs hold those collections' live `rows` and spy on their methods,
and the switch's stores still write through them. The `retired` section of
`generate:save-schema-fixture` (`RETIRED_SAVE_SCHEMAS`) came forward from
§8.4 with this ticket; §7.1 is still its only reader.

### §8.4 The switch, in one PR

It cannot be split: half the change means either 16 collections or rows
nobody reads.

- the six stores and services moved onto the adapter;
- the six registrations removed, `pmdLocal` and `saveFolds()` added;
- `resetSave`'s kind list; `__pmdTestApi`'s trade hooks;
- §7.1, §7.3 and §7.4 (the `retired` section of
  `generate:save-schema-fixture` that §7.1 reads landed with §8.3);
- doc 09 §1's table and CLAUDE.md's save-schema bullet.

As built (2026-12-20, on rxdb 16.21.1):

- `saveCollections()` opens ten: the nine at their versions and `pmdLocal`
  v0. The regenerated fixture shows no new previous version for any of the
  nine and drops the six; its retired section did not move. `saveFolds()`
  (`database.service.ts`) is `RETIRED_SAVE_COLLECTIONS` mapped to
  `SaveFold`s into `pmdLocal` in §5.2's order, and `DatabaseService` passes
  it to `openSaveDatabase`. An orphan goes to Sentry as a warning with the
  fingerprint `['save-db-fold-orphan', from]` (`reportFoldOrphan`). The six
  retired schemas are non-exported constants in `database.schema.ts`, kept
  because `pmdLocalSchema`'s sub-schemas are their `properties` and
  `required`. The generator now reads git's last copy of each for the
  retired section.
- The six users changed only where they get their collection:
  `PendingGrantStore`, `UnlockLedgerStore`, `FurnitureTransferJournal`,
  `TradeLedgerService`, `InstallIdService`, and `DatabaseService`'s
  `saveQuizAnswer` and `clearTutorialSkipGrants`. The store specs ran
  unchanged. A dozen specs that hand-build their collection map wrap it in
  `withFakeLocal` (`database.testing.ts`), and the restore double
  (`restore-db.testing.ts`) gained the same `pmdLocal` view.
- **A CONFLICT keeps its old shape.** On `pmdLocal` RxDB's CONFLICT names
  the stored `pmdLocal` document, so `storedDocOnConflict(error, 'main')`
  would have stopped finding the install row another tab minted
  (PMD-ONLINE-4J). `localRows.insert` rewrites the conflict's
  `documentInDb` to the row under its kind (`rowConflict`), and
  `local-rows.spec.ts` pins it against a real RxDB.
- **`resetSave` wipes `pmdLocal` by kind**: `RESET_WIPES_LOCAL_KINDS`
  (grant, unlock, transfer, trade) go, and `RESET_KEEPS_LOCAL_KINDS`
  (install, quiz) stay (`save.service.ts`). Its wipe by name used to skip a
  missing name in silence, which after the switch would have kept every
  ledger row. It now throws on a name the save does not open.
  `reset-save-local-kinds.spec.ts` fails if any of the four survives a
  reset, or if a kind is in neither list.
- **The fold's removal deletes the retired databases.** `saveStorageVersions`
  lists each retired name above any version it was stored at, so
  `retireMigratedStorage` deletes their IndexedDB databases after
  `removeCollectionStorages`, as it does after a migration. That is what
  gives a tab still on the pre-merge build its "save closed, reload" prompt
  (§5.5). Without it, that tab only had RxDB close its collections under it.
- §7.1 is `database.fold-round-trip.spec.ts`. It builds the 15-collection
  save in two batches (9 and 6), folds it, reads every row back through
  `localRows`, checks the nine and the retired meta documents, and checks
  that a second open writes nothing. It covers the v0 + v1 `quizAnswers`
  case. It measures the open's peak `OPEN_COLLECTIONS` as what that open
  added (10), because vitest's `isolate: false` can leave other spec
  files' databases open in the same worker. §7.3 is
  `save-collection-cap.spec.ts`. In §7.4 the round-trip `SAMPLES` moved to
  `save-samples.testing.ts`, so the two specs share them, and `pmdLocal`
  holds one row per kind. The schema spec's three retired blocks assert on
  the sub-schemas.
- §7.6 holds: no new browser test. `save-deleted-mid-open.spec.ts` stalls
  the open's first transaction on `pmdLocal` now, where it stalled
  `quizAnswers`.

### §8.5 The rxdb 17 bump

It can only start after §8.4 is deployed.

- bump `rxdb` to 17.x in `package.json`, and delete this repository's
  `rxdb>firebase` and `rxdb>ajv` overrides with their comment in
  `pnpm-workspace.yaml`;
- **port the Dexie patch** (`patches/rxdb@16.21.1.patch`, PMD-ONLINE-4N,
  2026-12-08, #2538), which postdates this doc. It turns the Dexie storage's
  transaction scopes into chains of Dexie promises with no native await
  inside, so the save opens on a page whose `Promise.prototype.then` is
  wrapped (stock, it failed with PrematureCommitError), and makes the query
  cursor reject on its request's error instead of waiting forever. pnpm
  refuses an install whose patch names a version no longer in the graph,
  so the bump either rewrites the patch against 17.x's
  `plugins/storage-dexie` (a new file and `patchedDependencies` key) or
  shows that 17.x fixed both upstream. 17.7.2 has fixed neither (checked
  2026-12-23); we reported it as
  [pubkey/rxdb#10342](https://github.com/pubkey/rxdb/issues/10342), see
  [`docs/audit/upstream-fixes.md`](../audit/upstream-fixes.md). Either way
  `scripts/rxdb-dexie-patch.test.mjs` (`pnpm run test:rxdb-patch`), which
  fails on the stock 16.21.1 storage, has to pass on what ships;
- §7.1 passes unchanged, and §7.5's spec is added;
- record §6.3's decision in the ticket's own as-built notes: there is no
  return to 16, and a save created under 17 that meets a 16 build is not
  supported;
- re-measure `SUITE_MEMORY` if the suite's footprint moves;
- this doc's status goes to "built" with as-landed notes.

As built (2026-12-20, rxdb 17.7.2, the latest 17.x that day). Its pull
request merges only after §8.4 has gone out in a production deploy on
16.21.1:

- **Dependencies.** `rxdb` `^17.7.2`. The `rxdb>firebase` and `rxdb>ajv`
  overrides and their comment are gone, and so is their line in
  `scripts/library-resolution.test.mjs`. The audit was re-run. 17.7.2 pins
  ajv 8.20.0, and firebase and mongodb are optional peers it no longer
  installs, so firebase 12 never enters the graph and no firebase prune is
  kept for rxdb 17. The test-only `rxdb16` alias brings back 16.21.1's own
  pins: firebase 11 (@grpc/grpc-js 1.9.16, HIGH GHSA-m9gg-hp2v-232j, and
  websocket-driver), mongodb 6.21.0 (CRITICAL GHSA-qmhq-mh7j-xr7c) and ajv
  8.17.1. `pnpm-workspace.yaml` therefore scopes `rxdb@16>firebase: '-'`,
  `rxdb@16>mongodb: '-'` and `rxdb@16>ajv: ^8.18.0` to the alias. The
  `ws@^8` floor rose to `^8.23.1`, 17's own pin, because 8.22.1 is under
  GHSA-37g9-w4hg-h9qr. After that, `pnpm audit` lists no advisory on any
  rxdb path. Before the bump it listed mongodb 6.21.0 and ws 8.22.1 there.
  17.7.2 still ships `plugins/validate-z-schema` (now on z-schema 12),
  `storage-dexie`, `migration-schema` and `storage-memory`.
- **The Dexie patch** is `patches/rxdb@17.7.2.patch`. 17 had not fixed
  it: stock 17.7.2 still awaits native promises in the same six transaction
  scopes, and `scripts/rxdb-dexie-patch.test.mjs` failed on it with
  PrematureCommitError. The port is the same change to the same functions,
  in both the ESM and CJS builds. Since 17 compiles classes rather than
  `_proto` assignments, the context lines differ. The test passes on the
  patched storage and now pins the 17.7.2 entry.
- **What rxdb 17 changed under the save**, each found by the existing specs
  and handled in this PR:
  - **COL25**: 17 refuses every write to a collection while its migration is
    pending. The app writes only after `openSaveDatabase` has migrated, so
    only two spec fixtures changed (§7.1's case 4 and its counterpart in
    `database.fold-recovery.spec.ts`).
  - **The fold's removal takes the status documents** (§5.2 step 5).
  - **A close waits for a running migration.** A database's `close()` runs
    its `onClose` handlers before it closes any collection, and in 17 a
    running migration's cancel is one of them, waiting for the batch it is
    in. A migration stuck mid-batch therefore holds the close, and with it
    every place under the cap. `closeSaveDatabase` already gives up on a
    close after `BALANCE.saveDeletedMidOpen.closeTimeoutMs` (5s). It now
    also takes that database's collections out of `OPEN_COLLECTIONS`, so the
    recovery dialog's next open is not refused with COL23. A stuck migration
    is reported after the migration timeout plus those 5s.
  - **The 2026-09-28 boot loop is fixed upstream.** 17's migration puts a
    stored ERROR back to RUNNING before its own run (`resetErrorStatus`), so
    `database.migration-recovery.spec.ts` (b) now shows the old way
    recovering. `resetFailedMigrations` stays, since it is what reports the
    reset.
  - **`incrementalPatch` deletes a key patched to `undefined`**, where 16
    assigned the `undefined`. `localRows` and `FakeCollection` do the same,
    which `local-rows.spec.ts` pins against RxDB's own.
- §7.1 kept every assertion; only case 4's fixture changed (§7.1). §7.5's
  spec is `database.cross-version.spec.ts` (§7.5).
- §6.3's decision is recorded there: no return to 16, and a save created
  under 17 is not supported on a 16 build (DM5).
- `THIRD_PARTY_NOTICES.md` says 17 (`generate:notice-versions`), and the
  credits were regenerated.

**Dropped from the draft's bump ticket:** "check that every spec opening a
real RxDB closes it", which argued that with 10 collections two open saves
in one vitest worker make 20, past 13. The merge makes that problem
smaller, not larger. The room under the cap grows from 1 (15 of 16 today)
to 3 (10 of 13 after the bump). The suite already lives with one spare
slot: two full saves are past the cap today (30 against 16), and
`database.migration-recovery.spec.ts`'s second test opens town records
only for that reason.

### §8.6 The superproject override cleanup

The superproject's `pnpm-workspace.yaml` carries its own `rxdb>firebase`
and `rxdb>ajv` overrides and comment (job 5210). Delete them once the pin
bump carrying §8.5 has landed there, and re-check the audit: 17.6.0
depends on `ajv` 8.20.0 (≥ 8.18, the patched line) and on `firebase`
^12.10, so whether firebase 12's `@grpc/grpc-js` is clean decides whether
anything still needs pruning. *Found at the bump (§8.5):* 17.7.2 lists
firebase only as an optional peer and installs none, so nothing is left to
prune for rxdb 17 itself. If the superproject installs pmd-online's
devDependencies, it needs the alias's scoped `rxdb@16>*` overrides until
the alias goes. The comment's "validate-ajv, which
pmd-online's save does use" has been stale since #1482 moved the save to
z-schema, so the `ajv` override no longer guards anything the save runs.

---

## §9 Questions for the operator (answered 2026-12-20)

The owner answered all three on #7231 on 2026-12-20, each as recommended.

1. **The grouping.** Option A, one `pmdLocal` with six kinds, 10 open and 3
   free. Or B, `pmdLedger` + `pmdDevice`, 11 open and 2 free. *Recommend A:*
   it gives one rule (local-only = a kind) and keeps one more slot free.
   **Answer: A, one `pmdLocal` with six kinds.**
2. **`quizAnswers`.** It is written on every answer and never read. Should
   it be carried as kind `quiz` (A) or dropped, with its rows deleted at the
   fold (D)? *Recommend carrying it.* It costs one sub-schema, and deleting
   player data should be a separate decision. A later ticket can stop
   writing it if nobody wants the data.
   **Answer: carried as kind `quiz`; the rows are kept.**
3. **Rollback stance.** Is §6.1's "fix forward; an emergency redeploy of a
   pre-merge image is survivable" acceptable? The alternative is shipping
   the unfold (§6.2) up front as insurance. *Recommend forward-only:* the
   redeploy path destroys nothing, and the unfold would be dead code unless
   it is needed.
   **Answer: forward-only, no unfold shipped up front, and no return to
   RxDB 16 after the bump (§6.3).**

---

## §10 Open items

Approved 2026-12-20. The fold engine (#3152), the schema and adapter and the
switch all landed the same day, on `rxdb` `^16.21.1`, and the bump to
17.7.2 was built the same day too. One bullet per ticket under #7231 after this one, in build order
(§8). Each open bullet carries the parent's id, #7231: the
children's own ids could not be read where this was written (the board's
API needs an admin session, and #7231 is not a GitHub issue). Each ticket
writes its own id over its bullet when it lands, and until then the sweep
holds the bullets to the parent.

- none (built 2026-12-20, #3152) The fold engine (§8.2): `save-fold.ts`,
  the `folds` / `onFoldOrphan` options of `openSaveDatabase`,
  `FOLD_FAILED_CODE` and `database.fold-recovery.spec.ts` over toy
  collections. Nothing registers a fold yet. A fold's `precedence` is a
  rank (`row => number`), and the incoming copy replaces the stored one
  only when its rank is strictly higher.
- none (built 2026-12-20; its own id could not be read here either) The
  `pmdLocal` schema and adapter (§8.3): §4.2's schema, `localRows`, the
  `FakeCollection` adapter, and proof that z-schema enforces each kind's
  nested `required` and that no row `localRows` writes lacks its kind's
  sub-object. It also landed the fixture's `retired` section.
- none (built 2026-12-20; its own id could not be read here either) The
  switch (§8.4): the six stores onto the adapter, `pmdLocal` and
  `saveFolds()` registered, the reset's wipe by kind, §7.1, §7.3, §7.4,
  doc 09 §1 and CLAUDE.md. Its as-built notes are in §8.4.
- none (built 2026-12-20 on 17.7.2; its own id could not be read here
  either. Its pull request merges only after the switch is deployed) The
  rxdb 17 bump (§8.5): the Dexie patch ported, §7.5's cross-version spec,
  no return to 16 recorded in §6.3, this doc's status to "built". Its
  as-built notes are in §8.5.
- #7231 One release after the bump: delete `database.cross-version.spec.ts`,
  the `rxdb16` devDependency and the `rxdb@16>firebase`, `rxdb@16>mongodb`
  and `rxdb@16>ajv` overrides in `pnpm-workspace.yaml` (§7.5).
- #7231 The superproject override cleanup (§8.6): the `rxdb>firebase` and
  `rxdb>ajv` overrides and comment out of the superproject's
  `pnpm-workspace.yaml`, the audit re-checked.
