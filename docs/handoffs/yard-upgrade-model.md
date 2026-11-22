# Base camp: the shared yard-upgrade model (no visible change)

Fleet job 6633, 2026-11-22. Parent #4606. This is the groundwork the other
four yard tickets build on. Nothing calls the new functions yet, so no player
sees a change: `yardRadiusByTier` stays `[2, 2, 3, 4, 6]` and `slotCap` reads
the tier tables as before.

## What changed

- **`YARD_PLOTS`** (`shared/config/home/yard-plots.config.ts`): `ring` 9×9,
  `farm-strip` 13×9, `wide` 13×13, `full` 15×15 (`offered: false`, which the
  3D ticket switches on). Every side is odd and at most 15
  (`YARD_PLOT_MAX_SIDE`, under the contract's 16), and each row contains the
  one before it. The default yard is not a row: it is the tier's
  `exteriorSize`. Helpers: `yardHolds`, `yardPlotPrice`,
  `yardPlotExteriorSlots`.
- **`BALANCE.yardPlots`**, keyed by row id: prices 8,000 / 14,000 / 24,000 /
  38,000 (between `terrainRepickPrice` 5,000 and `homeLoanTier4` 45,000), and
  outdoor slot caps 8 / 12 / 16 / 20. No key ends in `ByTier`.
- **`placement.ts`**:
  - `yardShape(tier, saved?)`: the larger of `exteriorSize(tier)` and the
    saved yard, side by side. A side that is not a whole positive number is
    ignored.
  - `ownedYardPlot(tier, yard)`: the largest row the yard holds.
  - `nextYardPlot(tier, yard)`: the first offered row it does not hold.
  - `exteriorSlotCap(tier, yard)`: the higher of the owned row's cap and
    `slotCap(tier, true)`.
  - `exteriorSize` and `slotCap` are unchanged.
- **`growHomeRooms(tier, saved, yardTarget?)`**: the yard grows to the larger
  of the tier's size, the saved size and the target, and pieces shift about
  the door as before. A tier-0 save is returned as it is.
- **`MAX_PLACED_PER_ROOM`** (snapshot sanitizer) now counts the yard sizes'
  caps as well. It is still 60, because the interior cap is the largest.

## Cells per size

| size | cells |
|---|---|
| default (7×7, after the 2D ticket) | 49 |
| `ring` 9×9 | 81 |
| `farm-strip` 13×9 | 117 |
| `wide` 13×13 | 169 |
| `full` 15×15 | 225 |

## Behavior (decided)

- **What a yard owns is read from `yardShape`, the tier's size included.**
  Today the tier 4 default is 13×13, so a tier 4 yard "owns" `wide` with
  nothing bought, and `exteriorSlotCap(4, …)` would be 16, not 12. Nothing
  reads it yet, and once the 2D ticket's 7×7 default lands, no default holds
  a row any more. A ticket that wires the cap in before the 2D ticket should
  know this.
- **The snapshot budget.** A tier 4 home with every slot filled (60 indoor and
  20 outdoor pieces, all at free headings off the grid, ids taken from the
  catalog in order, 32-character swatches, a 32-character Japanese team name)
  at 15×15 weighs 10,878 bytes, under the 12,288-byte cap, and
  `boundHomeSnapshot` returns it untouched. The worst case, where every piece
  has the longest id in the catalog (`extra_grandfather_clock_2` indoors,
  `cottage_mushroom_stool` outdoors), weighs 12,988 bytes. The bound brings
  that to 12,234 by dropping the residents and the last 3 yard pieces. It
  never drops a room or an indoor piece. That case was already 11,901 bytes
  with today's 12 yard pieces at 13×13. I did not raise
  `homeSnapshotMaxBytes`.

## api-time check (read only)

Checked with `git grep` on api-time's `origin/main` (73b3bfcf).
`PUT /pmd/homes/mine` is `PutHomeRequestDto`, which is
`bodySchema(pmdHome.pmdPutMyHome)` over `PutHomeRequestSchema`.
`PmdService.putMyHome` stores the layout as it is, with no rule of its own.
The schema's only yard-size rule is `VisitorSavedRoomSchema`'s `w`/`h` of at
most 16, plus every placement inside its room. A 15×15 yard passes, and
`yard-upgrade.spec.ts` parses the fullest home through it. No contract
ticket is needed.

## Specs

- `shared/config/home/yard-plots.config.spec.ts`: the rows, odd sides of at
  most 15, each row containing the one before, prices and caps.
- `shared/lib/home-layout/yard-upgrade.spec.ts`: `yardShape`, owned and next
  row, the slot caps, growing to every row (straight there, and one size at a
  time) with every piece at the same world position, tier 0 left alone, and
  the fullest home's budget, sanitizer and PUT schema at 15×15.
