import { describe, expect, it } from 'vitest';
import type { TurnMessage } from '../../types/turn-message';
import { foldTicks, foldedMessages, repeatsTick, timesSuffix } from './fold-ticks';
import { entityRef } from './log-line';

const tick = (turn: number, tickOf: string, name = 'Zubat', amount = 3): TurnMessage => ({
    key: 'dungeon.log.status.burn.hurt',
    params: { name: entityRef('foe', name), amount },
    tickOf,
    turn,
});
const plain = (turn: number): TurnMessage => ({ key: 'dungeon.log.combat.critical', turn });
const shape = (messages: TurnMessage[]) => foldTicks(messages).map(row => [row.message.turn, row.times]);

describe('folding a foe’s repeated damage ticks (doc 69 §5.3)', () => {
    it('counts consecutive ticks of one foe on its first row', () => {
        expect(shape([plain(1), tick(2, '1/enemy-0'), tick(4, '1/enemy-0'), tick(6, '1/enemy-0')])).toEqual([[1, 1], [2, 3]]);
    });

    it('starts a new row after any other line', () => {
        expect(shape([tick(1, '1/enemy-0'), plain(2), tick(3, '1/enemy-0')])).toEqual([[1, 1], [2, 1], [3, 1]]);
    });

    it('keeps two foes of one species apart, and still counts each while they tick in turn', () => {
        const a = '1/enemy-0';
        const b = '1/enemy-1';
        expect(shape([tick(1, a), tick(1, b), tick(3, a), tick(3, b), tick(5, a)])).toEqual([[1, 3], [1, 2]]);
    });

    it('never folds ticks of different sizes or lines the engine did not mark', () => {
        expect(shape([tick(1, '1/enemy-0'), tick(2, '1/enemy-0', 'Zubat', 6)])).toEqual([[1, 1], [2, 1]]);
        const { tickOf: _, ...unmarked } = tick(1, '1/enemy-0');
        expect(shape([unmarked, { ...unmarked, turn: 2 }])).toEqual([[1, 1], [2, 1]]);
    });

    it('repeatsTick agrees with the rows, line by line', () => {
        const log = [tick(1, 'a'), tick(1, 'b'), tick(2, 'a'), plain(2), tick(3, 'a'), tick(4, 'a'), tick(4, 'b')];
        const heads = new Set(foldTicks(log).map(row => row.message));
        expect(log.map((_, i) => repeatsTick(log, i))).toEqual(log.map(line => !heads.has(line)));
    });

    it('a kept log copies its lines and carries the count', () => {
        const source = [plain(1), tick(2, 'a'), tick(3, 'a')];
        const kept = foldedMessages(source);
        expect(kept).toEqual([source[0], { ...source[1], times: 2 }]);
        expect(kept[0]).not.toBe(source[0]);
        expect([timesSuffix(undefined), timesSuffix(1), timesSuffix(3)]).toEqual(['', '', ' ×3']);
    });
});
