import { describe, expect, it } from 'vitest';
import { NATURE_NEWCOMERS, NATURE_STARTERS, mulberry32 } from '@singularity/pmd-contracts';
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
    QUIZ_NEWCOMERS,
    QUIZ_SCORING,
    QUIZ_STARTERS,
    QUIZ_STARTER_SPECIES,
    CHOOSABLE_STARTER_SPECIES,
    EXTRA_STARTER_SPECIES,
    NEWCOMER_STARTER_SPECIES,
    forgetQuizLength,
    isQuizStarter,
    isQuizStarterFor,
    leadingNature,
    offeredPoints,
    pickQuizQuestions,
    quizNewcomer,
    quizQuestionCount,
    quizStarterPair,
    rememberQuizLength,
    resumedQuizLength,
    scoreQuizAnswers,
} from './quiz-sitting';
import type { QuizAnswer, QuizResumeStorage } from './quiz-sitting';
import {
    QUIZ_HERO_SPECIES,
    answerAs,
    natureSpread,
    naturesOffering,
    playQuizSitting,
    speciesAvailability,
} from './quiz-simulation';

/**
 * The Standard / Long choice (owner 2026-12-02): both lengths score with the
 * original table under the same rules, and Long draws more of the same pool.
 * And the fairness pass of the same day ("make sure all starter pokemon are
 * correctly and fairly available"): a balanced draw, ties broken at random,
 * and every nature and starter held to a bar under random answers.
 */

const POOL = Object.keys(EN.personality_quiz.questions);

// ─── The scene's code before the choice, verbatim but for `this` ───
// (personality-quiz.scene.ts at 91a1f868e: getRandomQuestions, handleAnswer's
// score update and processQuizResults' reduce). Do not "tidy" this copy: it
// is the reference the scoring is held to. Its draw (uniform) and its tie-break
// (the earlier nature) are what the fairness pass of 2026-12-02 replaced.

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

describe('the scoring is the original table, untouched', () => {
    it('gives the same totals as the old code for the same answers, and a leader of them', () => {
        const random = mulberry32(2026_12_02);
        for (let i = 0; i < 5000; i++) {
            const questionIds = legacyGetRandomQuestions(POOL, 10, random);
            const answers = questionIds.map(questionId => ({
                questionId,
                optionId: answerAs({ kind: 'random' }, questionId, random),
            }));
            const [nature, score] = legacyResult(answers);
            const verdict = scoreQuizAnswers(answers, random);
            expect(verdict.score, JSON.stringify(answers)).toBe(score);
            // The old reduce's winner is always among the leaders; only who
            // takes a TIE changed.
            expect(verdict.leaders, JSON.stringify(answers)).toContain(nature);
            expect(verdict.leaders).toContain(verdict.nature);
            if (verdict.leaders.length === 1) expect(verdict.nature).toBe(nature);
        }
    });

    it('keeps its pinned verdicts', () => {
        const sitting = (ids: number[], option: (id: string) => string) =>
            ids.map(id => ({ questionId: String(id), optionId: option(String(id)) }));
        const range = (from: number) => Array.from({ length: 10 }, (_, i) => from + i);
        const last = (id: string) => String(Object.keys(QUIZ_SCORING[id]).length - 1);

        // Hardy, Docile and Brave tie on 12: any of the three, by the draw.
        const tied = sitting(range(0), () => '0');
        expect(scoreQuizAnswers(tied, () => 0)).toMatchObject({ nature: 'Hardy', score: 12, leaders: ['Hardy', 'Docile', 'Brave'] });
        expect(scoreQuizAnswers(tied, () => 0.5).nature).toBe('Docile');
        expect(scoreQuizAnswers(tied, () => 0.99).nature).toBe('Brave');
        expect(scoreQuizAnswers(sitting(range(20), () => '1'))).toMatchObject({ nature: 'Calm', score: 10, leaders: ['Calm'] });
        expect(scoreQuizAnswers(sitting(range(54), last))).toMatchObject({ nature: 'Bold', score: 8, leaders: ['Bold'] });
    });
});

