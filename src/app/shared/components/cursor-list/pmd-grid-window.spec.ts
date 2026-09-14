import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { describe, expect, it, beforeEach } from 'vitest';
import { PmdGridWindowDirective, focusCellInRow } from './pmd-grid-window.directive';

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
