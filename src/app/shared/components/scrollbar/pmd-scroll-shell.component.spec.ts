import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import { PmdDialogScrollDirective } from '../dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from './pmd-scroll-shell.component';

/**
 * The bar's column is a stable gutter (owner, 2026-10-04): reserved while the
 * region CAN scroll, so the content's width never depends on whether it
 * overflows right now. Meowth's Casino opened short and overflowing, eased
 * taller, lost its bar and re-wrapped its text a second time.
 *
 * jsdom has no layout, but it does cascade the component's declared styles
 * into `getComputedStyle`, which is what the column assertions read. The
 * geometry that decides overflow is stated per test, as in
 * pmd-dialog-scroll.directive.spec.ts.
 */

@Component({
    standalone: true,
    imports: [PmdDialogScrollDirective, PmdScrollShellComponent],
    template: `
        <app-pmd-scroll-shell>
            <div class="region" [appPmdDialogScroll]="enabled()">rows</div>
        </app-pmd-scroll-shell>
    `,
})
class HostComponent {
    readonly enabled = signal(true);
}

function setGeometry(el: HTMLElement, scrollHeight: number, clientHeight: number): void {
    Object.defineProperty(el, 'scrollHeight', { configurable: true, value: scrollHeight });
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: clientHeight });
}

async function render(enabled = true) {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.enabled.set(enabled);
    fixture.detectChanges();
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const debug = fixture.debugElement.query(By.css('.region'));
    return {
        fixture,
        shell: root.querySelector<HTMLElement>('app-pmd-scroll-shell')!,
        region: debug.nativeElement as HTMLElement,
        directive: debug.injector.get(PmdDialogScrollDirective),
        bar: () => root.querySelector<HTMLElement>('.pmd-scrollbar'),
    };
}

/** A 300px viewport over `scrollHeight` of content, re-read as the observers would. */
function overflow(view: Awaited<ReturnType<typeof render>>, scrollHeight: number): void {
    setGeometry(view.region, scrollHeight, 300);
    view.directive.remeasure();
    view.fixture.detectChanges();
}

describe('PmdScrollShellComponent — a stable gutter', () => {
    it('column width is the same overflowing or not', async () => {
        const view = await render();
        const columns = () => getComputedStyle(view.shell).gridTemplateColumns;

        overflow(view, 300);
        expect(view.bar()).toBeNull();
        const fitting = columns();

        overflow(view, 900);
        expect(view.bar()).not.toBeNull();
        const overflowing = columns();

        overflow(view, 300);
        expect(view.bar()).toBeNull();

        expect(overflowing).toBe(fitting);
        expect(columns()).toBe(fitting);
        // A FIXED track, not auto — auto is the 0 ↔ 18px flip this removed.
        expect(fitting).toBe('minmax(0, 1fr) 18px');
    });

    it('the bar exactly fills the column it was reserved', async () => {
        const view = await render();
        overflow(view, 900);
        const track = getComputedStyle(view.shell).gridTemplateColumns.split(' ').at(-1);
        expect(getComputedStyle(view.bar()!).width).toBe(track);
        expect(getComputedStyle(view.bar()!).gridColumn).toMatch(/^2\b/);
    });

    it('reserves nothing for a region that cannot scroll at all', async () => {
        const view = await render(false);
        overflow(view, 900);
        expect(view.shell.classList.contains('pmd-scroll-shell--gutter')).toBe(false);
        expect(view.bar()).toBeNull();
        expect(getComputedStyle(view.shell).gridTemplateColumns).toBe('minmax(0, 1fr)');

        view.fixture.componentInstance.enabled.set(true);
        view.fixture.detectChanges();
        expect(view.shell.classList.contains('pmd-scroll-shell--gutter')).toBe(true);
    });

    it('bleeds into its container padding by exactly what it hands back as the gap', async () => {
        // The bar sits flush against the container's edge and the padding it
        // crossed lands between the content and the bar: the same length,
        // once negative (margin) and once positive (gap).
        const { shell } = await render();
        const style = getComputedStyle(shell);
        const gap = style.columnGap;
        expect(gap).toBe('var(--pmd-scroll-shell-bleed, 0px)');
        expect(style.getPropertyValue('margin-inline-end')).toBe(`calc(-1 * ${gap})`);
    });
});
