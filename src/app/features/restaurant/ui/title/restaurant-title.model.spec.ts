import { describe, expect, it } from 'vitest';
import { initKitchen } from '../../lib/kitchen/kitchen-machine';
import type { RestaurantCheckpoint } from '../../lib/kitchen/kitchen-run';
import { pauseConfirmOf, pauseDataOf, pauseOptions } from '../pause/restaurant-pause.model';
import { titleDataOf, titleOptions } from './restaurant-title.model';

const CHECKPOINT = { runId: 'rn1', day: 6, blueprintId: 'terrace' } as RestaurantCheckpoint;
const SOLO = [{ peer: 'aaa', species: 'Pikachu' }];
const MENU = ['apple_slices', 'oran_stew', 'sitrus_sizzle'];

describe('the title card (doc 45 §16.5)', () => {
    it('leads with Continue — Day N when the save holds a run', () => {
        const rows = titleOptions(titleDataOf([CHECKPOINT], true));
        expect(rows.map(row => row.choice)).toEqual(['continue', 'new', 'together', 'weekly', 'recipes', 'juiceBar', 'records', 'settings']);
        expect(rows[0].params).toEqual({ day: 6 });
        expect(rows[0].detailKey).toBe('story.restaurant.blueprint.terrace');
    });

    it('offers no Continue with nothing to continue, and Spinda\'s shift on a first visit', () => {
        const rows = titleOptions(titleDataOf(undefined, false));
        expect(rows.map(row => row.choice)).toEqual(['new', 'together', 'recipes', 'juiceBar', 'records', 'settings']);
        expect(rows[0].labelKey).toBe('story.restaurant.title.firstShift');
    });

    it('offers the Weekly Shift once Spinda\'s shift is worked, and not before (§20.3)', () => {
        expect(titleOptions(titleDataOf(undefined, false)).some(row => row.choice === 'weekly')).toBe(false);
        expect(titleOptions(titleDataOf(undefined, true)).find(row => row.choice === 'weekly')?.labelKey).toBe('story.restaurant.weekly.title');
    });

    it('says on Continue what that run has paid so far, and nothing when it has paid nothing (§16.4)', () => {
        const paid = titleOptions(titleDataOf([CHECKPOINT], true, 340))[0];
        expect(paid.noteKey).toBe('story.restaurant.title.paidSoFar');
        expect(paid.noteParams).toEqual({ money: 340 });
        expect(titleOptions(titleDataOf([CHECKPOINT], true))[0].noteKey).toBeUndefined();
        expect(titleDataOf(undefined, true, 340).continuePaid).toBe(0);
    });

    it('offers the Juice Bar above Records on every visit, the first one included (#6030)', () => {
        for (const data of [titleDataOf(undefined, false), titleDataOf([CHECKPOINT], true)]) {
            const choices = titleOptions(data).map(row => row.choice);
            expect(choices.indexOf('juiceBar')).toBe(choices.indexOf('records') - 1);
            expect(titleOptions(data).find(row => row.choice === 'juiceBar')?.labelKey).toBe('story.restaurant.title.juiceBar');
        }
    });
});

describe('the solo pause (doc 45 §12)', () => {
    it('offers Restart only while a day is served, and says whether leaving keeps the run', () => {
        const s = initKitchen({ seed: 3, blueprintId: 'diner', menu: MENU, chefs: SOLO, run: { dishes: MENU } });
        const unsaved = pauseDataOf(s, null);
        expect(pauseOptions(unsaved).map(row => row.choice)).toEqual(['resume', 'recipes', 'settings', 'restart', 'leave']);
        expect(pauseConfirmOf('leave', unsaved).bodyKey).toBe('story.restaurant.pause.leaveUnsavedBody');
        const planning = { ...s, phase: 'planning' as const };
        const saved = pauseDataOf(planning, 4);
        expect(pauseOptions(saved).map(row => row.choice)).toEqual(['resume', 'recipes', 'settings', 'leave']);
        expect(pauseConfirmOf('leave', saved).params).toEqual({ day: 4 });
    });
});
