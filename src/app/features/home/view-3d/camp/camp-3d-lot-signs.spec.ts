import { describe, expect, it } from 'vitest';

import { PLOT_SIGN_ART } from '../../config/friend-plots';
import { HOME_3D_WORLD_PER_PX } from '../home/home-3d-layout';
import { camp3dLotSigns, CAMP_3D_LOT_SIGN_CHIP_LIFT } from './camp-3d-lot-signs';

/**
 * Which friend-plot slot signs stand on the 3D camp, and what they say
 * (doc 76 P4): the facts place them, the frame follows the 2D road.
 */
const FACTS = {
    lotSigns: [
        { slot: 0, x: 60, y: 200, label: 'For sale: plot 1' },
        { slot: 1, x: 100, y: 200, label: null },
        { slot: 2, x: 140, y: 200, label: 'For sale: plot 3' },
    ],
};

describe('camp3dLotSigns', () => {
    it('stands what the facts were read standing, in their words, while the frame says nothing of them', () => {
        const expected = [
            { slot: 0, x: 60, y: 200, label: 'For sale: plot 1' },
            { slot: 2, x: 140, y: 200, label: 'For sale: plot 3' },
        ];
        expect(camp3dLotSigns(FACTS, null)).toEqual(expected);
        expect(camp3dLotSigns(FACTS, {})).toEqual(expected);
    });

    it('follows the frame once it carries them: a sign stood late, a slot sold, a sign taken down', () => {
        expect(camp3dLotSigns(FACTS, { lotSigns: [{ slot: 1, label: 'For sale: plot 2' }, { slot: 2, label: 'Team Ember' }] })).toEqual([
            { slot: 1, x: 100, y: 200, label: 'For sale: plot 2' },
            { slot: 2, x: 140, y: 200, label: 'Team Ember' },
        ]);
        // An empty list is the road showing none (a visit with no host).
        expect(camp3dLotSigns(FACTS, { lotSigns: [] })).toEqual([]);
    });

    it('stands no slot the facts never placed, and none without facts', () => {
        expect(camp3dLotSigns(FACTS, { lotSigns: [{ slot: 7, label: 'Nowhere' }] })).toEqual([]);
        expect(camp3dLotSigns({}, { lotSigns: [{ slot: 0, label: 'For sale: plot 1' }] })).toEqual([]);
        expect(camp3dLotSigns(null, null)).toEqual([]);
    });

    it('lifts the words to the 2D label\'s foot: two px over the sign art\'s feet row', () => {
        expect(CAMP_3D_LOT_SIGN_CHIP_LIFT).toBeCloseTo((PLOT_SIGN_ART.feetRow + 2) * HOME_3D_WORLD_PER_PX, 12);
    });
});
