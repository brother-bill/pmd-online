import { describe, expect, it } from 'vitest';

import { HOME_TIERS } from '../../../shared/config/home.config';
import { houseModelFootprintPx, houseModelSetbackWorld } from '../lib/house-model-footprint';
import { campHouseChimney } from './camp-house-chimneys.config';
import { PACK_HOUSES, packHouseFor } from './pack-houses.config';
import { campRegistry } from './season-models.config';

describe('the packs\' house on a camp', () => {
    it('grows with every home level after the first', () => {
        expect(HOME_TIERS.map(({ tier }) => packHouseFor(tier))).toEqual([undefined, undefined, 'house_farm_1', 'house_farm_2', 'house_farm_3']);
        const sizes = Object.values(PACK_HOUSES).map(({ halfX, halfZ }) => halfX * halfZ);
        expect([...sizes].sort((a, b) => a - b)).toEqual(sizes);
    });

    it('stands on the ground it is measured at, with its front on the door line and smoke at its flue', () => {
        for (const [id, house] of Object.entries(PACK_HOUSES)) {
            expect(campRegistry()[id], id).toMatchObject({ status: 'shipped', tiered: true, scale: house.size, yOffset: house.middle, frontYaw: 0 });
            expect(houseModelSetbackWorld(id), id).toBe(house.halfZ);
            expect(houseModelFootprintPx(id)!.halfW, id).toBeCloseTo(house.halfX * 32, 6);
            expect(campHouseChimney(id), id).toEqual({ top: house.flue });
        }
    });
});
