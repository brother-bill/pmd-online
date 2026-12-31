import {
    ApplicationRef,
    DestroyRef,
    Directive,
    ElementRef,
    EnvironmentInjector,
    Injector,
    afterNextRender,
    computed,
    createComponent,
    effect,
    inject,
    input,
    signal,
} from '@angular/core';
import type { ComponentRef } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { OVERLAY_DEFAULT_CONFIG, Overlay } from '@angular/cdk/overlay';
import type { ConnectedPosition } from '@angular/cdk/overlay';
import { TranslateService } from '@ngx-translate/core';
import { LibGamepadService, createLibOverlay } from '@singularity/ngx-ui';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { InputBindingsService } from '../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { BALANCE } from '../../config/balance.config';
import { DIALOG_DETAIL_ACTIONS, INPUT_ACTIONS } from '../../config/input-bindings.config';
import { acceptsTypedText } from '../../lib/input/typed-text';
import { PmdHoverDetailPanelComponent } from './pmd-hover-detail-panel.component';
import type { PmdHoverDetail, PmdHoverDetailAction } from './pmd-hover-detail-panel.component';
import { PmdPointerMediaService } from './pmd-pointer-media.service';
import { hoverDetailPlacement, hoverDetailPositions } from './hover-detail-placement';
import type { HoverDetailPlacement, HoverDetailPlacementInput } from './hover-detail-placement';

export type { PmdHoverDetail, PmdHoverDetailAction } from './pmd-hover-detail-panel.component';

/** What counts as a cell, unless a consumer names something else. */
const DEFAULT_CELL_SELECTOR = '[role="gridcell"]';

/**
 * Pad actions for the card's two shortcuts, namespaced per doc 10's two
 * input worlds. `LibGamepadService.registerAction` is keyed by name on a ROOT
 * singleton, so `padHolders` counts the live grids, and the last one out is
 * the one that unregisters (the tab strip's rule).
 */
const PAD = {
    PRIMARY: 'pmdHoverDetailPrimary',
    ACTIONS: 'pmdHoverDetailActions',
} as const;

const padHolders = new WeakMap<LibGamepadService, number>();

/** A control focus can land on inside a cell — the cell's own widget. */
const CELL_FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * Where the card sits before anything has been measured — under the hovered
 * cell's start edge. Never what a player sees: `show()` overwrites this array
 * before every open (see `positions`). It exists so that an open on a
 * layout-less host (jsdom) hands CDK a valid position instead of an empty
 * list, which `withPositions` rejects.
 */
const UNMEASURED_POSITION: ConnectedPosition = {
    originX: 'start',
    originY: 'bottom',
    overlayX: 'start',
    overlayY: 'top',
    offsetY: BALANCE.hoverDetailGapPx,
};

