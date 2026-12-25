import { BALANCE } from '../../../shared/config/balance.config';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makePiece } from '../lib/colosseum-kit';
import type { ColosseumMatchup } from '../lib/colosseum-types';
import type { DailyResult } from '../lib/colosseum-daily';
import { enInstant } from '../../../../testing/en-pack';
import { dailyLetters, dailyShareLine, dailyWords, kitLineParams, momentum, pct, reinforceNote, scoutSide, tugShare, type SideStrength, type StrengthSample } from './colosseum-hud.model';

const side = (standing: number, total: number, hp: number, maxHp: number): SideStrength => ({ standing, total, hp, maxHp });

describe('kit copy params come from BALANCE, never the strings', () => {
    it('gives swarm its head count and titan its ratio', () => {
        const params = kitLineParams({ key: 'titanPct', value: '4' });
        expect(params['ratio']).toBe(pct(1 / BALANCE.colosseum.titanShare));
        expect(params['from']).toBe(BALANCE.colosseum.swarmFrom);
        expect(kitLineParams({ key: 'swarmPct', value: '0.15', from: 5 })['from']).toBe(5);
    });

    it('prints at most two decimals', () => {
        expect(pct(0.1 + 0.2)).toBe('0.3');
        expect(pct(2)).toBe('2');
    });
});

describe('the Daily Card\'s line to copy (doc 64 §16.3)', () => {
    const t = (key: string, params?: Record<string, string | number>) => enInstant(key, params);
    const result = (over: Partial<DailyResult>): DailyResult => ({ dayKey: '2026-12-22', code: 'C661', outcomes: [], end: 'cashOut', paid: 0, ...over });

    it('names the day, the card code, every bout, the end and the Poké', () => {
        expect(dailyShareLine(t, result({ outcomes: ['W', 'W', 'L', 'W', 'W', 'W'], end: 'champion', paid: 4700 })))
            .toBe('Daily Card 2026-12-22 · C661 · W W L W W W · Champion · 4,700 Poké');
        expect(dailyShareLine(t, result({ outcomes: ['W', 'D', 'W'], end: 'cashOut', paid: 150 })))
            .toBe('Daily Card 2026-12-22 · C661 · W D W · Cashed out · 150 Poké');
        expect(dailyShareLine(t, result({ outcomes: ['L', 'W', 'L'], end: 'hearts', paid: 25 })))
            .toBe('Daily Card 2026-12-22 · C661 · L W L · Out of hearts · 25 Poké');
    });

    it('says so when the run was cashed out before a bout', () => {
        expect(dailyShareLine(t, result({}))).toBe('Daily Card 2026-12-22 · C661 · No bouts fought · Cashed out · 0 Poké');
        expect(dailyWords(t, result({}))).toBe(dailyLetters(t, result({})));
    });
});

describe('the strength readout', () => {
    it('is even at the bell whatever the head counts', () => {
        expect(tugShare(side(30, 30, 900, 900), side(3, 3, 300, 300))).toBe(0.5);
        expect(tugShare(side(0, 1, 0, 0), side(0, 1, 0, 0))).toBe(0.5);
        expect(tugShare(side(1, 1, 50, 100), side(1, 1, 100, 100))).toBeCloseTo(1 / 3);
    });

    it('gives momentum to the side that lost the smaller share of its own HP', () => {
        const samples: StrengthSample[] = [
            { turn: 1, red: side(30, 30, 900, 900), blue: side(3, 3, 300, 300) },
            { turn: 2, red: side(29, 30, 800, 900), blue: side(3, 3, 200, 300) },
            { turn: 3, red: side(28, 30, 700, 900), blue: side(2, 3, 100, 300) },
        ];
        const m = momentum(samples)!;
        expect(m.leader).toBe('red');
        expect(m).toMatchObject({ redLost: 200, blueLost: 200, redKos: 2, blueKos: 1, turns: 2 });
    });

    it('calls it even inside 1% and waits for two samples', () => {
        expect(momentum([])).toBeNull();
        const even = momentum([
            { turn: 1, red: side(1, 1, 100, 100), blue: side(1, 1, 100, 100) },
            { turn: 2, red: side(1, 1, 100, 100), blue: side(1, 1, 100, 100) },
        ]);
        expect(even?.leader).toBeNull();
    });
});

