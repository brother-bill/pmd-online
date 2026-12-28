import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    Injector,
    afterNextRender,
    computed,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGameButtonDirective, LibGameStepperComponent, type LibGameStepperValueText } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { PAGE_LANGUAGE } from '../../../../../core/services/i18n/page-language';
import { storageAfter, type RestockItem, type RestockMoves } from '../../../../../core/services/save/pit-restock';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdIconGridDirective } from '../../../../../shared/components/cursor-list/pmd-icon-grid.directive';
import { PmdPagerDirective } from '../../../../../shared/components/cursor-list/pmd-pager.directive';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent, type PmdTab } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { PmdHoverDetailDirective, type PmdHoverDetail } from '../../../../../shared/components/hover-detail/pmd-hover-detail.directive';
import { PmdPointerMediaService } from '../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { PmdItemShelfComponent, type ItemShelfDetail } from '../../../../../shared/components/item-icon/item-shelf.component';
import { PmdItemTileComponent } from '../../../../../shared/components/item-icon/item-tile.component';
import { ITEM_TILE_HEIGHT, ITEM_TILE_SHORT_HEIGHT } from '../../../../../shared/components/item-icon/item-tile-fit';
import { PmdItemTileFitDirective } from '../../../../../shared/components/item-icon/item-tile-fit.directive';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { describeItem, isEggItem } from '../../../../../shared/config/item-registry';
import { bagLimitNote, stackNote } from '../../../../../shared/lib/items/bag-limit-note';
import { hasItemIcon } from '../../../../../shared/lib/items/item-icon';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { isStackable, slotsUsed } from '../../../../../shared/lib/items/item-stacking';
import {
    matchesStorageKind,
    poolUsage,
    STORAGE_COUNTER_KEYS,
    STORAGE_POOLS,
    storagePoolFor,
    type StorageKind,
} from '../../../../../shared/lib/items/storage-pools';
import { MoveWaitLineComponent } from '../../../../multiplayer/ui/move-wait-line.component';
import { layRestock, NO_MOVES, refillRoom, restockFits, storeRoom, takeRoom, type PitRestockSheet } from '../../../lib/pit-restock';

const copies = (items: readonly RestockItem[]): number => items.reduce((sum, { qty }) => sum + qty, 0);
const qtyOf = (items: readonly RestockItem[], itemId: string): number => items.find(item => item.itemId === itemId)?.qty ?? 0;

/** The two sides, as town storage's: her shelf, to take from, and the run's bag, to store from. */
type Side = 'take' | 'store';

/** One item of the side that is up, as the shelf draws it. */
interface RestockRow {
    readonly itemId: string;
    readonly name: string;
    /** Copies in storage. */
    readonly stored: number;
    /** Copies in the run bag, loose and stuck. */
    readonly held: number;
    /** Those of `held` that are stuck to it. */
    readonly stuck: number;
    /** Copies picked to go this side's way. */
    readonly picked: number;
    /** Copies picked to go either way: an item goes one. */
    readonly taking: number;
    readonly storing: number;
    /** Copies on this side that could go: storage's, or the loose ones she takes. */
    readonly available: number;
    /** The most of them that may go beside the other picks. */
    readonly room: number;
}

/**
 * Kangaskhan's restock in the Pit (doc 104 §6), both ways like her counter in
 * town and in its words: a side for what is in storage, to take from, and one
 * for the run's bag, to store from, on the shelf and pane every item counter
 * shares (`PmdItemShelfComponent`). Here nothing moves by itself. The player
 * picks how many of each, on both sides, and one press of the button at the
 * foot closes the dialog with every pick.
 *
 * Taking fills an item back up to the one stack a new run sets out with, and
 * storing has no limit but storage's (owner 2026-12-25). Each item to take says
 * how far it fills, and with the plus off the pane says why.
 *
 * What is stored frees slots for what is taken, and what is taken makes room
 * for what is stored, so the foot counts both as they will be. A pick taken
 * back can leave too little room for the others: they stand, the foot says
 * what is over, and nothing can be confirmed until it fits.
 *
 * It draws the sheet it was opened with and touches nothing:
 * `PitRestockCounter` moves the items. Closing any other way (the frame's X,
 * Escape, B) answers nothing, and the restock is still there.
 *
 * A press on a tile puts focus in the pane: on How many, or on the one button
 * for a single copy. Enter there goes back to the tile. F / Y on a tile picks
 * as many as fit, or none again.
 */