describe('a tie goes to one of the leaders at random, never by list order', () => {
    it('spreads a three-way tie evenly, the earlier nature no likelier', () => {
        const scores = { ...Object.fromEntries(QUIZ_NATURES.map(nature => [nature, 0])), Hardy: 12, Docile: 12, Bold: 12 };
        const random = mulberry32(31);
        const wins: Record<string, number> = { Hardy: 0, Docile: 0, Bold: 0 };
        const SITTINGS = 9000;
        for (let i = 0; i < SITTINGS; i++) wins[leadingNature(scores, random).nature]++;
        for (const nature of Object.keys(wins)) {
            expect(wins[nature] / SITTINGS, nature).toBeGreaterThan(0.3);
            expect(wins[nature] / SITTINGS, nature).toBeLessThan(0.37);
        }
    });

    it('draws nothing when there is one leader, and ties all sixteen on an empty sitting', () => {
        let draws = 0;
        const counting = () => (draws++, 0.5);
        expect(leadingNature({ Hardy: 4, Bold: 2 }, counting).nature).toBe('Hardy');
        expect(draws).toBe(0);
        const empty = scoreQuizAnswers([], () => 0.99);
        expect(empty.leaders).toEqual([...QUIZ_NATURES]);
        expect(empty.nature).toBe(QUIZ_NATURES.at(-1));
        expect(leadingNature({}).nature).toBe('');
    });
});

describe('the balanced draw', () => {
    it('asks 25 distinct questions of the pool at Long, 10 at Standard', () => {
        for (let seed = 1; seed <= 500; seed++) {
            for (const length of QUIZ_LENGTHS) {
                const asked = pickQuizQuestions(POOL, length, mulberry32(seed));
                expect(asked).toHaveLength(quizQuestionCount(length));
                expect(new Set(asked).size, `seed ${seed} repeated a question`).toBe(asked.length);
                for (const id of asked) expect(POOL).toContain(id);
            }
        }
        expect(pickQuizQuestions(POOL.slice(0, 4), 'long', mulberry32(1)).sort()).toEqual(POOL.slice(0, 4).sort());
    });

    it('asks Standard\'s ten first, then fifteen more, from the same stream', () => {
        for (let seed = 1; seed <= 50; seed++) {
            const standard = pickQuizQuestions(POOL, 'standard', mulberry32(seed));
            expect(pickQuizQuestions(POOL, 'long', mulberry32(seed)).slice(0, 10)).toEqual(standard);
        }
    });

    it('is pinned for a seed', () => {
        expect(pickQuizQuestions(POOL, 'standard', mulberry32(42))).toEqual(
            ['55', '3', '17', '47', '43', '0', '36', '57', '14', '25'],
        );
    });

    it('can still ask every question of the pool', () => {
        const asked = new Set<string>();
        const random = mulberry32(7);
        for (let i = 0; i < 3000; i++) for (const id of pickQuizQuestions(POOL, 'standard', random)) asked.add(id);
        expect([...asked].sort()).toEqual([...POOL].sort());
    });

    it('puts points on offer far more evenly than a uniform draw', () => {
        const unevenness = (asked: readonly string[]) => {
            const offered = QUIZ_NATURES.map((_, i) => asked.reduce((sum, id) => sum + offeredPoints(id)[i], 0));
            const mean = offered.reduce((a, b) => a + b, 0) / offered.length;
            return offered.reduce((sum, value) => sum + (value - mean) ** 2, 0) / offered.length;
        };
        for (const length of QUIZ_LENGTHS) {
            const random = mulberry32(11);
            let balanced = 0;
            let uniform = 0;
            for (let i = 0; i < 500; i++) {
                balanced += unevenness(pickQuizQuestions(POOL, length, random));
                uniform += unevenness(pickQuizQuestions(POOL, length, random, { candidates: 1 }));
            }
            expect(balanced, length).toBeLessThan(uniform / 4);
        }
    });

    it('offers each nature the mean points of its options, and nothing for a question it does not know', () => {
        // Question 6: Docile 4 | Timid 2 on one answer, Jolly 4, Relaxed 2, Bold 2 on the other.
        const offer = offeredPoints('6');
        const of = (nature: string) => offer[QUIZ_NATURES.indexOf(nature)];
        expect([of('Docile'), of('Timid'), of('Jolly'), of('Relaxed'), of('Bold'), of('Hardy')]).toEqual([2, 1, 2, 1, 1, 0]);
        expect(offeredPoints('no-such-question').every(value => value === 0)).toBe(true);
    });
});

