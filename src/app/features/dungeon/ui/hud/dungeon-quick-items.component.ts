import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    DestroyRef,
    ElementRef,
    computed,
    inject,
    output,
    signal,
} from '@angular/core';
import { Directionality } from '@angular/cdk/bidi';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective, LibRovingToolbarDirective, LibRovingToolbarItemDirective } from '@singularity/ngx-ui';
import { DungeonTurnStore } from '../../lib/turn-system';
import { getItemDef } from '../../../../shared/config/item-registry';
import { BALANCE } from '../../../../shared/config/balance.config';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import type { PageDirection } from '../../../../core/services/input/dialog-page-input.service';
import { DUNGEON_ITEM_ACTIONS, INPUT_ACTIONS, type InputAction } from '../../../../shared/config/input-bindings.config';
import { keyName, padButtonName } from '../../../../shared/lib/controls-labels/controls-labels';
import { ItemIconComponent } from '../../../../shared/components/item-icon/item-icon.component';
import { HudIconComponent } from '../../../../shared/components/hud-icon/hud-icon.component';
import { PmdPagerDirective } from '../../../../shared/components/cursor-list/pmd-pager.directive';
import { HudAnnouncerService } from './hud-announcer.service';
import {
    clampPage,
    quickItemPage,
    quickItemSlots,
    quickPageCount,
    quickStripMove,
    type QuickSlot,
} from './quick-items';

