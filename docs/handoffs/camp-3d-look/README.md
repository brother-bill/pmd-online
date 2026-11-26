# 3D camps: the look review (#4818)

The index of the 3D camps' look review. Every look ticket under #4818 shows
the owner before-and-after pictures of the same shots before it lands. This
page holds the brief, the shot list, how to take the shots, and the "before"
set: today's `main` (2026-11-24, after #1798), at the High video preset. Each
later ticket adds its own page beside this one (an `after-<ticket>/` folder
and a page that links its pictures next to these).

**The fleet pictures are SwiftShader, not a GPU.** They were taken on the
fleet box with Chromium's software rasterizer (`--use-angle=swiftshader`).
The scene, the counts and the light are the game's own. Antialiasing,
texture filtering and shader precision can still differ from a real GPU, so
treat fine edges and soft gradients with care, and take a GPU set (below)
before judging those.

## The brief (owner, #4818, 2026-11-23)

The camps should read as natural ground, not as scattered props:

- **Shrubs** grow as natural clumps, not as single bushes spread evenly over
  the lawn.
- **Wild flowers** are a few single plants, not a carpet of flower models.
- **Ground foliage** is drawn by a shader that matches the blade grass, so
  the ground cover and the lawn read as one surface.

## The shots

Per camp (forest, cliff, cavestop, snow, canyon, spring, garden), a new
player's yard (no tier, no pieces), the leader where the plot puts them, the
camera at its start distance and stop:

| Shot | File |
|---|---|
| Day, start distance | `camp-3d-<terrain>-day-start.jpg` |
| Golden hour, start distance | `camp-3d-<terrain>-golden-start.jpg` |
| Night, start distance | `camp-3d-<terrain>-night-start.jpg` |
| Each time, farthest zoom (`--far`) | `camp-3d-<terrain>-<time>-far.jpg` |
| Each time, a lit yard (`--lit`) | `camp-3d-<terrain>-lit-<time>-start.jpg` |

