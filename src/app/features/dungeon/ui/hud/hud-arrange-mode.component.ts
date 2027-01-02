import { A11yModule } from '@angular/cdk/a11y';
import { ChangeDetectionStrategy, Component, DOCUMENT, DestroyRef, ElementRef, afterRenderEffect, computed, inject, input, signal, untracked, viewChildren } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
    LibGameButtonDirective,
    LibGameDragHandleDirective,
    LibGameGlyphComponent,
    LibGamepadButton,
    LibGamepadService,
    type LibGameDragDelta,
    type LibGameDragEnd,
} from '@singularity/ngx-ui';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { injectText } from '../../../../core/services/i18n/inject-text';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService, type InputDevice } from '../../../../core/services/input/input-device.service';
import { provideInputGlyphDevice } from '../../../../core/services/input/input-glyph-device';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DIALOG_TAB_ACTIONS, INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { nearestInDirection, type NavDirection } from '../../../../shared/lib/input/nearest-in-direction';
import type { NoticeRect } from '../../../../shared/lib/screen-notice/screen-notice-placement';
import { HudArrangeService } from '../../services/hud-arrange/hud-arrange.service';
import { PhoneLayoutService } from '../../services/phone-layout/phone-layout.service';
import {
    HUD_NINE,
    arrangeable,
    besideBar,
    canHide,
    canStand,
    growsTo,
    hiddenMovesBox,
    isChanged,
    isHidden,
    land,
    nineBox,
    nineOf,
    onScreen,
    percent,
    resize,
    reveal,
    sameBox,
    shiftRect,
    sizeAxes,
    step,
    type HudArrangePiece,
    type HudChange,
    type HudChosen,
    type HudNine,
    type HudSizeAxis,
} from './hud-arrange';
import type { HudArranger } from './hud-arranger';

const PIECE_KEYS: Readonly<Record<HudArrangePiece, string>> = {
    party: 'dungeon.hud.arrange.piece.party',
    vitals: 'dungeon.hud.arrange.piece.vitals',
    floor: 'dungeon.hud.arrange.piece.floor',
    minimap: 'dungeon.hud.arrange.piece.minimap',
    requests: 'dungeon.hud.arrange.piece.requests',
    toolbar: 'dungeon.hud.arrange.piece.toolbar',
    'move-bar': 'dungeon.hud.arrange.piece.move-bar',
    log: 'dungeon.hud.arrange.piece.log',
};
const PLACE_KEYS: Readonly<Record<HudNine, string>> = {
    'top-left': 'dungeon.hud.arrange.place.top-left', top: 'dungeon.hud.arrange.place.top', 'top-right': 'dungeon.hud.arrange.place.top-right',
    left: 'dungeon.hud.arrange.place.left', middle: 'dungeon.hud.arrange.place.middle', right: 'dungeon.hud.arrange.place.right',
    'bottom-left': 'dungeon.hud.arrange.place.bottom-left', bottom: 'dungeon.hud.arrange.place.bottom', 'bottom-right': 'dungeon.hud.arrange.place.bottom-right',
};
/** The map has the one size, so it is only that. */
const SIZE_KEYS: Readonly<Record<HudSizeAxis, string>> = { width: 'dungeon.hud.arrange.width', height: 'dungeon.hud.arrange.height' };

/** How the piece in the frame is moved, by what the player has in hand. */
const MOVE_KEYS: Readonly<Record<InputDevice, string>> = {
    keyboard: 'dungeon.hud.arrange.move.keyboard', gamepad: 'dungeon.hud.arrange.move.gamepad', touch: 'dungeon.hud.arrange.move.touch',
};

/** What a player should know before hiding it, or why it cannot be. */
const NOTE_KEYS: Readonly<Partial<Record<HudArrangePiece, string>>> = {
    vitals: 'dungeon.hud.arrange.note.vitals', party: 'dungeon.hud.arrange.note.party', log: 'dungeon.hud.arrange.note.log',
};

const PAD = {
    PREV: 'hudArrangePrev', NEXT: 'hudArrangeNext', UP: 'hudArrangeUp', DOWN: 'hudArrangeDown', LEFT: 'hudArrangeLeft', RIGHT: 'hudArrangeRight',
    CONFIRM: 'hudArrangeConfirm', BACK: 'hudArrangeBack',
} as const;
const PAD_WALK: Readonly<Record<string, NavDirection>> = { [PAD.UP]: 'up', [PAD.DOWN]: 'down', [PAD.LEFT]: 'left', [PAD.RIGHT]: 'right' };
const ARROWS: Readonly<Record<string, readonly [number, number]>> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
const SIZE_BY_KEY: Readonly<Record<string, 1 | -1>> = { '+': 1, '=': 1, '-': -1, _: -1 };

/** A piece in the player's hand, or its corner. */
interface Held {
    readonly id: HudArrangePiece;
    readonly corner: boolean;
    /** Where it was drawn when it was picked up. */
    readonly from: NoticeRect;
    /** How far it has gone, design px. */
    readonly dx: number;
    readonly dy: number;
}

