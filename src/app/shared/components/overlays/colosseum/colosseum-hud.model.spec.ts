import { BALANCE } from '../../../config/balance.config';
import { kitLineParams, momentum, pct, scoutSide, snapStake, stakeIndex, stakeLadder, tugShare, type SideStrength, type StrengthSample } from './colosseum-hud.model';

const side = (standing: number, total: number, hp: number, maxHp: number): SideStrength => ({ standing, total, hp, maxHp });

describe('the stake ladder (owner 2026-10-26: the slider stopped at 500 while Max set 501)', () => {
    it('ends on the grain below an off-grain max, so slider, input and Max agree', () => {
        const ladder = stakeLadder(50, 501, 10);
        expect(ladder[0]).toBe(50);
        expect(ladder[ladder.length - 1]).toBe(500);
        expect(ladder).not.toContain(501);
        expect(snapStake(ladder, 501)).toBe(500);
        expect(stakeIndex(ladder, 501)).toBe(ladder.length - 1);
    });

    it('keeps an off-grain ante as the floor, then climbs on the grain', () => {
        const ladder = stakeLadder(66, 200, 50);
        expect(ladder).toEqual([66, 100, 150, 200]);
        expect(snapStake(ladder, 0)).toBe(66);
        expect(snapStake(ladder, 80)).toBe(66);
        expect(snapStake(ladder, 84)).toBe(100);
    });

    it('is one stake when min and max meet (the Finale), or when max is below min', () => {
        expect(stakeLadder(10_000, 10_000, 50)).toEqual([10_000]);
        expect(stakeLadder(250, 100, 50)).toEqual([250]);
        expect(stakeLadder(250, 2500, 0)).toEqual([250]);
    });

    it('lands every index on a stake the buttons can also reach', () => {
        const ladder = stakeLadder(250, 2500, 50);
        for (let i = 0; i < ladder.length; i++) {
            expect(snapStake(ladder, ladder[i]!)).toBe(ladder[i]);
            expect(stakeIndex(ladder, ladder[i]!)).toBe(i);
        }
        expect(ladder[ladder.length - 1]).toBe(2500);
    });

    it('breaks a tie toward the lower stake', () => {
        expect(snapStake([100, 150], 125)).toBe(100);
        expect(stakeIndex([], 5)).toBe(0);
    });
});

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
    it('groups a side by species and names each species\' types, dual types in dex order', () => {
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
});