/**
 * The hover preview for a grid of icons (owner, 2026-09-22):
 *
 * > "When hovering items in grid menus like the Kangaskhan storage, it should
 * > just automatically pop out the panel that appears when clicking on them,
 * > so a player can hover through items and see the panel pop up near the
 * > cursor. That is easier than looking at the bottom of the screen to read
 * > the item info before clicking."
 *
 * ONE behaviour for every grid, applied to the grid's HOST rather than to
 * each cell: the listeners are delegated (`pointerover`/`focusin` bubble, and
 * `closest()` finds the cell), so an adopter adds one attribute and a
 * cursor-derived detail signal, not a handler per cell.
 *
 * ```html
 * <ul ngGrid #grid="appPmdIconGrid" [appPmdIconGrid]="cells()"
 *     [appPmdHoverDetail]="hoverDetail()"
 *     [hoverDetailDisabled]="panelCell() !== null">
 * ```
 *
 * ## What it is NOT
 *
 * Not an accessible DESCRIPTION. The card's words are `aria-hidden`; the
 * cell's own `aria-label` and the dialog's footer pane are what a screen
 * reader gets, unchanged. That is the whole reason this can be driven by
 * FOCUS as well as by hover without anything being announced twice — the
 * popout is a second rendering of the roving cursor, never a second source
 * of it. Which in turn is what gives requirement 4 (a controller sees the
 * same popout) for free: the d-pad arrives at the grid as real keydowns, the
 * grid moves DOM focus, and focus is already wired.
 *
 * ## Its actions (owner, 2026-09-29)
 *
 * > "can we add the withdraw and deposit buttons in the panel that appears
 * > when hovering too? On PC with mouse, its annoying to hover each then
 * > click the item then move the cursor down to deposit/withdraw … Should
 * > be reachable via controller too."
 *
 * A detail may carry `actions` — each one a second door to a button the
 * dialog already has (`PmdHoverDetailAction`). Every input reaches them:
 *
 * - **Mouse** — hover a cell, travel onto the card (the 1.4.13 grace below
 *   is the bridge), click. The press does not move focus.
 * - **Keyboard and pad, one press** — `DIALOG_DETAIL_PRIMARY` (Y / F) on a
 *   focused cell runs the card's PRIMARY action on that cell, card open or
 *   not (`runPrimary`).
 * - **Keyboard and pad, the rest** — `DIALOG_DETAIL_ACTIONS` (X / R) moves
 *   focus into the card's buttons (`enterActions`). While it is there the
 *   card CLAIMS the pad (`DialogService.claimInput`, the row menu's rule — a
 *   portaled card is a sibling of the dialog, not inside it), so the d-pad
 *   and the arrows walk the buttons, A and Enter press one, and B and Escape
 *   come back to the cell with the card still up. Right from the last column
 *   is NOT a way in: it already means "next row" and, on the last cell, "next
 *   page" (`PmdIconGridDirective`), and a third meaning would break both.
 * - **Keyboard, Tab** — the same way in, the one a keyboard player tries
 *   first (`onTabIntoCard`): while the card is up for the focused cell, Tab
 *   enters it, Tab and Shift+Tab cycle its buttons, and Shift+Tab from its
 *   first button (or Escape) comes back to the cell. Arrows stay on the grid.
 * - **Touch** — nothing here; see "Coarse pointers" below. A tap activates
 *   the cell, and every adopter's tap opens its own action menu, which
 *   carries the same moves (and the quantity picker a card has no room for).
 *
 * Not a replacement for the footer pane either. The pane stays: it is the
 * one surface a coarse pointer, a screen reader and a player who has not
 * moved the mouse can all read.
 *
 * ## Where the card goes
 *
 * `hover-detail-placement.ts` owns all of it, and owns it as a pure
 * function of measured rects so the arithmetic can be checked without a
 * browser. The short version: directly UNDER the hovered cell, above it when
 * there is no room below, never on the cell itself, centred on its column
 * and clamped into the grid. The cell is also the overlay's ORIGIN, so CDK
 * keeps the card attached to it; a scroll or a resize re-measures rather
 * than closing (`reposition`).
 *
 * ## Why it is above the dialog, and must stay there
 *
 * Every dialog is a CDK overlay rendered as `popover="manual"` — the browser
 * TOP LAYER — and nothing with a z-index paints over the top layer. The card
 * is a later popover, which is the only thing that does. That is CDK's
 * default today, but `provideLibUi()` flips the default off, and a card that
 * silently stopped being a popover would open UNDER the grid it describes.
 * So the card asks for the top layer itself and does not depend on whichever
 * default the app happens to provide: the directive provides its OWN
 * `Overlay`, and CDK's `Overlay` reads `OVERLAY_DEFAULT_CONFIG` from the
 * injector that built it — here, this one, which says `usePopover: true`.
 * `createLibOverlay` injects that `Overlay` like any other, so nothing in
 * ngx-ui had to learn about it.
 *
 * ## The three WCAG 2.2 AA obligations (1.4.13)
 *
 * - **Dismissible** — Escape closes the popout and NOT the dialog under it
 *   (`onKeydown` consumes the key only while the popout is up).
 * - **Hoverable** — the pointer can travel off the cell and onto the card.
 *   `BALANCE.hoverDetailDismissGraceMs` is how long the crossing may take,
 *   and the card cancels the dismissal when the pointer arrives. Leaving the
 *   card starts that same grace rather than closing, so the trip BACK to a
 *   cell re-anchors the popout instead of paying the open delay again. The
 *   card lies over the row below the one being read, so that trip is how a
 *   pointer reaches the cells it covers.
 * - **Persistent** — nothing times the popout out; it stays until the
 *   pointer leaves, focus leaves, its cell scrolls out of view, or Escape.
 *
 * ## Coarse pointers do nothing at all
 *
 * Gated on `(hover: hover) and (pointer: fine)`. A phone reports hover on a
 * TAP, so an ungated popout would open under the finger that is already
 * activating the cell — the same double-fire the `pointerType === 'mouse'`
 * gate exists to stop one layer down (doc 29 §3.4). Touch keeps tap-to-open;
 * what changes there is where the pane sits, which is a layout rule the
 * consumer owns (`PmdPointerMediaService.portraitDetail`).
 *
 * The one thing that survives the gate is Y / F: it acts on the focused
 * cell, not on the card, so a pad on a touch device still has it. X / R
 * needs the card to go into, and does nothing where it cannot show.
 */
@Directive({
    selector: '[appPmdHoverDetail]',
    standalone: true,
    exportAs: 'appPmdHoverDetail',
    // The top layer, always — see "Why it is above the dialog".
    providers: [Overlay, { provide: OVERLAY_DEFAULT_CONFIG, useValue: { usePopover: true } }],
    host: {
        '(pointerover)': 'onPointerOver($event)',
        '(pointerleave)': 'onPointerLeave()',
        // A press is a decision — the action panel is opening over the grid,
        // and a preview of what was just chosen is in the way of it.
        '(pointerdown)': 'dismiss()',
        '(focusin)': 'onFocusIn($event)',
        '(focusout)': 'onFocusOut($event)',
        '(keydown)': 'onKeydown($event)',
    },
})
export class PmdHoverDetailDirective {
    /**
     * What the CURSOR's cell says about itself — the same facts the footer
     * pane renders, so the two cannot disagree. Null suppresses the popout
     * (an empty grid, a placeholder cell).
     */
    readonly detail = input.required<PmdHoverDetail | null>({ alias: 'appPmdHoverDetail' });

