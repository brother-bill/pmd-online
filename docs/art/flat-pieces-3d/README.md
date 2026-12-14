# Flat pieces in 3D: the art order for ten model slots (#4720)

Most floor, rug and wall furniture is truly flat, and in 3D it draws as its
own lit picture (a tile, a rug) or as a panel on the wall (a poster, a
painting, a wreath). Ten of those rows have something STANDING in their art,
like a basket on the blanket, flowers in the bed or a bag on its hook. A flat
picture of those reads as a sticker, so each one gets a model.

The table that sorts all 52 rows is
`src/app/shared/config/flat-furniture-3d.config.ts` (`FLAT_FURNITURE_3D`).
The ten slots are in `src/app/shared/config/model-registry.ts`, each a
`placeholder('<id>')` named by its furniture id. Until a slot ships, its
piece is hidden in 3D (`hiddenIn3d`), unless its entry names a shipped
stand-in (`meanwhile`). Four do. The clover patch stands as the shipped
`scenery_grass_clump`. The three cushions stand as a whole-room set's floor
cushion (#6016): `cushion` and `yarn_cushion` as Emberglow Parlor's square,
red, tufted `ember_floor_cushion`, and `pokeball_cushion` as Snug Burrow's round
`burrow_floor_cushion`. A stand-in retires itself the moment the row's own
slot ships. The plain `weeds` row already uses the clump and needs no model
of its own.

Nothing reads the table yet. The room and the yard pick it up in later
#4720 tickets, so a model that ships before those tickets land waits in the
registry and draws nowhere.

## The art bar (every slot)

- **One coherent object.** One model, made and textured as one thing, not
  parts assembled from other models. A blanket with a basket on it is one
  piece of art, not the blanket model plus the basket model.
- **Renders smooth** (owner, 2026-11-02). The library sets linear filtering
  and normal shading on every model, so the file needs no pixel-art textures
  and no nearest-filtered look.
- **Front faces +Z**, where the camera looks from (doc 67 §3.3).
- **Base on the ground.** The lowest point is y = 0, centered on the origin
  in X and Z. For a wall piece, the wall is the plane behind it (below).
- **Footprint.** The piece fills its footprint in cells and no more (16 px
  of 2D art is one cell). Heights below are read off the 2D art, as a guide.
- **Wall pieces: the back is flat on the wall.** The back is one flat face
  in the X–Y plane with nothing behind it, and the piece stands out from it
  toward +Z. A hook, a nail or a bracket is part of the model and sits
  against that face. Keep the depth shallow (well under a cell), since a
  room's walls stand close behind the furniture.
- **Shipping a slot:** derive the tiers (`pnpm run models:tiers derive
  <master.glb> <id>`, `--small` for the one-cell pieces), upload, swap the
  row's `placeholder('<id>')` for its shipped row, and add its
  `kind: "model"` credit row in `public/asset-attribution/manual.json`.
  `model-registry.spec.ts` refuses a shipped row without its credit.

## The slots

| Slot | Layer | Footprint (cells) | What it is (from its 2D art) | Height guide |
|---|---|---|---|---|
| `picnic_blanket` | rug | 2 × 2 | A red-and-white checkered blanket spread on the ground, a wicker basket on it with a plate of food beside it (`Picnic_Blanket.None`). | The blanket lies flat. The basket stands about half a cell high at the back. |
| `flowerbed` | floor | 2 × 1 (turns: 2) | A long, low wooden planter box full of mixed flowers in red, orange, yellow and pink (`Flowerbed.None`). Its long side faces +Z. | Box about a third of a cell, flowers to about two thirds. |
| `weeds_clover` | floor | 1 × 1 | A patch of weeds with one four-leaf clover standing out of it (`Weeds_Clover.None`), the same patch as the plain weeds with the clover added. It replaces the grass clump it borrows today, so make it read as that clump's kin. | Low: about half a cell, the clover the tallest leaf. |
| `fairy_ring` | floor | 1 × 1 | A ring of small red and yellow mushrooms on a disc of grass, with a clear middle (`Fairy_Ring.None`). | Mushrooms about a quarter of a cell. |
| `cushion` | rug | 1 × 1 | A square, plump pink-red floor cushion with a tuft in the middle and a tassel at each corner (`Cushion_Floor.None`). | About a quarter of a cell. |
| `pokeball_cushion` | rug | 1 × 1 | A round floor cushion patterned as a Poké Ball: red top half, white bottom half, a dark band and a white button, all facing up (`Pokeball_Cushion.None`). | About a quarter of a cell. |
| `yarn_cushion` | rug | 1 × 1 | A round, knitted cushion in rust-red yarn, the knit visible in its surface (`Crafted_Yarn_Cushion.None`). | About a quarter of a cell. |
| `wall_plant_shelf` | wall | 1 × 1 | A small wooden shelf on the wall holding a row of potted green plants (`Wall_Plant_Shelf.None`). | About a cell wide and just under a cell tall. Shelf depth about a third of a cell. |
| `explorer_bag` | wall | 1 × 1 | An explorer's olive-khaki satchel with a brown strap and flap, hanging by its strap from a hook on the wall (`Explorer_Bag.None`). | Tall and narrow: about a cell and a half, hook included. |
| `festival_wind_chime` | wall | 1 × 1 | A glass bell wind chime with a paper strip hanging from its clapper, hung from a small bracket on the wall (`Festival_Wind_Chime.None`). | About a cell and a half, bracket to strip end. |

## Order of work

1. The three cushions, which are the simplest and the most common in rooms.
2. `picnic_blanket` and `flowerbed`, the two big yard pieces.
3. `fairy_ring` and `weeds_clover`.
4. The three wall pieces, after the room's wall panels land, so each one can
   be checked against a real wall.
