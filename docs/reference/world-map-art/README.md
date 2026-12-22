# World map artwork (doc 41 W2), October 4

This is the art for the Dungeon Gate's world-map overlay: one 640×360
painting, the 240×40 node-frame strip and twelve 32×32 emblems. They sit
under `feature/world-map/` at exactly the CDN keys `world-map.config.ts`
already asks for. Nothing in `src/` changed. The overlay and
`WorldMapArtService` already swap each placeholder for its file once that
file decodes, and they keep the CSS placeholder for any file that 404s.

**Status: PUBLISHED.** `sea.png`, `sky.png` and `marker-party.png` have been on
`assets.tahatime.com` since 2026-12-22, checked that day: each answers 200 with
the bytes in this folder. The fourteen files of October have been there since
2026-10-04 07:46 UTC. On 2026-10-13 each key answered 200 with these
exact bytes. (Until then this line said "staged only".)

## Provenance

The brief chose generation (imagegen, then `pixelize.py` with the
Object-only palette). The box this job ran on had **neither**:

- no image-generation skill, service or API key;
- no `~/pokemon-assets`, so no `pixelize.py`, `crop-decor.py`,
  `serve-staging.sh` or `custom/PROMPTS.md`;
- no Python imaging library.

Buying a service or creating credentials was out of scope. So instead of
stopping with nothing, the package was **authored procedurally**. A seeded
Node painter (`pipeline/paint-backdrop.mjs` + `dress-backdrop.mjs`) draws
the continent at native 640×360. It uses a heightmap rendered in the game's
3/4 oblique view, so south faces show as cliffs. Hand-built pixel routines
(`paint-markers.mjs`) draw the frames and emblems. Every color is chosen
from the PMDO Object palette. **No historical game artwork was copied or
collaged.** The district paintings were looked at as style references only
and are not in this folder.

`pipeline/finish.mjs` stands in for `pixelize.py`'s palette pass. It hard-
thresholds alpha at 128, clears the RGB of every transparent pixel, snaps
each color to its nearest Object-palette entry (CIE76) and drops the
least-used colors down to the cap. The painter already authors in palette,
so on these sources it changes **0 pixels**: it is the guarantee, not a
repair. Because the real `pixelize.py` was never run, the host's exact
treatment of these files (its outline rule, its palette build) is **not
verified**. If the owner wants that run, the command is in §Processing,
and these PNGs are valid inputs.

The prompts these files answer, the references and the revision log are in
[`PROMPTS.md`](PROMPTS.md).

## Runtime files (the upload)

| Key under the CDN root | Size | Colors | Alpha | Bytes |
|---|---|---|---|---|
| `feature/world-map/backdrop.png` | 640×360 | 58 (cap 64) | opaque | 59,207 |
| `feature/world-map/node-frame.png` | 240×40 | 14 (cap 32) | binary | 1,056 |
| `feature/world-map/emblem/the-hometown-wilds.png` | 32×32 | 9 | binary | 283 |
| `feature/world-map/emblem/the-sealed-coast.png` | 32×32 | 9 | binary | 301 |
| `feature/world-map/emblem/the-spine-of-the-sky.png` | 32×32 | 8 | binary | 265 |
| `feature/world-map/emblem/the-riven-hours.png` | 32×32 | 6 | binary | 291 |
| `feature/world-map/emblem/the-northern-reach.png` | 32×32 | 8 | binary | 255 |
| `feature/world-map/emblem/the-lantern-marches.png` | 32×32 | 10 | binary | 277 |
| `feature/world-map/emblem/the-riftfall-isles.png` | 32×32 | 14 | binary | 322 |
| `feature/world-map/emblem/the-sunless-span.png` | 32×32 | 8 | binary | 233 |
| `feature/world-map/emblem/the-hollow-crown.png` | 32×32 | 7 | binary | 357 |
| `feature/world-map/emblem/the-worlds-edge.png` | 32×32 | 7 | binary | 227 |
| `feature/world-map/emblem/pit.png` | 32×32 | 6 | binary | 251 |
| `feature/world-map/emblem/raid.png` | 32×32 | 7 | binary | 217 |
| `feature/world-map/sea.png` | 276×480 | 6 | binary | 13,409 |
| `feature/world-map/sky.png` | 640×336 | 7 | binary | 2,708 |
| `feature/world-map/marker-party.png` | 48×32 | 3 | binary | 247 |

