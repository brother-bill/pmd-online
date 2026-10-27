import {
    ChangeDetectionStrategy,
    Component,
    type ElementRef,
    afterRenderEffect,
    computed,
    inject,
    model,
    signal,
    viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslationService } from '@singularity/ngx-utils';
import { BALANCE } from '../../../config/balance.config';
import { ColosseumRunService } from '../../../../core/services/colosseum/colosseum-run.service';
import { ColosseumHudStore } from '../../../../core/services/colosseum/colosseum-hud.store';
import { gateOpenToday, piecePrice, stakeLimits } from '../../../lib/colosseum/colosseum-run';
import type { ColosseumSide, KitPiece } from '../../../lib/colosseum/colosseum-types';
import { PmdScrollShellComponent } from '../../scrollbar/pmd-scroll-shell.component';
import { PmdDialogScrollDirective } from '../../dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { ColosseumPieceComponent } from './colosseum-piece.component';
import { TypeChipComponent } from '../../type-chip/type-chip.component';
import {
    affixLines,
    colosseumT,
    kitHitsCap,
    kitLineParams,
    kitTotalLines,
    pct,
    quickBuyIns,
    scoutSide,
    stakeIndex,
    stakeLadder,
} from './colosseum-hud.model';
import { LibGameButtonDirective, LibGameRangeDirective } from '@singularity/ngx-ui';

/**
 * The run's current step, down the right of the screen between bouts (doc
 * 64 §1.2): the buy-in, the bet (both sides scouted, the opening multiples,
 * the stake, what the kit adds on the side picked), the Spoils, Kecleon's
 * stall, the Finale's offer.
 *
 * Built from the lib only: every choice is `libGameBtn` (a side, a piece:
 * `libGameBtn variant="card"`), chosen ones bind `aria-pressed`, the stake is
 * `libGameRange`, and the body is a lib scroll region (`app-pmd-scroll-shell`
 * + `appPmdDialogScroll`), so a 30-a-side scouting report scrolls by wheel,
 * touch, and the arrow keys or d-pad on its bar, and never runs off the
 * screen. The step's primary action sits in the footer, outside the scroll,
 * where it is always reachable.
 */