@Component({
    selector: 'app-pit-restock-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        Grid,
        GridCell,
        GridCellWidget,
        GridRow,
        ItemIconComponent,
        LibGameButtonDirective,
        LibGameStepperComponent,
        MoveWaitLineComponent,
        NgTemplateOutlet,
        PmdCursorRailComponent,
        PmdDialogFrameComponent,
        PmdHoverDetailDirective,
        PmdIconGridDirective,
        PmdItemShelfComponent,
        PmdItemTileComponent,
        PmdItemTileFitDirective,
        PmdPagerDirective,
        PmdTabStripComponent,
    ],
    template: `
        <app-pmd-dialog-frame [label]="t('story.pit-restock.title')" size="full" scroll="none" fillBody="rest" [quietFooter]="short()">
            <h2 class="title" pmdDialogHeader>{{ t('story.pit-restock.title') }}</h2>
            <div class="head-row" pmdDialogHeader>
                <app-pmd-tab-strip
                    #strip="pmdTabStrip"
                    class="tabs"
                    [tabs]="tabs()"
                    [selected]="side()"
                    (selectedChange)="showSide($event)"
                    [ariaLabel]="t('story.storage.lists')" />
                @if (short()) {
                <ng-container [ngTemplateOutlet]="filter" />
                }
            </div>
            <ng-template #filter>
                <label class="filter">
                    <span>{{ t('story.storage.filter.label') }}</span>
                    <select class="filter-input" [value]="kind()" (change)="showKind($event)">
                        @for (option of kinds(); track option.kind) {
                        <option [value]="option.kind">{{ option.label }}</option>
                        }
                    </select>
                </label>
            </ng-template>
            <app-move-wait-line />
            <p class="lede" [class.sr-only]="short()">{{ t('story.pit-restock.lede') }}</p>

            @if (!short()) {
            <ng-container [ngTemplateOutlet]="filter" />
            }

            <!-- Rebuilt for each side, so no grid keeps the last one's cursor. -->
            @for (shown of [side()]; track shown) {
            <div class="pane" role="tabpanel" [id]="strip.panelId(shown)" [attr.aria-labelledby]="strip.tabId(shown)">
                <app-pmd-item-shelf [detail]="detail()" [shortcutAction]="shortcut()" (back)="returnToShelf()">
                    <ul
                        class="grid"
                        ngGrid
                        focusMode="roving"
                        rowWrap="nowrap"
                        colWrap="continuous"
                        #grid="appPmdIconGrid"
                        [appPmdIconGrid]="rows()"
                        [appPmdItemTileFit]="rows().length"
                        [appPmdItemTileHeight]="short() ? shortTileHeight : tileHeight"
                        [appPmdHoverDetail]="hoverDetail()"
                        [hoverDetailPreview]="false"
                        [ariaLabel]="t(shown === 'take' ? 'story.storage.vault' : 'story.storage.bag')">
                        @for (gridRow of grid.rows(); track gridRow.index) {
                        <li class="grid-row" ngGridRow [rowIndex]="gridRow.index">
                            @for (slot of gridRow.cells; track slot.item.itemId) {
                            @let row = slot.item;
                            <span class="cell" ngGridCell [colIndex]="slot.column">
                                <button
                                    type="button"
                                    class="icon"
                                    appPmdItemTile
                                    ngGridCellWidget
                                    [name]="row.name"
                                    [iconId]="hasIcon(row.itemId) ? row.itemId : null"
                                    [glyph]="hasIcon(row.itemId) ? null : '?'"
                                    [qty]="shown === 'take' ? row.stored : row.held"
                                    [detail]="tileNote(row)"
                                    [mark]="row.taking + row.storing > 0 ? '✓' : ''"
                                    [tone]="row.room > 0 ? 'plain' : 'blocked'"
                                    [active]="slot.active"
                                    [attr.aria-label]="cellLabel(row)"
                                    (iconFailed)="iconFailed($event)"
                                    (focus)="point(slot.index)"
                                    (click)="openPane(slot.index)"></button>
                            </span>
                            }
                        </li>
                        } @empty {
                        <li class="grid-row" ngGridRow>
                            <span class="cell empty" ngGridCell>{{ emptyText() }}</span>
                        </li>
                        }
                    </ul>
                    <!-- On a short screen the foot's row and the page rail share one
                         row under the shelf, as town storage's do: two rows of
                         their own pushed the confirm off a phone held sideways. -->
                    <div class="shelf-foot" [class.row]="short()">
                        <app-pmd-cursor-rail [list]="grid" [hideSingle]="true" />
                        @if (short()) {
                        <ng-container [ngTemplateOutlet]="foot" />
                        }
                    </div>

                    <ng-container ngProjectAs="[pmdShelfArt]">
                        @if (selected(); as row) {
                        @if (hasIcon(row.itemId)) {
                        <app-item-icon class="art" [itemId]="row.itemId" (failed)="iconFailed(row.itemId)" />
                        } @else { ? }
                        }
                    </ng-container>
                    <!-- A page owner: with focus in here LT/RT step the number, not the shelf. -->
                    <div class="moves" pmdShelfActions appPmdPager (pmdPageTurn)="nudge($event)">
                        @if (selected(); as row) {
                        @if (row.available > 1) {
                        <lib-game-stepper
                            [value]="row.picked"
                            (valueChange)="pick(row.itemId, $event)"
                            [min]="0"
                            [max]="row.room"
                            [bigStep]="bigStep"
                            [label]="t('story.storage.qty.label')"
                            [decreaseLabel]="t('story.storage.qty.less')"
                            [increaseLabel]="t('story.storage.qty.more')"
                            [valueText]="qtyText"
                            [spinbuttonAttrs]="spinbuttonAttrs"
                            (keydown)="onQtyKeydown($event)" />
                        }
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action"
                            [disabled]="row.room === 0"
                            [attr.aria-label]="fillLabel(row) + ', ' + row.name"
                            (click)="fill(row); returnToShelf()">
                            {{ fillLabel(row) }}
                        </button>
                        <!-- Seen under the number, and heard as part of its value (qtyText). -->
                        @if (whyNoMore(row); as why) {
                        <p class="why">{{ why }}</p>
                        }
                        }
                    </div>
                </app-pmd-item-shelf>
            </div>
            }

            <div class="foot" pmdDialogFooter>
                @if (!short()) {
                <ng-container [ngTemplateOutlet]="foot" />
                }
            </div>
            <ng-template #foot>
                <!-- The spaces keep the counts apart where the gap is not drawn. -->
                <p class="count" role="status">
                    <span>{{ t('story.pit-restock.slots', { free: freeSlots(), cap: data.slotCap }) }}</span>
                    @for (counter of storageCounters(); track counter.pool) {
                    <span>
                        <span aria-hidden="true">{{ ' ' + counter.label }}</span>
                        <span class="sr-only">{{ ' ' + counter.aria + ' ' }}</span>
                    </span>
                    }
                    <span>{{ ' ' + t('story.pit-restock.taking', { count: taking() }) }}</span>
                    <span>{{ ' ' + t('story.pit-restock.storing', { count: storing() }) }}</span>
                    @for (line of over(); track line) {
                    <strong class="over">{{ ' ' + line }}</strong>
                    }
                </p>
                <button
                    type="button"
                    libGameBtn class="confirm"
                    [disabled]="!ready()"
                    (click)="confirm()">
                    {{ t('story.pit-restock.confirm') }}
                </button>
            </ng-template>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* The gap between tiles, the one the tile fit counts with. */
            app-pmd-dialog-frame {
                --pmd-icon-gap: var(--ui-space-2, 4px);
            }

            .title {
                margin: 0 0 var(--ui-space-3);
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .head-row {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-3) var(--ui-space-4);
                margin-bottom: var(--ui-space-3);
            }

            .tabs {
                flex: 1 1 auto;
                min-width: 0;
            }

            /* Town storage's filter. */
            .filter {
                display: flex;
                align-items: center;
                flex: 0 0 auto;
                gap: var(--ui-space-3);
                min-width: 0;
                margin-bottom: var(--ui-space-3);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1;
            }

            .head-row .filter {
                margin-bottom: 0;
            }

            .filter-input {
                flex: 0 1 auto;
                min-width: 0;
                min-height: var(--ui-target-min, 24px);
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.5);
                border-radius: var(--ui-radius-sm);
                color: inherit;
                font: inherit;
            }

            .over {
                flex-basis: 100%;
                font-weight: inherit;
                color: var(--pmd-warn);
            }

            .lede {
                margin: 0 0 var(--ui-space-3);
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                margin: -1px;
                overflow: hidden;
                clip: rect(0 0 0 0);
                white-space: nowrap;
            }

            .pane {
                display: flex;
                flex-direction: column;
                flex: 1;
                min-height: 0;
            }

            /* The shelf's markup contract (pmd-icon-grid): rows that never
               wrap, and a cell that is only its tile's wrapper. */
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
                margin-inline-start: var(--pmd-icon-inset, 0);
            }

            .cell {
                display: block;
                flex: 0 0 auto;
                box-sizing: border-box;
                padding: 0;
            }

            /* Holds no button, so it is the focus target itself. */
            .cell.empty {
                flex: 1 1 auto;
                padding: var(--lib-game-ring-clearance);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            .art {
                width: 100%;
                height: 100%;
            }

            .moves {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-3);
            }

            .moves lib-game-stepper {
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .why {
                flex: 1 0 100%;
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                color: var(--pmd-warn);
            }

            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.1;
                padding: var(--ui-space-3) var(--ui-space-5);
                min-height: var(--ui-target-min, 24px);
            }

            .foot {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: space-between;
                gap: var(--ui-space-3) var(--ui-space-5);
                /* Clear of the page rail the frame may draw over it. */
                margin-top: var(--ui-space-3);
            }

            /* No box of its own on a tall screen: the rail is the shelf's. */
            .shelf-foot {
                display: contents;
            }

            .shelf-foot.row {
                display: flex;
                align-items: center;
                gap: var(--ui-space-4);
                flex: 0 0 auto;
                min-width: 0;
            }

            .shelf-foot.row .count {
                flex: 1 1 0;
                min-width: 0;
            }

            .count {
                display: flex;
                flex-wrap: wrap;
                gap: 2px var(--ui-space-5);
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            .confirm {
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.1;
                min-height: var(--ui-target-min, 24px);
            }
        `,
    ],
})
export class PitRestockDialogComponent {
    protected readonly data = inject<PitRestockSheet>(DIALOG_DATA);
    private readonly dialogRef = inject<DialogRef<RestockMoves>>(DialogRef);
    private readonly trans = inject(TranslationService);
    /** Read by `t`, so every line follows a language switch. */
    private readonly language = inject(PAGE_LANGUAGE);
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    /** A phone held sideways: the tiles without their air, and the lede for a screen reader only. */
    protected readonly short = inject(PmdPointerMediaService).shortScreen;
    protected readonly tileHeight = ITEM_TILE_HEIGHT;
    protected readonly shortTileHeight = ITEM_TILE_SHORT_HEIGHT;
    protected readonly bigStep = BALANCE.storageQtyBigStep;
    /** The dialog walk leaves Up/Down to the number (`DialogService`'s arrow owners). */
    protected readonly spinbuttonAttrs = {
        'data-pmd-arrow-owner': true,
        'aria-keyshortcuts': 'PageUp PageDown Home End',
    } as const;

