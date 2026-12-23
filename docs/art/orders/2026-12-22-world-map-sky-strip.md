# The world map's sky, in motion: the art order (2026-12-22)

_For [doc 41](../../design/41-world-map.md) §4.4, parent ticket #7156. The
map's painting has ten clouds and none of them moves. **Status: second
version, approved by the owner on 2026-12-22 as shown (#7475), uploaded and
switched on the same day (`WORLD_MAP_STRIPS.sky`, `shipped: true`).** The steps
under "Before it ships" are kept as the record of how._

The first version was drawn with PixelLab: four frames a cloud, puffing where
it stood. The owner turned it down on 2026-12-22: "They should slowly be
moving and looping, not changing sizes in place, it's very jarring." The
second version needs no new drawing. It moves the painting's own clouds.

## The piece

| | |
|---|---|
| CDN key | `feature/world-map/sky.png` |
| Sheet | 640×336: four 640×84 rows. Row 0 is the sky with no clouds, rows 1 to 3 are the far, middle and near clouds |
| Where | Over the painting at source rect (0, 0), 640×84, shown at ×3 |
| Loop | 240 seconds, closed: every cloud is back where it started |
| Pixels | Alpha 0 or 255, clear pixels carry no RGB, at most 64 colors, all from `docs/reference/world-map-art/pipeline/object-palette.json`, at most 45 KB. No text. |
| Records | `docs/reference/world-map-art/motion/sky/` |

## The brief

- **One still drawing per cloud.** Each cloud is the painting's own pixels,
  moved whole. It never changes size, shape or color.
- **A slow drift to the right.** A cloud leaves at the right edge of the map
  and comes back on the left, from behind the torn edge of the world.
- **Three layers for depth.** The nearer the clouds, the faster, but only
  slightly:

  | Row | Clouds | Moves in one loop | Speed on a 1920 px wide map |
  |---|---|---|---|
  | 1, far: low over the horizon | 01, 04, 10 | 560 source px | 7 px a second |
  | 2, middle: the small high ones | 02, 05, 07, 09 | 640 source px | 8 px a second |
  | 3, near: the three large ones | 03, 06, 08 | 720 source px | 9 px a second |

- **Reduced motion keeps the painting.** At rest the sheet is the painting
  again, pixel for pixel, so the map leaves the sheet out. It follows the
  in-game setting (`prefersReducedMotion()`), not a media query.
- **The void, the torn edge, the land, the pillars and the isles stay
  clear.** Row 0 is painted only where the backdrop is sky, and the clouds
  are seen only through it.

A strip of frames cannot do this. At one source pixel a frame the loop would
be at least 560 frames of 640×84, over 100 MB once decoded. So the sheet
holds the still layers and `gate-map.component.ts` moves them
(`WorldMapDrift` in `world-map.config.ts`).

## Making it

From `docs/reference/world-map-art/`:

```bash
node motion/sky/compose.mjs     # the painting → feature/world-map/sky.png
node motion/sky/check.mjs       # the gate, exit 1 on any fault
node motion/sky/previews.mjs    # one whole loop at the real speed, and stills, at x3
```

- `compose.mjs` cuts the clouds out of `backdrop.png` and repaints the sky
  behind them from the painting's own formula, so no cloud is shown twice.
- `check.mjs` checks the size, bytes, alpha, palette and color count, that no
  row paints over anything that is not sky, that every cloud is the
  painting's own drawing and in one layer only, and that the sheet at rest is
  the painting. It then plays the loop: the clouds are slow, no two layers
  share a speed, no cloud crosses the land or shows on both sides at once,
  and neither a step nor the loop's own seam jumps.
- `pipeline/verify.mjs` is not the gate for this file.

## Before it ships

1. Judge it in the running game. Done on 2026-12-22 with a local e2e build
   (the row set to `shipped: true` there and not committed): the layers moved
   at 7, 8 and 9 px a second, passed behind the torn edge, and were gone under
   reduced motion.
2. The owner approves the picture (parent ticket, 2026-12-21). Done on
   2026-12-22.
3. The operator uploads `feature/world-map/sky.png` to the CDN, purges the
   URL if the edge still holds the old 404, and confirms that
   `https://assets.tahatime.com/feature/world-map/sky.png` answers 200 with
   the committed bytes.
4. Ticket `ship-art` sets `shipped: true`.

# The first version, turned down

Kept as the record of what was drawn. Nothing here goes into the sheet.

## The guide tiles

`motion/sky/guides/`, written by `node motion/sky/guides.mjs`. Each is one of
the painting's own clouds, cut out on transparency at 1:1 and centered on a
64×64 tile. `band-x3.png` shows where they stand (top) and the sky the sheet
repaints under them, with the untouchable part as a checkerboard (bottom).

| Tile | Cloud, px | At, source px | PixelLab job id | Seed | Pick |
|---|---|---|---|---|---|
| `cloud-01.png` | 23×6 | (176, 61) | `23ae097e-8953-4773-9b3d-199b63b17c8d` | 7475 | returned frames 0 to 3 |
| `cloud-02.png` | 29×8 | (199, 23) | `d4af967d-aeeb-42d6-8c1f-ed80d5c80b26` | 7475 | returned frames 0 to 3 |
| `cloud-03.png` | 43×10 | (242, 37) | `4ac8023b-1e76-4266-9ed3-a53a80c14708` | 7475 | returned frames 0 to 3 |
| `cloud-04.png` | 29×7 | (287, 62) | `7050dff8-48fb-4bef-a0d0-0a82a6d6d7b3` | 7475 | returned frames 0, 1, 0, 1: the later ones drifted |
| `cloud-05.png` | 25×7 | (319, 16) | `d73c2d03-2c5b-43f9-8d3b-848a1c6047f5` | 7475 | returned frames 0, 1, 0, 1: the later ones drifted |
| `cloud-06.png` | 50×11 | (356, 42) | `be37c79f-79e1-435d-a8e1-5c24f2b3a7ad` | 7475 | returned frames 0 to 3 |
| `cloud-07.png` | 29×8 | (433, 27) | `d17de839-fb9b-4aeb-b8c7-7d8ec19951f2` | 7475 | returned frames 0 to 3 |
| `cloud-08.png` | 41×10 | (501, 49) | `b952ba4e-8519-4fcb-a9d4-4c260ae376d5` | 7475 | returned frames 0 to 3 |
| `cloud-09.png` | 34×9 | (562, 18) | `d253011b-1eff-467e-b174-7d57486d0e91` | 7475 | returned frames 0 to 3 |
| `cloud-10.png` | 27×8 | (600, 57) | `fa18dde5-2c43-42fa-bbc8-a5f3df0c7af4` | 7475 | returned frames 0, 1, 0, 1: the later ones drifted |

## The prompt (PixelLab)

One `animate-with-text-v3` job a tile (the operator's tool calls it
`animate_image`), ten in all. The tile goes in as both the first and the
last frame, which is what makes the loop close. The tool has no
`drift_threshold` setting, so the API's default stood:

| Field | Value |
|---|---|
| `first_frame`, `last_frame` | the tile, both times |
| `frame_count` | 4 |
| `no_background` | true |
| `seed` | 7475 |

`action`:

> A small white cumulus cloud floating in place in a calm sky. Its rounded
> lobes swell and settle very gently, and the light on its top edge slides
> one pixel to the right and back. The cloud keeps its size, its flat base,
> its place and its colors. Very subtle, slow idle motion. No travel across
> the picture, no new clouds, no rain, no lightning, no sparkles, no outline.

## The raw frames

`motion/sky/raw/cloud-NN/frame-1.png` to `frame-4.png`, exactly as they came
back. `frame-1.png` of every cloud is the guide frame as the job returned it,
which is the painting's own cloud. Clouds 04, 05 and 10 repeat their first two
returned frames, because the later ones drifted.
