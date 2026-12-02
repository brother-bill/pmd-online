import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@singularity/pmd-contracts';
import EN from '../../../../../../public/i18n/en.json';
import ES from '../../../../../../public/i18n/es.json';
import JA from '../../../../../../public/i18n/ja.json';
import { shuffleInPlace } from '../../../../shared/lib/util/rng';
import { QUIZ_CONFIG } from './game-config';
import {
    DEFAULT_QUIZ_LENGTH,
    QUIZ_LENGTHS,
    QUIZ_LENGTH_RESUME_KEY,
    QUIZ_NATURES,
    QUIZ_SCORING,
    QUIZ_STARTERS,
    forgetQuizLength,
    isQuizStarterFor,
    pickQuizQuestions,
    quizQuestionCount,
    quizStarterPair,
    rememberQuizLength,
    resumedQuizLength,
    scoreQuizAnswers,
} from './quiz-sitting';
import type { QuizAnswer, QuizResumeStorage } from './quiz-sitting';
import { answerAs, natureSpread, playQuizSitting } from './quiz-simulation';

/**
 * The Standard / Long choice (owner 2026-12-02): Standard is the quiz as it
 * always was, answer for answer, and Long draws more of the same pool under
 * the same rules.
 */

const POOL = Object.keys(EN.personality_quiz.questions);

// ─── The scene's code before the choice, verbatim but for `this` ───
// (personality-quiz.scene.ts at 91a1f868e: getRandomQuestions, handleAnswer's
// score update and processQuizResults' reduce). Do not "tidy" this copy: it
// is the reference Standard is held to.

function legacyGetRandomQuestions(questions: string[], count: number, random: () => number): string[] {
    const shuffled = shuffleInPlace([...questions], random);
    return shuffled.slice(0, Math.min(count, shuffled.length));
}

function legacyResult(answers: readonly QuizAnswer[]): [string, number] {
    const natureScores: Record<string, number> = Object.fromEntries(
        Object.keys(QUIZ_CONFIG.nature_to_pokemon).map(nature => [nature, 0]),
    );
    for (const { questionId, optionId } of answers) {
        const scores = (QUIZ_CONFIG.scoring as Record<string, Record<string, Record<string, number>>>)[
            questionId
        ][optionId];
        Object.entries(scores).forEach(([nature, points]) => {
            natureScores[nature] = (natureScores[nature] || 0) + points;
        });
    }
    return Object.entries(natureScores).reduce(
        ([prevNature, prevScore], [nature, score]) =>
            score > prevScore ? [nature, score] : [prevNature, prevScore],
        ['', 0],
    );
}

describe('quiz lengths', () => {
    it('offers Standard then Long, Standard preselected, at 10 and 25 questions', () => {
        expect(QUIZ_LENGTHS).toEqual(['standard', 'long']);
        expect(QUIZ_LENGTHS[0]).toBe(DEFAULT_QUIZ_LENGTH);
        expect(quizQuestionCount('standard')).toBe(10);
        expect(quizQuestionCount('long')).toBe(25);
    });

    it('draws from a pool large enough for a Long sitting with no repeat', () => {
        expect(POOL).toHaveLength(64);
        expect(Object.keys(QUIZ_SCORING).sort()).toEqual([...POOL].sort());
        expect(quizQuestionCount('long')).toBeLessThanOrEqual(POOL.length);
    });

    it('has no points threshold or early finish to scale: a sitting asks its full count', () => {
        // The only per-length number in the config is the count.
        for (const length of QUIZ_LENGTHS) {
            expect(Object.keys(QUIZ_CONFIG.modes[length])).toEqual(['questionCount']);
        }
        // A sitting whose leader is far ahead after the first answers still
        // asks the rest: the simulation plays every drawn question.
        const random = mulberry32(7);
        for (const length of QUIZ_LENGTHS) {
            const sitting = playQuizSitting(length, { kind: 'consistent', nature: 'Bold' }, random);
            expect(sitting.answers).toHaveLength(quizQuestionCount(length));
        }
    });

    it('names every length in en, es and ja, with its one line', () => {
        for (const pack of [EN, ES, JA]) {
            const modes = pack.personality_quiz.modes as Record<string, string>;
            expect(modes['prompt']?.length).toBeGreaterThan(0);
            for (const length of QUIZ_LENGTHS) {
                expect(modes[length], length).toContain(String(quizQuestionCount(length)));
                expect(modes[`${length}_line`]?.length, `${length}_line`).toBeGreaterThan(0);
            }
        }
    });
});

