import { describe, expect, it } from 'vitest';

import { EXTERIOR_ID, type PlacedItem } from './placement';
import { plantedFlower } from './garden';
import { camp3dPrefetchModelIds } from './camp-model-ids';

/**
 * The camp's model slots worth fetching before its 3D view opens (#3531):
 * the house, the standing pieces and the crop beds, each once; never a
 * flower bed, whose stage needs today's garden day.
 */

function item(furnitureId: string, x: number, n: number): PlacedItem {
    return { instanceId: `${furnitureId}-${n}`, furnitureId, x, y: 0, rot: 0, layer: 'object' };
}

describe('camp3dPrefetchModelIds', () => {
    it('lists the house and every standing yard piece once, and leaves the flower beds to the view', () => {
        const yard = {
            id: EXTERIOR_ID, w: 6, h: 6,
            placed: [
                item('bench', 0, 1), item('bench', 2, 2), item('campfire', 4, 3),
                plantedFlower(item('flowers_town_1', 0, 4), '2026-11-02'),
                plantedFlower(item('crop_bed_reviver', 2, 5), '2026-11-02'),
            ],
        };
        const house = { structure: 'house' as const, sheet: 'House_Plain', w: 96, h: 112, door: { x: 144, y: 136 } };
        expect(camp3dPrefetchModelIds({ house, yard })).toEqual(['house_house', 'bench', 'campfire', 'crop_reviver_seed']);
    });

    it('is empty for a camp with no house and no yard', () => {
        expect(camp3dPrefetchModelIds({ house: null, yard: null })).toEqual([]);
    });
});
