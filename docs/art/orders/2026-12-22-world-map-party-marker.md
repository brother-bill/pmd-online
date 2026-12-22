# The world map's "YOU" arrow: the art order (2026-12-22)

_For #7156 and doc 41 (`docs/design/41-world-map.md`, §4.3 and §5). This is
the order for the operator, who draws with PixelLab and, after the owner's
yes, publishes to the CDN._

**Status (2026-12-22): APPROVED, uploaded and switched on.** The owner picked
`straight` and said yes to its upload. The file is
`docs/reference/world-map-art/feature/world-map/marker-party.png` (247 bytes),
for the CDN key `feature/world-map/marker-party.png`. The game draws it (doc 41
§4.3), and the same arrow in CSS, with the word, whenever the file has not
loaded. `lean` and `wedge` stay here as sources only.

**What the owner turned down**, both on 2026-12-22. The pictures are out of the
tree, and the commits named here still hold them.

1. A flag (`a15fd2c08`): "Why not a curved arrow with a YOU bold red text on
   it. The flag is confusing if people don't know what it is."
2. Three curved arrows, a hook, an arch and a quarter turn (`014a29737`): "The
   arrow should be more straight and not curve as much. It will work with more
   angles this way."

So: no flag, no hook, no arch. At most a slight bend.

## The piece

A mostly straight red arrow that points at the player's region, with the word
YOU in bold red at its tail. The arrow is the picture. It is drawn once,
pointing down, and the map turns it. The word is text the game draws, so it is
translated (YOU / TÚ / きみ), it is never turned, and the picture has no letters.

| | |
|---|---|
| CDN key | `feature/world-map/marker-party.png` |
| In the repository | `docs/reference/world-map-art/feature/world-map/marker-party.png`, a copy of `motion/marker-party/variants/straight.png`; the other two variants are beside that one |
| Sheet | 48×32: two 24×32 frames side by side, no gap |
| Frame 2 | Frame 1 exactly one pixel lower: the arrow nods toward the region, at every angle. `join.mjs` makes it, so there is nothing to draw. Frame 1 alone under reduced motion |
| Weight | About 1 KB |

**How big it really is.** Measured in the running game, in the Set Out
dialog's Map view. A drawing pixel is under a pixel and a half on a desktop
and about half a CSS pixel on a phone, so only a bold, plain shape survives:

| Screen | Region ring | The 24×32 frame |
|---|---|---|
| Desktop 1920×1080 | 55 px | 33×44 px |
| Phone on its side 844×390 | 25 px | 15×20 px |
| Phone upright 390×844 | 22 px | 13×18 px |

## The three variants

The owner picked `straight`. `variants.mjs` holds these numbers for the scripts. Pixels
are counted from 0 at the frame's top left, and the box includes the rim.

| Id | The shape | Box (columns, rows) | Tip |
|---|---|---|---|
| `straight` | Dead straight: a thick shaft and a head about twice as wide | 0-23, 1-29 | 11, 29 |
| `lean` | Nearly straight: the top of the shaft leans a little to the left | 2-20, 1-29 | 12, 29 |
| `wedge` | Straight, with a shaft that grows from a thin tail into the head | 2-22, 0-29 | 12, 29 |

- **Mostly straight.** The middle of every row stays within 4 columns of the
  tip. The check holds that.
- **A big head.** Turned to a slant at the phone's size, an arrow whose head is
  barely wider than its shaft is a red blob, so the head is about twice as wide.
- **Red**, `#F03848` with one darker red (`#C63918`) for the shaded side.
- **A light rim**, `#F8F8E8`, one pixel, all the way around. It takes the
  place of the emblems' dark `#635A63`, so the arrow reads on forest, sea and
  the void. On snow the red itself carries it. `join.mjs` adds the rim, so
  the drawing has none.
- **Nothing else**: no letters, no flag, no pole, no pin, no ring, no shadow,
  no glow.

## What is settled

Behavior (decided), all measured on the real map with
`motion/marker-party/on-map.mjs`; the numbers are in `fit-report.txt` there.

- **The word** is the game's own font at 16 px, bold, `#C8102E` with the
  arrow's light rim (5.5:1), in the map's text layer. It is 30 px tall on a
  desktop and 12 px on an upright phone.
