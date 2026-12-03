---
name: verify
description: Build, serve, and drive pmd-online headlessly to verify UI changes at runtime.
---

# Verifying pmd-online UI changes

`CLAUDE.md` is the authority; this is the short path through it. Where the
two disagree, `CLAUDE.md` wins and this file is the bug.

## Build + serve

From `apps/pmd-online/`:

```bash
pnpm run e2e:build     # ng build --configuration e2e → dist/apps/pmd-online-e2e
pnpm run e2e:serve     # scripts/e2e-serve.mjs: http-server on 4201 with the SPA fallback
```

- Never serve a build with a bare static server (`python3 -m http.server`,
  plain `http-server --proxy`): the e2e build POSTs to `/api` at boot and a
  bare fallback proxies it to itself (`CLAUDE.md`, "It answers GET and HEAD
  only").
- `e2e:serve` serves whatever build is on disk and prints its age. Rebuild
  after changing `src/`.
- While iterating, `pnpm run dev` (`scripts/dev.mjs`: `ng serve` on 4201)
  works too. It serves the game's assets from a local folder
  (`assets-local/` or `PMD_ASSETS_DIR`); with none, it says so at start and
  the art is missing (README.md, "Assets").
- The e2e build loads game assets from the R2 CDN (assets.tahatime.com),
  through the suite's disk mirror. Google Sign-In logs an origin error on
  localhost; expected, ignore.

## Drive headlessly

Drive the game through `window.__pmdTestApi`, which the dev server and the
e2e build expose (`environment.debugHooks`), not by clicking text:
`completeQuiz`, `recruitPartner`, `markStoryBeat`, `openHubStation`,
`dungeonState`, `currentScene`, `resetGame`, `arrange(...)`. Do not add
`?dev` / `?debug` to reach a hook; that opens the Dev tools gate instead
(`docs/debug-tools.md`).

- In a spec: take `{ game }` from `e2e/helpers/fixtures.ts`, call
  `await game.skipWithoutAssets()`, and use the helpers in
  `e2e/helpers/boot.ts` (`openApp`, `bootToHub`, `enterSquare`,
  `enterDungeon`, `waitForFloor`). Run from `e2e/`:
  `cd e2e && npx playwright test <file>`.
- In an ad-hoc probe: the `probe-*.cjs` / `capture-*.cjs` scripts in
  `scripts/` (index: `scripts/README.md`) are the pattern: Playwright against
  a served build, URL as the first argument.
- No `waitForTimeout` and no wall-clock assertions; wait on state
  (`CLAUDE.md` lists the vocabulary: `takeTurn`, `walkerRested`,
  `waitForSceneRevealed`, `advanceReadyLine`, …).

## UI scaling ruleset (what to assert)

One model, `src/app/shared/config/ui-scale.config.ts`; read it and
`CLAUDE.md`'s "UI magnification" entry before asserting anything.
`--ui-magnification` is the source of truth, with one legibility floor
(`MIN_UI_MAGNIFICATION`).

- Design space (inside `.overlay-wrapper`): a 1920×1080 box under
  `transform: scale(--ui-scale)`; raw design px, font sizes multiplied by
  `--ui-font-scale`. Never `vh`/`vw` there, never `--ui-scale` again.
- Screen space, zoomed (CDK panes `.pmd-dialog-pane`, `app-full-view`): the
  box carries `zoom: var(--ui-magnification)`, `--ui-font-scale` is 1, and a
  viewport-relative length inside a pane multiplies by `--ui-dialog-zoom-inv`.
- Screen space, canvas siblings (banners, toasts, wheels, the touch deck):
  nothing scales them; one font size is magnified off `--ui-magnification`
  on the host and everything else is `em`.
- Assert with `getComputedStyle(pane).zoom` and `getBoundingClientRect()`
  (rects are real screen px, post-zoom). Layout facts belong in
  `e2e/tests/ui-scale-probe.spec.ts` or `ui-scale.config.spec.ts`, not a new
  file.
- A real DPR needs its own browser launched with
  `--force-device-scale-factor`, not a context's `deviceScaleFactor`.
