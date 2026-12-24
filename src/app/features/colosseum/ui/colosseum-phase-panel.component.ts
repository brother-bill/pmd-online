import {
    ChangeDetectionStrategy,
    Component,
    type ElementRef,
    afterRenderEffect,
    computed,
    inject,
    input,
    output,
    signal,
    viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { ColosseumRunService } from '../services/colosseum-run.service';
import { ColosseumHudStore } from '../services/colosseum-hud.store';
import { prizeFor, stallPrice } from '../lib/colosseum-army-run';
import { FINAL_BOUT } from '../lib/colosseum-opponents';
import { COLOSSEUM_CONSUMABLES, pouchNeedsSwap, stackPrice, type ConsumableStack } from '../lib/colosseum-consumables';
import type { ConsumableId, KitPiece } from '../lib/colosseum-types';
import { ItemIconComponent } from '../../../shared/components/item-icon/item-icon.component';
import { PmdScrollShellComponent } from '../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { PmdDialogScrollDirective } from '../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { ColosseumDailyCardComponent } from './colosseum-daily-card.component';
import { ColosseumPieceComponent } from './colosseum-piece.component';
import { TypeChipComponent } from '../../../shared/components/type-chip/type-chip.component';
import { MovePreviewComponent } from '../../../shared/components/move-details/move-preview.component';
import { MovePreviewDirective } from '../../../shared/components/move-details/move-preview.directive';
import { affixLines, colosseumT, kitHitsCap, kitLineParams, kitTotalLines, pct, reinforceNote, scoutSide } from './colosseum-hud.model';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * The run's current step, down the right of the screen between bouts (doc
 * 64 v2 §1): the start (the entry fee, the Daily Card, §16, and Marowak's
 * How does this work? into the manual, §10.6), the next bout (both sides scouted,
 * the prize, what the kit adds, To the sand, or Cash out once the purse
 * holds something, which asks first), the Spoils and
 * Kecleon's stall. The recruit after each bout is the army picker's
 * (`ColosseumArmyPickerComponent`), which the HUD mounts in this panel's
 * place. There is no stake and no line: bouts 1 to 5 are fought for prizes,
 * and the Final's one bet is on its placement screen (§6).
 *
 * Built from the lib only: every choice is `libGameBtn` (a piece:
 * `libGameBtn variant="card"`), chosen ones bind `aria-pressed`, and the body
 * is a lib scroll region (`app-pmd-scroll-shell` + `appPmdDialogScroll`), so
 * a 30-a-side scouting report scrolls by wheel, touch, and the arrow keys or
 * d-pad on its bar, and never runs off the screen. The step's primary action
 * sits in the footer, outside the scroll, where it is always reachable, and
 * a refusal is said right above it.
 * Each scouted species' moves are `libGameBtn`s with `appMovePreview`, so
 * pointing, focus or a tap shows what a move does (`app-move-preview`). In a
 * sheet under a portrait phone's canvas (`sheet`) that card is this panel's
 * own, held to the scrolling body: it never lies over the footer's buttons.
 */
