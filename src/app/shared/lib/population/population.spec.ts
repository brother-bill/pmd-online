import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PopulationResponseSchema } from '@singularity/pmd-contracts';
import { describe, expect, it } from 'vitest';
import { POPULATION_KEYS, parsePopulation, populationLine, populationStats } from './population';
import type { Translate } from './population';

const en = JSON.parse(readFileSync(join(process.cwd(), 'public/i18n/en.json'), 'utf8')) as Record<string, unknown>;

/** The English pack's string at `key`, `{{count}}` filled in. */
const t: Translate = (key, params) => {
    const value = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], en);
    if (typeof value !== 'string') throw new Error(`no English row for ${key}`);
    return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) => params?.[name] ?? '');
};

describe('parsePopulation', () => {
    /** api-time's body (`PopulationResponseSchema`). */
    const WIRE = { online: 37, inTown: 12, totalPlayers: 900, totalTrainers: 1234, at: '2026-11-02T12:00:00.000Z' };

    it('reads rescue teams from totalTrainers, and the online count', () => {
        expect(parsePopulation(WIRE)).toEqual({ rescueTeams: 1234, online: 37 });
    });

    it('takes a null online count as null', () => {
        expect(parsePopulation({ ...WIRE, online: null })).toEqual({ rescueTeams: 1234, online: null });
    });

    it('reads playedToday when the pinned contract carries it, and leaves it off when the body has none', () => {
        // pmd-shared dba7a8f adds the field; a contract pinned before it strips it.
        const carried = 'playedToday' in PopulationResponseSchema.shape;
        expect(parsePopulation({ ...WIRE, playedToday: 52 })).toEqual(
            carried ? { rescueTeams: 1234, online: 37, playedToday: 52 } : { rescueTeams: 1234, online: 37 },
        );
        expect(parsePopulation({ ...WIRE, playedToday: null })).toEqual(
            carried ? { rescueTeams: 1234, online: 37, playedToday: null } : { rescueTeams: 1234, online: 37 },
        );
        expect(parsePopulation(WIRE)).not.toHaveProperty('playedToday');
    });

    it('refuses a body without a rescue team count', () => {
        for (const body of [null, [], 'x', { ...WIRE, totalTrainers: '1' }, { online: 1 }, { ...WIRE, totalTrainers: -1 }, { ...WIRE, totalTrainers: 1.5 }]) {
            expect(parsePopulation(body), JSON.stringify(body)).toBeNull();
        }
    });

    it('refuses a body the contract refuses in any other field', () => {
        const { online: _online, ...noOnline } = WIRE;
        const { at: _at, ...noAt } = WIRE;
        for (const body of [noOnline, noAt, { ...WIRE, online: -1 }, { ...WIRE, online: '37' }, { ...WIRE, inTown: 1.5 }, { ...WIRE, at: 'yesterday' }, { totalTrainers: 5 }]) {
            expect(parsePopulation(body), JSON.stringify(body)).toBeNull();
        }
    });
});

describe('populationStats', () => {
    it('every key has an English row', () => {
        for (const key of Object.values(POPULATION_KEYS)) expect(() => t(key), key).not.toThrow();
    });

    it('never says "trainers" to a player: a player is a Pokémon', () => {
        const rows = JSON.stringify(en['population']);
        expect(rows).not.toMatch(/trainer/i);
    });

    it('never calls the game-wide count "online": nobody is to expect to see those players', () => {
        const rows = JSON.stringify(en['population']);
        expect(rows).not.toMatch(/online/i);
    });

    it('tells a player how to meet anyone: a party, or Chimecho and Zosma', () => {
        expect(t(POPULATION_KEYS.badgeHint)).toContain('Chimecho');
        expect(t(POPULATION_KEYS.soloHint)).toMatch(/party/);
        expect(t(POPULATION_KEYS.soloHint)).toMatch(/Zosma/);
    });

    it('says "1,234 rescue teams" and "37 playing now" as two stats, in American English', () => {
        expect(populationStats({ rescueTeams: 1234, online: 37 }, t, 'en')).toEqual(['1,234 rescue teams', '37 playing now']);
    });

    it('hides the online count under three', () => {
        expect(populationStats({ rescueTeams: 40, online: 2 }, t, 'en')).toEqual(['40 rescue teams']);
        expect(populationStats({ rescueTeams: 40, online: 3 }, t, 'en')).toEqual(['40 rescue teams', '3 playing now']);
    });

    it('leaves out an online count api-time could not take', () => {
        expect(populationStats({ rescueTeams: 40, online: null }, t, 'en')).toEqual(['40 rescue teams']);
    });

    it('says one rescue team', () => {
        expect(populationStats({ rescueTeams: 1, online: 0 }, t, 'en')).toEqual(['1 rescue team']);
    });

    it('is empty with no count', () => {
        expect(populationStats(null, t, 'en')).toEqual([]);
    });

    it('falls back to American English on a language the browser cannot format', () => {
        expect(populationStats({ rescueTeams: 1234, online: 0 }, t, '!!')).toEqual(['1,234 rescue teams']);
    });
});

describe('populationLine', () => {
    it('joins the two stats for the title footer', () => {
        expect(populationLine({ rescueTeams: 1234, online: 37 }, t, 'en')).toBe('1,234 rescue teams · 37 playing now');
    });

    it('is empty with no count', () => {
        expect(populationLine(null, t, 'en')).toBe('');
    });
});
