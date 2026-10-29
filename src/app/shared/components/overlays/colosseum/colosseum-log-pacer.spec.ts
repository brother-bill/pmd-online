import type { ColosseumEvent } from '../../../lib/colosseum/colosseum-types';
import { LogWriter, logRoster, type ColosseumLogLine } from './colosseum-log.model';
import { LogPacer } from './colosseum-log-pacer';

const OPENING = [
    { id: 'r0', speciesName: 'Machop' },
    { id: 'b0', speciesName: 'Onix' },
    { id: 'b1', speciesName: 'Geodude' },
];
const SIDES = new Map([
    ['r0', 'red' as const],
    ['b0', 'blue' as const],
    ['b1', 'blue' as const],
]);

const TURN: ColosseumEvent[] = [
    { k: 'turn', n: 3, hash: 0 },
    { k: 'strike', id: 'r0', move: 'Low Kick', dir: 'right', hits: [{ id: 'b0', dmg: 8 }, { id: 'b1', dmg: 6 }] },
    { k: 'faint', id: 'b1', by: 'r0' },
    { k: 'strike', id: 'b0', move: 'Rock Throw', dir: 'left', hits: [{ id: 'r0', dmg: 0, miss: true }] },
    { k: 'end', winner: 'red', reason: 'ko' },
];

function pacer() {
    const out: ColosseumLogLine[][] = [];
    const writer = new LogWriter(logRoster(OPENING, SIDES));
    const p = new LogPacer(lines => out.push([...lines]));
    const kinds = () => out.map(batch => batch.map(l => l.kind));
    return { p, writer, out, kinds };
}

describe('LogPacer: battle log lines go out as their blows land', () => {
    it('lets the header out as the turn starts and holds every other line', () => {
        const { p, writer, kinds } = pacer();
        p.begin(TURN, writer.turnCued(TURN));
        expect(kinds()).toEqual([['turn']]);
        expect(p.pending).toBe(5);
    });

    it('releases each target\'s line on its own hit, in the order the hits land', () => {
        const { p, writer, kinds } = pacer();
        p.begin(TURN, writer.turnCued(TURN));
        const strike = TURN[1]!;
        // The second target is nearer, so its hit lands first.
        p.shown(strike, 1);
        p.shown(strike, 0);
        expect(kinds()).toEqual([['turn'], ['hit'], ['hit']]);
        expect(p.pending).toBe(3);
        // The hit frame alone (no target) has no line of its own here.
        p.shown(strike);
        expect(kinds()).toHaveLength(3);
    });

    it('lets a knock-out and the end out with the fall, once, however often the fall is reported', () => {
        const { p, writer, kinds } = pacer();
        p.begin(TURN, writer.turnCued(TURN));
        p.shown(TURN[2]!);
        p.shown(TURN[2]!);
        expect(kinds()).toEqual([['turn'], ['ko']]);
        p.shown(TURN[3]!, 0);
        expect(kinds()).toEqual([['turn'], ['ko'], ['miss', 'endWin']]);
        expect(p.pending).toBe(2);
    });

    it('flushes what no moment claimed, in written order, when the turn ends or the next begins', () => {
        const { p, writer, kinds, out } = pacer();
        p.begin(TURN, writer.turnCued(TURN));
        p.end();
        expect(kinds()).toEqual([['turn'], ['hit', 'hit', 'ko', 'miss', 'endWin']]);
        p.end();
        expect(out).toHaveLength(2);
        // A turn left unended is flushed by the next one's start.
        p.begin(TURN, writer.turnCued(TURN));
        p.begin(TURN, writer.turnCued(TURN));
        expect(kinds().slice(2)).toEqual([['turn'], ['hit', 'hit', 'ko', 'miss', 'endWin'], ['turn']]);
    });

    it('ignores an event from another turn', () => {
        const { p, writer, kinds } = pacer();
        p.begin(TURN, writer.turnCued(TURN));
        p.shown({ ...TURN[1]! }, 0);
        expect(kinds()).toEqual([['turn']]);
    });
});
