# pmd-online: forest Friend Areas get lights, lamps and a mood (parent #4613)

Nine new sidecars in `public/zone-ambience/`, one per forest Friend Area:
`healing-forest`, `mushroom-forest`, `transform-forest`, `secretive-forest`,
`jungle`, `mist-rise-forest`, `flyaway-forest`, `overgrown-forest` and
`energetic-forest`. That is every registry row with the `forest` tag and kind
`friend-area`, and the spec fails if one is added without a sidecar. No
runtime code changed: `ZoneScene` already fetches `zone-ambience/<slug>.json`,
and `ZoneNight` / `ZoneLamps` (#1729, #1735) draw what these files say.

## What each sidecar has

| zone | water (still) | lamps | painted `lights` |
|---|---|---|---|
| healing-forest | 4 pools (NW, NE, SW, SE) | 2 Lantern_Stone, 1 Lantern_Paper | none |
| mushroom-forest | none painted | 3 Crystal_Glow_Shroom, 1 Lantern_Paper | the two teal caps beside the giant mushroom |
| transform-forest | none painted | 2 Lantern_Stone, 1 Cottage_Acorn_Lamp | the four white sprouts in the roots |
| secretive-forest | none (the blue is lit ground) | 3 Crystal_Glow_Shroom | the two glowing stumps, the clearing's glow, the great web |
| jungle | root pool, in 3 reaches | 2 Beach_Tiki_Torch, 1 Lantern_Paper | none |
| mist-rise-forest | 2 ponds | 2 Lantern_Stone | the two glowing mounds, the embers on the great stump |
| flyaway-forest | none (the blue is sky) | 3 Lantern_Paper | none |
| overgrown-forest | none painted | 2 Lantern_Stone, 1 Lantern_Paper | none |
| energetic-forest | none painted | 2 Cottage_Acorn_Lamp, 1 Lantern_Paper | none |

Every sidecar has `mood: "forest"` and no `biome`. Review images, one per zone,
are in `forest-zone-night/<slug>-review.png`, drawn at 2x. Red hatch marks
collision and yellow hatch ground the arrival cannot reach. The cyan outline is
the water. Orange dots are lamp feet, small yellow dots the flame (foot +
`lightOffset`), and the orange circle the lamp's radius. Yellow circles are
painted lights, magenta dots stations, the white square the arrival and cyan
the exit. `forest-zone-night/lamp-art.png` shows the eight lamp sheets that
were measured, at 6x.

## Spec

`src/app/features/town/scenes/zone/forest-zone-ambience.spec.ts`, 118 tests,
nine zones:

- **SHA-checked paintings:** each painting's SHA-256 and size match
  `docs/reference/zone-paintings/staging/feature/zone/manifest.json`. The
  registry row's image and source match the record too.
- **Strict parse:** the parse `toStrictEqual`s the file. A wrong slug, a wrong
  painting size or an unknown root field each reject the whole file.
  `zoneMoodFor` reads `forest`.
- **Lamp sheets in the manifest fixture:** `objectSheetFor` over
  `objects-manifest.json` resolves each `sheet` to itself. Every sheet is one
  still frame, and the flame (`lightOffset`) is inside the sprite drawn up
  from the foot. The real `ZoneLamps` mounts every lamp on a fake scene over
  that fixture with no issue, lights each at dusk (two lights a lamp) and
  puts each out by day.
- **Placement:** each foot is within 16 px of ground the arrival walks on,
  dry, and at least 32 px from every station, exit and other lamp. Each
  footprint `ZoneLamps` stands up is on the painting and dry.
- **Reach:** for all three roster bodies, flooded with the footprints
  `ZoneLamps` actually added, no ground is sealed off from the arrival. Every
  station and exit keeps the same approach octants, and the arrival can still
  stand.
- **Water** (Healing, Jungle, Mist-Rise): the region ids are as listed and
  every region is still. Over 97% of each region's pixels are in the
  painting's water color window, each region covers over 75% of its pool, and
  no reachable body box touches animated water. The real `WaterRenderer`
  mounts every region inside the visit budget, with a texture left for the
  leaves.

`zone-ambience-contract.spec.ts` now checks that the shipped set contains the
twelve earlier sidecars and these nine, instead of counting exactly twelve, so
the other Friend Area families can add theirs without editing it.

## Behavior (decided)

- **Water is authored off the painting, never invented.** The pipeline:
  - Take the zone's water color window inside a rect per pool, keeping the
    largest piece.
  - Fill specks under 40 px (sparkles and reflections).
  - Remove every pixel a walker's body can cover, so animated water never
    meets the collision map's open ground (this trimmed a small blob off
    each Mist-Rise pond).
  - Erode by 1 px, then Douglas-Peucker at 1.5 px (2 px for Jungle and
    Mist-Rise).

  Jungle's dark water under the roots stays painted. It is mostly roots, and
  tracing it would break the 64-vertex limit for little shimmer. The pool is
  split west, south and east to stay under that limit. Still water keeps the
  shared shimmer alpha: no `opacity`, and no `shoreFoam`.
