import type { Compass } from '../../../shared/lib/home-layout/facing';

/**
 * The way each furniture model FILE's front points, in the file's own axes
 * (owner playtest 2026-11-29: the rocking horse faced right in 3D and up in
 * 2D at the same rotation). `S` is +Z, toward the camera at yaw 0, `E` is
 * +X, `N` is -Z and `W` is -X (`facing.ts`). A Tripo model comes out facing
 * whichever way it was generated, so each was read ONCE, by eye, off the
 * headless capture (top down and from each side, beside its 2D picture);
 * `any` is a model that reads the same from every side (a pot, a stump, a
 * lamp), whose turn no one can see.
 *
 * This is the record, not the knob: the turn a view applies is the model's
 * `yaw` (`FURNITURE_3D_FIT_ROWS`), and `furniture-facing.spec.ts` holds the
 * two together. The file's front turned by its yaw must face the way the
 * piece's rot-0 picture faces (`FurnitureDef.facing`, `S` when absent), and
 * at every other rotation the 2D view must draw the way the 3D model faces
 * wherever its art has that view. The same spec fails a furniture row with a
 * shipped model and no entry here, so a new model is looked at before it
 * ships. `pnpm run audit:furniture-facing` prints the whole table.
 *
 * Deliberately free of three.js: the spec and the audit script read it.
 */
export type FurnitureModelFront = Compass | 'any';

/** Front toward +Z already: the file stands as the 2D picture does at yaw 0. */
const FACING_SOUTH: readonly string[] = [
    'chest', 'sign', 'tent', 'fence', 'logs_small', 'logs_large', 'block_blank', 'block_guild', 'block_vault',
    'chest_open', 'storage_box', 'mission_board', 'sign_crossroads', 'tent_plain', 'house_normal',
    'statue_guild', 'statue_dungeon', 'statue_friend', 'table', 'chair_soft', 'stove', 'bench', 'well',
    'candle', 'punching_bag', 'trophy_shelf', 'chess_table', 'aquarium', 'driftwood_table', 'bell',
    'lantern_stone', 'arcade_cabinet', 'bathtub', 'bed_double', 'bookcase_wide', 'bunk_bed', 'desk_study',
    'dining_table', 'dresser', 'fireplace', 'hammock', 'kitchen_counter', 'kotatsu', 'market_stall',
    'piano_upright', 'sofa_cozy', 'tent_camping', 'wardrobe_closet', 'beach_sandcastle', 'beach_shell_lamp',
    'beach_surfboard', 'cafe_coffee_machine', 'cafe_menu_board', 'cottage_acorn_lamp', 'cottage_birdhouse',
    'cottage_honey_pot', 'crystal_geode', 'explorer_compass', 'explorer_globe', 'extra_armchair_leather',
    'extra_bookcase_tall', 'extra_crates', 'extra_desk_writing', 'extra_dresser_small', 'extra_fireplace_small',
    'extra_fireplace_tools', 'extra_globe_blue', 'extra_grandfather_clock', 'extra_grandfather_clock_2',
    'extra_rug_rolled', 'extra_side_table_lamp', 'extra_teapot', 'extra_wardrobe_small', 'festival_daruma',
    'festival_koi_flag', 'festival_lantern_stand', 'garden_beehive', 'garden_scarecrow', 'garden_sunflower',
    'music_guitar', 'music_harp', 'music_stand', 'music_violin', 'pokeball_bin', 'pokeball_lamp',
    'pokeball_shelf', 'pokeball_stool', 'spooky_candelabra', 'spooky_ghost_lamp', 'spooky_gravestone',
    'spooky_pumpkin', 'tech_console', 'tech_pc', 'tech_radio', 'tech_speaker', 'tech_tv', 'toys_blocks',
    'toys_kite', 'toys_plush', 'toys_train', 'winter_candy_cane', 'winter_cocoa', 'winter_snowman',
    'doll_bulbasaur', 'doll_charmander', 'doll_squirtle', 'doll_eevee', 'doll_jigglypuff', 'doll_togepi',
    'doll_psyduck', 'doll_mudkip', 'bath_sink', 'bath_toilet', 'kitchen_stove_small', 'kitchen_microwave',
    'kitchen_fridge', 'snorlax_beanbag', 'pool_table', 'bed_canopy', 'crafting_table', 'anvil',
    'spinning_wheel', 'loom', 'sewing_machine', 'plank_shelf', 'plank_table', 'iron_lantern', 'glass_lamp',
    'patchwork_quilt_bed', 'statue_wigglytuff', 'statue_chatot', 'statue_pikachu', 'statue_piplup',
    'statue_riolu', 'statue_chikorita', 'statue_cyndaquil', 'statue_totodile', 'statue_eevee', 'statue_lugia',
    'statue_jirachi', 'statue_manaphy', 'statue_groudon', 'kangaskhan_rock', 'wonder_tile_plinth',
    'trophy_bronze', 'trophy_silver', 'trophy_gold', 'trophy_diamond', 'trophy_master', 'guild_lantern',
    'treasure_chest_deluxe', 'kecleon_wares_crate', 'chimecho_bell_stand', 'outlaw_board', 'apple_display',
    'gummi_jar_shelf', 'spinda_juice_bar', 'dojo_dummy', 'pelipper_post_box', 'explorer_campfire_set',
    'tent_bulbasaur', 'tent_charmander', 'tent_chikorita', 'tent_chimchar', 'tent_cyndaquil', 'tent_mudkip',
    'tent_phanpy', 'tent_pikachu', 'tent_piplup', 'tent_riolu', 'tent_shinx', 'tent_squirtle', 'tent_torchic',
    'tent_totodile', 'tent_treecko', 'tent_turtwig', 'cafe_juice_press', 'bouquet_vase', 'bouquet_wrapped',
    'hearth_chimney_hood', 'hearth_sink', 'hearth_counter_drawers', 'hearth_counter_corner',
    'hearth_work_table', 'hearth_cupboard', 'hearth_wall_cabinet', 'hearth_spice_shelf', 'hearth_pot_rack',
    'hearth_chair', 'hearth_hanging_lamp', 'hearth_cutting_board', 'brook_tub_screen', 'brook_water_heater',
    'brook_linen_cupboard', 'brook_bench', 'brook_wall_shelf', 'brook_sconce', 'brook_soap_dish',
    'chart_captain_chair', 'chart_map_table', 'chart_map_chest', 'chart_bookcase_corner', 'chart_ship_lantern',
    'chart_spyglass', 'chart_inkstand', 'burrow_nightstand', 'burrow_bed_bench', 'burrow_headboard_shelf',
    'burrow_peg_rail', 'burrow_chair', 'burrow_wall_sconce', 'burrow_bedside_clock', 'burrow_book_stack',
    'ember_chimney_breast', 'ember_log_hoop', 'ember_piano_bench', 'ember_sconce', 'ember_photo_frames',
];

