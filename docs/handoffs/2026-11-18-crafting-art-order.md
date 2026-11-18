# Crafting v2: the art order (2026-11-18)

_For the operator, who draws with PixelLab and publishes to the CDN. Written
by crafting v2 (doc 53 §15). Every row below is NEW: no art, no registry
entry and no recipe exists for it yet. Do not add recipes for these rows until
their art is live. A follow-up ticket wires each one (registry row, recipe,
learn source)._

## How to read a row

- **Id**: the CDN key the art is published under, in the naming of its
  nearest existing piece. Furniture is `objects/<Name>.None.png`, a bag icon
  `item/<Name>.None.png`, a Wardrobe source `docs/art/wardrobe-src/Wear_<Name>.None.png`
  (converted by `pnpm run convert:wardrobe-art`, never published).
- **Size**: furniture is drawn on the 24 px-per-tile source grid, as every
  `objects/` sheet in `src/testing/fixtures/objects-manifest.json` is, and the
  registry draws it at 2/3 (16 px a tile), like
  `docs/art/new-furniture-2026-10-04-b.json`. The size given is the source
  PNG, one frame. Footprint is in tiles, width × depth. Bag icons are 16×16.
  A Wardrobe source is a 16×16 icon, fitted into its slot's
  `ACCESSORY_ART_BOX` (hat 11×9, face 11×6, neck 9×9) by the converter.
- **Style ref**: the live piece to match for palette, outline and angle.
- **Recipe**: the proposal for the wiring ticket. Inputs are existing
  materials unless marked **new** (rows 33 to 35). Prices are checked against
  doc 53 §7 and §15. Furniture inputs sell for less than the piece
  (small 65, medium 210, large 600). A power-up's inputs sell for at least
  its proposed buy price.

## Statues and figures (furniture, category `statues`)

