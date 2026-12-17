# Region paintings: made by fleet agents

The record of the region maps' walkable paintings
(`src/app/features/town/scenes/region/`) that fleet agents painted, with the
mask each map's collision was authored from. The six from art pass 2
(`feature/region/halfturn.png` … `skyreach.png`) were staged on the owner's
machine and uploaded on 2026-11-28; they are not recorded here. A new painting
waits in `cdn-upload/` under its CDN key, on `PENDING_UPLOAD`
(`scripts/assets/asset-refs.ts`), until the owner uploads it; then it comes
off that list, the staged PNG is deleted, and its row stays in the allowlist
as the record of what was published. The key goes onto `cdn-keys.json`
(`pnpm run audit:asset-refs -- --write`) once the client's source names it,
which for a region painting is its row in `region-paintings.ts`.

- [`upload-allowlist.json`](upload-allowlist.json): one row per published
  file, with its CDN key, bytes, sha256 and native size.
- [`review/`](review/): the collision mask each map was authored from, and an
  overlay of the emitted collision on the painting.

## Evensong (`feature/region/evensong.png`, 688×384)

The Partner's town at dusk (doc 71 A4-7c, §15 item 14; parent ticket #6491),
painted with PixelLab on 2026-12-15 (`create_image_pro`, 688×384, seed 3303,
in the Harrowfield painting's style, with `partner-town-dusk` and Saltlight
as references), at the size of the other 688×384 region maps. Of three
candidates it is the one that carries every place A4-7c names:

- the lane, entering from the left edge (the way back to the square);
- Slurpuff's bakery, top left: the only lit windows, an awning and a bread sign;
- the dark houses either side of the lane, each with an iron lamp at its door;
- the blue step, at the middle house of the north row;
- the empty Chimecho tower on its plaza, right, with an open belfry;
- the hill road above the town, climbing off the top edge (where Darkrai watches);
- the river along the bottom, with a bench on its bank (Whiscash's spot).

**Published** by the owner on 2026-12-15. The CDN serves it byte for byte as
the allowlist records it (200, `image/png`, `access-control-allow-origin: *`).

**Collision.** `review/evensong-mask.png` is the hand mask (white is
walkable), and `public/maps/region-evensong.json` was emitted from it with
(the painting downloaded from the CDN first):

```bash
curl -sSo /tmp/evensong.png https://assets.tahatime.com/feature/region/evensong.png
pnpm run author:zone-collision evensong \
  --painting /tmp/evensong.png \
  --mask docs/reference/region-paintings/review/evensong-mask.png \
  --image feature/region/evensong.png \
  --output public/maps/region-evensong.json
```

Re-running it keeps the Stations and Exits layers. The emitter blocks every
8px cell a mask pixel touches, so the mask leaves walkable the three door
lamps of the north row (thin posts on the lane's edge). Blocking them closed
the lane to the walker's 16px body. For the same reason, the boulders on the
hill, the tower and the plaza's lantern are cut to their own pixels.
`review/evensong-collision.png` shows the emitted rectangles in red at 2×,
the points in yellow and the square exit in cyan.

**Points.** A `square` exit (8×24 on the left edge, on the lane), a `spawn`
just inside it (moved from y 196 to 188 with the district, #6491: the
walker's 16px feet box hangs BELOW the sprite's point, and at 196 it overlapped
the lane's south edge), and anchors `bakery` (at its door), `step` (on the blue step),
`river` (beside the bench), `tower` (at its door, on the plaza) and `hill` (on
the hill road near the top). A 16px body flooded from the spawn over the
emitted rectangles reaches every one of them and the exit. The map has no
`board` or `trailhead` point, and needs none: Evensong is a story place, not a
region with postings or dungeons. Its row in `REGION_MAPS` is `EVENSONG_MAP`
(#6491).
