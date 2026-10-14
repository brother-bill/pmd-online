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

## Keeping THIS repo in sync afterwards

```bash
cd ~/singularity/apps/pmd-online

# Rewrites src/app/shared/config/sprite-coverage.ts from a live CDN audit
pnpm sync:sprite-coverage

# Spawn pools exclude sprite-less species — regenerate whenever coverage changes
pnpm generate:spawn-tables

# Gate everything
pnpm validate:content && pnpm audit:sprites && pnpm test

# Commit sprite-coverage.ts + dungeon-spawn-tables.generated.ts together
```

Notes:
- `sprite-coverage.ts` is generated — don't hand-edit the set.
- Species in the missing set render as Substitute "?" (0000);
  `pnpm validate:content` warns which main-quest bosses are affected.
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

Alternatively, use `--hsl <hue-min,hue-max,saturation-min,lightness-min,lightness-max>` to seed walkability from painting colours (hue 0–360; saturation/lightness 0–1). The helper writes `public/maps/zone-<slug>.json` with merged obstacle rectangles and empty Stations/Exits layers. Re-runs preserve hand-authored layers, including Stations, Exits and NPCs, along with the existing image and map metadata; painting dimension changes require an explicit coordinate migration. `--image` sets the CDN-relative painting path when creating a map, and `--overlay <path.svg>` exports a self-contained before/after collider review. Review seed-derived collision, trim props and doorway approaches, and author stations/exits by hand before shipping. The native Beau Plains handoff produced 72 rectangles for review; it is an authoring seed, not an approved live map.
