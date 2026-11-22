# pmd-online: water Friend Areas at night: masks, lights, lamps and mood (parent #4613)

The seven pond, lake, river and marsh Friend Areas now carry a night: an
authored `mood`, placed `lamps` in every one, and `lights` where the painting
has its own glows. The four areas that already had water keep their water
regions exactly as they were. Tadpole Pond, Mystic Lake and Poison Swamp get
their first sidecars, traced with `water-proposal.ts`.

## What changed

| File | Change |
|---|---|
| `public/zone-ambience/turtleshell-pond.json`, `waterfall-lake.json`, `rub-a-dub-river.json`, `peanut-swamp.json` | `lamps` and `mood` added at the end of each file (Peanut Swamp also gets `lights`). The `water` arrays are untouched, and the spec pins each one by hash |
| **new** `public/zone-ambience/tadpole-pond.json`, `mystic-lake.json`, `poison-swamp.json` | Still water traced from the native painting, plus `lamps`, `mood` and (Mystic Lake, Poison Swamp) `lights` |
| `features/town/scenes/district/ambience/authoring/water-proposal.ts` | New `fitPx` option: Douglas-Peucker on every ring, kept only when every pixel center the fitted region covers is selected water in the un-eroded window. Otherwise it falls back to `simplifyPx` |
| `.../authoring/water-proposal.spec.ts` | Three `fitPx` tests: fewer vertices and still inside the water, refused when it would cover land, off at zero and rejects a bad value |
| **new** `features/town/scenes/zone/zone-night-real-zones.spec.ts` | 67 tests over the seven areas (below) |
| `shared/lib/zone-ambience/zone-ambience-contract.spec.ts` | The shipped-sidecar count goes from 12 to 15 |
| **new** `src/testing/fixtures/zone-tadpole-pond-obstacles.json`, `zone-mystic-lake-obstacles.json` | Emitted with `pnpm run emit:map-obstacles` from the shipped maps. The other five areas' fixtures were already up to date (re-emitting them changed nothing) |
| `docs/design/61-zone-ambience.md` | The `fitPx` authoring note (plus the eight-region and atlas-width limits), and a section with the seven-area table |

### The spec (`zone-night-real-zones.spec.ts`)

For each area, against its painting (sha256 and size checked against the zone
manifest) and its map's committed collision fixture:

- **Strict parse equals the input** (`toStrictEqual`). The authored mood is
  what `zoneMoodFor` reads.
- **At least one night light source**, and at least one lamp.
- **Water:** the four shipped arrays are unchanged (sha256 of the file's own
  `water`). The three new ones are held against painted water, as
  `zone-water-real-zones.spec.ts` does it: owned land under a measured floor,
  almost nothing outside the traced color window, a coverage floor, and a
  mount on the real `WaterRenderer` inside the visit budget with no issues.
- **Every lamp sheet is a key of `src/testing/fixtures/objects-manifest.json`.**
- **Lamps and lights stay inside the painting and off the exits:** the lamp's
  drawn art, footprint and lit point are on the painting and 8 px clear of
  every exit. Its base is off animated water and at least 24 px from every
  station. Every light point is on the painting and clear of every exit.
- **Reach is unchanged**, for every roster body: with the footprints
  `ZoneLamps` would stand up (a foot on walkable ground gets one, a foot on a
  collider does not), the only cells lost are the ones a footprint covers.
  The spawn, every reachable station and every exit stay reachable.

## Behavior (decided)

- **Moods:** Turtleshell Pond, Rub-a-Dub River and Peanut Swamp are
  temperate. Waterfall Lake and Tadpole Pond are forest, because each sits in
  a wood. Mystic Lake is underwater: its whole floor is the lake bed the
  walker crosses, under hanging weed and coral. Poison Swamp is eerie. Peanut
  Swamp's swamp tag would infer eerie, but its painting is a bright pastel
  meadow marsh, so it is authored temperate.
- **Lamp art** (every sheet is in the manifest, so no new art is required):
  `Garden_Lantern_Post` on the grass and paths of Turtleshell Pond (3: the
  west bridge head and both sides of the sign), Rub-a-Dub River (2, south
  bank) and Tadpole Pond (2, flanking the path in). `Lantern_Stone` on
  Waterfall Lake's two ledges beside the falls and on Peanut Swamp's meadow
  (2 each). `Crystal_Glow_Shroom` on Mystic Lake's coral at the gate (2) and
  around Poison Swamp's arrival, its central pool and its sign (4).
- **Lights from the painting:** Mystic Lake's 20 painted white orbs (pale
  cyan, `pulse`, radius 22), Peanut Swamp's 7 glowing cattail clusters (warm
  yellow, `pulse`, radius 26) and a faint magenta `pulse` over each of Poison
  Swamp's five pools (strength 0.35). The other four areas have no painted
  glow, so their lamps carry the night.
