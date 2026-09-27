import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { DialogService } from './dialog.service';
import { DialogPageInputService } from '../input/dialog-page-input.service';
import { pullPageTrigger } from '../../../../testing/fake-gamepad';

/**
 * Scrolling a dialog without a mouse (WCAG 2.1.1) — owner, 2026-09-23: the
 * pond's Rods & Prizes tab with no tickets holds nothing that can take focus,
 * so the d-pad and the arrows walked tab strip → Leave and the list below the
 * fold was out of reach. The custom scrollbar is now the stop; these pin how
 * keyboard and controller input changes its native scroll region.
 *
 * The markup below states the scrollbar/region relationship directly so this
 * spec is about the service and nothing else. jsdom has no layout, so the
 * region's geometry and the rows' rectangles are stated too.
 */

const PAD = {
    UP: 'pmdDialogUp',
    DOWN: 'pmdDialogDown',
    CONFIRM: 'pmdDialogConfirm',
} as const;

/** The pond with no tickets: header control, a region of dead rows, footer. */
@Component({
    standalone: true,
    template: `
        <button type="button" class="tab">Rods &amp; Prizes</button>
        <div class="region" data-pmd-scroll-region id="pond-scroll-region">
            <p>Old Rod</p>
            <p>Good Rod</p>
            <button type="button" class="prize" disabled>🎟 50</button>
        </div>
        <div class="scrollbar" data-pmd-scrollbar-control role="scrollbar" tabindex="0" aria-controls="pond-scroll-region"></div>
        <button type="button" class="leave">Leave</button>
    `,
})
class DeadListDialogComponent {}

/** A region whose first row is a live control — a storage list. */
@Component({
    standalone: true,
    template: `
        <button type="button" class="tab">Items</button>
        <div class="region" data-pmd-scroll-region id="items-scroll-region">
            <button type="button" class="row-1">Oran Berry</button>
            <button type="button" class="row-2">Pecha Berry</button>
        </div>
        <div class="scrollbar" data-pmd-scrollbar-control role="scrollbar" tabindex="0" aria-controls="items-scroll-region"></div>
        <button type="button" class="leave">Leave</button>
    `,
})
class LiveListDialogComponent {}

/** Nothing focusable at all — only the text box. */
@Component({
    standalone: true,
    template: `
        <div class="region" data-pmd-scroll-region id="notice-region"><p>A long notice.</p></div>
        <div class="scrollbar" data-pmd-scrollbar-control role="scrollbar" tabindex="0" aria-controls="notice-region"></div>
        <button type="button" disabled>Nothing</button>
    `,
})
class NoStopsDialogComponent {}

/** A story box whose line overflows: one control, and a region. */
@Component({
    standalone: true,
    template: `
        <div class="region" data-pmd-scroll-region id="story-region"><p>Line</p></div>
        <div class="scrollbar" data-pmd-scrollbar-control role="scrollbar" tabindex="0" aria-controls="story-region"></div>
        <button type="button" class="next">▼</button>
    `,
})
class StoryBoxDialogComponent {}

/** A windowed list: a clipped box, NOT a scroller — its own PageDown pages it. */
@Component({
    standalone: true,
    template: `
        <ul class="window" style="overflow: hidden">
            <li><button type="button" class="row">a</button></li>
        </ul>
    `,
})
class WindowedDialogComponent {}

const SCROLL_HEIGHT = 1000;
const CLIENT_HEIGHT = 200;
const LINE = CLIENT_HEIGHT * BALANCE.dialogScrollLineFraction;
const PAGE = CLIENT_HEIGHT * BALANCE.dialogScrollPageFraction;

/** Give a box the geometry of a 200px window onto 1000px of content. */
function makeScroller(el: HTMLElement, scrollHeight = SCROLL_HEIGHT): void {
    let top = 0;
    Object.defineProperty(el, 'scrollHeight', { configurable: true, value: scrollHeight });
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: CLIENT_HEIGHT });
    Object.defineProperty(el, 'scrollTop', {
        configurable: true,
        get: () => top,
        set: (value: number) => {
            top = value;
        },
    });
    // The region sits at 0..200 on screen; everything inside it is laid out
    // from its top edge, scrolled by scrollTop.
    el.getBoundingClientRect = () => new DOMRect(0, 0, 100, CLIENT_HEIGHT);
}

