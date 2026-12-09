import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, inject, output } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective, LibRovingToolbarDirective, LibRovingToolbarItemDirective } from '@singularity/ngx-ui';
import { DungeonTurnStore } from '../../lib/turn-system';
import { resolveQuickSlots } from '../../lib/quick-slots/quick-slots';
import { QUICK_SLOTS_WHERE, QuickSlotsService } from '../../services/quick-slots/quick-slots.service';
import { getItemDef } from '../../../../shared/config/item-registry';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { DUNGEON_ITEM_ACTIONS, INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { keyName } from '../../../../shared/lib/controls-labels/controls-labels';
import { ItemIconComponent } from '../../../../shared/components/item-icon/item-icon.component';
import { HudIconComponent } from '../../../../shared/components/hud-icon/hud-icon.component';
import { HudAnnouncerService } from './hud-announcer.service';
import { quickCells, quickGridMove, type QuickCell } from './quick-items';

/**
 * The bottom bar's right end (doc 69 §3 [I] and [J], ticket H4): the quick
 * item strip and the Bag and Menu buttons.
 *
 * The strip is the player's eight quick slots (#6105, doc 69 D13,
 * "Quick-slot pinning (v2)"): always the same eight cells, cell n being
 * slot n and pressed by `DUNGEON_ITEM_ACTIONS[n - 1]` (Shift+n by default).
 * The player fills them from the bag (the ground menu's "Quick slot…" on an
 * item, or pressing an empty cell); nothing fills itself. Which item each
 * slot holds is `QuickSlotsService`, read again (`load()`) each time the HUD
 * mounts on a floor, and each cell is that item read against the bag
 * (`resolveQuickSlots`). There are no pages: the Bag button and its key
 * reach the rest of the bag (doc 86 §4).
 *
 * Every cell is a `libGameBtn` in ONE `libRovingToolbar` named "Quick
 * items" (one Tab stop, the 4x2 grid's rows on Up / Down), and every way
 * of pressing one (click, tap, Enter / Space / A on it, or its key through
 * the overlay) is `press`:
 * - filled, "Oran Berry, 3, Shift + 1": asks the ground menu to open that
 *   stack's action list (`DungeonGroundMenuComponent.activateQuickSlot`),
 *   with Use (Throw for ammunition) under the cursor; Settings, Controls,
 *   "Quick slots use instantly" makes it the old one-press use;
 * - assigned but none left, "Oran Berry, none left, Shift + 1": the item
 *   dimmed with 0, `aria-disabled` (so the roving toolbar steps over it),
 *   and pressing it says "No Oran Berry left." and opens nothing. The slot
 *   keeps its item for the next one picked up;
 * - empty, "Quick slot 3, empty, Shift + 3. Choose an item": opens the bag
 *   to choose the item for that slot
 *   (`DungeonGroundMenuComponent.chooseForQuickSlot`).
 *
 * Bag opens the menu on the bag, Menu on its main page: the touch player's
 * way to both. Bag's title and name say the key bound to `dhud.bag`
 * ("Bag (I)"), which the ground menu answers the same way (#6105).
 *
 * This component only reports which; the overlay owns the menu. A pointer
 * press never takes focus, so Space after a tap is still the walker's.
 *
 * On a phone the slots fold away (the Bag button carries the count) until
 * the phone bar variant (H10).
 */
@Component({
    selector: 'app-dungeon-quick-items',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective,
        LibRovingToolbarDirective,
        LibRovingToolbarItemDirective,
        ItemIconComponent,
        HudIconComponent,
    ],
    template: `
        <div class="strip" data-hud-obstacle data-hud-group="items">
            <div class="slots" libRovingToolbar [attr.aria-label]="t('dungeon.hud.items.aria')">
            @for (cell of cells(); track cell.slot) {
            <!-- One button per cell whatever it holds, so focus handed back
                 to a slot survives the slot changing kind. A spent cell is
                 aria-disabled and out of the Tab order (the roving toolbar
                 steps over it); its click still answers. -->
            <button
                type="button"
                libGameBtn
                variant="card"
                libRovingToolbarItem
                class="slot"
                [class.empty]="cell.kind === 'empty'"
                [class.spent]="cell.kind === 'spent'"
                [attr.data-quick-slot]="cell.slot + 1"
                [attr.aria-disabled]="cell.kind === 'spent' ? 'true' : null"
                [attr.tabindex]="cell.kind === 'spent' ? -1 : null"
                [attr.aria-label]="cellLabel(cell)"
                [title]="cellLabel(cell)"
                (mousedown)="$event.preventDefault()"
                (click)="press(cell.slot)">
                @if (cell.item; as item) {
                <app-item-icon class="icon" [itemId]="item.itemKey" />
                @if (cell.kind === 'spent') {
                <span class="count none" aria-hidden="true">0</span>
                } @else if (item.sticky) {
                <span class="count" aria-hidden="true">🔒</span>
                } @else {
                <span class="count" aria-hidden="true">{{ item.count }}</span>
                }
                } @else {
                <span class="choose" aria-hidden="true">+</span>
                }
            </button>
            }
            </div>
        </div>
        <div class="system" data-hud-group="system">
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="sys bag"
                [disabled]="bagEmpty()"
                [attr.aria-label]="bagHint(t(bagEmpty() ? 'dungeon.hud.items.bag_empty_aria' : 'dungeon.hud.items.bag_aria', { count: bagCount() }))"
                [title]="bagHint(bagEmpty() ? t('dungeon.hud.items.bag_empty') : t('dungeon.hud.items.bag'))"
                (mousedown)="$event.preventDefault()"
                (click)="pressBag()">
                <app-hud-icon class="glyph" name="bag" />
                <span class="label" aria-hidden="true">{{ t('dungeon.hud.items.bag') }}</span>
                <span class="bag-count" aria-hidden="true">{{ bagCount() }}</span>
            </button>
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="sys menu"
                (mousedown)="$event.preventDefault()"
                (click)="openMenu.emit()">
                <app-hud-icon class="glyph" name="menu" />
                <span class="label">{{ t('dungeon.hud.items.menu') }}</span>
            </button>
        </div>
    `,
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;

            /* Design space: raw 1920x1080 px, fonts times --ui-font-scale,
               colours from the tokens. A cell of the bottom bar, which draws
               the panel; the buttons are ngx-ui's (focus is ngx-ui's). */
            :host {
                display: flex;
                align-items: center;
                gap: 8px;
                height: 100%;
                box-sizing: border-box;
                padding: 8px 10px 8px 8px;
                pointer-events: none;
            }

            /* The strip: the eight slots, two rows of four */
            .strip {
                pointer-events: auto;
            }

            .slots {
                display: grid;
                grid-template-columns: repeat(4, 54px);
                grid-auto-rows: 54px;
                gap: 6px;
            }

            .slot {
                border-radius: 10px;
            }

            .slot {
                pointer-events: auto;
                position: relative;
                box-sizing: border-box;
                width: 54px;
                height: 54px;
                min-width: 0;
                min-height: 0;
                padding: 6px;
                --lib-game-btn-bg: var(--dhud-track);
                --lib-game-btn-border-color: var(--dhud-frame-soft);
                display: flex;
                align-items: center;
                justify-content: center;
            }

            .icon {
                width: 34px;
                height: 34px;
            }

            /* The count badge sits in the corner on a panel chip, never on
               the art itself */
            .count {
                position: absolute;
                right: 2px;
                bottom: 2px;
                padding: 0 3px;
                border-radius: 3px;
                background: var(--dhud-panel-bg);
                color: var(--dhud-text);
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
                font-variant-numeric: tabular-nums;
            }

            /* An empty slot is a control now (it opens the bag to choose
               one): the dashed frame says "nothing here yet", the plus what
               a press does. Neither is the slot's name; that is its label. */
            .slot.empty {
                border-style: dashed;
                --lib-game-btn-border-color: var(--dhud-frame);
            }

            .choose {
                color: var(--dhud-text-dim);
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
            }

            /* Assigned, none left: the item dimmed with its 0, never color
               alone (the name says "none left") */
            .slot.spent .icon {
                opacity: 0.4;
                filter: grayscale(1);
            }

            .count.none {
                color: var(--dhud-text-dim);
            }

            .system {
                display: flex;
                flex-direction: column;
                align-self: stretch;
                justify-content: center;
                gap: 6px;
            }

            /* 44x44 or larger: the deck's touch floor (SC 2.5.8) */
            .sys {
                pointer-events: auto;
                position: relative;
                display: flex;
                flex-direction: row;
                align-items: center;
                justify-content: flex-start;
                gap: 6px;
                box-sizing: border-box;
                min-width: 96px;
                min-height: 54px;
                padding: 4px 10px;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
            }

            .glyph {
                --hud-icon-size: calc(13px * var(--ui-font-scale, 1));
            }

            .bag .glyph {
                color: var(--pmd-gold);
            }

            /* Nothing to open (owner 2026-11-03: "it should be greyed out
               or not clickable"): disabled, and the word dims to the text
               floor rather than an opacity a bright floor could wash out */
            .sys.bag:disabled .glyph,
            .sys.bag:disabled .label {
                color: var(--dhud-text-dim);
            }

            .bag-count {
                display: none;
            }

            /* Phone: no slots (the Bag carries the count) until H10 */
            :host-context(.phone) {
                padding: 4px 6px;
            }

            :host-context(.phone) .strip {
                display: none;
            }

            :host-context(.phone) .system {
                flex-direction: row;
            }

            /* The count follows the word, in the row: a corner badge sat
               on "Bag" itself at a phone's button size ("Bag⁰"). An empty
               bag shows no count; the dimmed word and the name say it. */
            :host-context(.phone) .bag-count {
                display: inline;
                font-variant-numeric: tabular-nums;
            }

            :host-context(.phone) .sys.bag:disabled .bag-count {
                display: none;
            }
        `,
    ],
})
export class DungeonQuickItemsComponent {
    protected readonly store = inject(DungeonTurnStore);
    private readonly quickSlots = inject(QuickSlotsService);
    private readonly bindings = inject(InputBindingsService);
    private readonly trans = inject(TranslationService);
    private readonly announcer = inject(HudAnnouncerService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

    /**
     * A filled quick slot was pressed: slot `slot` (0-based), on the bag
     * stack at `bagIndex` (the ground menu's `activateQuickSlot`).
     */
    readonly use = output<{ slot: number; bagIndex: number }>();
    /** An empty quick slot was pressed: choose its item from the bag (`chooseForQuickSlot`). */
    readonly choose = output<{ slot: number }>();
    readonly openBag = output<void>();
    readonly openMenu = output<void>();

    constructor() {
        // The HUD mounts with each floor (the overlay's dungeonActive block),
        // so this is the read the ticket asks for on every floor, and picks
        // up a cloud restore made since the last one. It never rejects for
        // want of a database (the read waits for it).
        const crashReports = inject(CrashReportService);
        this.quickSlots.load().catch(crashReports.reportRejection(QUICK_SLOTS_WHERE));
        // Capture: Up / Down are the strip's, the toolbar's own handler
        // answers Left / Right, Home and End (onGridKeydownCapture).
        this.host.addEventListener('keydown', this.onGridKeydownCapture, true);
        inject(DestroyRef).onDestroy(() => this.host.removeEventListener('keydown', this.onGridKeydownCapture, true));
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    /** The eight cells, each the player's slot read against the bag as it is now. */
    readonly cells = computed((): QuickCell[] =>
        quickCells(resolveQuickSlots(this.quickSlots.slots(), this.store.inventory())),
    );

    /** Items in the bag, every stack counted. */
    protected readonly bagCount = computed(() =>
        this.store.inventory().reduce((sum, stack) => sum + Math.max(0, stack.count), 0),
    );

    /** Nothing in the bag: Bag is disabled rather than opening the main menu. */
    readonly bagEmpty = computed(() => this.store.inventory().length === 0);

    /** Bag, unless it is empty (the button is disabled then; a key cannot get round it). */
    pressBag(): void {
        if (this.bagEmpty()) return;
        this.openBag.emit();
    }

    /**
     * "Bag (I)": `label` with the key bound to `dhud.bag` (#6105), so the
     * button's title and name say the bound key and a remap re-labels them
     * (doc 69 §6.2). Just `label` when the action has no key.
     */
    protected bagHint(label: string): string {
        const token = this.bindings.keysFor(INPUT_ACTIONS.DUNGEON_BAG)[0];
        return token ? this.t('dungeon.hud.log.fold_hint', { label, key: keyName(token, (k, p) => this.t(k, p)) }) : label;
    }

    /** The bag stack quick slot `index` (0-based) acts on, or null when it is empty or none are left. */
    bagIndexFor(index: number): number | null {
        return this.cells()[index]?.item?.bagIndex ?? null;
    }

    /**
     * Press quick slot `index` (0-based), whatever it holds: a click or tap,
     * Enter / Space / A on it, or its key through the overlay. A filled slot
     * opens its stack's action list (`use`), an empty one the bag to choose
     * its item (`choose`), and one whose item has run out says so and opens
     * nothing.
     */
    press(index: number): void {
        const cell = this.cells()[index];
        if (!cell) return;
        if (cell.kind === 'empty') {
            this.choose.emit({ slot: cell.slot });
            return;
        }
        const item = cell.item;
        if (cell.kind === 'spent' || item?.bagIndex == null) {
            this.announcer.announce(this.t('dungeon.hud.items.none_left', { item: this.itemName(item?.itemKey ?? '') }));
            return;
        }
        this.use.emit({ slot: cell.slot, bagIndex: item.bagIndex });
    }

    /**
     * Up / Down move a row of the 4x2 grid (doc 86 §3), which the roving
     * toolbar does not do; Left / Right, Home and End are its own, round all
     * eight. Up on the top row, Down on the bottom one, or onto a cell with
     * none left (the toolbar steps over those too) stays put. The event is
     * never stopped: only its default is, so Phaser's window listener still
     * sees the key.
     */
    private readonly onGridKeydownCapture = (event: KeyboardEvent): void => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const slot = this.slotIndexOf(event.target as Element | null);
        if (slot === null) return;
        const move = quickGridMove(event.key, slot);
        if (move === null) return;
        event.preventDefault();
        if (move === 'stay' || this.cells()[move]?.kind === 'spent') return;
        this.host.querySelector<HTMLElement>(`button[data-quick-slot="${move + 1}"]`)?.focus();
    };

    /** The 0-based cell `el` is (or is inside), or null when it is no slot of this strip. */
    private slotIndexOf(el: Element | null): number | null {
        const slot = el instanceof Element ? el.closest<HTMLElement>('button[data-quick-slot]') : null;
        if (!slot || !this.host.contains(slot)) return null;
        const n = Number(slot.dataset['quickSlot']);
        return Number.isInteger(n) && n > 0 ? n - 1 : null;
    }

    /**
     * What a cell is called (doc 69 §6.1), with the key that presses it:
     * "Oran Berry, 3, Shift + 1", "Oran Berry, Stuck, Shift + 1", "Oran
     * Berry, none left, Shift + 1", or "Quick slot 3, empty, Shift + 3.
     * Choose an item". A slot whose key was unbound leaves the key out.
     */
    protected cellLabel(cell: QuickCell): string {
        const item = cell.item;
        if (!item) {
            const empty = this.withKey(this.t('dungeon.hud.items.slot_empty', { slot: cell.slot + 1 }), cell.slot);
            return this.t('dungeon.hud.items.slot_choose', { label: empty });
        }
        const name = this.itemName(item.itemKey);
        if (cell.kind === 'spent') return this.withKey(this.t('dungeon.hud.items.slot_none_left', { item: name }), cell.slot);
        if (item.sticky) {
            return this.withKey(
                this.t('dungeon.hud.items.slot_stuck', { item: name, marker: this.t('story.bag.sticky.marker') }),
                cell.slot,
            );
        }
        return this.withKey(this.t('dungeon.hud.items.slot_count', { item: name, count: item.count }), cell.slot);
    }

    /** `label` and the key bound to slot `slot`, or just `label` when it has none. */
    private withKey(label: string, slot: number): string {
        const token = this.bindings.keysFor(DUNGEON_ITEM_ACTIONS[slot])[0];
        if (!token) return label;
        return this.t('dungeon.hud.items.slot_key', { label, key: keyName(token, (k, params) => this.t(k, params)) });
    }

    private itemName(itemKey: string): string {
        return getItemDef(itemKey)?.name ?? itemKey;
    }
}
