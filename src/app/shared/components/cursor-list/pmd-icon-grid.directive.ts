import {
    DestroyRef,
    Directive,
    ElementRef,
    Injector,
    afterNextRender,
    afterRenderEffect,
    computed,
    effect,
    inject,
    input,
    output,
    signal,
    untracked,
} from '@angular/core';
import type { Signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Directionality } from '@angular/cdk/bidi';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { PageOwnerService } from '../../../core/services/input/page-owner.service';
import { BALANCE } from '../../config/balance.config';
import { UI_SFX_VOLUME } from '../../config/ui-sfx.config';
import { clampPage, pageCountFor } from '../../lib/roster/roster-query';
import { DragPage } from '../../lib/input/drag-page';
import { WheelPage } from '../../lib/input/wheel-page';
import { measureRowFit } from './row-fit';
import { remeasureWhenLayoutSettles } from '../dialog/pmd-dialog-frame/layout-settled';
import type { PmdCursorRailHost } from './pmd-cursor-list.directive';

/** One rendered cell: the item, where it sits, and whether it is the cursor. */
export interface PmdIconSlot<T> {
    item: T;
    /**
     * Position in the WHOLE list, not in the rendered page — the same rule
     * `PmdCursorSlot.index` states. Everything a consumer hands back
     * (`pointTo`, `moveTo`) speaks in absolute indices.
     */
    index: number;
    /** 1-based column, so a consumer can state `[colIndex]` on the cell. */
    column: number;
    active: boolean;
}

/** One rendered row of cells, carrying its ABSOLUTE row number. */
export interface PmdIconRow<T> {
    /** 1-based row index across the whole list, for `[rowIndex]`. */
    index: number;
    cells: readonly PmdIconSlot<T>[];
}

/**
 * The pages of a list the CONSUMER holds one page at a time — the external
 * mode (`[appPmdIconGridPages]`, doc 29 §6f). The register's roster is the
 * case: a thousand Pokémon paged out of RxDB by `RosterQueryStore` (doc 28
 * §7), so the directive never has the whole list and cannot slice it.
 *
 * In this mode `items` IS the current page. The directive still measures the
 * window and still owns the cursor inside the page, but the page itself is
 * the consumer's: the measured fit goes OUT through `(windowFit)` (to
 * `RosterQueryStore.setPageSize`), and every page turn — PgUp/PgDn and the
 * triggers through `PageOwnerService`, a rail chevron, an arrow pushed past
 * the edge of the page — comes back IN through `pageBy`.
 *
 * `RosterQueryStore` satisfies it with a three-line adapter; nothing here
 * knows about rosters.
 */
export interface PmdIconGridPages {
    /** Items in the WHOLE list, for `aria-rowcount` and the rail. */
    readonly total: Signal<number>;
    /** 0-based index of the page `items` currently holds. */
    readonly pageIndex: Signal<number>;
    readonly pageCount: Signal<number>;
    /** Items a full page holds — what the absolute indices are counted in. */
    readonly pageSize: Signal<number>;
    /** Turn one page; resolve once `items` holds the new one. */
    pageBy(direction: 1 | -1): Promise<void>;
}


const ROW = '[role="row"]';
const CELL = '[role="gridcell"]';

/** What one measurement of the grid's box decides. */
export interface IconColumnFit {
    /** Columns the row holds: at least 1, at most the cap. */
    readonly columns: number;
    /**
     * The width (and, the cells being square, the height) each of them
     * gets, in the grid's own px: the row shared out over `columns`, gaps
     * taken off first, but never past `maxCell`. Never under `minCell`.
     */
    readonly cellWidth: number;
    /**
     * Half of what the row leaves over once `maxCell` stopped the cells
     * growing, so the rows can sit centred in the box (`--pmd-icon-inset`).
     */
    readonly inset: number;
}

/**
 * How many cells of at least `minCell` fit across `avail`, capped at
 * `maxColumns`, and how wide each is once the row is shared out between them.
 *
 * Counted off the MINIMUM, never off the width a cell was last drawn at:
 * the drawn width is this function's own answer, so counting off it would
 * be a fixed point that only holds until the next resize. And capped, the
 * owner's call of 2026-11-06 (live build 2026.11.06+ba33266): with cells a
 * fixed size and the count "whatever fits", the register showed sixteen
 * portraits a row on a 1440p monitor, each a thumbnail. Six to eight a row
 * on a desktop, four or five on a phone, is the size a portrait reads at.
 *
 * `maxCell` bounds the growth from the other side: the directive passes the
 * size at which `BALANCE.iconGridMinRows` rows still fit the box's height,
 * so a wide, short box (storage on a 1280x720 screen) keeps a page of
 * several rows rather than one row of eight huge cells. What the bound
 * leaves over is split either side as `inset`. The `- 0.01` keeps a
 * shared-out row inside the box against sub-pixel rounding.
 */
