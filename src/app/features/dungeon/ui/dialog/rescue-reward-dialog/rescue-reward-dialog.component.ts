import {
    ChangeDetectionStrategy,
    Component,
    Injector,
    afterNextRender,
    computed,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { TranslationService } from '@singularity/ngx-utils';
import type { RescueThanksGift } from '@singularity/pmd-contracts';
import type { RescueThanksSendOutcome } from '../../../lib/rescue-thanks/rescue-thanks-outcome';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdIconGridDirective } from '../../../../../shared/components/cursor-list/pmd-icon-grid.directive';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { describeItem } from '../../../../../shared/config/item-registry';
import { bagTmFacts } from '../../../../../shared/components/bag-row/bag-row-label';
import { MoveBoxComponent } from '../../../../../shared/components/move-box/move-box.component';
import { hasItemIcon } from '../../../../../shared/lib/items/item-icon';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/** One item the rescued player can give: unstuck bag copies plus storage's. */
export interface RescueRewardOption {
    itemId: string;
    name: string;
    count: number;
    /** Of `count`, how many are in the bag and how many in storage. */
    bag?: number;
    storage?: number;
}

export interface RescueRewardData {
    /** The rescuer's pseudonym, when the server named them. */
    rescuerName: string | null;
    options: RescueRewardOption[];
    /** The purse, for the Poké choice. */
    money: number;
    /** The Persian Bank, which the Poké choice also draws on (purse first). */
    bank?: number;
    /**
     * The item the SOS offered, by name, which already went to the rescuer
     * with the rescue; null when the SOS offered nothing.
     */
    offered?: string | null;
    /** The account is restricted: with nothing to pick, the dialog says a gift cannot be sent. */
    restricted?: boolean;
    /** The server's cap on a Poké thank-you (`RESCUE_THANKS_POKE_CAP`). */
    pokeCap: number;
    /** Send the gift; the dialog only shows what came back. */
    send(gift: RescueThanksGift): Promise<RescueThanksSendOutcome>;
}

/** `sent` once the server took the gift; `skipped` for every other close. */
export type RescueRewardResult = 'sent' | 'skipped';

/** The Poké cell's key. No item id has a colon in it. */
const POKE = 'poke:';

const POKE_ITEM_ID = 'poke_money';

interface GiftCell {
    key: string;
    itemId: string;
    name: string;
    count: number;
    bag?: number;
    storage?: number;
}

/** Messages the status line can show, by what the send came back with. */
const OUTCOME_KEYS = {
    'already-thanked': 'story.rescue.thanks.refused.already-thanked',
    'bad-gift': 'story.rescue.thanks.refused.bad-gift',
    'not-rescued': 'story.rescue.thanks.refused.not-rescued',
    'not-your-job': 'story.rescue.thanks.refused.not-your-job',
    frozen: 'story.rescue.thanks.restricted',
    unavailable: 'story.rescue.thanks.unavailable',
    'not-owned': 'story.rescue.thanks.not-owned',
} as const;

/**
 * The rescue thank-you picker (#2027; owner decision 2026-10-13): once an
 * SOS is answered, the rescued player picks ONE item from their bag or
 * storage, or an amount of Poké (purse, then bank) up to the server cap,
 * and sends it to the rescuer — or skips. An item offered on the SOS
 * itself (owner 2026-12-02, `RescueOfferEscrowService`) already went to
 * the rescuer with the rescue: the dialog says so, and this is one more
 * gift. With nothing anywhere to give it is a sentence and one button.
 *
 * ## The pick is an icon grid
 *
 * The same primitive the partner pick and Kecleon's shelves use (doc 29
 * §6c): the @angular/aria grid owns the arrows, the roving tabindex and the
 * single tab stop, and PmdIconGridDirective adds the measured window and the
 * page turn. The d-pad arrives as those arrow keys (DialogService forwards
 * them to any role=grid), and A clicks the focused cell. Every cell's
 * accessible name says what it is and how many there are; aria-pressed
 * carries the choice the gold border only shows.
 *
 * ## Two steps, on purpose
 *
 * Pressing a cell CHOOSES it and moves focus on — to the Send button, which
 * then names the gift, or for Poké to the amount field first. The gift
 * leaves the bag or purse, so one Enter on the wrong cell must not be the
 * decision, and the button naming the gift is where a screen reader hears
 * it read back before it is sent.
 *
 * ## Nothing is taken here
 *
 * The dialog sends through data.send and shows the answer in its status
 * line (a polite live region). RescueThanksService takes the gift only
 * after the server accepted it; on a refusal the dialog says so and the
 * gift is still where it was. A bad gift (or one no longer owned) keeps the
 * picker open for another choice; every other answer ends it with a Done
 * button that takes focus, and closing hands focus back to whatever opened
 * the dialog (the CDK's restore).
 */
