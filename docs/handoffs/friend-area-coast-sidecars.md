# pmd-online: beach and isle Friend Areas get water, lamps and a mood (parent #4613)

Six new sidecars in `public/zone-ambience/`: Shallow Beach, Ice Floe Beach,
Legendary Island, Southern Island, Final Island and Enclosed Island. Each has its
surf and sea traced as water regions, with foam where the water meets painted
ground. Each has placed lamps for the night and a mood: `coastal`, or `alpine`
for Ice Floe Beach. Legendary Island's crater is also traced as a lava pool. No
code changed outside specs. `ZoneScene` already fetches
`zone-ambience/<slug>.json` for every Friend Area, and `ZoneNight` / `ZoneLamps`
already draw `mood`, `lava` and `lamps`.

The previews are offline composites, not game captures: water regions tinted
blue, lamp sprites from the CDN drawn at their feet.
`friend-area-coast-<slug>.png` for each of the six.

## What changed

| File | Change |
|---|---|
| **new** `public/zone-ambience/{shallow-beach,ice-floe-beach,legendary-island,southern-island,final-island,enclosed-island}.json` | The six sidecars (table in doc 61, "The beach and isle sidecars") |
| **new** `src/app/features/town/scenes/zone/zone-coast-real-zones.spec.ts` | 90 tests, 15 per area. See Verification |
| **new** `src/testing/zone-water-mount.ts` | `mountedWaterDiagnostics(spec, image)`: the shipped `WaterRenderer` over decoded art with a stand-in scene (the same stand-in `zone-water-real-zones.spec.ts` carries inline; that spec is untouched) |
| `src/app/shared/lib/zone-ambience/zone-ambience-contract.spec.ts` | "Ships the twelve" becomes the twelve by name (`arrayContaining`), plus a test for the six coastal ones (lamps and mood). Every file in the folder still round-trips strictly |
| `docs/design/61-zone-ambience.md` | New section "The beach and isle sidecars": the table, what the spec holds, the atlas-width and foam rules, how they were traced |
| `docs/handoffs/friend-area-coast-*.png` | The six previews |

## Behavior (decided)

- **Final Island has no water.** Its painting is a floating island over a
  transparent void (63,705 fully transparent px), not sea. `water` is `[]`, and the
  spec asserts there is no painted water to own. Its mood is `coastal`, as the
  ticket asks and as its `island` tag already infers, though nothing on the art
  is coast. `alpine` (the `sky` row) would suit a sky island; that is a
  one-word change if the owner prefers it.
- **The mood is authored on all six,** even where the tag already infers it
  (`beach` and `island` are `coastal`), so the night does not move if a tag
  does. On Ice Floe Beach it overrides the `beach` tag with `alpine`.
- **Legendary Island's water is the horizon band and the cove under the bridge.**
  The sky and the cove are the same blue (0,159,247). The cove is read by place
  (y >= 200, where the bridge casts a shadow onto it), never by color alone.
  The horizon is distant, so it does not foam. The cove meets the cliff feet and
  does.
- **Legendary Island's crater is a lava `pool`** (`pulse` 3 s, `glow` 0.8), so
  the night keeps it full-bright and adds its light. Painted lava only (red over
  green and blue by 80 or more); the warm glow ring on the rock is left alone.
- **Lamps use only sheets the manifest already carries:** `Beach_Tiki_Torch`,
  `Beach_Shell_Lamp`, `Campfire` (resolves to `Campfire.Flip`), `Crystal_Lamp`
  for the ice, and `Lantern_Stone` at Legendary Island's two shrines and its stair
  head. A stone lantern reads as part of the ruins, where tiki torches did not.
  Light offsets were measured on the sprites: tiki flame -34, shell -24, stone
  window -17, campfire and crystal -12.
- **Foam is decided per region, and only where every shore pixel is within the
  foam width plus the traced margin of painted ground.** No foam on the open
  sea of Shallow Beach or Southern Island: their edges run under palm canopies,
  and foam there would outline the leaves. No foam on Southern Island's two
  offshore shallow banks: they meet no land, so they ride with the sea region.
- **Surf is `flowing` landward only on Shallow Beach** (`(0,-1)` at 6 px/s on the
  south beach, `(0,1)` at 5 px/s in the three rock inlets), where the beach is
  a straight front. A ring of shallows round an island has no single landward
  direction, so it is `still` with foam.