- **The new water is conservative and capped at eight regions.** Each water
  region bakes its own atlas, and a visit allows eight textures, so a sidecar
  can ship eight regions at most, each under about 250 px wide (16 frames
  within `maxAtlasDimension`). The trace keeps about 3 px of eroded margin
  along curved shores and drops slivers under the cap. It covers 72% of
  Tadpole Pond's painted water, 73% of Mystic Lake's and 92% of Poison
  Swamp's, with no land except Tadpole's smallest lily specks (0.3%: the 80 px
  speck fill read them as water).
- **`fitPx` is new.** The existing `simplifyPx` only removes convex corners,
  so a curved shore kept its staircase and the lakes came out at 700 or more
  vertices against the 512 cap. The fit is safe by construction: it is
  checked pixel by pixel against the un-eroded selection, and falls back
  otherwise.
- **Poison Swamp's pools are traced as still water.** The renderer animates
  the painting's own magenta, so they shimmer as a poison pool, not as
  blue water.

### How the new water was traced (reproducible)

`proposeWater` on the decoded painting, one call per `region` rect (each
grown by 4 px, so neighboring tiles overlap and leave no still seam), with
enclosed non-water specks under 80 px first filled with the surrounding water
color. For each tile, erosion 0-5 × `fitPx` 0-5 (plus `simplifyPx` 2-8) was
searched for the fewest vertices that keep 80-97% of the tile's best area in
one region. Windows:

- Tadpole Pond: hue 155-175, s ≥ 0.6, l 0.35-0.75. Tiles: the north pool,
  the west and east pools, and the lake in two halves split at x = 252.
- Mystic Lake: hue 182-206, s ≥ 0.85, l 0.2-0.55. A 4 × 2 grid
  (x 0/120/240/360/481, y 40/190/336).
- Poison Swamp: hue 272-300, s ≥ 0.3, l 0.35-0.78. One rect a pool.

## Art the operator must generate

**None is required.** Every lamp uses a sheet the objects manifest already
has, and `ZoneLamps` reports a missing sheet rather than drawing a
placeholder. These would fit better than today's stand-ins, if wanted later:

- A lily-pad or floating lantern (24 × ~30, single frame, `objects/`), for
  Tadpole Pond's lily pads and Turtleshell Pond's water.
- A swamp toadstool lamp in Poison Swamp's palette (violet cap, teal stem),
  to replace the generic `Crystal_Glow_Shroom` there.
- A coral or anemone glow for Mystic Lake (underwater, pale cyan).
- A log-post or cattail lantern for Peanut Swamp's meadow.

## Rebase on main (PR 1751)

Rebased on `origin/main` after the other Friend Area family PRs (#1741-#1748)
merged. Three files conflicted:

- `water-proposal.ts`: main split the ring tracing out into `traceMaskRings`
  and `ringArea`, shared with the new lava proposal. Main's version is kept
  whole, and `fitPx` (its option, `fitChain`/`fitRing`/`coversOnly`, the
  un-eroded selection and the fitted branch) is added on top of it. `inside`
  now takes a readonly ring.
- `zone-ambience-contract.spec.ts`: main replaced the sidecar count with a
  contained list. That list is kept, with `tadpole-pond`, `mystic-lake` and
  `poison-swamp` added.
- `docs/design/61-zone-ambience.md`: both sides only added sections. Main's
  come first, then this one.

## Repair after the publish check (job #6720)

The runner refused to publish because `pnpm run typecheck` exited 2 on the
branch. Main's cave, ruin and glacier PR (25af6a9fe) had moved
`colliderCovers` and `zoneLampFootprint` out of `zone-lamps.ts` into
`zone-lamp-footprint.ts`. `zone-lamps.ts` still imports them, but no longer
exports them, and `zone-night-real-zones.spec.ts` imported them from there.
After a rebase on that main, the spec now imports them from
`zone-lamp-footprint.ts`, as the sibling family specs do. Nothing else
changed.

## Verification

All on the rebased branch:

- `pnpm run typecheck`: exit 0, all five projects. The cold run died at the
  script's 4 GiB heap (exit 134), so it ran with
  `NODE_OPTIONS=--max-old-space-size=6144`, which the script's own flag
  yields to.
- `pnpm run lint`: exit 0 (143 warnings, all the existing `no-fixed-type`
  ones). That includes the spelling guard and the import-cycle check.
- `pnpm run test:dir` over `features/town/scenes`, `shared/lib/zone-ambience`
  and `core/scenes/district-kit`: 144 files and 3092 tests passed, main's new
  family specs among them.
- `pnpm run test` (full suite): exit 0, 1617 files passed after the repair rebase, on one worker (the memory cap).
- No e2e: a fleet job cannot run Playwright. Everything here is a data and
  geometry fact the unit spec proves on the real painting and map.

## Follow-ups

- Look at the seven areas at night in a browser to tune the light radii,
  strengths and lamp colors.
- Camp residents are placed from the map's colliders only
  (`campGroundOf`), so a resident can be stood on a lamp's footprint.
  Passing the lamp footprints into the camp ground would fix it.
- Mystic Lake's and Tadpole Pond's water covers about 72% of the painted
  water. A ninth texture, or one atlas shared by several regions, would let
  the margins and the dropped slivers animate too.
