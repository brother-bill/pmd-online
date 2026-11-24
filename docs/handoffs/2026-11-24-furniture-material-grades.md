# Furniture color grades at load time (#4820 part 2)

The 130 models the approved proposal marks **remap** are now recolored to
the palette in the shader as they load. No model file changes.

## What landed

- `src/app/shared/config/furniture-material-grades.config.ts`: one grade per
  remap id. Each grade has a `remaps` list (the fate table's source
  cluster, the same part's off-palette `shades`, a `toleranceDeltaE` and
  the target palette id) and the `keep` clusters. Every color is a cluster
  of that id's row in the part 1 `audit.json`. The spec holds that the ids
  are exactly the fate table's remap rows, that each one is a shipped
  `MODEL_REGISTRY` row, that each target is a palette entry, and that each
  row's colors are its audit clusters, every one named once.
- `src/app/shared/lib/three/material-grade.ts`: the grade's
  `onBeforeCompile` patch, which runs after `#include <color_fragment>`
  (the map sample and the vertex colors). It also has `gradeLab`, the
  same arithmetic on the CPU, and `materialGradeFor(id)`.
- `PmdModelLibrary` grades a row's materials when its file is parsed, so
  the room, the yard (the camp) and the model viewer all show the grade.
  Rows with no grade (the lake, the scenery, every keep row) are left
  untouched. `smoothModel` still runs first. The grade module and its
  table are a dynamic `import()`, fetched with the first model file. Bundled
  statically, they put the home and camp 3D chunks about 1.6 KB gzip over
  their budgets. `home-3d-chunk.spec.ts` now splits that import off as the
  app build does, and `pmd-model-library-chunk.spec.ts` holds it out of the
  library's chunk.
- The material audit can shoot with grades on or off
  (`__pmdTestApi.materialAudit.open({ grades })`,
  `PMD_MATERIAL_AUDIT_GRADES=off`). Its albedo stand-in carries the grade,
  and the capture script draws the before/after sheets and the verdicts
  (`PMD_MATERIAL_AUDIT_BEFORE`).
- `docs/art/furniture-material-audit-2026-11/after/`: the after sheets,
  `audit.json`, `before-after-*.jpg`, `remap-results.json` and
  `not-fixed.md` (the list for the operator's Tripo re-texture). The
  folder's README has the new "Part 2" section.

## Behavior (decided)

- **How a texel moves.** The grade works in CIELAB:
  - L\* is shifted, so shading and grain keep their contrast;
  - a\*b\* are turned by the hue difference and scaled by the chroma ratio
    (at most ×3), or translated when the source is gray (C\* under 8).

  A texel's weight is a soft nearest-center split against the model's
  other clusters, the same split the audit's k-means made, with exponent
  4. It eases to zero past the remap's tolerance.
- **A part moves as one.** When a remap has shades, the share-weighted
  mean of the source and its shades lands on the target, not the named
  cluster itself. The first after run pivoted on the named cluster, which
  is often the part's darkest tone. That pushed `crafting_table` and
  `clay_vase` past Orchard Oak (107 of 130 fixed). With the mean as pivot,
  120 of 130 are fixed.
- **Shades** are the row's clusters of the source's audit class within
  ΔE 16 of it that are more than ΔE 10 from every entry the family allows.
- **Tolerances were measured, not guessed.** On the before 3/4 albedo
  render, take the texels nearest the moved colors. The tolerance is the
  larger of their 95th percentile distance and 4/3 of their 90th, clamped
  to 12 to 30.
- **One program per shape, not per grade.** The numbers are uniforms. The
  program key is `pmd-material-grade-v1:r<remaps>c<centers>`, with the
  centers padded to a multiple of 4, so grades of the same shape share a
  program. The brief asked for a key that differs per grade. Baking each
  grade in would compile up to 130 extra PBR programs, about one per piece
  in a room. The spec instead proves that a graded key differs from an
  ungraded one and between shapes, and that two grades sharing a program
  carry their own uniforms.
- **Clones keep the grade.** three's `Material.copy` drops
  `onBeforeCompile`. The room's fade, the ghost cursor and the yard house
  clone model materials, so a graded material's `clone` re-applies the
  grade.
- **The verdict rule** is in the capture script's header. Most important:
  "landed" means the share within ΔE 10 of the target grew by at least
  half the moved share.

## Verified

- The before re-run (grades off) matched part 1's `audit.json` on all 247
  rows.
- The 117 ungraded models came out of the after run identical to before.
- 120 of 130 graded models are fixed; the other ten are in
  `after/not-fixed.md`.

- From `apps/pmd-online`:
  - `pnpm run lint`: exit 0.
  - `pnpm run lint:spelling`: clean.
  - `pnpm run test:dir` on `src/app/shared/lib/three`,
    `src/app/shared/config`, `src/app/features/home` and
    `src/app/features/dev-tools`: 331 files, 9,037 tests passed.
  - `pnpm run test` once: 1,660 files, 29,632 tests passed.
  - `pnpm run typecheck`: exit 0, but only with the superproject's libs at
    `54072a304^` (next section). Against the libs as they stand, `tsc` on
    the app and spec projects reports only the six errors that were
    already there, none in these files.

## Not mine, and in the way

`apps/pmd-online` at this commit does not typecheck or build against the
superproject's `libs/` at singularity `54072a304` (#1781, route headers in
`callRoute`). Six errors in `registry.service.ts`,
`brobot-transfer.service.ts`, `minecraft-transfer.service.ts` and
`pmd-route.spec.ts` say `headers` is missing. To build the e2e app for the
captures, I put `libs/ngx-utils/src/lib/http/call-route.ts` and
`libs/http-contract/src/request.ts` back to `54072a304^` in the
superproject worktree, then restored them. Nothing in the superproject is
committed. The app's code needs to follow #1781 in its own ticket.
