import { Component, ElementRef, afterNextRender, Injector, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibSoundFxService } from '@singularity/ngx-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { holdKey, holdPad, rendered } from '../../../../testing/hold-confirm';
import { DialogService } from './dialog.service';

/**
 * A HELD confirm never presses another control than the one it went down on.
 * The lists below are the shapes the game has: each action takes its row
 * away, and focus goes to the next row, or nowhere.
 */

const KINDS = ['a', 'b', 'c', 'd', 'e'];

/** Rows of one button; the row pressed goes, and focus moves on to the row in its place. */
@Component({
    selector: 'app-held-focus-list',
    template: `
        <button type="button" class="top" (click)="sort()">Sort</button>
        @for (row of rows(); track row) {
        <button type="button" class="row" (click)="act(row)">{{ row }}</button>
        }
    `,
})
class NextRowListComponent {
    static refocus = true;
    static acted: string[] = [];
    readonly rows = signal(KINDS);
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    sort(): void {
        NextRowListComponent.acted.push('sort');
    }

    act(row: string): void {
        NextRowListComponent.acted.push(row);
        const at = this.rows().indexOf(row);
        this.rows.update(rows => rows.filter(kind => kind !== row));
        if (!NextRowListComponent.refocus) return;
        afterNextRender(() => {
            const rows = this.host.nativeElement.querySelectorAll<HTMLElement>('.row');
            rows[Math.min(at, rows.length - 1)]?.focus();
        }, { injector: this.injector });
    }
}

/** A detail pane: ONE button for the row the cursor is on, which moves on when its row is used up. */
@Component({
    selector: 'app-held-pane',
    template: `
        <button type="button" class="other">Close</button>
        @if (rows()[0]; as row) {
        <div [attr.data-pmd-hold-subject]="row.kind">
            <button type="button" class="use" (click)="use(row.kind)">Use</button>
        </div>
        }
    `,
})
class PaneComponent {
    readonly rows = signal(KINDS.map(kind => ({ kind, qty: 3 })));

    use(kind: string): void {
        NextRowListComponent.acted.push(kind);
        this.rows.update(rows => rows.map(row => (row.kind === kind ? { kind, qty: row.qty - 1 } : row)).filter(row => row.qty > 0));
    }
}

@Component({ selector: 'app-held-line', template: `<button type="button" data-pmd-hold-reads-on="story" (click)="read()">Go on</button>` })
class LineComponent {
    read = (): void => {
        NextRowListComponent.acted.push('line');
        const dialogs = this.dialogs;
        dialogs.closeAll();
        // By selector: jsdom lays nothing out, so CDK finds no first tabbable.
        dialogs.open<unknown>(NextRowListComponent.acted.length < 4 ? LineComponent : NextRowListComponent, { autoFocus: '.row, button' });
    };
    private readonly dialogs = inject(DialogService);
}

@Component({
    template: `
        <button type="button" class="pressed" [attr.aria-pressed]="on()" (click)="flip()">On</button>
        <button type="button" class="expanded" [attr.aria-expanded]="on()" (click)="flip()">More</button>
        <input type="checkbox" class="checkbox" (change)="flip()" />
    `,
})
class TogglesComponent {
    readonly on = signal(false);

    flip(): void {
        this.on.update(on => !on);
        NextRowListComponent.acted.push('flip');
    }
}

