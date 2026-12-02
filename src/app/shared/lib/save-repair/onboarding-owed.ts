/**
 * Which half of the first run's onboarding a save still owes, after the quiz
 * has stamped `quizCompletedAt` (player report, launch day 2026-12-02).
 *
 * The quiz saves its result before the starter choice, the reveal and the
 * partner pick (`SaveService.recordQuizVerdict`, then `completeQuiz`), and
 * `quizCompletedAt` used to be all Play asked. A reload on the reveal or the pick therefore went straight to the
 * square with no Partner, which also skipped the beach and the tutorial
 * (they need a Partner to play). That state is derived here rather than
 * stored, so the same rule resumes a fresh reload AND repairs a save already
 * stuck there: Play sends either back to the quiz scene, which picks up at the
 * starter choice or the partner pick and writes nothing else.
 *
 * - `'starter'`: the stamp landed and the starter did not: a reload on the
 *   starter choice (the first run records its verdict before the player
 *   picks which of the nature's two Pokémon they are), or inside
 *   `completeQuiz`. The quiz scene shows the choice again.
 * - `'partner'`: the starter is there, the Partner is not.
 *
 * A save whose story has begun owes neither, and nor does one that has
 * cleared a dungeon: the beach's cold open needs a Partner to play, so a save
 * this bug left behind never has it, and the partner-less saves that do (one
 * from before the partner pick existed, the e2e suite's booted save) have
 * played on and are left as they are.
 */
export type OnboardingOwed = 'starter' | 'partner';

export interface OnboardingSnapshot {
    readonly quizCompletedAt?: string | null;
    readonly partnerRosterId?: string | null;
    readonly rosterIds: readonly string[];
    readonly clearedCount: number;
    /** The beach's cold open (`act1.awakening`) is recorded. */
    readonly storyBegun: boolean;
}

export function onboardingOwed(save: OnboardingSnapshot): OnboardingOwed | null {
    // Before the result the quiz itself is owed, and Play already asks it.
    if (!save.quizCompletedAt || save.clearedCount > 0 || save.storyBegun) return null;
    if (save.rosterIds.length === 0) return 'starter';
    if (save.partnerRosterId && save.rosterIds.includes(save.partnerRosterId)) return null;
    // `StoryStateService.cast()` adopts a second member as the Partner.
    return save.rosterIds.length >= 2 ? null : 'partner';
}
