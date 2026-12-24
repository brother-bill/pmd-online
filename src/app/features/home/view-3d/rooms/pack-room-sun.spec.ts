import { describe, expect, it } from 'vitest';

import { sunThrough, type RoomWindow } from './pack-room-light';
import { SunShafts, sunAt } from './pack-room-sun';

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

    it('hangs in the air from the pane to the floor, into the room', () => {
        const window: RoomWindow = { x: -2, y: 1.5, z: 0, axis: 'x', inward: 1, wide: 0.5, high: 0.5, toward: sunThrough('x', 1) };
        const shafts = new SunShafts([window]);
        const at = shafts.mesh.geometry.getAttribute('position');
        const bright = shafts.mesh.geometry.getAttribute('color');
        for (let i = 0; i < at.count; i++) {
            expect(at.getX(i)).toBeGreaterThanOrEqual(-2);
            expect(at.getY(i)).toBeGreaterThan(-1e-6);
            if (bright.getX(i) === 0) expect(at.getY(i)).toBeCloseTo(0, 5);
            if (bright.getX(i) === 1) expect(at.getX(i)).toBe(-2);
        }
        shafts.show(sunAt(noon));
        expect(shafts.mesh.material.color.r).toBeCloseTo(sunAt(noon).shaft, 5);
        shafts.dispose();
    });

    it('has no beam to draw in a home without a window', () => {
        expect(new SunShafts([]).mesh.visible).toBe(false);
    });
});
