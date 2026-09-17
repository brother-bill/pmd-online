import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    input,
    signal,
    DestroyRef,
    ElementRef,
    Injector,
    afterNextRender,
} from '@angular/core';
import { NgOptimizedImage } from '@angular/common';
import { TranslationService } from '@singularity/ngx-utils';
import { CasinoService } from '../../../../core/services/casino/casino.service';
import type { CasinoResult, CasinoSnapshot } from '../../../../core/services/casino/casino.service';
import { BALANCE } from '../../../config/balance.config';
import {
    blackjackHands,
    blackjackActionCost,
    canBlackjackAct,
    handValue,
    handTotal,
    totalWager,
    validBet,
} from '../../../lib/minigames/casino';
import type {
    BlackjackAction,
    BlackjackHand,
    CasinoRound,
    CoinSide,
} from '../../../lib/minigames/casino';

import { CasinoCardComponent } from './casino-card.component';
import { AssetService } from '../../../../core/services/asset.service';

/** Shared betting controls; Meowth keeps his existing dialog and daily reward. */
@Component({
    selector: 'app-casino-table',
    standalone: true,
    imports: [CasinoCardComponent, NgOptimizedImage],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <h3>{{ t(game() === 'coin' ? 'coin' : 'blackjack') }}</h3>
        <details>
            <summary tabindex="0">{{ t('table-rules') }}</summary>
            <p>{{ rulesLine() }}</p>
            <p>{{ t('limits', { min: rules.minBet, max: rules.maxBet, step: rules.betStep }) }}</p>
        </details>
        <p>{{ t('carried', { money: state().money }) }}</p>
        @if (activeOther()) {
        <p>{{ t('resume-other') }}</p>
        } @else { @for (hand of displayRounds(); track hand.id) { @if (hand.game === 'blackjack') {
        <section
            class="table"
            [style.--deal-ms]="rules.dealMs + 'ms'"
            [attr.aria-label]="t('blackjack')">
            <div class="hand dealer" [class.current]="phase() === 'dealer-turn'">
                <h4>
                    {{ t('house') }}
                    <span class="total" [class.soft]="holeRevealed() && value(hand.dealer).soft">
                        {{
                            holeRevealed()
                                ? totalLabel(hand.dealer)
                                : t('hidden-total', { total: total(hand.dealer.slice(0, 1)) })
                        }}
                    </span>
                </h4>
                <div class="cards" role="img" [attr.aria-label]="dealerLabel(hand)">
                    @for (card of hand.dealer; track $index) {
                    <app-casino-card
                        [hidden]="$index === 1 && !holeRevealed()"
                        [label]="$index === 1 && !holeRevealed() ? '' : cards([card])" />
                    }
                </div>
            </div>
            <p class="turn">{{ turnLabel() }}</p>
            @for (player of hands(hand); track $index; let index = $index) {
            <div
                class="hand"
                [class.current]="
                    !hand.outcome && phase() === 'player-turn' && index === (hand.activeHand ?? 0)
                ">
                <h4>
                    {{ t('hand', { n: index + 1 }) }}
                    <span class="total" [class.soft]="value(player.cards).soft">
                        {{ totalLabel(player.cards) }}
                    </span>
                </h4>
                <div
                    class="cards"
                    role="img"
                    [attr.aria-label]="
                        t('player', { cards: cards(player.cards), total: total(player.cards) })
                    ">
                    @for (card of player.cards; track $index) {
                    <app-casino-card [label]="cards([card])" />
                    }
                </div>
                <p class="stake">
                    <img [ngSrc]="moneyIcon" alt="" width="24" height="24" />
                    {{ t('wager', { bet: player.bet }) }}
                    @if (player.outcome) { —
                    {{ t(player.outcome === 'blackjack' ? 'blackjack-result' : player.outcome) }}
                    {{ t('returned', { payout: player.payout }) }}
                    } @else if (player.stood) { — {{ t('stood') }} }
                </p>
            </div>
            }
        </section>
        } }
        <!-- A stable live region announces cards/results after every move. -->
        <p role="status" aria-live="polite" aria-atomic="true">{{ notice() }}</p>
        @if (active()) {
        <p>{{ t('resume') }}</p>
        <div class="actions">
            <button type="button" class="pmd-button" [disabled]="busy()" (click)="act('hit')">
                {{ t('hit') }}
            </button>
            <button type="button" class="pmd-button" [disabled]="busy()" (click)="act('stand')">
                {{ t('stand') }}
            </button>
            <button
                type="button"
                class="pmd-button"
                [disabled]="!canAct('double')"
                (click)="act('double')">
                {{ t('double', { bet: actionCost('double') }) }}
            </button>
            <button
                type="button"
                class="pmd-button"
                [disabled]="!canAct('split')"
                (click)="act('split')">
                {{ t('split', { bet: actionCost('split') }) }}
            </button>
        </div>
        } @else {
        <label [for]="'casino-bet-' + game()">{{ t('bet') }}: {{ bet() }} Poké</label>
        <input
            [id]="'casino-bet-' + game()"
            type="range"
            [min]="rules.minBet"
            [max]="rules.maxBet"
            [step]="rules.betStep"
            [value]="bet()"
            [disabled]="busy()"
            (input)="setBet($event)" />
        <div class="actions">
            @if (game() === 'coin') {
            <button
                type="button"
                class="pmd-button"
                [disabled]="!canBet()"
                (click)="start('heads')">
                {{ t('bet-heads') }}
            </button>
            <button
                type="button"
                class="pmd-button"
                [disabled]="!canBet()"
                (click)="start('tails')">
                {{ t('bet-tails') }}
            </button>
            } @else {
            <button type="button" class="pmd-button" [disabled]="!canBet()" (click)="start()">
                {{ t('deal') }}
            </button>
            }
        </div>
        } } @if (error()) {
        <p role="alert">{{ error() }}</p>
        }
    `,
    styles: [
        `
            :host {
                display: block;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }
            h3,
            p {
                margin: 0 0 8px;
            }
            h3 {
                color: var(--pmd-gold-bright);
                font-size: inherit;
            }
            input {
                display: block;
                width: 100%;
                margin: 8px 0;
                min-height: 24px;
            }
            details {
                margin-bottom: 8px;
            }
            summary {
                cursor: pointer;
                min-height: 24px;
            }
            .table {
                margin: 12px 0;
            }
            .hand {
                padding: 8px;
                margin-bottom: 8px;
                border-left: 3px solid transparent;
            }
            .hand.current {
                border-left-color: var(--pmd-gold);
            }
            h4 {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 8px;
                margin: 0 0 8px;
                font-size: inherit;
            }
            .total {
                padding: 2px 6px;
                border: 1px solid currentColor;
                border-radius: 3px;
            }
            .total.soft {
                border-style: double;
                border-width: 3px;
            }
            .cards {
                display: flex;
                flex-wrap: wrap;
                gap: 5px;
                min-height: 60px;
            }
            .turn {
                color: var(--pmd-gold-bright);
                font-weight: bold;
            }
            .stake {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 4px;
                margin-top: 6px;
            }
            .stake img {
                image-rendering: pixelated;
                object-fit: contain;
            }
            .actions {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
                margin-bottom: 12px;
            }
        `,
    ],
})
export class CasinoTableComponent {
    readonly game = input<'coin' | 'blackjack'>('blackjack');
    private readonly casino = inject(CasinoService);
    private readonly trans = inject(TranslationService);
    protected readonly rules = BALANCE.casino;
    private readonly destroyRef = inject(DestroyRef);
    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);
    protected readonly moneyIcon = inject(AssetService).getAssetUrl('item/Money_Yellow.None.png');
    protected readonly total = handTotal;
    protected readonly value = handValue;
    protected readonly hands = blackjackHands;
    protected readonly displayRound = signal<CasinoRound | null>(null);
    protected readonly displayRounds = computed(() => {
        const round = this.displayRound();
        return round ? [round] : [];
    });
    protected readonly holeRevealed = signal(false);
    protected readonly phase = signal<'dealing' | 'dealer-turn' | 'player-turn' | 'settled'>(
        'player-turn',
    );
    protected readonly state = signal<CasinoSnapshot>({ money: 0, round: null });
    protected readonly busy = signal(true);
    protected readonly error = signal('');
    protected readonly bet = signal<number>(BALANCE.casino.defaultBet);
    protected readonly round = computed(() =>
        this.state().round?.game === this.game() ? this.state().round : null,
    );
    protected readonly active = computed(() => !!this.round() && !this.round()!.outcome);
    protected readonly activeOther = computed(
        () => !!this.state().round && !this.state().round!.outcome && !this.round(),
    );
    protected readonly canBet = computed(
        () =>
            !this.busy() &&
            !this.activeOther() &&
            validBet(this.bet()) &&
            this.bet() <= this.state().money,
    );
    protected readonly rulesLine = computed(() =>
        this.game() === 'coin'
            ? this.t('coin-rules', {
                  odds: this.rules.headsChance * 100,
                  payout: this.rules.coinReturn,
              })
            : this.t('blackjack-rules', {
                  decks: this.rules.decks,
                  maxHands: this.rules.maxHands,
                  aceDraws: this.rules.splitAceDraws,
                  target: this.rules.target,
                  stand: this.rules.dealerStand,
                  win: this.rules.winReturn,
                  natural: this.rules.blackjackReturn,
                  push: this.rules.pushReturn,
              }),
    );
    protected readonly notice = computed(() => {
        const round = this.displayRound();
        if (!round) return '';
        if (!round.outcome)
            return (
                this.turnLabel() +
                '. ' +
                this.t('player', {
                    cards: this.cards(round.player),
                    total: handTotal(round.player),
                }) +
                ' ' +
                this.totalLabel(round.player) +
                '. ' +
                this.dealerLabel(round)
            );
        const side = round.side ? `${this.t(round.side)}. ` : '';
        return (
            side +
            this.t('result', {
                outcome: this.t(round.outcome === 'blackjack' ? 'blackjack-result' : round.outcome),
                bet: totalWager(round),
                payout: round.payout,
            })
        );
    });

    constructor() {
        void this.refresh();
    }

    async refresh(): Promise<void> {
        try {
            const snapshot = await this.casino.snapshot();
            this.state.set(snapshot);
            this.showSaved(snapshot.round);
        } catch {
            this.error.set(this.t('error'));
            return;
        }
        this.busy.set(false);
    }

    protected cards(cards: readonly number[]): string {
        return cards
            .map(rank =>
                rank === 1
                    ? 'A'
                    : rank === 11
                    ? 'J'
                    : rank === 12
                    ? 'Q'
                    : rank === 13
                    ? 'K'
                    : String(rank),
            )
            .join(', ');
    }

    protected setBet(event: Event): void {
        this.bet.set(Number((event.target as HTMLInputElement).value));
    }

    protected async start(choice: CoinSide = 'heads'): Promise<void> {
        if (!this.canBet()) return;
        await this.run(() =>
            this.casino.start(this.game(), this.bet(), this.state().round?.id ?? 0, choice),
        );
    }

    protected async act(action: BlackjackAction): Promise<void> {
        const round = this.round();
        if (!round || !this.canAct(action)) return;
        await this.run(() => this.casino.act(round.id, round.revision, action));
    }

    private async run(work: () => Promise<CasinoResult>): Promise<void> {
        const restoreFocus = this.element.nativeElement.contains(document.activeElement);
        this.busy.set(true);
        this.error.set('');
        try {
            const result = await work();
            this.state.set(result);
            if (result.ok && result.round) await this.present(result.round);
            else this.showSaved(result.round);
            if (!result.ok) this.error.set(this.t('refused'));
        } catch {
            this.error.set(this.t('error'));
            // The write may have landed before a connection/storage error. Re-read
            // its receipt before enabling any subsequent command.
            try {
                const snapshot = await this.casino.snapshot();
                this.state.set(snapshot);
                this.showSaved(snapshot.round);
            } catch {
                return;
            }
        }
        this.busy.set(false);
        if (restoreFocus && !this.destroyRef.destroyed) {
            afterNextRender(
                () => {
                    const active = document.activeElement;
                    if (active === document.body || this.element.nativeElement.contains(active))
                        this.element.nativeElement
                            .querySelector<HTMLElement>('button:not([disabled])')
                            ?.focus();
                },
                { injector: this.injector },
            );
        }
    }

    protected totalLabel(cards: readonly number[]): string {
        const { total, soft } = handValue(cards);
        return this.t(
            total > this.rules.target ? 'bust-total' : soft ? 'soft-total' : 'hard-total',
            { total },
        );
    }

    protected dealerLabel(round: CasinoRound): string {
        return this.holeRevealed()
            ? this.t('dealer', { cards: this.cards(round.dealer), total: handTotal(round.dealer) })
            : this.t('dealer-hidden', { card: this.cards(round.dealer.slice(0, 1)) });
    }

    protected turnLabel(): string {
        return this.t(this.phase(), { n: (this.displayRound()?.activeHand ?? 0) + 1 });
    }

    protected actionCost(action: BlackjackAction): number {
        const round = this.round();
        return round ? blackjackActionCost(round, action) : 0;
    }

    protected canAct(action: BlackjackAction): boolean {
        const round = this.round();
        return (
            !this.busy() &&
            !!round &&
            canBlackjackAct(round, action) &&
            blackjackActionCost(round, action) <= this.state().money
        );
    }

    private showSaved(round: CasinoRound | null): void {
        this.displayRound.set(round?.game === this.game() ? round : null);
        this.holeRevealed.set(!!round?.outcome);
        this.phase.set(round?.outcome ? 'settled' : 'player-turn');
    }

    /** Animate only the presentation; the full receipt was already committed atomically. */
    private async present(round: CasinoRound): Promise<void> {
        if (
            round.game !== 'blackjack' ||
            window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        ) {
            this.showSaved(round);
            return;
        }
        const old = this.displayRound();
        const fresh = old?.id !== round.id;
        const oldHands = !fresh && old ? blackjackHands(old) : [];
        const targetHands = blackjackHands(round);
        const splitting = oldHands.length > 0 && targetHands.length > oldHands.length;
        const shownHands: BlackjackHand[] = targetHands.map((hand, index) => ({
            ...hand,
            outcome: undefined,
            payout: 0,
            stood: false,
            cards: splitting ? hand.cards.slice(0, 1) : [...(oldHands[index]?.cards ?? [])],
        }));
        let dealer = fresh ? [] : [...old!.dealer];
        this.holeRevealed.set(false);
        this.phase.set('dealing');
        const publish = () =>
            this.displayRound.set({
                ...round,
                outcome: undefined,
                payout: 0,
                dealer: [...dealer],
                hands: shownHands.map(hand => ({ ...hand, cards: [...hand.cards] })),
                player: [...shownHands[round.activeHand ?? 0].cards],
            });
        const pause = (ms: number = this.rules.dealMs): Promise<void> =>
            new Promise(resolve => setTimeout(resolve, ms));
        publish();
        if (fresh) {
            for (let i = 0; i < this.rules.openingCards; i++) {
                shownHands[0].cards.push(targetHands[0].cards[i]);
                publish();
                await pause();
                if (this.destroyRef.destroyed) return;
                dealer.push(round.dealer[i]);
                publish();
                await pause();
                if (this.destroyRef.destroyed) return;
            }
        } else {
            for (const [index, hand] of shownHands.entries()) {
                for (const card of targetHands[index].cards.slice(hand.cards.length)) {
                    hand.cards.push(card);
                    publish();
                    await pause();
                    if (this.destroyRef.destroyed) return;
                }
            }
        }
        if (round.outcome) {
            this.phase.set('dealer-turn');
            this.holeRevealed.set(true);
            await pause(this.rules.holeFlipMs);
            if (this.destroyRef.destroyed) return;
            for (const card of round.dealer.slice(dealer.length)) {
                dealer = [...dealer, card];
                publish();
                await pause();
                if (this.destroyRef.destroyed) return;
            }
        }
        this.showSaved(round);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(`story.casino.${key}`, params);
        return typeof value === 'string' ? value : key;
    }
}