@Component({
    selector: 'app-colosseum-phase-panel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[attr.data-phase]': 'phaseKey()' },
    imports: [NgTemplateOutlet, TypeChipComponent, LibGameButtonDirective, LibGameRangeDirective, PmdScrollShellComponent, PmdDialogScrollDirective, ColosseumPieceComponent],
    template: `
        <app-pmd-scroll-shell class="body-shell">
            <div class="body" appPmdDialogScroll [attr.aria-label]="bodyLabel()" data-testid="colosseum-panel-body">
                @switch (phaseKey()) {
                    @case ('closed') {
                        <p class="lede">{{ t('story.colosseum.book.closed') }}</p>
                    }
                    @case ('loading') {
                        <p class="lede">{{ t('story.colosseum.book.loading') }}</p>
                    }
                    @case ('corrupt') {
                        <p class="lede">{{ t('story.colosseum.corrupt') }}</p>
                    }
                    @case ('buyIn') {
                        <h2 class="panel-title">{{ t('story.colosseum.buyin.title') }}</h2>
                        @if (lastRun(); as last) {
                            <p class="note" data-testid="colosseum-last-run">
                                {{ t('story.colosseum.buyin.last', { amount: fmt(last.purse), net: signed(last.net) }) }}
                            </p>
                        }
                        @if (!gateOpen()) {
                            <p class="lede">{{ t('story.colosseum.gate.cap') }}</p>
                        } @else if (buyInChoices().length === 0) {
                            <p class="lede">{{ t('story.colosseum.buyin.short', { min: fmt(rules.minBuyIn) }) }}</p>
                        } @else {
                            <p class="lede">{{ t('story.colosseum.buyin.lede', { min: fmt(rules.minBuyIn), max: fmt(rules.maxBuyIn) }) }}</p>
                            <div class="amounts" role="group" [attr.aria-label]="t('story.colosseum.buyin.amount')">
                                @for (amount of buyInChoices(); track amount) {
                                    <button type="button"
                                        libGameBtn variant="secondary"
                                        [attr.aria-pressed]="buyInAmount() === amount"
                                        [attr.data-testid]="'colosseum-buyin-' + amount"
                                        (click)="buyInAmount.set(amount)">
                                        {{ fmt(amount) }}
                                    </button>
                                }
                            </div>
                        }
                    }
                    @case ('bet') {
                        @if (line(); as l) {
                            <div class="sides" role="group" [attr.aria-label]="t('story.colosseum.bet.pick')">
                                @for (side of store.screenSides(); track side) {
                                    <button type="button"
                                        #primary
                                        libGameBtn variant="card"
                                        class="side-card"
                                        [attr.aria-pressed]="betSide() === side"
                                        [attr.data-testid]="'colosseum-side-' + side"
                                        (click)="betSide.set(side)">
                                        <span class="card-head">
                                            <span class="badge" [class]="'badge ' + side">{{ sideName(side) }}</span>
                                            <span class="count">{{ fighters(side === 'red' ? scout().redCount : scout().blueCount) }}</span>
                                            <span class="multiple">×{{ (side === 'red' ? l.red : l.blue).toFixed(2) }}</span>
                                        </span>
                                        @for (g of side === 'red' ? scout().red : scout().blue; track g.species) {
                                            <span class="group">
                                                <span>{{ t('story.colosseum.scout.group', { species: g.species, count: g.count, level: g.levels }) }}</span>
                                                @if (g.types.length > 0) {
                                                    <span class="types"
                                                        role="img"
                                                        [attr.aria-label]="t('story.colosseum.scout.types', { types: g.types.join(' / ') })"
                                                        [attr.data-testid]="'colosseum-types-' + side">
                                                        @for (type of g.types; track type) {
                                                            <app-type-chip [type]="type" />
                                                        }
                                                    </span>
                                                }
                                                <small>{{ g.moves.join(' · ') }}</small>
                                            </span>
                                        }
                                    </button>
                                }
                            </div>
                        } @else {
                            <p class="lede">{{ t('story.colosseum.book.closed') }}</p>
                        }
                    }
                    @case ('spoils') {
                        <h2 class="panel-title">{{ t('story.colosseum.spoils.title') }}</h2>
                        <p class="lede">{{ kitFull() ? t('story.colosseum.spoils.full') : t('story.colosseum.spoils.lede') }}</p>
                        <ng-container [ngTemplateOutlet]="slotsTpl" />
                        <div class="pieces">
                            @for (piece of receipt()?.spoils ?? []; track piece.id; let i = $index) {
                                <button type="button"
                                    #primary
                                    libGameBtn variant="card"
                                    [attr.aria-disabled]="blockedPick() || null"
                                    [attr.data-testid]="'colosseum-spoils-' + i"
                                    [disabled]="store.busy()"
                                    (click)="takeSpoils(i)">
                                    <app-colosseum-piece [piece]="piece" />
                                </button>
                            }
                        </div>
                    }
                    @case ('stall') {
                        <h2 class="panel-title">{{ t('story.colosseum.stall.title') }}</h2>
                        <p class="lede">{{ t('story.colosseum.stall.lede') }}</p>
                        <ng-container [ngTemplateOutlet]="slotsTpl" />
                        <div class="pieces">
                            @for (piece of receipt()?.stall ?? []; track piece.id; let i = $index) {
                                <button type="button"
                                    libGameBtn variant="card"
                                    [attr.aria-disabled]="blockedPick() || null"
                                    [attr.data-testid]="'colosseum-stall-' + i"
                                    [disabled]="store.busy()"
                                    (click)="buyStall(i)">
                                    <app-colosseum-piece [piece]="piece">
                                        <span class="price">{{ t('story.colosseum.stall.price', { amount: fmt(price(piece)) }) }}</span>
                                    </app-colosseum-piece>
                                </button>
                            }
                        </div>
                    }
                    @case ('finaleOffer') {
                        <h2 class="panel-title">{{ t('story.colosseum.finale.title') }}</h2>
                        <p class="lede">
                            {{ t('story.colosseum.finale.offer', { amount: fmt(finaleStake()), min: rules.finaleMultipleMin, max: rules.finaleMultipleMax }) }}
                        </p>
                    }
                }
                @if (refusalText(); as refusal) {
                    <p class="refusal" data-testid="colosseum-refusal">{{ refusal }}</p>
                }
            </div>
        </app-pmd-scroll-shell>

        <ng-template #slotsTpl>
            @if (kitFull()) {
                <p class="note">{{ t('story.colosseum.kit.replace') }}</p>
                <div class="slots" role="group" [attr.aria-label]="t('story.colosseum.kit.replace')">
                    @for (piece of receipt()?.run?.kit ?? []; track piece.id; let i = $index) {
                        <button type="button"
                            libGameBtn variant="secondary"
                            [attr.aria-pressed]="replaceSlot() === i"
                            [attr.data-testid]="'colosseum-kit-slot-' + i"
                            (click)="replaceSlot.set(i)">
                            {{ t('story.colosseum.kit.slot', { n: i + 1 }) }}: {{ pieceSummary(piece) }}
                        </button>
                    }
                </div>
            }
        </ng-template>

        <div class="foot">
            @switch (phaseKey()) {
                @case ('buyIn') {
                    @if (gateOpen() && buyInChoices().length > 0) {
                        <button type="button"
                            #primary
                            libGameBtn
                            data-testid="colosseum-buyin"
                            [disabled]="store.busy() || !buyInAmount()"
                            (click)="buyIn()">
                            {{ t('story.colosseum.buyin.go', { amount: fmt(buyInAmount() ?? 0) }) }}
                        </button>
                    }
                }
                @case ('bet') {
                    @if (line()) {
                        <div class="stake-row">
                            <label class="stake-label" for="colosseum-stake">
                                {{ t('story.colosseum.bet.stake', { min: fmt(ladder()[0]), max: fmt(ladderTop()) }) }}
                            </label>
                            <div class="stake-controls">
                                <input
                                    id="colosseum-stake"
                                    type="range"
                                    libGameRange
                                    data-testid="colosseum-stake"
                                    min="0"
                                    step="1"
                                    [max]="ladder().length - 1"
                                    [value]="stakeAt()"
                                    [disabled]="ladder().length < 2"
                                    [attr.aria-valuetext]="fmt(stake()) + ' P'"
                                    (input)="setStakeIndex($any($event.target).valueAsNumber)" />
                                <span class="stake-value" data-testid="colosseum-stake-value">{{ fmt(stake()) }} P</span>
                                <button type="button" libGameBtn variant="secondary" data-testid="colosseum-stake-ante" (click)="setStakeIndex(0)">{{ t('story.colosseum.bet.ante') }}</button>
                                <button type="button" libGameBtn variant="secondary" data-testid="colosseum-stake-max" (click)="setStakeIndex(ladder().length - 1)">{{ t('story.colosseum.bet.max') }}</button>
                            </div>
                        </div>
                        @if (kitTotals().length > 0) {
                            <p class="note kit-line" data-testid="colosseum-kit-totals">
                                {{ t('story.colosseum.kit.on', { side: sideName(betSide() ?? 'red') }) }} {{ kitTotals().join(', ') }}
                                @if (kitCapped()) {
                                    <span class="cap">({{ capNote }})</span>
                                }
                            </p>
                        }
                        <div class="actions">
                            <button type="button"
                                libGameBtn
                                data-testid="colosseum-lock"
                                [disabled]="store.busy() || !betSide()"
                                (click)="lockBet()">
                                {{ betSide() ? t('story.colosseum.bet.lock', { side: sideName(betSide()!), stake: fmt(stake()) }) : t('story.colosseum.bet.pick') }}
                            </button>
                            <button type="button" libGameBtn variant="secondary" data-testid="colosseum-cashout" [disabled]="store.busy()" (click)="cashOut()">
                                {{ t('story.colosseum.cashout') }}
                            </button>
                        </div>
                    }
                }
                @case ('spoils') {
                    <button type="button" libGameBtn variant="secondary" data-testid="colosseum-spoils-pass" [disabled]="store.busy()" (click)="passSpoils()">
                        {{ t('story.colosseum.spoils.pass') }}
                    </button>
                }
                @case ('stall') {
                    <button type="button" #primary libGameBtn data-testid="colosseum-stall-done" [disabled]="store.busy()" (click)="leaveStall()">
                        {{ t('story.colosseum.stall.done') }}
                    </button>
                }
                @case ('finaleOffer') {
                    <div class="actions">
                        <button type="button" #primary libGameBtn data-testid="colosseum-finale-accept" [disabled]="store.busy()" (click)="acceptFinale()">
                            {{ t('story.colosseum.finale.accept') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" data-testid="colosseum-cashout" [disabled]="store.busy()" (click)="cashOut()">
                            {{ t('story.colosseum.finale.walk', { amount: fmt(receipt()?.run?.purse ?? 0) }) }}
                        </button>
                    </div>
                }
            }
        </div>
    `,
    styles: [
        `
            :host {
                display: flex;
                flex-direction: column;
                gap: 12px;
                min-height: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.25;
            }
            .body-shell {
                flex: 1 1 auto;
                min-height: 0;
            }
            .body {
                overflow-y: auto;
                min-height: 0;
                display: flex;
                flex-direction: column;
                gap: 12px;
                /* Room for the focus ring and the last card's shadow, and a
                   gap above the fold so the last card never reads as cut. */
                padding: 4px 8px 20px 4px;
            }
            .panel-title {
                margin: 0;
                font-weight: normal;
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: 0.8;
                color: var(--pmd-gold, #f8d030);
            }
            .lede,
            .note,
            .refusal {
                margin: 0;
            }
            .note {
                color: var(--pmd-info, #9fd3ff);
            }
            .refusal {
                color: var(--pmd-warn, #ffb347);
            }
            .amounts,
            .slots,
            .actions {
                display: flex;
                flex-wrap: wrap;
                gap: 10px;
            }
            .pieces {
                display: flex;
                flex-direction: column;
                gap: 12px;
            }
            /* Side by side, in the order they stand on the field (the store's
               screenSides): the left card is the side at the left gate. */
            .sides {
                display: grid;
                grid-template-columns: 1fr 1fr;
                align-items: stretch;
                gap: 12px;
            }
            .card-head {
                display: flex;
                align-items: center;
                gap: 12px;
                font-size: calc(13px * var(--ui-font-scale, 1));
            }
            .badge {
                padding: 3px 10px;
                border-radius: 4px;
                color: #fff;
            }
            .badge.red {
                background: #b8322a;
            }
            .badge.blue {
                background: #2d5fc4;
            }
            .count {
                flex: 1;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #c9d4e8;
            }
            .multiple {
                color: var(--pmd-gold, #f8d030);
            }
            .group {
                display: flex;
                flex-direction: column;
                gap: 2px;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }
            .types {
                display: flex;
                flex-wrap: wrap;
                gap: 6px;
                margin: 2px 0;
            }
            .group small {
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #c9d4e8;
                line-height: 1.25;
            }
            .price {
                color: var(--pmd-gold, #f8d030);
            }
            .foot {
                flex: none;
                display: flex;
                flex-direction: column;
                gap: 10px;
                padding-top: 10px;
                border-top: 2px solid rgba(255, 255, 255, 0.16);
            }
            .foot:empty {
                display: none;
            }
            .stake-row {
                display: flex;
                flex-direction: column;
                gap: 6px;
            }
            .stake-label {
                font-size: calc(12px * var(--ui-font-scale, 1));
            }
            .stake-controls {
                display: flex;
                align-items: center;
                gap: 10px;
            }
            .stake-controls input {
                flex: 1;
                min-width: 0;
            }
            .stake-value {
                min-width: 5.5em;
                text-align: right;
                color: var(--pmd-gold, #f8d030);
            }
            .kit-line {
                font-size: calc(11px * var(--ui-font-scale, 1));
            }
            .cap {
                color: var(--pmd-warn, #ffb347);
            }
        `,
    ],
})
export class ColosseumPhasePanelComponent {
    /** The side picked on the bet card (the HUD's, shared with the kit panel). */
    readonly betSide = model<ColosseumSide | null>(null);

