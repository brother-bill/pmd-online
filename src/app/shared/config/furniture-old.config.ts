/**
 * Which pieces are the old furniture, and nothing more: the item registry
 * asks at start-up, where the table of what each becomes
 * (`furniture-swaps.config.ts`) is not needed yet.
 * `furniture-swaps.config.spec.ts` holds the two lists to that table.
 */
import { OLD_FURNITURE_ROWS } from './furniture-old-rows.config';
import { furnitureConverts } from './furniture-switch';

/** The pieces something of the art packs takes the place of. */
const REPLACED = `
    apple_display arcade_cabinet banner barrel bath_rubber_duck bath_sink bath_toilet bath_towel_rack bathtub beach_ball beach_sandcastle beach_surfboard
    beach_tiki_torch bed bed_double bell bench berry_basket_blue berry_basket_red bookcase_wide bookshelf bouquet_vase bouquet_wrapped brook_bath_mat
    brook_bench brook_frosted_window brook_linen_cupboard brook_sconce brook_soap_dish brook_stone_stool brook_tub_screen brook_wall_shelf bunk_bed
    burrow_bed_bench burrow_bedside_clock burrow_book_stack burrow_chair burrow_curtains burrow_floor_cushion burrow_headboard_shelf burrow_nightstand
    burrow_peg_rail burrow_wall_sconce cafe_bread_basket cafe_cake_stand cafe_coffee_machine cafe_cup_stack cafe_herb_pot cafe_juice_press cafe_menu_board
    campfire campfire_set candle carpet_blossom carpet_gust carpet_tidepool chair_soft chair_wood chart_bookcase_corner chart_captain_chair
    chart_compass_rug chart_map_chest chart_map_table chart_ship_lantern chart_spyglass chest chest_open clay_planter clay_vase clock cloth_banner
    cottage_acorn_lamp cottage_birdhouse cottage_fern cottage_honey_pot cottage_log_stool cottage_mushroom_stool craft_barrel_of_wood crafting_table crate
    crystal_cluster crystal_geode crystal_glow_shroom crystal_lamp crystal_stool crystal_vase cushion desk_study dining_table dojo_dummy dresser
    driftwood_table ember_chimney_breast ember_drapes ember_floor_cushion ember_floor_lamp ember_log_hoop ember_photo_frames ember_piano_bench
    ember_sconce ember_side_table expedition_map_wall explorer_bag explorer_campfire_set explorer_compass explorer_globe explorer_map explorer_poster
    explorer_scrolls extra_armchair_leather extra_bookcase_tall extra_crates extra_desk_writing extra_dresser_small extra_fireplace_small extra_globe_blue
    extra_grandfather_clock extra_grandfather_clock_2 extra_mirror_gold extra_rug_rolled extra_side_table_lamp extra_succulent extra_teapot
    extra_wardrobe_small fairy_ring fence festival_fan festival_lantern_stand fiber_mat fireplace fish_mount floor_tiles fountain_stone garden_beehive
    garden_lantern_post garden_scarecrow garden_sunflower garden_wheelbarrow glass_lamp guild_lantern gummi_jar_shelf hammock hearth_chair
    hearth_chimney_hood hearth_counter_corner hearth_counter_drawers hearth_crock_set hearth_cupboard hearth_cutting_board hearth_hanging_lamp
    hearth_pot_rack hearth_rag_rug hearth_sink hearth_spice_shelf hearth_wall_cabinet hearth_work_table hedge house_normal iron_lantern kitchen_counter
    kitchen_fridge kitchen_microwave kitchen_stove_small lamp lantern_paper lantern_stone logs_large logs_small logs_stacked mailbox market_stall
    mission_board music_drum music_gramophone music_guitar outlaw_board painting_large painting_small patchwork_quilt_bed piano_upright picnic_blanket
    plank_shelf plank_table plant_leafy plant_tall pot punching_bag rug_long rug_round rustic_stool sign sign_crossroads sofa_cozy spooky_candelabra
    spooky_cauldron spooky_pumpkin storage_box stove stump_chair stump_chair_indoors stump_table stump_table_indoors table teaset tech_console tech_pc
    tech_radio tech_speaker tech_tv tent tent_bulbasaur tent_camping tent_charmander tent_chikorita tent_chimchar tent_cyndaquil tent_mudkip tent_phanpy
    tent_pikachu tent_piplup tent_plain tent_riolu tent_shinx tent_squirtle tent_torchic tent_totodile tent_treecko tent_turtwig tool_rack toys_blocks
    toys_plush toys_train treasure_chest_deluxe tree_town trophy_bronze trophy_diamond trophy_gold trophy_master trophy_shelf trophy_silver trunk_large
    trunk_small twig_wreath vase wall_calendar wall_mirror wall_plant_shelf wall_star_chart wall_wreath wardrobe_closet weeds weeds_clover well window
    winter_candy_cane winter_cocoa winter_pine winter_present winter_snowman winter_stocking woven_basket wreath_flower wreath_ribbon yarn_cushion
`;