    protected readonly side = signal<Side>('take');
    protected readonly tabs = computed<PmdTab<Side>[]>(() => [
        { key: 'take', label: this.t('story.storage.vault') },
        { key: 'store', label: this.t('story.storage.bag') },
    ]);

    protected readonly kind = signal<StorageKind>('all');
    protected readonly kinds = computed<{ kind: StorageKind; label: string }[]>(() => [
        { kind: 'all', label: this.t('story.storage.filter.all') },
        { kind: 'dungeon', label: this.t('story.storage.filter.dungeon') },
        { kind: 'held', label: this.t('story.storage.filter.held') },
        { kind: 'materials', label: this.t('story.storage.filter.materials') },
        { kind: 'crafting', label: this.t('story.storage.filter.crafting') },
        { kind: 'furniture', label: this.t('story.storage.filter.furniture') },
    ]);

    /** Everything picked, both ways. */
    private readonly moves = signal<RestockMoves>(NO_MOVES);
    private readonly laid = computed(() => layRestock(this.data, this.moves()));
    protected readonly taking = computed(() => copies(this.moves().take));
    protected readonly storing = computed(() => copies(this.moves().store));
    protected readonly freeSlots = computed(() => Math.max(0, this.data.slotCap - slotsUsed(this.laid().stacks)));
    /** Something is picked, and all of it fits. */
    protected readonly ready = computed(() => this.taking() + this.storing() > 0 && restockFits(this.data, this.moves()));

