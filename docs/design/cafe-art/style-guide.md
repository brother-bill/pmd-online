# Spinda's Café: style guide

**Direction:** a cosy wooden Pokémon café, painted in the same GBA Mystery Dungeon language as the hub (`north-v3.png`). Honey-oak boards, a cream plaster wall with bunting, a cream tiled kitchen, a red runner from the door, and Spinda red and cream as the accent everywhere. No dungeon stone, no grass ring.

## Grid, scale and perspective

- **One world pixel per art pixel, 16 px per cell.** This is the room's own `ROOM_CELL_PX`, and it is the scale the PMD sprites already walk at (Spinda's body is about 22 px tall). Nothing is authored at 24 px and shrunk to 2/3. That downscale is why the current set looks soft and mismatched.
- **High top-down 3/4 view**, the same as the hub painting. Every object shows its top surface and its front face. Nothing is isometric or diagonal.
- **Anchoring:** a sprite's feet sit on its cell's bottom edge, and any extra height overhangs upward. This is `placed-props.ts`'s rule, and the café code already uses it.
  - A counter is 16x20: the 16 px cell plus 4 px of top depth over the cell behind it.
  - A crate is 16x18.
  - A stove is 16x28, because its pipe climbs the wall.
- **Nothing in a run is wider than 16 px.** Back-row and counter-row pieces (crates, counters, stoves, sinks, presses) must sit side by side without overlapping. Only dining furniture may tuck over its neighbours: the 19 px table over its stools.
- **The back wall is 2 cells tall.** The grid's row 0 is the wall's lower half: the wainscot and chair rail. One more 16 px row is drawn above the grid (y = −1) for the plaster, windows, menu board, sconces and bunting. Walking is unchanged. The camera frames 24x13 cells, which is still x4 on 1080p (1536x832).

## Palette (29 colours, every pixel in the set is one of these; checked by script)

| Role | Hexes |
|---|---|
| Outline / darkest | `#282018` ink, `#483830` ink-2 |
| Honey oak (darkest to lightest) | `#583818` `#805020` `#a87038` `#d09858` `#f0c080` |
| Cream / plaster / parchment | `#f8f0c8` `#f0d898` `#c8b078` |
| Spinda red | `#782828` `#a83830` `#d85848` `#f89878` |
| Metal (stove, sink, plates) | `#384050` `#607080` `#98a8b8` `#d0d8e0` `#f8f8f8` |
| Leaf green (plants, the happy face) | `#186848` `#308848` `#58b858` `#a0e070` |
| Water / glass | `#285868` `#4890a0` `#90d0d8` |
| Brass / gold / flame | `#b07818` `#e8b030` `#f8e070` |

**Exceptions:** the ingredient icons (`item/<texture>.png`) and the Pokémon sprites keep their own colours, as they do everywhere in the game. The icons are snapped to the palette where they appear on crates.

## Outline, light and shading

- **1 px outline in `#282018`** on every outer edge, never pure black. Inner detail lines use the next shade down of the local ramp, never ink. This is the "selective outline" the hub painting uses.
- **Light from the top-left.**
  - Top surfaces and the top-left edges take the lightest step: a 1 px `#f0c080` lip on counter tops and a highlight row on the wall beam.
  - Right and bottom edges take the darker step.
- **2 to 3 shade steps per material**, no dithering on objects. Only the rug's weave and the lawn's noise are dithered.
- **No baked cast shadows on art.** The renderer draws one shared soft ellipse, `rgba(40,32,24,0.3)`, under every floor-standing piece and every Pokémon. Early PixelLab runs baked a cool blue-grey shadow, so `#384050` is reserved for metal.
- **Binary alpha only** (0 or 255).

## Materials

- **Dining floor:** 4 px honey-oak planks (3 px board and a 1 px `#a87038` seam), staggered joints. It repeats every 32x32 so the cell grid never shows.
- **Kitchen floor:** 8 px cream / pale-cream checks with `#c8b078` grout. It is quiet on purpose: the chefs and food carry the colour.
- **Threshold:** a 1 px ink line and a 1 px brass line where the tile meets the boards.
- **Runner:** red weave with a cream and pink stitched border, laid on the blueprint's `path` cells. The left end is capped and the runner runs out through the door.
- **Walls:** a dark wood beam cap, cream plaster, a chair rail, a honey wainscot with panel seams and a dark baseboard. The side and front walls are seen from above as a dark wood top with a lit bevel facing the room.
- **Counters:** the honey-oak top, a cupboard front with a recessed panel and a brass knob. They come in left, middle, right and single variants, so a run reads as one piece of joinery.
  - The stove is the same block in blued steel, with two grated burners, a glowing oven door and a pipe.
  - The sink is the same block with an enamel basin and a brass tap.

## Pokémon fit

- The PMD sprites are drawn 1:1. Furniture tops sit at about half a Pokémon's height:
  - A counter front is 9 px.
  - A table top is about 13 px above the floor.
- So a chef behind a counter is cut at the waist, and a seated customer's head clears the table.
- Stools, not chairs. The generated chairs (kept as `alt_chair_*`) are 29 px tall and hid the customers sitting on them.

## UI

- **Same pixel scale as the world.** The HUD is authored on a 480x270 virtual screen and shown at x4, the same as the room.
  - Text uses the game's own `pokemon-mystery-dungeon.otf` at 16 px, with no anti-aliasing.
  - The DOM can render that font at 64 px, or use the frames as 9-slice `border-image`.
- **Frames** speak the generated panel's language: an ink edge, a honey-oak bevel lit top-left, brass corner studs, a red inner trim and cream parchment.
- **Tickets** are cream slips: a red header with a brass pin, the table number, the dish icon, the recipe chain icons with green ticks, a patience bar (green, then amber, then red), seconds, and a face.
- **Buttons** are the generated red pill (`hud_kit`) and the coffee-cup icon button.
- **The logo** is the generated Spinda emblem plus a cream wordmark in the game font, with a red rim, an ink edge and a dark wood drop. Doc 45's title card says the logotype stays live DOM text, so the wordmark here is the treatment to copy in CSS, not a raster that must ship.
