# pmd-online: cave, ruin and glacier Friend Areas get lights, lamps and mood (parent #4613)

Ten new sidecars under `public/zone-ambience/`. Each one carries a `mood`, the
glows painted into the art as `lights`, lamps from the objects manifest, and
water or ice where the art paints it. Nothing in the renderer changed. The
ZoneNight and ZoneLamps work already on `main` reads these files as they are.

## What changed

| File | Change |
|---|---|
| **new** `public/zone-ambience/echo-cave.json` | underground; the ring glow and four stalactite tips; two `Crystal_Lamp`s on the floor's back rim; four still pools (`arm-pool-*`, `crevice-pool-*`) |
| **new** `public/zone-ambience/dragon-cave.json` | underground; the skylight and the emerald floor; two `Crafted_Iron_Lantern`s at the floor's back |
| **new** `public/zone-ambience/boulder-cave.json` | underground; three yellow floor pools and ten crystal tips; two `Crafted_Iron_Lantern`s on the dais corners |
| **new** `public/zone-ambience/cryptic-cave.json` | underground; the pedestal crystal, six crystal tips and four sparkles; one `Crystal_Lamp` at the slab's edge (on the crystal rock, so no footprint) |
| **new** `public/zone-ambience/decrepit-lab.json` | eerie; the two lightning tanks (`flame` flicker), the red dome and its lamp, seven wall screens; two `Tech_Lava_Lamp`s on the benches |
| **new** `public/zone-ambience/power-plant.json` | underground; the turbine ring, two gauges and the cable's spark; two `Crafted_Iron_Lantern`s along the west wall |
| **new** `public/zone-ambience/ancient-ruins.json` | underground; the light shaft and both sealed doors; two `Lantern_Stone`s at the walkway's north corners |
| **new** `public/zone-ambience/aged-chamber-an.json` | eerie; the green floor glyph, its two arms and the wall glyph; two `Spooky_Candelabra`s on the dais |
| **new** `public/zone-ambience/aged-chamber-o.json` | eerie; the violet floor glyph, its stem and the wall glyph; two `Spooky_Ghost_Lamp`s on the dais |
| **new** `public/zone-ambience/frigid-cavern.json` | underground; the inlaid snowflake and six painted glints; two `Crystal_Lamp`s beside the disc; the disc as an `ice-disc` still region at opacity 0.18 |
| **new** `features/town/scenes/zone/zone-ambience-caves-ruins-glacier.spec.ts` | Every painting checked against its manifest SHA-256 and size. Strict parse equal to the file; the authored mood is what `zoneMoodFor` answers; at least one light; each light over its painted color. Each lamp is on single-frame art in `objects-manifest.json`, whole on the painting, with its head inside its art, and its footprint off water. Reach: for the roster's three bodies, every exit is still walked into and no ground the spawn reached is cut off. Echo Cave's pools own pool pixels (purity over 98%, coverage 89%). The frozen disc covers the snowflake and stops inside the rim. Both mount within the visit budget |
| **new** `features/town/scenes/zone/zone-lamp-footprint.ts` | `colliderCovers` and `zoneLampFootprint`, moved out of `zone-lamps.ts` (which imports them) |
| **new** `features/town/scenes/district/object-sheet.ts` | `objectSheetFor`, moved out of `district-props.ts`; its six importers import it from here |
| `shared/lib/zone-ambience/zone-ambience-contract.spec.ts` | The shipped-file test checks that the original twelve are still present, not that there are exactly twelve |
| `docs/design/61-zone-ambience.md` | New section "Caves, ruins and glacier sidecars" |

## Behavior (decided)

- **Which ten:** the registry's Friend Areas in the Caves, Ruins, Relics and
  Glacier groups. The spec's first test pins that list, so a new area in those
  groups fails until it gets a sidecar.
- **Mood is authored in all ten**, eerie for the two chambers and Decrepit
  Lab, underground for the rest. Power Plant and Ancient Ruins would infer
  eerie from `ruins`, and Frigid Cavern alpine from `ice`.
- **Ice is a `still` region with a low `opacity` (0.18)**, a faint sheen over
  the frozen disc. The contract has no ice kind, and adding one is a contract
  change this ticket does not need. The disc is walkable floor, so unlike lake
  water the spec does not keep walkers off it.
- **Echo Cave's black channel behind the floor is not water here.** Only its
  teal pools are traced. The dark band carries a few ripple marks but no color
  a mask can separate from the chasm.
- **A light's honesty check:** within half its radius, some pixel is within 64
  RGB distance of the light's color (worst today: 58.8, Power Plant's spark).
  Moving a light 60 px off its glow fails it (tried on Echo Cave).
