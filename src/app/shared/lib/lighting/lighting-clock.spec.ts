import { describe, expect, it } from 'vitest';
import { inProcessTimezone } from '../../../../testing/civil-time';
import { BALANCE } from '../../config/balance.config';
import { emissionForDusk, lightingAtMinute, lightingAtTime } from './lighting-clock';

describe('outdoor civil clock', () => {
    it('reads the injected instant in New York time, including seconds, rather than a gameplay counter', () => {
        // 20:00:30Z on 1 May is 16:00:30 EDT.
        const date = new Date('2026-05-01T20:00:30Z');
        expect(lightingAtTime(date)).toEqual(lightingAtMinute(960.5, {}, date.getTime()));
        expect(lightingAtTime(new Date('2026-05-01T14:00:00Z'))).toMatchObject({ tint: 0xffffff, duskMix: 0 });
    });
    it('follows New York daylight saving: 23:00Z is 19:00 under EDT and 18:00 under EST', () => {
        const summer = new Date('2026-07-15T23:00:00Z');
        const winter = new Date('2026-01-15T23:00:00Z');
        expect(lightingAtTime(summer)).toEqual(lightingAtMinute(19 * 60, {}, summer.getTime()));
        expect(lightingAtTime(winter)).toEqual(lightingAtMinute(18 * 60, {}, winter.getTime()));
        // Full dusk in July at that instant; in January, an hour short of it.
        expect(lightingAtTime(summer).duskMix).toBe(1);
        expect(lightingAtTime(winter).duskMix).toBeLessThan(1);
    });
    it("gives one instant the same frame whatever this device's zone", () => {
        const instant = new Date('2026-07-15T23:00:00Z');
        const expected = lightingAtTime(instant);
        for (const [zone, offset] of [['Asia/Tokyo', -540], ['America/Los_Angeles', 420], ['Europe/London', -60], ['UTC', 0]] as const) {
            inProcessTimezone(zone, instant, actual => {
                expect(actual, zone).toBe(offset);
                expect(lightingAtTime(instant), zone).toEqual(expected);
            });
        }
    });
    it('is cyclic and continuous at midnight and every keyframe', () => {
        expect(lightingAtMinute(-1)).toEqual(lightingAtMinute(1439));
        expect(lightingAtMinute(1440)).toEqual(lightingAtMinute(0));
        for (const minute of [0, ...BALANCE.lighting.keyframes.map(frame => frame.minute)]) {
            const before = lightingAtMinute(minute - 0.001), after = lightingAtMinute(minute + 0.001);
            expect(before.duskMix).toBeCloseTo(after.duskMix, 5);
            expect(before.nightStrength).toBeCloseTo(after.nightStrength, 5);
            expect(before.shadow.x).toBeCloseTo(after.shadow.x, 5);
            expect(before.tint).toBe(after.tint);
        }
    });
    it('has cool morning, neutral day, golden afternoon, dusk and night', () => {
        expect(lightingAtMinute(420).tint).toBe(0xd4e8ff);
        expect(lightingAtMinute(600).shadow).toEqual({ x: 0, y: 0 });
        expect(lightingAtMinute(960).shadow.x).toBeGreaterThan(0);
        expect(lightingAtMinute(1140)).toMatchObject({ duskMix: 1, nightStrength: 0 });
        expect(lightingAtMinute(1260)).toMatchObject({ duskMix: 1, nightStrength: 1 });
    });
    it('starts emission strictly above the dusk threshold, easing from zero', () => {
        expect(emissionForDusk(0)).toBe(0);
        expect(emissionForDusk(0.35)).toBe(0);
        expect(emissionForDusk(0.350001)).toBeGreaterThan(0);
        expect(emissionForDusk(0.350001)).toBeLessThan(0.00001);
        expect(emissionForDusk(1)).toBe(1);
    });
    it('keeps steady light and civil transitions in reduced motion; daytime is entirely neutral', () => {
        expect(lightingAtMinute(1260, { reducedMotion: true }, 125)).toEqual(lightingAtMinute(1260, { reducedMotion: true }, 500));
        expect(lightingAtMinute(1260, {}, 125).lightModulation).not.toBe(1);
        expect(lightingAtMinute(1200, { reducedMotion: true }).nightStrength).toBeGreaterThan(0);
        for (const minute of [300, 420, 960, 1140, 1260]) {
            expect(lightingAtMinute(minute, { alwaysDaytime: true }, 125)).toEqual(lightingAtMinute(600));
        }
    });
});
