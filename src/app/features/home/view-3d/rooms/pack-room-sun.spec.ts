import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { sunThrough, type RoomWindow } from './pack-room-light';
import { SunShafts, sunAt } from './pack-room-sun';
import { SunMap } from './pack-room-sun-map';

const noon = { nightStrength: 0, duskMix: 0 };

describe('the light at a home\'s windows', () => {
    it('is warm by day, redder toward the evening, and faint and blue at night', () => {
        const [day, dusk, night] = [noon, { nightStrength: 0, duskMix: 1 }, { nightStrength: 1, duskMix: 0 }].map(sunAt);
        expect(day.color.r).toBeGreaterThan(day.color.b);
        expect(dusk.color.b / dusk.color.r).toBeLessThan(day.color.b / day.color.r);
        expect(night.color.b).toBeGreaterThan(night.color.r);
        expect(night.patch).toBeLessThan(dusk.patch);
        expect(night.shaft).toBeLessThan(day.shaft);
    });

    it('hangs in the air from the pane to the floor, thinner the further in', () => {
        const window: RoomWindow = { x: -2, y: 1.5, z: 0, axis: 'x', inward: 1, wide: 0.5, high: 0.5, toward: sunThrough('x', 1) };
        const shafts = new SunShafts([window], new SunMap([], new THREE.Box3()).uniforms);
        const at = shafts.mesh.geometry.getAttribute('position');
        const bright = shafts.mesh.geometry.getAttribute('bright');
        for (let i = 0; i < at.count; i++) {
            expect(at.getX(i)).toBeGreaterThan(-2);
            expect(at.getY(i)).toBeGreaterThan(-1e-6);
            if (i > 0) expect(bright.getX(i)).toBeLessThanOrEqual(bright.getX(i - 1));
        }
        shafts.show(sunAt(noon));
        expect((shafts.mesh.material.uniforms['uShaft'].value as THREE.Color).r).toBeCloseTo(sunAt(noon).shaft, 5);
        shafts.dispose();
    });

    it('has no beam to draw in a home without a window', () => {
        expect(new SunShafts([], new SunMap([], new THREE.Box3()).uniforms).mesh.visible).toBe(false);
    });
});
