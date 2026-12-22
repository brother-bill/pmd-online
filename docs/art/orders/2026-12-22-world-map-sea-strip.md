# The world map's moving sea: the art order (2026-12-22)

_For the world map's motion (parent #7156), `docs/design/41-world-map.md`
§4.1, §4.2 and §4.4. This is the order for the operator, who draws with
PixelLab. The strip is wired already (`WORLD_MAP_STRIPS.sea` in
`world-map.config.ts`) with `shipped: false`, so the game does not ask for
the file and nothing waits on a 404._

**Status (2026-12-22): drawn, and approved by the owner as drawn.** The strip
passes its check. It is not on the CDN yet: the upload is a `cdn.upload` card
the owner approves (step 3 of "After the check passes"). The approved
animation is `docs/reference/world-map-art/motion/sea/previews/sea-x3.gif`.
How it was made is under "What was drawn" at the end.

## The piece

| | |
|---|---|
| CDN key | `feature/world-map/sea.png` |
| In the repository | `docs/reference/world-map-art/feature/world-map/sea.png` |
| Size | 276×480: eight 276×60 frames, top to bottom, no gap |
| Where it lies | Source rect x 156, y 300, w 276, h 60 of the 640×360 painting, shown at ×3 |
| Rate | 8 fps, looping, so one second a loop. Frame 8 leads back into frame 1. |
| Alpha | 0 or 255 only. Clear pixels carry no RGB. |
| Colors | At most 64, all from `docs/reference/world-map-art/pipeline/object-palette.json`. The clean-up uses only the six of the painting's own sea. |
| Weight | About 60 KB or less |
| Style reference | The painting's own water, in `docs/reference/world-map-art/feature/world-map/backdrop.png` |

## What moves, and what does not

- **Gentle movement**: a slow swell, small glints that drift, foam that
  breathes along the shore. No flashing, no storm, no wave that crosses the
  whole rect, no boat, no Pokémon, no text.
- **Only open water.** The rect also holds the Sealed Coast's cliff and
  door, the beach, the river mouth and the foot of the Riven Hours plateau.
  All of that, and the rocks in the surf, is clear in every frame.
  `guide/water-mask.png` shows the open water in white: 7,208 of the rect's
  16,560 pixels. The river counts as land here, cut at its mouth.
- **Frame 1 is the painting's own water**, copied, so the still picture under
  reduced motion has no seam at all. PixelLab draws frames 2 to 8.
- **The sides stand still.** The sea outside the rect does not move, so the
  motion fades out over 12 columns and the last 10 columns at the left and
  the right never move. The bottom edge is the painting's own edge and may
  move freely.

## What to draw

PixelLab's frame is 256 px at most and the rect is 276 wide. One 256×96 tile
in the middle of the rect covers everything that moves, because the 10
columns it misses at each side are the still ones. It shows the land above
the shore too, so the model sees what the water meets. The land in the
result is cut away, so it does not matter if grass or rock changes there.

The guides, all in `docs/reference/world-map-art/motion/sea/guide/`:

| File | Painting rect | Use |
|---|---|---|
| `wide-painted.png` | x 166, y 264, 256×96 | **First choice.** The painting as it is. |
| `wide-smooth.png` | the same | If the painted one shimmers: its dither is averaged out of the water. |
| `west-`, `middle-`, `east-painted.png` and `-smooth.png` | x 156, 230 and 304, y 264, 128×96 each | If the wide tile's movement is mush: three smaller tiles, which PixelLab works on at twice the size. They overlap by 54 px and the clean-up crosses them over. |

### The first run

The MCP tool is `animate_image_pixminimax` (REST: `POST
/v2/animate-pixminimax`). PixelLab's own pages gave these limits and prices
on 2026-12-22. An 8-frame run costs one generation at any size.

| Parameter | Value |
|---|---|
| `first_frame` | `wide-painted.png` |
| `last_frame` | `wide-painted.png` again: this is what closes the loop |
| `frame_count` | `8` |
| `no_background` | **`false`**. The default is `true` and would cut the picture up. |
| `view` | `high top-down` |
| `seed` | any, written down |
| `subject_description` | `a calm blue sea along a rocky coast, seen from above, pixel art` |
| `initial_pose` | `calm water, a thin line of foam along the shore` |
| `description` | the prompt below |

> The sea moves gently. A slow, low swell drifts from left to right across
> the open water. Small light glints slide with it and fade. The thin line
> of foam at the shore pushes out a pixel or two and draws back. The
> movement is small, even and calm, and ends exactly where it began. The
> land, the cliff, the door, the beach, the river and the rocks stay
> perfectly still. The camera does not move.

It returns nine frames. Index 0 is the guide, indexes 1 to 7 become strip
frames 2 to 8, and index 8 should be back at the guide.

If that does not work, in this order:

1. The same run with two or three other seeds.
2. `wide-smooth.png` as both frames.
3. `animate_image` (REST: `/v2/animate-with-text-v3`), with `action` as the
   prompt above, the same first and last frame, `frame_count` 8 and
   `no_background` `false`. Its page does not say whether the guide comes
   back as index 0, so look before you pick.
4. The three 128×96 tiles, one run each with the same prompt and seed.

### What to pick

Look at the water only. A good run has a swell you notice after a second,
not at once. It keeps the painting's dark and light patches where they are,
and it has no jump when it starts over. Turn down a run where the shoreline
itself slides, where the whole sea brightens and darkens together, or where
the water turns to noise.

## What to commit

