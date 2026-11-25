# Authoring floors, walls, objects and decorations

Use the existing path: source art → native-size PNG → category ingest in the
asset tools → staging preview in the game → publication (the operator's) →
game registry or map. Start by reusing or editing the PMDO art; generate or
draw what that inventory lacks. The worked example below replaces the
wooden-chair placeholder with a still sprite.

## Evidence and prerequisites

Researched 2026-09-17, tools section revised 2026-11-25. **Repo-verified**
below means the file was read in this checkout, not that an art batch was
generated or published. **Asset tools** means the step runs in
**pmd-asset-tools**, the separate repository that holds the asset pipeline
(not public yet), which cannot be read from this checkout. **Advice** means
an authoring recommendation, not a generator guarantee.

Read these first:

- [Asset pipeline](asset-pipeline.md): the asset tools' commands, staging,
  the community pack and what the ingest makes of each category.
- [Asset CDN](asset-cdn.md): URL resolution, the `?assets=` override, CORS
  and cache.
- [Decoration objects, §§1 and 3](design/31-decoration-objects.md): inventory,
  palette, prompt workflow and intended art specification.
- [Town districts, §2](design/32-town-districts.md): painted maps and collision.
- [September 15 handoff, §4](archive/handoffs/2026-09-15-districts-and-west.md):
  the custom-art helpers as they were then.

Producing assets means these commands, run from a pmd-asset-tools checkout
([asset-pipeline.md](asset-pipeline.md) has the setup and the environment
variables):

```bash
python3 pipeline/bin/upstream.py fetch        # SpriteCollab and PMDODump at their pinned commits
pipeline/bin/ingest.sh objects                # one or more categories, into pipeline/staging/
pipeline/bin/serve-staging.sh                 # staging on http://localhost:8788, to try in the game
pipeline/bin/diff-cdn.sh objects              # what staging changes on the CDN (needs PMD_ASSETS_CDN_BASE)

# Without staging rights: a pack of your own, served the same way
uv run --locked pipeline/bin/community-pack objects
PMD_STAGING_DIR=out/community-pack pipeline/bin/serve-staging.sh
```

The app's `pnpm install` does not install the asset tools or their Python
and atlas dependencies; pmd-asset-tools' own README covers them. The
art-cleanup helpers doc 31 and the September handoff describe (a motif
cropper with a contact sheet, a pixelizer with an Object palette, prompt
templates for the image generators) were never part of this app. Check
pmd-asset-tools' README for what it carries today and for each helper's
arguments, rather than the older docs.

## What already exists

| Tool or source | Purpose and output | Evidence |
| --- | --- | --- |
| PMDODump `RawAsset/TileDtef/` through `pipeline/bin/ingest.sh tilesets` | Dungeon art: slice 24px tiles, deduplicate, extrude 1px, pack `tilesets/<Name>/dungeon-atlas.png` and `.json` | Asset tools; [asset-pipeline.md](asset-pipeline.md) |
| PMDODump `RawAsset/Object/` and the project's own object art through `pipeline/bin/ingest.sh objects` | Copy PNGs unchanged; emit Phaser atlas JSON and `objects/manifest.json`. The same sheet step makes `icon/`, `bg/` and `beam/` | Asset tools; runtime schema verified below |
| PMDODump `RawAsset/Tile/` | Painted towns and interiors to crop motifs from. Curved perspective often needs cleanup by hand | Doc 31 and the September handoff |
| `pipeline/bin/serve-staging.sh` | Serves `pipeline/staging/` (or `PMD_STAGING_DIR`) on port 8788 with `Access-Control-Allow-Origin: *`, for the game's `?assets=` override | Asset tools; [asset-cdn.md](asset-cdn.md#pointing-the-game-somewhere-else-assets) |
| [Legacy character splitter](../scripts/splitSprites/split_sprites.py) and [shell wrapper](../scripts/splitSprites/split_sprites.sh) | Read `AnimData.xml` and animation/offset/shadow PNGs next to the script, crop eight direction rows, extract offsets, then pack `phaser-json-hash` with TexturePacker. Outputs `split_sprites/` and `final_output/`. Requires Pillow and TexturePacker. | Repo-verified; **character format**, not a floor/object converter |
| [Sheet manifest emitter](../scripts/emit-sheet-manifest.ts) | Fetch the **live CDN** `objects`, `icon` or `bg` manifest and write a formatted JSON test fixture. It does not create an atlas or publish a runtime manifest. | Repo-verified |
| [Map obstacle emitter](../scripts/emit-map-obstacles.ts) | Read a registered map from `public/maps/`, write `src/testing/fixtures/<map>-obstacles.json` using the runtime collider parser. | Repo-verified |

Doc 31 inventories unused props, packed statues, painted interiors, fill
tiles and ambient effects. Treat its counts as dated inventory, not a live
stock list. `pnpm run audit:placeholders` reports current registry gaps;
the F3 Asset gallery is the visual inventory once the game is running.

## File and visual contracts

### Dungeon tiles: 24px, with a specific autotile order

[DungeonConfig](../src/app/shared/config/dungeon-grid/dungeon.config.ts) declares 24×24px
tiles, 1px extrusion and a 432×192 source layout: three sections (`wall`,
`secondary`, `floor`), each six tiles wide and eight high. These are source
layout dimensions, not a required size for the packed atlas PNG.

[DungeonTileSelector](../src/app/features/dungeon/lib/dungeon-renderer/dungeon-tile-selector.ts)
contains 47 neighbor rules in 48 positions (one null slot).
[DungeonTileset](../src/app/features/dungeon/lib/dungeon-renderer/dungeon-tileset.ts)
expects frame names such as `tileset_0_floor_7`, with no `.png` suffix.
The fully surrounded fill is index 7. Animation names encode sequence and
duration; preserve the generator's names and ordering. Do not feed a generic
Wang tileset or a differently ordered 47-tile export directly to this loader.

For a new floor/wall family, use an existing TileDtef source as the layout
template. Replace the appropriate section's art while preserving the other
sections, slot order and source metadata. Author outside/inside corners,
edges, narrow passages and isolated tiles, not just a repeatable center.
Run the tileset ingest (`pipeline/bin/ingest.sh tilesets` in the asset
tools), then check its generated frame keys against the selector. Where the
asset tools take a custom tileset source is theirs to document; this checkout
has no verified import command for one.

[DungeonLoaderService](../src/app/features/dungeon/lib/dungeon-renderer/dungeon-loader.service.ts)
HEAD-checks both `tilesets/<Name>/dungeon-atlas.png` and `.json`, then calls
`load.atlas`. A new theme needs a consuming `tileset` entry in
[dungeon-registry.ts](../src/app/shared/config/dungeon-registry.ts).
Home floor/wall swatches are a separate consumer in
[swatch-registry.ts](../src/app/shared/config/swatch-registry.ts) and
[interior-set.ts](../src/app/features/home/scenes/interior-set.ts): atlas swatches
currently request index **0**, while the dungeon selector's fully surrounded
slot is **7**. Do not assume those consumers select the same frame; inspect
both when authoring a shared atlas. Sheet swatches use `objects/` strips.
A repeating wallpaper is therefore not a complete dungeon wall tileset.

### Native size and zoom are different measurements

The Guild Grounds and Landing descriptors use **native 24px art at camera
zoom 3**: a 24px feature occupies 72 screen pixels. Painted image layers draw
at 1:1 world size. Do not export a 3× PNG or shrink a 24px map to 16px; the
camera supplies the magnification. See
[guild-grounds-stations.ts](../src/app/features/town/scenes/district/guild-grounds-stations.ts),
[landing-stations.ts](../src/app/features/town/scenes/district/landing-stations.ts) and
[district-plumbing.ts](../src/app/core/scenes/district-kit/district-plumbing.ts).

**This is not a global 24px rule.** The home placement renderer currently
uses `CELL_PX = 16` in
[furniture-draw.ts](../src/app/shared/lib/home-draw/furniture-draw.ts).
Without an explicit `art: {w, h}`, a prop draws at its footprint ×16px.
`art` is a display size, distinct from PNG frame size and collision footprint;
feet are bottom-center and tall art may extend upward. Doc 31's proposed
24px footprint specification does not override this implemented behavior.
The example uses 16px art to match its actual home display size.

### Palette, outline and transparency

Doc 31's recorded PMDO Object palette has gray-purple outlines `#635A63`,
cream highlights `#FFFFC7`, green and warm wood ramps. Its new-object target
is **at most 32 colors**, a 1px outline and light from top-left. Item icons
use a different, black-outline style: do not quantize furniture against the
inventory-icon palette. The doc says `palette.json` mixed Object and Item
colors and proposes an Object-only default; verify whether that change has
landed before trusting the default. Use the local `--palette` option with
the Object-only palette when needed.

Advice: compare against a nearby PMDO object and the destination floor at
native size and in-game zoom. Favor readable silhouettes and restrained
texture over noisy detail. Match floor/wall colors to the corresponding
tileset; do not outline every seamless floor cell like an inventory icon.
Keep floor fills opaque, prop backgrounds transparent and sprite edges
crisp. Inspect alpha over light and dark backgrounds for halos. Avoid baking
a second ground shadow into furniture: the current
[placed-props renderer](../src/app/features/home/scenes/placed-props.ts) already
draws one for pieces that cast shadows.

Object atlas contracts are in
[sheet-manifest.ts](../src/app/shared/lib/rendering/sheet-manifest.ts):
`objects/<Key>.png`, `objects/<Key>.json` and `objects/manifest.json`, with
row and column padded to three digits in each frame name, e.g.
`Chair_Wood.None_000_000.png`. Use the helpers `sheetFrameName()` and
`sheetTextureKey()` in code. For new animation strips, doc 31 recommends
4–10 square frames horizontally, consistent dimensions and feet position,
and `.Flip` when mirrorable. `.None` is suitable for a single still. Existing
objects have other sizes, so 24×24 is not a universal object frame format.
The manifest reports geometry; timing is chosen by the game (`frame_ms` is
null), so exporting a GIF with a frame delay does not wire up animation.

### Painted ground maps need matching collision

Painting a wall does not create a collider. Doc 32 describes the original
PMDO `.rsground` collision as an 8px blocked-cell grid, converted by an
operator-side rsground-to-Tiled converter (not in this app) into merged
Tiled obstacle rectangles.
Do not coarsen that collision to 24px: it can seal narrow paths.

In this repo, map JSON lives under `public/maps/`; paintings are usually
CDN-relative `feature/district/...` image paths. The
[district map reader](../src/app/core/scenes/district-kit/district-map.ts) uses
`Below Player` / `Above Player` image layers and named `obstacles`,
`Stations`, `Exits`, `NPCs`, `Decorations` object layers. Coordinates are
**world pixels**, not tile indices. Match image bounds to
`width × tilewidth` and `height × tileheight`. Author axis-aligned rectangles
or circles: ellipses become circles using width/2; arbitrary polygons and
rotated shapes are not implemented as such by this reader.

After moving a painted wall, tree, doorway or station, edit its geometry in
Tiled too, preserving walkable approaches and exit openings. Re-emit, e.g.:

```bash
# From apps/pmd-online/
pnpm run emit:map-obstacles north
pnpm run test
```

New maps need a `MAPS` row in the emitter and a `DistrictDescriptor`, with
reach coverage using [station-reach.ts](../src/testing/station-reach.ts).
Do not copy a new outdoor scene implementation. The emitter rejects an empty
obstacle layer; it does not infer collision from image pixels. The `peak`
map is deliberately absent because its source has no collision.

## Choosing how to make the art

Prices below are USD examples from official sources checked 2026-09-17,
not quotes for this project. Recheck before buying. Labor estimates are
planning advice, not measured production timings; include rejected outputs
and cleanup when estimating cost per usable asset.

| Route | Good for here | Cost | Output-to-game steps |
| --- | --- | --- | --- |
| Pixel-focused generation: Retro Diffusion / PixelLab | Missing furniture silhouettes, coordinated variants, tile ideas, short decoration loops | Retro Diffusion documents roughly $0.03 Fast / $0.06 Plus examples and $0.10 tileset generation; its free `check_cost` is authoritative. PixelLab lists Bitforge 32×32 with transparency at an estimated $0.00734/image; this is API usage, not its editor subscription. Allow cleanup time. | Use doc 31's prompt templates; supply a same-family reference and target dimensions; save original and settings; normalize with a pixelize step as needed; fix seams/alpha in an editor; export to the proper source format; ingest and preview. Vendor tile ordering still needs conversion to the PMD template. |
| General image generation, e.g. Midjourney | Composition/material exploration and source images for manual reduction | Midjourney Basic is $10/month, Standard $30/month. Rerolls use plan capacity. Doc 31 estimates 3–5 rerolls per usable object; this was not benchmarked here. | Use doc 31's prompt template; download a source PNG into the inbox; crop one object; pixelize to the intended native size with Object palette/hard alpha; redraw details that vanish; then follow the same object or tileset ingest. A pixel-styled render is not a ready atlas. |
| Tile editors: Aseprite + Tiled | Seam repair, full floor/wall neighbor sets, repeated patterns, collision authoring | Tiled is free/open source. Aseprite is paid; see checkout for the current price. Budget hours for a coherent tileset rather than minutes for one fill tile. | Draw tiles in Aseprite; inspect its 3×3 tiled preview; test terrain transitions in Tiled; arrange PNG cells to the existing TileDtef layout; ingest as `tilesets`. For painted maps, export the edited map JSON and matching paintings, then re-emit collision fixtures. Tiled terrain metadata does not replace the runtime's neighbor rules. |
| Crop, recolor, upscale/pixelize an existing source | Matching PMDO motifs already in paintings; palette variants of existing props | Local tools have no per-image service charge; time and any source/editor costs remain. Recolors can take minutes; perspective cleanup can take hours. | Crop the motif from the painted source (doc 31 describes a contact-sheet cropper); clean the crop in an editor; preserve a native source. Upscale only a preview with integer nearest-neighbor scaling. For large/blurred sources, reduce once with pixelize, palette-match and hand-repair; export PNG and ingest. Upscaling cannot restore missing source detail. |
| Hand pixel art: Aseprite or LibreSprite | Precise outlines, bespoke tiny objects, final corners, consistent animation frames | LibreSprite is free/open source; Aseprite requires a purchase. No generation fee. Budget artist time, potentially hours per new prop and longer per family. | Start at final native dimensions with reference palette; draw silhouette, shade, refine outline/alpha; preview at actual scale; export a still or horizontal strip to the asset tools' object source, or populate the TileDtef template; ingest. |

Sources: [Retro Diffusion API examples/pricing](https://github.com/Retro-Diffusion/api-examples),
[PixelLab API models/pricing](https://www.pixellab.ai/pixellab-api),
[Midjourney plans](https://docs.midjourney.com/hc/en-us/articles/27870484040333-Comparing-Midjourney-Plans),
[Aseprite features](https://www.aseprite.org/), [Aseprite purchase](https://www.aseprite.org/buy/),
[Tiled](https://www.mapeditor.org/), [Tiled terrain authoring](https://docs.mapeditor.org/en/stable/manual/terrain/),
[LibreSprite](https://github.com/LibreSprite/LibreSprite).

For generation, keep the established `inbox → pixelize → ingest → gallery →
publish` loop. Doc 31 holds the provider-specific prompt templates.
Record the subject, reference image, target frame size, footprint/display
size, palette, light direction, background and animation/seam requirements.
Save the prompt, model/version, seed where supported, source file and accepted
export together. This is advice for repeatability, not an existing automatic
provenance feature for custom art; `versions.lock.json` stamps upstream commits.

An **illustrative art brief**, derived from doc 31 rather than quoted from the
prompt templates: “Small wooden chair, PMDO object reference palette,
top-down three-quarter view matching the town props, warm wood, top-left
light, one native pixel gray-purple outline, transparent background, no text,
no baked shadow.” Set dimensions in the tool as well as describing them.
For floor fills, request seamless X/Y edges and no isolated-object outline.
Always examine the result; a prompt is not a geometry or palette validator.

## Worked example: a wooden-chair still

This is a followable operator recipe, **not a claim that this documentation
change created or published the chair**. It uses the custom-object route
because its ingest and registry seam are documented; no new converter is
needed. `chair_wood` has since been given its art (its row is a `prop` now);
the steps are the same for any row still on `placeholder`. The repo commands
below were checked against `package.json`. The asset-tools commands are the
ones [asset-pipeline.md](asset-pipeline.md) documents and were not run here.

### 1. Make one file at its actual display size

Read the prerequisites above. In a pixel editor create
a 16×16 transparent canvas for the existing `chair_wood` 1×1 footprint.
Draw a small wooden chair using the Object reference palette and ≤32 opaque
colors. Use a one-pixel outline; put its feet at the bottom of the frame;
omit a ground shadow. Keep the editable source, and export at **100%
scale** as `Chair_Wood.None.png` into the object source folder that
`pipeline/bin/ingest.sh objects` reads in pmd-asset-tools (its README names
the folder).

This uses hand art, so no pixelize step is needed. A generated chair must
first go through the prompt and pixelize cleanup loop and meet the same
output dimensions. For a taller chair, explicitly
choose its `art` display size and author a matching frame; do not let a
large square export get silently squeezed into 16×16.

### 2. Ingest and inspect staging

```bash
# Terminal A: the pmd-asset-tools checkout
pipeline/bin/ingest.sh objects
pipeline/bin/serve-staging.sh       # http://localhost:8788
```

Without staging rights, `uv run --locked pipeline/bin/community-pack objects`
and `PMD_STAGING_DIR=out/community-pack pipeline/bin/serve-staging.sh` do the
same into `out/community-pack/`.

Expect `pipeline/staging/objects/Chair_Wood.None.png`,
`Chair_Wood.None.json`, and an entry in `objects/manifest.json` with one row,
one frame per row and 16×16 frame dimensions. Check that its atlas includes
`Chair_Wood.None_000_000.png`. If absent, look at the asset tools' object
ingest, not at this app; renaming an app fixture cannot fix a missing atlas.

```bash
# Terminal B: from apps/pmd-online/
pnpm run dev
```

Open `http://localhost:4201/?assets=http://localhost:8788`, then F3 →
Asset gallery → objects. Staging must contain the other assets needed to
boot the game too: the override changes the entire asset base, with no
per-file CDN fallback. Check palette, alpha, size and readability beside
existing props. The override persists in localStorage; clear it later with
`http://localhost:4201/?assets=` (or the hub's "Clear and reload").

### 3. Connect the existing catalog row

In [furniture-registry.ts](../src/app/shared/config/furniture-registry.ts),
change only this row's helper and texture argument, keeping its existing
options:

```typescript
// Before
placeholder('chair_wood', {
// After
prop('chair_wood', 'Chair_Wood.None', {
```

The existing label, `story.home.furniture.chair_wood` translations, price
band, footprint and `sit` verb already exist. No new i18n key or market item
is needed for this art-only replacement. For a genuinely new catalog row,
add the label and en/es/ja keys, then run `pnpm run generate:market-items`;
it writes `../../libs/pmd-shared/pmd-contracts/src/market-items.generated.ts` in the
superproject, so coordinate that change with its maintainer.

[plot.scene.ts](../src/app/features/home/scenes/plot.scene.ts) loads still furniture
from `objects/${def.baseTexture}.png` through `AssetService`; the manifest
enables gallery discovery and animated-sheet loading. A static row does not
become animated merely because its PNG contains multiple frames: use
`animatedProp()` and the established animation configuration for that case.
Furniture rotations currently mirror one image; four rotation states do not
mean four independently drawn viewing directions.

Preview the chair in a home using the existing editor; verify its feet,
shadow, mirror behavior, occupancy and approach for sitting. Gallery success
alone cannot prove placement scale. These are human visual checks; automated
jobs leave Playwright/e2e to CI.

### 4. Diff, publish, then refresh the fixture

The operator reviews what staging changes on the CDN
(`pipeline/bin/diff-cdn.sh objects`, with `PMD_ASSETS_CDN_BASE` set) and
publishes it. The diff covers the whole category, so it can include other
staged objects, not only the chair. **Publishing is the operator's private
step**; contributors cannot write to the CDN. Source images are not bundled
into the app by committing a file under `public/`.

Both development and production normally use `https://assets.tahatime.com`.
New image names need no cache purge, but an existing **manifest** changed to
include one can be stale at the edge until its URL is purged. Expected
public CORS is `Access-Control-Allow-Origin: *`.

```bash
# From apps/pmd-online/, AFTER publication and any manifest cache purge
pnpm run emit:objects-manifest
pnpm run audit:items
pnpm run audit:placeholders --write-doc
pnpm run validate:market-items
pnpm run lint
pnpm run typecheck
pnpm run test
```

The manifest emitter reads the CDN unless `ASSET_BASE_URL` names another
tree ([scripts/README.md](../scripts/README.md#pointing-scripts-at-a-local-asset-folder));
`?assets=` does not redirect it, and the committed fixture should describe
the CDN. Review the fixture diff and the generated doc-31 ledger, then commit
them with the registry change. `audit:items` checks live asset URLs;
`validate:market-items` confirms this art-only edit did not change the shared
market contract. If a new story/i18n key was added, also run
`pnpm run validate:story-keys`; dungeon registry changes warrant
`pnpm run validate:content`. Automated jobs leave e2e to CI.

Finally clear the staging override and verify the same chair loads from the
CDN in the gallery and home. Preserve the editable source in the
asset tools' checkout as well as the shipped PNG/JSON; a CDN export alone is not a
reproducible source asset.
