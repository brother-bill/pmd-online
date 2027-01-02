# 96. The roster as server rows: the change protocol, old clients and what the migration needs

_Provenance: **built: a design approved by the owner on 2026-12-21 with the
conflict rule of §4.1 (§11), and all of its §9 steps, the last on 2026-12-24
(R-8, §14). The server's half (R-2 to R-5, R-9) has been in production since
2026-12-27** (fleet job 10780,
2026-12-20, ticket #7237: "Plan back to the owner before code").
It builds doc 93 §6's option C, which the owner chose, on the production
figures the owner ran on 2026-12-20 (the superproject's
`records/fleet/2026-12-20-roster-rows-measurement.md`, #7237 step 1). Nothing in production had changed when it was written. The
code was read at api-time `origin/main` `308db357`, pmd-contracts `2747523`
and pmd-online `b333f8400`; line numbers are from those commits and will
drift. Choices the brief left open are marked **(decided)** and the owner
can overrule any of them. The one choice reserved for the owner, **the
conflict rule in §4**, was answered on 2026-12-21: option S (§11). Written
as doc 94; renumbered 96 at approval, because `94-spinda-spots.md` took 94
on `main` and an open branch holds 95. The measurement record still says
"doc 94"._

## §0 In one screen

- **What changes.** Every roster entry, sealed or not, becomes a row in a new
  table, `pmd_roster_entry`, keyed by account, save slot, generation and id.
  The device sends only the entries that changed, in batches of at most
  **100**, and reads rows in pages of **100** ordered by a server sequence
  number (`seq`). The save blob stops carrying `roster` on the wire, last of
  all, once every step before it has shipped.
- **Why these numbers.** In production the median roster is 3 and the p99 of
  an active slot is ~455. Between two snapshots ~35 minutes apart the median
  change is 3 entries (p99 30), and a change-only push carries about **4% of
  the roster's bytes**: roughly 290 MB a day of roster on the wire falls to
  10 to 15 MB (§1).
- **The conflict rule (approved by the owner, 2026-12-21, §11).** **Per Pokémon,
  the server's row wins** when a device's change was made against a version
  of that row which is no longer current. The device adopts the server's row
  and its own change to that one Pokémon is dropped (and kept for an
  operator, §4.1). The alternative is last writer wins on a per-entry
  revision the client stamps. Either way two devices that changed
  **different** Pokémon both keep their changes, which today's whole-save
  rule does not give.
- **Old clients keep working.** A full `PUT /pmd/save` from an old build is
  turned into row changes behind the same `savedAt` guard that protects it
  today, and a `GET` without the rows flag gets the roster built from rows
  (§5).
- **On the device (decided, as a proposal):** RxDB's own replication plugin
  over the existing `pmdRoster` collection, so **no local schema bump** and
  no new collection under RxDB 17's cap (doc 74). The restore is rebuilt so
  that a wipe can never be replicated as a mass delete (§6).
- **History keeps whole saves (decided):** snapshots, the recent history,
  the verified save and the signed export each keep a full roster copy, built
  from rows when they are written. Admin restore, rollback and undo work as
  they do today (§7).
- **The migration:** one schema migration (two tables, one sequence and
  their indexes), **no data migration** (a slot's rows are created from its
  stored save the first time it is used), and a sweep of superseded
  generations. It merges only with the owner's go-ahead (§8).
- **Order:** contract, server rows, migration, server adapter, server
  readers, client push, client pull, client stops sending `roster` (§9).
  Nine tickets under #7237 (§10), about three to four weeks of work.

## §1 The production numbers and what they decide

From the measurement record (2026-12-20, read only, `tahatime_prod`).

| Figure | Value | What it decides |
|---|---|---|
| Save slots / roster entries | 5,487 / 113,579; 30.5% sealed | The table starts at ~114,000 rows (~36 MB of entry JSON). One unpartitioned table keyed by account is enough (§2). |
| Roster length, every live slot | p50 3, p90 54, max 1,000 | Most slots are a page or less. |
| Roster length, active slots (513) | p50 29, p99 455, max 606 | A full read is ~5 pages at p99 and 10 at the cap: **page size 100** (today's `PAGE_LIMIT_MAX`, pmd-contracts `paging.ts:21`). |
| Bytes per entry | 319 B average; 408 typical, 890 worst honest (doc 93 §2.1) | A full page is ~32 to 53 KB, a full batch at worst ~89 KB. |
| Entries touched between snapshots (~35 min) | p50 3, p90 9, p99 30, max 209 | **Batch maximum 100** covers p99 three times; the largest change seen takes three batches. |
| Changed pushes per active slot-day | avg 24.3, p50 12, p99 206, max 359 | A change batch at today's cadence fits today's `save-write` limits (30 a minute, 240 an hour, api-time `src/app/throttlers.ts:347-348`). No new throttle numbers. |
| Unchanged roster between snapshots | 17.9% of pairs; 6.2% of pushes change nothing | Those pushes carry no roster at all. |
| Changed share of roster bytes | 4.09% | ~290 MB a day of roster on the wire becomes ~10 to 15 MB. |
| Fields that change | `xp`, `pp`, `level`, `iq`, then `partySlot`, `statBoosts`, `moves`, `heldItem`, `species`/`dexNo` | **The whole entry is the unit of change** (no field patches). |
| Gaps between pushes, second-device lag, idle accounts | push gap max 51 h (2.4 days of data); second device max 16 days; one account back after **161 days** | **No time-limited tombstone window.** A delete stays a row (§3.3). |
| Releases | 86 to 290 a day; max 41 by one account in an hour | Tombstones cost ~30,000 to 105,000 rows a year. Nothing. |
| Seal flag against the register | two slots claim 857 and 770 seals, the accounts hold 12 and 6 rows | **"Sealed" comes from a register row, never from the entry's flag** (§3.4, §8.2). |
| Attestation in stored saves | in **none** (max `townRecords` 22.5 KB) | Doc 93's option A0 is not urgent in production, but it is still in the code; the attestation paging idea stays open (Open items). |

## §2 The store

### §2.1 Option R: a new `pmd_roster_entry` table (recommended, decided)

| Column | Type | What |
|---|---|---|
| `user_id` | int, FK `user`, cascade | The account |
| `slot` | smallint | The save slot (`SAVE_SLOT_IDS`) |
| `generation` | int | The slot's `slotRevision` when the row was written (`slotRevisionOf`, api-time `src/app-modules/pmd/pmd.service.ts`). Ordinary play never moves it; only an admin write or a slot reset does (§4.3). |
| `id` | varchar(64) | The roster entry's id (a client uuid, or a register uuid once sealed). 64 because the local schema allows 64 (`pmdRosterSchema.id.maxLength`). |
| `entry` | jsonb | The entry as stored, after the clamp: the `PmdRosterEntrySchema` shape (pmd-contracts `save-schema.ts:312`). Kept on a tombstone, as the Pokémon last was. |
| `entry_hash` | char(64) | SHA-256 of the canonical entry (`canonicalHash`, the function the register already uses for `mirrorHash`). The conflict check and "did anything change" both read it. |
| `seq` | bigint | `nextval('pmd_roster_seq')` on every write of the row: insert, change, tombstone, revival. |
| `deleted_at` | timestamptz, null | Set: a tombstone. |
| `deleted_reason` | varchar(16), null | `client`, `put`, `released`, `vault`, `listing`, `parcel`, `gift`, `brobot`, `minecraft`, `foreign`, `adopted`, `admin`. |
| `created_at`, `updated_at` | timestamptz | `TimestampedEntity`'s |

Primary key `(user_id, slot, generation, id)`. Indexes: unique
`(user_id, slot, generation, seq)` for the pull, and `(user_id, id)` for the
two cross-slot checks (a register id one slot already holds, §3.4).

Beside it, one small per-slot row, `pmd_roster_slot`
(`user_id`, `slot`, primary key both): `generation` (the generation whose rows
exist), `materialized_at` (when the rows were made from the stored blob,
§8.2) and `floor_seq` (bigint, 0: the lowest `since` a pull may ask from,
§3.3). It is what tells "this slot has no rows yet" apart from "this slot's
roster is empty", which the rows alone cannot. **(decided)**: a table rather
than a jsonb column on `pmd_save`, because `pmd_save` is the hottest row in
the module and every column on it is read or rewritten by the push path.

### §2.2 Option C: columns on `pmd_registered_pokemon`

Add `slot`, `entry`, `seq` and a `sealed` flag to the register table
(api-time `src/entities/pmd/pmd-registered-pokemon.entity.ts`) and write
unsealed Pokémon there too.

### §2.3 Why R

- **The register's one promise would break.** Its entity says "there is no
  code path that writes a row because a client asked for one to exist", and
  every row is a Pokémon this server minted. Unsealed entries are exactly
  rows a client asked for. Every reader that trusts the table (the
  attestation, `vaultPokemonRows`' count in `market/vault.service.ts:472`,
  the mint counts against `rosterCap` in `acquisition.service.ts:451`,
  `gifts.service.ts:512` and `pmd.service.ts:3183`, the market, the unique
  `(user, origin, originKey)` index) would need `AND sealed` added, and the
  first one forgotten is a forged Pokémon on the market.
- **The two have different keys and lifetimes.** A register row is the
  account's and outlives its stay on the roster (vault, listing, parcel,
  brobot, Minecraft, `transferred`). A roster row is one slot's and one
  generation's. Putting slot and generation into the register's key would
  move a row's identity every time an admin restores a save.
- **Size and heat.** Unsealed entries are ~79,000 of 114,000 (B1). They would
  triple a table the market's hot paths read, for rows those paths must skip.
- **It is additive.** A new table needs no backfill of the register, no
  nullable `species`/`origin` and no change to the register's indexes; a
  rollback leaves the register as it was.
- **What it costs.** A sealed Pokémon has two rows, the register's (identity,
  provenance, holder, `mirror`) and the roster's (the entry). That is today's
  split exactly, with the blob's array replaced by rows. The register's
  `mirror` is still copied off the entry, now one entry at a time.

## §3 The change protocol

Two routes, in pmd-contracts' `http/pmd-save` beside the save's own
**(decided)**: the roster is part of the save, not of the register.

### §3.1 Push: `PATCH /pmd/roster`

```
{ slot, expectedAccountId, generation, changes: [
    { op: 'upsert', id, baseHash: string | null, entry },
    { op: 'delete', id, baseHash: string | null }
] }
```

- **At most 100 changes** (`ROSTER_ROWS.batchMax`) and a body of at most
  256 KiB (100 worst-honest entries are ~89 KB). Over either: 413, nothing
  written.
- **Conflict token (decided): `baseHash`, not `baseSeq`.** The brief named
  `baseSeq`. A device can only send the seq it last saw for each row if it
  stores that seq beside each entry, which is the local schema bump of §6.2.
  The hash of the entry as the device last had it from the server carries
  the same information, and RxDB's replication already keeps that entry (its
  "assumed master state"). The server compares it with the row's
  `entry_hash`. `null` means "I believe this Pokémon is new to the server".
  If the owner picks §6.2's `rowSeq` field instead, the token becomes
  `baseSeq` and nothing else in this section changes.
