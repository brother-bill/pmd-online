# Old home art nothing uses any more: a list for the owner

Taken on 2027-01-01, after the old homes and the old furniture left the code.
**Nothing has been deleted.** Deleting any of it, on the asset host or in this
repository, needs the owner's explicit yes on this list.

## In short

- **On the asset host:** 1,144 files, 334.0 MB, in 8 groups. Nearly all of it is 3D models.
- **In the repository:** 189 files, 27.5 MB, in 5 groups.
- **Do not delete the host's files yet.** The release players have today
  (2026.12.31+2d23b5b) is from before the cleanup and still names most of
  them. Wait until the next release is out and has been live for a week, so
  that open browser tabs have moved on.
- **Nothing is urgent.** These files cost about half a cent a month to store,
  at $0.015 per GB. The gain is order, not money.
- **The old pieces' own pictures are not on this list.** The cleanup kept
  them as item icons: a bag, a parcel, the market and the wiki can still show
  them.

## Decision for the owner

| Question | Recommendation |
|---|---|
| Delete the 8 groups on the asset host? | **Yes**, a week after the next release, and keep `canyon.png` and `peak.png` if the older trailer may be rendered again |
| Delete the 5 groups in the repository? | **Yes** for all but the old rooms' wall and floor pictures, which still explain choices in the plain 2D room |

## On the asset host

Keys are relative to `https://assets.tahatime.com/`. Every file answered on
2027-01-01, and the sizes are the ones it gave.

| Group | What it is | Files | Size | Last used by | Would an older open game miss it? | Video |
|---|---|---:|---:|---|---|---|
| Old furniture, 3D | 267 models, 3 sizes each | 801 | 255.0 MB | The camp's yard and the old 3D room, until 2027-01-01 (`92305bd64`) | **Yes, the live release still names them** | No |
| Starters' tents, 3D | 16 models, 3 sizes each | 48 | 33.8 MB | The 3D camp, until 2026-12-24 where the art packs are on (`a96ee5d5c`), and everywhere until 2027-01-01 (`92305bd64`) | **Yes, the live release still names them** | No |
| Starters' houses, 3D | 16 models, 3 sizes each | 48 | 33.3 MB | The same as the tents | **Yes, the live release still names them** | No |
| Starters' houses, 2D, day and night | 32 pictures, each with its frame table | 64 | 850 KB | The 2D home, until 2026-12-22 (`b632df19d`) | Only from before 2026-12-27 | No (1) |
| Old furniture seen from its other sides, 2D | 23 pictures, each with its frame table | 46 | 138 KB | The old rooms, until 2027-01-01 (`92305bd64`) | **Yes, the live release still names 21 of the 23** | No (1) |
| First drawings of old furniture, redrawn since | 49 pictures, each with its frame table | 98 | 90 KB | Shops, bags and rooms, until each was redrawn in October 2026 | Only from before the October redraws | No (1) |
| Scenery of the removed camps, 3D | 11 models, 3 sizes each | 33 | 10.2 MB | The Garden, Snow and Canyon camps, until 2026-12-25 (`f8f20df7d`) | Only from before 2026-12-27 | No |
| Ground paintings of the removed camps and the hut | 6 pictures | 6 | 630 KB | The same three camps, until 2026-12-25; the Peak until 2026-11-05 (`fa04a5b68`); the Hut was never used | Only from before 2026-12-27 | **`canyon.png` and `peak.png`: yes (2)** |

For every group above:

- **A published home: no.** A visited home is drawn by the visitor's own game.
  Since the release of 2026-12-31 that game shows the new rooms, and leaves out every old
  piece the saved home still names. The home keeps its data.
- **The wiki: no.** It shows item icons and its own screenshots, and none of
  them is on this list.
- **The Discord bot: no.** Its code asks the asset host for nothing. Neither
  does the code of api-time's game routes or the Zosma relay.
- **An older game still open:** it would not crash. A missing 3D model leaves
  the view's simple stand-in, and a missing picture leaves a gap or the older
  drawing. This is read from the code; it was not tried in an old build.

(1) The film script downloads every sheet in `objects/manifest.json`, but the
only one its scenes name is the mission board. A sheet that is gone is skipped.

(2) `scripts/title-film/page/cuts.js` shows `canyon.png` and `peak.png` among its
places. Finished videos hold their own pixels and are not affected. Only
rendering that cut again would miss them. The script also downloads the garden,
snow and hut paintings, and no scene shows them.

## In the repository

Deleting these makes a checkout smaller. They stay in the git history, so a
full clone does not shrink.

