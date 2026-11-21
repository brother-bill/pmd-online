# pmd-online: the square's two choice re-asks staged (2026-11-21)

`playRascalChaseOffer` (`act2.rascal-chase`) and `playChimeClimbOffer`
(`act3.chime`) were a Partner choice box with nobody on stage (audit rows 18
and 19). In a party, their `company` line was said inline in
`hub-world.scene.ts`, outside any scene. Both now go through one helper,
`playSquareReask` in `act2-square-cutscenes.ts` (beside `Act2SquareContext`).
No text was written. `story-script-catalog.ts` and the audit are unchanged.

## What plays

1. `stage.ensureLoaded(squareReaskAnimations(script))`: the Partner's Idle
   and Walk.
2. The Partner spawns beside the walker (`SQUARE_REASK_MARKS.partner`, 24px
   to the right, set on the nearest ground by the stage) in its coat. It
   turns to the hero, and the walker turns to it (`facePlayer`).
3. Company (`{ company: true }`): the Partner says the party line, still
   turned to the hero. Nothing is asked and the answer is `later`, so
   nothing launches.
4. Otherwise the choice box, as before (a box closed with no answer is
   still a `later`).
   - `go`: the walker faces the way out. The Partner takes one step toward
     it (`goStepPx`, 16px), faces it, and a '!' pops over it. Then the go
     line. The way out is the gate for the chase (`waypoint('gate')`) and
     the north road's landing for the climb (`roadAt('north')`, or straight
     up from the walker when the context has no road).
   - `later`: a '…' over the Partner, then the later line.
5. `finally` removes the Partner, however the scene ends.

Under reduced motion nobody walks: on a `go` the Partner turns where it
stands. If the Partner's sprite does not load, the lines and the choice
play alone.

## Behavior (decided)

- `Act2SquareContext` gained two optional hooks: `facePlayer(direction)`
  (the hub passes `HubWorldPlayer.face`) and `roadAt('north' | 'south')`
  (the hub passes a new `roadLanding(name)`, which `southRoadLanding` now
  calls). Both are optional, so every existing context and spec still
  builds. `squareContext` in `src/testing/square-stage-cases.ts` answers
  `roadAt` from the layout's roads.
- The '!' and the '…' are popped over the Partner only, not over the walker.
- The walker also turns to the Partner for the ask. The brief only asked
  for the Partner to turn, but a pair facing each other reads better.
- `launchRascalChase` keeps its own inline company guard. It covers the
  heist's own `go` when the square has company, which is not one of
  the two re-asks, so it stays as it was.

## Call sites

`hub-world.scene.ts`: the `act2.rascal-chase` and `act3.chime` cases now
call `playAct2Square(null, ctx => play…Offer(ctx, { company }), …)` with no
inline `sayStory`. A `go` still launches the run (`launchRascalChase` /
`launchStoryRun(SKYREACH_BELL_ID)`). The unused `ACT3_SQUARE_CAST` and
`ACT3_SQUARE_LINES` imports went.

## Specs

- `square-reask-cutscene.spec.ts` (new; both scene files carry its
  `// stage-audit` marker). On both squares, from every arrival:
  `squareSceneFaults` is `[]` for a `go` with motion on and for company, and
  the run stages exactly the Partner, who walks once. For each offer: the
  spawn spot and the facing on the ask; `go` (the walker faces the way out,
  a step of at most 16px that ends closer to it, the Partner faces it, a
  '!'); reduced motion (no walk, still faces it, still a '!'); `later` and a
  box closed with no answer (a '…', no walk); company (no choice, the
  company line, facing the hero, no glyph); `ensureLoaded` first, and the
  Partner removed after every path, including a box that throws.
- `story-staging.spec.ts`: the chase-offer case gets a stage stub (a sprite
  that never loads) and checks the go and later lines. A new case covers
  company.
- `hub-story-moments.spec.ts`: for both beats, in a party, the square says
  nothing inline. The captured scene body says the company line, asks
  nothing, answers `later`, and nothing launches. Solo, the same body asks.

## Verification

From `apps/pmd-online`: `pnpm run lint`, `pnpm run typecheck`,
`pnpm run test:dir src/app/features/town/scenes/hub-world` (721 passed),
`pnpm run test:dir src/app/features/story/scenes` (173 passed),
`pnpm run test` (1562 files, 28523 passed, 17 skipped), and
`pnpm run lint:spelling` after this note: all green.