- **Lamps stand clear of every road.** Power Plant's second lantern first stood
  at the floor's south-west corner. It sealed that corner off from the spawn
  for all three bodies, so it moved to the west wall. Decrepit Lab's lamps and
  Cryptic Cave's crystal stand on colliders, as `ZoneLamps` allows.
- **East lanterns are not mirrored.** `Crafted_Iron_Lantern` hangs to the right
  on both sides, because `ZoneLamps` draws no flip and the manifest has no
  `.Flip` for it (see the art list).
- **Lamp geometry and `objectSheetFor` got modules of their own.** The first
  full run failed `zone-night.spec.ts`'s lava test: its earcut spy saw no call.
  The new spec had imported `zone-lamps.ts` and `district-props.ts` at run
  time, and both pull in the district lighting chunk. That moved
  `LightMapLayer`'s chunk, the same hazard the lamps handoff reports. The spec
  now imports only the two light modules.
- **No `biome` override.** Particles stay as the tags infer them: snow in
  Frigid Cavern, none in the other nine.

## Art the operator must generate

Nothing here waits on art: every lamp sheet is already in the objects
manifest. These are the pieces that would replace a stand-in:

1. **`Crafted_Iron_Lantern.Flip`**, the post with its lantern hanging left, for
   the east-side posts in Dragon Cave and Boulder Cave. It also needs `ZoneLamps`
   to pick the mirrored sheet, or a sidecar `sheet` naming it.
2. **A frozen-surface sheen sheet** (a slow glint sweep over ice, native px)
   for Frigid Cavern's disc. The still-water shimmer at opacity 0.18 stands in
   for it, and an ice region kind in the contract would go with it.
3. **An electric arc overlay** for Decrepit Lab's two lightning tanks (an
   animated crackle inside the glass). Today a `flame`-flicker light stands in.
4. **Emissive glyph masks** for the two Aged Chambers' floor and wall glyphs
   (the glyph's own pixels as a glow layer), so the glyph itself shines at night
   instead of a radial light over it.
5. **A wall-mounted cave sconce or crystal** (art that hangs on a rock face),
   so cave lamps can light walls without standing on the floor.
6. **Indicator lamps for Power Plant's four generators** (small blinking
   lights on their panels). The painting has none to light today.

## Verification

- Fresh worktree setup: `pnpm run generate:contracts` and `pnpm exec turbo run
  build --filter=@singularity/pmd-contracts --filter=@singularity/pmd-capture`
  from the superproject root, before the first scoped run.
- `pnpm run test:dir` over `shared/lib/zone-ambience`, `features/town/scenes/zone`,
  `features/town/scenes/district` and `core/scenes/district-kit`: 80 files,
  1,689 tests, all green.
- The new spec: 87 tests green. Two mutations fail it as they should (a light
  moved 60 px off its glow, and a lamp put in the middle of Cryptic Cave's
  walkway).
- `pnpm run lint` and `pnpm run typecheck`: exit 0 (143 existing
  `no-fixed-type` warnings).
- `pnpm run test`, first run: 1,605 files, 27,809 passed, 2 failed. One was
  `zone-night`'s earcut spy (fixed above). The other was `camp-layout.spec.ts`'s
  beau-plains case, a 5 s timeout on a test that took 43 s on the loaded box.
  It reads no sidecar. Second run, after the module split: exit 0, 1,605
  files, 27,811 passed, 17 skipped.
- No e2e: a fleet job cannot run Playwright, and the night these files feed is
  covered by `zone-night.spec.ts`, `zone-lamps.spec.ts` and
  `zone-scene-night.spec.ts`.

## Merge with main (job 6719)

- Main's four zone sidecar specs (plains, sea, forest, mountains and sky)
  imported `colliderCovers` and `zoneLampFootprint` from `zone-lamps.ts`, and
  `objectSheetFor` from `district-props.ts`. They import them from
  `zone-lamp-footprint.ts` and `object-sheet.ts` now, with no re-exports. The
  plains spec's restated footprint copy is gone: the real module loads no
  Phaser, so its reason for the copy no longer holds. It still restates
  `zoneLampLights`, which lives beside `ZoneLamps`.
- `pnpm run typecheck` and `pnpm run lint`: exit 0. `test:dir` over the zone,
  district, hub-world and zone-ambience folders: 119 files, 2,565 tests green.
- `pnpm run test`: 1,614 files, 28,447 passed, 1 failed:
  `camp-3d-chunk.spec.ts`, whose gzip measure is 179,206 B against a
  179,200 B budget. It is main's, not this branch's. With this branch's
  `src/` changes taken back to main's merge parent (306163cd1), the spec
  measures the same 179,206 B, and the camp chunk cannot import `town/`
  (feature order).
