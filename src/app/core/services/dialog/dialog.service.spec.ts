import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { DialogService } from './dialog.service';

@Component({
    standalone: true,
    template: `
        <button type="button" class="before">before</button>
        <div role="grid">
            <div role="row">
                <button type="button" class="cell-a" role="gridcell">a</button>
                <button type="button" class="cell-b" role="gridcell">b</button>
            </div>
        </div>
        <button type="button" class="after">after</button>
    `,
})
class GridDialogComponent {}

@Component({
    standalone: true,
    template: `
        <button type="button" class="one">one</button>
        <button type="button" class="two">two</button>
    `,
})
class PlainDialogComponent {}

/** A one-dimensional arrow owner — what an `appPmdCursorList` looks like here. */
@Component({
    standalone: true,
    template: `
        <button type="button" class="outside">outside</button>
        <ul role="list" data-pmd-arrow-owner>
            <li><button type="button" class="row-a">a</button></li>
            <li><button type="button" class="row-b">b</button></li>
        </ul>
    `,
})
class CursorListDialogComponent {}

/**
 * A listbox that does NOT handle arrows — partner-select-dialog and
 * story-text-dialog are exactly this, and they depend on the walk.
 */
@Component({
    standalone: true,
    template: `
        <div role="listbox" aria-label="candidates">
            <button type="button" role="option" class="card-a">a</button>
            <button type="button" role="option" class="card-b">b</button>
        </div>
    `,
})
class PlainListboxDialogComponent {}

describe('DialogService', () => {
    let service: DialogService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        service = TestBed.inject(DialogService);
    });

    it('should be created', () => {
        expect(service).toBeTruthy();
    });

    /**
     * Arrow-key ownership (doc 26 §5). The dialog layer walks focus between
     * controls with the arrow keys, which is right for a column of buttons
     * and wrong for a board: a `role="grid"` navigates in two dimensions,
     * and "one square up" must not become "eight presses left".
     */
    describe('arrow-key ownership', () => {
        function press(target: Element, key: string): KeyboardEvent {
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
            target.dispatchEvent(event);
            return event;
        }

        afterEach(() => {
            service.closeAll();
            document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        });

        it('leaves arrow keys alone inside a role="grid" so the grid can use both axes', () => {
            service.open(GridDialogComponent);
            const cell = document.querySelector('.cell-a')!;
            (cell as HTMLElement).focus();
            const event = press(cell, 'ArrowDown');
            // Unhandled by the dialog layer: the grid's own keydown handler
            // is what moves focus, and it needs the event un-consumed.
            expect(event.defaultPrevented).toBe(false);
        });

        it('still walks focus with the arrow keys everywhere else', () => {
            service.open(PlainDialogComponent);
            const first = document.querySelector('.one')!;
            (first as HTMLElement).focus();
            const event = press(first, 'ArrowDown');
            expect(event.defaultPrevented).toBe(true);
        });

        it('does not steal arrows from a control outside the grid in the same dialog', () => {
            service.open(GridDialogComponent);
            const before = document.querySelector('.before')!;
            (before as HTMLElement).focus();
            expect(press(before, 'ArrowDown').defaultPrevented).toBe(true);
        });

        it('leaves arrow keys alone inside [data-pmd-arrow-owner] (a cursor list)', () => {
            service.open(CursorListDialogComponent);
            const row = document.querySelector('.row-a')!;
            (row as HTMLElement).focus();
            // A cursor list drives its own window off the cursor; the walk
            // must not move focus out from under it.
            expect(press(row, 'ArrowDown').defaultPrevented).toBe(false);
        });

        it('still walks focus inside a plain role="listbox" that owns no arrows', () => {
            // THE fence on arrowOwner. partner-select-dialog and
            // story-text-dialog declare role="listbox" with no keydown
            // handler of their own: inferring arrow ownership from the ROLE
            // instead of the explicit attribute would make this walk bail,
            // leave nobody handling the keys, and turn every partner card
            // keyboard-unreachable (2.1.1) on character creation.
            service.open(PlainListboxDialogComponent);
            const card = document.querySelector('.card-a')!;
            (card as HTMLElement).focus();
            expect(press(card, 'ArrowDown').defaultPrevented).toBe(true);
        });

        it('exposes walkFocus as the decline path for an arrow owner', () => {
            // A cursor list clamps up/down but hands left/right back, which
            // it can only do if the walk is callable from outside. Making
            // this private again re-traps the list.
            expect(typeof service.walkFocus).toBe('function');
            service.open(CursorListDialogComponent);
            expect(() => service.walkFocus(1)).not.toThrow();
        });
    });
});
