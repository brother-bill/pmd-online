# 3D yard: furniture follows the room's height rule, tabletop pieces sit on the table as models

Fleet job 6574, 2026-11-21. Follows #1585 (the 3D room's crate-high tables
and tabletop models) into the 3D yard (`features/home/view-3d/camp`).

Owner playtest 2026-11-20: furniture stood too tall next to Pokémon. The rule:
table legs never stand taller than a Pokémon sprite (a table is about a crate
high). Barstools and tall tables may be tall, but the rule has to be
consistent.

## What changed

- **One height table for both views.**
  `features/home/config/furniture-3d-heights.config.ts` (three-free) holds:
  - the crate-high table top (0.85 cells), the press floor (0.7) and the
    named tops (counter, desks, storage box, double bed);
  - the tall tag (`spinda_juice_bar`) and the leader's sprite height
    (`HOME_3D.chatHeadWorld`, the point both views hang a chat line at);
  - `furniture3dIsTable`, `furniture3dTopCells` and `furniture3dPress`.

  The room's private constants (`TABLE_TOP_CELLS`, `MIN_PRESS`,
  `HOME_3D_MODEL_TOP_CELLS`, `home3dTopCells`) are gone.
- **One fitting rule for both views.**
  `features/home/lib/furniture-3d-fit.ts` (three-free) holds the spot plan
  (where a piece's model stands, its footprint, its top and its host), the fit
  (fill the footprint, press to the top, then shrink) and the seat (on the
  host's real top, pulled in over it). `home3dModelSpots`, `home3dStandModel`
  and `home3dSeat` now read them.
- **The yard reads them.** `camp3dYardPieces` gives every slot the room's spot
  when the rules reach it: a table-class or named-top piece, a surface piece,
  or a `fitted` row. `camp3dStandYardModel` then stands each slot one of two
  ways:
  - a `fitted` row (a file with no size of its own, the room's
    `roomShipped`; new `ModelRow.fitted`) through the room's own
    `home3dStandModel`;
  - a row the registry sizes (`stump_table`, `plank_table`,
    `crafting_table`) at its own size, held to the same top by
    `home3dHoldToTop`.

  `Camp3dProps.seatSurfaceModels` puts a piece on a table onto the host
  model's top, as the room's `seatSurfaceModels` does. It runs whenever a
  model lands or a stand goes; with no host model the piece stands table-high
  over the ground. `swapIn`'s place callback may hand back a holder, which is
  what stands then.
- **A surface piece in the yard is a model.** `camp3dPieceModelId` gives a
  surface row its own slot (`roomModelId`), and the coverage list agrees
  (`slotless` for a surface piece with no row).
- **The driftwood table and the candle go outdoors** (`outdoors: true`), so a
  yard can hold the brief's table and candle. `driftwood_table` leaves
  `ROOM_MODEL_FURNITURE`: an outdoor row's slot is its yard slot, which is the
  same id, and it keeps its `roomShipped` (fitted) row.
- **The room's table rule widened**: a table is now any object row whose id
  names a table, desk, counter or bar, as well as the old rule's
  `tables`-with-slots. So `chess_table`, `card_table`, `pool_table` and
  `crafting_table` stand a crate high in the room too, and `gummi_table` no
  longer needs its own row.

## Behavior (decided)

| Decision | Alternative, and why not |
|---|---|
| Driftwood table and candle become `outdoors: true`. | Leave them indoor-only: then the brief's yard check could not be made, and no surface piece could ever sit on a yard table. |
| A yard row the registry sizes keeps its size and is only pressed to the top. | Refit every yard row to its footprint as the room does: that would resize hand-measured rows (`stump_table` 1.5 → 1.38) for no reason. |
| `spinda_juice_bar` is the one tall tag. No barstool exists in the registry, so none is tagged; one goes in `FURNITURE_3D_HEIGHTS.tall` when it comes. | Tag `market_stall` too: it is a booth, not a table, and the table rule does not reach it. |
| A tall-tagged table has no top at all (only its picture's height bounds it), in both views. | A second, "bar" top: the bar's model is unseen and a stall roof pressed to it would squash. |
| The leader's height is `HOME_3D.chatHeadWorld` (28 sprite texels), the one per-view constant for a standing Pokémon's head. | Per-species sprite heights: the views have no such number, and the rule is about the general look. |

## The camp chunk budget

The camp chunk (`camp-3d-chunk.spec.ts`) has a 175 KB ceiling it may not
exceed. It measured 178,317 B before this change and 179,752 B after the first
version, which is over. The three-free math moved to `features/home/lib`
(shared, outside the chunk's own code), and the room's flower stand was split
off `home3dStandModel` (`home3dStandFlower`, which the room calls itself).
The chunk now measures 179,085 B, with 115 B to spare. The next growth here
has to pay for itself.

## Verification

- `pnpm run typecheck`, `pnpm run lint` and `eslint . --no-cache` (a shared
  type changed): clean.
- `pnpm run test`: 1555 files, 28347 passed, 17 skipped.
- `pnpm run validate:content`: passed.
- New `view-3d/furniture-3d-heights.spec.ts`, the guard the brief asked for.
  Every shipped table-class model in either view is stood through that view's
  own code with a worst-case file (twice as tall as it is wide, at its row's
  scale). The spec fails if any stands taller than the leader's sprite unless
  it is tagged tall. It also checks:
  - both views give each table the same top;
  - a tall-tagged bar really is let through;
  - every yard piece with a shipped model of its own stands as that model,
    never its flat picture.

  With the rule turned off (`furniture3dTopCells` returning null), 16 of its
  cases fail.
- New cases in `camp-3d-props.spec.ts`:
  - the candle stands on a low driftwood table's real top, as a model;
  - a long-legged driftwood table and the registry-sized stump table are held
    to a crate high;
  - the candle stands table-high over the ground while its table has no model.

  Dropping the seat call fails the first.
- On screen, 2560×1440, forest camp at night, software GL:
  [`docs/review/yard-table-heights/camp-3d-table-forest-2560x1440.png`](../review/yard-table-heights/camp-3d-table-forest-2560x1440.png),
  from `scripts/capture-camp-3d-table.cjs`. The driftwood table's top is below
  Charmander's chest, and the brass candle is a 3D model seated on it. The
  shot was taken by one ad-hoc headless browser (not the Playwright runner),
  with the container's task count watched. It peaked at 139 of 512.
  - Two placements failed before the one in the shot: the house model hid the
    table at yard cell (3,2), then hid the candle at (4,4). The final layout
    is a tier-2 yard, the table at (4,5) and the candle at (5,6).
  - A temporary debug line, now removed, read the scene to confirm the candle
    stood, visible, on the table's measured top.
- No "before" shot. Before this change the driftwood table and the candle
  could not be placed in a yard at all.

## For the PR

Attach `docs/review/yard-table-heights/camp-3d-table-forest-2560x1440.png`.