export function fitIconColumns(
    avail: number,
    minCell: number,
    gap: number,
    maxColumns: number,
    maxCell = Number.POSITIVE_INFINITY,
): IconColumnFit {
    const fits = Math.floor((avail + gap) / (minCell + gap));
    const columns = Math.max(1, Math.min(Math.floor(maxColumns), fits));
    const shared = Math.floor(((avail - gap * (columns - 1)) / columns) * 100) / 100 - 0.01;
    const cellWidth = Math.max(minCell, Math.min(shared, maxCell));
    const row = columns * cellWidth + gap * (columns - 1);
    return { columns, cellWidth, inset: Math.max(0, Math.floor((avail - row) / 2)) };
}

/**
 * A measured, paged grid of ICONS — the third surface shape doc 29 covers,
 * and deliberately the SECOND roving model rather than a third one
 * (docs/design/29-retro-lists.md §6c).
 *
 * The owner's complaint that produced it (2026-09-20): a one-control row is
 * a whole line of dialog for one Pokémon, so "could move in" showed one or
 * two entries and storage showed six. An icon is ~48px square, so the same
 * box holds four to seven of them a row and three to five rows — an order
 * of magnitude more of the list on screen, which is what the GBA menus this
 * imitates actually did.
 *
 * ## Why it is not a third roving model
 *
 * §7a's rule is about the ROW: one control means `appPmdCursorList`, two or
 * more mean an `@angular/aria` grid. A row of icons is N controls, so this
 * IS the grid case — the arrows, the roving tabindex and the one tab stop
 * are `ngGrid`'s, exactly as in the register. What this directive adds is
 * the half `ngGrid` has no opinion about: how many cells fit, which page of
 * the list they are, and what to do with an arrow the grid clamped. For a
 * list already in hand it owns the cursor and the window the way
 * `PmdCursorListDirective` does; for one whose DATA is paged elsewhere (the
 * register's `RosterQueryStore`) it owns the cursor and reports the window
 * — see "External pages" below. That second job was `PmdGridWindowDirective`'s
 * until the register became a box of icons (2026-10-12); it had no other
 * consumer and was retired, so this is now the only grid window helper.
 *
 * A directive rather than a component, for the reason the cursor list gives:
 * a component that PROJECTED cells could not render a slice at all, since
 * the consumer's `@for` is what produces the nodes.
 *
 * ## The markup contract
 *
 * ```html
 * <ul class="grid" ngGrid focusMode="roving" rowWrap="nowrap" colWrap="continuous"
 *     [appPmdIconGrid]="items()" #grid="appPmdIconGrid" [ariaLabel]="…">
 *   @for (row of grid.rows(); track row.index) {
 *     <li ngGridRow [rowIndex]="row.index">
 *       @for (slot of row.cells; track …) {
 *         <span class="cell" ngGridCell [colIndex]="slot.column">
 *           <button ngGridCellWidget (focus)="grid.pointTo(slot.index)" …>…</button>
 *         </span>
 *       }
 *     </li>
 *   } @empty { <li ngGridRow><span ngGridCell>…</span></li> }
 * </ul>
 * <app-pmd-cursor-rail [list]="grid" />
 * ```
 *
 * `rowWrap="nowrap"` is load-bearing: it makes Up on the first row and Down
 * on the last CLAMP, which is the clamp this directive turns into a page
 * turn (doc 29 §3.2 — a wrap would make "▲ is hidden" and "Up goes to the
 * bottom" true at once). `colWrap="continuous"` is the other half: Right at
 * the end of a row lands on the NEXT row's first cell, so the grid reads in
 * text order and a player sweeping Right walks the whole page.
 *
 * ## External pages (doc 29 §6f)
 *
 * Bind `[appPmdIconGridPages]` and the directive stops slicing: `items` is
 * the page the consumer already fetched, the measured fit (columns × rows)
 * is emitted as `(windowFit)` for the consumer to page its DATA by, and a
 * page turn is the consumer's `pageBy`. Everything else — the measurement,
 * the cursor inside the page, the clamp-to-page-turn arrows, the hand-back
 * to the dialog walk, focus landing on the new page's edge row, the page
 * owner registration — is the same code in both modes. `(windowFit)` fires
 * only for a MEASURED window, never the `BALANCE.iconGrid*` fallback: a grid
 * that is re-created (a sub-panel closing) re-measures the same box and the
 * store's no-op on an unchanged size keeps the page, where a fallback emit
 * would reset it to page one on every return.
 *
 * Two things the consumer owes the measurement:
 *
 * - **Cells of a known size**, laid out in a row that does not wrap. The
 *   host's class `pmd-icon-grid` brings that row and its cells
 *   (`src/styles/_icon-grid.scss`), so a consumer states `--pmd-icon-gap` and
 *   writes no rule for either. The
 *   column count is `floor(box / cell stride)`, capped at `maxColumns`
 *   (`BALANCE.iconGridMaxColumns`), and a row that WRAPS is a row of
 *   non-uniform height, which desynchronises the measured window from what
 *   it measured. The stride comes from the cell's `min-width` when it states
 *   one, and from its drawn width when it does not:
 *   - **A cell that FILLS** is had by stating `--pmd-icon-cell`, its minimum:
 *     the shared rules read it as `min-width`, and size the cell by
 *     `--pmd-icon-fill` once measured. The
 *     directive publishes `--pmd-icon-fill` on itself, the row shared out
 *     over the columns (`fitIconColumns`), so a capped row grows its cells
 *     instead of leaving a strip of empty box — up to the size where the
 *     box still holds `BALANCE.iconGridMinRows` rows, and what that leaves
 *     over is `--pmd-icon-inset`, which the row takes as
 *     `margin-inline-start` to sit centred. The count is taken off the
 *     minimum, never the filled width, so the two cannot feed each other.
 *   - **A FIXED cell** (no `--pmd-icon-cell`) is counted off its drawn width,
 *     which must not depend on how many cells are in the row, or the count
 *     is circular.
 * - **A container bounded by something other than this grid** — a frame
 *   with a definite height, not a content-sized one. `measureRowFit`
 *   documents why and fails safe; an unbounded box measures nothing and the
 *   `BALANCE.iconGrid*` fallbacks stand.
 */