describe('Standard is the quiz as it was', () => {
    it('draws the same ten questions from the same random stream', () => {
        for (let seed = 1; seed <= 500; seed++) {
            expect(pickQuizQuestions(POOL, 'standard', mulberry32(seed)), `seed ${seed}`).toEqual(
                legacyGetRandomQuestions(POOL, 10, mulberry32(seed)),
            );
        }
    });

    it('gives the same nature and total for the same answers', () => {
        const random = mulberry32(2026_12_02);
        for (let i = 0; i < 5000; i++) {
            const questionIds = legacyGetRandomQuestions(POOL, 10, random);
            const answers = questionIds.map(questionId => ({
                questionId,
                optionId: answerAs({ kind: 'random' }, questionId, random),
            }));
            const [nature, score] = legacyResult(answers);
            expect(scoreQuizAnswers(answers), JSON.stringify(answers)).toMatchObject({ nature, score });
        }
    });

    it('keeps its pinned verdicts, ties to the earlier nature included', () => {
        const sitting = (ids: number[], option: (id: string) => string) =>
            ids.map(id => ({ questionId: String(id), optionId: option(String(id)) }));
        const range = (from: number) => Array.from({ length: 10 }, (_, i) => from + i);
        const last = (id: string) => String(Object.keys(QUIZ_SCORING[id]).length - 1);

        // Hardy, Docile and Brave tie on 12: Hardy is listed first.
        const tied = scoreQuizAnswers(sitting(range(0), () => '0'));
        expect(tied).toMatchObject({ nature: 'Hardy', score: 12 });
        expect([tied.scores['Docile'], tied.scores['Brave']]).toEqual([12, 12]);
        expect(scoreQuizAnswers(sitting(range(20), () => '1'))).toMatchObject({ nature: 'Calm', score: 10 });
        expect(scoreQuizAnswers(sitting(range(54), last))).toMatchObject({ nature: 'Bold', score: 8 });
        expect(pickQuizQuestions(POOL, 'standard', mulberry32(42))).toEqual(
            ['43', '51', '20', '56', '11', '23', '18', '39', '34', '17'],
        );
    });
});

describe('Long', () => {
    it('asks 25 distinct questions of the pool, the same rules applied', () => {
        for (let seed = 1; seed <= 500; seed++) {
            const asked = pickQuizQuestions(POOL, 'long', mulberry32(seed));
            expect(asked).toHaveLength(25);
            expect(new Set(asked).size, `seed ${seed} repeated a question`).toBe(25);
            for (const id of asked) expect(POOL).toContain(id);
        }
    });

    it('scores and breaks ties exactly as Standard does', () => {
        const random = mulberry32(99);
        for (let i = 0; i < 2000; i++) {
            const { answers, nature } = playQuizSitting('long', { kind: 'random' }, random);
            expect(nature).toBe(legacyResult(answers)[0]);
        }
    });

    it('asks Standard\'s ten first, then fifteen more, from the same stream', () => {
        const standard = pickQuizQuestions(POOL, 'standard', mulberry32(5));
        expect(pickQuizQuestions(POOL, 'long', mulberry32(5)).slice(0, 10)).toEqual(standard);
    });
});

