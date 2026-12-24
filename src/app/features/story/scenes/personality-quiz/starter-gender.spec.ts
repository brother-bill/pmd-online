import { describe, expect, it, vi } from 'vitest';
import { speciesGenders } from '../../../../shared/lib/pokemon-data/pmd-species-adapter';
import {
    EXTRA_STARTER_SPECIES,
    QUIZ_NATURES,
    QUIZ_NEWCOMERS,
    QUIZ_STARTER_SPECIES,
    quizNewcomer,
    quizStarterPair,
} from './quiz-sitting';
import { columnCounts, keptStarterGender, starterGender, tableLeaning } from './starter-gender';

/**
 * The starter's gender comes from the nature (owner 2026-12-02: "I got bold
 * for example, which should be male for turtwig, and female for squirtle").
 */

/** The species the table puts in one column more often than the other, and which. */
const LEANING = { Eevee: 'F', Skitty: 'F', Vulpix: 'F', Shinx: 'M', Riolu: 'M', Phanpy: 'M' } as const;

describe('starterGender', () => {
    it('gives the owner\'s example: Bold is a male Turtwig or a female Squirtle', () => {
        const bold = quizStarterPair('Bold')!;
        expect(bold).toEqual(['Turtwig', 'Squirtle']);
        expect(starterGender('Turtwig', bold)).toBe('M');
        expect(starterGender('Squirtle', bold)).toBe('F');
    });

    it.each(QUIZ_NATURES.map(nature => [nature]))('%s: the first of its pair is male, the second female, with no roll', nature => {
        const pair = quizStarterPair(nature)!;
        const roll = vi.fn(() => 'F' as const);
        expect(starterGender(pair[0], pair, roll)).toBe('M');
        expect(starterGender(pair[1], pair, () => 'M')).toBe('F');
        expect(roll).not.toHaveBeenCalled();
    });

    it('every starter can be either gender, so the pair\'s column always stands', () => {
        for (const species of QUIZ_STARTER_SPECIES) expect(speciesGenders(species), species).toEqual(['M', 'F']);
    });

    describe('a starter outside the pair ("Neither, let me choose")', () => {
        it('takes the column it sits in most often, whatever the roll', () => {
            const pair = quizStarterPair('Hardy')!;
            for (const [species, gender] of Object.entries(LEANING)) {
                const roll = vi.fn(() => (gender === 'M' ? 'F' : 'M') as 'M' | 'F');
                expect(starterGender(species, pair, roll), species).toBe(gender);
                expect(roll).not.toHaveBeenCalled();
            }
        });

        it('an extra no nature names (Klefki, owner 2026-12-06) takes the one roll, either way', () => {
            const pair = quizStarterPair('Hardy')!;
            expect(EXTRA_STARTER_SPECIES).toEqual(['Klefki']);
            for (const species of EXTRA_STARTER_SPECIES) {
                expect(speciesGenders(species), species).toEqual(['M', 'F']);
                expect(columnCounts(species), species).toEqual({ M: 0, F: 0 });
                for (const gender of ['M', 'F'] as const) {
                    const roll = vi.fn(() => gender);
                    expect(starterGender(species, pair, roll), species).toBe(gender);
                    expect(roll).toHaveBeenCalledTimes(1);
                }
            }
        });

        it('on a tie takes the one roll it is given, either way', () => {
            const pair = quizStarterPair('Relaxed')!;
            const ties = QUIZ_STARTER_SPECIES.filter(species => !(species in LEANING));
            expect(ties).toHaveLength(13);
            for (const species of ties) {
                expect(tableLeaning(species), species).toBeNull();
                for (const gender of ['M', 'F'] as const) {
                    const roll = vi.fn(() => gender);
                    expect(starterGender(species, pair, roll), species).toBe(gender);
                    expect(roll).toHaveBeenCalledTimes(1);
                }
            }
        });

        it('on a tie with no roll given rolls from the species\' ratio', () => {
            const pair = quizStarterPair('Relaxed')!;
            vi.spyOn(Math, 'random').mockReturnValue(0.99);
            try {
                // Torchic is 87.5% male: 0.99 is a female roll, 0.1 a male one.
                expect(starterGender('Torchic', pair)).toBe('F');
                expect(starterGender('Torchic', pair, () => undefined)).toBe('F');
                vi.spyOn(Math, 'random').mockReturnValue(0.1);
                expect(starterGender('Torchic', pair)).toBe('M');
            } finally {
                vi.restoreAllMocks();
            }
        });

        it('in its own pair keeps the pair\'s column over its leaning', () => {
            // Eevee leans female (Jolly's second); a pair naming it first would make it male.
            expect(starterGender('Eevee', ['Eevee', 'Pikachu'])).toBe('M');
            expect(starterGender('Riolu', ['Pikachu', 'Riolu'])).toBe('F');
        });
    });

    describe('a newcomer (owner 2026-12-22)', () => {
        const other = (gender: 'M' | 'F') => (gender === 'M' ? 'F' : 'M');

        it.each(QUIZ_NATURES.map(nature => [nature]))('%s: its own takes the table\'s gender, with no roll', nature => {
            const newcomer = quizNewcomer(nature)!;
            const roll = vi.fn(() => other(newcomer.gender));
            expect(speciesGenders(newcomer.species)).toEqual(['M', 'F']);
            expect(starterGender(newcomer.species, quizStarterPair(nature), roll, newcomer)).toBe(newcomer.gender);
            expect(roll).not.toHaveBeenCalled();
        });

        it('picked from the full list takes the gender its rows lean to, whatever the roll', () => {
            for (const [nature, { species, gender }] of Object.entries(QUIZ_NEWCOMERS)) {
                if (species === 'Grookey') continue;
                const elsewhere = nature === 'Hardy' ? 'Bold' : 'Hardy';
                const roll = vi.fn(() => other(gender));
                expect(tableLeaning(species), species).toBe(gender);
                expect(starterGender(species, quizStarterPair(elsewhere), roll, quizNewcomer(elsewhere)), species).toBe(gender);
                expect(roll).not.toHaveBeenCalled();
            }
        });

        it('Grookey, with a row of each, takes the roll outside its own two natures', () => {
            expect(columnCounts('Grookey')).toEqual({ M: 1, F: 1 });
            expect(tableLeaning('Grookey')).toBeNull();
            for (const gender of ['M', 'F'] as const) {
                const roll = vi.fn(() => gender);
                expect(starterGender('Grookey', quizStarterPair('Hardy'), roll, quizNewcomer('Hardy'))).toBe(gender);
                expect(roll).toHaveBeenCalledTimes(1);
            }
        });

        it('changes nothing for the pair beside it', () => {
            for (const nature of QUIZ_NATURES) {
                const pair = quizStarterPair(nature)!;
                expect(pair.map(species => starterGender(species, pair, undefined, quizNewcomer(nature))), nature).toEqual(['M', 'F']);
            }
        });
    });

    it('a single-gender species is always its one, a genderless one has none, in any column', () => {
        expect(starterGender('Tauros', ['Chansey', 'Tauros'])).toBe('M');
        expect(starterGender('Chansey', ['Chansey', 'Tauros'])).toBe('F');
        expect(starterGender('Magnemite', ['Magnemite', 'Pikachu'], () => 'M')).toBeUndefined();
        expect(starterGender('Tauros', null, () => 'F')).toBe('M');
    });
});

