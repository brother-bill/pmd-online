# pmd-online: flat furniture in 3D, the per-row table (#4720, ticket 1)

The contract the other #4720 children read: how each flat floor, rug and
wall row draws in 3D. Data only, and no view changes. Two fleet passes (job
6766: the first ran out of its usage window after writing the files, and the
second checked them against the registry and the views and ran the
acceptance list).

## What changed

| File | Change |
|---|---|
| **new** `src/app/shared/config/flat-furniture-3d.config.ts` | `FLAT_FURNITURE_3D`, one explicit entry for each of the 52 floor, rug and wall rows that are not flower or crop beds, sorted as the parent plan sorts them. Each entry is `flat`, `model` (with an optional `meanwhile`), `panel` (`thin`, `framed` or `relief`) or `hidden` (with a `reason`). Helpers: `flatFurniture3d(id)`, `flatModelSlot(def, models)` and `hiddenIn3d(def, models)`, with `MODEL_REGISTRY` as the default lookup. No three.js, and no feature imports. |
| **new** `src/app/shared/config/flat-furniture-3d.config.spec.ts` | The completeness check (`flatFurnitureProblems`), run on the real table and on small synthetic tables, one per refusal: a floor or rug row with no entry or a panel, a wall row with no entry or `flat`, a hidden entry with a blank reason, an entry for a row that does not exist or sits on another layer (or is a bed), a `model` or `meanwhile` id with no registry row, and a `meanwhile` that has not shipped. It also pins the parent plan's sorting, the 10 own slots, and that the slots are inert (below). |
| `src/app/shared/config/model-registry.ts` | 10 `placeholder(...)` rows named by furniture id: `picnic_blanket`, `flowerbed`, `weeds_clover`, `fairy_ring`, `cushion`, `pokeball_cushion`, `yarn_cushion`, `wall_plant_shelf`, `explorer_bag`, `festival_wind_chime`. Not in `ROOM_MODEL_FURNITURE`. |
| `src/app/shared/config/model-registry.spec.ts` | A `flat` family, derived from the table: each `model` entry whose `modelId` is its own furniture id. The `weeds` row's `scenery_grass_clump` stays in the scenery family only, so the "no two families share an id" check holds. |
| **new** `docs/art/flat-pieces-3d/README.md` | The operator's art order for the 10 slots: what each one is (read from the row's art key), its footprint in cells (checked against `FURNITURE_REGISTRY`), a height guide, front to +Z, the wall pieces' backs flat on the wall, the art bar, the steps to ship a slot, and an order of work. |

## Behavior (decided)

- **10 slots, not 9.** The ticket says "9 new slots" and then lists ten
  names. All ten listed are added, since each is a `model` entry in the
  plan's sorting and the table needs a row for every `modelId`.
- **`weeds` is `{ kind: 'model', modelId: 'scenery_grass_clump' }`** with no
  `meanwhile`, because its slot is already shipped. `weeds_clover` is its own
  slot with `meanwhile: 'scenery_grass_clump'`. These two are the only flat
  pieces that stand in 3D today.
- **`hiddenIn3d` is false for a row the table does not hold** (a standing
  piece, a bed, an unknown id): the table only speaks for flat rows, and
  those other rows already have their own model lookups.
- **`flatModelSlot` returns the own slot once it ships, ahead of the
  `meanwhile`**, and null for every kind other than `model`.
- **The helpers take `Pick<FurnitureDef, 'id'>`**, so a caller holding a
  placed item's id does not need the whole row.

## Inert until tickets 4 and 5

Checked in the code, and pinned in the new spec:

- `home3dModelSpot` (`features/home/view-3d/home/home-3d-models.ts`) asks
  for a slot only for `object` and `surface` rows, or for a flower bed.
- `camp3dPieceModelId` (`features/home/lib/camp-model-ids.ts`) asks only for
  beds, `surface` rows and `hasYardModel` rows, and `hasYardModel` requires
  the `object` layer.
- `furniture-3d-coverage.ts` counts a room model for `object` and `surface`
  rows only. `pnpm run test:dir src/app/features/home/lib` passes unchanged.
- The spec asserts that every table row is on neither of those layers, that
  `hasYardModel` is false for all of them, and that none of the 10 slots is
  in `ROOM_MODEL_FURNITURE`.

## Verification

Re-run on the branch rebased onto `main` at 415ca6fe0, from
`apps/pmd-online/`:

- `pnpm run test:dir src/app/shared/config`: 53 files, 1686 passed (the new
  spec: 14 tests).
- `pnpm run test:dir src/app/features/home/lib`: 28 files, 1478 passed, the
  coverage spec unchanged.
- `pnpm run typecheck`: exit 0.
- `pnpm run lint`: exit 0. `pnpm exec eslint . --no-cache`: 0 errors (142
  warnings, all already on `main`).
- `pnpm run test`: exit 0, 1635 files, 29125 passed and 17 skipped.
- `pnpm run lint:spelling`: clean after this note.

No e2e: nothing a browser draws changed.

## For the next tickets

- A view reads `flatFurniture3d(def.id)` for a floor, rug or wall row.
  `hiddenIn3d` says whether to draw anything at all, and `flatModelSlot`
  says which slot to stand.
- Shipping one of the 10 slots means swapping its `placeholder` for a shipped
  row and adding its credit row. The table needs no edit.
