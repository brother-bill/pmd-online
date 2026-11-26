import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DISTRICT_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { lightingAtMinute, lightingPhaseAtMinute } from '../../../../shared/lib/lighting/lighting-clock';
import { rgbOf } from '../../../../shared/lib/lighting/light-map';
import { BUBBLE_DEPTH } from '../customers/customer-bubbles';
import { CAFE_LIGHT_DEPTH, cafeAmbient, cafeDayProgress, cafeLightMinute } from './cafe-daylight';

/** WCAG relative luminance of an sRGB colour given as 0..1 channels. */
function luminance({ r, g, b }: { r: number; g: number; b: number }): number {
    const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

describe("the café's light follows its service day (owner 2026-11-26)", () => {
    const state = (phase: 'countdown' | 'service' | 'lastOrders' | 'ended' | 'planning' | 'over', tick: number) => ({
        phase,
        tick,
        clock: { start: 60, lastOrders: 3060, end: 3660 },
    });

    it('reads the day off the service clock: 0 before the doors, 1 at the clock end and after, none without a service', () => {
        expect(cafeDayProgress(null)).toBeNull();
        expect(cafeDayProgress(state('countdown', 10))).toBe(0);
        expect(cafeDayProgress(state('planning', 9999))).toBe(0);
        expect(cafeDayProgress(state('service', 60))).toBe(0);
        expect(cafeDayProgress(state('service', 1860))).toBe(0.5);
        expect(cafeDayProgress(state('lastOrders', 3660))).toBe(1);
        // The closing room runs past the clock: still night.
        expect(cafeDayProgress(state('lastOrders', 4000))).toBe(1);
        expect(cafeDayProgress(state('ended', 0))).toBe(1);
    });

    it('runs morning → day → evening → night on the town keyframes, continuous and never backwards', () => {
        expect(lightingPhaseAtMinute(cafeLightMinute(0))).toBe('morning');
        expect(lightingPhaseAtMinute(cafeLightMinute(0.45))).toBe('day');
        expect(lightingPhaseAtMinute(cafeLightMinute(0.7))).toBe('evening');
        expect(lightingPhaseAtMinute(cafeLightMinute(1))).toBe('night');
        let last = -Infinity;
        for (let i = 0; i <= 1000; i++) {
            const minute = cafeLightMinute(i / 1000);
            expect(minute).toBeGreaterThanOrEqual(last);
            // Continuous: a thousandth of the day never moves the hour more than a minute and a half.
            if (i > 0) expect(minute - last).toBeLessThan(1.5);
            last = minute;
        }
    });

    it('keeps the room a lit room: the darkest frame is far lighter than the town night, and luma falls toward close', () => {
        const luma = (minute: number) => {
            const c = rgbOf(cafeAmbient(lightingAtMinute(minute)));
            return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
        };
        expect(luma(cafeLightMinute(0.2))).toBeCloseTo(1, 5);
        const night = luma(cafeLightMinute(1));
        expect(night).toBeGreaterThan(0.68);
        expect(night).toBeLessThan(0.85);
        expect(luma(cafeLightMinute(0.9))).toBeGreaterThan(night);
    });

    it('station tags (the light text it covers) keep AAA contrast against their stroke in the darkest frame', () => {
        // `stations-view.ts`: TAG_COLOUR #f4f1e4 and the lit tag #ffd54f, stroked black.
        const ambient = rgbOf(cafeAmbient(lightingAtMinute(cafeLightMinute(1))));
        for (const tag of [0xf4f1e4, 0xffd54f]) {
            const c = rgbOf(tag);
            const noon = contrast(luminance(c), 0);
            const night = contrast(luminance({ r: c.r * ambient.r, g: c.g * ambient.g, b: c.b * ambient.b }), 0);
            expect(night, tag.toString(16)).toBeGreaterThanOrEqual(7);
            expect(noon).toBeGreaterThan(night);
        }
    });

    it('draws over the room and every body, under every piece of the kitchen UI (rings, doneness arcs, prompts, FX, bubbles)', () => {
        // Bodies and furniture y-sort in DISTRICT_DEPTHS.actor's band; `above` art at 30.
        expect(CAFE_LIGHT_DEPTH).toBeGreaterThan(DISTRICT_DEPTHS.above);
        // The planning overlay (40), FX (stationLabel − 2), station UI and prompts (stationLabel − 1 …).
        for (const ui of [40, DISTRICT_DEPTHS.stationLabel - 2, DISTRICT_DEPTHS.stationLabel - 1.5, DISTRICT_DEPTHS.stationLabel - 1, BUBBLE_DEPTH]) {
            expect(CAFE_LIGHT_DEPTH).toBeLessThan(ui);
        }
    });

    it('is tuned in balance', () => {
        const L = BALANCE.restaurant.cafeLight;
        expect(L.minutes[0]).toEqual({ at: 0, minute: 420 });
        expect(L.minutes.at(-1)).toEqual({ at: 1, minute: 1260 });
        expect(L.indoorShare).toBeGreaterThan(0);
        expect(L.indoorShare).toBeLessThan(1);
    });
});
