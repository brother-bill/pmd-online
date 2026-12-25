import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { gameDayKey, gameWeekKey } from '@singularity/pmd-contracts';

import { usePacks } from './pack-assets';
import { campSeasonFor, campWearsPack, DEV_SEASON_KEY, pinnedSeason, pinSeason, seasonOfDay } from './pack-seasons.config';

describe('pack seasons', () => {
    beforeEach(() => localStorage.clear());
    afterEach(() => usePacks(false));

    it('gives every week the next season, over the end of a year too', () => {
        expect(['2026-12-21', '2026-12-27', '2026-12-28', '2027-01-04', '2027-01-11', '2027-01-18'].map(seasonOfDay))
            .toEqual(['winter', 'winter', 'spring', 'summer', 'autumn', 'winter']);
        expect(seasonOfDay('2025-12-22')).toBe('winter');
    });

    it('changes the season when the raid changes, and at no other time', () => {
        const hour = 3_600_000;
        // Two years by the hour, over both clock changes and a year of 53 weeks.
        let before = new Date('2026-06-01T00:00:00Z');
        for (let at = before.getTime() + hour; at < Date.parse('2028-06-01T00:00:00Z'); at += hour) {
            const now = new Date(at);
            const turned = seasonOfDay(gameDayKey(now)) !== seasonOfDay(gameDayKey(before));
            if (turned !== (gameWeekKey(now) !== gameWeekKey(before))) expect.fail(now.toISOString());
            before = now;
        }
    });

    it('leaves every camp as it is until the packs are on', () => {
        expect(campSeasonFor('forest', '2026-04-01')).toBeNull();
        usePacks();
        expect(campSeasonFor('forest', '2026-12-28')).toBe('spring');
        expect(campSeasonFor('snow', '2026-12-28')).toBe('winter');
        expect(campSeasonFor('canyon', '2026-04-01')).toBeNull();
        expect(campSeasonFor('pond', '2026-12-28')).toBe('spring');
        // It wears the pack's landmarks all the same.
        expect(campWearsPack('canyon')).toBe(true);
    });

    it('holds a pinned season over the week\'s, and forgets it', () => {
        usePacks();
        pinSeason('winter');
        expect(campSeasonFor('forest', '2027-01-04')).toBe('winter');
        pinSeason(null);
        expect(campSeasonFor('forest', '2027-01-04')).toBe('summer');
        localStorage.setItem(DEV_SEASON_KEY, 'monsoon');
        expect(pinnedSeason()).toBeNull();
    });
});
