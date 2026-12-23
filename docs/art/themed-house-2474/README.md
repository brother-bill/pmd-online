# Themed tier-1 houses (#2474): sixteen hero-starter designs

**Retired in 2D, 2026-12-21 (owner):** every hero has the plain house there, so
nothing draws the 32 `House_Hero_*` sheets any more. They stay on the CDN until
the owner approves removing them. The designs live on as the 3D camp's
`house_h1sNN` models. No new starter needs a design. The rest of this page is
the record from before that.

The owner accepted the sixteen themed tier-1 exteriors on 2026-11-10: one
112×112 RGBA day picture per starter line, from
`~/pokemon-assets/custom/houses/starter-concepts-20261109-fixed/` on the
operator's host. The runtime catalog that draws them is in the app (below).
The CDN sheets are derived here from those exact pixels, staged for upload,
and published by the owner.

**State:** the code is in and tested, and the sheets are derived and staged
(method A, owner 2026-11-10). The accepted PNGs came from the
`art/themed-house-2474-inbox` branch (commit 1e086b2e1819), and `accepted/source/`
holds them byte for byte. Until the owner uploads, every client draws the plain
house in their place (`drawableHouse`). That is the fallback the tests pin, not
a broken state.

## What the game does with them

| | |
|---|---|
| Who picks the design | The ORIGINAL hero's starter line (`starterHomeTheme`), through evolution. Never the party leader, never the ground. |
| Who picks the ground | Unchanged. The partner chose the initial ground; the saved ground is authoritative and is only read. |
| Where it stands | From tier 1, wherever the standing structure is the house. Tier 0 keeps the hero's tent. A picked dome (tier 2+) or hut (tier 3+) stays as picked. |
| Ids | `h1s01`–`h1s16`, the first child's hero codes (`../themed-house-2020/compatibility.json`). `pmdHome.house` keeps storing `house`; no stored choice is rewritten. |
| Resolver | `homeStructureFor(house, tier, heroTheme)` in `house-registry.ts`. It is the one function behind `HomeTerrainService.structureFor` (the plot at home) and `HomeService.buildMine` (the snapshot). |
| Visitors | The snapshot carries the host's resolved id, and a visitor draws `houseForTier(snapshot.house, tier)` with no cast of its own. An older client clamps an unknown id to `house` (`sanitizeHouseId`). |
| Missing art | `drawableHouse` walks `legacy`: hero house → plain V2 house → `House_Normal.None`, same 112² box and 5×3 footprint. No sheet the manifest lacks is requested. A day sheet without its night is drawn by day; a night without its day is never used. |
| Lighting | Day only: the generated dusk grade and the door pool, never the legacy window seeds. With the night pair: its painted night (`plot-lighting.ts`). |
| 3D camp | A model slot per id, `house_h1sNN` (`houseModelId`). The 16 Tripo models are approved and shipped (2026-11-10, `heroHouseModel`, size 3.0 and each one's base), with their credit rows in `manual.json`; the files go up with the owner's upload. The camp asks the hero slot first, then the house it is drawn as (`camp3dHouseModelIds`): the plain house's model while the hero sheets are not up, else the hero sheet on its plane. A model takes the camp's light and night grade; the night sheet is 2D only. |

## Derived sheets (`pipeline/hero_houses.py`)

Each design becomes the plain V2 house's exact grid: two 448×336 sheets
(`House_Hero_<Species>_V1.None` / `.Night`), 112² cells, rows closed / ajar /
open, four night-flicker columns, `row_directions [closed, ajar, open]`.
Every cell is the accepted picture. The only changes are listed below, each
confined to that design's row in `masks.json`, and none touches alpha:

- **Day, closed:** the accepted pixels, byte for byte, in all four columns.
- **Day, open:** the door leaf's opaque pixels become the dark interior color
  (7,24,0), as the V2 open row does.
- **Day, ajar:** the leaf narrowed toward its hinge, sampling only its own
  pixels, so the latch-side 3 of 16 columns open onto the interior color. That
  is the accepted V2 ajar row's proportion.
- **Night:** each color the V2 day sheet has takes V2's own night color,
  exactly. The V2 pair maps 25 day colors one to one, and none of the
  sixteen designs uses any of them. Every other color takes V2's night
  restated as one hue-keeping grade fitted to those 25 pairs:
  `a * day + b * luma + tint`, with `a` and `b` shared by the channels and the
  tint per channel. Its fit is mean 15, worst 34 levels, and the values are in
  `acceptance.json`. A free 3×4 affine fits V2 closer (mean 9.7) but turned
  Squirtle's blue roof teal, because V2's warm palette never shows a blue.
  Glass is the closed runs of glass-like pixels in a window box (below), and
  it takes V2's four flicker colors. A door's revealed interior stays dark.

`masks.json` holds one row per theme. `door` is the leaf's interior as a
half-open box `[x0,y0,x1,y1]` in native px: thirteen designs keep V2's door
exactly, `[48,88,64,110]`, Totodile's sits 2 px higher and Chimchar's 3. `hinge`
is `left` or `right`. `glass` lists the window boxes, `glass_max_luma` (default
35) is the darkest a pane gets, and `glass_colors` lists painted reflections.
Glass is each closed run of glass-like pixels inside a box: it touches neither
the box's edge nor transparency and has at least 4 pixels. The frame and
mullions bound it, and the outline outside the frame runs past the box. The
masks were read off the accepted pixels. Most designs' glass lands exactly on
V2's extents, x 23–31 and 81–91, y 80–91 (73 and 74 px).

```bash
cd apps/pmd-online
python3 docs/art/themed-house-2474/pipeline/hero_houses.py build \
    --source ~/pokemon-assets/custom/houses/starter-concepts-20261109-fixed
python3 -m unittest discover -s docs/art/themed-house-2474/pipeline -p 'test_*.py'
```

It writes `accepted/source/` (the accepted bytes, copied), `accepted/acceptance.json`
(every hash, the method, the masks and the sheet-contract checks), the 64
staged files plus `manifest-entries.json` under `staging/objects/` (the CDN's
`objects/` layout), and 3× contact sheets under `review/` (day closed, ajar
and open, then night columns 0–2). The build fails if any check fails:
closed day equal to the accepted picture, day columns identical, alpha equal
across all 24 cells, door edits inside the door box, flicker inside the glass.
Two runs write the same bytes.

## Publishing (owner only)

Publishing is the operator's step, in the private asset-publishing runbook.
After it:

1. Purge `https://assets.tahatime.com/objects/manifest.json` (an existing
   key) in the tahatime.com zone.
2. Run `pnpm run emit:objects-manifest`, then `pnpm run audit:placeholders --write-doc`,
   and commit both. The sixteen hero-house ledger rows leave doc 31 §7.

## Captures

`scripts/capture-house-v2.cjs` takes themed host and visitor examples at
12:00 and 23:00. The 2D and 3D cameras are recorded unchanged, on an
operator or CI box only (no fleet browser runs):

```bash
node scripts/capture-house-v2.cjs http://localhost:4374 "$(node scripts/lib/records-dir.cjs handoffs/hero-house/pikachu)" \
    --art staged --starter Pikachu --expect hero:Pikachu --visit h1s02 --build-commit <sha>
```
