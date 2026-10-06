# PMD-Online — Game Design & Implementation Plan

_Last updated: 2026-10-05 (a row for doc 55, host-authoritative combat); 2026-10-04 (rows for doc 53, crafting, and doc 54, player trade); before that 2026-09-28 (status corrections with evidence for docs 39, 44, 45 and 47, and a row for doc 48; the last full passthrough was 2026-09-21 — [`docs/audit/2026-09-21-docs-passthrough.md`](../audit/2026-09-21-docs-passthrough.md)). This plan supersedes the old phase roadmap (Phases 1–8)._

> **Read a document's `_Provenance:_` line before building from it.**
> Every design doc gained one on 2026-09-21. "Written by a fleet job as a
> proposal" is **not** an owner decision: doc 18 §4 was marked
> "**recommended**" by the job that wrote it, a later job read that as a
> work order and shipped it (#207), and the owner reverted it (#239).
> Proposals: **18** (reverted), **20**, **21**, **29**, **34**, **38**,
> **39** (written as an unapproved design; since built — see its row),
> **41** (unapproved design, three open questions), **43** (unapproved
> design, eleven open decisions), **44** (written as an experiment with a
> throwaway spike; the spike is gone and the pond is 3D-only — see its row),
> **45** (written as an unapproved design; since built — see its row), **49**
> (written as a measured proposal; the owner has since chosen coturn on
> hub-eu-1 — see its row), **46**
> (the transfer RULES are the owner's, from the brobot charter; the UI
> decisions are the fleet job's and each is marked), **53** (plan from
> the owner's request; the planning run's decisions are marked, two owner
> questions open in its §13), **54** (plan from the owner's doc 53 §13
> decision; the planning run's decisions are marked, six owner questions
> open in its §10, each shipping its recommended default), **55** (plan
> from the owner's playtest; the authority rule is the owner's, the five
> defaults in its §5 are the planning run's).
> Everything else is the owner's.

> **2026-09-08 — story & progression rework.** [Doc 20](20-story-overhaul.md)
> and [doc 21](21-progression-web.md) supersede the linear unlock chain in
> [doc 02](02-dungeon-progression.md) and the act↔rank-band beat maps in
> [doc 13](13-story-and-narrative.md). Act 1 ([doc 15](15-act-1-playout.md))
> ships unchanged, and the 104-boss roster is untouched. The old documents
> stay in place so the change is legible.

PMD-Online is a multiplayer Pokémon Mystery Dungeon built to look and feel like the
originals, while supporting **all generations of Pokémon** via mainline data
(`@pkmn/dex` + `@smogon/calc`). This document set is the authoritative design +
implementation plan for taking the current engine (working floor generation, turn
system, combat, enemy AI) to a full game: linear dungeon progression with legendary
bosses, team ranks, mission boards, story quests, recruitment, items, a living hub,
account persistence, and same-dungeon multiplayer.

## Decisions already made (do not re-litigate)

| Decision | Choice |
|---|---|
| Boss roster | Legendaries + mythicals + Ultra Beasts, strict National Dex order → 103 bosses + Bidoof starter dungeon = **104 main-quest dungeons** |
| Difficulty fix | Keep `@smogon/calc`; add a **global enemy tuning layer** (outgoing-damage scalar, long-range penalty, tier caps). Player damage untouched. |
| Networking | **Trystero** (serverless WebRTC rooms) + **RxDB** (already installed) for local persistence & doc replication |
| Persistence | **Client-authoritative** RxDB with checkpoint snapshot sync to **api-time**; server authoritative only for cross-player data (rescue board, daily missions, rescue jobs) |
| Server | Reuse `apps/api-time` (NestJS + MikroORM + Postgres) with a new `pmd` module; shared `user` table, Google-OAuth JWT |
| **Offline** | The game is **fully playable offline, including saving progress**. RxDB is the authority; sync is a backup. No progression gate may depend on a server answer. Same force as the client-authoritative rule — see [doc 21 §6](21-progression-web.md) |
| **Unlocking** | A **story-gated web**, not a linear chain. `DungeonDef.index` stays as a stable Dex-order ordinal but is no longer the unlock order, the difficulty curve, or the floor curve — see [doc 21](21-progression-web.md) |

## Document index

| Doc | Covers |
|---|---|
| [01-difficulty-and-balance.md](01-difficulty-and-balance.md) | Enemy damage tuning layer, ranged-move penalty, tier caps, tuning workflow |
| [02-dungeon-progression.md](02-dungeon-progression.md) | The 104-dungeon linear main quest, full boss↔tileset mapping table, dungeon level scaling, unlocks, bonus dungeons |
| [03-bosses-and-recruitment.md](03-bosses-and-recruitment.md) | Boss floor mechanics (Bidoof×4 opener, legendary fights), boss recruit-on-revisit, wild recruitment, party & roster management |
| [04-team-rank.md](04-team-rank.md) | Rank tiers, rank points, badges, bag/storage growth, rewards |
| [05-missions-and-story-quests.md](05-missions-and-story-quests.md) | Daily bulletin board, mission types, story questlines, player-rescue (collapsed team) jobs |
| [06-items.md](06-items.md) | Item registry expansion, categories, effects, throwing, animation requirements, asset audit |
| [07-status-effects-and-moves.md](07-status-effects-and-moves.md) | Full status-condition system, move secondary effects, stat stages, message/log surfacing |
| [08-hub-world.md](08-hub-world.md) | Pokémon Square: rotating Kecleon shop, storage, bulletin board, team management, quiz redo, dungeon-select map |
| [09-persistence-and-api.md](09-persistence-and-api.md) | RxDB schema, api-time `pmd` module entities/endpoints, snapshot sync protocol, quiz/starter persistence |
| [10-multiplayer.md](10-multiplayer.md) | Trystero rooms, deterministic shared-seed dungeons, **danger-scoped derived combat** (§1/§3's per-room turn lock was never built and is superseded by §2.1 4b), authority buckets, party XP, presence, desync handling, host migration + reload rejoin |
| [11-testing.md](11-testing.md) | Unit test targets (formulas, engines), deterministic golden tests, Playwright e2e suites, multiplayer sim tests |
| [12-evolution.md](12-evolution.md) | Evolution design |
| [13-story-and-narrative.md](13-story-and-narrative.md) | *The Answered Wish*: world premise, acts + beat maps, arcs, choices, voice, localization rules |
| [14-story-production.md](14-story-production.md) | Story production: implemented-systems inventory, gaps/build order, dialog i18n pipeline, art + audio pipelines |
| [15-act-1-playout.md](15-act-1-playout.md) | Act 1 scene-by-scene playout (triggers, staging, music, state) — doubles as the Sprint A implementation spec |
| [16-eos-faq-integration.md](16-eos-faq-integration.md) | Mining the EoS FAQ corpus for mechanics fidelity |
| [17-weather-overlays.md](17-weather-overlays.md) | Weather overlay rendering |
| [18-raid-balance.md](18-raid-balance.md) | ⚠ **OPTIONS PAPER, NOT AN APPROVED DESIGN** — a fleet proposal whose §4 recommendation was built (#207) and **reverted by the owner (#239)**; none of its knobs exist. Still worth reading: the measured level gap (§1) and the constraints (§2). Weekly raid difficulty for mixed-level parties: **owner decision (2026-09-28): not now — stability first**; the #243 entry gate (`BALANCE.raidMinLevel = 50`) is the answer for now |
| [20-story-overhaul.md](20-story-overhaul.md) | **Story overhaul**: the depth diagnosis, what survives *The Answered Wish*, the extended Bidoof register, the twelve-NPC cast, the ambient bickering layer, multiplayer woven into the fiction, choice→consequence classes. Supersedes doc 13 §6 + §10 |
| [21-progression-web.md](21-progression-web.md) | **Progression web**: why the linear chain fails, regions/threads/gates, untangling `index`, save migration, the unique-interaction catalogue (RPS, coin flip, daily visitor), **offline behaviour**, home-building attachment, build order. Supersedes doc 02's unlock chain + curves |
| [19-town-features.md](19-town-features.md) | **The Square remembers** (umbrella): the `square` thread and the Town Charter (how players learn what to unlock), the feature registry + Gate ladder, party vs account social layers, authority buckets per feature, the free-text and cross-player-economy decisions, offline faces, shared client/server infrastructure, the T0–T6 build order |
| [22-home-building.md](22-home-building.md) | Home building: the west road plot, house tiers via Persian's loans, `pmdHome`, furniture as items + placement editor, wallpapers from the 104 atlases, residents, live and async visiting, the furniture art pipeline |
| [23-chat.md](23-chat.md) | Chat: Quick Chat (closed vocabulary) everywhere, opt-in party-scoped Team Talk, bubbles over sprites, the corner log on desktop and mobile, input capture, mute and filter |
| [24-trading-and-market.md](24-trading-and-market.md) | Pelipper's Trade Post: a **server-authoritative Post Vault** (items, Pokémon, Poké the server mints and moves; the client-authoritative save can never enter it, only receive withdrawals), listings, parcels, the Kecleon Import stall, provenance ledger, the safeguard checklist, entities/routes/throttles |
| [25-dojo-pvp.md](25-dojo-pvp.md) | Marowak Dojo: solo mazes vs the cast (the RPG path), a seeded symmetric arena with fair traps/terrain, sparring over the floor-sync spine with teams, level sync, results that never touch progression |
| [26-minigames.md](26-minigames.md) | The Play Yard: the deterministic minigame contract, the P2P table protocol shared with the dojo lobby, chess / Gummi Drop / Concentration, NPC opponents, tables as home furniture |
| [27-fishing.md](27-fishing.md) | Whiscash Pond: rods, the cast/bite/reel minigame with adjustable timing, generated Water-type pools with a freed-Keeper rule for legendaries, level-5 catches, shiny odds, the log and daily contest |
| [28-guild-register.md](28-guild-register.md) | The Guild Register: verified (server-minted) vs unverified Pokémon and items — starters/partners/raid prizes/vault goods are server-authoritative records with a seal; only they trade or spar (Ed25519 attestation for P2P); the 1,000 roster cap and *Set free*; keyset pagination for every roster and server list |
| [29-retro-lists.md](29-retro-lists.md) | **Retro lists**: the scrollbar replaced by cursor-driven windowing — ▲/▼ chevrons and a page counter instead of a drag handle, the chooser/transcript split (logs keep free scrolling), the `appPmdCursorList` directive family, the `data-pmd-arrow-owner` seam and `scroll="none"`, the dungeon-select prototype, and the migration order for the remaining scrollers. §7a is the rule for which roving model a dialog picks — one control per row → cursor list, several → `@angular/aria` grid + `appPmdGridWindow` (the register, §6b) — and there is never a third |
| [30-pmd-feature-gaps.md](30-pmd-feature-gaps.md) | **Dungeon-fidelity ledger** (2026-09-14, re-audited 2026-09-21): every EoS mechanic done/partial/missing with code evidence. The summary in this row was the state when doc 30 was written; it is now **34/~39 statuses (#216 + #241), 21/25 traps + the Wonder Tile, seven weather types with overlays, and shops / hidden stairs / secondary terrain all read at runtime**. Also: the priority order; the `icon/` `objects/` `beam/` `bg/` manifests and what each asset is for; the hub debug gallery spec; ticket map A1–A7 / G1–G9 (all closed but the wands) |
| [31-decoration-objects.md](31-decoration-objects.md) | **Decoration objects** (2026-09-14): flowers with Mendelian genes, stages, watering and cross-pollination; animated wallpapers/carpets with room effects; feet-anchored furniture + interact verbs; the art inventory on disk (25 unused props, 3 statues, 2 painted interiors, 1,025 fill tiles, watering VFX) and the produce→pixelize→gallery→upload loop; tickets D1–D6 |
| [32-town-districts.md](32-town-districts.md) | **Town districts** (2026-09-14): the square keeps the daily loop (11 stations), the Guild Grounds go north on the dump's painted `TownBase`, the Landing goes south on `BaseCamp` + its animated sea; PMDO ground maps are 1:1 paintings with 8px collision (`rsground-to-tiled.py`), rendered at native 24px at zoom 3; who moves where and why; H1 district-scene base, H2/H3 districts, H4 the square after |
| [33-the-west.md](33-the-west.md) | **The West redo** (2026-09-15): a base is a terrain (one of PMD's friend-area camps, all converted: forest, canyon, cliff, snow, garden, spring, peak, cavestop), a house (stone dome / tree-hut / plain), a yard around the door, and a walkable interior on the painted hut; scenic sky, cloud shadows, ambience; tickets W5a–c |
| [34-casino.md](34-casino.md) | **Play Yard casino** (2026-09-17, fleet-written and shipped in the same PR): Meowth at the Guild Grounds' Play Yard, paid heads-or-tails beside his free daily reward, house blackjack; stakes, saved hands and settlement receipts commit atomically through the bank/shop mutation path |
| [35-story-campaigns-and-push.md](35-story-campaigns-and-push.md) | **Campaigns and the push model** (2026-09-20): why some beats only happen to players who walk to a place, and the `home` + `patience` scheduler that brings them instead (skippable — three dismissals and a beat settles back at its home forever); the campaign registry that replaces one Act-1-shaped story, with Act 1 and the square migrated onto it; how a DLC campaign is added with no schema migration; the versioned story record and why a save mid-Act-1 needs no backfill (scheduling state, never truth state) |
| [38-spar-betting.md](38-spar-betting.md) | **Marowak spectator betting** (2026-09-20): one pre-match fixed-odds pool per single-game 1v1, opened by the lowest party peer ID, seats and rules frozen on open and the book locked before `dojoStart`; a house pool paid by the casino, never a transfer between players |
| [39-intent-reliability.md](39-intent-reliability.md) | **Peer→host intent reliability** (2026-09-21, written as design only, owner decisions folded in). **Status 2026-09-28: BUILT** — the floor channel on 2026-09-25 (`cd75f766`), the Play Yard table channel (§2.10, PR #473) and the dojo lobby (§2.11, PR #466, `core/services/party/spar-lobby-link.ts`) on 2026-09-28; doc 39's own status line says the same. The design: why host→peer is reliable and peer→host is a bare datagram, and the fix — a per-sender `seq` on `IntentEnvelope`, an `intentsSeen` watermark carried as an ordered event (so the ack inherits the reliable channel and migrates with the floor), host-side dedupe that makes retrying non-idempotent intents safe, and ONE outbox timer replacing the three hand-rolled re-assert loops. The host acks on RECEIPT, before it decides, so a refusal stops looking like a dropped packet. Per-intent idempotence *and* refund-vs-lost tables; `move` superseded but carrying `via[]` so a Monster House on a skipped tile still fires; a sync chip and a give-up banner that never block input; the table channel and the dojo lobby (audit F6 — a dropped `dojoStart` aborts and refunds instead of recording a forfeit); §8 on what the watermark gives a future unlock audit |
| [40-title-screen.md](40-title-screen.md) | **The title sequence** (2026-09-22): loading screen → 19s intro film → "Press START" → the menu, on every page load. The autoplay constraint and why there is a "press anything" gate (browsers refuse audible `play()` before a gesture — which is also what retired the silent menu theme); the film as a DOM `<video>` above the canvas and why not Phaser's; skip/ended/error as one latch; the `video/title-intro.mp4` contract (16:9, ~19s, audio muxed in, subtitles burned in) and the fact that the chain is fully testable while the file does not exist; `?title=0`, the bypass every e2e spec and probe passes, and why `?debug` alone must not imply it |
| [41-world-map.md](41-world-map.md) | **W1 BUILT** (2026-09-22, fleet job #1074; §11 answered by the owner — chain road, short labels, art source is the owner's; the art keys are wired, the art is not uploaded). **The dungeon gate as a world map**: the node graph derived from `regions.config.ts`'s `travel` gates — and the honest finding that it is a *chain*, not a web, at the region level; a 640×360 painting at ×3 (doc 32 §2's density) fitted into the 1920×1080 design space, with the art layer scaled and the text layer NOT, so the map always fills the screen while labels still track the 1.4.4 magnification preference; the Pit and the Raid as nodes rather than pinned rows; threads as decorative spurs, never nodes; four node silhouettes (shut / open / cleared / current) with a shut region still an enabled button; the map as an `appPmdCursorList` over a one-dimensional road rather than a third roving model; the existing dungeon list scoped to one region and docked in from the side; the art list and the `feature/world-map/` upload (hand-managed prefix, no manifest); W1 ships with zero art |
| [42-art-backlog.md](42-art-backlog.md) | **Art backlog** (2026-09-22, work order not design): a ready-to-paste generation prompt for every one of the 44 stand-ins doc 31 §7 counts, grouped into six batches by theme (the wooden core, underfoot, the wall, things that flicker, the yard, the five animated fill strips); the two grids that govern a sheet (24 px authoring, 16 px placement cell) and the half-cell overhang rule that turns one into the other; the upload-before-you-land order the CDN HEAD check forces, and which specs are supposed to go red per batch. Plus the wardrobe inventory — three accessories on a 15×23 rig — and the next ten, with the two decisions (earned vs free, a hand slot) left to the owner |
| [44-fishing-3d.md](44-fishing-3d.md) | **Status 2026-09-28: SHIPPED as the only pond.** The `?fishing3d=1` spike was removed by F3D-1 (`02de331b`, 2026-09-24), and `cc4b24a1` (2026-09-25) made the pond 3D-only — `features/fishing-3d` is the one pond; there is no Lakeside tab and no 2D pond. Doc 44's implementation notice (#822) lists what of the design below was not built (the 2D mode, the wrangle and timing phases, the Patient/Simple options). Written as a ⚠ **PROPOSAL + THROWAWAY SPIKE** (2026-09-23, fleet job #1148, from the owner's idea the same day; nine owner decisions open in §11). **Fishing in 3D**: an optional Lakeside tab beside the 2D pond with the same bite, roll and catch; a jetty scene with day/night water and an orbit camera; the wrangle (pull opposite the fish) and the timing bar (N stops by rarity, a window-scale accessibility setting); three.js on its own lazy canvas vs enable3d (LGPL-3.0, pins three 0.171) vs Phaser-only vs raw WebGL; PMD sprites as pixel-snapped integer-scale billboards with the row picked from the camera angle; an analytic water shader with no render targets; the measured chunk (121 KB brotli, lazy); tickets F3D-0…7. The spike was `/?fishing3d=1` (removed, see above); FPS and latency were **not** measured (§9.2) |
| [43-item-manifest-and-releases.md](43-item-manifest-and-releases.md) | ⚠ **PROPOSAL, NOT AN APPROVED DESIGN** (2026-09-23, fleet job #1147; eleven owner decisions open, summarised on its first page). **One item manifest**: the five registries keep describing what a thing *is*, a sparse authored `releases.ts` says how and when it is obtainable, and a generated, checked-in join is what the market generator, placeholder audit, F3 gallery, Wares and release notes read, with validators that already catch nine furniture rows nothing awards. `introducedIn` derived from release tags (the version is minted after merge, so nobody can type it) and a **New items** section in each release draft. A **season/event calendar** as data in `pmd-contracts`, served by `GET /pmd/calendar` and computed identically offline; owned items are never taken away when a window closes. The recurring Lantern Festival as the first event, kept apart from its two story beats. The **art gap inventory** (44 stand-ins by doc 42 batch, 10 accessories, 19 flower colours, 3 uncleaned crops, the D5 pipeline gaps) with a next action per row, and the ticket breakdown |
| [45-restaurant.md](45-restaurant.md) | **Status 2026-09-28: BUILT.** The café is `core/scenes/restaurant/` (R1 `10a7562c` and R2 `a0a002f3` on 2026-09-23, the rest since), gated by the `restaurant` row of `TOWN_FEATURES` (`shared/config/town-features.ts`: Charter + Tiny Woods cleared), with a 3D door in `features/cafe-3d` (doc 48). Doc 45 does not record an owner ruling on D1–D5; the build follows the recommendations for D1 (Spinda's Café) and D3 (the gate). Written as a ⚠ **PROPOSAL, NOT AN APPROVED DESIGN** (2026-09-23, fleet job #1158, from the owner's brief the same day; **three owner decisions open** — D1 name/keeper (rec. *Spinda's Café*), D2 pay and the party split (rec. takings ÷ chefs × a party bonus, a daily soft cap), D3 the gate (rec. Charter + Tiny Woods) — on its first page and in §10). **The Restaurant, a multiplayer cooking game**: a café on the Guild Grounds' north-east corner beside Shuckle's painted juice counter, a primitive facade in the Stadium marquee's idiom; a lobby on the Play Yard's table protocol (host picks a blueprint — layout × a cleared dungeon's palette — and a 3–5-dish menu, veto, ready-up; up to 4 chefs, the rest spectate); a four-minute service of Overcooked/PlateUp/Penguin Diner loops (crates, board, pot/pan with burn timers, juice press, plates, table service, bussing, the sink); 11 dishes built only from existing `item-registry.ts` ids. **The sync model**: one pure, seeded, integer-maths `kitchen-machine` at 20 Hz with the RNG in its state; the host orders intents into tick-stamped `ck*` frames and every client reduces the same frames, so customers cost zero bandwidth and host migration is cheap; own-movement prediction only; doc 39's seq/watermark/outbox built for this channel first (floor and tables untouched); ≈11–27 KB/s host upload. Assists as settings, economy through `pmdTownRecords` (no schema bump), testing plan, and tickets R1–R9 + OP. v1 needs no new art. **Addendum §12–§17** (fleet job #1163, 2026-09-23; **two more owner decisions** — D4 upgrades per run vs forever, rec. per run from the till with persistent cosmetics; D5 how a run pays, rec. bank each day and pay at the end × a survival multiplier): Solo as a lobby mode with pause; **ten-day runs** with a planning phase (ledger, tomorrow's card, upgrades shop, home-editor-style layout editor validated by the machine, menu, radio) and per-day checkpoints (the host's copy wins); ten days that each add a *different* mechanic, as data (`days.config.ts`); a synced radio station and a track per day; up-down chopping as counted strokes, an explicit done window, hold-to-wash; quests, milestones and decorations; the surfaces that make it its own game; chef's toques and seeded customer cosmetics on the existing accessory rig (a `face` slot, earned-vs-free ownership settled). Tickets R10–R16, amending R3–R5 and R7–R9 |
| [46-brobot-transfer.md](46-brobot-transfer.md) | **Travelling Pokémon** (2026-09-24, fleet job #1208, brobot ticket P1; rules from the singularity charter `guidelines/brobot/migration-plan.md` §4, UI decisions marked). Pokémon from brobot, the Twitch bot, check in and out at a third Kangaskhan Storage tab: link-Twitch prompt when unlinked, otherwise a cursor list with the capped level explained (`Lv 100 (Lv 150 in brobot)`), a here / in-brobot chip and one Bring here / Send back action per row. The roster changes only after api-time's 200 — Bring adds the register row as a sealed `origin: 'brobot'` entry in storage with its moves mapped onto PMD's; Send back refuses a party member and pushes the save first so brobot gets the latest level. The Twitch link flow (JSON authorize URL, same window, back to `/?title=0`), the settings row, the one-line banner, and the drop-on-sync rule for `awayInBrobot` that keeps a Pokémon out of both games at once |
| [47-phaser-4-upgrade.md](47-phaser-4-upgrade.md) | **Status 2026-09-28: SHIPPED 2026-09-25** — main pins `phaser: 4.2.1` (`package.json`); P4-0 PR #374 (2026-09-24), P4-1 `9842fb4d`, P4-2…P4-6 PR #380 (fleet job #1313, 2026-09-25), P4-7 PR #442 (2026-09-27); §14 records what changed. Written as a ⚠ **PROPOSAL + LOCAL MEASUREMENT BRANCH** (2026-09-24, architect job #1244, epic 29 / #768, from the owner's ask the same day; six owner decisions open in §10 — D1 go/no-go, rec. **go after P4-0, P4-1 and P4-2's gate**; D2 fix the global `Phaser` on v3 now, rec. yes; D3–D6 parity bar, Canvas fallback, exact pin, no v4 features yet). **Phaser 3 → 4**: v4 is a renderer rewrite (render nodes replace pipelines; filters replace FX and BitmapMask; camera matrix and `roundPixels` semantics changed; RenderTexture buffers until `render()`; TileSprite and `textures.generate` changed or gone) while scene, loader, tween, animation, input and clock code is byte-identical — a per-module diff says so. Inventory of every Phaser internal we patch or lean on (device-pixel canvas, text snapping, camera pixel grid, gamepad/keyboard patches, game clock, DTEF, sprite manager, test API, title-capture) with a verdict each. A **local measurement branch** (4.2.1; base `f95f664c`; recreate in §4.2): `tsc` 0 → 10 errors (7 types-only, 3 removals) plus six breaks `tsc` cannot see — above all the R22 renderer hooks v4 deleted, and the global `Phaser` the ESM build no longer sets (11 files, 36 runtime sites incl. `BaseScene.init`; proposed ticket P4-0, not fixed here); Phaser chunk +39 KB gzip (+11.8%), initial bundle unchanged; 7,188/7,188 unit tests and all four goldens identical on both. The debugging claim checked: mostly not for our bug classes (Spector capture dates from 3.60; the real v4 gain is a render-graph dump). Tickets P4-0…P4-7 (**all landed** — see the status above; P4-1's v3 reference frames + diff are in `docs/reference/phaser3/`), rollback, the three.js lake unaffected |
| [48-cafe-3d.md](48-cafe-3d.md) | **Café 3D** (owner brief, 2026-09-25): a second renderer and input adapter over `shared/lib/kitchen/`, not a second cooking game — Spinda's Café keeps its 2D door and gains a "3D door", and both hold the same `KitchenState`, `CkFramePayload`s and `KitchenIntent`s, so a 2D and a 3D chef share one kitchen and exchange no renderer messages; blueprint grid to geometry, input and simulation at 20 Hz, the full view (owner playtest 2026-09-27), smooth interpolated movement toward integer authoritative positions, lifecycle and context loss, the performance budget, accessibility, and tickets C3D-1…10. **Status 2026-09-28: BUILT** — `features/cafe-3d`, C3D-1 with the doc (`1a93b9bc`), attached to `RestaurantSessionService` on 2026-09-26 (`ad0b8f4c`), full view + smoothing in PR #441; behind `BALANCE.cafe3dEnabled` (on), with the renderer choice in `CafeRendererPreferenceService` |
| [49-multiplayer-connectivity.md](49-multiplayer-connectivity.md) | **Status 2026-10-06: DECIDED, mostly built** (§7, #1579). Written as a ⚠ **MEASURED PROPOSAL** (2026-09-25). Why party joins were slow: only 1 of the 5 app-id-derived Trystero Nostr relays could carry a signaling event (openhoofd TLS-dead, the others reject or ignore ephemeral kinds). **Shipped then:** a pinned, probed relay list (join about 1.2 s down to 0.26 s), sanitized `connectionDiagnostics()` (ICE route, RTT, loss/jitter proxies, time-to-connect), and two probes in `docs/audit/`. **Decided since:** the owner chose option D, not C. coturn 4.18 runs on hub-eu-1 at `turn.pmd-online.com` on UDP/TCP 3478, with TLS staged off, for signed-in players only, using api-time HMAC credentials passed as `turnConfig` (doc 52). The diagnostics reach Party Status, the issue report and an automatic `party/connectivity` Sentry warning. **§7 records the 2026-10-06 state:** a 1,000-port relay range (about 25 clients), runbook checks unrecorded, and the weak points with numbers (no production join-time sample, no relay for guests, no TLS, late credentials and the 20-offer pool, no ICE restart, the election waiting on `onPeerLeave`). It also says how to read the Sentry tags, why pmd-world does not carry dungeon parties, and lists #1579's children, #1624–#1633. EU hosting does not make NA play faster |
| [50-zosma-world-server.md](50-zosma-world-server.md) | ⚠ **PLAN** (2026-09-29, ticket #1103, from the owner's vision the same day). **Zosma, a public world:** a new in-tree `apps/pmd-world` WebSocket relay (not api-time, not an SFU) holding worlds of up to 50 players (Zosma first, then overflow worlds named for Leo's stars), rooms equal to presence locations, presence coalesced into 10 Hz deltas, a per-phase action allow-list, the client seam as a Trystero-`Room` look-alike behind the existing `JOIN_ROOM` pattern (so the 33 `PartySessionService` consumers stay unedited), a `/auth/sse-token`-style world ticket, server-stamped pseudonyms, EU k3s for €0 extra, and fallback to P2P parties. Dungeons and tables stay P2P. **Decided 2026-09-29:** strangers exchange Quick Chat and emotes only, and free text stays in P2P parties (§10.4; a flag-gated free-text phase 2b is designed, and a report queue is out of scope). Phase 1 tickets in §16. **Amended 2026-09-29 by #1114:** parties form IN Zosma (§7a). The service holds a world room and a party room at once, and its existing API keeps meaning the party, so only the town ghost and chat sites opt in to the world. Invite on a world-roster row sends a code to that one peer. Party tags are a 12-bit code hash shown as colour + glyph. Team Talk works inside a party. The world socket stays open but idle while a member is in a dungeon ("away"). Every run end returns to the square, which is Zosma's gate room. The cap is `BALANCE.partyMaxPlayers`. The 1b tickets are in §16b |
| [51-multiplayer-quality.md](51-multiplayer-quality.md) | ⚠ **PLAN** (2026-09-30, ticket #1218, from the owner's co-op report of 2026-09-29). Root causes with file:line evidence for four symptoms. **Move lag** is the non-host's turn gate: one RTT, polled every 250 ms, with the attack sent only after its swing. Own-move prediction already exists. **Split particles** come from the observer firing at swing start and damage and KO arriving before the swing. **Pokémon only one player sees** has four causes: the opening roster is filtered by local occupancy, a late floor host forks the stream, copied reinforcements are dropped, and a co-op recruit becomes a local-only ally. The hash and snapshot never touch the scene's enemy list. **"T" dead for the joiner** is chat gated per save on the Charter row, even in a party. **Decided:** a party opens chat, reports go to Sentry User Feedback, the crown marks only the floor host, and a multiplayer event log shared with Zosma. Ten tickets in §9 |
| [52-p2p-connectivity.md](52-p2p-connectivity.md) | **Status 2026-10-04: PARTLY BUILT.** Tickets 1 and 5–10 have landed, and ticket 2's route answers in production. On 2026-10-06 the owner's connection report read `turn: ok`, so production api-time mints credentials (doc 49 §7.1). At singularity-infra `ec669c4`, coturn runs on hub-eu-1 (`runbooks/pmd-turn.md:628`) with TURNS staged off (`k8s/platform/apps/pmd-turn/release.yaml:20-25`). Its relay range is held at the live 49152-50151, about 25 signed-in party clients, until the 49152-59151 firewall apply (`release.yaml:26-31`). Doc 52's header and §2.2 give the detail. Written as a ⚠ **PLAN** (2026-09-30, ticket #1230, from the owner's report of the same day). **iPhone ↔ iPhone never pairs:** there is no relay candidate (STUN only, and cellular CGNAT or no hairpin on Wi-Fi). The fix is coturn on hub-eu-1 with short-lived HMAC credentials from api-time, passed as `turnConfig`. **Reload does not find the room:** the retries leave and rejoin with the same `selfId` and give up after 40 s, and the teammate may be a backgrounded iPhone. **Reload does not return to the dungeon:** the player's own co-op quicksave triggers the parked-expedition dialog, a single `whereReq` is never resent, and the new id wins the floor-host election about half the time. It also plans diagnostics into doc 51's event log, and lists the owner's infra and secret steps. Ten tickets in §5 |
| [53-crafting.md](53-crafting.md) | ⚠ **PLAN** (2026-10-04, fleet planning run of #1438, from the owner's request the same day for an Animal Crossing / Hello Kitty Island Adventure-style crafting table; **two owner questions open** in §13: Q1 materials on the market and Imports, rec. no for v1; Q2 crafting gating existing Wares items, rec. no). **Crafting**: `material` (stackable, 99 per slot) and `tool` (never consumed) as ordinary `ItemDef` categories, and the Watering Can moves from `held` to `tool`. A market-generator filter keeps crafting rows out of `TRADE_RULES`, so the Import stall and `BOARD_REWARD_POOLS` stay byte-identical. v1 sources: a run-end biome haul keyed on `themeTags` and seeded from `hashString(dungeon id + run seed)`, never `gameplayRng`. It is not floor loot because that would re-pin `FLOOR_LOOT_POOL`, bump `GENERATOR_VERSION` and kill every outstanding rescue code. Also a `material` pond junk kind and a Kecleon workshop shelf (Crafting Table, Saw/Hammer, bulk wood/fiber, recipe scrolls). Harvest and breakdown are follow-ups. Recipes: a starter set stored on first owning a Crafting Table, and scrolls (shelf, haul rare roll, prize walls) that go straight into the known set. Stations are furniture with a `craft` verb (table, anvil, spinning wheel → loom → sewing machine, potter's wheel; the tool rack is decor). The dialog's tabs are the stations placed on the plot. Save: `pmdTownRecords.crafting {v:1, known}`, v6→v7 identity, no contract or api-time change (`townRecords` is `z.unknown()`). Personal and offline with no P2P sync, and visitors may `craft` (it writes only their own save). `BALANCE.crafting` with two spec-held economy invariants. A PmdDialogFrame + `appPmdCursorList` dialog with a live region. A 50-row art list mapped to ids, and tickets CR-1…CR-9 |
| [54-player-trade.md](54-player-trade.md) | ⚠ **PLAN** (2026-10-04, fleet planning run of #1467, from the owner's doc 53 §13 decision that players may trade materials with each other in a session; **six owner questions open** in §10, each shipping its recommended default). **Player trade**: party room only, with no `apps/pmd-world` change and no stranger trade. One targeted `trade` action, validated by `parseTradeMessage`. Ask → both sides edit offers (any change clears both Readys) → both Ready on one terms hash → the requester escrows and sends `give` → the partner commits in one journalled step and answers `take` → the requester is credited. A new local-only `pmdTrades` collection (v0, no bump) records each decision before an item moves. Credits go through `ItemGrantService` with `trade:<id>:<item>` ids, and every intermediate phase rolls forward on boot. Per-install derived reply keys make the commit survive reloads with no stable player id. The unresolvable case, a partner who never returns, is a held escrow reclaimable after 7 days. A plain trust section covers what a modified client can do (mint into your save, keep your side) and why no api-time change is needed. Tradeable: materials and ordinary consumables. Held items, tools, furniture, wardrobe pieces and Poké are owner questions. Key items and the box are never tradeable. UI: a Trade button on Play Together member rows, an alertdialog request, and a PmdDialogFrame trade dialog with a live region. Tickets TR-1…TR-6 |
| [55-host-authoritative-combat.md](55-host-authoritative-combat.md) | ⚠ **PLAN** (2026-10-05, fleet planning run of #1516, from the owner's co-op playtest the same day). **The 112 / 23 split explained.** No code computes a teammate's hit twice. The 23 was a non-floor-host labelling the floor host's absolute HP update as "HP lost": 23 is a Lv 7 Wingull's whole HP. The floor host sends a KO'd enemy's HP before its `enemyDefeated`, and the removal, faint, log line and EXP then miss the 0-HP body through `getAllEnemies()`'s `hp > 0` filter. That leaves it "alive", and the same bug costs the floor host every peer kill's EXP. 112 itself shows the peer was uncapped. **The design:** the floor host resolves every roll on a shared target. A peer sends a `strike` action with its `CombatSheet`, and the host resolves it on a per-action `mixSeed` sub-stream, so solo and `combat-replay.golden` are untouched and retries are idempotent. One ordered `strikeResolved` drives the number, log, blink and faint on every screen. Only the attacker's swing is predicted. Doc 39's outbox (already built) carries it. The first-clear cap becomes one per run: any uncleared member caps the party, on start and resume. Downed players follow down the stairs at once. Ghosts walk the ordered step stream instead of 100 ms presence samples. Mixed builds per floor via `FloorSimState.combat`. Animation audit table, every outcome path inventoried, five defaults in §5, tickets 1–10 in §6 |
| [56-home-look.md](56-home-look.md) | **DECIDED, partly built** (2026-10-06, ticket #1583 part 1, from the owner's playtest the same day: furniture "does not sit on the floor", and the Driftwood Table is angled against the floor plane). **Projection:** PMD's fixed 3/4 top-down. The floor is orthographic on 16 display px cells (24 px in source), upright faces are front-on, and top faces are footprint rows × 16 deep, so `art.w ≈ footprint.w×16` and `art.h = footprint.h×16 + standing height`. Feet sit on the last footprint row with ≤1 source px below them. No diamond, no vanishing point, no side faces. The back wall is two cells tall, with wall items hung centred on it. Mirroring is for square footprints only. A fix may only SHRINK a footprint, which is save-safe. **Built:** the projection audit. `projection-audit.ts` holds rules (a)–(f): width, shallow top, feet gap, angled base (a silhouette rule plus a judged side-face list), one art box for every rotation, and aspect. Each row gets one verdict: `ok` / `fix-anchor` / `new-art`. `pnpm run audit:furniture-projection` writes `docs/art/furniture-projection-audit.json` and a 4× contact sheet. On 2026-10-06 it found 193 ok, 16 fix-anchor and 49 new-art. **Decided, to build:** one home style per building, giving the default floor and wall. At tier 0 the tent is themed by the hero's evolution line (`Tent_<Species>.None`, falling back to the plain tent). A three.js 3D view with upright furniture cards and a front-arc camera, editing through `HomeEditorStore`, and a device-local toggle that defaults to 2D |
| [57-storage-limits.md](57-storage-limits.md) | **Status 2026-10-06: rules, numbers and counting library BUILT; nothing reads them yet** (ticket #1580, part 1 of 7, decided with the operator the same day). **Two limits on the same `pmdStorage` rows**, picked from the item id and never stored: `home` (furniture, materials, tools, counted in 99-stacks, `BALANCE.homeStorageStacksByTier` 500/500/1000/2000/2000, no home reads the campsite's) and `kangaskhan` (everything else, per copy except stackable throwables in stacks, the rank's `storageCap`). Locked copies and wardrobe pieces count toward neither. The bag is unchanged (99 to a slot in town and in a dungeon). No schema bump: the balancer runs per limit on hub entry and after `importBlob`, and over-limit copies move to `lockedQty`. `shared/lib/items/storage-pools.ts` and the final `capacity.*`, `story.storage.lockedNote`, `story.shop.bagFull`, `story.results.*` and `dungeon.swap.*` key names are in §4 and §6 |

## Current state — ~~verified 2026-07-04~~ **LONG SUPERSEDED**

> **Do not read the two paragraphs below as current.** They describe the
> engine on **2026-07-04**, before M0–M9 shipped. The authoritative ledger is
> [doc 30](30-pmd-feature-gaps.md) (audited 2026-09-14, re-audited
> 2026-09-21); the milestone-level summary is
> [`STATUS.md`](../../STATUS.md). Every single thing the "Missing" paragraph
> lists has since shipped — statuses, secondaries, recruitment, XP/levelling,
> persistence, hub interactions, quests/ranks/missions, progression data,
> boss fights, shop/storage, networking, and a suite that is now 373 unit
> spec files and 53 Playwright specs rather than "4 unit specs + 2 e2e".
> The block is kept, struck, because deleting it would hide how far the
> project moved.

**Working (2026-07-04):** PIGO floor generator port (`shared/lib/dungeon-mystery/`, ~6.9k LOC),
turn engine with Player→Ally→Enemy→World phases, `@smogon/calc` damage with PMD
type multipliers (1.4/0.7/0.5) and stat stages, PMD-faithful enemy AI (A*, LOS,
move scoring), PP tracking, belly, 5 trap types, weather (5 types), auto-pickup
items (11 configs), floor advancement, personality quiz (16 natures → starter
pairs, answers persisted to RxDB), hub scene shell, 145 dungeon tilesets on CDN,
950 Pokémon sprites, 665 particle effects.

**~~Missing~~ (what this plan built — all of it shipped):** every status effect except poison, move
secondary effects, party/recruitment logic (types exist, no code), XP/leveling,
all persistence beyond quiz answers, hub interactions, quests/ranks/missions,
dungeon progression data, boss fights, shop/storage, all networking, and a real
test suite (4 unit specs + 2 e2e specs today).

## Milestones

Ordered by dependency; each is shippable. Rough sizing in parentheses.

> **M0–M9 are all shipped** (STATUS.md, and every one of their
> definition-of-done lists is ticked as of 2026-09-21). They are kept as the
> record of the build order, not as a work queue. The live queues are the
> M-A…M-K line below, the T0…T6 town line, and doc 30 §5.

- **M0 — Balance layer** (S): tuning config + enemy damage scalar. Unblocks playtesting everything else. → doc 01
- **M1 — Status effects & move effects** (M): full condition set + secondary effects + message log surfacing. → doc 07
- **M2 — Progression core** (M): XP/leveling/move-learning; dungeon registry (104 entries) with level scaling; linear unlock chain; boss floors with Bidoof opener. → docs 02, 03
- **M3 — Party, recruitment, persistence** (M/L): roster + party of 2, wild recruitment, RxDB save system (profile, roster, bag, storage, unlocks, story flags), quiz-completion persistence + start-as-quiz-starter. → docs 03, 09
- **M4 — Hub world** (M): Pokémon Square interactions — team management, Kangaskhan storage, rotating Kecleon shop, dungeon-select, quiz redo NPC. → doc 08
- **M5 — Server sync** (M): api-time `pmd` module, snapshot sync, account link. → doc 09
- **M6 — Ranks, missions, story quests** (M/L): rank point engine + badges + bag growth; daily bulletin board (server-seeded); story questlines; boss recruit-on-revisit. → docs 04, 05
- **M7 — Items expansion** (M): full item registry (orbs, seeds, TMs, held items, throwables) + animations + Kecleon shop stock tables. → doc 06
- **M8 — Multiplayer** (L): Trystero rooms, shared-seed dungeons, per-room turn lock, then player-rescue jobs (needs M5). → docs 10, 05
- **M9 — Test hardening** (ongoing, starts at M0): every milestone lands with its tests; M9 closes gaps (golden tests, e2e flows, MP sims). → doc 11

### Story & progression rework (2026-09-08, doc 21 §7)

Runs after the M0–M9 line above; each is shippable and single-ticket sized.

- **M-A — Save-contract repair** (S): `story`/cast anchors/`bankMoney` into `PmdProfileSchema`, `SAVE_SCHEMA_VERSION` → 2. **Blocking** — the story record is silently stripped by sync today. → doc 21 §3.6
- **M-B — Unlock decoupling** (M): `Gate` type, `unlock` field, `unlockedIds` + lazy backfill. Zero visible change. → doc 21 §3
- **M-C — Difficulty decoupling** (M): `tier` + authored `floors`; refactor commit proves identical output before any retune. → doc 21 §3
- **M-D — Regions & travel** (M) → doc 21 §2
- **M-E — Revisit economy** (M): tokens, day-caps, revisit variants. → doc 21 §2.4
- **M-F — Server day cycle** (S) ✅ 2026-09-28: `GET pmd/daily` + `DailyCycleService`, and the `@Public()` fix on `board`/`raid`/`daily` in api-time that repaired the live `/pmd/raid` 401. → doc 21 §4.2
- **M-G — Daily visitor** (M) → doc 20 §8, doc 21 §4
- **M-H — Minigames** (M): RPS + coin flip. → doc 21 §4
- **M-I — Ambient chatter** (M) → doc 20 §5
- **M-J — Threads on the web** (L, content) → doc 20, doc 21 §2.3
- **M-K — Home building**: own doc (`22-home-building.md`), after M-A. → doc 21 §5

### The Square remembers (2026-09-09, doc 19 §9)

Six town features on the `square` side thread, each one agent-sized ticket
or two; order T0 → T1 → T3 → T2a → T2b → T4 → T5a → T5b → T2c → T6a → T6b.
M-A gates T2c and T6; M-F gates the fishing contest and the RPS key (both fall
back to the local day key identically).

- **T0 — Charter & feature ledger** (M): `town-features.ts`, Gate evaluator, Team Log Charter page, forgotten-place hub props, `pmdTownRecords`. → doc 19
- **T1 — Chat** (M) → doc 23
- **T2a/b/c — The west road, placement & furniture, visiting** (M/L/M) → doc 22
- **T3 — Fishing** (M) → doc 27
- **T4 — Play Yard & tables** (L) → doc 26
- **T5a/b — Dojo solo, sparring** (M/L) → doc 25
- **T7a/b — Guild Register server, client** (M/M) → doc 28 — before T5b and T6
- **T6a/b — Trade Post server, client** (L/L) → doc 24

### Playtest round (2026-09-12 → 2026-09-14)

Fourteen owner reports from one session, each filed as its own fleet ticket
(#231–#242) and shipped as pmd-online PRs #52–#64, plus the two follow-ups the
handoffs surfaced (#66 duplicate default moves, #67 the team board's body).
What each one settled, where it is not obvious from the code:

- **Dialog chrome yields to the body** — head and foot are content-sized and
  capped at 30dvh each; cursor lists render the rows that fit
  (`pageSize="auto"`). Measured rows before/after live in doc 29 §3.6.
  Landscape phones (844×390) top out at 2–3 rows; folding the pinned pit/raid
  banners into the gate list would buy them back (open question 5).
- **Focus is drawn where it is** — one inset ring on `:focus` (not
  `:focus-visible`, which has no notion of a gamepad) in `styles.scss`; the
  old outward outline was being clipped by the frame's overflow.
- **Forced grants never dead-end** — `ItemGrantService` + `pmdPendingGrants`:
  an item with nowhere to go is *owed*, offered at a make-room panel, and paid
  exactly once across reloads. Run loot beyond the caps is owed too, so the
  caps now bite; the locked bin remains only for collapse banking, SOS refunds
  and furniture returns (open question 4).
- **Level sync caps the level only** — moves, held item and IQ survive the
  door (doc 25 §5.1); an *open mat* toggle runs unsynced and pays nothing.
- **Board dailies roll their reward** — money/EXP scaled by band, with an item
  from `BOARD_REWARD_POOLS` (pmd-contracts) on some rows.
- **Team Talk is on when you are in a party**, and the settings toggle is
  `ChatService.teamTalkOn`. Two parallel tickets disagreed on that name and
  main went red for a day: pmd-online has no CI, so the singularity compat
  gate (typecheck + lint + unit tests on the pointer bump) is what catches a
  semantic merge conflict. Run the e2e suite locally before a deploy — fleet
  jobs skip it by policy.
- Hub stations say what they are (fishing loop, decorating keys, the plot),
  the pond is walkable, the house editor answers the pad and custom bindings,
  Space toggles checkboxes, hub dialogue blips, and "signed in" reads the
  session rather than the profile fetch.
- **2026-09-14, the inset ring's other half.** The gate's rows clipped their
  level range on any dungeon carrying a ★, and the ring painted over the
  letters. Both came from the same place: a row budget derived from the game
  font's line box for text that includes glyphs the game font does not have,
  and a ring drawn 3–5px inside a control that reserved 2px. Doc 29 §6.1 has
  the arithmetic; the readiness chip was removed to make room (doc 02 §3),
  and `--pmd-ring-clearance` + the audit in `dialog-focus-indicator.spec.ts`
  make the clearance a rule — it found 50 rules across 26 components.

Recommended order: M0 → M1 → M2 → M3 → M4 → M5 → M6 → M7 → M8, with M9 woven
throughout. M0–M2 make the single-player loop *fun*; M3–M5 make it *persistent*;
M6–M7 make it *deep*; M8 makes it *multiplayer*.

## Open questions (deferred, not blocking)

1. ~~**Sprite coverage audit**~~ — **answered.** `shared/config/sprite-coverage.ts` is a generated set refreshed by `pnpm sync:sprite-coverage`, `hasSprite()` keeps sprite-less species out of wild pools, and `pnpm validate:content` warns which main-quest bosses are affected. The decision taken (2026-07-04) was to render them as the Substitute "?" with real stats rather than swap the dungeon out; five bosses are in that state (893, 896, 1001, 1002, 1014 — 980/1025 covered).
2. ~~**Evolution**~~ — **answered and shipped.** [Doc 12](12-evolution.md); the Luminous Spring station is in the square, `progression/evolution.ts` evaluates level/item/ribbon conditions off dex data, and the evolution items are in the doc 06 registry.
3. **PvP / friend systems** — designed 2026-09-09 in docs 19 and 25 (sparring is party-scoped and unranked; friends are codes over the account layer).
   > Owner decision (2026-09-28): the player card / friend code (doc 19 §4) is **parked** — not now, stability first.
4. **The locked bin** — since the playtest round, over-cap run loot is owed at the square instead of binned, so the bin only holds collapse banking, SOS refunds and furniture returns. Owner call pending: keep it, auto-release into the vault on a capacity upgrade, or remove it and route those three through the make-room panel.
5. **Pinned pit/raid banners** — on landscape phones they cost the gate list a row each (1 row visible with both open). Ticket #253 proposes folding them into the cursor list as its first rows; parked until the owner rules.
