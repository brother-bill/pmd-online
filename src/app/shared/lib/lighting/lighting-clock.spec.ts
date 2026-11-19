import { describe, expect, it } from 'vitest';
import { inProcessTimezone } from '../../../../testing/civil-time';
import { BALANCE } from '../../config/balance.config';
import { LIGHTING_PHASES, emissionForDusk, lightingAtMinute, lightingAtTime, lightingPhaseAtMinute, lightingPhaseAtTime, lightingSpanAtMinute } from './lighting-clock';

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

    describe('the phase the hub clock names', () => {
        it('is the keyframe stretch the lighting is easing through, one phase per keyframe', () => {
            expect(LIGHTING_PHASES).toEqual(['dawn', 'morning', 'day', 'evening', 'dusk', 'night']);
            expect(lightingPhaseAtMinute(4 * 60)).toBe('night');
            expect(lightingPhaseAtMinute(5 * 60)).toBe('dawn');
            expect(lightingPhaseAtMinute(6 * 60 + 59)).toBe('dawn');
            expect(lightingPhaseAtMinute(7 * 60)).toBe('morning');
            expect(lightingPhaseAtMinute(12 * 60)).toBe('day');
            expect(lightingPhaseAtMinute(17 * 60)).toBe('evening');
            expect(lightingPhaseAtMinute(20 * 60)).toBe('dusk');
            expect(lightingPhaseAtMinute(21 * 60)).toBe('night');
            expect(lightingPhaseAtMinute(-1)).toBe('night');
            expect(lightingPhaseAtMinute(1440 + 12 * 60)).toBe('day');
        });
        it('agrees with the frame at every minute: night and dusk are dark, day is untinted', () => {
            for (let minute = 0; minute < 1440; minute += 7) {
                const frame = lightingAtMinute(minute);
                const phase = lightingPhaseAtMinute(minute);
                if (phase === 'day') expect(frame.duskMix, `${minute}`).toBe(0);
                if (phase === 'night') expect(frame.duskMix, `${minute}`).toBe(1);
                if (phase === 'dusk') expect(frame.duskMix, `${minute}`).toBe(1);
            }
        });
        it('is day when the profile is always daytime, as the frame is', () => {
            expect(lightingPhaseAtMinute(22 * 60, { alwaysDaytime: true })).toBe('day');
            expect(lightingAtMinute(22 * 60, { alwaysDaytime: true }).duskMix).toBe(0);
        });
        it('reads an instant at New York civil time, like the frame', () => {
            // 01:30Z on 16 July is 21:30 EDT: night in New York whatever the device zone.
            const instant = new Date('2026-07-16T01:30:00Z');
            inProcessTimezone('Asia/Tokyo', instant, () => expect(lightingPhaseAtTime(instant)).toBe('night'));
        });
    });
});

describe('lightingSpanAtMinute', () => {
    it('is the span the frame eases through: its keyframes, and the duskMix between them', () => {
        const frames = BALANCE.lighting.keyframes;
        for (let minute = 0; minute < 24 * 60; minute += 17) {
            const { from, to, mix } = lightingSpanAtMinute(minute);
            expect(to).toBe((from + 1) % frames.length);
            expect(lightingPhaseAtMinute(minute)).toBe(frames[from].phase);
            expect(mix).toBeGreaterThanOrEqual(0);
            expect(mix).toBeLessThanOrEqual(1);
            const dusk = frames[from].dusk + (frames[to].dusk - frames[from].dusk) * mix;
            expect(lightingAtMinute(minute).duskMix, `minute ${minute}`).toBeCloseTo(dusk, 9);
        }
    });

    it('is cyclic, and starts each span at 0', () => {
        expect(lightingSpanAtMinute(-1)).toEqual(lightingSpanAtMinute(1439));
        for (const [index, frame] of BALANCE.lighting.keyframes.entries()) {
            expect(lightingSpanAtMinute(frame.minute)).toEqual({ from: index, to: (index + 1) % BALANCE.lighting.keyframes.length, mix: 0 });
        }
    });
});
