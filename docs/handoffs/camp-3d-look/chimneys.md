# 3D camp: chimney smoke on a house whose model has a chimney

The ticket: "Chimneys on structures smoke at tiers that have one." No data
said which house model has a chimney, or where. This ticket finds them by
looking, records them in a table, and stands the campfire's smoke column on
each flue.

## The finding: one model has a flue, and it is a tier-0 tent

Every model a camp house can stand as was rendered from five sides (front,
right, left, back, top) off its desktop tier, with
`scripts/survey-house-chimneys.cjs` (new; 36 models: `house_<id>` over
`HOUSES`). The sheets are in [chimneys/](chimneys/).

| Model | Tier | Chimney? | What is on the roof |
|---|---|---|---|
| `house_tent` | 0 | no | a leaf crown on a teepee |
| `house_tent_phanpy` | 0 (Phanpy hero) | **yes: row** | an open clay pot on the crown |
| the other 15 `house_tent_<starter>` | 0 | no | a ball, flames, sprouts, a stick (Cyndaquil), a closed pole cap (Pikachu), a flag, a horn, leaves |
| `house_house` | 1+ | no | a pumpkin stem |
| `house_dome` | 1+ | no | a sprout |
| `house_hut` | 1+ | no | leaves and berries |
| `house_h1s01` to `house_h1s16` | 1+ (hero) | no | stems, vines, solid flames (Charmander, Cyndaquil), crests, ears (Pikachu, Riolu), a crystal, a star |

So **no house from tier 1 up has a chimney**. The one flue is on Phanpy's
starter tent: an open terracotta pot, centered on the axis
([close-up](chimneys/crowns-cyndaquil-phanpy-pikachu.jpg), middle row).
`--top=house_tent_phanpy` read its rim at y 0.396 in the model's own units,
at x 0 and z 0, the same on the phone, desktop and high tiers. The opening's
inner radius is 0.044 and the rim's outer radius 0.071.

Cyndaquil's stick and Pikachu's pole cap were looked at close up and are
not flues (one is a solid branch, the other a closed knob). Flames painted
on a roof are a solid shape, not a flue, so they get no row either.

## What changed

- **`camp-house-chimneys.config.ts`** (new, `features/home/config/`): house
  model id → the flue's top in the model's own units. One row,
  `house_tent_phanpy: { top: [0, 0.396, 0] }`. A model with no chimney has
  no row. `camp-house-chimneys.config.spec.ts` holds every row to a shipped
  `MODEL_REGISTRY` row of a house in `HOUSES`, and its top inside the
  model's measured footprint and upper half.
- **A `chimney` smoke kind** (`CAMP_3D_VFX.smoke.kinds.chimney`), narrower
  and paler than a campfire's. At its world height (`CAMP_3D_VFX.chimney.smoke.height`,
  1.8 at the house's own size) it is 0.32 units across at the top against
  the campfire's 0.58, and 0.1 at its foot, inside the pot's 0.21 opening.
  It is thinner (`density` 0.75), slower, has no fire under it
  (`footGlow` 0), and is lifted 30% of the way to white (`pale`, a new
  field on every kind; the campfire's is 0). `CampSmokeColumn` applies
  `pale` over the time of day's color, so the hour still sets the hue.
- **`CampChimneySmoke`** (`camp-3d-chimney-smoke.ts`, the effects chunk,
  beside the piece flames): each draw it reads the house the props stand
  (`Camp3dProps.houseObject()`), its model id (`userData.model`) and the
  table, and puts one column on the flue: the table's point through the
  library's scene node (the row's scale, base and turn), then the root's
  place and fit. The column's height is times the house's fit on a tight
  camp. Because it reads what stands every draw, it follows a model tier
  swapped in by `reloadModels`, a restaged yard (which never touches the
  house), and a house that is not its model yet (no smoke).
- **`Camp3dProps`**: builds the layer when the effects chunk lands, and asks
  for that chunk on a camp whose house chain (`camp3dHouseModelIds`) has a
  flue, even with no fire or lamp standing. It also steps the layer in
  `stepFires`, hands it the graphics and the time of day, lists its mesh for
  GTAO (`fireMeshes`) and counts its draw (`fireDrawCalls`).
