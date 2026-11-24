# 3D camps: wild flowers as a few singles (#4818)

The owner, 2026-11-23, on the bloom-model drifts of PR 1778 and PR 1782:
they "look very ugly and out of place, those types of flowers need to be
planted or should be sparse". This ticket keeps the models and replaces the
drifts with a few SINGLE plants a camp. The player's planted beds
(`camp-3d-garden.ts`, `camp-3d-flower.ts`) are unchanged.

**Not for auto-land: the owner approves the pictures.** "A few singles", not
"none", was decided at planning; a camp can be zeroed from these pictures
by dropping its `cover.wildFlowers` row.

## What changed

- `scatterWildFlowers` grows singles, never a drift. Each plant stands at
  least `CAMP_3D.wildFlowers.spacing` (3 units) from any other. It grows on
  the open lawn, never in the long grass, and off every keep-out, sign and
  hedge (`campFlowerKeepOut`, unchanged). A water kind (the lotus) gets one.
- The kinds go every kind once, then by weight (`singleKinds`), and each
  camp's list is trimmed so every listed kind has a plant.
- Singles are not thinned by density. Medium, High and Ultra draw every
  single. Low and the software row still draw none and fetch none.
- `wildFlowers.triangleBudget` is 10,000 (it was 300,000 times the
  density). The heaviest camp is the Cliff, at 9,068. `maxKinds` stays 5.
- The Forest drops the windflower, so `wildFlowerDrawBudget.full.main` is 8
  (from 10).

## Counts (unit spec, a new player's yard, every preset from Medium up)

| Camp | Kinds now | Plants before (Medium / High / Ultra) | Plants now | Triangles before (Ultra) | Triangles now |
|---|---|---|---|---|---|
| Forest | daisy, poppy, bellflower, lotus | 129 / 191 / 227 | 6 (5 + 1 lotus) | 287,948 | 7,546 |
| Garden | tulip, pansy, rose, hyacinth (in its beds) | 130 / 180 / 214 | 6 | 292,256 | 7,932 |
| Spring | hyacinth, lily (shore), lotus | 104 / 145 / 172 | 5 (4 + 1 lotus) | 211,588 | 6,167 |
| Cliff | windflower, lavender | 60 / 84 / 98 | 4 | 209,996 | 9,068 |
| Cave Stop | bellflower, orchid | 17 / 25 / 29 | 3 | 34,713 | 3,591 |
| Canyon | sunflower, poppy | 28 / 41 / 45 | 4 | 65,120 | 4,794 |
| Snow | none | 0 | 0 | 0 | 0 |

In the built game at High, the Forest draws 5. A scenery model's keep-out
takes the sixth. Before this change it drew 186 there
(`before/counts.json`).

## Pictures (High, SwiftShader)

| Camp | Before, day | After, day | Before, golden | After, golden | Wild flowers drawn, before / after |
|---|---|---|---|---|---|
| Forest | [day](before/camp-3d-forest-day-start.jpg) | [day](flowers/camp-3d-forest-day-start.jpg) | [golden](before/camp-3d-forest-golden-start.jpg) | not taken | 186 / 5 |
| Garden | not taken | not taken | not taken | not taken | — |
| Spring | [day](before/camp-3d-spring-day-start.jpg) | not taken | [golden](before/camp-3d-spring-golden-start.jpg) | not taken | 137 / — |
| Cliff | [day](before/camp-3d-cliff-day-start.jpg) | not taken | [golden](before/camp-3d-cliff-golden-start.jpg) | not taken | 92 / — |
| Cave Stop | [day](before/camp-3d-cavestop-day-start.jpg) | not taken | [golden](before/camp-3d-cavestop-golden-start.jpg) | not taken | 24 / — |
| Canyon | [day](before/camp-3d-canyon-day-start.jpg) | not taken | [golden](before/camp-3d-canyon-golden-start.jpg) | not taken | 41 / — |

**Most after pictures are not taken yet.** On the fleet box each 1080p
SwiftShader screenshot took about 300 s. The browser closed after the
Forest's day shot, on both runs, and the first run counted 0 flowers
because the two-minute flower wait ran out while the models were still
loading. A probe at 640×360 counted the Forest's 5 within 20 s. Take the
rest on a GPU, one camp a call:

```bash
node scripts/capture-camp-3d-look.cjs http://localhost:4201 docs/handoffs/camp-3d-look/flowers <terrain> --gpu
```

## Behavior (decided)

- Singles are never thinned by density. With five or six plants, density
  thinning dropped a camp's only plant of a kind first (the Forest's
  bellflower vanished at High) and saved a few thousand triangles.
- Kind lists are trimmed to two to four kinds a camp: the Forest drops the
  windflower, the Garden the cosmos, the Spring the orchid, the Cliff the
  cosmos and the Canyon the mum.
- The test "the Garden stands more blooms in its camp than any other camp"
  is gone. With a few singles a camp it no longer describes the brief. Each
  camp's exact singles are in the spec's `SINGLES` table.
