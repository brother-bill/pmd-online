# The world map's sky, in motion: the art order (2026-12-22)

_For [doc 41](../../design/41-world-map.md) §4.4, parent ticket #7156. The
map's painting has ten clouds and none of them moves. This is the order for
the operator, who draws with PixelLab. **Status: drawn on 2026-12-22,
waiting for the owner's yes.** It is not on the CDN. Nothing under `src/`
changes here: `WORLD_MAP_STRIPS.sky` stays `shipped: false` until ticket
`ship-art`._

## The piece

| | |
|---|---|
| CDN key | `feature/world-map/sky.png` |
| Sheet | 640×336: four 640×84 frames stacked top to bottom, 3 fps, looped |
| Where | Over the painting at source rect (0, 0), 640×84, shown at ×3 |
| Pixels | Alpha 0 or 255, clear pixels carry no RGB, at most 64 colors, all from `docs/reference/world-map-art/pipeline/object-palette.json`, at most 45 KB. No text. |
| Records | `docs/reference/world-map-art/motion/sky/` |

## The brief

- **A drift of a pixel or two that comes back.** The four frames repeat every
  1.3 seconds, so no cloud crosses the sky. Each one breathes where it
  stands: the lobes swell a little, the light on the top edge slides, the
  whole cloud leans at most 2 px and returns.
- **Frame 1 is the still picture.** Reduced motion keeps it, so it has to be
  a good cloud on its own.
- **No flashing.** The colors hold from frame to frame. Only the shapes move.
- **PixelLab draws the clouds and nothing else.** The sky is not drawn again:
  the backdrop's gradient and dither come from a formula, and
  `compose.mjs` repaints them exactly where a painted cloud stood. So a cloud
  is never shown twice, and the strip has no edge that could show.
- **The void, the torn edge, the land, the pillars and the isles stay
  clear.** `compose.mjs` cuts off anything that would land on them, and
  `check.mjs` fails a strip that has it.

## The guide tiles

`motion/sky/guides/`, written by `node motion/sky/guides.mjs`. Each is one of
the painting's own clouds, cut out on transparency at 1:1 and centered on a
64×64 tile. `band-x3.png` shows where they stand (top) and the sky the strip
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

Draw a tile again when a cloud loses its flat base, splits in two, grows an
outline, changes brightness between frames, or wanders more than 2 px. If
`cloud-06`, the largest, comes out well, run the rest with the same settings.
Another PixelLab tool is fine if this one does not hold the shape. What
counts is four 64×64 frames a cloud, with the cloud where the tile has it.

## Handing over the raw frames

Commit the frames exactly as they came back, with no resizing, recoloring or
cropping:

```text
docs/reference/world-map-art/motion/sky/raw/cloud-01/frame-1.png … frame-4.png
…
docs/reference/world-map-art/motion/sky/raw/cloud-10/frame-1.png … frame-4.png
```

- 64×64 PNG, 8 bits a channel, transparent around the cloud.
- `frame-1.png` is the still picture. If a job returns more than four frames,
  commit the four that make the best loop, in order.
- Fill in the job id, the seed and the pick in the table above.

`frame-1.png` of every cloud is the guide frame as the job returned it.
Clouds 04, 05 and 10 repeat their first two returned frames, because the
later ones drifted.

## The clean-up

From `docs/reference/world-map-art/`, once all 40 frames are there:

```bash
node motion/sky/compose.mjs     # raw frames → feature/world-map/sky.png
node motion/sky/check.mjs       # the gate, exit 1 on any fault
node motion/sky/previews.mjs    # still, before and after, and the loop, at x3
```

- `compose.mjs` cuts alpha at 128, snaps each cloud pixel to the nearest of
  the painting's four cloud colors (`#8787A7`, `#B7B7E7`, `#DFDFF7`,
  `#FFFFFF`), puts the cloud back where its tile was cut from and repaints
  the sky around it. It writes nothing while a frame is missing.
- `check.mjs` checks the size and frame count, bytes, alpha, palette and
  color count, and that no frame paints over anything that is not sky. It
  also fails sky repainted off the backdrop's dither, a painted cloud left
  showing beside its moving copy, a cloud that strays more than 2 px from
  frame 1, a strip that does not move, and a step that changes more than a
  tenth of the band.
- `pipeline/verify.mjs` is not the gate for this file.

## Before it ships

1. Judge it in the running game: the art served from a local assets folder,
   the row set to `shipped: true` locally and not committed, the Dungeon Gate
   opened once with motion and once with reduced motion.
2. The owner approves the picture (parent ticket, 2026-12-21).
3. The operator uploads `feature/world-map/sky.png` to the CDN, purges the
   URL if the edge still holds the old 404, and confirms that
   `https://assets.tahatime.com/feature/world-map/sky.png` answers 200 with
   the committed bytes.
4. Ticket `ship-art` sets `shipped: true`.
