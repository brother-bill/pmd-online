import { BALANCE } from '../../config/balance.config';
import { chance, randInt } from '../dungeon/rng';

const RULES = BALANCE.casino;
export type CoinSide = 'heads' | 'tails';
export type CasinoOutcome = 'win' | 'loss' | 'push' | 'blackjack';
export type BlackjackAction = 'hit' | 'stand' | 'double' | 'split';
export interface BlackjackHand {
    cards: number[];
    bet: number;
    stood: boolean;
    outcome?: CasinoOutcome;
    payout: number;
}
export interface CasinoRound {
    id: number;
    revision: number;
    game: 'coin' | 'blackjack';
    bet: number;
    player: number[];
    dealer: number[];
    deck: number[];
    /** Absent on legacy receipts; player remains the active-hand mirror. */
    hands?: BlackjackHand[];
    activeHand?: number;
    side?: CoinSide;
    outcome?: CasinoOutcome;
    payout: number;
}

/** `max` is the table's ceiling; spar pools pass their own (`sparMaxBet`). */
export function validBet(bet: number, max: number = RULES.maxBet): boolean {
    return (
        Number.isSafeInteger(bet) &&
        bet >= RULES.minBet &&
        bet <= max &&
        bet % RULES.betStep === 0
    );
}

/**
 * The largest stake the player can place right now: the table limit or the
 * carried Poké, whichever is smaller, down to the stake grain. Under
 * `minBet` means they cannot bet at all.
 */
export function betCap(money: number): number {
    const carried = Number.isFinite(money) ? Math.max(0, Math.floor(money)) : 0;
    return Math.min(RULES.maxBet, carried - (carried % RULES.betStep));
}

/**
 * Any requested stake, made placeable: snapped down to the grain and held
 * between `minBet` and `betCap(money)`. With less than `minBet` carried it
 * returns `minBet`, which `betCap` then says is unaffordable.
 */
export function clampBet(bet: number, money: number): number {
    const cap = Math.max(RULES.minBet, betCap(money));
    const whole = Number.isFinite(bet) ? Math.floor(bet) : RULES.minBet;
    const snapped = whole - (whole % RULES.betStep);
    return Math.min(cap, Math.max(RULES.minBet, snapped));
}

