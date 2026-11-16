# Asset pipeline runbook — updating the CDN from source-repo updates

How to pull new upstream content (SpriteCollab sprites/portraits, PMDODump
tilesets/particles/items/icons/bg), regenerate our Phaser-ready assets, upload
to the CDN, and keep the game's registries in sync.

- Pipeline home: `~/pokemon-assets/pipeline/` (see its `README.md` for script details)
- CDN topology/CORS/debugging: [asset-cdn.md](./asset-cdn.md)
- Bucket: R2 `pmd-online-images` → `https://assets.tahatime.com`

## What each category needs (post-processing map)

| Category | Source repo | Regenerate when… | Processing |
|---|---|---|---|
| `sprites/` | SpriteCollab `sprite/` | SpriteCollab pulled | `sprite.py`: parses AnimData.xml, builds Phaser atlas JSON per animation layer, extracts offset data (body/hands/head pixels), per-Pokémon manifest |
| `portraits/` | SpriteCollab `portrait/` | SpriteCollab pulled | `portrait.py`: copies 40×40 PNGs, flattens variant dirs, per-ID manifest with traits |
| `tilesets/` | PMDODump `RawAsset/TileDtef/` | RawAsset submodule updated | `genAtlasV2.js`: slices 24px tiles, dedupes, 1px extrude, packs `dungeon-atlas.{png,json}` |
| `particle/` | PMDODump `RawAsset/Particle/` | RawAsset updated | `particle.py`: slices direction-suffixed sheets into Phaser atlases + combined manifest |
| `item/` | PMDODump `RawAsset/Item/` | RawAsset updated | straight copy (no processing) |
| `bg/` | PMDODump `RawAsset/BG/` | RawAsset updated | `sheet.py --category bg` (atlas JSON + manifest, 2026-09-14): the 25 weather/backdrop PNGs copied byte-identical + one Phaser atlas JSON per strip + `bg/manifest.json`. The key carries the frame count (`Snow.16`, `Fog.1`); 5 of the 25 are multi-frame. Doc 17 |
| `icon/` | PMDODump `RawAsset/Icon/` | RawAsset updated | `sheet.py --category icon` (2026-09-14): PNGs copied byte-identical + one Phaser atlas JSON per strip (`W % H == 0` square frames) + `icon/manifest.json`. Shapes in design doc 30 §3.1 |
| `objects/` | PMDODump `RawAsset/Object/` | RawAsset updated | `sheet.py --category object` (2026-09-14): PNGs byte-identical + atlas JSON using the particle suffix rules (`None`/`Flip`/`<int>`) + `objects/manifest.json`; 22 of 89 are animated strips (flowers, portals, updraft, sea cradle). Doc 30 §3.2 |
| `beam/` | PMDODump `RawAsset/Beam/<Name>/` | RawAsset updated | `sheet.py --category beam` (2026-09-14): `beam/<Name>/{Head,Body,Tail}.png+.json`, each layer split by `BeamData.xml` `<TotalFrames>` along the width (Body is a 1px-tall stretch segment except `Lightning`), + `beam/manifest.json`. Doc 30 §3.3 |
| `sound/` | manually acquired audio (the old local-assets folder is retired) | — | managed by hand + `sound/manifest.json`; embedded credits and missing roles in the attribution inventory |
| `feature/`, `ui/` | manually managed images and audio, including converted PMDO district maps | — | managed by hand; management/conversion does not establish original authorship |

All of this is wrapped by `pipeline/bin/ingest.sh [categories…]` — it runs the
right generator per category into `pipeline/staging/` (exact CDN layout) and
stamps `staging/meta/versions.lock.json` with the source commits, so you never
lose track of which repo versions the CDN assets came from.

Keep [attribution sidecars](asset-attribution.md) with each upload: capture the
exact source credit records, review the manual audio/UI entries, and copy the
reviewed `public/asset-attribution/` directory to `staging/meta/attribution/`
before the `meta` upload below. The current CDN stamp and this runbook name
different SpriteCollab commits; the inventory preserves both candidates until
the upload records and served art have been reconciled. A provenance timestamp
alone does not settle that conflict.

## The runbook