- **The longest word is きみ**, not YOU: 98 px wide on a desktop against 54,
  and 38 against 21 on an upright phone.
- **Four angles.** The map turns the drawing about its tip: `down` (above the
  ring), `down-left` (at its upper right), `down-right` (at its upper left) and
  `up` (below it). The word sits at the tail, above or below it, or beside it
  where there is no room above. `ANGLES` in `variants.mjs` holds the turns and
  the places.
- **Every region has an angle that fits**, for every arrow, in every language,
  on all three screens. "Fits" means on the painting, and off the region's name
  plate, every ring and every request pin.
- **`down` is the first choice, and two regions need another.** The World's
  Edge has no room above, so it takes `down-left`. The Northern Reach has its
  name plate above the ring and the Riftfall Isles above that, so it takes `up`
  on a desktop (`wedge`, the tallest, on a phone on its side too). No single angle fits everywhere: `down` fits 8 or 9 of the 10
  regions, `down-left` 6 or 7, `up` 5 or 6 and `down-right` 4 or 5.
- **A name plate stays put** and the arrow moves out until it is clear of it.
  A slanted arrow may move only a little, or it stops pointing at its ring.

**In the game** the arrow points down everywhere but at the World's Edge
(`down-left`) and the Northern Reach (`up`), on every screen, and keeps clear of
a teammate's flag. `worldMapMarkerPlace` in `world-map.config.ts` holds that,
and its spec checks it.

## The prompts (PixelLab)