    /** Kangaskhan's limit, and any other the picks bring items to, as they will be. */
    protected readonly storageCounters = computed(() => {
        const { stored, caps } = this.data;
        const moves = this.moves();
        const after = storageAfter(stored, moves);
        return STORAGE_POOLS
            .filter(pool => pool === 'kangaskhan' || moves.store.some(({ itemId }) => storagePoolFor(itemId) === pool))
            .map(pool => {
                const numbers = { used: poolUsage(after, pool), max: caps[pool] };
                const keys = STORAGE_COUNTER_KEYS[pool];
                return { pool, label: this.t(keys.label, numbers), aria: this.t(keys.aria, numbers) };
            });
    });

    /** What does not fit, and what to do about it; empty when all of it does. */
    protected readonly over = computed(() => {
        const { slotsOver, full } = this.laid();
        return [
            slotsOver > 0 ? this.t('story.pit-restock.bag-over', { count: slotsOver }) : '',
            full.length > 0 ? this.t('story.pit-restock.storage-over') : '',
        ].filter(Boolean);
    });

    protected readonly rows = computed<RestockRow[]>(() => {
        const moves = this.moves();
        const take = this.side() === 'take';
        const ids = take
            ? this.data.stored.map(({ itemId }) => itemId)
            : [...new Set(this.data.bag.map(({ itemKey }) => itemKey))].filter(itemId => !isEggItem(itemId));
        return ids.filter(itemId => matchesStorageKind(itemId, this.kind())).map(itemId => {
            const stacks = this.data.bag.filter(({ itemKey }) => itemKey === itemId);
            const taking = qtyOf(moves.take, itemId);
            const storing = qtyOf(moves.store, itemId);
            return {
                itemId,
                name: itemNameText(itemId, (key, params) => this.t(key, params)),
                stored: qtyOf(this.data.stored, itemId),
                held: stacks.reduce((sum, { count }) => sum + count, 0),
                stuck: stacks.reduce((sum, { count, sticky }) => (sticky ? sum + count : sum), 0),
                picked: take ? taking : storing,
                taking,
                storing,
                available: qtyOf(take ? this.data.stored : this.data.storable, itemId),
                room: (take ? takeRoom : storeRoom)(this.data, moves, itemId),
            };
        });
    });

