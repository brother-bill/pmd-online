import { LogWriter, logRoster } from './colosseum-log.model';

const OPENING = [
    { id: 'r0', speciesName: 'Machop' },
    { id: 'r1', speciesName: 'Machop' },
    { id: 'b0', speciesName: 'Onix' },
];
const SIDES = new Map([
    ['r0', 'red' as const],
    ['r1', 'red' as const],
    ['b0', 'blue' as const],
]);

describe('the battle log', () => {
    it('numbers a species only when a side fields more than one', () => {
        const roster = logRoster(OPENING, SIDES);
        expect(roster.get('r0')).toEqual({ label: 'Machop #1', side: 'red' });
        expect(roster.get('r1')).toEqual({ label: 'Machop #2', side: 'red' });
        expect(roster.get('b0')).toEqual({ label: 'Onix', side: 'blue' });
    });

    it('writes a hit with its tags, a status move without damage, a miss and a knock-out', () => {
        const writer = new LogWriter(logRoster(OPENING, SIDES));
        const lines = writer.turn([
            { k: 'turn', n: 4, hash: 0 },
            { k: 'strike', id: 'r0', move: 'Karate Chop', dir: 'right', hits: [{ id: 'b0', dmg: 12, crit: true, eff: 2 }] },
            { k: 'strike', id: 'r1', move: 'Leer', dir: 'right', hits: [{ id: 'b0', dmg: 0 }] },
            { k: 'strike', id: 'b0', move: 'Rock Throw', dir: 'left', hits: [{ id: 'r0', dmg: 0, miss: true }] },
            { k: 'faint', id: 'b0', by: 'r0' },
            { k: 'end', winner: 'red', reason: 'ko' },
        ]);
        expect(lines.map(l => l.kind)).toEqual(['turn', 'hit', 'status', 'miss', 'ko', 'endWin']);
        expect(lines[0]!.params).toEqual({ n: 4 });
        expect(lines[1]).toMatchObject({ side: 'red', tags: ['crit', 'super'], params: { who: 'Machop #1', target: 'Onix', dmg: 12 } });
        expect(lines[2]!.params).not.toHaveProperty('dmg');
        expect(lines[4]!.params).toEqual({ who: 'Onix', by: 'Machop #1' });
        expect(new Set(lines.map(l => l.seq)).size).toBe(lines.length);
    });

    it('takes the turn number it is given when the events carry none (the last turn)', () => {
        const writer = new LogWriter(logRoster(OPENING, SIDES));
        const lines = writer.turn([{ k: 'end', winner: null, reason: 'turnLimit' }], 40);
        expect(lines.map(l => [l.kind, l.turn])).toEqual([
            ['turn', 40],
            ['endLimit', 40],
        ]);
    });

    it('writes a kit effect (a reinforcement, a Focus Sash, a revive) as its own line', () => {
        const writer = new LogWriter(logRoster(OPENING, SIDES));
        const lines = writer.turn([
            { k: 'turn', n: 1, hash: 0 },
            { k: 'kit', id: 'r1', effect: 'reinforce' },
            { k: 'kit', id: 'b0', effect: 'sash' },
            { k: 'kit', id: 'r0', effect: 'revive' },
        ]);
        expect(lines.slice(1).map(l => [l.kind, l.params['effect'], l.params['who'], l.side])).toEqual([
            ['kitEvent', 'reinforce', 'Machop #2', 'red'],
            ['kitEvent', 'sash', 'Onix', 'blue'],
            ['kitEvent', 'revive', 'Machop #1', 'red'],
        ]);
    });

    it('drops a turn where nothing landed', () => {
        const writer = new LogWriter(logRoster(OPENING, SIDES));
        expect(writer.turn([{ k: 'turn', n: 1, hash: 0 }, { k: 'step', id: 'r0', to: { x: 1, y: 1 }, dir: 'right' }])).toEqual([]);
    });
});
