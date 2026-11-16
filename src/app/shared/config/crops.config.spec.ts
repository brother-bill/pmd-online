import { describe, expect, it } from 'vitest';
import { CROPS, cropOf } from './crops.config';
import type { CropId } from './crops.config';
import { furniturePrice, getFurnitureDef } from '../../features/home/config/furniture-registry';
import { getItemDef } from './item-registry';
import { flowerSpeciesOf } from './flower-genetics';

/** Crop beds (doc 58 §4.2, item 4): the table names real rows, and only those. */
describe('CROPS', () => {
    const ids = Object.keys(CROPS) as CropId[];

    it('names a furniture row and an item that both resolve', () => {
        for (const id of ids) {
            expect(getFurnitureDef(CROPS[id].bedId), id).toBeDefined();
            expect(getItemDef(CROPS[id].itemId), id).toBeDefined();
        }
    });

    it('reads the crop back from its bed, and from nothing else', () => {
        for (const id of ids) expect(cropOf(CROPS[id].bedId)).toBe(id);
        expect(cropOf('flowers_town_1')).toBeUndefined();
        expect(cropOf('chest')).toBeUndefined();
        expect(cropOf('toString')).toBeUndefined();
    });

    it('never shares a row with a flower species', () => {
        // A row that were both would be bred AND harvested.
        for (const id of ids) expect(flowerSpeciesOf(CROPS[id].bedId), id).toBeUndefined();
    });

    it('plants the Reviver bed as a yard-only, crafted, never-stocked floor bed', () => {
        const def = getFurnitureDef(CROPS.reviver.bedId)!;
        expect(CROPS.reviver.itemId).toBe('reviver_seed');
        expect(def.layer).toBe('floor');
        expect(def.footprint).toEqual({ w: 1, h: 1 });
        expect(def.outdoors).toBe(true);
        expect(def.yardOnly).toBe(true);
        expect(def.interact).toBe('water');
        expect(def.source).toBe('craft');
        expect(def.shopWeight).toBe(0);
        expect(def.floorLoot).toBeFalsy();
        expect(def.placeholder).toBeUndefined();
        expect(def.baseTexture).toBe('Crop_Reviver.None');
        expect(def.art).toEqual({ w: 16, h: 16 });
        // Live PNG measurement: no empty source rows below the silhouette.
        expect(def.feet ?? 0).toBe(0);
        expect(def.rotations).toBe(1);
        expect(def.walkable).toBe(true);
        expect(def.itemTexture).toBe('Seed_Yellow.None');
        expect(furniturePrice(def).sell).toBe(210);
    });
});
