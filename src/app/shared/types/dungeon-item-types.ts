// dungeon-item-types.ts
import { inject } from '@angular/core';
import { AssetService } from '../../core/services/asset.service';

export enum ItemCategory {
    Berry = 'berry',
    Orb = 'orb',
    Seed = 'seed',
    Band = 'band',
    Scarf = 'scarf',
    Box = 'box',
    // Add more categories as needed
}

export interface ItemConfig {
    key: string; // Internal item key (e.g. 'oran_berry')
    name: string; // Display name
    // category: ItemCategory;
    texture: string; // Texture key (e.g. 'Berry_Oran.None')
    stackable?: boolean; // Can multiple items stack in one tile?
    hidden?: boolean; // Is item initially hidden?
}

// Example item configurations
export const ITEM_CONFIGS: { [key: string]: ItemConfig } = {
    oran_berry: {
        key: 'oran_berry',
        name: 'Oran Berry',
        // category: ItemCategory.Berry,
        texture: 'Berry_Oran.None',
        stackable: true,
    },
    wonder_orb: {
        key: 'wonder_orb',
        name: 'Wonder Orb',
        // category: ItemCategory.Orb,
        texture: 'Orb_Blue.None',
        stackable: false,
    },
    apple_red: {
        key: 'apple_red',
        name: 'Apple Red',
        // category: ItemCategory.Orb,
        texture: 'Apple_Red.None',
        stackable: false,
    },

    // Add more items as needed
};

// Helper to get texture path
export function getItemTexturePath(config: ItemConfig): string {
    const assetService = inject(AssetService);
    return assetService.getAssetUrl(`item/${config.texture}.png`);
}
