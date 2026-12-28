import { BALANCE } from '../../../../shared/config/balance.config';
import { isRecord } from '../../../../shared/lib/util/is-record';
import { QUIZ_CONFIG } from './game-config';

/**
 * One sitting of the personality quiz, as data: which questions are asked,
 * what an answer is worth, and which nature wins. Free of Phaser and Angular,
 * so a spec (and the simulation) can play thousands of sittings.
 *
 * - The points are Explorers of Time/Darkness's table, unchanged: every
 *   answer adds its points (4 or 2) to each nature it names.
 * - The sitting always asks all N questions, with no repeat. There is no
 *   points threshold and no early finish, so the only thing a longer sitting
 *   scales is N.
 * - The questions are a BALANCED draw (owner 2026-12-02: "make sure all
 *   starter pokemon are correctly and fairly available"). The pool is
 *   lopsided: Bold and Lonely are named by 22 and 21 of its 64 questions,
 *   Calm and Relaxed by 12, so a uniform draw put Relaxed at 2.1% of random
 *   players (Long: 1.2%) against an even 6.25%, and Bold at 8.4% (Long: 12%).
 *   Each question is therefore the one, of `BALANCE.quizDrawCandidates`
 *   drawn at random from the questions not yet asked, that leaves the points
 *   on offer most even across the sixteen natures (`pickQuizQuestions`).
 *   Only the draw changed, never the scoring table.
 * - The highest total wins, and a tie goes to one of the leaders AT RANDOM
 *   (owner 2026-12-02), never by list order: the old reduce gave every tie
 *   to the nature listed first, so Hardy won every tie it was in.
 *
 * `quiz-sitting.spec.ts` holds the scoring to a copy of the scene's old
 * code, and the fairness bar (no nature under half or over double 1/16 for a
 * random player, at either length) to a seeded simulation
 * (`quiz-simulation.ts`, whose PR tables `scripts/quiz-length-table.ts` prints).
 */

/** The two lengths the player picks between before the first question. */
export type QuizLength = keyof typeof QUIZ_CONFIG.modes;

/** In the order the choice lists them: Standard first, and preselected. */
export const QUIZ_LENGTHS: readonly QuizLength[] = ['standard', 'long'];

/** The length the choice opens on: ten questions, the original quiz's count. */
export const DEFAULT_QUIZ_LENGTH: QuizLength = 'standard';

/** Every nature the quiz can give, in the table's order. */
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

/** A nature's newcomer: the species, and the gender the table gives it. */
export interface QuizNewcomer {
    readonly species: string;
    readonly gender: 'M' | 'F';
}

/**
 * Nature → its newcomer, a first partner of generations 5 to 9 (owner
 * 2026-12-22, `docs/implementation/personality-quiz-length.md`, "Generation 5
 * to 9 starters"). The same table as the register's `NATURE_NEWCOMERS`.
 * The starter choice shows it as the third card, after the pair.
 */
export const QUIZ_NEWCOMERS: Readonly<Record<string, QuizNewcomer>> = QUIZ_CONFIG.nature_to_newcomer;

/** The newcomer a nature offers, or null for a name the quiz never gives. */
export function quizNewcomer(nature: string | null | undefined): QuizNewcomer | null {
    if (!nature || !Object.hasOwn(QUIZ_NEWCOMERS, nature)) return null;
    return QUIZ_NEWCOMERS[nature];
}

/** True when `species` is one of the two `nature` offers: the pair the choice suggests. */
export function isQuizStarterFor(nature: string, species: string): boolean {
    return quizStarterPair(nature)?.includes(species) ?? false;
}

/**
 * The pairs' two columns, once each, A to Z (nineteen). "None of these, let
 * me choose" opens them with the newcomers and the extras
 * (`CHOOSABLE_STARTER_SPECIES`; owner 2026-12-02: "lets people pick their
 * starters if they don't like what they got from the quiz … should be
 * available to everyone right away"), so the nature's cards are a suggestion.
 */
export const QUIZ_STARTER_SPECIES: readonly string[] = [...new Set(Object.values(QUIZ_STARTERS).flat())].sort();

/**
 * Starters from outside Explorers of Sky's table, offered ONLY in "None of
 * these, let me choose" (owner 2026-12-06, players' request): no nature names them,
 * so the quiz never suggests one and its results, its fairness simulation
 * and the register's `NATURE_STARTERS` are the table's alone. A hero chosen
 * from here carries no nature, like any pick outside the verdict's three, and
 * the gender its tile starts on is rolled from the species (`starterGender`, a
 * species the table never names). The deviation is written up in
 * `docs/implementation/personality-quiz-length.md`, "Starters outside the
 * table".
 */
export const EXTRA_STARTER_SPECIES: readonly string[] = ['Klefki'];

/** The fifteen newcomers, once each, A to Z (Grookey is two natures' newcomer). */
export const NEWCOMER_STARTER_SPECIES: readonly string[] = [
    ...new Set(Object.values(QUIZ_NEWCOMERS).map(newcomer => newcomer.species)),
].sort();

/**
 * Everything "None of these, let me choose" opens, A to Z: the table's
 * nineteen, the fifteen newcomers and the extras. This is the list the choice
 * accepts.
 */
export const CHOOSABLE_STARTER_SPECIES: readonly string[] = [
    ...new Set([...QUIZ_STARTER_SPECIES, ...NEWCOMER_STARTER_SPECIES, ...EXTRA_STARTER_SPECIES]),
].sort();

/** True for any species the starter choice offers, the nature's three or the full list. */
export function isQuizStarter(species: string): boolean {
    return CHOOSABLE_STARTER_SPECIES.includes(species);
}