- **Lamps are only sheets the manifest already has.** The forest look comes
  from `Lantern_Stone` and `Lantern_Paper`, `Crystal_Glow_Shroom` for the two
  glowing-mushroom forests, `Cottage_Acorn_Lamp` for Transform and Energetic,
  and `Beach_Tiki_Torch` as the Jungle's torch. Light colors: stone
  `#ffd890`, paper `#ffb070`, acorn `#ffd27a`, tiki `#ffa040` and glow shroom
  `#8ff0ff`. Radii run 44–64 px.
- **`lightOffset` is measured off the CDN art**, the flame or window's place
  above the foot, not guessed: stone (-1, -19), paper (0, -16), glow shroom
  (0, -14), acorn (0, -10) and tiki (0, -36).
- **Feet on open ground, mostly.** Each gets the footprint `ZoneLamps` decides
  (`BALANCE.zoneNight.lamps.footprint`), and the reach spec floods with those
  exact rects. Four feet are just inside a collider at the clearing's rim
  (Transform's two stone lanterns, Flyaway's two stair lanterns). They stand
  no footprint, and the "within 16 px of the path" rule keeps them in view.
- **Painted glows are `lights`** only where the art clearly paints a light
  source: glowing caps, stumps, mounds, sprouts, embers and the web. Forests
  with no such art get lamps alone.
- **Lamps are a Friend Area visit's only.** Plot home grounds do not fetch the
  sidecar, so the five forest homes are unchanged. The lamps were still kept
  32 px off the `house`, `sign` and `pond` stations.
- **Camp residents** pick spots from the map's colliders before the lamps
  mount, so a resident may stand beside or in front of a lamp. That is the same
  y-sorted overlap any prop has. No change was made for it.

## Art the operator must generate

Nothing here is blocked on art: every sidecar uses sheets the objects manifest
already serves. These would fit the forests better. Each one is an `objects/`
sheet, 24 px wide, one still frame, with its foot on the bottom edge (as the
current lamp sheets are). When one lands, re-measure its `lightOffset` and
switch the sidecar rows named here.

| sheet to generate | what | replaces |
|---|---|---|
| `Lantern_Stone_Mossy.None` (24×30) | the stone lantern overgrown with moss and ivy, lit window in the same place | every `Lantern_Stone` row (Healing, Transform, Mist-Rise, Overgrown) |
| `Forest_Firefly_Jar.None` (24×~28) | a glass jar of fireflies on a short stake, warm yellow-green glow | `Lantern_Paper` in Healing (`paper-south`), Overgrown (`paper-west`) and Energetic (`paper-south`) |
| `Jungle_Bamboo_Torch.None` (24×~42) | a bamboo torch lashed with vine, flame on top (the tiki torch reads as a beach) | Jungle's `tiki-west`, `tiki-east` |
| `Crystal_Glow_Shroom.Violet` (24×27) | the glow shroom in violet and pink, matching Mushroom Forest's palette | Mushroom Forest's `glow-west`, `glow-east`, `glow-log` (color `#d8a0ff`) |
| `Forest_Vine_Lantern.None` (24×~36) | a lantern hanging from a curled vine post | Flyaway's `paper-stair-west`, `paper-stair-east` (a lantern for the tree-top stair) |
| `Cottage_Acorn_Lamp.Small` (16×20, optional) | a smaller acorn lamp for tight clearings | Transform's `acorn-south` |

## Verification

After merging origin/main (#1734, #1739, #1740, #1745, #1746, #1747 plains /
badlands / desert sidecars, #1741 sea sidecars):

- **Merge resolution.** `docs/design/61-zone-ambience.md` keeps both sides:
  main's lava and water-glint sections, then the forest section.
  `zone-ambience-contract.spec.ts` keeps the one "contained, not counted"
  check, now listing the original twelve, the nine forests, the nine plains
  family sidecars and the six seas. On main it was still `toHaveLength(12)`
  over 21 files until #1741.
- `pnpm run lint`: exit 0 (the 143 existing `no-fixed-type` warnings).
- `pnpm run typecheck`: exit 0. It needs `NODE_OPTIONS=--max-old-space-size=6144`
  on a cold worktree, where the script's 4 GiB ran out (exit 134).
- `pnpm run test:dir src/app/features/town/scenes/zone src/app/shared/lib/zone-ambience`:
  634 passed. A mutation check moved Mist-Rise's east lamp into the narrow
  meadow and named a missing sheet: six tests failed (sheet, mount,
  placement, and reach for all three bodies).
- `pnpm run test`, the full suite on the final merge: **1 failed, 28,114
  passed, 17 skipped** (1609 files).
  - The one failure is `camp-3d-chunk.spec.ts`: the camp 3D chunk is 179,206 B
    gzip against `CAMP_3D.maxGzipBytes` 179,200, which that spec also caps
    at 175 KiB. This branch touches no runtime source, so the failure is
    main's (the camp 3D work merged with #1734), not this change's.
  - The zone-night earcut failure from the pre-merge run is gone: #1739 made
    that test independent of which Phaser mock binds the lighting chunk.
- No e2e: a fleet job cannot run Playwright. Seeing the lamps needs a visit
  after dusk in a browser, and no capture was taken. `ZoneScene.nightReport()`
  lists each lamp's state and level on a live visit.