@Component({
    selector: 'app-rescue-reward-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, MoveBoxComponent, 
        PmdDialogFrameComponent,
        PmdCursorRailComponent,
        PmdIconGridDirective,
        Grid,
        GridRow,
        GridCell,
        GridCellWidget,
        ItemIconComponent,
    ],
    template: `
        <app-pmd-dialog-frame [title]="t('story.rescue.thanks.title')" [subtitle]="subtitle" scroll="none">
            @if (data.offered) {
            <p class="offered" role="note">{{ t('story.rescue.thanks.offer-sent', { item: data.offered }) }}</p>
            }
            <!-- Hidden rather than inside an if block: the icon grid reads its
                 required input during the first render of the footer. -->
            <div class="pane" [hidden]="cells.length === 0">
                <ul
                    class="grid"
                    ngGrid
                    focusMode="roving"
                    rowWrap="nowrap"
                    colWrap="continuous"
                    #grid="appPmdIconGrid"
                    [appPmdIconGrid]="cells"
                    [ariaLabel]="t('story.rescue.thanks.choices')">
                    @for (row of grid.rows(); track row.index) {
                    <li class="grid-row" ngGridRow [rowIndex]="row.index">
                        @for (slot of row.cells; track slot.item.key) {
                        @let cell = slot.item;
                        <span class="cell" ngGridCell [colIndex]="slot.column">
                            <button
                                type="button"
                                class="icon"
                                ngGridCellWidget
                                [class.pmd-cursor-active]="slot.active"
                                [class.selected]="chosen() === cell.key"
                                [attr.aria-pressed]="chosen() === cell.key"
                                [attr.aria-label]="cellLabel(cell)"
                                [attr.aria-disabled]="phase() === 'choosing' ? null : 'true'"
                                (pointerenter)="grid.hover($event, slot.index)"
                                (focus)="grid.pointTo(slot.index)"
                                (click)="choose(cell)">
                                @if (showsIcon(cell.itemId)) {
                                <app-item-icon class="art" [itemId]="cell.itemId" (failed)="iconFailed(cell.itemId)" />
                                } @else {
                                <span class="art glyph" aria-hidden="true">?</span>
                                }
                                @if (cell.key !== poke) {
                                <span class="count" aria-hidden="true">×{{ cell.count }}</span>
                                }
                            </button>
                        </span>
                        }
                    </li>
                    }
                </ul>
                <app-pmd-cursor-rail [list]="grid" />
            </div>
            @if (cells.length === 0) {
            <!-- Nothing anywhere to give (owner 2026-12-02): a kind sentence
                 and ONE button, never an empty picker. -->
            <p class="nothing" role="note">{{ nothingText }}</p>
            }

            <!-- ONE footer element, outside every control-flow block: content
                 inside an if block cannot reach the frame's footer slot. -->
            <div class="footer" pmdDialogFooter data-pmd-foot-line>
                <div class="info" [class.moves]="offersTm">
                    <p>{{ infoText() }}</p>
                    @if (cursorMove(); as move) {
                    <app-move-box size="compact" [move]="move" [whole]="true" />
                    }
                </div>

                @if (chosen() === poke && phase() === 'choosing') {
                <label class="amount">
                    <span>{{ t('story.rescue.thanks.amount-label', { max: maxPokeText }) }}</span>
                    <input
                        #amountInput
                        type="number"
                        inputmode="numeric"
                        min="1"
                        [max]="maxPoke"
                        step="1"
                        [value]="amount()"
                        [attr.aria-invalid]="amountValid() ? null : 'true'"
                        (input)="setAmount($event)"
                        (keydown.enter)="send()" />
                </label>
                }

                <p class="status" role="status">{{ status() }}</p>

                <div class="actions">
                    @if (phase() === 'done') {
                    <button #doneButton type="button" libGameBtn (click)="close()">
                        {{ t('story.rescue.thanks.done') }}
                    </button>
                    } @else if (cells.length === 0) {
                    <button type="button" libGameBtn class="nothing-ok" cdkFocusInitial (click)="skip()">
                        {{ t('story.rescue.thanks.nothing-ok') }}
                    </button>
                    } @else {
                    <!-- aria-disabled, never [disabled]: the button stays a
                         stop in the walk, so whoever reaches it first hears
                         what to do, and pressing it hands them back to the
                         grid. -->
                    <button
                        #sendButton
                        type="button"
                        libGameBtn class="send"
                        [class.blocked]="!canSend()"
                        [attr.aria-disabled]="canSend() ? null : 'true'"
                        (click)="send()">
                        {{ sendLabel() }}
                    </button>
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="skip"
                        [attr.aria-disabled]="phase() === 'sending' ? 'true' : null"
                        (click)="skip()">
                        {{ t('story.rescue.thanks.skip') }}
                    </button>
                    }
                </div>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 440px;
                max-height: calc(min(86dvh, var(--pmd-dialog-room-h, 86dvh)) * var(--ui-dialog-zoom-inv, 0.3333));
                --pmd-icon-cell: var(--ui-icon-grid-min, 44px);
                --pmd-icon-gap: var(--ui-space-2, 4px);
            }

            /* The grid's box, stated here rather than on the panel: a
               measured window cannot be derived from the cells it measures
               (doc 29 §3.6), and a definite pane keeps this modal the size
               of the choice. The dvh cap is the landscape-phone half. */
            .pane {
                display: flex;
                flex-direction: column;
                height: calc(150px * var(--ui-font-scale, 1));
                max-height: calc(36dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            /* No flex or overflow: the directive host-binds them. */
            .grid {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                row-gap: var(--pmd-icon-gap);
            }

            .grid-row {
                display: flex;
                flex-wrap: nowrap;
                column-gap: var(--pmd-icon-gap);
                flex: 0 0 auto;
                /* Centred once the cells stopped growing (appPmdIconGrid). */
                margin-inline-start: var(--pmd-icon-inset, 0);
            }

            /* A box the grid sizes, counted off its minimum. Padding 0: the
               cell delegates its tab stop and the ring belongs to the button. */
            .cell {
                display: block;
                flex: 0 0 auto;
                box-sizing: border-box;
                /* At least the minimum, and the row shared out once measured
                   (--pmd-icon-fill, appPmdIconGrid): the column count is taken
                   off min-width, so the filled width cannot feed back into it. */
                min-width: var(--pmd-icon-cell);
                width: var(--pmd-icon-fill, var(--pmd-icon-cell));
                height: var(--pmd-icon-fill, var(--pmd-icon-cell));
                padding: 0;
            }

            .pane[hidden] {
                display: none;
            }

            .offered,
            .nothing {
                margin: 0 0 8px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
            }

            .offered {
                color: var(--pmd-ok);
            }

            /* 44 authored px against the 24 CSS-px minimum of 2.5.8. */
            .icon {
                position: relative;
                display: flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                width: 100%;
                height: 100%;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                color: white;
                font-family: inherit;
                cursor: pointer;
            }

            .icon:hover {
                background: rgba(255, 255, 255, 0.18);
            }

            .icon.pmd-cursor-active {
                background: rgba(128, 216, 255, 0.22);
                border-color: rgba(128, 216, 255, 0.65);
            }

            /* After the cursor rule, so a cell that is both reads as chosen;
               the Send button says it in words. */
            .icon.selected {
                border: 2px solid var(--pmd-gold-bright);
                background: rgba(255, 213, 79, 0.16);
            }

            .art {
                width: 100%;
                height: 100%;
                object-fit: contain;
            }

            .art.glyph {
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .count {
                position: absolute;
                right: 2px;
                bottom: 1px;
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
                line-height: 1;
                text-shadow: 0 0 2px black;
            }

            .footer {
                display: flex;
                flex-direction: column;
            }

            .info,
            .status {
                margin: 6px 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
            }

            .info {
                min-height: calc(2 * 1.35 * 11px * var(--ui-font-scale, 1));
                opacity: 0.85;
            }

            .info > p {
                margin: 0;
            }

            /* With a TM among the gifts, the lines its description and its
               move take, so the grid never moves under the pointer. */
            .info.moves {
                min-height: calc(6 * 1.35em);
            }

            .status {
                color: var(--pmd-info);
            }

            .status:empty {
                display: none;
            }

            .amount {
                display: flex;
                align-items: center;
                gap: 8px;
                margin-top: 6px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .amount input {
                width: 7em;
                font: inherit;
                padding: var(--lib-game-ring-clearance);
            }

            .amount input[aria-invalid='true'] {
                outline: 2px solid var(--pmd-warn);
            }

            .actions {
                display: flex;
                justify-content: flex-end;
                gap: 8px;
                margin-top: 8px;
            }

            .actions .lib-game-btn {
                padding: 8px 14px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .send.blocked {
                opacity: 0.6;
                cursor: default;
            }
        `,
    ],
})
export class RescueRewardDialogComponent {
    private readonly dialogRef = inject<DialogRef<RescueRewardResult>>(DialogRef);
    protected readonly data = inject<RescueRewardData>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);
    private readonly injector = inject(Injector);

    private readonly grid = viewChild<PmdIconGridDirective<GiftCell>>('grid');
    private readonly sendButton = viewChild<ElementRef<HTMLButtonElement>>('sendButton');
    private readonly doneButton = viewChild<ElementRef<HTMLButtonElement>>('doneButton');
    private readonly amountInput = viewChild<ElementRef<HTMLInputElement>>('amountInput');

    protected readonly poke = POKE;
    /** Purse and bank together; the send takes the purse first. */
    private readonly pokeHeld = Math.max(0, Math.floor(this.data.money)) + Math.max(0, Math.floor(this.data.bank ?? 0));
    protected readonly maxPoke = Math.max(0, Math.min(this.data.pokeCap, this.pokeHeld));
    protected readonly maxPokeText = String(this.maxPoke);

    protected readonly subtitle = this.data.rescuerName
        ? this.t('story.rescue.thanks.subtitle-named', { name: this.data.rescuerName })
        : this.t('story.rescue.thanks.subtitle');

    /** Poké first (when there is any to give), then the bag in its own order. */
    protected readonly cells: GiftCell[] = [
        ...(this.maxPoke >= 1
            ? [{ key: POKE, itemId: POKE_ITEM_ID, name: this.t('story.rescue.thanks.poke-cell'), count: this.pokeHeld }]
            : []),
        ...this.data.options.map(option => ({ key: option.itemId, ...option })),
    ];

    /** What the dialog says when there is nothing anywhere to give. */
    protected readonly nothingText = this.data.restricted
        ? this.t('story.rescue.thanks.restricted')
        : this.data.offered
          ? this.t('story.rescue.thanks.nothing-offered', { item: this.data.offered })
          : this.t('story.rescue.thanks.nothing');

    protected readonly chosen = signal<string | null>(null);
    protected readonly amount = signal(Math.min(this.maxPoke, 100));
    protected readonly phase = signal<'choosing' | 'sending' | 'done'>('choosing');
    protected readonly status = signal('');
    private readonly brokenIcons = signal<ReadonlySet<string>>(new Set());

    protected readonly amountValid = computed(() => {
        const amount = this.amount();
        return Number.isInteger(amount) && amount >= 1 && amount <= this.maxPoke;
    });

    protected readonly canSend = computed(() => {
        if (this.phase() !== 'choosing') return false;
        const chosen = this.chosen();
        if (!chosen) return false;
        return chosen !== POKE || this.amountValid();
    });

    protected readonly sendLabel = computed(() => {
        if (this.phase() === 'sending') return this.t('story.rescue.thanks.sending');
        const cell = this.chosenCell();
        if (!cell) return this.t('story.rescue.thanks.prompt');
        return cell.key === POKE
            ? this.t('story.rescue.thanks.send-poke', { amount: String(this.amount()) })
            : this.t('story.rescue.thanks.send-item', { item: cell.name });
    });

    /** The gift the CURSOR is on, or null with nothing to give. */
    private readonly cursorCell = computed<GiftCell | null>(
        () => this.cells[Math.min(this.grid()?.cursor() ?? 0, this.cells.length - 1)] ?? null,
    );

    /** Whether any gift is a TM: the info then keeps the height of one. */
    protected readonly offersTm = this.cells.some(cell => bagTmFacts(cell.itemId) !== null);

    /** The move a TM under the cursor teaches, or null for anything else. */
    protected readonly cursorMove = computed(() => bagTmFacts(this.cursorCell()?.itemId ?? '')?.move ?? null);

    /** What the cursor is on, so arrowing through the gifts reads them out. */
    protected readonly infoText = computed(() => {
        const cell = this.cursorCell();
        if (!cell) return '';
        return cell.key === POKE
            ? this.t('story.rescue.thanks.poke-info', { max: String(this.maxPoke) })
            : describeItem(cell.itemId);
    });

    private readonly chosenCell = computed(() => this.cells.find(cell => cell.key === this.chosen()) ?? null);

    protected cellLabel(cell: GiftCell): string {
        return cell.key === POKE
            ? this.t('story.rescue.thanks.poke-label', {
                  money: String(Math.max(0, Math.floor(this.data.money))),
                  bank: String(Math.max(0, Math.floor(this.data.bank ?? 0))),
              })
            : this.t('story.rescue.thanks.item-label', {
                  item: cell.name,
                  bag: String(cell.bag ?? cell.count),
                  storage: String(cell.storage ?? 0),
              });
    }

    protected showsIcon(itemId: string): boolean {
        return hasItemIcon(itemId) && !this.brokenIcons().has(itemId);
    }

    protected iconFailed(itemId: string): void {
        this.brokenIcons.update(set => new Set(set).add(itemId));
    }

    /** Choose a cell and move focus on to what comes next. */
    protected choose(cell: GiftCell): void {
        if (this.phase() !== 'choosing') return;
        this.chosen.set(cell.key);
        this.status.set('');
        afterNextRender(
            () => {
                const amount = this.amountInput()?.nativeElement;
                if (cell.key === POKE && amount) {
                    amount.focus();
                    amount.select();
                    return;
                }
                this.sendButton()?.nativeElement.focus();
            },
            { injector: this.injector },
        );
    }

    protected setAmount(event: Event): void {
        const value = Number((event.target as HTMLInputElement).value);
        this.amount.set(Number.isFinite(value) ? Math.floor(value) : 0);
        this.status.set(this.amountValid() ? '' : this.t('story.rescue.thanks.amount-invalid', { max: String(this.maxPoke) }));
    }

    protected async send(): Promise<void> {
        if (this.phase() !== 'choosing') return;
        const cell = this.chosenCell();
        if (!cell) {
            // Nothing chosen yet: back to the gifts rather than a dead press
            this.grid()?.focusCursor();
            return;
        }
        if (!this.canSend()) {
            this.amountInput()?.nativeElement.focus();
            return;
        }
        const gift: RescueThanksGift =
            cell.key === POKE ? { kind: 'poke', amount: this.amount() } : { kind: 'item', itemId: cell.itemId };
        this.phase.set('sending');
        this.status.set(this.t('story.rescue.thanks.sending'));
        const outcome = await this.data.send(gift);
        if (outcome.kind === 'sent') {
            this.finish(this.t('story.rescue.thanks.sent', { gift: this.giftName(gift, cell) }), 'sent');
            return;
        }
        const message = this.t(OUTCOME_KEYS[outcome.kind === 'refused' ? outcome.code : outcome.kind]);
        if (outcome.kind === 'not-owned' || (outcome.kind === 'refused' && outcome.code === 'bad-gift')) {
            // The gift is still theirs and another may go: back to the grid
            this.phase.set('choosing');
            this.chosen.set(null);
            this.status.set(message);
            afterNextRender(() => this.grid()?.focusCursor(), { injector: this.injector });
            return;
        }
        this.finish(message, 'skipped');
    }

    protected skip(): void {
        if (this.phase() === 'sending') return;
        this.dialogRef.close('skipped');
    }

    protected close(): void {
        this.dialogRef.close(this.result);
    }

    private result: RescueRewardResult = 'skipped';

    private finish(message: string, result: RescueRewardResult): void {
        this.result = result;
        this.phase.set('done');
        this.status.set(message);
        afterNextRender(() => this.doneButton()?.nativeElement.focus(), { injector: this.injector });
    }

    private giftName(gift: RescueThanksGift, cell: GiftCell): string {
        return gift.kind === 'poke' ? this.t('story.rescue.thanks.poke', { amount: String(gift.amount) }) : cell.name;
    }

    /** Missing keys render AS the key (doc 14 §3) rather than as blank UI. */
    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
