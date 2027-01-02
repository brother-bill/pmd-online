import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import { PmdDialogFrameComponent } from './pmd-dialog-frame.component';
import { PMD_SCROLL_REGION_ATTR, PmdDialogScrollDirective, pinnedInsets, revealInRegion, visibleHeight } from './pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../scrollbar/pmd-scroll-shell.component';

/**
 * The custom scrollbar is the keyboard stop while its region overflows
 * (WCAG 2.1.1) — owner, 2026-09-23: the pond's Rods & Prizes with no tickets
 * could not be scrolled by keyboard or pad, because nothing in it took focus.
 *
 * jsdom has no layout, so each test states the geometry it means (the
 * region's scrollHeight/clientHeight) and asks the directive to re-read it,
 * which is what its ResizeObserver/MutationObserver do in a browser.
 */

@Component({
    standalone: true,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame label="Kangaskhan Storage" [scroll]="scroll()">
            <p>rows</p>
        </app-pmd-dialog-frame>
    `,
})
class BodyHostComponent {
    readonly scroll = signal<'body' | 'child' | 'none'>('body');
}

@Component({
    standalone: true,
    imports: [PmdDialogFrameComponent, PmdDialogScrollDirective, PmdScrollShellComponent],
    template: `
        <app-pmd-dialog-frame label="Whiscash Pond" scroll="child">
            <app-pmd-scroll-shell>
                <div class="plain" appPmdDialogScroll>rows</div>
            </app-pmd-scroll-shell>
            <button type="button" id="tab-rods">Rods &amp; Prizes</button>
            <app-pmd-scroll-shell>
                <div class="panel" appPmdDialogScroll role="tabpanel" aria-labelledby="tab-rods">rows</div>
            </app-pmd-scroll-shell>
        </app-pmd-dialog-frame>
    `,
})
class ChildHostComponent {}

/** State the box's geometry; the directive reads nothing else. */
function setGeometry(el: HTMLElement, scrollHeight: number, clientHeight: number): void {
    Object.defineProperty(el, 'scrollHeight', { configurable: true, value: scrollHeight });
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: clientHeight });
}

function pointerEvent(type: string, clientY: number, pointerId = 1): Event {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperties(event, {
        button: { value: 0 },
        clientY: { value: clientY },
        isPrimary: { value: true },
        pointerId: { value: pointerId },
    });
    return event;
}

function regionOf(fixture: ComponentFixture<unknown>, css: string) {
    const debug = fixture.debugElement.query(By.css(css));
    return {
        el: debug.nativeElement as HTMLElement,
        directive: debug.injector.get(PmdDialogScrollDirective),
    };
}

describe('appPmdDialogScroll — the scrollbar is the keyboard stop', () => {
    it('pins the attribute literal to the exported name DialogService reads', () => {
        expect(PMD_SCROLL_REGION_ATTR).toBe('data-pmd-scroll-region');
    });

    describe('the frame body (scroll="body")', () => {
        async function render() {
            const fixture = TestBed.createComponent(BodyHostComponent);
            fixture.detectChanges();
            await fixture.whenStable();
            return { fixture, ...regionOf(fixture, '.frame-body') };
        }

        it('keeps focus on the custom scrollbar while the content overflows', async () => {
            const { fixture, el, directive } = await render();
            setGeometry(el, 900, 300);
            directive.remeasure();
            fixture.detectChanges();

            const bar = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
                '.pmd-scrollbar',
            )!;
            expect(el.hasAttribute('tabindex')).toBe(false);
            expect(el.getAttribute('role')).toBe('region');
            expect(el.getAttribute('aria-label')).toBe('Kangaskhan Storage');
            expect(el.hasAttribute(PMD_SCROLL_REGION_ATTR)).toBe(true);
            expect(bar.getAttribute('role')).toBe('scrollbar');
            expect(bar.getAttribute('tabindex')).toBe('0');
            expect(bar.getAttribute('aria-orientation')).toBe('vertical');
            expect(bar.getAttribute('aria-label')).toBe('Kangaskhan Storage');
            expect(bar.getAttribute('aria-controls')).toBe(el.id);
            expect(bar.getAttribute('aria-valuemin')).toBe('0');
            expect(bar.getAttribute('aria-valuemax')).toBe('100');
            expect(bar.getAttribute('aria-valuenow')).toBe('0');

            el.scrollTop = 300;
            directive.remeasure();
            fixture.detectChanges();
            expect(bar.getAttribute('aria-valuenow')).toBe('50');
            expect(bar.getAttribute('aria-valuetext')).toBe('50%');

            el.id = 'updated-scroll-region';
            await Promise.resolve();
            fixture.detectChanges();
            expect(bar.getAttribute('aria-controls')).toBe('updated-scroll-region');
        });

        it('is NOT a stop when everything fits — no empty stop in every dialog', async () => {
            const { fixture, el, directive } = await render();
            setGeometry(el, 300, 300);
            directive.remeasure();
            fixture.detectChanges();

            expect(el.hasAttribute('tabindex')).toBe(false);
            expect(el.hasAttribute('role')).toBe(false);
            expect(el.hasAttribute('aria-label')).toBe(false);
            expect(fixture.nativeElement.querySelector('.pmd-scrollbar')).toBeNull();
            // …but it is still the region DialogService falls back to.
            expect(el.hasAttribute(PMD_SCROLL_REGION_ATTR)).toBe(true);
        });

        it('stops being a stop the moment the content fits again', async () => {
            const { fixture, el, directive } = await render();
            setGeometry(el, 900, 300);
            directive.remeasure();
            fixture.detectChanges();
            expect(fixture.nativeElement.querySelector('.pmd-scrollbar')).not.toBeNull();

            setGeometry(el, 300, 300);
            directive.remeasure();
            fixture.detectChanges();
            expect(fixture.nativeElement.querySelector('.pmd-scrollbar')).toBeNull();
        });

        it('tracks the native scroll position when the player drags the custom thumb', async () => {
            const { fixture, el, directive } = await render();
            setGeometry(el, 900, 300);
            directive.remeasure();
            fixture.detectChanges();

            const bar = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
                '.pmd-scrollbar',
            )!;
            const track = bar.querySelector<HTMLElement>('.pmd-scrollbar-track')!;
            const thumb = bar.querySelector<HTMLElement>('.pmd-scrollbar-thumb')!;
            track.getBoundingClientRect = () => new DOMRect(0, 0, 18, 300);
            thumb.getBoundingClientRect = () => new DOMRect(4, 0, 10, 100);

            track.dispatchEvent(pointerEvent('pointerdown', 250));
            expect(el.scrollTop).toBe(600);
            bar.dispatchEvent(pointerEvent('pointermove', 150));
            expect(el.scrollTop).toBeCloseTo(300);
            bar.dispatchEvent(pointerEvent('pointerup', 150));
            expect(document.activeElement).toBe(bar);
        });

        it('recomputes thumb geometry after the region dimensions change', async () => {
            const { fixture, el, directive } = await render();
            setGeometry(el, 900, 300);
            el.scrollTop = 300;
            directive.remeasure();
            fixture.detectChanges();

            expect(directive.thumbHeightPx()).toBe(100);
            expect(directive.thumbTopPx()).toBe(100);

            setGeometry(el, 1000, 400);
            el.scrollTop = 300;
            directive.remeasure();

            expect(directive.thumbHeightPx()).toBe(160);
            expect(directive.thumbTopPx()).toBe(120);
        });

        it('is measured between a title and a footer pinned over the region, where the bar stands', async () => {
            const { el, directive } = await render();
            // 60px of title and 40px of footer over a 400px box: 300 shows, of 900.
            setGeometry(el, 1000, 400);
            const real = window.getComputedStyle.bind(window);
            const styles = vi.spyOn(window, 'getComputedStyle').mockImplementation((of, pseudo) => {
                const style = real(of, pseudo);
                return of === el ? Object.assign(Object.create(style), { scrollPaddingTop: '60px', scrollPaddingBottom: '40px' }) : style;
            });
            el.scrollTop = 600;
            directive.remeasure();

            expect(pinnedInsets(el)).toEqual({ top: 60, bottom: 40 });
            expect(visibleHeight(el)).toBe(300);
            expect(directive.thumbHeightPx()).toBe(100);
            // At the end the thumb touches the end of that shorter track.
            expect(directive.thumbTopPx()).toBe(200);
            styles.mockRestore();
        });

        it('is nothing at all in the modes where the body does not scroll', async () => {
            const { fixture, el, directive } = await render();
            setGeometry(el, 900, 300);
            fixture.componentInstance.scroll.set('none');
            fixture.detectChanges();
            directive.remeasure();
            fixture.detectChanges();

            expect(el.hasAttribute(PMD_SCROLL_REGION_ATTR)).toBe(false);
            expect(fixture.nativeElement.querySelector('.pmd-scrollbar')).toBeNull();
        });
    });

    describe('a consumer scroller (scroll="child")', () => {
        async function render() {
            const fixture = TestBed.createComponent(ChildHostComponent);
            fixture.detectChanges();
            await fixture.whenStable();
            return fixture;
        }

        it('takes the frame’s name through the frame’s provider', async () => {
            const fixture = await render();
            const { el, directive } = regionOf(fixture, '.plain');
            setGeometry(el, 900, 300);
            directive.remeasure();
            fixture.detectChanges();

            const bar = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
                'app-pmd-scroll-shell .pmd-scrollbar',
            )!;
            expect(el.hasAttribute('tabindex')).toBe(false);
            expect(el.getAttribute('role')).toBe('region');
            expect(el.getAttribute('aria-label')).toBe('Whiscash Pond');
            expect(bar.getAttribute('aria-label')).toBe('Whiscash Pond');
            expect(bar.getAttribute('aria-controls')).toBe(el.id);
        });

        it('keeps a tabpanel a tabpanel, named by its tab — it only gains the stop', async () => {
            const fixture = await render();
            const { el, directive } = regionOf(fixture, '.panel');
            setGeometry(el, 900, 300);
            directive.remeasure();
            fixture.detectChanges();

            const bar = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
                'app-pmd-scroll-shell:nth-of-type(2) .pmd-scrollbar',
            )!;
            expect(el.hasAttribute('tabindex')).toBe(false);
            expect(el.getAttribute('role')).toBe('tabpanel');
            expect(el.getAttribute('aria-labelledby')).toBe('tab-rods');
            expect(el.hasAttribute('aria-label')).toBe(false);
            expect(bar.getAttribute('aria-controls')).toBe(el.id);
            expect(bar.getAttribute('aria-label')).toBe('Rods & Prizes');
        });
    });
});

describe('revealInRegion', () => {
    /** A region showing 100px, and a target `height` tall whose top is at `top` in it. */
    function reveal(top: number, height: number): number {
        const region = document.createElement('div');
        const target = region.appendChild(document.createElement('button'));
        region.scrollTop = 500;
        region.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
        target.getBoundingClientRect = () => new DOMRect(0, top, 100, height);
        revealInRegion(region, target);
        return region.scrollTop - 500;
    }

    it('scrolls the least that shows the target, and not at all for one in view', () => {
        expect(reveal(20, 40)).toBe(0);
        expect(reveal(90, 40)).toBe(30);
        expect(reveal(-30, 40)).toBe(-30);
    });

    it('stops at the top of a target taller than the region, and stays there', () => {
        expect(reveal(20, 150)).toBe(20);
        expect(reveal(0, 150)).toBe(0);
    });
});
