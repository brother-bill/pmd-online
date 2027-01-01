# 09 — Persistence & API (RxDB + api-time)

_Provenance: **written by the owner** (2026-07-05, `ade57a0`). Automated jobs have since edited it in place as each part shipped._

**Model (decided):** the client is authoritative for the player's own
progress, held in RxDB (IndexedDB via Dexie — already wired in
`core/services/database/`). Logged-in players sync **snapshots** to api-time
at checkpoints. The server is authoritative only for cross-player state:
daily board completions, rescue jobs, and anything two accounts can both see.
Guests play fully offline and can link an account later (local → server
merge on first login).

## §1 RxDB collections (client)

Extend `database.schema.ts` (today: `quizAnswers` only):

(Corrected 2026-10-12: the plan's seven collections became FOURTEEN, all
`pmd`-prefixed except `quizAnswers`. Corrected again 2026-12-20: TEN since
doc 74's switch. The list is `saveCollections()` in
`core/services/database/database.service.ts` and its typed twin
`DatabaseCollections` beside it; the schemas are in `database.schema.ts`.
The table below is today's.)

| Collection | Contents |
|---|---|
| `pmdProfile` (singleton doc) | teamName, `quizCompletedAt`, quiz nature, money + bankMoney, rankPoints, storyFlags + story cast (hero/partner roster ids), settings, activityTickets, deedPurchase |
| `pmdProgress` (singleton doc) | dungeon unlocks: highestUnlockedIndex, clearedIds, unlockedIds, arrivedRegionIds, firstClearedAt (split out of the profile the plan put them in) |
| `pmdRoster` | one doc per recruited Pokémon: species, dexNo, level, xp, moves + pp, heldItem, partySlot, isBossRecruit, shiny, iq, origin, recruitedAt |
| `pmdBag` | in-run + hub inventory entries `{itemId, qty}` (cap enforced by rank) |
| `pmdStorage` | Kangaskhan item storage entries |
| `pmdMissions` | accepted missions + progress state |
| `pmdRunState` (one doc per parked activity, id = dungeonId — `saveRunState`, `database.service.ts:1044`; was a singleton) | mid-dungeon quicksave: dungeonId, seed, floor, party HP/PP/belly, inventory, turn count, park/rescue fields — written on floor advance; enables resume + powers collapse/rescue posts |
| `pmdTownRecords` (singleton doc) | town-feature records (doc 19): tickets, chat prefs, daily rows, restaurant, wardrobe, crafting … — local-only, not in the sync blob yet |
| `pmdHome` (singleton doc) | the player's home (doc 22 §4): tier, visibility, terrain, house, rooms, placed furniture, residents |
| `pmdLocal` (doc 74) | the local-only rows, never in the sync blob, one kind each, read and written through `localRows(pmdLocal, kind)` (`local-rows.ts`): `grant` (owed item grants, written before they are credited so a reload cannot lose one), `unlock` (outbox of progression unlocks, flushed to api-time on sync), `transfer` (in-flight furniture moves between bag/storage and the home, doc 22 §5.4), `trade` (the player-trade ledger, doc 54 §4.1), `install` (this install's random id, posted to api-time once, #3524) and `quiz` (raw quiz answers) |

(2026-11-06: fifteen with `pmdInstall`. 2026-12-20: ten.
[Doc 74](74-save-collection-merge.md) folded the six local-only
collections, `pmdPendingGrants`, `pmdUnlockLedger`, `pmdFurnitureTransfers`,
`pmdTrades`, `pmdInstall` and `quizAnswers`, into `pmdLocal`'s six kinds, so
the save opens within rxdb 17's free-tier cap of 13. A save from before is
folded on its first open (`saveFolds()`, run by `openSaveDatabase`). The
cap is a spec (`save-collection-cap.spec.ts`): a new local-only record is a
new `pmdLocal` kind, and those six names are never registered again.)

The database is opened ONLY through `openSaveDatabase`
(`core/services/database/open-save-database.ts`, called from
`DatabaseService.initDatabase`): one tab at a time under a Web Lock, a stale
migration ERROR reset before the collections open, each collection migrated
in turn, and then the retired collections folded into `pmdLocal` (doc 74
§5). A failed open is
`DatabaseService.openFailure` (`database.service.ts:800`), which the recovery
dialog (`SaveDatabaseFailureDialogComponent`) shows.

Auto-save points: hub changes (immediate), floor advance, dungeon clear/fail.
All writes go through a new `SaveService` (`core/services/save/`) so sync
hooks live in one place.

## §2 Sync protocol (client ⇄ server)

Snapshot-based, coarse, conflict-simple:

- `PUT /api/pmd/save` — body: `{profile, roster, bag, storage, missions,
  savedAt, schemaVersion}` (one JSON blob, server stores latest + previous).
  Sent: on hub checkpoint, dungeon clear/fail, logout, and max 1/5min timer.
  A dungeon or region that opens with no run behind it (a story beat in town,
  then a dialog that re-reads the gates) owes a push too (`UnlockEvents`),
  because api-time judges an SOS claim by the stored save's
  `highestUnlockedIndex`. A claim refused for that alone pushes once and is
  sent once more (`BulletinBoardDialogComponent.claimRescue`).
- `GET /api/pmd/save` — on every account session, before any push, the
  server's `savedAt` is compared with the one this device last agreed with
  (`last-synced.ts`; `decideSyncAction` in `sync-decision.ts`):
  - no save on the server: push. A new install: restore, unasked.
  - the same snapshot: in sync, and what was played here since is pushed.
  - any other snapshot: another device stored it, so the player picks (team,
    rank and last-played date of both), **however new this device's save
    looks**. A clock used to settle it, so a minute of play on a device left
    for days, before its reconcile, made its old save the "newer" one, which
    then replaced the good one unasked (user 2321, 2026-12-21).
  - this device never synced: the player picks when both saves have real
    progress (`hasRealProgress`); a new game never replaces one that has;
    otherwise the later of the two clocks.
  No per-field merging at launch — snapshots are cheap and the client is
  authoritative.
- **The same rule holds for every later push.** A pull with no answer
  pushes nothing; the next checkpoint pulls again. An answer older than
  `SAVE_SYNC.agreementMs` (one minute) is not trusted either: the checkpoint
  pulls first, so a page left open while another device played asks instead
  of overwriting. Another tab shares the save and the stamp, so its push is
  this device's own. A PUT whose answer was lost is noted as it leaves
  (`noteUnconfirmed`) and recognized by the next pull, so nobody is asked to
  choose between their save and itself. What is left is a push by another
  device inside that minute: api-time refuses only an older `savedAt`.
- **A parked run the cloud copy holds itself is the cloud copy's**, by
  `suspendedRunKey` (`mergeSuspendedRuns`), even when this device never heard
  that the upload was stored: the row being there is the proof. With it goes
  what this device's grant ledger has of that run's return, which counts
  copies that were in the bag just replaced (`returnOf`): what the run still
  owes there, or what its end here has owed since it was parked.
- **A run this device has had is never taken over from the cloud again**
  before the question is asked (`cloudRunsToAdopt`). The device remembers the
  last 64 it sent, agreed on or took over (`runs-seen.ts`), whether or not an
  upload was answered. So "Keep this device's save" cannot bring home a bag
  that is home. The server's own copy of a Rest and leave follows the same
  list (`adoptServerRun`).
- The profile's `updatedAt` is when the save was last played, which the
  question shows. The square's once-per-save stamps and backfills write with
  `mutateProfile(…, { housekeeping: true })`, which leaves it alone.
- Server never mutates the blob, but **validates shape** (Zod DTO — house
  style in api-time) and stamps `schemaVersion` for future migrations.
- Anti-abuse stance: accepted — client-authoritative means trusting the
  client for personal progress. Cross-player surfaces (board completions →
  RP awards on the server's copy, rescue jobs) get server-side sanity checks
  (e.g. can't complete a rescue for a dungeon index above your synced
  unlock).

### Items on their way home

An item with no room at home is on the device's grant ledger (`pmdLocal` kind
`grant`), which no save carries: a finished run's loot, a mission's item, a
rank prize. Built 2027-01-01, in three parts. No new wire field, no schema
bump, no new text.

**1. Every copy of the save counts them** (`save/owed-upload.ts`). The cloud
save, a save kept for an account or the guest, one put aside and a save file
are all built by `SyncService.buildSaveBlob`. Each owed item goes in as
`storage[].lockedQty`, the withdraw-only copies a collapse also leaves, so an
older build reads it too. The player finds them in storage's waiting copies,
with no make-room panel. The device's own rows are not changed, and the panel
is still what it shows.

Each one also leaves a story flag in the copy, `due.<when>.<hash>`, by the
ledger row's id and the moment it was owed. The flag is the proof: a cloud save
that has it grew from one that counted the item, whoever stored it last.

| The ledger's row, when this account's cloud save is restored here | What happens |
|---|---|
| Its flag is in the cloud save | settled: the copies are in that save, or were used there |
| No flag (owed since, or the upload never landed) | stays owed |
| It is from the return of a run the cloud save still holds | forgotten: the run brings it |
| It is a prize the cloud save did not buy, owed or landed | forgotten: the tickets are back (below) |
| Any other reward that landed here and has no flag in the cloud save | forgotten: it can be earned again (below) |

This replaces the plan to name the told grants in the sync stamp. The stamp is
lost with an upload's answer, and the flag is not.

- The bag, storage, the parked runs and the ledger are read as one moment
  (`SaveService.atRest`), and a delivery a closed tab left half done is read by
  its receipts, so no copy is in both places or in neither.
- Left on the device alone: an Egg (storage never lists one), and what the save
  pays by itself (spares' thanks, and Gold's old bow where it is not due).
- A copy counts at most 80 owed items, the oldest first (a full bag is 56). Any
  past that stay on the device's ledger alone, still owed.
- **Size.** The rows cost nothing the worst case does not count: it has locked
  copies in every storage row. The flags are new: 4,877 bytes with every kind
  full (80 owed, 64 earlier, 32 settled), and about 400 for the prize walls'
  (below). The contract's worst PUT, 2,091,154 bytes, becomes about 2,096,400
  of the 2,097,152 its test allows, half the 4 MiB the server takes. That test
  counts 256 story flags, and an honest save can have far more (next point), so
  the half is a margin and not the limit.
- **Count.** The server takes 4,096 flags (`SAVE_LIMITS.recordEntriesMax`) and
  refuses the whole save past that. With every kind the game or the roster
  bounds at its most there are 3,876, 2,000 of them for a full roster
  (`save-list-keepers.spec.ts` adds them up). Seven kinds of receipt are bounded
  by nothing and only grow: a run ended from town or given up (two each), a raid
  week, a guild night, a money gift. So a copy that would go over leaves out the
  oldest of those, and no more than it must (`flag-room.ts`). They speak for
  things nobody can ask for again, and the device keeps them.

**A reward is had once by the save, not once by the device** (added
2027-01-01, `paid-once-across-devices.spec.ts`). The ledger refuses a reward
asked for twice, and it stays on its device, while many of those who ask keep
their own record in the save. On another device the same reward was asked for
again and given again, owed or long landed. Now `PendingGrantStore` also refuses
an id whose `due.` flag the save has, or whose `paid.` flag: a copy carries one
for the newest 32 rewards its ledger has settled. To the one who asks it reads
as settled in storage, so a rescue thank-you is then collected on the server.
A run's own loot is never refused this way: a seed can be played twice, and two
devices count its rounds apart.

| Who asks `ItemGrantService.grant` | Could it pay twice on another device? |
|---|---|
| Rescue thank-you (journal `queued`) | Yes, for as long as the item waited and until the next visit after it landed |
| Mission reward, SOS offer, treasure, Dust; rank prizes | Yes, in a copy made between the item and the status `claimed` |
| Hatched Egg's item; tutorial materials | Yes, in a copy made before it was marked |
| End of a run: first clear, boss, haul, a passed boss's gift, a Pit mini boss | Yes, when the copy still holds the run |
| Honey | Yes, in a copy that read the garden just before it settled |
| Yard, dojo and pond prizes | Yes, always: the wall asks for all of them on every visit. Here too, once 64 later rewards had pushed them off the ledger |
| Admin and mail gifts | Not on another device (the server answers only the one that accepted). Here, after another save came in, yes |
| A boss's forme item | No: it looks in storage first, and no boss drops two |
| Dig, sentry duty, harvest, blooms, weeds, camp pickups, dojo first clear, café stars, quests and milestones, Post Vault | No: the day, the plant or the claim is written first |
| Fishing catches, swaps, crafts, purchases, trades | No: the id is new each time, or its record never leaves the device |
| A quest's keepsake, spares' thanks, tutorial skip | No: storage, the profile's own record, or its completed mark is asked first |

The prize walls ask for good, so the newest 32 cannot hold them. They say so
(`GrantRequest.everyVisit`), and the save notes each prize by name
(`given.<id>`, 12 prizes). A prize bought before this is noted on the first
visit after the update. If that device's ledger had already forgotten it, or the
visit is on a new device, it is handed over that one last time, as before.

**A purchase the save does not have** (added 2027-01-01,
`prize-bought-again.spec.ts`). The other way round: the ledger also remembers
what the save does *not* have. "Use the cloud save" can bring back a save from
before a purchase, tickets and all. The ledger still had the purchase, so the
prize was paid for again and never came. The save's own list of prizes decides
now (`shared/lib/records/prize-grants.ts`), at two moments:

- When a save comes in (`importSaveBlob`), the ledger forgets every prize that
  save did not buy, still owed or long landed.
- Before a prize is paid for, or furniture is hauled up at the pond
  (`SaveService.forgetPrizeNotHad`), what the ledger or the save's flags say of
  a prize the save does not have is dropped. This is for a device that took a
  cloud save on an earlier build, and for the flags it then sent.

A prize the save did buy is never forgotten, so it still comes once.

*A prize lost this way before the fix does not come on the next visit.* That
save says the prize was bought, this device's ledger says it was handed over,
and the piece is not there. The same is true of a player who sold, traded or
threw theirs away, which the old furniture allowed until 2026-12-23, and they
would get a second one. A player who took the older save and has not bought the
prize again yet does get it when they do.

**A reward the save never had** (added 2027-01-01, the same spec). The same loss,
for what is earned and not bought: a job's item, a rank prize, a first clear.
The player did the work again on the older save and got nothing. The rule is now
one for all of them, where the save comes in and not where each is paid
(`wentWithSave`, called by `importSaveBlob`). The cloud save names what it has
had (`due.`, `paid.`, `given.`). A settled row it does not name is forgotten, so
after a restore this device's ledger knows what a new device would be told, and
no more. From there the two rules above hold as on any device: what the save has
had is refused, whoever asks.

- *Still owed stays owed.* A reward with no room at home that the cloud save
  never heard of is kept, as in the first table. Earned again, it is that same
  row, and comes once.
- *Kept whatever the flags say:* a run's own loot, which goes by its run, and a
  trade's rows, which the trade ledger on this device asks for.
- *A copy names its newest 32.* An older row is forgotten too. That matters only
  to somebody who still asks for it without a record of their own in the save,
  as on a new device. The same goes for a cloud save from a build that noted
  nothing.
- *Every order* of uploads, restores, retries, visits and a change of device is
  walked for both ways of claiming: the item owed first and the record after (a
  job, a first clear, the tutorial), and the record first (the Dig, a harvest, a
  dojo bout, a milestone).
- *Not reached:* a device that took the older save on an earlier build still has
  the old rows until 64 newer ones push them out. Nothing there tells such a row
  from one the save did have.

Who asks under a fixed id, and was refused after a restore to a save from before
it:

| Who asks | The same loss? |
|---|---|
| Yard, dojo and pond furniture; furniture hauled up at the pond | It was. Fixed |
| Phrases, emotes, rod skins, worn pieces, art-pack prizes | No: the mark is in the save itself and goes back with it |
| Furniture, looks and café pieces bought with Poké; counter purchases | No: no fixed id, or the owned list in the save |
| Story quest's item | No: it had a rule of its own (`reopenStoryRewards`), which the general one replaces |
| Job's item, SOS offer, treasure, Dust | It was. Fixed: each comes when that job is turned in again |
| Rank prizes, the small item for a tier climbed back into; first clear of a dungeon or a dojo bout; tutorial materials; café milestones | It was. Fixed: each comes when earned again |
| Hatched Egg's item | It was. Fixed: it comes when the Egg hatches again |
| Boss, haul, a passed boss's gift, a Pit mini boss, a boss's forme item | It was, when the older save still holds that very run. Fixed: it comes when the run is played to its end again |
| Dig, sentry duty, harvest, blooms, Honey, camp pickups, café stars and quests | It was, on the same game day. Fixed: each can be claimed again that day |
| Weeds | It was, for the same patch. Fixed |
| Post Vault withdrawal the server has not heard arrived (bag limits on) | It was. Fixed: the save's own claim (`collectedIds`) is asked first, so a first claim drops what the ledger has |
| Rescue thank-you | It was, only while the server had not heard that it arrived. Fixed |
| Admin and mail gifts | No: accepted once on the server, and not asked for again. One whose answer was lost is asked for again, and comes to the save that does not have it |
| A run's own loot | No: forgotten with its run (`returnOf`) |
| Spares' thanks | It was, when the older save still owed them. Fixed |
| Fishing catches, swaps, crafts, a quest's keepsake, trades, tutorial skip | No: the id is new each time, or the ledger it belongs to stays on the device too |

**2. A run that ended here stays ended** (`sync.finished-run-once.spec.ts`).
The two rules in the list above.

**3. What a save is owed stays that save's** (`sync.owed-items-switch.spec.ts`).
An import of any other save (another account's, the guest's, a file) replaces
the ledger, before the profile changes hands. What the old save was owed is in
its own copy, so it comes back with it: the save kept on this device, its cloud
save, or a file. The save kept on this device also keeps its settled rows
beside it (`ParkedSave.grants`, never sent), so a reward is not paid again when
it comes back, and the other save's reward of the same id (`rank:3:...`) is not
refused. Only a trade's rows stay, closed, because the trade ledger stays too
and asks by their ids whether it has paid. Each save slot has its own database,
so nothing crosses between slots.

A page that dies during a switch leaves a pending restore, which is done again
from the copy. The one time it may still cross is a copy kept before this
build: it does not count what its save was owed, and that is counted with the
save that is open when the device updates.

**4. A run ended, or played on, on another device** (added 2027-01-01,
`sync.runs-by-name.spec.ts`). The save says by name which runs it ended, so a
cloud save without a run is no longer read the same whether the run ended there
or that save never heard of it. The next section is how.

### How a save records the runs it ended

_Provenance: planned and built by automated jobs on 2027-01-01. §1 to §6 are
the plan as it was written, with its sizes measured that day by pmd-contracts'
own worst-case save (`test/save-size.spec.ts` at `c382611`) and this game's
catalogs, as UTF-8 bytes of the JSON, which is what the server counts. §7 to
§10 are what was built: steps 2 and 3 of §8. Steps 1 and 4 are not._

**In short.** A run is named by its seed and coat salt, not by the moment it was
parked. The names of the last 64 ended runs are one string in the profile's
settings, **576 bytes** at its fullest, not 1.9 KB. No server release, no new
wire field, no schema bump, no new player text.

#### 1. The true worst case

| The largest save an honest player can send | Bytes | The 4 MiB limit is |
|---|---|---|
| A. As the size test builds it (256 story flags) | 2,091,154 | 2.01x |
| B. A with the 3,876 flags an honest save can have | 2,259,431 | 1.86x |
| C. B with receipts up to the 4,096 flags the server takes | 2,275,131 | 1.84x |
| **D. C with what the test leaves out** (below) | **2,353,222** | **1.78x** |
| E. D with today's real item and dungeon lists in place of the test's stand-ins | 2,226,816 | 1.88x |
| F. D with every IQ skill off on all 1,000 Pokémon and half of them fused | 2,985,222 | 1.41x |

- Left out today: a nickname, a star and a look on every Pokémon (69,000), the
  lineage stamp (636) and a Rest and leave's run (8,392, sent beside the save).
- The flags are 178,152 bytes in B, where the test has 9,875. Of those, 115,001
  are the two flags each Pokémon can have, and 33,707 the story beats, counted
  at the test's generous 1,024.
- In no row above: the journal of rescue thank-yous, at most 479 bytes each and
  kept for a week. Nothing bounds a week. 200 of them, the busiest week
  `save-list-keepers.spec.ts` imagines, add 96 KB to D, which step 1 should
  count too.
- So the 750 bytes left under half are not real. An honest worst case is over
  half already, today's lists included, and 1.84 MB under the limit.

#### 2. What the server takes

| Check | Limit | The worst case |
|---|---|---|
| The body of `PUT /pmd/save` | 4,194,304 bytes; one more is a 413 `save.tooLarge` | D is 56% of it, F 71% |
| The proxies in front of it | about 20 MB | never reached first |
| Story flags | 4,096, each name at most 128 characters | 3,876, and a copy trims itself to fit (`flag-room.ts`) |
| Settings | 4,096, each text at most 4,096 characters | about 1,060 |
| The story flags' or the settings' bytes | none of their own | |
| The daily headroom check | warns at 80% of a limit (3,355,443 bytes) | F is under it |

Half is a rule of the test alone. Nothing on the server knows it.

#### 3. Should the test's bound move?

**Yes, the test's, and not the limit.** The test is there to fail before a
player's upload does. Counting 256 flags, it cannot.

| Option | What it costs |
|---|---|
| Leave both | The test goes on measuring a save smaller than real ones. The record below fits by about 250 bytes, and the next field does not |
| **Honest counts, bound at two thirds (recommended)** | One pull request in pmd-contracts, tests and comments only, nothing to deploy. D has 442,980 bytes left, or about 347,000 with a full week of thank-yous. The early warning comes later than at half, by choice |
| Honest counts, limit raised to 5 MiB to stay under half | api-time deploys first. Each upload may cost it a quarter more to parse, check and store. A kept save (`PARKED_SAVE_MAX_CHARS`) and a save file follow the limit, and a browser keeps about 5 million characters for the whole site, so a save at the new limit could not be kept on the device at all |
| Honest counts, trim until under half | 256,000 bytes to find. Only the roster has them |

In the recommended option the test builds D and holds it to
`maxBodyBytes / 1.5` (2,796,202). F, 24,000 switches pressed by hand, is held
to 80% of the limit (3,355,443), where the server's own check starts to warn.
Today's extreme tests ask for 1.5x and would fail with honest flags. A save
without its roster keeps the 2x rule.

#### 4. The roster as rows (PR 3466)

| The same save sent without its roster | Bytes | The limit is |
|---|---|---|
| A | 1,169,178 | 3.59x |
| D | 1,362,246 | 3.08x |

That is what an ordinary checkpoint sends once PR 3466 is out. The roster still
goes up whole with "Keep this device's save", a loaded file, rows that did not
get through in time, and a server without rows. So the worst case stays D, and
PR 3466 neither makes room for this plan nor has to wait for it. Both change
`SyncService.putOnce` and the restore beside it: whichever is second merges the
other first.

#### 5. Why a record is needed at all

A cloud save without a run can mean two things: the run ended there, or that
save never heard of it. In the second case this device has the only copy of the
bag. So absence is no proof, and neither is a time ("everything in this dungeon
up to 12:00 is over" would also drop a run parked here that no other device
knew). Whatever is unsure stays, as now: a second copy is better than a lost one.

**What is there already:**

- A run ended **from town** leaves `parked.items.<run>` for good, and it travels
  in the save. A device holding that run as it was parked at that moment reads
  it and adds nothing. Only a run played on in between slips past.
- A run **played to its end** deletes its marks with its row, because every run
  ends and they would pile up. They also name the last moment of the run, and
  the device that is behind knows an earlier one. Keeping them (4,535 bytes for
  64) would not close the gap.
- The row has `runSeed` and `coatSalt`, the salt rolled when the run starts and
  kept by every resume. Together with the dungeon they name the run itself, at
  every floor. The Pit's mini boss already pays under those two. No new field.

#### 6. Options for the record

64 runs each. "Kept by an older client": an older build that takes the save and
uploads it again still has the record in it.

| Option | Bytes | Server release | Kept by an older client | Closes |
|---|---|---|---|---|
| 0. None: only name runs by seed and salt, on the device | 0 | no | | 1 of the 3 tests |
| **1. One text in `profile.settings`, 7 characters a run (recommended, with 0)** | **462** | **no** | **yes** | **all 3** |
| 2. A story flag a run with its time, as sketched before | 1,856, and 64 of the 220 free flags | no | yes | all 3, with 0 |
| 3. A field of its own in the contract | 654 | api-time first, or it is dropped in silence | no, dropped at its next upload | all 3, with 0 |
| 4. Ended rows left in `suspendedRuns` | 8,256 | no | no, such rows are skipped | all 3, with 0 |
| 5. The server says whether a lost upload was stored | 0 | api-time | yes | 1 at most: its history is spaced copies, not every upload |

Option 1 at other lengths: 32 runs are 238 bytes, 128 are 910. 64 is what the
device already remembers (`RUNS_SEEN_KEPT`). A device more than 64 ended runs
behind gets what it gets today. Settings already hold records like this one
(`spareThanks`, `favoriteItems`).

**Recommended: 0 and 1, and built.** With the record at its fullest, D is about
2,353,800 bytes. It is 114 bytes more than planned, for the marks of §7.

#### 7. How it works

`save/runs-over.ts`. A run's name is `hashString` of dungeon, seed and salt in
base 36, always 7 characters. `settings.runsOver` is the names in the order the
runs ended, newest last, with nothing between them. Two runs share a name by
accident about once in 67 million looks at a full list.

- **Written** in the profile write that says all of the bag is home, before the
  row is deleted: a run played to its end, ended from town (an empty bag too),
  or given up after an SOS. A name already there moves to the end.
- **The save is the proof.** The list is in the save that holds the bag, so an
  older save brought back brings its own list. "Keep this device's save" never
  merges the cloud's list in: this save does not have those bags.
- A run that is parked in the same save counts as a run, whatever the list says.

| On this device | In the cloud save | What happens |
|---|---|---|
| The run is parked | The same run, later on | "Use the cloud save" takes the later one |
| The run ended | The same run, later on | It is not taken over |
| The run is parked | Ended, by the list | "Use the cloud save" drops the row; the question says it ended on another device, with the line it already had |
| The run ended, and something is still owed | Ended, by the list | "Use the cloud save" drops what is owed: that save has the bag |

**These cases keep the rule from before, so that nothing is lost:**

- The row has no salt: from before salts, or a floor that replays as it was. A
  seed alone can be played twice.
- **A party's run gone into after it had set out.** Its salt is the party's, the
  same for every visit, and each visit has a bag of its own. The dungeon's door
  notes it before the first save (`noteRunsNameless`): a mark in the same text,
  kept for as long as the run is parked. Such a run leaves no name when it ends.
- **A run parked in a cloud save that does not vouch for it.** An older build
  cannot say which visit its row is. So every copy that leaves a device ends the
  text with a full stop and a mark for each parked row it can speak for, by that
  row's moment (the newest 16). An older build that plays the run on writes
  another moment, which no mark fits. The first time this build finds a save on
  a device, the runs parked there have no name either (`namesRunsHere`).
- An upload that says this device ended the run has left here, answered or not,
  or a save file has. The list may then be this device's own word, and what it
  owes beyond what a copy counts (an Egg, or any past 80 items) is nowhere else.
- The run waits for a rescue: that one has its own receipts.

The party's runs and the vouching are not in the plan, which only said that a
name cannot tell two visits apart. Without them a second visit's bag would have
passed for the first one's, and been dropped.

What only the device knows is in localStorage (`save/ended-here.ts`,
`pmd.sync.endedHere`, a list for each save slot): each run that ended here, by
name, what its loot is owed under, when, and whether an upload has said so. At
most 64, about 5 KB, never sent. A browser with no room keeps none, which is the
rule from before.

**Trimming.** `parked.items`, `parked.money`, `collapse.completed` and
`collapse.penalty` of runs that are gone are only read again by a device that
still holds the run, and today they go only when the save is out of flags.
Keeping the newest 64 in every uploaded copy takes up to 11,166 bytes off the
worst case, 24 times what the list adds. It is a step of its own, because older
builds read those receipts and not the list.

#### 8. Releases, and what older clients do

| Step | Where | Needs |
|---|---|---|
| 1. Honest counts and the new bounds in the size test | pmd-contracts, no deploy | nothing |
| 2. Runs by name, and the note of runs that ended here (option 0). **Built** | pmd-online | nothing |
| 3. `settings.runsOver`, written and read (option 1). **Built, with 2** | pmd-online | 2. Under half even without 1, by about 170 bytes |
| 4. Trim the old receipts | pmd-online | 3, out for a few weeks |

api-time has nothing to release in any step.

| Client | What it does with the list |
|---|---|
| Older, takes a save with a list | Keeps it as a setting it does not read, and sends it back unchanged |
| Older, ends a run or plays it on | Adds no name and no mark. The other device then does what it did before: keeps its copy |
| Older, holds a run the list names | Keeps it, as before |
| New, takes a save without a list | Nothing is known to be over: the rule from before |
| Rolled back after step 3 | As an older one. The list stays true, only older |

An older client can therefore leave the gap open, and no mix of builds can lose
a bag. "Reset all but the team" in the dev tools keeps the settings, and clears
`runsOver`.

#### 9. What holds it

- The three tests that were expected to fail pass: one in
  `sync.stale-device.spec.ts` and two in `sync.finished-run-once.spec.ts`.
- `sync.finished-run-once.spec.ts` walks every order of up to three of six
  events (an upload, one with its answer lost, the run's end, and the other
  device playing something else, playing the run on, or ending it), with both
  answers: 516 walks, the bag there once in each. Only a cloud save that never
  had the run still gives up what its end brought home, by the player's choice.
- `sync.finished-run-mixed-builds.spec.ts` walks the 864 of three events with an
  older build on the other device, or on this one until its last page. Nothing
  is lost in any. A bag is there twice only where the other device played the
  run on or ended it, as before this.
- `sync.runs-by-name.spec.ts` has each case of §7 that keeps its bag, and
  `runs-over.spec.ts` the text itself. `save-list-keepers.spec.ts` holds it to
  64 names, under 600 bytes and half of one setting's length.
- In a browser, by hand: a run saved in town, a reload, the run finished on a
  second device, "Use the cloud save" on the first, a reload, and that save as a
  file in a third browser. Its item was there once at every step.

#### 10. When PR 3466 (the roster as rows) next merges main

It changes `SyncService.putOnce` and the restore beside it too. Tried on
2027-01-01 and not kept: git merges the two without a conflict, `tsc` passes,
and so do the sync, save and register specs (1,965 tests). A merge without a
conflict can still lose one of these, so check them by eye:

- `noteEndedTold(...)` stays beside `noteUnconfirmed(...)`, before the request
  leaves. `putOnce` is then also what sends a save without its roster, and what
  `putWhole` sends again. Both carry the list, so both have to note it.
- `withRunsVouchedFor(...)` stays in `assembleSave`, which that branch splits
  from `buildSaveBlob` and `localSave`. In only one of the two, half of the
  uploads would vouch for no run.
- The list is read from the cloud save's `profile`, which comes with every GET.
  A read that fills the roster from rows must go on handing that profile to
  `RunsThere` and `noteServerRun` as it came.
- `nameRunsFromNow()` stays before the reconcile's first look at the parked runs,
  and `finishBagReturns`, which that branch calls once more before the rows,
  calls it as well. It does its work once.
- The two walks above run with no rows. That merge should run them once more with
  a server that keeps the roster as rows.
- The list is in the profile, so a save without its roster is as much larger by
  it as a whole one: 576 bytes at most, with 3x the limit to spare.

## §3 api-time `pmd` module (new)

Follow the `goals` module template (`src/app-modules/goals/`). All routes
`@UseGuards(JwtAuthGuard)`, user from `@AuthUser()` — **except** reads whose
answer is the same for every player and which guests must reach: the clock
reads (`board`, `raid`, `daily`, doc 21 §4.2), the home and player-card reads
(doc 22 §6.2) and the market board. Those carry `@Public()` and a named
throttle, and must never need a session. Existing Google-OAuth
JWT + shared `user` table — zero auth changes.

**The session is cookies, like every other app** (owner, 2026-11-10,
LIB-05; this replaced the bearer tokens pmd-online kept in localStorage
until then). The API is same-origin (`/api`, behind the same host), so
api-time's httpOnly session cookies travel with every request and the app
never sees a credential:

- **Session:** ngx-auth's `SessionStore` (`providePmdAuth()`,
  `core/services/auth/pmd-auth.providers.ts`) restores it from the cookies
  at boot (`GET /api/auth/current-user`), retries through an outage, renews
  it every 10 minutes (`POST /api/auth/refresh`) and ends it on logout or a
  refused refresh. `PmdAuthService` is the game's view of it.
- **Requests:** HttpClient through ngx-auth's `authInterceptor`
  (`withCredentials`, one refresh and retry on a 401); the game's `fetch`
  calls through `pmdApiFetch` (`credentials: 'include'`, the same refresh
  and retry). No request carries an `Authorization` header
  (`cookie-session.spec.ts`).
- **Sign-in:** Google Identity Services' id-token through ngx-auth's
  `AuthService.signInWithIdToken` (`POST /api/auth/google/id-token`,
  `includeAuthResult`): api-time sets the cookies, the body's tokens are
  discarded, and the session is restored from the cookies. Twitch, a
  pending-link continuation and linking Google are ngx-auth's cookie
  redirect flows, back with `?auth=<result>`.
- **Offline and outages:** an unreachable restore is `unreachable`, never a
  sign-out. A returning player stays signed in on a last-known-user hint
  (`pmd-auth-last-user`: `{ id }`, never a credential or the email), which
  only the server saying nobody is signed in, a refused refresh or Sign out
  removes. Nothing account-bound on the device is wiped and no save slot
  is switched.
- **The cut-over:** the first load of the cookie build deletes the bearer
  build's `pmd-auth-tokens`, clears any cookie session left beside it, and
  the player starts signed out (a one-time sign-out, no token exchange).

Entities (`src/entities/pmd/`, all `@ManyToOne(() => User)`,
extend `TimestampedEntity`):

| Entity | Purpose |
|---|---|
| `PmdSave` | latest + previous snapshot blobs (jsonb), savedAt, schemaVersion |
| `PmdBoardCompletion` | (user, boardDate, missionId) unique — idempotent daily completions, RP audit |
| `PmdRescueJob` | poster user, dungeonId/index, floor, seed, teamName, leaderSpecies, status (open/claimed/rescued/expired), claimedBy, timestamps |
| `PmdRescueThanks` | optional thank-you item ledger |

Endpoints: `GET/PUT /api/pmd/save`, `GET /api/pmd/board` (server-side
`board-gen` — same shared pure function as the client),
`POST /api/pmd/board/complete`, `GET/POST /api/pmd/rescues`,
`POST /api/pmd/rescues/:id/claim`, `POST /api/pmd/rescues/:id/complete`,
`GET /api/pmd/rescues/mine`.

**Setup chores (from the api-time survey — easy to forget):**
1. Register every new entity in the `entities` array in
   `src/mikro-orm.config.ts` (explicit list, not globbed — the #1 gotcha).
2. Register `PmdModule` in `src/app/app.module.ts`.
3. Create the migration via the repo's CLI flow (user runs
   `mikro-orm migration:create` / `:up` themselves against dev — house rule).
4. Add pmd-online's origin(s) to `ALLOWED_ORIGINS` env on the VPS.

**Shared code note:** `board-gen.ts` and the mission/save Zod schemas must be
shared between the Angular client and the NestJS server. **Done** — they live
at `libs/pmd-shared/pmd-contracts/src/board-gen.ts` and `.../save-schema.ts`, alongside
`board-rewards.ts`, `daily-gen.ts`, `day-key.ts`, `market.ts`, `mission.ts`,
`paging.ts`, `raid-gen.ts`, `register.ts`, `rng.ts` and
`market-items.generated.ts`. Home:
`libs/` (e.g. `libs/pmd-shared/pmd-contracts`) per the monorepo's shared-code rule —
keeps the client and api-time consuming identical schema + seed logic.

## §4 Quiz & starter persistence (explicit requirements)

- Completing the quiz: write `profile.quizCompletedAt` + result; **the
  player's starting leader IS the quiz's first-selected Pokémon** — create it
  as the initial roster doc, `isLeader: true`.
- On app start: quiz scene is skipped whenever `quizCompletedAt` exists
  (guest: local profile; logged-in: synced profile — so a returning user on
  a fresh device goes straight to the hub after login + restore).
  - **The title's Play waits for that restore** (Discord #feedback,
    2026-12-04: signing in on a second device started the quiz). While an
    account session is signed in or still being restored, and its reconcile
    has had no answer from the server, Play shows "Loading your save…" and
    routes only once it has, from the save as it then reads
    (`SyncService.readyForPlay`, joining the reconcile in flight, never a
    second pull). No answer within `SAVE_SYNC.playWaitMs` (8 s), or an
    error: a device with a game of its own plays it as before, and a device
    with a new save is offered Play offline or Try again. A new game played
    offline stays unowned and never replaces a cloud save with progress
    (`freshOverMature`).
  - **A save is never imported under a running scene.** A restore that
    lands past the title (the quiz after Play offline, a guest signing in
    from the quiz or the beach, an admin's restore mid-session) reloads the
    page into the restored save, with the restore's banner line parked to be
    said after the reload, and nothing is pushed in between
    (`SyncService.reloadIfRestoredInPlay`). A guest's run is replaced whole
    by the account's save, never merged into it.
  - **A save refused over a registered Pokémon is said** (owner-approved
    text, 2026-12-28). api-time refuses the whole save, a fork included,
    when a sealed Pokémon is not what the Guild Register says (400
    `register.sync.species-mismatch`). The banner says so once
    (`transfer.sync.registerMismatch`, naming the species), and the line
    comes down when the save is backed up again
    (`SyncService.refusedByRegister`, `register-refusal.ts`).
  - **A loaded save file goes up as a fork.** Load save file is the player's
    choice of that save, so its pushes carry `fork=true` until one is stored,
    across the reload in between (`loaded-file.ts`). A cloud save that moved
    on meanwhile is still asked about first.
- Quiz is repeatable forever from the hub quiz tent (doc 08 §6) — retakes
  add a new starter to the roster as its leader and end a Town look, never
  reset `quizCompletedAt`.

## Definition of done (M3 client / M5 server)

_Checked 2026-09-21 (docs passthrough): every box below shipped in M0–M9 and had been sitting unticked ever since — STATUS.md has claimed "M0–M9 fully implemented" since 2026-07-05. Exceptions are called out inline._

- [x] RxDB collections + SaveService with the checkpoint matrix
- [x] Quiz-completion gate in scene flow; starter = quiz result
- [x] Run-state quicksave/resume
- [x] `libs/pmd-shared/pmd-contracts` with shared schemas + board-gen
- [x] `pmd` module in api-time with the 4 entities + endpoints, migration created
- [x] Login → restore/push flow incl. fork prompt; guest → account link merge
- [x] Origin allowlisted; e2e smoke: save, wipe IndexedDB, restore (`e2e/tests/persistence.spec.ts`). **The LOGIN leg is not covered** — Google sign-in cannot be driven headlessly, so the signed-in fork-resolution path has unit coverage only

## Open items

- none (built 2026-12-20 by doc 74's switch) Folding the local-only
  collections into one `pmdLocal` collection so the save fits rxdb 17's
  free-tier cap of 13 (§1). The rxdb 17 bump it makes possible is doc 74's
  own open item, under #7231.
- none (needs its own ticket: pmd-contracts is another repository) The worst
  save of `test/save-size.spec.ts` counts 256 story flags, and an honest one can
  have 3,876; `test/save-keepers.spec.ts` names a catalog as their only keeper.
  Step 1 of §2, "How a save records the runs it ended": honest counts, bounds of two thirds
  and 80% of the limit.
- none (needs its own ticket: no record tells the rows apart) A device that took
  an older cloud save on a build from before the fix still refuses what was
  earned since, until 64 newer rewards push it off the ledger (§2, "A reward the
  save never had").
- none (needs its own ticket: the row does not say how many it began with) A
  reward of several copies, part of it home and the rest still owed when an
  older cloud save is taken: what was home goes with the bag, the rest stays
  owed, and earning it again brings the rest and not the whole.
- none (needs its own ticket: no record tells who they are) A prize lost that way
  before the fix stays lost (§2, the same place).
- #8406 done: a run ended or played on on another device no longer leaves its bag
  here a second time. Steps 2 and 3 of §2, "How a save records the runs it
  ended": runs by name, and `settings.runsOver`.
- #7237 The roster as rows (PR 3466) changes the same code: what its next merge
  with main has to check is §10 of the same section.
- none (needs its own ticket, a few weeks after step 3 is out) Step 4 of the same
  section: the newest 64 receipts of ended runs in an uploaded copy, no more.
- none (Google sign-in cannot be driven headlessly) The login leg of the
  save round trip in `e2e/tests/persistence.spec.ts`: the signed-in
  fork-resolution path has unit coverage only (Definition of done, last box).
