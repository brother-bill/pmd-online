import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { DialogService } from './dialog.service';

/**
 * Scrolling a dialog without a mouse (WCAG 2.1.1) — owner, 2026-09-23: the
 * pond's Rods & Prizes tab with no tickets holds nothing that can take focus,
 * so the d-pad and the arrows walked tab strip → Leave and the list below the
 * fold was out of reach. The frame now makes an overflowing scroller a stop
 * (`appPmdDialogScroll`); these pin what a press DOES there.
 *
 * The markup below is what that directive renders once it has measured an
 * overflow (`data-pmd-scroll-region` + `tabindex="0"`), stated statically so
 * this spec is about the service and nothing else. jsdom has no layout, so
 * the region's geometry and the rows' rectangles are stated too.
 */

const PAD = {
    UP: 'pmdDialogUp',
    DOWN: 'pmdDialogDown',
    CONFIRM: 'pmdDialogConfirm',
    PAGE_UP: 'pmdDialogPageUp',
    PAGE_DOWN: 'pmdDialogPageDown',
} as const;

/** The pond with no tickets: header control, a region of dead rows, footer. */
@Component({
    standalone: true,
    template: `
        <button type="button" class="tab">Rods &amp; Prizes</button>
        <div class="region" data-pmd-scroll-region tabindex="0" role="region" aria-label="Pond">
            <p>Old Rod</p>
            <p>Good Rod</p>
            <button type="button" class="prize" disabled>🎟 50</button>
        </div>
        <button type="button" class="leave">Leave</button>
    `,
})
class DeadListDialogComponent {}

/** A region whose first row is a live control — a storage list. */
@Component({
    standalone: true,
    template: `
        <button type="button" class="tab">Items</button>
        <div class="region" data-pmd-scroll-region tabindex="0">
            <button type="button" class="row-1">Oran Berry</button>
            <button type="button" class="row-2">Pecha Berry</button>
        </div>
        <button type="button" class="leave">Leave</button>
    `,
})
class LiveListDialogComponent {}

/** Nothing focusable at all — only the text box. */
@Component({
    standalone: true,
    template: `
        <div class="region" data-pmd-scroll-region><p>A long notice.</p></div>
        <button type="button" disabled>Nothing</button>
    `,
})
class NoStopsDialogComponent {}

/** A story box whose line overflows: one control, and a region. */
@Component({
    standalone: true,
    template: `
        <div class="region" data-pmd-scroll-region tabindex="0"><p>Line</p></div>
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

/** Place a row at `offset` px from the top of its region's content. */
function placeRow(row: HTMLElement, region: HTMLElement, offset: number, height = 30): void {
    row.getBoundingClientRect = () => new DOMRect(0, offset - region.scrollTop, 100, height);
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

    describe('the pond with no tickets — a region with nothing live in it', () => {
        function setUp() {
            const pane = open(DeadListDialogComponent);
            const region = pane.querySelector<HTMLElement>('.region')!;
            makeScroller(region);
            return {
                pane,
                region,
                tab: pane.querySelector<HTMLElement>('.tab')!,
                leave: pane.querySelector<HTMLElement>('.leave')!,
            };
        }

        it('is a stop in the walk between the tab strip and the footer', () => {
            const { region, tab, leave } = setUp();
            tab.focus();
            press('ArrowDown');
            expect(document.activeElement).toBe(region);
            region.scrollTop = SCROLL_HEIGHT - CLIENT_HEIGHT;
            press('ArrowDown');
            expect(document.activeElement).toBe(leave);
        });

        it('ArrowDown on the region scrolls it a line instead of leaving', () => {
            const { region } = setUp();
            region.focus();
            const event = press('ArrowDown');
            expect(event.defaultPrevented).toBe(true);
            expect(region.scrollTop).toBeCloseTo(LINE);
            expect(document.activeElement).toBe(region);
        });

        it('the d-pad does the same, and walks on once the bottom is reached', () => {
            const { region, leave } = setUp();
            region.focus();
            let presses = 0;
            while (document.activeElement === region && presses < 100) {
                padDown(PAD.DOWN);
                presses++;
            }
            // Every row was scrolled past before focus left for the footer.
            expect(region.scrollTop).toBe(SCROLL_HEIGHT - CLIENT_HEIGHT);
            expect(document.activeElement).toBe(leave);
            expect(presses).toBe(Math.ceil((SCROLL_HEIGHT - CLIENT_HEIGHT) / LINE) + 1);
        });

        it('Up scrolls back to the top, then leaves for the header', () => {
            const { region, tab } = setUp();
            region.scrollTop = LINE * 2;
            region.focus();
            padDown(PAD.UP);
            expect(region.scrollTop).toBeCloseTo(LINE);
            padDown(PAD.UP);
            expect(region.scrollTop).toBe(0);
            padDown(PAD.UP);
            expect(document.activeElement).toBe(tab);
        });

        it('PageDown/PageUp and the triggers scroll it a page', () => {
            const { region } = setUp();
            region.focus();
            const event = press('PageDown');
            expect(event.defaultPrevented).toBe(true);
            expect(region.scrollTop).toBeCloseTo(PAGE);
            padDown(PAD.PAGE_DOWN);
            expect(region.scrollTop).toBeCloseTo(PAGE * 2);
            padDown(PAD.PAGE_UP);
            expect(region.scrollTop).toBeCloseTo(PAGE);
            press('PageUp');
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

    it('a region whose first row is on screen costs ONE press — the list walks as fast as it did', () => {
        const pane = open(LiveListDialogComponent);
        const region = pane.querySelector<HTMLElement>('.region')!;
        const first = pane.querySelector<HTMLElement>('.row-1')!;
        makeScroller(region);
        placeRow(first, region, 0);
        region.focus();
        padDown(PAD.DOWN);
        expect(document.activeElement).toBe(first);
        expect(region.scrollTop).toBe(0);
    });

    it('a row below the fold is scrolled toward before it is focused', () => {
        const pane = open(LiveListDialogComponent);
        const region = pane.querySelector<HTMLElement>('.region')!;
        const first = pane.querySelector<HTMLElement>('.row-1')!;
        makeScroller(region);
        placeRow(first, region, 400);
        region.focus();
        padDown(PAD.DOWN);
        expect(document.activeElement).toBe(region);
        expect(region.scrollTop).toBeCloseTo(LINE);
    });

    it('with nothing focusable at all, Up/Down scroll the region', () => {
        const pane = open(NoStopsDialogComponent);
        const region = pane.querySelector<HTMLElement>('.region')!;
        makeScroller(region);
        padDown(PAD.DOWN);
        expect(region.scrollTop).toBeCloseTo(LINE);
        press('ArrowDown', pane);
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
