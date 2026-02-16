// dungeon-item-types.ts

export enum ItemCategory {
    Berry = 'berry',
    Orb = 'orb',
    Seed = 'seed',
    Band = 'band',
    Scarf = 'scarf',
    Box = 'box',
    Food = 'food',
}

export interface ItemConfig {
    key: string; // Internal item key (e.g. 'oran_berry')
    name: string; // Display name
    category: ItemCategory;
    texture: string; // Texture key (e.g. 'Berry_Oran.None')
    stackable?: boolean; // Can multiple items stack in one tile?
    hidden?: boolean; // Is item initially hidden?
}

export const ITEM_CONFIGS: Record<string, ItemConfig> = {
    oran_berry: {
        key: 'oran_berry',
        name: 'Oran Berry',
        category: ItemCategory.Berry,
        texture: 'Berry_Oran.None',
        stackable: true,
    },
    wonder_orb: {
        key: 'wonder_orb',
        name: 'Wonder Orb',
        category: ItemCategory.Orb,
        texture: 'Orb_Blue.None',
        stackable: false,
    },
    apple_red: {
        key: 'apple_red',
        name: 'Apple',
        category: ItemCategory.Food,
        texture: 'Apple_Red.None',
        stackable: false,
    },
    sitrus_berry: {
        key: 'sitrus_berry',
        name: 'Sitrus Berry',
        category: ItemCategory.Berry,
        texture: 'Berry_Sitrus.None',
        stackable: true,
    },
    elixir: {
        key: 'elixir',
        name: 'Elixir',
        category: ItemCategory.Seed,
        texture: 'Seed_Blue.None',
        stackable: true,
    },
    max_elixir: {
        key: 'max_elixir',
        name: 'Max Elixir',
        category: ItemCategory.Seed,
        texture: 'Seed_White.None',
        stackable: true,
    },
    blast_seed: {
        key: 'blast_seed',
        name: 'Blast Seed',
        category: ItemCategory.Seed,
        texture: 'Seed_Red.None',
        stackable: true,
    },
    sleep_seed: {
        key: 'sleep_seed',
        name: 'Sleep Seed',
        category: ItemCategory.Seed,
        texture: 'Seed_Green.None',
        stackable: true,
    },
    reviver_seed: {
        key: 'reviver_seed',
        name: 'Reviver Seed',
        category: ItemCategory.Seed,
        texture: 'Seed_Yellow.None',
        stackable: true,
    },
    petrify_orb: {
        key: 'petrify_orb',
        name: 'Petrify Orb',
        category: ItemCategory.Orb,
        texture: 'Orb_Brown.None',
        stackable: false,
    },
    escape_orb: {
        key: 'escape_orb',
        name: 'Escape Orb',
        category: ItemCategory.Orb,
        texture: 'Orb_Green.None',
        stackable: false,
    },
};
