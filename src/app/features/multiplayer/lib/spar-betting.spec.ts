import { describe, expect, it } from 'vitest';
import { parseSparBetMessage } from './spar-betting';

describe('spar betting transport gate', () => {
    const pool = {
        id: 'pool',
        host: 'host',
        seats: ['one', 'two'],
        revision: 0,
        phase: 'open',
        wagers: { spectator: { id: 'wager', amount: 100, team: 'a' } },
        winner: null,
    };
    it('accepts bounded pool states and wager intents', () => {
        const message = { kind: 'pool', pool };
        expect(parseSparBetMessage(message)).toEqual(message);
        const bet = { kind: 'bet', poolId: 'pool', wager: pool.wagers.spectator };
        expect(parseSparBetMessage(bet)).toEqual(bet);
    });
    it('rejects malformed, oversized, conflicting and unsafe stakes', () => {
        for (const patch of [
            { seats: ['one', 'one'] },
            { seats: ['one'] },
            { seats: null },
            { revision: -1 },
            { revision: Infinity },
            { winner: 'c' },
            { phase: 'settled', winner: null },
            { phase: 'open', winner: 'a' },
            { id: 'x'.repeat(129) },
            { wagers: [] },
            { wagers: { one: pool.wagers.spectator } },
            { wagers: { host: pool.wagers.spectator } },
            { wagers: { spectator: { id: 'w', amount: -100, team: 'a' } } },
            { wagers: { spectator: { id: 'w', amount: 100, team: 'c' } } },
        ])
            expect(parseSparBetMessage({ kind: 'pool', pool: { ...pool, ...patch } })).toBeNull();
        for (const value of [
            null,
            [],
            {},
            'pool',
            { kind: 'bet', poolId: '', wager: pool.wagers.spectator },
        ]) {
            expect(parseSparBetMessage(value)).toBeNull();
        }
    });
});
