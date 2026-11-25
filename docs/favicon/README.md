# Favicon tile

The tab icon, the Apple touch icon and the Android icons are one picture: the
Psyduck face on a teal tile with a gold rim (the owner's pick, 2026-11-25). It
is also the game's icon and logo mark.

## The tile

`scripts/assets/favicon-tile.png` is the master, 32×32 art pixels:

- A rounded rectangle filling the canvas, corner radius 6, `#E8B84A` (gold).
- Inside it, a rounded rectangle inset 1 px, corner radius 5, `#26545C`
  (teal). The gold shows as a 1 px rim.
- The face: the 28×28 square at `(10, 10)` of
  `scripts/assets/favicon-source.png` (the 48px Psyduck image the favicon
  has always been cut from: eyes and bill, no feet), trimmed to its opaque
  bounding box and centered on the tile. That crop is opaque edge to edge, so
  the trim keeps all 28×28 and the face sits at `(2, 2)`, wholly inside the
  teal.
- Outside the rounded corners is transparent.

Every edge is aliased (ImageMagick's `+antialias`): a pixel is in or out,
never blended.

## Where the image comes from

`scripts/assets/favicon-source.png` is an image the owner made with an AI
image tool, as the owner recalls; the tool and the date are not recorded.
`scripts/generate-favicons.sh` crops it and sets it on the tile. There is no
third-party artist. It depicts Psyduck, a Pokémon character whose rights
belong to Nintendo, Creatures and GAME FREAK, like the other Pokémon in the
game. `THIRD_PARTY_NOTICES.md` lists it under "Generated art" and "Third-party
material in this repository".

## The shipped sizes

| File | Size | Scaling |
| --- | --- | --- |
| `public/favicon-32x32.png` | 32 | The tile itself |
| `public/android-chrome-192x192.png` | 192 | Nearest-neighbor ×6, exact |
| `public/android-chrome-512x512.png` | 512 | Nearest-neighbor ×16, exact |
| `public/favicon-48x48.png` | 48 | Nearest-neighbor ×1.5, rim redrawn (2 px, radii 9 and 7) |
| `public/apple-touch-icon.png` | 180 | Nearest-neighbor ×5.625, rim redrawn (6 px, radii 33 and 28) |
| `public/favicon-16x16.png` | 16 | One art pixel of each 2×2 block (the top-left), rim redrawn (1 px, radii 3 and 2) |
| `public/favicon.ico` | 16, 32, 48 | The three PNGs above |

A size that is not a whole multiple of 32 cannot put every art pixel on whole
pixels, and nearest-neighbor then sizes the 1 px rim unevenly: at 48 it came
out 1 px on the left and 2 px on the right, and at 16 any pick keeps it on two
sides and drops it on the other two. Those three sizes therefore take the face
and the teal from a nearest-neighbor sample of the tile, and draw their rim and
rounded corners again at their own size: an even rim, the nearest whole number
to one art pixel (1 at 16), corner radii scaled from 6 and 5 and rounded down.
Inside the rim, art pixels at 48 are 1 or 2 px wide and at 180 are 5 or 6; at
180 that step cannot be seen.

At 16 the sample keeps the top-left pixel of each 2×2 block. Of the two
phases, that one keeps the eyes white with their pupils and both nostrils of
the bill; the other turns the eyes tan.

No smoothing is used anywhere. A box filter at 16 would keep the rim on all
four sides, but as a blend of gold and teal, and it blurs the eyes.

## Before and after

At native 16px size, the face crop shipped until 2026-11-25 on the left:

| Before | After |
| --- | --- |
| ![The bare face crop at 16px](before-16.png) | ![The tile at 16px](../../public/favicon-16x16.png) |

Enlarged without smoothing for pixel inspection: before at 16, after at 16,
and the 32×32 tile:

![Before at 16, after at 16, and the tile at 32, enlarged](comparison-enlarged.png)

## Regenerate

With ImageMagick 6 installed (`convert`, `identify`):

```bash
bash scripts/generate-favicons.sh
```

It composes `scripts/assets/favicon-tile.png` from the source and the
colors above, then writes every size in the table from it. Commit the tile with
the icons. `public/site.webmanifest` and `src/index.html` name the same files,
so neither changes. Then rebuild this page's two images:

```bash
git show HEAD:public/favicon-16x16.png > docs/favicon/before-16.png   # only when "before" should move
convert \( docs/favicon/before-16.png -filter point -resize 1600% \) \
    \( public/favicon-16x16.png -filter point -resize 1600% \) \
    \( public/favicon-32x32.png -filter point -resize 800% \) \
    -background white -alpha remove -bordercolor white -border 8 +append -strip \
    docs/favicon/comparison-enlarged.png
```

There is no SVG source.
