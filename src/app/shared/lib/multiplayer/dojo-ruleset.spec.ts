import { BALANCE } from '../../config/balance.config';
import {
    DOJO_DEFAULT_RULESET,
    DOJO_UNRESTRICTED_RULESET,
    normalizeRuleset,
    seatCountValid,
    seatRangeForMode,
    teamIdAt,
    teamLetter,
    teamShape,
    teamsForSeats,
    winsNeeded,
} from './dojo-ruleset';
import {
    decideByElimination,
    decideByTurnLimit,
    initialMatchState,
    liveTeams,
    nextGame,
    orderHitsBySpeed,
    seriesComplete,
    seriesWinner,
    teamHpPercent,
    turnLimitReached,
} from './dojo-match';

const A = 'peer-a';
const B = 'peer-b';
const C = 'peer-c';
const D = 'peer-d';

function match1v1(overrides = {}) {
    return initialMatchState(
        normalizeRuleset({ ...DOJO_DEFAULT_RULESET, ...overrides }),
        [A, B],
        0,
    );
}

describe('dojo rulesets (doc 25 §6)', () => {
    it('clamps a peer-supplied ruleset into the legal space', () => {
        const wild = normalizeRuleset({
            mode: 'chaos' as never,
            levelCap: 9999,
            items: 'everything' as never,
            hazards: 'lava' as never,
            turnLimit: 100000,
            bestOf: 999,
        });
        expect(wild.mode).toBe(DOJO_DEFAULT_RULESET.mode);
        expect(wild.levelCap).toBe(BALANCE.dojoLevelCapMax);
        expect(wild.items).toBe(DOJO_DEFAULT_RULESET.items);
        expect(wild.hazards).toBe(DOJO_DEFAULT_RULESET.hazards);
        expect(wild.turnLimit).toBe(BALANCE.dojoTurnLimitMax);
        expect(wild.bestOf).toBe(BALANCE.dojoBestOfMax);
    });

    describe('the unrestricted match (owner call, 2026-09-12)', () => {
        it('is level sync off plus own bags, and survives the wire', () => {
            const wire = JSON.parse(
                JSON.stringify(DOJO_UNRESTRICTED_RULESET),
            ) as Partial<typeof DOJO_UNRESTRICTED_RULESET>;
            const agreed = normalizeRuleset(wire);

            expect(agreed.levelSync).toBe(false);
            expect(agreed.items).toBe('bag');
        });

        it('keeps the agreed cap while sync is off, so toggling back restores it', () => {
            const agreed = normalizeRuleset({ levelSync: false, levelCap: 42 });

            expect(agreed.levelSync).toBe(false);
            expect(agreed.levelCap).toBe(42);
            expect(normalizeRuleset({ ...agreed, levelSync: true }).levelCap).toBe(42);
        });

        it('reads a missing levelSync as ON: the safer half of a stale payload', () => {
            // A peer on an older build sends no flag at all — that match is
            // synced, never silently unrestricted.
            expect(normalizeRuleset({ mode: '1v1' }).levelSync).toBe(true);
            expect(normalizeRuleset({ levelSync: 'yes' as never }).levelSync).toBe(true);
        });
    });

    it('keeps turnLimit 0 (no limit) instead of clamping it up to the min', () => {
        expect(normalizeRuleset({ turnLimit: 0 }).turnLimit).toBe(0);
        expect(normalizeRuleset({ turnLimit: 1 }).turnLimit).toBe(BALANCE.dojoTurnLimitMin);
    });

    it('rounds an even bestOf up to odd, so a series always resolves', () => {
        expect(normalizeRuleset({ bestOf: 2 }).bestOf).toBe(3);
        expect(normalizeRuleset({ bestOf: 4 }).bestOf).toBe(5);
        expect(winsNeeded(3)).toBe(2);
        expect(winsNeeded(5)).toBe(3);
    });

    it('survives garbage without throwing', () => {
        expect(normalizeRuleset(undefined)).toEqual(DOJO_DEFAULT_RULESET);
        expect(normalizeRuleset(null)).toEqual(DOJO_DEFAULT_RULESET);
        expect(normalizeRuleset({ levelCap: Number.NaN }).levelCap).toBe(
            DOJO_DEFAULT_RULESET.levelCap,
        );
    });

    it('seats: 1v1 and 2v2 are exact, ffa runs to the party ceiling', () => {
        expect(seatRangeForMode('1v1')).toEqual({ min: 2, max: 2 });
        expect(seatRangeForMode('2v2')).toEqual({ min: 4, max: 4 });
        expect(seatRangeForMode('ffa')).toEqual({ min: 2, max: BALANCE.dojoMaxSeats });
        expect(seatCountValid([A, B], '1v1')).toBe(true);
        expect(seatCountValid([A], '1v1')).toBe(false);
        expect(seatCountValid([A, B, C], '1v1')).toBe(false);
        expect(seatCountValid([A, B, C, D], '2v2')).toBe(true);
        expect(seatCountValid([A, B, C], 'ffa')).toBe(true);
        // A hole in the seat list is never startable
        expect(seatCountValid([A, ''], '1v1')).toBe(false);
    });

    it('teams derive from seat ORDER alone, so every client agrees', () => {
        expect(teamsForSeats([A, B], '1v1')).toEqual({ [A]: 'a', [B]: 'b' });
        expect(teamsForSeats([A, B, C, D], '2v2')).toEqual({
            [A]: 'a',
            [B]: 'a',
            [C]: 'b',
            [D]: 'b',
        });
        expect(teamsForSeats([A, B, C], 'ffa')).toEqual({ [A]: 'a', [B]: 'b', [C]: 'c' });
        expect(teamIdAt(0)).toBe('a');
        expect(teamIdAt(7)).toBe('h');
    });

    it('team marks are letter + shape, so nothing rests on colour', () => {
        // WCAG 2.2 AA: the two sides must stay apart in greyscale and in a
        // screen reader, where only the letter survives
        expect(teamLetter('a')).toBe('A');
        expect(teamLetter('b')).toBe('B');
        expect(teamShape('a')).not.toBe(teamShape('b'));
        // Every seat of an 8-way ffa gets a distinct shape
        const shapes = new Set(
            Array.from({ length: BALANCE.dojoMaxSeats }, (_, i) => teamShape(teamIdAt(i))),
        );
        expect(shapes.size).toBe(BALANCE.dojoMaxSeats);
    });
});

