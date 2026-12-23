import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { usePacks } from './pack-assets';
import { campSeasonFor, campWearsPack, DEV_SEASON_KEY, pinnedSeason, pinSeason, seasonOfDay } from './pack-seasons.config';

describe('pack seasons', () => {
    beforeEach(() => localStorage.clear());
    afterEach(() => usePacks(false));

    it('puts every month in its season', () => {
        const months = Array.from({ length: 12 }, (_, i) => seasonOfDay(`2026-${String(i + 1).padStart(2, '0')}-15`));
        expect(months).toEqual([
            'winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter',
        ]);
    });

    it('leaves every camp as it is until the packs are on', () => {
        expect(campSeasonFor('forest', '2026-04-01')).toBeNull();
        usePacks();
        expect(campSeasonFor('forest', '2026-04-01')).toBe('spring');
        expect(campSeasonFor('snow', '2026-04-01')).toBe('winter');
        expect(campSeasonFor('canyon', '2026-04-01')).toBeNull();
        expect(campSeasonFor('pond', '2026-04-01')).toBe('spring');
        // It wears the pack's landmarks all the same.
        expect(campWearsPack('canyon')).toBe(true);
    });

    it('holds a pinned season over the calendar, and forgets it', () => {
        usePacks();
        pinSeason('winter');
        expect(campSeasonFor('forest', '2026-07-01')).toBe('winter');
        pinSeason(null);
        expect(campSeasonFor('forest', '2026-07-01')).toBe('summer');
        localStorage.setItem(DEV_SEASON_KEY, 'monsoon');
        expect(pinnedSeason()).toBeNull();
    });
});
