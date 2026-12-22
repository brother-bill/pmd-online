/**
 * Which family each furniture row belongs to (#4820, part 1: the material
 * audit). The owner's playtest of 2026-11-23 found the woods, metals and
 * fabrics of the 3D furniture do not match from piece to piece. A family is
 * the set of pieces that are meant to read as one suite: a themed set shares
 * its prefix (`cottage_`, `spooky_` …), the unprefixed staples a player
 * furnishes a first room with are `basics`, and the few unprefixed groups
 * that are a set in all but name (the yard staples, the crafted pieces, the
 * Treasure Town landmarks) are named here one id at a time.
 *
 * The audit's contact sheets are grouped by it, and the palette
 * (`furniture-palette.config.ts`, one material rule per family) and the set
 * tickets read it, which is why it lives in `shared/config` and
 * not under dev tools. Pure data, free of three.js, and it imports nothing:
 * `furniture-family.spec.ts` holds every `FURNITURE_REGISTRY` row to
 * exactly one family, so a new row fails it until it is given one.
 */

/**
 * The approved whole-room sets' families (#4820 part 3): Snug Burrow, Hearthside Kitchen,
 * Chartroom Study, Brookstone Washroom and Emberglow Parlor. Each is its set's id and its
 * rows' prefix (`burrow_` …). They are families before they have a row, so the set
 * tickets add rows and never edit this file or the palette; the spec lets these five,
 * and only these, stand empty until then.
 */
export const ROOM_SET_FAMILIES = ['burrow', 'hearth', 'chart', 'brook', 'ember'] as const;

export type RoomSetFamily = (typeof ROOM_SET_FAMILIES)[number];

/** The families, in the order the audit's sheets show them: the staples first, then each themed set. */
export const FURNITURE_FAMILIES = [
    'basics',
    'yard',
    'tents',
    'crafted',
    'guild',
    'flowers',
    'floor-wall',
    'bath',
    'beach',
    'cafe',
    'cottage',
    'crystal',
    'doll',
    'explorer',
    'extra',
    'festival',
    'garden',
    'kitchen',
    'music',
    'pokeball',
    'spooky',
    'statue',
    'tech',
    'toys',
    'trophy',
    'winter',
    // The five whole-room sets approved on 2026-11-24 (docs/art/furniture-sets-2026-11), in
    // that proposal's order. Their NEW rows carry the prefix; the existing rows a set takes
    // in keep their ids and their family (they are saved in players' rooms).
    ...ROOM_SET_FAMILIES,
] as const;

export type FurnitureFamily = (typeof FURNITURE_FAMILIES)[number];

/** How a family claims its rows: whole ids, and id prefixes (each ends in `_`). */
interface FamilyRule {
    readonly ids?: readonly string[];
    readonly prefixes?: readonly string[];
}

/** The themed sets: the prefix is the set (`cottage_acorn_lamp` is a cottage piece). */
const THEMED = (prefix: string): FamilyRule => ({ prefixes: [`${prefix}_`] });

/**
 * Each family's claim. Explicit ids win nothing over a prefix: an id two
 * rules claim is an error the spec reports, so `kitchen_counter` (a staple,
 * listed in `basics`) is kept out of the `kitchen_` set by the kitchen rule
 * naming its ids rather than the prefix.
 */
