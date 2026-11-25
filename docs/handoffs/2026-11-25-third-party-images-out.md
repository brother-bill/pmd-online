# Third-party images out of the tree (epic 74, tree audit actions 2, 3, 4)

The superproject's pmd-online tree audit (section 3, action list items 2-4)
asked for every committed piece of other people's art to leave the
repository once the derived pixel fixtures had landed. They landed in #1791
(the zone-pixels generator and its fixtures), so this change removes the files.

## Removed (628 files, 75.2 MiB)

- `docs/reference/explorers-backgrounds/`: every Explorers of Sky render,
  atlas page and page JSON under `staging/`, the 20 contact sheets,
  `inventory.json`, `operator-inventory.json` and
  `publication-readiness-20261015.json`.
- `docs/art/eos-zone-contact-sheet.png`.
- `docs/reference/zone-paintings/staging/feature/zone/*.png` (the 69
  Rescue Team paintings) and `pipeline/sheets/zone-paintings.png` (their
  contact sheet).
- `docs/reference/phaser3/` (the whole folder: Phaser 3 era captures
  showing PMDO and SpriteCollab art; its tooling was already gone).
- `docs/design/assets/` (the two reference screenshots for doc 69).
- `docs/art/house-redraw-2015/references/*.png` and
  `pixellab-openapi-20261015.json`.

The CDN still serves all the game art (checked: the Explorers frame and a
Rescue Team painting both answer 200). The git history still holds every
removed byte until the fresh public history (audit action 17).

## Kept

- The two pipelines (`import_eos.py`, `zone_paintings.py` and their tests,
  `pngio.py`, `sheetfont.py`, `crops.json`, the reports, the HTML sheet).
- `gallery-evidence.json` (the importer reads it) and `attribution-rows.json`.
- **The staged manifests and the upload allowlist** (keys, sizes and hashes,
  no art). The Explorers `staging/feature/zone/manifest.json` has to stay:
  the CDN still serves the 69-row manifest (the 452-row replacement is held),
  so the staged file is the only copy of the bytes the allowlist pins.
  Without it, `fixtures:zone-pixels:check` cannot pass anywhere.
- The JSON files in `house-redraw-2015/references/`; `checksums.json` keeps
  every row as the record of what the pack held.

## Behavior (decided)

- Doc 69's two references are now a text description of their layout in
  §0 ("The two references"), and §3 and §4 refer to that description.
- Links to removed images in live docs now point at the CDN copies
  (`eos-zone-ids.md`'s 383 frame links, doc 61's proof table, the house
  brief). Handoffs, archive, review and audit docs were not touched: they move
  private under audit action 6.
- A `.gitignore` in each staging folder refuses PNGs, and the Explorers one
  refuses everything under `staging/` but the manifest.
- `no-art-reads.spec.ts` gains a guard: the removed paths must not exist,
  and the three folders that held images must hold none. Planting a PNG or
  recreating `docs/design/assets` fails it (checked).
- `test_import_eos.py`'s staged-export test skips when the inventories and
  staging are absent. `themed-house-2020/validate.py` skips the removed
  references' checksum rows when the file is missing.
- `THIRD_PARTY_NOTICES.md` drops the five "in this repository" rows for the
  removed files, and the Explorers section says the renders are not here.
  `credits.generated.ts` is regenerated.
- The asset-pipeline doc's import commands write to the gitignored
  `local-assets/explorers-backgrounds` instead of the repository.

## Verification

- `pnpm run lint`: pass. `pnpm run typecheck`: pass (exit 0).
- `pnpm run test:dir src/testing/zone-pixels/no-art-reads.spec.ts` and
  `src/app/shared/lib/credits`: pass. `pnpm run validate:credits`: pass.
- `pnpm run fixtures:zone-pixels:check`, offline (paintings from the
  `local-assets/zone-art` cache, manifest from staging): 16 files, 18 tests,
  pass, so every committed fixture still derives from the art.
- With `PMD_ZONE_ART=cdn` the same check fails on one pin only,
  `feature/zone/manifest.json`, because the CDN serves the 69-row manifest.
  That was already the case before this change.
- `python3 -m unittest` in `zone-paintings/pipeline`: pass. The Explorers
  pipeline test was not run (Pillow is not installed here). It compiles.
- `pnpm run test`: 1672 spec files, all pass (exit 0).

## Open

- Where the removed art is archived privately is the owner's call. This
  change relies on the private repository's history and the CDN.