/**
 * The dungeon HUD's arrange mode (doc 116 §7): a frame on every piece, to drag
 * or to size by its corner, and a panel over the leader that does all of it
 * without a drag. The HUD under it is out of reach while it is up, and the
 * floor waits as it does for a menu. Every change is kept at once; Undo takes
 * back one at a time.
 */
@Component({
    selector: 'app-hud-arrange-mode',
    imports: [A11yModule, LibGameButtonDirective, LibGameDragHandleDirective, LibGameGlyphComponent],
    providers: [provideInputGlyphDevice()],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        class: 'lib-game-focus-strong',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': 'hud-arrange-title',
        // A press on nothing leaves focus where it was.
        '(mousedown)': 'onMouseDown($event)',
    },
    template: `
        <div class="mode" cdkTrapFocus>
            @if (shadow(); as box) {
            <div class="shadow" aria-hidden="true" [style.left.px]="box.left" [style.top.px]="box.top"
                [style.width.px]="box.right - box.left" [style.height.px]="box.bottom - box.top"></div>
            }
            @if (movesBox(); as box) {
            <!-- The bar has the frame: it is picked, moved and shown again there. -->
            <div class="frame out moves" aria-hidden="true" [style.left.px]="box.left" [style.top.px]="box.top"
                [style.width.px]="box.right - box.left" [style.height.px]="box.bottom - box.top"><span class="tag">{{ t('dungeon.hud.moves.aria') }}<br>{{ t('dungeon.hud.arrange.hidden') }}</span></div>
            }
            @for (frame of frames(); track frame.id) {
            <div class="frame" [class.picked]="frame.id === picked()" [class.out]="frame.out" [attr.data-piece]="frame.id"
                [style.left.px]="frame.box.left" [style.top.px]="frame.box.top"
                [style.width.px]="frame.box.right - frame.box.left" [style.height.px]="frame.box.bottom - frame.box.top">
                <button
                    #grab
                    type="button"
                    libGameBtn
                    variant="ghost"
                    class="grab"
                    libGameDragHandle
                    [step]="stepPx"
                    [largeStep]="largeStepPx"
                    [attr.tabindex]="frame.id === picked() ? 0 : -1"
                    [attr.aria-current]="frame.id === picked() ? 'true' : null"
                    [aria-label]="frame.name"
                    aria-describedby="hud-arrange-hint"
                    (pointerdown)="pick(frame.id)"
                    (dragStart)="hold(frame.id, false)"
                    (dragMove)="carry($event)"
                    (dragEnd)="letGo($event)"></button>
                @if (frame.out) {
                <span class="tag" aria-hidden="true">{{ t(pieceKeys[frame.id]) }}<br>{{ t('dungeon.hud.arrange.hidden') }}</span>
                }
                @if (frame.changed) {
                <span class="dot" aria-hidden="true"></span>
                }
                @if (frame.sized) {
                <!-- For a pointer alone: the panel's − and + size it for everyone. -->
                <button
                    type="button"
                    libGameBtn
                    variant="ghost"
                    class="corner"
                    [class.left]="frame.grows.x === 'left'"
                    [class.up]="frame.grows.y === 'up'"
                    libGameDragHandle
                    mode="resize"
                    tabindex="-1"
                    aria-hidden="true"
                    (pointerdown)="pick(frame.id)"
                    (dragStart)="hold(frame.id, true)"
                    (dragMove)="carry($event)"
                    (dragEnd)="letGo($event)"><span class="grip"></span></button>
                }
            </div>
            }
            <p id="hud-arrange-hint" class="sr-only">{{ t('dungeon.hud.arrange.hint') }}</p>

            <section class="panel" [style.left.px]="middle()?.x" [style.top.px]="middle()?.y">
                <h2 id="hud-arrange-title" class="name">{{ t('dungeon.hud.arrange.title') }}</h2>
                @if (!layout.hudArrangeable()) {
                <p class="no-room">{{ t('dungeon.hud.arrange.no_room') }}</p>
                } @else {
                @if (crowded()) {
                <p class="no-room">{{ t('dungeon.hud.arrange.no_room') }}</p>
                }
                <div class="row which">
                    <button type="button" libGameBtn variant="secondary" class="small" [attr.aria-label]="t('dungeon.hud.arrange.previous')" (click)="pickNext(-1)">
                        <span aria-hidden="true">‹</span><lib-game-glyph decorative [keys]="prevKeys()" [buttons]="prevButtons()" />
                    </button>
                    <span class="piece">{{ t(pieceKeys[picked()]) }}
                        @if (changed(picked())) {
                        <span class="dot inline" aria-hidden="true"></span>
                        }
                    </span>
                    <button type="button" libGameBtn variant="secondary" class="small" [attr.aria-label]="t('dungeon.hud.arrange.next')" (click)="pickNext(1)">
                        <lib-game-glyph decorative [keys]="nextKeys()" [buttons]="nextButtons()" /><span aria-hidden="true">›</span>
                    </button>
                </div>
                <!-- A screen reader has it with each frame. One line for every device, so a tap moves no button. -->
                <p class="how" id="hud-arrange-how" aria-hidden="true">{{ t(note() ?? moveKeys[device.device()]) }}</p>
                <div class="middle-row">
                    <div class="nine" role="group" [attr.aria-label]="t('dungeon.hud.arrange.places')">
                        @for (nine of nines; track nine) {
                        <button
                            type="button"
                            libGameBtn
                            variant="secondary"
                            class="small"
                            [attr.data-place]="nine"
                            [attr.aria-label]="t(placeKeys[nine])"
                            [attr.aria-pressed]="standsAt() === nine"
                            [attr.aria-disabled]="places().includes(nine) ? null : 'true'"
                            (click)="toNine(nine)"></button>
                        }
                    </div>
                    <div class="sizes">
                        @for (size of sizes(); track size.axis) {
                        <div class="size" role="group" [attr.data-axis]="size.axis" [attr.aria-label]="t(size.key)">
                            <span class="what" aria-hidden="true">{{ t(size.key) }}</span>
                            <button type="button" libGameBtn variant="secondary" class="small" [attr.aria-label]="t('dungeon.hud.arrange.smaller')"
                                [attr.aria-disabled]="size.less ? null : 'true'" (click)="toSize(size.axis, -1)"><span aria-hidden="true">−</span></button>
                            <span class="percent">{{ t('dungeon.hud.arrange.percent', { percent: size.percent }) }}</span>
                            <button type="button" libGameBtn variant="secondary" class="small" [attr.aria-label]="t('dungeon.hud.arrange.larger')"
                                [attr.aria-disabled]="size.more ? null : 'true'" (click)="toSize(size.axis, 1)"><span aria-hidden="true">+</span></button>
                        </div>
                        }
                        <div class="row">
                        <button type="button" libGameBtn variant="secondary" class="small" data-action="hide"
                            [attr.aria-disabled]="hideable() ? null : 'true'" [attr.aria-describedby]="note() ? 'hud-arrange-how' : null"
                            (click)="toggleHidden()">{{ t(hideKey()) }}</button>
                        <button type="button" libGameBtn variant="secondary" class="small" data-action="put-back"
                            [attr.aria-disabled]="changed(picked()) ? null : 'true'" (click)="putBack()">{{ t('dungeon.hud.arrange.put_back') }}</button>
                        </div>
                    </div>
                </div>
                }
                <div class="row">
                    @if (layout.hudArrangeable()) {
                    <button type="button" libGameBtn variant="secondary" class="small" data-action="undo"
                        [attr.aria-disabled]="before().length ? null : 'true'" (click)="undo()">{{ t('dungeon.hud.arrange.undo') }}</button>
                    <button type="button" libGameBtn variant="secondary" class="small" data-action="reset-all"
                        [attr.aria-disabled]="anyChanged() ? null : 'true'" (click)="resetAll()">{{ t('dungeon.hud.arrange.reset_all') }}</button>
                    }
                    <button type="button" libGameBtn class="small" data-action="done" (click)="done()">{{ t('dungeon.hud.arrange.done') }}</button>
                </div>
            </section>
            <p class="sr-only" role="status" aria-live="polite">{{ said() }}</p>
        </div>
    `,
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;

            /* Design space, over the whole HUD: nothing under it can be pressed. */
            :host {
                position: absolute;
                inset: 0;
                z-index: 3;
                pointer-events: auto;
                touch-action: none;
            }

            .frame,
            .shadow {
                position: absolute;
                box-sizing: border-box;
            }

            .frame {
                border: calc(2 * var(--ui-real-px, 1px)) dashed var(--dhud-text);
                border-radius: chrome.$radius;
            }

            .frame.picked {
                border-style: solid;
                border-color: var(--pmd-gold);
            }

            /* Hidden: where it would stand, hatched and named. */
            .frame.out {
                background: repeating-linear-gradient(
                    135deg,
                    color-mix(in srgb, var(--dhud-map-outline) 70%, transparent) 0 calc(6 * var(--ui-real-px, 1px)),
                    color-mix(in srgb, var(--dhud-map-outline) 35%, transparent) calc(6 * var(--ui-real-px, 1px)) calc(12 * var(--ui-real-px, 1px))
                );
            }

            .frame.moves {
                pointer-events: none;
            }

            .tag {
                position: absolute;
                top: 50%;
                left: 50%;
                translate: -50% -50%;
                padding: 2px 6px;
                border-radius: chrome.$radius;
                background: var(--dhud-panel-bg);
                color: var(--dhud-text);
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.1;
                text-align: center;
                white-space: nowrap;
                pointer-events: none;
            }

            /* Where it lands */
            .shadow {
                border: calc(3 * var(--ui-real-px, 1px)) solid var(--pmd-gold);
                border-radius: chrome.$radius;
                background: color-mix(in srgb, var(--pmd-gold) 40%, transparent);
                box-shadow:
                    0 0 0 calc(2 * var(--ui-real-px, 1px)) var(--dhud-map-outline),
                    inset 0 0 0 calc(1 * var(--ui-real-px, 1px)) var(--dhud-map-outline);
            }

            .grab {
                position: absolute;
                inset: 0;
                width: 100%;
                height: 100%;
                min-width: 0;
                min-height: 0;
                padding: 0;
                border: 0;
            }

            /* The piece shows through, under the pointer and in the hand too. */
            .grab,
            .corner {
                --lib-game-btn-bg: transparent;
                --lib-game-btn-bg-hover: transparent;
                --lib-game-btn-bg-active: transparent;
                --lib-game-btn-bg-selected: transparent;
                --lib-game-btn-bg-selected-hover: transparent;
            }

            /* Not where it usually is, or not its usual size */
            .dot {
                position: absolute;
                top: calc(-6 * var(--ui-real-px, 1px));
                left: calc(-6 * var(--ui-real-px, 1px));
                width: calc(12 * var(--ui-real-px, 1px));
                height: calc(12 * var(--ui-real-px, 1px));
                box-sizing: border-box;
                border: calc(2 * var(--ui-real-px, 1px)) solid var(--dhud-map-outline);
                border-radius: 50%;
                background: var(--pmd-gold);
                pointer-events: none;
            }

            .dot.inline {
                position: static;
                display: inline-block;
                flex: none;
            }

            .corner {
                position: absolute;
                right: 0;
                bottom: 0;
                display: flex;
                align-items: flex-end;
                justify-content: flex-end;
                width: max(var(--ui-target-min, 24px), 28px);
                height: max(var(--ui-target-min, 24px), 28px);
                min-width: 0;
                min-height: 0;
                padding: calc(4 * var(--ui-real-px, 1px));
                border: 0;
            }

            .corner.left {
                right: auto;
                left: 0;
                scale: -1 1;
                cursor: nesw-resize;
            }

            .corner.up {
                bottom: auto;
                top: 0;
                scale: 1 -1;
                cursor: nesw-resize;
            }

            .corner.left.up {
                scale: -1 -1;
                cursor: nwse-resize;
            }

            .grip {
                width: calc(12 * var(--ui-real-px, 1px));
                height: calc(12 * var(--ui-real-px, 1px));
                box-sizing: border-box;
                border: solid var(--pmd-gold);
                border-width: 0 calc(4 * var(--ui-real-px, 1px)) calc(4 * var(--ui-real-px, 1px)) 0;
                filter: drop-shadow(0 0 calc(1 * var(--ui-real-px, 1px)) var(--dhud-map-outline));
            }

            /* Over the leader, whose tiles no piece may stand on */
            .panel {
                @include chrome.panel-frame;
                position: absolute;
                translate: -50% -50%;
                display: flex;
                flex-direction: column;
                gap: 8px;
                width: max-content;
                max-width: 480px;
                padding: 10px 9px 10px;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
            }

            .name {
                margin: 0;
                font-size: calc(12px * var(--ui-font-scale, 1));
                font-weight: normal;
                line-height: chrome.$line-height;
                text-align: center;
                color: var(--dhud-header-text);
            }

            .no-room,
            .how {
                margin: 0;
                max-width: 340px;
            }

            .how {
                align-self: center;
            }

            .row,
            .middle-row,
            .size,
            .piece {
                display: flex;
                align-items: center;
                gap: 6px;
            }

            .row {
                justify-content: center;
            }

            .row.which {
                justify-content: space-between;
            }

            .which .small {
                display: inline-flex;
                align-items: center;
                gap: 6px;
                --lib-game-glyph-font-size: calc(8px * var(--ui-font-scale, 1));
            }

            .piece {
                justify-content: center;
                text-align: center;
            }

            .middle-row {
                gap: 8px;
                justify-content: space-between;
            }

            .small {
                min-width: max(var(--ui-target-min, 24px), 30px);
                min-height: max(var(--ui-target-min, 24px), 30px);
                padding: 2px 8px;
                white-space: nowrap;
                font-size: 1em;
                line-height: chrome.$line-height;
            }

            /* The screen in small: a cell stands where it puts the piece. */
            .nine {
                display: grid;
                flex: none;
                grid-template-columns: repeat(3, auto);
                gap: 3px;
            }

            .nine .small {
                min-width: max(var(--ui-target-min, 24px), 38px);
                padding: 0;
            }

            .sizes {
                display: flex;
                flex-direction: column;
                align-items: stretch;
                gap: 5px;
            }

            .size .small {
                padding: 0;
            }

            .what {
                flex: 1 1 auto;
            }

            .percent {
                min-width: 2.6em;
                text-align: center;
                font-variant-numeric: tabular-nums;
            }
        `,
    ],
})
export class HudArrangeModeComponent {
    readonly arranger = input.required<HudArranger>();

    protected readonly t = injectText();
    protected readonly layout = inject(PhoneLayoutService);
    private readonly ui = inject(UiSettingsService);
    private readonly mode = inject(HudArrangeService);
    private readonly dialogs = inject(DialogService);
    private readonly bindings = inject(InputBindingsService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly document = inject(DOCUMENT);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

    protected readonly device = inject(InputDeviceService);

    protected readonly nines = HUD_NINE;
    protected readonly moveKeys = MOVE_KEYS;
    protected readonly pieceKeys = PIECE_KEYS;
    protected readonly placeKeys = PLACE_KEYS;
    protected readonly stepPx = BALANCE.chatFloat.stepPx;
    protected readonly largeStepPx = BALANCE.chatFloat.largeStepPx;
    protected readonly prevKeys = computed(() => this.bindings.keysFor(INPUT_ACTIONS.DIALOG_TAB_PREV));
    protected readonly nextKeys = computed(() => this.bindings.keysFor(INPUT_ACTIONS.DIALOG_TAB_NEXT));
    protected readonly prevButtons = computed(() => this.bindings.buttonsFor(INPUT_ACTIONS.DIALOG_TAB_PREV));
    protected readonly nextButtons = computed(() => this.bindings.buttonsFor(INPUT_ACTIONS.DIALOG_TAB_NEXT));

    private readonly view = computed(() => this.arranger().view());
    private readonly pieces = computed(() => {
        const view = this.view();
        return view ? arrangeable(view) : [];
    });
    private readonly asked = signal<HudArrangePiece>('minimap');
    /** The piece the panel, the arrows and − + act on. */
    protected readonly picked = computed(() => (this.pieces().includes(this.asked()) ? this.asked() : (this.pieces()[0] ?? this.asked())));

    private readonly held = signal<Held | null>(null);
    /** What letting go of it now does. */
    private readonly landing = computed((): HudChange | null => {
        const [view, held] = [this.view(), this.held()];
        if (!view || !held) return null;
        return held.corner ? resize(view, held.id, this.cornerSize(held)) : land(view, held.id, this.heldAt(held));
    });
    protected readonly shadow = computed(() => (this.held() ? (this.landing()?.box ?? null) : null));

    protected readonly frames = computed(() => {
        const [view, held] = [this.view(), this.held()];
        if (!view) return [];
        // A hidden one is under what stands in its place.
        const pieces = [...this.pieces()].sort((a, b) => Number(view.hidden.includes(b)) - Number(view.hidden.includes(a)));
        return pieces.map(id => {
            const name = this.t(PIECE_KEYS[id]);
            const changed = this.changed(id);
            const out = view.hidden.includes(id);
            const box = held?.id === id && !held.corner ? this.heldAt(held) : view.boxes[id]!;
            return {
                id, box, changed, out,
                name: out || changed ? this.t(out ? 'dungeon.hud.arrange.is_hidden' : 'dungeon.hud.arrange.changed', { piece: name }) : name,
                grows: growsTo(view, id), sized: sizeAxes(view, id).length > 0,
            };
        });
    });

    /** The moves the player took off the bar. */
    protected readonly movesBox = computed(() => {
        const view = this.view();
        return view && hiddenMovesBox(view);
    });

    /** The middle of the leader's tiles, or of the screen while nothing is measured. */
    protected readonly middle = computed(() => {
        const middle = this.view()?.input.middle;
        if (middle) return { x: (middle.left + middle.right) / 2, y: (middle.top + middle.bottom) / 2 };
        const box = this.layout.box();
        return box && { x: box.width / 2, y: box.height / 2 };
    });

    /** Something is chosen, and there is not the room for it: the usual layout is up. */
    protected readonly crowded = computed(() => {
        const view = this.view();
        return view !== null && !view.arranged && Object.values(view.input.pieces).some(piece => piece.place ?? piece.size);
    });

    /** The one of the nine the piece stands at exactly. */
    protected readonly standsAt = computed(() => {
        const view = this.view();
        const box = view?.boxes[this.picked()];
        if (!view || !box) return null;
        return HUD_NINE.find(nine => sameBox(nineBox(view, this.picked(), nine)!, box)) ?? null;
    });

    /** The ones of the nine it can be put at, or as near as there is room. */
    protected readonly places = computed(() => {
        const view = this.view();
        return view ? HUD_NINE.filter(nine => canStand(view, this.picked(), nine)) : [];
    });

    protected readonly sizes = computed(() => {
        const [view, id] = [this.view(), this.picked()];
        if (!view) return [];
        return sizeAxes(view, id).map(axis => ({
            axis,
            key: id === 'minimap' ? 'dungeon.hud.arrange.size' : SIZE_KEYS[axis],
            percent: percent(view, id, axis),
            less: step(view, id, axis, -1) !== null,
            more: step(view, id, axis, 1) !== null,
        }));
    });

    private readonly chosen = computed((): HudChosen => ({
        pieces: this.ui.hudPieces(), log: this.ui.chatLayout(), chatUi: this.ui.chatUi(), minimap: this.ui.dungeonHudPrefs(false).minimap,
    }));
    protected readonly anyChanged = computed(() => {
        const { pieces, log, chatUi, minimap } = this.chosen();
        return Object.keys(pieces).length > 0 || log !== undefined || chatUi === 'hide' || minimap === 'hidden';
    });
    protected readonly hideable = computed(() => canHide(this.picked()));
    protected readonly note = computed(() => NOTE_KEYS[this.picked()] ?? null);
    /** The bar hides its moves alone, and says so. */
    protected readonly hideKey = computed(() => {
        const hidden = isHidden(this.chosen(), this.picked());
        if (this.picked() === 'move-bar') return hidden ? 'dungeon.hud.arrange.show_moves' : 'dungeon.hud.arrange.hide_moves';
        return hidden ? 'dungeon.hud.arrange.show' : 'dungeon.hud.arrange.hide';
    });
    /** What the pieces were before each change made here, the latest last. */
    protected readonly before = signal<readonly HudChosen[]>([]);
    protected readonly said = signal('');

    /** The steps of one piece by the keys, one after the other, are one change to undo. */
    private run = '';
    /** Where the arrows are taking a piece that something is in the way of, so that more of them take it past. */
    private aim: { readonly run: string; readonly box: NoticeRect } | null = null;

    constructor() {
        const destroyRef = inject(DestroyRef);
        const back = this.document.activeElement;
        const claim = this.dialogs.claimInput({ element: this.host, cancel: () => this.done(), selfDriven: true });
        const modal = this.dialogs.holdModal();
        this.document.addEventListener('keydown', this.onKeydown, true);
        this.host.addEventListener('click', this.onPointerClick, true);
        this.registerPad(destroyRef);
        // The press that opened it is not one on what it opened on.
        this.dialogs.ignoreHeldConfirm();
        destroyRef.onDestroy(() => {
            this.document.removeEventListener('keydown', this.onKeydown, true);
            claim();
            modal();
            this.arranger().carry(this.picked(), null);
            if (back instanceof HTMLElement && back !== this.document.body && back.isConnected) back.focus();
        });
        // The window got too small, or has room again: what had focus may have gone with the rest of the panel.
        afterRenderEffect(() => {
            const room = this.layout.hudArrangeable();
            // Up, and not measured and drawn yet: the frames are to come.
            if (room && this.grabs().length === 0) return;
            untracked(() => {
                if (!room) this.drop();
                if (!this.host.contains(this.document.activeElement)) this.focusFirst();
            });
        });
    }

    private readonly grabs = viewChildren<ElementRef<HTMLElement>>('grab');

    private focusFirst(): void {
        (this.grabOf(this.picked()) ?? this.host.querySelector<HTMLElement>('[data-action="done"]'))?.focus({ preventScroll: true });
    }

    protected changed(id: HudArrangePiece): boolean {
        return isChanged(this.chosen(), id);
    }

    protected done(): void {
        this.mode.close();
    }

    // ─── picking a piece ───

    protected pick(id: HudArrangePiece): void {
        if (id !== this.picked()) this.run = '';
        this.asked.set(id);
        this.grabOf(id)?.focus({ preventScroll: true });
    }

    protected pickNext(by: 1 | -1): void {
        const pieces = this.pieces();
        const next = pieces[(pieces.indexOf(this.picked()) + by + pieces.length) % pieces.length];
        if (next) this.pick(next);
    }

    private grabOf(id: HudArrangePiece): HTMLElement | null {
        return this.host.querySelector<HTMLElement>(`[data-piece="${id}"] .grab`);
    }

    // ─── a piece in the hand: a drag, or A and then the d-pad ───

    protected hold(id: HudArrangePiece, corner: boolean): void {
        const from = this.view()?.boxes[id];
        if (from) this.held.set({ id, corner, from, dx: 0, dy: 0 });
    }

    protected carry({ dx, dy }: LibGameDragDelta): void {
        const [held, view] = [this.held(), this.view()];
        if (!held || !view) return;
        const now = { ...held, dx: dx * view.realPx, dy: dy * view.realPx };
        this.held.set(now);
        if (now.corner) return;
        const at = this.heldAt(now);
        this.arranger().carry(now.id, { dx: at.left - now.from.left, dy: at.top - now.from.top });
    }

    protected letGo({ committed }: LibGameDragEnd): void {
        const [held, landing] = [this.held(), this.landing()];
        this.drop();
        if (!held || !landing || !committed || (held.dx === 0 && held.dy === 0)) return;
        this.keep(held.id, landing);
        if (held.corner) this.saySize(held.id, sizeAxes(this.view()!, held.id).includes('height') && Math.abs(held.dy) > Math.abs(held.dx) ? 'height' : 'width');
        else this.sayPlace(held.id, landing.box);
    }

    private drop(): void {
        const held = this.held();
        this.held.set(null);
        if (held) this.arranger().carry(held.id, null);
    }

    private heldAt({ id, from, dx, dy }: Held): NoticeRect {
        // The bar goes along its edge.
        return onScreen(this.view()!, shiftRect(from, dx, id === 'move-bar' ? 0 : dy));
    }

    /** The corner goes with the pointer, so a piece on the center line, which grows both ways, grows twice as much. */
    private cornerSize({ id, from, dx, dy }: Held): { width?: number; height?: number } {
        const view = this.view()!;
        const grows = growsTo(view, id);
        const wider = dx * { left: -1, both: 2, right: 1 }[grows.x];
        const higher = dy * (grows.y === 'up' ? -1 : 1);
        const [width, height] = [from.right - from.left, from.bottom - from.top];
        if (id === 'minimap') {
            const byHeight = view.mapRise > 0 ? higher / view.mapRise : 0;
            return { width: width + (Math.abs(wider) >= Math.abs(byHeight) ? wider : byHeight) };
        }
        return { ...(Math.abs(wider) >= 1 ? { width: width + wider } : {}), ...(Math.abs(higher) >= 1 ? { height: height + higher } : {}) };
    }

    // ─── without a drag ───

    protected toNine(nine: HudNine): void {
        const [view, id] = [this.view(), this.picked()];
        const at = view && nineBox(view, id, nine);
        const landing = at && canStand(view, id, nine) && land(view, id, at);
        if (!landing) {
            this.said.set(this.t('dungeon.hud.arrange.said.no_room', { piece: this.t(PIECE_KEYS[id]) }));
            return;
        }
        this.keep(id, landing);
        this.sayPlace(id, landing.box);
    }

    private nudge([x, y]: readonly [number, number], px: number): void {
        const [view, id] = [this.view(), this.picked()];
        const now = view?.boxes[id];
        if (!view || !now) return;
        const run = `move ${id}`;
        if (id === 'move-bar') {
            const next = x === 0 ? null : besideBar(view, x < 0 ? -1 : 1);
            const landing = next && land(view, id, next);
            if (!landing) return;
            this.keep(id, landing, run);
            this.sayPlace(id, landing.box);
            return;
        }
        const aimed = this.aim?.run === `${run} ${x} ${y}` ? this.aim.box : now;
        const at = onScreen(view, shiftRect(aimed, x * px * view.realPx, y * px * view.realPx));
        const landing = land(view, id, at);
        const moved = landing !== null && !sameBox(landing.box, now);
        if (moved) {
            this.keep(id, landing, run);
            this.sayPlace(id, landing.box);
        }
        this.aim = { run: `${run} ${x} ${y}`, box: moved ? landing.box : at };
    }

    protected toSize(axis: HudSizeAxis, by: 1 | -1): void {
        const [view, id] = [this.view(), this.picked()];
        const next = view && step(view, id, axis, by);
        if (!next) return;
        this.keep(id, next, `${axis} ${id}`);
        this.saySize(id, axis);
    }

    // ─── in sight or not ───

    protected toggleHidden(): void {
        const [view, id] = [this.view(), this.picked()];
        if (!view || !canHide(id)) return;
        const hide = !isHidden(this.chosen(), id);
        // The moves are on the bar, which has its place before every other piece.
        const shown = hide || id === 'move-bar' ? { change: {} } : reveal(view, id);
        const piece = this.t(id === 'move-bar' ? 'dungeon.hud.moves.aria' : PIECE_KEYS[id]);
        if (!shown) {
            this.said.set(this.t('dungeon.hud.arrange.said.no_room', { piece }));
            return;
        }
        this.change(() => {
            this.ui.setHudHidden(id, hide);
            this.store(id, shown);
        });
        this.said.set(this.t(hide ? 'dungeon.hud.arrange.said.hidden' : 'dungeon.hud.arrange.said.shown', { piece }));
    }

    // ─── what is kept, and taking it back ───

    /** Store a change. Changes of one `run` that follow each other are undone together. */
    private keep(id: HudArrangePiece, landing: HudChange, run = ''): void {
        this.change(() => this.store(id, landing), run);
    }

    private store(id: HudArrangePiece, { change, log }: Pick<HudChange, 'change' | 'log'>): void {
        if (id !== 'log') this.ui.setHudPiece(id, change);
        else if (log) this.ui.setChatLayout(log);
    }

    private choose({ pieces, log, chatUi, minimap }: HudChosen): void {
        this.ui.setHudPieces(pieces);
        if (this.ui.chatUi() !== chatUi) this.ui.setChatUi(chatUi);
        if (this.chosen().minimap !== minimap) this.ui.setDungeonHud('minimap', minimap);
        if (log) this.ui.setChatLayout(log);
        else if (this.ui.chatLayout()) this.ui.resetChatLayout();
    }

    private change(make: () => void, run = ''): void {
        const was = this.chosen();
        make();
        this.aim = null;
        if (JSON.stringify(was) === JSON.stringify(this.chosen())) return;
        if (!run || run !== this.run) this.before.update(before => [...before, was]);
        this.run = run;
    }

    protected putBack(): void {
        const id = this.picked();
        if (!this.changed(id)) return;
        this.change(() => {
            if (isHidden(this.chosen(), id)) this.ui.setHudHidden(id, false);
            if (id === 'log') this.ui.resetChatLayout();
            else this.ui.resetHudPiece(id);
        });
        this.said.set(this.t('dungeon.hud.arrange.said.back', { piece: this.t(PIECE_KEYS[id]) }));
    }

    protected resetAll(): void {
        if (!this.anyChanged()) return;
        const { minimap } = this.chosen();
        this.change(() => this.choose({ pieces: {}, log: undefined, chatUi: 'show', minimap: minimap === 'hidden' ? 'small' : minimap }));
        this.said.set(this.t('dungeon.hud.arrange.said.reset'));
    }

    protected undo(): void {
        const last = this.before().at(-1);
        if (!last) return;
        this.choose(last);
        this.before.update(before => before.slice(0, -1));
        this.run = '';
        this.aim = null;
        this.said.set(this.t('dungeon.hud.arrange.said.undone'));
    }

    private sayPlace(id: HudArrangePiece, box: NoticeRect): void {
        this.said.set(this.t('dungeon.hud.arrange.said.place', { piece: this.t(PIECE_KEYS[id]), place: this.t(PLACE_KEYS[nineOf(this.view()!, id, box)]) }));
    }

    /** Once it is drawn at its new size. */
    private saySize(id: HudArrangePiece, axis: HudSizeAxis): void {
        setTimeout(() => {
            const view = this.view();
            if (!view) return;
            const what = sizeAxes(view, id).length === 1 ? PIECE_KEYS[id] : SIZE_KEYS[axis];
            this.said.set(this.t('dungeon.hud.arrange.said.size', { what: this.t(what), percent: percent(view, id, axis) }));
        });
    }

    // ─── the keys ───

    private readonly onKeydown = (event: KeyboardEvent): void => {
        const target = event.target;
        if (!this.dialogs.drivesInput(this.host) || event.ctrlKey || event.altKey || event.metaKey) return;
        if (target !== this.document.body && !(target instanceof Node && this.host.contains(target))) return;
        // A piece in the hand has the arrows, Enter and Escape itself.
        if (this.held()) return;
        if (!this.answers(event)) return;
        event.preventDefault();
        event.stopPropagation();
    };

    private answers(event: KeyboardEvent): boolean {
        if (event.key === 'Escape') {
            this.done();
            return true;
        }
        if (!this.layout.hudArrangeable()) return false;
        const arrow = ARROWS[event.key];
        if (arrow) {
            this.nudge(arrow, event.shiftKey ? this.largeStepPx : this.stepPx);
            return true;
        }
        const size = SIZE_BY_KEY[event.key];
        if (size) {
            this.toSize('width', size);
            return true;
        }
        const tab = this.bindings.actionFor(event, DIALOG_TAB_ACTIONS);
        if (!tab) return false;
        if (!event.repeat) this.pickNext(tab === INPUT_ACTIONS.DIALOG_TAB_NEXT ? 1 : -1);
        return true;
    }

    /** A press by a pointer picks the piece and no more: only a key or the pad takes it in the hand without a drag. */
    private readonly onPointerClick = (event: MouseEvent): void => {
        if (event.detail > 0 && event.target instanceof Element && event.target.closest('.frame')) event.stopPropagation();
    };

    protected onMouseDown(event: MouseEvent): void {
        if (!(event.target instanceof Element) || !event.target.closest('button')) event.preventDefault();
    }

    // ─── the pad ───

    /** LB and RB pick, the d-pad walks the panel, A presses, B finishes. A piece in the hand has the pad to itself. */
    private registerPad(destroyRef: DestroyRef): void {
        const on: readonly (readonly [string, readonly number[]])[] = [
            [PAD.PREV, this.prevButtons()], [PAD.NEXT, this.nextButtons()],
            [PAD.UP, [LibGamepadButton.DPAD_UP]], [PAD.DOWN, [LibGamepadButton.DPAD_DOWN]],
            [PAD.LEFT, [LibGamepadButton.DPAD_LEFT]], [PAD.RIGHT, [LibGamepadButton.DPAD_RIGHT]],
            [PAD.CONFIRM, [LibGamepadButton.A]], [PAD.BACK, [LibGamepadButton.B]],
        ];
        for (const [name, buttons] of on) this.gamepad.registerAction(name, { gamepad: { buttons: [...buttons] }, ...(name in PAD_WALK ? {} : { repeat: false }) });
        this.gamepad.armConfirmGrace(Object.values(PAD), { graceMs: 0 });
        destroyRef.onDestroy(() => {
            for (const [name] of on) this.gamepad.unregisterAction(name);
        });
        this.gamepad.buttonEvents().pipe(takeUntilDestroyed(destroyRef)).subscribe(event => {
            if (event.type !== 'down' || !this.dialogs.drivesInput(this.host) || this.dialogs.handledPadPress(event)) return;
            this.onPad(event.action);
        });
    }

    /** One pad action of the mode. Public for specs. */
    onPad(action: string): void {
        const walk = PAD_WALK[action];
        const active = this.document.activeElement;
        if (walk) this.walk(walk);
        else if (action === PAD.BACK) this.done();
        else if (action === PAD.CONFIRM && active instanceof HTMLElement && this.host.contains(active)) active.click();
        else if ((action === PAD.PREV || action === PAD.NEXT) && this.layout.hudArrangeable()) this.pickNext(action === PAD.NEXT ? 1 : -1);
    }

    private walk(direction: NavDirection): void {
        const stops = Array.from(this.host.querySelectorAll<HTMLElement>('button:not([tabindex="-1"])'));
        const at = stops.indexOf(this.document.activeElement as HTMLElement);
        const points = stops.map(el => {
            const box = el.getBoundingClientRect();
            return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
        });
        const next = at < 0 ? 0 : nearestInDirection(points, at, direction);
        if (next !== null) stops[next]?.focus();
    }
}
