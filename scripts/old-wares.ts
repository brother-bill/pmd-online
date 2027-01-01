/**
 * What pmd-contracts' market table still says of the old furniture
 * (`generate-market-items.ts`). The game sells none of it, makes none of it
 * and has no sets of it, but api-time reads that table, so a row leaves it in
 * pmd-contracts and api-time first. Then these lists go.
 */
const ids = (list: string): ReadonlySet<string> => new Set(list.trim().split(/\s+/));

/** Pieces a recipe made, which the Wares counter's roll leaves out. */
export const OLD_CRAFTED: ReadonlySet<string> = ids(`
    apple_display banner beach_sandcastle bed berry_basket_blue berry_basket_red block_guild bookshelf bouquet_vase bouquet_wrapped brook_bath_mat
    brook_soap_dish brook_stone_stool brook_wall_shelf burrow_bed_bench burrow_book_stack burrow_curtains burrow_floor_cushion burrow_peg_rail
    cafe_juice_press campfire candle chair_soft chart_compass_rug chart_inkstand chart_spyglass chest chimecho_bell_stand clay_planter clay_vase clock
    cloth_banner cottage_birdhouse crate crystal_cluster crystal_geode cushion dojo_dummy doll_bulbasaur doll_charmander doll_eevee doll_jigglypuff
    doll_mudkip doll_psyduck doll_squirtle doll_togepi ember_drapes ember_floor_cushion ember_log_hoop ember_photo_frames expedition_map_wall
    explorer_bag explorer_campfire_set explorer_compass explorer_globe explorer_map extra_fireplace_tools festival_daruma festival_lantern_stand
    festival_wind_chime fiber_mat garden_bird_bath garden_lantern_post garden_scarecrow glass_lamp guild_banner_wigglytuff guild_lantern
    gummi_jar_shelf hearth_crock_set hearth_cutting_board hearth_pot_rack hearth_rag_rug hearth_spice_shelf hearth_work_table iron_lantern
    kangaskhan_rock kecleon_wares_crate lamp mailbox mission_board outlaw_board painting_large painting_small patchwork_quilt_bed pelipper_post_box
    picnic_blanket plank_shelf plank_table plant_leafy plant_tall rug_long rug_round rustic_stool sign spinda_juice_bar spooky_gravestone
    statue_chatot statue_chikorita statue_cyndaquil statue_dungeon statue_eevee statue_friend statue_groudon statue_guild statue_jirachi statue_lugia
    statue_manaphy statue_pikachu statue_piplup statue_riolu statue_totodile statue_wigglytuff tent_bulbasaur tent_charmander tent_chikorita
    tent_chimchar tent_cyndaquil tent_mudkip tent_phanpy tent_pikachu tent_piplup tent_riolu tent_shinx tent_squirtle tent_torchic tent_totodile
    tent_treecko tent_turtwig tile_signal tool_rack toys_kite toys_plush treasure_chest_deluxe trophy_bronze trophy_diamond trophy_gold trophy_master
    trophy_silver twig_wreath vase wall_guild_tapestry well window wonder_tile_plinth woven_basket wreath_flower wreath_ribbon yarn_cushion
`);

/** Pieces of a furniture set, which the roll's two set slots draw from. */
export const OLD_SET_PIECES: ReadonlySet<string> = ids(`
    bath_rubber_duck bath_sink bath_toilet bath_towel_rack bathtub bed_double bookcase_wide bookshelf bouquet_vase brook_bath_mat brook_bench
    brook_frosted_window brook_linen_cupboard brook_sconce brook_soap_dish brook_stone_stool brook_tub_screen brook_wall_shelf brook_water_heater
    burrow_bed_bench burrow_bedside_clock burrow_book_stack burrow_chair burrow_curtains burrow_floor_cushion burrow_headboard_shelf burrow_nightstand
    burrow_peg_rail burrow_wall_sconce cafe_bread_basket cafe_cake_stand cafe_coffee_machine cafe_cup_stack cafe_herb_pot cafe_menu_board candle
    carpet_tidepool chair_soft chart_bookcase_corner chart_captain_chair chart_compass_rug chart_inkstand chart_map_chest chart_map_table
    chart_ship_lantern chart_spyglass clock cottage_acorn_lamp cottage_birdhouse cottage_fern cottage_honey_pot cottage_log_stool
    cottage_mushroom_stool crystal_cluster crystal_geode crystal_glow_shroom crystal_lamp crystal_stool crystal_vase dining_table dresser
    ember_chimney_breast ember_drapes ember_floor_cushion ember_floor_lamp ember_log_hoop ember_photo_frames ember_piano_bench ember_sconce
    ember_side_table explorer_compass explorer_globe explorer_map explorer_poster explorer_scrolls extra_armchair_leather extra_desk_writing
    extra_fireplace_small extra_fireplace_tools extra_grandfather_clock extra_grandfather_clock_2 extra_mirror_gold extra_succulent fireplace
    flowerpot_pink flowerpot_white glass_lamp hearth_chair hearth_chimney_hood hearth_counter_corner hearth_counter_drawers hearth_crock_set
    hearth_cupboard hearth_cutting_board hearth_hanging_lamp hearth_pot_rack hearth_rag_rug hearth_sink hearth_spice_shelf hearth_wall_cabinet
    hearth_work_table kitchen_counter kotatsu lamp logs_small music_drum music_gramophone music_guitar music_harp music_stand music_violin
    painting_large painting_small piano_upright plant_leafy plant_tall rug_long rug_round rustic_stool sofa_cozy spooky_candelabra spooky_cauldron
    spooky_crystal_ball spooky_ghost_lamp spooky_gravestone spooky_pumpkin stove table teaset vase wall_mirror wall_star_chart wall_wreath
    wardrobe_closet window winter_candy_cane winter_cocoa winter_pine winter_present winter_snowman winter_stocking woven_basket
`);
