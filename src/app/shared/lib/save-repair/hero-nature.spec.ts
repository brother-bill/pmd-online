import { describe, expect, it } from 'vitest';
import {
    HERO_NATURE_SETTLED_FLAG,
    heroNature,
    legacyHeroNature,
    natureFitsLine,
    natureOf,
    quizNatureFor,
    type NatureProfile,
    type NatureRosterEntry,
} from './hero-nature';

/**
 * Player report 2026-12-02: "got Pikachu as Sassy nature", while Sassy suits
 * Riolu and Totodile. The rules that keep a nature beside the Pokémon whose
 * quiz it was (`hero-nature.ts`).
 */
const hero = (species = 'Pikachu', extra: Partial<NatureRosterEntry> = {}): NatureRosterEntry => ({
    id: 'hero',
    species,
    origin: 'quiz',
    ...extra,
});
const settled = (quizNature: string | null): NatureProfile => ({
    heroRosterId: 'hero',
    quizNature,
    storyFlags: { [HERO_NATURE_SETTLED_FLAG]: true },
});
const legacy = (quizNature: string | null): NatureProfile => ({ heroRosterId: 'hero', quizNature, storyFlags: {} });

describe('quizNatureFor', () => {
    it.each([
        ['Brave', 'Pikachu', 'Brave'],
        ['Hasty', 'Pikachu', 'Hasty'],
        ['Sassy', 'Riolu', 'Sassy'],
        // The nature's newcomer (owner 2026-12-22) is its own too, and no other nature's.
        ['Sassy', 'Snivy', 'Sassy'],
        ['Naive', 'Grookey', 'Naive'],
        ['Hardy', 'Snivy', null],
        // A free pick outside the pair (#2171) carries none.
        ['Sassy', 'Pikachu', null],
        ['Hardy', 'Riolu', null],
        // Not a quiz nature at all, or none.
        ['Adamant', 'Pikachu', null],
        [null, 'Pikachu', null],
        ['constructor', 'Pikachu', null],
    ] as const)('%s on a %s is %s', (nature, species, expected) => {
        expect(quizNatureFor(nature, species)).toBe(expected);
    });
});

describe('natureFitsLine: evolution keeps the hero (doc 13 §13)', () => {
    it.each([
        ['Brave', 'Pikachu', true],
        ['Brave', 'Raichu', true],
        ['Sassy', 'Lucario', true],
        ['Docile', 'Venusaur', true],
        ['Sassy', 'Serperior', true],
        ['Brave', 'Serperior', false],
        ['Sassy', 'Raichu', false],
        ['Brave', 'Lucario', false],
        ['Brave', 'NotAPokemon', false],
    ] as const)('%s on a %s: %s', (nature, species, expected) => {
        expect(natureFitsLine(nature, species)).toBe(expected);
    });
});

describe('legacyHeroNature: a save written while every quiz overwrote the nature', () => {
    it('with no hero yet the field is the pending verdict, and is left alone', () => {
        expect(legacyHeroNature({ quizNature: 'Sassy', storyFlags: {} }, [])).toBeUndefined();
        expect(legacyHeroNature({ heroRosterId: 'gone', quizNature: 'Sassy' }, [])).toBeUndefined();
    });

    it('no retake: the hero keeps it', () => {
        expect(legacyHeroNature(legacy('Brave'), [hero()])).toBe('Brave');
        // Evolved since: still the same hero.
        expect(legacyHeroNature(legacy('Brave'), [hero('Raichu')])).toBe('Brave');
    });

    it('the report: a Pikachu hero and a Sassy retake on the roster cannot be known, so none', () => {
        const roster = [hero(), { id: 'riolu', species: 'Riolu', origin: 'quiz' }];
        expect(legacyHeroNature(legacy('Sassy'), roster)).toBeNull();
    });

    it('any other quiz starter on the roster means a retake overwrote it, even one the nature would suit', () => {
        // First Brave (Pikachu), then Hasty (Shinx): Hasty suits Pikachu too, and is still not knowable.
        const roster = [hero(), { id: 'shinx', species: 'Shinx', origin: 'quiz' }];
        expect(legacyHeroNature(legacy('Hasty'), roster)).toBeNull();
    });

    it('a nature that does not suit the hero (a released retake, or a free pick) is none', () => {
        expect(legacyHeroNature(legacy('Sassy'), [hero()])).toBeNull();
    });

    it('other members that are not quiz starters are no evidence', () => {
        const roster = [hero(), { id: 'p', species: 'Riolu', origin: 'partner' }, { id: 'w', species: 'Riolu', origin: 'wild' }];
        expect(legacyHeroNature(legacy('Brave'), roster)).toBe('Brave');
    });

    it('no nature stays none', () => {
        expect(legacyHeroNature(legacy(null), [hero()])).toBeNull();
    });
});

describe('heroNature', () => {
    it('a settled save answers from the profile, whatever else the roster holds', () => {
        const roster = [hero(), { id: 'riolu', species: 'Riolu', origin: 'quiz', quizNature: 'Sassy' }];
        expect(heroNature(settled('Brave'), roster)).toBe('Brave');
    });

    it('an unsettled save answers by the legacy rule', () => {
        const roster = [hero(), { id: 'riolu', species: 'Riolu', origin: 'quiz' }];
        expect(heroNature(legacy('Sassy'), roster)).toBeNull();
        expect(heroNature(legacy('Brave'), [hero()])).toBe('Brave');
    });

    it('never a nature that does not suit the hero, even settled (an older client overwrote it)', () => {
        expect(heroNature(settled('Sassy'), [hero()])).toBeNull();
    });

    it('no hero, no nature', () => {
        expect(heroNature({ quizNature: 'Brave', storyFlags: {} }, [])).toBeNull();
    });
});

describe('natureOf: the nature shown beside a Pokémon is its own', () => {
    const roster = [
        hero(),
        { id: 'riolu', species: 'Riolu', origin: 'quiz', quizNature: 'Sassy' },
        { id: 'free', species: 'Squirtle', origin: 'quiz' },
        { id: 'wild', species: 'Riolu', origin: 'wild' },
    ];

    it('the hero has the hero nature', () => {
        expect(natureOf(roster[0], settled('Brave'), roster)).toBe('Brave');
    });

    it('a retake starter has its own sitting\'s', () => {
        expect(natureOf(roster[1], settled('Brave'), roster)).toBe('Sassy');
    });

    it('a free pick and anything the quiz did not bring have none', () => {
        expect(natureOf(roster[2], settled('Brave'), roster)).toBeNull();
        expect(natureOf(roster[3], settled('Brave'), roster)).toBeNull();
    });
});
