import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import type { DialogRef, DialogConfig } from '@angular/cdk/dialog';
import { Dialog } from '@angular/cdk/dialog';
import type { ComponentType } from '@angular/cdk/overlay';
import type { BasePortalOutlet } from '@angular/cdk/portal';
import { LibGamepadButton, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { firstValueFrom } from 'rxjs';
import {
    ConfirmDialogComponent,
    type ConfirmData,
} from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { UI_SFX_VOLUME } from '../../../shared/config/ui-sfx.config';
import { ConfirmGrace } from '../../../shared/lib/input/confirm-grace';
import { acceptsTypedText } from '../../../shared/lib/input/typed-text';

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
    /** What B does instead of closing the dialog. */
    readonly cancel: () => void;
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
}

export interface PmdDialogOptions {
    /**
     * Opt out of the canvas-follow zoom (--ui-magnification) for legacy
     * screen-space dialogs that size themselves in real pixels — zooming
     * those pushes them off-screen. Defaults to scaled.
     */
    scaled?: boolean;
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
 */
const FOCUSABLE_SELECTOR = [
    'button:not([disabled])',
    '[href]',
    'input:not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]',
]
    .map(part => `${part}:not([tabindex="-1"])`)
    .join(', ');

/** Widgets that handle the arrow keys themselves — see `arrowOwner`. */
const ARROW_OWNER_SELECTOR = '[role="grid"], [data-pmd-arrow-owner]';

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

    /** Open refs, oldest → newest; the last entry is the top dialog. */
    private readonly openRefs: DialogRef<unknown>[] = [];
    /** Panels that have taken the pad off the dialog, oldest → newest. */
    private readonly inputClaims: DialogInputClaim[] = [];
    private readonly openCount = signal(0);
    /** When the last dialog closed — back-to-back opens are continuations. */
    private lastClosedAt = 0;
    /** The yes/no prompts' answer gates (`confirm()`), by the ref they guard. */
    private readonly confirmGraces = new WeakMap<DialogRef<unknown>, ConfirmGrace>();
    /** The same gates for the claims that asked for one (`guardConfirm`). */
    private readonly claimGraces = new WeakMap<DialogInputClaim, ConfirmGrace>();
    /**
     * Is the pad's A down right now? Tracked whether or not anything is open,
     * because a prompt has to know what it opened ONTO — an A held through
     * the beat that raised it is not an answer (`ConfirmGrace`).
     */
    private padConfirmHeld = false;

    /** True while ANY dialog is open — the gameplay-input suppression gate. */
    readonly hasOpenDialogs = computed(() => this.openCount() > 0);

