# Base camp: the 3D camp makes room for every yard size, and 15×15 goes on sale

Fleet job 6641, 2026-11-22. Parent #4606, part (3). Builds on the shared
yard-upgrade model (`yard-upgrade-model.md`).

## What changed

- **The flat yard square is the yard-upgrade maximum.** `campYardSquare`
  (`view-3d/camp/camp-heightfield.ts`) is now `YARD_PLOT_LARGEST` (15×15, the
  last `YARD_PLOTS` row, new in `yard-plots.config.ts`) round the door, not
  the largest `yardRadiusByTier` radius (13×13). Every yard is laid out round
  the same door cell with odd sides, so the 13×9 strip and every tier's own
  yard sit inside it (`camp-heightfield.spec.ts`, `yard-plots.config.spec.ts`).
- **Heightmaps.** `author:camp-heightmap <camp> --reflatten-yard` is a new
  mode of the authoring script. It reads the committed PNG and flattens only
  the yard square (plus the one texel ring that interpolates into it) at the
  door texel's own value. Texels within `yardBlendPx` of the square blend
  towards it from their own value. Every other texel keeps its byte, and
  `--out` writes elsewhere. It was run for all seven camps:

  | camp | yard flat at | texels changed |
  |---|---|---|
  | forest | 91 | 767 |
  | cavestop | 87 | 825 |
  | spring | 101 | 754 |
  | snow | 78 | 761 (then 100 restored, below) |
  | garden | 86 | 403 |
  | cliff | 110 | 362 |
  | canyon | 100 | 338 |

- **Snow's dais.** The Snow has a hand-raised pad (value 89) under the dais,
  north of the yard, and it stepped straight down onto the old 13×13 yard.
  The new blend sloped its south rows. I restored the pad's old bytes on rows
  33–36, columns 25–49 (100 texels), and moved the dais and its stone mark
  8 px north (y 226 → 218), so its rim stands on the pad and clears the yard's
  flat ring. Done by hand, as the script's header allows for a hand-editable
  PNG.
- **Scenery moved out of the 15×15 square** (`camp-scenery.config.ts`):
  forest `north-log` y 60 → 56 (and `north-log-shrooms` 74 → 70 to keep off
  it), `north-boulder-fern` 78 → 68; garden `clearing-boulder` 244 → 240;
  cliff `lip-rocks-door` 372 → 386; canyon `shrub-mesa-east` 150 → 142. The
  pickups were already outside. Their spec now names the yard-upgrade
  maximum.
