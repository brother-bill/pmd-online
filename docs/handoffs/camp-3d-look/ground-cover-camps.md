# 3D camps: shader ground cover on the Cliff, Cave Stop, Canyon, Spring and Garden (part of #4818)

**Not for auto-land: the owner approves the look.** The pictures are
SwiftShader on the fleet box, not a GPU (see the review's index,
[README.md](README.md)), so frame time is unmeasured.

The Forest pilot ([ground-cover-forest.md](ground-cover-forest.md)) grew
the shader ground cover (clover, small ferns, wildflower specks and leaf
litter, on the blade lawn's own patched Lambert) on the Forest alone. This
turns it on for every other camp with a lawn, each in its own look, one
commit a camp, and holds the cover and the wild flowers together to the
flowers' old triangle cap.

## Pictures

<!-- table:after -->

High preset, a new player's yard, the camera at its start distance,
SwiftShader on the fleet box, taken still (`--still`, reduced motion) like
the "before" set they sit beside. Ground cover is
`camp3d.state().counts.groundCover`, plants drawn at High, and each matches
the spec's count for the camp at High.

| Camp | Day | Golden hour | Before (main, day / golden) | Ground cover | Grass | Wild flowers |
|---|---|---|---|---|---|---|
| Cliff | [day](ground-cover-camps/camp-3d-cliff-day-start.jpg) | [golden](ground-cover-camps/camp-3d-cliff-golden-start.jpg) | [day](before/camp-3d-cliff-day-start.jpg) / [golden](before/camp-3d-cliff-golden-start.jpg) | 3,230 | 122,400 | 0 (none landed in 120 s) |
| Cave Stop | [day](ground-cover-camps/camp-3d-cavestop-day-start.jpg) | [golden](ground-cover-camps/camp-3d-cavestop-golden-start.jpg) | [day](before/camp-3d-cavestop-day-start.jpg) / [golden](before/camp-3d-cavestop-golden-start.jpg) | 6,878 | 171,360 | 2 |
| Canyon | [day](ground-cover-camps/camp-3d-canyon-day-start.jpg) | [golden](ground-cover-camps/camp-3d-canyon-golden-start.jpg) | [day](before/camp-3d-canyon-day-start.jpg) / [golden](before/camp-3d-canyon-golden-start.jpg) | 2,896 | 85,952 | 4 |
| Spring | [day](ground-cover-camps/camp-3d-spring-day-start.jpg) | [golden](ground-cover-camps/camp-3d-spring-golden-start.jpg) | [day](before/camp-3d-spring-day-start.jpg) / [golden](before/camp-3d-spring-golden-start.jpg) | 7,499 | 208,080 | 3 |
| Garden | [day](ground-cover-camps/camp-3d-garden-day-start.jpg) | [golden](ground-cover-camps/camp-3d-garden-golden-start.jpg) | not taken on main (its shot timed out there) | 9,384 | 244,800 | 5 |

The run: `node scripts/capture-camp-3d-look.cjs http://localhost:4201
docs/handoffs/camp-3d-look/ground-cover-camps cliff cavestop canyon spring
garden --no-night --still` with `CAMP_LOOK_WAIT_MS=1500000`, the branch's
e2e build, 2026-11-24, 108 minutes on a box at load 13 to 30. Ten pictures,
no page or console error. The counts are in `ground-cover-camps/counts.json`.
Each shot took about 13 minutes, nearly all of it the screenshot.

### What the pictures show (for the review)

- **Spring:** the clearest. White specks sit along the pool's edge and
  nowhere else, and the clover reads as darker leaves in the lawn.
- **Garden:** white daisy dots all through the lawn either side of the path.
  The clover is hard to tell from the blades at this distance.
- **Cave Stop:** the moss-dark clover shows as darker, broader leaves in the
  open lawn. The small ferns stand at the foot of the slate, partly hidden
  by the boulders and the bank's own ferns.
- **Cliff:** the weakest. The ledge's lawn is tall, so the lichen litter
  lies under it, and the heather shows only as a few pink dots at the
  ledge's edge. If the owner wants the heather to read, the levers are
  `speck.lift` (its stems are 0.05 to 0.13, under the blades' tips; the
  Forest's are 0.09 to 0.21) and `draws.tall`.
- **Canyon:** the straw is faint, pale gold over pale bunchgrass, in the
  open ground off the path. The few yellow specks are hard to find at this
  distance. `litter.colours` (darker straws) and `litter.lawn` would make
  it read more.

## Each camp's look

Every row is in `CAMP_GROUND_COVER_ROWS`
(`config/camp-ground-cover.config.ts`): `on`, and a `look` whose levers
replace the Forest's one kind at a time (`groundCoverLook`). A kind whose
`share` is 0 grows none; `draws` is the share of each draw's count the camp
grows (1 at most, so no camp passes the cover's own budget).

| Camp | Low draw | Tall draw | What it is |
|---|---|---|---|
| Forest | clover, litter | ferns, specks | Unchanged (the pilot). |
| Cliff | dry lichen litter | heather specks | Lichen in gray-green and dry tan over the open ledge (`litter.lawn` 0.3), smaller pieces; heather specks in purple, pink and mauve on short stems, through the meadows. No clover, no ferns. Low draw at half. |
| Cave Stop | moss-dark clover | small ferns | Clover tinted darker (0.6, 0.82, 0.6 of the lawn's color, against the Forest's 0.86, 1.06, 0.92); ferns about half the Forest's size, at the foot of the slate walls. No litter, no specks. Tall draw at 0.6. |
| Canyon | straw litter | a few yellow specks | Straw in pale golds and tans over the open ground (`litter.lawn` 0.4), narrow and long (`litter.narrow` 0.62); yellow specks only, the tall draw at 0.2. No clover, no ferns. |
| Spring | clover | white specks by the water | The Forest's clover; white specks only along the pool (`speck.water`, within 2.5 units of it). No litter, no ferns. Tall draw at 0.15. |
| Garden | a clover lawn | daisy specks | Clover all through the lawn, not only in its short patches (`clover.floor` 0.9), a little brighter; white daisy specks through the meadows. No litter, no ferns. Tall draw at 0.4. |
| Snow | none | none | Its row stays off: it has no lawn (decided at planning). |

### New levers

Added to `camp-3d-ground-cover.ts` only where a camp needed one. Each is 0
in the Forest's look, and the Forest's plants are the same, byte for byte
(its pinned per-preset table in `camp-3d-ground-cover.spec.ts` is
unchanged).

- `litter.lawn` (Cliff, Canyon): how likely a point in the open lawn takes
  litter, out of the wood. The Forest's litter keeps to the wood and its
  edge, and the Cliff and Canyon have little wood.
- `litter.narrow` (Canyon): how much narrower than a leaf each piece lies,
  0 a leaf and toward 1 a straw. It rides in the litter's lift byte, which
  a fallen leaf had no use for, and the shader's leaf width is
  `0.32 × (1 − aShape.y)`, so a 0 byte is the old width exactly.
- `speck.water` (Spring): `share` and `within`. `CampWaterField` is the
  camp's water (`CampWorld.waters`, where the ground lies under the surface)
  on the wood's grid, blurred over `within`; specks take `share` of
  `nearWater` of it. It is read only where the look asks for it and the
  camp has water, so the Forest reads none. The wood and water fields share
  one grid class (`CampGroundField`).
- `draws.low`, `draws.tall` (every camp): the share of each draw's count.

### Per preset, each real camp (new player's yard, at its lawn's share)

Plants per draw (low, tall) and triangles. The scene passes the cover the
lawn's share (`CampBiome.grass.share`: the Cliff 0.5, the Cave Stop 0.7, the
Canyon 0.4, the Spring 0.85, the Garden 1), so a camp with a thinner lawn
grows a thinner cover. Software and Low draw none on every camp. Before:
none of it.

| Camp | Medium | High | Ultra |
|---|---|---|---|
| Forest | 6,000 / 1,560, 118,800 | 8,500 / 2,210, 168,300 | 10,000 / 2,600, 198,000 |
| Cliff | 1,500 / 780, 41,400 | 2,125 / 1,105, 58,650 | 2,500 / 1,300, 69,000 |
| Cave Stop | 4,200 / 655, 70,050 | 5,950 / 928, 99,240 | 7,000 / 1,092, 116,760 |
| Canyon | 1,920 / 124, 26,760 | 2,720 / 176, 37,920 | 3,200 / 208, 44,640 |
| Spring | 5,100 / 199, 67,170 | 7,225 / 274, 94,920 | 8,500 / 274, 110,220 |
| Garden | 6,000 / 624, 90,720 | 8,500 / 884, 128,520 | 10,000 / 1,040, 151,200 |

The Spring's specks run out of tries at High (the scatter gives a draw 60
tries a plant at most, and the pool's edge is a narrow band of the lawn), so
Ultra draws High's 274. The spec pins each camp's Ultra row.

### One budget with the wild flowers

`camp-3d-ground-cover.spec.ts`, "the ground cover and the wild flowers, one
budget": at every preset, the ground cover's most plus the wild flowers'
whole budget (`CAMP_3D.wildFlowers.triangleBudget`, 10,000, drawn whole
wherever they show) is at most 300,000 × the foliage density, the flowers'
cap before #4818. It holds for the config's counts, for every camp's
`draws`, and for what each real camp draws. The heaviest case is the Forest
at Ultra: 198,000 + 10,000 = 208,000 against 300,000. At Medium it is
118,800 + 10,000 = 128,800 against 180,000. So no camp draws more
triangles than it did before #4818.

The draw budget is unchanged: `groundCoverDrawBudget` (+2 main at Full,
none in the shadow map or GTAO, none at Light) is now every lawn camp's, as
it was the Forest's.

## Behavior (decided)

- Each camp grows only the kinds its brief names; the rest are at share 0
  (the Cave Stop has no litter or specks, the Canyon no clover or ferns, and
  so on). A camp's `draws` share then sets how many plants its look grows.
  Without it the scatter fills each draw to its count with whichever kinds
  are left, so "a few yellow specks" would have been 2,600 × 0.4 of them.
- "White specks near the water" is read as specks only near the water, none
  out in the Spring's meadows.
- The Garden's "clover lawn" is clover through the whole lawn
  (`floor` 0.9), not more clover in the short patches.
- The Canyon's straw needed a shape, not just a color: a pointed leaf in
  straw colors read as fallen leaves. `narrow` is the one shape lever added.
- The scene spec's "a camp whose row is off" case used the Garden. Every
  lawn camp is on now (the Snow, the one row off, has no lawn), so that
  case turns the Garden's row off for its own run and puts it back after.
  A new case grows the Garden's cover in the scene. `campLawn`'s row-off
  case reads the Snow's row.
- `scripts/capture-camp-3d-look.cjs` takes `--no-night` (the day and golden
  hour only), for this page's ten pictures.

## Verification

From `apps/pmd-online/`, 2026-11-24:

- `pnpm run test:dir src/app/features/home/view-3d/camp`: green after each
  camp's commit (Cliff 1,037 tests, Cave Stop 1,041, Canyon 1,045, Spring
  1,049, Garden 1,054, in 43 files; my scratch probe spec added one file to
  each run's count and was never committed). The combined budget check is
  its own commit before them.
- `pnpm run typecheck`: all five projects clean.
- `pnpm run lint`: 0 errors, 142 warnings, none in a file this work
  touched. Import cycles: none at run time, 111 type-only (the ceiling).
  `pnpm run lint:spelling` clean after this page.
- `pnpm run test` (the full unit suite, once): 1,664 files, 30,241 passed,
  17 skipped, exit 0.
- `node ../../scripts/fleet-e2e-bundle.mjs pmd-online` built, and the
  capture run wrote the ten pictures above.
- No e2e: left to CI. No e2e spec was added or changed.
