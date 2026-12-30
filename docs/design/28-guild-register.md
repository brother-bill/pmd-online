# 28 — The Guild Register: verified Pokémon and items, the roster cap, pagination

_Provenance: **written by the owner** (PR #18, 2026-09-11, from the owner's decisions of the same day). Automated jobs have since edited it in place as each part shipped._

_Status: first pass, 2026-09-09, from the owner's decisions of the same day.
Binds [doc 24](24-trading-and-market.md) (only registered goods trade),
[doc 25](25-dojo-pvp.md) (only registered Pokémon spar) and the umbrella
[doc 19](19-town-features.md) §4–§5. Persistence stays split exactly as
doc 09 says — with one carve-out this document defines: **a verified record
is server-authoritative, and the client-authoritative assumption stops at
its edge.**_

**The owner's words:**

> A server minted pokemon is one that comes from an official raid, or starter
> pokemon/personality quiz pokemon. any other pokemon is unverified, and we
> can later add a way for users to verify their client side pokemon based on
> certain criteria. We need to make this fair for all players. Our assumption
> about client authoritative shouldn't apply to verified items/pokemon. An
> unverified item can't be placed on the market. Verified pokemon get a
> badge/status icon, and they are the only ones that can be used for battles
> with other players. Need to set a cap of number of pokemon a player can
> have. Let's make it 1,000 max per player. Need to set pokemon free to make
> space for more. We should paginate the pokemon pages too.

---

## §1 Fiction: Form 4-B

Chansey runs the team desk and wants exactly one thing (doc 20 §4.1): your
paperwork, correct. The **Guild Register** is that paperwork made real. A
Pokémon on the register is *registered*: the guild vouched for where it came
from, its name is on the charter roll, and the guild's seal sits on its card.
Anything else on your team is *unregistered* — Chansey is not saying it is
not yours; she is saying she has no form for it, and *"the mats don't take
unfiled fighters, dear. Nothing personal. It's regulation."*

That is the whole fiction, and it maps one-to-one onto the mechanism: the
register is a server-held roll; the seal is a badge; the dojo's sparring
mats and Pelipper's Post accept only sealed cards. The Register page lives at
Chansey's desk, next to the team card, and the Town Charter (doc 19 §2.1)
lists it as the sixth thing the guild keeps.

---

## §2 What "verified" means, precisely

| | **Unregistered** (today's everything) | **Registered** |
|---|---|---|
| Record of identity | roster entry in RxDB (`PmdRosterEntry`, id `${slug}-${Date.now()}`) | **`pmd_registered_pokemon` row on api-time**, server uuid, immutable facts |
| Authority over identity (species, shiny, gender, origin) | client | **server** — the row is created only by a server code path (§3) and never from a client payload |
| Authority over gameplay state (level, xp, moves, PP, IQ, held item, stat boosts) | client | client, **mirrored on sync** and hashed into the attestation (§5) so peers and the market see one consistent version |
| Can be listed / parceled (doc 24) | never | yes — the vault's Pokémon rows *are* register rows with `holder = vault` |
| Can spar against other players (doc 25) | never | yes, and only these |
| Can be used solo (dungeons, dojo mazes, home, fishing) | yes | yes |
| Badge | none | the guild seal on every card and list row, plus the text label "Registered" |
| Set free | client delete | client delete **and** the server row moves to `released` (final) |

The line the owner drew is kept exactly: the client-authoritative rule
(doc 09 §2) still governs every unregistered thing and every *gameplay
stat*; it does **not** govern the identity of a registered Pokémon or item,
which the server holds and the client only mirrors.

**Items.** The same split already exists for items in doc 24: a *registered
item* is a `pmd_vault_item` row. Unregistered items (bag, storage, loot,
catches, wares) can never be listed. There is no item badge in the bag — the
Vault tab *is* the badge — because bag items are stackable and anonymous; a
registered item is a vault row until withdrawn, at which point it becomes an
ordinary, unregistered stack (doc 24 §2.4, the one-way door).

---

## §3 Sources: how a Pokémon becomes registered

Every register row carries `origin` and `provenance` (doc 24 §3.1's shape).
At launch there are exactly three mint paths, and each is a server event the
server already witnesses or can be made to witness cheaply:

| Origin | Event | Server side today | Change |
|---|---|---|---|
| `starter` | The personality quiz's starter (`SaveService.completeQuiz`, `save.service.ts:86`, stamps `heroRosterId`) | none — the quiz is client-only | `POST /pmd/registry/starter { nature, species }` on quiz completion; server validates `species` against the shared quiz result table for `nature` (the pairs already live in the quiz config; move the table to `libs/pmd-shared/pmd-contracts`), mints one row. **Retakes** (doc 08 §6, unlimited) mint too, capped at **one registered starter per nature** (16) so a retake loop cannot farm the roll. **Newcomers** (approved by the owner 2026-12-22, not built; `docs/implementation/personality-quiz-length.md`, "Generation 5 to 9 starters"): a nature may also claim its newcomer, the third Pokémon it offers, and it is still one row per nature |
| `partner` | The partner pick after the first quiz (`recruitPartner`, `:103`, stamps `partnerRosterId`) | none | same route with `kind: 'partner'`; exactly one per account, species validated against `PARTNER_CANDIDATES` (also to contracts) |
| `raid` | The weekly raid prize (`dungeon.scene.ts:3272-3308`, `hasClaimedRaid`/`markRaidClaimed` on `storyFlags`) | none — the claim is a client flag | the `PmdRaidClaim { user, weekKey }` row doc 24 §2.3 proposes; `POST /pmd/raid/claim` mints the prize Pokémon as a register row (species/shiny per the shared `raid-gen` table for that week — the server rolls shiny itself, `raidShinyChance` moves to the server side of the table) |
| `vault` | Market buy / parcel accept | doc 24 | the row changes `holder`, never identity |
| `recruit` | A wild recruit the server granted once the player accepted its offer (§3.1, protocol v1) | none — recruitment is owner-authoritative on the client | **Not built (architecture 2026-10-16).** Run grant, slot grant and redemption under `/pmd/registry/acquisition/*`; the server authors the coat and gender, pool-checks the species against a generated catalog and caps the rate (§3.1) |
| `event` | later: festival drops, "Wonder Mail" eggs | — | authored server events |

**What the server can and cannot vouch for, stated plainly.** For all three
launch origins the *species and shiny* are server-decided or server-checked
against a shared deterministic table, so identity is genuinely
server-authoritative. The *claim that the event happened* is a client call in
the quiz and raid cases (the quiz has no server side; the raid clear is
asserted). Both are bounded by uniqueness rows (one partner, sixteen starters,
one raid claim per week), so the worst a forged client can do is register the
same small set of Pokémon an honest player registers — it cannot mint a
legendary it did not earn, because the table for that week or nature decides
the species, not the payload. That is the fairness property that matters.

### 3.1 Wild recruits: the acquisition protocol, v1 (rewritten 2026-10-16)

_Status: **architecture only** (automated job 3471, #2278). Nothing in this
section is built, and **every number in it is a design value until ticket 4
enforces it** — the ticket split, the declared file paths and the decisions
taken here are in
`records/handoffs/wild-recruit-acquisition-protocol.md`.
This replaces the 2026-09-09 "field report" (`run/start` + `run/end`,
`PmdRunReport`), which was never built. That design asked the server to
believe a recruit list posted after the run, anchored on a client
`startedAt` and a client seed, and nothing in it stopped a client from
claiming a shiny on every report. The owner's rule it served still stands:_

> "when in a dungeon and leaving it, if a pokemon recruited in that players
> party for that run, is not part of the dungeon they are in, then its not
> possible for them to have obtained that pokemon. In that case, they stay
> unverified."

#### 3.1.1 What exists today

Read on pmd-online `1b9dc2c1e`, api-time `434be53` and `libs/pmd-shared/pmd-contracts`
at superproject `da19f7261` (each is its `origin/main`).

| Piece | Where | State |
|---|---|---|
| Recruit roll | `turn-engine.ts:6463` `tryWildRecruit` | runs on the KILLER's client only, on its own `gameplayRng` stream, after a leader KO of a non-boss enemy (`recruitment.ts:1-17`, the NETCODE note) |
| Species and coat of the wild | `enemy-spawner.ts:282` | rolled at spawn from the floor pool (`dungeon-run.service.ts:860` `buildEnemyPool`), in the seeded section, so every party member sees the same coats; a shiny floor logs `dungeon.log.floor.shiny-nearby` (`dungeon.scene.ts:3242`) |
| Offer | `dungeon.scene.ts:3378` `onWildRecruit` | cap check, then a `DialogService.confirm` whose title and body are **inline English** (`:3397-3398`) |
| Roster write | `dungeon.scene.ts:3410` → `save.service.ts:839` `addToRoster` | `origin: 'wild'`, id `${slug}-${Date.now()}`, gender from `rollGender` on `Math.random` (`:901`) |
| Register call | `registry.service.ts:528` `isMintable` | quiz, partner and raid only. A wild recruit is never posted; old generic requests for one are retired unposted by the drain (`:712`), and legacy `pendingRunReports` are pruned, never posted (`:758`) |
| Server routes | `pmd.controller.ts:340-393` | starter, partner, raid claim, release, list, attestation. **No run, recruit, slot or pond route** |
| Register row | `pmd-registered-pokemon.entity.ts` | unique `(user, origin, originKey)`; `RegisterOriginSchema` (`register.ts:299`) already lists `'recruit'`; `mint()` (`pmd.service.ts:1380`) always writes `gender: null` |
| Save check | `pmd.service.ts:385` `reconcileRegister`, `registry-mirror.ts:92` `immutableMismatch` | refuses a save that changes species, dexNo or shiny of a held row (evolution excepted); **gender is not compared** |
| Write throttle | `app/throttlers.ts:62` | `registry-write`: 30 per hour, shared by every mint route |

#### 3.1.2 The protocol in one paragraph

The server authors the recruit's **identity** — species, dex number, coat
and gender — and hands it to the client **after the player accepts the
offer** (owner, 2026-12-09, #6029: refusing a recruit must not use up a
registration slot). The offer is the local one, the wild the floor showed.
On a yes the client asks for the slot, writes the roster entry under the id
the server reserved with the granted identity, and *redeems* the grant,
which creates the register row with that same identity. A rare coat granted
to a wild that was plain on the floor is revealed as it joins, in a keyed
log line. So redemption only seals what is already on the roster. Nothing
is re-skinned when the seal lands, and nothing is re-skinned when it never
does.

#### 3.1.3 What the server can vouch for, and what it cannot

The server never sees a floor, a fight or a recruit roll. A grant is
therefore **bounded plausibility** about the event, and **server authority**
about the identity and the rates:

| Fact | Kind | Bounded by / decided by |
|---|---|---|
| The player was in that dungeon | plausibility | a run grant for a dungeon the catalog supports, within 12 h of its server receipt |
| The recruit came from that floor | plausibility | `floor` within the dungeon's catalog depth, never lower than the run's last slot, and reached no faster than 15 s a floor from the run's server receipt |
| The species could have been there | plausibility | exact membership in the catalog pool for `(dungeonId, floor)` |
| A KO happened, the roll succeeded, the player said yes | plausibility | nothing but the caps; the server cannot see any of it |
| Level, moves, IQ, held item | client state | mirrored on sync like every register row (§4); not part of identity |
| Dex number | **server** | from the catalog, never from the request |
| Coat (rare or plain) | **server** | a server CSPRNG roll at the catalog's `rareCoatChance`, and at most one rare grant per game day |
| Gender | **server** | a server CSPRNG roll on the catalog's ratio for the species |
| How many, how often | **server** | 3 slots a run, 8 slots a game day, from server receipt times only |
| Which row exists, and once | **server** | one register row per slot, created only by redemption |

What this buys, plainly. A modified client that never entered the dungeon
can still be granted what an honest player of that dungeon could be granted:
at most 3 slots a run and 8 a day, species from the real floor pools, and a
rare coat at the real rate, at most once a day. It cannot choose a species
from outside the pool, cannot choose its coat or gender, cannot replay a
grant twice, and cannot backdate anything. That is the same fairness
property the three launch origins have (§3), and it is not anticheat:
multi-account farming for the market is not stopped by this protocol.

#### 3.1.4 Keys

Every key is minted by the **server** when the run or slot is granted, and
persisted by the client before it is relied on. The client mints only the
`Idempotency-Key` it sends with each write (a UUID, the market's existing
`IdempotencyKey` decorator), so a retry through a dropped response returns
the same grant instead of disclosing a second attempt.

| Key | Minted | Persisted by the client in | Meaning, uniqueness |
|---|---|---|---|
| `numberKey` (uuid) | with the run's number, before its first floor, or on its way for its later floors | the live `DungeonRunService`, and `PmdRunState` beside `coatSalt`, or in its `lateNumber` (so a parked run resumes with both) | one run number. A party's members all name the one their starter was given, and so does every resume of the run |
| `runKey` (uuid) | at the run grant | nothing: the live `DungeonScene` holds it until the visit ends | one run of one account. Unique per user. Party members never share one |
| `slotKey` (uuid) | at the slot grant | the redemption queue entry | one authorized recruit offer. Becomes the register row's `originKey`, so `(user, 'recruit', slotKey)` admits exactly one row |
| `acquisitionKey` (uuid) | at the slot grant | the roster entry's `id` and the queue entry | the id the register row WILL have. The roster entry is created under it, so redemption adopts the seal in place (`adoptRegisteredId` with equal ids, `save.service.ts:1022`) and no id is ever rewritten |

**A parked run does not keep its `runKey`** (corrected 2026-12-25; this
table said it did, and no build ever stored it). A resume opens a run of its
own, as a reload and a party join do. Rest and leave names the `runKey` it had in the
save's `suspendedRun`, and no resume reads it back. What a parked run
keeps is its number.

**The run's number** (2026-12-25). A fresh dungeon run or Pit run of a
signed-in player asks for one from the square, once it has its floors' seed:
`POST /pmd/registry/acquisition/numbers`
`{ protocolVersion, dungeonId, layoutSeed }` → `{ numberKey, dungeonId,
coatNumber, issuedAt }` (`RegistryService.requestRunNumber`). The
`coatNumber` becomes the run's coat salt (`DungeonRunService.setCoatSalt`,
`floor-contents.ts`), so the floors' shiny coats and a story boss's are
rolled from it, by the formulas pmd-contracts shares (`coat-roll.ts`, held
to the game by `coat-roll-vectors.spec.ts`).

- The square waits at most `BALANCE.runNumberWaitMs`. With no answer by
  then, or signed out, the run sets out on a coat salt of its own, and may
  ask again on its way (below). The run keeps why (`NoRunNumber`):
  `signed-out`, `day-cap` (a 409 `acquisition.run-day-cap`), `busy` (a 429),
  `refused` for any other answer that is no, or `no-answer`, a 5xx included.
- In a party the starter asks, before the run start goes out, and the run
  start carries both (`RunStartPayload.coatSalt`, `numberKey`); a member's
  answer to a rejoiner does too. A build from before the field rolls the
  same coats and names no number. Without a number they carry the starter's
  reason (`noAccount`, or `noNumber` for the others), so the starter's
  answer is the one every member is told. A member's own is never asked for.
- A parked run keeps both (`PmdRunState` v25), on this device, in the cloud
  save and in the server's record of a Rest and leave.
- Every run grant of the run, a member's and a resume's included, names it
  (`numberKey`).

**A number that comes on the way** (owner 2026-12-30; the server's half is
api-time's `docs/design/registering-pokemon.md` §12). A run that started
without its number because no answer came asks again, once on each new floor,
in the background (`LateRunNumber`, `scenes/late-run-number.ts`). Nothing
waits for it.

- **When.** After `no-answer` or `busy`, from the next floor on. After
  `day-cap`, once a new game day has begun. After `signed-out` or any other
  no, never. Not from a boss arena, and not on the floor a resume lands on.
  The run keeps the first day it may ask (`numberAskDay`), on its parked row
  and in the run start, so a resume and a new host go on asking. A run parked
  before that field does not ask.
- **What it is for.** The request names `fromFloor`, the floor after the one
  underfoot. An answer that comes once that floor is being left is dropped, and
  the next one asks anew. The run keeps the number beside the coat salt it had
  (`LateNumber`): the floors before `fromFloor` stay on that salt, their coats
  and the marks of what was taken on them, and the ones from it on roll from
  the number. So `DungeonRunService.coatSalt` and `numberKey` take a floor.
- **Filing.** On `fromFloor` the scene opens a run under the number, as a
  resume does, with the bag the run was entered with. What joined before stays
  with the run before (`acquisitionRunOf`), and a shiny from there is never
  filed. If the grant comes back without the number (a Pit run on another day),
  the shinies are as on a run that has none.
- **Party.** Only the floor host asks, and only while every member's game says
  it knows this (`PeerPresence.lnv`): one older build, and the run stays without
  a number. The host offers the number, each member says it can still take it,
  and only then does the host say go (`LateNumberMessage`). It says so only
  while no way off its floor is open, so it reaches everybody before the stairs
  vote can end. Whoever takes it tells the others, so a host that goes offline
  halfway leaves nobody behind. A rejoiner is told by the run start
  (`RunStartPayload.lateNumber`), and by the host until it has said it has it.
  A link that stalls longer than the stairs vote can still make one member late:
  it takes the number from its next floor on, and never changes a floor that
  stands. A build from before this that joins between the go and the next floor
  rolls that floor's old coats; the shared floor's hash finds that and the
  host's floor replaces it.
- **The Pit.** In an order of the day it asks only on the day it began, as the
  server takes it.
- The row holds it from the moment it comes (`noteRunLateNumber`, `PmdRunState`
  v29: `lateNumber`, `numberAskDay`), and so do the cloud save and the record of
  a Rest and leave.

#### 3.1.5 The three calls

Every request carries `protocolVersion` (`ACQUISITION_PROTOCOL_VERSION`,
`1`). Run and slot requests also carry `catalogVersion`. None of the three
carries a timestamp, a seed or a coat, and the server would not read one.

**1. Run grant** — `POST /pmd/registry/acquisition/runs`
`{ protocolVersion, catalogVersion, dungeonId, partyRunId?, numberKey? }` →
`{ runKey, dungeonId, floors, grantedAt, slotsUntil, numberKey? }`.
Asked once per run instance, in the background, when a signed-in player's
run in a supported dungeon begins: on floor 1, on joining a party run that
is already under way, or on resuming a parked run.
Refused when the protocol version is not the server's or the catalog
version is neither the server's nor the one before it (#7062), the
dungeon is not in the catalog, or the account has spent its run grants for
the game day (60, a design value whose only job is to bound rows). `partyRunId` is `RunStartPayload.runId` (`protocol.ts:86`). It is
stored for the audit trail and is never evidence of anything.

Since #6247 the run grant also carries `loadout`, the bag the run carried
in (one `{ itemId, qty }` row per bag slot, `runItemRows`), and `saveSlot`
when it is not slot 1. It is not a second request: once a run starts, its
bag is in no uploaded save, and this is the one request every expedition
entry already makes, a resume and a party join included. A retry carries
the same loadout. Neither field can refuse or slow the grant, and neither is
in the idempotency hash: api-time compares the loadout with the slot's last
save after the grant is written, as a report-only signal. The entries that
ask no grant (a raid, the Pit, a dojo bout, the tutorial, a story run, a
dungeon outside the catalog, signed out) carry no loadout, and
`run-grant-entry.ts` says why for each. Rest and leave uploads the bag of
whatever it parks, with the save, as `PutSaveRequest.suspendedRun`
(`SyncService.pushSuspendedRun`).

**2. Slot grant** — `POST /pmd/registry/acquisition/runs/:runKey/slots`
`{ protocolVersion, catalogVersion, floor, species }` →
`{ runKey, slotKey, acquisitionKey, species, dexNo, shiny, gender, floor,
grantedAt, redeemBy }`.
Asked when the recruit roll has succeeded, the roster cap check has
passed and the player has accepted the offer. The checks run in this order, inside one
transaction (§3.1.6). The first one that fails refuses with a keyed code
and writes nothing:

| # | Check | Code on failure |
|---|---|---|
| 1 | `protocolVersion` supported, `catalogVersion` is the server's catalog or the one before it (#7062, option A; the slot is checked against the catalog its run was opened under) | `acquisition.protocol-unsupported` / `acquisition.catalog-mismatch`, whose body also names the server's `catalogVersion` |
| 2 | the run is this account's | `acquisition.run-unknown` |
| 3 | received before `slotsUntil` (run grant + 12 h) | `acquisition.run-expired` |
| 4 | `1 ≤ floor ≤` the dungeon's catalog depth | `acquisition.floor-out-of-range` |
| 5 | `floor ≥` the run's last granted slot floor | `acquisition.floor-regressed` |
| 6 | received `≥ grantedAt + (floor − 1) × 15 s` | `acquisition.pace` |
| 7 | `species` is in the catalog pool for `(dungeonId, floor)` | `acquisition.species-not-in-pool` |
| 8 | the run holds fewer than 3 slots | `acquisition.run-cap` |
| 9 | the account holds fewer than 8 slots this game day | `acquisition.day-cap` |
| 10 | coat: rare only if no rare was granted this game day AND the CSPRNG roll lands under `rareCoatChance`; plain otherwise. Never refused | — |
| 11 | gender from the catalog ratio (null when genderless). Never refused | — |
| 12 | write the grant: server receipt time, `redeemBy = receipt + 48 h`, a fresh `slotKey` and `acquisitionKey` | — |

Exhausted rare allowance is not a refusal and is not disclosed: the slot is
simply plain. Nothing tells the client that a coat was withheld.

**3. Redemption** — `POST /pmd/registry/acquisition/redeem`
`{ protocolVersion, slotKey, acquisitionKey }` → the existing
`MintResponse` (`register.ts`), whose `pokemon.id` is `acquisitionKey` and
whose `origin` is `'recruit'`.
The body names keys only. Species, coat, gender, level, name and dates come
from the grant row, never from the request. In order:

1. The grant is this account's, and its `acquisitionKey` matches →
   otherwise `acquisition.grant-unknown`.
2. A register row for `(user, 'recruit', slotKey)` already exists → return
   it with `alreadyMinted: true`. **Idempotent replay returns the same row**,
   even after `redeemBy`.
3. Received before `redeemBy` → otherwise `acquisition.grant-expired`.
4. Fewer than 1,000 active register rows → otherwise
   `acquisition.roster-cap`. The grant stays redeemable until `redeemBy`.
5. Insert the row and stamp the grant `redeemedAt`, in one transaction. A
   lost unique-index race re-reads the winner, as `mint()` does today.

The catalog is not rechecked at redemption: the grant already passed it, and
a deploy between the two must not void an honest recruit.

**A catalog refusal, end to end** (#7062). The run grant echoes the catalog
it was opened under, and the client drops a grant whose `catalogVersion` is
not its own (`RegistryService.requestRunGrant`), so a server that accepts
the previous catalog answers with that catalog, never its newer one. A
`catalog-mismatch` refusal's body is
`{ statusCode, code: 'acquisition.catalog-mismatch', message, catalogVersion }`,
`catalogVersion` being the server's current catalog. The client reads it
with `AcquisitionCatalogVersionSchema` (`parseAcquisitionCatalogVersion`) and
takes null when the body names none (an api-time from before #7062) or
names something malformed. On every run or slot refusal with that code,
`RegistryService.acquisitionWrite` hands the server's catalog to
`AcquisitionCatalogMismatchService`, without holding up the answer. It
does two things, at most once per pair of catalogs per tab:

1. **Reports the pair once per device**: a Sentry warning
   (`CrashReportService.reportCatalogMismatch`, fingerprint
   `acquisition / acquisition catalog mismatch / <verdict>`), tagged with
   both catalogs (12 hex each), the running and served builds, and the
   verdict from comparing them: `stale-client`, `same-build` or `unknown`.
   The pairs already sent live in localStorage
   (`pmd-acquisition-catalog-mismatch-reported`).
2. **Takes the stale-build path** (`AppUpdateService.staleBuildSuspected`,
   the generalized #6246 chunk-miss path, under the same once-per-build
   guard): when the server serves another build, the tab saves and reloads
   once, or puts the update prompt up while a dungeon floor is held, which
   is where a run's refusal lands. The same build served does nothing,
   since a reload would bring back the same catalog.

The dungeon log line (`story.register.acquisition.catalog-mismatch`) no
longer promises that a reload fixes it. It says the records do not match
this version, that recruits join without a seal for now, and to take the
update if the game offers one.

#### 3.1.6 Caps, atomically

| Rule | Value (design) | Counted from |
|---|---|---|
| Slots per run | 3 | granted slots on the run row, whether or not redeemed |
| Slots per game day ("disclosed attempts") | 8 | granted slots on the account's day row, keyed `gameDayKey(server receipt)` (`game-clock.ts` `pmdToday`) |
| Rare coats per game day | 1 | granted rare slots on the same day row |
| Pace | 15 s a floor | `slot receipt − run grant receipt ≥ (floor − 1) × 15 s` |
| Run window | 12 h | slots are granted only within 12 h of the run grant's receipt |
| Redemption window | 48 h | from the slot grant's receipt |
| Run grants per game day | 60 | the day row; bounds storage, not gameplay |
| `rareCoatChance` | 1/1024 (1/256 until 2026-12-19) | `BALANCE.shinySpawnChance`, mirrored into contracts with a spec holding the two equal, as `rosterCap` is |

A slot counts the moment it is granted, redeemed or not. A timed-out
request or a reload keeps its count, because a cap that refunded unredeemed
grants would let a client ask, look at the coat, decline and ask again. A
declined offer cannot fish for coats for a simpler reason: a decline asks
nothing (#6029). The client asks for the slot only after the player
accepts, so a refusal never reaches the server and costs no slot. A client
that asks before its offer is answered only burns its own limit.

One transaction holds checks 2–12. The run and day counters move by
conditional updates (`… SET slots = slots + 1 WHERE slots < 3`, and the
same for the day's slots and rares), so two tabs racing for the 8th slot
cannot both win. A counter that did not move is the cap refusal. Two
requests with one `Idempotency-Key` resolve to one grant through a unique
`(user, idempotencyKey)` index. The same mechanism stops a retried run
grant from opening a second run.

#### 3.1.7 Clocks, windows, retention

- **Only server receipt times anchor anything.** Run `grantedAt`, slot
  `grantedAt`, `redeemBy`, the day key and the row's `createdAt` are the
  server's. The client's `recruitedAt` stays on the roster entry as
  presentation. A request sent late (a slow network, a phone woken from
  sleep) is judged on when it arrived, which can only make it stricter.
- **The 12 h window** is the run's. A parked expedition resumed after it
  plays on normally, and its recruits are local and unsealed.
- **The 48 h window** is the offline window, and it is the only one. A slot
  can only be granted online. If the connection drops after the grant,
  the queued redemption has 48 h from the grant's receipt. A run that
  started offline never gets slots retroactively, because a run grant asked
  for later starts its pace clock later, and that clock never runs
  backwards.
- **Retention.** Run rows, grant rows and day rows are purged 14 days (a
  design value) after their window closes, by a sweep in the API worker
  like the market's. A redeemed grant's facts are copied into the register
  row's `provenance` first, and that is the permanent record. A replay after
  the purge finds no grant and is refused; the unique index means it could
  never mint twice anyway.
- **Client side**, a queued redemption is retired on a receipt, on a
  `grant-expired`/`grant-unknown` refusal, or once `redeemBy` is a day past
  by `ServerClock` (`core/services/clock/server-clock.service.ts`).

#### 3.1.8 The catalog

`libs/pmd-shared/pmd-contracts/src/acquisition-catalog.generated.ts`, written by a
pmd-online generator exactly as `EVOLUTION_EDGES` is (`pnpm run
generate:acquisition-catalog`, with a `--check` in `validate:content`):

- one entry per dungeon a wild recruit can happen in: a `DUNGEON_REGISTRY`
  dungeon with a non-empty `DUNGEON_SPAWN_TABLES` pool. The client never
  asks for a tutorial, Pit, dojo or raid run, free-roam or the secret room.
  Those are run modes, not dungeons of their own: the first three are flags
  on `DungeonRunService` (`dungeon-run.service.ts:339-342`), and a raid
  wears its source dungeon's id (`raid-config.ts`). So the server cannot
  tell them from an ordinary run of the same dungeon. A modified client
  that asks anyway is checked against that dungeon's ordinary pools and
  depth, which bounds it the same way;
- its regular floor depth (`DungeonDef.floors`), so a boss arena past it
  fails closed;
- its pool as `{ species, floors: [min, max] | null }`, the same
  band filter `buildEnemyPool` applies. Secondary terrain only narrows a
  pool, so membership in the whole floor pool is the exact check;
- a species table of `dexNo` and gender (`'N'`, fixed `'M'`/`'F'`, or a
  male ratio), from the same `@pkmn` data `rollGender` reads;
- `ACQUISITION_CATALOG_VERSION`, a hash of the canonical JSON of all of the
  above, so any content change changes the version without anyone
  remembering to bump it.

A client spec (`shared/config/acquisition-catalog.spec.ts`, modeled on
`evolution.spec.ts`) compares the catalog with the registry and the spawn
tables in both directions. The server supports the catalog it was built
with and the one before it (#7062, option A, owner 2026-12-20), so a tab
left open across one content deploy keeps its sealed recruits. Before
that, the server supported exactly its own catalog, and every open tab lost
its seals at each deploy until it reloaded, even when the reloaded bundle
carried the same catalog. A client the server still refuses gets
`catalog-mismatch` and plays on with unsealed recruits (§3.1.5, "A catalog
refusal, end to end"). That fails closed. Two cases remain where it does:

- **Frontend ahead of the server.** A site deployed before api-time carries
  a catalog the server has never seen. A reload cannot help, since it is the
  server that is behind; the report says so (`same-build`, the server's
  catalog named), and the seals come back when api-time deploys.
- **Two catalogs behind.** A tab open across two content deploys carries a
  catalog older than the previous one. It is refused, and the stale-build
  path reloads it onto the served build.

#### 3.1.9 The online slot, end to end (solo)

1. **Run start.** Signed in, a supported dungeon, not a raid, Pit, dojo or
   tutorial run: ask for the run grant in the background, and keep `runKey`
   for this visit (a resume asks for its own, §3.1.4). No answer, no
   `runKey`: every recruit of this run is local, exactly as today.
2. **KO and roll.** Unchanged, on the killer's own `gameplayRng`. Nothing in
   the protocol draws from that stream, so solo seeded runs and
   `combat-replay.golden.spec.ts` are untouched.
3. **Cap check**, unchanged, before anything is asked, so a full roster
   never spends a slot.
4. **The offer** is always the local one: the species, level and floor coat
   the wild showed (`story.dungeon.recruit.body` / `body-shiny` and their
   titles). It says nothing about the register, because nothing has been
   asked yet. Until 2026-12-09 the slot was asked before the offer and the
   offer showed the granted coat with a filing line; that spent a slot on
   every refusal (#6029).
5. **The local entry** goes on the roster the moment the player accepts,
   before any request, so a page that closes during the wait keeps the
   recruit (2026-12-24, #7776).
   **Slot request**, only once the player has accepted, when there is a
   `runKey` and the wild was **not** shown shiny (decision C1 in the
   handoff). The client waits at most `BALANCE.acquisitionSlotWaitMs`
   (1,500 ms, a design value) and checks that the grant names the species
   it asked about, with the dex number the client has for it. A grant that
   fails that check, or arrives late, is dropped and the recruit joins as
   the local one. The server still counts it, as an abandoned slot. A rare
   coat granted to a plain wild is revealed as it joins: the keyed log line
   `dungeon.log.recruit.sparkle` says so in words, beside the shiny sound
   and sparkle.
6. **Join.** With a grant, in this order: the queue entry in
   `pmdTownRecords.pendingAcquisitions`, naming the local entry it
   `replaces`, then `SaveService.takeGrantedIdentity`, which writes that
   entry again under `acquisitionKey` with the granted coat and gender (a
   `null` gender is a genderless species) and removes the local one, then
   redemption. Without a grant the local entry stays, unsealed. A page that
   closed between those two writes is settled on the next town visit or
   dungeon entry (`RegistryService.settleReplacedRecruits`), with no request.
   A crash between any two steps fails closed. A queue entry with no roster entry is retired
   unposted, and a roster entry with no queue entry is never redeemed.
7. **Redeem.** A receipt goes through the checks `postRegistration`
   already makes (`registry.service.ts:496-504`: the id, `active`, the
   holder, the origin, species, dexNo and shiny), with `'recruit'` as the
   expected origin and the granted gender added. Then comes
   `adoptRegisteredId` in place, and the unlock ledger's `register-mint`
   row as for every mint. Refused or expired: the recruit stays caught and
   unsealed, and its **species, coat and gender never change**, because
   they were the granted ones all along.
8. **Decline**, a closed dialog, or the run ending under the offer: no
   request, no roster write and no queue entry. No slot was asked, so none
   is spent.

The redemption queue is drained beside the mint queue, under the drain's
existing pacing and budget, and **only** for an entry whose roster row still
exists under `acquisitionKey` with the granted species, dexNo, coat and
gender — or with
a forward evolution of that species along `EVOLUTION_EDGES`, with the same
coat and gender. Anything else is retired without a request. The generic
`isMintable` list does not grow. A `'wild'` origin in `pendingRegistrations`
is still retired unposted, as the audit requires.

#### 3.1.10 Party runs

**Decided: the species is pool-checked, and the coat and gender are
authored by the server.** A server-authored species cannot work in a
party. Every member's floor comes from the shared run seed (doc 10 §2), the
floor host resolves the fights (doc 55), and the KO'd body on screen is
whatever that seed spawned. A species the server picked would disagree with
the body that just fainted. A per-floor species list shared by the party
would need a server in the party loop, and there is none.

- **Per account, always.** Each member asks for their own run grant, holds
  their own `runKey`, and spends their own caps. No grant, `runKey` or
  identity ever crosses the P2P wire. The run's `numberKey` does, in the run
  start (§3.1.4), and `parseRunStart` reads it. Teammates learn of a seal the way they do today: presence `vf`.
- **Private RNG.** The recruit roll stays on the killer's private
  post-generation stream. The coat and gender come from the server's
  CSPRNG, never from `gameplayRng`, the run seed or `Math.random`, so a
  grant can neither desync the party nor be predicted from the seed.
- **The shared seed is not evidence.** Neither a run nor a slot request
  sends it (the number's request does, §3.1.4). The server cannot
  regenerate a floor, and a seed in a request would look like proof it is
  not. `partyRunId` links members' runs in the audit and does nothing else.
- **Host and members behave the same.** The floor host grants nothing,
  vouches for nobody and holds no one's keys, so a host migration changes
  nothing. A recruit on a party floor still joins the roster with no body
  (doc 51 §3 E). Its slot and seal are the recruiter's alone.
- **Late joiners and rejoiners** ask for a run grant on entry. Their pace
  clock starts at that receipt, so a slot on a deep floor soon after
  joining can be refused for pace. That recruit is local, and nothing else
  changes.
- **Abandoned slots** (a grant that timed out, or a disconnect or a reload
  between the grant and its redemption) stay counted and expire unredeemed.
  A refusal is not one: a declined offer, or a dialog closed by a run end,
  asks for no slot at all (#6029). **Missed
  slots** (offline, no `runKey`, a cap reached, an unsupported floor, a
  version mismatch, a wild shown shiny) are today's local recruit,
  unsealed, with nothing queued.

#### 3.1.11 The register row

- **Origin: reuse `'recruit'`.** It is already in `RegisterOriginSchema`
  and the entity's comment, and it means a server-granted wild recruit. The
  client's roster `origin` stays `'wild'`, its side of the same question
  (`save-schema.ts:136`). No enum changes on either side.
- `originKey = slotKey` (36 characters, inside the column's 64), and
  `id = acquisitionKey`. `provenance` is
  `{ route, protocolVersion, catalogVersion, runKey, slotKey, dungeonId,
  floor, grantedAt, redeemedAt, gameDayKey, rareCoatChance, partyRunId? }`,
  written once and never edited.
- `gender` is the granted one, the first register origin to carry a
  non-null gender. Ticket 4 adds gender to `immutableMismatch` **only for a
  row whose gender is non-null**, so existing rows (all null) and their
  saves are untouched.
- **`putSave` treats it like every row.** The mirror is copied on sync, a
  re-skin is a keyed 400, and evolution moves `species`/`dexNo` forward
  along `EVOLUTION_EDGES` while the coat and gender stay. A recruit that
  evolved while its redemption was queued is minted with the granted
  identity, and the next save moves the row forward. Before redemption,
  the roster entry's uuid id names no row. The save reconciliation looks it
  up, finds nothing and keeps the entry as an ordinary unverified Pokémon,
  so it is not taken for a foreign row.
- Once active, a redeemed recruit is a full register row. It is in the
  attestation (§5), it can be listed and parceled (doc 24), and a vault
  withdrawal makes it terminal like any other.

#### 3.1.12 Offline, local and historical Pokémon

Every Pokémon recruited offline, as a guest, before this protocol, in a run
with no `runKey`, or in a slot the server refused, stays **unsealed and
fully playable** — party, storage, dungeons, home, evolution, everything
but trading and sparring, as today (§2).

A catalog mismatch is one such missed slot, and since #7062 a rarer one:
the server accepts the previous catalog too, and what it still refuses is
reported once per device and sent down the stale-build reload path
(§3.1.5, §3.1.8).

**No route seals an existing local Pokémon by assertion.** Redemption names
a server grant by its keys, and the grant was written before the roster
entry existed. There is no request that says "this Pokémon of mine". None of the
following counts as evidence of anything: a posted species or name, a
shiny flag, a level, a timestamp, a local or shared seed, a run id, a
synced snapshot (`PmdSave.blob`/`previousBlob`, client-authored), an unlock
ledger entry, a local `registered` flag or `origin`, or presence `vf`.

**The filing proposal is withdrawn.** The earlier draft of this section
proposed filing an existing Pokémon (`POST /pmd/registry/file`,
`origin: 'filed'`, "Form 4-B literally") after N synced snapshots over D
days, for a fee. It rested on exactly that snapshot evidence, so it is not
in this protocol and is not a button to build. `'filed'` stays in
`RegisterOriginSchema` for admin and support grants only. A future filing
path needs its own server-side evidence and its own review. Form 4-B as the
fiction of §1 is unchanged.

#### 3.1.13 Pond catches: not in v1

Rod and Keeper eligibility exist only on the client. `bestRod` and
`rodUnlocked` (`fishing.config.ts:104-129`) read local rank, catch count and
story beats, and `rollBite`'s `isKeeperFreed` is `progress.isCleared`
(`fishing.service.ts:432-436`), a local clear record. The server has no
witnessed clear, rod or cast to check a pond grant against. So the pond
**stays out of protocol v1 and fails closed**. A catch is written as today
(`origin: 'pond'`, `resolvePokemon`, `:553`), unsealed and playable, and no
grant, queue entry or request is made for it.

Any future pond protocol must start from server-owned eligibility, and
[doc 63](63-pond-eligibility-evidence.md)'s verdict below is that none can
be built today. Two rules bind it. It never accepts a client boolean or
flag (`isKeeperFreed`, a rod id, `hasLinesBeat`, a catch count) as
eligibility. And it never treats a raid clear as freeing a Keeper: a raid
run wears its SOURCE dungeon's id (`raid-config.ts`), which is why the
client already skips `recordClear` for raids (`dungeon.scene.ts:5475`).

[Doc 63](63-pond-eligibility-evidence.md) (2026-10-16) is the evidence check
that ticket 8 asked for. No server-owned producer of rod or Keeper eligibility
can be built today, and no existing server table or route witnesses either
fact. So the pond stays fail-closed as this section says, and doc 63
recommends that no pond implementation ticket be filed.

#### 3.1.14 Out of scope

- an admin approval queue, or any per-Pokémon human review;
- a blanket anticheat claim. The protocol bounds rates and identity and
  cannot see play (§3.1.3);
- a generalized ledger mint, a generic run report, or a new client origin
  in the `isMintable` list;
- paid fees for registration;
- automatic sanctions. Refusals are logged with their code; nothing freezes
  an account or a register, and the old `impossibleReports` threshold is
  dropped;
- boss revisit recruits and Pit trial prizes, which this protocol leaves
  unsealed.
  (Owner, 2026-12-24: bosses can be registered, and in the Pit the prize on
  every 100th floor. They are filed by receipt, §3.1.16.
  [Doc 103](103-pit-mini-bosses.md) is the Pit's design.)

#### 3.1.15 Versioning

`ACQUISITION_PROTOCOL_VERSION` (contracts) is `1`. It is bumped by any
change to a request or response shape, a check's meaning, a key's meaning,
a cap's counting rule or the catalog's shape. It is not bumped by a pool
change, which moves `ACQUISITION_CATALOG_VERSION` by itself. A server
refuses versions it does not speak with `protocol-unsupported`, which the
client treats as a missed slot. A server keeps redeeming grants of every
version it issued until their `redeemBy`.

The catalog has a window of two (#7062, option A): a server accepts run and
slot asks under its own `ACQUISITION_CATALOG_VERSION` and under the one it
replaced, and names its own in a `catalog-mismatch` body. The client
reports a refused pair once per device and reloads only when the server
serves a newer build than the tab runs (§3.1.5, "A catalog refusal, end to
end"). The limits of that window, a site ahead of api-time and a tab two
catalogs behind, are in §3.1.8.

---

#### 3.1.16 A yes is kept, and gets its receipt

Built 2026-12-25 behind `BALANCE.recruitReceipts`, switched on with the list
and the desk of §3.1.17. It takes the place of the slot (§3.1.9 steps 5 to 7) for a wild
Pokémon, and of the bare mark for a boss that joins and a Pit trial's prize.

**The yes is stored first.** `KeptRecruitsStore.keep` writes everything the
Pokémon is made of (its roster id, species, level, moves, gender and coat) to
`pmdTownRecords.pendingReceipts` (schema v12, `waiting-receipts.ts`). The mark
that this shiny or this boss was taken (`bossesTaken`) goes down in the same
write. `join` then writes the Pokémon and takes that half off the row. The
next town visit or dungeon entry writes one an earlier page did not get to
(`RegistryService.settleReplacedRecruits`), online or not, once. One that
joined and was set free stays gone.

| The game closes… | On the next start |
|---|---|
| while a beaten shiny is asking | the resume asks again ([doc 03](03-bosses-and-recruitment.md) §3) |
| right after the yes | the Pokémon is written, under the same id |
| in the instant after a yes to a boss, or as a trial pays | the same; a prize with no room on the roster is held at the register |
| with no connection | the Pokémon is there; its receipt waits in the save |

**Then its receipt.** `RecruitReceiptsService` asks
`POST /pmd/registry/acquisition/receipts` for each wild Pokémon that joined on
an expedition, naming it as it joined, so one that has evolved since is still
the same Pokémon. It is asked for in the background: after each yes, at each
new floor and town visit, when the browser is back online, and when an account
signs in. A waiting receipt names the account that said yes, and no other
account asks for it. With no account there is none, also not after signing in.

**A boss and a Pit prize have one too** (`bossReceiptAsk`), asked for the same
way:

- the boss of the dungeon, on an expedition, in the coat it was fought in and
  on the floor it was fought on;
- the shiny of a Pit trial whose floor divides by 100 (`isPitReceiptFloor`),
  however deep. The one on any other trial floor has none, and the log says so
  and names the next floor whose shiny has.
- A prize with no room on the roster is held at the register under the id and
  with the gender its receipt names, and joins as that Pokémon once it is
  claimed (`RegistryService.claimPrize`).
- The boss of a story descent has one too. It stands on the descent's last
  floor (`STORY_DESCENTS.floors`, which counts the boss's own), higher up than
  the dungeon's own boss. The catalog lists those floors (`storyDescents`), and
  the receipt is asked for with the `floor` of the fight, which a waiting one
  keeps in the save. `acquisitionBossOnFloorIn` is the one lookup, here and on
  the server. A descent fought against a crew has none: none of a crew joins.
- A server from before `floor` ignores it and refuses such a shiny for good, so
  a build that sends it ships after the server that reads it.
- A mini boss of the Pit that joins ([doc 103](103-pit-mini-bosses.md) §2.3), in
  either coat, on a run with a number (`pitMiniReceiptAsk`, the kind
  `pit-mini`). It is asked about under the id its question names
  (`shinyRosterId`), as the Pokémon that joined. The receipt comes back as a
  boss's.
- A server from before `pit-mini` refuses a whole request that holds one. So
  that kind goes in requests of its own, after the others, and once refused it
  is not asked for again until the page is loaded anew. It waits in the save
  until then.

- A run the register has not opened yet waits in the same list and is opened
  under the key it was first asked with, however long that takes.
- `issued`, `acquisition.not-eligible` and `acquisition.run-unknown` settle a
  receipt. Any other answer keeps it for `BALANCE.receiptRetryMs`, and no
  answer keeps it for the next try.
- The list is one of its own because a tab on an older build retires what it
  cannot read from `pendingAcquisitions`.
- Waiting receipts are not in the Register page's count. The desk says how
  many have not arrived yet.
- `recruit-yes-reload.spec.ts` closes the page at each row of the table.

#### 3.1.17 The list and the desk

Built 2026-12-25. The player picks who to register, from the receipts that
are still open (`GET /pmd/registry/acquisition/receipts`). One list,
`RecruitRegisterPaneComponent` over `OpenReceiptsService`, in two places:

- **After a run**, in a window of its own once the results are closed
  (`RegisterListService`). The results' button says it is next. It holds
  everything still open, from any run.
- **At Chansey's desk**, on the Team Register's "To register" tab, whose number
  is how many this save can register now. Her walk-up prompt says the number
  too, and so does the card of each such Pokémon, with its last day.

**The window opens once per Pokémon.** Closing it, by whatever way, is an
answer: the newest receipt it showed goes into the profile's settings
(`registerListAnswered`). Until then the next town visit opens it, after
everything else that visit has to show, which covers a page that closed on
it, a run left by Rest and leave or given up from the board, and a register
that did not answer in `BALANCE.registerListWaitMs`. On a day with no place
left it stays closed.

**A pick is stored before it is sent**, as a `pick` row beside the receipts
(`waiting-receipts.ts`), and is sent again by the same passes until the
register answers for it (`POST /pmd/registry/acquisition/register`). Sent
twice it is registered once. `registered` gives the Pokémon the register's id
and the seal (`RegistryService.sealRegistered`), also when it has evolved
since it joined. A refusal that says no ends the pick and the receipt stays
on the list, or leaves it when it is final. Any other answer keeps the pick.

**The question to join says it first.** Under it stands one line
(`RegisterListService.askLine`, `story.register.ask.*`): can this Pokémon be
registered after the run, and how many places are left today.

- The yes or no is the rule its receipt is asked under: `receiptWanted` for a
  wild one, `bossReceiptAsk` for a boss, `pitMiniReceiptAsk` for a mini boss of
  the Pit. A rescued Pokémon that asks in town and a wild shiny of the Pit get
  no receipt, so the line says no and leaves the number out.
- A boss that is not shiny is told the boss places left (`placesFor`).
- The number is the one the open list came with (`OpenReceiptsService.placesToday`),
  read in town or as the run opens. The question never waits for it: one
  from another game day, or never heard, is left out, and asked for behind
  the question. With no place left the line says "from tomorrow".
- With no account, or in a build with no server, there is no line.

- A receipt whose Pokémon is not in this save is on the desk's list and says
  so. The window after a run leaves it out. So with a prize that is still held
  at the register: its row says to claim it first.
- Places are the register's word (`RegistrationPlaces`): the list ticks no more
  than there are, and says so. A boss that is not shiny has places of its own
  among them.
- When the register asks for the save first (`acquisition.save-first`), the
  game sends it and then the pick again, except inside a run, whose end sends
  the save.
- With no account, the first Pokémon that joins says once per save what that
  means (`registerNoAccountSaid`).
- A signed-in player's expedition or Pit run that starts without a number says
  so in the log, by its reason (`DungeonScene.sayNoRunNumber`): the host has no
  account, or no connection, which is only ever said when no answer came. The
  day's runs used up is said over the field too, on the first floor
  (`story.register.run.day-limit`, owner 2026-12-30). It takes no input and a
  press puts it away. Any other refusal, a resume, and a party on an older
  build say nothing at the start.
- **A shiny that joins and can't be registered says so as it joins**, whatever
  the reason (`story.register.run.shiny-stays`, `RegisterListService.shinyLine`,
  owner 2026-12-30). The reason is one of these: no receipt is asked for it, or
  the player has no account. A build with no server never says it.

| Joins with no receipt | What the player is told |
|---|---|
| A shiny on a run with no number: a wild one, a boss, a mini boss of the Pit | The question to join says it can't be registered. Once it joined, the shiny line: in the log and over the field, or for a boss in the box that says it joined |
| A shiny met in a hidden room, one the register has no draw for, one whose species it does not list on that floor, any wild shiny of the Pit or of a story descent | The same |
| A Pit trial's prize on a run with no number | The shiny line, in the log and over the next floor |
| A Pit trial's prize on a floor that does not divide by 100, on a run with a number | Its own line, which names the next one that can be registered (`trial-unregistered`) |
| A Pokémon in its ordinary coat in any of those places, or a mini boss in its ordinary coat on a run with no number | The question to join says it. Nothing after |
| Anyone who joins a player with no account | The window about accounts, once per save. A shiny: the shiny line too, every time |
| A rescued Pokémon that asks in town | The question to join says it. Nothing after |
| One whose receipt was asked for and refused for good later (`FINAL_REFUSALS`) | Nothing: it is not on the list after the run |

## §4 The server model

Entities (api-time, `src/entities/pmd/`, `TimestampedEntity`,
`@ManyToOne(() => User)`, registered in `mikro-orm.config.ts` `entities`;
**migration operator-run**):

```ts
PmdRegisteredPokemon {
  id: uuid;                       // the identity; the client roster entry uses it as its id
  user;                           // current owner
  holder: 'roster' | 'vault' | 'listing' | 'parcel';
  species: string; dexNo: number; shiny: boolean; gender: 'M'|'F'|null;
  origin: 'starter'|'partner'|'raid'|'vault'|'event'|'filed';
  provenance: jsonb;              // mint event + transfer chain (doc 24 §3.1 shape)
  mirror: jsonb | null;           // last synced gameplay state: level, moves, iq, statBoosts, heldItem
  mirrorHash: string | null;      // sha256 of a canonical serialization of `mirror`
  status: 'active' | 'released' | 'transferred';
  releasedAt?: Date;
}
PmdRaidClaim { user; weekKey; pokemonId; }   // unique (user, weekKey)
```

`PmdVaultPokemon` from doc 24 §3.1 **collapses into this entity**: a vault
Pokémon is a register row with `holder: 'vault'`. Doc 24's ledger,
provenance and conservation rules apply unchanged; the register is the one
table both features read.

**Mirror on sync.** `putSave` (`pmd.service.ts:65-87`) gains one step: for
every roster entry whose `id` matches a register row of this user with
`holder: 'roster'`, copy the gameplay fields into `mirror`, recompute
`mirrorHash`, and — the only rejection — refuse the blob with a keyed 400 if
the entry's `species`/`shiny`/`dexNo` disagree with the row (a client tried to
re-skin a registered Pokémon). A roster entry claiming a register uuid the
user does not hold is stripped from the accepted blob and logged.

**Evolution is not a re-skin** (2026-09-28). Evolving at the Luminous Spring
(doc 12) is the one legitimate way a registered Pokémon's species changes,
and the register learns it from the next synced save: a species that the
row's species evolves into — forward only, one step or several, along the
Spring's own edges — moves the row's `species`/`dexNo` to the evolved form,
with the dex number from the shared table. The edges are
`EVOLUTION_EDGES` in `libs/pmd-shared/pmd-contracts`, generated from the client's
`evolutionTargets` (`pnpm run generate:evolution-edges`); `evolution.spec.ts`
fails when the two disagree. A registered Pokémon may also change between
the forms of one `REGISTER_FORM_SWAPS` group (Lycanroc's three, owner
2026-12-15, #6651): the Spring turns a Lycanroc into the form of the current
hour (`hourFormSwapFor`; once, and only for a Lycanroc from before the hour
rule, since owner 2026-12-19: doc 12), and the register accepts any change inside the
group through `registerSpeciesChange`, with the coat and gender kept as for
an evolution. The hour is the Spring's to enforce, since the server has no
clock to check it against. The groups are the client's `HOUR_EVOLUTIONS`
targets, and `evolution.spec.ts` fails when the two disagree. Backwards,
across a branch (Vaporeon to Jolteon), or off the line is still the keyed
400 for everything else. What was minted stays in `provenance`, which is never
edited. Until this landed the register did not know about evolution at all,
so a player who evolved a registered Pokémon had **every** save refused —
boot and checkpoint alike — and the server kept the last save from before it.

**Cap.** `PmdSaveBlobSchema.roster` gets `.max(BALANCE.rosterCap)` (1000) in
`libs/pmd-shared/pmd-contracts`, and the register enforces `count(user, status active)
≤ 1000` on every mint (§6).

**Set free.** `POST /pmd/registry/:id/release` — the row goes `released`,
final; it can never be re-added, sold or listed. The client never waits for
it. The roster entry is deleted locally first, so the roster cap counts it as
gone at once, online or off. Then `RegistryService.release()`:

- **Stores the batch first.** The registered ids go into
  `pmdTownRecords.pendingReleases` as one entry, and only then does
  `release()` resolve and the first request leave. A tab closed at any
  moment after that loses no id. Signed out, it is stored and nothing is sent.
- **Sends in the background, one request per id.** One pass runs at a time:
  a set-free and the drain on hub entry (`syncPending()`) share it, so an id
  is never out twice at once, and a batch stored while a pass runs is sent by
  that pass or by one right behind it.
- **Keeps its progress.** Each id the server confirms, or refuses for good
  (a 4xx other than 401, 403, 408, 425 and 429), leaves the stored batch
  before the next is sent. A pass that stops keeps only the ids still to send.
- **Has its own budget:** `REGISTRY.drainReleaseBudget` (60) a pass, spaced by
  `drainSpacingMs`, against the server's 300 an hour (doc 93 §3.2). Mints and
  redemptions keep `drainWriteBudget` (6). What is left waits for the next
  hub entry or set-free, so a batch of 200 takes four passes.
- **Stops** on a 429 (every register write then waits for `Retry-After`),
  when no answer comes, when the account or the save changes, and after
  `releaseMissLimit` (3) failed answers in a row. One id the server keeps
  failing on is passed over and asked about again next time.

The Register notice counts the Pokémon still to release, not the batches.

**Pagination** — see §7.

---

## §5 Fairness in sparring: the attestation

Doc 25's sparring is P2P and has no server in the loop, so "only registered
Pokémon may spar" needs a way for a *peer* to check a claim the server made.
The mechanism is an **attestation**: a short document the server signs and
the client carries into the lobby.

```
GET /pmd/registry/attestation
→ { payload: base64(json), sig: base64(ed25519) }
payload = {
  user: <player card id>, teamName, rankTier, issuedAt, expiresAt (+24h),
  pokemon: [{ id, species, dexNo, shiny, mirrorHash, level, moves[] }, …]   // holder = roster, status active
}
```

- The server signs with an **Ed25519 private key** held in api-time's env;
  the **public key ships in the client bundle** (`environment.registryPublicKey`)
  and in `libs/pmd-shared/pmd-contracts` so both sides agree on the canonical JSON.
  Verification is `crypto.subtle.verify` in the browser — no library.
- The dojo lobby (doc 25 §4.3, doc 26 §3's `SeqTable` seats) exchanges
  attestations as part of `dojoStart`. Each peer verifies the signature,
  the expiry, and that every Pokémon the opponent seats is (a) in the
  attestation and (b) matches the declared level and moves. A mismatch is a
  refused seat with a keyed reason — never a silent downgrade.
- **Level sync** (doc 25 §5.1) still applies on top: the attested level is
  the *ceiling*, the ruleset cap is the level used.
- **Offline face.** The attestation is cached in `pmdTownRecords.attestation`
  until `expiresAt`; a player whose connection drops mid-session keeps
  sparring for the rest of the day. With no cached attestation the Spar tab
  shows Chansey's line about unfiled fighters and the solo mazes stay open.
  Guests have no register and therefore no attestation: solo only, said in
  one keyed line.

What this buys, honestly: species, shininess and the *synced* level/moveset
of every combatant are verifiable by every peer. Damage rolls remain
attacker-computed and owner-applied (doc 25 §4.5) — the attestation makes
the *inputs* to a fight honest; it does not arbitrate the fight. Together
with "no ranked mode" (doc 19 §5.1) that is a fair game between friends and
a pointless game for a cheater, which is the design goal.

> **Gap found 2026-10-15 (doc 62).** As specified above the attestation is a
> bearer document: it names an account, not the peer presenting it, so a
> copy verifies from any other peer. Doc 62 binds it to a device key and a
> per-lobby seat proof, and splits the backend and client work into lanes.

---

## §6 The roster cap: 1,000

`BALANCE.rosterCap = 1000` — one number, in `shared/config/balance.config.ts`,
mirrored as the contracts `max()` above. It counts every roster entry: party,
storage, residents (doc 22 §7), pond catches (doc 27). Item storage keeps its
own rank-based cap (doc 04); this is separate.

Behavior at the cap, one rule everywhere: **the acquisition is refused with a
keyed line, never silently lost.** Wild recruit prompt does not appear
("Kangaskhan has no shelf left"), fishing refuses the catch (doc 27 §5), a
market withdrawal of a Pokémon stays in the vault with the line, a raid prize
stays claimable on the register until space exists. The line names the
remedy: *set some free at Chansey's desk*.

**Set free** is a first-class action at the team desk: one Pokémon from its
cell's menu, several through the select mode. Either way there is one
confirmation, `ReleaseConfirmDialogComponent` (owner 2026-12-06), which names
every Pokémon, what it holds and that the item goes to storage, and warns that
registered Pokémon lose their seal for good. Then the local delete
(`SaveService.releaseFromRoster`, which banks each held item into storage) and
the server release for registered ones (§4). The hero and partner cast anchors
(`heroRosterId`/`partnerRosterId`) cannot be freed — the story needs them
(doc 13 §13) — nor can the leader (a save always has one), and the UI says so
instead of hiding the option. Freeing is a
soft delete on the server (status), a hard delete locally (the RxDB row goes;
the save is the player's).

**Spare duplicates, all at once** (#7371, owner 2026-12-21). The select mode has
one button for them beside "Select this page". With the Duplicates filter (§7)
off it reads "Show duplicates" and turns the filter on. With it on it reads
"Select all duplicates" and marks every spare of the view, on every page; once
they are all marked it unmarks them. Marks made on anyone else stay either way.

- **What a spare is**: `spareDuplicates` (`roster-duplicates.ts`), read through
  `SaveService.spareDuplicates(filters)`. Copies share a species, a coat and an
  arrived form. They are grouped over the whole roster, party included, and one
  copy of each group is kept before the view's filters narrow the answer, so one
  of each always stays. Favorites, the party, raid prizes and gifts are never
  marked this way, though the player can still mark them one by one.
- **Keeping one out**: a press on a marked cell unmarks it for this time. The
  favorite star keeps it out every time. There is no second flag.
- **Who can never be marked** (`permanentReason`): the hero, the partner, the
  leader, and any Pokémon that joined as a starter or a partner, which quiz
  retakes can make many of. Neither a press, nor "Select this page", nor the
  duplicates button takes them; they carry the ⚓, and a press says why. This is
  stricter than what can be freed: a retake's starter can still be set free from
  its own cell's menu.
- **The confirmation** says which ones are shiny in words, and says that one of
  each stays when every mark is a spare (over the whole roster, whatever the
  view). Its list scrolls between the title and the two buttons, on a phone too.

**Gummis for the spares** (#7371). The owner's words, 2026-12-22: "1 Gummi per 5
spares freed together, a spare shiny counts as 5, at most 3 a day". The numbers
are `BALANCE.duplicateThanks` and the arithmetic is `duplicateThanks`
(`duplicate-thanks.ts`), which the confirmation and the release both read.

- **How many**: a plain spare is 1 point, a shiny one 5, and every 5 points of
  one release give 1 Gummi, at most 3 a game day. Points left over are lost, and
  the confirmation says so before the player says yes.
- **Which**: all of one type, the type with the most points among the paying
  spares, both types of a dual-type Pokémon counted. A tie goes to the first in
  `GUMMI_TYPES` order.
- **What pays**: a copy that leaves at least one of its `duplicateKey` on the
  roster, party included. When every copy goes, one of them earns nothing, and
  that is a copy that would not have paid anyway if there is one. Only `wild`,
  `boss`, `pond`, `egg` and `unfiled` pay. The others
  can be had without a limit, so `quiz`, `partner`, `minecraft`, `brobot`, `vault`, `gift` and `raid` never do.
- **Where**: any release at the team desk, from the select mode or one cell's
  menu. A pond catch let go on its card is not one. The reward is an item in the
  player's own save, never a Pokémon, a seal, tickets or Post Poké, and
  setting free works the same without it, offline or as a guest.
- **Once**: the save works it out from what was really freed. The day's count
  and what is owed are one profile write (`settings.spareThanks`) in the
  release's own save operation, then the grant row, then what is owed is struck
  off. A tab closed in between finishes on the next `ItemGrantService.drain`,
  under the same grant id. The count, not the grant id, is the cap, and a stamp
  ahead of today is clamped to today (`healGameDayStamp`).

---

## §7 Pagination: a thousand rows on a retro list

Three surfaces render the roster today and load it whole
(`SaveService.getRoster()`, `save.service.ts:119`): the storage dialog, the
team desk, and the Pokémon selector used by residents and the Post. At 1,000
entries a whole-list render is slow on a phone and unusable with a d-pad.

**Client — page-based, not virtual-scrolled.** The house list is a retro
menu with a cursor (ticket #150), and a cursor wants pages: *Page 3 / 20*
in the frame's header, `PageUp`/`PageDown` and the pad's shoulder buttons
(`LibGamepadButton.L1/R1`) to page, arrows within the page, `Home`/`End`
to jump. `BALANCE.rosterPageSize = 50`. A `RosterQueryStore` (signals) holds
`{ page, pageSize, sort, filter }` and derives the visible slice from the
RxDB query — RxDB itself does `.find().sort().skip().limit()` on the Dexie
index, so the DB pages, not the component. Filters: species text, type,
registered/unregistered, origin, level band, shiny, favorite, duplicates (a
checkbox at Chansey, with ×N on each cell while it is on); sort: level, name,
recruited date, registered first. Favorites (a star set from a cell's menu at
Chansey, roster schema v13, owner 2026-12-06) come first under every sort, the
chosen sort ordering the starred and the rest, and have a
Favorites tab beside All / Registered / Unregistered. The `duplicates` filter
(#7371, `roster-duplicates.ts`) is the one RxDB cannot page: a group's size is
counted over the whole roster, so `queryRoster` reads it all and pages it in
memory, and while it is on the order is favorites, then most copies, then copies
side by side, then the chosen sort. The store is one
shared piece used by all three dialogs. CDK virtual scroll is deliberately not used: it fights the
cursor model and the `--ui-magnification` pane sizing (doc 22 §5.4 makes the same
call for the palette).

**Server — keyset (cursor) pagination, one helper.** Every list route in this
epic (register, vault, market listings, parcels, home directory) uses the
same shape, so it is one helper in api-time and one schema in contracts:

```ts
// libs/pmd-shared/pmd-contracts/src/paging.ts
export const PageQuerySchema = z.object({
  cursor: z.string().optional(),                 // opaque: base64(json({ t, id }))
  limit: z.number().int().min(1).max(100).default(50),
});
export const pageOf = <T extends z.ZodTypeAny>(item: T) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() });
```

```ts
// apps/api-time/src/app-modules/pmd/paging.ts
export async function keysetPage<E extends { id: string; createdAt: Date }>(
  em: EntityManager, entity: EntityName<E>, where: FilterQuery<E>, q: PageQuery,
) {
  const c = q.cursor ? decodeCursor(q.cursor) : null;                      // { t: iso, id }
  const rows = await em.find(entity, {
    ...where,
    ...(c ? { $or: [{ createdAt: { $lt: new Date(c.t) } },
                    { createdAt: new Date(c.t), id: { $lt: c.id } }] } : {}),
  }, { orderBy: { createdAt: 'desc', id: 'desc' }, limit: q.limit + 1 });
  const items = rows.slice(0, q.limit);
  const last = items[items.length - 1];
  return { items, nextCursor: rows.length > q.limit && last
    ? encodeCursor({ t: last.createdAt.toISOString(), id: last.id }) : null };
}
```

Keyset beats `offset` here because rows are inserted and released while a
player pages (a market page that skips or repeats an item is a bug report),
and because `findAndCount` on `offset` degrades linearly. The DTO is
`createZodDto(PageQuerySchema)` exactly like the other pmd DTOs
(`dto/index.ts`), and each list route composes `pageOf(ItemSchema)` for its
response. A composite index `(user, created_at, id)` on every paged entity
comes with the migration.

**Angular side of server pages** is the same `RosterQueryStore` shape with a
`cursor` instead of a `page` (`nextCursor` chain kept in an array so *Back*
works), so the market, vault and directory tabs page with the same keys and
the same header text as the local roster.

---

## §8 UI

- **The seal.** A 12 px guild-seal glyph (`icon/` on the CDN holds status
  glyphs; if none fits, a two-color primitive) after the name on every roster
  row, team card, party-sidebar entry and hub ghost label; presence gains a
  flat `vf` (0/1) so teammates see it. Text label "Registered" in the
  detail pane and as the accessible name — never the icon alone.
- **Register page** at Chansey's desk (a tab on the team-management dialog):
  registered Pokémon first, origin and date, *Set free*, and the count
  against the cap ("742 / 1,000"). Guests see their roster with no seals and
  one keyed line.
- **Cap meter** in the Guild Register's header, on both tabs (Pokémon left
  `storage-dialog` on 2026-07-21; the register at Chansey's desk is the
  roster's storage, a party strip over a box of icons since 2026-10-12 —
  doc 29 §6f).
- **Sparring lobby** shows each seated Pokémon's seal; an unregistered pick is
  disabled with Chansey's line as its description.

---

## §9 Offline, honestly

| Mechanism | Offline |
|---|---|
| Playing with any Pokémon solo | unchanged, fully local |
| Quiz starter / partner registration | the local roster entry is created as today; the register call is queued (`pendingRegistrations`) and replayed on the next successful sync; until then the Pokémon shows no seal and Chansey's line says the form is in the post |
| Raid claim registration | same queue; the weekly prize is not lost — the server mints it on replay against the same week key |
| Attestation for sparring | cached ≤ 24 h; otherwise solo only |
| Wild recruit slots (§3.1, not built) | a slot is only ever granted online; a redemption queued after the grant has 48 h from the grant's server receipt, else the recruit stays caught and unsealed. A run that started offline gets no slots |
| Set free | local delete now, server release queued and sent in the background (§4) |
| Cap | enforced locally from the roster count; the server re-checks on sync |
| Paging | local roster pages need no network; server lists show the cached last page + the feature's authored line |

No gate reads the register (OFF-1); the register only decides *what trades*
and *who spars*, both of which are online by nature.

---

## §10 Accessibility (WCAG 2.2 AA)

- Seal + text label, never color or icon alone (1.1.1, 1.4.1).
- Page controls reachable by keyboard, pad and touch; page position announced
  in a live region on change; focus stays on the cursor row across pages.
- Filters are labeled form controls; results count announced.
- Set-free confirm names the count and consequence in text; no time limit.
- Sparring refusals are announced with the reason, and the reason is text.

## §11 Tests

- Contracts: `roster.max(1000)`; `PageQuerySchema` bounds; cursor round-trip.
- Server: mint uniqueness (16 starters, 1 partner, 1 raid/week); species
  validated against the shared tables; a blob re-skinning a registered
  Pokémon is refused; a foreign register uuid is stripped; release is final;
  keyset paging never skips or repeats across concurrent inserts; attestation
  signature verifies with the shipped public key and fails on tamper/expiry.
- Client: cap refusal on recruit/catch/withdraw with the keyed line; cast
  anchors cannot be freed; `RosterQueryStore` paging/filter/sort; queued
  registrations replay idempotently; lobby refuses an unattested seat.

## Definition of done

- [ ] `PmdRegisteredPokemon` (+ `PmdRaidClaim`) entity, mint routes for starter/partner/raid, mirror-on-sync, release, keyset-paged list. The `recruit` origin is the §3.1 acquisition protocol, split into its own tickets (`records/handoffs/wild-recruit-acquisition-protocol.md`); the field report, `PmdRunReport` and `dungeon-spawn-sets.generated.ts` are withdrawn
- [ ] Ed25519 attestation route + client verification + 24 h cache; sparring lobby refuses unattested seats
- [x] `BALANCE.rosterCap = 1000` + contracts `max`, refusal lines at every acquisition point, Set free with cast-anchor protection — shipped
- [x] `RosterQueryStore` + paged, filterable, sortable roster lists in storage, team desk and selector; server `keysetPage` helper + `PageQuerySchema` — client half shipped (`RosterQueryStore`, `roster-query.spec.ts`); `libs/pmd-shared/pmd-contracts/src/paging.ts` carries the shared half. #203 reworked the register rows into one row per Pokémon with an anchored five-action menu
- [x] Seal glyph + "Registered" label on rows, cards, sidebar, ghosts; `vf` presence field — shipped in 73cf1c0a (#24): `shared/components/registered-seal/registered-seal.component.ts` (glyph and word, both states) in `team-management-dialog` rows, `party-sidebar.component.ts` and `party-status-dialog`; hub ghosts append the seal and label when `vf === 1` (`hub-world.scene.ts:1431`); `vf` is on the presence payload (`party-session.service.ts:220,1834`) and set on hub entry (`hub-world.scene.ts:365`)
- [ ] Doc 24's `PmdVaultPokemon` folded into the register; doc 25's lobby reads attestations
- [ ] Offline queues for registration and release; airplane-mode e2e (deploy-time)

## Ticket decomposition

**T7a — Guild Register, server** (app `api-time` + `libs/pmd-shared/pmd-contracts`; migration operator-run). Entities, mint routes with shared species tables moved to contracts, mirror-on-sync in `putSave`, release, attestation signing (key from env), `keysetPage` + `PageQuerySchema`, composite indexes. Touches `apps/api-time/src/app-modules/pmd/**`, `apps/api-time/src/entities/pmd/**`, `apps/api-time/src/mikro-orm.config.ts`, `libs/pmd-shared/pmd-contracts/**`. Depends on nothing hard; T6a should build on it (the vault Pokémon table is this one), so **T7a lands before T6a**.

**T7b — Guild Register, client** (app `pmd-online`). Registration calls at quiz/partner/raid with offline queues, seal UI + presence `vf`, cap + refusals + Set free, `RosterQueryStore` + paged dialogs, attestation fetch/verify/cache, lobby check hook for T5b. Touches `core/services/registry/**`, `core/services/save/save.service.ts`, `core/services/database/**`, `features/multiplayer/services/party-session.service.ts`, `features/town/ui/dialog/storage-dialog/**`, `features/dungeon/ui/dialog/team-management-dialog/**`, `shared/components/dialog/pokemon-selector-dialog/**`, `shared/lib/roster/**`, `shared/config/balance.config.ts`, `features/dungeon/scenes/dungeon.scene.ts` (raid claim), `features/story/scenes/personality-quiz/**`, `public/i18n/**`. Depends on T7a.

The wild-recruit acquisition protocol (§3.1) is not part of T7a/T7b: its
tickets, declared paths and decisions are in
`records/handoffs/wild-recruit-acquisition-protocol.md`.

Acceptance for both follows the house format (lint, both api-time tsconfigs + unit + integration on the server; lint, `tsc -p tsconfig.app.json`, `pnpm run test`, `validate:story-keys` on the client; skip Playwright; `git status --porcelain`).

## Open items

- #2278 done: the §3.1 acquisition protocol architecture. The client half has since shipped (the slot asked for after the player accepts, #6029; the run grant carrying the bag, #6247). The §3 table row and the §3.1 and §9 status lines that still say "not built" are stale.
- none (split into the wild-recruit handoff's own tickets, `records/handoffs/wild-recruit-acquisition-protocol.md`, whose ids this doc does not carry) What remains of the §3.1 protocol on the server side (api-time). That repository is not checked out here, so this doc cannot say which of those tickets are open.
- none (doc 63 recommends filing no pond ticket: no server-owned rod or Keeper evidence exists) A pond acquisition protocol, ticket 8 of §3.1.13. Pond catches stay unsealed and fail closed.
- #7062 The api-time half of option A (block 2): accept the previous catalog beside the current one, echo the run's catalog in its grant, and name the server's `catalogVersion` in the `catalog-mismatch` refusal body. The client half is built: it reads that version (null until api-time sends it), reports each pair once per device, takes the stale-build reload path and no longer promises a reload in the log line.
- none (withdrawn in §3.1.12: a filing path needs its own server-side evidence and its own review before any ticket) A way to seal an existing local Pokémon, the owner's "later add a way for users to verify their client side pokemon".
- none (idea, not approved) The `event` origin's festival drops (§3). Eggs, the other example, are minted through `/pmd/registry/egg` (doc 91).
- none (not needed as a browser test: the queues are unit-tested in `registry-queue.spec.ts` and `registry.service.spec.ts`, and the app's e2e rule keeps out a test that needs no browser) The airplane-mode e2e for the offline registration and release queues in the Definition of done. The queues themselves are built (`pendingRegistrations`, `pendingAcquisitions`, `pendingReleases`).
- none (proposed 2026-12-30, no ticket yet: a new line needs the owner's yes) A line for the start of a run whose number was refused for a reason other than the day's runs (§3.1.17). It says nothing there today.
- none (proposed 2026-12-30, no ticket yet: a new line needs the owner's yes) A word for a Pokémon whose receipt is refused for good after it joined (§3.1.17's table, last row).
- none (proposed 2026-12-30, no ticket yet: a new line needs the owner's yes) A line in the log when a run gets its number on the way (§3.1.4). It says nothing today; the shiny line and the question to join tell the truth on either side of it.
- none (waits for the pointer bump that brings it) Remove `shared/lib/registry/late-number-contract.ts` once `libs/pmd-shared` has `fromFloor` on the run number's request and answer (§3.1.4).
- none (proposed in api-time's registering-pokemon.md §12, no ticket yet) A number for raids, so their resumes cost no run of the day.
- #7976 done: a receipt for the shiny boss of a story descent (§3.1.16). The shared catalog lists the descents' floors, and the receipt names the floor of the fight.