```bash
cd ~/pokemon-assets

# 0. Preserve the current baseline (what the CDN matches right now)
cp pipeline/versions.lock.json pipeline/reports/versions-pre-update-$(date +%Y%m%d).json

# 1. Update source repos
git -C SpriteCollab pull
git -C PMDODump pull && git -C PMDODump submodule update --init --recursive

# 2. Regenerate — only the categories whose sources changed
pipeline/bin/ingest.sh sprites portraits        # after a SpriteCollab pull
pipeline/bin/ingest.sh tilesets particle item icon bg   # after a PMDODump/RawAsset pull

# 3. Diff staging vs CDN
#    Small categories (item/icon/bg/particle/tilesets) — no creds needed:
pipeline/bin/diff-cdn.sh item icon bg
#    HUGE categories (sprites ~400k files, portraits ~50k) — use the bucket
#    listing diff (needs R2 creds); HEAD-per-file would take hours AND
#    rate-limits the CDN, which makes other audits report false 404s:
export R2_ACCOUNT_ID=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=...
pipeline/bin/diff-r2.sh sprites portraits

# 4. Upload (dry-run first, then live). Never deletes remote files.
pipeline/bin/upload.sh sprites portraits        # review the dry-run
pipeline/bin/upload.sh --live sprites portraits
pipeline/bin/upload.sh --live meta              # provenance stamp

# 5. If the diff showed STALE (replaced) files: purge the Cloudflare cache
#    (dashboard → tahatime.com zone → Caching → Purge). New files need no purge.
```

## Explorers of Sky map backgrounds — staged 2026-10-14

Actual import artifacts and the converter live in
[reference/explorers-backgrounds](reference/explorers-backgrounds/README.md).
The converter is committed here, beside its artifacts, so the asset pipeline
can run the same conversion without an undocumented local patch. It reads only
JSON and image data from a local download of the Project Pokémon map-background
albums (`<inbox>` below: any folder holding that download's `catalogue.json`
and album directories); catalogue.images is empty, so the three known album
directories are the inventory.

```bash
# Use the asset pipeline's Pillow 11.3.0 environment, or a local venv with that version.
python docs/reference/explorers-backgrounds/pipeline/import_eos.py \
  --inbox <inbox> \
  --output docs/reference/explorers-backgrounds \
  --rescue-manifest docs/reference/zone-paintings/staging/feature/zone/manifest.json
pnpm run generate:zone-registry docs/reference/explorers-backgrounds/staging/feature/zone/manifest.json
pnpm run generate:credits
python -m unittest discover -s docs/reference/explorers-backgrounds/pipeline -p 'test_*.py' -v
pnpm run validate:credits
```

The executed Python was /tmp/pmd-eos-venv/bin/python with Pillow 11.3.0.
Attribution additions are emitted as attribution-rows.json and appended to
manual.json without reserializing its existing rows. Gallery evidence is a
separate reviewed input: actual APNG and GIF item links were collected where
available; blocked item bodies and the still album are recorded, not invented.

420 downloads (54,288,643 bytes): 338 still PNGs, 40 APNGs, 42 GIFs. Only 17 GIFs
animate. Original byte hashes yield 406 unique payloads (14 duplicate groups).
Complete composited RGBA frames, native dimensions and the full delay sequence
yield 383 exports: 326 stills and 57 animations, with 36 alias groups. All 420
source filenames, IDs and byte hashes survive in sourceAliases and inventory.json.
No title-based or first-frame dedupe, crop, rescale or transparency normalization.
Native dimensions range from 256–1440 px wide and 192–1344 px high; map renders
larger than the DS screen are retained as delivered.

Animation exports use frame0.png for Reduce motion and numbered Phaser atlas
frames in multirow pages at most 4096×4096. ZoneFrames keeps the legacy
sheet/fps contract and adds pages, locations and exact durationsMs. No common
10ms frame repetition or averaged fps. APNG posters are excluded when present;
none of these sources has a separate poster. D17P11A.gif retains 31 frames and
60/130/200ms delays; D29P11A.gif retains 46 frames and 60/130ms delays across two
pages. GIF delays describe the downloaded export, not verified game timing.

The canonical generator writes 452 rows: the original 69 Rescue Team rows remain
unchanged, followed by 383 Explorers rows. EOS keys are exclusively
feature/zone/eos/<id-format-album>/<file>; source is explorers, sourceId is the
original ID. Later classification assigns localized names to 110 of the 383
EOS exports and reviewed tags to 62. The remaining 273 retain ID-based place
identities without a name key; unclassified rows keep empty tags. Metadata alone
does not establish authored maps or gameplay access. The parser validates keys, page bounds, non-overlapping
frame slots, frame count and finite positive delays. Credits distinguish source
host, uploader and ripper from original art authorship; upstream rights and all
existing credits remain.

upload-allowlist.json pins 499 new EOS objects plus the separately flagged
replacement feature/zone/manifest.json (500 objects, 46,803,435 bytes). Its SHA256
is a3aa64bf5334be6a355d3c1bc2dfffa3295a7720efc9e56fcc17147b9c1b1249;
the staged combined manifest SHA256 is
a91b2b2ef29c3d3752aeb2fb5400d0995f1ad5dced055e6a9f2e8b38f67d1dc5.
The existing Rescue Team staging manifest remains unchanged.
The [2026-10-15 publication audit](reference/explorers-backgrounds/publication-readiness-20261015.json)
verified every local object. The live manifest still has 69 Rescue Team rows,
matching the retained RT bytes; the 452-row manifest has not been published.
Its replacement remains held for a coordinated compatible-client release.

