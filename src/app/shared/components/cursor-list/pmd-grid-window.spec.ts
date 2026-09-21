import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { afterEach, describe, expect, it, beforeEach, vi } from 'vitest';
import { PmdGridWindowDirective, focusCellInRow } from './pmd-grid-window.directive';
import { PmdIconGridDirective } from './pmd-icon-grid.directive';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { BALANCE } from '../../config/balance.config';

/**
 * The seam between `@angular/aria`'s grid and a retro windowed list
 * (docs/design/29-retro-lists.md §7a).
 *
 * Testable in jsdom because the two things it owns are index arithmetic and
 * DOM position: `(declined)` asks "is the cursor on the first/last row",
 * which is a question about `[role="row"]` order, and the measurement half
 * lives in `measureRowFit` (fenced separately — jsdom has no layout, so
 * `(rowFit)` never fires here and that is correct rather than a gap).
 */
@Component({
    standalone: true,
    imports: [PmdGridWindowDirective, Grid, GridRow, GridCell, GridCellWidget],
    template: `
        <button type="button" class="above">above</button>
        <ul
            class="rows"
            ngGrid
            [appPmdGridWindow]="rows()"
            focusMode="roving"
            rowWrap="nowrap"
            colWrap="loop"
            (declined)="declines.push($event)">
            @for (row of rows(); track row) {
                <li class="row" ngGridRow>
                    <span class="cell pick" ngGridCell>
                        <input type="checkbox" ngGridCellWidget [attr.aria-label]="row" />
                    </span>
                    <span class="cell who" ngGridCell>{{ row }}</span>
                    <span class="cell act" ngGridCell>
                        <button type="button" ngGridCellWidget>Go {{ row }}</button>
                    </span>
                </li>
            }
        </ul>
        <button type="button" class="below">below</button>
    `,
})
class HostComponent {
    readonly rows = signal(['a', 'b', 'c']);
    readonly declines: (1 | -1)[] = [];
}

function press(target: Element, key: string): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
}

describe('PmdGridWindowDirective', () => {
    let fixture: ComponentFixture<HostComponent>;
    let host: HostComponent;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
        fixture = TestBed.createComponent(HostComponent);
        // Attached to the document: the grid moves focus, and focus events
        // do not fire on a detached tree.
        document.body.appendChild(fixture.nativeElement as HTMLElement);
        fixture.detectChanges();
        host = fixture.componentInstance;
    });

    function root(): HTMLElement {
        return fixture.nativeElement as HTMLElement;
    }

    function rowAt(index: number): HTMLElement {
        return root().querySelectorAll<HTMLElement>('.row')[index];
    }

    function cells(rowIndex: number): HTMLElement[] {
        return [...rowAt(rowIndex).querySelectorAll<HTMLElement>('[role="gridcell"]')];
    }

    function gridWindow(): PmdGridWindowDirective {
        return fixture.debugElement
            .query(el => el.name === 'ul')
            .injector.get(PmdGridWindowDirective);
    }

    it('collapses the whole list into ONE tab stop', () => {
        // The playtest complaint in one assertion: three rows × three
        // controls used to be nine stops between "above" and "below".
        const list = root().querySelector('.rows')!;
        expect(list.querySelectorAll('[tabindex="0"]').length).toBe(1);
    });

    it('declines Up on the FIRST row and Down on the LAST, and nothing in between', () => {
        press(cells(0)[0], 'ArrowUp');
        expect(host.declines).toEqual([-1]);

        press(cells(2)[0], 'ArrowDown');
        expect(host.declines).toEqual([-1, 1]);
    });

    it('does not decline a direction the grid can actually honour', () => {
        press(cells(0)[0], 'ArrowDown');
        press(cells(2)[0], 'ArrowUp');
        press(cells(1)[1], 'ArrowUp');
        press(cells(1)[1], 'ArrowDown');
        expect(host.declines).toEqual([]);
    });

    it('leaves Left/Right to the grid — they wrap inside the row, never escape', () => {
        press(cells(1)[0], 'ArrowLeft');
        press(cells(1)[2], 'ArrowRight');
        expect(host.declines).toEqual([]);
    });

    it('ignores an arrow that did not come from a row', () => {
        press(root().querySelector('.above')!, 'ArrowDown');
        expect(host.declines).toEqual([]);
    });

    it('reports the column the cursor is in, for a page turn to land on', () => {
        const grid = gridWindow();
        expect(grid.columnOf(cells(1)[0].querySelector('input'))).toBe(0);
        expect(grid.columnOf(cells(1)[1])).toBe(1);
        expect(grid.columnOf(cells(1)[2].querySelector('button'))).toBe(2);
        // Outside any cell: column 0 is the honest default, not a crash.
        expect(grid.columnOf(root().querySelector('.above'))).toBe(0);
    });

    it('focuses a cell WIDGET, not the wrapper that delegated its tab stop', () => {
        // A cell holding one ngGridCellWidget carries tabindex="-1" itself;
        // focusing the cell would put the ring on an inert span.
        focusCellInRow(rowAt(2), 2);
        expect(document.activeElement?.tagName).toBe('BUTTON');
        focusCellInRow(rowAt(2), 1);
        expect(document.activeElement).toBe(cells(2)[1]);
    });

    it('clamps a column past the end of a row instead of focusing nothing', () => {
        focusCellInRow(rowAt(0), 99);
        expect(document.activeElement).toBe(cells(0)[2].querySelector('button'));
    });

    it('lands a page turn on the edge row the cursor was travelling toward', () => {
        const grid = gridWindow();
        grid.focusEdgeRow(-1, 1);
        expect(document.activeElement).toBe(cells(0)[1]);
        grid.focusEdgeRow(1, 1);
        expect(document.activeElement).toBe(cells(2)[1]);
    });
});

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
                                (focus)="g.pointTo(slot.index)">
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
});
