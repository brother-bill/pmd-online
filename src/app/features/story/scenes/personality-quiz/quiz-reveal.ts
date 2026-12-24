import type { StoryLine } from '../../ui/dialog/story-text-dialog/story-text-dialog.component';

/**
 * The quiz's verdict, as the story box's lines.
 *
 * Two halves, with the starter choice between them (owner 2026-12-02: each
 * nature suits two Pokémon and a newcomer, and the player picks which one they are,
 * `StarterChoiceDialogComponent`). Before it, the nature. After it, the
 * chosen starter in its own portrait, then a
 * narrator line saying the quiz can be taken again (owner 2026-11-28: so a
 * player is at ease with the result rather than upset by it). That last line
 * is only true because the tent exists. Wobbuffet's Quiz Tent on the Guild
 * Grounds (`openQuizTent` in `guild-grounds.scene.ts`) has no gate of its
 * own, and the north road out of the square has no story beat. So the line
 * names the tent and the place through the keys the tent's label and the
 * loading card already use, and a rename cannot leave it pointing somewhere
 * else. A retake ADDS the new result as another starter (`completeQuiz`), so
 * the line promises a retake, never a swap.
 *
 * Kept free of Phaser and Angular, like `quiz-return.ts`, so a spec can read
 * it without the scene's service graph.
 */
export type QuizRevealTranslate = (key: string, params?: Record<string, unknown>) => string;

/** The tent and the place the retake line names; also read by its spec. */
export const QUIZ_RETAKE_PLACE_KEYS = {
    tent: 'story.district.north.station.quiz',
    place: 'story.loading.place.north',
} as const;

/** The first half: the nature the quiz settled on. */
export function quizNatureLines(t: QuizRevealTranslate, reveal: { natureLabel: string }): StoryLine[] {
    return [{ text: t('personality_quiz.reveal.nature', { nature: reveal.natureLabel }) }];
}

/** The second half, once the player has chosen: who they are, and the retake line. */
export function quizStarterLines(
    t: QuizRevealTranslate,
    reveal: { species: string; dexNo: number },
): StoryLine[] {
    return [
        {
            text: t('personality_quiz.reveal.species', { species: reveal.species }),
            speaker: { dexNo: reveal.dexNo, name: reveal.species },
        },
        {
            text: t('personality_quiz.reveal.retake', {
                tent: t(QUIZ_RETAKE_PLACE_KEYS.tent),
                place: t(QUIZ_RETAKE_PLACE_KEYS.place),
            }),
        },
    ];
}