describe('DialogService — a held confirm stays on its control', () => {
    let service: DialogService;

    beforeEach(() => {
        vi.useFakeTimers();
        // The real pad service: its repeat of a held button is the subject.
        TestBed.configureTestingModule({
            providers: [{ provide: LibSoundFxService, useValue: { play: () => undefined } }],
        });
        service = TestBed.inject(DialogService);
        NextRowListComponent.acted = [];
        NextRowListComponent.refocus = true;
        vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(() => document.body);
    });

    afterEach(() => {
        service.closeAll();
        vi.restoreAllMocks();
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    const focus = (selector: string): void => document.querySelector<HTMLElement>(`cdk-dialog-container ${selector}`)!.focus();

    const holds: [string, () => Promise<void>][] = [
        ['Enter', () => holdKey('Enter')],
        ['the pad’s A', () => holdPad(LibGamepadButton.A)],
    ];
    for (const [name, hold] of holds) {
        it(`${name}: acts on one row where focus goes on to the next`, async () => {
            service.open(NextRowListComponent);
            await rendered();
            focus('.row');
            await hold();
            expect(NextRowListComponent.acted).toEqual(['a']);
            // Let go and pressed again, it is a press like any other.
            await hold();
            expect(NextRowListComponent.acted).toEqual(['a', 'b']);
        });

        it(`${name}: acts on one row where focus is lost with it`, async () => {
            NextRowListComponent.refocus = false;
            service.open(NextRowListComponent);
            await rendered();
            focus('.row');
            await hold();
            expect(NextRowListComponent.acted).toEqual(['a']);
        });

        it(`${name}: uses up every copy of one kind on a pane's button, and no other kind`, async () => {
            service.open(PaneComponent);
            await rendered();
            focus('.use');
            await hold();
            expect(NextRowListComponent.acted).toEqual(['a', 'a', 'a']);
        });

        it.each(['pressed', 'expanded', 'checkbox'])(`${name}: flips a toggle once (%s)`, async control => {
            service.open(TogglesComponent);
            await rendered();
            focus(`.${control}`);
            await hold();
            expect(NextRowListComponent.acted).toEqual(['flip']);
            await hold();
            expect(NextRowListComponent.acted).toEqual(['flip', 'flip']);
        });

        it(`${name}: reads on from line to line, and stops at what comes after the story`, async () => {
            service.open(LineComponent);
            await rendered();
            focus('button');
            await hold();
            expect(NextRowListComponent.acted).toEqual(['line', 'line', 'line', 'line']);
        });
    }

    it('a held Enter flips a toggle once with no dialog open, and leaves other buttons and text alone', () => {
        document.body.innerHTML = '<button aria-pressed="false"></button><button></button><input aria-expanded="false">';
        const taken = [...document.body.children].map(control =>
            [false, true].map(repeat => {
                const event = new KeyboardEvent('keydown', { key: 'Enter', repeat, bubbles: true, cancelable: true });
                control.dispatchEvent(event);
                return event.defaultPrevented;
            }),
        );
        document.body.innerHTML = '';
        expect(taken).toEqual([[false, true], [false, false], [false, false]]);
    });

    it('a key or an A held from before the dialog presses nothing in it', async () => {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        service.open(NextRowListComponent);
        await rendered();
        focus('.row');
        const repeat = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true });
        document.activeElement!.dispatchEvent(repeat);
        expect(repeat.defaultPrevented).toBe(true);
    });

    it('a Space that goes down on one control and comes up on another presses neither', async () => {
        service.open(NextRowListComponent);
        await rendered();
        focus('.top');
        const space = (type: string): KeyboardEvent => {
            const event = new KeyboardEvent(type, { key: ' ', bubbles: true, cancelable: true });
            document.activeElement!.dispatchEvent(event);
            return event;
        };
        expect(space('keydown').defaultPrevented).toBe(false);
        expect(space('keyup').defaultPrevented).toBe(false);
        space('keydown');
        focus('.row');
        expect(space('keyup').defaultPrevented).toBe(true);
    });

    it('leaves a held Space in a text field alone', async () => {
        const field = document.createElement('input');
        service.open(NextRowListComponent);
        await rendered();
        document.querySelector('cdk-dialog-container')!.append(field);
        field.focus();
        const type = (repeat: boolean): boolean =>
            field.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', repeat, bubbles: true, cancelable: true }));
        expect([type(false), type(true), type(true)]).toEqual([true, true, true]);
    });
});
