import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../../../shared/config/balance.config';
import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_3D_VFX } from '../../config/camp-3d-vfx.config';
import {
    asCampTimeBlend,
    campTimeAtMinute,
    campTimeAtTime,
    campTimeBlend,
    campTimeDistance,
    CAMP_TIMES,
    mixByTime,
    nearestCampTime,
    type CampTimeBlend,
} from './camp-time-of-day';

/** The camp's time of day on the town's clock (`CAMP_3D.timeCurve`). */

const DAY = 24 * 60;
const sum = (blend: CampTimeBlend) => blend.day + blend.golden + blend.night;

describe('campTimeAtMinute', () => {
    it('is each keyframe\'s blend at that keyframe', () => {
        for (const frame of BALANCE.lighting.keyframes) {
            const blend = campTimeAtMinute(frame.minute);
            const expected = CAMP_3D.timeCurve[frame.phase];
            for (const time of CAMP_TIMES) expect(blend[time], `${frame.phase} ${time}`).toBeCloseTo(expected[time], 9);
        }
    });

    it('is a blend all day: no share below 0, and the shares sum to 1', () => {
        for (let minute = 0; minute < DAY; minute += 7) {
            const blend = campTimeAtMinute(minute);
            expect(sum(blend)).toBeCloseTo(1, 9);
            for (const time of CAMP_TIMES) expect(blend[time]).toBeGreaterThanOrEqual(0);
        }
    });

    it('is smooth: a minute never moves any share by more than 2%, keyframes and midnight included', () => {
        let worst = 0;
        for (let minute = 0; minute <= DAY; minute += 1) {
            worst = Math.max(worst, campTimeDistance(campTimeAtMinute(minute - 1), campTimeAtMinute(minute)));
        }
        expect(worst).toBeLessThan(0.02);
    });

    it('reads as the day it is: the day row at noon\'s side, golden hour at 16:00, mostly night by dusk, the night at 23:00 and 04:00', () => {
        expect(nearestCampTime(campTimeAtMinute(10 * 60))).toBe('day');
        expect(campTimeAtMinute(16 * 60).golden).toBeCloseTo(1, 9);
        const dusk = campTimeAtMinute(19 * 60);
        expect(dusk.night).toBeGreaterThan(dusk.golden);
        expect(dusk.golden).toBeGreaterThan(0.3);
        expect(campTimeAtMinute(23 * 60)).toEqual({ day: 0, golden: 0, night: 1 });
        expect(campTimeAtMinute(4 * 60)).toEqual({ day: 0, golden: 0, night: 1 });
        // The morning carries some of golden hour's warmth.
        expect(campTimeAtMinute(7 * 60).golden).toBeGreaterThan(0.3);
    });

    it('changes its nearest row three times a day, so the billboards are baked three times a day', () => {
        let changes = 0;
        let last = nearestCampTime(campTimeAtMinute(0));
        for (let minute = 1; minute <= DAY; minute += 1) {
            const now = nearestCampTime(campTimeAtMinute(minute));
            if (now !== last) changes += 1;
            last = now;
        }
        expect(changes).toBe(3);
    });

    it('is the day row whole when the player keeps it daytime, and never moves for reduced motion', () => {
        expect(campTimeAtMinute(23 * 60, { alwaysDaytime: true })).toEqual(campTimeBlend('day'));
        expect(campTimeAtMinute(Number.NaN)).toEqual(campTimeBlend('day'));
        expect(campTimeAtMinute(17 * 60, { reducedMotion: true })).toEqual(campTimeAtMinute(17 * 60));
    });

    it('reads an instant at its New York civil time', () => {
        // 21:30Z on 18 November is 16:30 EST.
        expect(campTimeAtTime(new Date('2026-11-18T21:30:00Z'))).toEqual(campTimeAtMinute(16.5 * 60));
    });
});

describe('the blend helpers', () => {
    it('makes a row whole, and takes a blend as it is', () => {
        expect(campTimeBlend('golden')).toEqual({ day: 0, golden: 1, night: 0 });
        const blend = { day: 0.25, golden: 0.25, night: 0.5 };
        expect(asCampTimeBlend(blend)).toBe(blend);
        expect(asCampTimeBlend('night')).toEqual({ day: 0, golden: 0, night: 1 });
    });

    it('names the row with the most of it, a tie the earlier', () => {
        expect(nearestCampTime({ day: 0.2, golden: 0.3, night: 0.5 })).toBe('night');
        expect(nearestCampTime({ day: 0.5, golden: 0.5, night: 0 })).toBe('day');
    });

    it('mixes a per-row number by the blend', () => {
        expect(mixByTime(CAMP_3D_VFX.fire.timeFactor, campTimeBlend('night'))).toBe(CAMP_3D_VFX.fire.timeFactor.night);
        expect(mixByTime({ day: 0, golden: 1, night: 3 }, { day: 0.5, golden: 0.25, night: 0.25 })).toBeCloseTo(1, 9);
    });
});
