import type { ElementRef} from '@angular/core';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DOCUMENT } from '@angular/common';
import { LibGameButtonDirective, LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonTurnStore } from '../../lib/turn-system';
import { resolveQuickSlots } from '../../../../shared/lib/quick-slots/quick-slots';
import { PhoneLayoutService } from '../../services/phone-layout/phone-layout.service';
import { QuickSlotsService } from '../../services/quick-slots/quick-slots.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { PageOwnerService } from '../../../../core/services/input/page-owner.service';
import { UiSfxService } from '../../../../core/services/ui-sfx/ui-sfx.service';
import { UI_SFX_VOLUME } from '../../../../shared/config/ui-sfx.config';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { ItemIconComponent } from '../../../../shared/components/item-icon/item-icon.component';
import { PAGE_LANGUAGE } from '../../../../core/services/i18n/page-language';
import { keepQuickWheelInHud } from './quick-wheel-fit';
import { itemWheelShapes } from './quick-wheel-layout';
import { quickCellLabel, quickCells, quickItemName, quickSlotKey, type QuickCell } from './quick-items';

/** A spoke's place on its diamond. */
type WheelDir = 'up' | 'right' | 'down' | 'left';
const DIRS: readonly WheelDir[] = ['up', 'right', 'down', 'left'];

/**
 * Which slot (0-based) and pad button each spoke is, per diamond.
 *
 * The face diamond holds slots 1-4 in the move wheel's slot order (its
 * `DIR_TO_SLOT`: up, right, down, left), each on the face button in that
 * place: Y, B, A, X. The d-pad diamond holds slots 5-8 the same way round.
 */
export const ITEM_WHEEL_SPOKES: Readonly<Record<'face' | 'dpad', Readonly<Record<WheelDir, { slot: number; button: number }>>>> = {
    face: {
        up: { slot: 0, button: LibGamepadButton.Y },
        right: { slot: 1, button: LibGamepadButton.B },
        down: { slot: 2, button: LibGamepadButton.A },
        left: { slot: 3, button: LibGamepadButton.X },
    },
    dpad: {
        up: { slot: 4, button: LibGamepadButton.DPAD_UP },
        right: { slot: 5, button: LibGamepadButton.DPAD_RIGHT },
        down: { slot: 6, button: LibGamepadButton.DPAD_DOWN },
        left: { slot: 7, button: LibGamepadButton.DPAD_LEFT },
    },
};

/** Pad actions, namespaced (never the move wheel's, the ground menu's or a dialog's). */
const PAD_HOLD = 'itemWheelHold';
/** The slot actions, by slot (index n picks slot n + 1), one per quick slot. */
const PAD_SLOT_ACTIONS: readonly string[] = [
    'itemWheelSlot1',
    'itemWheelSlot2',
    'itemWheelSlot3',
    'itemWheelSlot4',
    'itemWheelSlot5',
    'itemWheelSlot6',
    'itemWheelSlot7',
    'itemWheelSlot8',
];
const padSlotAction = (slot: number) => PAD_SLOT_ACTIONS[slot];

interface Spoke {
    readonly dir: WheelDir;
    readonly cell: QuickCell;
    /** The pad button that picks it, as the pad in hand prints it; '' on touch. */
    readonly glyph: string;
}

