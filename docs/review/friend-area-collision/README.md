# Friend-area collision review (owner playtest 2026-11-21)

> "some areas have incorrect hitboxes (volcanic pit) for example, you can
> walk on the lava, and not the actual ground, the hitboxes are flipped."

One image per committed `public/maps/zone-<slug>.json` (57), drawn by
`pnpm run render:zone-collision` (`scripts/render-zone-collision.ts`). The left
panel is the painting. The right panel is the same painting under what a visit
really walks on: the `obstacles` layer after its bridges and stepping stones,
flooded from the `spawn` marker with the walker's own 16×16 feet box.

| Mark | Meaning |
|---|---|
| red hatch | solid: a collider covers it |
| clear | open ground the arrival reaches |
| yellow-and-black stripes | open ground the arrival does not reach (a pocket) |
| blue wash | the camp's open water, where only a swimmer stands |
| cyan | an exit |
| white cross | the arrival (`spawn`) |
| magenta dot | a station (house, sign, pond, keep-clear) |

The eight maps re-cut here also have a `<slug>.before.png` of the old layer.

## Fixed

Each fix is a recipe in `scripts/repaint-zone-collision.ts`, derived from the
painting's own colors, and re-runnable (`pnpm run repaint:zone-collision`).

| Map | Before | After |
|---|---|---|
| **volcanic-pit** | Inverted. The orange lava sea and its crust were open; the dark rock floor was solid. | Recut from the painting: the dark red rock floor, the stone causeway and Groudon's dais are open; the lava sea, the lavafalls, the boulders and the dais's spikes are solid. The dais's four glowing red seams (`800818`, `900000`, painted nowhere else) are dais too since 2026-11-22: each had closed an 8px cell in the middle of the stone. |
| flyaway-forest | Only a thin strip of the great stump's top was open (8%). | The stump's rings west of the road home are open (16%); the small raised stump stays solid, like a house. |
| frigid-cavern | Only a band through the middle of the snow floor was open. | The snow floor west and east of the snowflake is open; the ice cliffs, icicles and ice rocks stay solid. |
| thunder-meadow | Only a cross through the meadow was open. | The meadow either side of the dead tree is open; the fissure, the boulders, the cliff fringe and the two raised mesas stay solid. |
| peanut-swamp | Only a path between the ponds was open. | The meadow and the pond banks west of the road home are open; the water, the mounds and the bushes stay solid. |
| boulder-cave | The lit floor to the west was a pocket, cut off from the arrival. | The lit floor and the band joining it to the arrival are open. |
| shallow-beach | The sand before the pineapple houses was solid. | The dry sand before the north and east houses is open; the surf, rocks, palms and houses stay solid. |
| turtleshell-pond | The lawn west and north of the pond was a pocket. | The lawn is reached along the west shore, between the boulder and the pond. |

On the home maps (all but Volcanic Pit) the road home stays the camp's east
edge: nothing past the exit opens (`terrain-station-reach.spec.ts` holds it).
So Flyaway Forest's, Peanut Swamp's and Boulder Cave's ground east of the
exit stays solid, as it was.

## Looked at, left as they are

The other 49 maps hold their water, lava, cliffs, trees and buildings solid
and their main ground open. The ones worth a note:

- **mystic-lake**, **deep-sea-current**, **deep-sea-floor**, **serene-sea**,
  **bountiful-sea**, **treasure-sea**: the whole painting
  is water or sea floor, so the floor the walker treads IS the water (the
  lake's surface, the sea bed). There is no other ground to open.
- **stratos-lookout**, **rainbow-peak**: the cloud sea and the one stair are
  the only ground. Authored that way on purpose (`camp-layout.spec.ts`).
- **waterfall-lake**: a shore ledge and the camp's open water, where swimmers
  stand (`Camp water` layer).
- **rub-a-dub-river**: the open rectangle over the river is a wood deck the
  scene draws (`Ground Surfaces`), not bare water.
- **tadpole-pond**: the lily pads are pockets on purpose; the logs are the
  stepping stones (`keep-clear`).
- Small pockets or slightly tight edges (ravaged-field, transform-forest,
  mt-discipline, enclosed-island, legendary-island, ice-floe-beach, southern
  island) are on ground a home's house, yard and signs were laid out on;
  they are not hazards opened or ground flipped, so they stay for a map's own
  ticket.

## What holds it

`src/app/features/home/lib/camps/friend-area-collision.spec.ts` names, on
every map, places that must be solid (lava, water, a cliff, a tree, a
building) and ground the walker must reach, and checks the arrival lands on
open ground and reaches every exit. A new zone map fails it until it brings
its own row. `e2e/tests/friend-area-collision.spec.ts` walks Volcanic Pit in
a browser: along the rock floor, up the causeway onto the dais, and parks at
the dais's edge short of the lava.

The causeway is 32px of stone between two rows of the dais's spikes (x 224
to 256, y 248 to 272), so the walker's 16px feet box climbs it only from
x 232 to 248. The unit spec pins those columns (`Volcanic Pit: the causeway
climbs onto the dais`), and the browser walk squares the walker onto that
line before it climbs.
