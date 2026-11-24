# 3D model material, albedo and texel-density audit (#4819)

## What landed

- `scripts/measure-model-materials.ts`, run as `pnpm run measure:model-materials`
  (pattern of `measure-house-models.ts`). For every shipped `MODEL_REGISTRY`
  row, at every tier the CDN manifest lists, it records each material's type,
  metalness, roughness and maps (and what a metallic-roughness map does, by
  its channels), the base color texture's luminance, saturation and
  near-black/near-white shares over the UV-covered texels, a baked-light tell
  (luminance against vertex normal Y) and texel density at the standing scale
  (row `scale`, or the room's `furniture3dFit` for a fitted row).
- GLB parsing is in Node. The WebP images are decoded by Chromium through
  Playwright, from a loopback server the script runs. Manifest and files are
  fetched with a fresh `?v=`.
- `scripts/measure-model-materials.spec.ts` (12 tests): builds a tiny GLB in
  the spec and checks the parsing, accessors, coverage, statistics, the tell,
  density, the fit scale, the report and the JSON merge. No CDN.
- `docs/review/3d-look/model-materials.md`: the reading (hand-written), then
  the generated census and full table. `model-materials.json` beside it
  holds every tier (920 KB, one model a line). With `--only <ids> --write`
  the script re-measures those rows into it and re-renders the table.

## Findings (detail in the review file)

- 1,056 of 1,110 materials are metalness 0, roughness 0.9 with a base color
  map only. The rest are the flower petals (0.92) and `sudowoodo_stand`,
  whose metallic-roughness and normal maps net to the same values. A matte
  rule (roughness 1) changes every row slightly. A metalness rule for the
  metal-looking pieces should wait for an environment map.
- 227 rows read as baked light (60 more possible), with the wood pieces the
  strongest. 75 rows have more than 10% near-black texels. This is an
  art-pipeline follow-up (unlit textures or de-lighting), not code.
- No model is under the surfaces' 32 px a unit at any tier (the lowest is
  40). Between models the spread is about 25×, because one texture edge goes
  on every size: structures and big scenery sit at 0.1× to 0.35× the median,
  table-top pieces and seeds at 2× to 2.7×. The follow-up idea is a
  size-aware texture edge in `models:tiers`.

## Behavior (decided)

- Albedo statistics count only UV-covered texels. Near-black is under
  sRGB 30 and near-white over 240 (the usual PBR albedo range).
- Baked: r ≥ 0.3, up ≥ 1.3× down, and at least 3% of the area facing down.
  Possible: r ≥ 0.15. Read off the desktop tier.
- Density is out of step under 0.5× or over 2× the median model (each over
  its reference: 32, or 24 for `lake_` rows), or under its reference.
- A fitted row's picture height comes from its `art` box. A yard row that a
  room re-fits is measured at its yard scale.

## Verification

- `pnpm run test:dir scripts/measure-model-materials.spec.ts`: 12 pass.
- `pnpm run typecheck` (all five projects), `pnpm run lint` and
  `pnpm run lint:spelling` (after this note): all exit 0. The full unit
  suite was not run, since nothing under `src/` changed.
- The script ran once in full over all 353 rows and 1,059 files, with no
  errors (about 17 minutes on the fleet box). Then
  `--only sudowoodo_stand --write` ran after the metallic-roughness read was
  added. That is the only row with such a map, so no other row's numbers
  changed.