    protected readonly store = inject(ColosseumHudStore);
    protected readonly run = inject(ColosseumRunService);
    private readonly trans = inject(TranslationService);
    protected readonly t = colosseumT(this.trans);

    protected readonly rules = BALANCE.colosseum;
    protected readonly receipt = this.run.receipt;
    protected readonly buyInAmount = signal<number | null>(null);
    private readonly stakeChoice = signal<number | null>(null);
    protected readonly replaceSlot = signal<number | null>(null);
    private readonly primary = viewChild<ElementRef<HTMLElement>>('primary');

    protected readonly phaseKey = computed(() => {
        if (this.run.refusal() === 'corrupt') return 'corrupt';
        const book = this.run.book();
        const phase = this.run.phase();
        if (phase && phase !== 'over' && phase !== 'bout') return phase;
        if (book === 'loading') return 'loading';
        if (book === 'closed') return 'closed';
        return 'buyIn';
    });

    protected readonly bodyLabel = computed(() => {
        switch (this.phaseKey()) {
            case 'bet':
                return this.t('story.colosseum.panel.scrollSides');
            case 'spoils':
                return this.t('story.colosseum.spoils.title');
            case 'stall':
                return this.t('story.colosseum.stall.title');
            case 'finaleOffer':
                return this.t('story.colosseum.finale.title');
            default:
                return this.t('story.colosseum.buyin.title');
        }
    });

