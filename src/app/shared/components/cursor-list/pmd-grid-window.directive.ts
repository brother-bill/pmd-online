import {
    DestroyRef,
    Directive,
    ElementRef,
    afterRenderEffect,
    inject,
    input,
    output,
    untracked,
} from '@angular/core';
import { measureRowFit } from './row-fit';

/** The rows and cells this directive reads out of its host's DOM. */
const ROW = '[role="row"]';
const CELL = '[role="gridcell"]';

/**
 * Put DOM focus on a row's `column`-th cell, clamped to what the row has.
 *
 * The focusable node is the cell's widget when it has one: a cell holding a
 * single `ngGridCellWidget` delegates its tab stop to that control and
 * carries `tabindex="-1"` itself, so focusing the cell would land the ring
 * on an inert wrapper. Exported because both callers that need it — a page
 * turn here, and a dialog returning from a sub-panel — must agree on which
 * of the two nodes "the cell" means.
 */
export function focusCellInRow(row: HTMLElement | null | undefined, column: number): void {
    const cells = row?.querySelectorAll<HTMLElement>(CELL);
    if (!cells?.length) return;
    const cell = cells[Math.min(Math.max(0, column), cells.length - 1)];
    (cell.querySelector<HTMLElement>('[ngGridCellWidget]') ?? cell).focus();
}

/**
 * The retro half of an `@angular/aria` grid: a measured window, and the
 * escape valve for an arrow the grid declined.
 *
 * Goes on the same element as `ngGrid`, whose rows carry one interactive
 * control per cell (docs/design/29-retro-lists.md §7a — the rule for which
 * pattern a dialog picks). The Aria grid already owns two-dimensional arrow
 * movement and the roving tabindex that collapses a whole list into ONE tab
 * stop; what it does not know is that the rows it holds are a *page* of a
 * longer list, and what it does with an arrow it cannot honour is nothing
 * at all — which for a gamepad, with no Tab key, is a keyboard trap.
 *
 * ## `(declined)` — the seam, and why it is positional
 *
 * With `rowWrap="nowrap"` the cursor clamps rather than wrapping (doc 29
 * §3.2: wrapping teleports the window and makes "▲ is hidden" and "Up goes
 * to the bottom" true at the same time). Clamping means Up on the first row
 * and Down on the last row do nothing — and the grid still consumes the
 * key, so nobody downstream can tell. This emits `(declined)` for exactly
 * those two cases and leaves the consumer to decide: turn the data page if
 * there is one, else hand the direction to `DialogService.walkFocus` so the
 * header and the footer stay reachable by pad. That is the same contract
 * `PmdCursorListDirective` honours for Left/Right, and it is why there are
 * two arrow owners in this app and not three.
 *
 * "Declined" is decided **positionally** — is the focused cell's row the
 * first/last row in the grid? — rather than by watching focus move. That is
 * deliberate: the Aria grid moves DOM focus in an `afterRenderEffect`, not
 * in its keydown handler, so a before/after comparison of
 * `document.activeElement` reports "declined" for *every* press, and a
 * comparison of the grid's own `activeCell` would mean reaching into its
 * underscore-prefixed pattern. The position is synchronous, public, and
 * exactly as true.
 *
 * ## `(rowFit)` — the window
 *
 * Same measurement as `pageSize="auto"` (`measureRowFit`), reported rather
 * than applied: here the window is a *data* page, so the consumer feeds it
 * to `RosterQueryStore.setPageSize` and the store's page count becomes the
 * number the counter shows. That is the whole of "Page 1/1 no matter how
 * long the list is": the store paged at 50, every roster under 50 was one
 * page, and the frame's native scroller quietly showed a window of it.
 *
 * The consumer owes the measurement a container bounded by something other
 * than this list — a dialog frame with a definite height, not a
 * content-sized one. `measureRowFit` documents why, and fails safe.
 */
