import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective, LibRovingToolbarDirective, LibRovingToolbarItemDirective } from '@singularity/ngx-ui';
import { DungeonTurnStore } from '../../lib/turn-system';
import { getItemDef } from '../../../../shared/config/item-registry';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { DUNGEON_ITEM_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { keyName } from '../../../../shared/lib/controls-labels/controls-labels';
import { ItemIconComponent } from '../../../../shared/components/item-icon/item-icon.component';
import { HudIconComponent } from '../../../../shared/components/hud-icon/hud-icon.component';
import { QUICK_SLOT_COUNT, quickItemSlots, type QuickSlot } from './quick-items';

/**
 * The bottom bar's right end (doc 69 §3 [I] and [J], ticket H4): eight
 * quick item slots and the Bag and Menu buttons.
 *
 * The slots fill themselves from the bag (`quickItemSlots`: berries, seeds,
 * orbs, then the rest, the bag's order inside each). Activating one (click,
 * tap, Enter / Space / A on it, or Shift+1-8 through the overlay) asks the
 * ground menu to open that stack's action list, the one the bag opens
 * (`DungeonGroundMenuComponent.activateQuickSlot`), with Use (Throw for
 * ammunition) under the cursor; Settings, Controls, "Quick slots use
 * instantly" makes it the old one-press use. Bag opens the menu on the
 * bag, Menu on its main page: the touch player's way to both.
 *
 * This component only reports which; the overlay owns the menu. Each slot
 * is a `libGameBtn` in a `libRovingToolbar` named "Quick items", named
 * "Oran Berry, 3, Shift + 1". An empty slot is a dashed square, not a
 * control. A pointer press never takes focus, so Space after a tap is
 * still the walker's.
 *
 * On a phone the slots fold away (the Bag button carries the count) until
 * the phone bar variant (H10).
 */
@Component({
    selector: 'app-dungeon-quick-items',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibRovingToolbarDirective, LibRovingToolbarItemDirective, ItemIconComponent, HudIconComponent],
    template: `
        <div class="slots" data-hud-group="items" libRovingToolbar [attr.aria-label]="t('dungeon.hud.items.aria')">
            @for (cell of cells(); track $index) {
            @if (cell; as slot) {
            <button
                type="button"
                libGameBtn
                variant="card"
                libRovingToolbarItem
                class="slot"
                [attr.data-quick-slot]="$index + 1"
                [attr.aria-label]="slotLabel(slot, $index)"
                [title]="slotLabel(slot, $index)"
                (mousedown)="$event.preventDefault()"
                (click)="use.emit({ slot: $index, bagIndex: slot.bagIndex })">
                <app-item-icon class="icon" [itemId]="slot.itemKey" />
                <span class="count" aria-hidden="true">{{ slot.count }}</span>
            </button>
            } @else {
            <span class="slot empty" [attr.data-quick-slot]="$index + 1"></span>
            } }
        </div>
        <div class="system" data-hud-group="system">
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="sys bag"
                [disabled]="bagEmpty()"
                [attr.aria-label]="t(bagEmpty() ? 'dungeon.hud.items.bag_empty_aria' : 'dungeon.hud.items.bag_aria', { count: bagCount() })"
                [title]="bagEmpty() ? t('dungeon.hud.items.bag_empty') : t('dungeon.hud.items.bag')"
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

            .slot.empty {
                display: block;
                border: 1px dashed var(--dhud-frame);
                border-radius: 10px;
                background: var(--dhud-track);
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

            :host-context(.phone) .slots {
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
    private readonly bindings = inject(InputBindingsService);
    private readonly trans = inject(TranslationService);

    /**
     * Quick slot `slot` (0-based) was activated, on the bag stack at
     * `bagIndex` (the ground menu's `activateQuickSlot`).
     */
    readonly use = output<{ slot: number; bagIndex: number }>();
    readonly openBag = output<void>();
    readonly openMenu = output<void>();

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    /** The filled slots, in order. */
    readonly slots = computed(() => quickItemSlots(this.store.inventory()));

    /** Eight cells: a slot or null for an empty one. */
    protected readonly cells = computed((): (QuickSlot | null)[] => {
        const slots = this.slots();
        return Array.from({ length: QUICK_SLOT_COUNT }, (_, i) => slots[i] ?? null);
    });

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

    /** The bag index quick slot `index` (0-based) points at, or null. */
    bagIndexFor(index: number): number | null {
        return this.slots()[index]?.bagIndex ?? null;
    }

    /** "Oran Berry, 3, Shift + 1" (doc 69 §6.1). */
    protected slotLabel(slot: QuickSlot, index: number): string {
        const item = getItemDef(slot.itemKey)?.name ?? slot.itemKey;
        const token = this.bindings.keysFor(DUNGEON_ITEM_ACTIONS[index])[0];
        const key = token ? keyName(token, (k, params) => this.t(k, params)) : '';
        return key
            ? this.t('dungeon.hud.items.slot_aria', { item, count: slot.count, key })
            : `${item}, ${slot.count}`;
    }
}