/**
 * Front toward +X: the room's Tripo bed, chair and bookshelf (2026-11-04),
 * which their rows' `yaw` turns to face the room.
 */
const FACING_EAST: readonly string[] = [
    'bed', 'chair_wood', 'bookshelf',
];

/** Front toward -X: side-on pieces whose 2D picture is side-on the same way (`facing: 'W'`). */
const FACING_WEST: readonly string[] = [
    'mailbox', 'garden_wheelbarrow', 'music_gramophone', 'toys_rocking_horse', 'bath_rubber_duck',
];

/** Reads the same from every side: round, or alike all round. */
const NO_FRONT: readonly string[] = [
    'pot', 'campfire', 'flowerpot_pink', 'flowerpot_white', 'hedge', 'stump_chair', 'stump_chair_indoors',
    'stump_table', 'stump_table_indoors', 'logs_stacked', 'trunk_small', 'trunk_large', 'tree_town',
    'berry_basket_blue', 'berry_basket_red', 'lamp', 'plant_leafy', 'plant_tall', 'crate', 'barrel', 'vase',
    'teaset', 'card_table', 'gummi_table', 'lantern_paper', 'campfire_set', 'fountain_stone', 'hot_spring',
    'beach_ball', 'beach_tiki_torch', 'cafe_bread_basket', 'cafe_cake_stand', 'cafe_cup_stack', 'cafe_herb_pot',
    'cottage_fern', 'cottage_log_stool', 'cottage_mushroom_stool', 'craft_barrel_of_wood', 'crystal_cluster',
    'crystal_glow_shroom', 'crystal_lamp', 'crystal_stool', 'crystal_vase', 'explorer_scrolls',
    'extra_succulent', 'festival_drum', 'garden_bird_bath', 'garden_lantern_post', 'music_drum',
    'spooky_cauldron', 'spooky_crystal_ball', 'tech_lava_lamp', 'toys_ball_pit', 'winter_pine',
    'winter_present', 'potters_wheel', 'rustic_stool', 'woven_basket', 'clay_vase', 'clay_planter',
    'hearth_crock_set', 'brook_stone_stool', 'burrow_floor_cushion', 'ember_side_table', 'ember_floor_cushion',
    'ember_floor_lamp',
    // Flat rows that stand as the shared grass clump (`FLAT_FURNITURE_3D`).
    'weeds', 'weeds_clover',
    // Cushions that stand as a set's floor cushion until their own model ships (#6016, `FLAT_FURNITURE_3D`).
    'cushion', 'pokeball_cushion', 'yarn_cushion',
];

function entries(ids: readonly string[], front: FurnitureModelFront): [string, FurnitureModelFront][] {
    return ids.map(id => [id, front]);
}

export const FURNITURE_MODEL_FRONTS: Readonly<Partial<Record<string, FurnitureModelFront>>> = Object.fromEntries([
    ...entries(FACING_SOUTH, 'S'),
    ...entries(FACING_EAST, 'E'),
    ...entries(FACING_WEST, 'W'),
    ...entries(NO_FRONT, 'any'),
]);

/** Every id the four lists name, in list order, repeats included: the spec's duplicate check reads it. */
export const FURNITURE_MODEL_FRONT_IDS: readonly string[] = [...FACING_SOUTH, ...FACING_EAST, ...FACING_WEST, ...NO_FRONT];