**Publication is reserved for the operator's exact allowlist review.** No live
upload or CDN write was run. Before publishing, compare the current live manifest
SHA with the reviewed baseline and reconcile any drift; publish only reviewed
objects. After upload, HEAD-check every allowlisted key; the manifest is the only
existing key proposed for replacement, so any cache purge is limited to that
replacement. Worker checks are focused under the owner batch trial; final combined
lint/typechecks/full Angular units/build/browser gates remain enabled.

## Keeping THIS repo in sync afterwards

```bash
cd ~/singularity/apps/pmd-online

# Rewrites src/app/features/dev-tools/config/sprite-coverage.ts from a live CDN audit
pnpm sync:sprite-coverage

# Spawn pools exclude sprite-less species — regenerate whenever coverage changes
pnpm generate:spawn-tables

# Rewrites src/app/shared/lib/pokemon-data/portrait-forms.generated.ts: which
# SpriteCollab form each @pkmn forme's portrait is (Squawkabilly-Blue → 0001),
# from tracker.json at the commit the CDN's meta/versions.lock.json names
pnpm generate:portrait-forms

# Gate everything
pnpm validate:content && pnpm audit:sprites && pnpm test

# Commit sprite-coverage.ts + dungeon-spawn-tables.generated.ts
# (+ portrait-forms.generated.ts) together
```

Notes:
- `sprite-coverage.ts` is generated — don't hand-edit the set.
- Species in the missing set render as Substitute "?" (0000);
  `pnpm validate:content` warns which main-quest bosses are affected.
- Portraits are NOT sprites: every dex 1..1025 has a portrait set, the 45
  sprite-less ones included. Portraits resolve by dex number and forme
  (`loadSpeciesPortraitUrl`), never through the sprite id, and the panes say
  "Portrait only" for a species that plays as the Substitute (2026-10-20).
- `portrait-forms.generated.ts` matches @pkmn formes to the tracker's form
  names (exact, then prefix, then the generator's `ALIASES`). A new forme
  name that matches neither is drawn as its base form; the run prints how
  many did, and `pmd-portrait.spec.ts` spot-checks the table.
- Don't run coverage sync while a bulk HEAD sweep (`diff-cdn.sh` on a big
  category) is running — rate-limited responses read as false "missing".
  The sync script retries non-404s, but avoid the overlap anyway.

## Known state (2026-07-16)

- Sources baseline: PMDODump `6fdf9e26` (2025-08-23), SpriteCollab `89cf6e71`
  (2026-07-16, sprites/portraits uploaded → 980/1025 coverage).
  `PMDODump/RawAsset` is clean again (the dirty state was 89 locally
  git-deleted `Object/*.png`, restored 2026-07-17).
- Upstream check 2026-07-17: RawAsset master has NO TileDtef changes since our
  clone (only 4 `Tile/ForestCamp*` files, unused by the game) — the 104 CDN
  dungeon atlases are current. PMDODump main-repo updates (through 2026-04)
  touch engine/data only, irrelevant to CDN assets.
- 45 dex numbers remain unsprited upstream (nobody has made them yet) — they
  stay in `MISSING_SPRITE_DEX_NOS` until SpriteCollab grows them.
- `icon/` (109 files) uploaded 2026-07-16 and read by the status badges since
  2026-09-14 (A2); `bg/` grew its manifest 2026-09-14 (A7) and the weather
  overlays read it through the same loader.
- Unused-asset report: `python3 ~/pokemon-assets/pipeline/bin/audit-usage.py`
  (items/icons/bg/particles/tilesets/sound referenced-vs-inventory + broken
  sound reference check).

## Author zone collision at native size

Author collision offline with `pnpm run author:zone-collision <slug> --painting <painting.png> --mask <walkable.png>`. The mask must match the painting’s native dimensions: white is walkable; black or transparent pixels block movement. Positive integer dimensions are supported, including Beau Plains at 480×311; do not pad or resize a painting to an 8px multiple. Collision uses an 8px grid with partial edge cells clipped to the image bounds. For new maps with odd dimensions, the Tiled metadata uses a 1px grid so the runtime reads the exact native width and height.

Alternatively, use `--hsl <hue-min,hue-max,saturation-min,lightness-min,lightness-max>` to seed walkability from painting colors (hue 0–360; saturation/lightness 0–1). The helper writes `public/maps/zone-<slug>.json` with merged obstacle rectangles and empty Stations/Exits layers. Re-runs preserve hand-authored layers, including Stations, Exits and NPCs, along with the existing image and map metadata; painting dimension changes require an explicit coordinate migration. `--image` sets the CDN-relative painting path when creating a map, and `--overlay <path.svg>` exports a self-contained before/after collider review. Review seed-derived collision, trim props and doorway approaches, and author stations/exits by hand before shipping. The native Beau Plains handoff produced 72 rectangles for review; it is an authoring seed, not an approved live map.