| Group | What it is | Files | Size | Last used by | Used by an older game, a published home, the wiki, the bot or a video |
|---|---|---:|---:|---|---|
| Removed camps' maps | `public/maps/`: canyon, garden, snow, peak and hut, and 3 heightmaps. Ships with every build | 8 | 92 KB | The plot, until 2026-12-25 (the Peak until 2026-11-05; the Hut never) | An older open game from before 2026-12-27 could ask for one; nothing else |
| Starters' houses: sources and review pictures | `docs/art/themed-house-2474/`, its 64 pictures | 64 | 1.6 MB | `scripts/capture-house-v2.cjs --art staged`, which shows houses the game no longer has | No |
| Old furniture: contact sheets | 79 pictures in `docs/art/furniture-material-audit-2026-11/`, 1 in `furniture-facing-2026-11/` | 80 | 16.5 MB | The notes beside them | No |
| Old furniture sets, and the diary on a table | 6 pictures in `docs/art/furniture-sets-2026-11/`, and `docs/art/diary-on-table-3d-2026-12-21.jpg` | 7 | 2.0 MB | The notes beside them, and design document 30 | No |
| Old 3D room: walls and floors | `docs/art/home-surfaces/`, its pictures | 30 | 7.3 MB | The notes beside them, and design document 42 | No |

The text and data files in those folders are not on the list: specs and the
credits read some of them.

## Still in use, so not on the list

- **The 2D picture of every old piece** (`objects/<name>.png`). It is the
  piece's icon wherever an old one turns up before it is converted, and in the
  wiki's item pages.
- **The 31 old pieces the game stands itself**, with their models: the
  neighbors' homes, a camp's fire, weeds, the Gracidea beds and the Crafting
  Table of a build without the packs.
- **The plain tent, house, dome and hut**, in 2D and 3D. Devices that cannot
  draw 3D and builds without the art packs show them.
- **The old flower models.** Builds without the art packs show them.

## What deleting would take

1. Wait for the release, as above, and get the owner's yes.
2. Keep a copy of the models first. The owner made them with a paid tool, and
   the host may hold the only finished files.
3. Take the rows out of `models/manifest.json` and `objects/manifest.json` on
   the host **before** the files. The deploy check fails on a sheet its
   manifest lists and the host lacks.
4. In the repository, remove their credit rows from
   `public/asset-attribution/manual.json` and run `pnpm run emit:owned-art`:
   897 of these files are in the list for the downloadable art pack.
5. For the camp maps, remove the rows that name them in `map-kinds.ts`,
   `map-stage-anchors.ts`, `map-preview-registry.ts`,
   `scripts/emit-map-obstacles.ts` and `scripts/audit-map-collision.ts`, with
   their specs' fixtures. A player's story may still name a removed camp, and
   that redirect (`RETIRED_CAMPS`) stays.
6. For the pictures in `docs/`, fix the notes that show them.
7. Run `pnpm run audit:asset-refs -- --write`. It takes the deleted host files
   off the list. Repository files are taken off by hand.

## How unused files show up from now on

`scripts/assets/unused-assets.json` is the full list, one row a file with its
size. Two checks keep it true:

- **In `pnpm run test`, with no network.** A change that takes the last use
  away from a 3D model, an object sheet or a map fails until the file is on
  the list. A change that uses a listed file again fails too, so a file in use
  is never up for deletion.
- **In `pnpm run validate:content`, against the live host.** It prints the
  list's size by group and warns about any unused file that is not on it. It
  does not stop a deploy for one. `pnpm run audit:asset-refs -- --write` adds
  the new ones.

What the checks cannot see: the host cannot be asked for a list of everything
it holds. They know what its manifests, our maps and our own key list name. A
file none of those ever named would stay unnoticed. About 40 older town, story
and sound files that the code stopped naming before today also still answer.
They are not home art and were not looked into.

## Every file

For a 3D model, `<name>` is `models/<name>.phone.glb`, `.desktop.glb` and
`.high.glb`. For a 2D sheet it is `objects/<name>.png` and `.json`.

### Old furniture, 3D (267)