| # | Id | Size, footprint | Style ref | What to draw | Recipe | Wiring notes |
|---|---|---|---|---|---|---|
| 1 | `objects/Statue_Wigglytuff.None.png` | 32×32, 2×1 | `objects/Statue_Guild.None.png` | Guildmaster Wigglytuff carved in pale stone, arms up in its happy pose, on a square plinth with a pink-painted bow. | Potter: Stone ×16, Gold Nugget ×1, Dye ×2; chisel. Scroll, themed rock and cave. | Medium band. Collides, no verb. |
| 2 | `objects/Statue_Chatot.None.png` | 24×30, 1×1 | `objects/Lantern_Stone.None.png` | Chatot in gray stone perched on a round post, beak open mid-call, a dab of painted color on its head feathers. | Potter: Stone ×8, Feather ×4, Dye ×1; chisel. Scroll. | Small band. Collides. |
| 3 | `objects/Statue_Pikachu.None.png` | 24×33, 1×1 | `objects/Doll_Eevee.None.png` | A small stone Pikachu statue sitting upright on a low plinth, cheeks painted red, tail raised. | Potter: Stone ×10, Dye ×1; chisel. Scroll. | Small band. One of six starter statues (rows 3 to 8), all on one plinth shape. |
| 4 | `objects/Statue_Piplup.None.png` | 24×33, 1×1 | `objects/Doll_Eevee.None.png` | Stone Piplup on the same plinth, flippers out, the crown crest painted blue. | Potter: Stone ×10, Dye ×1; chisel. Scroll. | As row 3. |
| 5 | `objects/Statue_Riolu.None.png` | 24×33, 1×1 | `objects/Doll_Eevee.None.png` | Stone Riolu on the plinth in a ready stance, the black mask painted dark. | Potter: Stone ×10, Dye ×1; chisel. Scroll. | As row 3. |
| 6 | `objects/Statue_Chikorita.None.png` | 24×33, 1×1 | `objects/Doll_Eevee.None.png` | Stone Chikorita on the plinth with its head leaf curled up and painted green. | Potter: Stone ×10, Dye ×1; chisel. Scroll. | As row 3. |
| 7 | `objects/Statue_Cyndaquil.None.png` | 24×33, 1×1 | `objects/Doll_Eevee.None.png` | Stone Cyndaquil on the plinth, its back flames carved as three stone flicks painted orange. | Potter: Stone ×10, Dye ×1; chisel. Scroll. | As row 3. |
| 8 | `objects/Statue_Totodile.None.png` | 24×33, 1×1 | `objects/Doll_Eevee.None.png` | Stone Totodile on the plinth, jaws open in a grin, painted blue. | Potter: Stone ×10, Dye ×1; chisel. Scroll. | As row 3. |
| 9 | `objects/Statue_Lugia.None.png` | 32×32, 2×1 | `objects/Statue_Dungeon.None.png` | Lugia in white stone, wings half spread over a wave-carved base, faint blue crystal eyes. | Potter: Stone ×16, Crystal Shard ×2; chisel. Learned when the Lugia finale is cleared. | Medium band. Needs a `story` learn source (a beat that grants the scroll); none exists today. |
| 10 | `objects/Statue_Jirachi.None.png` | 24×36, 1×1 | `objects/Crystal_Cluster.None.png` | Jirachi carved in stone, floating on a star-shaped plinth, its three wish tags painted yellow. | Potter: Stone ×8, Crystal Shard ×1; chisel. Learned from its story beat. | Small band. `story` learn source, as row 9. Could glow at night (`emissive`). |
| 11 | `objects/Statue_Manaphy.None.png` | 24×30, 1×1 | `objects/Beach_Sandcastle.None.png` | Manaphy in sea-worn stone on a shell base, antennae curled, a little blue paint on its body. | Potter: Stone ×8, Shell ×6, Dye ×1; chisel. Learned from its story beat. | Small band. `story` learn source. |
| 12 | `objects/Statue_Groudon.None.png` | 32×32, 2×1 | `objects/Statue_Dungeon.None.png` | Groudon in dark red stone, one claw raised, on a cracked rock base. | Potter: Stone ×18, Iron Ore ×4; chisel. Learned from its story beat. | Medium band. `story` learn source. |
| 13 | `objects/Kangaskhan_Rock.None.png` | 32×32, 2×1 | `objects/Statue_Guild.None.png` | The PMD Kangaskhan Rock: a big boulder carved into Kangaskhan's head and pouch, the pouch a dark hollow. | Potter: Stone ×20, Clay ×6; chisel. Scroll. | Medium band. Decor only for now; if it should open storage, that is a new `storage` verb (today `chest` opens the piece's own box). |
| 14 | `objects/Wonder_Tile_Plinth.None.png` | 24×27, 1×1 | `objects/Tile_Wonder.None.png` | A Wonder Tile set upright in a stone frame on a short plinth, its swirl glowing faintly. | Potter: Stone ×6, Crystal Shard ×1. Scroll. | Small band. Optional `emissive`. |

## Rank trophies (furniture, category `statues`)

| # | Id | Size, footprint | Style ref | What to draw | Recipe | Wiring notes |
|---|---|---|---|---|---|---|
| 15 | `objects/Trophy_Bronze.None.png` | 24×30, 1×1 | `objects/Shelf_Trophy_Front.None.png` (the cups on it) | A bronze cup on a stone base with the Bronze rank badge's shape on its front. | Anvil: Copper Ore ×4, Stone ×4; tongs. Learned at the Bronze rank-up. | Small band. Needs a `rank` learn source (a rank-up grants the scroll). Rows 15 to 19 share the cup shape. |
| 16 | `objects/Trophy_Silver.None.png` | 24×30, 1×1 | `objects/Shelf_Trophy_Front.None.png` | The same cup in polished silver with the Silver badge. | Anvil: Iron Ingot ×1, Stone ×4; tongs. Learned at the Silver rank-up. | As row 15. |
| 17 | `objects/Trophy_Gold.None.png` | 24×30, 1×1 | `objects/Shelf_Trophy_Front.None.png` | The cup in gold with the Gold badge, a little taller handles. | Anvil: Gold Nugget ×1, Stone ×4; tongs. Learned at the Gold rank-up. | As row 15. |
| 18 | `objects/Trophy_Diamond.None.png` | 24×30, 1×1 | `objects/Shelf_Trophy_Front.None.png` | The cup in pale crystal with a cut-diamond gem set in its front. | Anvil: Crystal Shard ×1, Stone ×4; tongs. Learned at the Diamond rank-up. | As row 15. |
| 19 | `objects/Trophy_Master.None.png` | 24×33, 1×1 | `objects/Shelf_Trophy_Front.None.png` | A tall gold cup with wings on its handles and a star on top, on a dark stone base. | Anvil: Gold Nugget ×1, Dye ×1, Stone ×4; tongs. Learned at the Master rank-up. | As row 15. |

