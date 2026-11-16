import { afterEach, describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { resetGameplayRng, setGameplayRng } from '../../../features/dungeon/lib/rng';
import {
    betCap,
    blackjackRound,
    casinoDeck,
    clampBet,
    coinRound,
    handTotal,
    handValue,
    playBlackjack,
    tossCoin,
    validBet,
} from './casino';

afterEach(resetGameplayRng);

describe('casino rules', () => {
    it('rejects non-integer, out-of-range and off-step stakes', () => {
        for (const bet of [NaN, Infinity, -10, 0, 1, 10.5, 11, 1015, 50_010, 100_000])
            expect(validBet(bet)).toBe(false);
        for (const bet of [10, 100, 1000, 10_000, 50_000]) expect(validBet(bet)).toBe(true);
    });

    it('takes stakes up to 50,000 at the table and keeps spar pools at 1,000 (owner, 2026-09-29)', () => {
        expect(BALANCE.casino.minBet).toBe(10);
        expect(BALANCE.casino.maxBet).toBe(50_000);
        expect(validBet(BALANCE.casino.maxBet)).toBe(true);
        // Spar wagers are validated on the wire by peers on other versions.
        expect(validBet(1000, BALANCE.casino.sparMaxBet)).toBe(true);
        expect(validBet(1010, BALANCE.casino.sparMaxBet)).toBe(false);
        expect(validBet(10_000, BALANCE.casino.sparMaxBet)).toBe(false);
        // Every quick preset is itself a valid stake.
        for (const preset of BALANCE.casino.quickBets) expect(validBet(preset)).toBe(true);
    });

    it('caps a stake at the table limit or the carried Poké, on the stake grain', () => {
        expect(betCap(0)).toBe(0);
        expect(betCap(9)).toBe(0);
        expect(betCap(10)).toBe(10);
        expect(betCap(3_456)).toBe(3_450);
        expect(betCap(49_999)).toBe(49_990);
        expect(betCap(1_000_000)).toBe(50_000);
        expect(betCap(NaN)).toBe(0);
        expect(betCap(-500)).toBe(0);
    });

    it('clamps any requested stake into a placeable one', () => {
        expect(clampBet(55, 1000)).toBe(50);
        expect(clampBet(5, 1000)).toBe(10);
        expect(clampBet(20_000, 3_456)).toBe(3_450);
        expect(clampBet(80_000, 1_000_000)).toBe(50_000);
        expect(clampBet(NaN, 1000)).toBe(10);
        // Under the minimum carried: the minimum, which betCap says is unaffordable.
        expect(clampBet(100, 5)).toBe(10);
        for (const [bet, money] of [
            [55, 1000],
            [20_000, 3_456],
            [80_000, 1_000_000],
            [25, 25],
        ])
            expect(validBet(clampBet(bet, money))).toBe(true);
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
        expect(handValue([1, 1, 9])).toEqual({ total: 21, soft: true });
        expect(handValue([1, 1, 9, 13])).toEqual({ total: 21, soft: false });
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

describe('blackjack double and split', () => {
    it('doubles on two cards, draws once and stands, with ordinary doubled returns', () => {
        const original = blackjackRound(1, 100, [5, 10, 6, 8, 10, 3]);
        const result = playBlackjack(original, 'double');
        expect(result).toMatchObject({
            payout: 400,
            outcome: 'win',
            player: [5, 6, 10],
            deck: [3],
        });
        expect(result.hands?.[0]).toMatchObject({ bet: 200, stood: true });
        expect(original.player).toEqual([5, 6]);
        expect(playBlackjack(result, 'double')).toBe(result);
    });

    it('refuses doubling after hitting and splitting unequal values', () => {
        const original = blackjackRound(1, 100, [2, 10, 3, 8, 4]);
        expect(playBlackjack(original, 'split')).toBe(original);
        const hit = playBlackjack(original, 'hit');
        expect(playBlackjack(hit, 'double')).toBe(hit);
        expect(playBlackjack(hit, 'split')).toBe(hit);
    });

    it('plays split hands in order, then settles both against one dealer hand', () => {
        const original = blackjackRound(1, 100, [8, 10, 8, 8, 10, 3, 10]);
        const split = playBlackjack(original, 'split');
        expect(split).toMatchObject({ activeHand: 0, player: [8, 10], payout: 0 });
        expect(split.hands?.[1].cards).toEqual([8]);
        const second = playBlackjack(split, 'stand');
        expect(second).toMatchObject({ activeHand: 1, player: [8, 3], payout: 0 });
        const settled = playBlackjack(second, 'double');
        expect(settled.hands).toMatchObject([
            { cards: [8, 10], outcome: 'push', bet: 100, payout: 100 },
            { cards: [8, 3, 10], outcome: 'win', bet: 200, payout: 400 },
        ]);
        expect(settled).toMatchObject({ outcome: 'win', payout: 500, dealer: [10, 8] });
        expect(original.player).toEqual([8, 8]);
    });

    it('allows equal ten-valued ranks and refuses resplitting', () => {
        const split = playBlackjack(blackjackRound(1, 100, [11, 10, 12, 8, 13]), 'split');
        expect(split.hands).toHaveLength(2);
        expect(playBlackjack(split, 'split')).toBe(split);
    });

    it('gives split aces one card each; split 21 is never a natural', () => {
        const result = playBlackjack(blackjackRound(1, 100, [1, 10, 1, 8, 13, 1, 9]), 'split');
        expect(result.hands).toMatchObject([
            { cards: [1, 13], stood: true, outcome: 'win', payout: 200 },
            { cards: [1, 1], stood: true, outcome: 'loss', payout: 0 },
        ]);
        expect(result).toMatchObject({ outcome: 'push', payout: 200, deck: [9] });
        expect(playBlackjack(result, 'hit')).toBe(result);
    });

    it('keeps a split bust lost when the dealer later busts', () => {
        const split = playBlackjack(blackjackRound(1, 100, [8, 10, 8, 6, 10, 9, 10, 10]), 'split');
        const busted = playBlackjack(split, 'hit');
        expect(busted).toMatchObject({ activeHand: 1, player: [8, 10], payout: 0 });
        const result = playBlackjack(busted, 'stand');
        expect(result.hands).toMatchObject([
            { outcome: 'loss', payout: 0 },
            { outcome: 'win', payout: 200 },
        ]);
        expect(result.dealer).toEqual([10, 6, 10]);
    });

    it('a doubled bust loses the entire doubled stake without dealer draws', () => {
        const result = playBlackjack(blackjackRound(1, 100, [10, 10, 6, 6, 10, 5]), 'double');
        expect(result).toMatchObject({ outcome: 'loss', payout: 0, dealer: [10, 6], deck: [5] });
        expect(result.hands?.[0].bet).toBe(200);
    });
});
