# Furniture material palette as code

The approved palette and family rule from
[`docs/art/furniture-sets-2026-11/README.md`](../art/furniture-sets-2026-11/README.md)
(owner's "Approved" section, 2026-11-24), turned into the contract the remap,
the art order and the set tickets read.

## What landed

- `src/app/shared/config/furniture-palette.config.ts` (no three.js):
  - `FURNITURE_PALETTE`: the nine materials and the three finishes, each with
    its name, kind (`wood`, `fabric`, `metal`, `stone`), a `finish` flag, its
    sRGB hex, its CIELAB values (D65, one decimal) and the model it was sampled from.
  - `FURNITURE_FAMILY_MATERIALS`: for each family, the entries each kind of
    part may take. `furnitureFamilyPalette(family)` flattens one rule.
  - `ROOM_SET_LOOK`: each approved set's "Materials" line, in its order.
- `src/app/shared/config/furniture-family.ts`: `ROOM_SET_FAMILIES`
  (`burrow`, `hearth`, `chart`, `brook`, `ember`) appended to
  `FURNITURE_FAMILIES`, each claiming its prefix. The family spec lets these
  five, and only these, have no rows until the set tickets add them.
- `cielab.ts` moved from `features/dev-tools/lib/material-audit/` to
  `shared/lib/color/`, so the shared spec (and later the run-time remap) can
  use it without importing a feature. It also gains `hexToRgb`.

## Behavior (decided)

- **Rules are split by kind of part.** The proposal's fate table measured
  each cluster against the entries of its own class (a stone-classed cluster
  of `tent_camping` went to River Stone, not the nearer Meadow Green), so the
  remap needs the split. Finishes are filed under the rule that names them:
  Kettle Black under metal (rule 3), Enamel White and Terracotta under stone (rule 4).
- **Themed and staple families:** the woods are the family table's. Fabric,
  metal and stone follow rules 2 to 4 (any fabric; Lantern Brass and Kettle
  Black; River Stone, Enamel White and Terracotta), narrowed only where the
  table's note narrows them: tents' fabric is Village Linen, bath's stone is
  Enamel White and River Stone, crystal's and statue's stone is River Stone,
  and doll has no fabric (a likeness's cloth is exempt). The five timberless
  families (flowers, floor-wall, crystal, doll, statue) have no wood.
- **Set families are strict, but not limited to the "Materials" line.** Each
  set's table gives a few pieces an entry beyond its line: Burrow's book
  spines (Berry Red) and `plant_tall`'s pot (Terracotta), Hearthside's cloth
  and glaze (Village Linen), Chartroom's scroll basket (Honey Pine) and
  fireplace stones (River Stone), Brookstone's water heater (Kettle Black)
  and towels (Village Linen), Emberglow's fire tools (Kettle Black). Rule 6
  ("a set wins") means a set's rule has to allow what its own pieces take, so
  the rule is the line plus those accents, each named in a comment, and the
  spec pins the accents. The line itself stays as `ROOM_SET_LOOK`.
- Exempt colors (rule 5) and set membership (rule 6) are left to the readers.
  They are documented on `FURNITURE_FAMILY_MATERIALS` and are not encoded.

## Verified

From `apps/pmd-online`: `pnpm run lint` (exit 0), `eslint --no-cache` on the
touched files (clean), `pnpm run typecheck` (exit 0),
`pnpm run test:dir src/app/shared/config` (55 files passed), and
`pnpm run test` once (1656 files passed). The fresh worktree first needed
`pnpm run generate:contracts` and an `http-contract` build at the root.
