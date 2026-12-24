import { describe, expect, it } from 'vitest';

import { usePacks } from '../../../shared/config/pack-switch';
import { HOUSES } from '../../../shared/config/home/house-registry';
import { MODEL_REGISTRY, houseModelId, type ModelRow } from '../../../shared/config/model-registry';
import { CAMP_HOUSE_CHIMNEYS, campHouseChimney } from './camp-house-chimneys.config';
import { HOUSE_MODEL_HALF_EXTENTS } from './house-model-bounds.generated';

/**
 * The chimney table (`CAMP_HOUSE_CHIMNEYS`, the chimney smoke ticket): every
 * row a house the camp can stand, its flue inside the model it names. Which
 * models have a flue was found by eye (the config's header); nothing here
 * fetches the CDN.
 */
describe('CAMP_HOUSE_CHIMNEYS', () => {
    const registry: Readonly<Record<string, ModelRow>> = MODEL_REGISTRY;
    const houseModels = new Set(HOUSES.map(house => houseModelId(house.id)));

    it('keys every row to a shipped MODEL_REGISTRY row of a house the camp stands', () => {
        const ids = Object.keys(CAMP_HOUSE_CHIMNEYS);
        expect(ids.length).toBeGreaterThan(0);
        for (const id of ids) {
            expect(houseModels.has(id), `${id} is no house's model (houseModelId over HOUSES)`).toBe(true);
            expect(registry[id]?.status, id).toBe('shipped');
        }
    });

    it('puts every flue\'s top inside its model\'s own unit cube, within its measured footprint and up on its upper half', () => {
        for (const [id, row] of Object.entries(CAMP_HOUSE_CHIMNEYS)) {
            const [x, y, z] = row.top;
            const half = HOUSE_MODEL_HALF_EXTENTS[id];
            expect(half, id).toBeDefined();
            expect(Math.abs(x), id).toBeLessThanOrEqual(half.x);
            expect(Math.abs(z), id).toBeLessThanOrEqual(half.z);
            // A chimney stands on the roof: above the model's middle, and no higher than its top.
            expect(y, id).toBeGreaterThan(0);
            expect(y, id).toBeLessThanOrEqual(0.5);
        }
    });

    it('records the one flue the shipped models have: the clay pot on Phanpy\'s tent', () => {
        expect(Object.keys(CAMP_HOUSE_CHIMNEYS)).toEqual(['house_tent_phanpy']);
        expect(campHouseChimney('house_tent_phanpy')?.top).toEqual([0, 0.396, 0]);
    });

    it('smokes from the packs\' house for each plain one, and from no tent of theirs', () => {
        usePacks(true);
        try {
            for (const id of ['house_house', 'house_hut', 'house_dome']) expect(campHouseChimney(id)?.top[1], id).toBeGreaterThan(0.4);
            expect(campHouseChimney('house_tent')).toBeNull();
        } finally {
            usePacks(false);
        }
    });

    it('answers null for a house with no chimney and for a name that is no row', () => {
        for (const id of ['house_house', 'house_dome', 'house_hut', 'house_tent', 'house_h1s01', 'house_tent_cyndaquil', 'toString', '']) {
            expect(campHouseChimney(id), id).toBeNull();
        }
    });
});
