# 09 — Persistence & API (RxDB + api-time)

_Provenance: **written by the owner** (2026-07-05, `ade57a0`). Fleet jobs have since edited it in place as each part shipped._

**Model (decided):** the client is authoritative for the player's own
progress, held in RxDB (IndexedDB via Dexie — already wired in
`core/services/database/`). Logged-in players sync **snapshots** to api-time
at checkpoints. The server is authoritative only for cross-player state:
daily board completions, rescue jobs, and anything two accounts can both see.
Guests play fully offline and can link an account later (local → server
merge on first login).

## §1 RxDB collections (client)

Extend `database.schema.ts` (today: `quizAnswers` only):

| Collection | Contents |
|---|---|
| `profile` (singleton doc) | teamName, `quizCompletedAt`, quiz result (nature + starter), rank RP, money, storyFlags map, unlockedDungeons (max cleared index + per-dungeon firstClearedAt), settings |
| `roster` | one doc per recruited Pokémon: species, level, xp, currentMoves+pp, heldItem, isLeader/party slot, recruitedAt, bossFlag |
| `bag` | in-run + hub inventory entries `{itemId, qty}` (cap enforced by rank) |
| `storage` | Kangaskhan item storage entries |
| `missions` | accepted missions + progress state |
| `runState` (singleton, nullable) | mid-dungeon quicksave: dungeonId, seed, floor, party HP/PP/belly, bag delta, turn count — written on floor advance; enables resume + powers collapse/rescue posts |
| `quizAnswers` | (exists) raw quiz answers |

Auto-save points: hub changes (immediate), floor advance, dungeon clear/fail.
All writes go through a new `SaveService` (`core/services/save/`) so sync
hooks live in one place.

## §2 Sync protocol (client ⇄ server)

Snapshot-based, coarse, conflict-simple:

- `PUT /api/pmd/save` — body: `{profile, roster, bag, storage, missions,
  savedAt, schemaVersion}` (one JSON blob, server stores latest + previous).
  Sent: on hub checkpoint, dungeon clear/fail, logout, and max 1/5min timer.
- `GET /api/pmd/save` — on login: if server `savedAt` > local, offer restore;
  if local newer, push. True forks (played offline on two devices) → user
  picks (show teamName/rank/updatedAt of both). No per-field merging at
  launch — snapshots are cheap and the client is authoritative.
- Server never mutates the blob, but **validates shape** (Zod DTO — house
  style in api-time) and stamps `schemaVersion` for future migrations.
- Anti-abuse stance: accepted — client-authoritative means trusting the
  client for personal progress. Cross-player surfaces (board completions →
  RP awards on the server's copy, rescue jobs) get server-side sanity checks
  (e.g. can't complete a rescue for a dungeon index above your synced
  unlock).

## §3 api-time `pmd` module (new)

Follow the `goals` module template (`src/app-modules/goals/`). All routes
`@UseGuards(JwtAuthGuard)`, user from `@AuthUser()` — **except** reads whose
answer is the same for every player and which guests must reach: the clock
reads (`board`, `raid`, `daily`, doc 21 §4.2), the home and player-card reads
(doc 22 §6.2) and the market board. Those carry `@Public()` and a named
throttle, and must never need a token. Existing Google-OAuth
JWT + shared `user` table — zero auth changes; pmd-online authenticates via
`POST /api/auth/google/id-token` (bearer tokens, avoids cross-site cookie
pain) and refreshes like the other clients.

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
at `libs/pmd-contracts/src/board-gen.ts` and `.../save-schema.ts`, alongside
`board-rewards.ts`, `daily-gen.ts`, `day-key.ts`, `market.ts`, `mission.ts`,
`paging.ts`, `raid-gen.ts`, `register.ts`, `rng.ts` and
`market-items.generated.ts`. Home:
`libs/` (e.g. `libs/pmd-contracts`) per the monorepo's shared-code rule —
keeps the client and api-time consuming identical schema + seed logic.

## §4 Quiz & starter persistence (explicit requirements)

- Completing the quiz: write `profile.quizCompletedAt` + result; **the
  player's starting leader IS the quiz's first-selected Pokémon** — create it
  as the initial roster doc, `isLeader: true`.
- On app start: quiz scene is skipped whenever `quizCompletedAt` exists
  (guest: local profile; logged-in: synced profile — so a returning user on
  a fresh device goes straight to the hub after login + restore).
- Quiz is repeatable forever from the hub quiz tent (doc 08 §6) — retakes
  add a new starter to the roster, never reset `quizCompletedAt`.

## Definition of done (M3 client / M5 server)

_Checked 2026-09-21 (docs passthrough): every box below shipped in M0–M9 and had been sitting unticked ever since — STATUS.md has claimed "M0–M9 fully implemented" since 2026-07-05. Exceptions are called out inline._

- [x] RxDB collections + SaveService with the checkpoint matrix
- [x] Quiz-completion gate in scene flow; starter = quiz result
- [x] Run-state quicksave/resume
- [x] `libs/pmd-contracts` with shared schemas + board-gen
- [x] `pmd` module in api-time with the 4 entities + endpoints, migration created
- [x] Login → restore/push flow incl. fork prompt; guest → account link merge
- [x] Origin allowlisted; e2e smoke: save, wipe IndexedDB, restore (`e2e/tests/persistence.spec.ts`). **The LOGIN leg is not covered** — Google sign-in cannot be driven headlessly, so the signed-in fork-resolution path has unit coverage only
