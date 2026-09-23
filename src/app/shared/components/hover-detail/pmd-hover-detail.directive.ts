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
import { OVERLAY_DEFAULT_CONFIG, Overlay } from '@angular/cdk/overlay';
import type { ConnectedPosition } from '@angular/cdk/overlay';
import { createLibOverlay } from '@singularity/ngx-ui';
import { BALANCE } from '../../config/balance.config';
import { PmdHoverDetailPanelComponent } from './pmd-hover-detail-panel.component';
import type { PmdHoverDetail } from './pmd-hover-detail-panel.component';
import { PmdPointerMediaService } from './pmd-pointer-media.service';
import { hoverDetailPlacement, hoverDetailPositions } from './hover-detail-placement';
import type { HoverDetailPlacement, HoverDetailPlacementInput } from './hover-detail-placement';

export type { PmdHoverDetail } from './pmd-hover-detail-panel.component';

/** What counts as a cell, unless a consumer names something else. */
const DEFAULT_CELL_SELECTOR = '[role="gridcell"]';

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
 */
@Directive({
    selector: '[appPmdHoverDetail]',
    standalone: true,
    exportAs: 'appPmdHoverDetail',
    // The top layer, always — see "Why it is above the dialog".
    providers: [Overlay, { provide: OVERLAY_DEFAULT_CONFIG, useValue: { usePopover: true } }],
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

    /** Close now, whatever was about to happen. */
    dismiss(): void {
        this.clearTimers();
        this.anchor = null;
        this.lastPlacement = null;
        this.overlay.close();
    }

    /** The overlay has gone, by any route — stop listening for movement. */
    private afterClose(): void {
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
        element.addEventListener('pointerleave', () => this.scheduleDismiss());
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
