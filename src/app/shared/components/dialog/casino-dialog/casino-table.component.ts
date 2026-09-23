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
    viewChild,
} from '@angular/core';
import type { TemplateRef } from '@angular/core';
import { NgOptimizedImage } from '@angular/common';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { CasinoService } from '../../../../core/services/casino/casino.service';
import type { CasinoResult, CasinoSnapshot } from '../../../../core/services/casino/casino.service';
import { BALANCE } from '../../../config/balance.config';
import { uiDialogHeightCap } from '../../../config/ui-scale.config';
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
import { CoinTossComponent } from './coin-toss.component';
import { UI_SFX_VOLUME } from '../../../config/ui-sfx.config';
import { AssetService } from '../../../../core/services/asset.service';

/**
 * The paid table — heads-or-tails or blackjack, by `game`.
 *
 * One component for both because the money path is identical: a stake, a
 * committed receipt, a presentation of what the receipt already says. Which
 * game it is decides only the rules line and the controls.
 *
 * It renders no heading of its own: it lives in a tabpanel of
 * `CasinoDialogComponent`, and the tab is the heading (doc 34 §Tabs).
 *
 * ## It fits the frame, and its buttons live in the frame's footer
 *
 * The dialog gets ~331 authored px of height on every 16:9 desktop and ~276
 * on a landscape phone (`UI_DIALOG_HEIGHT_FRACTION`), and a table built from
 * fixed px (60px cards on a 112px coin stage, 1.5 line boxes) needed 476. So
 * the hands sit side by side, cards are a share of that height
 * (`BALANCE.casino.layout`), and the commands are not in the body at all:
 * `actions` is a template the dialog stamps into `[pmdDialogFooter]`, so Hit,
 * Stand and the bets stay on screen even where a portrait body scrolls. It
 * is declared HERE because every binding in it is this table's state; the
 * DOM order (tabs, rules, stake slider, commands, Leave) is the one the
 * dialog walk and Tab always followed.
 */