/**
 * The quick item wheel (#6105, owner 2026-12-09, option A): the
 * controller's way to the eight quick slots. HOLD RT to fan them out, pick
 * one, let go. LT alone is the move wheel's (`DungeonMoveWheelComponent`),
 * and neither opens while the other is open.
 *
 * Laid out like the pad: slots 1-4 on a diamond on the face-button side
 * (Y up, B right, A down, X left, the move wheel's order), slots 5-8 on a
 * second diamond on the d-pad side (up, right, down, left). The left stick
 * picks among 1-4 as it does among the moves. Each spoke shows the item's
 * icon, name and count and the glyph of the button that picks it; an empty
 * spoke reads "Empty: choose an item", and an item with none left is dimmed
 * with 0. Each spoke is named exactly as the bar's slot is
 * (`quickCellLabel`).
 *
 * A pick does exactly what pressing that slot on the bar does, because it
 * IS that press: it goes through `QuickSlotsService.press`, which the HUD
 * overlay answers with the bar's own `press` (the stack's action list, or
 * instant use; "choose for slot n" for an empty slot; "none left" said
 * through the HUD announcer; the sticky refusal), and the ground menu opens
 * it with `activateQuickSlot` / `chooseForQuickSlot`. The wheel lives
 * outside the HUD overlay, so the service is the way across.
 *
 * The open flag: while open, a quick wheel is open, and this one says so
 * with the store's one wheel flag (`setMoveWheelOpen`), the same the move
 * wheel holds. The scene, the chat, the emote ring and the touch deck
 * already stand down for it, which is what stops A from attacking while it
 * picks slot 3. The ground menu refuses to open while it is up, so a pick
 * lets go of it BEFORE handing the slot over. The handover waits for the
 * end of the pad press (a microtask): every pad action of one press fires
 * in one go, and the ground menu's own A must not answer the same press.
 * With RT still down the flag is then held again, as the move wheel holds
 * it after a cast, so the face button that picked cannot reach the floor
 * on the frame after (the scene keeps its button edges only while
 * captured). It is let go on RT's release, or as soon as the store says
 * the ground menu or a dialog has the input: the scene stays captured
 * throughout, and the menu takes the pad and focus from there.
 *
 * Touch: the deck's R pill presses a virtual RT, and on touch the wheel
 * LATCHES (a tap, not a hold): tap a spoke to pick, tap outside to cancel.
 * There is no keyboard way in: the keyboard has Shift+1-8.
 *
 * Looks, sits, sizes and magnifies exactly as the move wheel does: the two
 * share `quick-wheel.scss` whole (the screen-space font rule, the one
 * opacity fade, the panel), and this file adds only the two diamonds and
 * what an item spoke holds. On a computer both are pulled into the room
 * between the HUD's panels too (`keepQuickWheelInHud`).
 */
