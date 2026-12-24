import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { CRAFT_RECIPES } from '../../config/craft-recipes.config';
import { getItemDef } from '../../config/item-registry';
import { WORKSHOP_MATERIALS } from '../../config/shops/shop.config';
import { isNeverCraftable, materialSources } from './craft-catalog';

/** Doc 53 §15: where a short ingredient comes from, and what may never be made. */
describe('materialSources', () => {
    it('names the haul biomes, the pond and the workshop for wood', () => {
        expect(materialSources('wood')).toEqual([
            { kind: 'haul', tags: ['forest', 'jungle', 'mountain', 'spooky'] },
            { kind: 'fishing' },
            { kind: 'workshop' },
        ]);
    });

    it('names the station for a refined material, and the pond for string', () => {
        expect(materialSources('string')).toEqual([{ kind: 'craft', stations: ['spinning'] }, { kind: 'fishing' }]);
        expect(materialSources('iron_ingot')).toEqual([{ kind: 'craft', stations: ['anvil'] }]);
        expect(materialSources('hammer')).toEqual([{ kind: 'craft', stations: ['table'] }, { kind: 'workshop' }]);
    });

    it('names Sudowoodo Wares, not the everyday counter, for the watering cans', () => {
        expect(materialSources('watering_can')).toEqual([{ kind: 'wares' }]);
        expect(materialSources('watering_can_copper').map(source => source.kind)).toEqual(['craft', 'wares']);
    });

    it('names the counter, and the floor when it is floor loot, for an everyday item a recipe spends', () => {
        const sources = materialSources('oran_berry').map(source => source.kind);
        expect(sources[0]).toBe('shop');
        expect(sources.includes('dungeon')).toBe(getItemDef('oran_berry')!.floorLoot === true);
    });

    it('finds a source for every input and tool any recipe names', () => {
        const ids = new Set(CRAFT_RECIPES.flatMap(recipe => [...recipe.inputs.map(input => input.itemId), ...(recipe.tools ?? [])]));
        const orphans = [...ids].filter(id => materialSources(id).length === 0);
        expect(orphans).toEqual([]);
        // The haul's rows and the shelf are where the raw materials come from.
        for (const id of WORKSHOP_MATERIALS) expect(materialSources(id).some(source => source.kind === 'workshop'), id).toBe(true);
        const hauled = new Set(Object.values(BALANCE.crafting.haul.table).flatMap(row => Object.values(row).flat()));
        for (const id of hauled) expect(materialSources(id).some(source => source.kind === 'haul'), id).toBe(true);
    });

    it('names the garden for a picked bloom, the Lucky Clover and Honey', () => {
        for (const id of ['bloom_red', 'bloom_pink', 'lucky_clover', 'honey']) {
            expect(materialSources(id), id).toEqual([{ kind: 'garden' }]);
        }
        expect(materialSources('plant_fiber').some(source => source.kind === 'garden')).toBe(false);
    });

    it('is empty for an id nothing supplies', () => {
        expect(materialSources('no_such_item')).toEqual([]);
    });
});

describe('isNeverCraftable', () => {
    it('refuses by name, by category and by flag, and allows the everyday items', () => {
        for (const id of ['reviver_seed', 'link_box', 'fire_stone', 'charizardite_x', 'normal_gummi', 'golden_seed', 'power_band', 'box_nifty']) {
            expect(isNeverCraftable(id), id).toBe(true);
        }
        for (const id of ['escape_orb', 'blast_seed', 'iron_thorn', 'oran_berry', 'plank']) {
            expect(isNeverCraftable(id), id).toBe(false);
        }
    });
});