The first fourteen are 63,542 bytes, against doc 41 §4.6's ~106 KB budget for
those three rows. All seventeen are 79,906. `node-frame.png` frames run left to right: `locked-a`,
`locked-b`, `open-a`, `open-b`, `cleared-a`, `cleared-b`. That matches the
overlay's `--frame-row × -240px` with a 120 px idle step.

The last three rows are the map's motion and its "you are here" arrow. The
October brief left them out, and the map stands without them: the backdrop
paints its own sea and sky, and the arrow has a CSS stand-in. The owner ordered
them on 2026-12-21 (#7156) and approved all three on 2026-12-22, when they were
uploaded and switched on. Each has its own scripts and check, apart from
`pipeline/`, and an order that records how it was made:

- **`sea.png`**: eight frames of the southern water. PixelLab drew frames 2 to
  8 and frame 1 is the painting's own. `motion/sea/`,
  `docs/art/orders/2026-12-22-world-map-sea-strip.md`.
- **`sky.png`**: the painting's own clouds, cut out by script into still
  layers that the map drifts. Nothing in it is generated. `motion/sky/`,
  `docs/art/orders/2026-12-22-world-map-sky-strip.md`.
- **`marker-party.png`**: a straight red arrow drawn with PixelLab, two frames.
  A flag and three curved arrows were turned down first. `motion/marker-party/`,
  `docs/art/orders/2026-12-22-world-map-party-marker.md`.

## Verification

`pipeline/verify.mjs` writes `pipeline/verify-report.json`. All **92 checks
pass**:

- **Dimensions** are exact for all fourteen files.
- **Colors:** the backdrop uses ≤ 64 and every sheet ≤ 32. Every color is
  in the Object palette (0 off-palette pixels).
- **Alpha:** every value is 0 or 255, every transparent pixel has RGB 0
  (no matte), and the backdrop is fully opaque.
- **Edges:** 100% of the edge pixels on every emblem and on the frame strip
  are the `#635A63` outline.
- **Emblem stems** equal `WORLD_MAP_EMBLEM_KEYS`, imported live.
- **Frames:** each a/b pair has an identical alpha mask, so the idle is
  aligned. The locked, open and cleared masks all differ: cairn vs ring vs
  ring with the star above its arc.

The build is deterministic: two runs produce byte-identical `source/` and
`feature/` PNGs.

## Previews (`previews/`)

| File | What it shows |
|---|---|
| `backdrop-native.png` | the shipped backdrop, 1:1 |
| `backdrop-x3.png` | nearest-neighbor ×3, the size it is shown at |
| `backdrop-greyscale-x3.png` | the terrain without color (SC 1.4.1) |
| `composition-native.png`, `composition-x3.png` | backdrop + frames + emblems as the overlay stacks them, on a sample save: Hometown and the Sealed Coast cleared, the Spine and the Riven Hours open, the rest shut, the Pit and the Raid open |
| `composition-greyscale-x3.png` | the same, grayscale: terrain and the three marker silhouettes |
| `annotated-x3.png` | the runtime chrome over the art: derived roads (gold pips arrived, gray half-length shut), spurs and pips, the square's house and compass, every 120 px hit box (cyan), node center (red), 330×48 label budget (magenta) with the English short label plate, and the card at `cardRect` 1500,810 400×200 |
| `markers-x4.png`, `markers-greyscale-x4.png` | every emblem × all six frames (locked rows through the overlay's `brightness(0) invert(0.45)`), on a crop of the painting |

What the annotated preview shows: each motif sits on its node. The south-
east sea under the card holds nothing a player needs. The label plates fall
on terrain that is not the motif. One pairing is the config's, not the
art's: the Raid's label (`above`) and Hometown's (`below`) plates sit side
by side near (300, 905).

## Processing

From `apps/pmd-online/docs/reference/world-map-art/`:

```bash
node pipeline/build.mjs
```

This needs Node 22 and ImageMagick's `convert` with a DejaVu TTF, which
`previews.mjs` uses only for the annotation text. It runs, in order:

```bash
node pipeline/paint-backdrop.mjs --seed 4107 --out source/backdrop-source.png
node pipeline/paint-markers.mjs --out source
node pipeline/finish.mjs source/backdrop-source.png feature/world-map/backdrop.png --max 64 --opaque
node pipeline/finish.mjs source/node-frame-source.png feature/world-map/node-frame.png --max 32
node pipeline/finish.mjs source/emblem/<key>-source.png feature/world-map/emblem/<key>.png --max 32   # x12
node --experimental-transform-types --no-warnings --import ../../../scripts/ts-extension-resolver.mjs pipeline/previews.mjs
node --experimental-transform-types --no-warnings --import ../../../scripts/ts-extension-resolver.mjs pipeline/verify.mjs
```

The pipeline files:

| File | What it holds |
|---|---|
| `ramps.mjs` | the shipped palette, as named ramps |
| `object-palette.json` | the 614-color Object family it is drawn from |
| `raster.mjs` | seeded noise and canvas primitives |
| `png.mjs` | dependency-free PNG I/O on Node's zlib |

To regenerate the Object palette from the CDN:

```bash
curl -sO https://assets.tahatime.com/objects/manifest.json
# take sheets[0..88] (Assembly.Flip.png … Updraft.None.png), download each from objects/,
# count every pixel with alpha >= 50%:
convert <sheet> -channel A -threshold 50% +channel txt:- | …   # → [hex, count] rows
```

On the owner's host, running the real palette pass over these files would
be:

```bash
cd ~/pokemon-assets
scripts/sheet/pixelize.py <package>/feature/world-map/backdrop.png --palette <Object-only palette.json>
```

Judge its output with `previews.mjs`. Because the files are already
in-palette at final size, it should be a no-op apart from whatever outline
rule pixelize adds. Do not let it add an outline to the backdrop: doc 41
§4.2 says the painting has none.

## Staging (judge in the game at ×3)

`?assets=` replaces the **whole** asset base (`AssetService.getAssetUrl`),
so stage these files inside the full staging tree that `serve-staging.sh`
serves, never on their own. Sprites and maps would 404 otherwise.

```bash
# on the owner's host
cp -r <repo>/apps/pmd-online/docs/reference/world-map-art/feature/world-map \
      ~/pokemon-assets/staging/feature/
cd ~/pokemon-assets && pipeline/bin/serve-staging.sh     # http://localhost:8788, CORS *
# app (dev build or ?debug): ng serve --port 4201, then
#   http://localhost:4201/?assets=http://localhost:8788&debug
# walk to the Dungeon Gate in the square (881, 318) and open it
```

Check three things at ×3:

- every motif sits under its node at 1920×1080 and at a portrait phone;
- the locked silhouettes read on the cairns;
- the card's corner covers sea.

Clear the override afterwards with `?assets=` or the F3 menu's
"clear & reload". The override persists in localStorage.

## Publication (done 2026-10-04)

`feature/` is the hand-managed prefix: no ingest category, no manifest and
no `validate:content` row. The keys are unversioned (no `?v=`), so do not
mark them immutable. A later re-cut of the same key needs a Cloudflare purge
of that URL. A maintainer uploaded the 14 PNGs under
`feature/world-map/` (`image/png`, a one-day cache) and confirmed each key
answers 200. Before that upload each key returned 404, and the edge may
cache such a miss, so a key that still 404s after an upload needs a purge.

No app deploy is needed: the next time a player opens the map, each probe
succeeds and the placeholder steps aside.
