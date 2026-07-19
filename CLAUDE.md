# pmd-online — app instructions

Multiplayer Pokémon Mystery Dungeon game: Angular 21 zoneless + Phaser 3,
Trystero P2P multiplayer (no backend), assets from the R2 CDN
(assets.tahatime.com). Monorepo-wide rules (WCAG 2.2 AA, Definition of
Done) live in `guidelines/PROJECT.md` — this file adds the app-specific
parts.

## Verification checklist (run before calling anything done)

From `apps/pmd-online/`:

```bash
pnpm exec eslint .                        # lint — catches refactor orphans tsc misses
pnpm exec tsc --noEmit -p tsconfig.app.json
pnpm run test                             # 54 files / all unit specs, incl. combat goldens
cd e2e && npx playwright test             # MUST run from e2e/ — from the app root,
                                          # playwright discovers vitest *.spec.ts instead
pnpm run validate:story-keys              # whenever story content / i18n keys changed
```

- `combat-replay.golden.spec.ts` is the multiplayer-determinism guard: any
  combat/RNG refactor must keep it green with identical outputs.
- Deeper visual/behavioral verification: Playwright probe scripts against
  `ng serve --port 4201` using the `window.__pmdTestApi` hooks
  (`completeQuiz`, `recruitPartner`, `markStoryBeat`, `openHubStation`,
  `dungeonState`, `currentScene`, …).

## Canonical helpers — never re-inline these

- Dialog chrome: `PmdDialogFrameComponent` (+ global `.pmd-button`,
  `DialogService.confirm()`). Never hard-code panel borders/backgrounds in
  a dialog. Content inside `@if` blocks cannot reach projection slots.
- Grid math: `shared/lib/dungeon/grid-util.ts` (direction tables,
  chebyshev/manhattan, deltaToDir). The pathfinder heuristic is octile —
  not chebyshev — leave it.
- RNG: `chance()/randInt()/pick()` in `shared/lib/dungeon/rng.ts`; each
  consumes exactly one seeded draw (determinism).
- Tuning numbers: ALL of them go in `shared/config/balance.config.ts`.
- Tile→pixel: `tileToWorld()/worldToTile()` next to DungeonConfig.
- Scenes: `BaseScene.onBus()` for EventBus listeners (auto-cleaned;
  raw `EventBus.on` in a scene is a leak) and
  `BaseScene.transitionTo()/transitionToKey()` for scene handoffs.
- UI tokens: `--pmd-gold`, `--hud-panel-*`, `--pmd-menu-border`,
  `UI_SFX_VOLUME` (ui-sfx.config.ts), `LibGamepadButton` for pad indices.

## Content rules

- All story/dialog text is i18n-keyed (`story.*` in `public/i18n/*.json`,
  en/es/ja) — never inline English in story flows. The dungeon combat log
  is currently inline English (known gap; don't add NEW keyed-vs-inline
  inconsistency to story content).
- UI must be WCAG 2.2 AA: keyboard + gamepad + touch all first-class
  (two input worlds: LibGamepadService for Angular UI, gamepad-poll for
  Phaser gameplay).

## Workflow

- The user commits and pushes themselves — do not commit unless asked.
- Dev server: `ng serve --port 4201`; debug hotkeys and generators are
  gated behind `?debug`.