describe('DialogService — scroll regions', () => {
    const buttons = new Subject<{ action: string; type: 'down' | 'up' }>();
    let service: DialogService;
    let restoreOffsetParent: () => void;

    function padDown(action: string): void {
        buttons.next({ action, type: 'down' });
    }

    function press(key: string, target: Element = document.activeElement ?? document.body) {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        return event;
    }

    function open<T>(component: new () => T): HTMLElement {
        service.open(component);
        TestBed.tick();
        return document.querySelector<HTMLElement>('cdk-dialog-container')!;
    }

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: LibGamepadService,
                    useValue: {
                        registerAction: () => undefined,
                        unregisterAction: () => undefined,
                        buttonEvents: () => buttons.asObservable(),
                    },
                },
                { provide: LibSoundFxService, useValue: { play: () => undefined } },
            ],
        });
        service = TestBed.inject(DialogService);
        // `focusablesIn` filters on offsetParent, which jsdom pins to null —
        // see dialog.service.spec.ts's `makeElementsVisible`.
        const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
        Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
            configurable: true,
            get(this: HTMLElement) {
                return this.parentElement;
            },
        });
        restoreOffsetParent = () => {
            if (original) Object.defineProperty(HTMLElement.prototype, 'offsetParent', original);
        };
    });

    afterEach(() => {
        restoreOffsetParent();
        service.closeAll();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    describe('the pond with no tickets — the scrollbar is its only body stop', () => {
        function setUp() {
            const pane = open(DeadListDialogComponent);
            const region = pane.querySelector<HTMLElement>('.region')!;
            makeScroller(region);
            return {
                pane,
                region,
                scrollbar: pane.querySelector<HTMLElement>('.scrollbar')!,
                tab: pane.querySelector<HTMLElement>('.tab')!,
                leave: pane.querySelector<HTMLElement>('.leave')!,
            };
        }

        it('puts focus on the scrollbar, never on the content container', () => {
            const { region, scrollbar, tab } = setUp();
            tab.focus();
            press('ArrowDown');
            expect(document.activeElement).toBe(scrollbar);
            expect(region.hasAttribute('tabindex')).toBe(false);
        });

        it('ArrowDown on the scrollbar scrolls one line and retains focus', () => {
            const { region, scrollbar } = setUp();
            scrollbar.focus();
            const event = press('ArrowDown');
            expect(event.defaultPrevented).toBe(true);
            expect(region.scrollTop).toBeCloseTo(LINE);
            expect(document.activeElement).toBe(scrollbar);
        });

        it('the d-pad scrolls the same region and remains on the control at the end', () => {
            const { region, scrollbar } = setUp();
            scrollbar.focus();
            let presses = 0;
            while (region.scrollTop < SCROLL_HEIGHT - CLIENT_HEIGHT && presses < 100) {
                padDown(PAD.DOWN);
                presses++;
            }
            expect(region.scrollTop).toBe(SCROLL_HEIGHT - CLIENT_HEIGHT);
            expect(document.activeElement).toBe(scrollbar);
            expect(presses).toBe(Math.ceil((SCROLL_HEIGHT - CLIENT_HEIGHT) / LINE));
        });

        it('Up scrolls back to the top while focus stays on the scrollbar', () => {
            const { region, scrollbar } = setUp();
            region.scrollTop = LINE * 2;
            scrollbar.focus();
            padDown(PAD.UP);
            expect(region.scrollTop).toBeCloseTo(LINE);
            padDown(PAD.UP);
            expect(region.scrollTop).toBe(0);
            padDown(PAD.UP);
            expect(document.activeElement).toBe(scrollbar);
        });

        it('PageDown/PageUp, Home/End and the triggers move the associated region', () => {
            const { region, scrollbar } = setUp();
            scrollbar.focus();
            const event = press('PageDown');
            expect(event.defaultPrevented).toBe(true);
            expect(region.scrollTop).toBeCloseTo(PAGE);
            pullPageTrigger(TestBed.inject(DialogPageInputService), 1);
            expect(region.scrollTop).toBeCloseTo(PAGE * 2);
            pullPageTrigger(TestBed.inject(DialogPageInputService), -1);
            expect(region.scrollTop).toBeCloseTo(PAGE);
            press('PageUp');
            expect(region.scrollTop).toBe(0);
            press('End');
            expect(region.scrollTop).toBe(SCROLL_HEIGHT - CLIENT_HEIGHT);
            press('Home');
            expect(region.scrollTop).toBe(0);
        });

    it('a page press from the footer still pages the region', () => {
        const { region, leave } = setUp();
        leave.focus();
        press('PageDown');
        expect(region.scrollTop).toBeCloseTo(PAGE);
        expect(document.activeElement).toBe(leave);
    });
    });

    it('the scrollbar remains the focus target even when its region has active controls', () => {
        const pane = open(LiveListDialogComponent);
        const region = pane.querySelector<HTMLElement>('.region')!;
        const scrollbar = pane.querySelector<HTMLElement>('.scrollbar')!;
        makeScroller(region);
        scrollbar.focus();
        padDown(PAD.DOWN);
        expect(document.activeElement).toBe(scrollbar);
        expect(region.scrollTop).toBeCloseTo(LINE);
    });

    it('the scrollbar moves the region when focusable rows are below the fold', () => {
        const pane = open(LiveListDialogComponent);
        const region = pane.querySelector<HTMLElement>('.region')!;
        const scrollbar = pane.querySelector<HTMLElement>('.scrollbar')!;
        makeScroller(region);
        scrollbar.focus();
        padDown(PAD.DOWN);
        expect(document.activeElement).toBe(scrollbar);
        expect(region.scrollTop).toBeCloseTo(LINE);
    });

    it('with nothing focusable at all, Up/Down scroll the region', () => {
        const pane = open(NoStopsDialogComponent);
        const region = pane.querySelector<HTMLElement>('.region')!;
        pane.querySelector<HTMLElement>('.scrollbar')!.focus();
        makeScroller(region);
        padDown(PAD.DOWN);
        expect(region.scrollTop).toBeCloseTo(LINE);
        press('ArrowDown');
        expect(region.scrollTop).toBeCloseTo(LINE * 2);
        padDown(PAD.UP);
        expect(region.scrollTop).toBeCloseTo(LINE);
    });

    it('a region does not count as a control: A still activates a one-button story box', () => {
        const pane = open(StoryBoxDialogComponent);
        const next = pane.querySelector<HTMLElement>('.next')!;
        const clicked = vi.fn();
        next.addEventListener('click', clicked);
        (document.activeElement as HTMLElement | null)?.blur();
        padDown(PAD.CONFIRM);
        expect(clicked).toHaveBeenCalledTimes(1);
    });

    it('leaves PageDown alone where nothing scrolls — a windowed list pages itself', () => {
        const pane = open(WindowedDialogComponent);
        const list = pane.querySelector<HTMLElement>('.window')!;
        makeScroller(list);
        const row = pane.querySelector<HTMLElement>('.row')!;
        row.focus();
        const event = press('PageDown');
        expect(event.defaultPrevented).toBe(false);
        expect(list.scrollTop).toBe(0);
    });
});
