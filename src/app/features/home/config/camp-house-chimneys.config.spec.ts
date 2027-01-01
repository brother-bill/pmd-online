import { describe, expect, it } from 'vitest';

import { usePacks } from '../../../shared/config/pack-switch';
import { campHouseChimney } from './camp-house-chimneys.config';
import { PACK_HOUSES } from './pack-houses.config';

/** Which camp houses smoke, and from where: the packs', and none of the plain ones. */
describe('campHouseChimney', () => {
    it('puts every flue\'s top inside its model\'s own unit cube, up on its upper half', () => {
        const ids = Object.keys(PACK_HOUSES);
        expect(ids.length).toBeGreaterThan(0);
        for (const id of ids) {
            const [x, y, z] = campHouseChimney(id)!.top;
            for (const side of [x, z]) expect(Math.abs(side), id).toBeLessThanOrEqual(0.5);
            expect(y, id).toBeGreaterThan(0);
            expect(y, id).toBeLessThanOrEqual(0.5);
        }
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
        for (const id of ['house_house', 'house_dome', 'house_hut', 'house_tent', 'toString', '']) {
            expect(campHouseChimney(id), id).toBeNull();
        }
    });
});