    protected readonly line = computed(() => (this.receipt(), this.run.currentLine()));
    protected readonly scout = computed(() => {
        const l = this.line();
        const m = l?.row.matchup;
        return {
            red: m ? scoutSide(m.red) : [],
            blue: m ? scoutSide(m.blue) : [],
            redCount: m?.red.length ?? 0,
            blueCount: m?.blue.length ?? 0,
        };
    });
    private readonly limits = computed(() => {
        const r = this.receipt();
        return r ? stakeLimits(r.run) : { min: 0, max: 0 };
    });
    /** Every stake the control offers (`stakeLadder`): slider, readout, Ante and Max agree. */
    protected readonly ladder = computed(() => {
        const { min, max } = this.limits();
        return stakeLadder(min, max, BALANCE.casino.betStep);
    });
    protected readonly ladderTop = computed(() => this.ladder()[this.ladder().length - 1] ?? 0);
    protected readonly stakeAt = computed(() => stakeIndex(this.ladder(), this.stakeChoice() ?? this.ladder()[0] ?? 0));
    protected readonly stake = computed(() => this.ladder()[this.stakeAt()] ?? 0);

    protected readonly kitFull = computed(() => (this.receipt()?.run.kit.length ?? 0) >= this.rules.kitSlots);
    /** A full kit needs a slot to replace before a piece can be taken. */
    protected readonly blockedPick = computed(() => this.kitFull() && this.replaceSlot() === null);
    private readonly kitLines = computed(() => {
        const r = this.receipt();
        const l = this.line();
        const side = this.betSide();
        if (!r || !l || !side) return [];
        return kitTotalLines(r.run.kit, l.row.matchup, side);
    });
    protected readonly kitTotals = computed(() =>
        this.kitLines().map(line => this.t(`story.colosseum.affix.${line.key}`, kitLineParams(line))),
    );
    protected readonly kitCapped = computed(() => kitHitsCap(this.kitLines()));
    protected readonly capNote = this.t('story.colosseum.kit.cap', {
        cap: pct(BALANCE.colosseum.kitStatCapPct),
        regenCap: pct(BALANCE.colosseum.kitRegenCapPct),
    });
    protected readonly gateOpen = computed(() => gateOpenToday(this.run.day().net));
    protected readonly buyInChoices = computed(() =>
        quickBuyIns(this.run.money(), this.rules.minBuyIn, this.rules.maxBuyIn, this.rules.buyInStep),
    );
    protected readonly lastRun = computed(() => {
        const r = this.receipt();
        return r?.paid ? { purse: r.run.purse, net: r.run.purse - r.run.buyIn } : null;
    });
    protected readonly finaleStake = computed(() => Math.min(this.receipt()?.run.purse ?? 0, this.rules.maxStake));
    protected readonly refusalText = computed(() => {
        const reason = this.run.refusal();
        return reason ? this.t(`story.colosseum.refusal.${reason}`) : '';
    });