- **One transaction per batch, in order, under the save row's lock.** The
  batch takes `pmd_save`'s row lock `FOR UPDATE`, the lock `writeSave`
  (`pmd.service.ts:1211`) and `supersedeSave` (`:1531`) already take, then
  checks `generation` against the slot's revision under it (409
  `save.superseded` with the slot's revision if they differ, as `writeSave`
  refuses a push an admin write overtook). Every `seq` is drawn inside that
  lock, **so within one account the order of `seq` is the order of commit**.
  Without that, two concurrent writes could commit seq 11 before seq 10, and
  a device that had pulled up to 11 would never see 10. One global sequence
  is enough because a pull reads one slot.
- **Each change gets its own outcome**, and one refused change does not
  refuse the batch:

| Outcome | When | The answer carries |
|---|---|---|
| `applied` | Accepted and written | its new `seq` |
| `unchanged` | The incoming entry's hash equals the row's (a replay, or the same change from two devices) | the row's `seq`; nothing written |
| `adjusted` | Accepted after the per-entry clamp or a seal taken off (a Pokémon withdrawn from the Post Vault) | the stored entry, which the device adopts |
| `conflict` | `baseHash` is not the row's current hash (§4) | the server's row, or its tombstone |
| `refused` | §3.4's checks | a code; for `foreign`, `away` and a tombstoned id, the tombstone, so the device drops the entry; for `cap`, nothing (§3.4) |

- **Idempotent by content (decided).** A retried batch whose first try
  landed finds each row already at the hash it carries and answers
  `unchanged`; a retried delete finds a tombstone and answers `unchanged`.
  No batch-id table is needed.
- **Answer:** `{ generation, seq: <slot's highest>, results: [...] }`.
- **Throttle:** a new `roster-write` pair at `save-write`'s numbers (30 a
  minute, 240 an hour). §1 shows the cadence is the same.
- **Nothing else on the save moves.** No snapshot, no history rotation, no
  scan and no `save_revision` bump: those stay on `PUT /pmd/save`, which the
  device still sends for the rest of the save (§7).

### §3.2 The per-entry checks (decided)

In this order, for each upsert:

