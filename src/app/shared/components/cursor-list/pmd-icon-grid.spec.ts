import { Component, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { afterEach, describe, expect, it, beforeEach, vi } from 'vitest';
import { PmdIconGridDirective } from './pmd-icon-grid.directive';
import type { PmdIconGridPages } from './pmd-icon-grid.directive';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { PageOwnerService } from '../../../core/services/input/page-owner.service';
import { BALANCE } from '../../config/balance.config';

function press(target: Element, key: string): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
}

/**
 * The icon grid (doc 29 §6c) — the same roving model, with the window and
 * the page turn owned here instead of reported to a store.
 *
 * jsdom has no layout, so `columns()`/`rowsPerPage()` fall back to
 * `BALANCE.iconGrid*` and every number below is arithmetic over that. That
 * is the point rather than a gap: the measurement's pixel traps live in
 * `measureRowFit` and are fenced there, while what can go wrong HERE —
 * chunking, absolute row numbers, which arrow turns a page and which one
 * hands the player back to the dialog walk — is all index arithmetic and
 * DOM position.
 */
@Component({
    standalone: true,
    imports: [PmdIconGridDirective, Grid, GridRow, GridCell, GridCellWidget],
    template: `
        <button type="button" class="above">above</button>
        <ul
            class="igrid"
            ngGrid
            focusMode="roving"
            rowWrap="nowrap"
            colWrap="continuous"
            #g="appPmdIconGrid"
            [appPmdIconGrid]="items()"
            ariaLabel="Icons">
            @for (row of g.rows(); track row.index) {
                <li class="irow" ngGridRow [rowIndex]="row.index">
                    @for (slot of row.cells; track slot.item) {
                        <span class="icell" ngGridCell [colIndex]="slot.column">
                            <button
                                type="button"
                                class="ibtn"
                                ngGridCellWidget
                                [class.on]="slot.active"
                                [attr.aria-label]="slot.item"
                                (focus)="g.pointTo(slot.index)"
                                (click)="pressed.push(slot.item)">
                                {{ slot.item }}
                            </button>
                        </span>
                    }
                </li>
            } @empty {
                <li class="irow" ngGridRow>
                    <span class="icell empty" ngGridCell>nothing here</span>
                </li>
            }
        </ul>
        <button type="button" class="below">below</button>
    `,
})
class IconHostComponent {
    readonly items = signal(Array.from({ length: 15 }, (_, i) => `item-${i}`));
    /** The cells a click pressed (a cell's tap opens its actions in a dialog). */
    readonly pressed: string[] = [];
}

/** A pointer event as a finger (or a mouse) sends it, at viewport px. */
function pointer(target: Element, type: string, x: number, y: number, pointerType = 'touch'): void {
    target.dispatchEvent(
        new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 3, pointerType, clientX: x, clientY: y }),
    );
}

/** Down on `target`, lifted `dx` px sideways, then the click a lift sends (`detail` 1). */
function swipeOn(target: Element, dx: number, pointerType = 'touch', dy = 0): void {
    pointer(target, 'pointerdown', 300, 100, pointerType);
    pointer(target, 'pointerup', 300 + dx, 100 + dy, pointerType);
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
}

