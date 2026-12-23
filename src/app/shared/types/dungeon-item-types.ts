// dungeon-item-types.ts
//
// Legacy view over the data-driven item registry (doc 06). ITEM_CONFIGS is
// derived from ITEM_REGISTRY so floor rendering / messages keep working;
// new code should read the registry directly.
import { ITEM_REGISTRY } from '../config/item-registry';
import type { ItemCategoryId } from '../config/item-registry';
import { registryItemId } from '../config/treasure-box.config';

export enum ItemCategory {
    Berry = 'berry',
    Orb = 'orb',
    Seed = 'seed',
    Band = 'band',
    Scarf = 'scarf',
    /** Deposit boxes (doc 30 §1.3.4) — Xatu opens these at the hub. */
    Box = 'box',
    /** The Key that opens a sealed staircase (doc 30 §1.3.3). */
    Key = 'key',
    Food = 'food',
    Drink = 'drink',
    Held = 'held',
    Tm = 'tm',
    Throwable = 'throwable',
    /** Home furniture, wallpapers and floors (doc 22 §5.1). */
    Furniture = 'furniture',
    /** Crafting stock, spent at a station (doc 53 §1). */
    Material = 'material',
    /** Owned, never consumed: the Watering Can, the Saw and Hammer (doc 53 §1). */
    Tool = 'tool',
    /** An Egg, walked in the bag to hatch it (doc 91 §8). */
    Egg = 'egg',
    /** An Explorers of Sky exclusive item, which works from the bag (doc 88 §3). */
    Exclusive = 'exclusive',
}

export interface ItemConfig {
    key: string; // Internal item key (e.g. 'oran_berry')
    name: string; // Display name
    category: ItemCategory;
    texture: string; // Texture key (e.g. 'Berry_Oran.None')
    stackable?: boolean; // Can multiple items stack in one tile?
    hidden?: boolean; // Is item initially hidden?
}

const CATEGORY_MAP: Record<ItemCategoryId, ItemCategory> = {
    food: ItemCategory.Food,
    berry: ItemCategory.Berry,
    seed: ItemCategory.Seed,
    orb: ItemCategory.Orb,
    drink: ItemCategory.Drink,
    held: ItemCategory.Held,
    tm: ItemCategory.Tm,
    throwable: ItemCategory.Throwable,
    key: ItemCategory.Key,
    box: ItemCategory.Box,
    furniture: ItemCategory.Furniture,
    material: ItemCategory.Material,
    tool: ItemCategory.Tool,
    egg: ItemCategory.Egg,
    exclusive: ItemCategory.Exclusive,
};

export const ITEM_CONFIGS: Record<string, ItemConfig> = Object.fromEntries(
    Object.values(ITEM_REGISTRY).map(item => [
        item.id,
        {
            key: item.id,
            name: item.name,
            category: CATEGORY_MAP[item.category],
            texture: item.texture,
            stackable: item.stackable,
        },
    ]),
);

/** An item's config by any id a bag or a floor can hold: a Treasure Box that remembers its foe reads the box's. */
export function itemConfigOf(itemKey: string): ItemConfig | undefined {
    return ITEM_CONFIGS[registryItemId(itemKey)];
}