## Base decorations (furniture)

| # | Id | Size, footprint | Style ref | What to draw | Recipe | Wiring notes |
|---|---|---|---|---|---|---|
| 20 | `objects/Guild_Lantern.None.png` | 24×39, 1×1 | `objects/Garden_Lantern_Post.None.png` | The guild entrance torch: a wooden post with a pink-and-gold Wigglytuff-face lantern box on top. | Table: Plank ×2, Glass ×1, Dye ×1; saw. Scroll. | Small band, category `outdoor`. `emissive` light. |
| 21 | `objects/Treasure_Chest_Deluxe.None.png` | 40×40, 2×2 | `objects/Chest.None.png` | A PMD treasure chest in gold trim with a red lid and a big keyhole, the kind a dungeon boss guards. | Table: Plank ×6, Iron Ingot ×1, Gold Nugget ×1, Nails ×4; saw, hammer. Scroll. | Medium band, `storage`. Verb `chest`. |
| 22 | `objects/Kecleon_Wares_Crate.None.png` | 24×24, 1×1 | `objects/Crate_Wood_Front.None.png` | A wooden crate painted in Kecleon's green with a purple stripe, a price tag hanging off one side. | Table: Plank ×3, Nails ×2, Dye ×1; saw, hammer. Scroll. | Small band, `storage`. No verb. |
| 23 | `objects/Chimecho_Bell_Stand.None.png` | 24×48, 1×1 | `objects/Bell_Wood.None.png` | A tall wooden frame with a Chimecho-shaped wind bell hanging from it, ribbon tail trailing. | Anvil: Copper Ore ×3, Plank ×2, String ×1; tongs. Scroll. | Small band, `statues`. A `play` verb with a chime sound would suit it (new sound). |
| 24 | `objects/Expedition_Map_Wall.None.png` | 48×30, 2×1 | `objects/Painting_Large.None.png` | A big parchment map pinned to the wall, red string between dungeon pins, a guild stamp in one corner. | Table: Paper ×4, String ×2, Plank ×1; paintbrush. Scroll. | Medium band, `wall-art`. Optional `read` verb with a map line. |
| 25 | `objects/Outlaw_Board.None.png` | 72×72, 4×3 | `objects/Mission_Board.None.png` | The outlaw notice board: dark wood, WANTED posters with Pokémon silhouettes, a Magnezone badge on top. | Table: Plank ×8, Nails ×6, Paper ×6; saw, hammer. Scroll. | Large band, `outdoor`. Verb `read`. Collides on its post row only, like the mission board. |
| 26 | `objects/Apple_Display.None.png` | 24×24, 1×1 | `objects/Berry_Basket_Red.None.png` | A slatted wooden crate heaped with red Apples, one golden-tinted Big Apple on top. | Table: Plank ×2, Apple ×3; saw. Scroll. | Small band, `storage`. |
| 27 | `objects/Gummi_Jar_Shelf.None.png` | 24×33, 1×1 | `objects/Pokeball_Shelf_Front.None.png` | A short shelf of glass jars, each filled with a different color of Gummi. | Potter: Glass ×3, Plank ×1, Dye ×2. Scroll. | Small band, `storage`. Decor only: it holds no Gummis. |
| 28 | `objects/Spinda_Juice_Bar.None.png` | 48×39, 2×1 | `objects/Market_Stall.None.png` | Spinda's juice counter: a round-fronted bar with a swirl pattern, fruit bowls and a juice press on top. | Table: Plank ×6, Glass ×2, Dye ×2, Nails ×4; saw, hammer. Scroll. | Medium band, `tables`. Pairs with the live `objects/Cafe_Juice_Press.None.png` sheet, which has no registry row (see below). |
| 29 | `objects/Dojo_Dummy.None.png` | 24×36, 1×1 | `objects/Punching_Bag.None.png` | A Makuhita-dojo straw training dummy on a post, a rope belt round its middle and patched cloth. | Sewing: Plant Fiber ×4, Cloth ×1, Wood ×2; needle. Scroll. | Small band, `statues`. The punching bag is a prize; this one is crafted, so they must not share art. |
| 30 | `objects/Pelipper_Post_Box.None.png` | 24×30, 1×1 | `objects/Mailbox_Wood_Front.None.png` | A blue-and-white post box shaped like Pelipper's bill, the slot in its mouth. | Table: Plank ×2, Copper Ore ×1, Dye ×1; saw. Scroll. | Small band, `outdoor`. A `read` verb could show the day's mail line. |
| 31 | `objects/Guild_Banner_Wigglytuff.None.png` | 24×27, 1×1 | `objects/Wall_Guild_Tapestry.None.png` | A hanging cloth banner in the guild's pink and blue with Wigglytuff's face stitched in the middle. | Loom: Cloth ×1, Dye ×1, String ×1. Scroll. | Small band, `wall-art`. |
| 32 | `objects/Explorer_Campfire_Set.None.png` | 48×30, 2×1 | `objects/Campfire_Set.None.png` | A guild camp: a ring of stones, a small fire, a cooking pot on a tripod and two log seats. | Table: Wood ×6, Stone ×8, Iron Ingot ×1; axe. Scroll. | Medium band, `outdoor`. `emissive` fire. Different art from the Wares campfire set, which stays sold. |

