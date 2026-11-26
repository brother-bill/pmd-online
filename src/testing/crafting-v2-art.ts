/**
 * Crafting v2's delivered furniture (doc 53 §15), as the "Art delivered"
 * table of `docs/art/orders/2026-11-18-crafting-art-order.md` records it: the
 * registry id, its `objects/` sheet and the real source size, which replaced
 * the size the order proposed. Rows 1 to 32 of the order plus the extra
 * Eevee statue.
 *
 * The registry draws each one near 2/3 of its source, scaled into the
 * footprint its width fits (the projection audit's rule (a): within 4px of
 * the footprint's width). So a spec holds a row to its frame's aspect and its
 * footprint, not to an exact 2/3 the way the earlier batches are held.
 */
export interface CraftingV2Piece {
    id: string;
    sheet: string;
    source: { w: number; h: number };
}

const piece = (id: string, sheet: string, w: number, h: number): CraftingV2Piece => ({
    id, sheet: `${sheet}.None`, source: { w, h },
});

export const CRAFTING_V2_PIECES: readonly CraftingV2Piece[] = [
    piece('statue_wigglytuff', 'Statue_Wigglytuff', 25, 39),
    piece('statue_chatot', 'Statue_Chatot', 23, 39),
    piece('statue_pikachu', 'Statue_Pikachu', 28, 34),
    piece('statue_piplup', 'Statue_Piplup', 22, 30),
    piece('statue_riolu', 'Statue_Riolu', 24, 35),
    piece('statue_chikorita', 'Statue_Chikorita', 23, 35),
    piece('statue_cyndaquil', 'Statue_Cyndaquil', 27, 31),
    piece('statue_totodile', 'Statue_Totodile', 22, 34),
    piece('statue_eevee', 'Statue_Eevee', 24, 33),
    piece('statue_lugia', 'Statue_Lugia', 39, 36),
    piece('statue_jirachi', 'Statue_Jirachi', 30, 32),
    piece('statue_manaphy', 'Statue_Manaphy', 28, 33),
    piece('statue_groudon', 'Statue_Groudon', 34, 38),
    piece('kangaskhan_rock', 'Kangaskhan_Rock', 33, 38),
    piece('wonder_tile_plinth', 'Wonder_Tile_Plinth', 28, 32),
    piece('trophy_bronze', 'Trophy_Bronze', 28, 34),
    piece('trophy_silver', 'Trophy_Silver', 28, 34),
    piece('trophy_gold', 'Trophy_Gold', 30, 34),
    piece('trophy_diamond', 'Trophy_Diamond', 28, 33),
    piece('trophy_master', 'Trophy_Master', 30, 39),
    piece('guild_lantern', 'Guild_Lantern', 20, 38),
    piece('treasure_chest_deluxe', 'Treasure_Chest_Deluxe', 32, 32),
    piece('kecleon_wares_crate', 'Kecleon_Wares_Crate', 32, 35),
    piece('chimecho_bell_stand', 'Chimecho_Bell_Stand', 22, 35),
    piece('expedition_map_wall', 'Expedition_Map_Wall', 42, 31),
    piece('outlaw_board', 'Outlaw_Board', 61, 57),
    piece('apple_display', 'Apple_Display', 33, 37),
    piece('gummi_jar_shelf', 'Gummi_Jar_Shelf', 38, 33),
    piece('spinda_juice_bar', 'Spinda_Juice_Bar', 38, 39),
    piece('dojo_dummy', 'Dojo_Dummy', 31, 36),
    piece('pelipper_post_box', 'Pelipper_Post_Box', 31, 32),
    piece('guild_banner_wigglytuff', 'Guild_Banner_Wigglytuff', 34, 36),
    piece('explorer_campfire_set', 'Explorer_Campfire_Set', 42, 39),
];

export const CRAFTING_V2_IDS: ReadonlySet<string> = new Set(CRAFTING_V2_PIECES.map(row => row.id));

/** The starter tents the order found live with no row (its "Live art" section). */
export const STARTER_TENT_IDS: readonly string[] = [
    'bulbasaur', 'charmander', 'chikorita', 'chimchar', 'cyndaquil', 'mudkip', 'phanpy', 'pikachu',
    'piplup', 'riolu', 'shinx', 'squirtle', 'torchic', 'totodile', 'treecko', 'turtwig',
].map(species => `tent_${species}`);