@Component({
    selector: 'app-colosseum-phase-panel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[attr.data-phase]': 'phaseKey()', '[class.in-sheet]': 'sheet()' },
    imports: [
        NgTemplateOutlet,
        TypeChipComponent,
        LibGameButtonDirective,
        PmdScrollShellComponent,
        PmdDialogScrollDirective,
        ColosseumPieceComponent,
        ColosseumDailyCardComponent,
        ItemIconComponent,
        MovePreviewComponent,
        MovePreviewDirective,
    ],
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
                    @case ('start') {
                        <h2 class="panel-title">{{ t('story.colosseum.start.title') }}</h2>
                        @if (lastRun(); as last) {
                            <p class="note" data-testid="colosseum-last-run">{{ t('story.colosseum.start.last') }} {{ last }}</p>
                        }
                        @if (!run.gateOpen()) {
                            <p class="lede">{{ t('story.colosseum.gate.cap') }}</p>
                        } @else {
                            <p class="lede">
                                {{ t('story.colosseum.start.lede', { fee: fmt(rules.entryFee), cap: rules.teamCap, bouts: rules.bouts, hearts: rules.hearts }) }}
                            </p>
                            @if (!canPay()) {
                                <p class="note" data-testid="colosseum-start-short">{{ t('story.colosseum.start.short', { fee: fmt(rules.entryFee) }) }}</p>
                            }
                        }
                        <!-- The day's shared run (doc 64 §16), beside the normal start. -->
                        <app-colosseum-daily-card />
                        <!-- Marowak offers the manual (doc 64 §10.6): the same
                             Journal section as the top bar's How to play. -->
                        <div class="host-line" data-testid="colosseum-marowak-line">
                            <p class="lede">{{ t('story.colosseum.start.marowak') }}</p>
                            <button type="button"
                                #marowakHowTo
                                libGameBtn variant="secondary"
                                data-testid="colosseum-marowak-how-to"
                                aria-haspopup="dialog"
                                [attr.aria-expanded]="manualOpen()"
                                (click)="howTo.emit(marowakHowTo)">
                                {{ t('story.colosseum.start.howTo') }}
                            </button>
                        </div>
                    }
                    @case ('place') {
                        <h2 class="panel-title">{{ boutName() }}</h2>
                        <p class="note" data-testid="colosseum-prize">{{ prizeLine() }}</p>
                        @if (scout(); as s) {
                            <ng-container [ngTemplateOutlet]="sideTpl" [ngTemplateOutletContext]="{ title: t('story.colosseum.scout.opponent'), groups: s.opponent, count: s.opponentCount, side: 'blue' }" />
                            <ng-container [ngTemplateOutlet]="sideTpl" [ngTemplateOutletContext]="{ title: t('story.colosseum.scout.army'), groups: s.army, count: s.armyCount, side: 'red' }" />
                        } @else {
                            <p class="lede">{{ t('story.colosseum.book.closed') }}</p>
                        }
                        @if (reinforceLine(); as line) {
                            <p class="note kit-line" [class.short]="line.short" data-testid="colosseum-kit-reinforce">{{ line.text }}</p>
                        }
                        @if (kitTotals().length > 0) {
                            <p class="note kit-line" data-testid="colosseum-kit-totals">
                                {{ t('story.colosseum.kit.onArmy') }} {{ kitTotals().join(', ') }}
                                @if (kitCapped()) {
                                    <span class="cap">({{ capNote }})</span>
                                }
                            </p>
                        }
                        <ng-container [ngTemplateOutlet]="pouchTpl" />
                    }
                    @case ('spoils') {
                        <h2 class="panel-title">{{ t('story.colosseum.spoils.title') }}</h2>
                        <p class="lede">{{ kitFull() ? t('story.colosseum.spoils.full') : t('story.colosseum.spoils.lede') }}</p>
                        <ng-container [ngTemplateOutlet]="slotsTpl" />
                        <div class="pieces">
                            @for (piece of run.spoilsOffer(); track piece.id; let i = $index) {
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
                            @if (run.spoilsPouch(); as pouch) {
                                <ng-container [ngTemplateOutlet]="pouchSlotsTpl" [ngTemplateOutletContext]="{ item: pouch.item }" />
                                <button type="button"
                                    libGameBtn variant="card"
                                    [attr.aria-disabled]="stackBlocked(pouch.item) || null"
                                    data-testid="colosseum-spoils-pouch"
                                    [disabled]="store.busy()"
                                    (click)="takePouch(pouch.item)">
                                    <ng-container [ngTemplateOutlet]="stackTpl" [ngTemplateOutletContext]="{ stack: pouch, label: t('story.colosseum.spoils.pouch', { n: pouch.count, item: itemName(pouch.item) }) }" />
                                </button>
                            }
                        </div>
                        <ng-container [ngTemplateOutlet]="pouchTpl" />
                    }
                    @case ('stall') {
                        <h2 class="panel-title">{{ t('story.colosseum.stall.title') }}</h2>
                        <p class="lede">{{ t('story.colosseum.stall.lede') }}</p>
                        <ng-container [ngTemplateOutlet]="slotsTpl" />
                        <div class="pieces">
                            @for (piece of run.stallOffer(); track piece.id; let i = $index) {
                                @let short = bought(i) ? 0 : missing(price(piece));
                                <button type="button"
                                    libGameBtn variant="card"
                                    [class.unaffordable]="short > 0"
                                    [attr.aria-disabled]="short > 0 || blockedPick() || bought(i) || null"
                                    [attr.aria-pressed]="bought(i)"
                                    [attr.data-testid]="'colosseum-stall-' + i"
                                    [disabled]="store.busy()"
                                    (click)="buyStall(i, piece)">
                                    <app-colosseum-piece [piece]="piece">
                                        <span class="price">
                                            {{ bought(i) ? t('story.colosseum.stall.bought') : t('story.colosseum.stall.price', { amount: fmt(price(piece)) }) }}
                                        </span>
                                    </app-colosseum-piece>
                                    <ng-container [ngTemplateOutlet]="missingTpl" [ngTemplateOutletContext]="{ short }" />
                                </button>
                            }
                            @for (stack of run.stallStacks(); track stack.item; let i = $index) {
                                @let short = stackBought(i) ? 0 : missing(stackCost(stack.item));
                                @if (!stackBought(i)) {
                                    <ng-container [ngTemplateOutlet]="pouchSlotsTpl" [ngTemplateOutletContext]="{ item: stack.item }" />
                                }
                                <button type="button"
                                    libGameBtn variant="card"
                                    [class.unaffordable]="short > 0"
                                    [attr.aria-disabled]="short > 0 || stackBought(i) || stackBlocked(stack.item) || null"
                                    [attr.aria-pressed]="stackBought(i)"
                                    [attr.data-testid]="'colosseum-stall-stack-' + i"
                                    [disabled]="store.busy()"
                                    (click)="buyStack(i, stack.item)">
                                    <ng-container [ngTemplateOutlet]="stackTpl" [ngTemplateOutletContext]="{ stack, label: t('story.colosseum.stall.stack', { n: stack.count, item: itemName(stack.item) }) }" />
                                    <span class="price">
                                        {{ stackBought(i) ? t('story.colosseum.stall.bought') : t('story.colosseum.stall.price', { amount: fmt(stackCost(stack.item)) }) }}
                                    </span>
                                    <ng-container [ngTemplateOutlet]="missingTpl" [ngTemplateOutletContext]="{ short }" />
                                </button>
                            }
                        </div>
                        <ng-container [ngTemplateOutlet]="pouchTpl" />
                    }
                }
            </div>
            @if (sheet()) {
                <app-move-preview />
            }
        </app-pmd-scroll-shell>

        <ng-template #sideTpl let-title="title" let-groups="groups" let-count="count" let-side="side">
            <section class="side" [attr.data-testid]="'colosseum-scout-' + side">
                <h3 class="side-head">
                    <span class="badge" [class]="'badge ' + side">{{ title }}</span>
                    <span class="count">{{ fighters(count) }}</span>
                </h3>
                @for (g of groups; track g.species) {
                    <div class="group" [attr.data-species]="g.species">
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
                        <ul class="moves" data-move-list [attr.aria-label]="t('story.colosseum.picker.moves', { species: g.species })">
                            @for (move of g.moves; track move) {
                                <li>
                                    <button type="button"
                                        libGameBtn variant="secondary"
                                        class="move"
                                        lang="en"
                                        [attr.data-move]="move"
                                        [appMovePreview]="move">
                                        {{ move }}
                                    </button>
                                </li>
                            }
                        </ul>
                    </div>
                }
            </section>
        </ng-template>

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

        <!-- A token's card body: its icon, the stack, and what it does. -->
        <ng-template #stackTpl let-stack="stack" let-label="label">
            <span class="stack-row">
                <app-item-icon class="icon" [itemId]="stack.item" />
                <span class="stack-name">{{ label }}</span>
            </span>
            <span class="stack-text">{{ itemText(stack.item) }}</span>
        </ng-template>

        <!-- How far short the purse is of a stall card's price. -->
        <ng-template #missingTpl let-short="short">
            @if (short > 0) {
                <span class="missing" data-testid="colosseum-stall-missing">{{ t('story.colosseum.stall.missing', { amount: fmt(short) }) }}</span>
            }
        </ng-template>

        <!-- The run's pouch, as it stands. -->
        <ng-template #pouchTpl>
            <p class="note pouch-line" data-testid="colosseum-pouch">
                {{ pouchLine() }}
            </p>
        </ng-template>

        <!-- A full pouch takes a fifth kind only in place of a stack. -->
        <ng-template #pouchSlotsTpl let-item="item">
            @if (needsSwap(item)) {
                <p class="note">{{ t('story.colosseum.items.replace') }}</p>
                <div class="slots" role="group" [attr.aria-label]="t('story.colosseum.items.replace')">
                    @for (s of run.pouch(); track s.item; let i = $index) {
                        <button type="button"
                            libGameBtn variant="secondary"
                            [attr.aria-pressed]="replaceStack() === i"
                            [attr.data-testid]="'colosseum-pouch-slot-' + i"
                            (click)="replaceStack.set(i)">
                            {{ t('story.colosseum.items.stackLine', { n: s.count, item: itemName(s.item) }) }}
                        </button>
                    }
                </div>
            }
        </ng-template>

        <!-- Outside the scroll, so a refusal is on screen wherever the list
             stands. The HUD's live region speaks it. -->
        <div class="foot">
            @if (refusalText(); as refusal) {
                <p class="refusal" data-testid="colosseum-refusal">{{ refusal }}</p>
            }
            @switch (phaseKey()) {
                @case ('start') {
                    @if (run.gateOpen() && canPay()) {
                        <button type="button"
                            #primary
                            libGameBtn
                            data-testid="colosseum-start"
                            [disabled]="store.busy()"
                            (click)="start()">
                            {{ t('story.colosseum.start.go', { fee: fmt(rules.entryFee) }) }}
                        </button>
                    }
                }
                @case ('place') {
                    @if (scout()) {
                        <div class="actions">
                            <button type="button"
                                #primary
                                libGameBtn
                                data-testid="colosseum-to-sand"
                                [disabled]="store.busy()"
                                (click)="toSand()">
                                {{ t('story.colosseum.place.toSand') }}
                            </button>
                            @if (purse() > 0) {
                                <button type="button"
                                    #cashOutButton
                                    libGameBtn variant="secondary"
                                    data-testid="colosseum-cashout"
                                    aria-haspopup="dialog"
                                    [disabled]="store.busy()"
                                    (click)="cashOut(cashOutButton)">
                                    {{ t('story.colosseum.cashoutAmount', { amount: fmt(purse()) }) }}
                                </button>
                            }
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
                font-size: max(var(--ui-text-floor, 0px), calc(13px * var(--ui-font-scale, 1)));
                line-height: 1.25;
            }
            .body-shell {
                flex: 1 1 auto;
                min-height: 0;
            }
            :host(.in-sheet) .body-shell {
                position: relative;
            }
            /* The card's 440 design px are wider than a phone. */
            :host(.in-sheet) app-move-preview {
                width: min(440px, 100%);
            }
            :host(.in-sheet) .actions .lib-game-btn {
                flex: 1 1 auto;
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
            .host-line {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 8px;
                padding-top: 10px;
                border-top: 2px solid rgba(255, 255, 255, 0.16);
            }
            .refusal {
                color: var(--pmd-warn, #ffb347);
            }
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
            .side {
                display: flex;
                flex-direction: column;
                gap: 6px;
                padding: 8px 10px;
                border: var(--hud-panel-border, 2px solid rgba(255, 255, 255, 0.28));
                border-radius: 6px;
            }
            .side-head {
                margin: 0;
                display: flex;
                align-items: center;
                gap: 12px;
                font-weight: normal;
                font-size: max(var(--ui-text-floor, 0px), calc(13px * var(--ui-font-scale, 1)));
                line-height: 1.25;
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
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: #c9d4e8;
            }
            .group {
                display: flex;
                flex-direction: column;
                gap: 2px;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
            }
            .types {
                display: flex;
                flex-wrap: wrap;
                gap: 6px;
                margin: 2px 0;
            }
            .moves {
                list-style: none;
                margin: 2px 0 0;
                padding: 0;
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
            }
            .move {
                padding: 3px 8px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }
            .price {
                color: var(--pmd-gold, #f8d030);
            }
            /* Out of the purse's reach: the card's content goes gray, but the
               line that says how much is missing keeps its full contrast, so
               the lib's dim (the whole button) is lifted here. */
            .lib-game-btn.unaffordable {
                opacity: 1;
            }
            .unaffordable > :not(.missing) {
                opacity: 0.7;
                filter: grayscale(1);
            }
            .missing {
                color: var(--pmd-warn, #ffb347);
            }
            .stack-row {
                display: flex;
                align-items: center;
                gap: 8px;
            }
            .icon {
                flex: none;
                width: 24px;
                height: 24px;
            }
            .stack-text {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: #c9d4e8;
            }
            .pouch-line {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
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
            .kit-line {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }
            .cap,
            .note.short {
                color: var(--pmd-warn, #ffb347);
            }
        `,
    ],
})
export class ColosseumPhasePanelComponent {
    /** The manual is up (the HUD opens it): this step's own How does this work? reads as expanded. */
    readonly manualOpen = input(false);
    /** Drawn in a sheet under a portrait phone's canvas (`colosseum-sheet.scss`), not in design space. */
    readonly sheet = input(false);
    /** Marowak's How does this work?, with the button focus returns to when the manual closes. */
    readonly howTo = output<HTMLElement>();

    protected readonly store = inject(ColosseumHudStore);
    protected readonly run = inject(ColosseumRunService);
    private readonly dialogs = inject(DialogService);
    private readonly trans = inject(TranslationService);
    protected readonly t = colosseumT(this.trans);

    protected readonly rules = BALANCE.colosseum;
    protected readonly receipt = this.run.receipt;
    /** What Cash out would pay. At 0 it is not offered: it would only lose the fee (Leave keeps the run). */
    protected readonly purse = computed(() => this.receipt()?.run.purse ?? 0);
    protected readonly replaceSlot = signal<number | null>(null);
    /** The pouch stack a fifth kind of token goes in place of, when the pouch is full. */
    protected readonly replaceStack = signal<number | null>(null);
    private readonly primary = viewChild<ElementRef<HTMLElement>>('primary');

    protected readonly phaseKey = computed(() => {
        if (this.run.refusal() === 'corrupt') return 'corrupt';
        const book = this.run.book();
        if (book === 'loading') return 'loading';
        if (book === 'closed') return 'closed';
        const phase = this.run.phase();
        // A sealed bout shows its scouting until the scene takes the stage
        // for it, so the start panel never flashes between Start and the bell.
        if (phase === 'place' || phase === 'bout') return 'place';
        if (phase === 'spoils' || phase === 'stall') return phase;
        return 'start';
    });

    protected readonly bodyLabel = computed(() => {
        switch (this.phaseKey()) {
            case 'place':
                return this.t('story.colosseum.panel.scrollSides');
            case 'spoils':
                return this.t('story.colosseum.spoils.title');
            case 'stall':
                return this.t('story.colosseum.stall.title');
            default:
                return this.t('story.colosseum.start.title');
        }
    });

    /** "Bout 3 of 6", or the Final. */
    protected readonly boutName = computed(() => {
        const bout = this.receipt()?.run.bout ?? 0;
        return bout >= FINAL_BOUT
            ? this.t('story.colosseum.title.finale')
            : this.t('story.colosseum.bout.of', { n: bout + 1, total: FINAL_BOUT + 1 });
    });

    protected readonly prizeLine = computed(() => {
        const bout = this.receipt()?.run.bout ?? 0;
        const amount = this.fmt(prizeFor(bout));
        return bout >= FINAL_BOUT ? this.t('story.colosseum.place.prizeFinal', { amount }) : this.t('story.colosseum.place.prize', { amount });
    });

    protected readonly scout = computed(() => {
        const m = this.run.nextMatchup();
        if (!m) return null;
        return { army: scoutSide(m.red), opponent: scoutSide(m.blue), armyCount: m.red.length, opponentCount: m.blue.length };
    });

    /** Carried Poké covers the entry fee. */
    protected readonly canPay = computed(() => this.run.money() >= this.rules.entryFee);

    // ─── The kit ──────────────────────────────────────────────────────────

    protected readonly kitFull = computed(() => (this.receipt()?.run.kit.length ?? 0) >= this.rules.kitSlots);
    /** A full kit needs a slot to replace before a piece can be taken. */
    protected readonly blockedPick = computed(() => this.kitFull() && this.replaceSlot() === null);
    private readonly kitLines = computed(() => {
        const r = this.receipt();
        const m = this.run.nextMatchup();
        return r && m ? kitTotalLines(r.run.kit, m, 'red') : [];
    });
    protected readonly kitTotals = computed(() =>
        this.kitLines().map(line => this.t(`story.colosseum.affix.${line.key}`, kitLineParams(line))),
    );
    protected readonly kitCapped = computed(() => kitHitsCap(this.kitLines()));
    /** Who the kit's reinforcements bring this bout, or how many the side cap stops (#7349). */
    protected readonly reinforceLine = computed(() => {
        const r = this.receipt();
        const m = this.run.nextMatchup();
        const note = r && m ? reinforceNote(r.run.kit, m, 'red') : null;
        return note ? { text: this.t(note.key, note.params), short: note.short } : null;
    });
    protected readonly capNote = this.t('story.colosseum.kit.cap', {
        cap: pct(BALANCE.colosseum.kitStatCapPct),
        regenCap: pct(BALANCE.colosseum.kitRegenCapPct),
    });

    /** How the last run ended and what it paid, once it has paid out. */
    protected readonly lastRun = computed(() => {
        const r = this.receipt();
        if (!r?.paid || !r.run.endReason) return null;
        return this.t(`story.colosseum.end.${r.run.endReason}`, { amount: this.fmt(r.run.payout ?? 0) });
    });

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

    protected fighters(n: number): string {
        return n === 1 ? this.t('story.colosseum.scout.fighterOne') : this.t('story.colosseum.scout.fighters', { n });
    }

    protected pieceSummary(piece: KitPiece): string {
        // A templated piece is called by its item name (Focus Sash, TM Surf).
        if (piece.name) return this.t(piece.name, piece.params ?? {});
        return affixLines(piece.affixes)
            .map(line => this.t(`story.colosseum.affix.${line.key}`, kitLineParams(line)))
            .join(', ');
    }

    protected price(piece: KitPiece): number {
        return stallPrice(piece.rarity) ?? 0;
    }

    /** How much more than the purse holds something at `price` costs; 0 when the purse covers it. */
    protected missing(price: number): number {
        return Math.max(0, price - (this.receipt()?.run.purse ?? 0));
    }

    protected bought(i: number): boolean {
        return this.receipt()?.stallBought.includes(i) ?? false;
    }

    // ─── Seeds and orbs (§4.1, §4.3) ──────────────────────────────────────

    /** The pouch as it stands: "Pouch: Blast Seed ×2, Slumber Orb ×1", or empty. */
    protected readonly pouchLine = computed(() => {
        const pouch = this.run.pouch();
        if (pouch.length === 0) return this.t('story.colosseum.items.pouchEmpty', { slots: this.rules.pouchSlots });
        const list = pouch.map(s => this.t('story.colosseum.items.stackLine', { n: s.count, item: this.itemName(s.item) })).join(', ');
        return this.t('story.colosseum.items.pouch', { list, n: pouch.length, slots: this.rules.pouchSlots });
    });

    protected itemName(item: ConsumableId): string {
        return this.t(COLOSSEUM_CONSUMABLES[item].name);
    }

    protected itemText(item: ConsumableId): string {
        const def = COLOSSEUM_CONSUMABLES[item];
        return this.t(def.text, def.params);
    }

    /** A full pouch without this token: a stack must be picked to replace. */
    protected needsSwap(item: ConsumableId): boolean {
        return pouchNeedsSwap(this.run.pouch(), item);
    }

    protected stackBlocked(item: ConsumableId): boolean {
        return this.needsSwap(item) && this.replaceStack() === null;
    }

    protected stackCost(item: ConsumableId): number {
        return stackPrice(item);
    }

    protected stackBought(i: number): boolean {
        return this.bought(this.rules.stallPieces + i);
    }

    protected async takePouch(item: ConsumableStack['item']): Promise<void> {
        if (this.stackBlocked(item)) return;
        const replace = this.needsSwap(item) ? (this.replaceStack() ?? undefined) : undefined;
        await this.store.run(a => a.spoilsPouch(replace));
        this.replaceStack.set(null);
    }

    /** As `buyStall`: a press the purse cannot cover goes through, to be refused out loud. */
    protected async buyStack(i: number, item: ConsumableId): Promise<void> {
        if (this.stackBought(i) || (this.stackBlocked(item) && this.missing(this.stackCost(item)) === 0)) return;
        const replace = this.needsSwap(item) ? (this.replaceStack() ?? undefined) : undefined;
        await this.store.run(a => a.buyStallStack(i, replace));
        this.replaceStack.set(null);
    }

    protected async start(): Promise<void> {
        await this.store.run(a => a.start());
    }

    protected async toSand(): Promise<void> {
        await this.store.run(a => a.toSand());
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

    /** A press the purse cannot cover goes through: the run refuses it, and the footer says so. */
    protected async buyStall(i: number, piece: KitPiece): Promise<void> {
        if (this.bought(i) || (this.blockedPick() && this.missing(this.price(piece)) === 0)) return;
        const replace = this.kitFull() ? (this.replaceSlot() ?? undefined) : undefined;
        await this.store.run(a => a.buyStall(i, replace));
        this.replaceSlot.set(null);
    }

    protected async leaveStall(): Promise<void> {
        await this.store.run(a => a.leaveStall());
    }

    /**
     * Cash out ends the run, so it asks first, naming what it pays (doc 64
     * polish, finding 6). A no leaves the run as it was, with focus back on
     * the button that asked.
     */
    protected async cashOut(button: HTMLElement): Promise<void> {
        const asked = this.receipt();
        const yes = await this.dialogs.confirm({
            title: this.t('story.colosseum.cashoutConfirm.title'),
            body: this.t('story.colosseum.cashoutConfirm.body', { amount: this.fmt(this.purse()) }),
            confirmLabel: this.t('story.colosseum.cashoutConfirm.confirm'),
            cancelLabel: this.t('story.colosseum.cashoutConfirm.cancel'),
            defaultTo: 'cancel',
        });
        if (!yes) {
            // The dialog hands focus back to whatever had it, which is not
            // the button where a tap or click never focuses one (Safari).
            if (button.isConnected && !this.dialogs.hasOpenDialogs()) button.focus({ preventScroll: true });
            return;
        }
        // The yes was to this run at this step, for this amount.
        const now = this.receipt();
        if (now?.id !== asked?.id || now?.rev !== asked?.rev) return;
        await this.store.run(a => a.cashOut());
    }
}
