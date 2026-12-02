import { shuffleInPlace } from '../../../../shared/lib/util/rng';
import { QUIZ_CONFIG } from './game-config';

/**
 * One sitting of the personality quiz, as data: which questions are asked,
 * what an answer is worth, and which nature wins. Free of Phaser and Angular,
 * so a spec (and the length simulation) can play thousands of sittings.
 *
 * The rules are the ones the quiz has always had, moved here unchanged from
 * `PersonalityQuizScene` (2026-12-02). `quiz-sitting.spec.ts` holds the
 * Standard length to a copy of the scene's old code, answer for answer:
 *
 * - The questions are a uniform draw WITHOUT replacement from the 64-question
 *   pool (a Fisher-Yates shuffle, then the first N), so no question repeats in
 *   a sitting.
 * - Every answer adds its points (4 or 2) to each nature it names.
 * - The sitting always asks all N. There is no points threshold and no early
 *   finish, so the only thing a longer sitting scales is N.
 * - The highest total wins. A tie goes to the nature listed FIRST in
 *   `QUIZ_CONFIG.nature_to_pokemon` (Hardy, Docile, Brave, ... Bold), because
 *   a later nature has to score strictly more to take the lead.
 */

/** The two lengths the player picks between before the first question. */
export type QuizLength = keyof typeof QUIZ_CONFIG.modes;

/** In the order the choice lists them: Standard first, and preselected. */
export const QUIZ_LENGTHS: readonly QuizLength[] = ['standard', 'long'];

/** The length the choice opens on, and the quiz as it always was. */
export const DEFAULT_QUIZ_LENGTH: QuizLength = 'standard';

/** Every nature the quiz can give, in tie-break order. */
export const QUIZ_NATURES: readonly string[] = Object.keys(QUIZ_CONFIG.nature_to_pokemon);

/** What each answer is worth: question id → option id → nature → points. */
export type QuizScoring = Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, number>>>>>>;

export const QUIZ_SCORING: QuizScoring = QUIZ_CONFIG.scoring;

/**
 * Nature → the two Pokémon that nature suits. The player chooses which of the
 * two they become (owner 2026-12-02: "we could give both options to players to
 * choose from rather than asking them for gender"), so both columns are
 * starters: the pairs are the original games' boy and girl columns, and the
 * quiz asks no gender question.
 */
export const QUIZ_STARTERS: Readonly<Record<string, readonly [string, string]>> = QUIZ_CONFIG.nature_to_pokemon;

/** The pair a nature offers, or null for a name the quiz never gives. */
export function quizStarterPair(nature: string | null | undefined): readonly [string, string] | null {
    if (!nature || !Object.hasOwn(QUIZ_STARTERS, nature)) return null;
    return QUIZ_STARTERS[nature];
}

/** True when `species` is one of the two `nature` offers: the only valid starter for it. */
export function isQuizStarterFor(nature: string, species: string): boolean {
    return quizStarterPair(nature)?.includes(species) ?? false;
}

export function isQuizLength(value: unknown): value is QuizLength {
    return typeof value === 'string' && (QUIZ_LENGTHS as readonly string[]).includes(value);
}

/** How many questions a sitting of this length asks. */
export function quizQuestionCount(length: QuizLength): number {
    return QUIZ_CONFIG.modes[length].questionCount;
}

/**
 * The sitting's questions: a shuffled copy of the pool, cut to the length's
 * count (or the whole pool, if it ever held fewer). Distinct by construction.
 */
export function pickQuizQuestions(
    questionIds: readonly string[],
    length: QuizLength,
    random: () => number = Math.random,
): string[] {
    const shuffled = shuffleInPlace([...questionIds], random);
    return shuffled.slice(0, Math.min(quizQuestionCount(length), shuffled.length));
}

/** Every nature at 0, in tie-break order. */
export function emptyNatureScores(): Record<string, number> {
    return Object.fromEntries(QUIZ_NATURES.map(nature => [nature, 0]));
}

/** Add one answer's points to the running totals, in place. */
export function addAnswerPoints(
    scores: Record<string, number>,
    points: Readonly<Record<string, number>>,
): void {
    for (const [nature, value] of Object.entries(points)) {
        scores[nature] = (scores[nature] || 0) + value;
    }
}

/** The winning nature and its total: the highest, ties to the earlier nature. */
export function leadingNature(scores: Readonly<Record<string, number>>): { nature: string; score: number } {
    const [nature, score] = Object.entries(scores).reduce<[string, number]>(
        ([prevNature, prevScore], [candidate, value]) =>
            value > prevScore ? [candidate, value] : [prevNature, prevScore],
        ['', 0],
    );
    return { nature, score };
}

/** One answer: the question asked and the option picked, as the pool keys them. */
export interface QuizAnswer {
    questionId: string;
    optionId: string;
}

/** A whole sitting's verdict, from its answers. */
export function scoreQuizAnswers(answers: readonly QuizAnswer[], scoring: QuizScoring = QUIZ_SCORING): {
    nature: string;
    score: number;
    scores: Record<string, number>;
} {
    const scores = emptyNatureScores();
    for (const { questionId, optionId } of answers) {
        addAnswerPoints(scores, scoring[questionId]?.[optionId] ?? {});
    }
    return { ...leadingNature(scores), scores };
}

// ─── A reload mid-quiz keeps its length ───

/**
 * The length of the first-run quiz in progress, in the TAB's session storage
 * (owner 2026-12-02: "a reload resumes the same length", and the length is
 * not a setting). Written when the player picks, removed when the sitting
 * ends, and gone with the tab, so a later quiz asks again. A tent retake
 * writes nothing: a reload there puts the player back in town, not in the
 * quiz, so there is nothing to resume.
 */
export const QUIZ_LENGTH_RESUME_KEY = 'pmd-quiz-length-in-progress';

export type QuizResumeStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The tab's session storage, or null where the browser refuses it. */
export function quizResumeStorage(): QuizResumeStorage | null {
    try {
        return globalThis.sessionStorage ?? null;
    } catch {
        return null;
    }
}

export function rememberQuizLength(storage: QuizResumeStorage | null, length: QuizLength): void {
    try {
        storage?.setItem(QUIZ_LENGTH_RESUME_KEY, length);
    } catch {
        // A full or refused store only costs the resume: the choice is asked again.
    }
}

export function resumedQuizLength(storage: QuizResumeStorage | null): QuizLength | null {
    try {
        const stored = storage?.getItem(QUIZ_LENGTH_RESUME_KEY);
        return isQuizLength(stored) ? stored : null;
    } catch {
        return null;
    }
}

export function forgetQuizLength(storage: QuizResumeStorage | null): void {
    try {
        storage?.removeItem(QUIZ_LENGTH_RESUME_KEY);
    } catch {
        // Nothing to undo.
    }
}
