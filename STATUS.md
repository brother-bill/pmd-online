# PMD-Online — Project Status

Multiplayer Pokemon Mystery Dungeon game built with Angular 21 + Phaser 4 (4.2.1).

> **Dated (2026-11-14).** The last full pass over this file was 2026-10-13.
> On 2026-11-14 only the counts in the next paragraphs, the Architecture
> table, the Key directories list and the two-player e2e gap were brought up
> to date; the "Landed", "Completed", "Asset serving" and "Needs the user"
> sections below are as they stood on 2026-10-13 and have not been
> re-checked. For anything they say, trust `CLAUDE.md`, the
> [docs index](docs/design/README.md) and the code over this file.

**Last full pass: 2026-10-13** (a docs truth pass: the item count under Key
directories, the July "redeploy api-time" warning closed, and the
two-player e2e gap stated exactly; before it the same day, the player wiki
brought up to date with the 2026-09-29 → 10-12 landings — see the last
bullet of that section).
Before that, **2026-10-12** (docs-vs-code correction pass: counts
recounted, the raid entry gate corrected — it was reverted on 2026-09-22 —
architecture rows for Zosma and three.js, and a themed summary of what
landed 2026-09-29 → 2026-10-12). Before that, 2026-09-28 (status
passthrough: design-doc boxes ticked with file evidence, known gaps
re-checked against the code, and the 2026-09-28 landings below). The
previous passthrough is
`records/audit/2026-09-21-docs-passthrough.md`.

The original 12-document design plan (`docs/design/`, M0–M9) is **fully
implemented**, plus the post-plan backlog and the roadmap-audit fix campaign
(below). `docs/design/` is now **75 numbered documents** (01–35, 38–74, where
four documents share the number 61; `ls docs/design/[0-9]*.md | wc -l`,
recounted 2026-11-14), not 12: docs 12–17 grew out of the plan, 19–28 are the
town-feature set, 29–35 and 38 are later passes, 39 began as a proposal and
is now built for the floor, dojo-lobby and Play Yard channels (its own Status
line), 40–49 were added after 2026-09-21, 50–59 after 2026-09-28, and
60–74 after 2026-10-13 — most of 50–58 are built; the [docs index](docs/design/README.md) carries
each one's status. Read each document's **provenance
line** (added 2026-09-21) before building from it — "written by a fleet job
as a proposal" is not a decision, and doc 18 is the cautionary tale.

**Spec counts as of 2026-11-14** (`da3523b6`): 1,406 tracked `*.spec.ts`
files under `src/` (`git ls-files 'src/**/*.spec.ts' | wc -l`) and 65
Playwright specs under `e2e/tests/` (`ls e2e/tests/*.spec.ts | wc -l`). The
registry counts in the next paragraph were not recounted.

**Size as of 2026-10-12** (recounted at `82bd3909` by listing the tree and
loading the registries in a throwaway spec): 819 tracked `*.spec.ts` files
under `src/` (`git ls-files 'src/**/*.spec.ts'`; the full run CLAUDE.md
quotes earlier the same day counted 805 — sixteen spec files landed
after it), 38 Playwright specs under `e2e/tests/` (down from 53 — the
2026-09-22 consolidation moved engine-only specs into unit specs), 104
dungeons (`dungeon-registry.spec.ts:16` pins the length), 26 story quests
(`STORY_QUESTS`), 723 `ITEM_REGISTRY` entries (475 furniture/swatch rows +
248 bag items, among them 38 TMs, 47 mega stones, 19 materials and 17
tools), 4 committed golden fixtures (`src/testing/goldens/`: combat replay,
daily board, party strike, boss-scene framing). The old "~110 item defs"
could not be reproduced — the registry already held 526 entries at the
2026-09-21 commit.
**Pass/fail is CI's answer, not this file's** — earlier revisions of this line quoted a test count from the
day they were written ("152 unit tests across 28 files") and it was wrong
within a week. Check the last CI run.

---

## Architecture

