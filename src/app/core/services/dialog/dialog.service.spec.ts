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
    });
});
