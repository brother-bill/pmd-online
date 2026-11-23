# pmd-online: 3D home room walls and floors woven from the tileset's frames (#4727 T2)

Part of #4727 (owner 2026-11-23: the 3D room's walls and floors are one
dungeon tile on a grid). T1 (#4728, `docs/art/home-surfaces/survey.md`)
showed the room drew index 0, a top-left corner tile, once per cell. A
dungeon swatch's floor and walls are now each ONE picture woven from the
tileset's own frames.

## What changed

| File | Change |
|---|---|
| **new** `src/app/features/home/view-3d/home/home-3d-surface-weave.ts` | Pure. `home3dWeave(frameNames, { section, variant, face, cols, rows, salt })` returns a row-major grid of frame names, row 0 at the top. Floor: the solid middle (7). Wall face: the south-open edge (13) along the floor, the north-open edge (1) under the beam, the middle in any row between; an edge the atlas lacks falls back to the middle. Indices come from T1's `surfaceFrameIndices()`. Fixed stream: `mulberry32(hashString(seed, face, section, atlas, variant))`, never the gameplay RNG |
| **new** `.../home-3d-surface-weave.spec.ts` | Roles per row, accents never beside a copy of themselves (8 salts, 3 sizes), ground share, edge fallback, determinism, null cases |
| `.../home-3d-art.ts` | `Home3dWeaveArt` (`kind: 'weave'`, the atlas base plus the grid `cols` x `rows`) joins `Home3dArt`. `Home3dSurfaceArt` gains an optional `weave`; `art` and `repeatY` are unchanged, so `{ art: null, repeatY: 1 }` still compiles. The one-tile fallback is now `_7`, not `_0`. `loadHome3dArt` is the room's and the camp's one loader (frame names, weave, `atlasTiles`) |
| `src/app/shared/lib/three/pmd-asset-textures.ts` | Additive: `atlasFrameNames(base)` and `atlasTiles(base, { cols, rows, tiles })`, which draws the listed frames into one canvas texture, one atlas pixel a texel, cached per grid. The camp's calls are unchanged |
| **new** `src/app/shared/lib/three/pmd-asset-textures.spec.ts` | Placement of every tile, caching, refusals (missing frame, short list, mixed sizes, disposed), disposal |
| `.../home-3d-room.ts` | `paintSurface`: a surface with a `weave` loads one `Home3dWeaveArt` per face (floor `cells.w` x `cells.h`, back `cells.w` x 2, left `cells.h` x 2). The texture is mapped once (ClampToEdge, no `RepeatWrapping`) with `crispSurfaceTexture`'s sampling, so texels stay square and seams fall on whole texels. On the left face the picture spans the room's depth (`repeat.x = depth / floor.d`), and its stretch inside the back wall is clamped out of sight. If the weave fails, the old one-tile repeat is drawn |
| `.../home-3d-scene.ts`, `.../camp/camp-3d-scene.ts` | `loadArt` is `loadHome3dArt` |
| `.../home-3d-surfaces.ts` | The per-cell light step is REPLACED (see below) |
| `src/app/shared/config/home-3d.config.ts` | `surfaces.light` and `surfaces.weave` replace `cellVariation` and `cellSeed`. `maxGzipBytes` is 168 KB (169,481 B before, 171,053 B after) |
| `.../home-3d-surfaces.spec.ts`, `.../home-3d-layout.spec.ts`, `.../home-3d-chunk.spec.ts` | The weave on a room, the fallback, the soft light, the `_7` fallback, the budget |
| `scripts/capture-home-3d-surfaces.cjs` | `response.finished()` is bounded at 15 s. With the woven faces the atlas JSON is read before the PNG is asked for, and Playwright then never settled one of the two, so every room ran into its 90 s watchdog. The frame settle and the hold still follow |
| **new** `docs/art/home-surfaces/before-after/` | Five before/after pairs (JPEG, q90), `capture.json` for both runs and a README |

## Behavior (decided)

- **The occlusion grid: replaced, not removed.** `home3dCellLight` (one
  share a cell) is gone. `home3dFloorLight` is smooth value noise over a
  lattice 3.3 cells apart, at the same 0.1 depth. The period is not a whole
  number of cells, so it crosses cell edges and never steps. The spec
  checks that a hair either side of every cell edge reads the same.
- **The swatch's own variant is the ground (`groundShare` 0.75), and the
  others are accents. An accent never stands beside a copy of itself; the
  ground may.** The brief's literal rule ("no tile beside an identical copy
  where the tileset offers an alternative") cannot hold for a tileset with
  two variants without a checkerboard. That is 18 floors (TinyWoods'
  among them) and 3 walls, and a checkerboard is the very grid the art bar
  forbids: mocked with the real atlases, TinyWoods' floor came out leaves
  on every other tile. On three variants it puts accents on two tiles in
  three. The ground is the plain tile each atlas draws to tile with itself,
  and the dungeon draws it about 85% of the time (`DungeonDataManager`).
  This one is asked as a question at the end of the job.
- **The ground share went from 0.65 to 0.75 after the first capture
  review.** At 0.65 TinyWoods' leaves spread so evenly that they read as a
  lattice; at 0.75 they scatter.
- Animated atlas tiles (MtBlaze's lava edges, sea water) are drawn still,
  on their base frame, as before. Sheet swatches and the house and tent
  sheets keep their image path: no weave.
- The five tilesets are T1's cut set (TinyWoods, MtBlaze, FrostyForest,
  BuriedRelic1, SurroundedSea). I found no record of which floor the owner
  saw, so it is in this set only if it is one of T1's five.

## The three capture reviews

1. **All five rooms**: the tile grid is gone; the wall foot reads as the
   tileset's cliff, the top as its rim. Fixed: accent density (0.65 → 0.75,
   above).
2. **At 3x, after the fix**: the seams between rows and tiles are continuous
   on the back and left faces and the floor, and the bands meet at the same
   height in the inside corner. No tile is cut: the faces are exactly two
   tiles tall, and the left face's hidden stretch is clamped. Nothing to fix.
3. **The composed pairs**: the framing is identical in both. The repetition
   left is the art's own: FrostyForest's north edge has one variant, and
   SurroundedSea's floor has one (animated) variant, so each repeats per
   cell. That is evidence for T3's grading (#4732). The thin light line at
   each shot's left edge is the 3D view's border inside the capture's clip,
   the same as in T1's sheets. Nothing to fix.

## Verification

- `pnpm run test:dir src/app/features/home/view-3d src/app/shared/lib/three`:
  101 files, all passed after the chunk budget.
- `pnpm run typecheck`: passed (all five projects). `pnpm run lint`: 0
  errors. The eslint cache was cold in this worktree, so it equals a
  `--no-cache` run. `pnpm run lint:spelling` was run again after this note.
- `pnpm run test` (the full unit suite, once at the end): 1641 of 1641 files passed, exit 0.
- **E2E was left to CI.** `e2e/tests/home-3d.spec.ts` was started once
  after the bundle build, and the fleet runner killed that run because this
  job may not run Playwright. It is NOT RUN here. The capture script (also
  Playwright) ran before that instruction, for the five pairs.
