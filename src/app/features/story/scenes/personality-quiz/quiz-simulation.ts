import { mulberry32 } from '@singularity/pmd-contracts';
import type { QuizAnswer, QuizLength } from './quiz-sitting';
import { QUIZ_NATURES, QUIZ_SCORING, pickQuizQuestions, scoreQuizAnswers } from './quiz-sitting';

/**
 * Whole quiz sittings played by a pretend player, for the spec and for
 * `scripts/quiz-length-table.ts` (the nature spread of each length). Nothing
 * in the game imports this.
 *
 * Two players:
 * - `random`: every answer a uniform pick among the question's options.
 * - `consistent`: answers as one nature would. On each question it takes the
 *   option worth the most to that nature (the first such option on a tie),
 *   and where no option names the nature at all it has no opinion and picks
 *   at random. This is the player the length is for: the more of them the
 *   quiz hears, the more often it should name the nature they lean to.
 */
export type QuizPlayer = { kind: 'random' } | { kind: 'consistent'; nature: string };

/** One answer to one question, as `player` would give it. */
export function answerAs(player: QuizPlayer, questionId: string, random: () => number): string {
    const options = Object.entries(QUIZ_SCORING[questionId] ?? {});
    if (options.length === 0) throw new Error(`no options for question ${questionId}`);
    if (player.kind === 'consistent') {
        let best: string | null = null;
        let bestPoints = 0;
        for (const [optionId, points] of options) {
            const value = points[player.nature] ?? 0;
            if (value > bestPoints) {
                best = optionId;
                bestPoints = value;
            }
        }
        if (best !== null) return best;
    }
    return options[Math.floor(random() * options.length)][0];
}

/** One whole sitting: the draw, the answers and the verdict. */
export function playQuizSitting(
    length: QuizLength,
    player: QuizPlayer,
    random: () => number,
): { questionIds: string[]; answers: QuizAnswer[]; nature: string } {
    const questionIds = pickQuizQuestions(Object.keys(QUIZ_SCORING), length, random);
    const answers = questionIds.map(questionId => ({
        questionId,
        optionId: answerAs(player, questionId, random),
    }));
    return { questionIds, answers, nature: scoreQuizAnswers(answers).nature };
}

/** How many of `sittings` sittings ended on each nature (every nature listed). */
export function natureSpread(
    length: QuizLength,
    player: QuizPlayer,
    sittings: number,
    seed: number,
): Record<string, number> {
    const random = mulberry32(seed);
    const counts = Object.fromEntries(QUIZ_NATURES.map(nature => [nature, 0]));
    for (let i = 0; i < sittings; i++) counts[playQuizSitting(length, player, random).nature]++;
    return counts;
}
