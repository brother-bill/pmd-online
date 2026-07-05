# PMD-Online — Project Status

Multiplayer Pokemon Mystery Dungeon game built with Angular 21 + Phaser 3.

**Last updated: 2026-07-05.** The 12-document design plan (`docs/design/`, M0–M9)
is **fully implemented**, plus the post-plan backlog (see below). Verified state:
143 unit tests across 27 files, 9 Playwright e2e passing (+3 environment-gated
skips), `pnpm validate:content` green (6 boss-sprite substitute warnings),
production build passing.

---

## Architecture

| Layer | Tech | Purpose |
|-------|------|---------|
| UI / HUD | Angular 21 (signals, OnPush) | Overlays, menus, dialogs, status panels |
| Game Engine | Phaser 3 | Sprites, animation, particles, camera |
| Pokemon Data | @pkmn/dex + @pkmn/data | Species, moves, types, abilities (all gens) |
| Damage Calc | @smogon/calc/adaptable | Mainline damage engine, PMD-adjusted |
| State | NgRx Signal Store | Turn state, inventory, weather, explored tiles |
| Persistence | RxDB (Dexie/IndexedDB) | Profile, roster, bag, missions, progress, run quicksave |
| Sync / API | api-time (NestJS) | Save snapshots, daily board, rescue jobs, auth |
| Multiplayer | Trystero 0.25 (WebRTC) | Party sessions, floor-host protocol |
| Dungeon Gen | PIGO-based generator (seeded) | Deterministic floor layout per (runSeed, floor) |

**Key directories:**
- `docs/design/` — the 12 design docs; each cites its milestone and definition of done
- `src/app/core/scenes/` — Phaser scenes (main-menu, quiz, hub-world, dungeon)
- `src/app/shared/lib/dungeon/turn-system/` — turn engine, combat, status, AI, items
- `src/app/shared/lib/dungeon/progression/` — XP, level-up, recruitment, rank, evolution
- `src/app/shared/lib/multiplayer/` — pure floor-host protocol (reducer + validator + hash)
- `src/app/shared/config/` — dungeon registry (104), items, shops, story quests, balance
- `src/app/core/services/` — save, sync, auth, rescue, party/floor-sync, dungeon-run, test-api
- `e2e/tests/` — Playwright specs driven through `window.__pmdTestApi`
- `../api-time/src/app-modules/pmd/` — save/board/rescue endpoints (separate submodule)

---

## Completed (design plan M0–M9)

- **M0 balance/config** — `balance.config.ts`, enemy BP caps, collapse penalties
- **M1 dungeon progression** — 104-dungeon registry (dex-order bosses), derived DL/levels,
  generated spawn tables, linear unlock chain, content validation scripts in CI
- **M2 bosses & recruitment** — fixed boss arenas, swarms (Bidoof/Meltan ×4), boss
  recruit rolls on revisit, wild recruitment, faint cascade, collapse penalty
- **M3 progression** — XP/level-up/move-learning, team rank (10 tiers, bag caps, RP)
- **M4 items** — ~51-item registry, bag cap by rank, throwables, TMs, held items, shop
- **M5 statuses & moves** — 10 launch statuses, secondaries from dex data, stat stages,
  weather engine, boss status caps, held-item immunities
- **M6 missions & story** — daily seeded board (client/server golden-tested), 5 mission
  types resolving in-dungeon (outlaw/rescue/find/deliver/escort), 10 story quests
- **M7 hub & persistence** — Pokémon Square stations with NPC shopkeepers (Kecleon,
  Kangaskhan, Chansey, Wobbuffet, Munchlax, Manaphy), RxDB save, personality quiz
- **M8 auth/sync/MP** — GIS sign-in → bearer TokenPair, client-authoritative save
  snapshots with fork resolution, Trystero party sessions, floor-host protocol
  (intents → validated ordered events → pure reducer, state-hash desync detection,
  host migration), combat locks, co-op revive
- **M9 testing** — seeded combat golden test (pinned hash 1053043427), sim replay
  tests, e2e via dev-only `__pmdTestApi`, CI content gate
- **M8c/escorts/evolution/e2e follow-ups** — escort floor-carry allies, story shell,
  Luminous Spring evolution (level/ribbon methods, roster-id-stable), sprite fallback
  to Substitute (0000) for the 76 sprite-less species incl. 6 bosses

## Completed (post-plan backlog, session of 2026-07-04)

