# 3D home room: the dome's and the hut's own surfaces (#4727)

The dome and the hut have no `Floor_Home_<Style>` or `Wall_Home_<Style>`
sheet on the CDN. A room with no swatch therefore draws its structure's still
fallback from `HOME_STYLES` (`src/app/shared/config/home/home-style.config.ts`),
which the 3D room weaves like any atlas swatch (#4730). Each shot is the main
room (12x8) of that structure, emptied, in the 3D editor at the stage camera's
default framing, with no swatch applied, under the structure's own ambient and
trim. The dome is `getHouse('dome')` at tier 2 and the hut is `getHouse('hut')`
at tier 3. Shots are 1280x720 at DPR 1 under SwiftShader, quality `light`:

```
node scripts/capture-home-3d-surfaces.cjs <base url> --styles --label before|after
```

| Structure | Before | After | Verdict |
|---|---|---|---|
| Dome | [Buried Relic Vault wall and floor](dome-before.jpg) | [Buried Relic Vault wall, Mt. Steel Depths floor](dome-after.jpg) | The wall passes: pale sandstone brick, with its top and foot bands. The floor fails: the vault's accents are square grates, one to a cell, so the cell grid shows on the floor and the room reads as a dungeon. Mt. Steel Depths' gray fieldstone cobbles flow with no grid, and they suit the dome's cool ambient and gray trim |
| Hut | [Pitfall Valley wall, Northwind Field floor](hut-before.jpg) | [Pitfall Valley wall, Mt. Steel floor](hut-after.jpg) | The wall passes: cut log ends. The floor fails: gray cobbles with flowers growing out of them, a meadow path rather than the floor of a tree. Mt. Steel's honey packed earth is warm and calm, with nothing growing in it and no grid |

The candidates were shot in the same rooms with `--try`, which applies a
tileset's wall and floor swatches. The weave draws a swatch exactly as it
would draw the same tileset as a style's fallback, and the room keeps its
structure's light. Each structure kept its wall:

- [dome-candidates.jpg](dome-candidates.jpg): Barren Valley (dark slate),
  Buried Relic (warm cobbles, but its crack accents land one to a cell),
  Crystal Crossing (violet), Mt. Steel Depths (picked) and Northern Range 2
  (pitted).
- [hut-candidates.jpg](hut-candidates.jpg): Deep Dusk Forest, Mystery
  Jungle, Treeshroud Forest 2, Great Canyon, Silent Chasm and Thunderwave
  Cave all grow plants or crystals indoors. Deep Limestone Cavern and Solar
  Cave crack once a cell. Temporal Tower is the house's own floor. Pitfall
  Valley is the tent's own floor. Meteor Cave reads as craters, Rock Maze as
  a busy ripple and Deep Boulder Quarry as a dark maroon. Mt. Steel was
  picked.

`capture.json` records each shot's structure, tier, room, light and surfaces.
The tent and the house draw their own sheets and are not in this set.
