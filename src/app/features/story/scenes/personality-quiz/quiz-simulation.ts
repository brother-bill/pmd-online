import { mulberry32 } from '@singularity/pmd-contracts';
import type { QuizAnswer, QuizLength } from './quiz-sitting';
import { QUIZ_NATURES, QUIZ_SCORING, QUIZ_STARTERS, pickQuizQuestions, scoreQuizAnswers } from './quiz-sitting';

/**
 * Whole quiz sittings played by a pretend player, for the spec and for
 * `scripts/quiz-length-table.ts` (each nature's share and each starter's
 * availability, per length). Nothing in the game imports this.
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

/**
 * How a sitting is drawn: `candidates` per question (`pickQuizQuestions`; 1
 * is the old uniform draw). Absent, the game's own.
 */
export interface QuizDrawOptions {
    candidates?: number;
}

/** One whole sitting: the draw, the answers and the verdict (ties at random, as the scene). */
export function playQuizSitting(
    length: QuizLength,
    player: QuizPlayer,
    random: () => number,
    draw: QuizDrawOptions = {},
): { questionIds: string[]; answers: QuizAnswer[]; nature: string } {
    const questionIds = pickQuizQuestions(Object.keys(QUIZ_SCORING), length, random, draw);
    const answers = questionIds.map(questionId => ({
        questionId,
        optionId: answerAs(player, questionId, random),
    }));
    return { questionIds, answers, nature: scoreQuizAnswers(answers, random).nature };
}

/** How many of `sittings` sittings ended on each nature (every nature listed). */
export function natureSpread(
    length: QuizLength,
    player: QuizPlayer,
    sittings: number,
    seed: number,
    draw: QuizDrawOptions = {},
): Record<string, number> {
    const random = mulberry32(seed);
    const counts = Object.fromEntries(QUIZ_NATURES.map(nature => [nature, 0]));
    for (let i = 0; i < sittings; i++) counts[playQuizSitting(length, player, random, draw).nature]++;
    return counts;
}

/** Every species the quiz can make a hero of, A to Z: the pairs' two columns, once each. */
export const QUIZ_HERO_SPECIES: readonly string[] = [...new Set(Object.values(QUIZ_STARTERS).flat())].sort();

/** The natures that offer `species`, in the table's order. */
export function naturesOffering(species: string): string[] {
    return QUIZ_NATURES.filter(nature => QUIZ_STARTERS[nature].includes(species));
}

/**
 * Each species' availability: the share of sittings whose verdict OFFERS it
 * (the player then chooses it or its pair-mate), from a nature spread. A
 * species in two natures sums both; even shares give it 2/16, a species in one
 * nature 1/16.
 */
export function speciesAvailability(spread: Readonly<Record<string, number>>): Record<string, number> {
    const total = Object.values(spread).reduce((a, b) => a + b, 0);
    return Object.fromEntries(
        QUIZ_HERO_SPECIES.map(species => [
            species,
            total === 0 ? 0 : naturesOffering(species).reduce((sum, nature) => sum + (spread[nature] ?? 0), 0) / total,
        ]),
    );
}