describe('dojo match outcomes (doc 25 §6)', () => {
    const teams1v1 = { [A]: 'a', [B]: 'b' };
    const teams2v2 = { [A]: 'a', [B]: 'a', [C]: 'b', [D]: 'b' };

    it('elimination: the last team standing takes it', () => {
        const match = { ...match1v1(), fainted: [B] };
        expect(liveTeams(teams1v1, match)).toEqual(['a']);
        expect(decideByElimination(teams1v1, match, 'ko')).toEqual({
            winnerTeam: 'a',
            reason: 'ko',
        });
    });

    it('elimination: a 2v2 stays live while either half of a team stands', () => {
        const match = initialMatchState(normalizeRuleset({ mode: '2v2' }), [A, B, C, D], 0);
        expect(decideByElimination(teams2v2, { ...match, fainted: [C] }, 'ko')).toBeNull();
        expect(
            decideByElimination(teams2v2, { ...match, fainted: [C], forfeited: [D] }, 'forfeit'),
        ).toEqual({ winnerTeam: 'a', reason: 'forfeit' });
    });

    it('elimination: nobody left is a draw, not a coin flip', () => {
        const match = { ...match1v1(), fainted: [A, B] };
        expect(decideByElimination(teams1v1, match, 'ko')).toEqual({
            winnerTeam: null,
            reason: 'ko',
        });
    });

    it('elimination: a decided game and a one-sided seating decide nothing', () => {
        const decided = { ...match1v1(), fainted: [B], result: { winnerTeam: 'a', reason: 'ko' as const } };
        expect(decideByElimination(teams1v1, decided, 'ko')).toBeNull();
        // Two seats on the SAME team is not a match — a KO there must not
        // "win" it for the team that just lost someone
        const sameSide = initialMatchState(normalizeRuleset(), [A, B], 0);
        expect(decideByElimination({ [A]: 'a', [B]: 'a' }, { ...sameSide, fainted: [B] }, 'ko')).toBeNull();
    });

    it('turn limit: team HP% decides, eliminated fighters still count as maxHp', () => {
        const match = initialMatchState(normalizeRuleset({ mode: '2v2' }), [A, B, C, D], 0);
        const withKo = { ...match, fainted: [B] };
        const vitals = {
            [A]: { hp: 50, maxHp: 50 },
            [B]: { hp: 0, maxHp: 50 },
            [C]: { hp: 40, maxHp: 50 },
            [D]: { hp: 40, maxHp: 50 },
        };
        const percent = teamHpPercent(teams2v2, withKo, vitals);
        // Team 'a' lost a fighter: 50/100, not 50/50 — a traded KO must not
        // read as "untouched"
        expect(percent['a']).toBeCloseTo(0.5);
        expect(percent['b']).toBeCloseTo(0.8);
        expect(decideByTurnLimit(teams2v2, withKo, vitals)).toEqual({
            winnerTeam: 'b',
            reason: 'turnLimit',
        });
    });

    it('turn limit: an exact tie is a draw', () => {
        const match = match1v1();
        expect(
            decideByTurnLimit(teams1v1, match, {
                [A]: { hp: 30, maxHp: 60 },
                [B]: { hp: 20, maxHp: 40 },
            }),
        ).toEqual({ winnerTeam: null, reason: 'turnLimit' });
    });

    it('turn limit: missing vitals read as 0, never as full health', () => {
        const match = match1v1();
        const percent = teamHpPercent(teams1v1, match, { [A]: { hp: 10, maxHp: 20 } });
        expect(percent['a']).toBeCloseTo(0.5);
        expect(percent['b']).toBe(0);
    });

    it('turn limit: counts from the game start, and 0 never trips', () => {
        const match = { ...match1v1({ turnLimit: BALANCE.dojoTurnLimitMin }), startRound: 5 };
        expect(turnLimitReached(match, 5 + BALANCE.dojoTurnLimitMin - 1)).toBe(false);
        expect(turnLimitReached(match, 5 + BALANCE.dojoTurnLimitMin)).toBe(true);
        expect(turnLimitReached({ ...match1v1({ turnLimit: 0 }) }, 9999)).toBe(false);
    });

    it('series: a best-of resolves, and a rematch keeps the tally', () => {
        const base = match1v1({ bestOf: 3 });
        const oneNil = { ...base, wins: { a: 1 }, result: { winnerTeam: 'a', reason: 'ko' as const } };
        expect(seriesWinner(oneNil)).toBeNull();
        expect(seriesComplete(oneNil)).toBe(false);

        const rolled = nextGame(oneNil, 12);
        expect(rolled.game).toBe(2);
        expect(rolled.startRound).toBe(12);
        expect(rolled.result).toBeUndefined();
        expect(rolled.wins).toEqual({ a: 1 });

        const twoNil = { ...rolled, wins: { a: 2 }, result: { winnerTeam: 'a', reason: 'ko' as const } };
        expect(seriesWinner(twoNil)).toBe('a');
        expect(seriesComplete(twoNil)).toBe(true);
    });

    it('series: an all-draw best-of still completes when the games run out', () => {
        const drawn = {
            ...match1v1({ bestOf: 1 }),
            result: { winnerTeam: null, reason: 'turnLimit' as const },
        };
        expect(seriesWinner(drawn)).toBeNull();
        expect(seriesComplete(drawn)).toBe(true);
    });

    it('hit order is speed-first, peer-id second — never arrival order', () => {
        const hits = [
            { from: 'zzz', speed: 10 },
            { from: 'aaa', speed: 90 },
            { from: 'mmm', speed: 90 },
        ];
        expect(orderHitsBySpeed(hits).map(h => h.from)).toEqual(['aaa', 'mmm', 'zzz']);
        // Reversing the input cannot change the outcome
        expect(orderHitsBySpeed([...hits].reverse()).map(h => h.from)).toEqual([
            'aaa',
            'mmm',
            'zzz',
        ]);
        // A missing speed sorts last rather than throwing
        expect(orderHitsBySpeed([{ from: 'aaa' }, { from: 'bbb', speed: 1 }])[0].from).toBe('bbb');
    });
});
