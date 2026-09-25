import { describe, expect, it } from 'vitest';

import { directionFor } from './cafe-3d-view.component';

describe('Café 3D input adapter (doc 48)', () => {
    it('maps the shared orbit controller pull onto the kitchen wire directions', () => {
        expect(directionFor(0, -1)).toBe(1);
        expect(directionFor(1, -1)).toBe(2);
        expect(directionFor(1, 0)).toBe(3);
        expect(directionFor(0, 1)).toBe(5);
        expect(directionFor(-1, 0)).toBe(7);
    });

    it('keeps stick drift stopped and allows diagonals with one weak axis', () => {
        expect(directionFor(0.2, -0.2)).toBe(0);
        expect(directionFor(0.9, -0.5)).toBe(2);
    });
});