    constructor() {
        // A new step's primary control takes focus (keyboard and pad users
        // land on what the panel is asking for).
        let lastKey = '';
        afterRenderEffect(() => {
            const key = `${this.store.stage()}:${this.phaseKey()}:${this.receipt()?.rev ?? -1}`;
            const el = this.primary()?.nativeElement;
            if (!el || key === lastKey) return;
            lastKey = key;
            el.focus({ preventScroll: true });
        });
    }

    protected fmt(n: number): string {
        return Math.round(n).toLocaleString('en-US');
    }

    protected signed(n: number): string {
        return `${n >= 0 ? '+' : '−'}${this.fmt(Math.abs(n))}`;
    }

    protected fighters(n: number): string {
        return n === 1 ? this.t('story.colosseum.bet.fighterOne') : this.t('story.colosseum.bet.fighters', { n });
    }

    protected sideName(side: ColosseumSide): string {
        return this.t(`story.colosseum.side.${side}`);
    }

    protected pieceSummary(piece: KitPiece): string {
        // A templated piece is called by its item name (Focus Sash, TM Surf).
        if (piece.name) return this.t(piece.name, piece.params ?? {});
        return affixLines(piece.affixes)
            .map(line => this.t(`story.colosseum.affix.${line.key}`, kitLineParams(line)))
            .join(', ');
    }

