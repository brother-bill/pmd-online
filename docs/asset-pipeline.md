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

## Explorers of Sky map backgrounds — pending import

Source: Project Pokémon's albums `878-map-backgrounds`,
`908-animated-map-backgrounds-gif` and `879-animated-map-backgrounds`.
The operator's 2026-10-13 inventory reports 420 downloads: 338 still PNGs,
42 GIFs and 40 APNGs, plus `catalogue.json`, with 15 byte-identical groups.
These are input counts, not verified import counts. Two empty `D15P41A.gif`
downloads were dropped upstream; do not invent a row for the missing download.

**Job 2956, 2026-10-14: not staged or uploaded.** The job's home is `/tmp`;
neither the inbox nor the external pipeline exists in the container. Searches
under the available workspace, home, temporary and mount directories found no
`pokemon-assets` directory. Mount the source inbox and pipeline into the job
before continuing. No source bytes, dimensions, animation delays, unique count
or imported contact sheet were verified. No Explorers registry or attribution
rows have been added.

Start with these read-only preflight commands in the environment holding the
assets (these commands have not succeeded in this job):

```bash
test -r ~/pokemon-assets/custom/inbox/projectpokemon-map-backgrounds/catalogue.json
test -d ~/pokemon-assets/pipeline
cat ~/pokemon-assets/pipeline/README.md
```

The import must record its actual conversion and staging commands here once
the pipeline is available. Keep the following evidence with the staged batch:

- Parse the catalogue as data; verify each listed file's bytes and SHA-256.
  Decode downloads only with image tools. Group by catalogue SHA-256, choose
  one stable canonical file per group, and retain every other title/album/page
  as an alias in the manifest. Distinct animation formats are not duplicates
  merely because their title or first frame matches.
- Stage each unique still at its decoded dimensions, without resizing or
  filtering. A map larger than the DS's 256×192 display is not evidence that
  it was upscaled; retain the map render's pixels.
- Decode GIF and APNG composited frames with the pipeline's Pillow 11.3,
  preserving disposal, blend and transparency. For APNG, exclude a separate
  default image from the animation when Pillow reports one. Write a native-size
  frame-zero PNG, horizontal RGBA sheet and Phaser atlas JSON with numbered
  frames, like `objects/`. Preserve source frame delays in the manifest. For
  unequal delays, repeat frames at their common time step so the registry's
  single `fps` preserves playback timing; never silently average delays.
- Use keys exclusively under `feature/zone/eos/`. Each unique registry row
  carries `source: 'explorers'`, the canonical original ID as `sourceId`, an
  ID-based slug/place ID, empty tags until classified, and `frames` for an
  animation. Leave `nameKey` absent until the naming ticket.
- Add one `manual.json` attribution row per staged image/sheet, with its
  output SHA-256 and catalogue page URL. Credit Project Pokémon as the source
  host; do not guess an individual artist or ripper. Preserve original source
  hashes and aliases in the import manifest.
- Generate a labelled contact sheet from the staged stills/frame-zero images,
  with canonical ID, kind, dimensions and aliases. Report raw downloads,
  unique imports and animated imports separately.

Registry integration needs a separate file lease: `zone-registry.ts` currently
widens `zone-registry.generated.ts`, whose generator also freezes
`src/testing/fixtures/zone-manifest.json`. The manifest parser only accepts
flat zone/district PNG keys and Rescue Team kinds, and
`zone-registry.spec.ts` pins all 69 rows to Rescue Team and the frozen manifest.
Extend those inputs and guards for the EOS subdirectory and animation metadata
before adding rows; appending rows only to the wrapper leaves those checks red.

**OWNER_REQUIRED: live upload remains a production write.** Prepare a dry-run
restricted to the new EOS keys and their attribution sidecars after staging.
Do not run `upload.sh --live` here. Following owner approval and upload to
`pmd-online-images`, HEAD-check every new still, sheet, atlas and manifest key
against the staged inventory and record failures. Purge the CDN cache only if
the dry-run identifies existing keys being replaced. Full batch unit and
deployment browser validation remain release gates.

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