@Component({
    selector: 'app-dungeon-item-wheel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, ItemIconComponent],
    template: `
        @if (open()) {
        <!-- touchstart preventDefault, as on the move wheel: a spoke closes
             the wheel on its pointerdown, and its touchend never reaches
             window. -->
        <div
            class="wheel-backdrop"
            [class.tappable]="tapMode()"
            (pointerdown)="onBackdrop($event)"
            (touchstart)="$event.preventDefault()">
            <!-- Each spoke is a HUD piece a floating panel never covers
                 (#6128), as the move wheel's are; the box round them and the
                 backdrop are not. -->
            <div #wheel class="wheel" role="dialog" [attr.aria-label]="t('dungeon.hud.item_wheel.aria')">
                @for (side of sides(); track side.key) {
                <div class="diamond {{ side.key }}">
                    @for (spoke of side.spokes; track spoke.dir) {
                    <button
                        type="button"
                        libGameBtn
                        variant="card"
                        class="spoke {{ spoke.dir }}"
                        data-hud-obstacle
                        [class.empty]="spoke.cell.kind === 'empty'"
                        [class.spent]="spoke.cell.kind === 'spent'"
                        [attr.data-quick-slot]="spoke.cell.slot + 1"
                        [attr.aria-disabled]="spoke.cell.kind === 'spent' ? 'true' : null"
                        [attr.aria-label]="spokeLabel(spoke.cell)"
                        (pointerdown)="onSpoke($event, spoke.cell.slot)">
                        @if (spoke.glyph || spoke.cell.item) {
                        <span class="top">
                            @if (spoke.glyph) {
                            <span class="key" aria-hidden="true">{{ spoke.glyph }}</span>
                            }
                            @if (spoke.cell.item; as item) {
                            <app-item-icon class="icon" [itemId]="item.itemKey" />
                            }
                        </span>
                        }
                        @if (spoke.cell.item; as item) {
                        <span class="name">{{ itemName(item.itemKey) }}</span>
                        <span class="count">{{ countText(spoke.cell) }}</span>
                        } @else {
                        <span class="name choose">{{ t('dungeon.hud.item_wheel.empty') }}</span>
                        }
                    </button>
                    }
                    @if (side.key === 'face') {
                    <div class="hint">{{ hint() }}</div>
                    }
                </div>
                }
            </div>
        </div>
        }
    `,
    // The move wheel's layout, whole (#6105): read it before changing any
    // length here.
    styleUrls: ['./quick-wheel.scss'],
    styles: [
        `
            /*
             * Two diamonds, laid out like the pad: the d-pad's on the left
             * half, the face buttons' on the right, a 1em gap between. Each
             * is the containing block of its four spokes, so the shared
             * compass (quick-wheel.scss) sits in it as the move wheel's sits
             * in the whole box, and the 32% that keeps four spokes clear of
             * each other is 32% of a diamond. The one place the two meet is
             * the inner left and right spokes, side by side across the gap.
             * Upright (a phone held in portrait) there is no room for two
             * across, so they stack: slots 1-4 above, 5-8 below.
             */
            .diamond {
                position: absolute;
                inset: 0;
            }
            .diamond.dpad {
                right: calc(50% + 0.5em);
            }
            .diamond.face {
                left: calc(50% + 0.5em);
            }
            @media (orientation: portrait) {
                .diamond.dpad {
                    right: 0;
                    top: calc(50% + 0.5em);
                }
                .diamond.face {
                    left: 0;
                    bottom: calc(50% + 0.5em);
                }
            }
            /* Placed by quick-wheel-fit.ts, in px of the whole wheel's box:
               the diamonds are no box of their own then. */
            .wheel.fitted .diamond {
                position: static;
            }
            /* The short card (a low window at the largest text): the glyph,
               the icon and the count on one line, the name under them. */
            .wheel.compact .spoke {
                flex-flow: row wrap;
                justify-content: center;
                gap: 0.15em 0.4em;
            }
            .wheel.compact .name {
                order: 1;
                flex-basis: 100%;
            }
            /* An empty slot is a control (it opens the bag to choose one),
               so it is not dimmed as the move wheel's empty slot is: the
               dashed frame says "nothing here yet", as on the bar. */
            .diamond .spoke.empty {
                opacity: 1;
                border-style: dashed;
            }
            /* The pad glyph and the item's art share the first row, so a
               spoke is a line shorter than a stack of the two. */
            .top {
                display: flex;
                align-items: center;
                justify-content: center;
                gap: 0.25em;
            }
            .icon {
                width: 1.2em;
                height: 1.2em;
            }
            /* Assigned, none left: the art dimmed with its 0, never colour
               alone (the name says "none left"). The button's own
               aria-disabled look dims the rest. */
            .spoke.spent .icon {
                filter: grayscale(1);
            }
            .name {
                font-size: max(14px, 1em);
                line-height: 1.15;
                /* Long names wrap rather than widening the spoke. */
                overflow-wrap: anywhere;
            }
            /* "Empty: choose an item" is a hint, not a name: the hint's size. */
            .name.choose {
                font-size: max(14px, 0.8em);
                line-height: 1.25;
                color: var(--dhud-text-dim);
            }
            .count {
                /* The times sign is drawn by the fallback face, so the
                   line states a box that fits it. */
                font-size: max(14px, 0.75em);
                line-height: 1.2;
                font-variant-numeric: tabular-nums;
            }
        `,
    ],
})
export class DungeonItemWheelComponent {
    private readonly store = inject(DungeonTurnStore);
    private readonly quickSlots = inject(QuickSlotsService);
    private readonly dialogService = inject(DialogService);
    private readonly layout = inject(PhoneLayoutService);
    private readonly pageOwners = inject(PageOwnerService);
    private readonly uiSfx = inject(UiSfxService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly bindings = inject(InputBindingsService);
    private readonly document = inject(DOCUMENT);
    private readonly destroyRef = inject(DestroyRef);
    private readonly trans = inject(TranslationService);
    /** Read by `t()`, so everything it translates follows a language switch. */
    private readonly language = inject(PAGE_LANGUAGE);

    protected readonly open = signal(false);
    private readonly wheel = viewChild<ElementRef<HTMLElement>>('wheel');
    /** One pick per hold: set by a pick, cleared by the next open. */
    private picked = false;
    /** RT (or the R pill) is down: what a pick that opened nothing holds the flag until. */
    private triggerDown = false;
    /**
     * This wheel holds the store's wheel flag. The move wheel holds the same
     * one, so a release of RT must never clear the flag the move wheel holds.
     */
    private holding = false;
    /** A pick handed the slot over with RT still down: the flag waits for whatever opened. */
    private readonly handingOver = signal(false);

    /** Phones and tablets: the R pill is a tap, so the wheel latches. */
    protected readonly tapMode = this.inputDevice.isTouch;

    /** The eight cells, as the bar reads them: the player's slots against the bag as it is now. */
    private readonly cells = computed(() => quickCells(resolveQuickSlots(this.quickSlots.slots(), this.store.inventory())));

    /** The two diamonds, face buttons first (slots 1-4 lead in reading order). */
    protected readonly sides = computed(() => {
        const cells = this.cells();
        // A pad glyph, in the printing of the pad in hand; nothing on touch,
        // where a finger picks and no button does.
        const glyph = (button: number) => (this.tapMode() ? '' : this.inputDevice.padGlyph(button));
        return (['face', 'dpad'] as const).map(key => ({
            key,
            spokes: DIRS.map((dir): Spoke => {
                const { slot, button } = ITEM_WHEEL_SPOKES[key][dir];
                return { dir, cell: cells[slot], glyph: glyph(button) };
            }),
        }));
    });

    constructor() {
        keepQuickWheelInHud(this.wheel, this.sides, measure =>
            itemWheelShapes({
                hint: measure.hint,
                cards: (width, compact) => {
                    // The order the template draws them in: the face diamond, then the d-pad's.
                    const [up, right, down, left, dUp, dRight, dDown, dLeft] = measure.cards(width, compact);
                    return { face: { up, right, down, left }, dpad: { up: dUp, right: dRight, down: dDown, left: dLeft } };
                },
            }),
        );
        // The ground menu (or a dialog) took the pick: it owns the input now,
        // and it answers nothing while a wheel holds the flag.
        effect(() => {
            if (!this.handingOver()) return;
            if (!this.store.groundMenuOpen() && !this.dialogService.hasOpenDialogs()) return;
            untracked(() => {
                this.handingOver.set(false);
                this.release();
            });
        });
        this.registerPad();
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(e => {
                if (e.action === PAD_HOLD) {
                    if (e.type === 'down') {
                        this.triggerDown = true;
                        // One pull, one meaning (doc 86 §2.4, §6 row 5): RT
                        // pages whatever holds focus and pages (the quick
                        // strip, the requests card), so it opens no wheel
                        // there, in focus mode or out of it.
                        if (!this.pageOwners.active()) this.tryOpen();
                    } else {
                        this.triggerDown = false;
                        // Touch LATCHES: the R pill is a tap, and closing on
                        // its release would shut the wheel before a finger
                        // reached a spoke. A spoke or the backdrop closes it.
                        if (!this.tapMode()) this.close();
                    }
                    return;
                }
                if (e.type !== 'down' || !this.open()) return;
                const slot = PAD_SLOT_ACTIONS.indexOf(e.action);
                if (slot >= 0) this.pick(slot);
            });

        // The left stick picks among slots 1-4, as it picks a move: flick it
        // toward a spoke (one pick per hold, so a push never fires twice).
        this.gamepad
            .analog()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(a => {
                if (!this.open()) return;
                const { x, y } = a.leftStick;
                const STICK = 0.6;
                if (Math.abs(x) < STICK && Math.abs(y) < STICK) return;
                const dir: WheelDir = Math.abs(x) >= Math.abs(y) ? (x > 0 ? 'right' : 'left') : y > 0 ? 'down' : 'up';
                this.pick(ITEM_WHEEL_SPOKES.face[dir].slot);
            });

        this.document.addEventListener('keydown', this.onKeyDown, true);
        this.destroyRef.onDestroy(() => {
            this.document.removeEventListener('keydown', this.onKeyDown, true);
            this.gamepad.unregisterAction(PAD_HOLD);
            for (const action of PAD_SLOT_ACTIONS) this.gamepad.unregisterAction(action);
            this.close();
        });
    }

    protected t(key: string, params?: object): string {
        this.language();
        return String(this.trans.instant(key, params));
    }

    /**
     * "RT · quick items (LT · moves)": both wheels taught on each, in the
     * printing of the pad in hand. Read at render (a method, not a
     * computed) so a language switch re-reads it.
     */
    protected hint(): string {
        const pad = this.t('dungeon.hud.item_wheel.hint.gamepad', {
            rt: this.inputDevice.padGlyph(LibGamepadButton.RT),
            lt: this.inputDevice.padGlyph(LibGamepadButton.LT),
        });
        return this.inputDevice.choose(pad, pad, this.t('dungeon.hud.item_wheel.hint.touch'));
    }

    /** The bar's name for the slot, key and all ("Oran Berry, 3, Shift + 1"). */
    protected spokeLabel(cell: QuickCell): string {
        const t = (key: string, params?: object) => this.t(key, params);
        return quickCellLabel(cell, t, quickSlotKey(this.bindings, cell.slot, t));
    }

    protected itemName(itemKey: string): string {
        return quickItemName(itemKey, (key, params) => this.t(key, params));
    }

    /** "×3", "×0" for none left, and the bag's Stuck mark for a stuck stack. */
    protected countText(cell: QuickCell): string {
        if (cell.kind === 'spent') return this.t('dungeon.hud.item_wheel.count', { count: 0 });
        if (cell.item?.sticky) return this.t('story.bag.sticky.marker');
        return this.t('dungeon.hud.item_wheel.count', { count: cell.item?.count ?? 0 });
    }

    /** Pick by tapping (or clicking) the spoke. */
    protected onSpoke(event: PointerEvent, slot: number): void {
        event.preventDefault();
        event.stopPropagation();
        this.pick(slot);
    }

    /** Tap outside the spokes: cancel, the mobile dismiss. */
    protected onBackdrop(event: PointerEvent): void {
        if (!this.tapMode()) return;
        event.preventDefault();
        event.stopPropagation();
        this.playSound('menuCancel');
        this.close();
    }

    private registerPad(): void {
        this.gamepad.registerAction(PAD_HOLD, { gamepad: { buttons: [LibGamepadButton.RT] } });
        for (const key of ['face', 'dpad'] as const) {
            for (const dir of DIRS) {
                const { slot, button } = ITEM_WHEEL_SPOKES[key][dir];
                this.gamepad.registerAction(padSlotAction(slot), { gamepad: { buttons: [button] } });
            }
        }
    }

    /** Escape cancels a latched (touch) wheel; a held one closes on its release. */
    private readonly onKeyDown = (e: KeyboardEvent): void => {
        if (!this.open() || !this.tapMode() || e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        this.playSound('menuCancel');
        this.close();
    };

    /** Open only when the player can act, and never over the move wheel. */
    /** At the largest text size the log steps aside for the eight cards (`PhoneLayoutService.logAway`). */
    private setOpen(open: boolean): void {
        this.open.set(open);
        this.layout.setItemWheelUp(open);
    }

    private tryOpen(): void {
        if (this.open()) return;
        if (!this.store.dungeonActive() || !this.store.isPlayerTurn()) return;
        if (this.store.groundMenuOpen() || this.store.hudFocusActive() || this.dialogService.hasOpenDialogs()) return;
        if (this.store.moveWheelOpen()) return;
        this.picked = false;
        this.setOpen(true);
        this.hold();
        this.playSound('menuSelect');
    }

    private close(): void {
        this.setOpen(false);
        this.handingOver.set(false);
        this.release();
    }

    /** A quick wheel is open: the store's one wheel flag, held by this wheel. */
    private hold(): void {
        this.holding = true;
        this.store.setMoveWheelOpen(true);
    }

    private release(): void {
        if (!this.holding) return;
        this.holding = false;
        this.store.setMoveWheelOpen(false);
    }

    /**
     * Press slot `slot` as the bar would, once per hold. The wheel hides at
     * once; the flag is let go and the slot handed over when this pad press
     * has finished firing (see the class comment).
     */
    private pick(slot: number): void {
        if (this.picked || !this.open()) return;
        const cell = this.cells()[slot];
        if (!cell) return;
        this.picked = true;
        this.playSound(cell.kind === 'spent' ? 'menuCancel' : 'menuConfirm');
        this.setOpen(false);
        queueMicrotask(() => {
            // The ground menu refuses while the flag is up: clear it first.
            this.release();
            this.quickSlots.press(slot);
            // RT still down: capture again until it is let go, or until the
            // ground menu or a dialog reports it has the input (the effect).
            if (this.tapMode() || !this.triggerDown) return;
            this.hold();
            this.handingOver.set(true);
        });
    }

    /** Through `UiSfxService`: never throws. */
    private playSound(type: 'menuSelect' | 'menuConfirm' | 'menuCancel'): void {
        this.uiSfx.play(type, { volume: UI_SFX_VOLUME.menuNav });
    }
}
