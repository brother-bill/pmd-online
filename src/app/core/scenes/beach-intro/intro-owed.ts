/**
 * Does this save still owe the beach cold open (doc 15 A1-1)?
 *
 * The one question three places ask before they pick a scene: the quiz's
 * first-run exit, the main menu's Play, and the square on entry. Free of
 * Phaser and Angular, so a spec can ask it about a save without a scene.
 *
 * The beat id is the one the square's old cold open (the "Is your name
 * Anthony?" scene) wrote, kept rather than migrated: a save that saw that
 * scene carries `spine.act1.awakening` and is never sent to the beach.
 */
export const INTRO_BEAT = 'act1.awakening';

/** The slice of `StoryStateService` the question needs. */
export interface IntroStory {
    hasBeat(beatId: string): Promise<boolean>;
    /** Null before the quiz, and on a save with no Partner to find the hero. */
    cast(): Promise<unknown>;
}

/**
 * True when the cold open has not been played and there is a cast to play
 * it with. The beat is read first: `cast()` may stamp the cast anchors on a
 * legacy save, and a returning player's Play should not write anything.
 */
export async function introOwed(story: IntroStory): Promise<boolean> {
    if (await story.hasBeat(INTRO_BEAT)) return false;
    return (await story.cast()) != null;
}
