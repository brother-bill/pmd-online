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
| Day, farthest zoom (`--far`) | `camp-3d-<terrain>-day-far.jpg` |
| Golden hour, farthest zoom (`--far`) | `camp-3d-<terrain>-golden-far.jpg` |

The far shots are taken for the Garden and the Forest. Every picture is
1920×1080 JPEG at quality 90, with the HUD, chat, toasts and the camp's own
chips hidden, and with reduced motion so a frame repeats exactly. The light
is pinned with `__pmdTestApi.camp3d.setTimeOfDay`.

## How to take them

`scripts/capture-camp-3d-look.cjs`, from `apps/pmd-online/`:

```bash
node ../../scripts/fleet-e2e-bundle.mjs pmd-online   # or: pnpm run e2e:build
pnpm run e2e:serve &                                  # http://localhost:4201
node scripts/capture-camp-3d-look.cjs http://localhost:4201 <outDir> [terrain...] [--far] [--gpu]
```

- The terrains default to all seven. One boot serves every camp it is given:
  the first is picked on the square, and each later one is picked on the
  plot, which restages the yard on the new ground in place.
- **Split a run by terrain.** Under SwiftShader a frame of a lawn camp at
  1080p takes about ten seconds, so one camp costs 2 to 5 minutes. Two or
  three camps a call keeps each call well under ten minutes, and the
  calls can share an `<outDir>`: `counts.json` there is merged, never
  overwritten. Two calls running at once need separate folders.
- `--far` adds both times at the farthest zoom (mouse-wheel steps away from
  the middle of the canvas until the camera's distance stops growing). It
  comes after a camp's start shots, so the zoom carries into the next camp
  of the same call; give `--far` camps their own call.
- **On a real GPU,** add `--gpu`: it drops the SwiftShader flags so Chromium
  uses the machine's GPU. Check the `gpu` field in `counts.json` names the
  real renderer, not SwiftShader. A GPU run is minutes for all seven.
- The script prints each shot's counts (grass blades, wild flowers and the
  foliage) beside its file and writes them to `<outDir>/counts.json`.

What the script waits for before a camp's shots: the camp's frames
(`camp3d.state().frames`), the house model (`counts.houseHeld === false`),
the lawn (`counts.grass > 0`) and the first wild flower (`counts.wildFlowers > 0`,
at most two minutes; neither on the Snow, which grows no grass and no
flowers), and the counts (grass, wild flowers, foliage, models) unchanged over three
reads. For each shot it pins the light, waits four drawn frames, then holds
the camp still with `camp3d.pace` for the screenshot. Drawing on, a
software frame kept the compositor busy and one screenshot took four
minutes; held, it takes a second or two.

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
