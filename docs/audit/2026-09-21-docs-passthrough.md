# Audit — documentation passthrough (2026-09-21)

**Scope:** every file in `docs/design/*.md`, plus `STATUS.md`, `CLAUDE.md`,
`docs/design/README.md` and the five `docs/audit/` documents.
**Method:** read each document against the code it describes, grepping the
identifiers, paths, constants and endpoints it names.
**Dimension:** documentation accuracy only. **No file under `src/` or `e2e/`
was changed** — `git diff --stat` for this branch touches `docs/`, `STATUS.md`
and `CLAUDE.md` and nothing else.
**Verified against:** `dc959f8` (the merge base this pass was written on).

> **Amended 2026-09-22 after merging `origin/main`.** PRs #241 (eight exotic
> statuses, and `GENERATOR_VERSION` 3 → **4**), #242 (doc 39's owner answers)
> and #243 (`BALANCE.raidMinLevel = 50`) landed under this branch while it
> was in review. Three of this table's claims went stale as a result and are
> corrected in place: **F-A** (raid entry IS gated now — the fight is not),
> **F-H** (#241 added an orb, not a wand, so the flag stands), and the
> `GENERATOR_VERSION` bullet in §3. Doc 30 §1.1's status count, doc 18's
> banner, doc 10's M8 list and `STATUS.md`'s raid gap were amended to match.
> Nothing from those PRs was reverted or overwritten by the merge — doc 39's
> §7 rewrite in particular **replaced** this pass's narrower fix to the same
> paragraph, because main's version is better.
>
> That this table needed amending within a day is the argument for it: a
> passthrough is a snapshot, and the fix for the next one is the spec-pin
> habit noted in §3, not a longer table.

> **Why this pass exists.** The fleet builds from these documents, so a stale
> sentence becomes shipped behavior. [Doc 18](../archive/design/18-raid-balance.md)
> §4 was an unapproved fleet proposal marked "**recommended**"; a later job
> read it as a work order and shipped it as PR #207; the owner reverted it in
> PR #239. That is the cost of a document that states a preference as a
> decision, and it is why **provenance** is now a required header line.

**A note on procedure:** e2e was not run. This ticket is markdown only, and
fleet jobs do not run Playwright — the suite gates the deploy in CI. Every
claim in the table below was checked by reading code, not by executing it.

---

## 0. What changed, in one paragraph

Three classes of staleness, in descending order of danger.
**(1) Claims the code contradicts** — doc 10 §4's peer-drop lifecycle and
STATUS.md:181 described a design that was never built; doc 39 §7 and
`CLAUDE.md` said "there is no backend" when there is one; doc 30 said weather
was five types with no visuals. These are fixed in place, with the corrected
account written next to the original so the change is legible.
**(2) Shipped work still listed as unbuilt** — every one of the M0–M9
definition-of-done lists in docs 01–12 was entirely unticked while STATUS.md
claimed "M0–M9 fully implemented"; doc 12's header said "nothing here is
implemented" months after evolution shipped; doc 10's `Host migration +
rejoin + desync resync` box was unticked after #224 landed it.
**(3) Names that moved** — proposals were implemented under different
identifiers (`TableSyncService` → `TableSessionService`, `MINIGAMES` →
`YARD_GAMES`, `todayUtcKey` → `utcDayKey`/`localDayKey`, `DayCycleService` →
`DailyCycleService`, `GET pmd/day` → `GET pmd/daily`, `peersInHub()` →
`peersIn(location)`, `FishingSession` → `FishingService`), and a fleet agent
grepping the doc's name finds nothing.

---

## 1. FLAGGED — owner decisions, not fixed here

These are product behavior, balance numbers or names. This pass records the
divergence and declines to pick.

| # | Where | The question |
|---|---|---|
| **F-A** | [doc 18](../archive/design/18-raid-balance.md) (whole document) | **Raid difficulty for mixed-level parties is still unsolved** — **narrowed 2026-09-22 by #243.** The fight is unchanged (`RAID_DUNGEON_LEVEL = 60`, mobs 60→68, boss 78, nothing scales to the party), but entry is now gated: `BALANCE.raidMinLevel = 50` disables the select row until every party member is at the floor, re-checked per client on the wire. So §1's "and then lets them walk into it" is answered; the mixed-level question is not — a level-20 and a level-80 team still cannot raid together, and #243's commit says "doc 18 §4 stays unbuilt". Mechanism B was built (#207) and reverted (#239); A and C were never started. **Which of A / B / C / a fourth thing, or nothing, remains the owner's call.** Banner added and amended; analysis kept intact. **Decided 2026-09-28 — see the owner decisions under this table.** |
| **F-B** | [doc 10 §5](../design/10-multiplayer.md) | **Co-op revive is undiscoverable.** The mechanic itself is correct and shipped (stand on a fallen teammate's tile with a Reviver Seed → they stand up at 50% HP). Nothing teaches it: with no seed in the bag the log says only `dungeon.log.party.peer-fallen` ("X has fallen"), there is no walk-up prompt and no HUD affordance, and the player wiki never says how a teammate revives you. Options — a log line, an `[E]`-style prompt over a fallen teammate, a wiki paragraph, or a redesign — are all owner calls. **Per the ticket, revive is NOT redesigned here.** The wiki is a separate ticket after the release. |
| **F-C** | [doc 10 §4](../design/10-multiplayer.md) | **"Worst case the floor resets to last snapshot — acceptable at launch, note in UI."** Host migration shipped; **the UI note does not exist.** Nothing in the HUD, the party sidebar or the log tells a player a migration rolled their floor back. Either write it (needs a new `dungeon.log.*` key, doc 30 §1.7) or drop the claim. |
| **F-D** | [doc 25 §5.4](../design/25-dojo-pvp.md) | **`dojoTicketsPerLoss` was never added to `BALANCE`.** As shipped only a win pays (`dojoTicketsPerWin: 2`, not the 3 the doc proposes), so a loss and a draw pay nothing and §5.4's "nobody walks away empty-handed" promise is not kept. Does losing earn? Balance call. **Decided and built 2026-09-28** (owner): `BALANCE.dojoTicketsPerLoss: 1`; a loss and a draw pay it, a win stays at 2, one daily cap, and a walk-out (Rest / Leave) is a forfeit that pays 0 — [doc 25 §5.3](../design/25-dojo-pvp.md) records it with file evidence. |
| **F-E** | [doc 25 §4.2](../design/25-dojo-pvp.md) | **`items: 'kit'` is a half-built promise.** `'kit'` is a real `DojoItems` value, it validates, and the spar lobby cycles to it — but `DOJO_KIT` does not exist, so nothing defines or hands out the kit. Choosing `kit` promises items that never arrive. What goes in it is a balance call. **Decided and built 2026-09-28** (owner): `DOJO_KIT` = 2 Oran Berries + 1 Reviver Seed, run inventory only, never `pmdBag` — [doc 25 §2.3](../design/25-dojo-pvp.md). |
| **F-F** | [doc 19](../design/19-town-features.md), [doc 24](../design/24-trading-and-market.md) | **The player card / friend-code feature is not built** — no `PlayerCardService` anywhere in the client. Both documents list it as an epic deliverable. Still wanted? **Decided 2026-09-28 — see the owner decisions under this table.** |
| **F-G** | [doc 21 M-F](../design/21-progression-web.md), STATUS.md | **`GET pmd/day` does not exist.** The client half shipped under different names (`GET pmd/daily`, `DailyCycleService`), and the day-key split landed (`utcDayKey` for shared content, `localDayKey` for pacing caps), but the `@Public()` decorators on `board`/`raid`/`day` are an api-time change and **api-time is not checked out in this worktree, so the server half could not be verified at all.** Doc 21 says this also repairs a live `/pmd/raid` 401. |
| **F-H** | [doc 30 §1.4](../design/30-pmd-feature-gaps.md) | **Wands remain the one genuinely unbuilt item class** (no category for them; `grep -i wand` over the item registry returns nothing). Still true after #241 added the Invisify **Orb** — orbs have always existed (8 at launch), so this row is about wands. Everything else doc 30 parked has since shipped. Still parked deliberately, or is it wanted? **Decided 2026-09-28 — see the owner decisions under this table.** |
| **F-I** | `styles.scss:114` (code comment, not changed) | The comment says "23 dialogs write `<h2 class="title" pmdDialogHeader>`"; it is **29 files** today. A hand-counted number in a comment rots. `CLAUDE.md` now tells readers to grep the directive instead. Fixing the comment itself is a `src/` change and out of scope for this ticket. |

> Owner decision (2026-09-28), F-A: **not now — stability first.** None of
> doc 18's A / B / C is to be built; the shipped entry gate
> (`BALANCE.raidMinLevel = 50`, #243) is the answer for now, and doc 18
> stays as analysis for later.

> Owner decision (2026-09-28), F-F: the player card / friend code is
> **parked** — not now, stability first.

> Owner decision (2026-09-28), F-H: wands are **parked** — not now,
> stability first.

---

## 2. Fixed in place

`file:line` is the line in the document **as it stood before this pass**.

### 2.1 Claims the code contradicts

| file:line | The claim | What the code does | Action |
|---|---|---|---|
| `docs/design/10-multiplayer.md:176-178` | "host removes them from rotation after 2 missed turns; their entity persists 10 turns for rejoin, then despawns" | No missed-turn counter exists. A 3s presence sweep (`FLOOR_SWEEP_INTERVAL_MS`) emits `peerLeftFloor` after `SWEEP_STRIKES_GONE = 2` (~6s) / `SWEEP_STRIKES_OTHER_FLOOR = 2` / `SWEEP_STRIKES_HUB = 4` (~12s); the mirror and ghost are destroyed the moment presence stops listing the peer (`reconcileGhosts`); a slow-but-present peer is auto-waited by the round timer, never dropped | **Fixed** — §4 rewritten with the real constants and the rejoin model |
| `STATUS.md:181` | same claim, as a completed Tier-1 fix | as above | **Fixed** — entry retained as a record of the claim, with the shipped behavior stated |
| `docs/design/10-multiplayer.md:5-7` | "no backend to run … No networking code exists today — greenfield" | api-time carries `pmd/save`, the daily board, `pmd/registry`, the market, parcels, vault, raid claims, rescues and homes; multiplayer has been shipped for months | **Fixed** |
| `docs/design/39-intent-reliability.md:659` | "**Not** a server. There is no backend and this design does not want one." | There IS a backend. The true non-goal is narrower: no server *in the live floor loop* | **Fixed** |
| `CLAUDE.md:4` | "Trystero P2P multiplayer (no backend)" | as above | **Fixed** — and the doc-wide convention is now stated: "no server" always means "no server in THIS loop" |
| `docs/design/10-multiplayer.md:160-172` (§3) | `combatStart(R, order)` / `combatEnd(R)` events; "15s soft timer" | Neither event exists in the `FloorEvent` union. Combat mode is **derived** per client from `DANGER_RANGE_TILES`; the timer is `ROUND_TIMER_MS = 60_000` and it **auto-waits** laggards rather than dropping them (cutscene watchers exempt) | **Fixed** — superseded box added; §1 likewise |
| `docs/design/10-multiplayer.md:145` | "2–4 players per session" | `MAX_PEERS = 7` + self = 8; the mesh cap is why | **Fixed** |
| `docs/design/30-pmd-feature-gaps.md:112` | "Weather: Cloudy, Snow \| missing" | Both are in `WeatherType`; Snow is in `DAMAGING_WEATHER`. **Seven** types ship | **Fixed** |
| `docs/design/30-pmd-feature-gaps.md:110` | "fog is unmapped and has no effect" | Fog scales Electric by `BALANCE.fogElectricScalar` and cuts hostile sight by `fogSightScalar` | **Fixed** |
| `docs/design/30-pmd-feature-gaps.md:328` | "Weather visuals \| missing" — while §1.3 of the same document said **done** | `weather-overlay.ts` draws seven skies through `SheetLoaderService` (A3/A7) | **Fixed** — the self-contradiction is gone |
| `docs/design/30-pmd-feature-gaps.md:3-8` | "traps and weather are genuinely still at 5 each. Doc 17 is the only doc accurate about its own subject: 'NOT IMPLEMENTED'" | Traps are 21 of ~25 + the Wonder Tile; weather is seven with overlays; doc 17 opens "SHIPPED 2026-09-14" | **Fixed** |
| `docs/design/13-story-and-narrative.md:598`, `14:36` | "the Partner needs a real `isPartner` roster marker" / "No `isPartner` on roster entries" | Shipped as `PmdProfile.partnerRosterId` — a pointer on the profile, not a per-entry flag, resolved in `story-state.service.ts:181-192`. That shape is deliberate: benching or promoting the Partner cannot orphan the story cast | **Fixed** — with "do not add `isPartner`" |
| `docs/design/12-evolution.md:3-4` | "Nothing here is implemented" | `progression/evolution.ts`, `pmd-evolution.generated.ts`, `evolution.spec.ts`, the Luminous Spring station, the evolution items | **Fixed** — all four boxes ticked |
| `docs/audit/2026-09-11-p2p-plumbing.md:352` (F6) | "the floor has **two** partial answers" | Four now: `DEFEAT_REASSERT_INTERVAL_MS`, `CLAIM_REASSERT_INTERVAL_MS`, `reassertSelfFaint`, the drift reconciler | **Fixed** — status box added, pointing at doc 39 / PR #240 rather than duplicating it |

### 2.2 Shipped work listed as unbuilt

| file:line | The claim | What the code does | Action |
|---|---|---|---|
| `docs/design/10-multiplayer.md:195-203` | all seven M8 definition-of-done boxes unticked | all seven shipped; **host migration + rejoin + desync resync landed in #224** | **Fixed** — ticked with evidence per box, and the room-lock box marked as shipped-in-a-different-shape |
| `docs/design/01..09,11-testing.md` "Definition of done" | **every** M0–M9 box unticked, while `STATUS.md` has said "M0–M9 fully implemented" since 2026-07-05 | shipped | **Fixed** — ticked, with two honest exceptions called out inline (no multiplayer e2e suite; the Google-login leg of the persistence smoke is not headless-drivable) |
| `docs/design/30-pmd-feature-gaps.md:308` | "Egg moves, relearn NPC, link moves \| missing" | **#222**: `progression/move-links.ts`, `move-learn.ts` `eggMovesFor`, `move-relearner-dialog/`, the Guild Grounds relearner NPC | **Fixed** |
| `docs/design/30-pmd-feature-gaps.md:§1.6` | "Missing: move linking, OHKO" | move linking shipped (#222); only OHKO is missing, intentionally | **Fixed** |
| `docs/design/30-pmd-feature-gaps.md:§5` | A1, A2, G2, G5, G6, G7, G8 bullets unstruck | all shipped 2026-09-14, and §1/§2 of the same document said so | **Fixed** |
| `docs/design/30-pmd-feature-gaps.md:§5` | "Parked with the owner: Wonder Mail codes, link moves, wands, egg moves/relearner" | rescue codes shipped (**#217**), link + egg moves shipped (**#222**); only wands remain | **Fixed** — see F-H |
| `docs/design/17-weather-overlays.md:193` | status-badge box unticked | A2 shipped `status-badge-rig.ts` | **Fixed** |
| doc 19 / 22 / 23 / 25 / 26 / 27 / 28 checklists | ~25 boxes unticked for work that shipped | `FeatureGateService`, `pmdTownRecords` (+ the contracts `townRecords` field), `PresenceLocation`, `PmdHomeSchema`, `FURNITURE_REGISTRY`, the home editor, `ChatPayload`/`ChatService`/`SpeechBubble`/`chat-widget`, quick chat, `MarketService`, `buildDojoArena`, `SeqTable`/`TableSessionService`, `YARD_GAMES`, personas, yard tickets and prizes, the pond, `FishingService`, `rosterCap`, `RosterQueryStore` | **Fixed** — ticked with the shipping identifier named; the two that are genuinely unbuilt are F-F |
| `STATUS.md:249-262` | "⚠ Uncommitted work (2026-07-05 campaign)" — a prominent warning | every item was committed and merged weeks ago; the warning stood for **eleven weeks** after it stopped being true | **Fixed** |
| `STATUS.md:303` | "Protect/counter move family unsupported" | `protect` is real entity state with EoS consecutive-use decay, with Reflect / Light Screen / Safeguard / Mist (doc 30 G4a). Counter is still unmodeled | **Fixed** |
| `STATUS.md:304` | "no dungeon music" | `music-registry.ts` maps BGM per theme with per-dungeon overrides (`bgmForDungeon`), the hub, the plot, eight camp terrains, the Monster House and more. Per-**move** SFX is what is missing | **Fixed** |
| `STATUS.md:278-281` | "weather overlays + status icons … nothing loads them" | both shipped 2026-09-14 | **Fixed** |
| `STATUS.md:305-308` | "'money'/'key' item categories … implementation still pending" | `key` and `box` shipped as real categories (G9); `poke_money` exists as a def. There is still no `money` **category** — floor Poké pickup is what remains | **Fixed** (narrowed) |
| `STATUS.md:97-99` | "`pmdTownRecords` is local-only until contracts gains a `townRecords` blob field" | `libs/pmd-shared/pmd-contracts/src/save-schema.ts:233` carries it | **Fixed** |
| `docs/design/20-story-overhaul.md:448` | "**`scripts/validate-story-keys.ts` needs work** … the validator must be taught to read the config modules — otherwise the entire ambient layer is invisible to CI" | It **was** taught: the script reads `keyBase` values out of `daily-visitor.ts`, `hub-chatter.ts` and `yard-personas.ts`, expands the quick-chat groups into `VARIANTS`, and since #236 scans `dungeon.log.*` alongside `story.*`. A chatter line added without its i18n row fails the gate | **Fixed** |
| `docs/audit/2026-09-11-shared-primitives.md:315` | canonical home = a new `shared/lib/economy/ticket-ledger.ts` with a `TicketCurrency` key | **Half taken.** The move happened — `shared/lib/economy/` exists and `dojo-tickets.ts` is there — but there is no `ticket-ledger.ts` and no `TicketCurrency`; `dojo-tickets.ts` and `minigames/yard-tickets.ts` are still two modules doing one job. What did land is the `day-key.ts` split, which removes the drift the finding most feared | **Status box added** (not closed) |
| `docs/design/README.md:3,45,53,65,73-87,185-186` | "Last updated 2026-09-14"; doc 10 as "per-room turn lock"; doc 18 as "recommendation + knobs"; doc 30 as "12/35 statuses, 5/25 traps, weather invisible"; a "Current state (verified 2026-07-04)" block; open questions 1 (sprite coverage) and 2 (evolution) still open; **doc 34 absent from the index entirely** | doc 10's lock was never built; doc 18 is reverted; doc 30 is 22/35 statuses, 21/25 traps + Wonder Tile, seven weather types with overlays; M0–M9 all shipped; both open questions are answered and shipped | **Fixed** — plus a provenance warning at the top naming the seven fleet proposals |

### 2.3 Names, paths and numbers that moved

| file:line | Named in the doc | Actually | Action |
|---|---|---|---|
| `docs/design/26-minigames.md:183-232` | `tblOpen` / `tblJoin` / `tblLeave` actions | the six minted actions are `tblIntent`, `tblEvent`, `tblHello`, `tblBye`, `tblSnapReq`, `tblSnap` — open/join folded into hello, leave/resign into bye | **Fixed** |
| `docs/design/26-minigames.md:138` | `shared/config/minigame-registry.ts`, `MINIGAMES`, `MinigameId` | `shared/lib/minigames/yard-games.ts`, `YARD_GAMES`, `YARD_GAME_IDS` | **Fixed** |
| `docs/design/26-minigames.md:165` | `TableSyncService` | `TableSessionService` | **Fixed** |
| `docs/design/26-minigames.md:232` | `BALANCE.yardLeaveGraceMs` (20s) | `TABLE_LEAVE_GRACE_MS` (`seq-table.ts:125`), a module constant | **Fixed** |
| `docs/design/26-minigames.md:251` | `BALANCE.yardHashEvery` (default 4) | `TABLE_HASH_INTERVAL = 8` (`seq-table.ts:118`) | **Fixed** |
| `docs/design/26-minigames.md:167,251` | `table-protocol.ts`, `shared/config/yard-props.ts` | never created; the constants live in `seq-table.ts`, the station ids with the hub's other stations | **Fixed** |
| `docs/design/25-dojo-pvp.md:241-299,621` | `DOJO_ARENA_SIZES`, `DOJO_PILLARS_MAX`, `DOJO_POOLS_MAX`, `DOJO_TRAPS_MAX`, `DOJO_BUILD_ATTEMPTS` | `dojoArenaSize()` + `BALANCE.dojoArenaPillarChance/WaterChance/TrapChance` + `dojoArenaMaxAttempts` — **per-tile chances, not max-counts per size**. Only `DOJO_TRAP_POOL` kept its name | **Fixed**, and the mirror-symmetry + all-spawns-reachable guarantee the section omitted is now recorded |
| `docs/design/25-dojo-pvp.md:117,120` | `DojoBout.arenaSeed`, `.requiresCleared` | neither field exists; gating is `requiresBelt` only | **Fixed** |
| `docs/design/25-dojo-pvp.md:41` | a `DOJO_BGM` entry in `music-registry.ts` | not present | **Fixed** |
| `docs/design/25-dojo-pvp.md:157-160` | `DayCycleService`, `todayUtcKey()` | `DailyCycleService`; `utcDayKey` / `localDayKey` in `libs/pmd-shared/pmd-contracts/src/day-key.ts` | **Fixed** |
| `docs/design/21-progression-web.md:371,540,601` | `GET pmd/day`, `DayCycleService`, `todayUtcKey()` | `GET pmd/daily`, `DailyCycleService`, `utcDayKey`/`localDayKey` — and as **two** functions, because one clock let a player west of UTC collect a second ticket allowance early | **Fixed**; server half is F-G |
| `docs/design/21-progression-web.md:347` | `visitorId` from a `rotationIndex`-style function | `hubVisitorForDayKey` in `libs/pmd-shared/pmd-contracts/src/daily-gen.ts` | **Fixed** |
| `docs/design/05-missions-and-story-quests.md:124-127` | `mission-runtime.ts`, `mission-objectives.ts`, `shared/lib/missions/board-gen.ts` | one file, `shared/lib/missions/run-missions.ts`; the generator is `libs/pmd-shared/pmd-contracts/src/board-gen.ts` so the server runs the same code | **Fixed** |
| `docs/design/23-chat.md:176` | `syncHubPresence` | the push guarded by `lastHubPresenceSync` / `SQUARE_PRESENCE_SEND_MS` | **Fixed** |
| `docs/design/23-chat.md:345,485,490` | `quick-chat-menu.component.ts`, `chat-payload.spec.ts`, `chat-sim.spec.ts` | `chat-widget.component.ts` + `quick-chat.config.ts`; `chat-protocol.spec.ts`; `party-chat-roundtrip.spec.ts` + `chat-log.spec.ts` | **Fixed** |
| `docs/design/22-home-building.md:82,93,131,438` | `createColliders`, `applyStationAnchors`, `peersInHub()`, `editorOpen()` | `collidersFrom()`/`buildColliders()`, `anchorPointsFrom()`/`exitRectsFrom()` (the hub was rebased onto the shared district helpers), `peersIn(location)`, `this.editor.open()` | **Fixed** |
| `docs/design/24-trading-and-market.md:464,776,787` | `market.config.ts` | `libs/pmd-shared/pmd-contracts/src/market.ts` (`MARKET_CONFIG`) | **Fixed** |
| `docs/design/27-fishing.md:739` | `FishingSession` | `FishingService` + `FishingPhase`/`FishingUiPhase` | **Fixed** |
| `docs/design/28-guild-register.md:123,422` | `dungeon-spawn-sets.generated.ts` in `libs/pmd-shared/pmd-contracts` | not built; the client's `dungeon-spawn-tables.generated.ts` is still the only copy | **Fixed** (marked not-built) |
| `docs/design/09-persistence-and-api.md:80` | `board-gen.ts` "must be shared" | done, and the package now holds eleven shared modules — enumerated | **Fixed** |
| docs 22–28, audits ×4 | `apps/pmd-online/src/app/...`, `guidelines/PROJECT.md` — paths written from the superproject root that do not resolve from this submodule | `src/app/...`, `../../guidelines/PROJECT.md` | **Fixed** across 9 files |
| `docs/design/02-dungeon-progression.md:297` | "Linear unlock chain read from save data" as a DoD item | shipped, then superseded by `Gate` predicates + region grouping (doc 21, #213) | **Fixed** |
| `docs/design/06-items.md:291` | "Registry with ~60 items" | ~110 defs, including the `key` and `box` categories | **Fixed** |
| `STATUS.md:5-10` | "The 12-document design plan"; "152 unit tests across 28 files"; "18 Playwright e2e collected" | 38 design docs; 373 unit spec files; 53 e2e specs | **Fixed** — and the count line now says pass/fail is CI's answer, because a pinned test count is wrong within a week |
| `STATUS.md:31,38,51` | scene list (4 of 11); "`e2e/tests/` — 9 Playwright suites"; "story quests (25)" | 11 scene dirs incl. `district`/`plot`/`base`/`club`; 53 specs; 26 quests | **Fixed** |
| `STATUS.md:61` | M8 shipped "combat locks" | danger-scoped **derived** combat, which is not the room lock doc 10 §1/§3 specified | **Fixed** |
| `docs/audit/2026-09-11-p2p-plumbing.md:39,95` | `shared/lib/multiplayer/dojo-tickets.ts`, `table-session.ts` | `shared/lib/economy/dojo-tickets.ts`, `core/services/party/table-session.service.ts` | **Fixed** in the follow-up box |
| `CLAUDE.md:170` | "the dialog-heading idiom all 23 dialogs share" | 29 files use `pmdDialogHeader` | **Fixed** — readers told to grep, not to trust a count. See F-I |

### 2.4 Provenance (ticket item 3)

Every design document now carries a `_Provenance:_` line as its first body
line. Determined from `git log --follow --diff-filter=A` on the file plus the
creating PR's body — **"Opened by the fleet runner" in the PR body is the
signal**, not the commit author, because fleet PRs merge under the owner's
GitHub account.

| Provenance | Documents |
|---|---|
| **Written by the owner** | 01–17 (created directly, 2026-07-04 → 2026-07-17), 19 and 22–28 (PR #18, an owner-written body), 30 (PR #72), 31 (#91), 32 (#94), 33 (#109), 35 (direct, 2026-09-20) |
| **Written by a fleet job as a proposal** | **18** (PR #4, job #346/ticket #140) · **20**, **21** (PR #9, job #350/ticket #151) · **29** (PR #52, job #518/ticket #150) · **34** (PR #139, job #695/ticket #358) · **38** (PR #147, job #734/ticket #359) · **39** (PR #240) |

Three of those proposals shipped with their own code in the same PR (29, 34,
38) and describe what exists; two are unapproved designs (**18**, reverted;
**39**, never started); two are partly built (20, 21). Doc 10's provenance
records the split case — owner-written, with §2.1/§2.2 added by fleet jobs
against shipped code.

---

## 3. Verified accurate — checked and left alone

Recording these so the next audit does not re-derive them.

- **doc 10 §2.1** authority buckets, and **§2.2** party XP: match
  `floor-host.ts` / `floor-state.ts` / `xp-participants.spec.ts` exactly,
  including `BALANCE.multiplayerXpShare: 'full'` and the 100ms in-dungeon
  presence throttle beside the 3s heartbeat.
- **doc 10 §3 item 4** (stairs vote): `STAIRS_VOTE_MS = 30_000`, all-ready
  short-circuit, `atStairs: 1` dropping the waiter off the combat grid.
- **doc 10 §5** revive mechanics: seed spent, `reviveTeammate` → ordered
  `peerRevived` → `floor(maxHp / 2)` on the nearest free tile. Accurate; the
  gap is discoverability (F-B).
- **doc 10 §2** "allies disabled in multiplayer": true — party runs are
  leader-only, escort allies are local-only entities.
- **doc 02 §The under-level warning**: correctly records
  `BALANCE.underLevelWarningMargin` as **removed**, which is why the grep
  fails. Not a defect.
- **doc 17 header**: "WEATHER OVERLAYS SHIPPED 2026-09-14 … status icons
  still unbuilt" was accurate when written; the icons then shipped too (A2),
  and the one remaining box is now ticked.
- **doc 34** ("`CoinFlipDialogComponent` is gone") and **doc 33**
  ("`plot.json` is gone"): both correctly describe deletions. The absent file
  is the point.
- ~~**GENERATOR_VERSION is 3**~~ — **it is 4 as of 2026-09-22.** It was 3
  when this audit was written; #241's three new `floorLoot: true` items grew
  `FLOOR_LOOT_POOL` and remapped every seeded loot draw, so the constant
  bumped (`generator-version.ts`, pinned by `floor-purity.spec.ts`, consumed
  by the rescue-code format). Doc 30 §1.4 now records why. **No document
  states a stale number** — this bullet is the only place that did, and this
  is it being corrected. Worth noting as a pattern: a version constant is
  exactly the kind of fact a docs audit should cite by spec-pin rather than
  by value, because the pin stays true.
- **104 dungeons**: `dungeon-registry.spec.ts:16` pins the length; every doc
  that quotes 104 is right.
- **Sprite coverage**: STATUS.md's "5 bosses render as Substitute (893, 896,
  1001, 1002, 1014) → 980/1025" matches `MISSING_SPRITE_DEX_NOS` exactly.
- **doc 09's api-time entity and route names** (`PmdRescueJob`,
  `PmdBoardCompletion`, `JwtAuthGuard`, `UserThrottlerGuard`, …), and doc
  24's and doc 28's: these live in **api-time and `libs/pmd-shared/pmd-contracts`**.
  The contracts half was verified against `libs/pmd-shared/pmd-contracts/src/`.
  **api-time is not checked out in this worktree**, so every server-side
  identifier in docs 09, 19, 24 and 28 is UNVERIFIED rather than confirmed —
  see F-G. A later pass with the submodule present should finish that.
- **CLAUDE.md's "Canonical helpers"** section: every path, constant and spec
  name in it resolves — `grid-util.ts`, `deltaToDir`, `tileToWorld`,
  `scope-phaser-keyboard.ts`, `animationsForMoves`, `unloadAllExcept`,
  `PokemonSpriteManager.refCounts`, `district-map.ts`,
  `district-plumbing.ts`, `BALANCE.walkUpPromptRadiusPx`,
  `src/testing/station-reach.ts`, `MIN_UI_MAGNIFICATION`,
  `UI_FONT_LINE_HEIGHT`, `ui-sfx.config.ts`, `LibGamepadButton`,
  `log-i18n.spec.ts`, `worker-state-is-per-test.spec.ts`,
  `vitest-order-probe.config.ts`, and `worker-state.setup.ts` really is in
  `angular.json`'s `setupFiles`. Only the "23 dialogs" count was wrong.
- **"No server" claims that are correctly scoped** and were left alone: doc
  16:111 (the rescue-code loop), doc 18:122, doc 19:292, doc 20:295, doc
  22:518, doc 23:7/28, doc 25:505-507, doc 28:90/230, doc 39:146. Each says
  "no server *in this loop*", which is true. Only doc 39:659 and `CLAUDE.md`
  generalized it into a false statement about the project.

---

## 4. Not done, and why

- **The player wiki (`wiki.content.ts`) was not touched** — per the ticket,
  it is a separate ticket after the release. Its "not built yet" lines were
  therefore not reconciled, and **F-B's discoverability gap lives partly
  there**.
- **api-time-side claims are unverified**, not confirmed (above, F-G).
- **Line numbers inside the five `docs/audit/` documents were not
  rewritten.** They are dated snapshots (`7d68700`, 2026-09-11) and
  rewriting them would destroy that. A note at the top of the p2p audit now
  says: trust the identifier names, not the line numbers.
- **No `src/` comment was corrected**, including `styles.scss:114`'s dialog
  count and `dungeon.scene.ts:3159`'s "doc 10 §5" citation for the stairs
  wait (stairs are §3.4; §5 is collapse and rescue). Both are one-line
  `src/` edits for a later ticket.
- **~50 checkboxes remain unticked** in docs 19–29 for work that genuinely
  has not shipped (server routes, migrations, WCAG sign-offs that need a
  human pass, offline audits that need airplane-mode runs). They were left
  unticked deliberately: an unverifiable box is worse ticked than untouched.