1. **Clamp** the entry with the roster-entry part of `clampImpossibleSave`,
   split out of it as `clampRosterEntry` in pmd-contracts so the PUT and the
   PATCH run one rule. A clamped entry answers `adjusted`.
2. **Parse** it with `PmdRosterEntrySchema`. A malformed entry is a 400 for
   the whole batch: that is a broken client, not a game state.
3. **Register checks**, only for ids that are register ids (`couldBeRegisterId`):
   - an active, roster-held row of this account: `registerIdentityFor` and
     `immutableMismatch` (api-time `src/app-modules/pmd/registry-mirror.ts`),
     as `reconcileRegister` does today (`pmd.service.ts:1607`). A re-skin is
     `refused` with `roster.speciesMismatch` and the server's row, so the
     device puts the Pokémon back. **Today the same thing refuses the whole
     save.** On success the register row's `mirror` and `mirrorHash` are
     written in the same transaction, and a species change moves the row's
     `species` and `dexNo` as today.
   - this account's row withdrawn from the Post Vault (`withdrawnFromVault`,
     `:1776`): accepted, seal taken off, `adjusted`.
   - this account's row held by brobot or Minecraft: `refused`,
     `roster.away`, with a tombstone (today's `awayInBrobot` /
     `awayInMinecraft`).
   - anyone else's row, or one another slot of this account holds live:
     `refused`, `roster.foreign`, with a tombstone (today's strip).
4. **Cap.** An insert that would take the slot's live rows past
   `REGISTER_CONFIG.rosterCap` is `refused` with `roster.cap` and **no
   tombstone**: the Pokémon stays on the device, is not backed up, and the
   device says so (doc 93 §5.3 item 4's notice). The server never deletes a
   Pokémon the player has for being one too many. Changes to existing rows
   and deletes are never refused for the cap.

A delete of a sealed Pokémon is a local removal only. Releasing it in the
register stays `POST /pmd/registry/{id}/release` (`:3286`), which also
writes the roster row's tombstone (§4.4).

### §3.3 Pull: `GET /pmd/roster?slot=&generation=&since=&limit=`

- Rows of the slot's current generation with `seq > since`, ordered by
  `seq`, at most `limit` (default and maximum **100**). Each row is
  `{ id, seq, entry, deleted }`.
- **`since=0` is a full read** and leaves tombstones out (an empty device
  has nothing to delete). Any other `since` includes them.
- The answer's `seq` is the highest one it read (tombstones skipped by a
  full read included), and `hasMore` says whether to read again from there.
  A walk of a 1,000-row slot is 10 requests.
- **409 `save.superseded`** when `generation` is not the slot's (§4.3).
- **410 `roster.sinceTooOld`** when `since` is below the slot's
  `floor_seq`. The device then reads from 0 into an emptied collection.
  **Today the floor is 0 for every slot and nothing raises it**: §1's figures
  give no safe window, so tombstones of the current generation are kept for
  good. The 410 exists so that a sweep can prune later without a new
  protocol.
- Throttle: `registry-read`'s 120 a minute (`throttlers.ts:220`), which a
  10-page walk fits many times over.
- The first read of a slot with no `pmd_roster_slot` row makes its rows
  first (§8.2), in the read's transaction.

### §3.4 Where the server writes rows itself

Every server route that takes a register row off `holder: 'roster'` writes
the roster row's tombstone in its own transaction, so another device learns of
it on its next pull rather than through a `PUT` answer: release
(`pmd.service.ts:3286`), the Post Vault's deposit, listing and parcel
(`market/vault.service.ts`), a gift sent (`gifts/gifts.service.ts`), a send
to brobot (`transfer/brobot-transfer.service.ts:278`) and a departure to
Minecraft (`minecraft/travel/minecraft-travel.service.ts:779`).

Arrivals are the device's: whoever withdrew, accepted, hatched, redeemed or
brought a Pokémon back upserts its entry, and the register check (§3.2)
decides. **A tombstone is final for an unsealed id**, and for a register id
the register does not hold active on this account's roster. An upsert of a
tombstoned id that IS such a row (a Pokémon back from brobot or Minecraft)
revives the row: same id, new `seq`, `deleted_at` cleared.

## §4 Conflict rules

A conflict is one Pokémon changed on two devices, each without seeing the
other's change. It is detected per Pokémon (§3.1). What to do with it was
the owner's call, answered on 2026-12-21: **option S** (§11).

### §4.1 Option S: the server's row wins (approved 2026-12-21)

A change whose `baseHash` is not the row's current hash is not applied. The
answer carries the server's row and the device adopts it.

- **What is lost:** at most one device's offline changes **to that one
  Pokémon**, typically some `xp`/`pp` from a run (§1: those are the fields
  that move). Every Pokémon the other device did not touch keeps both
  devices' changes. Today the whole save of one device is lost, or the player
  is asked to pick one (`fork`).
- **Nothing is silently dropped.** The refused entry is written to the slot's
  `superseded` snapshot, the snapshot a refused push already keeps
  (`snapshotSuperseded`, `:1133`), at most once a minute, so an operator can
  put it back.
- **It is the server's order**, so it needs no client clock and no new field
  on the entry.
- **It is RxDB's own rule.** The replication plugin's default conflict
  handler (`defaultConflictHandler` in `replication-protocol`) "will always
  drop the fork state and use the master state instead". The device needs no
  conflict code of its own.
- **A release on one device while another leveled the same Pokémon** keeps
  the Pokémon (the leveled row wins), and the player releases it again.
  Losing a release is the safe direction.

### §4.2 Option W: last writer wins on a client revision

Each entry carries a revision (a counter or a client time), and the higher
one wins.

- It keeps the latest edit of each Pokémon by the device's own account of
  time, so a device that played longer is not overruled for being later to
  sync.
- But the entry has no such field today (`PmdRosterEntrySchema`), so it is a
  contract change, a local schema bump with its fixture
  (`generate:save-schema-fixture`), and every code path that writes a roster document
  must stamp it (`SaveService` alone has dozens).
- A client clock decides it. `putSave`'s own docblock explains why the server
  never trusts `savedAt` as a boundary; a device whose clock runs ahead wins
  every conflict.
- A delete needs a revision too, which is a tombstone the device keeps.
- RxDB needs a custom conflict handler.

### §4.3 Slot reset and admin replace

Both already raise the slot's revision (`clearSaveSlot`, `:1466`;
`replaceSaveAsAdmin`, `:1282`), and a device holding the old revision is
refused `save.superseded` until it adopts the new save. Rows follow that
exactly: **the new revision is a new generation.**

- **Slot reset:** the new generation is empty. Nothing is deleted: the old
  generation's rows stay until the sweep (§8.3). `resetAccountState`'s
  "which register rows did the slot's team hold" (`account-reset.ts:124`,
  `rosterIdsOf`) reads the old generation's live rows instead of the blob.
