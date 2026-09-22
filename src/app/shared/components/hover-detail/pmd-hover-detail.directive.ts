import {
    ApplicationRef,
    DestroyRef,
    Directive,
    ElementRef,
    EnvironmentInjector,
    createComponent,
    effect,
    inject,
    input,
} from '@angular/core';
import type { ComponentRef } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import type { ConnectedPosition } from '@angular/cdk/overlay';
import { createLibOverlay } from '@singularity/ngx-ui';
import { BALANCE } from '../../config/balance.config';
import { PmdHoverDetailPanelComponent } from './pmd-hover-detail-panel.component';
import type { PmdHoverDetail } from './pmd-hover-detail-panel.component';
import { PmdPointerMediaService } from './pmd-pointer-media.service';

export type { PmdHoverDetail } from './pmd-hover-detail-panel.component';

/** What counts as a cell, unless a consumer names something else. */
const DEFAULT_CELL_SELECTOR = '[role="gridcell"]';

/**
 * Beside the cell first, above/below only as a fallback.
 *
 * Sideways is what keeps the popout out of the pointer's way: a player
 * reading a grid sweeps ALONG a row, so a card under the cell sits exactly
 * where the pointer is going next — it would be entered, then left, then
 * entered again, and the flicker reads as a bug. Beside the cell the pointer
 * only meets it on purpose, which is also what makes 1.4.13's "hoverable"
 * reachable rather than accidental.
 */
const HOVER_POSITIONS: ConnectedPosition[] = [
    { originX: 'end', originY: 'top', overlayX: 'start', overlayY: 'top', offsetX: 8 },
    { originX: 'start', originY: 'top', overlayX: 'end', overlayY: 'top', offsetX: -8 },
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 8 },
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -8 },
];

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
 * Not an accessible surface. The popout is `aria-hidden` and holds nothing
 * focusable; the cell's own `aria-label` and the dialog's footer pane are
 * what a screen reader gets, unchanged. That is the whole reason this can be
 * driven by FOCUS as well as by hover without anything being announced
 * twice — the popout is a second rendering of the roving cursor, never a
 * second source of it. Which in turn is what gives requirement 4 (a
 * controller sees the same popout) for free: the d-pad arrives at the grid
 * as real keydowns, the grid moves DOM focus, and focus is already wired.
 *
 * Not a replacement for the footer pane either. The pane stays: it is the
 * one surface a coarse pointer, a screen reader and a player who has not
 * moved the mouse can all read.
 *
 * ## The three WCAG 2.2 AA obligations (1.4.13)
 *
 * - **Dismissible** — Escape closes the popout and NOT the dialog under it
 *   (`onKeydown` consumes the key only while the popout is up).
 * - **Hoverable** — the pointer can travel off the cell and onto the card.
 *   `BALANCE.hoverDetailDismissGraceMs` is how long the crossing may take,
 *   and the card cancels the dismissal when the pointer arrives.
 * - **Persistent** — nothing times the popout out; it stays until the
 *   pointer leaves, focus leaves, the content scrolls, or Escape.
 *
 * ## Coarse pointers do nothing at all
 *
 * Gated on `(hover: hover) and (pointer: fine)`. A phone reports hover on a
 * TAP, so an ungated popout would open under the finger that is already
 * activating the cell — the same double-fire the `pointerType === 'mouse'`
 * gate exists to stop one layer down (doc 29 §3.4). Touch keeps tap-to-open;
 * what changes there is where the pane sits, which is a layout rule the
 * consumer owns (`PmdPointerMediaService.portraitDetail`).
 */
