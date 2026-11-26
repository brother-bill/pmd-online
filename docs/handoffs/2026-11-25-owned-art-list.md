# The owned-art list for the downloadable pack

`scripts/emit-owned-art-list.ts` writes
`public/asset-attribution/owned-art.json`: one row per file of the art the
operator made, and no pixels. The format is `docs/PACKS.md` in
brother-bill/pmd-asset-tools ("The owned-art list, and the manifest"),
which this job read through `gh api`. The document is
`{ format: "pmd-owned-art", schema: 1, files: [...] }`, each row exactly
`key`, `bytes`, `sha256`, `source` and `license`, sorted by key, two-space
JSON with a final newline. That is what `pmd-assets pack build --list`
reads, and what it writes as a pack's manifest.

## What landed

| File | What |
|---|---|
| `scripts/emit-owned-art-list.ts` (new) | The plan (`planOwnedArt`), the emit (`buildOwnedArtList`, fetching every CDN file through `ASSET_BASE_URL` and hashing it) and the offline check (`checkOwnedArtList`). |
| `scripts/emit-owned-art-list.spec.ts` (new) | The selection rule, the tier expansion, the refusals, the row shape, every way `--check` catches a stale list, and the committed list against the repository. |
| `public/asset-attribution/owned-art.json` (new) | 1,232 files, 390.2 MiB: 8 `feature/` rows from manual.json, 398 models × 3 tiers (1,194 `models/` rows), and the café's 30 `feature/cafe/v2/` files. |
| `public/asset-attribution/manual.json` | 16 flower bloom models' sha256 (below). |
| `package.json` | `emit:owned-art`, and `emit-owned-art-list.ts --check` at the end of `validate:content`. |
| `docs/asset-attribution.md` | A row for `owned-art.json`. |

## Behavior (decided)

- **Which rows.** A manual.json row whose provenance names PixelLab,
  Tripo3D or imagegen, or says the operator made, generated, drew or wrote
  it (`isOwnedProvenance`). Only mentioning the operator is not enough:
  `feature/district/north-v3.png` is a PMDODump conversion that cites
  "operator ticket #626", and it stays out. Two rows with no generator
  are in: the café facade ("Operator-generated", tool not recorded) and
  the square's cloud-shadow mask and decor manifest (script-drawn and
  hand-written by the operator).
- **`source` is the provenance verbatim.** For a styled piece it names the
  PMDO source (or other source) it was styled from: the Colosseum facade
  names north-v3.png, and the square names the Red Rescue Team painting.
  A tier row appends "This file is the <tier> tier of manual.json's
  models/<id>.glb." The 30 café files share one `CAFE_SOURCE`, taken from
  THIRD_PARTY_NOTICES and `pixellab-ids.md`. It names the PixelLab pieces,
  the north-v3 crops used as the style reference, the pieces with no
  generator recorded, and the build's own hand-drawn additions.
- **Tiers** come from the registry: `modelFilePath(row, tier)` over
  `MODEL_TIER_ORDER` for a tiered `MODEL_REGISTRY` row, or the one file
  of an untiered row. All 398 rows are tiered today. A model path no
  registry row ships is refused. The CDN's `models/manifest.json` is not
  consulted, because it lists only 353 of the 398 (the five 2026-11-24
  sets are missing from it). All 1,194 tier files answered 200.
- **The café** is `buildCafeArt`'s output, read from the build rather than
  the CDN, so `--check` verifies its bytes offline. The CDN's 30 files
  were also checked by hand, and they are byte for byte the build.
- **`--check` reads no network** because it gates every deploy through
  `validate:content`. It checks the keys, sources and licenses, the row
  shape, every sha256 manual.json records (the desktop tiers and the
  `feature/` rows), the café bytes and the formatting. It cannot see a
  phone or high tier that changed on the CDN. The emit sees that: it
  re-fetches everything (about 20 s here) and refuses on any desktop
  mismatch.
- **License** `CC BY-NC-SA 4.0` on every row (owner decision 2026-11-25,
  through the operator; this job did not ask with FLEET_ASK, as the brief
  said).

## manual.json's 16 stale flower hashes

The first emit refused 16 `models/flower_*_bloom.glb` rows: their recorded
desktop sha256 was not the CDN's. manual.json recorded them in #1517
(2026-11-18 16:46 UTC), and the CDN's tier files were last modified at
21:36 UTC that day. `docs/handoffs/2026-11-18-flowers-3d-poses.md`
explains it: "During the job the operator re-exported all 17 bloom models
with a new tree." The 16 hashes now match what the CDN serves. The
provenance text still describes the first export's node tree (`head` >
`petals`; the new tree can hold `head_2`, `center` and so on). Who made
the models, and from what, is unchanged.

## Open, for others

- **`models/` is not in PACKS.md's layout.** Its categories are
  `particle/ portraits/ sprites/ tilesets/ item/ icon/ bg/ objects/ beam/`
  (fetched) and `feature/ ui/ sound/` (owned), and "anything else … is
  refused". So `pack build` will refuse the 1,194 model rows until
  pmd-asset-tools adds `models/` as an owned category. The brief asked for
  the tiers, so they are in the list (FLEET_TICKET below).
- **The PixelLab `objects/` and `item/` art has no manual.json rows.**
  THIRD_PARTY_NOTICES counts about 300 furniture, flower and set sheets
  "styled from PMDO objects", 136 PixelLab item icons and 21 imagegen café
  objects. None of them has a per-file manual.json row, so none is in
  this list. The owner's answer says the styled pieces belong in the
  pack, so they need provenance rows (with each piece's PMDO source)
  before this script can list them (FLEET_TICKET below).
- Hosting the pack is the owner's step, not this ticket's.

## Verification

From `apps/pmd-online`: `pnpm run lint` and `pnpm run typecheck` exit 0.
`pnpm run test:dir scripts/emit-owned-art-list.spec.ts` passes 8 of 8,
and `pnpm run test:dir src/public-files.spec.ts` passes 2 of 2.
`pnpm run validate:content` ends "Owned-art list up to date (1232
files).", and `pnpm run emit:owned-art` wrote the file. The full
`pnpm run test` passed: 1,681 files, 31,587 tests passed and 17 skipped.
