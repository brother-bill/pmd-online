# 3D room and yard shell on the shared light rig — #4819 (room side)

The room's renderer (`Home3dScene`) now stands on `StageLightRig`
(`shared/lib/three/stage-look.ts`) through `home3dLightRig`. It draws ACES at a
row's exposure, a sky over ground hemisphere fill in place of the flat
`AmbientLight`, and the key. The yard shell takes the `outdoor` row the same
way. Doc 79 §7 has the numbers. The before/after captures are in
`docs/review/3d-look/room-rig/`; the High pair goes in the PR body for the
owner's look review.

Base: `be8aed79f`.

## What changed

| file | change |
|---|---|
| `shared/config/home-3d.config.ts` | `lighting.indoor` / `outdoor` are `StageLightRow`s: key, `keyFrom` (`keyPosition`), `fillSky` / `fillGround` / `fillIntensity`, `exposure` (0.70 / 0.68). `lamps.lightScale` 1.15, `lamps.glowToneMapped: false`. `maxGzipBytes` 171 → 172 KB, with a history line. |
| `home-3d-scene.ts` | `home3dLightRig`, `Home3dLightRow`, `home3dGroundShare`. The rig replaces the ambient and key fields; ACES is set once and the row's exposure on each light sample. A room's mood leans the fill's sky, its ground at the ground's own share, and the key. The yard's town tint multiplies the fill and the key once. `lighting()` reports `fillSky`, `fillGround`, `key` and `exposure` (it used to report `ambient`). |
| `home-3d-lamps.ts` | `Home3dLampGlow.lightScale` (the point lights) and `glowToneMapped` (the decal). Both are optional, so the camp's lamps are unchanged. |
| `home-3d-cursor.ts` | The outline's and fill's materials are `toneMapped: false`. |
| `home-3d-probe.ts` | `ambient: null`, since the room has no flat ambient for the `ambientFill` switch any more. |
| `scripts/probe-3d-look.cjs` | `PROBE_PLAN=shipped` (no switches), `PROBE_COMPARE=<raw dir>` (before/after pairs), `PROBE_BENCH=low,medium` (`home3d.bench`, three runs a preset), and an empty `PROBE_PRESETS` (bench only). |
| specs | New `home-3d-light-rows.spec.ts`: the fill keeps the old ambient's mean, the exposure lands a mid floor where it was, the rig's lights, and the marks out of the curve. `home-3d-lamps.spec.ts`: the rig in the scene, the yard's tint laid once, the ground's lean holding the split, `lightScale`, and the glow's curve. `card-model-shading.spec.ts`: the home rig is tone-mapped and holds the same 0.8–1.25 bound. `home-3d-chunk.spec.ts`: 172 KB. |

## Behavior (decided)

- **Exposure target**: a mid floor (albedo 0.214, the house's noon ring in doc
  79 §3) shows what it showed with no curve. Measured: the floor ring's L is
  141.5 against 141.6 (house, Low, day) and 124.1 against 125.3 (night).
- **Fill split** 1.3 : 0.7 of the old ambient, the look probe's own
  `ambientFill` split. The mean is unchanged.
- **Lamps × 1.15**: ACES keeps a pool's rise on a mid floor and shrinks it on
  light surfaces. 1.15 is the inverse of the mean ratio over albedos 0.1 to 0.5.
- **The camp's editor cursor also leaves the curve.** It is the same
  `Home3dCursor`, so its white, black and verdict fill now draw at their
  written colors in the camp too. A UI mark should not shift with a biome's
  exposure. The camp's lamp glow keeps its curve.
- **The window shaft, sun patch, door spill and the unlit facade and sign stay
  on the curve**. The ticket names only the editor's marks and the glow decals.
- **Sprites graded twice: doc 79 §4 rank 8, ruled out, closed.** The actors
  were already drawn white. The tint reaches only the unlit effects, and
  `lighting().tint` is documented as that.
- **Metalness: doc 79 §4 rank 5's dielectric half, ruled out, closed.**

## What the numbers say (read before the look review)

The house crate's L/ring fell from 0.77–0.82 to 0.63–0.67, toward the camp's
0.31. The room's spread WIDENED, from 0.10–0.17 to 0.23–0.34: the models sank
into ACES's toe while the sprite held. That is doc 79 §4's rank-1 reading, and
the camp's half of fix order 1 and the albedo audit (#4820) are what close it.
On screen the walls read a little lower, since a vertical wall now takes half
sky and half ground.

## Bench (`docs/review/3d-look/room-rig/bench.json`)

SwiftShader, house room, 640×360, Phaser parked, before and after alternated
twice on a quiet box: Low 52.5 → 50.3 fps, Medium 29.5 → 28.1 fps, with draw
calls unchanged (22 and 25). Low stays above Auto's 38 fps step-down
(doc 67 §9.1). The bench numbers inside `results*.json` were taken beside
other load and are not comparable.

## Verification

- `pnpm run test:dir src/app/features/home/view-3d` and `…/shared/lib/three`:
  113 files and 2,253 tests green, with `lakeside-chunk.spec.ts`.
- `pnpm run test` (once): 1,670 of 1,671 files green. The one red was
  `lakeside-chunk.spec.ts` ("shared/lib/three is reached only from lazy 3D
  features"), tripped by an `import type` of `StageLightRow` in the config.
  The import was removed and the spec re-run green, with the two
  directories above.
- `pnpm run typecheck` clean. `pnpm run lint` exit 0, plus `eslint --no-cache`
  over the touched files (exported config types changed).
- e2e through the fleet guard, `tests/home-3d.spec.ts` and
  `tests/home-back-room.spec.ts`: 17 passed, 1 failed, 1 did not run. Both
  back-room tests passed. The failure is home-3d's "walks the 3D room by real
  mouse clicks…" (`first.y` 72, wants < 72). **It fails the same way on
  `main`'s source** (be8aed79f, built and run alone through the guard), so it
  predates this change. Ticket it separately.
- Captures: house and dome, day and night, High and Low, before and after
  (`*-before-after.jpg`, before on the left). Plus `results.json` (after) and
  `results-before.json`.

## Notes for the next agent

- `apps/pmd-online` is a submodule: commit from inside it.
- Run the probe in parts. A bench run beside eslint or a build reads 20%
  slow, so alternate the builds instead.
