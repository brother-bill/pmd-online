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

    it('writes what a hit did back to its attacker after that hit\'s line, on the hit\'s own moment', () => {
        const writer = new LogWriter(logRoster(OPENING, SIDES));
        const cued = writer.turnCued([
            { k: 'turn', n: 2, hash: 0 },
            {
                k: 'strike',
                id: 'b0',
                move: 'Rock Slide',
                dir: 'left',
                hits: [
                    { id: 'r0', dmg: 9, selfStatus: ['paralysis'], selfAbility: 'Static' },
                    { id: 'r1', dmg: 9, order: 1, selfHp: 30, selfDmg: 4, selfAbility: 'Rough Skin' },
                ],
            },
            { k: 'strike', id: 'r0', move: 'Take Down', dir: 'right', hits: [{ id: 'b0', dmg: 10, selfHp: 20, selfDmg: 3 }] },
        ]);
        expect(cued.map(c => [c.line.kind, c.cue])).toEqual([
            ['turn', 'start'],
            ['hit', '1:0'],
            ['statusBy', '1:0'],
            ['hit', '1:1'],
            ['hurtBy', '1:1'],
            ['hit', '2:0'],
            ['recoil', '2:0'],
        ]);
        expect(cued[2]!.line).toMatchObject({ side: 'blue', params: { who: 'Onix', target: 'Machop #1', ability: 'Static' } });
        expect(cued[4]!.line.params).toEqual({ who: 'Onix', target: 'Machop #2', ability: 'Rough Skin', dmg: 4 });
        expect(cued[6]!.line).toMatchObject({ side: 'red', params: { who: 'Machop #1', dmg: 3 } });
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

    it('writes a seed or an orb with the turn\'s header, then the HP it moved', () => {
        const writer = new LogWriter(logRoster(OPENING, SIDES));
        const cued = writer.turnCued([
            { k: 'item', item: 'blast_seed', side: 'red', at: { x: 9, y: 4 }, targets: ['b0'], effects: [{ id: 'b0', dmg: 9 }] },
            { k: 'item', item: 'heal_seed', side: 'red', at: { x: 4, y: 4 }, targets: ['r1'], effects: [{ id: 'r1', healed: 5, cured: ['poison'] }] },
            { k: 'item', item: 'slumber_orb', side: 'red', at: { x: 9, y: 4 }, targets: ['b0'], effects: [{ id: 'b0', status: 'sleep' }] },
            { k: 'turn', n: 1, hash: 0 },
        ]);
        expect(cued.slice(1).map(c => [c.line.kind, c.line.params, c.line.side, c.cue])).toEqual([
            ['item', { side: 'red', item: 'blast_seed' }, 'red', 'start'],
            ['itemHit', { who: 'Onix', dmg: 9 }, 'blue', 'start'],
            ['item', { side: 'red', item: 'heal_seed' }, 'red', 'start'],
            ['healed', { who: 'Machop #2', n: 5 }, 'red', 'start'],
            ['item', { side: 'red', item: 'slumber_orb' }, 'red', 'start'],
        ]);
    });

    it('drops a turn where nothing landed', () => {
        const writer = new LogWriter(logRoster(OPENING, SIDES));
        expect(writer.turn([{ k: 'turn', n: 1, hash: 0 }, { k: 'step', id: 'r0', to: { x: 1, y: 1 }, dir: 'right' }])).toEqual([]);
    });
});

describe('the battle log: each line\'s moment on the field', () => {
    it('cues a hit by its target, a used move by its hit frame, a faint and a tick by their events', () => {
        const writer = new LogWriter(logRoster(OPENING, SIDES));
        const cued = writer.turnCued([
            { k: 'turn', n: 2, hash: 0 },
            { k: 'strike', id: 'r0', move: 'Karate Chop', dir: 'right', hits: [{ id: 'b0', dmg: 12 }] },
            { k: 'strike', id: 'r1', move: 'Focus Energy', dir: 'right', hits: [{ id: 'r1', dmg: 0 }] },
            { k: 'strike', id: 'b0', move: 'Rock Slide', dir: 'left', hits: [{ id: 'r0', dmg: 4 }, { id: 'r1', dmg: 0, miss: true }] },
            { k: 'tick', id: 'r0', dmg: 2, healed: 1 },
            { k: 'faint', id: 'r0' },
        ]);
        expect(cued.map(c => [c.line.kind, c.cue])).toEqual([
            ['turn', 'start'],
            ['hit', '1:0'],
            ['used', '2'],
            ['hit', '3:0'],
            ['miss', '3:1'],
            ['regen', '4'],
            ['tick', '4'],
            ['faint', '5'],
        ]);
    });

    it('lands a heal, a kit effect and the end with the line before them', () => {
        const writer = new LogWriter(logRoster(OPENING, SIDES));
        const cued = writer.turnCued([
            { k: 'turn', n: 1, hash: 0 },
            { k: 'kit', id: 'r1', effect: 'reinforce' },
            { k: 'strike', id: 'r0', move: 'Drain Punch', dir: 'right', hits: [{ id: 'b0', dmg: 9, healed: 3 }] },
            { k: 'kit', id: 'b0', effect: 'sash' },
            { k: 'faint', id: 'b0', by: 'r0' },
            { k: 'end', winner: 'red', reason: 'ko' },
        ]);
        expect(cued.map(c => [c.line.kind, c.cue])).toEqual([
            ['turn', 'start'],
            ['kitEvent', 'start'],
            ['hit', '2:0'],
            ['healed', '2:0'],
            ['kitEvent', '2:0'],
            ['ko', '4'],
            ['endWin', '4'],
        ]);
        // The plain lines are the cued ones, number for number.
        const plain = new LogWriter(logRoster(OPENING, SIDES)).turn([
            { k: 'turn', n: 1, hash: 0 },
            { k: 'kit', id: 'r1', effect: 'reinforce' },
        ]);
        expect(plain.map(l => [l.kind, l.seq])).toEqual([
            ['turn', 0],
            ['kitEvent', 1],
        ]);
    });
});