## New materials (bag icons, 16×16)

| # | Id | Size | Style ref | What to draw | Recipe | Wiring notes |
|---|---|---|---|---|---|---|
| 33 | `item/Mat_Stone.None.png` | 16×16 | `item/Mat_Log.None.png` | A chunk of gray quarried stone with one flat cut face. | Not crafted: a haul find. Common in `rock`, `cave` and `mountain`, uncommon in `ruin`. | Item id `stone`, category `material`, common band (12 / 3). Add to `BALANCE.crafting.haul.table`. Rows 1 to 19, 32 need it. |
| 34 | `item/Mat_Paper.None.png` | 16×16 | `item/Mat_Log.None.png` | A small rolled sheet of cream paper tied with a thread. | Loom: Plant Fiber ×3 makes Paper ×1. Scroll. | Item id `paper`, `material`, uncommon band (40 / 10). Rows 24, 25 need it. |
| 35 | `item/Mat_Dye.None.png` | 16×16 | `item/Mat_Log.None.png` | A tiny clay pot of bright dye with a drip down its side. | Potter: Pecha Berry ×1 and Cheri Berry ×1 make Dye ×4. Scroll. | Item id `dye`, `material`, uncommon band (40 / 10). Inputs sell 30, output 40: inside doc 53 §7's first invariant. |

## Cosmetics (Wardrobe sources, 16×16 PixelLab icons)

