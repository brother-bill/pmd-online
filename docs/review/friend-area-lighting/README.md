# Friend Area lighting: every area at noon and midnight (parent #4613)

Parent #4613 asks to "check the result on screen... attach the screenshots...
add or update an e2e spec... measure and state fps" for the Friend Areas'
look: the mood-graded night, the lamps, the painted lights, the lava and the
water. This folder holds that check for all 57 areas (`FRIEND_AREA_SLUGS`).

**No screenshots or frame times are in this folder yet.** They are taken by
[`scripts/capture-friend-areas.cjs`](../../../scripts/capture-friend-areas.cjs),
which launches Chromium, and a fleet job cannot run a browser
(`config/fleet-e2e-guard.mjs`). The links in the table below point at the
files the script writes. They resolve once the operator has run it and
committed what it wrote ([Capturing](#capturing)).

## What already proves what

| Claim | Where it is held |
|---|---|
| All 57 areas ship a sidecar that parses strictly against its painting, with an authored mood and at least one night light (a painted light, a lamp or a lava glow); every volcano area has lava; every pond, lake, river, swamp and beach area has water regions | `src/app/features/town/scenes/zone/friend-area-look-coverage.spec.ts` (unit) |
| Each group's sidecars against their decoded paintings: water masks on painted water, lamps on walkable ground and off the exits, reach unchanged | `zone-night-real-zones.spec.ts`, `zone-water-real-zones.spec.ts`, `friend-area-sidecars-plains.spec.ts` and the other per-group specs beside it |
| Every sidecar mounts inside one visit's texture and byte budget, by day and at night, at both qualities | `zone-ambience-budget.spec.ts` |
| In a browser, on the CDN painting and Phaser's real loop: Volcanic Pit at midnight has the volcanic mood's dark ambient, every lava region held full-bright in the light map, every lava glow lit, and reduced motion stills the lava's frames and the glows' levels | `e2e/tests/zone-ambience-proof.spec.ts`, second test, through `__pmdTestApi.zoneNight()` |
| The same file's first test: Rub-a-Dub River's water animates over its painting by day and night, freezes under reduced motion, and releases its atlases on leaving | `e2e/tests/zone-ambience-proof.spec.ts`, first test |

The captures add what no assertion reads: whether each area LOOKS right at
night, on a large desktop and on an upright phone, and how fast it draws.

## Capturing

From `apps/pmd-online/`, outside a fleet job:

```bash
(cd ../.. && pnpm exec turbo run build --filter=@singularity/pmd-capture)
pnpm run e2e:build && pnpm run e2e:serve &
node scripts/capture-friend-areas.cjs            # both sizes, all 57 areas
node scripts/capture-friend-areas.cjs --headed   # the same on this machine's GPU
```

It writes, into this folder:

- `2560x1440/<slug>-noon.jpg` and `-midnight.jpg`: a 2560×1440 desktop at DPR 1.
- `390x844/<slug>-noon.jpg` and `-midnight.jpg`: a 390×844 touch phone at DPR 3,
  in a browser of its own launched with `--force-device-scale-factor=3` (a
  context's `deviceScaleFactor` alone leaves the canvas at CSS px in headless
  Chromium; `ui-scale-probe.spec.ts` measured it).
- `frame-times.json`: per area, size and hour, the requestAnimationFrame
  frame times (p50, p95, max, mean fps, frames over 20 ms, of 240 frames
  after a 30-frame warm-up), the night's own report (mood, ambient, lit
  lights, lava, lamp states) and the ambience's diagnostics (state, issues).
  It also records the browser, the WebGL renderer and the canvas's device
  box, so every number says what it was measured on.
- `frame-times.md`: the frame times as tables by biome, to paste under
  [Frame times](#frame-times).

`--only <slug,slug>` re-takes a few areas, `--sizes desktop` or `--sizes
phone` one size, `--png` lossless shots, `--hud` keeps the DOM HUD (by
default only the canvas shows). A failed area is recorded in the JSON and
the walk goes on.

### What to look for in each pair

- **Noon:** the painting as painted. No tint, no light map, lamps standing
  unlit, water and lava moving.
- **Midnight:** a dark ambient led by the mood's hue (moonlit blue, forest
  teal, red-black in a volcano, muted under ground and under water), never
  a gray wash. Every lamp drawn and lit, with a pool on the ground under it.
  Painted glows lit where the painting has them. Lava at its own color, not
  darkened. The night covers the whole view, with no band of day at an edge.
- **Phone:** the area fills the strip above the control deck, and lamps,
  glows and lava read at that size.

## Frame times

Not measured yet: paste `frame-times.md` here after a capture, with the
machine it ran on. Headless Chromium on a Linux box usually renders with
SwiftShader (software), so its numbers are a floor for that box, not a
phone's: the renderer string in `frame-times.json` says which it was. The
phone fps the parent asks for needs a run on a real phone (or `--headed` on
a machine with a GPU, as the nearest stand-in), and is still owed.

## The areas, by biome

Grouped by each area's registry tag. The lights column is the sidecar's
counts as shipped (painted lights / placed lamps / lava regions, each lava
region a glow); the coverage spec holds every row to at least one.

### plains

| Area | Mood | Night lights (painted / lamps / lava) | Water regions | 2560×1440 | 390×844 DPR 3 |
|---|---|---|---|---|---|
| Beau Plains | temperate | 0 / 3 / 0 | 1 | [noon](2560x1440/beau-plains-noon.jpg) · [midnight](2560x1440/beau-plains-midnight.jpg) | [noon](390x844/beau-plains-noon.jpg) · [midnight](390x844/beau-plains-midnight.jpg) |
| Sky Blue Plains | temperate | 0 / 3 / 0 | 0 | [noon](2560x1440/sky-blue-plains-noon.jpg) · [midnight](2560x1440/sky-blue-plains-midnight.jpg) | [noon](390x844/sky-blue-plains-noon.jpg) · [midnight](390x844/sky-blue-plains-midnight.jpg) |
| Sacred Field | temperate | 0 / 3 / 0 | 0 | [noon](2560x1440/sacred-field-noon.jpg) · [midnight](2560x1440/sacred-field-midnight.jpg) | [noon](390x844/sacred-field-noon.jpg) · [midnight](390x844/sacred-field-midnight.jpg) |
| Safari | temperate | 0 / 3 / 0 | 0 | [noon](2560x1440/safari-noon.jpg) · [midnight](2560x1440/safari-midnight.jpg) | [noon](390x844/safari-noon.jpg) · [midnight](390x844/safari-midnight.jpg) |
| Wild Plains | temperate | 0 / 3 / 0 | 0 | [noon](2560x1440/wild-plains-noon.jpg) · [midnight](2560x1440/wild-plains-midnight.jpg) | [noon](390x844/wild-plains-noon.jpg) · [midnight](390x844/wild-plains-midnight.jpg) |

### badlands

| Area | Mood | Night lights (painted / lamps / lava) | Water regions | 2560×1440 | 390×844 DPR 3 |
|---|---|---|---|---|---|
| Ravaged Field | arid | 0 / 3 / 0 | 0 | [noon](2560x1440/ravaged-field-noon.jpg) · [midnight](2560x1440/ravaged-field-midnight.jpg) | [noon](390x844/ravaged-field-noon.jpg) · [midnight](390x844/ravaged-field-midnight.jpg) |
| Magnetic Quarry | arid | 0 / 2 / 0 | 0 | [noon](2560x1440/magnetic-quarry-noon.jpg) · [midnight](2560x1440/magnetic-quarry-midnight.jpg) | [noon](390x844/magnetic-quarry-noon.jpg) · [midnight](390x844/magnetic-quarry-midnight.jpg) |
| Thunder Meadow | arid | 0 / 3 / 0 | 0 | [noon](2560x1440/thunder-meadow-noon.jpg) · [midnight](2560x1440/thunder-meadow-midnight.jpg) | [noon](390x844/thunder-meadow-noon.jpg) · [midnight](390x844/thunder-meadow-midnight.jpg) |

### pond

| Area | Mood | Night lights (painted / lamps / lava) | Water regions | 2560×1440 | 390×844 DPR 3 |
|---|---|---|---|---|---|
| Turtleshell Pond | temperate | 0 / 3 / 0 | 4 | [noon](2560x1440/turtleshell-pond-noon.jpg) · [midnight](2560x1440/turtleshell-pond-midnight.jpg) | [noon](390x844/turtleshell-pond-noon.jpg) · [midnight](390x844/turtleshell-pond-midnight.jpg) |
| Tadpole Pond | forest | 0 / 2 / 0 | 8 | [noon](2560x1440/tadpole-pond-noon.jpg) · [midnight](2560x1440/tadpole-pond-midnight.jpg) | [noon](390x844/tadpole-pond-noon.jpg) · [midnight](390x844/tadpole-pond-midnight.jpg) |

### forest

| Area | Mood | Night lights (painted / lamps / lava) | Water regions | 2560×1440 | 390×844 DPR 3 |
|---|---|---|---|---|---|
| Healing Forest | forest | 0 / 3 / 0 | 4 | [noon](2560x1440/healing-forest-noon.jpg) · [midnight](2560x1440/healing-forest-midnight.jpg) | [noon](390x844/healing-forest-noon.jpg) · [midnight](390x844/healing-forest-midnight.jpg) |
| Mushroom Forest | forest | 2 / 4 / 0 | 0 | [noon](2560x1440/mushroom-forest-noon.jpg) · [midnight](2560x1440/mushroom-forest-midnight.jpg) | [noon](390x844/mushroom-forest-noon.jpg) · [midnight](390x844/mushroom-forest-midnight.jpg) |
| Transform Forest | forest | 4 / 3 / 0 | 0 | [noon](2560x1440/transform-forest-noon.jpg) · [midnight](2560x1440/transform-forest-midnight.jpg) | [noon](390x844/transform-forest-noon.jpg) · [midnight](390x844/transform-forest-midnight.jpg) |
| Secretive Forest | forest | 4 / 3 / 0 | 0 | [noon](2560x1440/secretive-forest-noon.jpg) · [midnight](2560x1440/secretive-forest-midnight.jpg) | [noon](390x844/secretive-forest-noon.jpg) · [midnight](390x844/secretive-forest-midnight.jpg) |
| Jungle | forest | 0 / 3 / 0 | 3 | [noon](2560x1440/jungle-noon.jpg) · [midnight](2560x1440/jungle-midnight.jpg) | [noon](390x844/jungle-noon.jpg) · [midnight](390x844/jungle-midnight.jpg) |
| Mist-Rise Forest | forest | 3 / 2 / 0 | 2 | [noon](2560x1440/mist-rise-forest-noon.jpg) · [midnight](2560x1440/mist-rise-forest-midnight.jpg) | [noon](390x844/mist-rise-forest-noon.jpg) · [midnight](390x844/mist-rise-forest-midnight.jpg) |
| Flyaway Forest | forest | 0 / 3 / 0 | 0 | [noon](2560x1440/flyaway-forest-noon.jpg) · [midnight](2560x1440/flyaway-forest-midnight.jpg) | [noon](390x844/flyaway-forest-noon.jpg) · [midnight](390x844/flyaway-forest-midnight.jpg) |
| Overgrown Forest | forest | 0 / 3 / 0 | 0 | [noon](2560x1440/overgrown-forest-noon.jpg) · [midnight](2560x1440/overgrown-forest-midnight.jpg) | [noon](390x844/overgrown-forest-noon.jpg) · [midnight](390x844/overgrown-forest-midnight.jpg) |
| Energetic Forest | forest | 0 / 3 / 0 | 0 | [noon](2560x1440/energetic-forest-noon.jpg) · [midnight](2560x1440/energetic-forest-midnight.jpg) | [noon](390x844/energetic-forest-noon.jpg) · [midnight](390x844/energetic-forest-midnight.jpg) |

### volcano

| Area | Mood | Night lights (painted / lamps / lava) | Water regions | 2560×1440 | 390×844 DPR 3 |
|---|---|---|---|---|---|
| Scorched Plains | volcanic | 3 / 0 / 8 | 0 | [noon](2560x1440/scorched-plains-noon.jpg) · [midnight](2560x1440/scorched-plains-midnight.jpg) | [noon](390x844/scorched-plains-noon.jpg) · [midnight](390x844/scorched-plains-midnight.jpg) |
| Crater | volcanic | 3 / 0 / 15 | 0 | [noon](2560x1440/crater-noon.jpg) · [midnight](2560x1440/crater-midnight.jpg) | [noon](390x844/crater-noon.jpg) · [midnight](390x844/crater-midnight.jpg) |
| Volcanic Pit | volcanic | 0 / 0 / 14 | 0 | [noon](2560x1440/volcanic-pit-noon.jpg) · [midnight](2560x1440/volcanic-pit-midnight.jpg) | [noon](390x844/volcanic-pit-noon.jpg) · [midnight](390x844/volcanic-pit-midnight.jpg) |

### ruins

| Area | Mood | Night lights (painted / lamps / lava) | Water regions | 2560×1440 | 390×844 DPR 3 |
|---|---|---|---|---|---|
| Ancient Ruins | underground | 3 / 2 / 0 | 0 | [noon](2560x1440/ancient-ruins-noon.jpg) · [midnight](2560x1440/ancient-ruins-midnight.jpg) | [noon](390x844/ancient-ruins-noon.jpg) · [midnight](390x844/ancient-ruins-midnight.jpg) |
| Aged Chamber AN | eerie | 4 / 2 / 0 | 0 | [noon](2560x1440/aged-chamber-an-noon.jpg) · [midnight](2560x1440/aged-chamber-an-midnight.jpg) | [noon](390x844/aged-chamber-an-noon.jpg) · [midnight](390x844/aged-chamber-an-midnight.jpg) |
| Aged Chamber O? | eerie | 3 / 2 / 0 | 0 | [noon](2560x1440/aged-chamber-o-noon.jpg) · [midnight](2560x1440/aged-chamber-o-midnight.jpg) | [noon](390x844/aged-chamber-o-noon.jpg) · [midnight](390x844/aged-chamber-o-midnight.jpg) |
| Decrepit Lab | eerie | 11 / 2 / 0 | 0 | [noon](2560x1440/decrepit-lab-noon.jpg) · [midnight](2560x1440/decrepit-lab-midnight.jpg) | [noon](390x844/decrepit-lab-noon.jpg) · [midnight](390x844/decrepit-lab-midnight.jpg) |
| Power Plant | underground | 4 / 2 / 0 | 0 | [noon](2560x1440/power-plant-noon.jpg) · [midnight](2560x1440/power-plant-midnight.jpg) | [noon](390x844/power-plant-noon.jpg) · [midnight](390x844/power-plant-midnight.jpg) |

### desert

| Area | Mood | Night lights (painted / lamps / lava) | Water regions | 2560×1440 | 390×844 DPR 3 |
|---|---|---|---|---|---|
| Furnace Desert | arid | 1 / 2 / 0 | 0 | [noon](2560x1440/furnace-desert-noon.jpg) · [midnight](2560x1440/furnace-desert-midnight.jpg) | [noon](390x844/furnace-desert-noon.jpg) · [midnight](390x844/furnace-desert-midnight.jpg) |

### lake

| Area | Mood | Night lights (painted / lamps / lava) | Water regions | 2560×1440 | 390×844 DPR 3 |
|---|---|---|---|---|---|
| Waterfall Lake | forest | 0 / 2 / 0 | 8 | [noon](2560x1440/waterfall-lake-noon.jpg) · [midnight](2560x1440/waterfall-lake-midnight.jpg) | [noon](390x844/waterfall-lake-noon.jpg) · [midnight](390x844/waterfall-lake-midnight.jpg) |
| Mystic Lake | underwater | 20 / 2 / 0 | 8 | [noon](2560x1440/mystic-lake-noon.jpg) · [midnight](2560x1440/mystic-lake-midnight.jpg) | [noon](390x844/mystic-lake-noon.jpg) · [midnight](390x844/mystic-lake-midnight.jpg) |

### river

| Area | Mood | Night lights (painted / lamps / lava) | Water regions | 2560×1440 | 390×844 DPR 3 |
|---|---|---|---|---|---|
| Rub-a-Dub River | temperate | 0 / 2 / 0 | 8 | [noon](2560x1440/rub-a-dub-river-noon.jpg) · [midnight](2560x1440/rub-a-dub-river-midnight.jpg) | [noon](390x844/rub-a-dub-river-noon.jpg) · [midnight](390x844/rub-a-dub-river-midnight.jpg) |

### mountain

| Area | Mood | Night lights (painted / lamps / lava) | Water regions | 2560×1440 | 390×844 DPR 3 |
|---|---|---|---|---|---|
| Mt. Deepgreen | alpine | 0 / 3 / 0 | 0 | [noon](2560x1440/mt-deepgreen-noon.jpg) · [midnight](2560x1440/mt-deepgreen-midnight.jpg) | [noon](390x844/mt-deepgreen-noon.jpg) · [midnight](390x844/mt-deepgreen-midnight.jpg) |
| Mt. Cleft | alpine | 0 / 3 / 0 | 0 | [noon](2560x1440/mt-cleft-noon.jpg) · [midnight](2560x1440/mt-cleft-midnight.jpg) | [noon](390x844/mt-cleft-noon.jpg) · [midnight](390x844/mt-cleft-midnight.jpg) |
| Mt. Moonview | alpine | 4 / 2 / 0 | 0 | [noon](2560x1440/mt-moonview-noon.jpg) · [midnight](2560x1440/mt-moonview-midnight.jpg) | [noon](390x844/mt-moonview-noon.jpg) · [midnight](390x844/mt-moonview-midnight.jpg) |
| Mt. Discipline | alpine | 0 / 4 / 0 | 0 | [noon](2560x1440/mt-discipline-noon.jpg) · [midnight](2560x1440/mt-discipline-midnight.jpg) | [noon](390x844/mt-discipline-noon.jpg) · [midnight](390x844/mt-discipline-midnight.jpg) |
| Darkness Ridge | eerie | 6 / 2 / 0 | 0 | [noon](2560x1440/darkness-ridge-noon.jpg) · [midnight](2560x1440/darkness-ridge-midnight.jpg) | [noon](390x844/darkness-ridge-noon.jpg) · [midnight](390x844/darkness-ridge-midnight.jpg) |
| Rainbow Peak | alpine | 4 / 2 / 0 | 2 | [noon](2560x1440/rainbow-peak-noon.jpg) · [midnight](2560x1440/rainbow-peak-midnight.jpg) | [noon](390x844/rainbow-peak-noon.jpg) · [midnight](390x844/rainbow-peak-midnight.jpg) |

### swamp

| Area | Mood | Night lights (painted / lamps / lava) | Water regions | 2560×1440 | 390×844 DPR 3 |
|---|---|---|---|---|---|
| Peanut Swamp | temperate | 7 / 2 / 0 | 7 | [noon](2560x1440/peanut-swamp-noon.jpg) · [midnight](2560x1440/peanut-swamp-midnight.jpg) | [noon](390x844/peanut-swamp-noon.jpg) · [midnight](390x844/peanut-swamp-midnight.jpg) |
| Poison Swamp | eerie | 5 / 4 / 0 | 5 | [noon](2560x1440/poison-swamp-noon.jpg) · [midnight](2560x1440/poison-swamp-midnight.jpg) | [noon](390x844/poison-swamp-noon.jpg) · [midnight](390x844/poison-swamp-midnight.jpg) |

### cave

| Area | Mood | Night lights (painted / lamps / lava) | Water regions | 2560×1440 | 390×844 DPR 3 |
|---|---|---|---|---|---|
| Echo Cave | underground | 5 / 2 / 0 | 4 | [noon](2560x1440/echo-cave-noon.jpg) · [midnight](2560x1440/echo-cave-midnight.jpg) | [noon](390x844/echo-cave-noon.jpg) · [midnight](390x844/echo-cave-midnight.jpg) |
| Dragon Cave | underground | 2 / 2 / 0 | 0 | [noon](2560x1440/dragon-cave-noon.jpg) · [midnight](2560x1440/dragon-cave-midnight.jpg) | [noon](390x844/dragon-cave-noon.jpg) · [midnight](390x844/dragon-cave-midnight.jpg) |
| Boulder Cave | underground | 13 / 2 / 0 | 0 | [noon](2560x1440/boulder-cave-noon.jpg) · [midnight](2560x1440/boulder-cave-midnight.jpg) | [noon](390x844/boulder-cave-noon.jpg) · [midnight](390x844/boulder-cave-midnight.jpg) |
| Cryptic Cave | underground | 11 / 1 / 0 | 0 | [noon](2560x1440/cryptic-cave-noon.jpg) · [midnight](2560x1440/cryptic-cave-midnight.jpg) | [noon](390x844/cryptic-cave-noon.jpg) · [midnight](390x844/cryptic-cave-midnight.jpg) |

### beach

| Area | Mood | Night lights (painted / lamps / lava) | Water regions | 2560×1440 | 390×844 DPR 3 |
|---|---|---|---|---|---|
| Shallow Beach | coastal | 0 / 4 / 0 | 8 | [noon](2560x1440/shallow-beach-noon.jpg) · [midnight](2560x1440/shallow-beach-midnight.jpg) | [noon](390x844/shallow-beach-noon.jpg) · [midnight](390x844/shallow-beach-midnight.jpg) |
| Ice Floe Beach | alpine | 0 / 3 / 0 | 5 | [noon](2560x1440/ice-floe-beach-noon.jpg) · [midnight](2560x1440/ice-floe-beach-midnight.jpg) | [noon](390x844/ice-floe-beach-noon.jpg) · [midnight](390x844/ice-floe-beach-midnight.jpg) |

### ice

| Area | Mood | Night lights (painted / lamps / lava) | Water regions | 2560×1440 | 390×844 DPR 3 |
|---|---|---|---|---|---|
| Frigid Cavern | underground | 7 / 2 / 0 | 1 | [noon](2560x1440/frigid-cavern-noon.jpg) · [midnight](2560x1440/frigid-cavern-midnight.jpg) | [noon](390x844/frigid-cavern-noon.jpg) · [midnight](390x844/frigid-cavern-midnight.jpg) |

### island

| Area | Mood | Night lights (painted / lamps / lava) | Water regions | 2560×1440 | 390×844 DPR 3 |
|---|---|---|---|---|---|
| Legendary Island | coastal | 0 / 3 / 1 | 4 | [noon](2560x1440/legendary-island-noon.jpg) · [midnight](2560x1440/legendary-island-midnight.jpg) | [noon](390x844/legendary-island-noon.jpg) · [midnight](390x844/legendary-island-midnight.jpg) |
| Southern Island | coastal | 0 / 3 / 0 | 7 | [noon](2560x1440/southern-island-noon.jpg) · [midnight](2560x1440/southern-island-midnight.jpg) | [noon](390x844/southern-island-noon.jpg) · [midnight](390x844/southern-island-midnight.jpg) |
| Final Island | coastal | 0 / 3 / 0 | 0 | [noon](2560x1440/final-island-noon.jpg) · [midnight](2560x1440/final-island-midnight.jpg) | [noon](390x844/final-island-noon.jpg) · [midnight](390x844/final-island-midnight.jpg) |
| Enclosed Island | coastal | 0 / 3 / 0 | 5 | [noon](2560x1440/enclosed-island-noon.jpg) · [midnight](2560x1440/enclosed-island-midnight.jpg) | [noon](390x844/enclosed-island-noon.jpg) · [midnight](390x844/enclosed-island-midnight.jpg) |

### sea

| Area | Mood | Night lights (painted / lamps / lava) | Water regions | 2560×1440 | 390×844 DPR 3 |
|---|---|---|---|---|---|
| Treasure Sea | coastal | 0 / 2 / 0 | 3 | [noon](2560x1440/treasure-sea-noon.jpg) · [midnight](2560x1440/treasure-sea-midnight.jpg) | [noon](390x844/treasure-sea-noon.jpg) · [midnight](390x844/treasure-sea-midnight.jpg) |
| Deep-Sea Floor | underwater | 17 / 0 / 0 | 0 | [noon](2560x1440/deep-sea-floor-noon.jpg) · [midnight](2560x1440/deep-sea-floor-midnight.jpg) | [noon](390x844/deep-sea-floor-noon.jpg) · [midnight](390x844/deep-sea-floor-midnight.jpg) |
| Seafloor Cave | underwater | 15 / 0 / 0 | 0 | [noon](2560x1440/seafloor-cave-noon.jpg) · [midnight](2560x1440/seafloor-cave-midnight.jpg) | [noon](390x844/seafloor-cave-noon.jpg) · [midnight](390x844/seafloor-cave-midnight.jpg) |
| Bountiful Sea | coastal | 0 / 2 / 0 | 0 | [noon](2560x1440/bountiful-sea-noon.jpg) · [midnight](2560x1440/bountiful-sea-midnight.jpg) | [noon](390x844/bountiful-sea-noon.jpg) · [midnight](390x844/bountiful-sea-midnight.jpg) |
| Serene Sea | coastal | 4 / 2 / 0 | 0 | [noon](2560x1440/serene-sea-noon.jpg) · [midnight](2560x1440/serene-sea-midnight.jpg) | [noon](390x844/serene-sea-noon.jpg) · [midnight](390x844/serene-sea-midnight.jpg) |
| Deep-Sea Current | underwater | 7 / 0 / 0 | 0 | [noon](2560x1440/deep-sea-current-noon.jpg) · [midnight](2560x1440/deep-sea-current-midnight.jpg) | [noon](390x844/deep-sea-current-noon.jpg) · [midnight](390x844/deep-sea-current-midnight.jpg) |

### sky

| Area | Mood | Night lights (painted / lamps / lava) | Water regions | 2560×1440 | 390×844 DPR 3 |
|---|---|---|---|---|---|
| Stratos Lookout | alpine | 0 / 2 / 0 | 0 | [noon](2560x1440/stratos-lookout-noon.jpg) · [midnight](2560x1440/stratos-lookout-midnight.jpg) | [noon](390x844/stratos-lookout-noon.jpg) · [midnight](390x844/stratos-lookout-midnight.jpg) |
## Art the operator must generate

**Nothing blocks shipping.** Every lamp in every sidecar uses a sheet the
objects manifest already has, and a missing sheet is reported by `ZoneLamps`
rather than drawn as a placeholder. The pieces below would replace a
stand-in. They are collected from each group's handoff (linked), which
carries the detail. Each lamp sheet is an `objects/` sheet with its foot on
the bottom edge. When one lands, run `pnpm run emit:objects-manifest`,
switch the sidecar rows named, and re-measure the `lightOffset` the group's
spec pins.

| Group | Art | Size | Replaces | Handoff |
|---|---|---|---|---|
| Plains, badlands, desert | None recorded | — | — | #1747 (no handoff note) |
| Volcanoes | None: every effect comes from the paintings' own pixels and the light map | — | — | [`zone-volcano-sidecars.md`](../../handoffs/zone-volcano-sidecars.md) |
| Forests | `Lantern_Stone_Mossy.None`, the stone lantern with moss and ivy | 24×30 | every `Lantern_Stone` (Healing, Transform, Mist-Rise, Overgrown) | [`forest-zone-night.md`](../../handoffs/forest-zone-night.md) |
| Forests | `Forest_Firefly_Jar.None`, a jar of fireflies on a stake | 24×~28 | `Lantern_Paper` in Healing, Overgrown and Energetic | same |
| Forests | `Jungle_Bamboo_Torch.None`, a vine-lashed bamboo torch | 24×~42 | Jungle's two tiki torches | same |
| Forests | `Crystal_Glow_Shroom.Violet`, the glow shroom in violet and pink | 24×27 | Mushroom Forest's three glow shrooms | same |
| Forests | `Forest_Vine_Lantern.None`, a lantern on a curled vine post | 24×~36 | Flyaway Forest's two stair lanterns | same |
| Forests | `Cottage_Acorn_Lamp.Small` (optional) | 16×20 | Transform Forest's `acorn-south` | same |
| Ponds, lakes, river, marsh | A lily-pad or floating lantern | 24×~30 | nothing yet: new lamps on Tadpole Pond's lily pads and Turtleshell Pond's water | [`zone-night-water-friend-areas.md`](../../handoffs/zone-night-water-friend-areas.md) |
| Ponds, lakes, river, marsh | A swamp toadstool lamp (violet cap, teal stem) | — | Poison Swamp's `Crystal_Glow_Shroom` | same |
| Ponds, lakes, river, marsh | A coral or anemone glow (pale cyan) | — | Mystic Lake's glow shrooms | same |
| Ponds, lakes, river, marsh | A log-post or cattail lantern | — | Peanut Swamp's `Lantern_Stone` | same |
| Mountains, sky | `Sky_Lantern`, a lantern on a cloud-white post, or a floating paper lantern | 20×38 | `Guild_Lantern` on Stratos Lookout and Rainbow Peak | [`friend-area-mountains-sky-ambience.md`](../../handoffs/friend-area-mountains-sky-ambience.md) |
| Mountains, sky | `Wisp_Lantern`, a will-o'-wisp lamp, cyan flame | 24×36 | `Spooky_Ghost_Lamp` on Darkness Ridge | same |
| Mountains, sky | `Cairn_Lantern`, stacked stones with a flame | 24×30 | the stone garden lantern on Mt. Deepgreen, Mt. Cleft and Mt. Moonview | same |
| Mountains, sky | `Dojo_Brazier` | 24×32 | the lamps at Mt. Discipline's stepping-stone gate | same |
| Caves, ruins, glacier | `Crafted_Iron_Lantern.Flip`, the post with its lantern hanging left (also needs `ZoneLamps` to pick a mirrored sheet, or a sidecar `sheet` naming it) | as the unflipped sheet | the east-side posts in Dragon Cave and Boulder Cave | [`friend-area-caves-ruins-glacier-ambience.md`](../../handoffs/friend-area-caves-ruins-glacier-ambience.md) |
| Caves, ruins, glacier | A frozen-surface sheen sheet, a slow glint sweep over ice (with an ice region kind in the contract) | native px | Frigid Cavern's still-water shimmer at 0.18 | same |
| Caves, ruins, glacier | An electric arc overlay inside the glass | — | Decrepit Lab's two `flame` lights over its lightning tanks | same |
| Caves, ruins, glacier | Emissive glyph masks, the glyphs' own pixels as a glow layer | painting px | the radial lights over both Aged Chambers' glyphs | same |
| Caves, ruins, glacier | A wall-mounted cave sconce or crystal | — | cave lamps that must stand on the floor | same |
| Caves, ruins, glacier | Blinking indicator lamps for the four generators | — | nothing (Power Plant's painting has none) | same |
| Beaches, isles | `Campfire_Lit.None`, a lit campfire | 32×32 | `Campfire.Flip`, a cold ring, on Ice Floe Beach and Final Island | [`friend-area-coast-sidecars.md`](../../handoffs/friend-area-coast-sidecars.md) |
| Beaches, isles | `Ice_Lantern.None`, a post of clear ice with a blue-white light | 24×40 | Ice Floe Beach's two low `Crystal_Lamp` | same |
| Beaches, isles | A sea or harbor lantern on a post (optional) | 24×40 | Enclosed Island's two shell lamps on the causeway | same |
| Seas | A seabed lamp prop: a glowing coral or pearl lantern | 24×36 | `Beach_Shell_Lamp` in the three coastal seas | [`friend-area-seas-ambience.md`](../../handoffs/friend-area-seas-ambience.md) |
| Seas | A bioluminescent prop for the deep floors (optional) | — | nothing (the deep floors have only painted glows) | same |
| Seas | Its own sidecar for Seafloor Cave (glowing), if it is ever offered | — | — | same |
