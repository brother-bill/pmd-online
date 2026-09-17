import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { CasinoService } from '../../../../core/services/casino/casino.service';
import type { CasinoResult, CasinoSnapshot } from '../../../../core/services/casino/casino.service';
import { BALANCE } from '../../../config/balance.config';
import { handTotal, validBet } from '../../../lib/minigames/casino';
import type { CoinSide } from '../../../lib/minigames/casino';

/** Shared betting controls; Meowth keeps his existing dialog and daily reward. */
@Component({
    selector: 'app-casino-table',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <h3>{{ t(game() === 'coin' ? 'coin' : 'blackjack') }}</h3>
        <p>{{ rulesLine() }}</p>
        <p>{{ t('limits', { min: rules.minBet, max: rules.maxBet, step: rules.betStep }) }}</p>
        <p>{{ t('carried', { money: state().money }) }}</p>
        @if (activeOther()) {
        <p>{{ t('resume-other') }}</p>
        } @else { @if (round(); as hand) { @if (hand.game === 'blackjack') {
        <p>{{ t('player', { cards: cards(hand.player), total: total(hand.player) }) }}</p>
        <p>
            {{
                hand.outcome
                    ? t('dealer', { cards: cards(hand.dealer), total: total(hand.dealer) })
                    : t('dealer-hidden', { card: cards(hand.dealer.slice(0, 1)) })
            }}
        </p>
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
    protected readonly total = handTotal;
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
                  target: this.rules.target,
                  stand: this.rules.dealerStand,
                  win: this.rules.winReturn,
                  natural: this.rules.blackjackReturn,
                  push: this.rules.pushReturn,
              }),
    );
    protected readonly notice = computed(() => {
        const round = this.round();
        if (!round) return '';
        if (!round.outcome)
            return this.t('player', {
                cards: this.cards(round.player),
                total: handTotal(round.player),
            });
        const side = round.side ? `${this.t(round.side)}. ` : '';
        return (
            side +
            this.t('result', {
                outcome: this.t(round.outcome === 'blackjack' ? 'blackjack-result' : round.outcome),
                bet: round.bet,
                payout: round.payout,
            })
        );
    });

    constructor() {
        void this.refresh();
    }

    async refresh(): Promise<void> {
        try {
            this.state.set(await this.casino.snapshot());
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

    protected async act(action: 'hit' | 'stand'): Promise<void> {
        const round = this.round();
        if (this.busy() || !round || round.outcome) return;
        await this.run(() => this.casino.act(round.id, round.revision, action));
    }

    private async run(work: () => Promise<CasinoResult>): Promise<void> {
        this.busy.set(true);
        this.error.set('');
        try {
            const result = await work();
            this.state.set(result);
            if (!result.ok) this.error.set(this.t('refused'));
        } catch {
            this.error.set(this.t('error'));
            // The write may have landed before a connection/storage error. Re-read
            // its receipt before enabling any subsequent command.
            try {
                this.state.set(await this.casino.snapshot());
            } catch {
                return;
            }
        }
        this.busy.set(false);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(`story.casino.${key}`, params);
        return typeof value === 'string' ? value : key;
    }
}