| # | Id | Size, slot | Style ref | What to draw | Recipe | Wiring notes |
|---|---|---|---|---|---|---|
| 36 | `docs/art/wardrobe-src/Wear_Pecha_Scarf.None.png` | 16×16, neck | `Wear_Scarf_Red.None.png` | The Pecha Scarf look: a soft pink knotted scarf with a darker pink stripe at the ends. | Loom: Cloth ×1, Dye ×1, String ×1. Scroll. | A look only, never the held item's effect. Posed like `scarf-red`. Accessory id `pecha-scarf-look`. |
| 37 | `docs/art/wardrobe-src/Wear_Defense_Scarf.None.png` | 16×16, neck | `Wear_Scarf_Striped.None.png` | The Defense Scarf look: a thick blue scarf with a white shield mark on the knot. | Loom: Cloth ×1, Dye ×1, String ×1. Scroll. | As row 36. |
| 38 | `docs/art/wardrobe-src/Wear_Power_Band.None.png` | 16×16, hat | `Wear_Bandana_Head.None.png` | The Power Band look: a red headband with a white flash on the front. | Sewing: Cloth ×1, Dye ×1; needle. Scroll. | Hat slot, brim at the head dot like `bandana-head`. |
| 39 | `docs/art/wardrobe-src/Wear_Special_Band.None.png` | 16×16, hat | `Wear_Bandana_Head.None.png` | The Special Band look: a violet headband with a small star on the front. | Sewing: Cloth ×1, Dye ×1; needle. Scroll. | As row 38. |
| 40 | `docs/art/wardrobe-src/Wear_Zinc_Band.None.png` | 16×16, hat | `Wear_Bandana_Head.None.png` | The Zinc Band look: a teal headband with a silver stud. | Sewing: Cloth ×1, Copper Ore ×1; needle. Scroll. | As row 38. |
| 41 | `docs/art/wardrobe-src/Wear_XRay_Specs.None.png` | 16×16, face | `Wear_Round_Glasses.None.png` | The X-Ray Specs look: round glasses with spiral lenses in green. | Potter: Glass ×2, Copper Ore ×1, Dye ×1. Scroll. | Face slot, posed like `round-glasses`. A look only. |
| 42 | `docs/art/wardrobe-src/Wear_Insomniscope.None.png` | 16×16, face | `Wear_Goggles.None.png` | The Insomniscope look: a heavy pair of night goggles with yellow lenses. | Potter: Glass ×2, Leather ×1, Dye ×1. Scroll. | As row 41. |
| 43 | `docs/art/wardrobe-src/Wear_Guild_Badge.None.png` | 16×16, neck | `Wear_Medal.None.png` | An Exploration Team badge on a ribbon: the winged guild crest in gold. | Anvil: Gold Nugget ×1, String ×1; tongs. Learned when the guild induction is done. | Neck slot. `story` learn source. |
| 44 | `docs/art/wardrobe-src/Wear_Explorer_Hat.None.png` | 16×16, hat | `Wear_Pith_Helmet.None.png` | A wide-brimmed brown explorer's hat with a feather tucked in its band. | Sewing: Cloth ×2, Leather ×1, Feather ×1; needle. Scroll. | Hat slot. |
| 45 | `docs/art/wardrobe-src/Wear_Ribbon_Bow.None.png` | 16×16, hat | `Wear_Flower_Crown.None.png` | A big plain ribbon bow worn on one side of the head, in soft yellow. | Loom: Cloth ×1, Dye ×1. Scroll. | Hat slot. Not the Friend Bow: that is a rank reward, and its look stays the reward's. |

## Power-ups (bag icons, 16×16)