describe('PmdIconGridDirective', () => {
    let fixture: ComponentFixture<IconHostComponent>;
    const COLS = BALANCE.iconGridColumns;
    const WINDOW = BALANCE.iconGridColumns * BALANCE.iconGridRows;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [IconHostComponent] }).compileComponents();
        fixture = TestBed.createComponent(IconHostComponent);
        // Attached to the document: the grid moves focus, and focus events
        // do not fire on a detached tree.
        document.body.appendChild(fixture.nativeElement as HTMLElement);
        fixture.detectChanges();
    });

    afterEach(() => {
        (fixture.nativeElement as HTMLElement).remove();
    });

    function root(): HTMLElement {
        return fixture.nativeElement as HTMLElement;
    }

    function iconRows(): HTMLElement[] {
        return [...root().querySelectorAll<HTMLElement>('.irow')];
    }

    function iconCells(): HTMLElement[] {
        return [...root().querySelectorAll<HTMLElement>('.icell')];
    }

    function grid(): PmdIconGridDirective<string> {
        return fixture.debugElement
            .query(el => el.name === 'ul')
            .injector.get(PmdIconGridDirective) as PmdIconGridDirective<string>;
    }

    function sync(): void {
        fixture.detectChanges();
    }

    it('chunks the page into rows of `columns`, numbered against the WHOLE list', () => {
        expect(iconCells()).toHaveLength(WINDOW);
        expect(iconRows()).toHaveLength(BALANCE.iconGridRows);
        expect(iconRows().map(r => r.getAttribute('aria-rowindex'))).toEqual(
            Array.from({ length: BALANCE.iconGridRows }, (_, i) => String(i + 1)),
        );
        expect(root().querySelector('.igrid')!.getAttribute('aria-rowcount')).toBe(
            String(Math.ceil(15 / COLS)),
        );
        expect(root().querySelector('.igrid')!.getAttribute('aria-colcount')).toBe(String(COLS));
        // The probe hook a layout measurement reads, so "how many fit" is
        // answerable without counting nodes that may be partly off-box.
        expect(root().querySelector('.igrid')!.getAttribute('data-pmd-icon-window')).toBe(
            `${COLS}x${BALANCE.iconGridRows}`,
        );
    });

    it('collapses the whole grid into ONE tab stop', () => {
        expect(root().querySelectorAll('.igrid [tabindex="0"]').length).toBe(1);
    });

    it('turns the page on PageDown/PageUp and keeps the row numbers absolute', () => {
        iconCells()[0].querySelector<HTMLButtonElement>('button')!.focus();
        press(root().querySelector('.igrid')!, 'PageDown');
        sync();
        expect(grid().pageIndex()).toBe(1);
        expect(iconCells()).toHaveLength(15 - WINDOW);
        expect(iconRows()[0].getAttribute('aria-rowindex')).toBe(
            String(BALANCE.iconGridRows + 1),
        );
        expect(grid().atEnd()).toBe(true);

        press(root().querySelector('.igrid')!, 'PageUp');
        sync();
        expect(grid().pageIndex()).toBe(0);
        expect(grid().atStart()).toBe(true);
        expect(grid().pageCount()).toBe(2);
    });

    it('turns the page for a Down the Aria grid clamped, keeping the column', () => {
        // Last row of page one, second column: Down has nowhere to go inside
        // the grid, and the grid consumes the key without saying so.
        const lastRow = iconRows()[BALANCE.iconGridRows - 1];
        const cell = lastRow.querySelectorAll<HTMLElement>('.icell')[1];
        cell.querySelector<HTMLButtonElement>('button')!.focus();
        press(cell, 'ArrowDown');
        sync();
        expect(grid().pageIndex()).toBe(1);
        // Entered the next page at its FIRST row, in the column the cursor
        // was travelling in — not back at cell one.
        expect(grid().cursor()).toBe(WINDOW + 1);
    });

    it('backs into the previous page at its LAST row, same column', () => {
        grid().pageBy(1);
        sync();
        const cell = iconCells()[1];
        cell.querySelector<HTMLButtonElement>('button')!.focus();
        press(cell, 'ArrowUp');
        sync();
        expect(grid().pageIndex()).toBe(0);
        expect(grid().cursor()).toBe(WINDOW - COLS + 1);
    });

    /**
     * The d-pad's page turn, and the whole reason the tab strip could take
     * LB/RB: the cursor pushed PAST the edge of a page turns it, so there is
     * no second meaning on a button that already has one and no divergence
     * between keyboard and pad (one bridge re-dispatches the d-pad as these
     * very keydowns). colWrap="continuous" means Right only runs out of grid
     * on the page's LAST cell — every other cell has a neighbour in reading
     * order — so this is the one press that used to do nothing at all.
     */
    it('turns to the next page on Right off the last cell, landing on its first row', () => {
        const last = iconCells()[WINDOW - 1];
        last.querySelector<HTMLButtonElement>('button')!.focus();
        const event = press(last, 'ArrowRight');
        sync();
        expect(event.defaultPrevented).toBe(true);
        expect(grid().pageIndex()).toBe(1);
        // Reading order: the cell AFTER the last one is the first one of the
        // next page, not the one below where the cursor was.
        expect(grid().cursor()).toBe(WINDOW);
        expect(grid().activeItem()).toBe(`item-${WINDOW}`);
        expect(iconRows()[0].getAttribute('aria-rowindex')).toBe(
            String(BALANCE.iconGridRows + 1),
        );
        // …and focus went with it, or the next press would come from nowhere.
        expect(document.activeElement).toBe(iconCells()[0].querySelector('button'));
    });

    it('backs to the previous page on Left off the first cell, landing on its last', () => {
        grid().pageBy(1);
        sync();
        const first = iconCells()[0];
        first.querySelector<HTMLButtonElement>('button')!.focus();
        const event = press(first, 'ArrowLeft');
        sync();
        expect(event.defaultPrevented).toBe(true);
        expect(grid().pageIndex()).toBe(0);
        expect(grid().cursor()).toBe(WINDOW - 1);
        expect(document.activeElement).toBe(iconCells()[WINDOW - 1].querySelector('button'));
    });

    it('leaves a Right alone in the middle of a page — the grid has it', () => {
        const cell = iconCells()[COLS - 1];
        cell.querySelector<HTMLButtonElement>('button')!.focus();
        press(cell, 'ArrowRight');
        sync();
        // End of a ROW is not the end of a PAGE: continuous wrapping walks
        // on to the next row's first cell, and turning a page here would
        // skip a page of cells the player never saw. Asserted on the cursor
        // rather than on defaultPrevented, because the Aria grid prevents
        // the arrows it acts on and this is one it acted on.
        expect(grid().pageIndex()).toBe(0);
        expect(grid().cursor()).toBe(COLS);
    });

    it('hands Right off the END of the list to the dialog walk, never a dead press', () => {
        const walk = vi.spyOn(TestBed.inject(DialogService), 'walkFocus');
        grid().pageBy(1);
        sync();
        const tail = iconCells()[iconCells().length - 1];
        tail.querySelector<HTMLButtonElement>('button')!.focus();
        press(tail, 'ArrowRight');
        sync();
        expect(walk).toHaveBeenCalledWith(1);
        expect(grid().pageIndex()).toBe(1);
    });

    /**
     * A page turn past the last window (or before the first) is the
     * consumer's to spend: the Trade Post Market holds one keyset page of
     * the Post in this grid and turns to the next one there. An ARROW past
     * the end is still the dialog walk's (above), never this.
     */
    it('reports a page turn past either end as pageEdge, and turns nothing', () => {
        const edges: (1 | -1)[] = [];
        const sub = grid().pageEdge.subscribe(direction => edges.push(direction));
        grid().pageBy(-1);
        expect(edges).toEqual([-1]);
        grid().pageBy(1);
        sync();
        expect(edges).toEqual([-1]);
        expect(grid().pageIndex()).toBe(1);
        grid().pageBy(1);
        expect(edges).toEqual([-1, 1]);
        expect(grid().pageIndex()).toBe(1);
        const tail = iconCells()[iconCells().length - 1];
        tail.querySelector<HTMLButtonElement>('button')!.focus();
        vi.spyOn(TestBed.inject(DialogService), 'walkFocus');
        press(tail, 'ArrowRight');
        expect(edges).toEqual([-1, 1]);
        sub.unsubscribe();
    });

    it('hands a clamped arrow back to the dialog walk when there is no page', () => {
        const walk = vi.spyOn(TestBed.inject(DialogService), 'walkFocus');
        const first = iconCells()[0];
        first.querySelector<HTMLButtonElement>('button')!.focus();
        press(first, 'ArrowUp');
        expect(walk).toHaveBeenCalledWith(-1);
        expect(grid().pageIndex()).toBe(0);

        // …and off the end of the LAST page, including out of a partial row
        // that has nothing under it.
        grid().pageBy(1);
        sync();
        const tail = iconCells()[0];
        tail.querySelector<HTMLButtonElement>('button')!.focus();
        press(tail, 'ArrowDown');
        expect(walk).toHaveBeenCalledWith(1);
    });

    it('does not decline an arrow the grid can actually honour', () => {
        const walk = vi.spyOn(TestBed.inject(DialogService), 'walkFocus');
        const cell = iconCells()[0];
        cell.querySelector<HTMLButtonElement>('button')!.focus();
        press(cell, 'ArrowDown');
        sync();
        expect(walk).not.toHaveBeenCalled();
        expect(grid().pageIndex()).toBe(0);
    });

    it('follows focus, so the cursor and the DOM never disagree', () => {
        iconCells()[5].querySelector<HTMLButtonElement>('button')!.focus();
        sync();
        expect(grid().cursor()).toBe(5);
        expect(grid().activeItem()).toBe('item-5');
        expect(root().querySelector('.ibtn.on')).toBe(iconCells()[5].querySelector('button'));
    });

    it('restores the cursor onto a cell on another page, and takes focus there', () => {
        grid().restoreCursor(WINDOW + 2);
        sync();
        expect(grid().pageIndex()).toBe(1);
        expect(document.activeElement).toBe(iconCells()[2].querySelector('button'));
    });

    it('clamps a cursor left past the end by a list that shrank', () => {
        grid().restoreCursor(14);
        sync();
        fixture.componentInstance.items.set(['only-one']);
        sync();
        expect(grid().cursor()).toBe(0);
        expect(grid().pageIndex()).toBe(0);
        expect(iconCells()).toHaveLength(1);
    });

    it('keeps a focus destination when there is nothing in the list', () => {
        fixture.componentInstance.items.set([]);
        sync();
        expect(root().querySelectorAll('.igrid [tabindex="0"]').length).toBe(1);
        expect(root().querySelector('.icell.empty')).not.toBeNull();
        expect(grid().pageCount()).toBe(1);
    });

    /** A sideways touch swipe (doc 29 §3.4, `DragPage`). */
    describe('a sideways swipe', () => {
        const MIN = BALANCE.listDragPageMinPx;

        function cellButton(i: number): HTMLButtonElement {
            return iconCells()[i].querySelector<HTMLButtonElement>('button')!;
        }

        it('leaves the browser the vertical pan only, on the host itself', () => {
            // jsdom's style declaration drops `touch-action`, so the binding
            // is read where Angular writes it.
            const set = vi.spyOn(CSSStyleDeclaration.prototype, 'setProperty');
            const again = TestBed.createComponent(IconHostComponent);
            again.detectChanges();
            const el = (again.nativeElement as HTMLElement).querySelector<HTMLElement>('.igrid')!;
            const written = set.mock.calls
                .filter((_, i) => set.mock.contexts[i] === el.style)
                .map(([name, value]) => `${name}: ${value}`);
            set.mockRestore();
            expect(written).toContain('touch-action: pan-y');
            again.destroy();
        });

        it('a swipe to the left turns ONE page, to the right turns back, and the lift opens no cell', () => {
            swipeOn(cellButton(4), -(MIN + 60));
            sync();
            expect(grid().pageIndex()).toBe(1);
            expect(fixture.componentInstance.pressed).toEqual([]);

            swipeOn(cellButton(0), MIN + 1);
            sync();
            expect(grid().pageIndex()).toBe(0);
            expect(fixture.componentInstance.pressed).toEqual([]);
        });

        it('past the last page it reports pageEdge, as PgDn does', () => {
            const edges: (1 | -1)[] = [];
            const sub = grid().pageEdge.subscribe(direction => edges.push(direction));
            swipeOn(cellButton(0), -(MIN + 10));
            sync();
            swipeOn(cellButton(0), -(MIN + 10));
            sync();
            expect(grid().pageIndex()).toBe(1);
            expect(edges).toEqual([1]);
            sub.unsubscribe();
        });

        it('a tap still opens the cell; a short slip, a vertical drag and a mouse drag turn nothing', () => {
            swipeOn(cellButton(2), 0);
            expect(fixture.componentInstance.pressed).toEqual(['item-2']);
            swipeOn(cellButton(2), -(MIN - 1));
            swipeOn(cellButton(2), -(MIN + 5), 'touch', MIN + 30);
            swipeOn(cellButton(2), -(MIN + 80), 'mouse');
            sync();
            expect(grid().pageIndex()).toBe(0);
            expect(fixture.componentInstance.pressed).toEqual(['item-2', 'item-2', 'item-2', 'item-2']);
        });

        it('pulls focus to the new page only when focus was already in the grid', () => {
            cellButton(1).focus();
            sync();
            swipeOn(cellButton(1), -(MIN + 10));
            sync();
            expect(grid().pageIndex()).toBe(1);
            expect(root().querySelector('.igrid')!.contains(document.activeElement)).toBe(true);

            const above = root().querySelector<HTMLButtonElement>('.above')!;
            above.focus();
            swipeOn(cellButton(0), MIN + 10);
            sync();
            expect(grid().pageIndex()).toBe(0);
            expect(document.activeElement).toBe(above);
        });
    });

    /** The window measured again in a box of that many 100 x 50 cells, as a turned phone's is. */
    function rechunk(columns: number, rows: number): void {
        const box = root().querySelector<HTMLElement>('.igrid')!;
        const sized = (prop: 'clientWidth' | 'clientHeight', value: number) =>
            Object.defineProperty(box, prop, { configurable: true, value });
        sized('clientWidth', columns * 100);
        sized('clientHeight', rows * 50 + 1);
        (grid() as unknown as { remeasure(): void }).remeasure();
        sync();
        expect(box.getAttribute('data-pmd-icon-window')).toBe(`${columns}x${rows}`);
    }

    it('a re-chunk never takes the focus from a control outside the grid, even after a tile lost it to nothing', () => {
        const laidOut = (prop: 'offsetWidth' | 'offsetHeight' | 'offsetTop', of: (el: HTMLElement) => number) =>
            vi.spyOn(HTMLElement.prototype, prop, 'get').mockImplementation(function (this: HTMLElement) {
                return of(this);
            });
        laidOut('offsetWidth', el => (el.matches('.icell') ? 100 : 0));
        laidOut('offsetHeight', el => (el.matches('.irow') ? 50 : 0));
        laidOut('offsetTop', el => (el.matches('.irow') ? iconRows().indexOf(el) * 50 : 0));
        rechunk(4, 2);
        const tile = iconCells()[7].querySelector<HTMLButtonElement>('button')!;
        tile.focus();
        sync();
        // A browser says so when the focus goes to nothing, as it does when a
        // focused tile is taken away (jsdom does not): ngGrid remembers it.
        tile.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
        const below = root().querySelector<HTMLButtonElement>('.below')!;
        below.focus();
        sync();
        for (const [columns, rows] of [[2, 5], [3, 2], [4, 4], [2, 1]]) {
            rechunk(columns, rows);
            expect(document.activeElement, `${columns}x${rows}`).toBe(below);
        }
        vi.restoreAllMocks();
    });

    /** The mouse wheel (`WheelPage`, Discord QoL request 2026-12-18): the storage-style grids page by it too. */
    describe('the wheel', () => {
        let now = 1000;
        beforeEach(() => {
            now = 1000;
            vi.spyOn(performance, 'now').mockImplementation(() => now);
        });
        afterEach(() => vi.restoreAllMocks());

        function wheelOn(target: Element, deltaY: number): WheelEvent {
            const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true });
            target.dispatchEvent(event);
            sync();
            return event;
        }

        it('turns ONE page per gesture, down for the next and up for the previous', () => {
            const cell = iconCells()[3];
            expect(wheelOn(cell, 40).defaultPrevented).toBe(true);
            expect(grid().pageIndex()).toBe(1);
            now += 16;
            wheelOn(iconCells()[0], -40);
            expect(grid().pageIndex()).toBe(1);
            now += BALANCE.listWheelGapMs;
            wheelOn(iconCells()[0], -40);
            expect(grid().pageIndex()).toBe(0);
        });

        it('never runs off an end into pageEdge, as a swipe or PgDn would', () => {
            const edges: (1 | -1)[] = [];
            const sub = grid().pageEdge.subscribe(direction => edges.push(direction));
            wheelOn(iconCells()[0], 40);
            now += BALANCE.listWheelGapMs;
            expect(wheelOn(iconCells()[0], 40).defaultPrevented).toBe(true);
            now += BALANCE.listWheelGapMs;
            wheelOn(iconCells()[0], -40);
            now += BALANCE.listWheelGapMs;
            wheelOn(iconCells()[0], -40);
            expect(grid().pageIndex()).toBe(0);
            expect(edges).toEqual([]);
            sub.unsubscribe();
        });

        it('leaves a grid of one page to whatever scrolls under it', () => {
            fixture.componentInstance.items.set(['only-one']);
            sync();
            expect(wheelOn(iconCells()[0], 40).defaultPrevented).toBe(false);
        });
    });
});

