# Asset pipeline: producing the game's assets from the upstream art

How new upstream content (SpriteCollab sprites and portraits, PMDODump
tilesets, particles, items, icons and backgrounds) becomes the Phaser-ready
asset tree the game loads, and how this app's registries follow it.

- **The tools are not in this app.** They live in a separate repository,
  **pmd-asset-tools** (not public yet). Every `pipeline/bin/...` command on
  this page is run from a checkout of it.
- The game reads the tree from a CDN, or from any folder in the same layout:
  [asset-cdn.md](asset-cdn.md) has the topology, the override and the
  debugging checklist.
- Building a pack of your own and playing it in the community build:
  [community-build.md](community-build.md).

## Setup: the upstream checkouts

The asset tools build from two public repositories,
[SpriteCollab](https://github.com/PMDCollab/SpriteCollab) and
[PMDODump](https://github.com/audinowho/PMDODump), each pinned to a commit
by the tools' version lock. From the pmd-asset-tools checkout:

```bash
python3 pipeline/bin/upstream.py fetch            # both checkouts, at their pinned commits
python3 pipeline/bin/upstream.py status           # each checkout against its pin

# An upstream sync: move one pin, then fetch it
python3 pipeline/bin/upstream.py bump <name> <commit>
python3 pipeline/bin/upstream.py fetch
```

Bumping the pin is how an upstream update reaches the assets. The pin is
what the ingest stamps into the tree's `meta/versions.lock.json`, so the
served assets always say which upstream commits they came from.

### Environment variables

| Variable | Meaning |
|---|---|
| `PMD_ASSETS_HOME` | The pipeline directory, holding `staging/` and `reports/`. This app's `pnpm run models:tiers` reads it too: it writes its model tiers into `staging/models` there by default |
| `PMD_UPSTREAM_ROOT` | Where the upstream checkouts are |
| `PMD_ASSETS_CDN_BASE` | The CDN base URL that `diff-cdn.sh` compares against. It has no default, so a checkout that does not set it never reaches a CDN |
| `PMD_STAGING_DIR` | The folder `serve-staging.sh` serves, when it is not `staging/` |
| `PMD_GENERATOR_PYTHON` | The Python interpreter the generators run under |
| `PMD_ONLINE_DIR` | This app's folder (`apps/pmd-online/`), for the pipeline's usage audit, which compares what the registries here reference with what the tree holds |

## Two paths: the community pack and the operator's staging

**Community path.** Anyone with a pmd-asset-tools checkout can build a pack:

```bash
uv run --locked pipeline/bin/community-pack              # every category
uv run --locked pipeline/bin/community-pack item icon bg # only these
PMD_STAGING_DIR=out/community-pack pipeline/bin/serve-staging.sh   # http://localhost:8788
```

`community-pack` fetches the pinned upstreams, runs the ingest and writes a
pack in the served layout to `out/community-pack/`. It never reads or writes
the project's CDN and uploads nothing. [community-build.md](community-build.md)
takes it from there.

**Operator path.** The project's own CDN is filled from staging:

```bash
pipeline/bin/ingest.sh [categories...]   # into pipeline/staging/, in the CDN's exact layout
pipeline/bin/serve-staging.sh            # serves staging on http://localhost:8788
pipeline/bin/diff-cdn.sh [categories...] # what staging changes on the live CDN; needs PMD_ASSETS_CDN_BASE
```

Try the staged tree in the game before anything is published: run the dev
server here and open `http://localhost:4201/?assets=http://localhost:8788`
([asset-cdn.md](asset-cdn.md#pointing-the-game-somewhere-else-assets)).
**Publishing is the operator's private step**, in the private
asset-publishing runbook; it is not described here.

## What the ingest makes of each category

| Category | Upstream source | Regenerate when... | What the ingest makes |
|---|---|---|---|
| `sprites/` | SpriteCollab `sprite/` | its pin moves | Parses each `AnimData.xml`, builds one Phaser atlas JSON per animation layer, extracts the offset data (body, hands and head pixels), and writes a per-Pokémon manifest |
| `portraits/` | SpriteCollab `portrait/` | its pin moves | Copies the 40×40 PNGs, flattens the variant folders, and writes a per-ID manifest with traits |
| `tilesets/` | PMDODump `RawAsset/TileDtef/` | the RawAsset submodule changes | Slices 24px tiles, deduplicates them, extrudes 1px and packs `dungeon-atlas.{png,json}` |
| `particle/` | PMDODump `RawAsset/Particle/` | RawAsset changes | Slices the direction-suffixed sheets into Phaser atlases plus a combined manifest |
| `item/` | PMDODump `RawAsset/Item/` | RawAsset changes | A straight copy |
| `bg/` | PMDODump `RawAsset/BG/` | RawAsset changes | The weather and backdrop PNGs copied byte-identical, one Phaser atlas JSON per strip and `bg/manifest.json`. The key carries the frame count (`Snow.16`, `Fog.1`). Doc 17 |
| `icon/` | PMDODump `RawAsset/Icon/` | RawAsset changes | PNGs copied byte-identical, one Phaser atlas JSON per strip (`W % H == 0` square frames) and `icon/manifest.json`. Shapes in design doc 30 §3.1 |
| `objects/` | PMDODump `RawAsset/Object/` | RawAsset changes | PNGs byte-identical, atlas JSON using the particle suffix rules (`None`/`Flip`/`<int>`) and `objects/manifest.json`. Doc 30 §3.2 |
| `beam/` | PMDODump `RawAsset/Beam/<Name>/` | RawAsset changes | `beam/<Name>/{Head,Body,Tail}.png+.json`, each layer split by `BeamData.xml` `<TotalFrames>` along the width (Body is a 1px-tall stretch segment except `Lightning`), and `beam/manifest.json`. Doc 30 §3.3 |
| `sound/` | none: hand-managed audio | — | Not made by the ingest. Managed by hand with `sound/manifest.json`; embedded credits and missing roles are in the attribution inventory |
| `feature/`, `ui/`, `video/`, `models/` | none: hand-managed images, audio, films and models, including converted PMDO district maps | — | Not made by the ingest. Managing or converting a file does not establish its original authorship |

The categories the ingest does not make are also the ones a community pack
lacks; [community-build.md](community-build.md#what-a-community-build-lacks-and-why)
lists them with the reason for each.

Keep [attribution sidecars](asset-attribution.md) with every publication:
capture the exact source credit records, review the manual audio and UI
entries, and include the reviewed `public/asset-attribution/` directory as
the tree's `meta/attribution/`. The current CDN stamp and the July upload
record name different SpriteCollab commits; the inventory preserves both
candidates until the upload records and served art are reconciled. A
provenance timestamp alone does not settle that conflict.

## An upstream update, step by step (operator)

```bash
# In pmd-asset-tools
python3 pipeline/bin/upstream.py status                 # where each checkout stands
python3 pipeline/bin/upstream.py bump <name> <commit>   # move one pin
python3 pipeline/bin/upstream.py fetch

# Regenerate only the categories whose source changed
pipeline/bin/ingest.sh sprites portraits                     # after a SpriteCollab bump
pipeline/bin/ingest.sh tilesets particle item icon bg        # after a PMDODump bump

# Judge it in the game, then see what it changes on the CDN
pipeline/bin/serve-staging.sh
PMD_ASSETS_CDN_BASE=<cdn base> pipeline/bin/diff-cdn.sh item icon bg
```

- `diff-cdn.sh` checks file by file, which suits the small categories
  (item, icon, bg, particle, tilesets). The huge ones (sprites ~400k files,
  portraits ~50k) would take hours that way and rate-limit the CDN, which
  makes other audits report false 404s; their diff is part of the operator's
  private publishing step.
- Then publish (the operator's private step) and update this app's tables
  ([below](#keeping-this-app-in-sync-afterwards)).
- A **replaced** file needs a cache purge after publishing; a new one does
  not ([asset-cdn.md](asset-cdn.md#caching)).

## Explorers of Sky map backgrounds — staged 2026-10-14

The converter and its evidence inputs live in
[reference/explorers-backgrounds](reference/explorers-backgrounds/README.md).
The converter is committed so the asset pipeline can run the same conversion
without an undocumented local patch. Its output (the renders, atlases,
inventory and allowlist) is third-party art and its records, so it is written
outside the repository, into the gitignored `local-assets/` (epic 74, removed
from the tree on 2026-11-25). The staged manifest and allowlist stay (keys,
sizes and hashes, no art), with copies in `src/testing/fixtures/`. It reads only
JSON and image data from a local download of the Project Pokémon map-background
albums (`<inbox>` below: any folder holding that download's `catalogue.json`
and album directories); catalogue.images is empty, so the three known album
directories are the inventory.

```bash
# Use the asset pipeline's Pillow 11.3.0 environment, or a local venv with that version.
# The importer reads its gallery evidence, and the previous manifest whose
# reviewed names it keeps, from --output.
mkdir -p local-assets/explorers-backgrounds/staging/feature/zone
cp docs/reference/explorers-backgrounds/gallery-evidence.json local-assets/explorers-backgrounds/
cp docs/reference/explorers-backgrounds/staging/feature/zone/manifest.json local-assets/explorers-backgrounds/staging/feature/zone/
python docs/reference/explorers-backgrounds/pipeline/import_eos.py \
  --inbox <inbox> \
  --output local-assets/explorers-backgrounds \
  --rescue-manifest docs/reference/zone-paintings/staging/feature/zone/manifest.json
pnpm run generate:zone-registry local-assets/explorers-backgrounds/staging/feature/zone/manifest.json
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
source filenames, IDs and byte hashes survive in sourceAliases (the inventory.json
that also held them left the repository with the renders).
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
The 2026-10-15 publication audit (its record left the repository with the
renders) verified every local object. The live manifest still has 69 Rescue Team rows,
matching the retained RT bytes; the 452-row manifest has not been published.
Its replacement remains held for a coordinated compatible-client release.

**Publication is the operator's private step**, after a review of the exact
allowlist. No live upload or CDN write was run for this import.

## Keeping this app in sync afterwards

Once new assets are on the CDN, from `apps/pmd-online/`:

```bash
# Rewrites src/app/shared/config/sprite-coverage.ts from a live CDN audit
pnpm sync:sprite-coverage

# Rewrites src/app/shared/config/shadow-sizes.generated.ts (each sprite's
# ShadowSize, and the very large ones)
pnpm sync:shadow-sizes

# Spawn pools exclude sprite-less species — regenerate whenever coverage changes.
# It ends by laying the hand edits (dungeon-spawn-overrides.ts) back on top, and
# names any that no longer fit (design doc 02 §5.1)
pnpm generate:spawn-tables

# Rewrites src/app/shared/lib/pokemon-data/portrait-forms.generated.ts: which
# SpriteCollab form each @pkmn forme's portrait is (Squawkabilly-Blue → 0001),
# from tracker.json at the commit the CDN's meta/versions.lock.json names
pnpm generate:portrait-forms

# Rewrites src/testing/fixtures/sprite-sets.json: each manifest's variants and
# the core animations each one lacks. src/app/sprite-sets.spec.ts then checks
# that every gift, spawn, recruit and starter species draws a complete sprite,
# and lists the gaps it knows of; art that closes one drops its row there.
# Which directions a core sheet lacks is read off its picture and atlas (about
# 18,000 sheets, a minute), never off the manifest's available_directions,
# which leaves out rows that are drawn (sheet-directions.ts)
# It also rewrites src/app/shared/lib/pokemon-data/altcolor-looks.generated.ts
# from that fixture: each species' SpriteCollab recolors (rule class `look`:
# `Altcolor`, `Original`), the looks Chansey's desk offers
# (`pnpm generate:altcolor-looks` re-writes it from the committed fixture, no
# network), then re-write the form-name audit against it
# (docs/audit/sprite-variants.md; `--refresh` also re-reads SpriteCollab's tracker)
pnpm emit:sprite-sets
pnpm audit:sprite-variants -- --write

# Gate everything
pnpm validate:content && pnpm audit:sprites && pnpm test

# Commit sprite-coverage.ts + dungeon-spawn-tables.base.generated.ts
# + dungeon-spawn-tables.generated.ts
# (+ portrait-forms.generated.ts, sprite-sets.json, altcolor-looks.generated.ts) together
```

Notes:
- `sprite-coverage.ts` is generated — don't hand-edit the set.
- Species in the missing set render as the Substitute doll, `sprites/0000/0001/`
  (`substitute-doll.ts`; the base coat of `0000` is a test drawing, never shown);
  `pnpm validate:content` warns which main-quest bosses are affected.
- A form with no sprite on a species that has one (Galarian Stunfisk) is the
  doll too, and the doll plays the animations Sirfetch'd lacks. Brute Bonnet and
  Iron Jugulis have no sprite at all and are wild as the doll (`SPRITELESS_WILD`);
  no other species without a sprite is. All three are hand
  lists in `src/app/shared/config/substitute-art.ts`; `sprite-sets.spec.ts`
  fails when the art lands, and the row goes.
- Portraits are NOT sprites: every dex 1..1025 has a portrait set, the 45
  sprite-less ones included. Portraits resolve by dex number and forme
  (`loadSpeciesPortraitUrl`), never through the sprite id, and the panes say
  "Portrait only" for a species that plays as the Substitute (2026-10-20).
- `portrait-forms.generated.ts` matches @pkmn formes to the tracker's form
  names (exact, then prefix, then the generator's `ALIASES`). A new forme
  name that matches neither is drawn as its base form; the run prints how
  many did, and `pmd-portrait.spec.ts` spot-checks the table.
  The matching lives in `scripts/lib/spritecollab-tracker.ts`, which
  `scripts/scan-sprite-variants.ts` shares: that scan lists every form
  SpriteCollab draws beside whether a player can get it
  ([variant-scan-2026-12.md](variant-scan-2026-12.md)).
- A 429 from the CDN's per-IP rate limit is never read as "missing"
  (`scripts/assets/cdn-retry.ts`, shared by the sync and the CDN
  validators): it waits out `Retry-After`, 10 s at least, and a sweep that
  still cannot get an answer for a dex number stops without writing
  `sprite-coverage.ts`. Running the sync beside a bulk HEAD sweep
  (`diff-cdn.sh` on a big category) is safe, only slower.

## Known state (2026-07-16)

A dated record, kept for its history; the upstream pins in pmd-asset-tools'
version lock are the current state (`upstream.py status`).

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
- Unused-asset report: the pipeline's usage audit in pmd-asset-tools, with
  `PMD_ONLINE_DIR` pointing at this app (items, icons, bg, particles, tilesets
  and sound, referenced against the inventory, plus a check for broken sound
  references).

## Author zone collision at native size

Author collision offline with `pnpm run author:zone-collision <slug> --painting <painting.png> --mask <walkable.png>`. The mask must match the painting’s native dimensions: white is walkable; black or transparent pixels block movement. Positive integer dimensions are supported, including Beau Plains at 480×311; do not pad or resize a painting to an 8px multiple. Collision uses an 8px grid with partial edge cells clipped to the image bounds. For new maps with odd dimensions, the Tiled metadata uses a 1px grid so the runtime reads the exact native width and height.

Alternatively, use `--hsl <hue-min,hue-max,saturation-min,lightness-min,lightness-max>` to seed walkability from painting colors (hue 0–360; saturation/lightness 0–1). The helper writes `public/maps/zone-<slug>.json` with merged obstacle rectangles and empty Stations/Exits layers. Re-runs preserve hand-authored layers, including Stations, Exits and NPCs, along with the existing image and map metadata; painting dimension changes require an explicit coordinate migration. `--image` sets the CDN-relative painting path when creating a map, and `--overlay <path.svg>` exports a self-contained before/after collider review. Review seed-derived collision, trim props and doorway approaches, and author stations/exits by hand before shipping. The native Beau Plains handoff produced 72 rectangles for review; it is an authoring seed, not an approved live map.
