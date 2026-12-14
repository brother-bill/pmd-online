import type { Provider } from '@angular/core';
import { PLAYED_BEATS } from '../../../core/services/story/played-beats';
import { StoryStateService } from './story-state.service';

/**
 * The save's story record answers `PLAYED_BEATS` (the seam is
 * `core/services/story/played-beats.ts`, so a feature before story in
 * `FEATURE_ORDER` can read it too).
 */
export function providePlayedBeats(): Provider {
    return { provide: PLAYED_BEATS, useExisting: StoryStateService };
}
