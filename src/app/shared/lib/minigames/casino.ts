import { BALANCE } from '../../config/balance.config';
import { chance, randInt } from '../dungeon/rng';

const RULES = BALANCE.casino;
export type CoinSide = 'heads' | 'tails';
export type CasinoOutcome = 'win' | 'loss' | 'push' | 'blackjack';
export interface CasinoRound {
    id: number;
    revision: number;
    game: 'coin' | 'blackjack';
    bet: number;
    player: number[];
    dealer: number[];
    deck: number[];
    side?: CoinSide;
    outcome?: CasinoOutcome;
    payout: number;
}

export function validBet(bet: number): boolean {
    return (
        Number.isSafeInteger(bet) &&
        bet >= RULES.minBet &&
        bet <= RULES.maxBet &&
        bet % RULES.betStep === 0
    );
}

/** A fresh single deck. Each Fisher–Yates selection consumes exactly one helper draw. */
export function casinoDeck(): number[] {
    const deck = Array.from({ length: RULES.ranks * RULES.suits }, (_, i) => (i % RULES.ranks) + 1);
    for (let i = deck.length - 1; i > 0; i--) {
        const j = randInt(i + 1);
        [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
}

export function tossCoin(): CoinSide {
    return chance(RULES.headsChance) ? 'heads' : 'tails';
}

export function handTotal(cards: readonly number[]): number {
    let total = cards.reduce(
        (sum, rank) =>
            sum + (rank === RULES.aceLow ? RULES.aceHigh : Math.min(rank, RULES.faceValue)),
        0,
    );
    let aces = cards.filter(rank => rank === RULES.aceLow).length;
    while (total > RULES.target && aces-- > 0) total -= RULES.aceHigh - RULES.aceLow;
    return total;
}

function finish(round: CasinoRound, outcome: CasinoOutcome): CasinoRound {
    const multiplier =
        outcome === 'blackjack'
            ? RULES.blackjackReturn
            : outcome === 'push'
            ? RULES.pushReturn
            : outcome === 'loss'
            ? RULES.lossReturn
            : round.game === 'coin'
            ? RULES.coinReturn
            : RULES.winReturn;
    return { ...round, outcome, payout: round.bet * multiplier };
}

export function coinRound(id: number, bet: number, choice: CoinSide, side: CoinSide): CasinoRound {
    return finish(
        { id, revision: 0, game: 'coin', bet, side, player: [], dealer: [], deck: [], payout: 0 },
        choice === side ? 'win' : 'loss',
    );
}

/** Deck is prepared outside the save mutator; transitions themselves are pure. */
export function blackjackRound(id: number, bet: number, cards: readonly number[]): CasinoRound {
    const deck = [...cards];
    const player = [deck.shift()!];
    const dealer = [deck.shift()!];
    player.push(deck.shift()!);
    dealer.push(deck.shift()!);
    const round: CasinoRound = {
        id,
        revision: 0,
        game: 'blackjack',
        bet,
        player,
        dealer,
        deck,
        payout: 0,
    };
    if (handTotal(dealer) === RULES.target) {
        return finish(round, handTotal(player) === RULES.target ? 'push' : 'loss');
    }
    return handTotal(player) === RULES.target ? finish(round, 'blackjack') : round;
}

export function playBlackjack(previous: CasinoRound, action: 'hit' | 'stand'): CasinoRound {
    if (previous.game !== 'blackjack' || previous.outcome) return previous;
    const round = {
        ...previous,
        revision: previous.revision + 1,
        player: [...previous.player],
        dealer: [...previous.dealer],
        deck: [...previous.deck],
    };
    if (action === 'hit') {
        round.player.push(round.deck.shift()!);
        if (handTotal(round.player) > RULES.target) return finish(round, 'loss');
        if (handTotal(round.player) < RULES.target) return round;
    }
    while (handTotal(round.dealer) < RULES.dealerStand) round.dealer.push(round.deck.shift()!);
    const player = handTotal(round.player);
    const dealer = handTotal(round.dealer);
    return finish(
        round,
        dealer > RULES.target || player > dealer ? 'win' : player === dealer ? 'push' : 'loss',
    );
}