@Directive({
    selector: '[appPmdIconGrid]',
    standalone: true,
    exportAs: 'appPmdIconGrid',
    host: {
        // The rows' and the cells' rules: src/styles/_icon-grid.scss.
        class: 'pmd-icon-grid',
        // `role="grid"` comes from `ngGrid` itself — which is also what makes
        // DialogService stop consuming the arrows (its ARROW_OWNER_SELECTOR
        // already matches `[role="grid"]`, so this needs no second selector).
        '[attr.aria-label]': 'ariaLabel() || null',
        '[attr.aria-describedby]': 'describedBy() || null',
        // The WHOLE list, not the page: a screen reader should say "row 9 of
        // 26", not "row 1 of 3" (the register's reasoning for aria-rowcount).
        '[attr.aria-rowcount]': 'rowCount()',
        '[attr.aria-colcount]': 'columns()',
        // What the window measured, for a layout probe: jsdom cannot measure
        // a window and a screenshot cannot count one that is partly off-box.
        '[attr.data-pmd-icon-window]': 'columns() + "x" + rowsPerPage()',
        // The width each column gets, for a cell that fills (see "The
        // markup contract"); unset until measured, so the cell falls back to
        // its minimum.
        '[style.--pmd-icon-fill]': 'cellFill()',
        '[style.--pmd-icon-inset]': 'rowInset()',
        // Host bindings, not stylesheet rules, for the reason the cursor list
        // gives: the literal "overflow-y: auto" never appears in a consumer's
        // source, so dialog-scroll-ownership.spec.ts's regex audit stays
        // honest. `flex: 1 1 0` makes the measured box "what the container
        // had left" rather than "what the cells add up to".
        '[style.overflow]': '"hidden"',
        '[style.flex]': '"1 1 0"',
        '[style.min-height]': '"0"',
        // A sideways touch swipe turns the page (`DragPage`); the browser
        // keeps the vertical pan, which a phone dialog in fill mode scrolls
        // its column by. The cursor list's binding has the whole reason.
        '[style.touch-action]': '"pan-y"',
        // PMD_PAGE_OWNER_ATTR: DialogService does not also scroll this pane.
        '[attr.data-pmd-page-owner]': '""',
        '(keydown)': 'onKeydown($event)',
    },
})
export class PmdIconGridDirective<T> implements PmdCursorRailHost {
    readonly items = input.required<readonly T[]>({ alias: 'appPmdIconGrid' });
    readonly ariaLabel = input('');
    /** External mode: the consumer's pages, and `items` is just the current one. */
    readonly pages = input<PmdIconGridPages | null>(null, { alias: 'appPmdIconGridPages' });
    /** The most columns a row may hold, however wide the box (`fitIconColumns`). */
    readonly maxColumns = input<number>(BALANCE.iconGridMaxColumns, {
        alias: 'appPmdIconGridMaxColumns',
    });

    /**
     * The MEASURED window (columns × rows), whenever it changes — what an
     * external-mode consumer pages its data by. Never the fallback.
     */
    readonly windowFit = output<number>();
    /**
     * A page turn was asked for past the first or the last window
     * (PgUp/PgDn or the triggers through `PageOwnerService`, or a direct
     * `pageBy`), in the direction it was asked for. Internal mode only: the
     * grid has no window there to turn to, and a consumer whose list is one
     * page of something larger (the Trade Post Market's keyset pages) turns
     * THAT page instead, so the press is never dead. An arrow pushed past
     * the end still goes to the dialog's walk, never here.
     */
    readonly pageEdge = output<1 | -1>();