    constructor() {
        this.documentRef.addEventListener('keydown', this.onKeydown, true);
        this.documentRef.addEventListener('keyup', this.onKeyup, true);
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
        this.gamepad.registerAction(PAD_ACTIONS.CANCEL, {
            gamepad: { buttons: [LibGamepadButton.B] },
        });
        this.gamepad.buttonEvents().subscribe(event => {
            const confirmAnswers =
                event.action === PAD_ACTIONS.CONFIRM ? this.trackPadConfirm(event.type) : true;
            if (event.type !== 'down' || !this.driving()) return;
            switch (event.action) {
                case PAD_ACTIONS.UP:
                    if (!this.forwardToArrowOwner('ArrowUp')) this.moveFocus(-1);
                    break;
                case PAD_ACTIONS.DOWN:
                    if (!this.forwardToArrowOwner('ArrowDown')) this.moveFocus(1);
                    break;
                // Left/right: on a focused slider they CHANGE THE VALUE
                // (volume bars were untouchable from a controller);
                // everywhere else they walk focus like up/down
                case PAD_ACTIONS.LEFT:
                    if (this.adjustFocusedRange(-1) || this.forwardToArrowOwner('ArrowLeft')) break;
                    this.moveFocus(-1);
                    break;
                case PAD_ACTIONS.RIGHT:
                    if (this.adjustFocusedRange(1) || this.forwardToArrowOwner('ArrowRight')) break;
                    this.moveFocus(1);
                    break;
                case PAD_ACTIONS.CONFIRM: {
                    // A prompt opened onto a held A, or pressed too soon
                    // after it appeared, is not answered (`ConfirmGrace`)
                    if (!confirmAnswers) break;
                    const active = this.documentRef.activeElement as HTMLElement | null;
                    if (active && this.topPane()?.contains(active)) {
                        active.click();
                        break;
                    }
                    // Focus is outside the pane (touch: Safari's compat mouse
                    // events focus the on-screen A button itself, so focus
                    // NEVER lands in the pane on its own). A single-control
                    // dialog (story text box) is unambiguous — activate it;
                    // multi-control dialogs get focus walked as before.
                    const items = this.focusablesIn(this.topPane());
                    if (items.length === 1) {
                        items[0].focus();
                        items[0].click();
                    } else {
                        this.moveFocus(1);
                    }
                    break;
                }
                case PAD_ACTIONS.CANCEL: {
                    // A claimed panel answers B first — otherwise the one
                    // press that should dismiss an open row menu closes the
                    // dialog it was opened from.
                    const claim = this.inputClaims[this.inputClaims.length - 1];
                    if (claim) {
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

    open<T, D = never>(
        component: ComponentType<T>,
        config?: DialogConfig<D, DialogRef<T, any>, BasePortalOutlet>,
        options?: PmdDialogOptions,
    ): DialogRef<T> {
        // Cutscenes run one dialog PER BEAT (close → reopen with the next
        // line): replaying the full pop-in made every sentence blink. An
        // open that follows another dialog within the window — or stacks on
        // one still open — is a CONTINUATION and gets a bare fade instead.
        const continuation =
            this.openRefs.length > 0 || Date.now() - this.lastClosedAt < 300;
        // Every game dialog pane zooms with the canvas via --ui-magnification
        // (see shared/config/ui-scale.config.ts + .pmd-dialog-pane in
        // styles.scss) — the same effective magnification the HUD gets.
        const mergedConfig: DialogConfig<D, DialogRef<T, any>, BasePortalOutlet> = {
            ...config,
            panelClass: [
                ...(options?.scaled === false ? [] : ['pmd-dialog-pane']),
                ...(continuation ? ['pmd-dialog-continuation'] : []),
                ...(config?.panelClass ? [config.panelClass].flat() : []),
            ],
        };
        const ref = this.dialog.open(component, mergedConfig);
        this.openRefs.push(ref as DialogRef<unknown>);
        this.openCount.set(this.openRefs.length);
        ref.closed.subscribe(() => {
            const index = this.openRefs.indexOf(ref as DialogRef<unknown>);
            if (index >= 0) this.openRefs.splice(index, 1);
            this.openCount.set(this.openRefs.length);
            this.lastClosedAt = Date.now();
        });
        return ref;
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
            DialogConfig<ConfirmData, DialogRef<ConfirmDialogComponent, any>, BasePortalOutlet>,
            'data'
        >,
    ): Promise<boolean> {
        const ref = this.open<ConfirmDialogComponent, ConfirmData>(ConfirmDialogComponent, {
            // A question the player must answer: alertdialog, on the
            // container that owns the role (the frame is a panel)
            role: 'alertdialog',
            disableClose: true,
            ...config,
            data,
        });
        // Every prompt, not only the ones that spend something: the input
        // that raised it is still under the player's thumb when it opens.
        this.confirmGraces.set(
            ref as DialogRef<unknown>,
            new ConfirmGrace(Date.now(), this.padConfirmHeld),
        );
        // DialogService types closed as the component; it emits close(boolean)
        return ((await firstValueFrom(ref.closed)) as unknown as boolean) === true;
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
     * Take the pad (and, with no dialog under it, the arrow keys) for a panel,
     * until the returned function is called. See `DialogInputClaim`.
     *
     * Stacked, so a menu opened over a menu releases in the order it was
     * claimed and the one underneath is still claimed when it does.
     */
    claimInput(claim: DialogInputClaim): () => void {
        this.inputClaims.push(claim);
        if (claim.guardConfirm) {
            this.claimGraces.set(claim, new ConfirmGrace(Date.now(), this.padConfirmHeld));
        }
        return () => {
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
        if (claim) return this.claimGraces.get(claim);
        const top = this.openRefs[this.openRefs.length - 1];
        return top ? this.confirmGraces.get(top) : undefined;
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
        if (!grace || !this.topPane()?.contains(event.target as Node | null)) return false;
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
     * Where the pad's focus walk lives right now: a claimed panel if one is
     * up, otherwise the top dialog's container element.
     */
    private topPane(): HTMLElement | null {
        const claim = this.inputClaims[this.inputClaims.length - 1];
        if (claim) return claim.element;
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
    drivesInput(element: Element | null): boolean {
        return !!element && (this.topPane()?.contains(element) ?? false);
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
            !this.topPane()?.contains(active)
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

    /** Visible focusable controls inside a pane, in DOM order. */
    private focusablesIn(pane: HTMLElement | null): HTMLElement[] {
        if (!pane) return [];
        return Array.from(pane.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
            el => el.offsetParent !== null,
        );
    }

    /** Roving focus across the top dialog's controls, wrapping at the ends. */
    private moveFocus(direction: 1 | -1): void {
        const pane = this.topPane();
        if (!pane) return;
        const items = this.focusablesIn(pane);
        if (items.length === 0) return;
        const active = this.documentRef.activeElement as HTMLElement | null;
        const index = active ? items.indexOf(active) : -1;
        const next =
            index < 0
                ? items[direction === 1 ? 0 : items.length - 1]
                : items[(index + direction + items.length) % items.length];
        if (next !== active) {
            // Same navigate blip the game menus play — dialog roving nav
            // was silent, which read as "did my keypress even land?"
            this.soundFx.play('menuSelect', { volume: UI_SFX_VOLUME.menuNav });
        }
        next.focus();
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
     * ⚠ Do NOT widen this to `[role="listbox"]`. `partner-select-dialog`
     * declares that role with no arrow handling at all and depends entirely
     * on this walk to be reachable: matching listbox would make this
     * listener bail, nothing else would handle the keys, and every partner
     * card would become keyboard-unreachable — a 2.1.1 failure on the
     * character-creation flow. Owning arrows is a claim a widget makes for
     * itself, which is what the attribute is. (`story-text-dialog` used to
     * be the second example and stopped claiming the role at all, for the
     * same reason: a listbox it was not.)
     */
    private arrowOwner(element: Element | null): HTMLElement | null {
        return element?.closest<HTMLElement>(ARROW_OWNER_SELECTOR) ?? null;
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
        if (!active || !this.topPane()?.contains(active)) return false;
        if (!this.arrowOwner(active)) return false;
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
        if (active.disabled || !this.topPane()?.contains(active)) return false;
        active.click();
        return true;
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
        if (this.driving()) this.refusesConfirmKey(event);
    };

    private readonly onKeydown = (event: KeyboardEvent): void => {
        if (!this.driving()) return;
        if (this.refusesConfirmKey(event)) return;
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
        // Sliders/selects/text fields use arrows natively — leave them alone.
        // A checkbox does not, and must keep walking (see usesArrowsNatively).
        // A TYPED direction gets none of that for free, so it is served below
        // instead of declined: nothing else is going to act on the letter.
        if (!typed && this.usesArrowsNatively(target)) return;
        if (!typed && target?.isContentEditable) return;
        // …and so do grids and cursor lists (see arrowOwner)
        if (this.arrowOwner(target)) {
            if (!typed) return;
            event.preventDefault();
            event.stopPropagation();
            target?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
            return;
        }
        if (typed && this.adjustFocusedRange(forward ? 1 : -1)) {
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        this.moveFocus(forward ? 1 : -1);
    };
}