1. **Keep-4 move replace** — dialog prompts which move to forget (level-up + TM);
   declined TMs are not consumed (`onMoveReplacePrompt`, `MoveReplaceDialogComponent`)
2. **Held-item give/take** — team dialog shows held items; Give picks from bag's
   held-category items (swaps old back), Take returns it
3. **Weather pools** — `weatherPoolFor()` derives candidates from theme tags
   (+ optional per-entry `weatherPool` override); 30% seeded roll per floor;
   sandstorm/hail expire after 30 turns, ambient weather lasts the floor
4. **bossScript variants** — `boss.script`: Cosmog = `flee-and-chase` (warps at
   66%/33% HP), Phione = `add-waves` (calls 2 mobs per threshold); engine hook
   `onWorldPhaseEnd`
5. **Run quicksave + rescue jobs** (doc 05 §4 marquee) —
   - `pmdRunState` RxDB doc written every floor; hub offers **Resume expedition**
     after a mid-run refresh (same seed → same floor layout)
   - Collapse while signed in → **Send an SOS?** → `POST /pmd/rescues`, run freezes
     (no penalty, loot intact)
   - Board **Rescues tab** lists open jobs (filtered to unlocked dungeons); claiming
     rides the mission runtime; the rescue run uses the fallen team's **exact seed**;
     marker (fallen leader's sprite) on the collapse floor completes the job (30 RP)
   - Fallen player gets **Continue from floor N / exit with loot**; expired SOS
     applies the normal collapse penalty
6. **MP enemy lifecycle replication** — `defeatEnemy` intent + `enemyDefeated` /
   `enemyReinforced` events: kills are first-claim arbitrated (one KO removes the
   enemy on every screen); reinforcements spawn host-only and replicate exactly.
   Enemy pathing/AI still per-client from the shared seed (documented limitation)
7. **Hub Tiled anchoring + deeper e2e** — stations read a Tiled object layer named
   `Stations` (point objects named `gate|shop|storage|team|board|quiz|party|spring`),
   hardcoded coords as fallback; new e2e: `run-state.spec.ts` (IndexedDB round-trip)
   and `dungeon-run.spec.ts` (real canvas run: menu → hub → Tiny Woods → engine live
   → quicksave written; self-skips when the asset CDN is unreachable)

---

## ⚠ Uncommitted work (deliberately held — "commit later")

Everything after the M8 auth chain **and all backlog items** are uncommitted in this
submodule (design docs too). The parent repo also carries an uncommitted
`deploy-frontends.yml` tweak (content gate → full CDN audit mode). Proposed split:

1. Substitute sprite fallback + validation warnings + CI gate
2. Auth chain (GIS + bearer tokens) + save sync + fork resolution
3. M8c floor sync, combat locks, co-op revive
4. Escorts + story quests + evolution
5. Test API + e2e suite
6. Backlog ①–④ (moves/held items/weather/bossScripts)
7. Rescue lifecycle + run quicksave (client; api-time endpoints already committed)
8. MP enemy lifecycle replication
9. Hub Tiled anchoring + canvas e2e
10. Design docs (`docs/design/`) + STATUS.md refresh

## Needs the user

- **`environment.googleClientId`** is `''` in both environment files — sign-in is
  gracefully disabled until filled. Prod `apiBaseUrl` is `/api` (assumes same-origin
  proxy; set an absolute URL if the game is served from a different origin).
- **Run `dungeon-run.spec.ts` locally** with the asset server up (it skips where
  `local1.pmd-online.com` is unreachable).
- **6 bosses render as Substitute** (see `sprite-coverage.ts`) — real stats,
  placeholder sprite. Add CDN sprites when available; validation warns, not fails.
- **Tiled map annotation (optional)** — add a `Stations` object layer to
  `pokemon-square-final.json` to position hub NPCs map-side.
- Done already: api-time migration ran; pmd-online added to ALLOWED_ORIGINS.

## Known gaps / future work

- MP: per-enemy pathing not host-replicated (positions can drift cosmetically);
  a mid-floor host migration keeps reinforcement suppression until next floor
- Rescue claims never expire server-side (doc suggests a 2h lock); thank-you item
  mail (`PmdRescueThanks` entity exists, no UI); abandoning a claimed rescue
  mission leaves the job locked until the 48h expiry
- Two-context MP e2e untested (Trystero needs public relays — flaky in CI)
- Protect/counter move family unsupported (falls back per doc 07 §3)
- Audio: menu/fanfare SFX only — no dungeon music, no per-move SFX
- Storage/team/party dialogs are functional but minimal (user OK'd menu-only)