/** A fresh single deck. Each Fisher–Yates selection consumes exactly one helper draw. */
export function casinoDeck(): number[] {
    const deck = Array.from(
        { length: RULES.ranks * RULES.suits * RULES.decks },
        (_, i) => (i % RULES.ranks) + 1,
    );
    for (let i = deck.length - 1; i > 0; i--) {
        const j = randInt(i + 1);
        [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
}

export function tossCoin(): CoinSide {
    return chance(RULES.headsChance) ? 'heads' : 'tails';
}

export function handValue(cards: readonly number[]): { total: number; soft: boolean } {
    let total = cards.reduce(
        (sum, rank) =>
            sum + (rank === RULES.aceLow ? RULES.aceHigh : Math.min(rank, RULES.faceValue)),
        0,
    );
    let aces = cards.filter(rank => rank === RULES.aceLow).length;
    while (total > RULES.target && aces > 0) {
        total -= RULES.aceHigh - RULES.aceLow;
        aces--;
    }
    return { total, soft: aces > 0 };
}

export function handTotal(cards: readonly number[]): number {
    return handValue(cards).total;
}

/** Legacy paid hands resume without a refund or a new shuffle. */
export function blackjackHands(round: CasinoRound): BlackjackHand[] {
    return (
        round.hands ?? [
            {
                cards: round.player,
                bet: round.bet,
                stood: !!round.outcome,
                outcome: round.outcome,
                payout: round.payout,
            },
        ]
    );
}

export function totalWager(round: CasinoRound): number {
    return round.game === 'blackjack'
        ? blackjackHands(round).reduce((sum, hand) => sum + hand.bet, 0)
        : round.bet;
}

export function canBlackjackAct(round: CasinoRound, action: BlackjackAction): boolean {
    if (round.game !== 'blackjack' || round.outcome) return false;
    const hands = blackjackHands(round);
    const hand = hands[round.activeHand ?? 0];
    if (!hand || hand.stood) return false;
    if (action === 'hit' || action === 'stand') return true;
    if (hand.cards.length !== RULES.openingCards) return false;
    if (action === 'double') return true;
    return (
        action === 'split' &&
        hands.length < RULES.maxHands &&
        Math.min(hand.cards[0], RULES.faceValue) === Math.min(hand.cards[1], RULES.faceValue)
    );
}

export function blackjackActionCost(round: CasinoRound, action: BlackjackAction): number {
    const bet = blackjackHands(round)[round.activeHand ?? 0].bet;
    return action === 'split' ? bet : action === 'double' ? bet * (RULES.doubleMultiplier - 1) : 0;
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

export function playBlackjack(previous: CasinoRound, action: BlackjackAction): CasinoRound {
    if (!canBlackjackAct(previous, action)) return previous;
    const hands = blackjackHands(previous).map(hand => ({ ...hand, cards: [...hand.cards] }));
    const round: CasinoRound = {
        ...previous,
        revision: previous.revision + 1,
        hands,
        activeHand: previous.activeHand ?? 0,
        player: [],
        dealer: [...previous.dealer],
        deck: [...previous.deck],
    };
    const hand = hands[round.activeHand!];
    const draw = (target: BlackjackHand) => {
        const card = round.deck.shift();
        if (card === undefined) throw new Error('Blackjack deck exhausted');
        target.cards.push(card);
    };
    if (action === 'split') {
        const split: BlackjackHand = {
            cards: [hand.cards.pop()!],
            bet: hand.bet,
            stood: false,
            payout: 0,
        };
        hands.push(split);
        if (hand.cards[0] === RULES.aceLow) {
            for (const target of hands) {
                for (let i = 0; i < RULES.splitAceDraws; i++) draw(target);
                target.stood = true;
            }
        } else {
            // Deal the second hand's next card only when its turn begins.
            draw(hand);
            hand.stood = handTotal(hand.cards) >= RULES.target;
        }
    } else {
        if (action === 'double') hand.bet *= RULES.doubleMultiplier;
        if (action !== 'stand') draw(hand);
        hand.stood = action !== 'hit' || handTotal(hand.cards) >= RULES.target;
    }
    while (hands[round.activeHand!].stood && round.activeHand! < hands.length - 1) {
        round.activeHand!++;
        const next = hands[round.activeHand!];
        if (next.cards.length < RULES.openingCards) draw(next);
        next.stood ||= handTotal(next.cards) >= RULES.target;
    }
    round.player = hands[round.activeHand!].cards;
    if (!hands.every(hand => hand.stood)) return round;

    // A busted player cannot be rescued by a later dealer bust.
    if (hands.some(hand => handTotal(hand.cards) <= RULES.target)) {
        while (handTotal(round.dealer) < RULES.dealerStand) {
            const card = round.deck.shift();
            if (card === undefined) throw new Error('Blackjack deck exhausted');
            round.dealer.push(card);
        }
    }
    const dealer = handTotal(round.dealer);
    for (const hand of hands) {
        const player = handTotal(hand.cards);
        hand.outcome =
            player > RULES.target
                ? 'loss'
                : dealer > RULES.target || player > dealer
                ? 'win'
                : player === dealer
                ? 'push'
                : 'loss';
        hand.payout =
            hand.bet *
            (hand.outcome === 'win'
                ? RULES.winReturn
                : hand.outcome === 'push'
                ? RULES.pushReturn
                : RULES.lossReturn);
    }
    round.payout = hands.reduce((sum, hand) => sum + hand.payout, 0);
    const wager = totalWager(round);
    round.outcome = round.payout > wager ? 'win' : round.payout === wager ? 'push' : 'loss';
    return round;
}
