import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { POPULATION_KEYS, parsePopulation, populationLine } from './population';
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

    it('reads trainers from totalTrainers, and the two live counts', () => {
        expect(parsePopulation(WIRE)).toEqual({ trainers: 1234, online: 37, inTown: 12 });
    });

    it('takes a null or missing live count as null', () => {
        expect(parsePopulation({ ...WIRE, online: null, inTown: null })).toEqual({ trainers: 1234, online: null, inTown: null });
        expect(parsePopulation({ totalTrainers: 5 })).toEqual({ trainers: 5, online: null, inTown: null });
    });

    it('refuses a body without a trainer count', () => {
        for (const body of [null, [], 'x', { ...WIRE, totalTrainers: '1' }, { online: 1 }, { ...WIRE, totalTrainers: -1 }, { ...WIRE, totalTrainers: 1.5 }]) {
            expect(parsePopulation(body), JSON.stringify(body)).toBeNull();
        }
    });
});

describe('populationLine', () => {
    it('every key has an English row', () => {
        for (const key of Object.values(POPULATION_KEYS)) expect(() => t(key), key).not.toThrow();
    });

    it('says "1,234 trainers · 37 online" on the title, in American English', () => {
        expect(populationLine({ trainers: 1234, online: 37, inTown: 12 }, { town: false }, t, 'en')).toBe('1,234 trainers · 37 online');
    });

    it('adds the town count in the square', () => {
        expect(populationLine({ trainers: 1234, online: 37, inTown: 12 }, { town: true }, t, 'en')).toBe(
            '1,234 trainers · 37 online · 12 in town',
        );
    });

    it('leaves the town part off when there is no town count', () => {
        expect(populationLine({ trainers: 1234, online: 37, inTown: null }, { town: true }, t, 'en')).toBe('1,234 trainers · 37 online');
    });

    it('hides the online part (and the town part with it) under three', () => {
        expect(populationLine({ trainers: 40, online: 2, inTown: 2 }, { town: true }, t, 'en')).toBe('40 trainers');
        expect(populationLine({ trainers: 40, online: 3, inTown: 2 }, { town: true }, t, 'en')).toBe('40 trainers · 3 online');
        expect(populationLine({ trainers: 40, online: 3, inTown: 3 }, { town: true }, t, 'en')).toBe('40 trainers · 3 online · 3 in town');
    });

    it('leaves out an online count api-time could not take', () => {
        expect(populationLine({ trainers: 40, online: null, inTown: 12 }, { town: true }, t, 'en')).toBe('40 trainers');
    });

    it('says one trainer', () => {
        expect(populationLine({ trainers: 1, online: 0, inTown: null }, { town: false }, t, 'en')).toBe('1 trainer');
    });

    it('is empty with no count', () => {
        expect(populationLine(null, { town: true }, t, 'en')).toBe('');
    });

    it('falls back to American English on a language the browser cannot format', () => {
        expect(populationLine({ trainers: 1234, online: 0, inTown: null }, { town: false }, t, '!!')).toBe('1,234 trainers');
    });
});