    private readonly hostRef = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly documentRef = inject(DOCUMENT);
    private readonly soundFx = inject(LibSoundFxService);
    private readonly dialog = inject(DialogService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly injector = inject(Injector);

    /** The grid element — a consumer asks it "is focus still inside me?". */
    readonly element = this.hostRef.nativeElement;

    /** Set by the rail, which renders the description it points at. */
    readonly describedBy = signal('');

    private readonly rawCursor = signal(0);
    /** Null until measured, and forever in jsdom (no layout to measure). */
    private readonly measuredCols = signal<number | null>(null);
    private readonly measuredRows = signal<number | null>(null);
    /**
     * `--pmd-icon-fill`, in the grid's own px; null until measured, and for
     * a fixed cell. Public for a sibling laid out against the row's height
     * (the register's empty-storage note), which the host's own custom
     * property cannot reach.
     */
    readonly cellFill = signal<string | null>(null);
    /** `--pmd-icon-inset`: where a row starts once the cells stopped growing. */
    protected readonly rowInset = signal<string | null>(null);
    /** Bumped by key/pad moves only, so first paint never steals focus. */
    private readonly focusRequest = signal(0);
    /**
     * Where the next focus request lands. A page turn lands on an EDGE row
     * in the column the cursor was travelling in; everything else lands on
     * the cursor's own cell, which is `0` — and which cannot be expressed as
     * an edge, because after a resize or a restore the cursor is somewhere
     * in the middle of the page.
     */
    private landingColumn = 0;
    private landingEdge: 1 | -1 | 0 = 0;
    /** An external page turn resolves later; a destroyed grid ignores it. */
    private destroyed = false;

    readonly total = computed(() => this.pages()?.total() ?? this.items().length);
    readonly columns = computed(() => this.measuredCols() ?? BALANCE.iconGridColumns);
    readonly rowsPerPage = computed(() => this.measuredRows() ?? BALANCE.iconGridRows);
    /** Cells per page. Never 0 — a zero window would divide by it below. */
    readonly windowSize = computed(() => Math.max(1, this.columns() * this.rowsPerPage()));
    /** Rows the WHOLE list occupies, for `aria-rowcount`. */
    readonly rowCount = computed(() => Math.ceil(this.total() / this.columns()));

    /**
     * Where `items[0]` sits in the whole list: 0 when the directive holds the
     * whole list, the page's first absolute index when the consumer does.
     */
    private readonly itemsOffset = computed(() => {
        const pages = this.pages();
        return pages ? pages.pageIndex() * pages.pageSize() : 0;
    });

    /**
     * Clamped, so a list that SHRANK under the cursor (an item deposited, a
     * resident moved out) cannot leave it pointing past the end — and, with
     * external pages, so it cannot point off the page that is in hand.
     */
    readonly cursor = computed(() => {
        const first = this.itemsOffset();
        const last = first + Math.max(0, this.items().length - 1);
        return Math.min(Math.max(first, this.rawCursor()), last);
    });

    /**
     * Page-ALIGNED, as the cursor list's window is too (since 2026-09-29).
     * Here it could never have been otherwise: a window starting mid-row
     * would put the same row number on two screen rows and make
     * `aria-rowindex` a lie. So the page is derived from the cursor and the
     * offset is always a multiple of the window, which is also what lets the
     * counter and the rendered rows agree by construction (doc 29 §3.1).
     * With external pages it is simply the consumer's page.
     */
    readonly pageIndex = computed(
        () => this.pages()?.pageIndex() ?? Math.floor(this.cursor() / this.windowSize()),
    );
    readonly pageCount = computed(
        () => this.pages()?.pageCount() ?? pageCountFor(this.total(), this.windowSize()),
    );
    readonly atStart = computed(() => this.pageIndex() === 0);
    readonly atEnd = computed(() => this.pageIndex() >= this.pageCount() - 1);

    /** Absolute index of the rendered page's first cell. */
    private readonly pageStart = computed(() =>
        this.pages() ? this.itemsOffset() : this.pageIndex() * this.windowSize(),
    );

    /** The rendered page: a slice of the list, or the consumer's whole page. */
    private readonly pageItems = computed(() => {
        if (this.pages()) return this.items();
        const start = this.pageStart();
        return this.items().slice(start, start + this.windowSize());
    });

    /** The page, chunked into rows of `columns()`. */
    readonly rows = computed<readonly PmdIconRow<T>[]>(() => {
        const cols = this.columns();
        const offset = this.pageStart();
        const cursor = this.cursor();
        const slice = this.pageItems();
        const out: PmdIconRow<T>[] = [];
        for (let first = 0; first < slice.length; first += cols) {
            out.push({
                // offset is a whole number of rows (page-aligned), so this is
                // the true row number rather than an approximation. Floored
                // for the one frame an external page size lags a re-measure.
                index: Math.floor((offset + first) / cols) + 1,
                cells: slice.slice(first, first + cols).map((item, column) => ({
                    item,
                    index: offset + first + column,
                    column: column + 1,
                    active: offset + first + column === cursor,
                })),
            });
        }
        return out;
    });

    /** The cursor's item, for a details pane that follows focus. */
    readonly activeItem = computed<T | null>(
        () => this.items()[this.cursor() - this.itemsOffset()] ?? null,
    );

    constructor() {
        afterRenderEffect(() => {
            if (this.focusRequest() === 0) return;
            untracked(() => this.focusLanding());
        });

        // The measured window, out — external mode pages its data by it.
        // Both halves or nothing: a fit made of one measurement and one
        // fallback is a number nobody measured.
        effect(() => {
            const cols = this.measuredCols();
            const rows = this.measuredRows();
            if (cols === null || rows === null) return;
            untracked(() => this.windowFit.emit(cols * rows));
        });

        // Explicit page turning — PgUp/PgDn and the TRIGGERS (the tab strip
        // took LB/RB, and its docblock has the whole argument). A page owner:
        // the grid turns whenever it is the active one of the pane input is
        // driving, focus on the dialog's tab included (`PageOwnerService`).
        const unpage = inject(PageOwnerService).register({
            element: this.element,
            pageBy: direction => this.pageBy(direction),
        });

        const observer =
            typeof ResizeObserver === 'undefined'
                ? null
                : new ResizeObserver(() => this.remeasure());
        afterRenderEffect(() => {
            // Read the rendered rows so every render checks the measurement
            // again — the first paint is usually the `@empty` placeholder (a
            // dialog's data arrives from RxDB a beat later) and a window
            // sized off a row that is not a row is worse than no measurement.
            const rendered = this.rows().length;
            observer?.disconnect();
            observer?.observe(this.element);
            // A loaded font, or an icon that arrived and changed a cell's
            // box, moves the fit without resizing the bounded grid itself.
            const first = this.element.querySelector<HTMLElement>(ROW);
            if (first) observer?.observe(first);
            // …and so does a cell that changed WIDTH inside a row of the same
            // height: the Kecleon counter's ware tiles are as tall as its icon
            // cells, so swapping one for the other resized neither the grid
            // nor its first row, and the shelf opened with the icon grid's
            // column count over tiles four times as wide (half of them
            // clipped) until something else re-measured it (2026-11-13).
            const firstCell = first?.querySelector<HTMLElement>(CELL);
            if (firstCell) observer?.observe(firstCell);
            untracked(() => {
                if (rendered > 0) this.remeasure();
                // The empty list's one message row is not a row of cells,
                // and must not sit at a page of cells' inset.
                else this.rowInset.set(null);
            });
        });

        // …and once the layout has SETTLED after a resize: a ResizeObserver
        // callback reads whatever box the page is passing through (the old
        // UI scale, rows a media query has not folded yet), and a count
        // taken there stuck (layout-settled.ts has the Trade Post case).
        remeasureWhenLayoutSettles(() => this.remeasure());

        // A sideways touch swipe turns one page, as a rail chevron does: in
        // external mode through the consumer's `pageBy`, at an end of the
        // internal list as `pageEdge`. Focus follows only when it was already
        // in the grid, and the lift's click opens no cell (doc 29 §3.4, §6d).
        const dir = inject(Directionality, { optional: true });
        const unswipe = new DragPage({
            pageBy: step => this.pageBy(step),
            minPx: BALANCE.listDragPageMinPx,
            rightToLeft: () => dir?.value === 'rtl',
        }).attach(this.element);
        // The wheel turns one page per gesture (Discord QoL request
        // 2026-12-18), only inside this grid's own pages: unlike a swipe it
        // never runs off an end into `pageEdge`, so a trackpad's long flick
        // cannot carry the cursor over into the next list of the dialog.
        const unwheel = new WheelPage({
            pageBy: step => {
                if (step === 1 ? !this.atEnd() : !this.atStart()) this.pageBy(step);
            },
            gapMs: BALANCE.listWheelGapMs,
            paged: () => this.pageCount() > 1,
        }).attach(this.element);

        this.destroyRef.onDestroy(() => {
            this.destroyed = true;
            observer?.disconnect();
            unpage();
            unswipe();
            unwheel();
        });
    }

    // ─── Measurement ───

    /**
     * Two numbers, one fixed point. Rows come from `measureRowFit` — the
     * shared pixel traps (stride not height, offset* not rects under the
     * pane zoom, one pixel in reserve) are all documented there. Columns are
     * the same arithmetic sideways (`fitIconColumns`), and they can only be
     * honest because what they are counted in does not depend on how many
     * cells this directive decided to render: a filling cell's `min-width`,
     * or a fixed cell's drawn width. Rows are measured AFTER the fill moved
     * the cells' height, on the ResizeObserver's next call (it watches the
     * first row), so the window settles in one more pass.
     *
     * The computed `min-width` is read in the same px as `clientWidth` and
     * `offsetWidth`, the grid's own, unzoomed by the pane (measured in
     * Chromium, 2026-11-06), so the three can be compared directly.
     */
    private remeasure(): void {
        if (this.rows().length === 0) return;
        const host = this.element;
        const row = host.querySelector<HTMLElement>(ROW);
        const cell = row?.querySelector<HTMLElement>(CELL);
        const view = host.ownerDocument?.defaultView;
        let moved = false;

        const avail = host.clientWidth;
        // A box with no width has no columns to count, so its cell's style is
        // never asked for: in jsdom, where no box has one, that read is every
        // rule of every stylesheet matched against the cell, and it was half
        // the time of a dialog spec that draws a grid (2026-12-25).
        const measurable = row && cell && avail > 0;
        const minWidth = measurable ? Number.parseFloat(view?.getComputedStyle(cell).minWidth ?? '') || 0 : 0;
        const cellWidth = minWidth > 0 ? minWidth : (cell?.offsetWidth ?? 0);
        if (measurable && cellWidth > 0) {
            const gap = Number.parseFloat(view?.getComputedStyle(row).columnGap ?? '') || 0;
            // The tallest a square cell may grow and still leave the box
            // BALANCE.iconGridMinRows rows (the row gap is the column gap's
            // twin in every adopter). Unbounded where the box has no height.
            const tall = host.clientHeight;
            const rows = BALANCE.iconGridMinRows;
            // measureRowFit reads whole px: it keeps one in hand, a
            // fractional cell's offsetHeight can round up one, and so can
            // each row's stride (offsetTop). Those px come off first, or the
            // box that holds three rows on paper measures two.
            const maxCell =
                tall > 0
                    ? (tall - 2 - (gap + 1) * (rows - 1)) / rows
                    : Number.POSITIVE_INFINITY;
            const fit = fitIconColumns(avail, cellWidth, gap, this.maxColumns(), maxCell);
            if (fit.columns !== this.measuredCols()) {
                this.measuredCols.set(fit.columns);
                moved = true;
            }
            const fills = minWidth > 0;
            this.cellFill.set(fills ? `${fit.cellWidth}px` : null);
            this.rowInset.set(fills ? `${fit.inset}px` : null);
        }

        const fits = measureRowFit(host);
        if (fits !== null && fits !== this.measuredRows()) {
            this.measuredRows.set(fits);
            moved = true;
        }

        // A resize must keep the cursor on screen. It always is — the page is
        // derived from the cursor — but the FOCUSED cell moved, so the
        // roving tabindex has to follow it.
        if (!moved) return;
        if (this.holdsFocus()) this.focusCursor();
        else this.leaveFocusOutside();
    }

    /**
     * A re-chunk leaves focus where it is when that is outside the grid (the
     * starter list's Yes, under it). `ngGrid` does not always: once a cell has
     * lost focus to nothing, as one a re-chunk takes away does, it can still
     * be waiting to restore it, and the next re-chunk then pulls focus in from
     * wherever the player has gone since. Turning a phone twice did that, and
     * Enter then pressed a tile.
     */
    private leaveFocusOutside(): void {
        const kept = this.documentRef.activeElement;
        if (!(kept instanceof HTMLElement) || kept === this.documentRef.body) return;
        const asked = this.focusRequest();
        afterNextRender(
            () => {
                if (this.destroyed || asked !== this.focusRequest()) return;
                if (kept.isConnected && this.holdsFocus()) kept.focus();
            },
            { injector: this.injector },
        );
    }

    // ─── Commands ───

    /**
     * One page, landing on the new page's edge row.
     *
     * `column` defaults to the one the cursor is travelling in, which is what
     * a VERTICAL page turn means — Down at the bottom of column 3 arrives at
     * the top of column 3. A page turned SIDEWAYS (the cursor pushed past the
     * last cell of the page) states its own column instead, because there the
     * player is reading in text order and the cell after the last one is the
     * first one, not the one directly below it.
     */
    pageBy(delta: 1 | -1, column = this.cursorColumn()): void {
        const pages = this.pages();
        if (pages) {
            void this.turnExternal(pages, delta, column);
            return;
        }
        const size = this.windowSize();
        const page = clampPage(this.pageIndex() + delta, this.total(), size);
        if (page === this.pageIndex()) {
            this.pageEdge.emit(delta);
            return;
        }
        // Down enters the next page at its FIRST row and Up backs into the
        // previous page at its LAST, so the cursor keeps travelling the way
        // the player pushed it — the one thing a page turn must not lose.
        const edge: 1 | -1 = delta === 1 ? -1 : 1;
        const start = page * size;
        this.rawCursor.set(
            this.edgeIndex(start, Math.min(start + size, this.total()) - 1, edge, column),
        );
        this.requestFocus(column, edge);
        this.blip();
    }

    /**
     * The same turn, when the page is the consumer's. Whether focus was in
     * the grid is read BEFORE the turn: the new page's cells replace the old
     * ones, so by the time the data is back the focused cell has been
     * destroyed and focus is on `<body>` — asking then would always say no,
     * and a keyboard player would be dropped out of the box on every page.
     */
    private async turnExternal(
        pages: PmdIconGridPages,
        delta: 1 | -1,
        column: number,
    ): Promise<void> {
        if (delta === 1 ? this.atEnd() : this.atStart()) return;
        const hadFocus = this.holdsFocus();
        const edge: 1 | -1 = delta === 1 ? -1 : 1;
        this.blip();
        await pages.pageBy(delta);
        if (this.destroyed) return;
        const start = this.itemsOffset();
        this.rawCursor.set(this.edgeIndex(start, start + this.items().length - 1, edge, column));
        if (!hadFocus) return;
        this.landingColumn = column;
        this.landingEdge = edge;
        this.focusRequest.update(n => n + 1);
    }

    /**
     * Put the cursor back on an absolute index and take focus with it —
     * what a dialog calls when it returns from a sub-panel. Silent, and
     * NOT gated on holding focus: this is the one move that starts from
     * outside the grid, because the panel it is returning from is what had
     * focus a moment ago. Returning a player to cell 1 of page 1 is the
     * same defect as a page turn that drops focus (doc 29 §6b).
     */
    restoreCursor(index: number): void {
        this.rawCursor.set(Math.min(Math.max(0, index), Math.max(0, this.total() - 1)));
        this.focusCursor();
    }

    /**
     * Move the cursor WITHOUT taking focus — for `(focus)` on a cell, where
     * focus is already where it belongs. This is what keeps the cursor, the
     * details pane and DOM focus one thing rather than three: every way of
     * reaching a cell (arrows, Tab, a click, a mouse hover) ends here.
     */
    pointTo(index: number): void {
        if (index === this.cursor()) return;
        this.rawCursor.set(index);
    }

    /**
     * Mouse hover points the cursor; a TAP does not (doc 29 §3.4).
     * `pointerenter` fires for touch too, and a phantom cursor move before
     * the tap's own activation is the double-fire that gate exists to stop.
     */
    hover(event: PointerEvent, index: number): void {
        if (event.pointerType !== 'mouse') return;
        this.pointTo(index);
    }

    /** True while DOM focus is on one of this grid's cells. */
    holdsFocus(): boolean {
        return this.element.contains(this.documentRef.activeElement);
    }

    /**
     * Put DOM focus on the cursor cell — after the next render, never now:
     * the cell to focus may be on a page that has not been rendered yet
     * (a restore that moved the cursor, a resize that re-chunked the rows).
     */
    focusCursor(): void {
        this.landingEdge = 0;
        this.focusRequest.update(n => n + 1);
    }

    // ─── Internals ───

    /** Zero-based column the cursor sits in. */
    private cursorColumn(): number {
        return (this.cursor() - this.pageStart()) % this.columns();
    }

    /**
     * First/last row of the page running `start`..`last` (absolute), in
     * `column`, clamped to what exists.
     */
    private edgeIndex(start: number, last: number, edge: 1 | -1, column: number): number {
        const cols = this.columns();
        const rowStart = edge === -1 ? start : last - ((last - start) % cols);
        return Math.max(start, Math.min(rowStart + column, last));
    }

    /**
     * Arrows (and therefore the d-pad, which `DialogService` forwards here as
     * real `keydown`s) turn the page when the cursor is pushed PAST the edge
     * of the page it is on. That is where paging went when the tab strip took
     * LB/RB — see `PmdTabStripComponent`'s docblock for why it could not
     * simply be bound to the d-pad instead, and why one shared bridge means
     * this needs no pad registration of its own.
     *
     * Sideways is the one the player meets first, because `colWrap` is
     * `continuous`: Right walks the whole page in reading order and only
     * clamps on its LAST cell, and there the next page's first row is
     * literally the next cell. Vertically it is the same move a page at a
     * time, which is what `rowWrap="nowrap"` leaves room for (doc 29 §3.2).
     */
    protected onKeydown(event: KeyboardEvent): void {
        const across = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
        if (across !== 0) {
            if (!this.clampedAcross(event.target as HTMLElement | null, across)) return;
            if (across === 1 ? this.atEnd() : this.atStart()) {
                // Off the end of the last page (or the front of the first):
                // hand the direction to the dialog's walk, exactly as a
                // clamped Up/Down does. A widget that clamps AND eats all
                // four arrows is a 2.1.1 keyboard trap on a pad, which has
                // no Tab.
                this.dialog.walkFocus(across);
            } else {
                // The landing column is the reading-order neighbour: Right
                // onto the first cell of the next page, Left onto the last
                // of the previous one (`edgeIndex` clamps it to what that
                // row actually holds).
                this.pageBy(across, across === 1 ? 0 : this.columns() - 1);
            }
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        const direction = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
        if (direction === 0) return;
        if (!this.clamped(event.target as HTMLElement | null, direction)) return;
        // The grid clamped and still consumed the key, so nobody downstream
        // can tell. Turn the page if there is one; otherwise hand the
        // direction to the dialog's walk, which is a pad's only way out of a
        // grid (it has no Tab). A widget that clamps AND eats all four
        // arrows is a 2.1.1 keyboard trap.
        if (direction === 1 ? !this.atEnd() : !this.atStart()) {
            this.pageBy(direction);
        } else {
            this.dialog.walkFocus(direction);
        }
        event.preventDefault();
        event.stopPropagation();
    }

    /**
     * Did that arrow have nowhere to go? Decided POSITIONALLY and
     * synchronously: the Aria grid moves DOM focus in an `afterRenderEffect`,
     * not in its keydown handler, so a before/after comparison of
     * `document.activeElement` reports "declined" on every press — and
     * reading the grid's own `_pattern.activeCell` would be reaching into an
     * underscore-prefixed API for an answer the DOM already has.
     *
     * Read off the rendered cells rather than off `cursor()`, because the
     * two can differ for one frame after a click — and because a partial
     * last row makes "is there a cell below me" a question about the DOM
     * rather than about arithmetic: Down from the second-to-last row into a
     * gap has nowhere to go either, and the grid clamps there too.
     */
    private clamped(target: HTMLElement | null, direction: 1 | -1): boolean {
        const at = this.cellIndexOf(target);
        if (at < 0) return false;
        const cols = this.columns();
        const cells = this.element.querySelectorAll(CELL).length;
        return direction === -1 ? at < cols : at + cols >= cells;
    }

    /**
     * The sideways half of `clamped`, and a much shorter question, because
     * `colWrap="continuous"` means Right only runs out of grid on the very
     * last rendered cell and Left only on the very first — every other cell
     * has a reading-order neighbour on the page.
     */
    private clampedAcross(target: HTMLElement | null, direction: 1 | -1): boolean {
        const at = this.cellIndexOf(target);
        if (at < 0) return false;
        return direction === -1 ? at === 0 : at === this.element.querySelectorAll(CELL).length - 1;
    }

    /** Where the event's cell sits among the RENDERED ones, or -1. */
    private cellIndexOf(target: HTMLElement | null): number {
        const cell = target?.closest<HTMLElement>(CELL);
        if (!cell || !this.element.contains(cell)) return -1;
        return [...this.element.querySelectorAll<HTMLElement>(CELL)].indexOf(cell);
    }

    /**
     * Pull DOM focus to the landing cell — but only if focus was already
     * INSIDE the grid. A rail chevron TAP does not satisfy that, and must
     * not: yanking focus off the ▼ the player just pressed means they
     * cannot press it twice (doc 29 §3.2).
     */
    private requestFocus(column: number, edge: 1 | -1): void {
        if (!this.holdsFocus()) return;
        this.landingColumn = column;
        this.landingEdge = edge;
        this.focusRequest.update(n => n + 1);
    }

    private focusLanding(): void {
        if (this.landingEdge === 0) {
            const cells = this.element.querySelectorAll<HTMLElement>(CELL);
            const cell = cells[this.cursor() - this.pageStart()] ?? cells[0];
            if (cell) this.focusNode(cell);
            return;
        }
        const rows = this.element.querySelectorAll<HTMLElement>(ROW);
        const row = this.landingEdge === -1 ? rows[0] : rows[rows.length - 1];
        const cells = row?.querySelectorAll<HTMLElement>(CELL);
        if (!cells?.length) return;
        this.focusNode(cells[Math.min(Math.max(0, this.landingColumn), cells.length - 1)]);
    }

    /**
     * A cell holding a single `ngGridCellWidget` delegates its tab stop to
     * that control and carries `tabindex="-1"` itself, so focusing the cell
     * would land the ring on an inert wrapper.
     */
    private focusNode(cell: HTMLElement): void {
        (cell.querySelector<HTMLElement>('[ngGridCellWidget]') ?? cell).focus();
    }

    /** The same navigate blip the dialog walk and the game menus play. */
    private blip(): void {
        this.soundFx.play('menuSelect', { volume: UI_SFX_VOLUME.menuNav });
    }
}