On the branch of the pull request that added this file, under
`docs/reference/world-map-art/motion/sea/raw/`:

- `wide/0.png` to `wide/8.png`: every frame as PixelLab returned it, 256×96,
  not resized, not recolored, named by its index. For the three tiles:
  `west/`, `middle/` and `east/`, 128×96.
- `pick.json`:

  ```json
  {
    "layout": "wide",
    "frames": [1, 2, 3, 4, 5, 6, 7],
    "jobs": {
      "wide": { "tool": "animate_image_pixminimax", "jobId": "…", "seed": 0, "guide": "wide-painted.png" }
    }
  }
  ```

  `layout` is `wide` or `thirds`. `frames` are the seven raw indexes for
  strip frames 2 to 8, in order. If the prompt changed, add it to the job
  as `prompt`. Job ids of the runs you turned down go in a `rejected` list
  with a few words each.

That is all the operator needs to do. The rest can be done without PixelLab.

## The clean-up

From `docs/reference/world-map-art/`, with Node 22 and ImageMagick's
`convert` (for the GIF only):

```bash
node motion/sea/build.mjs      # raw/ -> feature/world-map/sea.png
node motion/sea/check.mjs      # the gate; exits 1 on any failure
node motion/sea/previews.mjs   # previews/still-x3.png, sea-x3.gif, frames-x3.png
```

`build.mjs` draws nothing of its own. It cuts each raw frame to the open
water, reads every color as a place on the painting's six-step sea ramp, and
mixes it again on the painter's own 4×4 grid, so the drawn frames have the
same texture as frame 1. A pixel PixelLab left alone comes back exactly as
painted. `guides.mjs` rebuilds the guides.

`check.mjs` reads the finished file and the painting, and fails on: a wrong
size or frame count, more than 80 KB, partial alpha, RGB under a clear pixel,
an opaque pixel over land in any frame, a hole in the water, more than 64
colors or one outside the Object palette, a frame 1 that is not the painting,
movement in the still columns, a frame that does not move, a jump at the
loop, and flashing or pulsing (WCAG 2.3.1). `pipeline/verify.mjs` is not the
gate for this file.

## After the check passes

1. Look at it in the running game: a local assets folder that holds the
   file, and `WORLD_MAP_STRIPS.sea` at `shipped: true` on that machine only.
   Never commit that change here.
2. The owner approves the picture, from
   `docs/reference/world-map-art/motion/sea/previews/sea-x3.gif`. **Done
   2026-12-22: approved as drawn**, with the fading foam and the two glints
   described under "What was drawn".
3. The operator uploads the committed file to `feature/world-map/sea.png`
   (`image/png`, a one-day cache, like the map's other pictures). On the
   operator's machine, from `apps/pmd-online/`:

   ```bash
   mkdir -p ~/pokemon-assets/pipeline/staging/feature/world-map
   cp docs/reference/world-map-art/feature/world-map/sea.png ~/pokemon-assets/pipeline/staging/feature/world-map/
   fleet run cdn.plan --param dir=feature/world-map
   ```

   The plan should list this one file as new. Its upload command is then:

   ```bash
   fleet run cdn.upload --machine temple-of-taha-wsl --param dir=feature/world-map --param 'objects=new feature/world-map/sea.png 13409B image/png'
   ```

   If the plan prints something else, find out why before queueing it: any
   other file it lists was not part of this approval. The key answered 404
   before (still so on 2026-12-22), so purge that URL if the edge keeps the
   404. Then compare the bytes, from `docs/reference/world-map-art/`:

   ```bash
   curl -s https://assets.tahatime.com/feature/world-map/sea.png | cmp - feature/world-map/sea.png && echo same
   ```

4. Ticket `ship-art` turns the row on. Nothing under `src/` changes here.

## What was drawn

One run, the first, with the settings of "The first run" as written.

| | |
|---|---|
| Tool | `animate_image_pixminimax`, 8 frames, 256×96 |
| Job | `9187a6f3-45a1-43b6-9eec-517bb2745c17` |
| Seed | 7474 |
| Guide | `wide-painted.png` as the first and the last frame |
| Raw output | `motion/sea/raw/wide/0.png` to `8.png`, as returned |
| Pick | Indexes 1 to 7 for strip frames 2 to 8. No run was turned down. |

**Why this one**: the operator's note is that the land holds still, two
glints drift and the foam breathes. The frames show the same, and the dark
and light patches of the sea stay where the painting has them.

**What moves**: 2.6% to 4.5% of the water changes from one frame to the next.
Two white glints appear in the open water, one south of the river mouth and
one south of the plateau, slide right and fade. The foam does more than
breathe: of the 270 white foam pixels in the moving columns, 14 are left at
frame 5, and then it comes back. So the white shoreline fades almost away
and returns once a second. PixelLab drew it so; the clean-up did not cause
it. There is hardly any swell in the open water.

**What the clean-up did**: cut the land away, put the water back on the
painting's six sea colors and its dither grid, and faded the motion out at
the sides. No pixel was painted by hand. The file is 13,409 bytes with 6
colors.

**In the running game** (2026-12-22, the e2e build with `shipped: true` on
that machine only, `sea.png` served from this folder and the other art from
the CDN): the gate's map mounts the strip and plays it at one second a loop,
and reduced motion holds frame 1. With the strip shown and hidden, frame 1
matches the painting in a 1280×720 window. At 1920×1080, where the dialog
draws the map at a fractional scale, only the strip's last row and last
column of screen pixels blend a little differently, which cannot be seen at
twice the size. That is the overlay's scaling, not the picture.
