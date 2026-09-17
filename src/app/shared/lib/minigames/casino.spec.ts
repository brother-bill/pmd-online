import { afterEach, describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { resetGameplayRng, setGameplayRng } from '../dungeon/rng';
import {
    blackjackRound,
    casinoDeck,
    coinRound,
    handTotal,
    playBlackjack,
    tossCoin,
    validBet,
} from './casino';

afterEach(resetGameplayRng);

describe('casino rules', () => {
    it('rejects non-integer, out-of-range and off-step stakes', () => {
        for (const bet of [NaN, Infinity, -10, 0, 1, 10.5, 11, 1010])
            expect(validBet(bet)).toBe(false);
        for (const bet of [10, 100, 1000]) expect(validBet(bet)).toBe(true);
    });

    it('shuffles one full deck with one helper draw per selection', () => {
        let draws = 0;
        setGameplayRng(() => {
            draws++;
            return 0.5;
        });
        const deck = casinoDeck();
        expect(deck).toHaveLength(52);
        expect(draws).toBe(51);
        for (let rank = 1; rank <= 13; rank++)
            expect(deck.filter(card => card === rank)).toHaveLength(4);
    });

    it('uses exactly one draw for the coin, including the odds boundary', () => {
        let draws = 0;
        setGameplayRng(() => {
            draws++;
            return BALANCE.casino.headsChance;
        });
        expect(tossCoin()).toBe('tails');
        expect(draws).toBe(1);
        setGameplayRng(() => 0);
        expect(tossCoin()).toBe('heads');
        expect(coinRound(1, 100, 'heads', 'heads').payout).toBe(200);
        expect(coinRound(1, 100, 'tails', 'heads').payout).toBe(0);
    });

    it('values face cards and demotes multiple aces only as needed', () => {
        expect(handTotal([1, 1, 9])).toBe(21);
        expect(handTotal([1, 1, 9, 13])).toBe(21);
        expect(handTotal([11, 12, 13])).toBe(30);
    });

    it('pays a natural 3:2 profit, and two naturals push', () => {
        expect(blackjackRound(1, 10, [1, 9, 13, 8])).toMatchObject({
            outcome: 'blackjack',
            payout: 25,
        });
        expect(blackjackRound(1, 100, [1, 1, 13, 12])).toMatchObject({
            outcome: 'push',
            payout: 100,
        });
        expect(blackjackRound(1, 100, [9, 1, 10, 12])).toMatchObject({
            outcome: 'loss',
            payout: 0,
        });
    });

    it('stands on soft 17 and reveals the house hand', () => {
        const hand = blackjackRound(1, 100, [10, 1, 8, 6, 10]);
        const result = playBlackjack(hand, 'stand');
        expect(result).toMatchObject({ outcome: 'win', payout: 200, dealer: [1, 6], deck: [10] });
        expect(hand.outcome).toBeUndefined();
    });

    it('busts without drawing for the dealer', () => {
        const result = playBlackjack(blackjackRound(1, 100, [10, 8, 9, 8, 5, 10]), 'hit');
        expect(result).toMatchObject({ outcome: 'loss', payout: 0, dealer: [8, 8], deck: [10] });
    });

    it('auto-stands on 21 reached by hitting, paying only the ordinary win', () => {
        const result = playBlackjack(blackjackRound(1, 100, [10, 10, 5, 7, 6]), 'hit');
        expect(result).toMatchObject({ outcome: 'win', payout: 200 });
    });

    it('draws until the dealer stands, loses and pushes normally', () => {
        expect(playBlackjack(blackjackRound(1, 100, [10, 8, 8, 7, 10]), 'stand').outcome).toBe(
            'win',
        );
        expect(playBlackjack(blackjackRound(1, 100, [10, 10, 8, 9]), 'stand').outcome).toBe('loss');
        expect(playBlackjack(blackjackRound(1, 100, [10, 10, 8, 8]), 'stand').outcome).toBe('push');
    });
});
