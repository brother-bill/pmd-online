# 93. The 1,000 roster cap: what raising it breaks, what the roster weighs, and the way past it

_Provenance: **an investigation, for the owner to choose a path from**
(fleet job 10507, 2026-12-19). Trigger: Sentry TAHATIME-PROD-A3, the
`SaveHeadroomService` daily check (#6928) on 2026-12-18 at 09:10Z, which
found 1 save AT `REGISTER_CONFIG.rosterCap` (1,000), and 2 saves at 800
or above, that one included. The owner's brief (2026-12-19): investigate first and change no cap,
because "if we increase the cap, we would be pushing the issue down the
road". **Nothing is built and no number is changed.** The code was read at
pmd-online `5517796b9`, pmd-contracts `e8d574b` and api-time `72f7a747`.
The production numbers come from the headroom check's own Sentry events and
from figures already recorded in the contracts. This job could not reach the
read-only production database (no `prod-ro.env` in its container), so §1.3
gives the two queries that fill in the rest of the distribution. Choices the
brief left open are marked **(decided)**, and the owner can overrule any of
them._

## §0 In one screen

- **Production (2026-12-18).** 5,342 saves. Roster length p99 is **287**,
  the max is **1,000** (one save), and one more is between 800 and 999. The
  max was 860 on 2026-12-16 (`register.ts`), so that player recruited about
  140 in two days and then hit the wall.
- **Weight.** A typical registered roster entry is **~408 bytes** of JSON
  (~79 B gzipped). The worst honest entry is **~890 B**, plus ~69 B for its
  accessory setting in `profile.settings`. At 1,000 that is **~0.41 MB
  typical and ~0.96 MB worst**, roughly half to two thirds of the whole
  save (worst honest PUT: 1,757,426 B, 51% of it roster).
- **The roster goes over the wire whole, all the time.** Every cloud
  checkpoint is a full-save `PUT` (at most one per 5 minutes from the hub,
  one per minute after a purchase, plus one at every run end, Rest, Dojo
  bout, slot switch, and before *each* Pokémon sent to brobot or
  Minecraft). The server parses the entire body with zod, re-hashes every
  registered entry, rewrites the whole jsonb row, and keeps up to ten
  bodies per row. The signed battle attestation lists every registered
  Pokémon and is fetched, cached in the save, and sent peer to peer. §4 has
  the table.
- **What raising the cap breaks, in the order it breaks.** §3 has the full
  list.
  1. **~800 registered Pokémon (below today's cap).** The cached
     attestation in `townRecords` outgrows `townRecordsBytes` (256 KiB).
     From then on every cloud push is refused whole.
  2. **1,000.** The Trade Post's own `vaultPokemonRows` (1,000) blocks
     market buys and parcels.
  3. **~1,354.** `save-size.spec.ts`'s 2x headroom fails.
  4. **~3,540.** A worst-case save meets the 4 MiB body ceiling (413).
  5. **~4,032.** Accessory settings meet `recordEntriesMax` (4,096).
  Separately, two per-Pokémon records are never pruned when a Pokémon is
  freed (`accessories:<id>`, `camp.asked.<id>`). So freeing and recruiting
  at the cap grows them toward the same 4,096 bound, whatever the cap is.
- **What the player at the cap sees today.** Most acquisition points refuse
  with a keyed line that names the remedy. But three paths **lose the
  Pokémon for good**: a wild recruit (a shiny too), a shiny boss guardian,
  and every pond catch once 500 are stored. Three paths **skip the check**
  and can push the roster past 1,000, which stops cloud backup with a
  message that does not say why: a Trade Post withdrawal, a quiz retake,
  and a gift accept's recovery. Nothing warns before the cap, and the count
  shows only on the team desk.
- **The way forward (§6).** The cap problem goes away for good only when
  the roster stops being one array inside one blob that crosses the wire
  whole. Recommended (**decided**, for the owner to confirm):
  - **Now:** the at-cap fixes in §5.3, which are small and needed whatever
    path is chosen, and a fix for the attestation riding in the save (§6,
    option A0), which is a real bug below today's cap.
  - **Then:** option C, the roster as server rows with per-entry deltas. It
    builds on the register table that already exists for sealed Pokémon.
  - The cheaper options (compaction, compression, deltas on the blob) buy
    two to five times the room, and each of them is "pushing the issue down
    the road" in the owner's words.

## §1 Production today

### §1.1 The headroom report

From the TAHATIME-PROD-A3 event (`extra.report`, 2026-12-18 09:10Z,
`worker-us`):

| Figure | Value |
|---|---|
| saves read (each slot of each `pmd_save` row) | 5,342 |
| roster length p99 | 287 |
| roster length max | 1,000 |
| saves at the bound (1,000) | 1 |
| saves at 80% or more (800+) | 2, the one at 1,000 included (`near` counts every save at or over 800, `save-headroom.read.ts:71`) |

The companion event TAHATIME-PROD-A4, from the same run, is `missions`: 2
saves at `missionsMax` (256) and 6 at 80% or more. It is a different list
(#6926).

Recorded earlier in the contracts: the largest roster was **860** on
2026-12-16 (`REGISTER_CONFIG.rosterCap`'s comment, `register.ts`), and the
largest whole save was **~0.6 MB** that day (`SAVE_LIMITS.maxBodyBytes`'s
comment). So the save at 1,000 grew by about 140 Pokémon in two days.

### §1.2 What is not known yet

Without the database this job cannot give p50/p90 roster length, roster
bytes per save, or how many of a big roster's entries are sealed
(registered). The last one matters for §3.1. The headroom check stores max
and p99 only. The two queries below fill the gap. Both are read-only.

### §1.3 The queries

The cheap one reads the per-slot figures `saveScan.afterUpload` already
writes on every push (`pmd_save_figures`, filled since migration
`Migration20261209202236`):

```sql
SELECT count(*) AS slots,
  percentile_disc(0.5) WITHIN GROUP (ORDER BY roster_size)      AS roster_p50,
  percentile_disc(0.9) WITHIN GROUP (ORDER BY roster_size)      AS roster_p90,
  percentile_disc(0.99) WITHIN GROUP (ORDER BY roster_size)     AS roster_p99,
  max(roster_size)                                              AS roster_max,
  percentile_disc(0.9) WITHIN GROUP (ORDER BY registered_count) AS registered_p90,
  max(registered_count)                                         AS registered_max,
  count(*) FILTER (WHERE registered_count >= 600)               AS slots_registered_600_plus
FROM pmd_save_figures;
```

The full one measures bytes from the blob. It detoasts every row, so run it
inside a read-only transaction with `SET LOCAL statement_timeout = '120s'`.
The jsonb text has a space after every `:` and `,`, so it reads a few
percent over `JSON.stringify`.

```sql
WITH live AS (
  SELECT s.user_id, s.blob
  FROM pmd_save s JOIN "user" u ON u.id = s.user_id
  WHERE u.deleted_at IS NULL AND jsonb_typeof(s.blob) = 'object' AND s.blob <> '{}'::jsonb
), slot_saves AS (
  SELECT user_id, blob AS save FROM live
  UNION ALL
  SELECT l.user_id, p.value
  FROM live l
  CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(l.blob->'slots') = 'object'
                                     THEN l.blob->'slots' ELSE '{}'::jsonb END) p
  WHERE jsonb_typeof(p.value) = 'object'
), m AS (
  SELECT
    CASE WHEN jsonb_typeof(save->'roster') = 'array' THEN jsonb_array_length(save->'roster') ELSE 0 END AS roster_len,
    coalesce(octet_length((save->'roster')::text), 0)          AS roster_bytes,
    coalesce(octet_length((save->'townRecords')::text), 0)     AS town_bytes,
    octet_length((save - 'slots')::text)                       AS save_bytes
  FROM slot_saves
)
SELECT count(*) AS slots,
  percentile_disc(0.5) WITHIN GROUP (ORDER BY roster_len)   AS roster_len_p50,
  percentile_disc(0.9) WITHIN GROUP (ORDER BY roster_len)   AS roster_len_p90,
  max(roster_len)                                           AS roster_len_max,
  percentile_disc(0.5) WITHIN GROUP (ORDER BY roster_bytes) AS roster_bytes_p50,
  percentile_disc(0.9) WITHIN GROUP (ORDER BY roster_bytes) AS roster_bytes_p90,
  max(roster_bytes)                                         AS roster_bytes_max,
  round(sum(roster_bytes)::numeric / nullif(sum(roster_len), 0)) AS bytes_per_pokemon,
  round(100.0 * sum(roster_bytes) / nullif(sum(save_bytes), 0), 1) AS roster_share_pct,
  percentile_disc(0.9) WITHIN GROUP (ORDER BY save_bytes)   AS save_bytes_p90,
  max(save_bytes)                                           AS save_bytes_max,
  max(town_bytes)                                           AS town_records_bytes_max
FROM m;
```

## §2 What the roster weighs

### §2.1 One entry

Measured on 2026-12-19 with `JSON.stringify`, which is what the body parser
and `serializedSaveBytes` count. The gzip figures use random uuids and
spread timestamps, so they are not flattered by repetition.

| Entry | Bytes | gzip, 1,000 of them |
|---|---|---|
| Lean: unsealed, two moves, no optional fields | 223 | 43,811 (44 B each) |
| Typical: a sealed wild recruit, four moves and PP, gender, origin, `acquisitionKey`, `registered`, two stamps | 408 | 78,827 (79 B each) |
| Worst honest (`save-size.spec.ts`'s `rosterEntry`: every optional field, longest strings) | 890 | — |
| Its accessory setting in `profile.settings` (`accessory.<uuid>`) | ~61 to 69 | — |

The uuid `id` (36 characters), `acquisitionKey` (36) and two ISO stamps
(24 each) are ~140 of a typical entry's 408 bytes. The field names are ~150
more.

### §2.2 A whole roster

| Roster | Typical | Worst honest (with settings) | gzip, typical |
|---|---|---|---|
| 287 (prod p99) | 117 KB | 275 KB | 23 KB |
| 1,000 (the cap) | 408 KB | 959 KB | 79 KB |
| 2,000 | 815 KB | 1.92 MB | 157 KB |
| 5,000 | 2.04 MB | 4.80 MB (over the 4 MiB ceiling) | 391 KB |

### §2.3 Its share of the save

`save-size.spec.ts`'s worst honest PUT body is **1,757,426 bytes** (ceiling
4,194,304). The roster is 889,998 of it (51%), and the 1,000 accessory
settings add ~69,000 more inside `profile`. The other parts:

| Part | Bytes |
|---|---|
| missions | 267,865 |
| storage | 157,379 |
| home | 150,772 |
| profile, with the settings | 148,990 |
| townRecords | 87,420 |
| suspendedRuns | 27,944 |
| progress | 23,906 |
| bag | 2,959 |

For a real save, an estimate until the §1.3 query runs: production's largest
save was ~0.6 MB with an 860 roster, and 860 typical entries are ~351 KB.
So the roster is **about 55 to 65%** of a big real save.

### §2.4 Copies kept on the server

One `pmd_save` row holds the live `blob` (jsonb, each parked slot inside it
under `slots`) and `previous_blob`: up to `SAVE_HISTORY_SLOTS` (3) recent
bodies per slot plus one kept "most progress" body, at most
`SAVE_ROW_MAX_BODIES` = 10 bodies a row (`save-history.ts`). Beside it are
`pmd_save_snapshot` (14 days, up to 150 a slot) and `pmd_verified_save`.
Postgres TOAST compresses each with pglz (a 197 KB save stored as 39 KB in
`save-snapshots/README.md`'s measurement). So every byte of roster is kept
several times over, and the copies grow with the cap.

## §3 What raising the cap breaks

Everything keyed on the cap, or sized from it, in the order a growing roster
meets it.

### §3.1 Already broken below the cap: the attestation inside the save

The signed battle attestation (doc 28 §5, doc 62) lists **every active
register row with holder `roster`**, unpaged (`PmdService.attestation`,
api-time `pmd.service.ts:3362`). The client caches the signed response in
`pmdTownRecords.attestation` (`RegistryService`, `registry.service.ts:1616`).
`SyncService.buildSaveBlob` then sends the whole town-records doc as the
save's `townRecords`, which the contract caps at `townRecordsBytes`, 256 KiB
(`save-schema.ts:162`).

Measured: one attested row is ~236 B of canonical JSON, and ~315 B once it
is base64 inside the stored doc. The attestation alone passes 262,144 bytes
at **~830 sealed Pokémon**, and sooner with the rest of the town records
(tickets, muted peers, pending releases, standings):

| Sealed Pokémon in the roster | Stored attestation |
|---|---|
| 500 | 157,991 B |
| 700 | 221,027 B |
| 800 | 252,535 B |
| 900 | 284,047 B (over) |
| 1,000 | 315,567 B (over) |

Past that point `PmdSaveBlobSchema` refuses the whole save, on the device
before the PUT and on the server. Cloud backup stops, and the player gets
`transfer.sync.tooLarge` ("Your save has grown too big to back up…") once a
session. Nothing in it points at the attestation.

Today's stored saves have not tripped it: Sentry holds no
`townRecords.bytes` headroom event in the last 30 days, so no stored save's
town records were over 80% (209,715 B). But a refused save is never stored, so the check cannot see a
save that already went over. The PMD-ONLINE-CV events
(`sync/save-too-large`, 117 events) carry no field name, so they cannot say
whether any of them is this. A player recruiting sealed wild Pokémon at the
acquisition protocol's 8 a day reaches 800 in about 100 game days.

Two more things make it worse. The attestation is refetched after every
PUT that lands, so the copy in the save is always the full current list. And
`save-size.spec.ts`'s `fullTownRecords()` has no `attestation`, so the
measured worst case leaves it out.

**Raising the cap makes this certain for every large collector. It is the
first thing to fix whatever path is chosen (§6, option A0).**

Fixed by A0 (2026-12-21): the cached attestation stays in the device's
`pmdTownRecords` and is left out of the save's `townRecords`
(`townRecordsForSave`), so a new device, or this one after a restore, asks
api-time for its own.

### §3.2 Everything keyed on the number

| What | Where | Breaks at | What breaks |
|---|---|---|---|
| The save's roster bound | `PmdSaveBlobSchema.roster.max(REGISTER_CONFIG.rosterCap)`, `save-schema.ts:568` | the cap | Nothing, by design: it moves with the constant. One past it refuses the whole save (§5.2). |
| Client acquisition checks | `SaveService.canAddToRoster`, `BALANCE.rosterCap`, `balance.config.ts:6520`, held equal to the contract by `save-list-keepers.spec.ts` | the cap | Moves with the constant. |
| Server mint checks: redeem, gift accept, Egg hatch | `count(user, status 'active')`, every holder (`acquisition.service.ts:450`, `gifts.service.ts:510`, `pmd.service.ts:3182`) | the cap | Moves with the constant. It counts **sealed** rows in **every** holder (vault, listing, brobot, Minecraft), while the client counts every local entry, sealed or not. Same number, two different counts. |
| Trade Post Pokémon capacity | `MARKET_CONFIG.vaultPokemonRows: 1_000` (`market.ts:78`), counted over holders `vault` + `roster` (`vault.service.ts:470`) | **1,000** | A separate constant that equals the cap by coincidence. Raising `rosterCap` alone leaves market buys and parcel receipts refused (`cap-reached`) for anyone holding 1,000 sealed Pokémon or more. |
| Measured body headroom | `save-size.spec.ts`: worst PUT × 2 ≤ `maxBodyBytes` | **~1,354** | Each extra Pokémon adds ~959 B to the worst case. The spec goes red, which is the point: the ceiling then has to rise too. |
| The body ceiling | `SAVE_LIMITS.maxBodyBytes` (4 MiB), api-time `save-body-limit.ts` | **~3,540** worst case, ~9,000 typical | 413 `save.tooLarge`, and cloud backup stops. |
| Per-Pokémon settings | `profile.settings` is a `boundedRecord`, `recordEntriesMax` 4,096; one accessory key a Pokémon plus ~64 settings | **~4,032** | The profile fails to parse, so the whole save is refused. |
| …and they are never pruned | `accessories:<rosterId>` in `profile.settings` (`AppearanceService`) and `camp.asked.<rosterId>` in `profile.storyFlags` (`camp-housing.ts:56`, written at `save.service.ts:2174`) are keyed by roster id, and `removeFromRoster` (`save.service.ts:1425`) deletes neither | 4,096 Pokémon **ever** dressed, or ever asked for a camp home | Each record grows with every Pokémon a player has had, not with the roster. So a player at the cap who frees and recruits keeps growing both until the whole save is refused. The keeper the contract names for `settings` ("one accessory key per Pokémon, so `rosterCap`") does not hold. |
| Seal attestation ceiling on the wire | `MAX_SEAL_ATTESTATION_B64` (`protocol.ts:301`) = 4·⌈(1,024 + `rosterCap` × 548) / 3⌉ ≈ 732 KB | moves | It is sized from the cap, so it moves. A real seal at 1,000 sealed is ~316 KB of base64 per peer, sent at each seat taken and after each new attestation. |
| The attestation itself | `AttestationPayloadSchema.pokemon` has no `.max()` (`attestation.ts:95`) | — | Grows linearly; each fetch signs and returns all of it. |
| Register paging throttle | `registry-read` 120 a minute, "sized for a 1,000-row roster at fifty a page" (`throttlers.ts:212`) | ~6,000 | A full walk of the register's pages fits under it until about 6,000 rows. |
| Release throttle | `registry-release` 300 an hour, reasoned from `rosterCap` (`throttlers.ts:194-208`) | — | Freeing many Pokémon at once is held to 300 an hour. |
| Local counting | `allowSlowCount: true` in `open-save-database.ts`, justified as "a scan of at most `BALANCE.rosterCap` (1000) local documents" | — | Fine at 1,000. Every page, filter and cap-meter count is a full scan of the roster collection. |
| Whole-roster loads | `SaveService.getRoster()`: 69 call sites outside specs, including the dungeon scene (5), home residents (4) and story staging | — | Each call materializes every entry. Linear in memory and time; no hard limit. |
| Pond | `BALANCE.rosterStorageCap` 500 (storage only) | 500 | Not the roster cap. The pond refuses (and loses) catches at 500 stored, long before 1,000. |
| Server per-PUT work | `reconcileRegister` re-hashes every sealed entry (`canonicalHash`, SHA-256) and diffs it on every PUT (`pmd.service.ts:1607-1753`) | — | Linear; no hard limit. |
| Admin memory | `admin-signals.service.ts` batches 25 players because a full roster "can run to megabytes"; the player page decodes the save and its history | — | Linear; the 384 MB old space is the limit there. |
| Local browser storage | Kept account saves (`pmd.sync.parked.<id>`, `PARKED_SAVE_MAX_CHARS` = `maxBodyBytes`) and the Team Log replay's backup are whole save blobs in **localStorage**, which holds about 5M characters an origin | ~two worst saves | A third kept save, or a replay backup beside two, fails to write. The code refuses in that case and loses nothing, but the replay then cannot start. |

The local database is not a limit: RxDB holds one document per Pokémon
(`pmdRosterSchema`, `database.schema.ts:115`), so a recruit is a
one-document write whatever the roster's size.

## §4 Every payload that carries the whole roster

Sizes at 1,000. A "typical" save is ~0.41 MB of roster plus ~0.25 to
0.3 MB of the rest; the worst honest save is 1.76 MB. "Sealed" counts
registered Pokémon in the roster.

| Payload | Direction | When it runs | How often | Size at 1,000 | Whole or delta |
|---|---|---|---|---|---|
| `PUT /pmd/save` (`SyncService.putOnce`, the blob from `buildSaveBlob`) | client → api-time | Hub checkpoint (`markDirty`, 84 call sites; the team desk calls it on every refresh); 30 s after a purchase or a storage change; the page going hidden; `pushSnapshot` at every run end, Rest, Dojo bout and slot switch; before **each** Pokémon sent to brobot or Minecraft; a reconcile; before a signed export; 1 to 4 per Zosma connect (`worldTicketSave`, with one retry on `save_out_of_sync`) | At most 1 per 5 min from the hub, 1 a minute while shopping, plus one per run, bout or transfer. The server allows 30 a minute and 240 an hour. | ~0.7 MB typical, 1.76 MB worst; plus §3.1's ~316 KB attestation copy once ~800+ are sealed | **Whole save, every time.** Never a delta, never compressed (no `CompressionStream` anywhere in `src`). `pushSnapshot` does not skip an unchanged save. |
| …and what the server does with it | api-time | Every PUT | Same | — | `JSON.parse` of up to 4 MiB, `clampImpossibleSave` over the whole body, a zod parse of all of `PutSaveRequestSchema` (its `fitsIn` refines re-stringify five fields), `reconcileRegister` (SHA-256 of every sealed entry and a diff of each row), `isDeepStrictEqual` stored against incoming, a whole-jsonb write, history rotation, a possible snapshot, the save scan and its `pmd_verified_save` copy |
| `GET /pmd/save` (`pullServerSave`) | api-time → client | Boot with a remembered session, a sign-in, another tab switching accounts, a conflict | About once a session | Same as the PUT | Whole save, and `safeParse` of it on the device |
| 409 bodies on `PUT` (`save.sync.stale`, `save.superseded`, `save.freshOverProgress`) | api-time → client | A conflict, an admin replacement | Rare | Same | Whole stored save; the client then restores it whole |
| Restore (`importBlob`) | local | A cloud restore, an `adjusted` PUT answer, loading a file, a kept save coming back, the end of a Team Log replay | Occasional | — | Wipes every roster document, then **1,000 sequential inserts** (no bulk insert) |
| `POST /pmd/registry/attestation` (holder-key attestation) | api-time → client | After **every landed PUT** (`onSavePushed`), and on hub entry when the cache is older than the last push | About 1 per PUT | ~237 KB of JSON, ~316 KB base64, at 1,000 sealed | Every sealed roster Pokémon, unpaged and re-signed |
| The same attestation, cached in `pmdTownRecords.attestation` | local, then inside every PUT as `townRecords` | Each attestation that verifies | About 1 per PUT | ~316 KB at 1,000 sealed, over the 256 KiB cap (§3.1) | Whole, and a whole town-records rewrite |
| Dojo `seal` frame, `att` | peer → peer (Trystero) | Taking a seat, a fighter change, a nonce change, and **any new attestation** (so after every push while seated) | Once per peer per attestation; resent every 2 s, up to 10 times, until acked; then only `attRef` | ~316 KB per peer (`partyMaxInboundBytes` is 1 MiB; `MAX_SEAL_ATTESTATION_B64` ~732 KB) | Whole, the first time |
| `POST /pmd/save/export` | api-time → client | Settings → Download save (signed in) | By hand | Same as the PUT | Whole save, signed; the button builds the blob up to twice and may PUT first |
| localStorage copies (`save-owner.ts`): a kept account save, the guest save, the set-aside save; the Team Log replay's backup (`scene-ledger-stage.service.ts:417`) | local | An account switch, a sign-out, a conflict, a restore over a new game, a scene replay | Occasional | Same as the PUT, each one, in one ~5M-character origin budget | Whole save each |
| Admin: the player page (save and history decoded), raw save, edit, import and check, restore, rollback, clear items, fixes, undo | operator ↔ api-time | By hand | Rare | Whole save, some with its history | Whole |
| `GET /pmd/registry` (the register at Chansey's desk) | api-time → client | Opening and paging the register | Per page | 50 rows a page (100 at most) | **Paged** already: the one roster list that is not whole |

Nothing else carries a roster-sized list. Presence carries the leader and
the town look; a home snapshot carries residents by species, capped by tier
(12 KB); trades carry items and money; Zosma frames are capped at 4 KB; and
the market, gift, rescue, brobot and Minecraft calls carry one Pokémon.

On the device, the whole roster is also read far more often than it is
sent. There are 69 `getRoster()` call sites, among them the dungeon scene at
each floor's start (`getLeader`, `getParty`) and `addToRoster` itself. Every
team desk refresh runs about six full scans, because no roster index exists.
Two dialogs are quadratic in the roster: the Juice Bar, whose
`SpeciesArtCache` copies its whole `Map` per portrait, and the Luminous
Spring, which runs a `roster.find` per member per need and renders every
match unpaged. No list uses virtual scrolling (doc 28 §7 chose pages on
purpose).

## §5 The player at the cap, today

### §5.1 Every way a Pokémon joins

`SaveService.addToRoster` does not check the cap itself. Each caller asks
`canAddToRoster()` (`save.service.ts:1262`: local count < 1,000) first, or
does not.

| Acquisition | Check | What the player sees | Pokémon lost? |
|---|---|---|---|
| Wild recruit after a defeat | `DungeonScene.offerWildRecruit`; `TurnEngine.hasRecruitRoom` | In the dungeon log only, with no "wants to join" line (since 2026-12-22): `story.register.cap.wild`, "{{species}} would have joined, but your roster is full ({{cap}}). Set some Pokémon free at the team desk." | **Yes.** It stays wild, a shiny too (owner, 2026-12-22). |
| Wild recruit, server redeem refused (`acquisition.roster-cap`) | `registry.service.ts:1105` | `story.register.acquisition.roster-cap` exists, but the team desk's notice shows the pending count first ("Guild Register: N still to file"), so the cap line is never seen. | No: kept unsealed, retried until `redeemBy` (48 h). |
| Boss revisit recruit | `BossFloor.maybeRecruitBoss` | Dungeon log only, in either coat: `story.register.cap.boss`, "…offered to join, but your roster is full ({{cap}}). Set some Pokémon free and it may ask again." | The offer survives. **A shiny guardian is lost**: its coat is a hash of the run seed, so a later visit is almost never shiny. |
| Weekly raid legendary | `boss-floor.ts:3500` | Story dialog: `story.register.cap.raid_held` | No: held in `pendingPrizes`, claimed at the register. |
| Pit trial prize | `boss-floor.ts:3662` | Dungeon log: `story.register.cap.prize_held` | No: held the same way. |
| Egg hatch | `egg-hatch.service.ts:115`, dialog | `story.eggs.hatch.roster-full`, "…so the Egg can't hatch yet. It will wait until you make room." The "Your Egg is moving!" notice still fires at the cap, and a server 409 for a full register is shown as "isn't time for this Egg yet". | No: the Egg waits. |
| Gift accept | `gift.service.ts:365`; server 409 `gift.roster-full` | `story.gift.refusal.rosterFull`, "Your team is at its limit…" ("team", not "roster") | No: the gift waits. |
| Gift accept recovery (`recoverAccepts` → `place`) | **none** (`gift.service.ts:448`) | Nothing | No, but it **can pass 1,000** locally. |
| Trade Post / parcel Pokémon withdrawal | **none** (`applyVaultWithdrawal`, `save.service.ts:4204`) | Nothing | No, but it **can pass 1,000**. |
| Quiz tent retake | **none** (`completeQuiz`, `save.service.ts:1072`) | Nothing | No, but it **can pass 1,000**. |
| Minecraft / brobot bring | `minecraft-transfer.service.ts:190`, `brobot-transfer.service.ts:170` | `…refusal.rosterFull` | No: it stays away. |
| Pond catch | `CatchLandingService`, `rosterStorageCap` (500 stored) | Log: `story.fishing.msg.storageFull`, "The {{species}} thrashes free…". A shiny: `story.fishing.msg.shinyHeld`, "The team storage is full, so the shiny {{species}} is waiting for you at the Guild Register…" | **Yes**, from 500 stored. A shiny is not: since 2026-12-22 it is held in `pendingPrizes`, claimed at the register. |
| Dungeon fishing catch | `DungeonFishingService`, the same 500 stored | Dungeon log, in either coat: `dungeon.log.fish.storage-full` with room left in the roster, `story.register.cap.wild` with none (since 2026-12-22) | **Yes**, a shiny too (owner, 2026-12-22). |

The count shows in one place: the team desk's header meter, "{{used}} /
{{cap}}", with `story.register.cap.full_hint` at the cap. There is no warning
before the cap; `getRosterUsage()` has no caller outside specs. The `{{cap}}`
number is "1000" in the dungeon lines and "1,000" in the Egg line and the
meter. The wiki says no Pokémon asks to join at the cap, and since
2026-12-22 the dungeon log agrees.

Release is one Pokémon from its cell, or several through Select (one press a
Pokémon, kept across pages), behind one confirmation. There is no select
page, select by filter or select all. Freeing 100 takes 100 presses, and the
server takes 300 releases an hour.

### §5.2 Over the cap is worse than at it

A save with 1,001 entries fails `PmdSaveBlobSchema` whole, by design (its
comment: truncating would destroy whichever Pokémon sorted last).
`buildSaveBlob` throws, and the player sees `transfer.sync.tooLarge` once a
session: "Your save has grown too big to back up to the cloud. Your progress
is safe on this device, and the Guild has been told so it can make room." It
does not say to set Pokémon free. Every later push fails silently, the
signed download fails, and a cloud pull of such a save is "unreadable". The
three unchecked paths in §5.1 are how a save gets there.

### §5.3 The minimal fix to make now, whatever the path

Small client work, split into three tickets (§7). Every line is a keyed
string in en, es and ja, and no number changes. **(decided)**

1. **Close the three unchecked paths.** Ask `canAddToRoster()` before a
   Trade Post or parcel Pokémon withdrawal and a quiz retake, and refuse
   with the existing remedy line. A gift recovery the server already
   accepted cannot be refused, so it is placed and the over-cap notice
   below is shown.
   *Built 2026-12-21:* `applyVaultWithdrawal` refuses `roster-full` before
   it claims the ack id, so the withdrawal stays on the Post's recovery
   list and lands on a later visit (one the roster already holds under the
   server uuid takes no room). Pelipper says
   `story.market.withdraw.roster-full`, at the counter and on each visit's
   recovery. The quiz tent says `story.register.cap.full_hint` at the door,
   the quiz scene says it again for a roster that filled during the
   sitting, and `completeQuiz` throws `RosterFullError` before writing
   anything.
2. **Ask before the offer.** At the cap, a wild recruit's "wants to join"
   line is not logged. The log says `story.register.cap.wild` instead.
   *Built 2026-12-22:* the engine asks `hasRecruitRoom` after the recruit
   draw, so the draw is spent once and in the same place with room or
   without.
   **The owner's rule (2026-12-22): "we also don't want to store shinies
   either even if we reach the cap. Do we really need to overflow
   pokemon?"** A shiny in a dungeon is refused like any other: a wild one,
   one fished up there (doc 27 §2.3), and a guardian on a revisit, which
   keeps `story.register.cap.boss`. This item first had them held in
   `pendingPrizes` and claimed at the register. That was built on 2026-12-22
   and taken back before it was deployed. A row a save already holds is
   still handed over (`RegistryService.claimPrize`). Prizes keep being
   held: the raid legendary and the Pit trial's.
   *The pond, built 2026-12-22:* a shiny catch at the storage cap is held
   (`CatchLandingService.landOrHoldShiny`), with origin `pond` and no prize
   source. It counts as caught (Log, tickets, contest bonus). The pond has
   its own line, `story.fishing.msg.shinyHeld`, because `prize_held` says
   the roster is full, and at 500 stored it need not be: Chansey hands it
   over at once when the roster has room.
3. **Warn before the wall.** At 950 and at each 10 after it, entering the
   square shows one notice: "Your roster holds {{used}} of {{cap}} Pokémon.
   Set some free at Chansey's desk to make room for new recruits." The team
   desk meter turns warning-colored from 950, with the words as well as the
   color (WCAG 1.4.1).
   *Built 2026-12-22:* the numbers are counted back from the cap
   (`BALANCE.rosterCapWarning`: from 50 below it, then every 10), so a raised
   cap moves them with it (owner, 2026-12-21). `rosterCapWarningStep` gives
   the step, and both the meter and `RosterCapNoticeService` read it. The
   notice shows once per step. The step told is kept in `profile.settings`,
   and drops without a word when Pokémon are set free. While another notice
   is up, the Egg's or any other, it waits for the next entry.
4. **Say why the save stopped.** When the refusal's field is `roster`, the
   cloud-save notice reads "Your roster is over {{cap}} Pokémon, so it
   cannot be backed up to the cloud. Set {{over}} free at Chansey's desk and
   it will back up again." The Egg's server 409 for a full register maps to
   `roster-full`, not `not-yet`.
   *Built 2026-12-21:* `transfer.sync.rosterOverCap` names the team desk
   (where every other remedy line sends the player) rather than "Chansey's
   desk". The count is read off the roster when the schema's own `roster`
   bound is the refusal (`rosterBoundRefused`), and the line still up is
   recounted as Pokémon are set free. api-time sends both Egg 409s with no
   stable code, so the client reads "the roster is full" in the message
   (`isEggRosterFullRefusal`); any other 409 stays `not-yet`.
5. **Release in bulk.** Select gains "Select this page" (L/R still page), so
   freeing 50 is one press and one confirmation.

## §6 The way forward

The problem is not the number 1,000. It is that the roster is one array
inside one document, and that document is sent, parsed, hashed, stored and
kept whole on every checkpoint. Any cap only sets how big that document may
get.

| Option | What it is | Room it buys | Effort | Risk | Ends the cap problem? |
|---|---|---|---|---|---|
| **A0. Take the attestation out of the save** | Keep the cached attestation on the device only (a local-only field or its own collection, left out of `townRecords` in `buildSaveBlob`), or cache only `{ issuedAt, sig, digest }` and refetch the rows | Removes the ~830-sealed wall (§3.1) | S: client only, about 1 day | Low: the attestation is refetched in a second on a new device | No, but it is a bug below today's cap |
| **A. Compact the entry** | Short keys or a positional tuple per entry; drop derivable fields (`acquisitionKey` once sealed, `registeredAt`, `pp` when full); `recruitedAt` as epoch seconds | ~408 → ~150 B typical, 2 to 2.5x | M: a contract v3 save shape, a migration on both sides, every reader of `roster[]` (admin decoder, scan, world card) | Medium: a save format change is the riskiest kind of change here (DM4, DB6) | No: one step down the road |
| **B. Compress the body** | `CompressionStream('gzip')` on the PUT (api-time's `json()` already inflates), gzip on the GET | ~5x on the wire; nothing for parse, hash or storage | S: client plus a header check, about 2 days | Low | No: wire only. The 4 MiB ceiling is checked after inflate, so it moves nothing. |
| **C. Roster as server rows, sent as deltas** (recommended) | Every roster entry, sealed or not, is a row (extend `pmd_registered_pokemon`, or a sibling `pmd_roster_entry` with the same key). The save blob drops `roster`. The client pushes only changed entries (`PATCH /pmd/roster`, a batch of upserts and deletes keyed by id with a per-entry revision) and pulls pages on restore. The attestation becomes paged, or names a digest. | No whole-roster payload anywhere. The cap becomes a product choice, not a size limit. | L: a contract, an api-time module and a migration, the client's sync and restore, admin and scan readers. About 3 to 4 weeks over 5 or 6 tickets. | Medium to high: two stores must agree (blob and rows), offline edits need a merge rule, restore must be atomic. The existing per-row register sync is the template. | **Yes** |
| **D. Deltas on the blob** | Keep the blob, but PUT a JSON patch against `basedOnRevision` | Wire only, for checkpoints | M to L: a patch format, server apply plus validate | High: the server still parses, stores and keeps the whole blob, and a missed base means a full resend | No |
| **E. Page the register only** | The register UI already pages locally (`RosterQueryStore`, 50 a page); paging from the server | Nothing for the save | — | — | No: the UI is not where the cost is |
| **F. Raise the cap (with A, B or both)** | 1,000 → N, and every limit in §3.2 with it | To ~1,354 now, ~3,000 with A | S per raise | Medium: every limit in §3.2 moves at once | No: the owner's "down the road" |

### §6.1 Why C, and how it goes

- **It already half exists.** `pmd_registered_pokemon` holds every sealed
  Pokémon as a row, with indexes on `(user, created_at, id)` and
  `(user, status, holder)`. It is keyset-paged (`GET /pmd/registry`), and
  its mutable half (`mirror`) is already copied off each save. Unsealed
  Pokémon are the only ones that exist solely in the blob.
- **The client already stores the roster as rows.** One RxDB document per
  Pokémon, so a per-entry change set is natural: the write that changes an
  entry stamps its revision.
- **It ends every size wall at once.** It removes the body ceiling, the 2x
  headroom spec, the whole-roster zod parse and hash on each PUT, the ten
  kept copies, localStorage's kept saves, and the attestation in
  `townRecords`. What is left is one count per acquisition, which the
  server already does.
- **Its order (decided, as a proposal):**
  1. A contract for roster rows and a delta batch (`pmd-contracts`).
  2. An api-time table and migration, with batch upsert and delete, a paged
     read, and a revision per entry. (A migration will be required; the
     ticket says so and does not write it.)
  3. Dual write: the client pushes deltas AND the blob still carries
     `roster`, so an old client keeps working. The server checks they agree
     (the existing scan job).
  4. Restore from rows: GET pages the roster in, and the import becomes
     atomic over rows plus blob.
  5. The blob drops `roster` (a save schema bump) once every client in the
     field is past step 3. The attestation names a digest of the rows, or
     is paged.
  6. Admin, scan, the world card and the save editor read rows.
- **What it costs.** About 3 to 4 weeks. The risky part is step 4's restore
  and the offline merge: two devices editing one Pokémon offline. The rule
  is per-entry last-writer-wins on the entry's revision, which loses less
  than today's whole-save last writer: two devices that changed different
  Pokémon both keep their changes.

A0 and §5.3 come first, whatever is chosen. A and B are each worth doing
later on their own merits (bandwidth on phones), but neither removes the
cap problem.

## §7 Tickets proposed

Filed from the pull request that carries this doc, as ideas for the owner
to approve:

1. A0: the attestation out of the synced `townRecords` (client), with a
   `save-size.spec.ts` case that puts a full one in.
2. The unchecked paths and the over-cap message: §5.3 items 1 and 4
   (client).
3. Warn before the wall, and hold what a full roster would lose: §5.3 items
   2 and 3 (client).
4. "Select this page" in the register's Select mode: §5.3 item 5 (client).
5. Prune `accessories:<id>` and `camp.asked.<id>` when a Pokémon is freed,
   and drop the orphans already in saves (client).
6. Run the §1.3 queries and record p50/p90, bytes per Pokémon and the
   largest sealed counts in §1 (read-only, needs `prod-ro`).
7. Option C, once the owner picks it, as the six steps in §6.1.

`MARKET_CONFIG.vaultPokemonRows` (§3.2) needs no ticket until a cap is
raised. Whatever raises one decides the other in the same change.

## Open items

- none (§7 ticket 1, the attestation out of the synced town records: built. `townRecordsForSave` (`shared/lib/records/device-only-records.ts`) leaves `attestation` out of the save `buildSaveBlob` sends, out of a restore and out of the content comparison; `save-size.spec.ts` in pmd-contracts pins why with a full attestation at `rosterCap` rows)
- none (§7 ticket 2, §5.3 items 1 and 4: built on 2026-12-21, see the notes under those items)
- #7071 done: §7 ticket 3's warning, §5.3 item 3 (the meter and the square's notice), built on 2026-12-22
- #7071 done: §7 ticket 3's hold for the pond, §5.3 item 2 (a shiny catch at 500 stored waits at the Guild Register), built on 2026-12-22
- none (the rest of §7 ticket 3, and ticket 4, §5.3 items 2 and 5: proposed from this doc's pull request)
- #7071 done: §7 ticket 3's dungeon half of §5.3 item 2 (no "wants to join" line at the cap), built on 2026-12-22; its hold for a shiny was taken back the same day by the owner's rule
- none (§7 ticket 4, §5.3 item 5: proposed from this doc's pull request)
- none (proposed: a stable `code` on api-time's two Egg mint 409s, so the client stops reading the message; until then `isEggRosterFullRefusal` matches it)
- none (§7 ticket 5, pruning the per-Pokémon records on release: proposed from this doc's pull request)
- none (§7 ticket 6, the production distribution: proposed; it needs the read-only production database, which this job could not reach)
- #7237 §6, option C: chosen by the owner; its design is [doc 96](96-roster-rows.md), approved by the owner on 2026-12-21 (server row wins, doc 96 §11), and its build tickets are #7237's children (doc 96 §10)
