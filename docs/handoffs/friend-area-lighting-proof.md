# pmd-online: Friend Area lighting proof: coverage spec, `zoneNight` hook, Volcanic Pit night e2e, capture script (parent #4613)

Parent #4613 asks to "check the result on screen... attach the screenshots...
add or update an e2e spec... measure and state fps". This job writes the
checks and the tools. **The screenshots and the fps run are not done here**:
a fleet job cannot launch a browser (`config/fleet-e2e-guard.mjs`), so neither
the new e2e step nor the capture script has been run. The operator runs both
(below).

## What changed

| File | Change |
|---|---|
| **new** `src/app/features/town/scenes/zone/friend-area-look-coverage.spec.ts` | All 57 `FRIEND_AREA_SLUGS`: a sidecar in `public/zone-ambience/` that the strict parser takes as written (`toStrictEqual`) against the painting's size in the zone manifest, an explicit `mood`, at least one night light (painted lights + lamps + lava regions). Every `volcano` area has lava, every `pond`/`lake`/`river`/`swamp`/`beach` area has water regions. 127 tests |
| `src/app/features/town/scenes/zone/zone.scene.ts` | `nightSample(x, y)`: what the night's light map holds at a painting point (`ZoneNight.sample`), null off a night |
| **new** `src/app/shell/test-api/zone-night-observation.ts` | `observeZoneNight(scene, points)`: a copy of `ZoneScene.nightReport()`, each lava surface sprite's region, frame and visibility, and the light map at the points asked for. Null off a live zone or a zone with no night |
| `src/app/shell/test-api/test-api.service.ts` | `__pmdTestApi.zoneNight(points?)`, behind `isDevMode() \|\| environment.debugHooks` like its neighbors |
| **new** `src/app/shell/test-api/zone-night-observation.spec.ts` | Reads only a live zone with a night; copies the report (a copy, not the scene's object), only this zone's `:lava:` sprites (not the glow, the water or another zone's), the samples; closed in optimized production without debug hooks |
| `src/app/features/town/scenes/zone/zone-scene-night.spec.ts` | `nightSample` while the night stands and null after shutdown |
| `e2e/tests/zone-ambience-proof.spec.ts` | Second test, Volcanic Pit (below). The file's header says what it adds |
| **new** `scripts/capture-friend-areas.cjs` | The capture script (below) |
| `scripts/README.md` | Its row |
| **new** `docs/review/friend-area-lighting/README.md` | The review: what already proves what, how to capture, what to look for, the 57 areas in tables by biome with links to the shots the script writes, and the art list collected from the group handoffs |

### The e2e step (`zone-ambience-proof.spec.ts`, second test)

Volcanic Pit, entered with `enterZone`, read through `__pmdTestApi.zoneNight()`.
Every wait is a poll on state, and "later" means Phaser's loop counter moved.

- **Ready:** the ambience reports `ready` with no issues, the night has read
  the sidecar (its `lava` list is the served sidecar's length), and every
  region's lava surface sprite is on the display list.
- **Noon** (`__pmdLighting.setHour(12)`): presence 0, ambient `0xffffff`,
  mood `volcanic`, every glow at level 0.
- **Midnight** (`setHour(0)`): ambient exactly
  `BALANCE.zoneNight.moods.volcanic.night`, every channel under 0.5;
  presence over 0.99; the light map visible with that ambient and one
  full-bright region per lava region; the report's lava ids are the
  sidecar's; one `lava:<id>` glow per region, every one lit; every lava
  surface drawn; and the light map samples white `{1, 1, 1}` at a texel
  inside each lava region (picked in Node with `lightMapRegionCovers`, the
  map's own test). The lava then leaves its still frame on the real loop.
- **Reduced motion** (`emulateMedia`): every lava surface on frame index 0
  and every glow at exactly the night's presence, held across reads 4, 8
  and 12 loop frames later (frames, levels, ambient and the white samples
  unchanged). Then it moves again once reduced motion is off.
- Attaches the noon, midnight and reduced-motion screenshots and the facts
  JSON, like the water test.

### The capture script (`scripts/capture-friend-areas.cjs`)

Reads the 57 slugs from `camps.config.ts` and each area's name and first tag
from the generated registry. For each size, in its own browser: 2560×1440 at
DPR 1, and 390×844 with touch at DPR 3 launched with
`--force-device-scale-factor=3`. Each area: `enterZone`, wait for the
ambience (`ready` or `failed`), the night and the camera reveal; then noon and
midnight via `__pmdLighting.setHour`, waiting for the hour to reach the night
and every lamp to finish loading; a screenshot; and 240
requestAnimationFrame deltas after a 30-frame warm-up (p50, p95, max, mean
fps, frames over 20 ms). Writes `frame-times.json` after every area (with the
night's report, the ambience diagnostics, the browser, WebGL renderer and the
canvas device box) and `frame-times.md`, the fps tables by biome. `node
--check` passes and its argument and table parsing were run (`--only nope`
reads 57 slugs and exits 2 before launching); the walk itself has not run.

## Behavior (decided)

- **`CAMP_SLUGS` is `FRIEND_AREA_SLUGS` now** (renamed on 2026-11-21, audit
  `docs/audit/2026-11-21-base-camps-vs-friend-areas.md` §6), so the spec and
  the script use that.
- **"Water-tagged" means `pond`, `lake`, `river`, `swamp` and `beach`** (nine
  areas, pinned by name). Not `sea`: the five sea areas stand on the seabed
  and their lagoons are painted seabed (doc 61, the sea sidecars), so they
  have no water regions on purpose. Not `island`: Final Island floats in a
  void with no water. The volcano rule is the `volcano` tag (Crater,
  Scorched Plains, Volcanic Pit, pinned).
- **A night light source** is any of a painted light, a placed lamp or a lava
  region (each lava region lays a glow). The three volcano areas have no lamps
  and Volcanic Pit no painted lights, and their lava is their light.
- **`zoneNight` takes sample points** and the scene gained `nightSample`, so
  "lava lit" is a read of the light map itself (white over the lava), not
  only the report's list of ids.
- **A new test in the existing file, not a new file** (the suite has a budget
  per part). It is not tagged `@smoke`.
- **The script hides the DOM HUD by default** (`--hud` keeps it), as
  `capture-town-lighting.cjs` does, and writes JPEG at quality 88 (`--png` for
  lossless): 228 lossless shots at these sizes would be a few hundred MB in
  the repo. It routes every `/api` call to a 503 so no shot waits on a server.
- **The README links the shots before they exist.** The paths are the ones
  the script writes, so committing its output fills the table. No link
  checker runs over docs.

## For the operator

1. Run the e2e test: `pnpm run e2e:build`, then from `e2e/`
   `npx playwright test zone-ambience-proof`.
2. Take the captures: from the app root, `pnpm run e2e:serve &` and
   `node scripts/capture-friend-areas.cjs`. Commit
   `docs/review/friend-area-lighting/{2560x1440,390x844}/`,
   `frame-times.json` and `frame-times.md`, and paste `frame-times.md`
   under the README's "Frame times".
3. The phone fps the parent asks for is still owed. Headless Chromium here
   usually renders with SwiftShader, and `frame-times.json` names the
   renderer, so a number from it is that box's software floor, not a phone's.
   A real phone, or `--headed` on a machine with a GPU, is the measurement.

## Verification

- `pnpm run test` (the full unit suite, AOT build included): exit 0, 1620
  files, 28769 tests passed, 17 skipped. The new coverage spec (127 tests),
  `zone-night-observation.spec.ts` (3) and `zone-scene-night.spec.ts` (6)
  are among them, and were also run with `test:dir` while iterating.
- `pnpm run typecheck`: exit 0, all five projects, so `e2e/tsconfig.json`
  type-checks the new e2e test.
- `pnpm run lint`: exit 0 (only the existing `no-fixed-type` warnings),
  spelling guard and import-cycle check included. `pnpm run lint:spelling`
  again after this note: clean.
- Not run: Playwright (the new e2e test) and `capture-friend-areas.cjs`.
  A fleet job cannot launch a browser. `node --check` passes on the script.
- Fresh worktree setup: `pnpm exec turbo run build --force` for
  `@singularity/contracts`, `pmd-contracts` and `pmd-capture`, plus `pnpm run
  generate:contracts` at the root (the replayed turbo cache failed the
  freshness check).
