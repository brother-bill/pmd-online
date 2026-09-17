# Favicon crop

The original favicon placed the whole Psyduck sprite inside a 48px canvas.
The new icon uses a 28px square at `(10, 10)` from that artwork, enlarging the
face about 1.7 times. It keeps the eyes and bill, with the feet and most of the
surrounding space removed. Nearest-neighbour scaling keeps the pixel art crisp.

Compare at native 16px size (before on the left):

| Before | After |
| --- | --- |
| ![Original favicon at 16px](before-16.png) | ![Enlarged favicon at 16px](../../public/favicon-16x16.png) |

The same two 16px images enlarged without smoothing for pixel inspection:

![Before and after, enlarged](comparison-enlarged.png)

Regenerate from the preserved original artwork with ImageMagick 6 installed:

```bash
bash scripts/generate-favicons.sh
```

This writes the 16/32/48px PNGs and ICO, the 180px Apple-touch icon, and the
192/512px manifest icons. The repo previously shipped only the ICO; the PNG
links and manifest now expose all requested sizes. There is no SVG source.
