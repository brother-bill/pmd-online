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
import type { RestockItem } from '../../../../../core/services/save/pit-restock';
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
import { describeItem } from '../../../../../shared/config/item-registry';
import { bagLimitNote } from '../../../../../shared/lib/items/bag-limit-note';
import { hasItemIcon } from '../../../../../shared/lib/items/item-icon';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { isStackable, limitRoomBeside, slotsUsed } from '../../../../../shared/lib/items/item-stacking';
import { matchesStorageKind, type StorageKind } from '../../../../../shared/lib/items/storage-pools';
import { MoveWaitLineComponent } from '../../../../multiplayer/ui/move-wait-line.component';
import { packRestock, restockRoom, type PitRestockSheet } from '../../../lib/pit-restock';

/** One item in storage, as the shelf draws it. */
interface RestockRow {
    readonly itemId: string;
    readonly name: string;
    /** Copies in storage. */
    readonly stored: number;
    /** Copies in the run bag, loose and stuck. */
    readonly held: number;
    /** Copies the player has picked. */
    readonly picked: number;
    /** The most that fits beside the other picks. */
    readonly room: number;
}

/**
 * Kangaskhan's restock in the Pit (doc 104 §6): the player's own storage on
 * the shelf and pane every item counter shares (`PmdItemShelfComponent`), as
 * in town. Here nothing moves by itself. The player picks how many of each,
 * and one press of the button at the foot closes the dialog with every pick.
 * She takes nothing in, so there is no bag side.
 *
 * It draws the sheet it was opened with and touches nothing:
 * `PitRestockCounter` moves the items. Closing any other way (the frame's X,
 * Escape, B) answers nothing, and the restock is still there.
 *
 * A press on a tile puts focus in the pane: on How many, or on the one button
 * for a single copy. Enter there goes back to the tile. F / Y on a tile takes
 * as many as fit, or puts them back.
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
            <app-pmd-tab-strip
                #strip="pmdTabStrip"
                class="tabs"
                pmdDialogHeader
                [tabs]="tabs()"
                [selected]="kind()"
                (selectedChange)="showKind($event)"
                [ariaLabel]="t('story.storage.filter.label')" />
            <app-move-wait-line />
            <p class="lede" [class.sr-only]="short()">{{ t('story.pit-restock.lede') }}</p>

            <!-- Rebuilt for each kind, so no grid keeps the last one's cursor. -->
            @for (shown of [kind()]; track shown) {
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
                        [ariaLabel]="t('story.storage.vault')">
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
                                    [qty]="row.stored"
                                    [detail]="tileNote(row)"
                                    [mark]="row.picked > 0 ? '✓' : ''"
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
                        @if (row.room > 1) {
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
                <p class="count" role="status">
                    <span data-pit-restock-slots>{{ t('story.pit-restock.slots', { free: freeSlots(), cap: data.slotCap }) }}</span>
                    <!-- The space keeps the two apart where the gap is not drawn -->
                    <span data-pit-restock-picked>{{ ' ' + t('story.pit-restock.picked', { count: pickedCount() }) }}</span>
                </p>
                <button
                    type="button"
                    libGameBtn class="confirm"
                    [disabled]="pickedCount() === 0"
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

            .tabs {
                margin-bottom: var(--ui-space-3);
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
    private readonly dialogRef = inject<DialogRef<RestockItem[]>>(DialogRef);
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

    protected readonly kind = signal<StorageKind>('all');
    protected readonly tabs = computed<PmdTab<StorageKind>[]>(() => [
        { key: 'all', label: this.t('story.storage.filter.all') },
        { key: 'dungeon', label: this.t('story.storage.filter.dungeon') },
        { key: 'held', label: this.t('story.storage.filter.held') },
        { key: 'crafting', label: this.t('story.storage.filter.crafting') },
        { key: 'furniture', label: this.t('story.storage.filter.furniture') },
    ]);

    private readonly picks = signal<readonly RestockItem[]>([]);
    protected readonly pickedCount = computed(() => this.picks().reduce((sum, { qty }) => sum + qty, 0));
    protected readonly freeSlots = computed(() => {
        const { bag, slotCap, stored } = this.data;
        return Math.max(0, slotCap - slotsUsed(packRestock(bag, slotCap, stored, this.picks()).stacks));
    });

    protected readonly rows = computed<RestockRow[]>(() => {
        const picks = this.picks();
        return this.data.stored
            .filter(({ itemId }) => matchesStorageKind(itemId, this.kind()))
            .map(({ itemId, qty }) => ({
                itemId,
                name: itemNameText(itemId, (key, params) => this.t(key, params)),
                stored: qty,
                held: this.data.bag.reduce((sum, stack) => (stack.itemKey === itemId ? sum + stack.count : sum), 0),
                picked: picks.find(pick => pick.itemId === itemId)?.qty ?? 0,
                room: restockRoom(this.data, picks, itemId),
            }));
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

    protected readonly emptyText = computed(() =>
        this.data.stored.length === 0 || this.kind() === 'all'
            ? this.t('story.storage.vaultEmpty')
            : this.t('story.storage.filter.empty', { kind: this.tabs().find(tab => tab.key === this.kind())?.label ?? '' }));

    protected readonly qtyText: LibGameStepperValueText = (count, { max }) =>
        this.t('story.storage.qty.valuetext', { count, max: max ?? count });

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

    /** "Taking 6 · 10 at most": the line under a tile's name, which has room for no more. */
    protected tileNote(row: RestockRow): string {
        return [this.taking(row), this.refusal(row) || this.limit(row)].filter(Boolean).join(' · ');
    }

    protected cellLabel(row: RestockRow): string {
        return [row.name, ...this.facts(row)].join(', ');
    }

    protected fillLabel(row: RestockRow): string {
        return row.picked > 0 && row.picked >= row.room
            ? this.t('story.pit-restock.none')
            : this.t('story.pit-restock.fill', { count: row.room });
    }

    private facts(row: RestockRow): string[] {
        return [
            this.t('story.pit-restock.stored', { count: row.stored }),
            row.held > 0 ? this.t('story.pit-restock.held', { count: row.held }) : '',
            this.taking(row),
            this.limit(row) || (isStackable(row.itemId) ? '' : this.t('story.storage.no-stack')),
            this.refusal(row),
        ].filter(Boolean);
    }

    private taking(row: RestockRow): string {
        return row.picked > 0 ? this.t('story.pit-restock.taking', { count: row.picked }) : '';
    }

    /** "10 at most", or that the bag's own pile is over it already. */
    private limit(row: RestockRow): string {
        const note = bagLimitNote(row.itemId, row.held);
        return note ? this.t(note.key, note.params) : '';
    }

    /** Why none of it fits; '' when some does. */
    private refusal(row: RestockRow): string {
        if (row.room > 0) return '';
        return limitRoomBeside(row.itemId, row.held) === 0
            ? this.t('story.pit-restock.at-limit')
            : this.t('story.pit-restock.no-slot');
    }

    protected showKind(kind: StorageKind): void {
        this.kind.set(kind);
        this.cursor.set(0);
    }

    protected pick(itemId: string, qty: number): void {
        this.picks.update(picks => {
            const others = picks.filter(pick => pick.itemId !== itemId);
            return qty > 0 ? [...others, { itemId, qty }] : others;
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
        if (this.pickedCount() > 0) this.dialogRef.close([...this.picks()]);
    }
}