@Directive({
    selector: '[appPmdGridWindow]',
    standalone: true,
    exportAs: 'appPmdGridWindow',
    host: {
        // Host bindings, not stylesheet rules, for the reason the cursor
        // list gives: the literal string "overflow-y: auto" never appears in
        // a consumer's source, so dialog-scroll-ownership.spec.ts's regex
        // audit stays honest. `flex: 1 1 0` is what makes the measured box
        // "what the container had left" rather than "what the rows add up
        // to" — the difference between a fixed point and a ratchet.
        '[style.overflow]': '"hidden"',
        '[style.flex]': '"1 1 0"',
        '[style.min-height]': '"0"',
        '(keydown)': 'onKeydown($event)',
    },
})
export class PmdGridWindowDirective {
    /**
     * The rows currently rendered — the same array the consumer's `@for`
     * iterates. Not read for its contents: it is the RENDER SIGNAL, and
     * without one the measurement happens exactly once.
     *
     * Measured on the built app, 2026-09-14: the register's first paint is
     * the `@empty` placeholder (the roster arrives from RxDB a beat later),
     * so a one-shot `afterRenderEffect` sized the window off "No Pokémon
     * match this page" and then never looked again — the ResizeObserver
     * cannot rescue it, because the list's box is `flex: 1 1 0` and does not
     * change when its contents do. An empty list DECLINES rather than
     * measuring the placeholder: a window sized off a row that is not a row
     * is worse than no measurement at all.
     */
    readonly rows = input.required<readonly unknown[]>({ alias: 'appPmdGridWindow' });

    /** An up/down arrow the grid clamped: page, or hand back to the walk. */
    readonly declined = output<1 | -1>();
    /** How many rows the container can show, whenever that changes. */
    readonly rowFit = output<number>();

    private readonly hostRef = inject<ElementRef<HTMLElement>>(ElementRef);
    /** The grid element — a consumer asks it "is focus still inside me?". */
    readonly element = this.hostRef.nativeElement;

    /** Last reported fit, so a stable measurement stops re-emitting. */
    private lastFit = 0;

    constructor() {
        const observer =
            typeof ResizeObserver === 'undefined'
                ? null
                : new ResizeObserver(() => this.remeasure());

        afterRenderEffect(() => {
            // Read the rendered rows, so every render of this list checks the
            // measurement again — the first one is usually the `@empty`
            // placeholder and the second is the real thing. Re-running is
            // safe because the box does not depend on the rows in it: the
            // emit below is guarded on a change, so a stable measurement
            // stops the cycle instead of feeding it.
            const rendered = this.rows().length;
            observer?.observe(this.element);
            untracked(() => {
                if (rendered > 0) this.remeasure();
            });
        });

        inject(DestroyRef).onDestroy(() => observer?.disconnect());
    }

    private remeasure(): void {
        if (this.rows().length === 0) return;
        const fits = measureRowFit(this.element);
        if (fits === null || fits === this.lastFit) return;
        this.lastFit = fits;
        this.rowFit.emit(fits);
    }

    /**
     * Runs alongside the grid's own handler, not instead of it — an
     * ordinary host listener on the same element, and the grid's
     * `preventDefault` does not stop propagation. Both fire; this one only
     * reads where the cursor was.
     */
    protected onKeydown(event: KeyboardEvent): void {
        const direction = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
        if (direction === 0) return;
        const row = (event.target as HTMLElement | null)?.closest<HTMLElement>(ROW);
        if (!row || !this.element.contains(row)) return;
        const rows = this.element.querySelectorAll<HTMLElement>(ROW);
        if (row !== (direction === -1 ? rows[0] : rows[rows.length - 1])) return;
        this.declined.emit(direction);
    }

    // ─── Focus placement, for a consumer that turned the page ───

    /**
     * Which column the cursor is in, so a page turn can land on the same
     * one. Read off the DOM rather than the grid's pattern: cells carry
     * `role="gridcell"` in document order within their row, which is the
     * same order the grid numbers them in.
     */
    columnOf(element: Element | null): number {
        const cell = element?.closest<HTMLElement>(CELL);
        const row = cell?.closest<HTMLElement>(ROW);
        if (!cell || !row) return 0;
        return Math.max(0, [...row.querySelectorAll<HTMLElement>(CELL)].indexOf(cell));
    }

    /**
     * Put DOM focus on the first (or last) row's cell in `column`, which is
     * where a page turn has to land: entering page 2 downwards should
     * continue from its FIRST row, and backing into page 1 upwards from its
     * last. Focusing the cell is enough to re-seat the grid's own cursor —
     * its `focusin` handler adopts whatever cell the focus landed in.
     */
    focusEdgeRow(edge: 1 | -1, column: number): void {
        const rows = this.element.querySelectorAll<HTMLElement>(ROW);
        focusCellInRow(edge === -1 ? rows[0] : rows[rows.length - 1], column);
    }
}
