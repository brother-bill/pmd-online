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
import type { OnInit, TemplateRef } from '@angular/core';
import { DOCUMENT, NgOptimizedImage } from '@angular/common';
import { LibGameButtonDirective, LibGameRangeDirective, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { CasinoService } from '../../../services/casino.service';
import type { CasinoResult, CasinoSnapshot } from '../../../services/casino.service';
import { prefersReducedMotion } from '../../../../../shared/lib/motion/reduced-motion';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { uiDialogHeightCap } from '../../../../../shared/config/ui-scale.config';
import {
    betCap,
    blackjackHands,
    blackjackActionCost,
    canBlackjackAct,
    clampBet,
    handValue,
    handTotal,
    totalWager,
    validBet,
} from '../../../../../shared/lib/minigames/casino';
import type {
    BlackjackAction,
    BlackjackHand,
    CasinoRound,
    CoinSide,
} from '../../../../../shared/lib/minigames/casino';

import { CasinoCardComponent } from './casino-card.component';
import { CoinTossComponent } from './coin-toss.component';
import { UI_SFX_VOLUME } from '../../../../../shared/config/ui-sfx.config';
import { AssetService } from '../../../../../core/services/asset.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { MINIGAME_VISITS, type MinigameVisit } from '../../../../../core/services/play-numbers/minigame-visits';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';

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
 * DOM order (tabs, rules, stake slider, commands) is the one the dialog
 * walk and Tab always followed; Tab then reaches the frame's X.
 *
 * ## Stakes (owner, 2026-09-29: "bet a lot more pokedollars")
 *
 * The table limit is `BALANCE.casino.maxBet` (50,000) but the slider ends at
 * `betCap(money)` — what the player carries, when that is less — so the
 * range never offers a stake the purse cannot cover. The grain stays 10 at
 * every size; the quick row (100 / 1,000 / 10,000 / Max / half / double) is
 * how a large stake is reached in one press from a pad. A preset over the
 * purse is `aria-disabled`, not `disabled`: it keeps its place in the walk,
 * and pressing it says why nothing changed. A stake a loss leaves uncovered
 * comes down to the new cap when the receipt lands.
 */
@Component({
    selector: 'app-casino-table',
    standalone: true,
    imports: [LibGameRangeDirective, LibGameButtonDirective, CasinoCardComponent, CoinTossComponent, NgOptimizedImage],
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
                <p>{{ t('limits', { min: rules.minBet, max: amount(rules.maxBet), step: rules.betStep }) }}</p>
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
        } @else { @if (!displayRound()) {
        <!-- No hand on the felt until the player deals one: opening the
             counter never starts a round, and an earlier visit's settled
             hand is a result line, not cards laid out as if in play. -->
        <div class="idle">
            <p>{{ t('idle') }}</p>
            @if (lastHand(); as last) {
            <p class="last">{{ t('last-hand', resultParams(last)) }}</p>
            }
        </div>
        }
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
        } @else if (loaded()) {
        <!-- Not before the purse is read: a range drawn against a purse of 0
             clamps its value to the minimum, and the later max change does
             not re-apply a value binding that never changed. -->
        <div class="bet">
            <label [for]="'casino-bet-' + game()">{{ t('bet') }}: {{ t('bet-amount', { amount: amount(bet()) }) }}</label>
            <!-- The range ends at what the player can actually stake: the
                 table limit or their carried Poké, whichever is less. -->
            <input
                [id]="'casino-bet-' + game()"
                type="range"
                libGameRange
                [min]="rules.minBet"
                [max]="sliderMax()"
                [step]="rules.betStep"
                [value]="bet()"
                [disabled]="busy() || !canAfford()"
                (input)="setBet($event)" />
        </div>
        <!-- Quick stakes: a big bet is one press, not thousands of slider
             steps. A preset over the purse stays reachable (aria-disabled)
             so pressing it can say why it did nothing. -->
        <div class="quick" role="group" [attr.aria-label]="t('quick-bets')">
            @for (preset of rules.quickBets; track preset) {
            <button
                type="button"
                libGameBtn variant="secondary"
                [disabled]="busy() || !canAfford()"
                [attr.aria-disabled]="preset > cap() ? 'true' : null"
                [attr.aria-label]="t('quick-set', { bet: amount(preset) })"
                (click)="quick(preset)">
                {{ amount(preset) }}
            </button>
            }
            <button
                type="button"
                libGameBtn variant="secondary"
                [disabled]="busy() || !canAfford()"
                [attr.aria-label]="t('quick-max-label', { bet: amount(cap()) })"
                (click)="quick(cap())">
                {{ t('quick-max') }}
            </button>
            <button
                type="button"
                libGameBtn variant="secondary"
                [disabled]="busy() || !canAfford()"
                [attr.aria-label]="t('quick-half')"
                (click)="halveStake()">
                ½
            </button>
            <button
                type="button"
                libGameBtn variant="secondary"
                [disabled]="busy() || !canAfford()"
                [attr.aria-disabled]="bet() >= cap() ? 'true' : null"
                [attr.aria-label]="t('quick-double')"
                (click)="doubleStake()">
                ×2
            </button>
        </div>
        <!-- Why a stake was refused, in words. Always in the DOM so the
             polite announcement is heard; it takes no height when empty. -->
        <p class="note refusal" role="status" aria-live="polite" aria-atomic="true">
            {{ betRefusal() }}
        </p>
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
                <button type="button" libGameBtn variant="secondary" [disabled]="busy()" (click)="act('hit')">
                    {{ t('hit') }}
                </button>
                <button type="button" libGameBtn variant="secondary" [disabled]="busy()" (click)="act('stand')">
                    {{ t('stand') }}
                </button>
                <button
                    type="button"
                    libGameBtn variant="secondary"
                    [disabled]="!canAct('double')"
                    (click)="act('double')">
                    {{ t('double', { bet: actionCost('double') }) }}
                </button>
                <button
                    type="button"
                    libGameBtn variant="secondary"
                    [disabled]="!canAct('split')"
                    (click)="act('split')">
                    {{ t('split', { bet: actionCost('split') }) }}
                </button>
                } @else if (game() === 'coin') {
                <button
                    type="button"
                    libGameBtn variant="secondary"
                    [disabled]="!canBet()"
                    (click)="start('heads')">
                    {{ t('bet-heads') }}
                </button>
                <button
                    type="button"
                    libGameBtn variant="secondary"
                    [disabled]="!canBet()"
                    (click)="start('tails')">
                    {{ t('bet-tails') }}
                </button>
                } @else {
                <button type="button" libGameBtn variant="secondary" [disabled]="!canBet()" (click)="start()">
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
                min-height: var(--ui-target-min, 24px);
            }
            .quick {
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
                margin: 4px 0;
            }
            /* Compact, but never under the 24px target (WCAG 2.5.8), and
               5px of padding, not less: the frame paints its focus ring 5px
               in from the border edge (dialog-focus-indicator.spec.ts). */
            .quick .lib-game-btn {
                min-height: var(--ui-target-min, 24px);
                min-width: var(--ui-target-min, 24px);
                padding: 5px 8px;
                line-height: 1.2;
            }
            .refusal:empty {
                margin: 0;
            }
            .idle {
                margin-bottom: 4px;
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
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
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
export class CasinoTableComponent implements OnInit {
    readonly game = input<'coin' | 'blackjack'>('blackjack');
    private readonly casino = inject(CasinoService);
    private readonly dialogs = inject(DialogService);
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
    private readonly visits = inject(MINIGAME_VISITS);
    /** This stay at the table, for the player numbers. */
    private visit: MinigameVisit | null = null;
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
    /** The purse has been read at least once (see the stake row's comment). */
    protected readonly loaded = signal(false);
    /** The most the player can stake now: the table limit or their purse. */
    protected readonly cap = computed(() => betCap(this.state().money));
    protected readonly canAfford = computed(() => this.cap() >= this.rules.minBet);
    /** A range needs max >= min even when nothing is affordable (it is disabled then). */
    protected readonly sliderMax = computed(() => Math.max(this.rules.minBet, this.cap()));
    /** Why the last quick stake was refused; cleared by any accepted change. */
    private readonly betNote = signal('');
    protected readonly betRefusal = computed(() =>
        this.canAfford()
            ? this.betNote()
            : this.t('short', {
                  min: this.rules.minBet,
                  money: this.amount(this.state().money),
              }),
    );
    /**
     * A settled blackjack receipt found on ARRIVAL: an earlier visit's hand.
     * It is shown as one result line, not laid out on the felt — cards on the
     * table the moment Meowth's counter opens read as a hand already dealt
     * (owner, 2026-09-29: "blackjack immediately begins when talking to
     * meowth").
     */
    protected readonly lastHand = signal<CasinoRound | null>(null);
    /** Set once this visit has a hand on the felt; from then on a settled hand stays shown. */
    private feltLive = false;
    private readonly lang = documentLocale(inject(DOCUMENT));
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
        return side + this.t('result', this.resultParams(round));
    });

    constructor() {
        this.destroyRef.onDestroy(() => this.visit?.close());
        void this.refresh();
    }

    ngOnInit(): void {
        this.visit = this.visits.open(this.game() === 'coin' ? 'coin-toss' : 'blackjack');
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
            this.setState(snapshot);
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
        this.setStake(Number((event.target as HTMLInputElement).value));
    }

    /** A quick stake: taken if the player can cover it, refused in words if not. */
    protected quick(stake: number): void {
        if (this.busy() || !this.canAfford()) return;
        if (stake > this.cap()) {
            this.betNote.set(
                this.cap() >= this.rules.maxBet
                    ? this.t('over-limit', { max: this.amount(this.rules.maxBet) })
                    : this.t('over-purse', {
                          bet: this.amount(stake),
                          money: this.amount(this.state().money),
                      }),
            );
            return;
        }
        this.setStake(stake);
    }

    protected halveStake(): void {
        this.quick(clampBet(this.bet() / 2, this.state().money));
    }

    /** Doubling past the cap lands ON the cap; doubling at the cap is refused. */
    protected doubleStake(): void {
        const doubled = this.bet() * 2;
        this.quick(this.bet() >= this.cap() ? doubled : Math.min(doubled, this.cap()));
    }

    private setStake(stake: number): void {
        this.bet.set(clampBet(stake, this.state().money));
        this.betNote.set('');
    }

    /**
     * Publish a snapshot; a stake the purse no longer covers comes down to
     * it (to the minimum when nothing is affordable), so the stake and the
     * range's own clamped value never disagree.
     */
    private setState(snapshot: CasinoSnapshot): void {
        this.state.set({ money: snapshot.money, round: snapshot.round });
        this.bet.set(clampBet(this.bet(), snapshot.money));
        this.loaded.set(true);
    }

    /** Poké amounts in the page's language: 50,000 rather than 50000. */
    protected amount(value: number): string {
        return value.toLocaleString(this.lang);
    }

    protected resultParams(round: CasinoRound): Record<string, string | number> {
        return {
            outcome: this.t(round.outcome === 'blackjack' ? 'blackjack-result' : round.outcome!),
            bet: totalWager(round),
            payout: round.payout,
        };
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

    /**
     * Tell the player numbers of a toss, or of a hand dealt or played on. The
     * receipt is the result, so one left in mid-animation is still over; a
     * hand with no outcome yet is a round under way.
     */
    private noteRound({ outcome }: CasinoRound): void {
        this.visit?.roundStarted();
        if (outcome) this.visit?.roundEnded(outcome === 'loss' ? 'lost' : outcome === 'push' ? 'drawn' : 'won');
    }

    private async run(work: () => Promise<CasinoResult>, choice?: CoinSide): Promise<void> {
        const restoreFocus = this.owns(document.activeElement);
        // One press is one bet or one play: focus comes back to a bet button,
        // and a held Enter or A would go on staking there.
        this.dialogs.ignoreHeldConfirm();
        this.busy.set(true);
        this.error.set('');
        try {
            const result = await work();
            // The coin's landing IS its reveal, so its receipt is published
            // after the flight — carried money moving first would say who won
            // before the coin came down. Blackjack deals cards ONTO a receipt
            // that is already on screen, so it keeps publishing first.
            const coin = result.ok && result.round?.game === 'coin';
            // A hand dealt (or played) in this visit stays on the felt once it settles.
            if (result.ok) this.feltLive = true;
            if (result.ok && result.round) this.noteRound(result.round);
            if (!coin) this.setState(result);
            if (result.ok && result.round) await this.present(result.round, choice);
            else this.showSaved(result.round);
            if (coin) this.setState(result);
            if (!result.ok) this.error.set(this.t('refused'));
        } catch {
            this.error.set(this.t('error'));
            // The write may have landed before a connection/storage error. Re-read
            // its receipt before enabling any subsequent command.
            try {
                const snapshot = await this.casino.snapshot();
                this.setState(snapshot);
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
        const mine = round?.game === this.game() ? round : null;
        if (mine && !mine.outcome) this.feltLive = true;
        const earlier = mine?.game === 'blackjack' && !!mine.outcome && !this.feltLive;
        this.lastHand.set(earlier ? mine : null);
        this.displayRound.set(earlier ? null : mine);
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
        const reduced = prefersReducedMotion();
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
            prefersReducedMotion()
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