/** The pieces nothing takes the place of: they are paid back. */
const PAID_BACK = `
    anvil aquarium beach_lifebuoy beach_shell_lamp bed_canopy bidoof_plaque block_blank block_guild block_vault brook_water_heater card_table
    chart_inkstand chess_table chimecho_bell_stand diary_green diary_purple doll_bulbasaur doll_charmander doll_eevee doll_jigglypuff doll_mudkip doll_psyduck doll_squirtle
    doll_togepi extra_fireplace_tools festival_daruma festival_drum festival_koi_flag festival_wind_chime flowers_gracidea_1 flowers_gracidea_2
    flowers_gracidea_wild garden_bird_bath guild_banner_wigglytuff gummi_table hot_spring kangaskhan_rock kecleon_wares_crate kotatsu loom music_harp
    music_stand music_violin pelipper_post_box pokeball_bin pokeball_clock pokeball_cushion pokeball_lamp pokeball_shelf pokeball_stool pool_table
    potters_wheel sewing_machine snorlax_beanbag spinda_juice_bar spinning_wheel spooky_crystal_ball spooky_ghost_lamp spooky_gravestone statue_chatot
    statue_chikorita statue_cyndaquil statue_dungeon statue_eevee statue_friend statue_groudon statue_guild statue_jirachi statue_lugia statue_manaphy
    statue_pikachu statue_piplup statue_riolu statue_totodile statue_wigglytuff tech_lava_lamp tile_signal toys_ball_pit toys_kite toys_rocking_horse
    wall_guild_tapestry wonder_tile_plinth
`;

const ids = (list: string): string[] => list.trim().split(/\s+/);

const REFUNDED: ReadonlySet<string> = new Set(ids(PAID_BACK));
const OLD: ReadonlySet<string> = new Set([...ids(REPLACED), ...REFUNDED]);

/** One of the old pieces, whether or not this page converts them: what the server's lists of tradeable and giftable items are made without. */
export function isReplacedFurniture(id: string): boolean {
    return OLD.has(id);
}

/**
 * A piece that is converted, so it is made, sold and bought nowhere any
 * more: it would be paid for once in every save it passes through.
 */
export function isConvertedFurniture(id: string): boolean {
    return furnitureConverts() && OLD.has(id);
}

/** A converted piece that nothing takes the place of: a prize shelf no longer offers it, as it would only be paid back. */
export function isRefundedFurniture(id: string | undefined): boolean {
    return furnitureConverts() && id !== undefined && REFUNDED.has(id);
}

/**
 * A piece in a saved room that no longer stands there: one that is converted,
 * and in every build one that is only a name by now
 * (`furniture-old-rows.config.ts`). It is neither drawn nor counted, and it
 * stays in the save as it is, for the conversion to find.
 */
export function isConvertedPiece(piece: Readonly<Record<string, unknown>> | null | undefined): boolean {
    const id = String(piece?.['furnitureId']);
    return isConvertedFurniture(id) || Object.hasOwn(OLD_FURNITURE_ROWS, id);
}