    private readonly cursor = signal(0);
    private readonly grid = viewChild<PmdIconGridDirective<RestockRow>>('grid');
    private readonly stepper = viewChild(LibGameStepperComponent);

    /** The cursor's item, which the pane shows; null for an empty shelf. */
    protected readonly selected = computed<RestockRow | null>(() => {
        const rows = this.rows();
        return rows[Math.min(this.cursor(), rows.length - 1)] ?? null;
    });

    protected readonly detail = computed<ItemShelfDetail | null>(() => {
        const row = this.selected();
        if (!row) return null;
        return {
            label: this.t('story.storage.actions-label', { item: row.name }),
            title: row.name,
            sub: this.facts(row).join(' · '),
            description: describeItem(row.itemId),
            descriptionLang: 'en',
            itemId: row.itemId,
        };
    });

    protected readonly shortcut = computed(() => {
        const row = this.selected();
        return row && row.room > 0 ? this.fillLabel(row) : '';
    });

    protected readonly hoverDetail = computed<PmdHoverDetail | null>(() => {
        const row = this.selected();
        if (!row) return null;
        const label = this.fillLabel(row);
        return {
            title: row.name,
            actions: [{ label, ariaLabel: `${label}, ${row.name}`, disabled: row.room === 0, primary: true, run: () => this.fill(row) }],
        };
    });