describe('every nature stays reachable at both lengths', () => {
    // 2000 sittings a cell keeps this spec quick; the PR's table is 20000
    // (`scripts/quiz-length-table.ts`).
    const SITTINGS = 2000;

    for (const length of QUIZ_LENGTHS) {
        it(`${length}: a random player meets all sixteen`, () => {
            const spread = natureSpread(length, { kind: 'random' }, SITTINGS, 0x5eed);
            for (const nature of QUIZ_NATURES) expect(spread[nature], nature).toBeGreaterThan(0);
        });
    }

    it('a consistent player is named more often by Long than by Standard', () => {
        for (const nature of QUIZ_NATURES) {
            const player = { kind: 'consistent', nature } as const;
            const standard = natureSpread('standard', player, SITTINGS, 0xc0de)[nature] / SITTINGS;
            const long = natureSpread('long', player, SITTINGS, 0xc0de)[nature] / SITTINGS;
            // Every nature is the likeliest single verdict for its own player
            // even at Standard, and Long settles it further.
            expect(standard, `${nature} at standard`).toBeGreaterThan(0.15);
            expect(long, `${nature} at long`).toBeGreaterThan(standard);
        }
    });
});

describe('a reload mid-quiz keeps its length', () => {
    function memoryStorage(): QuizResumeStorage & { items: Map<string, string> } {
        const items = new Map<string, string>();
        return {
            items,
            getItem: key => items.get(key) ?? null,
            setItem: (key, value) => void items.set(key, value),
            removeItem: key => void items.delete(key),
        };
    }

    it('remembers the picked length until the sitting ends', () => {
        const storage = memoryStorage();
        expect(resumedQuizLength(storage)).toBeNull();
        rememberQuizLength(storage, 'long');
        expect(storage.items.get(QUIZ_LENGTH_RESUME_KEY)).toBe('long');
        expect(resumedQuizLength(storage)).toBe('long');
        forgetQuizLength(storage);
        expect(resumedQuizLength(storage)).toBeNull();
    });

    it('ignores a value it did not write, and a store that throws', () => {
        const storage = memoryStorage();
        storage.items.set(QUIZ_LENGTH_RESUME_KEY, 'full');
        expect(resumedQuizLength(storage)).toBeNull();
        const refusing: QuizResumeStorage = {
            getItem: () => {
                throw new Error('denied');
            },
            setItem: () => {
                throw new Error('denied');
            },
            removeItem: () => {
                throw new Error('denied');
            },
        };
        expect(() => rememberQuizLength(refusing, 'long')).not.toThrow();
        expect(resumedQuizLength(refusing)).toBeNull();
        expect(() => forgetQuizLength(refusing)).not.toThrow();
        expect(resumedQuizLength(null)).toBeNull();
    });
});

describe('each nature offers two starters, and the player chooses (owner 2026-12-02)', () => {
    it('every nature has a pair of two different species the dex knows', () => {
        expect(Object.keys(QUIZ_STARTERS)).toEqual([...QUIZ_NATURES]);
        for (const nature of QUIZ_NATURES) {
            const pair = quizStarterPair(nature);
            expect(pair, nature).toHaveLength(2);
            expect(pair![0], nature).not.toBe(pair![1]);
        }
    });

    it('the owner\'s three are starters now, each in its own nature', () => {
        expect(quizStarterPair('Jolly')).toEqual(['Totodile', 'Eevee']);
        expect(quizStarterPair('Naive')).toEqual(['Chimchar', 'Skitty']);
        expect(quizStarterPair('Relaxed')).toEqual(['Phanpy', 'Vulpix']);
    });

    it('a species is a valid choice only for a nature that offers it', () => {
        for (const nature of QUIZ_NATURES) {
            for (const species of QUIZ_STARTERS[nature]) expect(isQuizStarterFor(nature, species)).toBe(true);
        }
        expect(isQuizStarterFor('Jolly', 'Skitty')).toBe(false);
        expect(isQuizStarterFor('Nonsense', 'Eevee')).toBe(false);
        expect(quizStarterPair('constructor')).toBeNull();
        expect(quizStarterPair(undefined)).toBeNull();
    });
});