`anvil`, `apple_display`, `aquarium`, `arcade_cabinet`, `bath_rubber_duck`,
`bath_sink`, `bath_toilet`, `bathtub`, `beach_ball`, `beach_sandcastle`,
`beach_shell_lamp`, `beach_surfboard`, `beach_tiki_torch`, `bed_canopy`,
`bed_double`, `bell`, `berry_basket_blue`, `berry_basket_red`, `block_blank`,
`block_guild`, `block_vault`, `bookcase_wide`, `bouquet_vase`,
`bouquet_wrapped`, `brook_bench`, `brook_linen_cupboard`, `brook_sconce`,
`brook_soap_dish`, `brook_stone_stool`, `brook_tub_screen`,
`brook_wall_shelf`, `brook_water_heater`, `bunk_bed`, `burrow_bed_bench`,
`burrow_bedside_clock`, `burrow_book_stack`, `burrow_chair`,
`burrow_floor_cushion`, `burrow_headboard_shelf`, `burrow_nightstand`,
`burrow_peg_rail`, `burrow_wall_sconce`, `cafe_bread_basket`,
`cafe_cake_stand`, `cafe_coffee_machine`, `cafe_cup_stack`, `cafe_herb_pot`,
`cafe_juice_press`, `cafe_menu_board`, `campfire_set`, `card_table`,
`chair_soft`, `chart_bookcase_corner`, `chart_captain_chair`,
`chart_inkstand`, `chart_map_chest`, `chart_map_table`, `chart_ship_lantern`,
`chart_spyglass`, `chess_table`, `chest`, `chest_open`, `chimecho_bell_stand`,
`clay_planter`, `clay_vase`, `cottage_acorn_lamp`, `cottage_birdhouse`,
`cottage_fern`, `cottage_honey_pot`, `cottage_log_stool`,
`cottage_mushroom_stool`, `craft_barrel_of_wood`, `crystal_cluster`,
`crystal_geode`, `crystal_glow_shroom`, `crystal_lamp`, `crystal_stool`,
`crystal_vase`, `desk_study`, `dining_table`, `dojo_dummy`, `doll_bulbasaur`,
`doll_charmander`, `doll_eevee`, `doll_jigglypuff`, `doll_mudkip`,
`doll_psyduck`, `doll_squirtle`, `doll_togepi`, `dresser`, `driftwood_table`,
`ember_chimney_breast`, `ember_floor_cushion`, `ember_floor_lamp`,
`ember_log_hoop`, `ember_photo_frames`, `ember_piano_bench`, `ember_sconce`,
`ember_side_table`, `explorer_campfire_set`, `explorer_compass`,
`explorer_globe`, `explorer_scrolls`, `extra_armchair_leather`,
`extra_bookcase_tall`, `extra_crates`, `extra_desk_writing`,
`extra_dresser_small`, `extra_fireplace_small`, `extra_fireplace_tools`,
`extra_globe_blue`, `extra_grandfather_clock`, `extra_grandfather_clock_2`,
`extra_rug_rolled`, `extra_side_table_lamp`, `extra_succulent`,
`extra_teapot`, `extra_wardrobe_small`, `festival_daruma`, `festival_drum`,
`festival_koi_flag`, `festival_lantern_stand`, `fireplace`, `fountain_stone`,
`garden_beehive`, `garden_bird_bath`, `garden_lantern_post`,
`garden_scarecrow`, `garden_sunflower`, `garden_wheelbarrow`, `glass_lamp`,
`guild_lantern`, `gummi_jar_shelf`, `gummi_table`, `hammock`, `hearth_chair`,
`hearth_chimney_hood`, `hearth_counter_corner`, `hearth_counter_drawers`,
`hearth_crock_set`, `hearth_cupboard`, `hearth_cutting_board`,
`hearth_hanging_lamp`, `hearth_pot_rack`, `hearth_sink`, `hearth_spice_shelf`,
`hearth_wall_cabinet`, `hearth_work_table`, `hedge`, `hot_spring`,
`house_normal`, `kangaskhan_rock`, `kecleon_wares_crate`, `kitchen_counter`,
`kitchen_fridge`, `kitchen_microwave`, `kitchen_stove_small`, `kotatsu`,
`logs_large`, `logs_small`, `logs_stacked`, `loom`, `market_stall`,
`mission_board`, `music_drum`, `music_gramophone`, `music_guitar`,
`music_harp`, `music_stand`, `music_violin`, `outlaw_board`,
`patchwork_quilt_bed`, `pelipper_post_box`, `piano_upright`, `plank_shelf`,
`plank_table`, `plant_tall`, `pokeball_bin`, `pokeball_lamp`,
`pokeball_shelf`, `pokeball_stool`, `pool_table`, `potters_wheel`,
`punching_bag`, `rustic_stool`, `sewing_machine`, `snorlax_beanbag`,
`sofa_cozy`, `spinda_juice_bar`, `spinning_wheel`, `spooky_candelabra`,
`spooky_cauldron`, `spooky_crystal_ball`, `spooky_ghost_lamp`,
`spooky_gravestone`, `spooky_pumpkin`, `statue_chatot`, `statue_chikorita`,
`statue_cyndaquil`, `statue_dungeon`, `statue_eevee`, `statue_friend`,
`statue_groudon`, `statue_guild`, `statue_jirachi`, `statue_lugia`,
`statue_manaphy`, `statue_pikachu`, `statue_piplup`, `statue_riolu`,
`statue_totodile`, `statue_wigglytuff`, `storage_box`, `stove`, `stump_chair`,
`stump_chair_indoors`, `stump_table`, `stump_table_indoors`, `tech_console`,
`tech_lava_lamp`, `tech_pc`, `tech_radio`, `tech_speaker`, `tech_tv`,
`tent_bulbasaur`, `tent_camping`, `tent_charmander`, `tent_chikorita`,
`tent_chimchar`, `tent_cyndaquil`, `tent_mudkip`, `tent_phanpy`,
`tent_pikachu`, `tent_piplup`, `tent_plain`, `tent_riolu`, `tent_shinx`,
`tent_squirtle`, `tent_torchic`, `tent_totodile`, `tent_treecko`,
`tent_turtwig`, `toys_ball_pit`, `toys_blocks`, `toys_kite`, `toys_plush`,
`toys_rocking_horse`, `toys_train`, `treasure_chest_deluxe`, `tree_town`,
`trophy_bronze`, `trophy_diamond`, `trophy_gold`, `trophy_master`,
`trophy_shelf`, `trophy_silver`, `trunk_large`, `trunk_small`,
`wardrobe_closet`, `well`, `winter_candy_cane`, `winter_cocoa`, `winter_pine`,
`winter_present`, `winter_snowman`, `wonder_tile_plinth`, `woven_basket`