- **Admin replace (restore, snapshot restore, import, fix, undo, clear
  items, rollback to the verified save):** the new generation's rows are
  written from the replacing save's roster, after `reconcileRegister`'s
  checks, in the admin write's transaction. An admin write that replaces the
  whole row (`slotRevisions` back to null) moves **every** slot's revision,
  so the other slot's live rows are copied forward into its new generation
  as they are (one `INSERT … SELECT`).
- **The device** sends `generation` with every push and pull, is refused
  `save.superseded`, and adopts the server's save through the path it has
  today, which now reads the rows (§6.3). Its unsent changes go to the
  `superseded` snapshot as in §4.1.

### §4.4 Account switch, departures and adopting a register id

- **Account switch.** Rows are keyed by account, and the device's
  replication state by account, slot and generation (§6.1). A switch stops
  replication before the local save moves (`sync/save-owner.ts`'s rules are
  unchanged), and the new account's save is read as a restore (§6.3). A
  push whose session moved while it was built is dropped before it is sent,
  as a `PUT` is today.
- **`awayInBrobot` / `awayInMinecraft` drops become tombstones**, written
  by the send routes (§3.4) with reasons `brobot` and `minecraft`. The device
  learns of them on its next pull. A device that pushes one anyway is
  refused `roster.away` with the tombstone. The `PUT` answer's two fields
  stay for old clients (§5).
- **Adopting a register id.** When a recruit is redeemed, the device
  re-keys its unsealed entry to the minted uuid. In rows that is a delete
  of the old id (reason `adopted`) and an upsert of the new one. **The device
  writes the delete first (decided)**, so it is pushed first, and the cap
  never counts the Pokémon twice. Both halves are normally in one batch, and
  so one transaction. If a batch boundary falls between them, the delete
  lands first, and the next batch carries the upsert.

## §5 Old clients

A build that predates rows keeps sending the whole save and reading the whole
save. It must keep working until it is gone, and nothing can make it go
(service-worker caches, a phone left closed for weeks).

### §5.1 A full `PUT` becomes row changes

After every guard in `putSave` (`:899`) and inside `writeSave`'s transaction:

1. `reconcileRegister` runs over the blob's roster as today, so its checks
   and its strips are unchanged.
2. The reconciled roster is compared with the slot's live rows by
   `entry_hash`. A changed or new entry is written (`seq` bumped), and a live
   row the blob does not list is tombstoned with reason `put`.
3. No `baseHash` check: **the `PUT`'s own guards are the conflict rule for
   an old client**, as today. `save.superseded`, `save.freshOverProgress` and
   the `savedAt` guard (`save.sync.stale`) refuse a whole stale save before a
   row moves.

An old device whose save is stamped newer can still tombstone a Pokémon
another device recruited since it last synced. That is the loss today's
whole-save rule already has, no worse, and it ends with the old build.

**A new client's `PUT` is not applied to rows.** From §9 step 6 to step 8 a
new client sends `roster` in its `PUT` as well as row changes. Its `PUT`
says so (`rosterRows: 'push'`, request metadata beside `basedOnRevision`),
and the server only **compares** that roster with the rows and counts the
differences (the agreement check, doc 93 §6.1 step 3, as an admin signal).
Applying it would let a blob built a minute ago undo a row pushed since.

### §5.2 A `GET` without the rows flag

`GET /pmd/save` without `rows=1` answers as today, with `roster` built from
the slot's live rows of its current generation (`created_at`, `id` order).
The same holds for every body that carries a stored save to an old client:
the 409 answers of `PUT`, `save.superseded` from a reset, and
`POST /pmd/save/export`. With `rows=1` the answer's `blob` has no `roster`,
and the device reads it with §3.3.

### §5.3 How the server says it supports rows

**`SaveResponse.rosterRows: { generation, seq }`** on every `GET` and `PUT`
answer from a server that keeps rows **(decided)**: a field in the contract,
not a header, so the generated clients type it. A device uses the roster
routes only when its last answer carried it, and **sends `roster` in its
`PUT` whenever its last answer did not**. So a server rolled back to a
build without rows gets whole saves again without a client release.

## §6 The device

### §6.1 Option P: RxDB's replication plugin (recommended, decided as a proposal)

`replicateRxCollection` (rxdb 16.21.1's `plugins/replication`, free, and the
same in 17) over the existing `pmdRoster` collection, with handlers that
call §3's routes:

- **Push** reads the changed documents since its checkpoint (a document's
  `_meta.lwt`, local write time, and id: `getChangedDocumentsSince`), 100 at
  a time (`push.batchSize`). Each carries the new state and the state the
  device last had from the server, whose hash is the `baseHash`. A deletion
  is a document with `_deleted: true`, which RxDB already keeps after
  `remove()`. **No field is added to the entry and no schema version moves.**
- **Pull** reads with `since` as its checkpoint, 100 a page. A tombstone
  arrives as `_deleted: true`.
- **Conflicts** use RxDB's default handler, which is §4.1's rule. A
  `roster.cap` refusal is not a conflict: the handler reports the change as
  handled, keeps it in a local "not backed up" list, and the next change to
  that Pokémon pushes it again.
- **Its bookkeeping** lives in a storage instance RxDB opens with
  `createStorageInstance`, not a collection, so it does not count against
  RxDB 17's 13 (doc 74 §1 says which opens count). Its identifier carries
  account, slot and generation, so a checkpoint is never resumed for a
  different save.
- **When it runs:** live while signed in on a server that advertises
  `rosterRows`, and a pull at the moments the client pulls today (boot, a
  sign-in, hub entry, the page becoming visible) through `reSync()`. No
  WebSocket.
- **Its first start**, on a save that already has a roster: one ordinary
  full `PUT` first, so the server's rows match the device, then replication
  from no checkpoint. The first push then finds every entry `unchanged`, and
  the first pull adds nothing.

### §6.2 Option F: a `rowSeq` field

Each roster document carries the `seq` it was last written at, and a
hand-written sync sends `baseSeq`. It needs a `pmdRosterSchema` bump (16 to
17), a migration strategy, `generate:save-schema-fixture`, and its own
checkpoint and retry code. It is what §3.1 would use if the owner preferred
`baseSeq` on the wire. Recommended against: it is more code doing what the
plugin already does.

### §6.3 Restore without a replicated wipe

Today `importBlob` (pmd-online `src/app/core/services/save/save.service.ts:3816`)
removes every roster document and inserts the blob's one by one. With
replication running, those removals are deletions, and **the next push would
tombstone the whole roster on the server**. So **(decided)**:

1. Replication is stopped before any import, restore, slot switch or account
   switch.