    protected readonly emptyText = computed(() => {
        const kind = this.kinds().find(option => option.kind === this.kind());
        if (kind && kind.kind !== 'all') return this.t('story.storage.filter.empty', { kind: kind.label });
        return this.t(this.side() === 'take' ? 'story.storage.vaultEmpty' : 'story.storage.bagEmpty');
    });

    /** "6 of 6", and at the end why the plus goes no further. */
    protected readonly qtyText: LibGameStepperValueText = (count, { max }) => {
        const row = this.selected();
        const why = row && count >= (max ?? count) ? this.whyNoMore(row) : '';
        return [this.t('story.storage.qty.valuetext', { count, max: max ?? count }), why].filter(Boolean).join('. ');
    };

    /** Items whose every picture link failed. */
    private readonly brokenIcons = signal<ReadonlySet<string>>(new Set());

    protected t(key: string, params?: Record<string, unknown>): string {
        this.language();
        return String(this.trans.instant(key, params));
    }

    protected hasIcon(itemId: string): boolean {
        return hasItemIcon(itemId) && !this.brokenIcons().has(itemId);
    }

    protected iconFailed(itemId: string): void {
        this.brokenIcons.update(ids => new Set(ids).add(itemId));
    }

    /** "Taking 6 · Fills up to 10": the line under a tile's name, which has room for no more. */
    protected tileNote(row: RestockRow): string {
        return [this.move(row), this.stuck(row), this.refusal(row) || this.limit(row)].filter(Boolean).join(' · ');
    }

    protected cellLabel(row: RestockRow): string {
        return [row.name, ...this.facts(row)].join(', ');
    }

    protected fillLabel(row: RestockRow): string {
        const take = this.side() === 'take';
        if (row.picked > 0 && row.picked >= row.room) return this.t(take ? 'story.pit-restock.none' : 'story.pit-restock.none-store');
        return this.t(take ? 'story.pit-restock.fill' : 'story.pit-restock.fill-store', { count: row.room });
    }

    private facts(row: RestockRow): string[] {
        const stored = row.stored > 0 ? this.t('story.pit-restock.stored', { count: row.stored }) : '';
        const held = row.held > 0 ? this.t('story.pit-restock.held', { count: row.held }) : '';
        return [
            ...(this.side() === 'take' ? [stored, held] : [held, stored]),
            this.stuck(row),
            this.move(row),
            this.limit(row) || (isStackable(row.itemId) ? '' : this.stackNote(row.itemId)),
            this.refusal(row),
        ].filter(Boolean);
    }

    private move(row: RestockRow): string {
        if (row.taking > 0) return this.t('story.pit-restock.taking', { count: row.taking });
        return row.storing > 0 ? this.t('story.pit-restock.storing', { count: row.storing }) : '';
    }

    /** Copies a Sticky Trap glued down, which she cannot take, in town's words. */
    private stuck(row: RestockRow): string {
        return row.stuck > 0 ? `${this.t('story.bag.sticky.marker')} ×${row.stuck}` : '';
    }

    /** "Does not stack", or that it stacks in storage alone. */
    private stackNote(itemId: string): string {
        const note = stackNote(itemId);
        return this.t(note.key, note.params);
    }

    /** How far taking fills it, or "10 a stack" in the bag, as the bag says it; '' for an item that does not stack. */
    private limit({ itemId }: RestockRow): string {
        const note = bagLimitNote(itemId);
        if (!note) return '';
        return this.side() === 'take' ? this.t('story.pit-restock.fills', note.params) : this.t(note.key, note.params);
    }