| Layer | Tech | Purpose |
|-------|------|---------|
| UI / HUD | Angular 21 (signals, OnPush) | Overlays, menus, dialogs, status panels |
| Game Engine | Phaser 4 (4.2.1, exact pin in `package.json`; upgraded from 3.90.0 on 2026-09-25, PR #380 — doc 47 §14 (`records/archive/design/47-phaser-4-upgrade.md`)) | Sprites, animation, particles, camera |
| Pokemon Data | @pkmn/dex + @pkmn/data | Species, moves, types, abilities (all gens) |
| Damage Calc | `@smogon/calc/dist/adaptable` (`pmd-damage.ts:7`, the data-free entry since #813; generations come from our own `pmdGenerations`) | Mainline damage engine, PMD-adjusted |
| State | NgRx Signal Store | Turn state, inventory, weather, explored tiles |
| Persistence | RxDB (Dexie/IndexedDB) | Profile, roster, bag, storage, missions, progress, run quicksave |
| Sync / API | api-time (NestJS) | Save snapshots, daily board, rescue jobs, auth |
| Multiplayer | Trystero 0.27 (WebRTC) | Party sessions, floor-host protocol, host-authoritative combat (doc 55) |
| Town world (Zosma) | `apps/pmd-world` (WebSocket relay; client `WorldRoom`, prod `worldUrl` = `wss://world.pmd-online.com` since #557) | Public town presence, Quick Chat, emotes, party invites — fan-out only, never simulates ([doc 50](docs/design/50-zosma-world-server.md)) |
| 3D views | three.js 0.185 (`shared/lib/three/`) | The furnished rooms (`features/home/view-3d/rooms/`, doc 22 §6.1), what they share with the camp (`features/home/view-3d/shared/`), the 3D pond (`features/fishing/view-3d/`, doc 44), the base camp (`features/home/view-3d/camp/`) and the Colosseum (`features/colosseum/view-3d/`); Phaser is parked or stepped headless beside it (`PhaserLoopPark`) |
| Dungeon Gen | PIGO-based generator (seeded) | Deterministic floor layout per (runSeed, floor) |
| Hosting | Deployed by the maintainers' pipeline (since 2026-10-17) | pmd-online.com and www, from `main` or `hotfix/*`. Each deploy also cuts the `YYYY.MM.DD+<sha7>` tag and its draft, and the patch notes are published once it is live |
| Assets | Cloudflare R2 (`assets.tahatime.com`) | Tilesets, sprites, portraits, particles, items — **dev and prod both use this CDN** (see Asset serving) |

**Key directories:**
- `docs/design/` — the numbered design docs (75 on 2026-11-14); each cites its milestone, its
  definition of done and (since 2026-09-21) its provenance
- `src/app/core/scenes/` — Phaser scenes: `boot`, `preloader`, `title`
  (doc 40) and `intro`, `main-menu`, `personality-quiz`, `hub-world`,
  `dungeon`, plus the maps added later — `district` (doc 32, the shared
  `DistrictScene`), `plot`/`base` (doc 22/33), `club` (doc 35),
  `restaurant` (doc 45), and `beach-intro`, `colosseum`, `map-preview`,
  `region` and `zone`
- `src/app/features/dungeon/lib/turn-system/` — turn engine, combat, status, AI, items
- `src/app/features/dungeon/lib/progression/` — XP, level-up, recruitment, rank, evolution
- `src/app/features/multiplayer/lib/` — pure floor-host protocol (reducer + validator + hash)
- `src/app/shared/config/` — dungeon registry (104), items (723 entries, of
  which 475 furniture/swatch rows — the 2026-10-12 recount under "Size"
  above; the old "526, of which 313 furniture" was the 2026-09-21 registry),
  shops, story quests (26), regions, raids, balance, and the generated tables
  (`dungeon-spawn-tables.generated.ts`, `fishing-pools.generated.ts`)
- `src/app/core/services/` — save, sync, auth, rescue, party/floor-sync, dungeon-run, test-api
- `src/testing/goldens/` — the 4 committed JSON golden fixtures (`pnpm test:goldens:update`)
- `e2e/` — 65 Playwright specs (2026-11-14) driven through `window.__pmdTestApi`. They run
  from `e2e/` (from the app root, playwright discovers the vitest `*.spec.ts`
  instead) and gate the deploy in CI; **fleet jobs do not run them**
- `../api-time/src/app-modules/pmd/` — save/board/rescue endpoints (separate submodule)
- `../pmd-world/` — the Zosma WebSocket relay (doc 50)

---

## Landed 2026-09-29 → 2026-10-12

291 first-parent commits (#513–#820), so this is a summary by theme rather
than the one-line-per-PR list below; `git log --first-parent
--since=2026-09-29` is the full record. Nothing merged 2026-10-09 → 10-11.

- **Zosma, the public town world** (doc 50) — the client half and the launch:
  `WorldRoom` over WebSocket (#522), the wire contract pinned (#520, #526),
  a world room held beside the party room (#527), chat across both rooms
  (#528), presence/ghosts/party tags/mute & hide (#529, #530), targeted
  invites (#531), the two-player e2e (#532), and **launch on 2026-09-30**:
  `environment.prod.ts` sets `worldUrl: 'wss://world.pmd-online.com'`
  (#557). The Stadium's rhythm party rides it too (#592, #598, #687,
  #695–#714, #696).
- **Multiplayer quality and connectivity** (docs 51, 52, 49) — co-op floors
  agree on the enemy roster and the floor host (#538–#540, #544, #547), the
  multiplayer event log and the "Experiencing issues?" report (#541, #545),
  reload rejoin and parked-run resume (#549, #550), TURN credentials into
  the party join (#552, #707), connectivity diagnostics and outcome
  telemetry (#554, #588, #593, #602, #607, #710, #717, #718).
- **Host-authoritative combat** (doc 55) — strike/strikeResolved contracts,
  the host resolver, attacker and observer clients, host-resolved items and
  throws, ordered teammate ghosts (#654–#669, #678, #681, #704).
- **Crafting** (doc 53, #612, #620–#644, #749) and **player trade** (doc 54,
  #633–#640, #642).
- **Home** (docs 56–58) — textured interiors and starter tents (#685–#694,
  #698), two storage limits (doc 57, #682, #688, #697, #701), the 3D home:
  view (#712), editor with the 2D/3D toggle on (#716), walk mode (#752,
  #764), furniture 3D kinds, boxes and turnarounds (#735–#788), sets, well
  rested and crop beds (#738–#746), the stage camera and piece picking
  (#801–#818). `BALANCE.home3dEnabled` is `true` (`balance.config.ts:2379`
  at `c98f2ff1`; it was `:2367` on 2026-10-12).
- **Server clock** — the client's game day is the server's (2 AM US Eastern
  reset), and daily seeds, pacing caps, the garden and lighting read it
  (#621, #623, #624, #626, #628, #631).
- **Town lighting** (#569–#576, #585, #715), the **final title film** (#577),
  Spinda's Café back to **2D only** (#719), **error reporting** to Sentry
  through the game's own origin (#513, #677).
- **2026-10-12** — doc 59 (menus, #794) and its first landings (#795–#800,
  #808), `test:dir` (#798), Pokémon Square's townsfolk and points of
  interest (#803, #806, #812, #817, #820), dead-code removal (#811), the
  data-free `@smogon/calc` entry (#813).
- **Player wiki, refreshed 2026-10-13** (`features/wiki/wiki.content.ts`,
  "Mechanics reviewed 13 October 2026") — covers everything above: Zosma
  (joining, worlds, what strangers see, invites, mute & hide), party trade
  (doc 54) beside the Trade Post, a Crafting section (doc 53: stations,
  recipes and scrolls, the biome haul, the Workshop shelf), the 3D home, walk
  mode, furniture sets, Well rested, the Reviver Seed Bed and the home chest
  (docs 56–58), the first-clear level cap, a Menus & controls section
  (doc 59), and a ten-question player FAQ at the top (`/wiki#questions`;
  `docs/faq/README.md` stays the maintainers' guide list and points there).
  Stale lines fixed: "no game server in the middle", no upstream
  acknowledgment (doc 39), the host resolving only enemies (doc 55), an
  untranslated combat log (#483), no badge art (6 of 10 tiers have it), the
  garden's local calendar day and sleep advancing it (both wrong since
  #621–#631), 1–12 Trade Post stalls (the server's is 3–10), home tables
  "not wired", the Stadium as party-only and solo, the Warp Seed doing
  nothing for a non-host, and an item line that offered Mega stones to the
  Post. New counts and names are derived from the registries, and
  `wiki.content.spec.ts` pins each retired claim.

## Landed 2026-09-28

One line per merged pmd-online PR, from `git log origin/main` (UTC day, so
#444/#445 — committed late on 2026-09-27 US Eastern — are included).

- **#444** fix(save): `pmdTownRecords` v6 gets its migration strategy — #436 had bumped it without one, and every existing save failed to open (DM4)
- **#445** fix(save): a migration stored as ERROR is retried instead of replayed on every boot (superseded by #447)
- **#446** fix(raid,daily): the raid/daily/board clock reads are public in api-time — no token, no 401 (client half of api-time #155)
- **#447** fix(save): the save opens through one guarded path, `openSaveDatabase` — failed migrations reset, a Web Lock so one tab migrates, bounded per-collection migration, a recoverable error dialog
- **#448** fix(registry): an evolution updates its Guild Register row, so the boot-time save upload is no longer refused
- **#450** feat(dungeon): first-clear level cap — the party enters an uncleared dungeon capped to its recommended level (owner request)
- **#451** test(cafe-3d): TestBed no longer imports the whole kitchen to compile the café overlay (first test 1.6s → 138ms)
- **#452** fix(save): `getTownRecords` queues its first-use create, so two fresh-save reads no longer both insert `main`
- **#453** refactor(home): one `clampHomeTier` / `HOME_TIER_COUNT` for every home table
- **#455** feat(dungeon): floor-enter and boss-floor story beats are raised through `StoryDirectorService` (doc 35 §2.1)
- **#456** refactor(rng): shop, fishing, kecleon-shop and lakeside textures use pmd-contracts' `mulberry32` / `hashString`
- **#457** fix(a11y): the café deck rule draws with a real color; the home-visit dialog no longer nests a dialog role
- **#458** refactor(rng): one `weightedIndex()` in `dungeon/rng.ts` for the fishing, spawner and move-choice roulettes
- **#459** feat(story): hub-enter and station moments (square, guild desk, board, Landing, Guild Grounds) are raised through `StoryDirectorService`
- **#460** docs: AGENTS.md regenerated (two more un-numbered regenerations landed the same day)
- **#461** fix(town): dojo and pond doors read their Charter rows through `FeatureGateService`; `BALANCE.fishingEnabled` deleted
- **#462** build: cached lint (eslint, content strategy) and a new incremental `typecheck` script
- **#463** feat(rescue-code): mission codes are minted by the standard rescue-code encoder and can start a run on their seed
- **#464** feat(chat): chat, emotes and quick chat follow the Charter's chat row; quick-chat unlocks live in `pmdTownRecords`; `BALANCE.chatEnabled` deleted
- **#465** feat(controls): a Controls dialog remaps keyboard and pad bindings from the hub menu
- **#466** feat(spar): the lobby's seating is replicated and its ready/start handshake is sequenced, acked and resent (doc 39 §2.11)
- **#467** fix(ui): `--pmd-info` / `--pmd-ok` / `--pmd-warn` tokens; no `--pmd-menu-border` inside a border shorthand
- **#468** docs: design-doc status passthrough; this section's first half
- **#469** feat(status): Whiffer, Sleepless and Embargo, each off the move that causes it (doc 30 §1.1)
- **#470** fix(multiplayer): one `electHost` (`features/multiplayer/lib/host-election.ts`) for the floor, Play Yard tables, dojo lobby, restaurant and spar betting pool; the 8-player party cap is enforced on join (`partyFull`, and `admittedOnly` drops the joiner's traffic)
- **#471** perf(minimap): the wall layer is cached; a blink redraws markers only
- **#472** fix(errors): unhandled rejections reach `CrashReportService`; the dungeon's fire-and-forget save writes `.catch(reportRejection(where))`
- **#473** fix(multiplayer): Play Yard table intents are sequenced, acked and resent (doc 39 §2.10)
- **#474** feat(yard): Munchlax's prize wall — play tickets buy tables and phrases (doc 26 §5)
- **#475** fix(a11y): partner select is an icon grid — arrows/d-pad move, Enter/A picks, strings keyed
- **#476** fix(a11y): the dungeon HUD's inline English is keyed; spokes and done jobs say their state
- **#477** fix(multiplayer): a host promoted mid-floor spawns reinforcements — the gate reads the live `isPuppet()`
- **#478** fix(multiplayer): stairs votes, table hello/bye/snapReq and presence go through `parse.ts` validators like every other party channel (MP-1)
- **#479** docs: AGENTS.md regenerated
- **#480** test(dungeon): `tile-interaction-handler` spec — Poké pile, shop hold, full bag, stairs > item > trap
- **#481** i18n: the personality quiz and natures in es and ja
- **#482** refactor(dungeon): `RETURN_TO_HUB` settlement becomes `returnToHub()` plus a pure expedition-settlement module
- **#483** i18n: the combat log (`dungeon.log.*`) in es and ja
- **#485** test(unit): generator/move-offer spec timeouts cut, one reachability sweep, no real-timer sleeps
- **#486** types(dialog): `DialogService.open<T, D, R>` returns a typed `DialogRef<R, T>`; the 16 `closed as unknown as` casts are gone
- **#487**, **#491**, **#493**, **#495** i18n: every `story.*` namespace in es and ja (what still matches English is proper names)
- **#488** docs: the owner's "not now — stability first" decisions (see Known gaps)
- **#489** feat(dungeon): the first-clear cap never goes below `BALANCE.starterLevel` (5), now the one starting level
- **#490** refactor(mp): multiplayer timings (`partyPresenceIntervalMs`, `floorHashIntervalMs`, `yard*`, `homeVisitHostTickMs`) live in `BALANCE`; `protocol.ts` keeps only wire constants
- **#492** fix(unlock-ledger): `prizeSource` is set by the prize-granting paths, so an ordinary boss recruit no longer writes a Pit-trial row
- **#494** feat(dojo): 'kit' spars hand out `DOJO_KIT`; a loss or draw pays 1 ticket

## Completed (design plan M0–M9)

- **M0 balance/config** — `balance.config.ts`, enemy BP caps, collapse penalties
- **M1 dungeon progression** — 104-dungeon registry (dex-order bosses), derived DL/levels,
  generated spawn tables, linear unlock chain, content validation scripts in CI
- **M2 bosses & recruitment** — fixed boss arenas, swarms (Bidoof/Meltan ×4), boss
  recruit rolls on revisit, wild recruitment, faint cascade, collapse penalty
- **M3 progression** — XP/level-up/move-learning, team rank (10 tiers, bag caps, RP)
- **M4 items** — ~56-item registry, bag cap by rank, throwables, TMs, held items, shop
- **M5 statuses & moves** — 10 launch statuses, secondaries from dex data, stat stages,
  weather engine, boss status caps, held-item immunities
- **M6 missions & story** — daily seeded board (client/server golden-tested), 5 mission
  types resolving in-dungeon, 25 story quests across bands 1–7
- **M7 hub & persistence** — Pokémon Square stations with NPC shopkeepers, RxDB save,
  personality quiz
- **M8 auth/sync/MP** — GIS sign-in → bearer TokenPair, client-authoritative save
  snapshots with fork resolution, Trystero party sessions, floor-host protocol
  (intents → validated ordered events → pure reducer, state-hash desync detection,
  host migration), **danger-scoped derived combat** (not the room "combat lock"
  doc 10 §1/§3 originally specified — see doc 10 §2.1 rule 4b), co-op revive
- **M9 testing** — seeded goldens as committed JSON fixtures, sim replay tests,
  e2e via dev-only `__pmdTestApi`, CI content gate
- **Backlog (2026-07-04)** — keep-4 move replace, held-item give/take, weather pools,
  bossScript variants (flee-and-chase / add-waves), run quicksave + rescue jobs,
  MP enemy lifecycle replication, hub Tiled anchoring, canvas e2e

## Completed (Play Yard — minigames, 2026-09-09)

Doc 26's T4. The town square gained a Play Yard: a notice board and three
primitive-drawn table props (`yard`, `yard-chess`, `yard-gummi`, `yard-memory`
stations; positions are a first pass, re-anchorable via the Tiled "Stations"
object layer).

- **Minigame contract** — `shared/lib/minigames/minigame-def.ts`: pure,
  deterministic, serializable, no wall clock in state, `legal()` as the sole
  validator. Adding a game is a data change, not a protocol change.
- **`SeqTable`** — `features/multiplayer/lib/seq-table.ts`, a SIBLING of
  `floor-host.ts`/`floor-state.ts` (both untouched; the combat golden is green).
  Six `tbl*` Trystero channels on `PartySessionService` (`tblIntent`,
  `tblEvent`, `tblHello`, `tblBye`, `tblSnapReq`, `tblSnap`), opener-hosts with
  lowest-peerId migration, `stateHash` every `BALANCE.yardHashEvery` (8) moves,
  snapshot on gap, resign, `BALANCE.yardLeaveGraceMs` (20s) leave grace, seats by
  join order, spectators receive events only.
- **Launch games** — chess (full rules; perft matches published counts to
  depth 3 on five standard positions), Gummi Drop (connect-four with gummi
  sprites), Concentration (seeded portrait pairs, 2–4 seats).
- **Personas** — `shared/config/yard-personas.ts`: Munchlax (capture bias),
  Alakazam (depth-3 alpha-beta, node-capped), Bidoof, Chatot, Wobbuffet. Every
  persona move is re-checked against `legal()` before it leaves the harness.
- **Rewards** — `yardTicketsPerWin` / `yardTicketCapPerDay` in `BALANCE`,
  identical vs NPC and vs peer; records in the new `pmdTownRecords` collection;
  cosmetic prize wall (`yard-prizes.ts`). No ranked mode, ever.
- **A11y** — `BoardGridComponent` is a real ARIA grid with roving tabindex and
  two-dimensional arrow keys; `DialogService` forwards the gamepad d-pad into
  it as key events; hints are text + shape, never color; clocks are off by
  default, adjustable, and never decide a game.

**Known follow-ups, re-checked 2026-09-21:**
- ~~`pmdTownRecords` is local-only until `libs/pmd-shared/pmd-contracts` (superproject
  repo) gains a `townRecords` blob field~~ — **closed**,
  `libs/pmd-shared/pmd-contracts/src/save-schema.ts:233` carries `townRecords`.
- ~~`GET pmd/day` does not exist~~ — **closed**: it shipped as `GET pmd/daily`
  (`DailyCycleService`), and on 2026-09-28 api-time made it and `raid`/`board`
  `@Public()`, which ended the production `/pmd/raid` 401s (doc 21 §4.2). The
  split that made the endpoint safe to add: `libs/pmd-shared/pmd-contracts/src/day-key.ts` separates `utcDayKey`
  (shared content — board, visitor, coin flip, pond contest) from
  `localDayKey` (per-player pacing caps), so one save no longer carries two
  clocks and a player west of UTC no longer collects a second allowance early.

## Completed (ambient NPC dialog, 2026-09-11)

Doc 20 §5's ambient layer: the hub's station NPCs now talk without being
asked. The system half is done; the content is a seed pool, not the finished
cast (the story-production pass writes the rest).

- **Content model** — `shared/config/town/hub-chatter.ts`: `ChatterDef`
  (1 speaker = overhead line, 2 = an alternating exchange), `HUB_CAST` (14
  station NPCs, keyed names), and conditions over state that already exists —
  rank tier, story beats, recorded choices, party composition, UTC weekday,
  the day's visitor, and NPC standing. Speaker ids ARE hub station keys, so a
  forgotten place or a gated station silences its cast with no special case.
- **Selection** — pure and deterministic: weighted single-draw seeded on
  `${dayKey}:${round}` (two party members in the same square on the same day
  open with the same argument), with a no-repeat rule that suppresses both a
  6-minute window and the last 6 things the town said. Out of fresh lines,
  it returns null — silence beats a repeat.
- **Presentation** — chat's speech bubbles on a second `ChatBubbleManager`,
  anchored over each speaker above its station sign, glued on `postupdate`;
  one bubble at a time; never opens a dialog, never takes focus or input, and
  yields to cutscenes, dialogs, the menu, the chat panel and fishing.
- **Seed content** — 32 entries / 79 lines across all 14 station NPCs, keyed
  `story.chatter.*` + `story.cast.*` in en/es/ja (translated 2026-09-28,
  #487/#495; they carried English at launch), in doc 20 §3's register: the Kecleon eighty-Poké
  feud, Persian vs Chansey's filing, Ampharos's lamp list, five rank bands
  talking about your team, and both `bidoof-savings` outcomes.
- **A11y** — the Team Log's Town page is now "Overheard in the square", a
  `role="log"` reprint of the session's lines: the timed canvas bubbles are
  never the only way to read anything. Bubble pop respects reduced motion.
  `__pmdTestApi.hubChatter()` exposes the same log.
- **Offline** — no network call anywhere in the layer (a spec fails if
  `fetch` is touched); an unreadable local save leaves the square quiet, and
  the next refresh recovers. `validate-story-keys` now scrapes the config's
  `keyBase`/`lines` pairs, so a line added without its i18n fails CI.

## Completed (item-system fix campaign, 2026-07-17)

A code-level item audit surfaced four defects; all closed (329 unit tests green,
api-time pmd 40 green, lint clean, 72 item textures CDN-verified):

- **Vitamin persistence** — Protein/Iron/Calcium/Zinc boosts now persist:
  roster `statBoosts` (RxDB roster v5 + contracts schema), written back via
  `ITEM_STAT_BOOST` event, re-applied by `applyPermanentBoosts` on every
  dungeon entry (before multiplicative IQ skills).
- **Level-up bonus wipe** — `applyLevelUps` now grows stats by the species
  curve DELTA instead of recomputing from base, so vitamin / held-item /
  Brick Tough bonuses survive mid-run level-ups (identical output for
  unboosted entities; goldens unchanged).
- **Gummis** — eating one in-dungeon now raises IQ (persisted via
  `ITEM_IQ_GAIN` → `applyGummiIq`, bag untouched — run inventory already
  consumed it) on top of the belly restore; all 18 type gummis wear their
  canonical PMD color texture (was one shared gold sprite).
- **Boss drops** — every boss defeat now pays a DL-tiered consumable
  (`bossDropItem`, doc 03 §1), credited in the expedition results dialog;
  first-clear rewards unchanged.
- **Save-sync stripping** — the contracts `PmdRosterEntrySchema` was missing
  `iq`/`shiny`/`gender`, so `PmdSaveBlobSchema.parse()` silently dropped them
  from every snapshot; added (with `statBoosts`) as optional fields.
  ~~⚠ Redeploy api-time so the server stops stripping them on its side.~~
  **Done** (closed 2026-10-13): the contract carries all four
  (`libs/pmd-shared/pmd-contracts/src/save-schema.ts:103-109`), and api-time has been
  redeployed many times since July — the 2026-09-28 `@Public()` clock fix
  and the TURN credentials production mints (doc 49 §7.1) both had to go
  live to be observed working.

## Completed (roadmap-audit fix campaign, 2026-07-05)

A 4-agent audit of docs 01–11 against the code surfaced ~20 gaps; all closed:

**Correctness / data-loss (Tier 1)**
1. Sync blob now carries `storage` + `missions` (schema back-fills `[]` on old
   blobs) — accepted missions survive cross-device restore; `importBlob` wipes
   and restores both
2. Resume fidelity — roster persists per-move PP; run quicksave stores party
   HP/PP + turn count and `launchFrozenRun` restores them
3. Kecleon stock scales with rank tier (call site now passes the tier)
4. Reward plumbing — first-clear item (`firstClearItem`, DL-scaled), rank
   tier-reward items (Reviver Seeds/Power Band/Friend Bow/orb bundle/Joy
   Ribbon), rescuer reward item by difficulty
5. Caps enforced — hub shop buys check the rank bag cap; storage cap enforced
   on deposit
6. Boss status model per doc 03 — petrify blocked, sleep/freeze land capped at
   1 turn, other timed statuses halved (was blanket immunity)
7. Player/leader now renders the floating status glyph (was enemies only)
8. MP peer-drop lifecycle — **⚠ this entry never described the shipped code and
   is retained only as a record of the claim.** There is no missed-turn counter
   and no 10-turn entity persistence. What ships: a 3s presence sweep drops the
   peer from the round roster after 2 strikes if they are gone or on another
   floor (4 if they report the hub), the body and ghost are destroyed the moment
   presence stops listing them, a slow-but-present peer is auto-waited by the
   60s round timer rather than dropped, and a returning client is a NEW peer id
   that re-joins the room (#224). Doc 10 §4 has the full corrected account

**Missing features (Tier 2)**
- Kangaskhan storage is real: `pmdStorage` collection, deposit/withdraw UI,
  rank cap, synced in the blob
- Dungeon gate: party-confirmation panel (party + bag summary) before entry,
  boss `???` silhouette until first clear (backed by `firstClearedAt`),
  accepted-mission markers per dungeon
- MP stair vote: stepping stairs in a party opens a 30s wait-for-party window
  (all-ready short-circuits)
- Item polish: arc/pierce throw tween, orb→particle mapping, full-bag
  swap/leave dialog (classic PMD), Joy Ribbon XP-on-damage
- Story quests 10 → 25 (beasts, Regi cipher, temporal/nightmare, genies,
  tapu/moon, Absol ledger arcs)

**Test debt (Tier 3)**
- Goldens are committed JSON fixtures under `src/testing/goldens/` with
  `pnpm test:goldens:update` (combat replay + daily board)
- New unit: faint-cascade → collapse state machine; boss status caps
- New e2e: `quiz.spec`, `hub.spec` (runs green), `status.spec`
- api-time: `pmd.service.spec` + `pmd.controller.spec` (35 tests — save
  round-trip, board idempotency, rescue lifecycle, unlock-range sanity)

**Docs reconciled** (accepted divergences now documented): bulletin RP uses the
board-gen reward table 10/25/50/90/150 (dead `bulletinMissionRp` removed); XP
yield ≈ BST/2 with a single medium-fast curve; floor events are floor-tagged on
one channel; `ItemDef`/`DungeonDef` shapes match the registries; gummi is a
belly food until IQ exists.

---

## Asset serving (changed 2026-07-05)

`apps/pmd-online/local-assets/` was found empty (root-owned stub dir created
Jul 2 when dev-nginx restarted; the original content vanished earlier and left
no trace — not in git (ignored), trash, docker volumes, or shell history).

**Decision: dev now loads assets from the prod CDN** (`assetBaseUrl:
https://assets.tahatime.com` in both environment files) so dev always exercises
prod image serving. The CDN is a Cloudflare R2 bucket behind a custom domain;
`pnpm validate:content` verifies it daily in CI (all 104 tilesets, boss
sprites, item textures present). The raw asset pipeline sources
(8.4 GB: SpriteCollab, PMDODump, generator scripts) stay in the operator's
asset pipeline checkout, outside this repository, if regeneration is ever
needed ([`docs/asset-pipeline.md`](docs/asset-pipeline.md)). The dev web
server's `/local-assets` location and bind mount are vestigial and can be
removed from the hosting configuration at leisure.

**Superseded 2026-12-03 (owner): dev loads assets from a local folder.** Once
the repository was public, every contributor's `pnpm dev` loaded from the
project's CDN, which serves anyone. `environment.ts` now says
`/assets-local`, served by `pnpm dev` (`scripts/dev.mjs`) from
`assets-local/` or `PMD_ASSETS_DIR`, a copy of the bucket the maintainers
share (README.md, "Assets"). `?assets=https://assets.tahatime.com` still
borrows the CDN until it answers pmd-online.com alone, which is the plan.
The production and e2e builds are unchanged ([`docs/asset-cdn.md`](docs/asset-cdn.md)).

## ⚠ Needs the user

- **CDN CORS (final two steps)** — the shadowing zone-level Transform
  Rule is deleted; remaining: set the R2 bucket CORS Allowed Origins to `*`
  (an origin list is NOT cache-safe — Cloudflare's cache ignores
  `Vary: Origin`) and purge the zone cache once. Full writeup +
  debugging checklist: [`docs/asset-cdn.md`](docs/asset-cdn.md).
- **Run the canvas e2e** once CORS is fixed — dungeon-run, quiz, and status
  suites self-skip when the CDN probe fails. This runs in CI at deploy time;
  **fleet jobs must not run it** (verify with lint, typecheck and unit specs).
- **5 bosses render as Substitute** (see `sprite-coverage.ts`) — real stats,
  placeholder sprite (893, 896, 1001, 1002, 1014; 0889 Zamazenta fixed by the
  2026-07-16 SpriteCollab update → 980/1025 coverage). The remaining five are
  not yet sprited upstream; re-check with the pipeline runbook
  ([`docs/asset-pipeline.md`](docs/asset-pipeline.md)).
- **Tiled map annotation (optional)** — add a `Stations` object layer to
  `public/maps/square.json` to position hub NPCs map-side. (The map itself
  came home off the CDN in W1, along with a re-traced `obstacles` layer and a
  `canopy` one; `hub-station-reach.spec.ts` asserts the Stations layer is
  still absent, so it will say so when this is done.)
- Done: googleClientId filled in both environments (2026-07-05); api-time
  migration ran; pmd-online in ALLOWED_ORIGINS.

## ~~⚠ Uncommitted work (2026-07-05 campaign)~~ — all landed

**Closed 2026-09-21.** Every item of the 2026-07-05 campaign has been
committed and merged across all three repos: the pmd-online fixes, the
`libs/pmd-shared/pmd-contracts` schema additions (which now also carry `statBoosts`,
`heldItemSticky` and `townRecords`), and the api-time specs. The section is
kept only so the history reads straight — there is nothing to pick up here.
This warning sat at the top of the "needs the user" list for **eleven weeks**
after it stopped being true, which is the reason this whole passthrough
exists.

## Known gaps / future work

- Rescue server lifecycle: claims never expire (doc suggests a 2h lock);
  thank-you item mail (`PmdRescueThanks` entity exists, no UI); abandoning a
  claimed rescue leaves the job locked until the 48h expiry
- ~~MP: per-enemy pathing not host-replicated (cosmetic drift)~~ —
  **closed 2026-09-21 by #232** (`c826cce0`, "land every host-ordered enemy
  step on every client"; re-checked 2026-10-12): enemy motion is
  host-ordered, the puppet commits each replicated step at once instead of
  one per walk tween, and a stale teammate mirror can no longer veto an
  authoritative placement (`EntityGrid.claim` / `claimStep`)
- ~~**MP: a mid-floor host migration keeps reinforcement suppression until
  next floor.**~~ **Closed** (2026-09-28): the boot-time
  `suppressReinforcements` boolean is gone; the reinforcement gate reads the
  live `isPuppet()` (`puppetEnemyPhase`), so a promoted host spawns on the
  next interval and a demoted one stops
  (`features/dungeon/lib/turn-system/reinforcement-authority.spec.ts`).
- ~~**MP: peer→host intents have no ack or retry.**~~ **Closed**
  (2026-09-28): the dungeon-floor channel is sequenced, acked and
  resent since 2026-09-25 (`cd75f766`; `features/multiplayer/lib/intent-outbox.ts`,
  `intent-seen.ts`, `floor-sync.service.ts:62-63`), the dojo lobby since
  #466 (`features/multiplayer/services/spar-lobby-link.ts`), and the Play Yard table
  channel since 2026-09-28 (`TableHost.receive` in `seq-table.ts`, the outbox
  in `table-session.service.ts`). Finding: audit F6 (`records/audit/2026-09-11-p2p-plumbing.md`);
  design and per-channel status: [doc 39](docs/design/39-intent-reliability.md)
- **The P2P party room has one two-player e2e** (corrected 2026-11-14;
  this line used to say it had none). `e2e/tests/dojo-seal.spec.ts` pairs
  two contexts over real WebRTC through a local signaling and TURN relay,
  and `e2e/network/` runs the WebRTC topology matrix nightly (`CLAUDE.md`,
  "A real P2P party has one e2e"). `e2e/tests/zosma-party.spec.ts` (#532)
  tests the **world relay**, not the P2P room. Floor sync, co-op combat,
  tables, trade and Team Talk between two real clients are still covered
  only by unit specs and the combat golden
- **Parked by the owner (2026-09-28), all "not now — stability first".**
  These were open questions; they are decided, and the answer is "not yet":
  - Wands ([doc 30 §1.4](docs/design/30-pmd-feature-gaps.md); passthrough F-H).
  - Player card / friend code ([doc 19 §4](docs/design/19-town-features.md);
    passthrough F-F).
  - Cross-Eyed and Transformed stay unbuilt — nothing in this game produces
    them, so doc 30 §1.1 counts them as deliberately omitted, not missing.
  - Rhythm chart tempo (the generator's sub-harmonic, 83.35 BPM —
    nine-bullets handoff (`records/archive/handoffs/2026-09-20-nine-bullets.md`)): known;
    do not hand-edit the chart JSON.
  - Raid scaling for mixed-level parties (the entry below; there is no
    entry gate either).
- Font glyphs: the game font is ASCII-only, so es/ja accents, `¿ ¡` and kana
  render in the OS fallback face (see `ui-scale.config.spec.ts`).
  > Owner decision (2026-09-28): accepted for now.
- **Raid difficulty for mixed-level parties is unsolved, and entry is not
  gated.** The fight is a flat wall (`RAID_DUNGEON_LEVEL = 60`, mobs 60→68,
  boss 78, nothing scales to the party). **#243**'s entry gate
  (`BALANCE.raidMinLevel = 50`) was **reverted by the owner on 2026-09-22**
  (`ac97c4d8`) — this entry went on describing it as shipped until
  2026-10-12. Today the raid row is offered and enabled from the first clear
  of Tiny Woods (`dungeon-select-dialog.component.ts:1504`) and nothing
  stops an under-leveled team walking in; the in-game guide says so
  (`features/wiki/wiki.content.ts:989`, `:1827`).
  Doc 18 (`records/archive/design/18-raid-balance.md`) measures the gap and lays out
  three options; its recommendation was built (#207) and reverted (#239).
  > Owner decision (2026-09-28): **not now — stability first.** A / B / C
  > are not to be built and doc 18 stays as analysis for later. (The
  > decision also named "the #243 entry gate" as the answer for now; that
  > gate had already been reverted, so the answer for now is no gate.)
- ~~Protect/counter move family unsupported (falls back per doc 07 §3)~~ —
  **shipped 2026-09-14** (doc 30 G4a): `protect` is a real entity state with
  EoS consecutive-use decay (`entity-types.ts:42-43,265`), alongside Reflect /
  Light Screen / Safeguard / Mist. ~~Counter itself is still unmodeled~~ —
  wrong (corrected 2026-09-28): Counter and Mirror Coat have been modeled
  since 2026-07-19 (`2a1c56c6`) as 2× the last hit of the matching category,
  Ghost/Dark immune (`combat-resolver.ts:394-398`,
  `resolveCounterMove` at `:2206`; `dropped-mechanics.spec.ts:334`)
- ~~Audio: menu/fanfare SFX only — no dungeon music, no per-move SFX~~ —
  **dungeon music shipped**: `music-registry.ts` maps a BGM per theme with
  per-dungeon overrides (`bgmForDungeon`), plus hub, plot, the eight camp
  terrains, the Monster House ambush and the dojo. Still open: per-MOVE SFX
  (battle SFX is by effectiveness — super-effective, critical)
- Poké floor-pickup + 'money'/'key' item categories — **partly done**
  (corrected 2026-09-21): `key` and `box` shipped as real item categories in
  doc 30's G9 (2026-09-21), and `poke_money` exists as a def using
  `Money_Yellow.None`. There is still **no `money` category** — Poké rides the
  Vault as a `poke` good rather than as an item. ~~Floor Poké pickup is the
  remaining piece~~ — **also shipped** (re-checked 2026-09-28): a share of
  item tiles roll a DL-scaled Poké pile (`dungeon-state.ts:146-152`), and
  stepping on one credits run money without touching the bag
  (`tile-interaction-handler.ts:204`; the seeding is pinned by
  `money-piles.spec.ts`, and the pickup — full bag included — by
  `tile-interaction-handler.spec.ts`, 2026-09-28). What is still
  absent is only the `money` category: the pile is the `poke_money` def,
  filed as `throwable` (`item-registry.ts:312`).
- ~~Weather overlays + status icons: `bg/` … and `icon/` … are uploaded but
  nothing loads them — the M5 weather engine is invisible.~~ **Both shipped
  2026-09-14** (doc 30 A2/A3/A7): `features/dungeon/lib/weather/weather-overlay.ts`
  draws seven skies through `SheetLoaderService`, and
  `features/dungeon/lib/badges/status-badge-rig.ts` draws the `icon/` badges,
  stat arrows and aggro markers. Doc 17 now opens with "SHIPPED".
- Storage/team/party dialogs are functional but minimal (user OK'd menu-only)