/**
 * External pages (doc 29 §6f) — the register's box, whose list is paged out
 * of RxDB a page at a time, so the directive never holds the whole of it.
 *
 * The host below is that shape with the database taken out: `items` is ONE
 * page, and `pageBy` resolves a microtask later, the way a store's reload
 * does. What is fenced is the contract the dialog leans on — the page is the
 * consumer's, the cursor and the arrows are still the directive's, and the
 * measured window goes out rather than being applied.
 */
@Component({
    standalone: true,
    imports: [PmdIconGridDirective, Grid, GridRow, GridCell, GridCellWidget],
    template: `
        <button type="button" class="above">above</button>
        <ul
            class="pgrid"
            ngGrid
            focusMode="roving"
            rowWrap="nowrap"
            colWrap="continuous"
            #g="appPmdIconGrid"
            [appPmdIconGrid]="items()"
            [appPmdIconGridPages]="pages"
            (windowFit)="fits.push($event)"
            ariaLabel="Box">
            @for (row of g.rows(); track row.index) {
                <li class="prow" ngGridRow [rowIndex]="row.index">
                    @for (slot of row.cells; track slot.item) {
                        <span class="pcell" ngGridCell [colIndex]="slot.column">
                            <button
                                type="button"
                                ngGridCellWidget
                                [attr.aria-label]="slot.item"
                                (focus)="g.pointTo(slot.index)">
                                {{ slot.item }}
                            </button>
                        </span>
                    }
                </li>
            }
        </ul>
        <button type="button" class="below">below</button>
    `,
})
class PagedHostComponent {
    readonly all = Array.from({ length: 30 }, (_, i) => `mon-${i}`);
    readonly page = signal(0);
    readonly size = signal(BALANCE.iconGridColumns * BALANCE.iconGridRows);
    readonly turns: (1 | -1)[] = [];
    readonly fits: number[] = [];
    readonly items = computed(() =>
        this.all.slice(this.page() * this.size(), (this.page() + 1) * this.size()),
    );
    readonly pages: PmdIconGridPages = {
        total: computed(() => this.all.length),
        pageIndex: this.page.asReadonly(),
        pageCount: computed(() => Math.max(1, Math.ceil(this.all.length / this.size()))),
        pageSize: this.size.asReadonly(),
        pageBy: async direction => {
            this.turns.push(direction);
            // A store's reload: the new page arrives after the call returns.
            await Promise.resolve();
            this.page.update(p => p + direction);
        },
    };
}