describe('the scouting report (owner 2026-10-27: the types, to read the matchups)', () => {
    it('gives a species one row and names its types, dual types in dex order', () => {
        const groups = scoutSide([
            { species: 'Zubat', level: 12, moves: ['Bite'] },
            { species: 'Squirtle', level: 9, moves: ['Tackle'] },
            { species: 'Squirtle', level: 7, moves: ['Bubble'] },
        ]);
        expect(groups.map(g => [g.species, g.count, g.levels, g.types])).toEqual([
            ['Squirtle', 2, '7–9', ['Water']],
            ['Zubat', 1, '12', ['Poison', 'Flying']],
        ]);
    });

    it('gives each coat its own row and face: a shiny, a mega with its types, and the player\'s own look', () => {
        const rows = scoutSide([
            { species: 'Charizard', level: 40, moves: ['Ember'], mega: 'Mega-X' },
            { species: 'Charizard', level: 40, moves: ['Ember'] },
            { species: 'Charizard', level: 40, moves: ['Ember'], shiny: true },
            { species: 'Unown', level: 40, moves: ['Hidden Power'], looks: { id: 'r1', arrivedAs: { id: 'unownb', name: 'Unown-B' } } },
        ]);
        expect(rows.map(r => [r.species, r.mega ?? '', r.shiny, r.types])).toEqual([
            ['Charizard', 'Mega-X', false, ['Fire', 'Dragon']],
            ['Charizard', '', false, ['Fire', 'Flying']],
            ['Charizard', '', true, ['Fire', 'Flying']],
            ['Unown', '', false, ['Psychic']],
        ]);
        expect(rows.map(r => [r.portrait.species, r.portrait.shiny, r.portrait.arrivedAs])).toEqual([
            ['Charizard-Mega-X', false, null],
            ['Charizard', false, null],
            ['Charizard', true, null],
            ['Unown', false, { id: 'unownb', name: 'Unown-B' }],
        ]);
    });
});

describe('the reinforcements line (#7349)', () => {
    const army = (species: readonly string[]): ColosseumMatchup => ({
        id: 'army:spec',
        bout: 4,
        archetype: 'spec',
        red: species.map(s => ({ species: s, level: 30, moves: ['Tackle'] })),
        blue: [{ species: 'Geodude', level: 30, moves: ['Tackle'] }],
        pit: { w: 16, h: 10 },
        sideCap: BALANCE.colosseum.teamCap,
    });
    const rescueTeam = makePiece('rt', 'rescueTeam', 'legendary')!;
    const en = JSON.parse(readFileSync(join(process.cwd(), 'public/i18n/en.json'), 'utf8')) as {
        story: { colosseum: { kit: Record<string, string>; piece: Record<string, { text: string }> } };
    };

    it('names who joins when all of them fit', () => {
        expect(reinforceNote([rescueTeam], army(['Lumineon', 'Gengar']), 'red')).toEqual({
            key: 'story.colosseum.kit.reinforceAll',
            params: { promised: 3, joining: 3, cap: 6, species: 'Gengar' },
            short: false,
        });
    });

    it('says the side cap stopped some, or all, of them', () => {
        const semi = reinforceNote([rescueTeam], army(['Lumineon', 'Combusken', 'Girafarig', 'Froslass', 'Gengar']), 'red');
        expect(semi).toEqual({ key: 'story.colosseum.kit.reinforceSome', params: { promised: 3, joining: 1, cap: 6, species: 'Gengar' }, short: true });
        const final = reinforceNote([rescueTeam], army(['Lumineon', 'Combusken', 'Girafarig', 'Froslass', 'Gengar', 'Slaking']), 'red');
        expect(final).toEqual({ key: 'story.colosseum.kit.reinforceNone', params: { promised: 3, joining: 0, cap: 6, species: '' }, short: true });
    });

    it('is absent without a reinforcement in the kit', () => {
        expect(reinforceNote([], army(['Lumineon']), 'red')).toBeNull();
    });

    it('the item text names the cap it is held to, and every key reads its params', () => {
        expect(rescueTeam.params?.['cap']).toBe(BALANCE.colosseum.teamCap);
        expect(en.story.colosseum.piece['rescueTeam']!.text).toContain('{{cap}}');
        expect(en.story.colosseum.piece['callForBackup']!.text).toContain('{{cap}}');
        expect(en.story.colosseum.kit['reinforceSome']).toContain('{{cap}}');
        expect(en.story.colosseum.kit['reinforceNone']).toContain('{{cap}}');
    });
});
