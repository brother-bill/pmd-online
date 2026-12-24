import { BALANCE } from '../../config/balance.config';
import {
    CRAFT_RECIPES,
    CRAFT_STATIONS,
    NEVER_CRAFTABLE_ITEMS,
    type CraftRecipeDef,
    type CraftStationId,
} from '../../config/craft-recipes.config';
import type { ThemeTag } from '../../config/dungeon-registry';
import { FISHING_JUNK } from '../../config/fishing/fishing.config';
import { FLOWER_COLOURS, HONEY_ITEM_ID, LUCKY_CLOVER_ITEM_ID, bloomItemId } from '../../config/flower-genetics';
import { getFurnitureDef } from '../../config/furniture-registry';
import { GARDEN_CAN_IDS, WATERING_CAN_ID, getItemDef, type ItemCategoryId } from '../../config/item-registry';
import { WORKSHOP_MATERIALS, WORKSHOP_TOOLS } from '../../config/shops/shop.config';

/**
 * The recipe book as a player browses it (doc 53 §15): what kind of thing
 * each recipe makes, what may never be made, and where a short ingredient
 * comes from. Pure: no Angular, no save.
 */

/**
 * What a recipe makes, as the dialog's filter groups it.
 * - `decor`    — furniture and base decorations
 * - `statue`   — statues, figures and plush (`FurnitureCategory` `statues`)
 * - `cosmetic` — Wardrobe pieces
 * - `powerup`  — everyday dungeon items
 * - `tool`     — tools, the Tool Rack and the Crafting Table's upgrades
 * - `material` — refining steps (planks, ingots, string …)
 */
export type CraftCategory = 'decor' | 'statue' | 'cosmetic' | 'powerup' | 'tool' | 'material';

/** Every category, in the order the dialog's filter shows them. */
export const CRAFT_CATEGORIES: readonly CraftCategory[] = ['decor', 'statue', 'cosmetic', 'powerup', 'tool', 'material'];

/** The category a recipe sits under, derived from its output so no row can name the wrong one. */
export function craftCategory(recipe: CraftRecipeDef): CraftCategory {
    const { kind, id } = recipe.output;
    if (kind === 'accessory') return 'cosmetic';
    if (kind === 'level') return 'tool';
    if (kind === 'ware') return 'decor';
    if (kind === 'furniture') {
        const def = getFurnitureDef(id);
        if (def?.category === 'workshop') return 'tool';
        return def?.category === 'statues' ? 'statue' : 'decor';
    }
    const category = getItemDef(id)?.category;
    if (category === 'material') return 'material';
    if (category === 'tool') return 'tool';
    return 'powerup';
}

/** Item categories no recipe may make: equipment, moves, keys and deposit boxes. */
const NEVER_CRAFTABLE_CATEGORIES: ReadonlySet<ItemCategoryId> = new Set<ItemCategoryId>(['held', 'tm', 'key', 'box']);

/**
 * May no recipe ever make this item? The owner's list (2026-11-18): Reviver
 * Seeds, Link Boxes, evolution items, TMs, Gummis, Golden items, keys, and
 * whatever a dungeon or the story hands out as a rare reward. Named ids are
 * `NEVER_CRAFTABLE_ITEMS`; the rest is by category or flag, so a new Gummi or
 * mega stone is covered the day it lands.
 */
export function isNeverCraftable(itemId: string): boolean {
    if (NEVER_CRAFTABLE_ITEMS.includes(itemId)) return true;
    if (itemId.endsWith('_gummi') || itemId.startsWith('golden_')) return true;
    const def = getItemDef(itemId);
    if (!def) return false;
    return NEVER_CRAFTABLE_CATEGORIES.has(def.category) || def.megaStone === true || def.evolutionItem === true;
}

/**
 * One place an ingredient comes from.
 * - `haul`     — a clear in a dungeon with one of these theme tags (doc 53 §2.1)
 * - `fishing`  — the pond's flotsam (doc 53 §2.2)
 * - `workshop` — the Workshop shelf at Sudowoodo Wares (doc 53 §2.3)
 * - `craft`    — made at one of these stations
 * - `shop`     — Kecleon's everyday counter
 * - `wares`    — the garden shelf at Sudowoodo Wares (the watering cans)
 * - `dungeon`  — picked up on a dungeon floor
 * - `garden`   — the player's own plot: a picked bloom, a clover patch's
 *                Lucky Clover, a Combee's Honey (doc 31 v2)
 */
export type MaterialSource =
    | { kind: 'haul'; tags: readonly ThemeTag[] }
    | { kind: 'fishing' }
    | { kind: 'workshop' }
    | { kind: 'craft'; stations: readonly CraftStationId[] }
    | { kind: 'shop' }
    | { kind: 'wares' }
    | { kind: 'dungeon' }
    | { kind: 'garden' };

const HAUL_TAGS = Object.keys(BALANCE.crafting.haul.table) as ThemeTag[];

/** What the plot itself gives: every picked bloom, the clover and the honey. */
const GARDEN_GROWN: ReadonlySet<string> = new Set([
    ...FLOWER_COLOURS.map(bloomItemId), LUCKY_CLOVER_ITEM_ID, HONEY_ITEM_ID,
]);

/**
 * Every source of an ingredient, most hands-on first: what can be made, then
 * the haul, the pond, the shelves, the floor and the garden. Empty for an id
 * nothing in this build supplies.
 */
export function materialSources(itemId: string): MaterialSource[] {
    const sources: MaterialSource[] = [];
    const stations = CRAFT_STATIONS.filter(station =>
        CRAFT_RECIPES.some(recipe => recipe.station === station && recipe.output.kind === 'item' && recipe.output.id === itemId),
    );
    if (stations.length > 0) sources.push({ kind: 'craft', stations });
    const tags = HAUL_TAGS.filter(tag =>
        Object.values(BALANCE.crafting.haul.table[tag]).some((ids: readonly string[]) => ids.includes(itemId)),
    );
    if (tags.length > 0) sources.push({ kind: 'haul', tags });
    if (FISHING_JUNK.some(entry => entry.kind === 'material' && entry.itemIds?.includes(itemId))) {
        sources.push({ kind: 'fishing' });
    }
    if (WORKSHOP_MATERIALS.includes(itemId) || WORKSHOP_TOOLS.includes(itemId)) sources.push({ kind: 'workshop' });
    const def = getItemDef(itemId);
    const counter = def !== undefined && def.shopWeight > 0 && !['furniture', 'tm', 'material', 'tool'].includes(def.category);
    if (counter) sources.push({ kind: 'shop' });
    // The watering cans are never in a roll: the Wares counter's garden
    // shelf always offers the next one up (`gardenShelf`).
    if (itemId === WATERING_CAN_ID || GARDEN_CAN_IDS.includes(itemId)) sources.push({ kind: 'wares' });
    if (def?.floorLoot) sources.push({ kind: 'dungeon' });
    if (GARDEN_GROWN.has(itemId)) sources.push({ kind: 'garden' });
    return sources;
}
