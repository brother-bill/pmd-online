# Wild recruit acquisition protocol — handoff plan (#2278)

Fleet job 3471, 2026-10-16. **Docs only.** This job changed this file and
[doc 28 §3.1](../design/28-guild-register.md#31-wild-recruits-the-acquisition-protocol-v1-rewritten-2026-10-16),
plus the doc 28 lines that still pointed at the withdrawn field report:
§3's `recruit` row, §9's offline row, the first Definition-of-done item,
T7a/T7b, and a pointer to this file under the ticket decomposition. No
source, entity, schema, contract, OpenAPI, migration, key or configuration
was touched, and nothing here is deployed or dispatched.

The protocol itself lives in doc 28 §3.1, and that is the normative text. This
file holds what the reviewer needs around it: what was decided and why, what
the root review must accept on purpose, tickets 2–8 with their declared paths,
and the path corrections.

**Gate:** tickets 2–8 dispatch only after a root review of doc 28 §3.1.
Every number there is a design value until ticket 4 enforces it.

## Sources read

| Tree | Commit | Equal to `origin/main` |
|---|---|---|
| `apps/pmd-online` | `1b9dc2c1e` | yes (fetched 2026-10-16) |
| `apps/api-time` | `434be53` | yes (fetched 2026-10-16; read from `/workspace/apps/api-time`, which this worktree does not check out) |
| `libs/pmd-shared/pmd-contracts` (superproject) | `da19f7261` | yes |

The audit's prior state ([`guild-register-acquisition-audit.md`](../archive/handoffs/guild-register-acquisition-audit.md))
still holds on these commits. There is no run, recruit, slot or pond route.
`isMintable` covers quiz, partner and raid only. The drain retires generic
wild requests unposted, and legacy run reports are pruned without a POST.

## Behavior (decided)

Each decision below is taken in doc 28 §3.1. The root review may overturn any
of them; the ones marked **review** are where a reviewer is most likely to
want a different answer.

| # | Decision | Alternative rejected, and why |
|---|---|---|
| C1 **review** | A wild **shown shiny on the floor** gets no slot request. It is offered locally, keeps its shiny and stays unsealed. Sealed rare coats come only from the server's roll, which can land on a plain wild, and then the offer gets its own keyed sparkle line. | (a) Show the server's coat even when the floor showed a shiny: the player watches a shiny turn plain at the offer. (b) Let the client claim the floor coat and cap it at 1/day: that makes rarity a client claim, which the brief rules out. |
| C2 | The species is **pool-checked**; the coat and gender are **server-authored**. | A server-authored species would disagree with the body that just fainted, because party floors come from the shared seed and the floor host resolves the fight. A party-wide server species list would need a server in the party loop. |
| C3 | The register origin **reuses `'recruit'`**, which is already in `RegisterOriginSchema`. The client roster origin stays `'wild'`. | A new origin would mean a contracts enum change, a server enum change and a mapping, all for the same meaning. |
| C4 | `acquisitionKey` is the reserved register uuid, and the roster entry is created under it, so `adoptRegisteredId` seals in place. | Rewriting the id on receipt (today's quiz/raid path) means a remove plus an insert, with the cast anchors following. A grant knows its id in advance, so it need not do that. |
| C5 | A slot counts **when granted**. Declined, timed-out and abandoned slots keep their count and expire. | Refunding unredeemed slots lets a client ask, look at the coat, decline and ask again. |
| C6 | The catalog must match **exactly**. On a mismatch the recruit is local and unsealed. | Accepting the previous catalog for a while is kinder during deploys, but it doubles the server's tables. That can come later as protocol v2. |
| C7 | Refusals are **logged with their code, never sanctioned**. `impossibleReports` and the register freeze are dropped. | The brief puts automatic sanctions out of scope. |
| C8 | The **pond is out of v1** and fails closed: a catch is written as today, unsealed, with no request. | Every rod and Keeper fact the server could check is a client boolean. |
| C9 | The protocol adds **no P2P wire change**. Grants are per account and never cross a channel. | Sharing grants through the floor host would make the host a verifier, which it cannot be. |
| C10 | A **new `acquisition-write` throttle bucket**, not `registry-write`. | `registry-write` is 30 an hour (`app/throttlers.ts:62`), and a busy evening of runs plus slots would hit it. |
| C11 | `immutableMismatch` compares gender **only for rows whose gender is non-null**. | Comparing for every row would refuse saves for today's rows, which all store `null`. |
| C12 | Two new design values: **60 run grants a game day** (bounds rows) and **14-day retention** after a window closes. | Both are storage hygiene, not gameplay, and the reviewer may set them freely. |
| C13 **review** | A redeemed recruit is a **full register row**: tradeable on the market, in the attestation, able to spar. | This is what doc 28 §3 always intended for `recruit`, but it means up to 8 market-eligible Pokémon an account a day. A reviewer who wants recruits seal-only (spar but not trade) should say so before ticket 4. |
| C14 | The **filing proposal is withdrawn**: no snapshot-based registration of existing Pokémon, now or later, without new server evidence. | It rested on client-authored snapshots, which the brief says do not count. |
| C15 | The offer waits at most **1,500 ms** (`BALANCE.acquisitionSlotWaitMs`) for a grant, and shows the local offer after that. | No wait means a grant could never be shown. A longer one stalls a party floor's turn behind a network call. |

**Not decided here, and not owner-only:** the copy of the three new offer
lines (the filing line, the sparkle line, the keyed title/body). Ticket 7
writes them in Chansey's voice (doc 60) in en/es/ja.

## Tickets 2–8

Ticket 1 was this architecture. Each ticket lists **every** path it may
touch, as verified on the commits above (see "Declared paths"). A ticket
that needs a path outside its list stops and reports it, and does not widen
its own lane. Acceptance follows each app's house format (CLAUDE.md /
PROJECT.md): lint, typecheck, unit tests, and integration tests for an entity
or DI change. Fleet jobs skip Playwright.

### Ticket 2 — contracts: protocol schemas

`ACQUISITION_PROTOCOL_VERSION = 1`, `ACQUISITION_RULES` (the §3.1.6 numbers,
with `rareCoatChance`), the request and response zod schemas for the three
calls, `ACQUISITION_ERRORS` (the §3.1.5 codes), and exports. No catalog yet,
no route and no client.

- Touches: `libs/pmd-shared/pmd-contracts/src/acquisition.ts` (new),
  `libs/pmd-shared/pmd-contracts/src/index.ts`,
  `libs/pmd-shared/pmd-contracts/test/acquisition.spec.ts` (new).
- Reads, does not change: `libs/pmd-shared/pmd-contracts/src/register.ts`
  (`RegisterOriginSchema` already has `'recruit'`; `MintResponseSchema` is
  reused as the redemption response).
- Acceptance: `pnpm --filter @singularity/pmd-contracts run typecheck`,
  `… run test`, `… run lint`, `… run build` (consumers resolve `dist/`).
- Depends on: the root review.

### Ticket 3 — the generated acquisition catalog

The generator, the generated file, and a spec comparing it both ways with the
client's tables (§3.1.8), plus `rareCoatChance === BALANCE.shinySpawnChance`.

- Touches: `apps/pmd-online/scripts/generate-acquisition-catalog.ts` (new,
  modeled on `scripts/generate-evolution-edges.ts`),
  `apps/pmd-online/package.json` (`generate:acquisition-catalog`,
  `validate:acquisition-catalog`, and its `--check` added to
  `validate:content`),
  `libs/pmd-shared/pmd-contracts/src/acquisition-catalog.generated.ts` (new),
  `libs/pmd-shared/pmd-contracts/src/index.ts`,
  `apps/pmd-online/src/app/shared/config/acquisition-catalog.spec.ts` (new).
- Reads: `src/app/shared/config/dungeon-spawn-tables.generated.ts`,
  `src/app/shared/config/dungeon-registry.ts`,
  `src/app/core/services/dungeon-run/dungeon-run.service.ts`
  (`buildEnemyPool`, the band filter to copy),
  `src/app/shared/lib/pokemon-data/pmd-species-adapter.ts` (`rollGender`'s
  data), `src/app/shared/config/balance.config.ts`.
- Acceptance: contracts build/test as in ticket 2, then pmd-online `lint`,
  `typecheck`, `test:dir src/app/shared/config`, `validate:content`, and the
  full `pnpm run test` once (a lib changed).
- Depends on: ticket 2.

### Ticket 4 — api-time: entities, routes, caps, enforcement

The three routes and their checks (§3.1.5–§3.1.7), the atomic counters, the
sweep, the gender rule in `immutableMismatch` (C11), and the throttle bucket
(C10). **This ticket is what makes every number real.** No migration file
(ticket 5).

- Touches:
  - `apps/api-time/src/entities/pmd/pmd-acquisition-run.entity.ts`,
    `pmd-acquisition-grant.entity.ts`, `pmd-acquisition-day.entity.ts` (new),
    `apps/api-time/src/entities/pmd/index.ts`;
  - `apps/api-time/src/mikro-orm.config.ts` (the `entities` list);
  - `apps/api-time/src/app-modules/pmd/acquisition/acquisition.controller.ts`,
    `acquisition.service.ts`, `acquisition-sweep.service.ts`,
    `acquisition-core.module.ts`, and their `*.spec.ts` (new folder, shaped
    like `market/`);
  - `apps/api-time/src/app-modules/pmd/pmd.module.ts` (`forFeature`, the
    controller, the core module import);
  - `apps/api-time/src/app-modules/worker/worker.module.ts` (the sweep's
    `@Cron`, as `PmdMarketCoreModule` is wired);
  - `apps/api-time/src/app-modules/pmd/dto/index.ts` (the `createZodDto`
    wrappers);
  - `apps/api-time/src/app/throttlers.ts` (`acquisition-write`);
  - `apps/api-time/src/app-modules/pmd/registry-mirror.ts` and
    `registry-mirror.spec.ts` (gender for non-null rows);
  - `apps/api-time/src/app-modules/pmd/pmd-acquisition.integration.spec.ts`
    (new: concurrent 8th slot, an idempotent replay, the redemption race, a
    replay after expiry, a gendered save refusal).
- Reads, does not change: `pmd.service.ts` (`mint()` is the race pattern to
  copy, `reconcileRegister` stays as is), `game-clock.ts` (`pmdToday`),
  `market/idempotency.decorator.ts` (imported as is),
  `pmd-registered-pokemon.entity.ts` (no column change: `gender`,
  `originKey` 64 and `provenance` already fit).
- Acceptance: api-time `lint`, both tsconfigs, `test`, `test:integration`
  (entities and DI changed); state in the handoff that **a migration is
  required** (ticket 5).
- Depends on: tickets 2 and 3 (the catalog is what checks 4, 7 and 11 read).

### Ticket 5 — operator: the migration

**Operator-run, never an agent** (PROJECT.md, "Migrations — never hand-write
one"; the runner refuses a diff touching `src/migrations/**`). The operator
runs `pnpm exec mikro-orm migration:create` on ticket 4's entities, reads the
`up()` for strays, and applies it.

- Touches: `apps/api-time/src/migrations/Migration<stamp>.ts` (generated),
  `apps/api-time/src/migrations/.snapshot-tahatime_dev.json`, committed
  together.
- Acceptance: `guidelines/workflow/running-a-migration.md`.
- Depends on: ticket 4 merged. Deploying it is behind the owner's existing
  deploy gate; this plan adds no gate of its own.

### Ticket 6 — client: the acquisition client and its persistence

The calls, the persisted keys, the redemption queue and its drain pass
(§3.1.9's last paragraph). There is no gameplay call site yet, so nothing
asks for a slot until ticket 7.

- Touches:
  - `src/app/core/services/registry/registry.service.ts` and
    `registry.service.spec.ts` (`requestRunGrant`, `requestSlot`, `redeem`, a
    `pendingAcquisitions` pass in `drain()`; `isMintable` does **not**
    change);
  - `src/app/shared/lib/registry/registry-types.ts` (`QueuedAcquisition`),
    `src/app/shared/lib/registry/registry-queue.ts` (retirement by
    `redeemBy`) and `registry-queue.spec.ts`;
  - `src/app/core/services/database/database.service.ts`
    (`PmdRunState.acquisitionRunKey`, `PmdTownRecords.pendingAcquisitions`),
    `database.schema.ts` (version bumps of `pmdRunStateSchema` and
    `pmdTownRecordsSchema`, exactly one migration strategy each),
    `save-schema.fixture.ts` (regenerated with `pnpm run
    generate:save-schema-fixture`, never by hand), `town-records-schema.spec.ts`;
  - `src/app/core/services/save/save.service.ts` (town-record defaults; the
    run state round-trip);
  - `src/app/core/services/dungeon-run/dungeon-run.service.ts` (holds
    `runKey`, writes it on park, reads it on resume);
  - `src/app/shared/config/balance.config.ts`
    (`acquisitionSlotWaitMs`);
  - `public/i18n/en.json`, `es.json`, `ja.json` (`story.register.sync.*`
    lines for a refused or expired redemption, if the Register shows one).
- Reads: `core/services/clock/server-clock.service.ts`,
  `core/services/auth/pmd-auth.service.ts`,
  `shared/lib/dungeon/progression/evolution.ts` and `EVOLUTION_EDGES` (the
  drain's forward-evolution match).
- Acceptance: pmd-online `lint` (with `--no-cache`, since contracts types
  changed), `typecheck`, `test:dir` on the touched folders while iterating,
  then the full `pnpm run test`, which includes
  `database.migration-round-trip.spec.ts`; `validate:story-keys` if keys
  changed.
- Depends on: tickets 2 and 3. It can merge before ticket 4 deploys,
  because with no server route every call is a refusal and fails closed.

### Ticket 7 — client: the recruit slot, solo and party

The call sites: the run grant at floor 1, on joining a party run under way
and on resume (skipped for raid, Pit, dojo and tutorial runs and for
guests), the slot request inside
`onWildRecruit` after the cap check (C1, C15), the offer showing the granted
identity, and `addToRoster` under `acquisitionKey` with the granted coat and
gender. The offer's title and body become keys. Party behavior is §3.1.10,
and it needs **no** multiplayer file change.

- Touches:
  - `src/app/core/scenes/dungeon/dungeon.scene.ts` (`onWildRecruit` at
    `:3378`, the run-start and resume hooks);
  - `src/app/shared/lib/dungeon/turn-system/turn-engine.ts`, only if the
    `dungeon.log.recruit.offer*` line has to follow the granted coat
    (`:6495-6502`) — say so in the PR if it is touched;
  - `src/app/core/scenes/dungeon/wild-recruit-acquisition-wiring.spec.ts`
    (new: granted, timed out, refused, shiny-on-floor, declined, a party
    floor);
  - `src/app/shared/lib/registry/acquisition-cap.spec.ts` (the guard order
    `canAddToRoster` → slot → `addToRoster` must still pass, and the spec
    widened if the call shape moves);
  - `public/i18n/en.json`, `es.json`, `ja.json` (`dungeon.log.recruit.*` and
    the offer keys);
  - `src/app/i18n-keys.spec.ts`, only if a template-literal key family is
    added.
- Reads, does not change: `shared/lib/dungeon/progression/recruitment.ts`,
  `shared/lib/dungeon/turn-system/enemy-spawner.ts`,
  `shared/lib/multiplayer/protocol.ts` (`RunStartPayload.runId` →
  `partyRunId`), `shared/lib/multiplayer/parse.ts`,
  `core/services/party/party-session.service.ts`,
  `core/services/party/floor-sync.service.ts`,
  `core/services/party/party-rejoin.service.ts`.
- Must stay green with identical outputs:
  `src/app/shared/lib/dungeon/turn-system/combat-replay.golden.spec.ts`
  (nothing new draws from `gameplayRng`).
- Acceptance: as ticket 6, plus `validate:story-keys`.
- Depends on: ticket 6.

### Ticket 8 — pond: server-owned eligibility (architecture), and the v1 pin

There are two parts. (a) A pin spec: a pond catch never reaches
`RegistryService` and never queues anything (v1 fails closed, §3.1.13).
(b) An architecture section for a pond protocol whose rod and Keeper
eligibility the server owns. It never takes a client boolean, and never
counts a raid clear as freeing a Keeper. Docs plus one spec; implementation
would be a later plan.

- Touches: `src/app/core/services/fishing/fishing-catch-lands.spec.ts`
  (the pin), `docs/design/27-fishing.md` and `docs/design/28-guild-register.md`
  §3.1.13 (the architecture).
- Reads: `src/app/core/services/fishing/fishing.service.ts` (`rollAtBite`
  `:423`, `resolvePokemon` `:553`), `src/app/shared/lib/fishing/fishing-roll.ts`,
  `src/app/shared/config/fishing.config.ts` (`rodUnlocked`/`bestRod`
  `:104-129`), `src/app/shared/config/fishing-pools.generated.ts`,
  `src/app/core/services/progress/progress.service.ts` (`isCleared`), and
  `dungeon.scene.ts:5475` (the raid guard on `recordClear`).
- Depends on: nothing; it may run beside 2–7.

## Declared paths

**What could be checked.** The #2278 plan's ticket bodies, with their
guessed `touches` lists, are on the fleet board. This container cannot read
them: `scripts/fleet.mjs` is not logged in, and neither repository nor any
earlier job transcript holds a copy. Job 3455 was given this same brief and
stopped at a session limit before writing anything. So the guessed lists
could not be diffed line by line. Instead, the lists in "Tickets 2–8" above
were each checked against `origin/main` on the three commits in "Sources
read", and they are meant to **replace** the board's lists wholesale. Every
existing path named above exists. Every path marked "new" does not exist
yet, and its parent folder does.

**Corrections.** These are the paths a planner who could not read the
submodules would most plausibly have guessed, with what is actually there:

| Plausible guess | Actual on `origin/main` |
|---|---|
| a PMD OpenAPI file (`libs/contracts/openapi/paths/pmd.yaml`, `apps/api-time/openapi.yaml`) | **None exists.** `libs/contracts/openapi` covers no `/pmd` route. PMD's wire contract is zod in `libs/pmd-shared/pmd-contracts`, wrapped by `nestjs-zod` DTOs in `apps/api-time/src/app-modules/pmd/dto/index.ts`; Swagger is emitted at runtime from the decorators (`src/swagger.ts`, off in production). No ticket touches an OpenAPI file |
| `apps/api-time/src/app-modules/pmd/registry/**` or `pmd-registry.service.ts` | No such folder or file. The register lives in `pmd.controller.ts` (`:340-393`), `pmd.service.ts` (`reconcileRegister :385`, `claimRaid :1328`, `mint :1380`), `registry-mirror.ts`, `registry-key.service.ts`. The new routes go in a new `pmd/acquisition/` folder (ticket 4) |
| `apps/api-time/src/app-modules/pmd/entities/**` | Register entities are `apps/api-time/src/entities/pmd/*.entity.ts` plus `index.ts`. (Only `plots/` keeps entities inside its module) |
| `apps/api-time/src/config/mikro-orm.config.ts` | `apps/api-time/src/mikro-orm.config.ts` |
| throttle numbers in the pmd controller | named in `pmd.controller.ts:81-83`; the numbers are in `apps/api-time/src/app/throttlers.ts` |
| an agent-written migration | operator-only, `src/migrations/` + `.snapshot-tahatime_dev.json` (ticket 5) |
| contracts inside a submodule | `libs/pmd-shared/pmd-contracts` is in the **superproject**, not in `apps/pmd-online` or `apps/api-time`; consumers read its `dist/` (build after a change) |
| `libs/pmd-shared/pmd-contracts/src/registry.ts` | `libs/pmd-shared/pmd-contracts/src/register.ts` (origins `:299`, `REGISTER_CONFIG :26`, `MintResponseSchema`); the roster origin enum is `save-schema.ts:136` |
| `core/services/recruit/**`, `core/services/recruitment/**`, `shared/lib/dungeon/recruitment.ts` | none. The roll is `shared/lib/dungeon/progression/recruitment.ts` plus `turn-engine.ts:6467` `tryWildRecruit`, and the offer and roster write are `core/scenes/dungeon/dungeon.scene.ts:3378-3427` |
| `shared/config/spawn-tables.ts` | `shared/config/dungeon-spawn-tables.generated.ts` (generated by `scripts/generate-spawn-tables.ts`); the per-floor filter is `dungeon-run.service.ts:860`, and coats roll in `shared/lib/dungeon/turn-system/enemy-spawner.ts:282` |
| `core/services/multiplayer/**` | none. Party services are `core/services/party/*` (`party-session`, `floor-sync`, `party-rejoin`, …), and the wire is `shared/lib/multiplayer/protocol.ts` + `parse.ts`. **v1 changes none of them** (C9) |
| the pond as `features/fishing-3d/**` | that is the presentation. The roll and the roster write are `core/services/fishing/fishing.service.ts`, `shared/lib/fishing/fishing-roll.ts` and `shared/config/fishing.config.ts` |
| `src/assets/i18n/*.json` | `public/i18n/en.json`, `es.json`, `ja.json`; the unit gate is `src/app/i18n-keys.spec.ts` |
| `core/services/server-clock/**` | `core/services/clock/server-clock.service.ts` |
| `combat-replay.golden.spec.ts` under `shared/lib/combat/` | `shared/lib/dungeon/turn-system/combat-replay.golden.spec.ts` |
| save/database as one file | `core/services/save/save.service.ts` (`addToRoster :839`, `adoptRegisteredId :1022`); `core/services/database/database.service.ts` (`PmdRunState :416`, `pendingRunReports :530`), `database.schema.ts`, `save-schema.fixture.ts` (generated) |

## What the root review should check

1. C1 and C13, the two decisions most likely to be wanted the other way.
2. The numbers in doc 28 §3.1.6, especially the two new ones (C12) and the
   1,500 ms wait (C15).
3. That no step of §3.1.5 reads a client timestamp, seed, coat, species dex
   number or snapshot as evidence.
4. That the pond stays out (§3.1.13), and that ticket 8 is architecture, not
   a route.

## Verification of this job

- `git diff --stat` in `apps/pmd-online` shows exactly the two docs (below).
- pmd-online has **no docs lint**: no markdown script in `package.json`, no
  markdownlint config, and `pnpm run lint` is eslint over TypeScript. No spec
  reads either file. `prettier --check` is not a gate for docs either: it
  flags doc 28 as it stood on `origin/main`, and doc 62 and the audit, just
  as it flags these two.
- What was checked instead: every table's column count is consistent, no
  code span inside a table holds a `|`, backticks balance in every
  paragraph, every relative `.md` link resolves, both files end in a
  newline, and every existing path named in this file was confirmed present
  on the commits above.
- No unit or e2e suite was run, because no code changed.