2. A restore from the server does not wipe documents. It removes the roster
   collection's storage (`removeCollectionStorages`, which doc 74's fold
   already uses), so no deletion exists to push, and reopens it empty.
3. Replication restarts with a new identifier and no checkpoint. The pull
   reads the rows from 0, the push finds nothing to send.
4. **Atomic means resumable.** The restore is marked pending in the save
   owner record before step 2 (the mark `sync/save-owner.ts` already keeps
   for a restore, review of #1392), and the mark is cleared when the pull
   finishes. A tab closed in between redoes the restore on its next boot. A
   pending save is never pushed.
5. A restore from a file, a kept save or the Team Log replay's backup still
   carries `roster` in its blob. It goes through the same steps, inserting
   the blob's entries with one `bulkInsert` into the new collection, and
   then pushes them as new rows against the slot's current generation.

### §6.4 What does not change

- **Guests** never had cloud rows and get none: no replication, the roster in
  the local blob as today.
- **The local blob** (a downloaded save file, a kept account save in
  localStorage, the guest save) keeps `roster`. Only the cloud `PUT` stops
  carrying it (§9 step 8).
- The local `pmdRoster` collection, its schema and its 69 readers.

## §7 History

Five places keep whole saves today: `pmd_save.previous_blob` (three recent
bodies a slot and one most-progress body, `save-history.ts`),
`pmd_save_snapshot` (14 days, 150 a slot), `pmd_verified_save`, the signed
export, and the admin action log's `before`/`after`.

### §7.1 Option H: each keeps a full roster copy (recommended, decided)

Each copy is written with the roster read from the slot's live rows at the
moment it is written:

- **Recent history.** `ROTATE_HISTORY_SQL` (`save-history.ts:326`) rotates
  `blob` with the rows' roster set into it. It rotates at most once per
  `SAVE_HISTORY_MIN_SPACING_MS` (10 minutes), so the read of the rows is that
  rare too.
- **Snapshots** (`insertSnapshot`, `save-snapshots/save-snapshots.ts:183`):
  the same. A snapshot taken at a `PUT` holds the rows as they stand then,
  which may include row changes pushed after the outgoing blob. That is a
  few minutes of difference, in the newer direction.
- **The verified save** (`SaveScanService.afterUpload`) and **the scan**:
  the save built with rows. `scanSave` and `pmd_save_figures` read it
  unchanged.
- **The signed export and the `verifiedBase` stamp**
  (`save-signing/save-signing.service.ts:75` and `:85`): signed over the
  save built with rows, so the file format does not change.
- **Admin restore, snapshot restore, rollback to the verified save, import,
  undo:** each replaces the save with a whole save, as now, and writes the
  new generation's rows from it (§4.3). No admin screen changes.

What it costs: the snapshot and history tables keep the roster's share of
their bytes (§1: roughly 140 MB of ~350 MB), and the saving is on the wire,
in the live blob and in the per-push work, which is where the cap problem is.

**What it adds:** a tombstone keeps the Pokémon's last entry, so an operator
can bring back **one** released or mistakenly deleted Pokémon by reviving
its row, without restoring a whole save. That is a new admin action, not
part of these tickets.

### §7.2 Option V: row history

Every write of a row is kept as a version, and a restore reads the rows as
they stood at a `seq`. Snapshots and history drop their roster copy. At
~8,000 pushes a day with ~3 changed entries each, that is ~9 million
versions a year, an "as of" read for every admin restore, and every restore
screen rewritten. Recommended against until the snapshots' size is a
problem; it can be added later without changing §3.

## §8 What the migration needs

### §8.1 One schema migration

One MikroORM migration, written from the entities of §2.1 by the ticket
that adds them (`migration:create`), title tagged `[MIGRATION REQUIRED]` as
api-time's migrations are:

- `create sequence pmd_roster_seq`;
- `pmd_roster_entry` with its primary key, the unique
  `(user_id, slot, generation, seq)` and the `(user_id, id)` index, and the
  foreign key to `user` with `on delete cascade`;
- `pmd_roster_slot` with its primary key and foreign key.

**No data migration.** Nothing is copied when it runs. At ~114,000 rows
the table would be small either way (~36 MB of entry JSON, about 60 to
80 MB with indexes), but a bulk copy would race the pushes landing while it
runs, and the lazy path below has no race.

**It merges only with the owner's go-ahead** (§9 step 3), as an
OWNER_REQUIRED gate raised by that ticket. Running it against production is
a deploy, which is the owner's too.

### §8.2 Rows made on first use

The first `PUT`, `PATCH`, roster read or admin write that touches a slot with
no `pmd_roster_slot` row makes the slot's rows from the stored blob's roster
for that slot, in that request's transaction and under the save row's lock:
one `INSERT … SELECT` over `jsonb_array_elements`, at most 1,000 rows. Then
it writes the `pmd_roster_slot` row with the slot's generation.

- **"Sealed" comes from the register.** An entry whose id is an active,
  roster-held register row of this account is sealed; an entry flagged
  `registered` with no such row is stored as it is and counted for the
  existing `registered-without-register-row` admin signal
  (`admin-signals/rules/`). Nothing is minted for it. This is the record's
  two slots with ~1,600 seals and 18 rows.
- A slot whose blob has no roster gets a `pmd_roster_slot` row and no rows.
- A slot nobody plays never gets rows, and costs nothing.

### §8.3 The sweep

A worker `@Cron` beside `SaveSnapshotSweepService` (03:45 New York time,
`save-snapshots/save-snapshot-sweep.service.ts`) deletes the rows of
**superseded generations** older than `SAVE_SNAPSHOT_RETENTION.days` (14):
by then the admin write that superseded them has its own snapshot of the
slot as it stood. **Tombstones of a slot's current generation are never
swept** (§1, §3.3). If one day they must be, the same sweep raises the
slot's `floor_seq`, and §3.3's 410 sends any device older than the floor
back to a full read.

## §9 Deploy order

Each step ships and can be rolled back on its own, and none needs the next.

| # | Step | Where | What it switches on | Rolled back |
|---|---|---|---|---|
| 1 | **Contract** | pmd-contracts | Schemas for rows, the change batch and its outcomes, the pull page, `SaveResponse.rosterRows`, `GetSaveQuery.rows`, `PutSaveRequest.rosterRows`, the error codes, `ROSTER_ROWS` limits, `clampRosterEntry`. `PutSaveRequest`'s `roster` becomes optional here, for step 8. | Nothing uses it yet |
| 2 | **Server rows** | api-time | `PmdRosterEntry`, `PmdRosterSlot`, a `RosterRowsService` (apply a batch, read a page, make a slot's rows, write a generation) and the two routes, behind `PMD_ROSTER_ROWS` off. Integration specs. | Dark |
| 3 | **Migration** | api-time | §8.1, after the owner's go-ahead | Tables unused |
| 4 | **Server adapter** | api-time | `PMD_ROSTER_ROWS` on: `PUT` writes rows (§5.1), `GET` builds from rows (§5.2), admin writes and resets write generations (§4.3), the departure routes write tombstones (§3.4), `rosterRows` advertised. **The stored blob still carries `roster`**, kept in step with the rows. | Flag off: the blob is still whole |
| 5 | **Server readers** | api-time | Every reader in §10's R-5 row reads rows. History and snapshots embed rows (§7.1). After a week of step 4 with the agreement signal at zero, the stored blob stops carrying `roster`. | Before the strip, free; after it, roll back to step 4's build, which builds `roster` from rows |
| 6 | **Client push** | pmd-online | §6.1's push, the first-start `PUT`, the `rosterRows: 'push'` marker. The `PUT` still carries `roster`. | The `PUT` still carries everything |
| 7 | **Client pull** | pmd-online | §6.1's pull, §6.3's restore, tombstones in place of `awayIn*` | Step 6's build |
| 8 | **Client stops sending `roster`** | pmd-online | The `PUT` leaves `roster` out when the last answer carried `rosterRows` (§5.3). `save-size.spec.ts`'s worst case is measured without it. | Step 7's build |

From step 8 on, the cap is no longer a size limit (doc 93 §6): the `PUT`
body, its parse and its history no longer grow with the roster.

## §10 Tickets

Proposed as the children of #7237, in §9's order. Their own ids could not be
read where this was written (the board's API needs an admin session, and
#7237 is not a GitHub issue), so each Open items bullet below carries
#7237 until its ticket writes its own id over it.

Every api-time path below was checked against `origin/main` at `308db357`.

| Ticket | Step | Touches | Done when |
|---|---|---|---|
| **R-1** Contract | 1 | `libs/pmd-shared/pmd-contracts/src/http/pmd-save/`, `save-schema.ts`, `save-scan.ts` (`clampRosterEntry` out of `clampImpossibleSave`), `paging.ts` | Schemas and routes typed; `clampImpossibleSave` gives the same result through `clampRosterEntry` (spec over today's fixtures) |
| **R-2** Server rows | 2 | api-time `src/entities/pmd/pmd-roster-entry.entity.ts` and `pmd-roster-slot.entity.ts` (new), `src/app-modules/pmd/roster-rows/` (new), `pmd.controller.ts`, `src/app/throttlers.ts` | §3 and §8.2 under integration specs, behind the flag. "A migration will be required; this ticket does not write it." |
| **R-3** Migration | 3 | api-time `src/migrations/` and `.snapshot-tahatime_dev.json` | §8.1; merged only after the owner's go-ahead |
| **R-4** Server adapter | 4 | api-time `src/app-modules/pmd/pmd.service.ts` (`putSave` :899, `writeSave` :1211, `getSave` :663, `replaceSaveAsAdmin` :1282, `adminImportOf` :1342, `resetSaveSlot` :1383, `clearSaveSlot` :1466, `releasePokemon` :3286, `exportSave` :1423), `account-reset.ts` (`rosterIdsOf` :124), `market/vault.service.ts`, `gifts/gifts.service.ts`, `transfer/brobot-transfer.service.ts` (:278), `minecraft/travel/minecraft-travel.service.ts` (:779), `admin-signals/rules/` (the agreement signal) | An old client's `PUT` and `GET` round-trip a roster unchanged through rows; every departure leaves a tombstone; an admin restore writes a new generation |
| **R-5** Server readers | 5 | api-time `pmd.service.ts` (`LEADER_PATH` :221 and `cardFieldsOf` :3468), `world/world-card.service.ts` (`TOWN_LOOK_PATH` :33), `save-progress.ts` (:45, :78), `save-scan/save-scan-figures.ts` (:63), `save-scan/save-scan.service.ts`, `save-headroom/save-headroom.fields.ts` (:85), `save-review/save-headroom.ts`, `save-snapshots/save-snapshots.ts` (:104, :183), `save-history.ts` (`ROTATE_HISTORY_SQL` :326), `save-signing/save-signing.service.ts` (:75, :85), `save-editor/save-editor.service.ts` (`rollbackVerified` :180), `admin-players/admin-players.decoder.ts` (:224, :259), `admin-signals/signal-facts.ts` (:225), `admin-support/admin-action.mapper.ts` (:126) | No reader reads `blob->'roster'`; the stored blob drops it |
| **R-6** Client push | 6 | pmd-online `src/app/core/services/sync/` (`sync.service.ts`, `save-owner.ts`), `src/app/core/services/database/` | §6.1's push; first start after a full `PUT`; a `cap` refusal shown |
| **R-7** Client pull and restore | 7 | pmd-online `sync/`, `save/save.service.ts` (`importBlob` :3816), `database/` | §6.3, with a spec that a restore under live replication pushes no deletion |
| **R-8** Client stops sending `roster` | 8 | pmd-online `sync/sync.service.ts` (`buildSaveBlob` :894 and the `PUT`), `save-size.spec.ts` | §5.3's fallback holds in a spec |
| **R-9** Generation sweep | after 4 | api-time `src/app-modules/pmd/roster-rows/`, `save-snapshots/save-snapshot-sweep.service.ts` | §8.3 |

**Paths corrected on the way.**

- The production figures are
  `records/fleet/2026-12-20-roster-rows-measurement.md`, not
  `records/pmd-online/audit/2026-12-20-roster-prod-numbers.md`.
- The register entity is `src/entities/pmd/pmd-registered-pokemon.entity.ts`;
  `registry-mirror.ts`, `save-history.ts` and `admin-signals/` are under
  `src/app-modules/pmd/`. The migration snapshot is
  `src/migrations/.snapshot-tahatime_dev.json`, the only one there.
- Doc 93's line numbers have moved at `308db357`: the mint counts are
  `acquisition.service.ts:451`, `gifts.service.ts:512` and
  `pmd.service.ts:3183` (doc 93: 450, 510, 3182); `vaultPokemonRows` is
  counted at `market/vault.service.ts:472` (doc 93: 470); `registry-read` is
  `throttlers.ts:220` and `registry-release` `:208` (doc 93: 212 and
  194-208). `reconcileRegister` (:1607) and `attestation` (:3362) are where
  doc 93 put them.
- Route paths come from the contracts (pmd-contracts `http/pmd-save/routes.ts`
  and `http/pmd-register/routes.ts`; the admin ones from the superproject's
  `libs/contracts/src/http/admin-pmd/routes.ts`): `GET`/`PUT /pmd/save`,
  `POST /pmd/save/reset`, `POST /pmd/save/export`, `GET /pmd/registry`,
  `GET`/`POST /pmd/registry/attestation`,
  `POST /pmd/registry/{id}/release`,
  `POST /admin/pmd/players/{userId}/save/restore`,
  `…/snapshots/{snapshotId}/restore`, `…/save/import`,
  `…/save/rollback-verified`, `…/save/edit`, `…/save/clear-items`,
  `…/save/reset` and `POST /admin/pmd/actions/{actionId}/undo`.

## §11 The owner's decisions

**2026-12-21, on #7237 (the approval gate this doc ended with):**

> Approved with S (§4.1): per Pokémon the server's row wins, the losing
> change is kept in a snapshot. … Migrations in later tickets still wait for
> the owner.

So:

- **The conflict rule is §4.1's.** A change made against a version of a
  Pokémon's row that is no longer current is not applied; the device adopts
  the server's row. §4.2 (last writer wins on a client revision) is not
  built.
- **The losing change is kept in a snapshot**: the slot's `superseded`
  snapshot (`snapshotSuperseded`), as §4.1 describes, so an operator can put
  it back. Nothing a device sends is dropped without a copy.
- **The rest of the design stands as written**, its **(decided)** choices
  included: the new table (§2.1), `baseHash` as the conflict token (§3.1),
  RxDB's replication plugin with no local schema bump (§6.1), full roster
  copies in history (§7.1), the deploy order (§9) and tickets R-1 to R-9
  (§10).
- **The migration still waits for the owner.** Approving this doc is not
  the go-ahead for R-3 (§8.1): that ticket raises its own owner gate before
  its migration merges, and running it in production is the owner's too.

## §12 The client's push as built (R-6, 2026-12-22)

`src/app/core/services/sync/roster-rows/`: `RosterRowsService` decides when
the push runs, `roster-rows-replication.ts` is the push, in a chunk of its
own. `SyncService` reaches it through the `ROSTER_ROWS_SYNC` seam, which does
nothing without `provideRosterRows()`. The route is the contract's
`POST /pmd/roster/changes` (§3.1 calls it `PATCH /pmd/roster`). Where the
build says more than §6, or something else:

- **A PUT is marked `rosterRows: 'push'` only when the rows are up to date.**
  A save PUT first sends what waits, for at most
  `BALANCE.rosterRows.putWaitMs`. When that does not get through, the PUT goes
  unmarked, the server makes the rows from its roster (§5.1), and the push
  starts over from that PUT. A marked PUT over rows that are behind would be a
  save whose newest Pokémon no backup holds, since `GET` builds the roster
  from the rows (§5.2). A fork ("Keep this device's save") is never marked.
- **The first start sends nothing** when both sides are alike: the entries
  the PUT or the `GET` agreed on are recorded as the server's, instead of
  being sent to be answered `unchanged`. After a `GET`, an entry that differs
  is sent with no base, so the server's newer row wins.
- **A replaced save starts a new run** (§6.3's danger, which R-6 already
  meets because a restore still wipes documents until R-7). The slot's record
  (`pmd.sync.rosterRows`) is removed before the first document is, in every
  tab, each send asks for it again, and a delete of a Pokémon the new run
  never saw is not sent.
- **No leader election.** Each tab pushes over the same bookkeeping, and the
  server answers a change it already has `unchanged`. A leader frozen in the
  background would hold every row back.
- **`roster.foreign` leaves the Pokémon on the device.** The contract says to
  drop it. A PUT that meets the same Pokémon leaves it and tells the player
  how to reach support (owner, 2026-12-19), and until R-7 both run side by
  side. It is kept with no row, as one over the cap is.
- **The rows tell the player about a `foreign` Pokémon** (2026-12-29). A
  marked PUT's roster is not reconciled, so its answer never carries
  `registeredToAnotherAccount`, and the line about it went away once the
  rows ran. The record now keeps which unbacked ids are `foreign`, and
  `SyncService.tellForeignRows` raises the same line from them, after a
  marked PUT and whenever a row answer or a pulled tombstone changes them.
  `roster.foreign` also names a Pokémon the account's other save slot holds,
  which a PUT's count leaves out, so that slot's save is read once
  (`GET /pmd/save?slot=`) and those are left out here too. With no answer
  about it, nothing is said until the next push. The rows cannot tell a
  Pokémon this account released, listed or put in the Post Vault and an old
  save brought back: it is `foreign` too, and is counted. A record from
  before the reason was kept, with an unbacked id in it, starts over once.
- **A marked PUT leaves out what has no row** (2026-12-28). A roster that is
  not the rows' is not stored as sent (the server logs a disagreement and
  stores the rows, in their order), so the hash the client named its save by
  never matched, and the world ticket and the Daily Descent's team check
  refused it for good. That was a slot holding Pokémon the account's other
  slot has. The client now takes the save an unmarked PUT's answer carries
  (`blob`, there only when it is not the one sent) for the stored one, for the
  ticket and for the push's start, so those Pokémon are weighed, refused and
  recorded as unbacked instead of counted as stored. The `as-stored` in
  `ROSTER_WIRE` starts each older record over once, which mends the devices
  already in that state. They stay on the device, as above. Settings, Load
  save file, no longer brings them in: it warns, and leaves them out
  (`SaveSlotsService.heldByOtherSlot`).
- **Adopted rows can break the party's slots** (each row brings its own
  `partySlot`), so `SaveService.settlePartySlots` leaves one Pokémon a slot
  and always a leader.
- **A field the contract learns later starts the push over** (`ROSTER_WIRE` in
  the record), since the device has it, the rows do not, and no Pokémon
  changed to say so. Move links and switched-off IQ skills were the first.
  A server entry without one of them says nothing about it, so the device
  keeps its own (`withRosterLocal`) and writes it over the server's row
  (`fillChange`); an entry that has it wins, all links off and an empty list
  included. An older build's change to a row leaves both out, and the next
  pull here puts them back.
- **Nothing is sent during floor play** or from a hidden page, except with a
  PUT. Otherwise a batch waits `settleMs` for company, and `gapMs` after the
  one before it.

## §13 The client's pull and restore as built (R-7, 2026-12-24)

`roster-rows-read.ts` reads pages (`GET /pmd/roster`), for both of its users:
the restore (`RosterRowsService.readRoster`) and the incremental pull
(`RosterRowsReplication.pull`). Where the build says more than §6, or
something else:

- **The whole roster is read before anything on the device is touched**, not
  into the emptied collection (§6.3 steps 2 to 4). `GET /pmd/save?rows=true`
  brings the save without its roster, `readRoster` reads every page after it,
  and only then does the reconcile weigh the save, ask about it or restore it.
  A page with no answer makes the whole pull "no answer", which pushes and
  replaces nothing. So every path that takes a server save (a new install, a
  superseded slot, a reset elsewhere, a slot switch's page load, another
  account's sign-in, the recovery screen) reads the roster the same way, and
  `sync/save-owner.ts`'s rules did not change. No collection storage is
  removed: §12's record already keeps a wipe from being pushed.
- **The first read of a page is from 0; later ones ask only for what came
  after** the copy in memory. A checkpoint older than a minute reads the save
  again, and at the cap that was ten pages each time. Another account or
  generation, a `seq` that went back, or a 410 reads from 0.
- **`importBlob` writes the roster as one bulk remove and one bulk insert.**
  The pull's checkpoint for the new run is where the restore read to, so
  nothing restored is read again or pushed back.
- **The incremental pull is RxDB's downstream** beside the push. It runs when
  a save PUT's or a reconcile's answer names a higher `seq` than this device
  has read, and when the page is looked at again (at most every `gapMs`);
  never during floor play or from a hidden page. No answer means nothing was
  pulled, and the push does not wait on it. A Pokémon with a change here that
  is not up yet is left to the push, where the server's row wins (§4.1).
- **A tombstone takes the Pokémon off through the save** (`dropAwayElsewhere`),
  which fills the leader's slot and never removes the hero or the partner. A
  `foreign` one leaves it, as §12 does. A read that a push of this device's
  crossed is read again, so a Pokémon that just came home is not taken for the
  one that had left. The delete this makes is never sent.
- **Pulled rows are not unsent play.** The sync stamp takes them in
  (`SyncService.rosterPulling`); otherwise a page nobody played on would find
  its save changed and PUT its older bag over the other device's.
- **Pulled rows are written under the save barrier** (`withSaveMutation`), so
  a restore waits for them and they never land in the save that replaced
  theirs.
- **A 410 on the incremental pull reads from 0 in place** rather than into an
  emptied roster, so a recruit that is not up yet survives. What the server
  had and no longer answers with goes, except a sealed Pokémon: the register
  still knows it, and the server is asked with its next change.
- **`save.superseded` on a row route starts the reconcile at once**, rather
  than waiting for the next PUT to be refused; during floor play it waits for
  the run's exit PUT. Told once a generation.
- **A server whose rows this build cannot read** (a 404, a body that does not
  parse) is asked for the whole save until the page reloads.
- **No new line for the player.** The title already waits on the pull
  ("Loading your save…"), and nothing changes on the device before it is done.

## §14 The save without its roster as built (R-8, 2026-12-24)

A save PUT whose rows are up to date goes out with `rosterRows: 'held'` and
`roster: []`. At 1,000 typical Pokémon that is 438,108 bytes down to 511 for a
save with nothing else in it, and the one Pokémon that changed is a row batch
of 644 (`sync.roster-rows.spec.ts` measures it). Where the build says more
than §5.3 and §9, or something else:

- **`held` and "up to date" are one question.** §12's marker rule stands: the
  rows are flushed first, and a PUT whose rows did not get through within
  `putWaitMs` carries the roster, unmarked. So does a fork, and every PUT to a
  server that does not advertise rows. Nothing has to be switched on: the
  client follows the server's last answer.
- **A server that stops keeping rows between two answers** (a rollback, a
  deploy half out) takes one `held` PUT for a save with no team. Its answer
  does not say `rosterRows`, and the client sends the save again at once, whole
  (`SyncService.putWhole`).
- **No answer to a `held` PUT is read as a save with a roster.** A 409 leaves
  the roster out as the PUT did, so the save it offers is read again with its
  rows. A save stored clamped (money, a bag row) is adopted with the roster on
  this device, the Pokémon with no row included.
- **The roster's own handling moved to the rows (decided).** `awayInBrobot`,
  `awayInMinecraft` and `registeredToAnotherAccount` are read only from the
  answer to a PUT that carried the roster. They were not removed: that PUT is
  the fallback above, and without them it could leave one Pokémon in two games.
  From the rows come the tombstone (§13), the values the server clamped in
  one Pokémon, told by the same "some values were corrected" notice, and the
  line for a Pokémon registered to another account (§12, `tellForeignRows`).
- **The size refusal does not count the roster.** A roster over its cap no
  longer stops the save: the Pokémon over it have no row, and the banner says
  how many (`rowsFullOne`, `rowsFullMany`). When the rest of the save is too
  large, the banner says the Pokémon are still backed up (`tooLargeTeamKept`).
- **The attestation is asked for again after a row push that changed a sealed
  Pokémon** (`SavePushedEvents.listenMirror`), as after each PUT.
- **A world ticket names the save by the server's hash.** `saveBlobHash` minds
  the roster's order, and the server lists the rows by when they were made,
  which the device does not know. The PUT's answer has the hash already: its
  `verifiedBase` stamp is signed over the save as stored. So a ticket's PUT is
  `held` as any other, and so is a Daily Descent's. Only a server that signs no
  stamp is sent the roster once more, marked `push`, which it stores in the
  device's order.

## Open items

- #7237 done: R-1, the contract (§9 step 1).
- #7237 done: R-2, the server's rows and their two routes (§9 step 2), merged in api-time; with no flag, a server that has them keeps them.
- #7237 done: R-3, the migration (§8.1), merged in api-time.
- #7237 done: api-time with R-2 to R-5, and its migration, deployed on 2026-12-27.
- #7237 done: R-4, the server adapter (§5, §4.3, §3.4), merged in api-time.
- #7237 done: R-5, the server readers (§7.1), merged in api-time.
- #7237 The rest of R-5: the stored blob still carries a copy of `roster`, kept in step with the rows, until the agreement signal has been at zero for a week (§9 step 5).
- #7237 done: R-6, the client's push (§6.1), as built in §12.
- #7237 done: R-7, the client's pull and the restore without a replicated wipe (§6.3), as built in §13.
- #7237 done: R-8, the client stops sending `roster` (§5.3), as built in §14.
- #7237 `save-size.spec.ts` in pmd-contracts still measures the worst PUT with its roster, which the fallback of §14 can send; a second figure without it is the one a checkpoint sends.
- #7237 done: R-9, the generation sweep (§8.3), merged in api-time.
- #7237 The attestation, paged or naming a digest of the roster rows, so neither it nor a Dojo seal (`MAX_SEAL_ATTESTATION_B64`, pmd-online `src/app/features/multiplayer/lib/protocol.ts:300`) grows with the register. Proposed from this doc's pull request as an idea; its own id goes here once filed.
- #7237 Raising the cap is a product decision for the owner, not part of this design: once §9 step 8 ships, `REGISTER_CONFIG.rosterCap` no longer bounds a size, but `MARKET_CONFIG.vaultPokemonRows` (`market.ts:78`) and `MAX_SEAL_ATTESTATION_B64` move with it and are decided in the same change.