@Component({
    selector: 'app-casino-table',
    standalone: true,
    imports: [CasinoCardComponent, CoinTossComponent, NgOptimizedImage],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[style.--casino-card-h]': 'cardHeight',
        '[style.--casino-card-w]': 'cardWidth',
        '[style.--casino-card-fan]': 'cardFan',
    },
    template: `
        <div class="meta">
            <details>
                <summary tabindex="0">{{ t('table-rules') }}</summary>
                <p>{{ rulesLine() }}</p>
                <p>{{ t('limits', { min: rules.minBet, max: rules.maxBet, step: rules.betStep }) }}</p>
            </details>
            @if (game() === 'blackjack' && displayRound()?.game === 'blackjack' && !activeOther()) {
            <p class="turn">{{ turnLabel() }}</p>
            }
            <p class="carried">{{ t('carried', { money: state().money }) }}</p>
        </div>
        @if (activeOther()) {
        <p>{{ t('resume-other') }}</p>
        } @else { @if (game() === 'coin') {
        <div class="coin-row">
            <app-coin-toss
                [side]="flight()?.side ?? displayRound()?.side ?? 'heads'"
                [spinning]="!!flight()"
                [reduced]="flight()?.reduced ?? false"
                [duration]="flight()?.duration ?? 0" />
            <div class="coin-text">
                @if (flight(); as toss) {
                <p class="stake">{{ t('in-air', { bet: toss.bet, side: t(toss.choice) }) }}</p>
                } @else {
                <p class="coin-face">{{ t(displayRound()?.side ?? 'heads') }}</p>
                }
                <!-- The coin's live region is also its visible result line. -->
                <p class="notice" role="status" aria-live="polite" aria-atomic="true">
                    {{ notice() }}
                </p>
            </div>
        </div>
        } @else {
        @for (hand of displayRounds(); track hand.id) { @if (hand.game === 'blackjack') {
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
        <!-- A stable live region announces cards/results after every move.
             Visually hidden here: everything it says is already on the table. -->
        <p class="sr-only" role="status" aria-live="polite" aria-atomic="true">{{ notice() }}</p>
        } @if (active()) {
        <p class="note">{{ t('resume') }}</p>
        } @else {
        <div class="bet">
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
        </div>
        } } @if (error()) {
        <p role="alert">{{ error() }}</p>
        }

        <!-- The table's commands. Declared here, where their state lives, and
             stamped into the dialog frame's FOOTER by CasinoDialogComponent,
             so they stay on screen whatever the body is doing. -->
        <ng-template #actions>
            @if (!activeOther()) {
            <div class="actions" #actionRow>
                @if (active()) {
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
                } @else if (game() === 'coin') {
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
            }
        </ng-template>
    `,
    styles: [
        `
            /* Every length here is spent against the frame's height cap
               (~331 authored px at 1080p, ~276 on a landscape phone), which
               is why line boxes are tight: the game font's glyphs fill
               0.625em, so the old line-height: 1.5 was mostly air. */
            :host {
                display: block;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }
            p {
                margin: 0 0 4px;
            }
            :host > :last-child {
                margin-bottom: 0;
            }
            /* Rules, whose turn it is, and the carried purse: one row. */
            .meta {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                column-gap: 12px;
                margin-bottom: 2px;
            }
            .meta > p {
                margin: 0;
            }
            /* Open, the rules take the whole row and push the rest under. */
            details[open] {
                flex-basis: 100%;
            }
            details p {
                line-height: 1.3;
            }
            /* No min-height: the dialog's focus-ring clearance already pads
               every [tabindex] by 6px a side, which with this line box is a
               28px target. A 24px min-height on top of it was 36. */
            summary {
                cursor: pointer;
            }
            .meta > .carried {
                margin-left: auto;
            }
            .bet {
                display: flex;
                align-items: center;
                gap: 8px;
            }
            .bet label {
                white-space: nowrap;
            }
            input {
                flex: 1 1 auto;
                min-width: 0;
                margin: 0;
                min-height: 24px;
            }
            .coin-row {
                display: flex;
                align-items: center;
                gap: 12px;
                margin-bottom: 4px;
            }
            .coin-text {
                flex: 1 1 auto;
                min-width: 0;
            }
            .table {
                display: grid;
                grid-auto-flow: column;
                grid-auto-columns: minmax(0, 1fr);
                gap: 6px;
                margin: 0 0 4px;
            }
            .hand {
                padding: 0 6px;
                border-left: 3px solid transparent;
                min-width: 0;
            }
            .hand.current {
                border-left-color: var(--pmd-gold);
            }
            h4 {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 6px;
                margin: 0 0 3px;
                font-size: inherit;
            }
            .total {
                padding: 1px 5px;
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
                min-height: var(--casino-card-h);
            }
            /* A fanned hand: each card tucks under the next one's left edge,
               leaving its own rank corner in view. */
            .cards app-casino-card + app-casino-card {
                margin-left: var(--casino-card-fan);
            }
            .turn {
                color: var(--pmd-gold-bright);
                font-weight: bold;
            }
            .stake {
                margin: 3px 0 0;
                line-height: 1.1;
            }
            /* Inline, so the purse icon wraps WITH its text instead of
               taking a line of its own when the result is long. */
            .stake img {
                width: 1.2em;
                height: 1.2em;
                vertical-align: middle;
                image-rendering: pixelated;
                object-fit: contain;
            }
            .stake,
            .coin-face {
                color: var(--pmd-gold-bright);
            }
            .note {
                font-size: calc(11px * var(--ui-font-scale, 1));
            }
            .actions {
                display: flex;
                flex-wrap: wrap;
                gap: 6px;
            }
            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                padding: 0;
                margin: -1px;
                overflow: hidden;
                clip-path: inset(50%);
                white-space: nowrap;
                border: 0;
            }
        `,
    ],
})
export class CasinoTableComponent {
    readonly game = input<'coin' | 'blackjack'>('blackjack');
    private readonly casino = inject(CasinoService);
    private readonly trans = inject(TranslationService);
    private readonly soundFx = inject(LibSoundFxService);
    protected readonly rules = BALANCE.casino;
    private readonly layout = BALANCE.casino.layout;
    protected readonly cardHeight = `clamp(${this.layout.cardMinPx}px, ${uiDialogHeightCap(
        this.layout.cardHeightShare,
    )}, ${this.layout.cardMaxPx}px)`;
    protected readonly cardWidth = `calc(var(--casino-card-h) * ${this.layout.cardAspect})`;
    protected readonly cardFan = `calc(var(--casino-card-w) * ${-this.layout.cardFanOverlap})`;
    /** The table's commands, for the dialog to render in its footer. */
    readonly actions = viewChild.required<TemplateRef<unknown>>('actions');
    /** Where the commands actually are (the footer), for focus restoration. */
    private readonly actionRow = viewChild<ElementRef<HTMLElement>>('actionRow');
    private readonly destroyRef = inject(DestroyRef);
    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);
    protected readonly moneyIcon = inject(AssetService).getAssetUrl('item/Money_Yellow.None.png');
    protected readonly total = handTotal;
    protected readonly value = handValue;
    protected readonly hands = blackjackHands;
    /**
     * The coin while it is in the air: what it will land on, what the player
     * called, and how long the presentation takes. Null the rest of the time.
     *
     * The draw and the money transaction have ALREADY happened when this is
     * set — see `flip()`. This is presentation only, which is why it carries
     * the landed `side` rather than deciding it.
     */
    protected readonly flight = signal<{
        side: CoinSide;
        choice: CoinSide;
        bet: number;
        duration: number;
        reduced: boolean;
    } | null>(null);
    /** True across an animation, so a background refresh cannot reveal early. */
    private presenting = false;
    private refreshPending = false;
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
        if (this.flight()) return this.t('flipping');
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
        // Meowth's daily prize can refresh this table mid-animation. Its saved
        // receipt is the RESULT, so publishing it now would land the coin early.
        if (this.presenting) {
            this.refreshPending = true;
            return;
        }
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
        await this.run(
            () => this.casino.start(this.game(), this.bet(), this.state().round?.id ?? 0, choice),
            choice,
        );
    }

    protected async act(action: BlackjackAction): Promise<void> {
        const round = this.round();
        if (!round || !this.canAct(action)) return;
        await this.run(() => this.casino.act(round.id, round.revision, action));
    }

    private async run(work: () => Promise<CasinoResult>, choice?: CoinSide): Promise<void> {
        const restoreFocus = this.owns(document.activeElement);
        this.busy.set(true);
        this.error.set('');
        try {
            const result = await work();
            // The coin's landing IS its reveal, so its receipt is published
            // after the flight — carried money moving first would say who won
            // before the coin came down. Blackjack deals cards ONTO a receipt
            // that is already on screen, so it keeps publishing first.
            const coin = result.ok && result.round?.game === 'coin';
            if (!coin) this.state.set(result);
            if (result.ok && result.round) await this.present(result.round, choice);
            else this.showSaved(result.round);
            if (coin) this.state.set(result);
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
        // A refresh that arrived mid-animation was held; take it now, so a
        // daily prize won while the coin was up still reaches the money line.
        if (this.refreshPending && !this.destroyRef.destroyed) {
            this.refreshPending = false;
            void this.refresh();
        }
        if (restoreFocus && !this.destroyRef.destroyed) {
            afterNextRender(
                () => {
                    const active = document.activeElement;
                    if (active === document.body || this.owns(active))
                        this.actionRow()
                            ?.nativeElement.querySelector<HTMLElement>('button:not([disabled])')
                            ?.focus();
                },
                { injector: this.injector },
            );
        }
    }

    /** In the body, or among the commands the dialog footer is showing. */
    private owns(element: Element | null): boolean {
        return (
            !!element &&
            (this.element.nativeElement.contains(element) ||
                !!this.actionRow()?.nativeElement.contains(element))
        );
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
    private async present(round: CasinoRound, choice?: CoinSide): Promise<void> {
        this.presenting = true;
        try {
            await (round.game === 'coin'
                ? this.flip(round, choice)
                : this.deal(round));
        } finally {
            this.presenting = false;
        }
    }

    /**
     * The coin's flight: spin, land, then say what it landed on.
     *
     * Reduced motion shortens the flight rather than removing it — the coin
     * turning over is the only thing that says "this was a toss and you have
     * not yet been told"; cutting it would make the result arrive with no
     * indication it was ever in doubt. A receipt with no `side`, or a call we
     * do not know (a resumed round, a legacy save), goes straight to settled.
     */
    private async flip(round: CasinoRound, choice?: CoinSide): Promise<void> {
        if (!round.side || !choice) {
            this.showSaved(round);
            return;
        }
        const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
        const duration = reduced ? this.rules.coinFlipReducedMs : this.rules.coinFlipMs;
        this.flight.set({ side: round.side, choice, bet: round.bet, duration, reduced });
        this.soundFx.play('menuSelect', { volume: UI_SFX_VOLUME.menuNav });
        await new Promise<void>(resolve => setTimeout(resolve, duration));
        this.flight.set(null);
        if (this.destroyRef.destroyed) return;
        this.showSaved(round);
        this.soundFx.play(round.outcome === 'win' ? 'menuConfirm' : 'menuCancel', {
            volume: UI_SFX_VOLUME.textConfirm,
        });
    }

    /** Blackjack's deal, card by card. */
    private async deal(round: CasinoRound): Promise<void> {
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