    protected price(piece: KitPiece): number {
        const r = this.receipt();
        return r ? piecePrice(r.run, piece.rarity) : 0;
    }

    protected setStakeIndex(i: number): void {
        if (!Number.isFinite(i)) return;
        const ladder = this.ladder();
        this.stakeChoice.set(ladder[Math.max(0, Math.min(ladder.length - 1, Math.round(i)))] ?? null);
    }

    protected async buyIn(): Promise<void> {
        const amount = this.buyInAmount();
        if (!amount) return;
        await this.store.run(a => a.buyIn(amount));
        this.betSide.set(null);
        this.stakeChoice.set(null);
    }

    protected async lockBet(): Promise<void> {
        const side = this.betSide();
        if (!side) return;
        const ok = await this.store.run(a => a.bet(side, this.stake()));
        if (ok) {
            this.betSide.set(null);
            this.stakeChoice.set(null);
        }
    }

    protected async takeSpoils(i: number): Promise<void> {
        if (this.blockedPick()) return;
        const replace = this.kitFull() ? (this.replaceSlot() ?? undefined) : undefined;
        await this.store.run(a => a.spoils(i, replace));
        this.replaceSlot.set(null);
    }

    protected async passSpoils(): Promise<void> {
        await this.store.run(a => a.spoils(-1));
        this.replaceSlot.set(null);
    }

    protected async buyStall(i: number): Promise<void> {
        if (this.blockedPick()) return;
        const replace = this.kitFull() ? (this.replaceSlot() ?? undefined) : undefined;
        await this.store.run(a => a.buyStall(i, replace));
        this.replaceSlot.set(null);
    }

    protected async leaveStall(): Promise<void> {
        await this.store.run(a => a.leaveStall());
    }

    protected async acceptFinale(): Promise<void> {
        await this.store.run(a => a.acceptFinale());
    }

    protected async cashOut(): Promise<void> {
        await this.store.run(a => a.cashOut());
    }
}