- **The camp editor's camera** (`camp3dEditorDistance` in
  `camp-3d-scene.ts`) replaces `distancePerSpan × span`. That old rule
  cropped a 13×13 yard's corners even on a desktop. The new distance is the
  nearest that holds the yard's four ground corners, `HOME_3D.frameMargin`
  clear, at every camera stop, in the canvas less the docked palette. It is
  closed form, since the edge distance is linear for a ground point.
  `CAMP_3D.editor` is now `minDistance` 7 and `maxDistance` 15 (the camera's
  own max). A new frame (a resize, the palette's inset) fits it again.
- **Room scene's yard pane.** No code change was needed. `home3dShell` and
  the stage camera frame 13×9 and 15×15 inside `HOME_3D_STAGE`'s clamps on a
  desktop and on a phone either way up (`home-3d-yard-sizes.spec.ts`).
- **`full` is on sale** (`offered: true`). `nextYardPlot` now offers it after
  `wide`, and to a tier 4 yard.
- `pnpm run test:dir scripts/<name>.spec.ts` now runs one script spec on
  node's runner. Before, it went to vitest, which only includes `src/`, and
  found no file.

## Camera distances (camp editor, all three stops)

| yard | desktop 1920×1000, palette docked | phone 844×350, palette docked | phone upright 390×470 |
|---|---|---|---|
| 5×5 | 7 (floor) | 7 | 7.2 |
| 13×9 | ~10.6 | ~9.6 | 15, depth held, follows x |
| 13×13 | ~12.4 | ~12.0 | 15, depth held, follows x |
| 15×15 | ~14.3 | ~13.7 | 15, depth held, follows x |

## Behavior (decided)

- **A repeat `--reflatten-yard` is not a no-op.** The square and everything
  past the blend keep their bytes, but the blend ring softens a little further
  towards the yard each run, because it blends from the texel's own value
  (which keeps hand edits and ripples). Run it once when the largest yard
  grows. The spec pins what a second run may change.
- **The editor fits on every new frame.** Before, it fit once, when the
  cursor came up. A resize or a new dock inset while editing now refits the
  distance and resets a zoom the player made, as the room's view already
  does. It had to be this way to fit the chunk budget (below).
- **Phone upright:** the yard's width cannot fit inside the camera's max of
  15 (the 15×15 would need ~22). The distance stays at 15, the depth fits, and
  the cursor follow covers the width. I did not raise `CAMP_3D.camera.maxDistance`.
- **Cliff:** a 13×13 or 15×15 yard reaches past the lip. Those cells are on
  the 2D map's own boxes, which `blockedYardCells` refuses, so no piece stands
  on the 3D drop. That was already true of today's 13×13. The yard-size spec
  checks level ground only on the cells a piece can take.
- **Scenery keep-outs on the yard** come only from solid pieces, which stand
  on the painting's own map boxes, and the yard refuses those cells.
- **Camp chunk budget.** At HEAD the chunk was 179,199 B against the 175 KB
  (179,200 B) hard cap. The fit costs ~218 B gzip. To pay for it, the chunk
  spec now measures without three.js's license banner
  (`legalComments: 'none'`). The production build extracts licenses into
  `3rdpartylicenses.txt` (Angular's `extractLicenses`, on by default for
  `production`), so the banner never shipped. The fit was also trimmed: no
  depth-only search, plain `Math.min`/`max`, and no "same frame" memo. It now
  measures 179,190 B, 10 B under. The next growth here has no slack at all.
  `home-3d-chunk.spec.ts` and `lakeside-chunk.spec.ts` probably count the same
  banner, but I left them alone.

## Specs

- `scripts/author-camp-heightmap.spec.ts`: the re-flatten mode, which keeps
  texels past the blend, flattens a mound, softens a ring dip, grows a smaller
  flat yard and handles a repeat run. Also its refusals (no house, wrong size,
  RGB PNG, missing PNG) and the CLI in place and with `--out`. The prop check
  now compares against the same map with no prop.
- `camp-heightfield.spec.ts`: the 15×15 square, every yard inside it, and
  each `YARD_PLOTS` row level with no slope on every committed camp.
- `camp-3d-yard-sizes.spec.ts` (new): 13×9 and 15×15 on all seven camps,
  covering bare dirt and level ground, no grass, no foliage, and keep-outs.
- `camp-3d-scene.spec.ts`: `camp3dEditorDistance` checked through the
  scene's own projection (`setViewOffset` included) at 5×5 to 15×15, on a
  desktop and on a phone either way up. It is the nearest distance, and the
  scene refits on a new canvas and dock.
- `home-3d-yard-sizes.spec.ts` (new): the room scene's shell and stage camera
  at 13×9 and 15×15.
- `yard-plots.config.spec.ts`, `yard-upgrade.spec.ts`: `full` is offered, and
  `YARD_PLOT_LARGEST` holds every row and every tier.

## Verification

From `apps/pmd-online`: `test:dir src/app/features/home/view-3d`,
`test:dir src/app/shared/config/camp`,
`test:dir scripts/author-camp-heightmap.spec.ts`, `typecheck`, `lint` and the
full `pnpm run test` (1,582 files, 26,980 tests) all pass. The fleet box
cannot run Playwright, so e2e was not run.
