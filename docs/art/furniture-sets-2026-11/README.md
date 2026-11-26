# Furniture palette and whole-room sets, 2026-11

Parts 2 and 3 of #4820, **on paper only**: no code and no models change here.
Part 1, the material audit, is [`../furniture-material-audit-2026-11/`](../furniture-material-audit-2026-11/README.md).
Everything below is read off that audit (`audit.json`, its 247 renders) and
the registries as they stand on `main` (`shared/config/furniture-registry.ts`,
`shared/config/model-registry.ts`, `shared/config/furniture-family.ts`,
`features/home/config/furniture-sets.config.ts`,
`shared/config/room-effects.config.ts`, `libs/pmd-shared/pmd-contracts/src/wares.ts`).

**Status (2026-11-24):** **approved to build.** The palette, all five sets,
their completion counts and the two daily Wares set slots are approved. The
owner may still add pieces to the sets (see [Owner may add
pieces](#owner-may-add-pieces)); that does not hold up the build. Every
decision is recorded in [Approved](#approved) at the end.

**Shipped:** Hearthside Kitchen (#4838), Brookstone Washroom (#1856),
Chartroom Study (#1855) and Snug Burrow (2026-11-24), each with its NEW rows,
models, names, set row and Wares catalog flags. Emberglow Parlor is still to
build.

## The images

| File | What it shows |
|---|---|
| [`palette.png`](palette.png) | The approved palette: each color beside the audited model it was sampled from. |
| [`set-burrow.png`](set-burrow.png) | Snug Burrow, a bedroom (22 pieces). |
| [`set-hearth.png`](set-hearth.png) | Hearthside Kitchen, a kitchen (22 pieces). |
| [`set-chart.png`](set-chart.png) | Chartroom Study, a study (20 pieces). |
| [`set-brook.png`](set-brook.png) | Brookstone Washroom, a bathroom (20 pieces). |
| [`set-ember.png`](set-ember.png) | Emberglow Parlor, a living room (22 pieces). |

Each set board is a furnished room drawn as a flat front view, in the
palette: a wall run on the back line, wall pieces above it, a seating group
in front, rugs and table-top decor in place. Every piece is numbered and tagged **E** (an existing row as is), **R** (an
existing row after a remap or a re-texture) or **N** (NEW, outlined in dashed
blue). The list beside it insets each existing piece's 3/4 render from the
audit, as it looks TODAY, before any remap; a rug or a wall row has no 3D
model and says "2D". The boards are illustrations, not renders: proportions
follow each row's art box (5 board px to one art px), colors are the
palette's. A pair (two chairs, two nightstands, two sconces) is one row placed
twice, and only its first copy carries a number.

## "No bed or kitchen area?"

They exist. They are hard to come by, because the Wares counter shows 6 to 12
furniture rows a day (`WARES_CONFIG.stockSize`) out of 145 that two years of
rolls ever show, weighted by `shopWeight`, and the beds and the stove are among the lowest
weights. Running today's roll (`waresStockForDayKey`) over every game day of
2027: some bed was on the shelf **28 days in 365**, with a longest run of
**37 days** without one; some kitchen piece 96 days in 365.

| What | Rows today | How a player gets it |
|---|---|---|
| Beds (five) | `bed`, `bed_double`, `bunk_bed`, `bed_canopy`, `patchwork_quilt_bed` | `bed` and `patchwork_quilt_bed` are crafted only (Crafting Table, Sewing Machine). `bed_double` is on the shelf 13 days in 365, `bunk_bed` 7, `bed_canopy` 9. (`hammock` and the tents sleep too.) |
| Stoves | `stove`, `kitchen_stove_small` | Wares, 18 and 14 days in 365. |
| Counter | `kitchen_counter` | Wares, 18 days. Its model already carries a pot and a board with a loaf on top. |
| Fridge, microwave | `kitchen_fridge`, `kitchen_microwave` | Wares, 13 and 21 days. |
| Dining table | `dining_table` | Wares, 23 days. |
| Rugs and mats | `rug_round`, `rug_long`, `carpet_blossom`, `carpet_gust`, `carpet_tidepool`, `picnic_blanket`, `fiber_mat`, `cushion`, `yarn_cushion` | The two plain rugs, the picnic blanket and the mats are crafted (Loom, Sewing Machine); the three carpets are Wares (19, 14 and 8 days) and carry room effects. None has a 3D model: they are 2D rows. |
| Sink | `bath_sink` | Wares, 23 days. It is a bathroom vanity, not a kitchen sink. |

What does not exist: a **kitchen sink**, a **cutting board** (only as a
modeled detail on `kitchen_counter`'s top) and a **cupboard**. The Hearthside
Kitchen below adds all three.

## Part 2: the palette (approved 2026-11-24)

Nine materials, as the ticket asks (three woods, four fabrics, one metal, one
stone). Each hex is a real cluster from the audit's albedo pass (unlit, no
tone mapping), so a remap target is a color a shipped model already has
rather than an invented one, and each is a large share of the model it comes
from. The woods are a dark, a mid and a light timber: the wood chips over 10%
of a model sit at L\* 28.8, 43.4 and 59.2 at their 1/6, 1/2 and 5/6 points.
Hearth Walnut (L\* 24) and Orchard Oak (L\* 48) sit near the first two, and
Honey Pine (L\* 69) is lighter than the third on purpose, so the three are
21 to 24 apart in L\* and read as three timbers rather than shades of one.

![The approved palette](palette.png)

| Name | sRGB | Class | Sampled from (share of that model) | Other models with a cluster within ΔE 6 |
|---|---|---|---|---|
| **Honey Pine** | `#d49d66` | wood | `potters_wheel` (20%) | `berry_basket_blue`, `berry_basket_red`, `tent`, `tent_chimchar`, `treasure_chest_deluxe`, `beach_sandcastle` and 3 more |
| **Orchard Oak** | `#a56240` | wood | `plank_shelf` (52%) | `aquarium`, `bookcase_wide`, `dresser`, `wardrobe_closet`, `market_stall`, `loom` and 12 more |
| **Hearth Walnut** | `#513126` | wood | `piano_upright` (42%) | `driftwood_table`, `bookcase_wide`, `desk_study`, `pool_table`, `tent_pikachu`, `anvil` and 12 more |
| **Village Linen** | `#f4e3d0` | fabric | `cottage_mushroom_stool` (23%) | `snorlax_beanbag`, `fountain_stone`, `block_guild`, `bouquet_vase`, `music_drum`, `music_stand` and 3 more |
| **Berry Red** | `#972627` | fabric | `sofa_cozy` (17%) | `punching_bag`, `pokeball_lamp`, `winter_present` |
| **Meadow Green** | `#3f6548` | fabric | `tent_treecko` (59%) | `bunk_bed` |
| **Lake Blue** | `#457bbc` | fabric | `bed_double` (36%) | none |
| **Lantern Brass** | `#ebb061` | metal | `music_harp` (26%) | `logs_large`, `logs_stacked`, `guild_lantern`, `cafe_cake_stand`, `doll_psyduck`, `garden_scarecrow` and 1 more |
| **River Stone** | `#857d77` | stone | `wonder_tile_plinth` (44%) | `fountain_stone`, `plank_table`, `block_blank`, `cafe_cake_stand`, `pokeball_stool`, `statue_wigglytuff` and 8 more |

Three **finishes** sit beside it. They are not choices of material and are
kept as they are, because the catalog already agrees on them: the cast
irons of `stove`, `spooky_cauldron`, `anvil`, `extra_fireplace_tools` and
`music_stand` are within ΔE 3 of Kettle Black, and the enamel and porcelain
(`kitchen_fridge`, `bath_sink`, `pelipper_post_box`) within ΔE 3 of Enamel
White. Terracotta is the pots, which the audit's rules read as wood.

| Name | sRGB | Class | Sampled from (share of that model) | Other models with a cluster within ΔE 6 |
|---|---|---|---|---|
| **Kettle Black** | `#2c2829` | finish (cast iron) | `stove` (78%) | `tent_riolu`, `anvil`, `iron_lantern`, `crystal_geode`, `explorer_globe`, `extra_desk_writing` and 17 more |
| **Enamel White** | `#f0eeec` | finish (enamel, porcelain) | `bathtub` (20%) | `chest`, `glass_lamp`, `pelipper_post_box`, `bath_sink`, `bath_toilet`, `beach_surfboard` and 5 more |
| **Terracotta** | `#ba6137` | finish (fired clay) | `clay_planter` (29%) | `desk_study`, `dining_table`, `logs_small`, `bell`, `cafe_bread_basket`, `cafe_juice_press` and 5 more |

### The family rule

1. **Wood.** Every wood part is one of the three woods, and the family
   names which (table below). Where a family allows two, a piece takes the
   nearer one (the fate table's target).
2. **Fabric.** Upholstery, bedding, canvas and cloth take one of the four
   fabrics.
3. **Metal.** Every fitting (a handle, a hinge, a lamp foot, a rim, a
   pump) is Lantern Brass. Cast iron (stoves, pots, tools) is Kettle Black.
4. **Stone.** Masonry and carving is River Stone; porcelain and enamel are
   Enamel White; pots are Terracotta.
5. **Exempt colors, never remapped:** a species likeness (the dolls, the
   species tents, the beanbag, the post box), food, living
   plants and flowers, crystals and glow, the Poké Ball's red and white,
   trophy grades, painted toys and plastics, and a dungeon treasure box's
   paint. Only such a piece's wood, metal and stone parts follow the rule.
6. **A set wins.** A piece in a set takes the set's materials, even where
   its family would pick the other wood (`bed_double` is nearer Hearth
   Walnut, and goes Orchard Oak in the bedroom).

| Family | Wood | Notes |
|---|---|---|
| basics | Orchard Oak or Hearth Walnut, whichever is nearer (the piano and the pool table are walnut already) | any fabric; Lantern Brass; River Stone hearths |
| yard | Honey Pine; Orchard Oak for bark and cut logs | outdoor timber |
| tents | Honey Pine poles | plain canvas is Village Linen; species tents exempt |
| crafted | Orchard Oak for the plank recipes; Honey Pine for woven and turned work | the recipes' own timber |
| guild | Orchard Oak, Honey Pine | statues and plinths River Stone |
| flowers | none | Terracotta pots; plants exempt |
| floor-wall | none | no 3D models (2D rows) |
| bath | Honey Pine | Enamel White, River Stone |
| beach | Honey Pine | driftwood stays bleached |
| cafe, cottage, garden | Honey Pine, Orchard Oak | food and plants exempt |
| crystal | none | River Stone bases; crystal exempt |
| doll | none | exempt |
| explorer | Hearth Walnut; Honey Pine for baskets | Lantern Brass instruments |
| extra | Hearth Walnut, Orchard Oak | painted pieces move to the wood under the paint |
| festival, toys, winter | Honey Pine | painted toys exempt |
| kitchen, pokeball | Orchard Oak | Poké Ball motif exempt |
| music, spooky, tech, trophy | Hearth Walnut (music may take Orchard Oak) | trophy grades exempt |
| statue | none | River Stone |

## Fates for every audited model

Each of the 247 audited models gets one fate:

- **keep:** no change. Either every wood, metal and stone cluster over 12% of
  the model is within **ΔE 10** (CIE76) of the palette entry the rule allows,
  or the off-palette color is exempt (rule 5).
- **remap:** a run-time color remap is enough. The off-palette color is a
  cluster of its own, so the loader can move that cluster (and the shades
  around it) to the palette entry, as the bedroom's `table` moves its single
  #b1460f to Orchard Oak.
- **re-texture:** a remap cannot do it, because the color to move shares a
  hue band with a part that must stay, or because the new material needs a
  grain or carving that a tint cannot draw. A Tripo retexture by the
  operator.
- **replace:** the model is the wrong object.

Totals: **108 keep, 130 remap, 6 re-texture, 3 replace.** That most
of the catalog wants a remap is the owner's finding of 2026-11-23 in
numbers: woods sampled from 553 clusters span dozens of ΔE inside one family.

Two findings the audit surfaced that are not about color: `trunk_small` and
`trunk_large` render the Stump Stool's model (their six clusters are
`stump_chair`'s, to the hex), and `stump_table_indoors` renders the barked
`stump_table`. Those three are replacements. And `extra_armchair_leather`'s
model is a floral cloth armchair, not leather: the Parlor remaps it to Berry
Red, and its label or its model should change to agree.

The class read for a few models is corrected by hand where the audit's
known misses bite (`lamp`'s lit shade and `candle`'s wax read as wood or
metal; `sofa_cozy`'s and `extra_armchair_leather`'s cloth read as wood;
`teaset`'s glaze). ΔE is to the nearest entry the family allows, so a reason
names that entry; a set member goes to the set's material instead (rule 6).

<details>
<summary>The table, all 247 models in the audit's family order</summary>

| Model | Family | Fate | Why |
|---|---|---|---|
| `chest` | basics | keep | A dungeon treasure box: its paint is the game's item-box look, read at a glance; its one off-palette part (#404042, 49%) is the subject's own color |
| `chest_open` | basics | keep | A dungeon treasure box: its paint is the game's item-box look, read at a glance; its one off-palette part (#595655, 16%) is the subject's own color |
| `storage_box` | basics | keep | A dungeon treasure box: its paint is the game's item-box look, read at a glance; its one off-palette part (#ba7948, 16%) is the subject's own color |
| `bed` | basics | remap | #aa571f (42%) is ΔE 16 from Orchard Oak: that cluster is shifted at load |
| `table` | basics | remap | #b1460f (100%) is ΔE 26 from Orchard Oak: that cluster is shifted at load |
| `chair_wood` | basics | remap | #cd4c1c (100%) is ΔE 33 from Orchard Oak: that cluster is shifted at load |
| `chair_soft` | basics | remap | #714430 (13%) is ΔE 13 from Hearth Walnut: that cluster is shifted at load |
| `bookshelf` | basics | remap | #a05124 (80%) is ΔE 12 from Orchard Oak: that cluster is shifted at load |
| `lamp` | basics | remap | #fedf93 (24%) is ΔE 30 from Village Linen: that cluster is shifted at load |
| `plant_leafy` | basics | keep | Living plants or glowing crystal: color is the subject |
| `plant_tall` | basics | remap | #774529 (18%) is ΔE 25 from Terracotta: that cluster is shifted at load |
| `crate` | basics | remap | #743721 (35%) is ΔE 18 from Orchard Oak: that cluster is shifted at load |
| `barrel` | basics | remap | #b14f25 (58%) is ΔE 18 from Orchard Oak: that cluster is shifted at load |
| `stove` | basics | remap | #4b464b (13%) is ΔE 14 from Kettle Black: that cluster is shifted at load |
| `vase` | basics | keep | no wood, metal or stone part over 12% of the model |
| `teaset` | basics | remap | #b29684 (20%) is ΔE 28 from Village Linen: that cluster is shifted at load |
| `candle` | basics | remap | #9f6632 (36%) is ΔE 30 from Lantern Brass: that cluster is shifted at load |
| `chess_table` | basics | remap | #6c3724 (18%) is ΔE 14 from Hearth Walnut: that cluster is shifted at load |
| `card_table` | basics | remap | #351911 (14%) is ΔE 12 from Hearth Walnut: that cluster is shifted at load |
| `aquarium` | basics | remap | #d49266 (26%) is ΔE 18 from Orchard Oak: that cluster is shifted at load |
| `driftwood_table` | basics | keep | Driftwood is sun-bleached by design (a fishing prize); its one off-palette part (#d5c7c2, 36%) is the subject's own color |
| `arcade_cabinet` | basics | keep | Painted plastic and screens: no wood, metal or stone to match |
| `bathtub` | basics | remap | #a7a4a0 (26%) is ΔE 15 from River Stone: that cluster is shifted at load |
| `bed_double` | basics | remap | #794031 (25%) is ΔE 16 from Hearth Walnut: that cluster is shifted at load |
| `bookcase_wide` | basics | remap | #804e3a (33%) is ΔE 15 from Orchard Oak: that cluster is shifted at load |
| `bunk_bed` | basics | remap | #8d442e (28%) is ΔE 12 from Orchard Oak: that cluster is shifted at load |
| `desk_study` | basics | remap | #7d422e (19%) is ΔE 15 from Orchard Oak: that cluster is shifted at load |
| `dining_table` | basics | remap | #69321f (27%) is ΔE 15 from Hearth Walnut: that cluster is shifted at load |
| `dresser` | basics | remap | #793e27 (16%) is ΔE 16 from Orchard Oak: that cluster is shifted at load |
| `fireplace` | basics | remap | #763823 (14%) is ΔE 18 from Orchard Oak: that cluster is shifted at load |
| `kitchen_counter` | basics | keep | every wood, metal and stone part is within ΔE 8 of the palette (furthest #93543b, 39%, → Orchard Oak) |
| `kotatsu` | basics | re-texture | quilt (#a03723, #d68a61) and table (#693326) are one orange hue band: a hue remap cannot move the timber to Orchard Oak without dragging the quilt with it; re-texture with an Oak frame and a Berry Red quilt |
| `piano_upright` | basics | keep | every wood, metal and stone part is within ΔE 10 of the palette (furthest #6b3e30, 32%, → Hearth Walnut) |
| `sofa_cozy` | basics | remap | #e16454 (16%) is ΔE 24 from Berry Red: that cluster is shifted at load |
| `wardrobe_closet` | basics | re-texture | pink-cast wood with pale salmon highlights (#d6967f) baked into the grain and the panel bevels; a remap flattens the panels. Re-texture to Orchard Oak (it is the bedroom set's anchor piece) |
| `snorlax_beanbag` | basics | keep | A likeness or a painted toy: its colors are the thing it depicts |
| `pool_table` | basics | keep | every wood, metal and stone part is within ΔE 4 of the palette (furthest #4c2b25, 50%, → Hearth Walnut) |
| `bed_canopy` | basics | remap | #844137 (17%) is ΔE 17 from Orchard Oak: that cluster is shifted at load |
| `sign` | yard | remap | #e38c2d (26%) is ΔE 27 from Honey Pine: that cluster is shifted at load |
| `pot` | yard | remap | #674f26 (20%) is ΔE 34 from Terracotta: that cluster is shifted at load |
| `fence` | yard | remap | #612f1b (19%) is ΔE 24 from Orchard Oak: that cluster is shifted at load |
| `campfire` | yard | remap | #cd7255 (14%) is ΔE 13 from Orchard Oak: that cluster is shifted at load |
| `hedge` | yard | keep | Living plants or glowing crystal: color is the subject |
| `stump_chair` | yard | remap | #563b1b (19%) is ΔE 27 from Orchard Oak: that cluster is shifted at load |
| `stump_chair_indoors` | yard | remap | #3b210c (12%) is ΔE 37 from Orchard Oak: that cluster is shifted at load |
| `stump_table` | yard | remap | #cc5520 (92%) is ΔE 29 from Orchard Oak: that cluster is shifted at load |
| `stump_table_indoors` | yard | replace | its file renders the barked Stump Table (the same clusters as `stump_table`, #cc5520 91%), not the sanded one its label and 2D sheet show |
| `logs_small` | yard | remap | #7c3d2c (31%) is ΔE 17 from Orchard Oak: that cluster is shifted at load |
| `logs_large` | yard | remap | #ec7a3c (17%) is ΔE 30 from Honey Pine: that cluster is shifted at load |
| `logs_stacked` | yard | remap | #4c2113 (16%) is ΔE 32 from Orchard Oak: that cluster is shifted at load |
| `trunk_small` | yard | replace | its file renders the Stump Stool's model (the same six clusters as `stump_chair`), not a trunk |
| `trunk_large` | yard | replace | its file renders the Stump Stool's model (the same six clusters as `stump_chair`), not a trunk |
| `tree_town` | yard | keep | Living plants or glowing crystal: color is the subject |
| `berry_basket_blue` | yard | keep | Food or a forest find: the "wood" the audit reads is crust, honey, cap or fruit; its one off-palette part (#492915, 16%) is the subject's own color |
| `berry_basket_red` | yard | keep | Food or a forest find: the "wood" the audit reads is crust, honey, cap or fruit; its one off-palette part (#5c3219, 12%) is the subject's own color |
| `house_normal` | yard | remap | #e5753d (31%) is ΔE 28 from Orchard Oak: that cluster is shifted at load |
| `bench` | yard | remap | #f57d3e (20%) is ΔE 33 from Honey Pine: that cluster is shifted at load |
| `mailbox` | yard | remap | #79462f (14%) is ΔE 16 from Orchard Oak: that cluster is shifted at load |
| `well` | yard | remap | #bd573f (39%) is ΔE 16 from Orchard Oak: that cluster is shifted at load |
| `bell` | yard | remap | #663224 (24%) is ΔE 24 from Orchard Oak: that cluster is shifted at load |
| `lantern_paper` | yard | keep | Painted cloth, paper or toy color is the piece; no structural wood over 12% off the palette worth a remap; its one off-palette part (#ee4c44, 12%) is the subject's own color |
| `lantern_stone` | yard | remap | #a9ada0 (14%) is ΔE 18 from River Stone: that cluster is shifted at load |
| `campfire_set` | yard | remap | #54271d (17%) is ΔE 31 from Orchard Oak: that cluster is shifted at load |
| `fountain_stone` | yard | keep | every wood, metal and stone part is within ΔE 6 of the palette (furthest #8e8687, 43%, → River Stone) |
| `hammock` | yard | remap | #e3836f (13%) is ΔE 20 from Orchard Oak: that cluster is shifted at load |
| `hot_spring` | yard | remap | #454448 (30%) is ΔE 13 from Kettle Black: that cluster is shifted at load |
| `market_stall` | yard | keep | Painted cloth, paper or toy color is the piece; no structural wood over 12% off the palette worth a remap; its one off-palette part (#c52729, 20%) is the subject's own color |
| `tent` | tents | remap | #9c6032 (15%) is ΔE 23 from Honey Pine: that cluster is shifted at load |
| `tent_plain` | tents | remap | #bf9c8e (14%) is ΔE 25 from Honey Pine: that cluster is shifted at load |
| `tent_camping` | tents | remap | #435c59 (18%) is ΔE 21 from River Stone: that cluster is shifted at load |
| `tent_bulbasaur` | tents | keep | A species tent: its colors are the pokémon it shows, not a material |
| `tent_charmander` | tents | keep | A species tent: its colors are the pokémon it shows, not a material; its one off-palette part (#da7039, 54%) is the subject's own color |
| `tent_chikorita` | tents | keep | A species tent: its colors are the pokémon it shows, not a material |
| `tent_chimchar` | tents | keep | A species tent: its colors are the pokémon it shows, not a material; its one off-palette part (#663722, 14%) is the subject's own color |
| `tent_cyndaquil` | tents | keep | A species tent: its colors are the pokémon it shows, not a material |
| `tent_mudkip` | tents | keep | A species tent: its colors are the pokémon it shows, not a material |
| `tent_phanpy` | tents | keep | A species tent: its colors are the pokémon it shows, not a material |
| `tent_pikachu` | tents | keep | A species tent: its colors are the pokémon it shows, not a material; its one off-palette part (#4d342e, 22%) is the subject's own color |
| `tent_piplup` | tents | keep | A species tent: its colors are the pokémon it shows, not a material; its one off-palette part (#c5c6c5, 23%) is the subject's own color |
| `tent_riolu` | tents | keep | A species tent: its colors are the pokémon it shows, not a material |
| `tent_shinx` | tents | keep | A species tent: its colors are the pokémon it shows, not a material; its one off-palette part (#dab45b, 19%) is the subject's own color |
| `tent_squirtle` | tents | keep | A species tent: its colors are the pokémon it shows, not a material; its one off-palette part (#7f4d30, 40%) is the subject's own color |
| `tent_torchic` | tents | keep | A species tent: its colors are the pokémon it shows, not a material; its one off-palette part (#893e25, 17%) is the subject's own color |
| `tent_totodile` | tents | keep | A species tent: its colors are the pokémon it shows, not a material; its one off-palette part (#7b533c, 18%) is the subject's own color |
| `tent_treecko` | tents | keep | A species tent: its colors are the pokémon it shows, not a material; its one off-palette part (#a03a33, 14%) is the subject's own color |
| `tent_turtwig` | tents | keep | A species tent: its colors are the pokémon it shows, not a material; its one off-palette part (#c99952, 17%) is the subject's own color |
| `craft_barrel_of_wood` | crafted | remap | #5c2e25 (26%) is ΔE 28 from Orchard Oak: that cluster is shifted at load |
| `crafting_table` | crafted | remap | #623328 (12%) is ΔE 26 from Orchard Oak: that cluster is shifted at load |
| `anvil` | crafted | remap | #573728 (14%) is ΔE 29 from Orchard Oak: that cluster is shifted at load |
| `spinning_wheel` | crafted | remap | #3e2e26 (36%) is ΔE 40 from Orchard Oak: that cluster is shifted at load |
| `loom` | crafted | remap | #734134 (21%) is ΔE 21 from Orchard Oak: that cluster is shifted at load |
| `sewing_machine` | crafted | remap | #6d3b2f (42%) is ΔE 23 from Orchard Oak: that cluster is shifted at load |
| `potters_wheel` | crafted | remap | #2e2111 (18%) is ΔE 44 from Orchard Oak: that cluster is shifted at load |
| `rustic_stool` | crafted | remap | #7d442e (15%) is ΔE 15 from Orchard Oak: that cluster is shifted at load |
| `plank_shelf` | crafted | remap | #78442c (18%) is ΔE 16 from Orchard Oak: that cluster is shifted at load |
| `plank_table` | crafted | re-texture | gray planks (#b0a9a4, #463f3e) read as stone; the plank recipe's other pieces are brown oak. A remap gives flat brown; re-texture with Oak grain |
| `woven_basket` | crafted | remap | #b97a40 (22%) is ΔE 14 from Honey Pine: that cluster is shifted at load |
| `iron_lantern` | crafted | remap | #794836 (33%) is ΔE 18 from Orchard Oak: that cluster is shifted at load |
| `glass_lamp` | crafted | remap | #613728 (14%) is ΔE 26 from Orchard Oak: that cluster is shifted at load |
| `clay_vase` | crafted | remap | #903826 (18%) is ΔE 18 from Terracotta: that cluster is shifted at load |
| `clay_planter` | crafted | remap | #974d30 (19%) is ΔE 14 from Terracotta: that cluster is shifted at load |
| `patchwork_quilt_bed` | crafted | remap | #6f3829 (28%) is ΔE 21 from Orchard Oak: that cluster is shifted at load |
| `block_blank` | guild | remap | #4e4b44 (18%) is ΔE 16 from Kettle Black: that cluster is shifted at load |
| `block_guild` | guild | remap | #b4b4b3 (30%) is ΔE 21 from River Stone: that cluster is shifted at load |
| `block_vault` | guild | remap | #b0b0ad (17%) is ΔE 19 from River Stone: that cluster is shifted at load |
| `mission_board` | guild | remap | #ed654c (41%) is ΔE 31 from Orchard Oak: that cluster is shifted at load |
| `sign_crossroads` | guild | remap | #fed154 (16%) is ΔE 23 from Lantern Brass: that cluster is shifted at load |
| `punching_bag` | guild | remap | #69382f (38%) is ΔE 25 from Orchard Oak: that cluster is shifted at load |
| `gummi_table` | guild | remap | #713a24 (28%) is ΔE 18 from Orchard Oak: that cluster is shifted at load |
| `kangaskhan_rock` | guild | keep | A likeness or a painted toy: its colors are the thing it depicts; its one off-palette part (#513928, 20%) is the subject's own color |
| `wonder_tile_plinth` | guild | keep | every wood, metal and stone part is within ΔE 0 of the palette (furthest #857d77, 44%, → River Stone) |
| `guild_lantern` | guild | keep | Painted cloth, paper or toy color is the piece; no structural wood over 12% off the palette worth a remap; its one off-palette part (#734130, 13%) is the subject's own color |
| `treasure_chest_deluxe` | guild | keep | A dungeon treasure box: its paint is the game's item-box look, read at a glance; its one off-palette part (#d2392c, 36%) is the subject's own color |
| `kecleon_wares_crate` | guild | keep | A dungeon treasure box: its paint is the game's item-box look, read at a glance |
| `chimecho_bell_stand` | guild | remap | #532e26 (24%) is ΔE 32 from Orchard Oak: that cluster is shifted at load |
| `outlaw_board` | guild | remap | #4f3832 (26%) is ΔE 35 from Orchard Oak: that cluster is shifted at load |
| `apple_display` | guild | keep | Food or a forest find: the "wood" the audit reads is crust, honey, cap or fruit; its one off-palette part (#6d3f30, 19%) is the subject's own color |
| `gummi_jar_shelf` | guild | remap | #7c4a34 (35%) is ΔE 15 from Orchard Oak: that cluster is shifted at load |
| `spinda_juice_bar` | guild | keep | Painted cloth, paper or toy color is the piece; no structural wood over 12% off the palette worth a remap; its one off-palette part (#814532, 20%) is the subject's own color |
| `dojo_dummy` | guild | keep | every wood, metal and stone part is within ΔE 10 of the palette (furthest #b8844f, 39%, → Honey Pine) |
| `pelipper_post_box` | guild | keep | A likeness or a painted toy: its colors are the thing it depicts; its one off-palette part (#b67332, 13%) is the subject's own color |
| `flowerpot_pink` | flowers | keep | Living plants or glowing crystal: color is the subject; its one off-palette part (#5f3826, 18%) is the subject's own color |
| `flowerpot_white` | flowers | keep | Living plants or glowing crystal: color is the subject; its one off-palette part (#5b3725, 16%) is the subject's own color |
| `bouquet_vase` | flowers | keep | Living plants or glowing crystal: color is the subject; its one off-palette part (#c22f2b, 22%) is the subject's own color |
| `bouquet_wrapped` | flowers | keep | Living plants or glowing crystal: color is the subject; its one off-palette part (#46311f, 14%) is the subject's own color |
| `bath_sink` | bath | remap | #492d26 (17%) is ΔE 54 from Honey Pine: that cluster is shifted at load |
| `bath_rubber_duck` | bath | keep | A likeness or a painted toy: its colors are the thing it depicts; its one off-palette part (#e18d13, 18%) is the subject's own color |
| `bath_toilet` | bath | remap | #bfb9bc (13%) is ΔE 19 from Enamel White: that cluster is shifted at load |
| `beach_ball` | beach | keep | A likeness or a painted toy: its colors are the thing it depicts |
| `beach_sandcastle` | beach | remap | #835129 (14%) is ΔE 30 from Honey Pine: that cluster is shifted at load |
| `beach_shell_lamp` | beach | keep | Painted cloth, paper or toy color is the piece; no structural wood over 12% off the palette worth a remap; its one off-palette part (#c79e7b, 25%) is the subject's own color |
| `beach_surfboard` | beach | keep | A likeness or a painted toy: its colors are the thing it depicts |
| `beach_tiki_torch` | beach | remap | #8e5b38 (29%) is ΔE 27 from Honey Pine: that cluster is shifted at load |
| `cafe_bread_basket` | cafe | keep | Food or a forest find: the "wood" the audit reads is crust, honey, cap or fruit; its one off-palette part (#da8b44, 18%) is the subject's own color |
| `cafe_cake_stand` | cafe | keep | Food or a forest find: the "wood" the audit reads is crust, honey, cap or fruit; its one off-palette part (#d5c4b6, 35%) is the subject's own color |
| `cafe_coffee_machine` | cafe | remap | #543c36 (15%) is ΔE 34 from Orchard Oak: that cluster is shifted at load |
| `cafe_cup_stack` | cafe | remap | #bb946b (22%) is ΔE 12 from Honey Pine: that cluster is shifted at load |
| `cafe_herb_pot` | cafe | keep | Living plants or glowing crystal: color is the subject; its one off-palette part (#934233, 16%) is the subject's own color |
| `cafe_menu_board` | cafe | remap | #683e34 (23%) is ΔE 25 from Orchard Oak: that cluster is shifted at load |
| `cafe_juice_press` | cafe | keep | Painted cloth, paper or toy color is the piece; no structural wood over 12% off the palette worth a remap; its one off-palette part (#71321f, 24%) is the subject's own color |
| `cottage_acorn_lamp` | cottage | keep | Food or a forest find: the "wood" the audit reads is crust, honey, cap or fruit; its one off-palette part (#6d3f28, 41%) is the subject's own color |
| `cottage_birdhouse` | cottage | remap | #734632 (18%) is ΔE 19 from Orchard Oak: that cluster is shifted at load |
| `cottage_fern` | cottage | keep | Living plants or glowing crystal: color is the subject; its one off-palette part (#584231, 20%) is the subject's own color |
| `cottage_honey_pot` | cottage | keep | Food or a forest find: the "wood" the audit reads is crust, honey, cap or fruit; its one off-palette part (#e86d34, 18%) is the subject's own color |
| `cottage_log_stool` | cottage | keep | every wood, metal and stone part is within ΔE 6 of the palette (furthest #985234, 87%, → Orchard Oak) |
| `cottage_mushroom_stool` | cottage | keep | Food or a forest find: the "wood" the audit reads is crust, honey, cap or fruit; its one off-palette part (#c8a183, 13%) is the subject's own color |
| `crystal_cluster` | crystal | keep | Living plants or glowing crystal: color is the subject; its one off-palette part (#504046, 18%) is the subject's own color |
| `crystal_geode` | crystal | keep | Living plants or glowing crystal: color is the subject; its one off-palette part (#b8aaa6, 42%) is the subject's own color |
| `crystal_glow_shroom` | crystal | keep | Living plants or glowing crystal: color is the subject |
| `crystal_lamp` | crystal | keep | Living plants or glowing crystal: color is the subject |
| `crystal_stool` | crystal | keep | Living plants or glowing crystal: color is the subject |
| `crystal_vase` | crystal | keep | Living plants or glowing crystal: color is the subject |
| `doll_bulbasaur` | doll | keep | A plush likeness: the colors are the species, not a material |
| `doll_charmander` | doll | keep | A plush likeness: the colors are the species, not a material |
| `doll_squirtle` | doll | keep | A plush likeness: the colors are the species, not a material |
| `doll_eevee` | doll | keep | A plush likeness: the colors are the species, not a material |
| `doll_jigglypuff` | doll | keep | A plush likeness: the colors are the species, not a material |
| `doll_togepi` | doll | keep | A plush likeness: the colors are the species, not a material; its one off-palette part (#b6aeb3, 28%) is the subject's own color |
| `doll_psyduck` | doll | keep | A plush likeness: the colors are the species, not a material; its one off-palette part (#c99a5a, 20%) is the subject's own color |
| `doll_mudkip` | doll | keep | A plush likeness: the colors are the species, not a material; its one off-palette part (#a5a2a3, 18%) is the subject's own color |
| `explorer_compass` | explorer | remap | #986938 (26%) is ΔE 21 from Honey Pine: that cluster is shifted at load |
| `explorer_globe` | explorer | remap | #95592e (21%) is ΔE 26 from Honey Pine: that cluster is shifted at load |
| `explorer_scrolls` | explorer | remap | #98643d (20%) is ΔE 23 from Honey Pine: that cluster is shifted at load |
| `explorer_campfire_set` | explorer | remap | #835d53 (17%) is ΔE 19 from Hearth Walnut: that cluster is shifted at load |
| `extra_armchair_leather` | extra | remap | #d38a4c (14%) is ΔE 41 from Berry Red: that cluster is shifted at load |
| `extra_bookcase_tall` | extra | remap | #6a5130 (31%) is ΔE 17 from Hearth Walnut: that cluster is shifted at load |
| `extra_crates` | extra | remap | #763822 (32%) is ΔE 18 from Orchard Oak: that cluster is shifted at load |
| `extra_desk_writing` | extra | remap | #7a562e (16%) is ΔE 16 from Orchard Oak: that cluster is shifted at load |
| `extra_dresser_small` | extra | remap | #5a4e32 (49%) is ΔE 17 from Hearth Walnut: that cluster is shifted at load |
| `extra_fireplace_small` | extra | remap | #a58c7f (18%) is ΔE 29 from Orchard Oak: that cluster is shifted at load |
| `extra_fireplace_tools` | extra | remap | #454342 (14%) is ΔE 12 from Kettle Black: that cluster is shifted at load |
| `extra_globe_blue` | extra | remap | #4e443f (19%) is ΔE 14 from Kettle Black: that cluster is shifted at load |
| `extra_grandfather_clock` | extra | remap | #804636 (30%) is ΔE 16 from Orchard Oak: that cluster is shifted at load |
| `extra_grandfather_clock_2` | extra | remap | #874c31 (24%) is ΔE 11 from Orchard Oak: that cluster is shifted at load |
| `extra_rug_rolled` | extra | remap | #b2362f (27%) is ΔE 27 from Orchard Oak: that cluster is shifted at load |
| `extra_side_table_lamp` | extra | remap | #93625b (15%) is ΔE 20 from Orchard Oak: that cluster is shifted at load |
| `extra_succulent` | extra | keep | Living plants or glowing crystal: color is the subject |
| `extra_teapot` | extra | remap | #afbbc9 (18%) is ΔE 21 from Enamel White: that cluster is shifted at load |
| `extra_wardrobe_small` | extra | remap | #8f6c44 (33%) is ΔE 15 from Orchard Oak: that cluster is shifted at load |
| `festival_daruma` | festival | keep | A likeness or a painted toy: its colors are the thing it depicts; its one off-palette part (#e3433c, 59%) is the subject's own color |
| `festival_drum` | festival | remap | #492310 (23%) is ΔE 53 from Honey Pine: that cluster is shifted at load |
| `festival_koi_flag` | festival | keep | Painted cloth, paper or toy color is the piece; no structural wood over 12% off the palette worth a remap; its one off-palette part (#cb3f36, 19%) is the subject's own color |
| `festival_lantern_stand` | festival | remap | #663324 (32%) is ΔE 45 from Honey Pine: that cluster is shifted at load |
| `garden_beehive` | garden | remap | #6b352a (15%) is ΔE 23 from Orchard Oak: that cluster is shifted at load |
| `garden_bird_bath` | garden | remap | #a89da7 (14%) is ΔE 16 from River Stone: that cluster is shifted at load |
| `garden_lantern_post` | garden | keep | every wood, metal and stone part is within ΔE 10 of the palette (furthest #433731, 14%, → Kettle Black) |
| `garden_scarecrow` | garden | remap | #cb3f3a (14%) is ΔE 31 from Orchard Oak: that cluster is shifted at load |
| `garden_sunflower` | garden | keep | Living plants or glowing crystal: color is the subject; its one off-palette part (#d58d3b, 14%) is the subject's own color |
| `garden_wheelbarrow` | garden | remap | #543329 (15%) is ΔE 31 from Orchard Oak: that cluster is shifted at load |
| `kitchen_stove_small` | kitchen | remap | #4a4950 (26%) is ΔE 15 from Kettle Black: that cluster is shifted at load |
| `kitchen_microwave` | kitchen | keep | every wood, metal and stone part is within ΔE 3 of the palette (furthest #9c5a37, 37%, → Orchard Oak) |
| `kitchen_fridge` | kitchen | keep | no wood, metal or stone part over 12% of the model |
| `music_drum` | music | remap | #a91f21 (23%) is ΔE 33 from Orchard Oak: that cluster is shifted at load |
| `music_gramophone` | music | remap | #a5795b (16%) is ΔE 14 from Orchard Oak: that cluster is shifted at load |
| `music_guitar` | music | remap | #977b75 (16%) is ΔE 28 from Orchard Oak: that cluster is shifted at load |
| `music_harp` | music | remap | #c7853f (29%) is ΔE 21 from Orchard Oak: that cluster is shifted at load |
| `music_stand` | music | remap | #c8baab (26%) is ΔE 20 from Enamel White: that cluster is shifted at load |
| `music_violin` | music | remap | #bd6639 (15%) is ΔE 13 from Orchard Oak: that cluster is shifted at load |
| `pokeball_bin` | pokeball | keep | Poké ball red and white are the motif; its one off-palette part (#515663, 41%) is the subject's own color |
| `pokeball_lamp` | pokeball | keep | Poké ball red and white are the motif; its one off-palette part (#b79474, 21%) is the subject's own color |
| `pokeball_shelf` | pokeball | remap | #3c1f17 (14%) is ΔE 39 from Orchard Oak: that cluster is shifted at load |
| `pokeball_stool` | pokeball | keep | Poké ball red and white are the motif; its one off-palette part (#de473f, 15%) is the subject's own color |
| `spooky_candelabra` | spooky | remap | #9e887b (18%) is ΔE 35 from Hearth Walnut: that cluster is shifted at load |
| `spooky_cauldron` | spooky | remap | #503e37 (17%) is ΔE 14 from Kettle Black: that cluster is shifted at load |
| `spooky_crystal_ball` | spooky | remap | #b0835f (12%) is ΔE 37 from Hearth Walnut: that cluster is shifted at load |
| `spooky_ghost_lamp` | spooky | keep | every wood, metal and stone part is within ΔE 6 of the palette (furthest #29242d, 24%, → Kettle Black) |
| `spooky_gravestone` | spooky | remap | #5c5c67 (50%) is ΔE 17 from River Stone: that cluster is shifted at load |
| `spooky_pumpkin` | spooky | keep | A likeness or a painted toy: its colors are the thing it depicts; its one off-palette part (#ce4d13, 28%) is the subject's own color |
| `statue_guild` | statue | keep | Cool gray stone with metal-class gray: within reach of river stone already, and a statue may sit cooler than furniture; its one off-palette part (#a8a8a7, 21%) is the subject's own color |
| `statue_dungeon` | statue | keep | Cool gray stone with metal-class gray: within reach of river stone already, and a statue may sit cooler than furniture; its one off-palette part (#54606a, 23%) is the subject's own color |
| `statue_friend` | statue | keep | Cool gray stone with metal-class gray: within reach of river stone already, and a statue may sit cooler than furniture; its one off-palette part (#b1b2b3, 20%) is the subject's own color |
| `statue_wigglytuff` | statue | remap | #cec1b4 (18%) is ΔE 17 from Enamel White: that cluster is shifted at load |
| `statue_chatot` | statue | remap | #a9a198 (32%) is ΔE 14 from River Stone: that cluster is shifted at load |
| `statue_pikachu` | statue | remap | #beb9b3 (22%) is ΔE 19 from Enamel White: that cluster is shifted at load |
| `statue_piplup` | statue | re-texture | painted blue and cream (#dfd6d0, #3c5d86), among stone statues; needs a stone re-texture |
| `statue_riolu` | statue | remap | #4a4647 (24%) is ΔE 14 from Kettle Black: that cluster is shifted at load |
| `statue_chikorita` | statue | remap | #524f4b (16%) is ΔE 18 from Kettle Black: that cluster is shifted at load |
| `statue_cyndaquil` | statue | re-texture | painted wood-brown body (#827265) with a flame, among stone statues; needs a stone re-texture (flame kept) |
| `statue_totodile` | statue | remap | #54504d (20%) is ΔE 18 from Kettle Black: that cluster is shifted at load |
| `statue_eevee` | statue | remap | #58585c (33%) is ΔE 17 from River Stone: that cluster is shifted at load |
| `statue_lugia` | statue | remap | #c0bfbb (18%) is ΔE 17 from Enamel White: that cluster is shifted at load |
| `statue_jirachi` | statue | remap | #a7a5a1 (24%) is ΔE 15 from River Stone: that cluster is shifted at load |
| `statue_manaphy` | statue | remap | #bab7b4 (24%) is ΔE 20 from Enamel White: that cluster is shifted at load |
| `statue_groudon` | statue | re-texture | painted red all over (#893431, #b44d46) in a family of carved stone; going to River Stone needs carved grain, not a tint |
| `tech_console` | tech | keep | Painted plastic and screens: no wood, metal or stone to match; its one off-palette part (#a8a09c, 16%) is the subject's own color |
| `tech_lava_lamp` | tech | keep | Painted plastic and screens: no wood, metal or stone to match; its one off-palette part (#fec612, 16%) is the subject's own color |
| `tech_pc` | tech | keep | Painted plastic and screens: no wood, metal or stone to match; its one off-palette part (#4a3633, 31%) is the subject's own color |
| `tech_radio` | tech | keep | Painted plastic and screens: no wood, metal or stone to match; its one off-palette part (#ca4f39, 33%) is the subject's own color |
| `tech_speaker` | tech | remap | #d67554 (16%) is ΔE 47 from Hearth Walnut: that cluster is shifted at load |
| `tech_tv` | tech | keep | Painted plastic and screens: no wood, metal or stone to match |
| `toys_ball_pit` | toys | keep | Painted cloth, paper or toy color is the piece; no structural wood over 12% off the palette worth a remap |
| `toys_blocks` | toys | keep | Painted cloth, paper or toy color is the piece; no structural wood over 12% off the palette worth a remap; its one off-palette part (#92451e, 15%) is the subject's own color |
| `toys_kite` | toys | keep | Painted cloth, paper or toy color is the piece; no structural wood over 12% off the palette worth a remap; its one off-palette part (#c7473e, 14%) is the subject's own color |
| `toys_plush` | toys | keep | A likeness or a painted toy: its colors are the thing it depicts; its one off-palette part (#b37219, 18%) is the subject's own color |
| `toys_rocking_horse` | toys | remap | #523630 (13%) is ΔE 52 from Honey Pine: that cluster is shifted at load |
| `toys_train` | toys | remap | #602b1b (15%) is ΔE 48 from Honey Pine: that cluster is shifted at load |
| `trophy_shelf` | trophy | remap | #d99969 (15%) is ΔE 50 from Hearth Walnut: that cluster is shifted at load |
| `trophy_bronze` | trophy | keep | A trophy grade: bronze, silver, gold read as the rank; its one off-palette part (#bf7854, 29%) is the subject's own color |
| `trophy_silver` | trophy | keep | A trophy grade: bronze, silver, gold read as the rank; its one off-palette part (#abb0b7, 16%) is the subject's own color |
| `trophy_gold` | trophy | keep | A trophy grade: bronze, silver, gold read as the rank; its one off-palette part (#c18c57, 21%) is the subject's own color |
| `trophy_diamond` | trophy | keep | A trophy grade: bronze, silver, gold read as the rank; its one off-palette part (#6e635f, 14%) is the subject's own color |
| `trophy_master` | trophy | keep | A trophy grade: bronze, silver, gold read as the rank; its one off-palette part (#bf8746, 22%) is the subject's own color |
| `winter_candy_cane` | winter | keep | A likeness or a painted toy: its colors are the thing it depicts |
| `winter_cocoa` | winter | keep | Food or a forest find: the "wood" the audit reads is crust, honey, cap or fruit; its one off-palette part (#743b2e, 22%) is the subject's own color |
| `winter_pine` | winter | keep | Living plants or glowing crystal: color is the subject; its one off-palette part (#6c4129, 14%) is the subject's own color |
| `winter_present` | winter | keep | A likeness or a painted toy: its colors are the thing it depicts |
| `winter_snowman` | winter | keep | A likeness or a painted toy: its colors are the thing it depicts; its one off-palette part (#c3b3b2, 20%) is the subject's own color |

</details>

## Part 3: five whole-room sets (approved 2026-11-24)

The first round (11, 7, 12, 10 and 12 pieces) was sent back: each set needed
much more to work with, the rooms felt empty and nothing fit together. The
second round, below, kept the five themes and made each a suite that fills a
whole room, and the owner approved all five on 2026-11-24:
**106 pieces in all, 55 existing rows and 51 NEW.** Each set now has

- **a wall run** of pieces built to stand flush, side by side and against the
  wall: one counter line, one bed rail, one bookcase top, one hearth width;
- **wall pieces** above it (shelves, cabinets, curtains or drapes, mirrors,
  pictures);
- **lighting** at two heights (a lamp or lantern and a wall sconce);
- **a hearth piece** where the room has one (the kitchen's chimney hood, the
  study's small fireplace, the parlor's chimney breast, the washroom's water
  heater);
- **table-top decor** that sits on the set's own surfaces;
- **a matching chair for every table** (one row placed as many times as the
  table seats);
- **a rug**, and floor cushions where the room has a low table.

### Owner may add pieces

The owner has said the sets are still not enough and will name what is
missing. Nothing is waiting on that: the sets are approved as they stand and
are built from the tables below. A piece the owner adds later joins its set's
table (and its NEW list) the same way, and the set's completion count is
recomputed at about two thirds of its new size.

### The rules they keep

- **One set per piece is the norm** (owner, 2026-11-24). The five are disjoint
  from each other and from the six sets in `furniture-sets.config.ts`; none
  of them needed a shared piece.
- **3D first** (owner, 2026-11-24): the boards and the changes are for the 3D
  room. A wall row and a flat rug (`rug_round`, `rug_long`, the carpets) draw
  in 3D from their 2D picture, so those rows' sheets are recolored with their
  set as part of the 3D work. Every other 2D sheet follows later.
- **Prices follow `BALANCE.furniturePriceBand`:** decor 50, small 260,
  medium 850, large 2,400 Poké. A crafted row has no Wares price (a piece a
  recipe makes is never rolled, `isCraftGated`); it shows its band's sell
  price. About a third of the NEW rows are crafted, so a set does not hang on
  the shelf alone.
- **Effects** use only the closed vocabulary of `room-effects.config.ts`
  (`ambience`, `mood`, `light`; no set sets `bgm`), and only fill the fields
  the room's wallpaper, floor and carpet leave empty, as today.
- **Height guide:** the art box is the 2D picture's size in px, 16 px to a
  cell; a NEW row's box is the proposal. The 3D model is fitted to the
  footprint and stands as tall as the art says.

### Snug Burrow (`burrow_`): bedroom

![Snug Burrow board](set-burrow.png)

- **Shipped (2026-11-24):** the ten NEW rows, nine models, names in en, es and ja, the `burrow` row at the end of `FURNITURE_SETS` and the Wares catalog flags (`records/handoffs/2026-11-24-furniture-set-burrow.md`). The Wares counter rolls the new pieces once api-time is redeployed on the matching pmd-contracts.
- **Set id and prefix:** `burrow`; new rows are `burrow_…`. Existing rows keep their ids (they are saved in players' rooms).
- **Room:** bedroom. **Pieces:** 22: 4 existing as is, 8 existing after a remap or re-texture, 10 NEW.
- **Materials:** Orchard Oak `#a56240`, Village Linen `#f4e3d0`, Lake Blue `#457bbc`, Lantern Brass `#ebb061`.
- **How it fits together:** rounded "burrow arch" tops on every case piece, Lake Blue quilting with Village Linen piping, and one brass knob style. The bed, its two nightstands and the foot bench share the bed frame's 14 px rail height, so they read as one bed wall; the headboard shelf hangs at the headboard's top line.
- **Complete with:** **15 of 22** distinct members placed (about two thirds). Its existing rows alone number 12, so it ships with its NEW rows: the existing ones cannot complete it.
- **`RoomEffects`:** `{ mood: 'restful', light: 'moonlit' }`: the residents doze where they stand, under a cool moonlit tint.
- **Collecting it with two daily set slots:** after crafting the set's 13 crafted members (recipes known), the 2 Wares pieces a player still needs are all on the shelf after a median of **5 days** (worst 19).

| # | Group | Piece | Row | Status | Footprint (cells) | Art box, px (height guide) | Layer | Source and price | Look, or the change to the existing row |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Sleep | Bed | `bed_double` | existing, remapped | 2×2 | 32×45 (≈2.8 cells tall) | object | Wares, large band (2,400 Poké); on the shelf 13 days in 365 | frame #794031 → Orchard Oak; the blanket is already Lake Blue (its source) |
| 2 | Sleep | Nightstand (a pair) | `burrow_nightstand` | **NEW** | 1×1 | 16×18 (≈1.1 cells tall) | object | Wares, small band (260 Poké) | Orchard Oak arch-topped box at the bed rail's height, one drawer, a brass knob, a linen runner. Placed either side of the bed, flush against it |
| 3 | Sleep | Foot bench | `burrow_bed_bench` | **NEW** | 2×1 | 32×14 (≈0.9 cells tall) | object | craft: Sewing Machine, medium band (sells 210) | quilted Lake Blue seat on an Orchard Oak frame, exactly the bed's width, sits flush at its foot |
| 4 | Sleep | Headboard shelf | `burrow_headboard_shelf` | **NEW** | 2×1 | 32×12 (≈0.8 cells tall) | wall | Wares, small band (260 Poké) | arched Orchard Oak wall shelf the bed's width, hung over the headboard; holds a few books and a jar |
| 5 | Storage | Wardrobe | `wardrobe_closet` | existing, re-textured | 2×1 | 32×40 (≈2.5 cells tall) | object | Wares, large band (2,400 Poké); on the shelf 10 days in 365 | re-texture: pink-cast grain (#d6967f) baked into the panels → Orchard Oak |
| 6 | Storage | Dresser | `dresser` | existing, remapped | 2×1 | 32×25 (≈1.6 cells tall) | object | Wares, large band (2,400 Poké); on the shelf 12 days in 365 | body #9b5637 and #793e27 → Orchard Oak; handles → Lantern Brass |
| 7 | Storage | Bookshelf | `bookshelf` | existing, remapped | 1×1 | 17×33 (≈2.1 cells tall) | object | craft: Crafting Table, medium band (sells 210) | #a05124 (80%) → Orchard Oak; the book spines stay |
| 8 | Storage | Peg rail | `burrow_peg_rail` | **NEW** | 2×1 | 32×12 (≈0.8 cells tall) | wall | craft: Crafting Table, small band (sells 65) | Orchard Oak rail with four brass pegs, a scarf and a satchel hung on it; goes flush beside the wardrobe |
| 9 | Sit | Armchair | `chair_soft` | existing, remapped | 1×1 | 16×18 (≈1.1 cells tall) | object | craft: Sewing Machine, medium band (sells 210) | upholstery #876797 (purple) → Lake Blue; legs #714430 → Orchard Oak |
| 10 | Sit | Table | `table` | existing, remapped | 2×2 | 32×32 (≈2.0 cells tall) | object | Wares, medium band (850 Poké); on the shelf 33 days in 365 | one cluster, #b1460f (100%) → Orchard Oak |
| 11 | Sit | Table chair (a pair) | `burrow_chair` | **NEW** | 1×1 | 16×22 (≈1.4 cells tall) | object | Wares, small band (260 Poké) | arch-backed Orchard Oak chair with a Lake Blue quilted seat pad: the table's matching chair |
| 12 | Sit | Floor cushion | `burrow_floor_cushion` | **NEW** | 1×1 | 16×8 (≈0.5 cells tall) | rug | craft: Sewing Machine, small band (sells 65) | round Lake Blue quilted cushion with linen piping, for the rug |
| 13 | Light | Bedside lamp | `lamp` | existing, remapped | 1×1 | 16×20 (≈1.2 cells tall) | object | craft: Crafting Table, small band (sells 65) | base #b75012 → Orchard Oak; shade #fedf93 → Village Linen |
| 14 | Light | Wall sconce | `burrow_wall_sconce` | **NEW** | 1×1 | 16×16 (≈1.0 cells tall) | wall | Wares, small band (260 Poké) | brass arm with a small Village Linen shade; warm pool at dusk (an emissive row) |
| 15 | Floor | Round rug | `rug_round` | existing, as is | 2×2 | 32×24 (≈1.5 cells tall) | rug | craft: Loom, small band (sells 65) | 2D rug, no 3D model; as is |
| 16 | Wall | Window | `window` | existing, as is | 2×1 | 32×24 (≈1.5 cells tall) | wall | craft: Crafting Table, medium band (sells 210) | 2D wall row, no 3D model; as is |
| 17 | Wall | Curtains | `burrow_curtains` | **NEW** | 2×1 | 32×26 (≈1.6 cells tall) | wall | craft: Loom, small band (sells 65) | Village Linen curtains with Lake Blue tiebacks on a brass rod, drawn to frame the window's 2-cell width exactly |
| 18 | Wall | Small painting | `painting_small` | existing, as is | 1×1 | 16×16 (≈1.0 cells tall) | wall | craft: Crafting Table, small band (sells 65) | 2D wall row, no 3D model; as is |
| 19 | Decor | Bedside clock | `burrow_bedside_clock` | **NEW** | 1×1 | 16×10 (≈0.6 cells tall) | surface | Wares, small band (260 Poké) | round brass alarm clock with two bells, for a nightstand |
| 20 | Decor | Book stack | `burrow_book_stack` | **NEW** | 1×1 | 16×10 (≈0.6 cells tall) | surface | craft: Crafting Table, decor band (sells 12) | three books in Lake Blue, Berry Red and linen, a brass bookmark |
| 21 | Decor | Flower vase | `bouquet_vase` | existing, as is | 1×1 | 16×16 (≈1.0 cells tall) | surface | craft: Crafting Table, small band (sells 65) | as is: flowers |
| 22 | Plant | Tall plant | `plant_tall` | existing, remapped | 1×2 | 16×22 (≈1.4 cells tall) | object | craft: Potter's Wheel, medium band (sells 210) | pot #774529 → Terracotta; leaves stay |

**Image prompt** (for a painted version, if the owner wants one made):

> Storybook diorama of a fully furnished cozy bedroom inside a hillside burrow home in a world of friendly creatures, three-quarter top-down view like a toy model on a table, soft rounded hand-made shapes, matte clay-and-wood finish, cool moonlight through one window and warm lamplight inside. Against the back wall: a double bed with an arched headboard, a Lake Blue (#457bbc) quilted blanket and Village Linen (#f4e3d0) pillows, a matching arch-topped nightstand on each side (a brass alarm clock on one, a stack of books on the other), an arched wall shelf over the headboard, a quilted blue bench at the foot of the bed, a tall two-door wardrobe with a peg rail beside it, a three-drawer dresser with a small bouquet, a narrow bookshelf, a tall potted plant in a terracotta (#ba6137) pot, a linen-shaded table lamp, a brass wall sconce. On the wall: a window framed by linen curtains with blue tiebacks, a small framed painting. In front: a round woven rug, a low table with two arch-backed chairs with blue seat pads, a blue armchair, a round floor cushion. Every wooden piece is the same mid-brown orchard oak (#a56240) with the same rounded arch motif; every knob, rod and lamp foot is brass (#ebb061). No characters, no text, no logos, no brand or franchise designs.

### Hearthside Kitchen (`hearth_`): kitchen

![Hearthside Kitchen board](set-hearth.png)

- **Shipped (2026-11-24, #4838):** the fourteen NEW rows, thirteen models, names, the `hearth` set row and the Wares catalog flags (`records/handoffs/2026-11-24-furniture-set-hearth.md`).
- **Set id and prefix:** `hearth`; new rows are `hearth_…`. Existing rows keep their ids (they are saved in players' rooms).
- **Room:** kitchen. **Pieces:** 22: 3 existing as is, 5 existing after a remap or re-texture, 14 NEW.
- **Materials:** Orchard Oak `#a56240`, Honey Pine `#d49d66`, Kettle Black `#2c2829`, Enamel White `#f0eeec`, River Stone `#857d77`, Lantern Brass `#ebb061`, Meadow Green `#3f6548`.
- **How it fits together:** one counter run: every base module (counter, sink, drawers, corner, work table) is 21 px tall with a River Stone top on the same line, so any order of them reads as one counter; the wall cabinet and pot rack hang on one line above it; Meadow Green gingham behind every glass and under every sink.
- **Complete with:** **15 of 22** distinct members placed (about two thirds). Its existing rows alone number 8, so it ships with its NEW rows: the existing ones cannot complete it.
- **`RoomEffects`:** `{ light: 'dawn', mood: 'cosy' }`: a warm morning tint, and the residents settle and linger.
- **Collecting it with two daily set slots:** after crafting the set's 8 crafted members (recipes known), the 7 Wares pieces a player still needs are all on the shelf after a median of **13 days** (worst 52).

| # | Group | Piece | Row | Status | Footprint (cells) | Art box, px (height guide) | Layer | Source and price | Look, or the change to the existing row |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Hearth | Stove | `stove` | existing, remapped | 2×1 | 32×32 (≈2.0 cells tall) | object | Wares, large band (2,400 Poké); on the shelf 18 days in 365 | already Kettle Black (its source); the gray trim #4b464b → Kettle Black |
| 2 | Hearth | Chimney hood | `hearth_chimney_hood` | **NEW** | 2×1 | 32×34 (≈2.1 cells tall) | wall | Wares, medium band (850 Poké) | River Stone hood and flue the stove's width, with an Orchard Oak mantel shelf; hangs flush over the stove |
| 3 | Hearth | Log pile | `logs_small` | existing, remapped | 1×1 | 16×16 (≈1.0 cells tall) | object | Wares, small band (260 Poké); on the shelf 45 days in 365 | bark #7c3d2c and #b2623c → Orchard Oak; cut ends stay |
| 4 | Counter run | Counter | `kitchen_counter` | existing, as is | 2×1 | 32×21 (≈1.3 cells tall) | object | Wares, medium band (850 Poké); on the shelf 18 days in 365 | as is: #93543b is ΔE 8 from Orchard Oak; it already carries a pot and a board on top |
| 5 | Counter run | Sink | `hearth_sink` | **NEW** | 2×1 | 32×24 (≈1.5 cells tall) | object | Wares, medium band (850 Poké) | Orchard Oak base at the counter line, River Stone basin, Lantern Brass hand pump, Meadow Green curtain under it |
| 6 | Counter run | Drawer module | `hearth_counter_drawers` | **NEW** | 1×1 | 16×21 (≈1.3 cells tall) | object | Wares, small band (260 Poké) | one-cell Orchard Oak base of three drawers with brass pulls and a River Stone top: fills any gap in the run |
| 7 | Counter run | Corner module | `hearth_counter_corner` | **NEW** | 1×1 | 16×21 (≈1.3 cells tall) | object | Wares, small band (260 Poké) | one-cell base that turns the run at a wall corner, open shelf of Enamel White bowls |
| 8 | Counter run | Work table | `hearth_work_table` | **NEW** | 2×1 | 32×21 (≈1.3 cells tall) | object | craft: Crafting Table, medium band (sells 210) | Honey Pine butcher-block island at the counter line, a shelf of crocks under it |
| 9 | Counter run | Counter stool | `rustic_stool` | existing, remapped | 1×1 | 16×18 (≈1.1 cells tall) | object | craft: Crafting Table, small band (sells 65) | #a05b38, #7d442e → Orchard Oak |
| 10 | Storage | Cupboard | `hearth_cupboard` | **NEW** | 1×1 | 16×34 (≈2.1 cells tall) | object | Wares, medium band (850 Poké) | tall Orchard Oak dresser-cupboard: glazed top doors showing Enamel White plates, Meadow Green cloth behind the lower doors, brass latches |
| 11 | Storage | Wall cabinet | `hearth_wall_cabinet` | **NEW** | 2×1 | 32×16 (≈1.0 cells tall) | wall | Wares, small band (260 Poké) | Orchard Oak upper cabinet with two glazed doors, hung on the run's upper line |
| 12 | Storage | Spice shelf | `hearth_spice_shelf` | **NEW** | 1×1 | 16×14 (≈0.9 cells tall) | wall | craft: Crafting Table, small band (sells 65) | Honey Pine shelf of six stoppered jars |
| 13 | Storage | Pot rack | `hearth_pot_rack` | **NEW** | 2×1 | 32×14 (≈0.9 cells tall) | wall | craft: Anvil, small band (sells 65) | Kettle Black rail with brass pans and a ladle |
| 14 | Eat | Dining table | `dining_table` | existing, remapped | 2×1 | 32×19 (≈1.2 cells tall) | object | Wares, medium band (850 Poké); on the shelf 23 days in 365 | #884328, #69321f → Orchard Oak; the cloth #fde9ca → Village Linen |
| 15 | Eat | Kitchen chair (a pair or more) | `hearth_chair` | **NEW** | 1×1 | 16×22 (≈1.4 cells tall) | object | Wares, small band (260 Poké) | Orchard Oak ladder-back chair with a Meadow Green gingham pad: the dining table's matching chair |
| 16 | Light | Hanging lamp | `hearth_hanging_lamp` | **NEW** | 1×1 | 16×18 (≈1.1 cells tall) | wall | Wares, small band (260 Poké) | brass oil lamp on a wall bracket, a glass chimney; warm pool at dusk |
| 17 | Floor | Rag rug | `hearth_rag_rug` | **NEW** | 3×1 | 48×14 (≈0.9 cells tall) | rug | craft: Loom, small band (sells 65) | braided Meadow Green and linen oval runner for the work aisle |
| 18 | Wall | Wall clock | `clock` | existing, as is | 1×1 | 16×16 (≈1.0 cells tall) | wall | craft: Crafting Table, medium band (sells 210) | 2D wall row, no 3D model; as is |
| 19 | Decor | Cutting board | `hearth_cutting_board` | **NEW** | 1×1 | 16×8 (≈0.5 cells tall) | surface | craft: Crafting Table, small band (sells 65) | Honey Pine end-grain board with a loaf and a knife |
| 20 | Decor | Crock set | `hearth_crock_set` | **NEW** | 1×1 | 16×12 (≈0.8 cells tall) | surface | craft: Potter's Wheel, decor band (sells 12) | three River Stone crocks with Orchard Oak lids |
| 21 | Decor | Tea set | `teaset` | existing, remapped | 1×1 | 16×16 (≈1.0 cells tall) | surface | Wares, small band (260 Poké); on the shelf 35 days in 365 | tray #673722, #904f2c → Orchard Oak; the glazed pot #b29684 → Village Linen |
| 22 | Plant | Windowsill pot | `flowerpot_white` | existing, as is | 1×1 | 16×16 (≈1.0 cells tall) | object | Wares, small band (260 Poké); on the shelf 37 days in 365 | as is: flowers |

**Image prompt** (for a painted version, if the owner wants one made):

> Storybook diorama of a fully furnished village kitchen, three-quarter top-down view like a toy model, soft rounded hand-made shapes, matte finish, warm morning light. Along the back wall, one continuous counter run at a single height with gray river-stone tops (#857d77): a two-door counter, a drawer module, a sink cabinet with a stone basin, a brass hand pump (#ebb061) and a Meadow Green (#3f6548) gingham curtain, and a corner module of white bowls; a squat black cast-iron stove (#2c2829) under a river-stone chimney hood with an oak mantel shelf, a small log pile beside it; a tall oak cupboard with glass doors showing white enamel plates (#f0eeec). Above the counter: a glazed oak wall cabinet, a black rail of hanging brass pans, a small pine spice shelf, a brass hanging oil lamp, a round wall clock. In the middle: a pale pine (#d49d66) butcher-block work table at counter height with a cutting board and a loaf, two oak stools, a braided green and cream oval rug. In front: a dining table with a cream runner, a tea set, two oak ladder-back chairs with green gingham pads. A white flowerpot on the sill. All cabinet wood is one orchard oak (#a56240). No characters, no text, no logos, no brand or franchise designs.

### Chartroom Study (`chart_`): study

![Chartroom Study board](set-chart.png)

- **Set id and prefix:** `chart`; new rows are `chart_…`. Existing rows keep their ids (they are saved in players' rooms).
- **Room:** study. **Pieces:** 20: 4 existing as is, 8 existing after a remap or re-texture, 8 NEW.
- **Materials:** Hearth Walnut `#513126`, Lantern Brass `#ebb061`, Berry Red `#972627`, Village Linen `#f4e3d0`.
- **How it fits together:** Hearth Walnut with brass corner caps on every case and table, a compass-rose inlay (rug, map table, map chest), Berry Red leather seats. The wide bookcase and its corner case share a 26 px top line and fill a whole wall end to end.
- **Complete with:** **14 of 20** distinct members placed (about two thirds). Its existing rows alone number 12, so it ships with its NEW rows: the existing ones cannot complete it.
- **`RoomEffects`:** `{ mood: 'solemn', light: 'candle' }`: a candlelit tint, and the residents keep still and quiet, as over a map.
- **Collecting it with two daily set slots:** after crafting the set's 7 crafted members (recipes known), the 7 Wares pieces a player still needs are all on the shelf after a median of **13 days** (worst 26).

| # | Group | Piece | Row | Status | Footprint (cells) | Art box, px (height guide) | Layer | Source and price | Look, or the change to the existing row |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Work | Desk | `extra_desk_writing` | existing, remapped | 1×1 | 16×18 (≈1.1 cells tall) | object | Wares, medium band (850 Poké); on the shelf 18 days in 365 | top #2e2c28 → Hearth Walnut; body #7a562e → Hearth Walnut |
| 2 | Work | Captain's chair (desk and table) | `chart_captain_chair` | **NEW** | 1×1 | 16×20 (≈1.2 cells tall) | object | Wares, medium band (850 Poké) | Hearth Walnut captain's chair, round back, Berry Red seat pad, a row of brass studs: matches the desk and the map table |
| 3 | Work | Map table | `chart_map_table` | **NEW** | 2×2 | 32×22 (≈1.4 cells tall) | object | Wares, large band (2,400 Poké) | Hearth Walnut trestle table with a compass-rose inlay, a Village Linen map spread on it, a brass weight on each corner |
| 4 | Work | Map chest | `chart_map_chest` | **NEW** | 2×1 | 32×18 (≈1.1 cells tall) | object | Wares, medium band (850 Poké) | low Hearth Walnut flat-file chest of five wide drawers with brass label plates; sits flush under a wall chart |
| 5 | Books | Wide bookcase | `bookcase_wide` | existing, remapped | 2×1 | 32×26 (≈1.6 cells tall) | object | Wares, large band (2,400 Poké); on the shelf 10 days in 365 | #804e3a → Hearth Walnut (its #4e352b already is) |
| 6 | Books | Corner bookcase | `chart_bookcase_corner` | **NEW** | 1×1 | 16×26 (≈1.6 cells tall) | object | Wares, medium band (850 Poké) | quarter-round Hearth Walnut case at the wide bookcase's height, so the two close a wall corner |
| 7 | Books | Scroll basket | `explorer_scrolls` | existing, remapped | 1×1 | 16×20 (≈1.2 cells tall) | object | Wares, small band (260 Poké); on the shelf 35 days in 365 | basket #98643d → Honey Pine; paper → Village Linen |
| 8 | Instruments | Globe | `explorer_globe` | existing, remapped | 1×1 | 16×22 (≈1.4 cells tall) | object | craft: Crafting Table, small band (sells 65) | stand #5f3b22, #95592e → Hearth Walnut; the globe stays |
| 9 | Instruments | Compass | `explorer_compass` | existing, remapped | 1×1 | 16×24 (≈1.5 cells tall) | object | craft: Anvil, medium band (sells 210) | case #e4c799 → Lantern Brass; wood #986938 → Hearth Walnut |
| 10 | Instruments | Grandfather clock | `extra_grandfather_clock_2` | existing, remapped | 1×1 | 16×20 (≈1.2 cells tall) | object | Wares, medium band (850 Poké); on the shelf 19 days in 365 | #a6643f, #874c31 → Hearth Walnut |
| 11 | Hearth | Small fireplace | `extra_fireplace_small` | existing, remapped | 1×1 | 16×18 (≈1.1 cells tall) | object | Wares, medium band (850 Poké); on the shelf 15 days in 365 | mantel #985f3f, #5e4239 → Hearth Walnut; stones #a58c7f, #705a52 → River Stone |
| 12 | Light | Desk lamp | `glass_lamp` | existing, remapped | 1×1 | 16×20 (≈1.2 cells tall) | object | craft: Crafting Table, small band (sells 65) | foot #613728 → Hearth Walnut; glass stays |
| 13 | Light | Ship's lantern | `chart_ship_lantern` | **NEW** | 1×1 | 16×18 (≈1.1 cells tall) | wall | Wares, small band (260 Poké) | brass ship's lantern on a Hearth Walnut bracket; warm pool at dusk |
| 14 | Floor | Compass rug | `chart_compass_rug` | **NEW** | 3×2 | 48×32 (≈2.0 cells tall) | rug | craft: Loom, small band (sells 65) | Berry Red rug with a Village Linen compass rose and a brass-thread border |
| 15 | Wall | Treasure map | `explorer_map` | existing, as is | 1×1 | 16×16 (≈1.0 cells tall) | wall | craft: Crafting Table, small band (sells 65) | 2D wall row, no 3D model; as is |
| 16 | Wall | Wanted poster | `explorer_poster` | existing, as is | 1×1 | 16×20 (≈1.2 cells tall) | wall | Wares, small band (260 Poké); on the shelf 30 days in 365 | 2D wall row, no 3D model; as is |
| 17 | Wall | Star chart | `wall_star_chart` | existing, as is | 1×1 | 16×18 (≈1.1 cells tall) | wall | Wares, small band (260 Poké); on the shelf 19 days in 365 | 2D wall row, no 3D model; as is |
| 18 | Decor | Spyglass | `chart_spyglass` | **NEW** | 1×1 | 16×10 (≈0.6 cells tall) | surface | craft: Anvil, small band (sells 65) | brass spyglass on a Hearth Walnut cradle |
| 19 | Decor | Inkstand | `chart_inkstand` | **NEW** | 1×1 | 16×10 (≈0.6 cells tall) | surface | craft: Crafting Table, decor band (sells 12) | walnut tray, a brass inkwell and a quill, a folded linen letter |
| 20 | Plant | Succulent | `extra_succulent` | existing, as is | 1×1 | 16×20 (≈1.2 cells tall) | object | Wares, small band (260 Poké); on the shelf 42 days in 365 | as is: a living plant |

**Image prompt** (for a painted version, if the owner wants one made):

> Storybook diorama of an explorer team's fully furnished map room and study, three-quarter top-down view like a toy model, soft rounded hand-made shapes, matte finish, warm candlelit glow. Along the back wall: a wide dark walnut (#513126) bookcase and a quarter-round corner bookcase at the same height, both full of books, a small stone fireplace with a walnut mantel and a stone chimney, a walnut grandfather clock, a low walnut map chest of wide drawers with brass label plates and a brass spyglass on it, a small writing desk with an inkstand and a matching round-backed captain's chair with a deep red seat pad (#972627). On the walls: two brass ship's lanterns (#ebb061), a framed treasure map, a wanted poster, a dark blue star chart. In front: a 2x2 walnut trestle map table with a compass-rose inlay, a cream parchment map (#f4e3d0) and brass corner weights, two more captain's chairs, a deep red rug with a cream compass rose and a brass-thread border, a desk globe, a brass compass on a stand, a basket of rolled scrolls, a glass oil lamp, a small succulent. All wood is the same dark walnut with brass corner caps. No characters, no text, no logos, no brand or franchise designs.

### Brookstone Washroom (`brook_`): bathroom

![Brookstone Washroom board](set-brook.png)

- **Set id and prefix:** `brook`; new rows are `brook_…`. Existing rows keep their ids (they are saved in players' rooms).
- **Room:** bathroom. **Pieces:** 20: 6 existing as is, 4 existing after a remap or re-texture, 10 NEW.
- **Materials:** River Stone `#857d77`, Enamel White `#f0eeec`, Honey Pine `#d49d66`, Meadow Green `#3f6548`, Lantern Brass `#ebb061`.
- **How it fits together:** Honey Pine slats over River Stone feet, brass taps and rails, Enamel White fixtures. The tub screen is the tub's length, the linen cupboard stands at the sink cabinet's depth beside it, and the wall shelf hangs on the mirror's top line.
- **Complete with:** **14 of 20** distinct members placed (about two thirds). Its existing rows alone number 10, so it ships with its NEW rows: the existing ones cannot complete it.
- **`RoomEffects`:** `{ ambience: 'sparkles', mood: 'restful' }`: sparkles drift like soap bubbles, and the residents rest.
- **Collecting it with two daily set slots:** after crafting the set's 6 crafted members (recipes known), the 8 Wares pieces a player still needs are all on the shelf after a median of **17 days** (worst 60).

| # | Group | Piece | Row | Status | Footprint (cells) | Art box, px (height guide) | Layer | Source and price | Look, or the change to the existing row |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Bathe | Tub | `bathtub` | existing, remapped | 2×1 | 32×18 (≈1.1 cells tall) | object | Wares, large band (2,400 Poké); on the shelf 15 days in 365 | gray #a7a4a0 → Enamel White; feet #a88251 → Lantern Brass |
| 2 | Bathe | Tub screen | `brook_tub_screen` | **NEW** | 2×1 | 32×26 (≈1.6 cells tall) | object | Wares, medium band (850 Poké) | three-panel Honey Pine slatted screen the tub's length, stands flush behind it |
| 3 | Bathe | Water heater | `brook_water_heater` | **NEW** | 1×1 | 16×30 (≈1.9 cells tall) | object | Wares, medium band (850 Poké) | the washroom's hearth: a Kettle Black firebox under a brass boiler, a flue pipe up the wall; warm pool at dusk |
| 4 | Bathe | Stone stool | `brook_stone_stool` | **NEW** | 1×1 | 16×12 (≈0.8 cells tall) | object | craft: Potter's Wheel, small band (sells 65) | River Stone stool beside the tub, a folded linen towel on it |
| 5 | Wash | Sink | `bath_sink` | existing, remapped | 1×1 | 16×20 (≈1.2 cells tall) | object | Wares, medium band (850 Poké); on the shelf 23 days in 365 | cabinet #492d26, #864f34 → Honey Pine; basin stays Enamel White |
| 6 | Wash | Toilet | `bath_toilet` | existing, remapped | 1×1 | 16×22 (≈1.4 cells tall) | object | Wares, medium band (850 Poké); on the shelf 8 days in 365 | gray #bfb9bc → Enamel White |
| 7 | Wash | Linen cupboard | `brook_linen_cupboard` | **NEW** | 1×1 | 16×30 (≈1.9 cells tall) | object | Wares, medium band (850 Poké) | tall Honey Pine cupboard of folded linen towels, slatted doors, brass knobs |
| 8 | Sit | Bench | `brook_bench` | **NEW** | 2×1 | 32×14 (≈0.9 cells tall) | object | Wares, medium band (850 Poké) | low Honey Pine slatted bench on River Stone feet, a folded linen towel at one end |
| 9 | Wall | Mirror | `wall_mirror` | existing, as is | 1×1 | 16×22 (≈1.4 cells tall) | wall | Wares, medium band (850 Poké); on the shelf 17 days in 365 | 2D wall row, no 3D model; as is |
| 10 | Wall | Towel rack | `bath_towel_rack` | existing, as is | 1×1 | 16×12 (≈0.8 cells tall) | wall | Wares, small band (260 Poké); on the shelf 35 days in 365 | 2D wall row, no 3D model; as is |
| 11 | Wall | Wall shelf | `brook_wall_shelf` | **NEW** | 2×1 | 32×12 (≈0.8 cells tall) | wall | craft: Crafting Table, small band (sells 65) | Honey Pine shelf of soap jars and a sponge |
| 12 | Wall | Frosted window | `brook_frosted_window` | **NEW** | 1×1 | 16×18 (≈1.1 cells tall) | wall | Wares, small band (260 Poké) | round frosted window in a pine frame |
| 13 | Wall | Leafy wreath | `wall_wreath` | existing, as is | 1×1 | 16×18 (≈1.1 cells tall) | wall | Wares, small band (260 Poké); on the shelf 30 days in 365 | 2D wall row, no 3D model; as is |
| 14 | Light | Sconce | `brook_sconce` | **NEW** | 1×1 | 16×16 (≈1.0 cells tall) | wall | Wares, small band (260 Poké) | brass arm with a frosted globe; steady glow at dusk |
| 15 | Floor | Bath mat | `brook_bath_mat` | **NEW** | 2×1 | 32×16 (≈1.0 cells tall) | rug | craft: Loom, small band (sells 65) | Meadow Green looped mat, a linen stripe at each end |
| 16 | Floor | Tidepool mat | `carpet_tidepool` | existing, as is | 3×3 | 48×48 (≈3.0 cells tall) | rug | Wares, medium band (850 Poké); on the shelf 8 days in 365 | 2D carpet, no 3D model; as is. It carries its own effects (restful, moonlit), which win the fields they name |
| 17 | Decor | Soap dish | `brook_soap_dish` | **NEW** | 1×1 | 16×8 (≈0.5 cells tall) | surface | craft: Potter's Wheel, decor band (sells 12) | River Stone dish, a bar of soap and a scrubbing brush |
| 18 | Decor | Rubber duck | `bath_rubber_duck` | existing, as is | 1×1 | 16×16 (≈1.0 cells tall) | object | Wares, small band (260 Poké); on the shelf 26 days in 365 | as is: a toy |
| 19 | Decor | Laundry basket | `woven_basket` | existing, remapped | 1×1 | 16×16 (≈1.0 cells tall) | object | craft: Crafting Table, decor band (sells 12) | weave #d8995a, #b97a40 → Honey Pine |
| 20 | Plant | Leafy plant | `plant_leafy` | existing, as is | 1×1 | 16×20 (≈1.2 cells tall) | object | craft: Potter's Wheel, small band (sells 65) | as is: a living plant |

**Image prompt** (for a painted version, if the owner wants one made):

> Storybook diorama of a fully furnished washroom in a riverside village house, three-quarter top-down view like a toy model, soft rounded hand-made shapes, matte finish, soft daylight with drifting soap bubbles. Along the back wall: a white enamel clawfoot tub (#f0eeec) on brass feet (#ebb061) with a three-panel honey pine (#d49d66) slatted screen behind it, a small water heater with a black firebox (#2c2829), a brass boiler and a flue pipe up the wall, a river-stone (#857d77) stool with a folded towel, a pine sink cabinet with a white basin and a soap dish, a tall pine linen cupboard of folded towels, a white toilet, a leafy plant in a terracotta pot (#ba6137). On the walls: a round frosted window in a pine frame, two leafy wreaths, an oval brass mirror between two frosted-globe brass sconces, a pine shelf of soap jars, a brass towel rail with a cream towel (#f4e3d0). On the floor: a blue tide-pool mat with a yellow rubber duck, a green looped bath mat (#3f6548), a low pine bench on stone feet, a woven pine laundry basket, a second stone stool. Every wooden piece is the same honey pine. No characters, no text, no logos, no brand or franchise designs.

### Emberglow Parlor (`ember_`): living room

![Emberglow Parlor board](set-ember.png)

- **Set id and prefix:** `ember`; new rows are `ember_…`. Existing rows keep their ids (they are saved in players' rooms).
- **Room:** living room. **Pieces:** 22: 6 existing as is, 7 existing after a remap or re-texture, 9 NEW.
- **Materials:** Hearth Walnut `#513126`, Berry Red `#972627`, River Stone `#857d77`, Lantern Brass `#ebb061`, Village Linen `#f4e3d0`.
- **How it fits together:** Berry Red tufted upholstery with brass studs, Hearth Walnut legs and frames, a River Stone hearth whose chimney breast rises flush from the fireplace. The side tables stand at the sofa arm's height, and the piano bench at the keyboard's.
- **Complete with:** **15 of 22** distinct members placed (about two thirds). Its existing rows alone number 13, so it ships with its NEW rows: the existing ones cannot complete it.
- **`RoomEffects`:** `{ light: 'candle', mood: 'cosy' }`: a warm candle tint, and the residents settle and linger.
- **Collecting it with two daily set slots:** after crafting the set's 9 crafted members (recipes known), the 6 Wares pieces a player still needs are all on the shelf after a median of **14 days** (worst 28).

| # | Group | Piece | Row | Status | Footprint (cells) | Art box, px (height guide) | Layer | Source and price | Look, or the change to the existing row |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Hearth | Fireplace | `fireplace` | existing, remapped | 2×1 | 32×16 (≈1.0 cells tall) | object | Wares, large band (2,400 Poké); on the shelf 14 days in 365 | brick #75625e → River Stone; mantel #9d634d → Hearth Walnut |
| 2 | Hearth | Chimney breast | `ember_chimney_breast` | **NEW** | 2×1 | 32×40 (≈2.5 cells tall) | wall | Wares, medium band (850 Poké) | River Stone chimney breast the fireplace's width, rising flush above its mantel to the ceiling |
| 3 | Hearth | Fire tools | `extra_fireplace_tools` | existing, remapped | 1×1 | 16×24 (≈1.5 cells tall) | object | craft: Anvil, small band (sells 65) | iron #282828 is Kettle Black already; the gray #454342 → Kettle Black |
| 4 | Hearth | Log hoop | `ember_log_hoop` | **NEW** | 1×1 | 16×18 (≈1.1 cells tall) | object | craft: Anvil, small band (sells 65) | brass hoop stand holding split logs |
| 5 | Sit | Sofa | `sofa_cozy` | existing, remapped | 2×1 | 32×16 (≈1.0 cells tall) | object | Wares, large band (2,400 Poké); on the shelf 11 days in 365 | cushions #d3392f, #e16454 → Berry Red (its #972627 is the source) |
| 6 | Sit | Armchair (a pair) | `extra_armchair_leather` | existing, remapped | 1×1 | 16×18 (≈1.1 cells tall) | object | Wares, medium band (850 Poké); on the shelf 23 days in 365 | floral cloth #bc4633 and its pattern → Berry Red; legs → Hearth Walnut. Its render is cloth, not leather: the label wants a look too |
| 7 | Sit | Side table | `ember_side_table` | **NEW** | 1×1 | 16×14 (≈0.9 cells tall) | object | Wares, small band (260 Poké) | round Hearth Walnut table at the sofa arm's height, brass rim |
| 8 | Sit | Low table | `kotatsu` | existing, re-textured | 2×1 | 32×20 (≈1.2 cells tall) | object | Wares, medium band (850 Poké); on the shelf 13 days in 365 | re-texture: table → Hearth Walnut, quilt → Berry Red (one hue band today) |
| 9 | Sit | Floor cushion | `ember_floor_cushion` | **NEW** | 1×1 | 16×8 (≈0.5 cells tall) | rug | craft: Sewing Machine, small band (sells 65) | square Berry Red tufted cushion with brass buttons: the low table's matching seat |
| 10 | Music | Piano | `piano_upright` | existing, as is | 2×1 | 32×28 (≈1.8 cells tall) | object | Wares, large band (2,400 Poké); on the shelf 8 days in 365 | as is: the source of Hearth Walnut |
| 11 | Music | Piano bench | `ember_piano_bench` | **NEW** | 2×1 | 32×12 (≈0.8 cells tall) | object | Wares, small band (260 Poké) | Hearth Walnut bench with a Berry Red tufted top, the piano's keyboard width |
| 12 | Time | Grandfather clock | `extra_grandfather_clock` | existing, remapped | 1×1 | 16×26 (≈1.6 cells tall) | object | Wares, medium band (850 Poké); on the shelf 21 days in 365 | #a75837, #804636 → Hearth Walnut; face stays |
| 13 | Light | Floor lamp | `ember_floor_lamp` | **NEW** | 1×1 | 16×30 (≈1.9 cells tall) | object | Wares, medium band (850 Poké) | Lantern Brass stem on a Hearth Walnut foot, a pleated Village Linen shade |
| 14 | Light | Candle sconce | `ember_sconce` | **NEW** | 1×1 | 16×16 (≈1.0 cells tall) | wall | Wares, small band (260 Poké) | brass two-candle sconce; flickers at dusk |
| 15 | Floor | Long rug | `rug_long` | existing, as is | 3×1 | 48×14 (≈0.9 cells tall) | rug | craft: Loom, small band (sells 65) | 2D rug, no 3D model; as is |
| 16 | Wall | Large painting | `painting_large` | existing, as is | 2×1 | 32×22 (≈1.4 cells tall) | wall | craft: Crafting Table, medium band (sells 210) | 2D wall row, no 3D model; as is |
| 17 | Wall | Gold mirror | `extra_mirror_gold` | existing, as is | 1×1 | 16×20 (≈1.2 cells tall) | wall | Wares, medium band (850 Poké); on the shelf 16 days in 365 | 2D wall row, no 3D model; as is |
| 18 | Wall | Drapes | `ember_drapes` | **NEW** | 2×1 | 32×30 (≈1.9 cells tall) | wall | craft: Loom, small band (sells 65) | Berry Red velvet drapes on a brass rod with linen sheers |
| 19 | Decor | Candle | `candle` | existing, remapped | 1×1 | 16×18 (≈1.1 cells tall) | surface | craft: Anvil, small band (sells 65) | holder #9f6632 → Lantern Brass; wax stays |
| 20 | Decor | Vase | `vase` | existing, as is | 1×1 | 16×20 (≈1.2 cells tall) | surface | craft: Potter's Wheel, small band (sells 65) | as is: porcelain, blue on white |
| 21 | Decor | Photo frames | `ember_photo_frames` | **NEW** | 1×1 | 16×10 (≈0.6 cells tall) | surface | craft: Crafting Table, decor band (sells 12) | three small brass frames of team photos |
| 22 | Plant | Pink flowerpot | `flowerpot_pink` | existing, as is | 1×1 | 16×16 (≈1.0 cells tall) | object | Wares, small band (260 Poké); on the shelf 39 days in 365 | as is: flowers |

**Image prompt** (for a painted version, if the owner wants one made):

> Storybook diorama of a fully furnished village parlor on a winter evening, three-quarter top-down view like a toy model, soft rounded hand-made shapes, matte finish, warm candle and fire light. Along the back wall: a gray river-stone fireplace (#857d77) with a dark walnut mantel (#513126) and a stone chimney breast rising to the ceiling, an oval brass mirror on it, black iron fire tools, a brass hoop of split logs, an upright walnut piano with a row of small brass photo frames on top and a matching red-cushioned piano bench, a walnut grandfather clock, a brass floor lamp (#ebb061) with a pleated linen shade (#f4e3d0), a pink flowerpot. On the walls: brass two-candle sconces, a large framed landscape painting hung between deep red velvet drapes on a brass rod. In front: a deep red (#972627) tufted two-seat sofa with brass studs between two matching armchairs, a round walnut side table holding a brass candlestick, a long warm red-brown rug, a low walnut table with a red quilt and a white porcelain vase with pink flowers, two red tufted floor cushions. All wood is one dark walnut. No characters, no text, no logos, no brand or franchise designs.

## Set slots in the daily Wares roll (approved)

The owner's direction (2026-11-24): not a featured set a week. The roll
changes every day and may mix pieces from different sets. The simplest
change that does that, approved by the owner the same day:

- **Two set slots a day.** After today's draw (6 to 12 rows, unchanged), add
  **2** more furniture rows, drawn at random from the **set pool**: every row
  that is a member of any live set and is sold at the Wares counter (not
  crafted), less what today's draw already holds. Same seed as the rest of
  the day's roll, the same 1 to 3 quantity, the same price. No week, no
  featured set, and any two sets can meet on one day.
- **Drawn per row, not per set:** each pool row is equally likely, so a big
  set turns up a little more often than a small one. That is the simplest
  rule. (Drawing a set first and then a row would make every set show up
  equally; it was not chosen.)
- **Where it goes:** `libs/pmd-shared/pmd-contracts/src/wares.ts`
  (`WARES_CONFIG.setSlots: 2`, and the slot draw in `waresStockForDayKey`),
  plus a set flag on the generated `WARES_CATALOG` rows, since the sets table
  lives in the app today. The server and the client run the same roll, so the
  purchase check needs nothing new. Then an api-time deploy.
- **Built** (2026-11-24): `WARES_CONFIG.setSlots: 2` and the slot draw in
  `waresStockForDayKey`, continuing the day's stream after the everyday draw
  so those rows do not move. The pool is the `set: true` rows of
  `WARES_CATALOG`, which `scripts/generate-market-items.ts` flags from
  `FURNITURE_SETS`; a seasonal set piece stays out of it (and out of every
  everyday roll), so the spooky and winter pieces still come only in their
  windows. A set added to `FURNITURE_SETS` reaches the slots after
  `pnpm run generate:market-items` and an api-time deploy.

What it buys, from the same simulation as the inventory above (today's roll
over every game day of 2027 and 2028). Today about **3.6** set rows a day
reach the shelf by luck, out of 66 that exist; with every set here shipped
the pool is **95** rows. Two slots make it about **5.6** a day. "Wares pieces
still needed" counts what is left of a set's completion count after its
crafted members, assuming the player knows those recipes:

| Set | Complete with | Crafted members | Wares pieces still needed | 1 slot: median (worst) days | 2 slots (approved) | 3 slots |
|---|---|---|---|---|---|---|
| Snug Burrow | 15 of 22 | 13 | 2 | 8 (32) | 5 (19) | 4 (16) |
| Hearthside Kitchen | 15 of 22 | 8 | 7 | 17 (58) | 13 (52) | 10 (25) |
| Chartroom Study | 14 of 20 | 7 | 7 | 16 (45) | 13 (26) | 10 (20) |
| Brookstone Washroom | 14 of 20 | 6 | 8 | 23 (70) | 17 (60) | 15 (40) |
| Emberglow Parlor | 15 of 22 | 9 | 6 | 16 (37) | 14 (28) | 10 (23) |

**Approved: two slots.** At the approved counts, two slots put the washroom,
the slowest set, 17 days from completion at the median (60 at worst),
against 23 (70) with one slot. A third slot would save a few more days
and push the day's list further toward set pieces.

## Decided

Everything in this proposal is decided (owner, 2026-11-24), and applied
above:

- the palette and its family rule (part 2);
- 3D before 2D, with every 2D sprite following the palette later;
- all five sets as listed (part 3);
- completion at about two thirds: Burrow 15 of 22, Hearthside 15 of 22,
  Chartroom 14 of 20, Brookstone 14 of 20, Emberglow 15 of 22;
- two daily Wares set slots, drawn per row;
- one set per piece as the norm, two when really needed.

The one thing left is the owner's own: pieces they may add later ([Owner may
add pieces](#owner-may-add-pieces)).

## What building it takes

For the implementing tickets, not this one:

- **Remaps and re-textures.** The run-time remap table (model id → cluster hex
  → palette entry), and the six re-textures and three replacements for the
  operator.
- **The 51 NEW rows.** Each needs a row in `FURNITURE_REGISTRY`, a model in
  `MODEL_REGISTRY` and the family rules in `furniture-family.ts` (each set
  prefix becomes a themed family). The pieces with depth also need a model:
  the hood, chimney breast, shelves, cabinets, pot rack, sconces and lanterns
  hang on the wall, and the floor cushions are rugs with something standing
  in them, which draw nothing in 3D without one (#1803).
- **The set rows.** Five rows in `FURNITURE_SETS` with their
  `story.home.sets.*` and `story.home.set-effects.*` keys in en, es and ja.
- **The Wares change.** The set slots in `wares.ts`, with an api-time deploy.
- **The 2D sheets.** The 2D recolor and redraw pass (PixelLab), after the 3D
  work.

## How the numbers were made

- Palette distances: CIE76 ΔE in CIELAB (D65), on the audit's cluster hexes.
- Wares days: today's `waresStockForDayKey` run for every game day of 2027
  and 2028, seasonal rows left out. The set slots were simulated on top of
  it: two rows a day drawn at random from the pool, less that day's draw.
  "Days" is, for each start day in 2027, the days until the set's needed
  Wares pieces had each been on the shelf at least once; it ignores money and
  the Haggler.
- The board insets are crops of the audit's family sheets (the desktop
  tier's 3/4 shot of each model).

## Approved

Recorded from the owner's answers of 2026-11-24.

- **The palette: approved as proposed** (part 2): Honey Pine, Orchard Oak,
  Hearth Walnut, Village Linen, Berry Red, Meadow Green, Lake Blue, Lantern
  Brass and River Stone, with the three finishes, the family rule and the
  fate table.
- **The 2D sprites follow the palette too: all of them, not only set
  members.** The operator may use PixelLab generations to redraw or fix
  sprites, including ones with poorly drawn or misaligned eyes.
- **3D looks take priority over 2D.** The 2D sprites follow the palette later
  and at lower priority, and 2D parity does not constrain the 3D sets.
- **Wares:** not one featured set a week, which is too long. The daily roll
  changes every day and may mix pieces from different sets. The owner asked
  for the simplest change that makes set pieces show up often. **Approved:
  two set slots a day**, drawn at random per row across every set
  ([Set slots](#set-slots-in-the-daily-wares-roll-approved)).
- **Completion:** above half, and then higher than the second round's
  proposal (13, 13, 12, 12, 13). **Approved at about two thirds:** 15 of 22
  for the 22-piece sets (Burrow, Hearthside, Emberglow) and 14 of 20 for the
  20-piece sets (Chartroom, Brookstone).
- **One set per piece stays the norm;** a piece may belong to two sets when
  really needed. None of the five sets needs that today.
- **The sets: approved to build**, all five as revised (Snug Burrow,
  Hearthside Kitchen, Chartroom Study, Brookstone Washroom, Emberglow
  Parlor). The first round was not approved (each set needed much more; the
  rooms felt empty and nothing fit together).
- **The owner may add pieces:** they ticked "still not enough, I will say
  what is missing" without details yet. This does not block the build
  ([Owner may add pieces](#owner-may-add-pieces)).
