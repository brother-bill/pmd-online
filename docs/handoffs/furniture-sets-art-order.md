# Art order for the approved furniture sets (#4820 part 4)

The art order for the five sets approved on 2026-11-24, read off
[`docs/art/furniture-sets-2026-11/README.md`](../art/furniture-sets-2026-11/README.md)
and `src/app/shared/config/furniture-palette.config.ts`. Docs only: no row,
model, sheet or code changes.

## What landed

- `docs/art/furniture-sets-2026-11/art-order/README.md`: the totals, the
  model rules (the flat-pieces art bar plus the set lines), the Tripo recipe,
  the 2D sheet rules and the shipping steps with the credit row template. It
  also lists what each existing piece needs, a summary table per set, the
  order of work, and the decisions.
- `burrow.json`, `hearth.json`, `chart.json`, `brook.json`, `ember.json`
  beside it. Each NEW piece's entry has its id, layer, footprint, rotations
  and height guide (art box, cells, the line it meets, a wall piece's depth).
  It also has its 3D draw kind, a Tripo prompt naming its palette entries by
  hex, the derive command, the registry and `FLAT_FURNITURE_3D` rows, and the
  `objects/` sheet spec (key, source px, art box, PixelLab, reference, style
  reference, palette lock, when). Each existing piece has its fate and the
  art work it needs (none, the run-time remap, or the operator's re-texture).

The numbers: 106 pieces, 51 NEW (45 models, 30 of them `--small`, and 6 flat
pieces whose 2D sheet is their 3D art) and 55 existing (23 as is, 30 after
the remap, 2 after a re-texture: `wardrobe_closet`, `kotatsu`). The first
Tripo pass is 1,575 credits at the room furniture's 35 a model.

## Behavior (decided)

Recorded in the README's "Behavior (decided)" section, in short:

- Rotations follow the nearest existing row (4 for chairs and cases, 1 for
  round pieces, wall and surface rows, 2 for non-square rugs).
- Wall pieces with depth get a model (the proposal's list, plus the peg rail).
  Curtains and drapes are `thin` panels, the frosted window `framed`, and the
  three new rugs `flat`.
- Every 2D sheet is PixelLab, the proposal's tool. A model piece's sheet uses
  a render of its approved model as PixelLab's reference image, not a raw
  render as the sheet.
- Derives pass `--textures webp` (every `models:tiers` credit so far) and
  `--small` for every one-cell piece. Tripo `face_limit` is 12000, or 10000
  for one cell.
- `hearth_work_table` needs a `topCells` row of 1 (its id holds it to 0.85).
- Materials the proposal left unnamed are chosen inside each set's rule and
  listed. `ember_floor_lamp`'s glow is left to its row's ticket.
- Set order: Burrow, Hearthside, Emberglow, Chartroom, Brookstone.

## Notes for the next tickets

- The JSONs and the README's tables were generated once from the
  proposal's set tables and the palette file by a throwaway script, which
  checked that every prompt stays inside its set's `FURNITURE_FAMILY_MATERIALS`
  rule. A piece the owner adds later is a hand edit to its set's JSON and
  table.
- The proposal's set tables give some existing rows a source that differs
  from the registry (`bookshelf`, `chair_soft`, `lamp` and others say
  "craft", the registry says `wares`). That is the set ticket's to settle, not
  art.

## Verified

From `apps/pmd-online`: `pnpm run lint:spelling` (exit 0), every JSON parses,
and the README's id check prints `51 ids, duplicates: none, in
FURNITURE_REGISTRY: none` (none is in `MODEL_REGISTRY` either). A HEAD of
all 51 sheet keys and the 45 models' desktop tiers on the asset CDN returned
404 for every one.
