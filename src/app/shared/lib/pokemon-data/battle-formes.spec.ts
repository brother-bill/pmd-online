import { describe, expect, it } from 'vitest';
import {
    battleFormeDisplayName,
    currentFormeSpecies,
    entryFormeSpecies,
    speciesFormeToggle,
    storedFormeValue,
    formeAfterMove,
    isBattleFormeOf,
    townFormeChoices,
} from './battle-formes';
import { getPMDSpecies } from './pmd-species-adapter';
import { formeFormVariant } from './pmd-portrait';

describe('battle formes (Relic Song switches Meloetta)', () => {
    describe('formeAfterMove', () => {
        it('Relic Song takes Aria to Pirouette and Pirouette back to Aria', () => {
            expect(formeAfterMove({ species: 'Meloetta' }, 'Relic Song')).toBe('Meloetta-Pirouette');
            expect(formeAfterMove({ species: 'Meloetta', formeSpecies: 'Meloetta-Pirouette' }, 'Relic Song')).toBe(
                'Meloetta',
            );
        });

        it('reads the move and the species the loose way a roster or moveset may spell them', () => {
            expect(formeAfterMove({ species: 'meloetta' }, 'relic song')).toBe('Meloetta-Pirouette');
            expect(formeAfterMove({ species: ' Meloetta ' }, 'RelicSong')).toBe('Meloetta-Pirouette');
            expect(formeAfterMove({ species: 'Meloetta', formeSpecies: 'meloetta-pirouette' }, 'Relic Song')).toBe(
                'Meloetta',
            );
        });

        it('changes nothing for another species, or another move', () => {
            expect(formeAfterMove({ species: 'Chatot' }, 'Relic Song')).toBeNull();
            expect(formeAfterMove({ species: 'Meloetta' }, 'Hyper Voice')).toBeNull();
            expect(formeAfterMove({ species: 'Meloetta' }, '')).toBeNull();
        });
    });

    it('names each forme in English, like a Mega', () => {
        expect(battleFormeDisplayName('Meloetta-Pirouette')).toBe('Pirouette Forme');
        expect(battleFormeDisplayName('Meloetta')).toBe('Aria Forme');
        expect(battleFormeDisplayName('Pikachu')).toBeUndefined();
    });

    it('knows which formes are a species own', () => {
        expect(isBattleFormeOf('Meloetta', 'Meloetta-Pirouette')).toBe(true);
        expect(isBattleFormeOf('Meloetta', 'Meloetta')).toBe(true);
        expect(isBattleFormeOf('Meloetta', 'Deoxys-Attack')).toBe(false);
        expect(isBattleFormeOf('Pikachu', 'Meloetta-Pirouette')).toBe(false);
    });

    describe('townFormeChoices', () => {
        it('offers both formes, base first, to a Meloetta that knows Relic Song', () => {
            expect(townFormeChoices({ species: 'Meloetta', moves: ['Round', 'Relic Song'] })).toEqual([
                { species: 'Meloetta', displayName: 'Aria Forme' },
                { species: 'Meloetta-Pirouette', displayName: 'Pirouette Forme' },
            ]);
        });

        it('offers nothing to a Meloetta without Relic Song, or to anyone else', () => {
            expect(townFormeChoices({ species: 'Meloetta', moves: ['Round', 'Psychic'] })).toEqual([]);
            expect(townFormeChoices({ species: 'Meloetta', moves: [] })).toEqual([]);
            expect(townFormeChoices({ species: 'Chatot', moves: ['Relic Song'] })).toEqual([]);
        });
    });

    describe('speciesFormeToggle', () => {
        it('names Meloetta\'s formes whatever it knows, and nobody else\'s', () => {
            expect(speciesFormeToggle('Meloetta')?.alternate.species).toBe('Meloetta-Pirouette');
            expect(speciesFormeToggle('meloetta')?.move).toBe('Relic Song');
            expect(speciesFormeToggle('Chatot')).toBeUndefined();
            expect(speciesFormeToggle('')).toBeUndefined();
        });
    });

    describe('storedFormeValue', () => {
        it('stores the dex suffix for the alternate forme and nothing for the base', () => {
            expect(storedFormeValue('Meloetta-Pirouette')).toBe('Pirouette');
            expect(storedFormeValue('Meloetta')).toBeNull();
            expect(storedFormeValue('Deoxys-Attack')).toBeUndefined();
        });
    });

    describe('entryFormeSpecies', () => {
        it('builds a Meloetta that knows Relic Song in its stored forme', () => {
            expect(entryFormeSpecies({ species: 'Meloetta', moves: ['Relic Song'], forme: 'Meloetta-Pirouette' })).toBe(
                'Meloetta-Pirouette',
            );
        });

        it('reads the dex suffix the roster stores (SaveService.setForme)', () => {
            expect(entryFormeSpecies({ species: 'Meloetta', moves: ['Relic Song'], forme: 'Pirouette' })).toBe(
                'Meloetta-Pirouette',
            );
            expect(entryFormeSpecies({ species: 'Meloetta', moves: ['Psychic'], forme: 'Pirouette' })).toBe('Meloetta');
            expect(entryFormeSpecies({ species: 'Meloetta', moves: ['Relic Song'], forme: 'Aria' })).toBe('Meloetta');
            expect(entryFormeSpecies({ species: 'Pikachu', moves: ['Relic Song'], forme: 'Pirouette' })).toBe('Pikachu');
        });

        it('falls back to the base when nothing is stored, the base is stored, or the move is forgotten', () => {
            expect(entryFormeSpecies({ species: 'Meloetta', moves: ['Relic Song'] })).toBe('Meloetta');
            expect(entryFormeSpecies({ species: 'Meloetta', moves: ['Relic Song'], forme: 'Meloetta' })).toBe('Meloetta');
            expect(entryFormeSpecies({ species: 'Meloetta', moves: ['Psychic'], forme: 'Meloetta-Pirouette' })).toBe(
                'Meloetta',
            );
        });

        it('never builds a forme that is not the species own', () => {
            expect(entryFormeSpecies({ species: 'Meloetta', moves: ['Relic Song'], forme: 'Deoxys-Attack' })).toBe(
                'Meloetta',
            );
            expect(entryFormeSpecies({ species: 'Pikachu', moves: ['Relic Song'], forme: 'Meloetta-Pirouette' })).toBe(
                'Pikachu',
            );
        });
    });

    it('every forme in the table is a dex species, and the alternate has its own art form', () => {
        const pirouette = getPMDSpecies('Meloetta-Pirouette');
        expect(pirouette?.types).toEqual(['Normal', 'Fighting']);
        expect(getPMDSpecies('Meloetta')?.types).toEqual(['Normal', 'Psychic']);
        expect(formeFormVariant('Meloetta-Pirouette')).toBe('0001');
    });

    /**
     * What a body is DRAWN as (owner playtest 2026-12-10: the HUD kept
     * Meloetta's old face after Relic Song): its battle forme while that is
     * one of its own, else its species.
     */
    describe('currentFormeSpecies', () => {
        it('is the forme the body is in, in the table spelling', () => {
            expect(currentFormeSpecies('Meloetta', 'Meloetta-Pirouette')).toBe('Meloetta-Pirouette');
            expect(currentFormeSpecies('Meloetta', 'meloetta-pirouette')).toBe('Meloetta-Pirouette');
        });

        it('is the species for a base forme, no forme, or a forme that is not its own', () => {
            expect(currentFormeSpecies('Meloetta')).toBe('Meloetta');
            expect(currentFormeSpecies('Meloetta', '')).toBe('Meloetta');
            expect(currentFormeSpecies('Meloetta', null)).toBe('Meloetta');
            expect(currentFormeSpecies('Meloetta', 'Meloetta')).toBe('Meloetta');
            expect(currentFormeSpecies('Pikachu', 'Meloetta-Pirouette')).toBe('Pikachu');
            expect(currentFormeSpecies('Meloetta', 'Deoxys-Attack')).toBe('Meloetta');
        });
    });
});
