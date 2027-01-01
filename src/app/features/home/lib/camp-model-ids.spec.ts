import { describe, expect, it } from 'vitest';

import { EXTERIOR_ID, type PlacedItem } from '../../../shared/lib/home-layout/placement';
import { plantedFlower } from '../../../shared/lib/garden/garden';
import { usePacks } from '../../../shared/config/pack-switch';
import { MODEL_REGISTRY, type ModelRow } from '../../../shared/config/model-registry';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { decorOnHost } from '../../../../testing/decor-on-host';
import { CAMP_3D_LOT_SIGN_MODEL, camp3dHouseModelId, camp3dHouseModelIds, camp3dPieceModelId, camp3dPrefetchModelIds } from './camp-model-ids';
import { useFurnitureShapes } from '../../../../testing/furniture-shapes';

useFurnitureShapes();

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

    it('adds the crossroads model for the road sign, the camp\'s one signpost, and only then', () => {
        const sign = { x: 340, y: 344 };
        expect(CAMP_3D_LOT_SIGN_MODEL).toBe('sign_crossroads');
        expect(camp3dPrefetchModelIds({ house: null, yard: null, sign })).toEqual([CAMP_3D_LOT_SIGN_MODEL]);
        expect(camp3dPrefetchModelIds({ house: null, yard: null, sign: null })).toEqual([]);
    });
});

/**
 * The house's model slots, in the order the camp asks them. The facts are
 * all it reads, and a visitor's facts carry the host's structure, so host
 * and visitor ask for the same house.
 */
describe('camp3dHouseModelIds', () => {
    const door = { x: 144, y: 136 };

    it('names a structure\'s slot by its house id', () => {
        expect(camp3dHouseModelIds({ structure: 'dome' })).toEqual(['house_dome']);
        expect(camp3dHouseModelIds({ structure: 'house' })).toEqual(['house_house']);
    });

    it('with the art packs on, asks the packs\' house of the home\'s level first', () => {
        usePacks(true);
        try {
            expect(camp3dHouseModelIds({ structure: 'house' })).toEqual(['house_house']);
            // A farmhouse from the second level on, the tiny house where its file does not come.
            expect(camp3dHouseModelIds({ structure: 'hut', packModel: 'house_farm_1' })).toEqual(['house_farm_1', 'house_hut']);
            expect(camp3dHouseModelId({ structure: 'hut', packModel: 'house_farm_1' })).toBe('house_farm_1');
            expect(camp3dHouseModelIds({ structure: 'tent' })).toEqual(['house_tent']);
        } finally {
            usePacks(false);
        }
    });

    it('prefetches only the house that will stand: the first shipped slot of its chain', () => {
        const house = { structure: 'house' as const, packModel: 'house_farm_1', sheet: 'House_V2', w: 112, h: 112, door };
        const farm: ModelRow = { ...MODEL_REGISTRY.house_house, status: 'shipped' };
        expect(camp3dPrefetchModelIds({ house, yard: null }, undefined, { ...MODEL_REGISTRY, house_farm_1: farm })).toEqual(['house_farm_1']);
        // No such file: the plain house's.
        expect(camp3dPrefetchModelIds({ house, yard: null })).toEqual(['house_house']);
        // A chain with nothing shipped names its first slot, which costs nothing to prefetch.
        const nothing = { ...MODEL_REGISTRY, house_house: { ...MODEL_REGISTRY.house_house, status: 'placeholder' as const } };
        expect(camp3dPrefetchModelIds({ house, yard: null }, undefined, nothing)).toEqual(['house_farm_1']);
    });
});

/**
 * A yard piece's slot asks the placement whether it stands on a table
 * (`item.layer`), never its row (#4859): an object-layer row on a yard
 * table's top asks its own room slot, as a surface row does.
 */
describe('camp3dPieceModelId: a piece on a host', () => {
    it("reads the placement's layer, not the row's", () => {
        // An indoor-only object row has no yard slot of its own, so the two answers differ.
        const { decor, floor } = decorOnHost({ yard: true, decor: 'lamp' });
        expect(getFurnitureDef('lamp')!.layer).toBe('object');
        expect(camp3dPieceModelId(decor, null)).toBe('lamp');
        expect(camp3dPieceModelId(floor, null)).toBeNull();
        // An outdoor one asks the same slot either way.
        const outdoor = decorOnHost({ yard: true });
        expect(camp3dPieceModelId(outdoor.decor, null)).toBe(outdoor.decor.furnitureId);
        expect(camp3dPieceModelId(outdoor.floor, null)).toBe(outdoor.decor.furnitureId);
    });
});
