# 63 — Pond catches: server-owned rod and Keeper evidence, or fail closed

_Status: **design verdict, docs only** (automated job 3492, 2026-10-16). This
is the architecture half of ticket 8 in
the wild-recruit handoff (`records/handoffs/wild-recruit-acquisition-protocol.md`).
No source, entity, schema, contract, route, migration, key or configuration
is changed by it. **Gate:** the root review decides whether any pond
implementation ticket gets filed. This document recommends that none is._

Read with [doc 28 §3.1](28-guild-register.md#31-wild-recruits-the-acquisition-protocol-v1-rewritten-2026-10-16)
(the acquisition protocol, and §3.1.13, which put the pond out of v1),
[doc 27](27-fishing.md) (the pond's rules: rods §3, the freed-Keeper rule
§5.2, the roll §5.3, what a catch is §5.4) and [doc 44](44-fishing-3d.md)
(the 3D lake). Doc 44 is presentation only. It keeps doc 27's roll at the
bite and changes no eligibility rule (doc 44 §2.1), so nothing in it adds or
removes evidence.

## Sources read

| Tree | Commit | Equal to `origin/main` |
|---|---|---|
| `apps/pmd-online` | `b78c62a10` | yes |
| `apps/api-time` | `e2377dd` | yes (read with `git show origin/main:…`; this worktree does not check it out) |
| `libs/pmd-shared/pmd-contracts` (superproject) | `5c7125b03` (#1008) | yes |
| `apps/pmd-world` (superproject) | `c1faf7be5` | yes |

Line numbers below are on those commits. A later ticket re-reads them before
it builds on them.

---

## §0 The verdict in one screen

**No server-owned producer of rod or Keeper eligibility can be built today,
and none of the existing server tables or routes witnesses either fact.**
The pond therefore stays **fail-closed**, exactly as doc 28 §3.1.13 already
says (§5 below is the normative statement).

| Fact | Can the server witness it? | Why |
|---|---|---|
| **Keeper freed** (the dungeon whose boss is that legendary was cleared) | **No, and not by any new route either** | No server is in the dungeon loop. Solo fights run on the client; party fights are resolved by the floor host, which is a peer (doc 55). Every server row that mentions a clear is the client's own statement (§3). The only change that would make it witnessable is a server in the dungeon loop, which the architecture rules out (§4.1) |
| **Rod** (Old / Good / Super) | **Not as the rod is defined** | Every gate input is a local read: the `square.pond` and `square.pond.lines` beats, the rank tier, the local catch count (§1). The only thing the server could own is a count of its *own* pond grants, and that is a different rule. It attests paced requests, not fishing, so it is a cap with extra steps rather than evidence (§4.2) |

So a pond catch stays **unsealed and playable**: it lands in storage as
today, plays everywhere an unsealed Pokémon plays, and cannot be traded,
listed or used to spar (doc 28 §2). Protocol v1 keeps the pond out
(`ACQUISITION_SOURCES = ['wild']`). This is **not complete** and is **not
a permanently disabled feature**: it is an unsealed source with a named
reopening condition (§6).

---

## §1 What the eligibility is today

All of it is decided on the client, at the bite, from local state.

| Fact | Decided at | Reads | Where that comes from |
|---|---|---|---|
| Which rod | `fishing.service.ts:288` `bestRod(ctx)`, rules in `fishing.config.ts:104-129` (`rodUnlocked`, `bestRod`) | `RodGateContext` (`fishing.config.ts:90`), built by `gateContext()` (`fishing.service.ts:231-244`) | see the next four rows |
| Old Rod: the pond is open | `rodUnlocked('old')` | `pondUnlocked` = `storyState.hasBeat('square.pond')` | a local story beat. The pond's own unlock is the `act1.first-graypatch` beat plus two Tiny Woods clears, or Bronze rank (doc 27 §1.2), all local |
| Good Rod | `rodUnlocked('good')` | `rankTier ≥ BALANCE.fishGoodRodRankTier` (3) **or** `totalCatches ≥ fishGoodRodCatches` (25) | rank from `profile.rankPoints` (local); catches from `pmdTownRecords.fishing.totalCatches` (local) |
| Super Rod | `rodUnlocked('super')` | `hasLinesBeat` **and** `totalCatches ≥ fishSuperRodCatches` (100) | the `square.pond.lines` beat is marked when the third "lines" junk is fished (`fishing.service.ts:748`), on the local roll |
| What a rod opens | `fishing-roll.ts:62` `rollBite` | `BALANCE.fishRodTierMult` (a 0 closes a tier for that rod) and the Super Rod's shiny floor | Old: no veryRare or legendary. Good: no legendary. Super: all five tiers |
| **Keeper freed** | `fishing-roll.ts:52-60` `eligibleInTier('legendary')` | `isKeeperFreed(entry.keeperDungeonId)` = `progress.isCleared(id)` (`fishing.service.ts:435`, `progress.service.ts:109`) | the local clear set, written by `recordClear` on the dungeon scene's victory teardown. Raids are already skipped there (`dungeon.scene.ts:5475-5485`), because a raid wears its source dungeon's id |
| The catch | `fishing.service.ts:553` `resolvePokemon` | level 5, `addToRoster(…, { toStorage: true, origin: 'pond' })` (`:574`) | never posted. `isMintable` is quiz, partner and raid only (`registry.service.ts:535-537`) |

The legendary tier is the one that matters. The eight Water Keepers (doc 27
§5.2: Suicune, Kyogre, Palkia, Phione, Manaphy, Keldeo, Volcanion, Tapu
Fini) are only fishable with the Super Rod **and** that Keeper's dungeon
cleared. A sealed pond legendary would be a market-eligible restricted
legendary, so a seal on that tier has to rest on real evidence that the
Keeper was beaten.

---

## §2 What the server can witness itself

A fact the server witnesses is one it observed or authored, never one a
request describes. The server can witness exactly four kinds of thing:

1. **Its own receipt times and request counts**, per account (the clock that
   anchors every window in doc 28 §3.1.7).
2. **Outcomes it authored**: a CSPRNG roll it made, and a row it wrote
   because of one (a register row's species, coat and gender; a coin flip;
   the weekly raid's boss).
3. **The calendar**: the game day (`game-clock.ts` `pmdToday`) and the raid
   week (`pmdWeek`).
4. **Account facts**: the authenticated user and their account rows.

What it **cannot** witness is anything that happens inside a dungeon, on a
party floor or at the pond: a fight, a KO, a clear, a cast, a bite, a catch.
None of those ever reaches a server. The Zosma relay (doc 50) carries town
presence, Quick Chat, emotes and invites. It never simulates, and it keeps
no state past a connection (`apps/pmd-world/src` has no database and no
notion of a pond or a station).

---

## §3 Every candidate in api-time, checked

Each existing table or route that looks like it might know about progress,
with who authored what it holds. "Client" in the third column means the row
exists because a client said so. The server witnessed the **request**, not
the **event**.

| Candidate | What it holds | Authored by | Usable as rod or Keeper evidence? |
|---|---|---|---|
| `pmd_save` (`PUT /pmd/save`, `pmd.controller.ts:178`) | the whole save blob: clears, beats, rank points, fishing records, rod | client ("client-authoritative blob", the route's own summary) | **No.** Doc 28 §3.1.12 already rules synced snapshots out as evidence of anything |
| `progress.highestUnlockedIndex` read from that blob (`pmd.service.ts:638` board, `:976` rescues) | the furthest unlocked dungeon | client | **No.** api-time reads it only as a sanity bound on a board mission or a rescue claim. It is the client's number |
| `rankTier` in the attestation (`pmd.service.ts:1534`) and the player card (`:1597`) | `rankTierForRp(blob.profile.rankPoints)` | client (from the blob) | **No.** Signing a number does not make it witnessed: the attestation signs what the save said. So the Good Rod's rank path has no server source |
| `pmd_unlock_ledger` (`POST /pmd/unlocks`, `pmd.controller.ts:214`): `dungeon-clear`, `story-beat`, `rank-tier` rows | the client's own record of each unlock, with its prerequisite snapshot | client | **No**, and by its own definition: "It is not validation … progression gates stay OFFLINE" (`unlock-ledger.ts:10-17`). A `dungeon-clear` row for Stormy Sea looks exactly like Keeper evidence. It is detection, read by an operator, and the brief excludes it by name |
| `pmd_raid_claim` (`POST /pmd/raid/claim`, `pmd.service.ts:1329`) | one claim per live raid week, minting that week's boss | server authors the mint and the coat; the client chooses whether to call | **No.** The server does not witness the raid fight either, only that the call came in the live week. And a raid wears its source dungeon's id, so treating it as a Keeper clear would free the Keeper through a different fight. Excluded by doc 28 §3.1.13 and the brief |
| `pmd_registered_pokemon` (starter, partner, raid rows) | Pokémon the server minted | server | **No.** A row proves the server minted that Pokémon. It says nothing about a clear or a rod. A register row of Kyogre (from a raid) is the raid rule again |
| `pmd_board_completion` (`POST /pmd/board/complete`, `pmd.service.ts:614`) | a daily mission marked done | client (the server checks only that the mission is on the day's board and inside the blob's unlock range) | **No.** A client claim of a dungeon mission |
| `pmd_daily_claim` (`POST /pmd/daily/claim`, `pmd.service.ts:740`) | the daily coin flip | server roll, client asks | **No.** It is a game-of-chance claim, not progress |
| `pmd_rescue_job` / `pmd_rescue_thanks` (`/pmd/rescues/*`) | an SOS posted for `(dungeonId, floor, seed)` and its completion by another account | each side is a client claim; two accounts, both possibly the same person | **No.** The poster claims a faint, and the rescuer claims a rescue. Neither is a boss clear, and an alt account can supply both halves |
| Post Vault, market, parcels, withdrawals, transfer ledger | items, money and register rows moving between accounts | server-settled moves of client-held goods | **No.** Economy, not progress |
| `pmd_home_snapshot`, plots | a home layout and a plot deed | client layout, server deed | **No.** A pond in a home layout is furniture, and doc 27 §2.2's home-pond spot is not built |
| The acquisition run and slot grants of doc 28 §3.1 (ticket 4, **not yet on api-time `main`**) | `runKey` per run, slot grants with `floor`, paced at 15 s a floor | server receipt and keys; the dungeon and floor are client claims, bounded for plausibility | **No.** §3.1.3 says it plainly: "The server never sees a floor, a fight or a recruit roll." A slot proves a paced request for a floor inside the catalog depth. The boss arena is past that depth and fails closed by design (§3.1.8) |
| World tickets (`pmd/world/world-ticket.*`) and the Zosma relay | a signed ticket to join the town relay; live presence | server ticket, client presence | **No.** Presence (including the `fs` fishing phase of doc 27 §8) is what the client broadcasts. The relay keeps none of it |

Result: **zero** candidates. Every row that mentions a clear, a rank, a beat
or a catch was written because a client said so.

---

## §4 Could a new producer be built?

### 4.1 Keeper: no

To witness "this account beat Kyogre", the server would have to observe the
fight. The architecture keeps the server out of the live session loop
(CLAUDE.md, the opening paragraph): solo combat runs on the client's seeded
engine, and a party floor's fights are resolved by the floor host, which is
a peer (doc 55). Each route considered:

| Idea | Why it is not evidence |
|---|---|
| A "boss slot" in the acquisition run: the client asks for a Keeper grant when it clears the boss floor, paced like a recruit slot | It is a client claim of a clear with a timer on it. That is the same class as the raid claim the brief excludes, and it would let a modified client "free" all eight Keepers in eight paced requests |
| Server-side **replay**: the client uploads the run's input log, and the server replays the seeded engine to check the boss fell | The engine is deterministic (`combat-replay.golden.spec.ts`), but the replay's *starting state* is the client's: the team's levels, moves, IQ and held items come from the save, and doc 28 §4 mirrors them without witnessing them. A replay proves "a team the client described could beat the boss", and a client can describe a level-100 team. Party floors are host-resolved over P2P with no single input log. It would also put a pinned copy of the turn engine and its CPU cost on the server for every clear. Rejected: a large cost, and still no evidence |
| **Party co-signing**: teammates vouch that the boss fell | A teammate is a peer, not a witness. Doc 28 decision C9 already rejects the floor host as a verifier, and an alt account in the same party signs anything |
| **Zosma** sees the player in town | The relay does not see dungeons and keeps nothing (§2) |
| **Account age, or time since the pond unlock** | Time is witnessed. A clear is not. A month-old account has not therefore beaten Kyogre |

So a sealed pond legendary is impossible under the current architecture.
That holds for any redesign of the pond, too: the legendary tier can never
be sealed while the freed-Keeper rule is the rule.

### 4.2 Rod: no producer of *the* rod

The only server-owned fact that touches the rod is a count the server could
keep of **its own pond grants**, if a pond grant route existed. "This
account has been granted 25 pond slots" is a fact the server witnessed,
because it wrote each grant. It is still not rod eligibility:

- **The Old Rod rung cannot be witnessed.** The pond opens on a story beat
  plus two Tiny Woods clears, or a rank (doc 27 §1.2). The server sees
  neither, so the bottom of any ladder is "anyone who asks". That is the
  plausibility bound of doc 28 §3.1.3, not eligibility.
- **The Good Rod's rank path cannot be witnessed** (§3, the rank rows).
- **The Super Rod's lines beat cannot be witnessed.** The three lines are
  junk rolls on the client's `gameplayRng`. The server could witness them
  only if it rolled the whole bite itself, including junk. Even then, the
  first rung is the unwitnessed one above.
- **It attests pace, not play.** A grant could be bounded only by request
  spacing and a daily cap, as recruit slots are. A modified client reaches
  "100 granted catches" by asking 100 times at the allowed pace. So the
  ladder adds nothing over a flat cap. It is a cap with steps, not
  evidence of fishing.
- **It disagrees with the rod every existing player holds.** Every local
  catch so far happened without the server, so every player would start at
  zero on a second, server-side ladder while holding a Good or Super Rod
  locally. The pond would then show one rod and seal under another.

So the brief's test ("what the server could witness itself") fails for the
rod as it is defined. A self-counted ladder is server-*owned*, but what it
owns is the server's own request log, not the player's progress.

### 4.3 What would not be a producer, recorded so it is not re-proposed as one

A root review could still decide that the pond should seal *something* by
changing what a sealed pond catch is, so that it no longer depends on the rod
or a Keeper. One example: a server-authored bite on the Old Rod's tiers only
(common, uncommon, half-weight rare), with no legendary or very-rare tier
ever sealed, capped per game day like recruit slots. That is a **product
change to the pond**, not an eligibility producer. It would also seal
catches that the pond's own rules treat as the least valuable, so a player
would see the guild file their Magikarp and decline their Gyarados.
**This document does not recommend it and lists no tickets for it.** If
the root review wants it, it is a new design pass against doc 27 §3 and §5,
not a continuation of this one.

---

## §5 The fail-closed outcome (normative)

Until a reopening condition in §6 holds, the pond behaves like this. Every
line is already true on `main`, and none of it changes behavior.

1. **A pond catch is written as today**: level 5, storage,
   `origin: 'pond'` (`fishing.service.ts:553-575`). No grant is asked for,
   nothing is queued, and no register row is minted.
2. **It is unsealed and playable**: party, storage, dungeons, home,
   evolution. It cannot be listed, parceled or brought to a spar, which is
   the rule for every unsealed Pokémon (doc 28 §2, §3.1.12).
3. **Protocol v1 excludes the pond source.** `ACQUISITION_SOURCES` stays
   `['wild']` (`libs/pmd-shared/pmd-contracts/src/acquisition.ts:43`). Adding `'pond'`
   is a protocol bump (`ACQUISITION_PROTOCOL_VERSION`, doc 28 §3.1.15) and
   needs a §6 condition first. `isMintable` does not gain `'pond'`, and no
   route under `/pmd/registry/acquisition/*` accepts a pond request.
4. **No local fact is ever promoted to evidence later.** An existing pond
   catch is never sealed retroactively by any route: not from its
   `origin`, the fishing log, `totalCatches`, the rod field, a beat or a
   clear. This is doc 28 §3.1.12's rule ("no route seals an existing local
   Pokémon by assertion"), applied to the pond.
5. **The rod and Keeper rules stay exactly as they are** for play. They are
   local gates under OFF-1 (doc 21 §6), and this verdict is about sealing,
   never about gating. Nothing here may become a server-answered gate on
   casting or on the roll.
6. **How to describe it.** In a Definition of done, a handoff or a PR, the
   pond's register state is "**unsealed by design: no server witness of rod
   or Keeper eligibility exists (doc 63)**". It is **not** `complete`,
   `sealed`, `done` or `deferred indefinitely`, and it is **not** a disabled
   or removed feature: fishing is fully playable. A ticket that closes the
   pond's seal row has to cite a §6 condition that now holds.

---

## §6 What would reopen it

Either condition below is enough to justify a new design pass. Neither is
within reach of a pond ticket.

| Condition | What it would give | Who decides |
|---|---|---|
| A **server witness of dungeon clears**: some future architecture in which a server observes a boss fight's outcome from state it did not take from the client | Keeper evidence, and with it a sealable legendary tier | an architecture change to the live loop. Out of scope for any fishing ticket, and contrary to the "no server in the live session loop" rule as written today |
| The **pond's rules are redefined** so that a sealed catch does not depend on the rod or on a freed Keeper (§4.3) | a sealed subset of the pond with no eligibility to prove | a product decision on doc 27, by the owner |

A new server table, route or field alone reopens nothing unless it changes
who **witnessed** the fact. Before a reviewer accepts a future proposal,
they should check its evidence row against §3: who authored it?

---

## §7 What this leaves for the root review

The **pond implementation tickets: recommend none.** With no producer,
there is nothing for contracts, api-time or the client to build. (The brief
asked for that list only if a producer was viable.)

Still owed, and **independent of the verdict** (each one is outside this
document's one-file diff):

| Item | Path | Note |
|---|---|---|
| Ticket 8 (a), the v1 pin | `src/app/features/fishing/services/fishing-catch-lands.spec.ts` | a pond catch never reaches `RegistryService` and never queues anything. Not on `main` yet (`git log` on that file ends at #697). It is the regression guard for §5 items 1 and 3 |
| A pointer from doc 28 §3.1.13 to this document | `docs/design/28-guild-register.md` | replaces "Ticket 8 owns a pond protocol" with the verdict |
| A pointer from doc 27 §5.2 and its Definition of done | `docs/design/27-fishing.md` | the freed-Keeper rule stays local, and sealing is out (§5 item 6's wording) |
| An index row | `docs/design/README.md` | if the design index lists numbered docs at that point |

## Behavior (decided)

| # | Decision | Alternative rejected, and why |
|---|---|---|
| P1 | **No producer is viable.** The pond stays fail-closed (§5) | Ship a self-counted rod ladder (§4.2): it is server-owned, but it witnesses only the server's own request log and disagrees with every existing player's rod |
| P2 | The **legendary tier can never be sealed** under the current architecture, whatever the pond's other rules become (§4.1) | Accept a paced "boss slot", a replay, or co-signing: each is a client claim of a clear with extra steps |
| P3 | §4.3's redefinition is **recorded, not recommended**, and gets no tickets | List its tickets "just in case": that would turn a product change into a work order without the owner's call, which is how doc 18 happened |
| P4 | The description in §5 item 6 is **normative** | Leave the wording to each PR: `deferred` and `done` have both been used for things that were neither |

## Verification of this job

- The diff is this one file (`git diff --stat` in `apps/pmd-online`).
- pmd-online has no docs lint (no markdown script or config; `pnpm run
  lint` is eslint over TypeScript), and no spec reads this file. Checked by
  hand instead: every table's column count, balanced backticks, every
  relative link resolves, and every existing path and line cited above was
  read on the commits in "Sources read".
- No unit or e2e suite was run, because no code changed.

## Open items

The verdict itself needs no ticket: no producer is viable, so nothing is
built for the pond's seal (§7). What §7 still owes, and the one decision
left to the owner:

- none (proposed as a fleet ticket by job 10667) Ticket 8 (a), the v1 pin
  (§7): a case in `fishing-catch-lands.spec.ts` that a pond catch never
  reaches `RegistryService` and queues no grant or request, the regression
  guard for §5 items 1 and 3. Still not on `main` on 2026-12-20.
- none (done 2026-12-20 by fleet job 10667) The two pointers §7 lists:
  doc 28 §3.1.13 cites this verdict and no longer says ticket 8 owns a pond
  protocol, and doc 27 §5.2 says pond catches stay unsealed, the
  freed-Keeper rule itself retired on 2026-12-06.
- none (owner's product call on doc 27, not recommended here) Redefining the
  pond so a sealed subset needs no rod or Keeper evidence (§4.3, §6); this
  doc lists no tickets for it (P3).
