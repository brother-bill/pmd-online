# pmd-online: Friend Areas, seas: water, glow lights and mood (parent #4613)

New ambience sidecars for the six sea Friend Areas. No renderer changed. The
`sea` biome's bubbles and caustics are the biome code's, unchanged. No sidecar
carries `biome`, so the registry group (Southern Sea, Northern Sea) still picks
the `sea` effect.

## What changed

| File | Change |
|---|---|
| **new** `public/zone-ambience/treasure-sea.json` | `coastal`. Three still water regions over the open water round the wreck (`open-water-west`, `-north`, `-east`), and two `Beach_Shell_Lamp.None` lamps on the sand |
| **new** `public/zone-ambience/bountiful-sea.json` | `coastal`, no water, two shell lamps at the foot of the middle shell house's stairs |
| **new** `public/zone-ambience/serene-sea.json` | `coastal`, no water, two shell lamps at the temple stairs, and four painted lights (the two pale coral beds, the two anemones) |
| **new** `public/zone-ambience/deep-sea-floor.json` | `underwater`, no water, 17 lights: the glowing flower, ten star-flowers, six curls |
| **new** `public/zone-ambience/deep-sea-current.json` | `underwater`, no water, 7 lights: the pedestal, the four painted lamps (steady), the two corner current bands |
| **new** `public/zone-ambience/seafloor-cave.json` | `underwater`, no water, 15 crystal lights |
| **new** `features/town/scenes/zone/zone-sea-ambience.spec.ts` | Per area: the painting's SHA-256 and size against the reference manifest, the registry row, a strict parse equal to the file, the mood (`zoneMoodFor`), no `biome` with `selectBiome` still `sea` (bubbles and caustics), at least one night light source, every light on painted glow, every lamp sheet in the objects manifest fixture with its whole art on the painting and clear of the stations and the road home, and reach for the three roster bodies with the lamps' footprints standing. Treasure Sea: every owned pixel is the open-water palette, 70%+ of that palette covered, the wreck, masts, sand, barrels and coral dry, no walker body over water, and water plus the sea biome mounted inside one visit budget |
| `shared/lib/zone-ambience/zone-ambience-contract.spec.ts` | The "twelve shipped sidecars" count became "the twelve are still there" (`arrayContaining`), so new sidecars do not break it. Each file is still parsed and round-tripped by the case below it |
| `docs/design/61-zone-ambience.md` | New section "The sea Friend Areas" |

## Behavior (decided)

- **Only Treasure Sea shows a water surface.** Its open water (rgb 96,216,248)
  around the wreck is the "open water above the seabed" that the reviewed
  collision already holds solid (`home-zones-sea.md`), so no walker stands
  over it. Bountiful Sea's lagoons and Serene Sea's hollows are seabed in
  shade, walked on (the same review), so they get no water. The deep floors
  are all under the sea, so they get none either.
- **Treasure Sea's water was traced from the painting**, not drawn by eye:
  an exact open-water color mask at 4 px cells, then a greedy vertex pass
  that only adds a triangle when every pixel in it is open water, and only
  drops one of at most 24 px. Purity 100%, about 75% coverage, 54, 7 and 55
  vertices. The masts are not cut out as holes. The regions stop short of
  them, which keeps it to three textures. With the sea biome's two, the visit
  holds five of eight.
- **Caustics now draw over Treasure Sea's open water.** That is the sea
  biome's existing rule (a surface over the sidecar's water). Its code was not
  touched.
- **Light placement rule:** a light sits where the brightest pixel within
  8 px is in its painting's brightest 3% (p97 luma). Pulse for
  bioluminescence, steady for Deep-Sea Current's four painted lamps.
- **Lamps only on the coastal seas.** The deep floors are lit by their own
  painted glow, as the ticket allows. Shell lamps are warm (`#ffd890`),
  radius 56, lit 28 px above the foot. Five of the six feet are on walkable
  ground and get `ZoneLamps`' footprint. The spec proves the walk from the
  spawn into the road home still works and that no cell is lost except next to
  a footprint.
- Lamps stay at least `walkUpPromptRadiusPx` from every map station (spawn,
  house, sign), even though a zone visit draws no house: the same maps were
  home grounds once.

## Art the operator must generate

Nothing is required: every sheet the sidecars name (`Beach_Shell_Lamp.None`)
is in the objects manifest fixture. Nice to have, none of it blocking:

1. **A seabed lamp prop** for the coastal seas, in place of the beach shell
   lamp: for example a glowing coral or pearl lantern (`objects/`, one
   frame, about 24×36, transparent background). Swap the `sheet` in three
   sidecars when it lands.
2. **A bioluminescent prop for the deep floors** (`Crystal_*`-style, but
   blue or green and sea-like), if the owner wants placed lamps there as well
   as the painted glow.
3. **Seafloor Cave (glowing)**, which stays excluded (`home-zones-sea.md`).
   If it is ever offered, it needs its own sidecar. These lights carry over.

## Verification

- `pnpm run lint`: exit 0 (143 existing `no-fixed-type` warnings).
- `pnpm run typecheck`: exit 0.
- `pnpm run test:dir` over the zone scenes, zone-ambience and the district
  ambience: 25 files, 530 tests green. The new spec has 55 tests.
- Planted faults: a star-flower light moved to dark seabed, and a Bountiful
  lamp moved onto the road home. Both failed the spec (glow, station
  distance, reach for all three bodies), and both were reverted.
- `pnpm run test`: 1605 files, 27,769 passed, 17 skipped and 6 failed, in 5
  files. None of them imports anything this change touched:
  - Five were timeouts on a loaded box: `colosseum-army-receipt`,
    `zone-registry` (the Explorers allowlist), `wardrobe-dialog` and two in
    `story-script-reader`.
  - The sixth was `zone-night.spec.ts`'s lava earcut spy. That spy is bound
    by whichever spec first loads `LightMapLayer` in a worker
    (`friend-area-zone-lamps.md`). The new spec never imports it (its graph
    is the water and biome renderers, `zone-lamps` and `zone-mood`), but it
    does change which files share a worker.

  All five files pass when run on their own
  (`pnpm run test:dir <the five files>`: 84 tests green). If the zone-night
  one recurs on CI, the fix belongs to that spec's ordering hazard, not to
  these sidecars.
- No e2e: a fleet job cannot run Playwright.