const FAMILY_RULES: Readonly<Record<FurnitureFamily, FamilyRule>> = {
    basics: {
        ids: [
            // Beds and seats.
            'bed', 'bed_double', 'bunk_bed', 'bed_canopy', 'sofa_cozy', 'chair_wood', 'chair_soft', 'snorlax_beanbag',
            // Tables, the hearth and the kitchen staples.
            'table', 'dining_table', 'desk_study', 'kotatsu', 'fireplace', 'stove', 'kitchen_counter', 'bathtub',
            // Storage.
            'bookshelf', 'bookcase_wide', 'dresser', 'wardrobe_closet', 'storage_box', 'chest', 'chest_open', 'crate', 'barrel',
            // What stands on a table, and the light.
            'lamp', 'vase', 'teaset', 'candle', 'diary_green', 'diary_purple',
            // House plants.
            'plant_leafy', 'plant_tall',
            // The game tables, the cabinet and the piano.
            'piano_upright', 'pool_table', 'chess_table', 'card_table', 'arcade_cabinet',
            // The fishing prizes.
            'aquarium', 'fish_mount', 'driftwood_table',
            // Rugs and the wall staples.
            'rug_round', 'rug_long', 'cushion', 'clock', 'painting_small', 'painting_large', 'window', 'banner',
        ],
    },
    yard: {
        ids: [
            'sign', 'pot', 'fence', 'hedge', 'tree_town', 'campfire', 'campfire_set', 'bench', 'hammock', 'mailbox', 'well',
            'fountain_stone', 'hot_spring', 'market_stall', 'house_normal', 'picnic_blanket',
            'stump_chair', 'stump_chair_indoors', 'stump_table', 'stump_table_indoors',
            'logs_small', 'logs_large', 'logs_stacked', 'trunk_small', 'trunk_large',
            'berry_basket_blue', 'berry_basket_red', 'bell', 'lantern_paper', 'lantern_stone',
        ],
    },
    tents: { ids: ['tent'], prefixes: ['tent_'] },
    crafted: {
        ids: [
            'crafting_table', 'anvil', 'spinning_wheel', 'loom', 'sewing_machine', 'potters_wheel', 'tool_rack',
            'rustic_stool', 'plank_shelf', 'plank_table', 'woven_basket', 'craft_barrel_of_wood', 'iron_lantern',
            'glass_lamp', 'clay_vase', 'clay_planter', 'patchwork_quilt_bed', 'yarn_cushion', 'fiber_mat',
            'twig_wreath', 'wreath_ribbon', 'cloth_banner',
        ],
    },
    guild: {
        ids: [
            'block_blank', 'block_guild', 'block_vault', 'mission_board', 'outlaw_board', 'sign_crossroads',
            'kangaskhan_rock', 'wonder_tile_plinth', 'treasure_chest_deluxe', 'kecleon_wares_crate',
            'chimecho_bell_stand', 'expedition_map_wall', 'apple_display', 'gummi_jar_shelf', 'gummi_table',
            'spinda_juice_bar', 'dojo_dummy', 'punching_bag', 'pelipper_post_box', 'bidoof_plaque',
        ],
        prefixes: ['guild_'],
    },
    flowers: {
        ids: ['flowerbed', 'weeds', 'weeds_clover', 'fairy_ring', 'crop_bed_reviver', 'wreath_flower'],
        prefixes: ['flowers_', 'flowerpot_', 'bouquet_'],
    },
    'floor-wall': { ids: ['floor_tiles'], prefixes: ['tile_', 'wall_', 'carpet_'] },
    bath: THEMED('bath'),
    beach: THEMED('beach'),
    cafe: THEMED('cafe'),
    cottage: THEMED('cottage'),
    crystal: THEMED('crystal'),
    doll: THEMED('doll'),
    explorer: THEMED('explorer'),
    extra: THEMED('extra'),
    festival: THEMED('festival'),
    garden: THEMED('garden'),
    kitchen: { ids: ['kitchen_stove_small', 'kitchen_microwave', 'kitchen_fridge'] },
    music: THEMED('music'),
    pokeball: THEMED('pokeball'),
    spooky: THEMED('spooky'),
    statue: THEMED('statue'),
    tech: THEMED('tech'),
    toys: THEMED('toys'),
    trophy: THEMED('trophy'),
    winter: THEMED('winter'),
    burrow: THEMED('burrow'),
    hearth: THEMED('hearth'),
    chart: THEMED('chart'),
    brook: THEMED('brook'),
    ember: THEMED('ember'),
};

/** Every family whose rule claims `id`, in family order: exactly one for a registry row (the spec's rule). */
export function furnitureFamilyClaims(id: string): FurnitureFamily[] {
    return FURNITURE_FAMILIES.filter(family => {
        const rule = FAMILY_RULES[family];
        return (rule.ids?.includes(id) ?? false) || (rule.prefixes?.some(prefix => id.startsWith(prefix)) ?? false);
    });
}

/**
 * The family of a furniture row, by id. Null only for an id no family
 * claims, which no `FURNITURE_REGISTRY` row is (`furniture-family.spec.ts`).
 */
export function furnitureFamily(id: string): FurnitureFamily | null {
    return furnitureFamilyClaims(id)[0] ?? null;
}