| # | Id | Size | Style ref | What to draw | Recipe | Wiring notes |
|---|---|---|---|---|---|---|
| 46 | `item/Meal_Box.None.png` | 16×16 | `item/Apple_Red.None.png` | A small wooden lunch box with the lid ajar, an Apple and a berry peeking out. | Table: Apple ×4, Oran Berry ×2, Plank ×3; saw. Scroll. | New `food` item `meal_box`, buy 100: fills 100 belly and heals 30 HP. Inputs sell 100, so it meets §15. |
| 47 | `item/Drink_Power.None.png` | 16×16 | `item/Bottle_Purple.None.png` | A stubby glass bottle of red juice with a fist mark on the label. | Potter: Cheri Berry ×4, Glass ×2, Crystal Shard ×1. Scroll. | New `drink` `power_drink`, buy 120: Attack and Sp. Atk +1 stage for the floor (`stat-stage`). Inputs sell 120. |
| 48 | `item/Drink_Guard.None.png` | 16×16 | `item/Bottle_Purple.None.png` | The same bottle in blue with a shield mark. | Potter: Rawst Berry ×4, Glass ×2, Iron Ingot ×1. Scroll. | New `drink` `guard_drink`, buy 120: Defense and Sp. Def +1 for the floor. Inputs sell 120. |
| 49 | `item/Drink_Swift.None.png` | 16×16 | `item/Bottle_Purple.None.png` | The bottle in yellow with a wing mark. | Potter: Chesto Berry ×4, Glass ×2, Feather ×10, Copper Ore ×4. Scroll. | New `drink` `swift_drink`, buy 150: one Pokémon's travel speed up for the floor (`travel-speed`). Inputs sell 150. |
| 50 | `item/Berry_Snack.None.png` | 16×16 | `item/Berry_Oran.None.png` | Three small berries skewered on a twig. | Table: Oran Berry ×2, Pecha Berry ×2. Scroll. | New `food` `berry_snack`, buy 60: heals 50 HP and fills 20 belly. Inputs sell 60. |
| 51 | `item/Stick.None.png` | 16×16 | `item/Stick_DarkBlue.None.png` | A plain brown wooden Stick, the series' cheapest throwable. | Table: Wood ×10, Twigs ×7 make Stick ×5; axe. Scroll. | New `throwable` `stick`, buy 10, damage 4, stackable. Inputs sell 51 for 50. |
| 52 | `item/Corsola_Twig.None.png` | 16×16 | `item/Stick_DarkBlue.None.png` | A pink branching coral twig. | Table: Shell ×20, Twigs ×10 make Corsola Twig ×3. Scroll. | New `throwable` `corsola_twig`, buy 30, damage 8. Inputs sell 90 for 90. |
| 53 | `item/Cacnea_Spike.None.png` | 16×16 | `item/Stick_DarkBlue.None.png` | A green cactus needle, thick at the base. | Anvil: Iron Ore ×9, Plant Fiber ×10 make Cacnea Spike ×3; tongs. Scroll. | New `throwable` `cacnea_spike`, buy 40, damage 12. Inputs sell 120 for 120. |

## Live art that still has no registry row

Found while reading the objects manifest. Each is live on the CDN with no
`FURNITURE_REGISTRY` or `ITEM_REGISTRY` row, so nothing can craft or earn it
yet. Registries were out of this ticket's lane. The follow-up adds the rows
and then the recipes.

