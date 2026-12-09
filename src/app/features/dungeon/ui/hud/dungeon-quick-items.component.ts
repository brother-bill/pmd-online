import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    computed,
    inject,
    output,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective, LibRovingToolbarDirective, LibRovingToolbarItemDirective } from '@singularity/ngx-ui';
import { DungeonTurnStore } from '../../lib/turn-system';
import { resolveQuickSlots } from '../../lib/quick-slots/quick-slots';
import { QUICK_SLOTS_WHERE, QuickSlotsService } from '../../services/quick-slots/quick-slots.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { getItemDef } from '../../../../shared/config/item-registry';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { DUNGEON_ITEM_ACTIONS, INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { keyName } from '../../../../shared/lib/controls-labels/controls-labels';
import { ItemIconComponent } from '../../../../shared/components/item-icon/item-icon.component';
import { HudIconComponent } from '../../../../shared/components/hud-icon/hud-icon.component';
import { HudAnnouncerService } from './hud-announcer.service';
import { quickCells, quickStripRowMove, type QuickCell } from './quick-items';

/**
 * The bottom bar's right end (doc 69 §3 [I] and [J], ticket H4): the quick
 * item strip and the Bag and Menu buttons.
 *
 * The strip is the player's eight quick slots (#6105, doc 69 D13), always
 * the same eight cells in a 4x2 grid: slot n is cell n and Shift + n
 * (`DUNGEON_ITEM_ACTIONS[n - 1]`), whatever the bag holds. The player fills
 * them from the bag ("Quick slot…" in an item's action list, or an empty
 * slot here), and they never fill themselves. The assignment is
 * `QuickSlotsService`'s, read against the bag by `resolveQuickSlots`, so a
 * slot follows its ITEM: sorting the bag or using a stack never moves it.
 * Paging is gone (owner 2026-12-09): it existed to reach the stacks past
 * eight, which the bag key (`dhud.bag`) reaches now.
 *
 * A cell is one of three kinds (`quickCells`), each a `libGameBtn` in one
 * `libRovingToolbar` named "Quick items", pressed by click, tap, Enter /
 * Space / A on it, or its key through the overlay (`press`):
 *
 * - filled: the item and its count, named "Oran Berry, 3, Shift + 1". It
 *   asks the ground menu to open that stack's action list
 *   (`DungeonGroundMenuComponent.activateQuickSlot`), Use under the cursor;
 *   Settings, Controls, "Quick slots use instantly" makes it the old
 *   one-press use.
 * - spent (assigned, none left): the item dimmed with 0, `aria-disabled`,
 *   named "Oran Berry, none left, Shift + 1". Pressing it says "No Oran
 *   Berry left." through the HUD's voice and opens nothing. The roving
 *   toolbar skips it (ngx-ui skips an `aria-disabled` item), so it is no
 *   Tab stop either; the pointer and its key still reach it.
 * - empty: a plus, named "Quick slot 3, empty, Shift + 3. Choose an item".
 *   Pressing it opens the bag to choose an item for that slot
 *   (`DungeonGroundMenuComponent.chooseForQuickSlot`).
 *
 * Bag opens the menu on the bag, Menu on its main page: the touch player's
 * way to both. Bag's title and name say the key bound to `dhud.bag` ("Bag
 * (I)"), which the ground menu answers the same way.
 *
 * This component only reports which; the overlay owns the menu. A pointer
 * press never takes focus, so Space after a tap is still the walker's.
 * Left / Right / Home / End are the roving toolbar's; Up and Down move a
 * row (`quickStripRowMove`).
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
    host: {
        // After the roving toolbar's own keydown (it is a descendant): the
        // strip's row moves land here (onStripKeydownCapture).
        '(keydown)': 'settleStripFocus()',
    },
    template: `
        <div class="strip" data-hud-group="items">
            <div class="slots" libRovingToolbar [attr.aria-label]="t('dungeon.hud.items.aria')">
            <!-- A cell that turns spent (or back) is a new element, so the
                 roving toolbar recounts its one Tab stop (it watches the
                 children, not an attribute). Empty to filled keeps the
                 element: focus handed back to a slot just filled stays. -->
            @for (cell of cells(); track cell.slot + (cell.kind === 'spent' ? ':spent' : '')) {
            <button
                type="button"
                libGameBtn
                variant="card"
                libRovingToolbarItem
                class="slot"
                [class.spent]="cell.kind === 'spent'"
                [class.empty]="cell.kind === 'empty'"
                [attr.data-quick-slot]="cell.slot + 1"
                [attr.aria-disabled]="cell.kind === 'spent' ? 'true' : null"
                [attr.tabindex]="cell.kind === 'spent' ? -1 : null"
                [attr.aria-label]="slotLabel(cell)"
                [title]="slotLabel(cell)"
                (mousedown)="$event.preventDefault()"
                (click)="press(cell.slot)">
                @if (cell.resolved; as slot) {
                <app-item-icon class="icon" [itemId]="slot.itemKey" />
                <span class="count" aria-hidden="true">{{ slot.sticky ? '🔒' : slot.count }}</span>
                } @else {
                <app-hud-icon class="plus" name="plus" />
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

            /* Spent (assigned, none left): the item dimmed, with its 0.
               The name says "none left" too, never the dim alone. */
            .slot.spent .icon {
                opacity: 0.4;
                filter: grayscale(1);
            }

            .slot.spent .count {
                color: var(--dhud-text-dim);
            }

            /* Empty: a dashed frame round a plus, a button all the same */
            .slot.empty {
                --lib-game-btn-border-color: var(--dhud-frame);
                border-style: dashed;
            }

            .plus {
                --hud-icon-size: calc(16px * var(--ui-font-scale, 1));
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
     * Quick slot `slot` (0-based) was pressed while it holds a stack: the
     * bag stack at `bagIndex` (the ground menu's `activateQuickSlot`).
     */
    readonly use = output<{ slot: number; bagIndex: number }>();
    /** Empty quick slot `slot` (0-based) was pressed: choose an item for it (`chooseForQuickSlot`). */
    readonly choose = output<{ slot: number }>();
    readonly openBag = output<void>();
    readonly openMenu = output<void>();

    constructor() {
        // The HUD mounts with the floor: read the player's slots from the
        // save (cheap, and how a cloud restore since the last floor shows).
        // `load` never rejects on its own account; a failed read keeps the
        // slots as they were and goes to the crash report.
        const crashReports = inject(CrashReportService);
        this.quickSlots.load().catch(crashReports.reportRejection(QUICK_SLOTS_WHERE));
        // Capture, so it runs before the roving toolbar's own keydown
        // (onStripKeydownCapture).
        this.host.addEventListener('keydown', this.onStripKeydownCapture, true);
        inject(DestroyRef).onDestroy(() => this.host.removeEventListener('keydown', this.onStripKeydownCapture, true));
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    /** The eight cells, slot order: each slot read against the bag as it is now. */
    protected readonly cells = computed((): QuickCell[] =>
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

    /** The bag index quick slot `index` (0-based) acts on, or null (empty, or none left). */
    bagIndexFor(index: number): number | null {
        return this.cells()[index]?.resolved?.bagIndex ?? null;
    }

    /**
     * Press quick slot `index` (0-based), whatever it holds: a click or tap
     * on it, Enter / Space / A on it, or Shift + n through the overlay
     * (`runAction`). A filled slot asks for its stack's action list, an
     * empty one asks to choose an item for it, and a spent one only says
     * "No Oran Berry left." and opens nothing.
     */
    press(index: number): void {
        const cell = this.cells()[index];
        if (!cell) return;
        const resolved = cell.resolved;
        if (resolved === null) {
            this.choose.emit({ slot: index });
            return;
        }
        if (resolved.bagIndex === null) {
            this.announcer.announce(this.t('dungeon.hud.items.none_left', { item: this.itemName(resolved.itemKey) }));
            return;
        }
        this.use.emit({ slot: index, bagIndex: resolved.bagIndex });
    }

    /** A row move decided in the capture phase, landed after the toolbar's keydown. */
    private pendingFocus: number | null = null;

    /**
     * Up and Down (doc 86 §3), the keys the roving toolbar does not answer:
     * a row of the 4x2 grid (`quickStripRowMove`). Decided here, before the
     * toolbar's own handler, and focused after it (`settleStripFocus`). The
     * event is never stopped, only its default canceled, so Phaser's window
     * listener still sees the key (`scope-phaser-keyboard.ts`), and a key
     * that goes nowhere is still canceled, so the overlay's pad does not
     * step out of the strip on it.
     */
    private readonly onStripKeydownCapture = (event: KeyboardEvent): void => {
        this.pendingFocus = null;
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const slot = this.slotIndexOf(event.target as Element | null);
        if (slot === null) return;
        const focusable = this.cells().map(cell => cell.kind !== 'spent');
        const move = quickStripRowMove(event.key, slot, focusable);
        if (move === null) return;
        event.preventDefault();
        if (move !== 'stay') this.pendingFocus = move;
    };

    /** After the toolbar's keydown: land a move `onStripKeydownCapture` planned. */
    protected settleStripFocus(): void {
        const slot = this.pendingFocus;
        this.pendingFocus = null;
        if (slot !== null) this.host.querySelector<HTMLElement>(`button[data-quick-slot="${slot + 1}"]`)?.focus();
    }

    /** The 0-based cell `el` is (or is inside), or null when it is no slot of this strip. */
    private slotIndexOf(el: Element | null): number | null {
        const slot = el instanceof Element ? el.closest<HTMLElement>('button[data-quick-slot]') : null;
        if (!slot || !this.host.contains(slot)) return null;
        const n = Number(slot.dataset['quickSlot']);
        return Number.isInteger(n) && n > 0 ? n - 1 : null;
    }

    private itemName(itemKey: string): string {
        return getItemDef(itemKey)?.name ?? itemKey;
    }

    /**
     * A cell's name and tooltip (doc 69 §6.1), with the key bound to its
     * slot: "Oran Berry, 3, Shift + 1", "Oran Berry, none left, Shift + 1",
     * or "Quick slot 3, empty, Shift + 3. Choose an item". A stack only
     * sticky ones are left of says "Stuck" where the count goes.
     */
    protected slotLabel(cell: QuickCell): string {
        const token = this.bindings.keysFor(DUNGEON_ITEM_ACTIONS[cell.slot])[0];
        const key = token ? keyName(token, (k, params) => this.t(k, params)) : '';
        const resolved = cell.resolved;
        if (resolved === null) {
            const n = cell.slot + 1;
            return key
                ? this.t('dungeon.hud.items.slot_empty_aria', { slot: n, key })
                : this.t('dungeon.hud.items.slot_empty_aria_unbound', { slot: n });
        }
        const item = this.itemName(resolved.itemKey);
        if (resolved.bagIndex === null) {
            return key
                ? this.t('dungeon.hud.items.slot_spent_aria', { item, key })
                : this.t('dungeon.hud.items.slot_spent_aria_unbound', { item });
        }
        const count = resolved.sticky ? this.t('story.bag.sticky.marker') : resolved.count;
        return key ? this.t('dungeon.hud.items.slot_aria', { item, count, key }) : `${item}, ${count}`;
    }
}