@Directive({
    selector: '[appPmdHoverDetail]',
    standalone: true,
    exportAs: 'appPmdHoverDetail',
    host: {
        '(pointerover)': 'onPointerOver($event)',
        '(pointerleave)': 'scheduleDismiss()',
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

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly documentRef = inject(DOCUMENT);
    private readonly environment = inject(EnvironmentInjector);
    private readonly appRef = inject(ApplicationRef);
    private readonly media = inject(PmdPointerMediaService);

    private panel: ComponentRef<PmdHoverDetailPanelComponent> | null = null;
    /** The cell the popout is currently anchored to, or being opened for. */
    private anchor: HTMLElement | null = null;
    private openTimer: ReturnType<typeof setTimeout> | null = null;
    private dismissTimer: ReturnType<typeof setTimeout> | null = null;

    private readonly overlay = createLibOverlay({
        panelClass: 'pmd-hover-detail-pane',
        positions: HOVER_POSITIONS,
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
            if (this.hoverDetailDisabled() || !this.media.finePointer()) this.dismiss();
        });

        inject(DestroyRef).onDestroy(() => {
            this.clearTimers();
            this.overlay.close();
            if (this.panel) {
                this.appRef.detachView(this.panel.hostView);
                this.panel.destroy();
                this.panel = null;
            }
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
        this.scheduleDismiss();
    }

    // ─── Keyboard ───

    /**
     * 1.4.13 Dismissible. Consumed ONLY while a popout is up, so Escape still
     * means "close the dialog" the rest of the time — the popout is not
     * allowed to become another thing a player has to escape from twice.
     */
    protected onKeydown(event: KeyboardEvent): void {
        if (event.key !== 'Escape' || !this.isOpen()) return;
        event.preventDefault();
        event.stopPropagation();
        this.dismiss();
    }

    // ─── Open / close ───

    private scheduleOpen(cell: HTMLElement): void {
        this.clearTimer('openTimer');
        this.openTimer = setTimeout(() => {
            this.openTimer = null;
            if (this.anchor === cell) this.show(cell);
        }, BALANCE.hoverDetailOpenDelayMs);
    }

    /** Open (or re-anchor) the card against `cell`, now. */
    private show(cell: HTMLElement): void {
        if (this.hoverDetailDisabled() || !this.media.finePointer()) return;
        if (this.detail() === null) return;
        if (!this.host.contains(cell)) return;
        const element = this.ensurePanel();
        // `LibOverlayController.open` is a no-op while open, and the anchor is
        // what changed — so a move is a close and an open. The element is
        // returned to its holder and lifted again inside one task, so the
        // browser paints it once, in its new place.
        if (this.isOpen()) this.overlay.close();
        this.overlay.open({ trigger: cell, element });
        this.documentRef.addEventListener('scroll', this.onScroll, true);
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

    /** Close now, whatever was about to happen. */
    dismiss(): void {
        this.clearTimers();
        this.anchor = null;
        this.overlay.close();
    }

    /** The overlay has gone, by any route — stop listening for scroll. */
    private afterClose(): void {
        this.documentRef.removeEventListener('scroll', this.onScroll, true);
    }

    /**
     * Content that moved out from under the popout is content the popout is
     * now lying about, so a scroll dismisses rather than repositions.
     * Capture phase: the scroll of an inner pane does not bubble.
     */
    private readonly onScroll = (): void => this.dismiss();

    // ─── The card ───

    /**
     * The card, created on first use and reused thereafter.
     *
     * Built imperatively into a DETACHED holder rather than written into
     * every consumer's template: `DomPortal` refuses an element with no
     * parent, and the holder is where the portal puts the card back when the
     * overlay closes. Lazy, so a phone — where this behaviour is off
     * entirely — never pays for the component at all.
     */
    private ensurePanel(): HTMLElement {
        if (this.panel) return this.panel.location.nativeElement as HTMLElement;
        const ref = createComponent(PmdHoverDetailPanelComponent, {
            environmentInjector: this.environment,
        });
        const element = ref.location.nativeElement as HTMLElement;
        // The detached holder: `DomPortal` throws on an element with no
        // parent, and this is where it puts the card back on close.
        this.documentRef.createElement('div').appendChild(element);
        // Outside any view, so nothing would refresh it — attach it to the
        // application so its OnPush inputs actually render.
        this.appRef.attachView(ref.hostView);
        ref.setInput('detail', this.detail());
        this.panel = ref;
        // 1.4.13 Hoverable: reaching the card keeps it, leaving it ends it.
        element.addEventListener('pointerenter', () => this.cancelDismiss());
        element.addEventListener('pointerleave', () => this.dismiss());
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