### Starters' tents, 3D (16)

`house_tent_bulbasaur`, `house_tent_charmander`, `house_tent_chikorita`,
`house_tent_chimchar`, `house_tent_cyndaquil`, `house_tent_mudkip`,
`house_tent_phanpy`, `house_tent_pikachu`, `house_tent_piplup`,
`house_tent_riolu`, `house_tent_shinx`, `house_tent_squirtle`,
`house_tent_torchic`, `house_tent_totodile`, `house_tent_treecko`,
`house_tent_turtwig`

### Starters' houses, 3D (16)

`house_h1s01`, `house_h1s02`, `house_h1s03`, `house_h1s04`, `house_h1s05`,
`house_h1s06`, `house_h1s07`, `house_h1s08`, `house_h1s09`, `house_h1s10`,
`house_h1s11`, `house_h1s12`, `house_h1s13`, `house_h1s14`, `house_h1s15`,
`house_h1s16`

### Starters' houses, 2D, day and night (32)

`House_Hero_Bulbasaur_V1.Night`, `House_Hero_Bulbasaur_V1.None`,
`House_Hero_Charmander_V1.Night`, `House_Hero_Charmander_V1.None`,
`House_Hero_Chikorita_V1.Night`, `House_Hero_Chikorita_V1.None`,
`House_Hero_Chimchar_V1.Night`, `House_Hero_Chimchar_V1.None`,
`House_Hero_Cyndaquil_V1.Night`, `House_Hero_Cyndaquil_V1.None`,
`House_Hero_Mudkip_V1.Night`, `House_Hero_Mudkip_V1.None`,
`House_Hero_Phanpy_V1.Night`, `House_Hero_Phanpy_V1.None`,
`House_Hero_Pikachu_V1.Night`, `House_Hero_Pikachu_V1.None`,
`House_Hero_Piplup_V1.Night`, `House_Hero_Piplup_V1.None`,
`House_Hero_Riolu_V1.Night`, `House_Hero_Riolu_V1.None`,
`House_Hero_Shinx_V1.Night`, `House_Hero_Shinx_V1.None`,
`House_Hero_Squirtle_V1.Night`, `House_Hero_Squirtle_V1.None`,
`House_Hero_Torchic_V1.Night`, `House_Hero_Torchic_V1.None`,
`House_Hero_Totodile_V1.Night`, `House_Hero_Totodile_V1.None`,
`House_Hero_Treecko_V1.Night`, `House_Hero_Treecko_V1.None`,
`House_Hero_Turtwig_V1.Night`, `House_Hero_Turtwig_V1.None`

### Old furniture seen from its other sides, 2D (23)

