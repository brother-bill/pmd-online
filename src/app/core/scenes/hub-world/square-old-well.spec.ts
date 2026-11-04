import { oldWellFootprint, oldWellLook, oldWellSheet, OLD_WELL_POINT } from './square-old-well';

describe('the Old Well (doc 68 §3.2 item 7)', () => {
    it('is hidden until the map lists it, gray until day 7, its colour after', () => {
        expect(oldWellLook({ listed: false, remembered: false })).toBe('hidden');
        expect(oldWellLook({ listed: true, remembered: false })).toBe('gray');
        expect(oldWellLook({ listed: true, remembered: true })).toBe('remembered');
        expect(oldWellSheet('gray')).toBe('Well_Old_Gray');
        expect(oldWellSheet('remembered')).toBe('Well_Old');
    });

    it('collides at its rim, under the art', () => {
        const rim = oldWellFootprint(52);
        expect(rim.y + rim.h).toBeLessThanOrEqual(OLD_WELL_POINT.y + 26);
        expect(rim.x).toBeLessThan(OLD_WELL_POINT.x);
        expect(rim.x + rim.w).toBeGreaterThan(OLD_WELL_POINT.x);
    });
});