describe('keptStarterGender: the player\'s own answer from the full list (owner 2026-12-23)', () => {
    it('keeps either gender the species can have, against its leaning', () => {
        for (const species of Object.keys(LEANING)) {
            for (const gender of ['M', 'F'] as const) {
                expect(keptStarterGender(species, { gender, genderChosen: true }), species).toBe(gender);
            }
        }
    });

    it('is nothing when the dialog offered no choice', () => {
        expect(keptStarterGender('Shinx', { gender: 'F' })).toBeNull();
        expect(keptStarterGender('Shinx', { genderChosen: true })).toBeNull();
    });

    it('is nothing for a gender the species cannot have', () => {
        expect(keptStarterGender('Tauros', { gender: 'F', genderChosen: true })).toBeNull();
        expect(keptStarterGender('Magnemite', { gender: 'M', genderChosen: true })).toBeNull();
    });
});

describe('the table\'s columns', () => {
    it('count every row once in each column', () => {
        const totals = QUIZ_STARTER_SPECIES.map(columnCounts);
        expect(totals.reduce((sum, c) => sum + c.M, 0)).toBe(QUIZ_NATURES.length);
        expect(totals.reduce((sum, c) => sum + c.F, 0)).toBe(QUIZ_NATURES.length);
    });

    it('lean only where the counts differ', () => {
        for (const species of QUIZ_STARTER_SPECIES) {
            expect(tableLeaning(species), species).toBe(LEANING[species as keyof typeof LEANING] ?? null);
        }
        expect(tableLeaning('Mewtwo')).toBeNull();
    });
});
