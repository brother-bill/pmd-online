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
- `camp-3d-probe.ts` and `home-3d-probe.ts`: each view probe's
  probe-only half, a dynamic import. They build the switches' target
  from the scene's members, read by name (renderer, scene, the camp's AO
  pass, the room's ambient, actors, pieces), so the scenes carry no
  accessor. The camp's also took the probe's `walkerClearance`, which
  was `Camp3dScene.walkerClearance` (see the chunk note below).
  `Home3dScene.relight()` reads the light again on the next draw.
- The e2e probes `__pmdTestApi.camp3d` and `home3d` gained `look()`, and
  `home3d.setTimeOfDay(...)` pins the room's `outdoorLight`.
  `camp3d.walkerClearance()` now answers a promise, which
  `page.evaluate` awaits as before. `setHomeHouse` is `main`'s, kept in the
  operator's merge.
- `camp-3d-chunk.spec.ts` and `home-3d-chunk.spec.ts` assert that the
  switches and each probe module are in neither chunk. The home spec
  treats those dynamic imports as chunks of their own, as the app build
  does. **No cap was raised.** After the merge of `main` (2026-11-24) the
  camp chunk was 122 B over its 179,200 B cap, and `main` alone left only
  13 B, so moving my accessors out was not enough. `walkerClearance`
  (probe-only) moved too. The camp is now 179,082 B (118 B under) and the
  room 172,479 B of 173,056 B.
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

Run on the merged tree (`ab819cf4a` plus this fix), 2026-11-24:

- `pnpm run test:dir src/app/features/home/view-3d`: 81 files, 1,585
  tests, passed. Both chunk specs are included: the camp is at 179,082 B
  of 179,200 B and the room at 172,479 B of 173,056 B.
- `pnpm run test:dir src/app/shared/lib/three`: 25 files, 264 tests,
  passed.
- `pnpm run typecheck`: exit 0.
- `pnpm run lint`: exit 0. There are 0 errors; the 142 warnings are
  existing ones, none in a file this job touched.
  `pnpm run lint:spelling` passes after this note.
- Not run: `pnpm run test` (the full suite), at the operator's request,
  left for the batch's validation. Also not run:
  `e2e/tests/walker-wall-clearance.spec.ts`. Its call into
  `camp3d.walkerClearance()` now answers a promise, which `page.evaluate`
  awaits, so its assertions read the same object. No new probe captures
  were taken (operator).
