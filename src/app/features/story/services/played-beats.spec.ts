import { TestBed } from '@angular/core/testing';
import { PLAYED_BEATS } from '../../../core/services/story/played-beats';
import { storyEmoteBeats } from '../../../shared/config/emotes/emote-registry';
import { ACT3_BEATS } from '../lib/campaigns/act3.campaign';
import { ACT4_BEATS } from '../lib/campaigns/act4.campaign';
import { ACT4_EPILOGUE_BEATS } from '../lib/campaigns/act4-epilogue.campaign';
import { providePlayedBeats } from './played-beats';
import { StoryStateService } from './story-state.service';

/**
 * The real side of `PLAYED_BEATS` (`core/services/story/played-beats.ts`):
 * the save's story record, and the beats the readers ask it about.
 */
describe('providePlayedBeats()', () => {
    it('answers PLAYED_BEATS with the story record itself, revision and all', () => {
        const story = { hasBeat: async (beat: string) => beat === 'act4.festival', revision: () => 0 };
        TestBed.configureTestingModule({
            providers: [providePlayedBeats(), { provide: StoryStateService, useValue: story }],
        });
        expect(TestBed.inject(PLAYED_BEATS)).toBe(story);
    });

    it('is asked only about beats a scene really writes: every story emote names one', () => {
        // A typo in a story emote's beat would be an emote nobody can earn.
        const written = new Set<string>([
            ...Object.values(ACT3_BEATS),
            ...Object.values(ACT4_BEATS),
            ...Object.values(ACT4_EPILOGUE_BEATS),
        ]);
        expect(storyEmoteBeats().length).toBeGreaterThan(0);
        for (const beat of storyEmoteBeats()) expect(written, beat).toContain(beat);
    });
});