`create_image_pro`, transparent background, no style image, palette `#F03848`
`#C63918`, 64 candidates and 10 generations a job. Six jobs, 60 generations.
(The curved arrows' prompts and job ids are in this file at `014a29737`.)

**First round, 20×24.** The arrows were small for the frame, and the straight
one's head was too narrow to turn.

- `fcb60fee-a4b6-4df8-a5f8-c55691c3fd5b` (straight)
- `cc0e746d-7f3b-483e-bec6-fe60a158043e` (slight bend)
- `55df3b5c-5b0d-4c6c-8c2c-facb3b8b38d2` (wedge)

**Second round, 24×28.** The picks are from here.

`5deec678-af3c-4cc0-b19c-e3616b39dcbb` (`straight`):

> Pixel art map marker arrow, transparent background, filling the whole canvas.
> One perfectly straight arrow pointing straight down, left and right halves
> mirror each other. A thick straight shaft with a flat top end, and a very big,
> very wide triangular arrowhead at the bottom, more than twice as wide as the
> shaft, with one sharp tip, the lowest point of the picture. Bright red with a
> thin darker red shaded right edge. Bold, simple road-sign shape that reads at
> a very small size and from any angle. Flat shading in two steps. No curve, no
> bend, no text, no letters, no flag, no pin, no ring, no shadow, no glow.

`7a3528a9-07b0-4a5a-ae8b-609808bd578c` (`lean`):

> Pixel art map marker arrow, transparent background, filling the whole canvas.
> One nearly straight arrow pointing down with only a very slight, gentle bend
> in its thick shaft, like a confident finger-drawn arrow. A very big, very wide
> triangular arrowhead at the bottom, more than twice as wide as the shaft,
> pointing straight down with one sharp tip, the lowest point of the picture.
> Bright red with a thin darker red shaded right edge. Bold, simple, chunky
> shape that reads at a very small size and from any angle. Flat shading in two
> steps. Not a hook, not a loop, not an S. No text, no letters, no flag, no pin,
> no ring, no shadow, no glow.

`62721ffb-d7d7-469a-850c-23b098616fe2` (`wedge`):

> Pixel art map marker arrow, transparent background, filling the whole canvas.
> One straight arrow pointing straight down whose thick shaft is a smooth wedge:
> narrower at the top end, growing steadily thicker toward the bottom like a
> bold brush stroke, joining a very big, very wide triangular arrowhead with one
> sharp tip, the lowest point of the picture. Bright red with a thin darker red
> shaded right edge. Bold, simple, dynamic shape that reads at a very small size
> and from any angle. Flat shading in two steps. No steps in the shaft, no curl,
> no loop, no text, no letters, no flag, no pin, no ring, no shadow, no glow.

## Clean-up and check

`motion/marker-party/raw/` holds the raw output: `job-<id>.png` is all 64
candidates of a job at their own size, 16 to a row, and `<variant>.png` is the
untouched pick. From `docs/reference/world-map-art/`, for each variant (`lean`
here):

```bash
M=motion/marker-party
node $M/join.mjs lean $M/raw/lean.png /tmp/lean-joined.png
node pipeline/finish.mjs /tmp/lean-joined.png $M/variants/lean.png --max 32
node $M/check.mjs lean
```

`join.mjs` does the whole clean-up: it stands the drawing in its box, paints a
cream highlight, a pinhole or a lone dark pixel over with the red, adds the
rim, and makes frame 2.

The gate fails on: another size, or more than 2 KB; alpha other than 0 or 255,
or a clear pixel with RGB; more than 32 colors, or one outside
`pipeline/object-palette.json`; a stray pixel; an edge pixel that is not the
rim; a drawing outside its box, or a tip in another place; an arrow that is
not mostly red or not mostly straight; a frame 2 that is not frame 1 one pixel lower.
`pipeline/verify.mjs` is not the gate.

Then the pictures, on the real map. They need the e2e build, the capture
library (`pnpm exec tsc -p tsconfig.json` in `libs/pmd-shared/pmd-capture`) and ImageMagick's
`convert`. From `apps/pmd-online/`:

```bash
pnpm run e2e:build
pnpm run e2e:serve &
node docs/reference/world-map-art/motion/marker-party/on-map.mjs
```

| File | What to look for |
|---|---|
| `preview-<screen>.png` | `straight`, `lean`, `wedge`, top to bottom, each pointing down, down-left, down-right and up |
| `preview-<screen>-<id>.png` | One arrow at the four angles over forest, sea, snow and the void, on open and cleared regions (the star), then TÚ and きみ. A dimmed cell is an angle with no room at that region |
| `nod-<screen>.gif` | The two frames, laid out as `preview-<screen>.png` |
| `preview-map-<screen>-<id>.png` | The whole map at real size: is the player's place the first thing seen? |
| `fit-report.txt` | Every arrow and language says 10/10, with the reason for each angle that has no room |

The phone pictures have three image pixels to a CSS pixel, as a phone does.

## The upload

The owner said yes on 2026-12-22, for this one file. From `apps/pmd-online/`:

1. Stage it and read the plan:

   ```bash
   mkdir -p ~/pokemon-assets/pipeline/staging/feature/world-map
   cp docs/reference/world-map-art/feature/world-map/marker-party.png ~/pokemon-assets/pipeline/staging/feature/world-map/
   fleet run cdn.plan --param dir=feature/world-map
   ```

   Its line in the plan is
   `new feature/world-map/marker-party.png 247B image/png`. The plan lists every
   file staged in that folder, `sea.png` and `sky.png` too if they are still
   there; both are on the CDN already.
2. Queue `cdn.upload` with the plan's own lines.
3. The key answered 404 on 2026-12-22, so purge the URL if the edge keeps that.
   Then compare the bytes:

   ```bash
   curl -s https://assets.tahatime.com/feature/world-map/marker-party.png \
     | cmp - docs/reference/world-map-art/feature/world-map/marker-party.png && echo same
   ```

4. Once it answers 200, set `WORLD_MAP_MARKER.shipped` to `true`, move the
   key to the uploaded ones in `scripts/assets/asset-refs.spec.ts`, and run
   `pnpm run audit:asset-refs -- --write`, which adds it to the CDN key list.

## The record

| | `straight` | `lean` | `wedge` |
|---|---|---|---|
| Job, and the candidate (from 0) | `5deec678`, 8 | `7a3528a9`, 31 | `62721ffb`, 20 |
| Why this one | A wide head with a sharp tip, and both halves alike | The slightest bend that still shows | The smoothest taper, without steps |
| Clean-up | None but the rim | None but the rim | None but the rim |
| `check.mjs`, colors, bytes | 15 of 15, 3, 247 | 15 of 15, 3, 262 | 15 of 15, 3, 259 |

The owner's answer, 2026-12-22: `straight`, and yes to its upload.

**In the running game** (2026-12-22, the e2e build): all ten regions, on five
screens from 390×844 to 2560×1440, in all three languages. The word stayed on
the painting and off every visible name plate, ring and request pin in all 150
cases. English and Spanish ran with this file served in the CDN's place, and
Japanese with the CSS arrow.
