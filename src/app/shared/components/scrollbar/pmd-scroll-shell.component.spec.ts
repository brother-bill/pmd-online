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
        <app-pmd-scroll-shell [barStop]="barStop()">
            <div class="region" [appPmdDialogScroll]="enabled()">rows</div>
        </app-pmd-scroll-shell>
    `,
})
class HostComponent {
    readonly enabled = signal(true);
    readonly barStop = signal(true);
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

describe('PmdScrollShellComponent — the bar as a stop', () => {
    it('is the keyboard stop by default', async () => {
        const view = await render();
        overflow(view, 900);
        expect(view.bar()!.getAttribute('tabindex')).toBe('0');
    });

    it('barStop off: still drawn and draggable, out of the walk, and a press leaves focus where it was', async () => {
        const view = await render();
        view.fixture.componentInstance.barStop.set(false);
        overflow(view, 900);
        const bar = view.bar()!;
        expect(bar.getAttribute('tabindex')).toBe('-1');

        document.body.appendChild(view.shell);
        onTestFinished(() => view.shell.remove());
        const before = document.activeElement;
        bar.dispatchEvent(new PointerEvent('pointerdown', { isPrimary: true, button: 0, pointerType: 'mouse', bubbles: true }));
        expect(document.activeElement).toBe(before);
    });
});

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


/**
 * A finger on the bar (player reports 2026-12-05, #5850): the slim thumb is
 * far smaller than a fingertip, and a touch that meant to take it threw the
 * list to wherever it landed. A touch takes the thumb within its height and
 * `BALANCE.scrollbarTouchThumbSlopPx` around it, and pages anywhere else; a
 * mouse keeps jumping to the press and dragging from there.
 *
 * jsdom has no layout: a 300px track at y 100 over a 300px viewport of 900px
 * content, so the thumb is 100px tall and travels 200px for 600px of scroll.
 */
describe('PmdScrollShellComponent — pointer on the bar', () => {
    const TRACK_TOP = 100;

    async function scrolledTo(scrollTop: number) {
        const view = await render();
        overflow(view, 900);
        view.region.scrollTop = scrollTop;
        view.directive.remeasure();
        view.fixture.detectChanges();
        const bar = view.bar()!;
        const track = bar.querySelector<HTMLElement>('.pmd-scrollbar-track')!;
        const thumb = bar.querySelector<HTMLElement>('.pmd-scrollbar-thumb')!;
        vi.spyOn(track, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, TRACK_TOP, 6, 300));
        // Read live, as layout would: the thumb follows the scroll.
        vi.spyOn(thumb, 'getBoundingClientRect').mockImplementation(
            () => new DOMRect(0, TRACK_TOP + view.directive.thumbTopPx(), 6, view.directive.thumbHeightPx()),
        );
        return { ...view, bar };
    }

    function pointer(target: HTMLElement, type: string, clientY: number, pointerType: string): PointerEvent {
        const event = new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, pointerId: 7, clientY, pointerType });
        target.dispatchEvent(event);
        return event;
    }

    it('pages one page toward a touch below or above the thumb, and drags nothing after', async () => {
        const view = await scrolledTo(0); // thumb at 100..200
        const down = pointer(view.bar, 'pointerdown', 380, 'touch');
        expect(down.defaultPrevented).toBe(true);
        expect(view.region.scrollTop).toBe(270); // 0.9 of the 300px viewport
        pointer(view.bar, 'pointermove', 120, 'touch');
        pointer(view.bar, 'pointerup', 120, 'touch');
        expect(view.region.scrollTop).toBe(270);

        // Thumb now at 190..290: a touch at 130 is above it.
        pointer(view.bar, 'pointerdown', 130, 'touch');
        expect(view.region.scrollTop).toBe(0);
    });

    it('takes the thumb under a touch, or a fingertip off it, without moving the list, and drags it', async () => {
        const view = await scrolledTo(300); // thumb at 200..300
        pointer(view.bar, 'pointerdown', 192, 'touch'); // 8px above it: inside the slop
        expect(view.region.scrollTop).toBe(300);
        pointer(view.bar, 'pointermove', 242, 'touch'); // 50px of 200 travel = 150 of scroll
        expect(view.region.scrollTop).toBe(450);
        pointer(view.bar, 'pointerup', 242, 'touch');
        pointer(view.bar, 'pointermove', 100, 'touch');
        expect(view.region.scrollTop).toBe(450);
    });

    it('treats a pen as a finger', async () => {
        const view = await scrolledTo(0);
        pointer(view.bar, 'pointerdown', 380, 'pen');
        expect(view.region.scrollTop).toBe(270);
    });

    it('keeps the mouse jumping to the press on the track', async () => {
        const view = await scrolledTo(0);
        // Centered on the press: 350 - 100 - 50 = 200 of 200 travel → the end.
        pointer(view.bar, 'pointerdown', 350, 'mouse');
        expect(view.region.scrollTop).toBe(600);
    });
});
