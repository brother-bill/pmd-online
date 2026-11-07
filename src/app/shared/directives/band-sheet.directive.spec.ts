import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PmdBandSheetDirective } from './band-sheet.directive';

@Component({
    standalone: true,
    imports: [PmdBandSheetDirective],
    template: `
        <div class="host-box">
            <ng-template [appPmdBandSheet]="sheet()">
                <p class="content" [class.out]="sheet()">{{ label() }}</p>
            </ng-template>
        </div>
    `,
    styles: [`.content { color: rgb(1, 2, 3); }`],
})
class HostComponent {
    readonly sheet = signal(false);
    readonly label = signal('one');
}

describe('PmdBandSheetDirective', () => {
    function setUp() {
        const fixture = TestBed.createComponent(HostComponent);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        return { fixture, root, host: fixture.componentInstance };
    }

    it('renders in place while the sheet is off', () => {
        const { fixture, root } = setUp();
        expect(root.querySelector('.host-box .content')?.textContent).toBe('one');
        expect(document.querySelector('.pmd-band-sheet-pane')).toBeNull();
        fixture.destroy();
    });

    it('moves the same template into one overlay pane and back, with live bindings and its styles', () => {
        const { fixture, root, host } = setUp();
        host.sheet.set(true);
        fixture.detectChanges();
        expect(root.querySelector('.content')).toBeNull();
        const panes = document.querySelectorAll('.cdk-overlay-container .pmd-band-sheet-pane');
        expect(panes.length).toBe(1);
        const out = panes[0].querySelector<HTMLElement>('.content.out')!;
        expect(out).not.toBeNull();
        // Still the host's view: its bindings update and its encapsulated
        // styles still match the moved nodes
        host.label.set('two');
        fixture.detectChanges();
        expect(out.textContent).toBe('two');
        expect(getComputedStyle(out).color).toBe('rgb(1, 2, 3)');

        host.sheet.set(false);
        fixture.detectChanges();
        expect(document.querySelector('.pmd-band-sheet-pane')).toBeNull();
        expect(root.querySelector('.host-box .content:not(.out)')?.textContent).toBe('two');
        fixture.destroy();
    });

    it('takes its pane with it when the host goes', () => {
        const { fixture, host } = setUp();
        host.sheet.set(true);
        fixture.detectChanges();
        expect(document.querySelector('.pmd-band-sheet-pane')).not.toBeNull();
        fixture.destroy();
        expect(document.querySelector('.pmd-band-sheet-pane')).toBeNull();
    });
});
