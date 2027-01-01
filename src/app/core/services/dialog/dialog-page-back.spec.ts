import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibInfoTipComponent, LibSoundFxService } from '@singularity/ngx-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { holdPad, pressEscape, rendered } from '../../../../testing/hold-confirm';
import { injectDialogPageBack } from './dialog-page-back';
import { DialogService } from './dialog.service';

/** A dialog three pages deep, with an "i" and a field that answers Escape itself. */
@Component({
    imports: [LibInfoTipComponent],
    template: `
        <button type="button" class="row">{{ page() }}</button>
        <lib-info-tip label="About"><p>Words.</p></lib-info-tip>
        <input (keydown.escape)="cleared($event)" />
    `,
})
class PagedDialogComponent {
    readonly page = signal(2);
    fieldEscapes = 0;

    constructor() {
        injectDialogPageBack(() => this.page() > 0, () => this.page.update(page => page - 1));
    }

    cleared(event: Event): void {
        this.fieldEscapes++;
        event.stopPropagation();
    }
}

@Component({ template: `<button type="button">ok</button>` })
class PlainDialogComponent {}

describe('injectDialogPageBack', () => {
    let dialogs: DialogService;
    let paged: PagedDialogComponent;
    let closed: string[];

    beforeEach(async () => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({
            providers: [{ provide: LibSoundFxService, useValue: { play: () => undefined } }],
        });
        dialogs = TestBed.inject(DialogService);
        closed = [];
        const ref = dialogs.open(PagedDialogComponent);
        ref.closed.subscribe(() => closed.push('paged'));
        paged = ref.componentInstance!;
        await rendered();
    });

    afterEach(() => {
        dialogs.closeAll();
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    const find = (selector: string) => document.querySelector<HTMLElement>(`cdk-dialog-container ${selector}`)!;

    for (const [name, press] of [
        ['B', () => holdPad(LibGamepadButton.B)],
        ['Escape', pressEscape],
    ] as const) {
        it(`${name} goes back one page a press, then closes the dialog`, async () => {
            await press();
            expect(paged.page()).toBe(1);
            await press();
            expect(paged.page()).toBe(0);
            expect(closed).toEqual([]);
            await press();
            expect(closed).toEqual(['paged']);
        });

        it(`${name} goes back with the focus nowhere (its row went with the page)`, async () => {
            (document.activeElement as HTMLElement).blur();
            expect(document.activeElement).toBe(document.body);
            await press();
            expect(paged.page()).toBe(1);
            expect(closed).toEqual([]);
        });

        it(`${name} is a dialog's over it first, and turns no page under it`, async () => {
            dialogs.open(PlainDialogComponent).closed.subscribe(() => closed.push('over'));
            await rendered();
            await press();
            expect(closed).toEqual(['over']);
            expect(paged.page()).toBe(2);
        });

        it(`${name} closes an open info tip first`, async () => {
            const tip = find('.lib-info-tip__trigger');
            tip.focus();
            tip.click();
            await rendered();
            expect(tip.getAttribute('aria-expanded')).toBe('true');
            await press();
            expect(tip.getAttribute('aria-expanded')).toBe('false');
            expect(paged.page()).toBe(2);
            await press();
            expect(paged.page()).toBe(1);
        });
    }

    it('leaves Escape to a field on the page that answers it', async () => {
        find('input').focus();
        await pressEscape();
        expect(paged.fieldEscapes).toBe(1);
        expect(paged.page()).toBe(2);
        expect(closed).toEqual([]);
    });
});