export function isQuizLength(value: unknown): value is QuizLength {
    return typeof value === 'string' && (QUIZ_LENGTHS as readonly string[]).includes(value);
}

/** How many questions a sitting of this length asks. */
export function quizQuestionCount(length: QuizLength): number {
    return QUIZ_CONFIG.modes[length].questionCount;
}

/** One question as the language pack holds it. */
export interface QuizQuestion {
    title: string;
    options: Readonly<Record<string, { text: string }>>;
}

/**
 * `value` as a question that can be asked, or null for anything else. With
 * no pack loaded `instant` answers with the key, a string, which is truthy
 * and has indexes that look like question ids (PMD-ONLINE-HZ).
 */
export function askableQuestion(value: unknown): QuizQuestion | null {
    if (!isRecord(value) || !isRecord(value['options']) || !Object.keys(value['options']).length) return null;
    return value as unknown as QuizQuestion;
}

/** The ids of the questions `pool` (the pack's `personality_quiz.questions`) can ask. */
export function askableQuestionIds(pool: unknown): string[] {
    return isRecord(pool) ? Object.keys(pool).filter(id => askableQuestion(pool[id])) : [];
}

/** `offeredPoints` per scoring table, worked out once a question: the tables never change. */
const OFFERED = new WeakMap<QuizScoring, Map<string, readonly number[]>>();

/**
 * What a question puts on offer for each nature: the points a random answer
 * gives it on average (each option equally likely). A question missing from
 * the table offers nothing.
 */
export function offeredPoints(questionId: string, scoring: QuizScoring = QUIZ_SCORING): readonly number[] {
    let table = OFFERED.get(scoring);
    if (!table) OFFERED.set(scoring, (table = new Map()));
    let offered = table.get(questionId);
    if (!offered) {
        const options = Object.values(scoring[questionId] ?? {});
        offered = QUIZ_NATURES.map(nature =>
            options.length === 0 ? 0 : options.reduce((sum, points) => sum + (points[nature] ?? 0), 0) / options.length,
        );
        table.set(questionId, offered);
    }
    return offered;
}

/** How uneven the points on offer would be with `offer` added: their variance across the natures. */
function unevennessWith(offered: readonly number[], offer: readonly number[]): number {
    let sum = 0;
    let squares = 0;
    for (let i = 0; i < offered.length; i++) {
        const value = offered[i] + offer[i];
        sum += value;
        squares += value * value;
    }
    const mean = sum / offered.length;
    return squares / offered.length - mean * mean;
}

/**
 * The sitting's questions, distinct by construction: for each slot,
 * `candidates` questions are drawn at random from those not yet asked (a
 * question may be drawn twice in one slot), and the one that leaves the
 * points on offer most even (`offeredPoints`, summed over the sitting so
 * far) is asked, the earliest drawn on a tie. Every question can still be
 * asked in any slot; one that only pays natures already well served is just
 * picked less often. The draw does not depend on the length, so Long's first
 * ten are the ten Standard would have asked from the same stream. A pool
 * smaller than the length is asked whole.
 */
export function pickQuizQuestions(
    questionIds: readonly string[],
    length: QuizLength,
    random: () => number = Math.random,
    options: { candidates?: number; scoring?: QuizScoring } = {},
): string[] {
    const { candidates = BALANCE.quizDrawCandidates, scoring = QUIZ_SCORING } = options;
    const remaining = [...questionIds];
    const offered = QUIZ_NATURES.map(() => 0);
    const asked: string[] = [];
    const count = Math.min(quizQuestionCount(length), remaining.length);
    while (asked.length < count) {
        let best = -1;
        let bestOffer: readonly number[] = [];
        let bestUnevenness = Infinity;
        for (let draw = 0; draw < Math.max(1, candidates); draw++) {
            const index = Math.floor(random() * remaining.length);
            const offer = offeredPoints(remaining[index], scoring);
            const after = unevennessWith(offered, offer);
            if (after < bestUnevenness) {
                best = index;
                bestOffer = offer;
                bestUnevenness = after;
            }
        }
        asked.push(remaining[best]);
        remaining.splice(best, 1);
        for (let i = 0; i < offered.length; i++) offered[i] += bestOffer[i];
    }
    return asked;
}

/** Every nature at 0, in the table's order. */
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

/**
 * The winning nature and its total: the highest, and a tie broken AT RANDOM
 * among the leaders (one `random()` draw, and only on a tie). A sitting that
 * scored nothing at all ties every nature at 0.
 */
export function leadingNature(
    scores: Readonly<Record<string, number>>,
    random: () => number = Math.random,
): { nature: string; score: number; leaders: string[] } {
    const entries = Object.entries(scores);
    if (entries.length === 0) return { nature: '', score: 0, leaders: [] };
    const score = Math.max(...entries.map(([, value]) => value));
    const leaders = entries.filter(([, value]) => value === score).map(([nature]) => nature);
    const nature = leaders.length === 1 ? leaders[0] : leaders[Math.floor(random() * leaders.length)];
    return { nature, score, leaders };
}

/** One answer: the question asked and the option picked, as the pool keys them. */
export interface QuizAnswer {
    questionId: string;
    optionId: string;
}

/** A whole sitting's verdict, from its answers (`random` breaks a tie). */
export function scoreQuizAnswers(
    answers: readonly QuizAnswer[],
    random: () => number = Math.random,
    scoring: QuizScoring = QUIZ_SCORING,
): {
    nature: string;
    score: number;
    leaders: string[];
    scores: Record<string, number>;
} {
    const scores = emptyNatureScores();
    for (const { questionId, optionId } of answers) {
        addAnswerPoints(scores, scoring[questionId]?.[optionId] ?? {});
    }
    return { ...leadingNature(scores, random), scores };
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