describe('every nature and starter is fairly reachable (owner 2026-12-02)', () => {
    // The PR's tables are 20000 sittings a cell (`scripts/quiz-length-table.ts`).
    const SITTINGS = 20_000;
    const EVEN = 1 / QUIZ_NATURES.length;
    const spreads = Object.fromEntries(
        QUIZ_LENGTHS.map(length => [length, natureSpread(length, { kind: 'random' }, SITTINGS, 0x5eed)]),
    );

    for (const length of QUIZ_LENGTHS) {
        it(`${length}: every nature is within half to double the even 1/16 for a random player`, () => {
            for (const nature of QUIZ_NATURES) {
                const share = spreads[length][nature] / SITTINGS;
                expect(share / EVEN, nature).toBeGreaterThanOrEqual(0.5);
                expect(share / EVEN, nature).toBeLessThanOrEqual(2);
            }
        });

        it(`${length}: every starter is offered to between half and double its even share`, () => {
            const available = speciesAvailability(spreads[length]);
            expect(Object.keys(available)).toEqual([...QUIZ_HERO_SPECIES]);
            for (const species of QUIZ_HERO_SPECIES) {
                const even = naturesOffering(species).length * EVEN;
                expect(available[species] / even, species).toBeGreaterThanOrEqual(0.5);
                expect(available[species] / even, species).toBeLessThanOrEqual(2);
            }
        });
    }

    it('the uniform draw is the one that failed the bar, which is why the draw changed', () => {
        const uniform = natureSpread('long', { kind: 'random' }, SITTINGS, 0x5eed, { candidates: 1 });
        const ratios = QUIZ_NATURES.map(nature => uniform[nature] / SITTINGS / EVEN);
        expect(Math.min(...ratios)).toBeLessThan(0.5);
        expect(Math.max(...ratios)).toBeGreaterThan(2);
    });

    it('a consistent player is named more often by Long than by Standard', () => {
        const PLAYS = 2000;
        for (const nature of QUIZ_NATURES) {
            const player = { kind: 'consistent', nature } as const;
            const standard = natureSpread('standard', player, PLAYS, 0xc0de)[nature] / PLAYS;
            const long = natureSpread('long', player, PLAYS, 0xc0de)[nature] / PLAYS;
            // Every nature is the likeliest single verdict for its own player
            // even at Standard, and Long settles it further.
            expect(standard, `${nature} at standard`).toBeGreaterThan(0.25);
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

describe('each nature has a newcomer beside its pair (owner 2026-12-22)', () => {
    const species = [...new Set(Object.values(QUIZ_NEWCOMERS).map(newcomer => newcomer.species))];

    it('the table is the register\'s, row for row, and so are the pairs', () => {
        expect(QUIZ_NEWCOMERS).toEqual(NATURE_NEWCOMERS);
        expect(Object.keys(QUIZ_NEWCOMERS)).toEqual([...QUIZ_NATURES]);
        expect(QUIZ_STARTERS).toEqual(NATURE_STARTERS);
    });

    it('is fifteen species, Grookey twice, and none of them in a pair', () => {
        expect(species).toHaveLength(15);
        expect(QUIZ_NATURES.filter(nature => quizNewcomer(nature)?.species === 'Grookey')).toEqual(['Jolly', 'Naive']);
        for (const name of species) expect(QUIZ_STARTER_SPECIES, name).not.toContain(name);
    });

    it('is offered to every player: the full list has all fifteen, and the choice accepts each', () => {
        expect(NEWCOMER_STARTER_SPECIES).toEqual([...species].sort());
        for (const name of species) {
            expect(CHOOSABLE_STARTER_SPECIES, name).toContain(name);
            expect(isQuizStarter(name), name).toBe(true);
        }
    });

    it('answers null for a name the quiz never gives', () => {
        expect(quizNewcomer('Bold')).toEqual({ species: 'Chespin', gender: 'M' });
        expect(quizNewcomer('constructor')).toBeNull();
        expect(quizNewcomer(undefined)).toBeNull();
    });
});

describe('the nineteen heroes (owner 2026-12-02: every starter fairly available)', () => {
    /**
     * Every species the quiz can make a hero of. A species dropped from (or
     * added to) the pairs table fails here first, and the hero spec
     * (`quiz-heroes.spec.ts`) walks each one through the first run.
     */
    const NINETEEN = [
        'Bulbasaur', 'Charmander', 'Chikorita', 'Chimchar', 'Cyndaquil', 'Eevee', 'Mudkip', 'Phanpy', 'Pikachu',
        'Piplup', 'Riolu', 'Shinx', 'Skitty', 'Squirtle', 'Torchic', 'Totodile', 'Treecko', 'Turtwig', 'Vulpix',
    ];

    it('the 32 slots hold exactly these nineteen species', () => {
        expect(QUIZ_HERO_SPECIES).toEqual(NINETEEN);
        expect(Object.values(QUIZ_STARTERS).flat()).toHaveLength(32);
    });

    it('with the newcomers and Klefki, are the full list "None of these, let me choose" opens, and the only species the choice accepts', () => {
        expect(QUIZ_STARTER_SPECIES).toEqual(NINETEEN);
        // Klefki is the one extra (owner 2026-12-06): A to Z among the others,
        // and no nature names it, so the quiz never suggests it.
        expect(EXTRA_STARTER_SPECIES).toEqual(['Klefki']);
        expect(CHOOSABLE_STARTER_SPECIES).toEqual([...NINETEEN, ...NEWCOMER_STARTER_SPECIES, 'Klefki'].sort());
        expect(CHOOSABLE_STARTER_SPECIES).toHaveLength(35);
        expect(Object.values(QUIZ_STARTERS).flat()).not.toContain('Klefki');
        for (const species of CHOOSABLE_STARTER_SPECIES) expect(isQuizStarter(species), species).toBe(true);
        expect(isQuizStarter('Meowth')).toBe(false);
        expect(isQuizStarter('Munchlax')).toBe(false);
        expect(isQuizStarter('')).toBe(false);
    });

    it('thirteen are offered by two natures and six by one', () => {
        const once = NINETEEN.filter(species => naturesOffering(species).length === 1);
        const twice = NINETEEN.filter(species => naturesOffering(species).length === 2);
        expect(once).toEqual(['Eevee', 'Phanpy', 'Riolu', 'Shinx', 'Skitty', 'Vulpix']);
        expect(twice).toHaveLength(13);
        expect(once.length + twice.length).toBe(NINETEEN.length);
    });

    it('the pairs are Explorers of Sky\'s, male column first, row for row', () => {
        // Explorers of Sky's table (SkyTemple wiki, "Personalities"). Four
        // rows differ from Time/Darkness's, each where Sky brought in a new
        // hero: Jolly (T/D Totodile / Munchlax), Hasty (Skitty / Pikachu),
        // Sassy (Meowth / Totodile) and Relaxed (Munchlax / Meowth). The
        // owner decides those four; this pin keeps them as they are.
        expect(QUIZ_STARTERS).toEqual({
            Hardy: ['Torchic', 'Treecko'],
            Docile: ['Charmander', 'Bulbasaur'],
            Brave: ['Pikachu', 'Charmander'],
            Jolly: ['Totodile', 'Eevee'],
            Impish: ['Piplup', 'Chimchar'],
            Naive: ['Chimchar', 'Skitty'],
            Timid: ['Cyndaquil', 'Turtwig'],
            Hasty: ['Shinx', 'Pikachu'],
            Sassy: ['Riolu', 'Totodile'],
            Calm: ['Chikorita', 'Cyndaquil'],
            Relaxed: ['Phanpy', 'Vulpix'],
            Lonely: ['Bulbasaur', 'Mudkip'],
            Quirky: ['Squirtle', 'Piplup'],
            Quiet: ['Treecko', 'Chikorita'],
            Rash: ['Mudkip', 'Torchic'],
            Bold: ['Turtwig', 'Squirtle'],
        });
    });
});
