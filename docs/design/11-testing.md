# 11 — Testing Strategy

_Provenance: **written by the owner** (2026-07-05, `ade57a0`). Automated jobs have since edited it in place as each part shipped._

Today: 4 unit specs + 2 Playwright smoke specs (corrected 2026-10-12: that
was the count on 2026-07-05. Today `src/` holds 819 tracked `*.spec.ts`
files and `e2e/tests/` 38 Playwright specs). The systems in this plan are
formula- and state-machine-heavy — exactly what cheap unit tests protect.
Policy: **every milestone lands with its tests**; this doc defines the
targets and the shared infrastructure.

## §1 Infrastructure

- **Unit:** the configured `@angular/build:unit-test` builder (Vitest-based).
  Game-logic modules must stay Angular-free (pure TS in `shared/lib/**`,
  `shared/config/**`) so tests need no TestBed.
- **Seeded RNG everywhere** (doc 10 §2): every probabilistic test passes a
  fixed seed — no flaky probability assertions; distribution checks use
  1000-roll seeded runs with exact expected counts.
- **Golden tests:** JSON fixtures committed under `src/testing/goldens/`;
  regenerate via `pnpm test:goldens:update` (script), diffs reviewed like
  code.
- **E2E:** existing Playwright setup (`e2e/`, port 4201). Add a
  `window.__pmdTestApi` hook (dev builds only) exposing store snapshots +
  scene state so e2e can assert game state instead of pixel-guessing;
  Phaser canvas interactions driven by keyboard events (game is fully
  keyboard-playable by a11y requirement — the test suite leans on that).