The lit yard (`--lit`, for the fire, smoke and lamp tickets of #4858) is
the same camp with the house at tier 1 and seven pieces placed on
the free yard cells nearest the leader's start: a campfire, a campfire set,
an explorer's campfire set, a beach tiki torch, a stone lantern, a paper
lantern and an iron lantern. The plain house it stands has no chimney (no
house from tier 1 up does: [chimneys.md](chimneys.md)), so the chimney's
smoke is shot on Phanpy's tent instead (`--structure=phanpy-tent`, no `--lit`).

The far shots are taken for the Garden and the Forest. Every picture is
1920×1080 JPEG at quality 90, with the HUD, chat, toasts and the camp's own
chips hidden. The light is pinned with `__pmdTestApi.camp3d.setTimeOfDay`.

**Motion is on, and the clock is a film clock.** Fire, embers, smoke,
water and wind all move, and each shot is the frame the camp draws at that
shot's own fixed instant of page time, so a shot repeats from run to run
(see "The frozen clock" below). The first "before" set (day and golden,
2026-11-24 morning) was taken the old way, under reduced motion (`--still`):
flames held still, no embers or smoke, still water and grass. Compare a
ticket's pictures with "before" pictures taken in the same mode.

## How to take them

`scripts/capture-camp-3d-look.cjs`, from `apps/pmd-online/`:

```bash
node ../../scripts/fleet-e2e-bundle.mjs pmd-online   # or: pnpm run e2e:build
pnpm run e2e:serve &                                  # http://localhost:4201
node scripts/capture-camp-3d-look.cjs http://localhost:4201 <outDir> [terrain...] [--lit] [--night | --no-night] [--far] [--still] [--gpu]
```

- The terrains default to all seven. Each camp gets its own browser
  context: a fresh save, a fresh page and a fresh page clock, so a camp's
  pictures do not depend on which camps came before it in the call.
- `--night` shoots the night only (the day and golden shots are skipped),
  and `--no-night` the day and golden hour only (the night is skipped).
- `--lit` stages the lit yard first, the way the title capture's `camp3d`
  beat does (`scripts/title-capture/beats-v6.mjs`): the camp in 2D,
  `setHomeTier(1)`, the pieces into the bag with `addToBag`, each placed
  with `homeEditor.select`, `cursor` and `place` on the free cell nearest
  the leader, then a reload into 3D. The script prints where each piece
  went, and names any piece it could not place.
- `--still` is the old mode: the page is opened with
  `reducedMotion: 'reduce'` and the camp held with `camp3d.pace` for the
  screenshot. No film clock.
- **Split a run by terrain.** Under SwiftShader a frame of a lawn camp at
  1080p takes about ten seconds, so one camp costs 5 to 15 minutes. One or
  two camps a call keeps each call short, and the calls can share an
  `<outDir>`: `counts.json` there is merged, never overwritten. Two calls
  running at once need separate folders.
- `--far` adds each time at the farthest zoom (mouse-wheel steps away from
  the middle of the canvas until the camera's distance stops growing, then
  until the eased zoom stands).
- **On a real GPU,** add `--gpu`: it drops the SwiftShader flags so Chromium
  uses the machine's GPU. Check the `gpu` field in `counts.json` names the
  real renderer, not SwiftShader. A GPU run is minutes for all seven.
- **On a loaded box,** set `CAMP_LOOK_WAIT_MS=1500000`. Each step waits
  300 s by default (a camp's frames, a shot's frames, the screenshot). On
  2026-11-24 a SwiftShader shot took about 13 minutes on the fleet box,
  nearly all of it the screenshot, and every 300 s wait failed, on `main`'s
  build too ([shrub-builds.md](shrub-builds.md#how-these-were-taken)).
- `--structure=<tent|house|hero|dome|hut>` stands that home first (the
  save's tier, house pick and hero), and `--time=<day|golden|night>` shoots
  one time only ([house-door.md](house-door.md), the door's facing).
- The script prints each shot's counts (grass blades, wild flowers, the
  foliage, pieces and fires) beside its file and writes them to
  `<outDir>/counts.json`, with the shot's mode (`motion`) and film time
  (`filmMs`).

What the script waits for before a camp's shots: the camp's frames
(`camp3d.state().frames`), the house model (`counts.houseHeld === false`),
with `--lit` the placed pieces (`counts.pieces`), the lawn
(`counts.grass > 0`) and the first wild flower (`counts.wildFlowers > 0`,
at most two minutes; neither on the Snow, which grows no grass and no
flowers), and the counts (grass, wild flowers, foliage, models, pieces,
fires) unchanged over three reads.

### The frozen clock

The camp animates only off the rAF time `Camp3dScene.draw` is handed: the
fire's flicker and particles, the water, the grass's wind and the lamps all
read it. So the page carries the title capture's page clock,
`scripts/title-capture/virtual-clock.js`, injected before the app's first
line. It passes straight through to the browser's own clock until it is
frozen, so booting and loading cost what they always cost.

For each shot the script pins the light and lets the camp draw four frames
in real time. Then it calls `__tcClock.freeze(at)` with that shot's film
time, advances four film frames of 1/30 s (`__tcClock.advance`, each one
camp draw), takes the screenshot and thaws. The film times are fixed per
shot, in ms of the page's `performance.now()`:

| Shot | Film time |
|---|---|
| Day, golden, night at the start distance | 20, 25, 30 minutes |
| Day, golden, night at the farthest zoom | 35, 40, 45 minutes |

They are the same with or without `--night` and `--far`, so a shot taken
alone freezes at the same instant as in a full run. `freeze(at)` jumps the
clock forward, and every timer that falls due in the jump runs on the first
film frame. If a camp is still loading at its first film time (more than
20 minutes into its page), the script freezes just after now instead and
says so: that shot is not repeatable. While frozen the page asks the browser
for no frames, so the screenshot takes a second or two even under
SwiftShader, without `camp3d.pace`.

## Before (today's main, High, SwiftShader)

Foliage is `camp3d.state().counts.foliage`: near and far trees, ferns,
bushes, shrubs, rocks and contact shadows. Grass is blades drawn, wild
flowers are plants drawn.

**Not taken yet: the Garden (start and far) and the Forest's far shots.**
On the fleet box the Garden's screenshot timed out (300 s) on both tries,
even with the camp held still, while every other camp's took seconds. The
cause is not found yet. Its wild flowers also counted 0 on two of its three
boots. Take those on a GPU, or retry alone:
`node scripts/capture-camp-3d-look.cjs <baseUrl> <outDir> garden --far`,
then `forest --far`.

**Not taken yet: the motion set (#4858).** The night shots and the lit
yard's day, golden and night shots, for the Spring and the Forest at High,
are still to take. The fleet job that added `--night`, `--lit` and the film
clock could not run a browser, so none of those shots exist yet, and nobody
has yet checked that two runs give byte-identical pictures. Take them with:

```bash
node scripts/capture-camp-3d-look.cjs http://localhost:4201 docs/handoffs/camp-3d-look/before spring forest --night
node scripts/capture-camp-3d-look.cjs http://localhost:4201 docs/handoffs/camp-3d-look/before spring forest --lit
```

Then add their rows here. The Forest (day, golden, night) and the Spring's
lit yard (day, golden, night) were taken from `main` at f43c458d8 for the
flame ticket, in [`before-flame/`](before-flame/) (see
[flame.md](flame.md)); `--lit` needed a fix to the script first. The same
six were taken again from `main` at 11ef3874d for the smoke ticket, in
[`before-smoke/`](before-smoke/) (see [smoke.md](smoke.md)). Before
trusting the clock, run one shot twice
into two folders and `cmp` the JPEGs. One thing could keep two runs apart:
a Pokémon card's animation runs from the moment its role started
(`PmdBillboard.play`), which is real time, so a leader that walked in
before the freeze may show another frame of its Idle.

<!-- table:before -->

| Camp | Day | Golden hour | Far (day, golden) | Grass | Wild flowers | Foliage (near trees, far trees, ferns, bushes, shrubs, rocks) |
|---|---|---|---|---|---|---|
| Forest | [day](before/camp-3d-forest-day-start.jpg) | [golden](before/camp-3d-forest-golden-start.jpg) | — | 244,800 | 186 | 557, 2266, 349, 199, 99, 124 |
| Cliff | [day](before/camp-3d-cliff-day-start.jpg) | [golden](before/camp-3d-cliff-golden-start.jpg) | — | 122,400 | 92 | 299, 1184, 8, 12, 24, 29 |
| Cave Stop | [day](before/camp-3d-cavestop-day-start.jpg) | [golden](before/camp-3d-cavestop-golden-start.jpg) | — | 171,360 | 24 | 278, 1579, 430, 115, 55, 404 |
| Snow | [day](before/camp-3d-snow-day-start.jpg) | [golden](before/camp-3d-snow-golden-start.jpg) | — | 0 | 0 | 354, 1842, 0, 47, 40, 155 |
| Canyon | [day](before/camp-3d-canyon-day-start.jpg) | [golden](before/camp-3d-canyon-golden-start.jpg) | — | 85,952 | 41 | 434, 2288, 8, 47, 41, 68 |
| Spring | [day](before/camp-3d-spring-day-start.jpg) | [golden](before/camp-3d-spring-golden-start.jpg) | — | 208,080 | 137 | 568, 2304, 351, 121, 75, 89 |
| Garden | not taken | | | | | |

## After: every camp at the end of the review (High, SwiftShader)

The finished tree of #4818's look tickets (2026-11-25, `main` at 01c6ecd00:
the clumps on all seven camps, the Garden's natural hedges, the wild flowers
as singles and the shader ground cover), the same shots as the before set:
each camp's start distance at day and golden hour, and the farthest zoom for
the Garden and the Forest. The pictures are in [`after/`](after/) and their
counts in `after/counts.json`. Doc 67 §14.10 says what changed.

<!-- table:after -->

| Camp | Before (day, golden) | After (day, golden) | After, far (day, golden) | Bushes, shrubs | Wild flowers | Ground cover | Blades |
|---|---|---|---|---|---|---|---|
| Forest | [day](before/camp-3d-forest-day-start.jpg), [golden](before/camp-3d-forest-golden-start.jpg) | [day](after/camp-3d-forest-day-start.jpg), [golden](after/camp-3d-forest-golden-start.jpg) | [day](after/camp-3d-forest-day-far.jpg), [golden](after/camp-3d-forest-golden-far.jpg) | 199 → 68, 99 → 40 | 186 → 5 | 0 → 10,710 | 244,800 → 244,800 |
| Cliff | [day](before/camp-3d-cliff-day-start.jpg), [golden](before/camp-3d-cliff-golden-start.jpg) | [day](after/camp-3d-cliff-day-start.jpg), [golden](after/camp-3d-cliff-golden-start.jpg) | — | 12 → 5, 24 → 8 | 92 → 4 | 0 → 3,230 | 122,400 → 122,400 |
| Cave Stop | [day](before/camp-3d-cavestop-day-start.jpg), [golden](before/camp-3d-cavestop-golden-start.jpg) | [day](after/camp-3d-cavestop-day-start.jpg), [golden](after/camp-3d-cavestop-golden-start.jpg) | — | 115 → 42, 55 → 21 | 24 → 2 | 0 → 6,878 | 171,360 → 171,360 |
| Snow | [day](before/camp-3d-snow-day-start.jpg), [golden](before/camp-3d-snow-golden-start.jpg) | [day](after/camp-3d-snow-day-start.jpg), [golden](after/camp-3d-snow-golden-start.jpg) | — | 47 → 17, 40 → 9 | none | none (no lawn) | none (no lawn) |
| Canyon | [day](before/camp-3d-canyon-day-start.jpg), [golden](before/camp-3d-canyon-golden-start.jpg) | [day](after/camp-3d-canyon-day-start.jpg), [golden](after/camp-3d-canyon-golden-start.jpg) | — | 47 → 8, 41 → 14 | 41 → 4 | 0 → 2,896 | 85,952 → 85,952 |
| Spring | [day](before/camp-3d-spring-day-start.jpg), [golden](before/camp-3d-spring-golden-start.jpg) | [day](after/camp-3d-spring-day-start.jpg), [golden](after/camp-3d-spring-golden-start.jpg) | — | 121 → 67, 75 → 53 | 137 → 3 | 0 → 7,488 | 208,080 → 208,080 |
| Garden | [day](shrub-builds/camp-3d-garden-day-start.jpg), [golden](shrub-builds/camp-3d-garden-golden-start.jpg) (shrub-builds) | [day](after/camp-3d-garden-day-start.jpg), [golden](after/camp-3d-garden-golden-start.jpg) | [day](after/camp-3d-garden-day-far.jpg), [golden](after/camp-3d-garden-golden-far.jpg) | 176 → 119, 84 → 41 | 184 → 6 | 0 → 9,384 | 244,800 → 244,800 |

How to read the table:

- **Counts are what the shot drew,** `camp3d.state().counts` at the day
  start shot (the golden shot's are the same). Bushes include the Garden's
  hedge plants. Ground cover is plants in both of its draws. Blades are the
  lawn's blades drawn.
- **Before is `before/`** for six camps. That set has no Garden, because the
  Garden's screenshot timed out there. Its before is the same shot from
  [shrub-builds](shrub-builds.md), which is `main` with the new crown builds
  and nothing else of the review: the old scatter, the old hedges, the
  flower drifts and no ground cover. Its foliage counts match `main`'s.
  No before set has far shots.
- **Before and after differ in mode.** The before set was taken still
  (`--still`, reduced motion). The after set was taken with motion on under
  the film clock, the script's default since #4858. In a new player's yard
  that changes the grass's lean in the wind, and nothing else in the frame.
- **The grass is the same** on every camp, before and after: the review
  did not touch the lawn.

**How the set was taken, and why each camp was taken alone.** The first
pass ran three capture browsers at once (Forest and Garden, then Cliff,
Cave Stop and Snow, then Canyon and Spring) on the fleet box's four CPUs,
which other jobs shared (load 10 to 21). Under that load no wild flower
landed in any camp ("no wild flowers after 120s", and still none half an
hour into the page), and almost no scenery model did: the tent stood as
its 2D picture and the camps' rocks, fences and dead trees were missing.
`PmdModelLibrary` gives a model 8 s for its HEAD and 30 s for its file
(`BALANCE.modelHeadTimeoutMs`, `modelFileTimeoutMs`) before it falls
back, and a SwiftShader frame then took ten seconds or more. Taken one
camp at a time, every camp's flowers and models landed within two minutes
of its page (`models` 5 to 7 a camp in `after/counts.json`), so every picture linked above is from a call of its own (one
camp a call, nothing else capturing). The first pass is not kept.

**The wild flowers drawn are the built game's**, a few under each camp's
singles in the spec (`camp-3d-wild-flowers.spec.ts`: Forest 6, Garden 6,
Spring 5, Cliff 4, Canyon 4, Cave Stop 3) where a scenery model's or a
sign's keep-out takes a spot. Earlier sets drew the same: the Spring 3 in
[after-atmosphere](after-atmosphere/) and [after-falls](after-falls/), the
Forest 5 in [flowers.md](flowers.md).

**The camera is not where the before set had it.** Since #1849 the camp
opens on a close shot of the leader and the home's front, so the after
start shots frame the house where the before shots framed the yard and
the camp round it. For the layout, read the counts column, which counts
the whole camp, and the far shots.

What to look at in the after pictures:

- **Garden, far (day):** both side hedges run unbroken and uneven along
  their tops, the specimen shrubs (two blue hydrangeas, a pink azalea)
  stand alone in the meadows, and the singles stand apart in the beds:
  yellow tulips, white pansies. The lawn is clover with white daisy specks.
- **Forest, far:** the clumps at the trees' feet and by the rocks with
  open lawn between them, fewer ferns before the lens, and the ground
  cover's leaf litter in the lawn's foreground.
- **Cave Stop, day:** the shade clumps at the ring's top corners beside
  the cave mouth, and the camera-side wall bare. Its two singles stand
  outside this frame.
- **Spring and Canyon:** most of their clumps stand outside the start shot
  (the pool's ledge, the river's banks). The Canyon's straw lies pale over
  the bunchgrass.
- **Cliff, day:** a single windflower on the ledge's lawn and lavender by
  the few small, squat clumps on the ridge (top of the frame), and nothing
  between the fences at the lip and the drop.
- **Snow:** the field bare round the dais; its clumps are on the drifts,
  outside the frame.

### Retake the set on a real GPU

The pictures above are SwiftShader. For leaf edges, the ground cover's cut
outlines and soft light, an operator retakes them on a machine with a GPU:

1. From `apps/pmd-online/`, build and serve the e2e app:
   `pnpm run e2e:build`, then `pnpm run e2e:serve &` (http://localhost:4201).
2. Take all seven camps, day and golden hour, into a new folder:
   `node scripts/capture-camp-3d-look.cjs http://localhost:4201 docs/handoffs/camp-3d-look/after-gpu --no-night --gpu`.
3. Take the far shots of the Garden and the Forest into the same folder:
   `node scripts/capture-camp-3d-look.cjs http://localhost:4201 docs/handoffs/camp-3d-look/after-gpu garden forest --no-night --far --gpu`.
   (`counts.json` there is merged, so the second call adds to the first.)
4. Check `after-gpu/counts.json`: every row's `gpu` must name the machine's
   GPU, not SwiftShader, and `preset` must be `high`.
5. Check every lawn camp's row counts its wild flowers (`wildFlowers` above
   0: Forest 6, Garden 6, Spring 5, Cliff 4, Canyon 4, Cave Stop 3; the Snow
   has none) and its scenery (`models` above 0). If a row has 0, take that
   camp again on its own.
6. For a fair pair, take the before set on the same GPU from a checkout
   of a2f8c4f42, the commit that took the SwiftShader before set: its own
   build and its own script, with `--gpu` (and `--far` for the Garden and
   the Forest). That script shoots day and golden hour only, held still, so
   take the after set with `--still` too for that pair.
7. Add an "After on a GPU" column to the table above.

## Later tickets

- [water.md](water.md): camp water at camp scale (after-water/).
- [atmosphere.md](atmosphere.md): haze by time of day, height mist on
  Medium and up, a sky that meets the haze (after-atmosphere/, with the
  Forest's befores in before-atmosphere/).
- [falls.md](falls.md): the Spring's falls move, with mist and foam at the foot (before-falls/, after-falls/).
- [fire-followup.md](fire-followup.md): a cluster of fires held warm at night, and the small flames' rows checked by eye (fire-followup/).
- [chimneys.md](chimneys.md): chimney smoke on a camp house whose model has a flue. Only Phanpy's starter tent has one; no house from tier 1 up does (chimneys/, after-chimneys/).
- [fidelity.md](fidelity.md): the shared systems against the models (#4819): the ground's grit, the Forest's tree and fern palettes, the blades' shading, a back-lit foliage rim; High day and night, Low day (fidelity/).
- [look-rows.md](look-rows.md): each camp's look rows under the shared rig and grade (#4819): the bright floors' nights, the lawns' color, the Spring's golden sun; measured, two High day pictures (look-rows/).
