import { FURNITURE_REGISTRY, getFurnitureDef } from '../../config/furniture-registry';
import { WEEDS_CLOVER_FURNITURE_ID, WEEDS_FURNITURE_ID, isFlowerRow } from '../../config/flower-genetics';
import { CROPS } from '../../config/crops.config';
import { headingPose, isGardenPiece, placementCoord, quantizeTile, snapPlacementCoord } from './placement-pose';

describe('placement pose (doc 73 §3, §5 H1)', () => {
    it('puts a coordinate on the 1/16-tile quantum, whole tiles untouched', () => {
        for (let n = -3; n <= 255; n++) expect(quantizeTile(n)).toBe(n);
        expect(quantizeTile(2.7)).toBe(2.6875);
        expect(quantizeTile(2.53)).toBe(2.5);
        expect(quantizeTile(255.97)).toBe(256);
        expect(Object.is(quantizeTile(-0.01), 0)).toBe(true);
    });

    it('knows the garden: every flower row, every crop bed and both weed patches, and nothing else', () => {
        const garden = Object.keys(FURNITURE_REGISTRY).filter(isGardenPiece);
        expect(garden).toContain(WEEDS_FURNITURE_ID);
        expect(garden).toContain(WEEDS_CLOVER_FURNITURE_ID);
        for (const id of Object.keys(FURNITURE_REGISTRY).filter(isFlowerRow)) expect(garden).toContain(id);
        for (const crop of Object.values(CROPS)) expect(garden).toContain(crop.bedId);
        for (const id of ['bed', 'table', 'crate', 'vase', 'rug_round']) expect(isGardenPiece(id)).toBe(false);
    });

    it('snaps a garden piece to its cell, and puts anything else on the quantum', () => {
        const bed = getFurnitureDef('flowers_town_1')!;
        const crate = getFurnitureDef('crate')!;
        expect(placementCoord(bed, 2.9)).toBe(2);
        expect(placementCoord(bed, 3)).toBe(3);
        expect(placementCoord(crate, 2.9)).toBe(2.875);
        expect(placementCoord(crate, 3)).toBe(3);
    });

    it('writes rot from a heading, wrapped onto whole degrees', () => {
        const crate = getFurnitureDef('crate')!; // four views
        expect(headingPose(crate, undefined)).toBeNull();
        expect(headingPose(crate, '90')).toBeNull();
        expect(headingPose(crate, Number.NaN)).toBeNull();
        expect(headingPose(crate, Number.POSITIVE_INFINITY)).toBeNull();
        expect(headingPose(crate, 0)).toEqual({ rot: 0, heading: 0 });
        expect(headingPose(crate, 270)).toEqual({ rot: 3, heading: 270 });
        expect(headingPose(crate, -90)).toEqual({ rot: 3, heading: 270 });
        expect(headingPose(crate, 450)).toEqual({ rot: 1, heading: 90 });
        expect(headingPose(crate, 44.6)).toEqual({ rot: 1, heading: 45 });
        expect(headingPose(crate, 44.4)).toEqual({ rot: 0, heading: 44 });
        expect(headingPose(crate, 359.6)).toEqual({ rot: 0, heading: 0 });
        for (let rot = 0; rot < 4; rot++) expect(headingPose(crate, rot * 90)).toEqual({ rot, heading: rot * 90 });
    });

    it('falls back to the authored front when the nearest turn has no art', () => {
        const fence = getFurnitureDef('fence')!; // two views
        expect(headingPose(fence, 80)).toEqual({ rot: 1, heading: 80 });
        expect(headingPose(fence, 180)).toEqual({ rot: 0, heading: 0 });
        const lamp = getFurnitureDef('lamp')!; // one view
        expect(headingPose(lamp, 30)).toEqual({ rot: 0, heading: 30 });
        expect(headingPose(lamp, 60)).toEqual({ rot: 0, heading: 0 });
    });

    it('turns a garden piece by quarter-turns only', () => {
        const bed = { ...getFurnitureDef('flowers_town_1')!, rotations: 4 as const };
        expect(headingPose(bed, 100)).toEqual({ rot: 1, heading: 90 });
        expect(headingPose(getFurnitureDef('flowers_town_1')!, 30)).toEqual({ rot: 0, heading: 0 });
    });
});

describe('a pointed coordinate under the editor\'s mode (doc 73 §6, H3)', () => {
    it('snaps to the cell it is in, or to the 1/16 step it is in under Free, and the two agree on the cell', () => {
        expect(snapPlacementCoord(3.3, 'snap')).toBe(3);
        expect(snapPlacementCoord(3.3, 'free')).toBe(3.25);
        expect(snapPlacementCoord(4.6, 'free')).toBe(4.5625);
        expect(snapPlacementCoord(-0.2, 'snap')).toBe(-1);
        expect(Object.is(snapPlacementCoord(-0, 'free'), 0)).toBe(true);
        for (let v = -2; v < 6; v += 0.37) expect(Math.floor(snapPlacementCoord(v, 'free'))).toBe(snapPlacementCoord(v, 'snap'));
        for (let n = 0; n < 16; n++) expect(snapPlacementCoord(n, 'free')).toBe(n);
    });
});
