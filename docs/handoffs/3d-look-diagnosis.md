# 3D look diagnosis: switch-at-a-time probe, captures, doc 79

Parent #4819 (owner 2026-11-23: placed objects in the 3D room and the camp
"don't feel like they're in the same area/room"). This job **measures**; no
look a player sees changed. The findings, the ranking and the fix order are
in `docs/design/79-3d-look.md`.

## What changed

- `src/app/shared/lib/three/look-switches.ts` (+ spec): nine switches, each
  flipping one thing on a live view's renderer and scene (tone curve, model
  materials as Lambert or with metalness 0, shadow map, contact blobs, AO,
  flat ambient to a hemisphere of the same mean, fog, sprite tint, unlit
  surfaces to lit copies). `restore()` puts every object back, which the
  spec checks one switch at a time and all at once. There are also mask
  helpers (hide a piece, the actors, the outline rings), and
  `pinnedTownLight` for the room's pinned hour.
- `Camp3dScene.lookTarget()` and `Home3dScene.lookTarget()`: the narrow
  accessor (renderer, scene, the camp's AO pass, the room's ambient,
  actors, pieces). `Home3dScene.relight()` reads the light again on the
  next draw.
- The e2e probes `__pmdTestApi.camp3d` and `home3d` gained `lookTarget()`
  and `lookSwitches()` (a dynamic import), and `home3d.setTimeOfDay(...)`
  pins the room's `outdoorLight`. The test API gained `setHomeHouse(id)`.
- `camp-3d-chunk.spec.ts` and `home-3d-chunk.spec.ts` assert the switches
  are in neither chunk. The home spec now treats that dynamic import as its
  own chunk, as the app build does. **No cap was raised**: the home chunk
  measures 170,973 B against 171,008 B, and the camp's stays under 175 KB.
- `scripts/probe-3d-look.cjs`: the capture and measurement script, plus
  `--table` (doc 79's tables) and `--frames` (whole-frame numbers from raw
  captures).
- `docs/review/3d-look/diagnosis/`: 49 JPEG pairs (shipped beside
  switched) and `results.json`.

## Behavior (decided)

- The probe reads pieces through **masks**: the pixels that change when a
  piece is hidden, with the shadow map, contact blobs and AO off. The
  ticket's `plotToClient` / `cellToClient` boxes place the floor ring and
  the search window. A box would have mixed the floor into the piece.
- Outline rings and HTML chips are hidden in every capture. They are UI,
  and a ring leaves with the piece it rings, which would pollute the mask.
- The hemisphere stand-in splits the ambient ±30% (sky over ground). The
  ticket asked only for an equal mean.
- `modelMaterials` has two flipped states: Lambert, and the PBR material
  with metalness 0. The second shows whether metalness is the cause (it is
  not: 0 change).
- The room's pinned rows are the town's day (10:00), evening (16:00) and
  night (21:00) keyframes, the ones the camp's `timeCurve` reads as wholly
  day, golden and night.

## Not done (operator: wrap up, list the rest)

- The probe run is partial (doc 79 §3 and §5). It covers the camp at High
  (day complete, golden partway) and at Low (all times), and the house at
  Low (day, night). Not run: the software row, the room at High, the dome,
  the yard-shell tour, the camp at night at High, and Ultra. Under
  SwiftShader a High capture takes ~2.8 min. `PROBE_MERGE=1` adds a later
  run's views and presets to the committed `results.json`.
- The camp-at-Low data came from a trial run at 1280×720, with the yard
  pieces one row nearer the house. The High data is at 640×360 with the
  final positions. Doc 79 compares within a view and preset, never across
  those two.
- The full unit suite (`pnpm run test`) was not run (see Checks).

## Checks

- `pnpm run test:dir src/app/shared/lib/three`: 24 files, 260 tests,
  passed.
- `pnpm run test:dir src/app/features/home/view-3d`: 79 files, 1,572
  tests, passed. An earlier run, made while the SwiftShader probe held the
  box's 4 CPUs, timed out 5 tests in the untouched `camp-3d-cover.spec.ts`
  ("Test timed out in 5000ms"). They pass with the box idle.
- `pnpm run test:dir src/app/shell/test-api`: 19 files, 120 tests, passed.
- `pnpm run typecheck`: exit 0.
- `pnpm run lint`: exit 0 (0 errors; the 142 warnings are existing ones in
  files this job did not touch). `pnpm run lint:spelling` passes after
  this note.
- `pnpm run test` (the full suite) was **not run**, at the operator's
  wrap-up request: it is left for the batch's validation.
