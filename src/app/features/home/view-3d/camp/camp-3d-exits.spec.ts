import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import type { PlotExitFact } from '../../services/camp-3d-walk.service';
import { CAMP_3D } from '../../config/camp-3d.config';
import { campTestField, FLAT_YARD_ORIGIN } from '../../../../../testing/camp-3d-field';
import { CampExits } from './camp-3d-exits';
import { campWorld, exitTrail } from './camp-world';

/**
 * The camp's road home in 3D (owner playtest 2026-11-13: "The West Roads
 * have this issue too in 3d and 2d"). The test field is 320×320 painting
 * px, 10×10 world units; its road home leaves east, as every camp's does.
 */

const field = campTestField();
const ROAD_HOME: PlotExitFact = {
    dir: 'right',
    trigger: { x: 300, y: 150, w: 8, h: 16 },
    path: { x: 260, y: 150, w: 40, h: 16 },
};
const wpp = field.worldPerPx;

describe('the road home on the 3D ground', () => {
    it('runs a bare trail from the far end of the road patch, through the trigger, on into the bank', () => {
        const trail = exitTrail(ROAD_HOME);
        expect(trail.points).toEqual([[260, 158], [304, 158], [304 + CAMP_3D.exit.trailBeyondPx, 158]]);
        expect(trail.halfWidth).toBe(8);
        // A tall trigger keeps the trail a road's width, not a field's.
        expect(exitTrail({ ...ROAD_HOME, trigger: { x: 300, y: 0, w: 8, h: 216 } }).halfWidth).toBe(CAMP_3D.exit.trailHalfWidthPx.max);
        expect(exitTrail({ dir: 'up', trigger: { x: 100, y: 0, w: 4, h: 8 }, path: { x: 94, y: 8, w: 16, h: 40 } })).toEqual({
            points: [[102, 48], [102, 4], [102, 4 - CAMP_3D.exit.trailBeyondPx]],
            halfWidth: CAMP_3D.exit.trailHalfWidthPx.min,
        });
    });

    it('is dirt on the ground where it runs, and grass where it does not', () => {
        const without = campWorld(field, { yard: null, yardOrigin: FLAT_YARD_ORIGIN });
        const withRoad = campWorld(field, { yard: null, yardOrigin: FLAT_YARD_ORIGIN, exits: [ROAD_HOME] });
        const onRoad = [280 * wpp, 158 * wpp] as const;
        expect(withRoad.dirtWeight(...onRoad)).toBeGreaterThan(0.9);
        expect(withRoad.dirtWeight(...onRoad)).toBeGreaterThan(without.dirtWeight(...onRoad));
        expect(withRoad.dirtWeight(150 * wpp, 40 * wpp)).toBe(without.dirtWeight(150 * wpp, 40 * wpp));
    });
});

describe('CampExits', () => {
    const world = campWorld(field, { yard: null, yardOrigin: FLAT_YARD_ORIGIN, exits: [ROAD_HOME] });

    it('washes exactly the trigger on the ground and stands a shaft on its middle', () => {
        const exits = new CampExits(world, [ROAD_HOME]);
        const [wash] = exits.group.children.filter(child => child.name === 'camp-3d-exit-wash') as THREE.Mesh[];
        const position = wash.geometry.getAttribute('position');
        const xs = Array.from({ length: position.count }, (_, i) => position.getX(i) / wpp);
        const zs = Array.from({ length: position.count }, (_, i) => position.getZ(i) / wpp);
        expect(Math.min(...xs)).toBeCloseTo(300, 6);
        expect(Math.max(...xs)).toBeCloseTo(308, 6);
        expect(Math.min(...zs)).toBeCloseTo(150, 6);
        expect(Math.max(...zs)).toBeCloseTo(166, 6);
        for (let i = 0; i < position.count; i++) {
            expect(position.getY(i)).toBeCloseTo(world.walkHeightAt(position.getX(i), position.getZ(i)) + CAMP_3D.exit.wash.lift, 6);
        }
        expect(exits.beacons).toHaveLength(1);
        expect(exits.beacons[0].mesh.position.x).toBeCloseTo(304 * wpp, 6);
        expect(exits.beacons[0].mesh.position.z).toBeCloseTo(158 * wpp, 6);
        expect(exits.hiddenFromAo).toHaveLength(2);
        exits.dispose();
        expect(exits.beacons).toHaveLength(0);
    });

    it('brightens its shaft with the dark, by the time of day\'s blend', () => {
        const exits = new CampExits(world, [ROAD_HOME]);
        const { strength } = CAMP_3D.exit.beacon;
        const shaft = () => exits.beacons[0].mesh.material.uniforms['uStrength'].value as number;
        exits.setTime({ day: 0, golden: 0, night: 1 });
        expect(shaft()).toBeCloseTo(strength.night, 9);
        exits.setTime({ day: 0.5, golden: 0, night: 0.5 });
        expect(shaft()).toBeCloseTo((strength.day + strength.night) / 2, 9);
        exits.dispose();
    });

    it('draws nothing on a camp with no road of its own (a friend plot\'s lot view)', () => {
        const exits = new CampExits(world, []);
        expect(exits.group.children).toHaveLength(0);
        expect(exits.hiddenFromAo).toHaveLength(0);
        exits.dispose();
    });
});
