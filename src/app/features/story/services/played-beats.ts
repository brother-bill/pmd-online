import { InjectionToken, type Provider } from '@angular/core';
import { StoryStateService } from './story-state.service';

/**
 * Which story beats this save has played, for a reader that must build
 * without the save behind it: `DungeonRunService` asks it whether a story
 * descent's dark band is lit (doc 71 §8, the Stellar Lamp), and is built in
 * dozens of specs that provide no database.
 *
 * Without a provider nothing has played, which leaves a descent's band
 * dark: the descent as a team without the Lamp walks it.
 * `providePlayedBeats()` in `app.config.ts` answers from the save.
 */
export interface PlayedBeats {
    /** Has this save played `beat` (no `spine.` prefix)? */
    hasBeat(beat: string): Promise<boolean>;
}

export const PLAYED_BEATS = new InjectionToken<PlayedBeats>('PLAYED_BEATS', {
    providedIn: 'root',
    factory: () => ({ hasBeat: () => Promise.resolve(false) }),
});

/** The save's story record answers `PLAYED_BEATS`. */
export function providePlayedBeats(): Provider {
    return { provide: PLAYED_BEATS, useExisting: StoryStateService };
}
