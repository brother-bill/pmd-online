import { TestBed } from '@angular/core/testing';
import { STORY_DEV_COVERAGE_KEY, StoryDevCoverageService } from './story-dev-coverage.service';

describe('StoryDevCoverageService', () => {
    it('keeps a tick and notes across a new service', () => {
        const coverage = TestBed.inject(StoryDevCoverageService);
        coverage.setReviewed('beat:act1.awakening', true, new Date('2026-10-26T00:00:00Z'));
        coverage.setNotes('beat:act1.awakening', 'Portrait late on line 3');
        TestBed.resetTestingModule();
        const again = TestBed.inject(StoryDevCoverageService);
        expect(again.mark('beat:act1.awakening')).toMatchObject({ reviewed: true, notes: 'Portrait late on line 3' });
    });

    it('drops a mark that is unticked and empty', () => {
        const coverage = TestBed.inject(StoryDevCoverageService);
        coverage.setReviewed('quest:x', true);
        coverage.setReviewed('quest:x', false);
        expect(coverage.mark('quest:x')).toBeUndefined();
        expect(JSON.parse(localStorage.getItem(STORY_DEV_COVERAGE_KEY) ?? '{}')).toEqual({});
    });

    it('survives a corrupt blob and a refusing storage', () => {
        localStorage.setItem(STORY_DEV_COVERAGE_KEY, '{not json');
        const coverage = TestBed.inject(StoryDevCoverageService);
        expect(coverage.marks()).toEqual({});
        const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('QuotaExceededError');
        });
        coverage.setNotes('dialog:story.act1.x', 'still here');
        expect(coverage.mark('dialog:story.act1.x')?.notes).toBe('still here');
        spy.mockRestore();
    });
});
