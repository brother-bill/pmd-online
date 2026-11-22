# pmd-online: friend-area collision matches the art (owner playtest 2026-11-21)

> "some areas have incorrect hitboxes (volcanic pit) for example, you can
> walk on the lava, and not the actual ground, the hitboxes are flipped."

Volcanic Pit's walk mask was inverted: its orange lava sea was open and the
dark rock floor around it solid. It is recut from the painting. All 57 friend
area and base camp maps were then rendered with their collision over the
painting and looked at one by one. Seven more maps had open ground the
painting shows sealed off; they are fixed too. The review, one image per map
and a before image for each fixed one, is `docs/review/friend-area-collision/`
(its README has the verdict for every map).

## What changed

| File | Change |
|---|---|
| **new** `scripts/render-zone-collision.ts` (`pnpm run render:zone-collision`) | One review image per zone map: painting beside painting-under-collision (solid hatched red, pockets striped, exits, arrival, stations), flooded with the walker's own body exactly as `ZoneScene` and `camp-layout.spec.ts` read the map. Paintings off the CDN or `--paintings <dir>`; `--maps <dir> --suffix .before` draws an old layer |
| **new** `scripts/repaint-zone-collision.ts` (`pnpm run repaint:zone-collision`) | Recuts a map's `obstacles` from its painting by a per-map RECIPE: ground colors, color-gated open rects, flood regions, block/clear rects, speck filling, an 8px cell share, and a cut of every pocket the arrival cannot reach. Stations, Exits and other layers are kept. Merged by `author-zone-collision.ts`'s `mergeObstacles` |
| `public/maps/zone-volcanic-pit.json` | Recut (`base: 'palette'`): the rock floor, causeway and Groudon's dais open; lava sea, lavafalls, boulders and spikes solid |
| `public/maps/zone-{flyaway-forest,frigid-cavern,thunder-meadow,peanut-swamp,boulder-cave,shallow-beach,turtleshell-pond}.json` | Re-opened ground the painting shows (`base: 'current'`: only opens, plus a few explicit blocks) |
| `src/testing/fixtures/zone-*-obstacles.json` (those seven) | Re-emitted (`pnpm run emit:map-obstacles zone-<slug>`) |
| **new** `src/app/features/home/lib/camps/friend-area-collision.spec.ts` | A named-witness table for all 57 maps (lava/water/cliff/tree/building points inside a collider, ground points the walker reaches), the ledger (every committed zone map has a row), the arrival on open ground, the arrival joined to every exit |
| `src/app/features/home/scenes/home-map-acceptance.spec.ts` | Peanut Swamp passes `porch` now (its house return lands on the reopened bank), so its `CORE_GAPS` entry is deleted, as the ledger demands |
| **new** `e2e/tests/friend-area-collision.spec.ts` | Volcanic Pit in a browser: lean east along the rock floor past the causeway (the old layer stopped at x 176), up the causeway onto the dais, then west and north on the dais, parking short of the lava. Two captures attached |
| `package.json` | The two scripts |
| `docs/review/friend-area-collision/` | 57 review images, 8 before images, README |

## Behavior (decided)

- **Lava is the bright orange field.** The lavafalls pour into it, so the
  orange sea and its lighter crust are lava, and the dark red is the rock
  floor. That is the owner's reading ("flipped") and the painting's.
- **Groudon's dais and the causeway to it are walkable**; the spikes round
  the dais and its red eye are not. Volcanic Pit stays excluded as a home
  (owner, 2026-10-17); it is still a full camp (`camp-layout.spec.ts`).
- **The road home stays the camp's east edge** on the home maps: nothing east
  of the exit opens (`terrain-station-reach.spec.ts` and the Flyaway Forest
  geometry spec hold it). So the rings east of Flyaway Forest's road, and the
  ground east of Peanut Swamp's and Boulder Cave's, stay solid as before.
  Moving those exits is a layout change for another ticket.
- **Flyaway Forest's small stump is a raised block** (top and bark solid),
  like a house; its ladder is not a route (the geometry spec says so too).
- **Water-only and sky-only friend areas keep their floor**: Mystic Lake and
  the sea maps are walked on the water or the sea bed, Stratos Lookout and
  Rainbow Peak on the clouds and the stair, because their paintings have no
  other ground. Rub-a-Dub River's open rectangle over the river is its drawn
  wood deck.
- **A pocket the arrival cannot reach is closed** in every recut map, so no
  unreachable patch of the map can later become a hole.
- **Not recut**: Transform Forest, Ravaged Field, Mt. Discipline, Enclosed
  Island, Legendary Island, Ice Floe Beach and Southern Island have tight
  edges or small pockets on ground their house and signs were laid out on.
  None opens a hazard or flips ground; each is a map's own ticket if wanted.
- **The 3D camp is not involved**: it is the base terrain pilot (Forest);
  friend areas are visited through `ZoneScene` on these maps.

## Verification

- `pnpm run lint` (0 errors), `pnpm run typecheck` (all five projects) and
  `pnpm run test` (1569 files, 29,008 tests passed, 17 skipped) are green,
  as is `pnpm run lint:spelling` after this note was written.
- The witness table was checked against the OLD maps too: every recut map
  fails at least one of its witnesses on its old layer (Volcanic Pit fails
  four: both lava seas as solid, the causeway and the dais as ground).
- **Not run here: Playwright.** A fleet job cannot run it
  (`config/fleet-e2e-guard.mjs` refuses at config load), so the new e2e
  spec and the 2560×1440 / 390×844 captures the ticket asks for are CI's:
  the spec attaches its two captures to the run's report. The on-screen
  check in this job is the review images, which draw the same geometry the
  scene loads over the same CDN painting.

## Follow-ups

- Capture the live screenshots at 2560×1440 and 390×844 from CI's run of
  `friend-area-collision.spec.ts` (or an operator's shell) into
  `docs/review/friend-area-collision/`.
