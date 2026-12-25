import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { sunThrough, type RoomWindow } from './pack-room-light';
import { SunShafts, sunAt } from './pack-room-sun';
import { SunMap } from './pack-room-sun-map';

const noon = { nightStrength: 0, duskMix: 0 };
const dawn = { nightStrength: 0, duskMix: 0, tint: 0xd4e8ff };
const evening = { nightStrength: 0, duskMix: 1 };
const midnight = { nightStrength: 1, duskMix: 1 };
const lum = ({ r, g, b }: THREE.Color): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

describe('the light at a home\'s windows', () => {
    const [morning, day, dusk, night] = [dawn, noon, evening, midnight].map(sunAt);

    it('is warm by day, redder toward the evening, and faint and blue at night', () => {
        expect(day.color.r).toBeGreaterThan(day.color.b);
        expect(dusk.color.b / dusk.color.r).toBeLessThan(day.color.b / day.color.r);
        expect(night.color.b).toBeGreaterThan(night.color.r);
        expect(night.patch).toBeLessThan(dusk.patch);
        expect(night.shaft).toBeLessThan(day.shaft);
    });

    it('comes in low from one side in the morning, high at noon, and low from the other side in the evening', () => {
        expect(morning.slant.down).toBeLessThan(day.slant.down);
        expect(dusk.slant.down).toBeLessThan(day.slant.down);
        expect(morning.slant.along).toBeLessThan(0);
        expect(dusk.slant.along).toBeGreaterThan(0.2);
    });

    it('leaves the sun something to do: what is out of it is darker than what is in it', () => {
        for (const { shade } of [morning, day, dusk, night]) expect(shade).toBeLessThan(0.65);
        expect(night.shade).toBeLessThan(day.shade);
    });

    it('is on a Pokémon too: dimmer and bluer at night, warmer in the evening, brighter in the sun', () => {
        expect(lum(night.body)).toBeLessThan(lum(day.body) * 0.5);
        expect(night.body.b).toBeGreaterThan(night.body.r);
        expect(dusk.body.r / dusk.body.b).toBeGreaterThan(day.body.r / day.body.b);
        for (const { bodySun } of [morning, day, dusk, night]) expect(lum(bodySun)).toBeGreaterThan(0.05);
    });
});

describe('the beams in a home', () => {
    const window: RoomWindow = { x: -2, y: 1.5, z: 0, axis: 'x', inward: 1, wide: 0.5, high: 0.5, toward: sunThrough('x', 1, sunAt(noon).slant) };
    const uniforms = new SunMap(new THREE.Box3()).uniforms;

    it('are many slices where shadows are drawn, and one a window where they are not', () => {
        const shafts = new SunShafts(uniforms);
        shafts.aim([{ window, way: 0, open: 1 }, { window: { ...window, z: 1.5 }, way: 0, open: 0.5 }]);
        const all = shafts.mesh.geometry.getAttribute('position').count;
        shafts.ready(true);
        expect(shafts.mesh.visible).toBe(true);
        expect(shafts.mesh.geometry.drawRange.count).toBe(all);
        shafts.ready(false);
        expect(shafts.mesh.geometry.drawRange.count).toBe(2 * 6);
        // The first slice of each window, not two of the first one's.
        const middle = shafts.mesh.geometry.getAttribute('middle');
        expect([middle.getZ(0), middle.getZ(6)]).toEqual([0, 1.5]);
        shafts.dispose();
    });

    it('are as strong as the hour has them', () => {
        const shafts = new SunShafts(uniforms);
        const strong = (hour: Parameters<typeof sunAt>[0]): number => {
            shafts.show(sunAt(hour));
            return lum(shafts.mesh.material.uniforms['uShaft'].value as THREE.Color);
        };
        expect(strong(midnight)).toBeLessThan(strong(noon));
        expect(strong(midnight)).toBeGreaterThan(0);
        shafts.dispose();
    });

    it('are none in a home without a window', () => {
        const shafts = new SunShafts(uniforms);
        shafts.aim([]);
        shafts.ready(true);
        expect(shafts.mesh.visible).toBe(false);
    });
});
