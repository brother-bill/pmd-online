import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import type { DialogRef, DialogConfig } from '@angular/cdk/dialog';
import { Dialog } from '@angular/cdk/dialog';
import type { ComponentType } from '@angular/cdk/overlay';
import type { BasePortalOutlet } from '@angular/cdk/portal';
import { LibGamepadButton, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import type { LibGamepadButtonEvent } from '@singularity/ngx-ui';
import { firstValueFrom } from 'rxjs';
import {
    ConfirmDialogComponent,
    type ConfirmData,
} from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { ONLINE_UNAVAILABLE_DIALOG, onlineOnlyMark } from './online-only';
import type { OnlineUnavailableDialogData } from './online-only';
import { ONLINE_FEATURES } from '../../../shared/lib/http/online-features';
import { PMD_SCROLL_REGION_ATTR, pinnedInsets, visibleHeight } from '../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { LostPictures } from '../../../shared/components/item-icon/lost-pictures';
import { BALANCE } from '../../../shared/config/balance.config';
import { INPUT_ACTIONS } from '../../../shared/config/input-bindings.config';
import { UI_SFX_VOLUME } from '../../../shared/config/ui-sfx.config';
import { ConfirmGrace } from '../../../shared/lib/input/confirm-grace';
import { ConfirmHold, isToggle } from '../../../shared/lib/input/confirm-hold';
import { PointerGrace } from '../../../shared/lib/input/pointer-grace';
import { acceptsTypedText } from '../../../shared/lib/input/typed-text';
import { DialogPageInputService, PMD_PAGE_OWNER_ATTR } from '../input/dialog-page-input.service';
import { DIALOG_REGISTRATIONS, loadedDialog } from './dialog-key';
import type { DialogKey, DialogRegistration, KeyedDialogArgs } from './dialog-key';
import { InputBindingsService } from '../input/input-bindings.service';
import { SaveQuestionLayer } from './save-question-layer';

/**
 * A panel that owns the pad while it is showing — an anchored row menu lifted
 * out of the top dialog into its own CDK overlay (`PmdRowMenuComponent`), or a
 * menu-shaped panel on an overlay that is not a dialog at all (the Stadium's
 * "How you danced" results, `RhythmOverlayComponent`).
 *
 * The pad needs this and the keyboard does not, and the asymmetry is real:
 * a key event carries a target, so a widget that owns the arrows can say so
 * in the DOM (`data-pmd-arrow-owner`) and this service's capture-phase
 * listener stands down. A gamepad button carries nothing — it arrives as a
 * named action on an observable, and every subscriber sees it. So the panel
 * has to say, out of band, "I am where the pad is now": B closes ME rather
 * than the dialog, and the focus walk and A button scope to my items rather
 * than to a pane the panel is no longer inside (a portaled overlay is a
 * sibling of the dialog, not a descendant of it).
 *
 * With NO dialog under it the claim carries the keyboard's roving walk too,
 * for a duller reason: both bridges below stand down when nothing is being
 * driven, and "nothing" used to mean "no dialog is open". A panel on the
 * canvas overlay has no dialog to be open, so a claim is the only thing that
 * can say it is there — see `driving()`.
 */
export interface DialogInputClaim {
    /** The panel the pad's walk, its A button and its arrows are scoped to. */
    readonly element: HTMLElement;
    /**
     * A second box of the same surface, drawn somewhere `element` does not
     * contain, or null while there is none. The walk goes through `element`,
     * then through it.
     *
     * For the Colosseum on a phone held upright: its top bar stays over the
     * canvas and its picker is a band sheet under it (`PmdBandSheetDirective`),
     * and the d-pad has to reach both (Leave is in one, Confirm in the other).
     */
    readonly also?: () => HTMLElement | null;
    /** What B does instead of closing the dialog. */
    readonly cancel: () => void;
    /**
     * Escape is `cancel` too, and then nobody else's: neither the CDK, which
     * closes the dialog on it, nor a list in the claimed element hears it.
     * For a page of a dialog (`injectDialogPageBack`), whose `element` is the
     * dialog's own container. What stands inside the page and answers Escape
     * itself (a search field, a picked-up row) still gets it first.
     */
    readonly escape?: boolean;
    /**
     * Hold the confirm input to a yes/no prompt's rule (`ConfirmGrace`):
     * nothing activates the panel for `BALANCE.confirmGraceMs` after the
     * claim, and a pad A or a key held from before it has to be let go first.
     *
     * For a panel that appears in the middle of play on the button that was
     * playing — fishing's result, where reeling IS holding A, and
     * `LibGamepadService` re-emits "down" for as long as a button is held.
     * Without it, the fish landing under a held A clicked "Cast again" on the
     * next repeat and the catch card was gone before anybody read it.
     */
    readonly guardConfirm?: boolean;
    /**
     * The surface reads its own keys and pad, so the two bridges stand down
     * while this claim is the one being driven: no d-pad or arrow-key focus
     * walk, no A click, no B cancel, no trigger page. The claim still scopes
     * `drivesInput` (and so a tab strip's shoulders) to the surface, and a
     * CDK prompt raised over it still gets the bridges as usual.
     *
     * For the home editor docked in the 3D view (ticket #1583, step 3),
     * whose d-pad already moves a cursor, A places and B goes back to 2D:
     * with the bridges live too, one press did two things.
     */
    readonly selfDriven?: boolean;
}

export interface PmdDialogOptions {
    /**
     * Opt out of the canvas-follow zoom (--ui-magnification) for legacy
     * screen-space dialogs that size themselves in real pixels — zooming
     * those pushes them off-screen. Defaults to scaled.
     */
    scaled?: boolean;
    /**
     * Hold the confirm input to a yes/no prompt's rule (`ConfirmGrace`), as
     * `confirm()` does: for a question of the dialog's own that opens
     * unasked, in the middle of play — a party invite (doc 50 §7a.2) lands
     * under whatever the player was pressing.
     */
    prompt?: boolean;
    /**
     * A question about the player's save, raised by the game rather than by a
     * press: it stays the top layer and keeps the focus, the keys and the pad
     * until it is answered, whatever opens after it (`SaveQuestionLayer`).
     * Every such question passes this; none handles its own layer. Opened
     * with `disableClose`, since nothing under it can be reached meanwhile.
     *
     * It has a prompt's grace as well (`ConfirmGrace`), and the same for the
     * mouse and a finger (`PointerGrace`): the press the player was making
     * when it came up is not their choice of a save.
     */
    saveQuestion?: boolean;
}

/**
 * Focusable controls the roving arrow-nav walks between.
 *
 * `tabindex="-1"` is excluded from EVERY branch, not just the catch-all.
 * A widget with its own roving tabindex (a cursor list's rows, an
 * `@angular/aria` grid's cells) parks -1 on the controls that are not the
 * cursor, and that is precisely the claim "I am not a stop". Walking into
 * one puts the pad on a control the widget does not consider focused, so
 * its next arrow moves from somewhere the player was not — and for the
 * register that is ~300 phantom stops between the list and the footer.
 * Keyboard Tab already honours this; the walk has to agree with it.
 *
 * A link is `a[href]`, never a bare `[href]`: a guild emblem's pixel art is
 * an SVG `<image href>`, which takes no focus, so the walk that picked one
 * stopped there and the arrows were stuck beside the picture.
 *
 * The frame's header X (`data-pmd-frame-close`) is excluded too, and that
 * one IS a Tab stop: B and Escape already close, so the walk never parks
 * the pad on the X, while Tab, Shift+Tab and a pointer still reach it
 * (`PmdDialogFrameComponent`, "The X: the one Close").
 *
 * The one X that IS a stop carries `data-pmd-frame-close-walk` as well: a
 * frame with `explicitClose` in a dialog opened with `disableClose`, where
 * B and Escape close nothing and the X is the pad's only way to Close. It
 * is added back as its own branch rather than a nested `:not()`, and
 * `querySelectorAll` still returns the walk in DOM order, so the X (last
 * in the frame) is the stop after the footer.
 */
const FOCUSABLE_SELECTOR = [
    ...[
        'button:not([disabled])',
        'a[href]',
        'input:not([disabled])',
        'select:not([disabled])',
        'textarea:not([disabled])',
        '[tabindex]',
    ].map(part => `${part}:not([tabindex="-1"]):not([data-pmd-frame-close])`),
    'button[data-pmd-frame-close-walk]:not([disabled]):not([tabindex="-1"])',
].join(', ');

/**
 * Widgets that handle the arrow keys themselves — see `arrowOwner`. An ARIA
 * menu (`role="menu"`: ngx-ui's `lib-menu`, under the account menu) moves
 * its own roving item on every arrow, Up/Down and Left/Right alike.
 */
const ARROW_OWNER_SELECTOR = '[role="grid"], [role="menu"], [data-pmd-arrow-owner]';

/**
 * …and widgets that own Left/Right only: a horizontal toolbar (ngx-ui's
 * `libRovingToolbar`, and the `lib-game-action-bar` built on it). Up/Down
 * stay the dialog's row walk — see `arrowOwner`.
 */
const HORIZONTAL_ARROW_OWNER_SELECTOR = `${ARROW_OWNER_SELECTOR}, [role="toolbar"]:not([aria-orientation="vertical"])`;

/**
 * `<input>` types that DO something with an arrow key on their own: the
 * caret in a text-like field, the value on a range/number/date, the roving
 * selection inside a radio group. See `usesArrowsNatively`.
 *
 * `HTMLInputElement.type` normalises a missing or unrecognised `type` to
 * `'text'`, so anything the browser does not understand lands in this set —
 * the safe side, since leaving a key alone is recoverable and eating one is
 * not.
 */
const ARROW_NATIVE_INPUT_TYPES = new Set([
    'text',
    'search',
    'email',
    'url',
    'tel',
    'password',
    'number',
    'range',
    'date',
    'datetime-local',
    'month',
    'time',
    'week',
    'radio',
]);

/** A radio's group name (its row in a settings list), or null for anything else. */
function radioGroupOf(element: Element | null): string | null {
    return element instanceof HTMLInputElement && element.type === 'radio' && element.name
        ? element.name
        : null;
}

/** The walker's keys, mirrored onto the dialog cursor (see `navKeyFor`). */
const WASD_TO_ARROW: Record<string, string> = {
    w: 'ArrowUp',
    a: 'ArrowLeft',
    s: 'ArrowDown',
    d: 'ArrowRight',
};

/** Pad actions the dialog bridge registers (namespaced, doc 10 input worlds). */
const PAD_ACTIONS = {
    UP: 'pmdDialogUp',
    DOWN: 'pmdDialogDown',
    LEFT: 'pmdDialogLeft',
    RIGHT: 'pmdDialogRight',
    CONFIRM: 'pmdDialogConfirm',
    CANCEL: 'pmdDialogCancel',
} as const;

/** The pad's A among `ConfirmHold`'s sources; a key is its own `event.key`. */
const PAD_CONFIRM = 'pad';

/** How far one scroll press travels — see `BALANCE.dialogScrollLineFraction`. */
type ScrollStep = 'line' | 'page';

/**
 * App dialog layer over CDK Dialog. Beyond panel styling it owns two
 * cross-cutting input behaviors every dialog gets for free:
 *
 * - `hasOpenDialogs` — the single "UI owns input" signal. Phaser-side
 *   consumers (HubWorldPlayer, DungeonPlayer, scene hotkeys) gate on it so
 *   the character doesn't keep walking behind an open dialog: Phaser reads
 *   key STATE, so a dialog's preventDefault can never stop it — only a
 *   shared flag can.
 * - Roving arrow/gamepad navigation: ArrowUp/Down (and d-pad, and W/A/S/D —
 *   the walker's keys, see `navKeyFor`) move focus between the top dialog's
 *   controls with wrap-around, A clicks, B closes (unless disableClose).
 *   Elements that use arrows natively (sliders, selects, text inputs) keep
 *   them, and anything that takes typed text keeps its letters.
 * - A confirm that is held (Enter, Space, the pad's A) activates only the
 *   control it was pressed on (`ConfirmHold`), so an action that takes its
 *   row away never runs on through the rows after it.
 *
 * Accessible name and role belong to the CDK container, which is the
 * `role="dialog"` AT announces — pass `ariaLabel` (and `role: 'alertdialog'`
 * where the dialog demands an answer) on the config, or let the dialog's
 * `PmdDialogFrameComponent` forward its `label`. See `dialog-name.ts`.
 */
@Injectable({
    providedIn: 'root',
})
export class DialogService {
    private dialog = inject(Dialog);
    private readonly gamepad = inject(LibGamepadService);
    private readonly soundFx = inject(LibSoundFxService);
    private readonly documentRef = inject(DOCUMENT);
    private readonly bindings = inject(InputBindingsService);
    private readonly pageInput = inject(DialogPageInputService);
    private readonly saveQuestions = inject(SaveQuestionLayer);
    /** False in the community build, where an online-only dialog opens as its notice. */
    private readonly online = inject(ONLINE_FEATURES);
    private readonly onlineStandIn = inject(ONLINE_UNAVAILABLE_DIALOG);
    /** The dialogs opened by key (`openDialog`), by the key's identity. */
    private readonly keyed = new Map<DialogKey<unknown, unknown>, DialogRegistration>(
        (inject(DIALOG_REGISTRATIONS, { optional: true }) ?? []).map(registration => [registration.key, registration]),
    );

    /** Open refs, oldest → newest, save questions after the rest; the last entry is the top dialog. */
    private readonly openRefs: DialogRef<unknown>[] = [];
    /** Panels that have taken the pad off the dialog, oldest → newest. */
    private readonly inputClaims: DialogInputClaim[] = [];
    private readonly openCount = signal(0);
    /** When the last dialog closed — back-to-back opens are continuations. */
    private lastClosedAt = 0;
    /** The pad press the dialog layer is acting on, until its dispatch ends (see `handledPadPress`). */
    private handledPress: LibGamepadButtonEvent | null = null;
    /** The dialogs opened as a yes/no prompt (`prompt`) — see `promptWaiting`. */
    private readonly prompts = new WeakSet<DialogRef<unknown>>();
    /** The prompts' and the save questions' answer gates, by the ref they guard. */
    private readonly confirmGraces = new WeakMap<DialogRef<unknown>, ConfirmGrace>();
    /** The same gates for the claims that asked for one (`guardConfirm`). */
    private readonly claimGraces = new WeakMap<DialogInputClaim, ConfirmGrace>();
    /** The save questions' gates for a click or a tap. */
    private readonly pointerGraces = new WeakMap<DialogRef<unknown>, PointerGrace>();
    /** The mouse and the fingers that are down right now, whether or not anything is open. */
    private readonly pointersDown = new Set<number>();
    /** The pointer that lifted last, until the click it makes: not every browser's click names it. */
    private pointerLifted: number | null = null;
    /**
     * Is the pad's A down right now? Tracked whether or not anything is open,
     * because a prompt has to know what it opened ONTO — an A held through
     * the beat that raised it is not an answer (`ConfirmGrace`).
     */
    private padConfirmHeld = false;
    /** What each confirm that is down was pressed on: its repeats press nothing else. */
    private readonly confirmHold = new ConfirmHold();
    /** A direction key held since before `ignoreHeldDirections` was asked for: its repeats move nothing. */
    private ignoresHeldKey = false;
    /** The same for a held Enter or Space (`ignoreHeldConfirm`): its repeats press nothing. */
    private ignoresHeldConfirmKey = false;

    /** Full-screen surfaces that are not CDK panes — see `holdModal`. */
    private readonly modalHolds = signal(0);

    /**
     * When each open ref and each claim arrived, so the NEWER of the two
     * stacks' tops is the one being driven — see `claimOnTop`.
     */
    private readonly arrival = new WeakMap<object, number>();
    private arrivals = 0;

    /** True while ANY dialog is open — the gameplay-input suppression gate. */
    readonly hasOpenDialogs = computed(() => this.openCount() > 0 || this.modalHolds() > 0);

    /**
     * True while a CDK pane is open (a dialog, a prompt, the story box), not
     * counting the full-screen surfaces that only hold the modal flag (the
     * pond, the docked editor). What the screen notice hides under: it
     * stands over a full view, never over a pane.
     */
    readonly hasOpenPanes = computed(() => this.openCount() > 0);

    /**
     * True while anything stands over the one full view that is up: a CDK
     * pane, or a second surface holding the modal flag (the Dev tools hub).
     * For what may open over that view, and only over it: the emote wheel at
     * the pond.
     */
    readonly fullViewCovered = computed(() => this.openCount() > 0 || this.modalHolds() > 1);

    constructor() {
        this.documentRef.addEventListener('keydown', this.onKeydown, true);
        this.documentRef.addEventListener('keyup', this.onKeyup, true);
        this.documentRef.addEventListener('pointerdown', this.onPointerDown, true);
        this.documentRef.addEventListener('pointerup', this.onPointerEnd, true);
        this.documentRef.addEventListener('pointercancel', this.onPointerEnd, true);
        this.documentRef.addEventListener('click', this.onClick, true);
        // …and taken off again with the injector that owns this service.
        //
        // In the app that is the end of the page, so this changes nothing.
        // In the SUITE it is the difference between one listener and one per
        // spec file: a worker has ONE jsdom `document` and a fresh root
        // injector per `TestBed.configureTestingModule`, so every file that
        // reaches a dialog used to leave another live capture-phase handler
        // on it — each of them still forwarding arrows to a pane from a
        // TestBed that no longer exists. `dialog.service.spec.ts` saw an
        // ArrowDown arrive four times under `PROBE_ORDER=seed:7`, and
        // `chat-widget.component.spec.ts` saw its panel move twice as far.
        inject(DestroyRef).onDestroy(() => {
            this.documentRef.removeEventListener('keydown', this.onKeydown, true);
            this.documentRef.removeEventListener('keyup', this.onKeyup, true);
            this.documentRef.removeEventListener('pointerdown', this.onPointerDown, true);
            this.documentRef.removeEventListener('pointerup', this.onPointerEnd, true);
            this.documentRef.removeEventListener('pointercancel', this.onPointerEnd, true);
            this.documentRef.removeEventListener('click', this.onClick, true);
        });
        this.gamepad.registerAction(PAD_ACTIONS.UP, {
            gamepad: { buttons: [LibGamepadButton.DPAD_UP] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.DOWN, {
            gamepad: { buttons: [LibGamepadButton.DPAD_DOWN] },
        });
        // Left/right walk the same roving order: dialogs with horizontal
        // button rows (confirm panels, tab strips) were d-pad-unreachable
        this.gamepad.registerAction(PAD_ACTIONS.LEFT, {
            gamepad: { buttons: [LibGamepadButton.DPAD_LEFT] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.RIGHT, {
            gamepad: { buttons: [LibGamepadButton.DPAD_RIGHT] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.CONFIRM, {
            gamepad: { buttons: [LibGamepadButton.A] },
        });
        // No repeat: one B closes one thing. Held, it would go on to the
        // dialog underneath, or close the dialog it had just opened.
        this.gamepad.registerAction(PAD_ACTIONS.CANCEL, {
            gamepad: { buttons: [LibGamepadButton.B] },
            repeat: false,
        });
        // The triggers page a scroll region — the same source a cursor list
        // and the icon grid page on (`DialogPageInputService`), so "LT/RT is
        // a page" means one thing across the game. They never both act: a
        // pane holding a page owner is `PageOwnerService`'s, and `scrollPage`
        // stands down there.
        const pages = this.pageInput.turns().subscribe(direction => {
            if (this.driving() && !this.selfDriven()) this.scrollPage(direction);
        });
        inject(DestroyRef).onDestroy(() => pages.unsubscribe());
        this.gamepad.buttonEvents().subscribe(event => {
            // The pad repeats a held button as more "down"s, so a "down" with
            // A already down is one of those.
            const heldConfirm = event.type === 'down' && this.padConfirmHeld;
            if (event.action === PAD_ACTIONS.CONFIRM && !heldConfirm) this.confirmHold.press(PAD_CONFIRM, null);
            const confirmAnswers =
                event.action === PAD_ACTIONS.CONFIRM ? this.trackPadConfirm(event.type) : true;
            if (event.type !== 'down' || !this.driving() || this.selfDriven()) return;
            this.markPressHandled(event);
            switch (event.action) {
                case PAD_ACTIONS.UP:
                    if (!this.forwardToArrowOwner('ArrowUp')) this.stepVertical(-1);
                    break;
                case PAD_ACTIONS.DOWN:
                    if (!this.forwardToArrowOwner('ArrowDown')) this.stepVertical(1);
                    break;
                // Left/right: on a focused slider, radio choice or drop-down they
                // CHANGE THE VALUE (volume bars were untouchable from a
                // controller); everywhere else they walk focus like up/down
                case PAD_ACTIONS.LEFT:
                    if (this.adjustFocusedRange(-1) || this.cycleFocusedRadio(-1) || this.stepFocusedSelect(-1) || this.forwardToArrowOwner('ArrowLeft')) break;
                    this.moveFocus(-1);
                    break;
                case PAD_ACTIONS.RIGHT:
                    if (this.adjustFocusedRange(1) || this.cycleFocusedRadio(1) || this.stepFocusedSelect(1) || this.forwardToArrowOwner('ArrowRight')) break;
                    this.moveFocus(1);
                    break;
                case PAD_ACTIONS.CONFIRM: {
                    // A prompt opened onto a held A, or pressed too soon
                    // after it appeared, is not answered (`ConfirmGrace`)
                    if (!confirmAnswers) break;
                    const control = this.padConfirmTarget();
                    // Held: only ever the control it was pressed on. With focus
                    // nowhere (its row went), it does not walk to another either.
                    if (heldConfirm) {
                        if (!control || this.isPane(control) || !this.confirmHold.continues(PAD_CONFIRM, control)) break;
                    } else {
                        this.confirmHold.press(PAD_CONFIRM, control);
                    }
                    if (!control) {
                        this.moveFocus(1);
                        break;
                    }
                    if (control !== this.documentRef.activeElement) control.focus();
                    control.click();
                    break;
                }
                case PAD_ACTIONS.CANCEL: {
                    // A claimed panel answers B first — otherwise the one
                    // press that should dismiss an open row menu closes the
                    // dialog it was opened from. Unless a dialog has opened
                    // over the panel since (`claimOnTop`).
                    const claim = this.inputClaims[this.inputClaims.length - 1];
                    const claimed = !!claim && this.claimOnTop();
                    if (claimed && !claim.escape) {
                        claim.cancel();
                        break;
                    }
                    // An open ngx-ui info tip on the focused "i" answers B
                    // the way it answers Escape: it closes, and the dialog
                    // (or the page of it) stays.
                    if (this.dismissFocusedInfoTip()) break;
                    if (claimed) {
                        claim.cancel();
                        break;
                    }
                    const top = this.openRefs[this.openRefs.length - 1];
                    if (top && !top.config.disableClose) top.close();
                    break;
                }
            }
        });
    }

    /**
     * `T` is the component, `D` its `data`, `R` what it hands `close()` —
     * the CDK's `DialogRef<R, C>` order, so `closed` emits `R | undefined`
     * (undefined: a backdrop click, ESC or `closeAll()`).
     */
    open<T, D = never, R = unknown>(
        component: ComponentType<T>,
        config?: DialogConfig<D, DialogRef<R, T>, BasePortalOutlet>,
        options?: PmdDialogOptions,
    ): DialogRef<R, T> {
        // A server feature in a build with no server (the community build):
        // its notice instead, so the dialog is never built and asks nothing.
        // It closes with no result, which every caller already handles (the
        // player's Escape does the same), and its instance is the notice's.
        const onlineOnly = this.online || !this.onlineStandIn ? null : onlineOnlyMark(component);
        if (onlineOnly && this.onlineStandIn) {
            const notice = this.open<unknown, OnlineUnavailableDialogData, void>(
                this.onlineStandIn,
                { data: { titleKey: onlineOnly.titleKey } },
            );
            return notice as unknown as DialogRef<R, T>;
        }
        // Cutscenes run one dialog PER BEAT (close → reopen with the next
        // line): replaying the full pop-in made every sentence blink. An
        // open that follows another dialog within the window — or stacks on
        // one still open — is a CONTINUATION and gets a bare fade instead.
        const continuation =
            this.openRefs.length > 0 || Date.now() - this.lastClosedAt < 300;
        // Every game dialog pane zooms with the canvas via --ui-magnification
        // (see shared/config/ui-scale.config.ts + .pmd-dialog-pane in
        // styles.scss) — the same effective magnification the HUD gets.
        const mergedConfig: DialogConfig<D, DialogRef<R, T>, BasePortalOutlet> = {
            ...config,
            panelClass: [
                ...(options?.scaled === false ? [] : ['pmd-dialog-pane']),
                ...(continuation ? ['pmd-dialog-continuation'] : []),
                ...(config?.panelClass ? [config.panelClass].flat() : []),
            ],
            // What its pictures could not load is remembered while it is open,
            // beside whatever the caller provides.
            providers: (ref, dialogConfig, container) => [
                { provide: LostPictures, useFactory: () => new LostPictures(), deps: [] },
                ...(typeof config?.providers === 'function'
                    ? config.providers(ref, dialogConfig, container)
                    : (config?.providers ?? [])),
            ],
        };
        const ref = this.dialog.open(component, mergedConfig);
        this.arrival.set(ref, ++this.arrivals);
        // Every prompt, not only the ones that spend something: the input
        // that raised it is still under the player's thumb when it opens.
        if (options?.prompt) {
            this.prompts.add(ref as DialogRef<unknown>);
            this.confirmGraces.set(ref as DialogRef<unknown>, new ConfirmGrace(Date.now(), this.padConfirmHeld));
        }
        if (options?.saveQuestion) {
            this.guardSaveQuestion(ref as DialogRef<unknown>);
            this.openRefs.push(ref as DialogRef<unknown>);
            this.saveQuestions.hold(ref.overlayRef);
        } else {
            this.openRefs.splice(this.openRefs.length - this.saveQuestions.count, 0, ref as DialogRef<unknown>);
            this.saveQuestions.slipUnder(ref.overlayRef);
        }
        this.openCount.set(this.openRefs.length);
        ref.closed.subscribe(() => {
            const index = this.openRefs.indexOf(ref as DialogRef<unknown>);
            if (index >= 0) this.openRefs.splice(index, 1);
            if (options?.saveQuestion) {
                this.saveQuestions.release(ref.overlayRef);
                // One it was covering comes up by itself too.
                const next = this.openRefs.at(-1);
                if (next && index === this.openRefs.length && this.saveQuestions.has(next.overlayRef)) {
                    this.guardSaveQuestion(next);
                }
                this.focusAfterSaveQuestion();
            }
            this.openCount.set(this.openRefs.length);
            this.lastClosedAt = Date.now();
        });
        return ref;
    }

    /** `ref` is a save question that has just come up: no press made before now, or just after, answers it. */
    private guardSaveQuestion(ref: DialogRef<unknown>): void {
        const now = Date.now();
        this.confirmGraces.set(ref, new ConfirmGrace(now, this.padConfirmHeld));
        this.pointerGraces.set(ref, new PointerGrace(now, this.pointersDown));
    }

    /**
     * The last save question is answered: a surface that opened under it asked
     * for the focus then and was refused, so it gets it now. With nothing
     * under it the focus is the CDK's to restore, or the menu's to take.
     */
    private focusAfterSaveQuestion(): void {
        if (this.saveQuestions.count > 0) return;
        const wanted = this.saveQuestions.takeTurnedAway();
        if (!wanted || !this.driving() || this.inPanes(this.documentRef.activeElement)) return;
        const target = this.inPanes(wanted) && !this.isPane(wanted) ? wanted : (this.focusables()[0] ?? this.topPane());
        target?.focus();
    }

    /**
     * Open a dialog by its key (`dialog-key.ts`): the caller names what it
     * wants and never imports the component. `data` is checked against the
     * key, and the ref closes with the key's result type.
     */
    openDialog<D, R>(
        key: DialogKey<D, R>,
        // The key alone decides `D` and `R`; what the caller passes is checked against them.
        ...args: KeyedDialogArgs<NoInfer<D>, NoInfer<R>, PmdDialogOptions>
    ): DialogRef<R, unknown> {
        const registration = this.registrationOf(key);
        const [config, options] = args;
        return this.open<unknown, D, R>(
            registration.component,
            { ...registration.defaults, ...config } as DialogConfig<D, DialogRef<R, unknown>, BasePortalOutlet>,
            options,
        );
    }

    private registrationOf<D, R>(key: DialogKey<D, R>): DialogRegistration {
        const known = key as DialogKey<unknown, unknown>;
        const registration = this.keyed.get(known) ?? loadedDialog(known);
        if (!registration) {
            throw new Error(
                `No dialog is registered for '${key.name}': call its provider in app.config.ts (or in the spec), ` +
                    `or register it in shell/world-dialogs.ts.`,
            );
        }
        return registration;
    }

    /**
     * PMD-styled yes/no; resolves the player's pick. The scenes used to
     * each hand-wire ConfirmDialogComponent + closed-promise plumbing —
     * this is the one copy.
     *
     * Enter, Space and the pad's A cannot answer it until the grace window
     * has passed and the input has been seen up since it opened
     * (`ConfirmGrace`). A prompt that spends something passes
     * `defaultTo: 'cancel'` so a press that does get through lands on the
     * safe answer.
     */
    async confirm(
        data: ConfirmData,
        config?: Omit<
            DialogConfig<ConfirmData, DialogRef<boolean, ConfirmDialogComponent>, BasePortalOutlet>,
            'data'
        >,
        options?: Pick<PmdDialogOptions, 'saveQuestion'>,
    ): Promise<boolean> {
        return this.ask(data, config, options).answer;
    }

    /**
     * `confirm()`, with the open dialog handed back beside its answer, for a
     * caller that may have to take the question away before the player
     * answers it (the dungeon's stairs prompt, closed when the party leaves
     * the floor without it). `ref.close(false)` answers No for the player;
     * `ref.close()` resolves `answer` false too, so a caller that withdraws
     * a question keeps its own note of having done so.
     */
    ask(
        data: ConfirmData,
        config?: Omit<
            DialogConfig<ConfirmData, DialogRef<boolean, ConfirmDialogComponent>, BasePortalOutlet>,
            'data'
        >,
        options?: Pick<PmdDialogOptions, 'saveQuestion'>,
    ): { readonly ref: DialogRef<boolean, ConfirmDialogComponent>; readonly answer: Promise<boolean> } {
        const ref = this.open<ConfirmDialogComponent, ConfirmData, boolean>(
            ConfirmDialogComponent,
            {
                // A question the player must answer: alertdialog, on the
                // container that owns the role (the frame is a panel)
                role: 'alertdialog',
                disableClose: true,
                ...config,
                data,
            },
            { ...options, prompt: true },
        );
        return { ref, answer: firstValueFrom(ref.closed).then(answer => answer === true) };
    }

    /**
     * Close every open dialog — scene handoffs (e.g. following a party
     * member into a dungeon) must not leave a stray dialog gating input
     * over the new scene.
     */
    closeAll(): void {
        this.dialog.closeAll();
    }

    /**
     * Count a modal surface that is not a CDK dialog — Whiscash Pond's lake,
     * which covers the whole screen from `phaser-game.component.html` — as an
     * open dialog for `hasOpenDialogs()`, until the returned function is
     * called. That signal is the one gate the chat hotkeys, the Tab menu,
     * the emote wheel and the walker all read, and a screen they cannot see
     * would let each of them act underneath it.
     *
     * It changes nothing else: the pad and the arrow keys are still the
     * surface's to take with `claimInput`, and B still closes the top CDK
     * dialog, never this.
     */
    holdModal(): () => void {
        this.modalHolds.update(n => n + 1);
        let held = true;
        return () => {
            if (!held) return;
            held = false;
            this.modalHolds.update(n => n - 1);
        };
    }

    /**
     * Take the pad (and, with no dialog under it, the arrow keys) for a panel,
     * until the returned function is called. See `DialogInputClaim`.
     *
     * Stacked, so a menu opened over a menu releases in the order it was
     * claimed and the one underneath is still claimed when it does.
     */
    claimInput(claim: DialogInputClaim): () => void {
        this.arrival.set(claim, ++this.arrivals);
        this.inputClaims.push(claim);
        if (claim.guardConfirm) {
            this.claimGraces.set(claim, new ConfirmGrace(Date.now(), this.padConfirmHeld));
        }
        const escape = (event: KeyboardEvent): void => void this.claimEscape(claim, event);
        if (claim.escape) claim.element.addEventListener('keydown', escape);
        return () => {
            claim.element.removeEventListener('keydown', escape);
            const index = this.inputClaims.indexOf(claim);
            if (index >= 0) this.inputClaims.splice(index, 1);
        };
    }

    /**
     * The yes/no gate of whatever the input is driving now — a claimed
     * panel's own (none unless it asked, `guardConfirm`), else the top
     * dialog's when it is a prompt.
     */
    private topConfirmGrace(): ConfirmGrace | undefined {
        const claim = this.inputClaims[this.inputClaims.length - 1];
        if (claim && this.claimOnTop()) return this.claimGraces.get(claim);
        const top = this.openRefs[this.openRefs.length - 1];
        return top ? this.confirmGraces.get(top) : undefined;
    }

    /**
     * What the pad's A presses: the focused control, or with focus outside
     * the pane the one thing A can mean there, or null (A walks focus in).
     *
     * On touch, Safari's compat mouse events focus the on-screen A button
     * itself, so focus NEVER lands in the pane on its own. A single-control
     * dialog (story text box) is unambiguous. A scroll region is not a
     * control: a story box whose text overflows still has exactly one thing
     * A can mean.
     */
    private padConfirmTarget(): HTMLElement | null {
        const active = this.documentRef.activeElement as HTMLElement | null;
        if (active && this.inPanes(active)) return active;
        const items = this.focusables().filter(el => !this.isScrollRegion(el) && !this.isScrollbar(el));
        return items.length === 1 ? items[0] : null;
    }

    /**
     * The pad's A went down or up. Every open prompt sees it — one stacked
     * under another dialog still has to know A was let go — and the answer
     * is the TOP prompt's: may this press answer it? True when no prompt is
     * on top, so every other dialog's A is exactly what it was.
     */
    private trackPadConfirm(type: 'down' | 'up'): boolean {
        const pressed = type === 'down';
        this.padConfirmHeld = pressed;
        const now = Date.now();
        const top = this.topConfirmGrace();
        let answers = true;
        const graces = [
            ...this.openRefs.map(ref => this.confirmGraces.get(ref)),
            ...this.inputClaims.map(claim => this.claimGraces.get(claim)),
        ];
        for (const grace of graces) {
            if (!grace) continue;
            const accepted = grace.pad(pressed, now);
            if (grace === top) answers = accepted;
        }
        return answers;
    }

    /**
     * Enter or Space on a prompt's button that must not answer it — see
     * `ConfirmGrace`. Returns true when it refused the key.
     *
     * Only the DEFAULT action is cancelled (the button's activation), never
     * the dispatch: Phaser's window listener still has to see this key, or
     * its `Key.isDown` sticks — the same reason `scope-phaser-keyboard.ts`
     * scopes preventDefault and nothing else.
     */
    private refusesConfirmKey(event: KeyboardEvent): boolean {
        if (!ConfirmGrace.activates(event.key)) return false;
        const grace = this.topConfirmGrace();
        if (!grace || !this.inPanes(event.target as Node | null)) return false;
        const accepted =
            event.type === 'keyup' ? grace.keyup(event) : grace.keydown(event, Date.now());
        if (accepted) return false;
        event.preventDefault();
        return true;
    }

    /**
     * Is there a surface for the two input bridges to drive at all?
     *
     * This is the question both of them used to ask as "is a dialog open",
     * which was the same question for as long as the only claimant
     * (`PmdRowMenuComponent`) was opened from inside one. It stopped being the
     * same question when the Stadium's results panel claimed the pad: that
     * panel is inline on the canvas overlay (`base-ui-overlay.component.html`)
     * rather than in a CDK pane, so `openRefs` is empty the whole time it is
     * up, and the bridges bailed before they ever consulted `topPane()` — the
     * d-pad and the arrow keys could not reach Again/Leave and only a mouse
     * could end a dance.
     *
     * Asking about the claim stack too costs nothing anywhere else: a claim is
     * made and released by the panel that owns it, so with none registered
     * this reads exactly as it did.
     */
    private driving(): boolean {
        return this.openRefs.length > 0 || this.inputClaims.length > 0;
    }

    /**
     * B on a focused `lib-info-tip` whose bubble is up: close the bubble
     * through its own Escape path (the topmost overlay's keyboard stream),
     * so a pad player dismisses it the way a keyboard player does (WCAG
     * 1.4.13) instead of losing the whole dialog. Returns whether it did.
     */
    private dismissFocusedInfoTip(): boolean {
        const tip = this.focusedInfoTip();
        tip?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        return tip !== null;
    }

    /** The focused ngx-ui "i" whose tip is open, if that is where the focus is. */
    private focusedInfoTip(): HTMLElement | null {
        const active = this.documentRef.activeElement;
        if (!(active instanceof HTMLElement) || !active.closest('lib-info-tip')) return null;
        return active.getAttribute('aria-expanded') === 'true' ? active : null;
    }

    /**
     * Escape for a claim that takes it (`DialogInputClaim.escape`): true when
     * `claim` is the surface being driven and has answered it. Heard as the
     * key leaves the claimed element, after whatever inside it answers
     * Escape itself, or from `onKeydown` when the focus is not in there.
     */
    private claimEscape(claim: DialogInputClaim | undefined, event: KeyboardEvent): boolean {
        if (!claim?.escape || event.key !== 'Escape' || event.defaultPrevented) return false;
        if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return false;
        if (claim !== this.inputClaims.at(-1) || !this.claimOnTop() || this.focusedInfoTip()) return false;
        event.preventDefault();
        event.stopPropagation();
        claim.cancel();
        return true;
    }

    /**
     * Is the newest claim newer than the newest dialog? A claim is usually
     * made from inside the dialog it sits over (a row menu), so it wins; but
     * a full-view surface claims the pad for as long as it is up, and a CDK
     * prompt raised over it afterwards (the pond's make-room panel) is on top
     * of it on screen and must get the pad too —
     * before, the d-pad walked the surface underneath the prompt.
     * Never over a save question, which a later claim does not cover.
     */
    private claimOnTop(): boolean {
        const claim = this.inputClaims[this.inputClaims.length - 1];
        if (!claim) return false;
        const top = this.openRefs[this.openRefs.length - 1];
        if (!top) return true;
        if (this.saveQuestions.has(top.overlayRef)) return false;
        return (this.arrival.get(claim) ?? 0) > (this.arrival.get(top) ?? 0);
    }

    /** Is the surface being driven one that reads its own input (`DialogInputClaim.selfDriven`)? */
    private selfDriven(): boolean {
        const claim = this.inputClaims[this.inputClaims.length - 1];
        return !!claim?.selfDriven && this.claimOnTop();
    }

    /**
     * Where the pad's focus walk lives right now: the newer of the top
     * claimed panel and the top dialog's container element.
     */
    private topPane(): HTMLElement | null {
        const claim = this.inputClaims[this.inputClaims.length - 1];
        if (claim && this.claimOnTop()) return claim.element;
        const top = this.openRefs[this.openRefs.length - 1];
        const overlay = top?.overlayRef.overlayElement;
        return overlay?.querySelector<HTMLElement>('cdk-dialog-container') ?? overlay ?? null;
    }

    /**
     * Is this element inside the surface the pad and the dialog shortcuts are
     * currently driving?
     *
     * A gamepad button carries no target (see `DialogInputClaim`), and a
     * document-level shortcut key sees every dialog at once, so a widget that
     * claims a button has to ask whether it is the one being driven. Three
     * answers fall out of `topPane()` for free and all three are the ones we
     * want: a strip in a dialog UNDER another dialog says no, a strip in the
     * top dialog says yes, and a strip goes inert the moment a row menu
     * claims the pad — that panel is a sibling overlay, so it contains
     * nothing of the dialog it was opened from.
     */
    /**
     * Did the dialog layer already act on this pad press? It subscribes to
     * the pad before any overlay does, and CDK closes a dialog
     * synchronously, so when B (or A on a "Done") closes the top dialog, an
     * overlay under it receives the SAME event with no dialog open any
     * more. Without this check one B closed the Controls dialog and then
     * the home editor under it.
     *
     * One press is one event for EACH action its button is registered to
     * (the dialog's Cancel, then the editor's Back), so it is told by its
     * button, or its stick direction, never by the event object.
     */
    handledPadPress(event: Pick<LibGamepadButtonEvent, 'button' | 'device' | 'stick'>): boolean {
        const press = this.handledPress;
        return !!press && press.button === event.button && press.device === event.device && press.stick === event.stick;
    }

    /** All of a press's events go out in one synchronous run, so the mark is gone before the next press. */
    private markPressHandled(event: LibGamepadButtonEvent): void {
        this.handledPress = event;
        queueMicrotask(() => {
            if (this.handledPress === event) this.handledPress = null;
        });
    }

    drivesInput(element: Element | null): boolean {
        return this.inPanes(element);
    }

    /**
     * Is a yes/no prompt waiting that only its own answers close
     * (`confirm()`)? A tap on its backdrop does nothing, so the touch deck
     * takes a finger on its own controls back from it, as it does from a
     * story question's (`TouchControlsComponent`).
     */
    promptWaiting(): boolean {
        const top = this.openRefs[this.openRefs.length - 1];
        return !!top && !this.claimOnTop() && this.prompts.has(top) && top.config.disableClose === true;
    }

    /**
     * The surface input is driving — the top claimed panel or the top
     * dialog's container — or null when neither is up. The pane a page input
     * goes to (`PageOwnerService`).
     */
    inputPane(): HTMLElement | null {
        return this.topPane();
    }

    /**
     * D-pad slider control: nudge a focused range input and fire the
     * 'input' event Angular bindings listen to. Returns false when focus
     * isn't on a slider so the caller can fall back to focus movement.
     */
    private adjustFocusedRange(direction: 1 | -1): boolean {
        const active = this.documentRef.activeElement;
        if (
            !(active instanceof HTMLInputElement) ||
            active.type !== 'range' ||
            !this.inPanes(active)
        ) {
            return false;
        }
        const min = Number(active.min || 0);
        const max = Number(active.max || 100);
        const step = Number(active.step) || (max - min) / 20;
        const next = Math.max(min, Math.min(max, Number(active.value) + step * direction));
        active.value = String(next);
        active.dispatchEvent(new Event('input', { bubbles: true }));
        active.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
    }

    /** The boxes input is driving: `topPane()`, then the claim's second box when it has one (`also`). */
    private panes(): HTMLElement[] {
        const top = this.topPane();
        const claim = this.inputClaims[this.inputClaims.length - 1];
        const also = claim && this.claimOnTop() ? claim.also?.() : null;
        return [top, also].filter(pane => !!pane);
    }

    private inPanes(node: Node | null): boolean {
        return !!node && this.panes().some(pane => pane.contains(node));
    }

    /** Visible focusable controls in the driven boxes, in DOM order. */
    private focusables(): HTMLElement[] {
        return this.panes()
            .flatMap(pane => Array.from(pane.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)))
            .filter(el => el.offsetParent !== null);
    }

    /**
     * Roving focus across the top dialog's controls, wrapping at the ends.
     * False when the pane holds nothing focusable at all — the caller's cue
     * to scroll instead (`stepVertical`).
     */
    private moveFocus(direction: 1 | -1, byRow = false): boolean {
        const next = this.walkTarget(direction, byRow);
        if (!next) return false;
        const active = this.documentRef.activeElement as HTMLElement | null;
        if (next !== active) {
            // Same navigate blip the game menus play — dialog roving nav
            // was silent, which read as "did my keypress even land?"
            this.soundFx.play('menuSelect', { volume: UI_SFX_VOLUME.menuNav });
        }
        next.focus();
        return true;
    }

    /**
     * Where `moveFocus` would land, without moving — null when nowhere.
     * `byRow` (Up/Down) steps over the rest of a radio group: its choices
     * share one row, and Left/Right are what move between them.
     */
    private walkTarget(direction: 1 | -1, byRow = false): HTMLElement | null {
        const items = this.focusables();
        if (items.length === 0) return null;
        const active = this.documentRef.activeElement as HTMLElement | null;
        let index = active ? items.indexOf(active) : -1;
        // On a row outside the Tab order, the walk is at the stop that holds
        // it: a list whose rows are all refused is one stop itself, and the
        // press would otherwise only move focus from the row to its list.
        for (let at = active?.parentElement; index < 0 && at; at = at.parentElement) index = items.indexOf(at);
        if (index < 0) return items[direction === 1 ? 0 : items.length - 1];
        if (!byRow) return items[(index + direction + items.length) % items.length];
        const n = items.length;
        const group = radioGroupOf(active);
        for (let step = 1; step < n; step++) {
            const candidate = items[(((index + direction * step) % n) + n) % n];
            const candidateGroup = radioGroupOf(candidate);
            if (group && candidateGroup === group) continue;
            // Into a radio row, land on its checked choice, as Tab does
            if (!candidateGroup) return candidate;
            return items.find(el => radioGroupOf(el) === candidateGroup && (el as HTMLInputElement).checked) ?? candidate;
        }
        return active;
    }

    /**
     * D-pad Left/Right on a radio choice: check the neighbouring choice in its
     * group, wrapping, as the keyboard's native radio arrows do. A radio row
     * is one row of a settings list (`isRowValueControl`): Up/Down leave it,
     * Left/Right change it. False when focus is not on a radio.
     */
    private cycleFocusedRadio(direction: 1 | -1): boolean {
        const active = this.documentRef.activeElement;
        const group = radioGroupOf(active);
        if (!group || !this.inPanes(active)) return false;
        const choices = this.focusables().filter(el => radioGroupOf(el) === group);
        const index = choices.indexOf(active as HTMLElement);
        if (index < 0) return false;
        const next = choices[(index + direction + choices.length) % choices.length];
        next.focus();
        if (!(next as HTMLInputElement).checked) next.click();
        return true;
    }

    /**
     * D-pad Left/Right on a drop-down: pick the option before or after, as
     * the keyboard's arrows do natively, stopping at the ends. A click opens
     * no native list, so A does nothing here and this is the pad's only way
     * to change one. False when focus is not on a drop-down.
     */
    private stepFocusedSelect(direction: 1 | -1): boolean {
        const active = this.documentRef.activeElement;
        if (!(active instanceof HTMLSelectElement) || active.multiple || !this.inPanes(active)) return false;
        const options = Array.from(active.options);
        let next = active.selectedIndex + direction;
        while (options[next] && (options[next].disabled || options[next].closest('optgroup')?.disabled)) next += direction;
        if (!options[next]) return true;
        active.selectedIndex = next;
        active.dispatchEvent(new Event('input', { bubbles: true }));
        active.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
    }

    // ─── Scroll regions (`appPmdDialogScroll`, WCAG 2.1.1) ───
    //
    // A dialog whose every control is disabled — the pond's Rods & Prizes
    // with no tickets — used to be unscrollable without a mouse. An
    // overflowing scroller now has its own custom scrollbar control, and the
    // control is linked back to its native scroll region by aria-controls.

    /**
     * Up/Down, for the d-pad and the arrow keys alike.
     *
     * On the focused scrollbar, move its associated region one line and keep
     * focus on the narrow control. The scroll container never takes a stop or
     * a focus ring. Anywhere else this is the roving walk, and a walk with no
     * stop at all scrolls whatever the pane can scroll.
     *
     */
    private stepVertical(direction: 1 | -1): void {
        const active = this.documentRef.activeElement as HTMLElement | null;
        const controlledRegion = active ? this.scrollbarTarget(active) : null;
        if (controlledRegion) {
            this.scrollBy(controlledRegion, direction, 'line');
            return;
        }
        if (active && this.isScrollRegion(active) && this.inPanes(active)) {
            const next = this.walkTarget(direction);
            const nextOnScreen =
                !!next && next !== active && active.contains(next) && this.inView(next, active);
            if (!nextOnScreen && this.scrollBy(active, direction, 'line')) return;
        }
        if (!this.moveFocus(direction, true)) {
            const target = this.scrollTarget();
            if (target) this.scrollBy(target, direction, 'line');
        }
    }

    /**
     * PageUp/PageDown and the triggers: a page of whatever the focus is
     * scrolling in. True when something moved, so the keyboard path knows
     * whether the key was spent.
     */
    private scrollPage(direction: 1 | -1): boolean {
        // A pane with a page owner in it (a cursor list, an icon grid, a
        // pager) spends the press on that owner's page instead — one press,
        // one action (`PageOwnerService`).
        if (this.panes().some(pane => pane.querySelector(`[${PMD_PAGE_OWNER_ATTR}]`))) return false;
        const target = this.scrollTarget();
        return !!target && this.scrollBy(target, direction, 'page');
    }

    /**
     * The scroller a press means: the nearest one at or above focus inside
     * the pane, or — focus outside the pane, or on chrome that scrolls
     * nothing (a footer button) — the pane's own scroll region.
     */
    private scrollTarget(): HTMLElement | null {
        const panes = this.panes();
        const active = this.documentRef.activeElement as HTMLElement | null;
        const pane = active && panes.find(box => box.contains(active));
        if (active && pane) {
            const controlledRegion = this.scrollbarTarget(active);
            if (controlledRegion && this.scrolls(controlledRegion)) return controlledRegion;
            for (let el: HTMLElement | null = active; el && el !== pane; el = el.parentElement) {
                if (this.scrolls(el)) return el;
            }
        }
        const regions = panes.flatMap(box => Array.from(box.querySelectorAll<HTMLElement>(`[${PMD_SCROLL_REGION_ATTR}]`)));
        return regions.find(el => this.scrolls(el)) ?? null;
    }

    /**
     * Does this element scroll vertically, with somewhere to go? A declared
     * region is taken at its word; anything else has to say so in its
     * computed overflow, so a clipped `overflow: hidden` box (a cursor list's
     * window) is never scrolled behind its owner's back.
     */
    private scrolls(el: HTMLElement): boolean {
        if (el.scrollHeight - el.clientHeight <= 1) return false;
        if (this.isScrollRegion(el)) return true;
        const overflowY = getComputedStyle(el).overflowY;
        return overflowY === 'auto' || overflowY === 'scroll';
    }

    /**
     * Scroll one step, clamped to the ends. False when already at the end in
     * that direction, so the caller can do the next thing instead.
     */
    private scrollBy(el: HTMLElement, direction: 1 | -1, step: ScrollStep): boolean {
        const max = el.scrollHeight - el.clientHeight;
        const fraction =
            step === 'page'
                ? BALANCE.dialogScrollPageFraction
                : BALANCE.dialogScrollLineFraction;
        const from = el.scrollTop;
        const to = Math.max(0, Math.min(max, from + direction * Math.max(1, visibleHeight(el) * fraction)));
        if (Math.abs(to - from) < 0.5) return false;
        el.scrollTop = to;
        return true;
    }

    /** Is `el` wholly inside `box`'s visible area, clear of what is pinned over its ends? */
    private inView(el: HTMLElement, box: HTMLElement): boolean {
        const inner = el.getBoundingClientRect();
        const outer = box.getBoundingClientRect();
        const pinned = pinnedInsets(box);
        // Rects are screen px; the insets are the pane's own, before its zoom.
        const zoom = box.clientHeight > 0 ? outer.height / box.clientHeight : 1;
        return inner.top >= outer.top + pinned.top * zoom - 1 && inner.bottom <= outer.bottom - pinned.bottom * zoom + 1;
    }

    private isScrollRegion(el: Element): boolean {
        return el.hasAttribute(PMD_SCROLL_REGION_ATTR);
    }

    /** The focused custom scrollbar controls its adjacent native scroll box. */
    private scrollbarTarget(el: HTMLElement): HTMLElement | null {
        if (!this.isScrollbar(el)) return null;
        const targetId = el.getAttribute('aria-controls');
        if (!targetId) return null;
        const target = this.documentRef.getElementById(targetId);
        return target && this.inPanes(target) && this.isScrollRegion(target)
            ? target
            : null;
    }

    private isScrollbar(el: Element): boolean {
        return el.hasAttribute('data-pmd-scrollbar-control') && el.getAttribute('role') === 'scrollbar';
    }

    /**
     * Widgets that own the arrow keys themselves. A `role="grid"` (the Play
     * Yard's boards) navigates in TWO dimensions, which the roving walk
     * fundamentally cannot express — walking a chess board in DOM order
     * turns "one square up" into "eight presses left".
     *
     * `data-pmd-arrow-owner` is the explicit opt-in for ONE-dimensional
     * owners — an `appPmdCursorList`, whose cursor drives its own window
     * (docs/design/29-retro-lists.md).
     *
     * ⚠ Do NOT widen this to `[role="listbox"]`. A listbox that declares
     * the role with no arrow handling of its own depends entirely on this
     * walk to be reachable: matching listbox would make this listener bail,
     * nothing else would handle the keys, and every option would become
     * keyboard-unreachable — a 2.1.1 failure. `partner-select-dialog` was
     * exactly that, on the character-creation flow, until it moved onto
     * `appPmdIconGrid` (a real `role="grid"`, matched above). Owning arrows
     * is a claim a widget makes for itself, which is what the attribute is.
     * (`story-text-dialog` stopped claiming the role at all, for the same
     * reason: a listbox it was not.)
     *
     * A horizontal `role="toolbar"` owns Left/Right and nothing else. ARIA's
     * toolbar pattern IS a claim on those two keys, and every toolbar the
     * game renders is ngx-ui's roving one, which keeps one Tab stop by
     * putting `tabindex="-1"` on every other item. The walk skips those
     * items (`FOCUSABLE_SELECTOR`), so before this a Right on the Trade
     * Post's "Your listings" jumped past "List something new" into the grid
     * under it, and no arrow could reach the second toggle (2026-11-23).
     * Up/Down leave the toolbar for the row above or below, as they leave a
     * radio row.
     */
    private arrowOwner(element: Element | null, key?: string): HTMLElement | null {
        const horizontal = key === 'ArrowLeft' || key === 'ArrowRight';
        return element?.closest<HTMLElement>(horizontal ? HORIZONTAL_ARROW_OWNER_SELECTOR : ARROW_OWNER_SELECTOR) ?? null;
    }

    /**
     * Escape valve for an arrow owner that DECLINES a direction — a cursor
     * list clamps up/down but hands left/right back so the dialog's other
     * controls stay reachable by pad. Public because the owner cannot fall
     * through on its own: this listener is capture-phase and has already
     * decided before the owner's handler runs.
     */
    walkFocus(direction: 1 | -1): void {
        this.moveFocus(direction);
    }

    /**
     * D-pad → the focused arrow-owning widget, as a real keydown. One code
     * path serves keyboard and gamepad, so a grid never has to register (and
     * keep in sync) its own pad actions.
     */
    private forwardToArrowOwner(key: string): boolean {
        const active = this.documentRef.activeElement as HTMLElement | null;
        if (!active || !this.inPanes(active)) return false;
        if (!this.arrowOwner(active, key)) return false;
        active.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
        return true;
    }

    /**
     * ENTER on a focused checkbox. SPACE is the standard key and, once
     * Phaser stops cancelling it (`scope-phaser-keyboard.ts`), the browser
     * handles it natively — but a checkbox is then the ONE control in a
     * dialog that ignores Enter, while every button here activates on it and
     * the pad's A already clicks whatever has focus. Matching that costs
     * nothing: Enter has no native behaviour on a checkbox outside a form,
     * and these are not in forms.
     */
    private activateFocusedCheckbox(): boolean {
        const active = this.documentRef.activeElement;
        if (!(active instanceof HTMLInputElement) || active.type !== 'checkbox') return false;
        if (active.disabled || !this.inPanes(active)) return false;
        active.click();
        return true;
    }

    /**
     * A one-row value control: a slider, or one choice of a radio group. In a
     * settings list these are rows of a grid (label, value), so Up/Down walk
     * the rows and only Left/Right change the value, on the keyboard as on
     * the d-pad. The keyboard used to hand Up/Down to the browser, which
     * moved the VALUE: a player walking down Settings turned the music off,
     * or switched the language, on the way past.
     */
    private isRowValueControl(target: HTMLElement | null): target is HTMLInputElement {
        return (
            target instanceof HTMLInputElement &&
            (target.type === 'range' || target.type === 'radio') &&
            this.inPanes(target)
        );
    }

    /**
     * Does this control answer the arrow keys itself? Narrowed by `type`,
     * not by tag name.
     *
     * The tag-name version of this test (`/^(INPUT|SELECT|TEXTAREA)$/`) was a
     * global keyboard bug, reported at the register on 2026-09-14 as "the
     * arrow keys stop moving along the grid list when it hits a checkbox".
     * A checkbox has NO native arrow behaviour, so bailing on it meant this
     * listener declined the key and nothing else took it — focus simply
     * stopped, on every dialog with a checkbox in its roving order. Its two
     * neighbours here (`adjustFocusedRange`, `activateFocusedCheckbox`)
     * already narrow by `type`; this was the one place that did not.
     */
    private usesArrowsNatively(target: HTMLElement | null): boolean {
        if (!target) return false;
        if (target.tagName === 'SELECT' || target.tagName === 'TEXTAREA') return true;
        if (target.tagName !== 'INPUT') return false;
        return ARROW_NATIVE_INPUT_TYPES.has((target as HTMLInputElement).type);
    }

    /**
     * The direction this keypress means, or null when it means nothing here.
     *
     * W/A/S/D answers exactly where the arrow keys answer — reported as "I can
     * pick both options, but WASD doesn't work, only arrow keys/controller".
     * Translating here rather than in each dialog is what keeps the three
     * input routes in step: the d-pad already arrives as `moveFocus`/
     * `forwardToArrowOwner`, and mapping the letters onto the SAME arrow
     * string means a widget that owns the arrows (a cursor list, an
     * `@angular/aria` grid) gets its keydown re-dispatched in the shape it
     * already understands, with no second key table to keep in sync.
     */
    private navKeyFor(event: KeyboardEvent, target: HTMLElement | null): string | null {
        if (event.key.startsWith('Arrow')) return event.key;
        // Ctrl/Alt/Cmd + a letter is a shortcut, never a direction
        if (event.ctrlKey || event.metaKey || event.altKey) return null;
        const mapped = WASD_TO_ARROW[event.key.toLowerCase()];
        if (!mapped) return null;
        return acceptsTypedText(target) ? null : mapped;
    }

    private readonly onKeyup = (event: KeyboardEvent): void => {
        if (this.driving() && !this.refusesConfirmKey(event)) this.refuseKeyupElsewhere(event);
        this.confirmHold.release(event.key);
    };

    private readonly onPointerDown = (event: PointerEvent): void => {
        this.pointersDown.add(event.pointerId);
        this.pointerLifted = null;
        const now = Date.now();
        for (const ref of this.openRefs) this.pointerGraces.get(ref)?.down(event.pointerId, now);
    };

    private readonly onPointerEnd = (event: PointerEvent): void => {
        this.pointersDown.delete(event.pointerId);
        this.pointerLifted = event.type === 'pointerup' ? event.pointerId : null;
    };

    /**
     * A click or a tap on a save question's answer that was not made for it
     * (`PointerGrace`). `detail` is 0 for a click no pointer made (Enter,
     * Space, the pad's A), and those have their own gate.
     */
    private readonly onClick = (event: MouseEvent): void => {
        if (event.detail === 0) return;
        const pointerId = this.pointerLifted;
        this.pointerLifted = null;
        const target = event.target as Node | null;
        const ref = this.openRefs.find(open => this.pointerGraces.has(open) && open.overlayRef.overlayElement.contains(target));
        if (!ref || this.pointerGraces.get(ref)?.click(pointerId, Date.now())) return;
        event.preventDefault();
        event.stopPropagation();
    };

    /**
     * A Space let go on another control than the one it went down on. Only
     * the default (the button's own click) is canceled, as in
     * `refusesConfirmKey`: Phaser still has to see the key come up.
     */
    private refuseKeyupElsewhere(event: KeyboardEvent): void {
        if (!ConfirmGrace.activates(event.key) || this.selfDriven()) return;
        const target = event.target;
        if (!(target instanceof Element) || !this.inPanes(target)) return;
        if (this.confirmHold.endsElsewhere(event.key, target)) event.preventDefault();
    }

    /** A repeat of a held Enter or Space that focus has carried to another control (`ConfirmHold`). */
    private heldOntoAnother(event: KeyboardEvent): boolean {
        if (!event.repeat || !ConfirmGrace.activates(event.key)) return false;
        const target = event.target;
        if (!(target instanceof Element) || !this.inPanes(target) || this.isPane(target)) return false;
        return !this.confirmHold.continues(event.key, target);
    }

    /** The pane itself has focus while a dialog is opening: no control, so a held confirm has not reached one. */
    private isPane(element: Element): boolean {
        return this.panes().some(pane => pane === element);
    }

    /**
     * A direction already held moves nothing until it is let go: an arrow or
     * W/A/S/D on the keyboard, the d-pad on a pad. For a dialog that opens
     * with focus on a row it chose, under a player still walking: the
     * walk's own repeats would step the cursor off that row.
     */
    ignoreHeldDirections(): void {
        this.ignoresHeldKey = true;
        this.gamepad.armConfirmGrace([PAD_ACTIONS.UP, PAD_ACTIONS.DOWN, PAD_ACTIONS.LEFT, PAD_ACTIONS.RIGHT], {
            graceMs: 0,
        });
    }

    /**
     * A B already held closes nothing more until it is let go. The dialog
     * layer's own B has no repeat, so this only says it for a surface that
     * hands the pad back in the middle of a press (the chat and the emote
     * wheel over the pond). Armed once the press's own dispatch is over.
     */
    ignoreHeldCancel(): void {
        queueMicrotask(() => this.gamepad.armConfirmGrace([PAD_ACTIONS.CANCEL], { graceMs: 0 }));
    }

    /**
     * An A already held presses nothing more until it is let go, and nor do
     * the repeats of a held Enter or Space. A held confirm never reaches
     * another control by itself (`ConfirmHold`); this also ends it on the
     * control it is on, for an action that takes a press each (Craft, Swap).
     * First written for focus that moves under the press that moved it: the A that opened an item's details in storage
     * deposited the item on its next repeat (nightly 2026-12-28). Armed once
     * the press's own dispatch is over, as `ignoreHeldCancel` is.
     *
     * The pad service keeps the release of a press it holds off to itself, so
     * the prompts' gates are told here: a prompt that opens after it must not
     * take the player's next A for the one held before it.
     */
    ignoreHeldConfirm(): void {
        this.ignoresHeldConfirmKey = true;
        queueMicrotask(() => {
            this.gamepad.armConfirmGrace([PAD_ACTIONS.CONFIRM], { graceMs: 0 });
            this.trackPadConfirm('up');
        });
    }

    /** True for a repeat of an Enter or Space held from before; a fresh press ends the hold. */
    private isHeldConfirm(event: KeyboardEvent): boolean {
        if (!this.ignoresHeldConfirmKey || !ConfirmGrace.activates(event.key)) return false;
        if (event.repeat) return this.inPanes(event.target as Node | null);
        this.ignoresHeldConfirmKey = false;
        return false;
    }

    /** True for a repeat of a direction key held from before; any fresh key ends the hold. */
    private isHeldDirection(event: KeyboardEvent): boolean {
        if (!this.ignoresHeldKey) return false;
        if (!event.repeat) {
            this.ignoresHeldKey = false;
            return false;
        }
        return this.navKeyFor(event, event.target as HTMLElement | null) !== null;
    }

    /** The dialog on top as the latest Escape went down, before anything answered it. */
    private escapeTop: DialogRef<unknown> | undefined;
    /** Was a dialog or a claimed panel up as the latest Escape went down? Then that press is theirs until it is let go. */
    private escapeTaken = false;

    /**
     * Was the latest Escape pressed over ANOTHER dialog than `ref`? For a
     * dialog whose `lib-game-menu` answers Escape (`(back)`): the menu hears
     * the key on the document, after CDK has closed whatever stood over the
     * dialog, so one Escape out of the wiki also closed the dialog it was
     * opened from. The keyboard's half of `handledPadPress`.
     */
    escapeWasForAnother(ref: object): boolean {
        return this.escapeTop !== undefined && this.escapeTop !== ref;
    }

    /**
     * True for a repeat of a held Escape that a dialog has, or has had: one
     * press closes one thing. CDK closes a dialog on any Escape keydown,
     * repeats included, so held, the key closed the dialog it had just
     * opened, or the next one down, and then reached the game behind them.
     *
     * Nothing waits for the key to come up: a fresh press is never a repeat,
     * so it works even when the release went to another window.
     */
    private isHeldEscape(event: KeyboardEvent): boolean {
        if (event.key !== 'Escape') return false;
        if (event.repeat) return this.escapeTaken || this.driving();
        this.escapeTop = this.openRefs.at(-1);
        this.escapeTaken = this.driving();
        return false;
    }

    private readonly onKeydown = (event: KeyboardEvent): void => {
        if (!event.repeat && ConfirmGrace.activates(event.key)) {
            this.confirmHold.press(event.key, event.target instanceof Element ? event.target : null);
        }
        if (this.isHeldEscape(event) || this.isHeldDirection(event) || this.isHeldConfirm(event)) {
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        // The focus went with the row that had it: the page's Escape all the same.
        const claim = this.inputClaims.at(-1);
        if (claim && !claim.element.contains(event.target as Node | null) && this.claimEscape(claim, event)) return;
        // Anywhere in the game, dialog or none: the browser clicks a button
        // again on every repeat of a held Enter, which flips a toggle on and
        // off. Only the click is canceled, as in `refusesConfirmKey`.
        if (event.repeat && event.key === 'Enter' && isToggle(event.target)) {
            event.preventDefault();
            return;
        }
        if (!this.driving() || this.selfDriven()) return;
        if (this.refusesConfirmKey(event)) return;
        if (this.heldOntoAnother(event)) {
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        if (this.pageKey(event)) return;
        if (this.scrollbarHomeEnd(event)) return;
        if (event.key === 'Enter' && this.activateFocusedCheckbox()) {
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        const target = event.target as HTMLElement | null;
        const key = this.navKeyFor(event, target);
        if (!key) return;
        /** A letter standing in for an arrow: the browser will do nothing. */
        const typed = key !== event.key;
        const forward = key === 'ArrowDown' || key === 'ArrowRight';
        const backward = key === 'ArrowUp' || key === 'ArrowLeft';
        if (!forward && !backward) return;
        // Up/Down on a slider or a radio choice is the next ROW, as it
        // already is on the d-pad (owner, 2026-11-04: "UP/DOWN would move
        // them to the next UI row"). Left/Right keep the value: the native
        // slider / radio arrows, Home/End and the pad's `adjustFocusedRange`.
        if ((key === 'ArrowUp' || key === 'ArrowDown') && this.isRowValueControl(target)) {
            event.preventDefault();
            event.stopPropagation();
            this.stepVertical(forward ? 1 : -1);
            return;
        }
        // Sliders/selects/text fields use arrows natively — leave them alone.
        // A checkbox does not, and must keep walking (see usesArrowsNatively).
        // A TYPED direction gets none of that for free, so it is served below
        // instead of declined: nothing else is going to act on the letter.
        if (!typed && this.usesArrowsNatively(target)) return;
        if (!typed && target?.isContentEditable) return;
        // …and so do grids, cursor lists and, for Left/Right, toolbars (see arrowOwner)
        if (this.arrowOwner(target, key)) {
            if (!typed) return;
            event.preventDefault();
            event.stopPropagation();
            target?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
            return;
        }
        if (typed && (this.adjustFocusedRange(forward ? 1 : -1) || this.cycleFocusedRadio(forward ? 1 : -1))) {
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (key === 'ArrowUp' || key === 'ArrowDown') this.stepVertical(forward ? 1 : -1);
        else this.moveFocus(forward ? 1 : -1);
    };

    /**
     * PageUp/PageDown (the `DIALOG_PAGE_*` keys) on a scroll region. Only the
     * default action is cancelled, and only when a page was actually turned:
     * in a pane with a page owner this moves nothing, and the event goes on
     * to `PageOwnerService` untouched. A text field keeps its keys.
     */
    private pageKey(event: KeyboardEvent): boolean {
        const action = this.bindings.actionFor(event, [
            INPUT_ACTIONS.DIALOG_PAGE_PREV,
            INPUT_ACTIONS.DIALOG_PAGE_NEXT,
        ]);
        if (!action) return false;
        if (acceptsTypedText(event.target as HTMLElement | null)) return false;
        const direction = action === INPUT_ACTIONS.DIALOG_PAGE_NEXT ? 1 : -1;
        if (!this.scrollPage(direction)) return false;
        event.preventDefault();
        return true;
    }

    /** Home/End move a focused ARIA scrollbar to its two endpoints. */
    private scrollbarHomeEnd(event: KeyboardEvent): boolean {
        if (event.key !== 'Home' && event.key !== 'End') return false;
        const active = this.documentRef.activeElement as HTMLElement | null;
        const target = active ? this.scrollbarTarget(active) : null;
        if (!target || !this.scrolls(target)) return false;
        target.scrollTop = event.key === 'Home' ? 0 : target.scrollHeight - target.clientHeight;
        event.preventDefault();
        event.stopPropagation();
        return true;
    }
}