- **Sixteen starter tents**, 120×120 source: `objects/Tent_Bulbasaur.None`,
  `Tent_Charmander`, `Tent_Chikorita`, `Tent_Chimchar`, `Tent_Cyndaquil`,
  `Tent_Mudkip`, `Tent_Phanpy`, `Tent_Pikachu`, `Tent_Piplup`, `Tent_Riolu`,
  `Tent_Shinx`, `Tent_Squirtle`, `Tent_Torchic`, `Tent_Totodile`,
  `Tent_Treecko`, `Tent_Turtwig` (and the plain `Tent_Front`). They would fit
  the Sewing Machine (Cloth, String, Plank, the species' color in Dye) with a
  `sleep` verb, like the Wares tents.
- **`objects/Cafe_Juice_Press.None`** (24×48): Spinda's juice press. It pairs
  with row 28.
- **`objects/Tile_Signal.None`** (24×24): a dungeon tile to sit beside the
  Wonder and Switch tiles the potter makes now.

## Items the request names that do not exist yet

- A better meal box (row 46) and drinks that boost a stat for one floor or
  one run (rows 47 to 49). Today the only one-floor booster is the Violent
  Seed, which stays uncraftable for now: its buy price (300) would make its
  §15-priced recipe a crystal haul's worth for one seed.
- Plain series throwables: Stick, Corsola Twig and Cacnea Spike (rows 51
  to 53).


## Art delivered (operator, 2026-11-18)

Every row above now has art. The pieces were drawn by PixelLab against the
style references named in each row, then cropped to their content, so the
sizes below are the real ones and replace the sizes proposed above. Read the
footprint off the real width: up to about 28 px is one tile wide, wider is
two (the Outlaw Board is three).

Furniture, live on the CDN with a sheet JSON and a row in the live
`objects/manifest.json` (474 sheets):

| Key | Size |
|---|---|
| `objects/Apple_Display.None.png` | 33×37 |
| `objects/Chimecho_Bell_Stand.None.png` | 22×35 |
| `objects/Dojo_Dummy.None.png` | 31×36 |
| `objects/Expedition_Map_Wall.None.png` | 42×31 |
| `objects/Explorer_Campfire_Set.None.png` | 42×39 |
| `objects/Guild_Banner_Wigglytuff.None.png` | 34×36 |
| `objects/Guild_Lantern.None.png` | 20×38 |
| `objects/Gummi_Jar_Shelf.None.png` | 38×33 |
| `objects/Kangaskhan_Rock.None.png` | 33×38 |
| `objects/Kecleon_Wares_Crate.None.png` | 32×35 |
| `objects/Outlaw_Board.None.png` | 61×57 |
| `objects/Pelipper_Post_Box.None.png` | 31×32 |
| `objects/Spinda_Juice_Bar.None.png` | 38×39 |
| `objects/Statue_Chatot.None.png` | 23×39 |
| `objects/Statue_Chikorita.None.png` | 23×35 |
| `objects/Statue_Cyndaquil.None.png` | 27×31 |
| `objects/Statue_Eevee.None.png` | 24×33 |
| `objects/Statue_Groudon.None.png` | 34×38 |
| `objects/Statue_Jirachi.None.png` | 30×32 |
| `objects/Statue_Lugia.None.png` | 39×36 |
| `objects/Statue_Manaphy.None.png` | 28×33 |
| `objects/Statue_Pikachu.None.png` | 28×34 |
| `objects/Statue_Piplup.None.png` | 22×30 |
| `objects/Statue_Riolu.None.png` | 24×35 |
| `objects/Statue_Totodile.None.png` | 22×34 |
| `objects/Statue_Wigglytuff.None.png` | 25×39 |
| `objects/Treasure_Chest_Deluxe.None.png` | 32×32 |
| `objects/Trophy_Bronze.None.png` | 28×34 |
| `objects/Trophy_Diamond.None.png` | 28×33 |
| `objects/Trophy_Gold.None.png` | 30×34 |
| `objects/Trophy_Master.None.png` | 30×39 |
| `objects/Trophy_Silver.None.png` | 28×34 |
| `objects/Wonder_Tile_Plinth.None.png` | 28×32 |

`objects/Statue_Eevee.None.png` is an extra, not in the order: a stone Eevee
with a red scarf, to sit with the starter statues.

Bag icons, live on the CDN, 16×16: `item/Berry_Snack.None.png`, `item/Cacnea_Spike.None.png`, `item/Corsola_Twig.None.png`, `item/Drink_Guard.None.png`, `item/Drink_Power.None.png`, `item/Drink_Swift.None.png`, `item/Mat_Dye.None.png`, `item/Mat_Paper.None.png`, `item/Mat_Stone.None.png`, `item/Meal_Box.None.png`, `item/Stick.None.png`.

Wardrobe sources, committed under `docs/art/crafting-v2-wardrobe/` (a spec holds `docs/art/wardrobe-src/` equal to WARDROBE_SOURCES, so the wiring ticket moves each file there with its row), 16×16:
`Wear_Defense_Scarf.None.png`, `Wear_Explorer_Hat.None.png`, `Wear_Guild_Badge.None.png`, `Wear_Insomniscope.None.png`, `Wear_Pecha_Scarf.None.png`, `Wear_Power_Band.None.png`, `Wear_Ribbon_Bow.None.png`, `Wear_Special_Band.None.png`, `Wear_XRay_Specs.None.png`, `Wear_Zinc_Band.None.png`. Run `pnpm run convert:wardrobe-art`
when wiring them.

The frozen `src/testing/fixtures/objects-manifest.json` does not hold the new
sheets yet: `pnpm run emit:objects-manifest` refreshes it.
