import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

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

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const APP_ROOT = nodeProcess?.cwd() ?? '';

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
        // Its width is the game scrollbar token (chrome px, styles.scss).
        expect(fitting).toBe('minmax(0, 1fr) var(--pmd-scrollbar-w)');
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

/**
 * The bar is ngx-ui's game scrollbar (owner, 2026-11-03: scroll regions must
 * look scrollable, with one reusable look): its width and colours are the
 * `--lib-game-scrollbar-*` tokens every native scrollbar in the game also
 * reads, and `thin` swaps in the slim size.
 */
describe('PmdScrollShellComponent — the game scrollbar look', () => {
    @Component({
        standalone: true,
        imports: [PmdDialogScrollDirective, PmdScrollShellComponent],
        template: `
            <app-pmd-scroll-shell thin>
                <div class="region" [appPmdDialogScroll]="true">rows</div>
            </app-pmd-scroll-shell>
        `,
    })
    class ThinHostComponent {}

    it('reads its width from the lib token, thin or regular', async () => {
        const regular = await render();
        expect(getComputedStyle(regular.shell).getPropertyValue('--pmd-scrollbar-w').trim()).toBe(
            'var(--lib-game-scrollbar-size, 10px)',
        );

        const fixture = TestBed.createComponent(ThinHostComponent);
        fixture.detectChanges();
        const shell = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('app-pmd-scroll-shell')!;
        expect(shell.classList.contains('pmd-scroll-shell--thin')).toBe(true);
        expect(getComputedStyle(shell).getPropertyValue('--pmd-scrollbar-w').trim()).toBe(
            'var(--lib-game-scrollbar-size-thin, 6px)',
        );
    });

    it('draws the slim bar on a touch-only screen, and keeps its hit area', () => {
        // jsdom matches no media query, so read the rule from the stylesheet.
        const source = readFileSync(join(APP_ROOT, 'src/app/shared/components/scrollbar/pmd-scroll-shell.component.ts'), 'utf8');
        const touch = /@media \(hover: none\) and \(pointer: coarse\) \{\s*:host \{([^}]*)\}\s*\.pmd-scrollbar-thumb \{([^}]*)\}\s*\}/.exec(source);
        expect(touch).not.toBeNull();
        // The slim width, and the slim thumb that fills it…
        expect(touch![1].trim()).toBe('--pmd-scrollbar-w: var(--lib-game-scrollbar-size-thin, 6px);');
        expect(touch![2]).toMatch(/inset-inline:\s*0;/);
        expect(touch![2]).toMatch(/border-inline-width:\s*0;/);
        // …after the regular thumb rule, which it has to beat at the same specificity.
        expect(touch!.index).toBeGreaterThan(source.indexOf('.pmd-scrollbar-thumb {'));
        // And no other media block: a mouse or a hybrid keeps the regular bar.
        expect(source.match(/@media/g)).toHaveLength(1);
        // The control's hit area is still at least AA's 24 real px around
        // whatever the bar draws, and no wider on a touch screen, where
        // --ui-target-min is 44 and would reach over the list beside it.
        expect(source).toMatch(/\.pmd-scrollbar::before \{[^}]*max\(var\(--pmd-scrollbar-w\), calc\(24 \* var\(--ui-real-px, 1px\)\)\)/);
    });

    it('a slim thumb fills the track inside, so its gold still shows at 6px', async () => {
        // Four chrome px of edge and inset left a 6px bar's thumb no fill.
        const fixture = TestBed.createComponent(ThinHostComponent);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const region = root.querySelector<HTMLElement>('.region')!;
        setGeometry(region, 900, 300);
        fixture.debugElement.query(By.css('.region')).injector.get(PmdDialogScrollDirective).remeasure();
        fixture.detectChanges();
        const thumb = getComputedStyle(root.querySelector<HTMLElement>('.pmd-scrollbar-thumb')!);
        // jsdom keeps logical properties as written, so read them as such.
        expect(thumb.getPropertyValue('inset-inline')).toBe('0');
        expect(thumb.getPropertyValue('border-inline-width')).toBe('0');
    });

    it('paints thumb and track from the shared tokens, never literals', async () => {
        const view = await render();
        setGeometry(view.region, 900, 300);
        view.directive.remeasure();
        view.fixture.detectChanges();
        const thumb = view.bar()!.querySelector<HTMLElement>('.pmd-scrollbar-thumb')!;
        const track = view.bar()!.querySelector<HTMLElement>('.pmd-scrollbar-track')!;
        expect(getComputedStyle(thumb).background).toContain('var(--lib-game-scrollbar-thumb');
        expect(getComputedStyle(track).background).toContain('var(--lib-game-scrollbar-track');
    });
});

