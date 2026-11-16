import { BALANCE } from '../../../shared/config/balance.config';
import { inject, Injectable } from '@angular/core';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import {
    blackjackRound,
    blackjackActionCost,
    canBlackjackAct,
    casinoDeck,
    coinRound,
    playBlackjack,
    tossCoin,
    validBet,
} from '../../../shared/lib/minigames/casino';
import type { BlackjackAction, CasinoRound, CoinSide } from '../../../shared/lib/minigames/casino';
import type { PmdProfile } from '../../../core/services/database/database.service';

/**
 * A namespaced, serialized record in the profile's existing scalar extension map.
 * Keeping the receipt IN the money document is essential: a separate town record
 * would leave a crash window between debit and deal, or between credit and receipt.
 * It travels with the profile in saves/sync and needs no schema migration.
 */
const ROUND_KEY = 'casino.round.v1';
export interface CasinoSnapshot {
    money: number;
    round: CasinoRound | null;
}
export interface CasinoResult extends CasinoSnapshot {
    ok: boolean;
}

function readRound(profile: PmdProfile): CasinoRound | null {
    const value = profile.settings?.[ROUND_KEY];
    if (value === undefined) return null;
    // Fail closed on a corrupt receipt; never treat an unreadable paid hand as a new one.
    if (typeof value !== 'string') throw new Error('Invalid casino receipt');
    const round: unknown = JSON.parse(value);
    if (!isRound(round)) throw new Error('Invalid casino receipt');
    return round;
}

function isRound(value: unknown): value is CasinoRound {
    if (!value || typeof value !== 'object') return false;
    const round = value as CasinoRound;
    const cards = (ranks: unknown): ranks is number[] =>
        Array.isArray(ranks) &&
        ranks.every(
            rank =>
                Number.isInteger(rank) &&
                rank >= BALANCE.casino.aceLow &&
                rank <= BALANCE.casino.ranks,
        );
    const handsValid =
        round.hands === undefined
            ? round.activeHand === undefined
            : round.game === 'blackjack' &&
              Array.isArray(round.hands) &&
              round.hands.length > 0 &&
              round.hands.length <= BALANCE.casino.maxHands &&
              Number.isInteger(round.activeHand) &&
              round.activeHand! >= 0 &&
              round.activeHand! < round.hands.length &&
              round.hands.every(
                  hand =>
                      hand &&
                      cards(hand.cards) &&
                      hand.cards.length > 0 &&
                      (hand.bet === round.bet ||
                          hand.bet === round.bet * BALANCE.casino.doubleMultiplier) &&
                      Number.isSafeInteger(hand.bet) &&
                      typeof hand.stood === 'boolean' &&
                      Number.isSafeInteger(hand.payout) &&
                      hand.payout >= 0 &&
                      (hand.outcome === undefined ||
                          ['win', 'loss', 'push'].includes(hand.outcome)),
              ) &&
              JSON.stringify(round.player) ===
                  JSON.stringify(round.hands[round.activeHand!].cards) &&
              round.payout === round.hands.reduce((sum, hand) => sum + hand.payout, 0);
    return (
        handsValid &&
        Number.isSafeInteger(round.id) &&
        round.id > 0 &&
        Number.isSafeInteger(round.revision) &&
        round.revision >= 0 &&
        validBet(round.bet) &&
        Number.isSafeInteger(round.payout) &&
        round.payout >= 0 &&
        (round.game === 'coin' || round.game === 'blackjack') &&
        (round.outcome === undefined ||
            ['win', 'loss', 'push', 'blackjack'].includes(round.outcome)) &&
        cards(round.player) &&
        cards(round.dealer) &&
        cards(round.deck) &&
        (round.game === 'coin'
            ? !!round.outcome && (round.side === 'heads' || round.side === 'tails')
            : round.player.length >= BALANCE.casino.openingCards &&
              round.dealer.length >= BALANCE.casino.openingCards &&
              (round.hands?.reduce((sum, hand) => sum + hand.cards.length, 0) ??
                  round.player.length) +
                  round.dealer.length +
                  round.deck.length ===
                  BALANCE.casino.ranks * BALANCE.casino.suits * BALANCE.casino.decks)
    );
}

@Injectable({ providedIn: 'root' })
export class CasinoService {
    private readonly save = inject(SaveService);
    private readonly sync = inject(SyncService);

    async snapshot(): Promise<CasinoSnapshot> {
        const profile = await this.save.getProfile();
        return { money: profile.money, round: readRound(profile) };
    }

    /** expectedId makes repeated clicks/old dialogs unable to buy a second round. */
    async start(
        game: 'coin' | 'blackjack',
        bet: number,
        expectedId: number,
        choice: CoinSide = 'heads',
    ): Promise<CasinoResult> {
        if (!validBet(bet)) return { ...(await this.snapshot()), ok: false };
        const deck = game === 'blackjack' ? casinoDeck() : [];
        const side = game === 'coin' ? tossCoin() : 'heads';
        const result = await this.save.mutateProfile<CasinoResult>(profile => {
            const previous = readRound(profile);
            const refused = {
                patch: {},
                result: { money: profile.money, round: previous, ok: false },
            };
            if (
                !Number.isSafeInteger(expectedId + 1) ||
                (previous?.id ?? 0) !== expectedId ||
                (previous && !previous.outcome) ||
                !Number.isSafeInteger(profile.money) ||
                profile.money < bet
            )
                return refused;
            const round =
                game === 'coin'
                    ? coinRound(expectedId + 1, bet, choice, side)
                    : blackjackRound(expectedId + 1, bet, deck);
            const money = profile.money - bet + round.payout;
            if (!Number.isSafeInteger(money) || money < 0 || !Number.isSafeInteger(round.payout))
                return refused;
            return {
                patch: {
                    money,
                    settings: { ...profile.settings, [ROUND_KEY]: JSON.stringify(round) },
                },
                result: { money, round, ok: true },
            };
        });
        if (result.ok) this.sync.markDirty();
        return result;
    }

    /** State revision and payout commit together; a replay cannot hit twice or pay twice. */
    async act(id: number, revision: number, action: BlackjackAction): Promise<CasinoResult> {
        const result = await this.save.mutateProfile<CasinoResult>(profile => {
            const previous = readRound(profile);
            const refused = {
                patch: {},
                result: { money: profile.money, round: previous, ok: false },
            };
            if (
                !previous ||
                previous.id !== id ||
                previous.revision !== revision ||
                previous.outcome ||
                previous.game !== 'blackjack' ||
                !Number.isSafeInteger(profile.money) ||
                !canBlackjackAct(previous, action)
            )
                return refused;
            const cost = blackjackActionCost(previous, action);
            if (!Number.isSafeInteger(cost) || cost < 0 || profile.money < cost) return refused;
            const round = playBlackjack(previous, action);
            const money = profile.money - cost + round.payout;
            if (!Number.isSafeInteger(money) || money < 0 || !Number.isSafeInteger(round.payout))
                return refused;
            return {
                patch: {
                    money,
                    settings: { ...profile.settings, [ROUND_KEY]: JSON.stringify(round) },
                },
                result: { money, round, ok: true },
            };
        });
        if (result.ok) this.sync.markDirty();
        return result;
    }
}
