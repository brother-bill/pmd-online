import { describe, expect, it } from 'vitest';

import { besideView, clearestView, type ViewAngle } from './pack-room-view';

const NOW: ViewAngle = { az: 1, polar: 1 };

describe('the look at a chosen piece', () => {
    it('stays as it is while the piece is well seen', () => {
        expect(clearestView(NOW, [0.5], () => 0.1)).toBe(NOW);
    });

    it('turns no further than to where the piece is in sight', () => {
        // Behind a wall from every way less than a quarter turn to the left of here.
        const view = clearestView(NOW, [], ({ az }) => (az > 1 + Math.PI / 2 - 0.01 ? 0 : 1));
        expect(view.az).toBeCloseTo(1 + Math.PI / 2, 5);
        expect(view.polar).toBe(1);
    });

    it('looks from higher up where no turn helps', () => {
        expect(clearestView(NOW, [0.5], ({ polar }) => (polar < 0.8 ? 0 : 1))).toEqual({ az: 1, polar: 0.5 });
    });

    it('stays where nothing is any better', () => {
        expect(clearestView(NOW, [0.5], () => 1)).toBe(NOW);
    });
});

describe('where the Pokémon stands by a chosen piece', () => {
    it('is beside it or behind it, never before the lens', () => {
        const az = 0.7;
        for (const { x, z } of besideView({ x: 2, z: 3 }, 1.5, az)) {
            expect(Math.hypot(x - 2, z - 3)).toBeCloseTo(1.5, 6);
            // Toward the lens is (sin az, cos az).
            expect((x - 2) * Math.sin(az) + (z - 3) * Math.cos(az)).toBeLessThanOrEqual(1e-6);
        }
    });
});
