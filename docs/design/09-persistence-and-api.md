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
  copies that were in the bag just replaced (`PendingGrantStore.forgetUnder`).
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

### What a cloud save does not know of items on their way home

Two gaps, each an `it.fails` test that goes red the day it is closed.

**1. Items with no room at home** (`bag-return-upload.spec.ts`). Once a
finished run's row is deleted, what had no room is on this device's grant
ledger alone (`pmdLocal` kind `grant`). A restore on another device never
brings it. Nothing has to fail for this: a full bag and a full storage are
enough, from the upload at the run's end until the player makes room. The same
holds for every other owed grant (a mission's item, a rank prize).

Not built. Two ways, measured 2027-01-01 against `test/save-size.spec.ts`,
where the worst honest PUT is 2,091,154 bytes. It has to fit the 4 MiB ceiling
twice, so about 6 KB is left for anything new.

| | A. A field of its own (`owedGrants`) | B. Counted in the uploaded storage (recommended) |
|---|---|---|
| Where | a new top-level field of `PmdSaveBlobSchema`, one row per grant | `storage[].lockedQty`, the withdraw-only copies a collapse already leaves there |
| 3 items | 457 bytes | 145 bytes |
| A whole bag, 56 stacks, longest ids | 10,335 bytes | 3,628 bytes |
| Worst case | 45,185 bytes at 256 rows: the ceiling has to go up | nothing new: one row per item id, which the worst case already counts |
| Keeper | a new one (ids are per run, so no catalog bounds them) | `storage`'s own, the item registry |
| Ships | pmd-contracts, then api-time, then the game: an older api-time drops the field without a word | the game alone; older builds read it too |
| Code | about 40 lines and 3 specs in pmd-contracts, 120 lines here | about 90 lines here |
| The player, on the other device | the make-room panel, as here | the items are in storage's waiting copies, with no panel |

Both need the same second half: the sync stamp (`LastSyncedStamp`, on the
device, not on the wire) also names the grants the server was told of, and a
restore of the same account's save drops those from the ledger. Without it,
"Use the cloud save" on the same device pays them twice.

**2. A run ended on another device, after an upload whose answer was lost**
(`sync.stale-device.spec.ts`). The cloud copy has the bag at home and names no
run. That is also what a cloud copy looks like that never heard of the run, and
there the device's row is the only copy of the bag. So the run stays, and can be
a second one. Closing it needs the save to say which runs it ended.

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
- none (waits for a pick between options A and B in §2) Items with no room at
  home are in no cloud save.
- none (needs a place in the save, so it waits for the same pick) A run ended
  on another device can stay here a second time after a lost answer (§2).
- none (Google sign-in cannot be driven headlessly) The login leg of the
  save round trip in `e2e/tests/persistence.spec.ts`: the signed-in
  fork-resolution path has unit coverage only (Definition of done, last box).