- **`CAMP_3D_VFX.drawBudget.chimney`**: one main draw at Full, none at
  Light, no shadow, no AO. `camp-3d-scene.spec.ts` holds the scene's draws
  under `camp-3d-chimney-smoke` to it exactly, on a Phanpy tent.
- **Capture**: `scripts/capture-camp-3d-look.cjs --structure=phanpy-tent`
  (new) boots a Phanpy hero and recruits a Partner, so the story cast
  resolves and the plot stands Phanpy's themed tent. A save the test API
  stamps had no cast, which is why no starter tent could be shot before.

The camp chunk did not grow past its cap: `camp-3d-chunk.spec.ts` passes
against the unchanged `CAMP_3D.maxGzipBytes`. The table and the props'
hooks are in the camp chunk, and the layer and the shader stay in the
effects chunk.

## Captures (after-chimneys/)

Frozen film clock, High, SwiftShader, start distance, Phanpy's tent
(`--structure=phanpy-tent`):

| Camp | Day | Golden | Night |
|---|---|---|---|
| Spring | [day](after-chimneys/camp-3d-spring-phanpy-tent-day-start.jpg) | [golden](after-chimneys/camp-3d-spring-phanpy-tent-golden-start.jpg) | [night](after-chimneys/camp-3d-spring-phanpy-tent-night-start.jpg) |
| Forest | [day](after-chimneys/camp-3d-forest-phanpy-tent-day-start.jpg) | [golden](after-chimneys/camp-3d-forest-phanpy-tent-golden-start.jpg) | [night](after-chimneys/camp-3d-forest-phanpy-tent-night-start.jpg) |

**Not `--lit`, and why.** The ticket asked for `--lit` captures. `--lit`
stages its yard at tier 1 through the yard editor. At tier 0 the home is a
campsite with no yard room (`HomeService`: `campsite ? [tentRoom()]`), so
the editor never opens ("F did not open the yard editor", the first run).
A lit yard and Phanpy's tent cannot stand together, and the tier-1 house
the lit yard stands has no chimney. The shots are the tent's camp as a new
player sees it.

By eye:

- **Day (Spring).** A thin pale-gray column leaves the pot's rim, narrower
  than the pot, and leans back down the lawn's wind, fading out over the
  pond. It reads as smoke from the pot, not from the tent's cloth.

- **Golden (Spring).** The same column turns a warm beige with the hour,
  paler than the campfire's amber smoke would be, against the gold-lit pond.
- **Night (Spring).** A faint bluish gray, the moon's color, still visible
  against the dark pond but well under the day's opacity. No orange foot:
  there is no fire in the pot.
- **Forest, all three.** The camp's own campfire burns in front of the
  tent, so the two kinds stand side by side. The campfire's column is wider
  and grayer, with an orange foot after dusk. The chimney's is narrower and
  paler and leaves the pot cleanly, warm at golden hour and bluish at night.
- The Forest's day shot takes longer than the script's default 300 s
  screenshot limit under SwiftShader on this box. Two runs timed out (the
  first while the unit suite shared the CPUs). The third,
  `CAMP_LOOK_WAIT_MS=1500000`, took the day shot in about 7 minutes.

## Behavior (decided)

- The brief's own: the chimney smokes all day and all night, presentation
  only, lit by the time of day. None under reduced motion, on Low or on the
  software row (`campFireAlive`, the fire's rule; neither fetches the chunk).
- A starter tent is a house for this ticket. The rule was "a model with no
  chimney has no row", and Phanpy's tent is the one model with a flue, so it
  smokes at tier 0. The sentence "tier 1+ is a house" read as background,
  not as a limit.
- No chimney is invented on a model that has none. No house from tier 1 up
  smokes until its model gains a flue. Then it is one row in the table (read
  with `--top=<id>`), and nothing else changes.
- The smoke leaves the flue's rim. It starts narrower than the opening, as
  a column, not a plume that fills the pot.

## Not done, and why

- **No `--lit` captures** (above).
- **Tier-1+ chimneys need art, not code.** If the owner wants the plain or
  hero houses to smoke, their models need a flue (a Tripo re-export). The
  table and the smoke take it from there.
