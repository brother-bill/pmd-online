import type { RoomEffects } from '../../../shared/config/room-effects.config';

/**
 * Furniture sets (design doc 58 §4.2.1, ticket H58-L1).
 *
 * A set is a handful of existing furniture rows that read as one theme. A room
 * with at least `minPieces` DISTINCT members placed in it completes the set,
 * and a completed set gives the room the set's `effects` — the same closed
 * vocabulary a wallpaper, a floor or a carpet declares, resolved by
 * `features/home/lib/room-effects.ts` into whatever fields those surfaces leave
 * empty. Cosmetic-plus, never a stat: `room-effects.config.ts`'s header rule
 * applies to every row here exactly as it does to a swatch.
 *
 * Membership lives in THIS table, never on a `FurnitureDef`. The furniture
 * tickets edit many of the same rows in `furniture-registry.ts`, and a set is
 * a fact about a group of rows rather than about any one of them.
 *
 * Nothing is saved and nothing goes on the wire: a set is derived from the
 * room's placements (`furnitureSetsIn`), which the snapshot already carries,
 * so a visitor sees the same completed set the owner does.
 *
 * The first six are art groups from `docs/art/new-furniture-2026-10-04.json`
 * (its `set` field) whose six members are all on the Kecleon Wares shelf
 * today, so every set can be finished without a recipe or a prize the player
 * may not have. The table's order is the tie-break when two completed sets
 * name the same field, so a new set goes at the END.
 *
 * After them come the whole-room sets approved on 2026-11-24
 * (`docs/art/furniture-sets-2026-11/README.md`, part 3), in the order they
 * ship: each a full suite of about twenty pieces, existing rows and its own
 * prefixed NEW rows, complete at about two thirds of its members. Some are
 * crafted, so finishing one may need a recipe.
 */

export type FurnitureSetId =
    | 'cottage' | 'cafe' | 'crystal' | 'music' | 'spooky' | 'winter' | 'hearth' | 'brook' | 'chart' | 'burrow'
    | 'ember';

export interface FurnitureSetDef {
    id: FurnitureSetId;
    /** i18n display-name key (`story.home.sets.<id>`). */
    nameKey: string;
    /**
     * i18n key for what `effects` does to the room, in words — the tail of
     * the editor's "Set complete: … — fireflies drift here now" and of a
     * finished row in its Sets pane (`story.home.set-effects.<id>`).
     */
    effectKey: string;
    /** Furniture ids, in the order a Sets panel lists them. */
    members: readonly string[];
    /** Distinct members a room needs placed for the set to be complete. */
    minPieces: number;
    /** What a completed set gives the room, in the fields nothing else fills. */
    effects: RoomEffects;
}

