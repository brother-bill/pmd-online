import { describe, expect, it } from 'vitest';
import { checkTeamName } from './team-name';
import { NICKNAME_MAX_LENGTH, checkNickname, pokemonName, validNickname } from './pokemon-nickname';

/** Built from code points so no invisible character has to live in this file. */
const ch = (...codes: number[]) => String.fromCodePoint(...codes);

describe('checkNickname (owner 2026-12-06: 1 to 10 characters, the team name’s rule)', () => {
    it('trims and folds whitespace like a team name, and keeps the rest as typed', () => {
        expect(checkNickname('  Sparky ')).toEqual({ ok: true, nickname: 'Sparky' });
        expect(checkNickname('Mr   Zap')).toEqual({ ok: true, nickname: 'Mr Zap' });
        expect(checkNickname('ピカ')).toEqual({ ok: true, nickname: 'ピカ' });
    });

    it('treats an empty field as clearing the nickname, not as a refusal', () => {
        expect(checkNickname('')).toEqual({ ok: true, nickname: null });
        expect(checkNickname('   ')).toEqual({ ok: true, nickname: null });
    });

    it('caps at 10 UTF-16 units, the units the field’s maxlength counts', () => {
        expect(NICKNAME_MAX_LENGTH).toBe(10);
        expect(checkNickname('A'.repeat(10))).toEqual({ ok: true, nickname: 'A'.repeat(10) });
        expect(checkNickname('A'.repeat(11))).toEqual({ ok: false, reason: 'long' });
        // Five emoji are ten units; six are twelve.
        expect(checkNickname(ch(0x1f31f).repeat(5)).ok).toBe(true);
        expect(checkNickname(ch(0x1f31f).repeat(6))).toEqual({ ok: false, reason: 'long' });
    });

    it('refuses what a team name refuses: control and bidi characters, and filtered words', () => {
        expect(checkNickname(`Zap${ch(0)}`)).toEqual({ ok: false, reason: 'control' });
        expect(checkNickname(`${ch(0x202e)}Zap`)).toEqual({ ok: false, reason: 'control' });
        expect(checkNickname('Fuck')).toEqual({ ok: false, reason: 'filtered' });
        expect(checkTeamName('Fuck')).toEqual({ ok: false, reason: 'filtered' });
        // The Scunthorpe check the filter itself holds: an innocent word passes.
        expect(checkNickname('Classy').ok).toBe(true);
    });
});

describe('pokemonName', () => {
    it('is the nickname when there is one, else the species', () => {
        expect(pokemonName({ species: 'Pikachu', nickname: 'Sparky' })).toBe('Sparky');
        expect(pokemonName({ species: 'Pikachu' })).toBe('Pikachu');
        expect(pokemonName({ species: 'Pikachu', nickname: null })).toBe('Pikachu');
        expect(pokemonName({ species: 'Pikachu', nickname: '' })).toBe('Pikachu');
    });

    it('never shows a stored nickname the rule would refuse (a hand-edited save)', () => {
        expect(pokemonName({ species: 'Pikachu', nickname: 'Fuck' })).toBe('Pikachu');
        expect(pokemonName({ species: 'Pikachu', nickname: 'A'.repeat(11) })).toBe('Pikachu');
        expect(pokemonName({ species: 'Pikachu', nickname: ' Sparky ' })).toBe('Pikachu');
        expect(validNickname(`Zap${ch(0x202e)}`)).toBeNull();
        // And asks again with the same answer (the verdict cache).
        expect(validNickname('Sparky')).toBe('Sparky');
        expect(validNickname('Sparky')).toBe('Sparky');
    });
});
