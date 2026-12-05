/**
 * Which half of the first run's onboarding a save still owes, after the quiz
 * has stamped `quizCompletedAt` (player reports, launch day 2026-12-02 and
 * 2026-12-03).
 *
 * The quiz saves its result before the starter choice, the reveal and the
 * partner pick (`SaveService.recordQuizVerdict`, then `completeQuiz`), and
 * `quizCompletedAt` used to be all Play asked. A reload on the reveal or the
 * pick therefore went straight to the square with no Partner, which also
 * skipped the beach and the tutorial (they need a Partner to play). That
 * state is derived here rather than stored, so the same rule resumes a fresh
 * reload AND repairs a save already stuck there: Play sends either back to
 * the quiz scene, which picks up at the starter choice or the partner pick
 * and writes nothing else.
 *
 * - `'starter'`: the stamp landed and the starter did not: a reload on the
 *   starter choice (the first run records its verdict before the player
 *   picks which of the nature's two Pokémon they are), or inside
 *   `completeQuiz`. The quiz scene shows the choice again.
 * - `'partner'`: the starter is there, the Partner is not.
 *
 * A save owes neither once its story has begun: the beach's cold open
 * (`act1.awakening`) or the tutorial rescue (`act1.tutorial`) is recorded.
 * The cold open needs a Partner to play and the Partner can never be
 * released, so a save this bug left behind has neither beat. The
 * partner-less saves that do carry one are left as they are: one from before
 * the partner pick existed (the story record grandfathers its tutorial), a
 * skipped tutorial, the e2e suite's booted and plea-stage saves.
 *
 * Dungeon clears are NOT an exemption (player report 2026-12-03): a save
 * dropped in the square without a Partner can walk into Tiny Woods alone and
 * clear it, and it still never had its Partner, its beach or its tutorial.
 */
export type OnboardingOwed = 'starter' | 'partner';

export interface OnboardingSnapshot {
    readonly quizCompletedAt?: string | null;
    readonly partnerRosterId?: string | null;
    readonly rosterIds: readonly string[];
    /** The beach's cold open (`act1.awakening`) is recorded. */
    readonly storyBegun: boolean;
    /** The tutorial rescue (`act1.tutorial`) is recorded: finished, skipped or grandfathered. */
    readonly tutorialRecorded: boolean;
}

export function onboardingOwed(save: OnboardingSnapshot): OnboardingOwed | null {
    // Before the result the quiz itself is owed, and Play already asks it.
    if (!save.quizCompletedAt || save.storyBegun || save.tutorialRecorded) return null;
    if (save.rosterIds.length === 0) return 'starter';
    if (save.partnerRosterId && save.rosterIds.includes(save.partnerRosterId)) return null;
    // `StoryStateService.cast()` adopts a second member as the Partner.
    return save.rosterIds.length >= 2 ? null : 'partner';
}