- **Touch (mobile virtual pad):** emulate a phone context
  (`devices['Pixel 7']` — Playwright's `hasTouch`/`isMobile` flip the
  `(hover: none) and (pointer: coarse)` gate the controls mount on) and
  drive with **trusted** touch via CDP `Input.dispatchTouchEvent` (JS-
  synthesized PointerEvents can't hold pointer capture). Gotchas: the
  `app-touch-controls` host is zero-size in landscape (children are fixed)
  — wait on `.stick-base`, never the host; the virtual pad feeds the same
  `activeGamepad()` + `LibGamepadService` paths as hardware, so
  `__pmdTestApi.playerPos()` movement asserts cover it.

## §2 Unit test targets by system

| System (doc) | Pin down |
|---|---|
| Balance layer (01) | scalar/ranged-penalty math, BP-cap table lookup, learnset-filter (level-appropriate moves only) |
| Progression (02) | DL formula sample points, unlock chain transitions, registry invariants (contiguous indexes, unique tilesets, dex order strictly increasing) |
| Spawn tables (02) | generation rules: type-tag match, stage/DL bands, BST guardrail, full species coverage assertion |
| Bosses/recruit (03) | recruit-chance composition + caps, boss uniqueness, faint cascade → collapse state machine, XP share split, level-up thresholds per growth curve |
| Rank (04) | RP→tier boundaries (each edge ±1), bag/storage cap lookups, award table |
| Missions (05) | **board-gen determinism golden** (same date seed → identical board, run in both client and api-time test suites against the shared lib), each mission type's objective state machine, overlap resolution in one run |
| Items (06) | every `ItemEffect` executor, bag cap enforcement, Reviver intercept ordering, throw trajectory/first-hit resolution |
| Status (07) | immunity matrix (type × status × held item × isBoss), tick damage/durations, canAct/actionOverride rolls, secondary-proc rates, mainline→PMD stat-stage mapping |
| Persistence (09) | save snapshot round-trip, schemaVersion migration hook, restore/push/fork decision logic |
| Multiplayer (10) | event-application determinism, host election/migration, ~~combat-lock join/leave ordering~~ danger-scoped round gating, state-hash function. (Corrected 2026-10-12: the room combat lock was never built — doc 10 §2.1 rule 4b. What is pinned instead is the derived combat: free roam, engaged players gate the round and free-roamers do not, an attack engages from any range, combat ends when the last in-range enemy dies — `features/multiplayer/lib/floor-sim.spec.ts:349`, `:369`, `:390`, `:406`.) |

## §3 Golden/deterministic suites (highest value per line)

1. **Floor generation golden:** seed × registry entry → generated floor
   digest (tile hash, room count, stairs/item/trap positions). Catches any
   accidental nondeterminism in the PIGO port or its inputs — load-bearing
   for MP and same-seed rescues.
2. **Combat replay golden:** scripted 30-turn encounter (fixed seed, fixed
   parties) → full event-log fixture. Any damage/status/AI change shows up
   as a reviewable diff.
3. **Daily board golden:** date → board JSON, asserted identical from the
   shared lib in both the client and api-time suites.

(Added 2026-10-12, as built: `src/testing/goldens/` holds FOUR fixtures —
`combat-replay.golden.json` (2), `daily-board.golden.json` (3),
`party-strike.golden.json` (the host strike resolver, doc 55 ticket 5) and
`boss-scene-framing.golden.json`. Suite 1 has no fixture there:
`dungeon-generator/dungeon-generation.golden.spec.ts` asserts the terrain
checksum is self-consistent across runs rather than pinned to a literal.)

## §4 E2E suites (Playwright)

- `quiz.spec` — fresh profile → quiz → starts as quiz-selected starter →
  reload → quiz skipped, hub loads.
- `dungeon-run.spec` — the one dungeon smoke: the gate's real screens into
  Tiny Woods (seeded), then three turns. Floors, fights, items, statuses and
  the floor clock are unit specs beside the turn engine (2026-09-22).
- `hub.spec` — shop buy/sell, storage deposit/withdraw, party edit, board
  accept.
- `persistence.spec` — save → wipe IndexedDB → (mock-auth) restore.
- (`status.spec` — poisoned/slept log lines + HUD chips — was demoted on
  2026-09-22 to `status-engine.spec.ts`, `status-badge-rig.spec.ts` and
  `dungeon-status-panel.component.spec.ts`.)
- `multiplayer.spec` — two browser contexts, one Trystero room (local
  signaling stub or mocked strategy), joint floor, room combat lock turn
  order, host-drop migration. (Playwright multi-context makes this cheap.)
  (Corrected 2026-10-12: never written — see the Definition of done below —
  and there is no room combat lock to order; rounds are danger-scoped,
  doc 10 §2.1 rule 4b.)

## §5 api-time side

Unit tests per house style (Nest testing module) for the `pmd` module:
save round-trip + validation rejects, board completion idempotency, rescue
job lifecycle (open→claim→complete, expiry), unlock-index sanity check.

## §6 CI wiring

- `pnpm validate:content` (registry/CDN/sprite/item-asset audits, docs 02/06)
  runs alongside tests — content breaks are build breaks.
- Turbo tasks: `test`, `test:e2e` for pmd-online in the existing pipeline;
  goldens run in `test`.

## Definition of done (M9 rolling)

_Checked 2026-09-21 (docs passthrough): every box below shipped in M0–M9 and had been sitting unticked ever since — STATUS.md has claimed "M0–M9 fully implemented" since 2026-07-05. Exceptions are called out inline._

- [x] Test api hook + seeded-RNG test helpers
- [x] Golden suites 1–3 in place
- [x] Per-milestone unit targets green as each milestone merges
- [x] E2E suites for quiz, dungeon-run, hub, persistence, status — `e2e/tests/` has all five (plus 48 more). (Corrected 2026-10-12: four of
  them today — `status.spec` was demoted to unit specs on 2026-09-22, see
  §4 — out of 38 specs in `e2e/tests/`.) **Not multiplayer:** a two-context Trystero suite needs public relays and is flaky in CI, so floor sync is covered by `floor-sim.spec.ts` / `table-sim.spec.ts` instead (STATUS.md "known gaps")
- [x] api-time pmd module specs
- [x] All suites in CI

## Open items

- #6483 The joint-floor and host-drop half of §4's planned
  `multiplayer.spec`. The two-browser half exists now (`dojo-seal.spec.ts`
  pairs two contexts over loopback signaling and TURN, `zosma-party.spec.ts`
  runs two players on a local relay), and `scripts/mp-two-clients.mjs`
  walks a shared floor with `--kill-host` and `--intent-loss`, but no
  workflow runs that script (doc 39 Open items, doc 10 Open items).
- none (as built, on purpose) Golden suite 1 (§3) asserts that the
  terrain checksum is the same across runs rather than pinning it to a
  literal, so a deliberate generator change needs no fixture update; the
  reason is in `dungeon-generation.golden.spec.ts`'s header.