    /** Is it the one stack that lets no more of it in, whatever storage still has? */
    private stackIsFull(row: RestockRow): boolean {
        return this.side() === 'take' && refillRoom(this.data.bag, row.itemId, row.available) <= row.room && row.room < row.available;
    }

    /** Why the plus is off: it is at the most that may go. '' while it is on. */
    protected whyNoMore(row: RestockRow): string {
        if (row.picked < row.room) return '';
        if (this.stackIsFull(row)) return this.t('story.pit-restock.one-stack', { max: bagLimitNote(row.itemId)?.params.max ?? 0 });
        // Nothing she could take: a find of this floor, or stuck copies, in town's words
        if (row.available === 0) return this.refusal(row) || this.t('story.bag.sticky.cantDeposit');
        if (row.room >= row.available) return this.t('story.pit-restock.no-more');
        return this.t(this.side() === 'take' ? 'story.pit-restock.no-slot' : 'story.pit-restock.storage-full');
    }

    /** Why none of it can move; '' when some can, or when its stuck copies say so already. */
    private refusal(row: RestockRow): string {
        if (row.room > 0) return '';
        if (this.side() === 'take') return this.t(this.stackIsFull(row) ? 'story.pit-restock.full-stack' : 'story.pit-restock.no-slot');
        if (row.available > 0) return this.t('story.pit-restock.storage-full');
        return row.stuck < row.held ? this.t('story.pit-restock.found-here') : '';
    }

    protected showSide(side: Side): void {
        this.side.set(side);
        this.cursor.set(0);
        // Q / E and the pad's shoulders put focus in the new side. Its grid has
        // no tile to stop on until it has drawn, so the strip finds the pane's
        // minus first: once it has, the first tile takes it.
        afterNextRender(() => queueMicrotask(() => {
            const pane = this.host.nativeElement.querySelector('.panel-actions');
            if (pane?.contains(this.host.nativeElement.ownerDocument.activeElement)) this.grid()?.restoreCursor(0);
        }), { injector: this.injector });
    }

    protected showKind(event: Event): void {
        const value = (event.target as HTMLSelectElement).value;
        this.kind.set(this.kinds().find(option => option.kind === value)?.kind ?? 'all');
        this.point(0);
    }

    /** `qty` of it goes this side's way, and none the other. */
    protected pick(itemId: string, qty: number): void {
        const side = this.side();
        this.moves.update(moves => {
            const others = {
                take: moves.take.filter(item => item.itemId !== itemId),
                store: moves.store.filter(item => item.itemId !== itemId),
            };
            return qty > 0 ? { ...others, [side]: [...others[side], { itemId, qty }] } : others;
        });
    }

    /** As many as fit, or none when they are all picked already. */
    protected fill(row: RestockRow): void {
        if (row.room > 0) this.pick(row.itemId, row.picked >= row.room ? 0 : row.room);
    }

    protected nudge(direction: 1 | -1): void {
        this.stepper()?.stepBy(direction * this.bigStep);
    }

    /** The number is set as it is stepped, so Enter on it only goes back to the shelf. */
    protected onQtyKeydown(event: KeyboardEvent): void {
        if (event.key !== 'Enter' || !(event.target as Element).matches('[role="spinbutton"]')) return;
        event.preventDefault();
        this.returnToShelf();
    }

    protected point(index: number): void {
        this.cursor.set(index);
        this.grid()?.pointTo(index);
    }

    /**
     * A tile was pressed: focus goes to the pane's first control. In the READ
     * phase, because ngGrid puts focus back on its active cell in an
     * afterRenderEffect of the same render.
     */
    protected openPane(index: number): void {
        this.point(index);
        afterNextRender({
            read: () => this.host.nativeElement
                .querySelector<HTMLElement>('.panel-actions [role="spinbutton"], .panel-actions button.action:not([disabled])')
                ?.focus(),
        }, { injector: this.injector });
    }

    protected returnToShelf(): void {
        const index = this.cursor();
        afterNextRender(() => this.grid()?.restoreCursor(index), { injector: this.injector });
    }

    protected confirm(): void {
        if (this.ready()) this.dialogRef.close(this.moves());
    }
}
