import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import { PmdDialogFrameComponent } from './pmd-dialog-frame.component';
import { PMD_SCROLL_REGION_ATTR, PmdDialogScrollDirective } from './pmd-dialog-scroll.directive';

/**
 * The dialog's scroll region is a keyboard stop while it overflows (WCAG
 * 2.1.1) — owner, 2026-09-23: the pond's Rods & Prizes with no tickets could
 * not be scrolled by keyboard or pad, because nothing in it took focus.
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
    imports: [PmdDialogFrameComponent, PmdDialogScrollDirective],
    template: `
        <app-pmd-dialog-frame label="Whiscash Pond" scroll="child">
            <div class="plain" appPmdDialogScroll>rows</div>
            <div class="panel" appPmdDialogScroll role="tabpanel" aria-labelledby="tab-rods">rows</div>
        </app-pmd-dialog-frame>
    `,
})
class ChildHostComponent {}

/** State the box's geometry; the directive reads nothing else. */
function setGeometry(el: HTMLElement, scrollHeight: number, clientHeight: number): void {
    Object.defineProperty(el, 'scrollHeight', { configurable: true, value: scrollHeight });
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: clientHeight });
}

function regionOf(fixture: ComponentFixture<unknown>, css: string) {
    const debug = fixture.debugElement.query(By.css(css));
    return {
        el: debug.nativeElement as HTMLElement,
        directive: debug.injector.get(PmdDialogScrollDirective),
    };
}

describe('appPmdDialogScroll — the scroll region is a keyboard stop', () => {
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

        it('is a focusable region named for the dialog while it overflows', async () => {
            const { fixture, el, directive } = await render();
            setGeometry(el, 900, 300);
            directive.remeasure();
            fixture.detectChanges();

            expect(el.getAttribute('tabindex')).toBe('0');
            expect(el.getAttribute('role')).toBe('region');
            expect(el.getAttribute('aria-label')).toBe('Kangaskhan Storage');
            expect(el.hasAttribute(PMD_SCROLL_REGION_ATTR)).toBe(true);
        });

        it('is NOT a stop when everything fits — no empty stop in every dialog', async () => {
            const { fixture, el, directive } = await render();
            setGeometry(el, 300, 300);
            directive.remeasure();
            fixture.detectChanges();

            expect(el.hasAttribute('tabindex')).toBe(false);
            expect(el.hasAttribute('role')).toBe(false);
            expect(el.hasAttribute('aria-label')).toBe(false);
            // …but it is still the region DialogService falls back to.
            expect(el.hasAttribute(PMD_SCROLL_REGION_ATTR)).toBe(true);
        });

        it('stops being a stop the moment the content fits again', async () => {
            const { fixture, el, directive } = await render();
            setGeometry(el, 900, 300);
            directive.remeasure();
            fixture.detectChanges();
            expect(el.getAttribute('tabindex')).toBe('0');

            setGeometry(el, 300, 300);
            directive.remeasure();
            fixture.detectChanges();
            expect(el.hasAttribute('tabindex')).toBe(false);
        });

        it('is nothing at all in the modes where the body does not scroll', async () => {
            const { fixture, el, directive } = await render();
            setGeometry(el, 900, 300);
            fixture.componentInstance.scroll.set('none');
            fixture.detectChanges();
            directive.remeasure();
            fixture.detectChanges();

            expect(el.hasAttribute('tabindex')).toBe(false);
            expect(el.hasAttribute(PMD_SCROLL_REGION_ATTR)).toBe(false);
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

            expect(el.getAttribute('tabindex')).toBe('0');
            expect(el.getAttribute('role')).toBe('region');
            expect(el.getAttribute('aria-label')).toBe('Whiscash Pond');
        });

        it('keeps a tabpanel a tabpanel, named by its tab — it only gains the stop', async () => {
            const fixture = await render();
            const { el, directive } = regionOf(fixture, '.panel');
            setGeometry(el, 900, 300);
            directive.remeasure();
            fixture.detectChanges();

            expect(el.getAttribute('tabindex')).toBe('0');
            expect(el.getAttribute('role')).toBe('tabpanel');
            expect(el.getAttribute('aria-labelledby')).toBe('tab-rods');
            expect(el.hasAttribute('aria-label')).toBe(false);
        });
    });
});
