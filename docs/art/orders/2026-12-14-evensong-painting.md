# Evensong's walkable painting: the art order (2026-12-14)

_For #6491, doc 71 §15 item 14 ("Evensong, a new district map, S-tier
set") and A4-7c (`docs/design/71-act-4-playout.md`, the Partner's town at
dusk). This is the order for the operator, who paints the region maps with
PixelLab on the pipeline box (`~/pokemon-assets/pipeline/pixellab/art2/`)
and publishes to the CDN. There is no top-down Evensong painting today:
`feature/story/partner-town-dusk.png` is a story backdrop (320×180, a
view from the hill), not a map anyone can walk on. Nothing in the game
names `feature/region/evensong.png` yet, so nothing waits on a 404._

## The piece

| | |
|---|---|
| CDN key | `feature/region/evensong.png` |
| Size | **688×384**, full bleed, no border. Saltlight, Skyreach, the Observatory, Harrowfield and Lastlight are all 688×384; Halfturn (512×288) is the odd one, and its near-white generator border had to be inset in code (`HALFTURN_PAINTING_INSET`). Do not repeat either. |
| Style refs | `feature/region/lastlight.png` for the dusk palette and the stone, `feature/region/harrowfield.png` for houses facing a lane, `feature/story/partner-town-dusk.png` for the town itself (the tower, the roofs, the hill). |
| View | The region maps' high three-quarter top-down view, the same scale: a house is about 70 to 115 px wide, a lane about 40 px across, so a Pokémon sprite at the region maps' zoom stands a little under a door's height. |
| Layout guide | `docs/art/orders/2026-12-14-evensong-layout.png`, 688×384, flat colors. Use it as the init image. Its coordinates are the ones the map's anchors and the scene's glows will use, so keep each element near its place (within about 8 px); the collision is traced from the painting, not from this guide. |

![Layout guide](2026-12-14-evensong-layout.png)

## What is in it

Dusk: a violet-blue sky light over everything, the warm light only where
the story puts it. No characters, no text, no signs with words: every
Pokémon (Slurpuff, Togekiss on the step, Whiscash, Chime, Darkrai on the
hill) is a sprite the scene draws on top.

| Element | Where (px, layout guide) | What to paint |
|---|---|---|
| The lane | y 192 to 232, x 0 to 500 | Worn cobbles, running in from the west edge (the road home to the square) to the tower's plaza. The west end must stay open and walkable: the map's exit to the square is there. |
| Slurpuff's bakery | x 30 to 146, door at x 82 to 94 | The one lit house: warm windows (two, at x 44 and 118), a striped awning, the shutter half up, a bun-shaped sign with no lettering. Faces south onto the lane. |
| Three dark houses | x 168 to 242, 258 to 338, 354 to 418 | Small stone and timber houses facing the lane, windows dark, roofs in the dusk backdrop's red-brown gone gray in the light. Lived in, not ruined: the town came back without its years, not broken. |
| Lamps at the doors | lamp heads at (75, 167), (197, 167), (273, 167), (375, 167) | One short post lantern beside each door, the bakery's too. **Paint every lamp unlit** (dark glass): the Lampkeepers light them one by one in A4-7c, and the scene draws each glow at these points, as Lastlight's lamp is drawn unlit with its glow at `LASTLIGHT_LAMP_POINT`. |
| The blue step | x 286 to 310, y 182 to 190 | The middle house's front step, painted a clear chipped blue, the one saturated color on the lane. Wide enough for one small Pokémon to sit on. |
| The Chimecho tower | x 552 to 608, base y 230, top y 4 | Tall, narrow, stone, on its own paved plaza (x 500 to 650, y 150 to 270) at the lane's east end. The belfry under the pointed roof is **open and empty**: no bell, no Chimecho. A door at its foot (x 572 to 588). The same tower as the dusk backdrop's. |
| The river | y 300 to 360, across the whole width | Slow dark water with a little evening light on it, a low earth bank on the north side (y 284 to 300) that you can walk along, reeds on the far bank. |
| The bench | x 384 to 420, y 262 to 272 | A wooden bench on the grass above the bank, facing the river. A short path (x 352 to 376) runs down from the lane to the bank beside it. |
| The hill road | from the lane at x 432 to 476, climbing north | A dirt road up the dark hillside above the town: north from the lane, one switchback west, and up to a crest at about (405, 20). It ends inside the painting at the crest; it is not an exit. Darkrai stands there in A4-7c. |
| The hillside | y 0 to 96, behind the houses | Dark grass and dark trees, steep enough to read as not walkable except by the road. |
| The verge | y 232 to 284 | Grass between the lane and the bank, walkable. |

