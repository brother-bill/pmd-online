import { InjectionToken, type Signal } from '@angular/core';

/**
 * Which story beats this save has played, for a reader that must build
 * without the save behind it, or that may not import the story feature:
 *
 * - `DungeonRunService` asks whether a story descent's dark band is lit
 *   (doc 71 §8, the Stellar Lamp), and is built in dozens of specs that
 *   provide no database.
 * - `EmoteService` (multiplayer, which sits BEFORE story in
 *   `FEATURE_ORDER`) asks whether the night a story emote is earned has
 *   played: the little dance, at the second Lantern Festival (doc 71 §15
 *   item 9).
 *
 * Without a provider nothing has played, which leaves a descent's band dark
 * and a story emote unearned. `providePlayedBeats()`
 * (`features/story/services/played-beats.ts`) in `app.config.ts` answers
 * from the save's story record (`StoryStateService`).
 */
export interface PlayedBeats {
    /** Has this save played `beat` (no `spine.` prefix)? */
    hasBeat(beat: string): Promise<boolean>;
    /**
     * Moves each time a beat is written (`StoryStateService.revision`), so a
     * reader that derives something from the beats re-reads them. Absent on
     * the default, where nothing ever plays.
     */
    readonly revision?: Signal<number>;
}

export const PLAYED_BEATS = new InjectionToken<PlayedBeats>('PLAYED_BEATS', {
    providedIn: 'root',
    factory: () => ({ hasBeat: () => Promise.resolve(false) }),
});
