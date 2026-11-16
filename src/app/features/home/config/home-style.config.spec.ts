import { describe, expect, it } from 'vitest';
import { lightingAtMinute } from '../../../shared/lib/lighting/lighting-clock';
import { BALANCE } from '../../../shared/config/balance.config';
import { ambientAtHour, homeStyleAmbient } from './home-style.config';
import { LIGHT_TINT } from '../../../shared/config/room-effects.config';

const blue = (colour: number) => colour & 0xff;
const red = (colour: number) => (colour >> 16) & 0xff;

describe('the interior ambient leans toward the hour outside (owner 2026-10-13)', () => {
    const house = homeStyleAmbient('house');

    it('is the style’s own tint at noon', () => {
        expect(ambientAtHour(house, lightingAtMinute(12 * 60))).toEqual(house);
    });

    it('is cooler and a little heavier at night, by no more than the tuning allows', () => {
        const night = ambientAtHour(house, lightingAtMinute(23 * 60));
        expect(blue(night.colour)).toBeGreaterThan(blue(house.colour));
        expect(red(night.colour)).toBeLessThan(red(house.colour));
        expect(night.alpha).toBeCloseTo(house.alpha + BALANCE.homeInterior.hourBias.nightAlpha);
    });

    it('never covers labels harder than the heaviest declared room light', () => {
        const cap = Math.max(...Object.values(LIGHT_TINT).map(tint => tint.alpha));
        for (const style of Object.values(BALANCE.homeInterior.styles)) {
            for (let hour = 0; hour < 24; hour++) {
                expect(ambientAtHour(style.ambient, lightingAtMinute(hour * 60)).alpha).toBeLessThanOrEqual(cap);
            }
        }
    });
});