### The prompt (PixelLab, init image the layout guide)

> Top-down three-quarter pixel art town map at dusk, Pokémon Mystery
> Dungeon style. A cobbled lane runs west to east. North of the lane, facing
> it: a small bakery with warm lit windows and a striped awning, then three
> dark stone houses with dark windows; an unlit post lantern beside every
> door; the middle house has a bright blue front step. At the lane's east
> end, a paved plaza with a tall narrow stone bell tower, its belfry open
> and empty. Behind the houses, a dark wooded hillside with a dirt road
> climbing it in one switchback. South of the lane, grass, a wooden bench
> facing a slow river, reeds on the far bank. Violet-blue evening light, no
> people, no text.

Negative: characters, Pokémon, people, text, letters, a bell in the tower,
lit lamps, a frame or border.

## After the painting

These are the steps for whoever wires it (this ticket's branch, resumed):

1. **The mask.** A hand mask at 688×384, white where a player may stand
   (the lane, the plaza except the tower, the verge, the bench path, the
   bank, the hill road), black for everything else (the houses with their
   lamps and steps' risers, the tower, the bench, the river, the hillside
   off the road, the trees). As Saltlight's and Halfturn's were, in the
   pipeline's `masks.py`.
2. **The map.** From `apps/pmd-online`:

   ```bash
   pnpm run author:zone-collision evensong \
     --image feature/region/evensong.png --painting <painting.png> \
     --mask <mask.png> --output public/maps/region-evensong.json \
     --overlay <overlay.svg>
   ```

   Then add by hand, as `region-lastlight.json` has them: an `Exits` object
   `square` at (0, 196), 8×32, and `Stations` points (moved to where the
   painting actually put each thing):

   | Station | Point | What stands there |
   |---|---|---|
   | `spawn` | (20, 212) | Arriving from the square, facing east |
   | `bakery` | (88, 200) | In front of the bakery's door (Slurpuff) |
   | `step` | (298, 192) | The blue step (Togekiss sits on it) |
   | `river` | (364, 292) | The bank below the bench (Whiscash) |
   | `tower` | (580, 244) | The tower's door (Chime goes up) |
   | `hill` | (405, 24) | The hill road's crest (Darkrai watches) |

   The `--overlay` SVG is the before and after for review
   (`render:zone-collision` reads only `zone-*` maps). Check that every
   station is reachable from `spawn` (`src/testing/station-reach.ts`).
3. **The key.** Only once `feature/region/evensong.png` answers 200 on the
   CDN: `pnpm run audit:asset-refs -- --write` adds it to
   `scripts/assets/cdn-keys.json`, and `pnpm run validate:content` lists it
   as present. A map naming a key the CDN does not serve fails that audit,
   so the map JSON lands in the same change as the key, or the key goes on
   `PENDING_UPLOAD` (`scripts/assets/asset-refs.ts`) until the upload.
4. **The painting and the mask overlay** go on the pull request.

Wiring Evensong as a scene (a `RegionMapDef`, its POIs, the lamp glows at
the points above, the tower's song at dusk, the Zosma room) is the rest of
#6491, not this order.