- **Every lamp stands off the walk or at its edge.** Each foot is on dry,
  opaque art. A footprint on open ground (as `ZoneLamps` stands one up) leaves
  every station and the square exit as reachable as before, for the largest,
  smallest and widest roster walkers. That check moved Southern Island's beach
  torch onto the sandbar, because it had cut the walk to the `pond` point. Each
  lamp is within the walk-up radius (56 px) of somewhere the walker can stand.
- **No biome override.** The beach and island tags infer no particles, as
  before.

## Art the operator must generate

Nothing here is blocked: every lamp draws from an existing sheet. These would
make the night read right.

1. **A lit campfire**, `Campfire_Lit.None` (32×32, one frame, or a flame loop if
   the lamp renderer learns to animate). `Campfire.Flip` is a cold stone ring
   with no flame drawn, so on Ice Floe Beach and Final Island the fire is only in
   the light map. Swap: change both `campfire` lamps' `sheet`, then
   `pnpm run emit:objects-manifest` so the fixture carries it.
2. **A standing ice lantern for Ice Floe Beach**, `Ice_Lantern.None` (about
   24×40: a post of clear ice with a cold blue-white light, bottom-center foot).
   `Crystal_Lamp.None` is a 24×24 tabletop crystal, and its two sit low on the
   floes. Swap the `crystal-*` lamps' `sheet`, and set `lightOffset.y` to the new
   light's height.
3. *(Optional)* **A sea or harbor lantern** for Enclosed Island's causeway
   (something on a post at about 24×40), in place of the two shell lamps, which
   are beach furniture on a basalt causeway.

## Verification

- `pnpm run test:dir src/app/features/town/scenes/zone/zone-coast-real-zones.spec.ts`:
  90 passed. Per area: the painting's SHA-256 and size, and the registry row. A
  strict parse `toStrictEqual` to the file. The mood, also through
  `zoneMoodFor`. Water owning no painted ground, specks under 1% of what it owns,
  and coverage of painted water above 0.85, 0.85, 0.74, 0.90 and 0.95 (Shallow
  Beach, Ice Floe Beach, Legendary Island, Southern Island, Enclosed Island;
  measured 0.86, 0.86, 0.75, 0.92 and 0.96, the rest being the 2 to 4 px traced
  margin off every shore). The exact foam set, with every foam pixel near
  ground. The real `WaterRenderer` mounting every region with no issues inside
  `maxTextures` and the byte budget. Lava owning only painted lava (above 0.75).
  Lamp sheets in `objects-manifest.json`, one frame each. Lamp feet and
  footprints off every mask. The fixture equal to the map's colliders. The
  reach and no-water-underfoot checks for three roster bodies.
- That spec failed on each real fault while the sidecars were being authored:
  a torch foot in the surf, a lamp cutting a route, `Atlas limit` on regions
  wider than 254 px, foam in open water at a simplified edge sliver, and a
  foaming bank with no shore.
- `pnpm run test:dir` over `shared/lib/zone-ambience`, `features/town/scenes/zone`
  and `core/scenes/district-kit/ambience`: 25 files, 566 passed.
- `pnpm run lint`: exit 0 (0 errors, the 143 existing `no-fixed-type` warnings).
  `pnpm run typecheck`: exit 0. `pnpm run lint:spelling`: exit 0.
- `pnpm run test` (one worker, memory-capped): 1604 of 1605 files, 27,810
  passed, 17 skipped, **1 failed**: `zone-night.spec.ts` "keeps lava lit at
  night", its earcut spy called 0 times. That is the chunk-order fault the
  lamps handoff recorded: the spy is bound by whichever spec first loads the
  light-map chunk, and this spec's run-time import of `zone-lamps` moved it. The
  coast spec now imports nothing from `zone-lamps` or `district-props` at run
  time. It restates their four small rules, and `zone-lamps.spec.ts` pins the
  real ones. After that change `test:dir src/app/features/town/scenes/zone`
  passed (15 files, 208 tests), and lint and typecheck passed again. **The full
  suite was not re-run after the fix** (it takes over ten minutes here, and the
  job's time ran out), so the batch's full run is the confirmation.
- Follow-up worth a ticket: `zone-night.spec.ts`'s lava test depends on chunk
  order. A spec elsewhere importing the lighting chunk can fail it, as it did
  twice now.
- No e2e: a fleet job cannot run Playwright. Nothing here was seen in a browser.
  The previews are composites.