describe('PmdIconGridDirective — external pages', () => {
    let fixture: ComponentFixture<PagedHostComponent>;
    const COLS = BALANCE.iconGridColumns;
    const ROWS = BALANCE.iconGridRows;
    const WINDOW = COLS * ROWS;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [PagedHostComponent] }).compileComponents();
        fixture = TestBed.createComponent(PagedHostComponent);
        document.body.appendChild(fixture.nativeElement as HTMLElement);
        fixture.detectChanges();
    });

    afterEach(() => {
        (fixture.nativeElement as HTMLElement).remove();
    });

    function host(): PagedHostComponent {
        return fixture.componentInstance;
    }

    function root(): HTMLElement {
        return fixture.nativeElement as HTMLElement;
    }

    function gridEl(): HTMLElement {
        return root().querySelector<HTMLElement>('.pgrid')!;
    }

    function pRows(): HTMLElement[] {
        return [...root().querySelectorAll<HTMLElement>('.prow')];
    }

    function pCells(): HTMLElement[] {
        return [...root().querySelectorAll<HTMLElement>('.pcell')];
    }

    function button(cell: HTMLElement): HTMLButtonElement {
        return cell.querySelector<HTMLButtonElement>('button')!;
    }

    function grid(): PmdIconGridDirective<string> {
        return fixture.debugElement
            .query(el => el.name === 'ul')
            .injector.get(PmdIconGridDirective) as PmdIconGridDirective<string>;
    }

    /** Let the consumer's page resolve, then render it (and land focus). */
    async function settle(): Promise<void> {
        for (let i = 0; i < 6; i++) await Promise.resolve();
        fixture.detectChanges();
    }

    it('renders the page it is handed, numbered against the WHOLE list', async () => {
        expect(pCells()).toHaveLength(WINDOW);
        expect(gridEl().getAttribute('aria-rowcount')).toBe(String(Math.ceil(30 / COLS)));
        expect(grid().pageCount()).toBe(3);

        host().page.set(1);
        fixture.detectChanges();
        // Not "row 1": the second page of a twelve-cell window starts on the
        // fourth row of the list, and that is what a screen reader must say.
        expect(pRows()[0].getAttribute('aria-rowindex')).toBe(String(ROWS + 1));
        expect(button(pCells()[0]).textContent!.trim()).toBe(`mon-${WINDOW}`);
        expect(grid().pageIndex()).toBe(1);
    });

    it('asks the CONSUMER for the next page when Down runs off the last row', async () => {
        const cell = pRows()[ROWS - 1].querySelectorAll<HTMLElement>('.pcell')[1];
        button(cell).focus();
        press(cell, 'ArrowDown');
        await settle();
        expect(host().turns).toEqual([1]);
        expect(grid().pageIndex()).toBe(1);
        // First row of the new page, the column the cursor was travelling
        // in — and focus followed, though every cell it was on is gone.
        expect(grid().cursor()).toBe(WINDOW + 1);
        expect(document.activeElement).toBe(button(pCells()[1]));
    });

    it('backs into the previous page at its LAST row on Up', async () => {
        host().page.set(1);
        fixture.detectChanges();
        const cell = pCells()[2];
        button(cell).focus();
        press(cell, 'ArrowUp');
        await settle();
        expect(host().turns).toEqual([-1]);
        expect(grid().cursor()).toBe(WINDOW - COLS + 2);
        expect(document.activeElement).toBe(button(pCells()[WINDOW - COLS + 2]));
    });

    it('turns on Right off the last cell, landing on the first in reading order', async () => {
        const last = pCells()[WINDOW - 1];
        button(last).focus();
        press(last, 'ArrowRight');
        await settle();
        expect(host().turns).toEqual([1]);
        expect(grid().activeItem()).toBe(`mon-${WINDOW}`);
        expect(document.activeElement).toBe(button(pCells()[0]));
    });

    it('lands on what a short LAST page actually holds', async () => {
        host().page.set(1);
        fixture.detectChanges();
        // Column 4 of the last row; the third page holds only six cells.
        const cell = pRows()[ROWS - 1].querySelectorAll<HTMLElement>('.pcell')[COLS - 1];
        button(cell).focus();
        press(cell, 'ArrowDown');
        await settle();
        expect(grid().pageIndex()).toBe(2);
        expect(grid().cursor()).toBe(2 * WINDOW + COLS - 1);
        expect(document.activeElement).toBe(button(pCells()[COLS - 1]));
    });

    it('hands an arrow off either END of the list to the dialog walk, not the consumer', async () => {
        const walk = vi.spyOn(TestBed.inject(DialogService), 'walkFocus');
        const first = pCells()[0];
        button(first).focus();
        press(first, 'ArrowUp');
        press(first, 'ArrowLeft');
        expect(walk).toHaveBeenNthCalledWith(1, -1);
        expect(walk).toHaveBeenNthCalledWith(2, -1);

        host().page.set(2);
        fixture.detectChanges();
        const tail = pCells()[pCells().length - 1];
        button(tail).focus();
        press(tail, 'ArrowRight');
        expect(walk).toHaveBeenLastCalledWith(1);
        await settle();
        expect(host().turns).toEqual([]);
    });

    it('is a page owner: PgDn and the triggers page the consumer', async () => {
        button(pCells()[0]).focus();
        expect(TestBed.inject(PageOwnerService).turn(1)).toBe(true);
        await settle();
        expect(host().turns).toEqual([1]);
        expect(grid().pageIndex()).toBe(1);
    });

    it('a sideways swipe pages the CONSUMER, and its lift presses nothing', async () => {
        const MIN = BALANCE.listDragPageMinPx;
        const clicked = vi.fn();
        gridEl().addEventListener('click', clicked);
        swipeOn(button(pCells()[3]), -(MIN + 20));
        await settle();
        expect(host().turns).toEqual([1]);
        expect(grid().pageIndex()).toBe(1);
        expect(clicked).not.toHaveBeenCalled();
    });

    it('does not steal focus for a page turned from OUTSIDE the grid', async () => {
        // A rail chevron tap: the player must be able to press it twice.
        const above = root().querySelector<HTMLButtonElement>('.above')!;
        above.focus();
        grid().pageBy(1);
        await settle();
        expect(grid().pageIndex()).toBe(1);
        expect(document.activeElement).toBe(above);
    });

    it('emits the MEASURED window, never the fallback, and only when it changes', () => {
        // jsdom has no layout: nothing measured, nothing emitted. A fallback
        // emit would reset the consumer's page every time a re-created grid
        // (a sub-panel closing) mounted.
        expect(host().fits).toEqual([]);

        // Give the box a layout the way a browser would: a 200px-wide,
        // 100px-tall grid of 40px cells holds five columns and two rows.
        const box = gridEl();
        Object.defineProperty(box, 'clientWidth', { configurable: true, value: 200 });
        Object.defineProperty(box, 'clientHeight', { configurable: true, value: 100 });
        for (const row of pRows()) {
            Object.defineProperty(row, 'offsetHeight', { configurable: true, value: 40 });
        }
        for (const cell of pCells()) {
            Object.defineProperty(cell, 'offsetWidth', { configurable: true, value: 40 });
        }
        const remeasure = () =>
            (grid() as unknown as { remeasure(): void }).remeasure();
        remeasure();
        fixture.detectChanges();
        expect(host().fits).toEqual([10]);
        expect(gridEl().getAttribute('data-pmd-icon-window')).toBe('5x2');

        // The same box measured again is not news.
        remeasure();
        fixture.detectChanges();
        expect(host().fits).toEqual([10]);
    });

    it('counts a filling cell off its min-width, caps the columns and shares the row out', () => {
        // A 1000px-wide, 300px-tall box of cells at least 40px: 25 would fit,
        // the cap keeps 8. Shared out they would be 125 wide, but three rows
        // must still fit the height, so they stop at (300 - 2 - 2) / 3 and
        // the rows sit centred in what is left.
        const box = gridEl();
        Object.defineProperty(box, 'clientWidth', { configurable: true, value: 1000 });
        Object.defineProperty(box, 'clientHeight', { configurable: true, value: 300 });
        for (const cell of pCells()) {
            cell.style.minWidth = '40px';
            // The drawn width is the fill, and must not be what is counted.
            Object.defineProperty(cell, 'offsetWidth', { configurable: true, value: 125 });
        }
        (grid() as unknown as { remeasure(): void }).remeasure();
        fixture.detectChanges();

        expect(BALANCE.iconGridMaxColumns).toBe(8);
        expect(grid().columns()).toBe(8);
        const cell = (300 - 2 - 2) / 3;
        expect(Number.parseFloat(box.style.getPropertyValue('--pmd-icon-fill'))).toBeCloseTo(cell, 6);
        expect(box.style.getPropertyValue('--pmd-icon-inset')).toBe(
            `${Math.floor((1000 - 8 * cell) / 2)}px`,
        );
    });

    it('brings the rows and the cells their rules, by one class on the host', () => {
        expect(gridEl().classList).toContain('pmd-icon-grid');
    });

    it('leaves a FIXED cell (no min-width) at its own size: no fill, no inset', () => {
        const box = gridEl();
        Object.defineProperty(box, 'clientWidth', { configurable: true, value: 200 });
        for (const cell of pCells()) {
            Object.defineProperty(cell, 'offsetWidth', { configurable: true, value: 40 });
        }
        (grid() as unknown as { remeasure(): void }).remeasure();
        fixture.detectChanges();
        expect(grid().columns()).toBe(5);
        expect(box.style.getPropertyValue('--pmd-icon-fill')).toBe('');
        expect(box.style.getPropertyValue('--pmd-icon-inset')).toBe('');
    });
});

/**
 * What the grid watches to know its fit moved. The grid box and its first
 * row were all it watched, and a consumer that swapped its cells for wider
 * ones of the same height (the Kecleon counter's ware tiles) changed
 * neither, so the window kept its old column count (2026-11-13).
 */
describe('PmdIconGridDirective — what it re-measures on', () => {
    const observed: Element[] = [];

    beforeEach(async () => {
        observed.length = 0;
        vi.stubGlobal(
            'ResizeObserver',
            class {
                observe(target: Element): void {
                    observed.push(target);
                }
                disconnect(): void {
                    observed.length = 0;
                }
                unobserve(): void {}
            },
        );
        await TestBed.configureTestingModule({ imports: [IconHostComponent] }).compileComponents();
    });

    afterEach(() => vi.unstubAllGlobals());

    it('watches the grid, its first row and its first cell', () => {
        const fixture = TestBed.createComponent(IconHostComponent);
        fixture.detectChanges();
        TestBed.tick();
        const root = fixture.nativeElement as HTMLElement;
        expect(observed).toContain(root.querySelector('.igrid'));
        expect(observed).toContain(root.querySelector('.irow'));
        expect(observed).toContain(root.querySelector('.icell'));
        fixture.destroy();
    });
});
