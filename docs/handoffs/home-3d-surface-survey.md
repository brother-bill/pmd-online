# pmd-online: 3D home room surfaces, frame survey and before captures (#4727 T1)

Part of #4727 (owner 2026-11-23: the 3D room's walls and floors are one
dungeon tile on a grid). This ticket adds tooling and evidence only.
**Nothing the game draws changed**: no file under `src/` other than the new
pure module and its spec.

## What changed

| File | Change |
|---|---|
| **new** `src/app/features/home/view-3d/home/home-3d-surface-frames.ts` | Pure. `parseTilesetFrame` reads the base and `_frame<n>_<seq>.<ticks>_` frame names `DungeonTileset` parses. `surfaceFrameIndices` asks `DungeonTileSelector.getTileIndexFromMask` for the solid middle (all eight neighbors), the edge open to the south (NW, N, NE, W, E) and the edge open to the north (W, E, SW, S, SE). `surveySurfaceFrames` returns, per section (wall, floor), each role's variants, its animated variants and which of the three indices animate |
| **new** `.../home-3d-surface-frames.spec.ts` | Pins the table's answer (7, 13, 1), index 0 as the top-left corner (E, S, SE), the name parser and an atlas survey |
| **new** `scripts/survey-home-surfaces.ts` | `pnpm run survey:home-surfaces` (live CDN, or `--from <dir>`; `--out`, `--cut`). Same I/O shape as `gate-thumbs.ts` |
| **new** `scripts/capture-home-3d-surfaces.cjs` | The empty tier-2 room in the 3D editor per tileset (`--only`, `--section wall\|floor\|both`, `--hold`, `--shots`), resumable, labeled contact sheets plus `capture.json`. A refused apply is recorded, not fatal |
| **new** `docs/art/home-surfaces/` | `survey.json` (104 tilesets), `survey.md`, `before/index-0-vs-7.png` (the cut), `before/sheet-both-01..05.jpg` (all 104 rooms) and `before/capture.json`. 1.9 MB in all |
| `package.json` | `survey:home-surfaces` |
| `scripts/README.md` | Both scripts |

## Findings

- **Index 7 is the solid middle and index 0 is the top-left corner**, by the
  table and by the art. In all five cut tilesets (TinyWoods, MtBlaze,
  FrostyForest, BuriedRelic1, SurroundedSea), wall 0 carries the rim on its
  top and left sides, and floor 0 differs from floor 7 only toward its top and
  left. Floor 0's bottom-right quarter matches floor 7 in every row (no pixel
  off by more than 30 in summed RGB). So `home-3d-art.ts`, `interior-set.ts`
  and `gate-thumb.ts`, which all draw `_0` as "the solid middle", draw a
  corner tile on a grid. The before sheets show exactly that. T2 (#4730) and
  T6 (#4731) can rely on `survey.md`'s verdict.
- All 104 tilesets carry both straight edges (13 and 1) in wall and floor.
  Solid-middle variants: walls 100×3, 3×2, 1×1; floors 83×3, 18×2, 3×1.
  Eleven tilesets animate a wall role index and nine a floor one (the list is
  in `survey.md`).
- All 208 swatch applies (104 walls and 104 floors) returned `applied`. None
  was refused.

## Behavior (decided)

- **One room shot per tileset, wearing its wall AND floor** (`--section both`,
  the default). That is one sheet set covering every wall and floor swatch, at
  half the boot time of two sets. `--section wall` or `floor` changes only that
  surface, so the other stays the house's own in every shot.
- The capture waits for both atlas files (`.json` and `.png`) to finish
  downloading, then a few drawn frames, then a 1.5 s hold. A first run that
  waited only for the first response's headers shot three rooms untextured
  (ElectricMaze, BuriedRelic2, RockMaze). Every committed shot was taken with
  the stronger wait. I also checked the floor and wall texture variance of all
  104: the lowest floor reading is 32, against 22 for the untextured room.
- A software-rendered page wedged twice after ~50 rooms (an `evaluate` that
  never returned). Each room now has a 90 s watchdog, a wedged page is
  replaced and the room retried once, and the page is replaced every 25 rooms
  anyway. In the final run two rooms (HowlingForest2, SidePath) hit the
  watchdog, and both came through on the retry.
- Shots run at 1280×720 DPR 1 under SwiftShader (the 3D quality reads
  `light` in `capture.json`). The full-size PNGs go to
  `dist/home-surfaces-shots/` (not committed), and the sheets are JPEG at
  q72 with 440 px thumbnails.
- `survey.md` is regenerated whole, so its verdict paragraph lives in the
  script (`VERDICT`) and must be kept true to the cut on a re-run.

## Verification

- `pnpm run test:dir src/app/features/home/view-3d/home/home-3d-surface-frames.spec.ts`: 4 passed.
- `pnpm run typecheck`: passed (all five projects).
- `pnpm run lint`: passed. `pnpm run lint:spelling` run again after this note.
- Both scripts run against the live CDN (`assets.tahatime.com`, reachable)
  and the e2e build (`node ../../scripts/fleet-e2e-bundle.mjs pmd-online`,
  served on 127.0.0.1:4374).
- The full unit suite (`pnpm run test`) was not run. This change adds one pure
  module and its spec, which import nothing but `dungeon-tile-selector.ts`.
