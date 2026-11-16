import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    DAMAGING_WEATHER,
    isDamagingWeather,
    weatherChipImmune,
    weatherSightRange,
} from './weather-rules';

/**
 * The floor-weather rules three systems share (doc 17): the chip tick and
 * the regen pause in `turn-engine`, the duration pick in `dungeon.scene`,
 * and the AI's sight in `enemy-ai`. Before this table each of them spelled
 * "sandstorm or hail, unless Rock/Ground/Steel or Ice" out by hand.
 */
describe('damaging weather', () => {
    it('chips for sandstorm, hail and snow — and nothing else', () => {
        expect([...DAMAGING_WEATHER].sort()).toEqual(['hail', 'sandstorm', 'snow']);
        for (const weather of ['sandstorm', 'hail', 'snow']) {
            expect(isDamagingWeather(weather)).toBe(true);
        }
        for (const weather of ['sunny', 'rain', 'fog', 'cloudy', null, undefined, '']) {
            expect(isDamagingWeather(weather)).toBe(false);
        }
    });

    it('sandstorm spares Rock/Ground/Steel, hail AND snow spare Ice', () => {
        expect(weatherChipImmune(['Rock'], 'sandstorm')).toBe(true);
        expect(weatherChipImmune(['Ground', 'Flying'], 'sandstorm')).toBe(true);
        expect(weatherChipImmune(['Steel'], 'sandstorm')).toBe(true);
        expect(weatherChipImmune(['Ice'], 'sandstorm')).toBe(false);

        for (const weather of ['hail', 'snow']) {
            expect(weatherChipImmune(['Ice'], weather)).toBe(true);
            expect(weatherChipImmune(['Water', 'Ice'], weather)).toBe(true);
            expect(weatherChipImmune(['Rock'], weather)).toBe(false);
        }
    });

    it('a weather that does not chip cannot hurt anyone', () => {
        // The regen pause asks this for whatever weather is up, including
        // clear — "immune" has to mean "takes no chip" there, not "unknown".
        expect(weatherChipImmune(['Normal'], 'fog')).toBe(true);
        expect(weatherChipImmune(['Normal'], null)).toBe(true);
        expect(weatherChipImmune(undefined, 'sandstorm')).toBe(false);
    });
});

describe('fog cuts what the mobs can see', () => {
    it('halves an enemy sight radius, room and corridor alike', () => {
        expect(weatherSightRange(BALANCE.roomSight, 'fog', true)).toBe(
            Math.round(BALANCE.roomSight * BALANCE.fogSightScalar),
        );
        expect(weatherSightRange(8, 'fog', true)).toBe(4);
        expect(weatherSightRange(2, 'fog', true)).toBe(1);
    });

    it('leaves allies and every other weather at full range', () => {
        expect(weatherSightRange(8, 'fog', false)).toBe(8);
        for (const weather of ['sunny', 'rain', 'hail', 'snow', 'cloudy', null]) {
            expect(weatherSightRange(8, weather, true)).toBe(8);
        }
    });

    it('never blinds an enemy to the tile next to it', () => {
        expect(weatherSightRange(1, 'fog', true)).toBe(1);
        expect(weatherSightRange(0, 'fog', true)).toBe(1);
    });
});