`Turn2_anvil_oct8`, `Turn2_hammock_oct8`, `Turn2_kotatsu`,
`Turn2_kotatsu_grounded_oct8`, `Turn2_stump_table`,
`Turn2_stump_table_indoors`, `Turn4_bath_toilet_oct8`, `Turn4_bathtub`,
`Turn4_bed_canopy`, `Turn4_bed_double`, `Turn4_bunk_bed`,
`Turn4_chair_soft_oct8`, `Turn4_driftwood_table_V2`,
`Turn4_extra_armchair_leather_oct8`, `Turn4_loom_oct8`,
`Turn4_patchwork_quilt_bed`, `Turn4_potters_wheel_oct8`,
`Turn4_sewing_machine_oct8`, `Turn4_snorlax_beanbag`, `Turn4_sofa_cozy`,
`Turn4_spinning_wheel_oct8`, `Turn4_toys_rocking_horse_oct8`,
`Turn8_driftwood_table`

### First drawings of old furniture, redrawn since (49)

`Arcade_Cabinet.None`, `Bath_Sink.None`, `Bathtub.None`, `Bed_Canopy.None`,
`Bed_Double.None`, `Bookshelf_Small.None`, `Bunk_Bed.None`,
`Cafe_Coffee_Machine.None`, `Cafe_Menu_Board.None`, `Cottage_Birdhouse.None`,
`Cottage_Fern.None`, `Cottage_Log_Stool.None`, `Craft_Sewing_Machine.None`,
`Crafted_Plank_Shelf.None`, `Crafted_Plank_Table.None`, `Crafting_Table.None`,
`Crate_Wood.None`, `Desk_Study.None`, `Diary_Green_Closing.Flip`,
`Diary_Purple_Closing.Flip`, `Dining_Table.None`, `Dining_Table_Front.None`,
`Extra_Crates.None`, `Extra_Dresser_Small.None`, `Extra_Fireplace_Small.None`,
`Extra_Rug_Rolled.None`, `Garden_Beehive.None`, `Garden_Wheelbarrow.None`,
`Kitchen_Counter.None`, `Kitchen_Fridge.None`, `Kitchen_Microwave.None`,
`Mailbox_Wood.None`, `Piano_Upright.None`, `Pokeball_Shelf.None`,
`Shelf_Trophy.None`, `Sofa_Cozy.None`, `Table_Cards.None`, `Table_Chess.None`,
`Table_Driftwood.None`, `Table_Driftwood_Front.None`, `Table_Gummi.None`,
`Tech_Radio.None`, `Tech_Speaker.None`, `Tech_TV.None`, `Tent_Front.None`,
`Toys_Ball_Pit.None`, `Toys_Train.None`, `Wardrobe_Closet.None`,
`Winter_Present.None`

### Scenery of the removed camps, 3D (11)

`scenery_canyon_shrub`, `scenery_dead_tree`, `scenery_garden_boulder`,
`scenery_gracidea_stump`, `scenery_ice_arch`, `scenery_ice_pillar`,
`scenery_mesa_wall`, `scenery_plank_bridge`, `scenery_red_rocks`,
`scenery_snow_rock`, `scenery_snowflake_dais`

### Ground paintings of the removed camps and the hut (6)

`feature/district/canyon.png`, `feature/district/garden.png`,
`feature/district/hut.png`, `feature/district/peak.png`,
`feature/district/snow-above.png`, `feature/district/snow.png`

### Found on the way, and not home art (29)

58 files, 52 KB: traps, stairs and portals, the first café, and six coast
sheets nothing draws yet. They are on the list so the check knows them. They
are **not** part of the question above; the coast sheets may be waiting for a
scene.

`Bell_Waystation.None`, `Cafe_Bin.None`, `Cafe_Chopping_Board.None`,
`Cafe_Counter_Left.None`, `Cafe_Counter_Middle.None`,
`Cafe_Counter_Right.None`, `Cafe_Drying_Rack.None`, `Cafe_Pan.None`,
`Cafe_Plate_Clean.None`, `Cafe_Plate_Dirty.None`, `Cafe_Plate_Stack.None`,
`Cafe_Serving_Pass.None`, `Cafe_Sink.None`, `Evolution.None`,
`Fish_Rack.None`, `Lighthouse_Saltlight.None`, `Portal.6`,
`Portal_Small.None`, `Rowboat_Beach.None`, `Shell_Stall.None`,
`Stairs_Up.None`, `Telescope_Brass.None`, `Trap_Apple.None`,
`Trap_Hidden.None`, `Trap_Hunger.None`, `Trap_Pitfall_Open.None`,
`Trap_Spikes.None`, `Trap_Stealth_Rock.None`, `Trap_Toxic_Spikes.None`

## Open items

- none (the owner's explicit yes, then a job of its own) Delete the groups the
  owner approves, by the steps above. Not before the release that carries the
  cleanup has been live for a week.
- none (no owner question, nobody has looked) Sort the 29 sheets that are not
  home art, and the older town, story and sound files the code stopped naming.