/**
 * The bottom bar's right end (doc 69 §3 [I] and [J], ticket H4): the quick
 * item strip and the Bag and Menu buttons.
 *
 * The strip shows every usable stack, eight to a page (doc 86 §4, owner
 * 2026-12-04). Pages snap, never scroll freely, so Shift+1-8 always press
 * the eight cells on show and each slot's name says which. ‹ and › turn the
 * page (disabled, not hidden, at the ends), both a slot tall and level with
 * each other, and a "2/3" count sits centered under the slots; so do a
 * wheel gesture or a sideways swipe over the strip, PageUp / PageDown and
 * the pad's LT / RT while focus is in it (through `appPmdPager`, the one
 * page-input owner every list shares), and an arrow off either end of a
 * page. Home and End reach the strip's first and last item. Each turn is
 * said once: "Items page 2 of 3". The strip is ONE stop of the HUD's group
 * order: ‹ and › are pointer controls (tabindex -1), since the keys above
 * already page it.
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
    imports: [
        LibGameButtonDirective,
        LibRovingToolbarDirective,
        LibRovingToolbarItemDirective,
        ItemIconComponent,
        HudIconComponent,
        PmdPagerDirective,
    ],
    host: {
        // After the roving toolbar's own keydown (it is a descendant): the
        // strip's cross-page moves land here (onStripKeydownCapture).
        '(keydown)': 'settleStripFocus()',
    },
    template: `
        <div
            class="strip"
            data-hud-group="items"
            appPmdPager
            (pmdPageTurn)="pageBy($event)"
            (wheel)="onWheel($event)"
            (pointerdown)="onPointerDown($event)"
            (pointerup)="onPointerUp($event)"
            (pointercancel)="onPointerCancel()">
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="pager prev"
                tabindex="-1"
                [disabled]="page() === 0"
                [attr.aria-label]="t('dungeon.hud.items.prev')"
                [title]="pageHint('dungeon.hud.items.prev', INPUT_ACTIONS.DIALOG_PAGE_PREV)"
                (mousedown)="$event.preventDefault()"
                (click)="pageBy(-1)">
                <app-hud-icon class="chevron" name="chevron-left" />
            </button>
            <div class="slots" libRovingToolbar [attr.aria-label]="toolbarLabel()">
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
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="pager next"
                tabindex="-1"
                [disabled]="page() >= pageCount() - 1"
                [attr.aria-label]="t('dungeon.hud.items.next')"
                [title]="pageHint('dungeon.hud.items.next', INPUT_ACTIONS.DIALOG_PAGE_NEXT)"
                (mousedown)="$event.preventDefault()"
                (click)="pageBy(1)">
                <app-hud-icon class="chevron" name="chevron-right" />
            </button>
            <span class="page-count" aria-hidden="true">{{ t('dungeon.hud.items.page', { page: page() + 1, total: pageCount() }) }}</span>
        </div>
        <div class="system" data-hud-group="system">
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="sys bag"
                [disabled]="bagEmpty()"
                [attr.aria-label]="bagLabel()"
                [title]="bagTitle()"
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

            /* The strip: ‹, the page of slots, › on one row, and the "2/3"
               count centered under the slots on a second (owner 2026-12-06:
               a count under › alone pushed that arrow up out of line with ‹).
               Both arrows sit in the first row only, so they share its
               height and center whatever the count's size. The whole of it
               takes the wheel and a sideways swipe (a vertical pan and a
               pinch stay the browser's). */
            .strip {
                pointer-events: auto;
                display: grid;
                grid-template-columns: auto auto auto;
                grid-template-areas:
                    'prev slots next'
                    '. count .';
                align-items: center;
                column-gap: 4px;
                row-gap: 2px;
                touch-action: pan-y pinch-zoom;
            }

            .prev {
                grid-area: prev;
            }

            .next {
                grid-area: next;
            }

            /* SC 2.5.8: 24 CSS px at every scale (--ui-target-min is real
               px here), and as tall as a slot */
            .pager {
                box-sizing: border-box;
                width: max(var(--ui-target-min, 24px), 26px);
                min-width: 0;
                height: max(var(--ui-target-min, 24px), 54px);
                min-height: 0;
                padding: 0;
                display: inline-flex;
                align-items: center;
                justify-content: center;
            }

            .chevron {
                --hud-icon-size: calc(12px * var(--ui-font-scale, 1));
            }

            .pager:disabled .chevron {
                color: var(--dhud-text-dim);
            }

            /* Text only, never a target (the pointer goes through to the
               strip's swipe). The bar has ~26 design px under the two rows
               of slots, so the line box is the font's own (0.625,
               UI_FONT_LINE_HEIGHT: digits and the slash are all
               Pokemon-MD's). The floor is the HUD's 12px rendered size
               (--pmd-hud-text-floor, raised on a touch screen for this
               font's small capitals), said in design space over the scale. */
            .page-count {
                grid-area: count;
                justify-self: center;
                pointer-events: none;
                color: var(--dhud-text);
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: max(
                    calc(var(--pmd-hud-text-floor, 12px) / var(--ui-scale, 1)),
                    calc(9px * var(--ui-font-scale, 1))
                );
                line-height: 0.625;
                font-variant-numeric: tabular-nums;
                white-space: nowrap;
            }

            .slots {
                grid-area: slots;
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
    private readonly bindings = inject(InputBindingsService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly trans = inject(TranslationService);
    private readonly announcer = inject(HudAnnouncerService);
    private readonly cdr = inject(ChangeDetectorRef);
    private readonly dir = inject(Directionality, { optional: true });
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

    protected readonly INPUT_ACTIONS = INPUT_ACTIONS;

    /**
     * Quick slot `slot` (0-based, on the page on show) was activated, on the
     * bag stack at `bagIndex` (the ground menu's `activateQuickSlot`).
     */
    readonly use = output<{ slot: number; bagIndex: number }>();
    readonly openBag = output<void>();
    readonly openMenu = output<void>();

    constructor() {
        // Capture, so it runs before the roving toolbar's own keydown: an
        // arrow off a page's end turns the page first (onStripKeydownCapture).
        this.host.addEventListener('keydown', this.onStripKeydownCapture, true);
        this.host.addEventListener('click', this.onClickCapture, true);
        inject(DestroyRef).onDestroy(() => {
            this.host.removeEventListener('keydown', this.onStripKeydownCapture, true);
            this.host.removeEventListener('click', this.onClickCapture, true);
        });
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    /** Every usable stack, in the bar's order. */
    readonly slots = computed(() => quickItemSlots(this.store.inventory()));

    /** How many pages the stacks fill (one at least). */
    readonly pageCount = computed(() => quickPageCount(this.slots().length));

    /** The page the player asked for; `page` holds it in range as the bag shrinks. */
    private readonly pageAsked = signal(0);

    /** The page on show (0-based). */
    readonly page = computed(() => clampPage(this.pageAsked(), this.pageCount()));

    /** Eight cells of the page on show: a slot or null for an empty one. */
    protected readonly cells = computed((): (QuickSlot | null)[] => quickItemPage(this.slots(), this.page()));

    /** "Quick items", and the page once there is more than one. */
    protected readonly toolbarLabel = computed(() =>
        this.pageCount() > 1
            ? this.t('dungeon.hud.items.aria_paged', { page: this.page() + 1, total: this.pageCount() })
            : this.t('dungeon.hud.items.aria'),
    );

    /** Items in the bag, every stack counted. */
    protected readonly bagCount = computed(() =>
        this.store.inventory().reduce((sum, stack) => sum + Math.max(0, stack.count), 0),
    );

    /** Nothing in the bag: Bag is disabled rather than opening the main menu. */
    readonly bagEmpty = computed(() => this.store.inventory().length === 0);

    /** The bag key's name ("I", `dhud.bag`), or '' when the player unbound it. */
    private bagKeyName(): string {
        const token = this.bindings.keysFor(INPUT_ACTIONS.DUNGEON_BAG)[0];
        return token ? keyName(token, (k, params) => this.t(k, params)) : '';
    }

    /**
     * "Bag (I), 12 items": the Bag button's accessible name, with the key
     * that presses it (doc 69 §6.2). Empty, it is "Bag, empty" alone: the
     * key opens nothing then either.
     */
    protected bagLabel(): string {
        const count = this.bagCount();
        if (this.bagEmpty()) return this.t('dungeon.hud.items.bag_empty_aria', { count });
        const key = this.bagKeyName();
        return key
            ? this.t('dungeon.hud.items.bag_key_aria', { key, count })
            : this.t('dungeon.hud.items.bag_aria', { count });
    }

    /** "Bag (I)" as the button's tooltip, or "The bag is empty". */
    protected bagTitle(): string {
        if (this.bagEmpty()) return this.t('dungeon.hud.items.bag_empty');
        const key = this.bagKeyName();
        return key ? this.t('dungeon.hud.items.bag_key', { key }) : this.t('dungeon.hud.items.bag');
    }

    /** Bag, unless it is empty (the button is disabled then; a key cannot get round it). */
    pressBag(): void {
        if (this.bagEmpty()) return;
        this.openBag.emit();
    }

    /** The bag index cell `index` (0-based) of the page on show points at, or null. */
    bagIndexFor(index: number): number | null {
        return this.cells()[index]?.bagIndex ?? null;
    }

    /**
     * One page back (-1) or on (1): ‹ and ›, PageUp / PageDown, LT / RT, a
     * wheel gesture or a swipe. Nothing past either end. Focus moves only if
     * it was already on a slot (doc 86 §2.7): it stays in the same cell, or
     * the last filled one on a short last page.
     */
    pageBy(direction: PageDirection): void {
        const next = clampPage(this.page() + direction, this.pageCount());
        if (next === this.page()) return;
        const from = this.slotIndexOf(this.host.ownerDocument.activeElement);
        this.showPage(next);
        if (from !== null) this.focusSlot(Math.min(from, this.filledOn(next) - 1));
    }

    /** Show page `page` and say so ("Items page 2 of 3"). */
    private showPage(page: number): void {
        this.pageAsked.set(page);
        this.announcer.announce(
            this.t('dungeon.hud.items.page_aria', { page: page + 1, total: this.pageCount() }),
        );
    }

    /** How many cells of page `page` hold a slot. */
    private filledOn(page: number): number {
        return quickItemPage(this.slots(), page).filter(cell => cell !== null).length;
    }

    /** Render now, then put focus on cell `index` (0-based) of the page on show. */
    private focusSlot(index: number): void {
        this.cdr.detectChanges();
        this.host.querySelector<HTMLElement>(`button[data-quick-slot="${index + 1}"]`)?.focus();
    }

    /** The 0-based cell `el` is (or is inside), or null when it is no slot of this strip. */
    private slotIndexOf(el: Element | null): number | null {
        const slot = el instanceof Element ? el.closest<HTMLElement>('button[data-quick-slot]') : null;
        if (!slot || !this.host.contains(slot)) return null;
        const n = Number(slot.dataset['quickSlot']);
        return Number.isInteger(n) && n > 0 ? n - 1 : null;
    }

    /** A cross-page move decided in the capture phase, landed after the toolbar's. */
    private pendingFocus: number | null = null;

    /**
     * The strip's keys (doc 86 §3) that the roving toolbar does not answer
     * the strip's way: an arrow off a page's end, Home / End over more than
     * one page, and Up / Down a row. The page turns here, before the
     * toolbar's own handler moves focus inside the page it sees; the cell is
     * focused after it (`settleStripFocus`). The event is never stopped:
     * only its default is, so Phaser's window listener still sees the key.
     */
    private readonly onStripKeydownCapture = (event: KeyboardEvent): void => {
        this.pendingFocus = null;
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const slot = this.slotIndexOf(event.target as Element | null);
        if (slot === null) return;
        const rtl = this.dir?.value === 'rtl';
        const counts = Array.from({ length: this.pageCount() }, (_, page) => this.filledOn(page));
        const move = quickStripMove(event.key, { page: this.page(), slot }, counts, {
            forward: rtl ? 'ArrowLeft' : 'ArrowRight',
            backward: rtl ? 'ArrowRight' : 'ArrowLeft',
        });
        if (move === null) return;
        event.preventDefault();
        if (move === 'stay') return;
        if (move.page !== this.page()) this.showPage(move.page);
        this.pendingFocus = move.slot;
    };

    /** After the toolbar's keydown: land a move `onStripKeydownCapture` planned. */
    protected settleStripFocus(): void {
        const slot = this.pendingFocus;
        this.pendingFocus = null;
        if (slot !== null) this.focusSlot(slot);
    }

    /** "Previous items (Page Up or LT button)": the name, its key and its pad button. */
    protected pageHint(labelKey: string, action: InputAction): string {
        const label = this.t(labelKey);
        const t = (key: string, params?: object) => this.t(key, params);
        const token = this.bindings.keysFor(action)[0];
        const button = this.bindings.buttonsFor(action)[0];
        if (token === undefined || button === undefined) return label;
        return this.t('dungeon.hud.items.page_hint', {
            label,
            key: keyName(token, t),
            pad: padButtonName(button, t, this.inputDevice.padFamily()),
        });
    }

    // ─── wheel and swipe (doc 86 §4) ───

    /** When the last wheel event over the strip came (performance.now()). */
    private lastWheelAt = Number.NEGATIVE_INFINITY;

    /** One page per wheel gesture: the events inside one gesture after its first turn nothing. */
    protected onWheel(event: WheelEvent): void {
        const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
        if (delta === 0) return;
        event.preventDefault();
        const now = performance.now();
        const fresh = now - this.lastWheelAt >= BALANCE.quickBarWheelGapMs;
        this.lastWheelAt = now;
        if (fresh) this.pageBy(delta > 0 ? 1 : -1);
    }

    private swipe: { id: number; x: number; y: number } | null = null;
    /** A swipe turned the page: the click its lift may still send is not a slot press. */
    private swallowClick = false;

    protected onPointerDown(event: PointerEvent): void {
        this.swallowClick = false;
        this.swipe = event.pointerType === 'mouse' ? null : { id: event.pointerId, x: event.clientX, y: event.clientY };
    }

    protected onPointerUp(event: PointerEvent): void {
        const from = this.swipe;
        this.swipe = null;
        if (!from || from.id !== event.pointerId) return;
        const dx = event.clientX - from.x;
        const dy = event.clientY - from.y;
        if (Math.abs(dx) < BALANCE.quickBarSwipeMinPx || Math.abs(dx) <= Math.abs(dy)) return;
        this.swallowClick = true;
        // The strip follows the finger: a swipe to the left brings the next page in
        const rtl = this.dir?.value === 'rtl';
        this.pageBy((dx < 0) !== rtl ? 1 : -1);
    }

    protected onPointerCancel(): void {
        this.swipe = null;
    }

    private readonly onClickCapture = (event: MouseEvent): void => {
        if (!this.swallowClick) return;
        this.swallowClick = false;
        event.preventDefault();
        event.stopPropagation();
    };

    /** "Oran Berry, 3, Shift + 1" (doc 69 §6.1): the key is the cell's, on the page on show. */
    protected slotLabel(slot: QuickSlot, index: number): string {
        const item = getItemDef(slot.itemKey)?.name ?? slot.itemKey;
        const token = this.bindings.keysFor(DUNGEON_ITEM_ACTIONS[index])[0];
        const key = token ? keyName(token, (k, params) => this.t(k, params)) : '';
        return key
            ? this.t('dungeon.hud.items.slot_aria', { item, count: slot.count, key })
            : `${item}, ${slot.count}`;
    }
}