    /** The element a popout anchors to. Overridable for non-grid lists. */
    readonly hoverDetailCell = input(DEFAULT_CELL_SELECTOR);

    /**
     * Turn the behaviour off without removing it — what a consumer binds
     * while a modal sub-panel is over the grid, so hovering a cell behind it
     * does not preview something the player cannot reach.
     */
    readonly hoverDetailDisabled = input(false);

    /**
     * False: the shortcuts without the card. Y / F still runs the focused
     * cell's primary action, but nothing pops out over the grid — for a
     * dialog whose own detail pane already follows the cursor, where a card
     * would only say the same words a second time (the Kecleon counter's
     * Buy panel, owner playtest 2026-11-13: "we shouldn't repeat the item
     * details twice"). X / R and Tab have no card to go into there, so they
     * keep their ordinary meanings.
     */
    readonly hoverDetailPreview = input(true);

    private readonly destroyRef = inject(DestroyRef);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly documentRef = inject(DOCUMENT);
    private readonly environment = inject(EnvironmentInjector);
    private readonly injector = inject(Injector);
    private readonly appRef = inject(ApplicationRef);
    private readonly media = inject(PmdPointerMediaService);
    private readonly dialogs = inject(DialogService);
    private readonly bindings = inject(InputBindingsService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly trans = inject(TranslateService);
    private readonly crashReports = inject(CrashReportService);

    /**
     * Is DOM focus on one of this grid's cells (or inside the card it
     * opened)? Kept as a signal because the hint line depends on it: the
     * shortcuts only work from a focused cell, so they are only printed then.
     */
    private readonly focusInside = signal(false);

    /** The shortcuts line, in the current device's words — or nothing. */
    private readonly hint = computed(() => {
        const detail = this.detail();
        const actions = detail?.actions ?? [];
        if (!this.focusInside() || actions.length === 0) return '';
        const more = this.inputDevice.binding(INPUT_ACTIONS.DIALOG_DETAIL_ACTIONS);
        // Touch has no shortcut to name (`InputDeviceService.choose`).
        if (!more) return '';
        const primary = actions.find(action => action.primary && !action.disabled);
        const key = this.inputDevice.binding(INPUT_ACTIONS.DIALOG_DETAIL_PRIMARY);
        return primary && key
            ? this.t('story.common.hoverDetail.hint', { primary: key, action: primary.label, more })
            : this.t('story.common.hoverDetail.hintMore', { more });
    });

    /** The actions group's name — "Actions for Oran Berry". */
    private readonly actionsLabel = computed(() => {
        const detail = this.detail();
        return detail?.actions?.length
            ? this.t('story.common.hoverDetail.actions', { item: detail.title })
            : '';
    });

    /** Releases the pad claim the card holds while focus is inside it. */
    private releaseClaim: (() => void) | null = null;
    /** Pad actions held down now — the lib re-emits "down" while held. */
    private readonly padHeld = new Set<string>();

    private panel: ComponentRef<PmdHoverDetailPanelComponent> | null = null;
    /**
     * The card's parked position while no overlay is up — and, because it is
     * in the document and laid out, the only place the card can be MEASURED.
     * See `ensurePanel`.
     */
    private holder: HTMLElement | null = null;
    /** The cell the popout is currently anchored to, or being opened for. */
    private anchor: HTMLElement | null = null;
    private openTimer: ReturnType<typeof setTimeout> | null = null;
    private dismissTimer: ReturnType<typeof setTimeout> | null = null;

    /**
     * The candidate positions for the NEXT open, rewritten in place by
     * `show()`.
     *
     * In place, and this array is a field rather than a literal in the config
     * below, because `LibOverlayController` reads `config.positions` inside
     * `open()` — so mutating this is how a freshly measured placement reaches
     * an overlay the controller owns, without a second positioning mechanism
     * or a lib change. Declared before `overlay`: class fields initialise in
     * order, and the config below captures this reference.
     */
    private readonly positions: ConnectedPosition[] = [UNMEASURED_POSITION];

    /**
     * Where `show()` last decided to put the card, for specs and for anyone
     * debugging a placement in the browser. Null while nothing is up.
     */
    private lastPlacement: HoverDetailPlacement | null = null;

    private readonly overlay = createLibOverlay({
        panelClass: 'pmd-hover-detail-pane',
        positions: this.positions,
        // Decorative: it must never take focus, and it must never GIVE focus
        // back either — `restoreFocus` would yank the caret to a grid cell
        // every time a popout closed behind the player's back.
        trapFocus: false,
        initialFocus: 'none',
        restoreFocus: false,
        onClosed: () => this.afterClose(),
    });

    /** Whether a popout is up. Read by specs and by the rare consumer. */
    readonly isOpen = this.overlay.isOpen;

    /** Where the open popout was placed, or null. Read by specs. */
    placement(): HoverDetailPlacement | null {
        return this.isOpen() ? this.lastPlacement : null;
    }

    constructor() {
        // Keep the card's content in step with the cursor. This is also what
        // makes the immediate cell-to-cell re-anchor honest: `pointerover`
        // fires BEFORE the consumer's `pointerenter` has moved the cursor, so
        // the card is anchored first and its words arrive with the next
        // change detection rather than a frame late and stale.
        effect(() => {
            const detail = this.detail();
            this.panel?.setInput('detail', detail);
            if (detail === null) this.dismiss();
        });
        effect(() => {
            const hint = this.hint();
            const label = this.actionsLabel();
            this.panel?.setInput('hint', hint);
            this.panel?.setInput('actionsLabel', label);
        });
        effect(() => {
            if (this.hoverDetailDisabled() || !this.hoverDetailPreview() || !this.media.finePointer()) {
                this.dismiss();
            }
        });

        const holders = padHolders.get(this.gamepad) ?? 0;
        if (holders === 0) this.registerPad();
        padHolders.set(this.gamepad, holders + 1);
        const pad = this.gamepad.buttonEvents().subscribe(event => {
            if (event.action !== PAD.PRIMARY && event.action !== PAD.ACTIONS) return;
            // Held-button bookkeeping first, so a release that lands anywhere
            // still counts: one press is one withdrawal, never a stream.
            if (event.type === 'up') {
                this.padHeld.delete(event.action);
                return;
            }
            if (event.type !== 'down' || this.padHeld.has(event.action)) return;
            this.padHeld.add(event.action);
            // Every grid in the app sees this press; the one whose cell has
            // focus, in the dialog the pad is driving, is the one it is for.
            const cell = this.focusedCell();
            if (!cell || !this.detail()?.actions?.length) return;
            if (!this.dialogs.drivesInput(this.host)) return;
            if (event.action === PAD.PRIMARY) this.runPrimary();
            else this.enterActions(cell);
        });

        this.destroyRef.onDestroy(() => {
            pad.unsubscribe();
            const left = (padHolders.get(this.gamepad) ?? 1) - 1;
            padHolders.set(this.gamepad, left);
            if (left === 0) {
                this.gamepad.unregisterAction(PAD.PRIMARY);
                this.gamepad.unregisterAction(PAD.ACTIONS);
            }
            this.releaseInput();
            this.clearTimers();
            this.overlay.close();
            if (this.panel) {
                this.appRef.detachView(this.panel.hostView);
                this.panel.destroy();
                this.panel = null;
            }
            this.holder?.remove();
            this.holder = null;
        });
    }

    // ─── Pointer ───

    protected onPointerOver(event: PointerEvent): void {
        // `pointerover` reports `touch` for a tap, and the media gate already
        // refuses a coarse device — both, because a hybrid laptop is fine AND
        // touchable, and there the finger must still not summon a popout.
        if (event.pointerType === 'touch' || event.pointerType === 'pen') return;
        const cell = this.cellFor(event.target);
        // A gap BETWEEN cells is not a reason to close: the pointer is still
        // in the grid, and closing there would flicker on every crossing.
        if (!cell) return;
        this.cancelDismiss();
        if (cell === this.anchor && this.isOpen()) return;
        this.anchor = cell;
        // No delay once a popout is up — "hover through items" is one panel
        // following the pointer, not N of them fading in. The delay is paid
        // by the FIRST cell only, so crossing a grid on the way somewhere
        // else opens nothing.
        if (this.isOpen()) this.show(cell);
        else this.scheduleOpen(cell);
    }

    // ─── Focus (keyboard, and the d-pad through it) ───

    protected onFocusIn(event: FocusEvent): void {
        const cell = this.cellFor(event.target);
        if (!cell) return;
        this.focusInside.set(true);
        this.cancelDismiss();
        if (cell === this.anchor && this.isOpen()) return;
        this.anchor = cell;
        if (this.isOpen()) this.show(cell);
        else this.scheduleOpen(cell);
    }

    /**
     * Scheduled rather than immediate, because a page turn DESTROYS the
     * focused cell and builds a new one: focus leaves with no `relatedTarget`
     * and lands again in the same task. The grace makes that one move
     * instead of a close and an open.
     */
    protected onFocusOut(event: FocusEvent): void {
        const next = event.relatedTarget as Node | null;
        if (next && this.host.contains(next)) return;
        // Into the card's own buttons is not leaving: that is X / R.
        if (next && this.cardContains(next)) return;
        this.focusInside.set(false);
        this.scheduleDismiss();
    }

    /**
     * The pointer left the grid. A grace, as ever — unless focus is in the
     * card: a keyboard player whose mouse happens to be resting on the grid
     * must not have the buttons they are on closed under them by a nudge.
     */
    protected onPointerLeave(): void {
        if (this.cardHoldsFocus()) return;
        this.scheduleDismiss();
    }

    // ─── Keyboard ───

    /**
     * 1.4.13 Dismissible. Consumed ONLY while a popout is up, so Escape still
     * means "close the dialog" the rest of the time — the popout is not
     * allowed to become another thing a player has to escape from twice.
     */
    protected onKeydown(event: KeyboardEvent): void {
        if (this.onShortcut(event)) return;
        if (this.onTabIntoCard(event)) return;
        if (event.key !== 'Escape' || !this.isOpen()) return;
        event.preventDefault();
        event.stopPropagation();
        this.dismiss();
    }

    /**
     * The keyboard half of Y and X (`DIALOG_DETAIL_ACTIONS`: F and R by
     * default), from a focused cell. Declined on anything that takes typed
     * text, and on a held key: one press is one move.
     */
    private onShortcut(event: KeyboardEvent): boolean {
        if (event.defaultPrevented || event.isComposing) return false;
        if (acceptsTypedText(event.target)) return false;
        const action = this.bindings.actionFor(event, DIALOG_DETAIL_ACTIONS);
        if (!action) return false;
        const cell = this.cellFor(event.target);
        if (!cell || this.hoverDetailDisabled() || !this.detail()?.actions?.length) return false;
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return true;
        if (action === INPUT_ACTIONS.DIALOG_DETAIL_PRIMARY) this.runPrimary();
        else this.enterActions(cell);
        return true;
    }

    /**
     * Tab from a focused cell whose card is up (or on its way up) goes INTO
     * the card, onto its first enabled button (owner, 2026-10-21):
     *
     * > "if I press arrow key it should move me to the next item, but if i
     * > press tab, it should allow me to reach the panel button."
     *
     * Before this, Tab did what the browser does — moved to the next tab
     * stop in the DIALOG, the footer's Close — and that focus leaving the
     * grid for somewhere other than the card is exactly what closes the card
     * (`onFocusOut`). So the card vanished under the press meant to reach it.
     *
     * Inside, Tab and Shift+Tab cycle the card's buttons, and Shift+Tab from
     * the first (or Escape) comes back to the cell (`onCardKeydown`).
     * Arrows never enter it: the card can sit ABOVE a cell, and an Up that
     * reached it and a Down that left it for another cell's card would loop.
     *
     * Only while the card is showing for this cell. After Escape has put it
     * away, Tab is the browser's again — the way out of the grid — so the
     * card is never a stop a keyboard player cannot get past.
     */
    private onTabIntoCard(event: KeyboardEvent): boolean {
        if (event.key !== 'Tab' || event.shiftKey || event.defaultPrevented) return false;
        if (event.altKey || event.ctrlKey || event.metaKey) return false;
        const cell = this.cellFor(event.target);
        if (!cell || cell !== this.anchor) return false;
        if (!this.isOpen() && this.openTimer === null) return false;
        if (!this.enterActions(cell)) return false;
        event.preventDefault();
        return true;
    }

    // ─── Actions ───

    /**
     * Y / F: the focused cell's primary move, straight from the grid. The
     * detail IS the focused cell's — every adopter points its cursor on
     * `(focus)` — so this acts on exactly what the cell and the card say.
     */
    runPrimary(): void {
        if (this.hoverDetailDisabled()) return;
        const primary = this.detail()?.actions?.find(action => action.primary);
        if (primary) this.run(primary);
    }

    /**
     * X / R (and Tab, `onTabIntoCard`): into the card, on its first enabled
     * button. True when focus landed there. The card opens
     * NOW if it is not up yet — the open delay is for a pointer sweeping
     * past, and this is a request. Nothing happens where the card cannot
     * show at all (a coarse pointer, a disabled grid), which leaves the
     * cell's own menu as the way to the same moves.
     */
    enterActions(cell: HTMLElement): boolean {
        if (this.hoverDetailDisabled()) return false;
        const actions = this.detail()?.actions ?? [];
        if (!actions.some(action => !action.disabled)) return false;
        this.cancelDismiss();
        if (this.anchor !== cell || !this.isOpen()) {
            this.clearTimer('openTimer');
            this.anchor = cell;
            this.show(cell);
        }
        if (!this.isOpen() || !this.panel) return false;
        // Rendered NOW: a button the card has not drawn yet cannot be focused.
        this.panel.changeDetectorRef.detectChanges();
        const first = this.cardButtons()[0];
        if (!first) return false;
        first.focus();
        return this.cardHoldsFocus();
    }

    /**
     * Run one action — the card's buttons, Y and F all end here. Awaited, so
     * that once the move has landed the card can re-measure against a grid
     * that may have lost the very cell it was anchored to (the last copy
     * withdrawn), and focus that fell with that cell can be put back.
     */
    private run(action: PmdHoverDetailAction): void {
        if (action.disabled) return;
        const hadFocus = this.focusInside() || this.cardHoldsFocus();
        // Where the acted-on cell sits, so the cell that slides into its
        // place can take focus if this one is gone afterwards.
        const at = this.cellIndex(this.anchor ?? this.focusedCell());
        const report = this.crashReports.reportRejection('hover-detail/action');
        let result: unknown;
        try {
            // Called in the press's own task, not a microtask later — a
            // handler that opens something may need the user activation.
            result = action.run();
        } catch (error) {
            report(error);
        }
        void Promise.resolve(result)
            .catch(report)
            .then(() => {
                // An awaited action may close with its owning dialog. Registering
                // another render callback on that destroyed view throws NG0911.
                if (this.destroyRef.destroyed) return;
                afterNextRender(() => this.afterAction(hadFocus, at), { injector: this.injector });
            });
    }

    private afterAction(hadFocus: boolean, at: number): void {
        this.reposition();
        if (!hadFocus) return;
        const active = this.documentRef.activeElement;
        const lost = !active || active === this.documentRef.body || !active.isConnected;
        if (lost) this.homeFocus(this.anchor, at);
    }

    /**
     * B / Escape from inside the card: back onto the cell it describes, card
     * still up — "return to the cell", not "close everything".
     */
    private returnToCell(): void {
        this.homeFocus(this.anchor);
    }

    /**
     * Put focus back in the grid: on `cell`'s control when it is still
     * there; else on whichever cell now sits where it was (`at` — after the
     * last copy is withdrawn, the next item slides into its place); else on
     * the grid's own tab stop.
     */
    private homeFocus(cell: HTMLElement | null, at = -1): void {
        const cells = this.cells();
        const standIn = at >= 0 && cells.length > 0 ? cells[Math.min(at, cells.length - 1)] : null;
        const home = cell?.isConnected && this.host.contains(cell) ? cell : standIn;
        const target =
            (home ? this.focusableIn(home) : null) ??
            this.host.querySelector<HTMLElement>('[tabindex="0"]') ??
            this.focusableIn(this.host);
        target?.focus();
    }

    private cells(): HTMLElement[] {
        return [...this.host.querySelectorAll<HTMLElement>(this.hoverDetailCell())];
    }

    private cellIndex(cell: HTMLElement | null): number {
        return cell ? this.cells().indexOf(cell) : -1;
    }

    private focusableIn(root: HTMLElement): HTMLElement | null {
        return root.matches(CELL_FOCUSABLE) ? root : root.querySelector<HTMLElement>(CELL_FOCUSABLE);
    }

    /** The cell holding DOM focus, if one of this grid's does. */
    private focusedCell(): HTMLElement | null {
        return this.cellFor(this.documentRef.activeElement);
    }

    private cardContains(node: Node | null): boolean {
        const card = this.panel?.location.nativeElement as HTMLElement | undefined;
        return !!node && !!card && card.contains(node);
    }

    private cardHoldsFocus(): boolean {
        return this.cardContains(this.documentRef.activeElement);
    }

    /**
     * Focus arrived in the card: take the pad for it, so the d-pad walks
     * ITS buttons, A presses the focused one, and B comes back to the cell
     * rather than closing the dialog (`DialogService.claimInput`).
     */
    private onCardFocusIn(): void {
        this.focusInside.set(true);
        this.cancelDismiss();
        if (this.releaseClaim) return;
        const card = this.panel?.location.nativeElement as HTMLElement | undefined;
        if (!card) return;
        this.releaseClaim = this.dialogs.claimInput({
            element: card,
            cancel: () => this.returnToCell(),
        });
    }

    private onCardFocusOut(event: FocusEvent): void {
        const next = event.relatedTarget as Node | null;
        if (next && this.cardContains(next)) return;
        this.releaseInput();
        if (next && this.host.contains(next)) return;
        this.focusInside.set(false);
        this.scheduleDismiss();
    }

    /**
     * The card's own keys while focus is in it. Escape is "back to the cell"
     * and is stopped here, so neither the card's overlay nor the dialog under
     * it sees it.
     *
     * Tab is placed by hand, never left to the browser: the card is a
     * portaled popover at the end of the document, so the browser's "next"
     * from its last button is nowhere near the grid. Tab cycles the card's
     * buttons (last wraps to first, owner 2026-10-21: "Tab/Shift+Tab cycle
     * within the panel"); Shift+Tab from the first button is the cell again.
     * Not a trap (WCAG 2.1.2): Shift+Tab and Escape both always lead out, to
     * the cell, and from there Tab after Escape is the browser's own.
     */
    private onCardKeydown(event: KeyboardEvent): void {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            this.returnToCell();
            return;
        }
        if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
        const buttons = this.cardButtons();
        if (buttons.length === 0) return;
        event.preventDefault();
        event.stopPropagation();
        const at = buttons.indexOf(this.documentRef.activeElement as HTMLElement);
        const next = at + (event.shiftKey ? -1 : 1);
        if (next < 0) this.returnToCell();
        else buttons[next % buttons.length].focus();
    }

