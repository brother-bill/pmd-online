import { TestBed } from '@angular/core/testing';
import { PLAYED_BEATS } from './played-beats';

/**
 * The seam's default (`played-beats.ts`): a class that reads the story's
 * beats still builds with no save and no story feature behind it, and reads
 * a save where nothing has played. `providePlayedBeats()` is the real answer
 * (`features/story/services/played-beats.spec.ts`).
 */
describe('PLAYED_BEATS (the default)', () => {
    it('answers that nothing has played, without a provider', async () => {
        const beats = TestBed.inject(PLAYED_BEATS);
        await expect(beats.hasBeat('act4.festival')).resolves.toBe(false);
        await expect(beats.hasBeat('act1.awakening')).resolves.toBe(false);
    });

    it('has no revision to watch: nothing it answers can change', () => {
        expect(TestBed.inject(PLAYED_BEATS).revision).toBeUndefined();
    });
});