export const FURNITURE_SETS: readonly FurnitureSetDef[] = [
    {
        id: 'cottage',
        nameKey: 'story.home.sets.cottage',
        effectKey: 'story.home.set-effects.cottage',
        members: [
            'cottage_acorn_lamp',
            'cottage_birdhouse',
            'cottage_fern',
            'cottage_honey_pot',
            'cottage_log_stool',
            'cottage_mushroom_stool',
        ],
        minPieces: 4,
        effects: { ambience: 'fireflies', mood: 'cosy' },
    },
    {
        id: 'cafe',
        nameKey: 'story.home.sets.cafe',
        effectKey: 'story.home.set-effects.cafe',
        members: [
            'cafe_bread_basket',
            'cafe_cake_stand',
            'cafe_coffee_machine',
            'cafe_cup_stack',
            'cafe_herb_pot',
            'cafe_menu_board',
        ],
        minPieces: 4,
        effects: { light: 'dawn', mood: 'lively' },
    },
    {
        id: 'crystal',
        nameKey: 'story.home.sets.crystal',
        effectKey: 'story.home.set-effects.crystal',
        members: [
            'crystal_cluster',
            'crystal_geode',
            'crystal_glow_shroom',
            'crystal_lamp',
            'crystal_stool',
            'crystal_vase',
        ],
        minPieces: 4,
        effects: { ambience: 'sparkles', light: 'moonlit' },
    },
    {
        id: 'music',
        nameKey: 'story.home.sets.music',
        effectKey: 'story.home.set-effects.music',
        members: ['music_drum', 'music_gramophone', 'music_guitar', 'music_harp', 'music_stand', 'music_violin'],
        minPieces: 4,
        effects: { ambience: 'music', mood: 'lively' },
    },
    {
        id: 'spooky',
        nameKey: 'story.home.sets.spooky',
        effectKey: 'story.home.set-effects.spooky',
        members: [
            'spooky_candelabra',
            'spooky_cauldron',
            'spooky_crystal_ball',
            'spooky_ghost_lamp',
            'spooky_gravestone',
            'spooky_pumpkin',
        ],
        minPieces: 4,
        effects: { light: 'gloom', mood: 'solemn' },
    },
    {
        id: 'winter',
        nameKey: 'story.home.sets.winter',
        effectKey: 'story.home.set-effects.winter',
        members: [
            'winter_candy_cane',
            'winter_cocoa',
            'winter_pine',
            'winter_present',
            'winter_snowman',
            'winter_stocking',
        ],
        minPieces: 4,
        effects: { ambience: 'snow', light: 'candle' },
    },
    {
        // Hearthside Kitchen (art-order/hearth.json): 22 pieces, 8 existing and 14 NEW, in the
        // approved board's order. Its existing rows alone cannot complete it.
        id: 'hearth',
        nameKey: 'story.home.sets.hearth',
        effectKey: 'story.home.set-effects.hearth',
        members: [
            'stove',
            'hearth_chimney_hood',
            'logs_small',
            'kitchen_counter',
            'hearth_sink',
            'hearth_counter_drawers',
            'hearth_counter_corner',
            'hearth_work_table',
            'rustic_stool',
            'hearth_cupboard',
            'hearth_wall_cabinet',
            'hearth_spice_shelf',
            'hearth_pot_rack',
            'dining_table',
            'hearth_chair',
            'hearth_hanging_lamp',
            'hearth_rag_rug',
            'clock',
            'hearth_cutting_board',
            'hearth_crock_set',
            'teaset',
            'flowerpot_white',
        ],
        minPieces: 15,
        effects: { light: 'dawn', mood: 'cosy' },
    },
    {
        // Brookstone Washroom (art-order/brook.json): 20 pieces, 10 existing and 10 NEW, in the
        // approved board's order. Its existing rows alone cannot complete it.
        id: 'brook',
        nameKey: 'story.home.sets.brook',
        effectKey: 'story.home.set-effects.brook',
        members: [
            'bathtub',
            'brook_tub_screen',
            'brook_water_heater',
            'brook_stone_stool',
            'bath_sink',
            'bath_toilet',
            'brook_linen_cupboard',
            'brook_bench',
            'wall_mirror',
            'bath_towel_rack',
            'brook_wall_shelf',
            'brook_frosted_window',
            'wall_wreath',
            'brook_sconce',
            'brook_bath_mat',
            'carpet_tidepool',
            'brook_soap_dish',
            'bath_rubber_duck',
            'woven_basket',
            'plant_leafy',
        ],
        minPieces: 14,
        effects: { ambience: 'sparkles', mood: 'restful' },
    },
    {
        // Chartroom Study (art-order/chart.json): 20 pieces, 12 existing and 8 NEW, in the
        // approved board's order. Its existing rows alone cannot complete it.
        id: 'chart',
        nameKey: 'story.home.sets.chart',
        effectKey: 'story.home.set-effects.chart',
        members: [
            'extra_desk_writing',
            'chart_captain_chair',
            'chart_map_table',
            'chart_map_chest',
            'bookcase_wide',
            'chart_bookcase_corner',
            'explorer_scrolls',
            'explorer_globe',
            'explorer_compass',
            'extra_grandfather_clock_2',
            'extra_fireplace_small',
            'glass_lamp',
            'chart_ship_lantern',
            'chart_compass_rug',
            'explorer_map',
            'explorer_poster',
            'wall_star_chart',
            'chart_spyglass',
            'chart_inkstand',
            'extra_succulent',
        ],
        minPieces: 14,
        effects: { mood: 'solemn', light: 'candle' },
    },
    {
        // Snug Burrow (art-order/burrow.json): 22 pieces, 12 existing and 10 NEW, in the
        // approved board's order. It is set 1 of the approved list and shipped last of
        // the four, so it follows Hearthside Kitchen, Brookstone Washroom and Chartroom Study.
        // Its existing rows alone cannot complete it.
        id: 'burrow',
        nameKey: 'story.home.sets.burrow',
        effectKey: 'story.home.set-effects.burrow',
        members: [
            'bed_double',
            'burrow_nightstand',
            'burrow_bed_bench',
            'burrow_headboard_shelf',
            'wardrobe_closet',
            'dresser',
            'bookshelf',
            'burrow_peg_rail',
            'chair_soft',
            'table',
            'burrow_chair',
            'burrow_floor_cushion',
            'lamp',
            'burrow_wall_sconce',
            'rug_round',
            'window',
            'burrow_curtains',
            'painting_small',
            'burrow_bedside_clock',
            'burrow_book_stack',
            'bouquet_vase',
            'plant_tall',
        ],
        minPieces: 15,
        effects: { mood: 'restful', light: 'moonlit' },
    },
    {
        // Emberglow Parlor (art-order/ember.json): 22 pieces, 13 existing and 9 NEW, in the
        // approved board's order. Its existing rows alone cannot complete it.
        id: 'ember',
        nameKey: 'story.home.sets.ember',
        effectKey: 'story.home.set-effects.ember',
        members: [
            'fireplace',
            'ember_chimney_breast',
            'extra_fireplace_tools',
            'ember_log_hoop',
            'sofa_cozy',
            'extra_armchair_leather',
            'ember_side_table',
            'kotatsu',
            'ember_floor_cushion',
            'piano_upright',
            'ember_piano_bench',
            'extra_grandfather_clock',
            'ember_floor_lamp',
            'ember_sconce',
            'rug_long',
            'painting_large',
            'extra_mirror_gold',
            'ember_drapes',
            'candle',
            'vase',
            'ember_photo_frames',
            'flowerpot_pink',
        ],
        minPieces: 15,
        effects: { light: 'candle', mood: 'cosy' },
    },
];

export function getFurnitureSet(id: string): FurnitureSetDef | undefined {
    return FURNITURE_SETS.find(set => set.id === id);
}
