# pmd-online: volcano friend areas get lava masks, lights and mood (parent #4613)

Volcanic Pit, Crater and Scorched Plains now ship sidecars with `lava`, `lights`
and `mood: volcanic`. The masks are traced off the native paintings by a new
palette tool, `proposeLava`. With these files the `LavaRenderer` and the zone
night have something to draw in all three areas.

## What changed

| File | Change |
|---|---|
| **new** `public/zone-ambience/volcanic-pit.json` | 6 `falling` falls (foot band = the splash), the lava sea as 6 `pool` strips (`pulse` 4, `glow` 0.6), no lights |
| **new** `public/zone-ambience/crater.json` | 15 small `pool` vents and pools; lights `rings` (pulse), `west-pool-glow`, `east-pool-glow` |
| **new** `public/zone-ambience/scorched-plains.json` | the 8 molten stump tops as `pool`; lights `plain-heat` (pulse), `west-embers`, `east-ember` |
| **new** `features/town/scenes/district/ambience/authoring/lava-proposal.ts` | `proposeLava`: exact-palette masks per clip, holes, speck, hole-cap and pinch fills, `enclosedBy` rims, Douglas-Peucker to the vertex cap, a fall's foot band below `footY` |
| **new** `.../authoring/volcano-lava-traces.ts` | the three zones' trace options: palettes read off each painting, clips and kinds |
| `.../authoring/water-proposal.ts` | its ring tracer is exported as `traceMaskRings` (and `ringArea`) for lava to share; water's behavior is unchanged (its spec is green) |
| **new** specs | `lava-proposal.spec.ts` (synthetic grids: 11 tests); `zone/zone-volcano-lava.spec.ts` (22 tests on the SHA-checked paintings) |
| `shared/lib/zone-ambience/zone-ambience-contract.spec.ts` | 15 shipped sidecars, not 12 |
| **new** `features/town/scenes/zone/zone-night-lights.ts` | `zoneSidecarLights`, `zoneLavaLights`, `zoneLavaRegions`, `zoneLightLevel` and `ZoneNightLight` move here unchanged, with no Phaser import; `zone-night.ts` re-exports them. The volcano spec mocked Phaser to import them, and beside `zone-night.spec.ts` in one worker that failed its earcut test 2 runs in 3; with no mock, 4 runs in 4 passed |
| `docs/design/61-zone-ambience.md` | "The shipped volcano sidecars" and "Lava palette proposal" |

## What the spec holds (thresholds)

- SHA-256 of each painting equals the manifest, and the strict parse
  `toStrictEqual`s the file.
- `proposeLava` with the committed traces reproduces each sidecar's `lava`
  exactly.
- The masks own at least 97% of the painted molten pixels, and at most 3% of what
  they own is any other color. Measured: Volcanic Pit 98.4% and 1.1%, Crater
  98.1% and 2.3%, Scorched Plains 97.4% and 2.9%. Every region is at least 80%
  its own colors.
- Every sidecar light and every lava light is centered inside the painting.
- At full night (the volcanic night ambient, every light at level 1), every point
  a walker reaches reads at least 0.3 luma. Take away any one authored light and
  some reachable ground goes dark.
- The walk is the map's: reach sizes are pinned (1411, 2986, 2819), the arrival
  reaches every station (sign, house) within the walk-up radius and every exit,
  and no reachable foot stands on a lava mask.
- `LavaRenderer` mounts every region on Full and on Light with no issues, within
  60% of the 32 MiB visit budget.

## Behavior (decided)

- **Crater's red-hot rings are ground, not lava.** The collision ledger walks
  on them. The lava is the bright vents and pools, and a pulsing `rings` light
  keeps the floor readable at night.
- **Scorched Plains' only lava is the stump tops.** The fires on the rock
  outcrops and the floating flames are flames. Under the "only where lava alone
  leaves ground dark" rule, the four outcrop fires got no light: the spec proved
  each one unneeded, so they were dropped. The plain's painted heat at its
  center and the two embers by the side roads are needed.
- **Volcanic Pit needs no lights.** Its sea lights every walkable point. The sea
  `glow` is 0.6, not the default 0.8, so the dark floor still reads as night.
- **The sea is six strips, not three.** The lava atlas is one row per region,
  each as wide as the widest region's strip. As thirds it cost 23.5 MB on Full,
  and as sixths 16.7 MB (Light is half), at the same coverage. Six strips still
  fit the 512-vertex budget (493 used) at a 2px tolerance.
- **No `flowing` region and no lamps.** None of the three paintings shows a lava
  river, and no reachable spot is dark.
- **Exact palette, not an HSL window.** These paintings use flat colors, and
  their lava shares hues with rock shading. Exact entries keep stray rock under
  3%.

## Art for the operator

None. Every effect is drawn from the paintings' own pixels and the existing
light map. Nothing is a placeholder.

## Verification

- `pnpm run typecheck`: exit 0.
- `pnpm run lint`: exit 0 (143 warnings, all pre-existing; type-only cycles at
  the ceiling, 111). `eslint --no-cache --quiet` over the touched folders: exit 0.
- `pnpm run lint:spelling`: clean.
- `pnpm run test:dir src/app/features/town`: 3080 passed, 1 failed. The failure
  is `zone-night.spec.ts` "keeps lava lit at night", whose earcut spy is not
  called. That flake predates this branch: it failed in 1 of 2 runs of the same
  folder on the untouched tree. The lava renderer's handoff recorded it too.
- `pnpm run test` (full, after the last code change): exit 0, 1607 files, 27,763 passed and 17 skipped. The run before the `zone-night-lights` move had the one flake above.
- No e2e: a fleet job cannot run Playwright. `e2e/tests/friend-area-collision.spec.ts`
  enters Volcanic Pit, where lava now mounts, so its next nightly is the first
  browser run of these sidecars.

## Follow-ups

- **The `zone-night.spec.ts` earcut flake.** Spec files share a worker's modules
  (`isolate: false`), so `LightMapLayer` binds whichever file's Phaser mock loaded
  first, usually one with no `Geom.Polygon.Earcut`. Patching the spec's own
  `import('phaser')` does not reach it (tried: a different instance). The fix is a
  seam: an `earcut` option on `LightMapLayerOptions` that `ZoneNight` passes
  through, so the spec injects its spy.
- The four rock-outcrop fires in Scorched Plains carry no light under this
  ticket's rule. If the owner wants painted flames to glow after dark whether or
  not ground needs them, they are four `flame` lights at (50,128), (405,126),
  (26,318) and (428,315).
