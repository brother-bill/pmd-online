/**
 * Does this save still owe the beach (doc 15 A1-1)?
 *
 * The one question four places ask before they pick a scene: the quiz's
 * first-run exit, the main menu's Play, the square on entry, and a tutorial
 * run that came home without the child. Free of Phaser and Angular, so a
 * spec can ask it about a save without a scene.
 *
 * The beach owes two things, in order: the cold open (`act1.awakening`) and
 * then the lost child's plea, which opens the tutorial rescue there. A new
 * player goes beach → plea → Tiny Woods → home, where the family's thanks
 * settles the rescue once the child is found (`tutorial-child-found`).
 *
 * The beat id is the one the square's old cold open (the "Is your name
 * Anthony?" scene) wrote, kept rather than migrated: a save that saw that
 * scene carries `spine.act1.awakening` and is never sent to the beach for
 * it. A save that predates the tutorial has `act1.tutorial` stamped by the
 * story-record migration, so it is never sent back for the plea either.
 */
export const INTRO_BEAT = 'act1.awakening';

/** The tutorial rescue's beat: recorded once the family has thanked the team at home. */
export const TUTORIAL_BEAT = 'act1.tutorial';

/** What the beach still has to play for this save. */
export type BeachOwed = 'awakening' | 'plea';

/** The slice of `StoryStateService` the question needs. */
export interface IntroStory {
    hasBeat(beatId: string): Promise<boolean>;
    /** Null before the quiz, and on a save with no Partner to find the hero. */
    cast(): Promise<unknown>;
}

/** The slice of `SaveService` the question needs. */
export interface IntroFlags {
    getStoryFlag(flag: string): Promise<boolean>;
}

/**
 * What the beach owes, or null when it owes nothing: the cold open when it
 * has not been played, else the plea while the rescue is neither found nor
 * recorded (a skipped tutorial records it). Either needs a cast to play it
 * with. The beats are read first: `cast()` may stamp the cast anchors on a
 * legacy save, and a returning player's Play should not write anything.
 */
export async function beachOwed(story: IntroStory, flags: IntroFlags): Promise<BeachOwed | null> {
    let owed: BeachOwed = 'awakening';
    if (await story.hasBeat(INTRO_BEAT)) {
        if (await story.hasBeat(TUTORIAL_BEAT)) return null;
        // Written by the tutorial's memory room the moment the child is found.
        if (await flags.getStoryFlag('tutorial-child-found')) return null;
        owed = 'plea';
    }
    return (await story.cast()) != null ? owed : null;
}
