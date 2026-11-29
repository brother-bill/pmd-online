import { TestBed } from '@angular/core/testing';
import { STORY_DEV_BACKUP_KEY, StoryDevStateService } from './story-dev-state.service';

/**
 * Who parked the real save (a Team Log scene ledger replay parks it here too,
 * `SceneLedgerStageService`): every hold reads `active`, the story browser
 * reads `devSlot` and the replay `replaying`. `localStorage` is reset per test
 * (`worker-state.setup.ts`).
 */
describe('StoryDevStateService: who parked the save', () => {
    function fresh(): StoryDevStateService {
        TestBed.resetTestingModule();
        return TestBed.inject(StoryDevStateService);
    }

    it('nothing parked: no hold, no slot, no replay', () => {
        const state = fresh();
        expect(state.active()).toBe(false);
        expect(state.kind()).toBeNull();
        expect(state.devSlot()).toBe(false);
        expect(state.replaying()).toBe(false);
    });

    it("a replay's backup holds like the slot's, but is not the story browser's slot", () => {
        const state = fresh();
        expect(state.writeBackup({ save: {} }, new Date('2026-11-29T00:00:00Z'), 'replay')).toBe(true);
        expect(state.active()).toBe(true);
        expect(state.replaying()).toBe(true);
        expect(state.devSlot()).toBe(false);
        expect(state.readBackup()).toEqual({ takenAt: '2026-11-29T00:00:00.000Z', blob: { save: {} }, kind: 'replay' });
    });

    it('the dev slot is the default kind', () => {
        const state = fresh();
        expect(state.writeBackup({ any: 1 })).toBe(true);
        expect(state.devSlot()).toBe(true);
        expect(state.replaying()).toBe(false);
        expect(state.readBackup()?.kind).toBe('dev');
    });

    it('a backup from before replays (no kind) reads as the dev slot at boot', () => {
        localStorage.setItem(STORY_DEV_BACKUP_KEY, JSON.stringify({ takenAt: 'x', blob: {} }));
        const state = fresh();
        expect(state.devSlot()).toBe(true);
        expect(state.readBackup()?.kind).toBe('dev');
    });

    it("a replay's backup left by a reload reads as a replay at boot", () => {
        localStorage.setItem(STORY_DEV_BACKUP_KEY, JSON.stringify({ takenAt: 'x', blob: {}, kind: 'replay' }));
        expect(fresh().replaying()).toBe(true);
    });

    it('clearing the backup ends the hold and runs what waited for it', () => {
        const state = fresh();
        state.writeBackup({}, new Date(), 'replay');
        const ran = vi.fn();
        state.whenInactive(ran);
        expect(ran).not.toHaveBeenCalled();
        state.clearBackup();
        expect(state.active()).toBe(false);
        expect(state.replaying()).toBe(false);
        expect(ran).toHaveBeenCalledOnce();
    });
});