    /** The card's buttons a press can land on, in order. */
    private cardButtons(): HTMLElement[] {
        const card = this.panel?.location.nativeElement as HTMLElement | undefined;
        return [...(card?.querySelectorAll<HTMLElement>('.actions button:not([disabled])') ?? [])];
    }

    private releaseInput(): void {
        this.releaseClaim?.();
        this.releaseClaim = null;
    }

    /**
     * No repeats: one press is one move. `padHeld` alone could not promise
     * that, because the grid a move rebuilds starts with none held.
     */
    private registerPad(): void {
        this.gamepad.registerAction(PAD.PRIMARY, {
            gamepad: { buttons: [...this.bindings.buttonsFor(INPUT_ACTIONS.DIALOG_DETAIL_PRIMARY)] },
            repeat: false,
        });
        this.gamepad.registerAction(PAD.ACTIONS, {
            gamepad: { buttons: [...this.bindings.buttonsFor(INPUT_ACTIONS.DIALOG_DETAIL_ACTIONS)] },
            repeat: false,
        });
    }

    private t(key: string, params?: Record<string, string | number>): string {
        const value: unknown = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    // ─── Open / close ───

    private scheduleOpen(cell: HTMLElement): void {
        this.clearTimer('openTimer');
        if (!this.hoverDetailPreview()) return;
        this.openTimer = setTimeout(() => {
            this.openTimer = null;
            // Another dialog (or a menu) opened over the grid during the
            // delay, e.g. a cell menu that hands focus back to its cell as
            // it opens the Wardrobe. The card would land above that dialog
            // and take its first Escape. Asked here and not in `show()`,
            // which also moves an OPEN card, and that card may be the one
            // holding the input.
            if (!this.dialogs.drivesInput(this.host)) return;
            if (this.anchor === cell) this.show(cell);
        }, BALANCE.hoverDetailOpenDelayMs);
    }

    /** Open (or re-anchor) the card against `cell`, now. */
    private show(cell: HTMLElement): void {
        if (this.hoverDetailDisabled() || !this.hoverDetailPreview() || !this.media.finePointer()) return;
        if (this.detail() === null) return;
        if (!this.host.contains(cell)) return;
        const element = this.ensurePanel();
        this.place(cell, element);
        // `LibOverlayController.open` is a no-op while open, and the ORIGIN
        // is what changed — so a move is a close and an open. The element is
        // returned to its holder and lifted again inside one task, so the
        // browser paints it once, in its new place.
        if (this.isOpen()) this.overlay.close();
        // The CELL is the origin: every offset the placement math produced is
        // measured from the cell's box, and CDK re-derives the position from
        // the origin's rect on the next frame and on every reposition. The
        // grid stays the trigger, which is what outside-pointer dismissal
        // tests against.
        this.overlay.open({ trigger: this.host, origin: cell, element });
        this.documentRef.addEventListener('scroll', this.onViewportChange, true);
        this.documentRef.defaultView?.addEventListener('resize', this.onViewportChange);
    }

    /** Measure against `cell` and rewrite the candidate positions in place. */
    private place(cell: HTMLElement, card: HTMLElement): void {
        const input = this.measure(cell, card);
        this.positions.splice(0, this.positions.length, ...hoverDetailPositions(input));
        this.lastPlacement = hoverDetailPlacement(input);
    }

    /**
     * A scroll or a resize moved the cell, the viewport, or both — so the side
     * the card fits on, and its clamp into the grid, may have changed too.
     * CDK follows the origin by itself, but only with the offsets it was
     * given; this re-derives them and has CDK re-apply.
     *
     * A cell that has left the page, or scrolled out of the grid's box that
     * clips it, has nothing left on screen for the card to describe, and
     * THAT closes it. Strict comparisons, so a layout-less host (jsdom, every
     * rect zero) counts as in view.
     */
    private reposition(): void {
        const cell = this.anchor;
        if (!this.isOpen() || !cell || !this.panel) return;
        if (!cell.isConnected || !this.host.contains(cell)) {
            this.dismiss();
            return;
        }
        const box = cell.getBoundingClientRect();
        const grid = this.host.getBoundingClientRect();
        if (box.bottom < grid.top || box.top > grid.bottom) {
            this.dismiss();
            return;
        }
        this.place(cell, this.panel.location.nativeElement as HTMLElement);
        this.overlay.updatePosition();
    }

    /**
     * Everything the placement math needs, read in one go.
     *
     * All reads and no writes, deliberately: the browser flushes layout once
     * for the lot rather than once per `getBoundingClientRect`.
     */
    private measure(cell: HTMLElement, card: HTMLElement): HoverDetailPlacementInput {
        const cardRect = card.getBoundingClientRect();
        const view = this.documentRef.defaultView;
        return {
            grid: this.host.getBoundingClientRect(),
            cell: cell.getBoundingClientRect(),
            // The card's WIDTH is all this needs to be right about, and the
            // width is stated in CSS (`20em`, capped) rather than grown by
            // content — so measuring it against the item the card is still
            // showing, one cursor move behind, is exact. Its height is a
            // preference among positions CDK will re-measure anyway.
            card: { width: cardRect.width, height: cardRect.height },
            viewport: { width: view?.innerWidth ?? 0, height: view?.innerHeight ?? 0 },
            gap: BALANCE.hoverDetailGapPx,
        };
    }

    protected scheduleDismiss(): void {
        if (!this.isOpen() && this.openTimer === null) return;
        this.clearTimer('dismissTimer');
        this.dismissTimer = setTimeout(
            () => {
                this.dismissTimer = null;
                this.dismiss();
            },
            BALANCE.hoverDetailDismissGraceMs,
        );
    }

    private cancelDismiss(): void {
        this.clearTimer('dismissTimer');
    }

    /**
     * Close now, whatever was about to happen. Focus that was in the card
     * goes back to the grid first — the card is about to leave the document,
     * and focus inside a removed element falls to body, where the next
     * press does nothing.
     */
    dismiss(): void {
        const refocus = this.cardHoldsFocus() ? this.anchor : undefined;
        this.clearTimers();
        this.anchor = null;
        this.lastPlacement = null;
        this.overlay.close();
        if (refocus !== undefined) this.homeFocus(refocus);
    }

    /** The overlay has gone, by any route — stop listening for movement. */
    private afterClose(): void {
        this.releaseInput();
        this.documentRef.removeEventListener('scroll', this.onViewportChange, true);
        this.documentRef.defaultView?.removeEventListener('resize', this.onViewportChange);
    }

    /**
     * Scroll (capture phase: the scroll of an inner pane does not bubble) or
     * resize. See `reposition`.
     */
    private readonly onViewportChange = (): void => this.reposition();

    // ─── The card ───

    /**
     * The card, created on first use and reused thereafter.
     *
     * Built imperatively into a holder of its own rather than written into
     * every consumer's template: `DomPortal` refuses an element with no
     * parent, and the holder is where the portal puts the card back when the
     * overlay closes. Lazy, so a phone — where this behaviour is off
     * entirely — never pays for the component at all.
     *
     * The holder is in the DOCUMENT and off-screen, where a detached `<div>`
     * would have done before job 1042, because the card now has to be
     * MEASURED before the overlay opens (`measure`) and a detached element
     * has no box. Off-screen and `visibility: hidden` rather than hidden by
     * `display`, which would take the layout away again.
     */
    private ensurePanel(): HTMLElement {
        if (this.panel) return this.panel.location.nativeElement as HTMLElement;
        const ref = createComponent(PmdHoverDetailPanelComponent, {
            environmentInjector: this.environment,
        });
        const element = ref.location.nativeElement as HTMLElement;
        const holder = this.documentRef.createElement('div');
        holder.style.cssText =
            'position:fixed;top:0;left:-10000px;visibility:hidden;pointer-events:none;';
        holder.appendChild(element);
        this.documentRef.body.appendChild(holder);
        this.holder = holder;
        // Outside any view, so nothing would refresh it — attach it to the
        // application so its OnPush inputs actually render.
        this.appRef.attachView(ref.hostView);
        ref.setInput('detail', this.detail());
        ref.setInput('hint', this.hint());
        ref.setInput('actionsLabel', this.actionsLabel());
        ref.instance.act.subscribe(action => this.run(action));
        // Rendered NOW, not on the next cycle: the first `measure()` happens
        // in this same task and an unrendered card has no width to read.
        ref.changeDetectorRef.detectChanges();
        this.panel = ref;
        // 1.4.13 Hoverable: reaching the card keeps it.
        element.addEventListener('pointerenter', () => this.cancelDismiss());
        // Leaving it is a GRACE, not a close: the card covers the row under
        // the hovered cell, so leaving it is how the pointer gets to those
        // cells, and closing on the way out would make the one it lands on
        // pay the open delay again. `pointerover` on a cell cancels this;
        // nothing else does.
        element.addEventListener('pointerleave', () => {
            if (!this.cardHoldsFocus()) this.scheduleDismiss();
        });
        element.addEventListener('focusin', () => this.onCardFocusIn());
        element.addEventListener('focusout', event => this.onCardFocusOut(event));
        element.addEventListener('keydown', event => this.onCardKeydown(event));
        return element;
    }

    // ─── Internals ───

    private cellFor(target: EventTarget | null): HTMLElement | null {
        if (!(target instanceof Element)) return null;
        const cell = target.closest<HTMLElement>(this.hoverDetailCell());
        return cell && this.host.contains(cell) ? cell : null;
    }

    private clearTimer(which: 'openTimer' | 'dismissTimer'): void {
        const handle = this[which];
        if (handle !== null) clearTimeout(handle);
        this[which] = null;
    }

    private clearTimers(): void {
        this.clearTimer('openTimer');
        this.clearTimer('dismissTimer');
    }
}
