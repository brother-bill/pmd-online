# 3D camps: wild flowers from the bloom models on every camp (Garden first)

Follows #1778, which gave the Forest wild flowers made from the shipped
`flower_<species>_bloom` models (`docs/handoffs/2026-11-23-camp-wild-flowers.md`).
The owner approved that look and disliked the old procedural heads ("ugly and
too jagged"). Every other camp but the Snow now grows the models too, and the
procedural heads and stems are gone from the code.

Not auto-land: the operator screenshots each camp on High first (list below).

## Commits

One per camp, then the cleanup:

1. Garden: tulip, rose, pansy, cosmos, hyacinth in dense drifts in its beds.
2. Spring: lotus afloat in the pool, lilies on its shore, hyacinth and orchid on the banks.
3. Cliff: lavender, windflower, cosmos in small windswept drifts.
4. Cave Stop: a few bellflowers and orchids in the shade.
5. Canyon: sparse dry clumps of sunflower, poppy and mum.
6. Removal of the procedural heads and stems.

The Snow stays bare. It had no flower patches before either.

## The system, reused, with three optional additions

`scatterWildFlowers`, `CampWildFlowers`, the phone tier, the drift-whole
share, the 300,000 × density triangle cap, Low and software drawing none: all
unchanged. The Forest's scatter is unchanged too: still 64 drifts and 227
plants, pinned by its existing tests. The biome row (`CampBiomeWildFlowers`)
gained three optional fields. A camp without them scatters exactly as before.

| Field | What | Used by |
|---|---|---|
| `scatter` | The camp's own `CAMP_3D.wildFlowers` numbers by name (colonies, drift and plant counts, radius, gap, water and shore drifts) | every new camp |
| `areas` | Painting-px beds the meadow's colonies are seeded in, by area; no plant outside them | Garden (its old `flowerAreas`, one `GARDEN_BEDS` const) |
| `shore` | Kinds grown in `shoreDrifts` drifts on dry lawn with water within `shoreWithin` (1.4) units | Spring (lily) |

There is also one new keep-out: `campFlowerKeepOut(facts, worldPerPx, hedges)`
keeps every bloom `HEDGE_BUSH_REACH × scale + hedgeClear` (0.61 × 0.52 + 0.2)
off each Garden hedge bush, so the beds run along the hedges, never into them.
`HEDGE_BUSH_REACH` is `bush()`'s widest card off its axis, measured at 0.607.

## Per camp, before and after

"Before" is the procedural heads (28 triangles each: head 18, stem 10) and
their 2 draws at EVERY preset, Low and software included. "After" is plants
and triangles at the phone tiers' measured counts, 0 draws on Low and
software, 2 a kind from Medium up. Measured on each camp's real heightmap,
map, ways off and stall for a new player's yard. All of it is held exactly
by `camp-3d-wild-flowers.spec.ts` (`CAMPS`).

| Camp | Preset | Before: heads / triangles / draws | After: plants / triangles / draws | Cap |
|---|---|---|---|---|
| Garden | software | 170 / 4,760 / 2 | 0 / 0 / 0 | 0 |
| | low | 681 / 19,068 / 2 | 0 / 0 / 0 | 0 |
| | medium | 1,022 / 28,616 / 2 | 130 / 178,074 / 10 | 180,000 |
| | high | 1,448 / 40,544 / 2 | 180 / 244,678 / 10 | 255,000 |
| | ultra | 1,704 / 47,712 / 2 | 214 / 292,256 / 10 | 300,000 |
| Spring | software | 29 / 812 / 2 | 0 / 0 / 0 | 0 |
| | low | 116 / 3,248 / 2 | 0 / 0 / 0 | 0 |
| | medium | 174 / 4,872 / 2 | 104 / 127,426 / 8 | 180,000 |
| | high | 246 / 6,888 / 2 | 145 / 178,151 / 8 | 255,000 |
| | ultra | 290 / 8,120 / 2 | 172 / 211,588 / 8 | 300,000 |
| Cliff | software | 52 / 1,456 / 2 | 0 / 0 / 0 | 0 |
| | low | 210 / 5,880 / 2 | 0 / 0 / 0 | 0 |
| | medium | 315 / 8,820 / 2 | 60 / 126,605 / 6 | 180,000 |
| | high | 446 / 12,488 / 2 | 84 / 175,592 / 6 | 255,000 |
| | ultra | 525 / 14,700 / 2 | 98 / 209,996 / 6 | 300,000 |
| Cave Stop | software | 13 / 364 / 2 | 0 / 0 / 0 | 0 |
| | low | 54 / 1,512 / 2 | 0 / 0 / 0 | 0 |
| | medium | 82 / 2,296 / 2 | 17 / 20,349 / 4 | 180,000 |
| | high | 116 / 3,248 / 2 | 25 / 29,925 / 4 | 255,000 |
| | ultra | 137 / 3,836 / 2 | 29 / 34,713 / 4 | 300,000 |
| Canyon | software | 51 / 1,428 / 2 | 0 / 0 / 0 | 0 |
| | low | 205 / 5,740 / 2 | 0 / 0 / 0 | 0 |
| | medium | 308 / 8,624 / 2 | 28 / 40,088 / 6 | 180,000 |
| | high | 436 / 12,208 / 2 | 41 / 60,327 / 6 | 255,000 |
| | ultra | 514 / 14,392 / 2 | 45 / 65,120 / 6 | 300,000 |
| Forest (#1778, unchanged) | ultra | 1,741 / 48,748 / 2 | 227 / 287,948 / 10 | 300,000 |
| Snow | all | 0 | 0 | |

- Every camp stays under its cap at every preset. The Garden comes closest:
  292,256 of 300,000 at Ultra and 178,074 of 180,000 at Medium.
- Low and software are cheaper on every camp than before: they lose the
  heads' triangles and their 2 draws, and fetch neither the chunk nor a model.
- **The Garden is the most flowered camp.** All 214 of its plants stand inside
  the camp, against the Forest's 103 of 227. The spec holds that the Garden
  draws more blooms inside its camp than any other camp at Medium, High and
  Ultra.

### Draw budgets

- `drawBudget` (the Forest case) is unchanged: Full main 77, Light main 74.
  The Forest already drew no heads.
- `worldCalls` went from 53 to 51, the heads' and stems' two draws gone.
- `wildFlowerDrawBudget` (Forest, 10) is unchanged. Each other camp adds 2 a
  kind once its models stand, at most `maxKinds` 5, which `worldCalls` counts:
  Garden 10, Spring 8, Cliff 6, Canyon 6, Cave Stop 4. That replaces the 2 its
  heads drew at every tier, so each camp's Light pass loses 2 main draws.
- The camp chunk spec passes with its ceiling unchanged. The host now imports
  `hedgeBushes`, which was already in the chunk.

## The cover did not move

The heads' patches drew from the cover's one stream (`mulberry32(77)`) ahead
of the ferns, bushes and rocks. Deleting them would have moved every camp's
cover. `spendRetiredFlowerDraws` (`camp-3d-foliage.ts`) spends exactly the
same draws and builds nothing. `flowerPatches`, `flowerPatchWithin` and
`flowerAreas` stay for that reason, and their comments say so. A new spec
in `camp-3d-biome.spec.ts` holds it: an FNV hash of every remaining
instanced draw's matrices and tints, at Ultra, on all seven camps, recorded
on the pre-removal sources (`HEAD~1` checked out over the four source files)
and equal after the removal.

Removed: `flowerHead()` and `flowerStem()`, the foliage's head and stem
meshes, `FoliageCounts.flowers`, `CAMP_3D.cover.flowerFloor` and every
`flowerColours` (the spender's two color picks are bare draws). No e2e spec
or test-API reader used `foliage.flowers`; plants drawn are
`Camp3dCounts.wildFlowers`.

## Behavior (decided)

- **Lily on the Spring's shore, not afloat.** The shipped lily is a garden
  lily (white, yellow, red, black, on a stem), not a water lily. Floating it
  would lay a stemmed plant flat on the pool, so "lotus and lily at the water"
  became the lotus in the shallows and the lily in drifts on the dry lawn at
  the water's edge (the new `shore` kinds). The spec still holds that only the
  lotus floats, and that no other bloom stands in water.
- **Cave Stop has two kinds.** The brief named two (bellflower, orchid), so
  the rows spec now allows two to five kinds, where it said three to five.
- **The Garden's density is held by the cap, not raised over it.** 300,000 ×
  density is the budget. The Garden reads most flowered because every one of
  its colonies grows inside the camp, in its beds (`inCamp` 1, `areas`),
  with drifts of 3 to 6 plants (`plants`, `gap` 0.24) where the Forest's are
  2 to 5. Its colony count (26) is the most that fits the cap.
- **The beds are the Garden's old `flowerAreas`**, named once as
  `GARDEN_BEDS`: the meadows behind each hedge, beside the path, and the
  lawn round the stump. With the hedge keep-out, the drifts end up along the
  hedges. `meadowFloor` is 1 there: a tended bed isn't kept to the lawn's
  wild meadows.
- **Sparse camps by numbers, not a new rule.** Cave Stop: 10 colonies of one
  or two drifts of 2 to 3. Canyon: 10 colonies of one or two tight clumps
  (radius 0.45) of 3 to 5. Cliff: 16 colonies, drifts of 2 to 4.
- **Colors** come from each species' own list, picked for the place: the
  Spring's cool white, blue and lilac; the Canyon's yellow, orange and red;
  the Cave Stop's blue, purple and white.
- **No per-camp wind.** "In the wind" on the Cliff is the lawn's field wind,
  which every bloom already takes (`wildFlowers.wind` 0.45). A camp-only
  wind would need plumbing through `CampWildFlowers`, so it is left for after
  the capture.
- **Commits.** One per camp, then the removal. The removal commit was first
  made as a WIP commit and then amended with its specs.

## For the operator: what to capture (High)

For each camp, golden hour, the default camera on the leader at the arrival
spot:

1. Garden: the beds either side of the path and round the stump, with the
   drifts running along the hedges and none in the path or a hedge.
2. Spring: the lotus in the pool's shallows and the lilies on its shore, then
   hyacinths and orchids on the lawn round it.
3. Cliff: the lavender, windflower and cosmos drifts on the ledge, none past
   the drop.
4. Cave Stop: the few bellflowers and orchids in the hollow.
5. Canyon: the dry clumps on the floor, none in the river.
6. Any camp at Medium (fewer drifts) and Low (none) from the same spot.

## Follow-ups (not done)

- Counts are the first that fit the cap. The owner may want the sparse camps
  sparser or fuller (`wildFlowers.scatter.colonies` in each row).
- The Garden's Gracidea stump could take a ring of gracidea blooms (shipped,
  1,194 triangles) as authored scenery. Not done: the brief named the bed
  species.

## Verification

- `pnpm run typecheck` (all five projects): pass.
- `pnpm run lint`: pass, 0 errors. Its 143 warnings are the existing ones:
  `eslint --no-cache` over every touched file reports nothing.
  `pnpm run lint:spelling`: pass after this note.
- `pnpm run test:dir src/app/features/home`: 206 files, 6,316 passed, 15
  skipped. The camp chunk spec passes.
- `pnpm run test` (full suite): 1,629 files, 29,043 tests passed, 17 skipped.
- e2e: not run. No e2e spec was added or changed.
- The numbers above come from a throwaway probe spec (not committed) that
  builds each camp as the scene does, and its Forest rows reproduced #1778's
  recorded numbers exactly (1,741 heads, 227 plants, 287,948 triangles).
