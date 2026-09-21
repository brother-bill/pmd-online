import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { AUTO_SCROLL } from '../config/auto-scroll.config';
import { AutoScrollOverflowDirective } from './auto-scroll-overflow.directive';

/**
 * The state machine behind "dialog text never ellipses" — dwell at the top,
 * travel, dwell at the bottom, rewind, repeat — plus the three ways a reader
 * can stop it and the branch where it never starts.
 *
 * jsdom has no layout engine: `scrollHeight`, `clientHeight` and
 * `scrollTop` are all 0 and a write to `scrollTop` is a no-op. So the box is
 * STUBBED (`stubBox` below) with a real clamping accessor, and the directive
 * is told to look again via its public `remeasure()` — the same call its
 * ResizeObserver makes in a browser. What is under test is the machine, not
 * the measurement; the measurement is one subtraction.
 *
 * Time runs on vitest's fake clock, which fakes `requestAnimationFrame`
 * too (16ms a frame), so "1.5 seconds of dwell" is exactly that here.
 */

interface Box {
    /** Current offset, as the clamping element would report it. */
    pos(): number;
    /** Put the reader's hand on it: set the offset from outside. */
    scrollTo(offset: number): void;
}

/** Give an element a scrolling box jsdom refuses to give it. */
function stubBox(
    el: HTMLElement,
    axis: 'x' | 'y',
    visible: number,
    content: number,
): Box {
    let pos = 0;
    const limit = Math.max(0, content - visible);
    const define = (name: string, get: () => number) =>
        Object.defineProperty(el, name, { get, configurable: true });

    define(axis === 'y' ? 'clientHeight' : 'clientWidth', () => visible);
    define(axis === 'y' ? 'scrollHeight' : 'scrollWidth', () => content);
    Object.defineProperty(el, axis === 'y' ? 'scrollTop' : 'scrollLeft', {
        get: () => pos,
        set: (next: number) => {
            pos = Math.min(limit, Math.max(0, next));
        },
        configurable: true,
    });

    return {
        pos: () => pos,
        scrollTo: (offset: number) => {
            pos = Math.min(limit, Math.max(0, offset));
            el.dispatchEvent(new Event('scroll'));
        },
    };
}

/**
 * Step the fake clock a frame at a time until `done()` — so a test can say
 * "until it reaches the bottom" without hard-coding how many frames that is,
 * and land within one frame of the transition rather than somewhere in the
 * phase after it.
 */
function advanceUntil(done: () => boolean, budgetMs = 20_000): void {
    for (let spent = 0; spent < budgetMs; spent += 16) {
        if (done()) return;
        vi.advanceTimersByTime(16);
    }
    throw new Error('advanceUntil: condition never held');
}

@Component({
    standalone: true,
    imports: [AutoScrollOverflowDirective],
    template: `
        <div class="pane" [appAutoScrollOverflow]="enabled()">Body text</div>
        <span class="line" appAutoScrollLine>A very long row label</span>
    `,
})
class HostComponent {
    // A signal, not a field: this host is OnPush-clean by default in a
    // zoneless TestBed, so a plain field would not mark it dirty and
    // detectChanges() would only run the check pass.
    readonly enabled = signal(true);
}

describe('AutoScrollOverflowDirective', () => {
    let fixture: ReturnType<typeof TestBed.createComponent<HostComponent>>;
    let pane: HTMLElement;
    let line: HTMLElement;
    let paneDirective: AutoScrollOverflowDirective;
    let lineDirective: AutoScrollOverflowDirective;
    /** Restored in afterEach — a stub left behind is the next spec's bug. */
    let realMatchMedia: typeof globalThis.matchMedia;
    let reduceMotion = false;

    /** Build the host AFTER `reduceMotion` is set: the query is read once. */
    async function render(): Promise<void> {
        await TestBed.configureTestingModule({ imports: [HostComponent] }).compileComponents();
        fixture = TestBed.createComponent(HostComponent);
        fixture.detectChanges();
        pane = fixture.nativeElement.querySelector('.pane');
        line = fixture.nativeElement.querySelector('.line');
        const found = fixture.debugElement
            .queryAll(By.directive(AutoScrollOverflowDirective))
            .map(node => node.injector.get(AutoScrollOverflowDirective));
        [paneDirective, lineDirective] = found;
    }

    beforeEach(() => {
        vi.useFakeTimers();
        realMatchMedia = globalThis.matchMedia;
        reduceMotion = false;
        globalThis.matchMedia = ((query: string) =>
            ({
                media: query,
                get matches() {
                    return reduceMotion;
                },
                addEventListener: () => undefined,
                removeEventListener: () => undefined,
            }) as unknown as MediaQueryList) as typeof globalThis.matchMedia;
    });

    afterEach(() => {
        vi.useRealTimers();
        globalThis.matchMedia = realMatchMedia;
    });

    it('stays idle when the content fits — nothing moves and nothing fades', async () => {
        await render();
        const box = stubBox(pane, 'y', 100, 100);

        paneDirective.remeasure();
        vi.advanceTimersByTime(AUTO_SCROLL.dwellMs * 4);

        expect(paneDirective.phase()).toBe('idle');
        expect(paneDirective.overflowing()).toBe(false);
        expect(box.pos()).toBe(0);
    });

    it('runs the whole cycle: dwell at the top, travel, dwell at the bottom, rewind', async () => {
        await render();
        const box = stubBox(pane, 'y', 100, 300);

        paneDirective.remeasure();
        expect(paneDirective.overflowing()).toBe(true);
        expect(paneDirective.phase()).toBe('dwell-start');

        // Still at the top a beat before the dwell is up — the first line
        // has to be readable before anything slides.
        vi.advanceTimersByTime(AUTO_SCROLL.dwellMs - 100);
        expect(paneDirective.phase()).toBe('dwell-start');
        expect(box.pos()).toBe(0);

        // …then it travels, at reading speed rather than in a jump.
        vi.advanceTimersByTime(200);
        expect(paneDirective.phase()).toBe('scrolling');
        vi.advanceTimersByTime(1000);
        expect(box.pos()).toBeGreaterThan(0);
        expect(box.pos()).toBeLessThan(200);

        // It arrives ON the end — a frame's worth short would leave the last
        // line clipped for the whole of the dwell that follows.
        advanceUntil(() => paneDirective.phase() === 'dwell-end');
        expect(box.pos()).toBe(200);

        // The bottom dwell is a real hold, not a turnaround…
        vi.advanceTimersByTime(AUTO_SCROLL.dwellMs - 100);
        expect(paneDirective.phase()).toBe('dwell-end');
        expect(box.pos()).toBe(200);
        vi.advanceTimersByTime(200);
        expect(paneDirective.phase()).toBe('resetting');

        // …and the rewind lands back at the top, where the cycle starts over
        // rather than stopping.
        advanceUntil(() => paneDirective.phase() === 'dwell-start');
        expect(box.pos()).toBe(0);
    });

    it('stops while hovered and picks up again when the pointer leaves (2.2.2)', async () => {
        await render();
        const box = stubBox(pane, 'y', 100, 300);

        paneDirective.remeasure();
        vi.advanceTimersByTime(AUTO_SCROLL.dwellMs + 1000);
        const parked = box.pos();
        expect(parked).toBeGreaterThan(0);

        pane.dispatchEvent(new Event('pointerenter'));
        vi.advanceTimersByTime(5000);
        expect(box.pos()).toBe(parked);

        pane.dispatchEvent(new Event('pointerleave'));
        // The dwell restarts on resume, so travel is not instant…
        vi.advanceTimersByTime(AUTO_SCROLL.dwellMs + 500);
        expect(box.pos()).toBeGreaterThan(parked);
    });

    it('stops while the box holds focus, so a keyboard reader can read too', async () => {
        await render();
        const box = stubBox(pane, 'y', 100, 300);

        paneDirective.remeasure();
        vi.advanceTimersByTime(AUTO_SCROLL.dwellMs + 1000);
        const parked = box.pos();

        pane.dispatchEvent(new Event('focusin'));
        vi.advanceTimersByTime(5000);
        expect(box.pos()).toBe(parked);

        pane.dispatchEvent(new Event('focusout'));
        vi.advanceTimersByTime(AUTO_SCROLL.dwellMs + 500);
        expect(box.pos()).toBeGreaterThan(parked);
    });

    it('stops while a finger is on it', async () => {
        await render();
        const box = stubBox(pane, 'y', 100, 300);

        paneDirective.remeasure();
        vi.advanceTimersByTime(AUTO_SCROLL.dwellMs + 1000);
        const parked = box.pos();

        pane.dispatchEvent(new Event('touchstart'));
        vi.advanceTimersByTime(5000);
        expect(box.pos()).toBe(parked);

        pane.dispatchEvent(new Event('touchend'));
        vi.advanceTimersByTime(AUTO_SCROLL.dwellMs + 500);
        expect(box.pos()).toBeGreaterThan(parked);
    });

    it('hands over to a manual scroll, and comes back only after the reader is done', async () => {
        await render();
        const box = stubBox(pane, 'y', 100, 300);

        paneDirective.remeasure();
        vi.advanceTimersByTime(AUTO_SCROLL.dwellMs + 1000);

        box.scrollTo(150);
        vi.advanceTimersByTime(AUTO_SCROLL.resumeAfterManualMs - 500);
        expect(box.pos()).toBe(150);

        vi.advanceTimersByTime(1000 + AUTO_SCROLL.dwellMs);
        expect(box.pos()).toBeGreaterThan(150);
    });

    it('under prefers-reduced-motion it is scrollable and still — never animated (2.3.3)', async () => {
        reduceMotion = true;
        await render();
        const box = stubBox(pane, 'y', 100, 300);

        paneDirective.remeasure();
        vi.advanceTimersByTime(AUTO_SCROLL.dwellMs * 10);

        expect(paneDirective.phase()).toBe('idle');
        expect(box.pos()).toBe(0);
        // Still a real scroll container, and still says there is more —
        // that is what makes the static branch usable rather than merely
        // motionless.
        expect(paneDirective.overflowing()).toBe(true);
        fixture.detectChanges();
        expect(pane.style.overflowY).toBe('auto');
        expect(pane.classList.contains('pmd-autoscroll-more-end')).toBe(true);
    });

    it('appAutoScrollLine is the same directive on the other axis', async () => {
        await render();
        const box = stubBox(line, 'x', 60, 200);

        expect(lineDirective.autoScrollAxis()).toBe('x');
        lineDirective.remeasure();
        vi.advanceTimersByTime(AUTO_SCROLL.dwellMs + 1000);
        expect(box.pos()).toBeGreaterThan(0);

        fixture.detectChanges();
        expect(line.style.overflowX).toBe('auto');
        // A one-line label must never grow a SECOND axis of scroll.
        expect(line.style.overflowY).toBe('hidden');
        expect(line.classList.contains('pmd-autoscroll-x')).toBe(true);
    });

    it('the edge fades follow the offset: end only at the top, both in the middle', async () => {
        await render();
        const box = stubBox(line, 'x', 60, 200);

        lineDirective.remeasure();
        fixture.detectChanges();
        expect(line.classList.contains('pmd-autoscroll-more-start')).toBe(false);
        expect(line.classList.contains('pmd-autoscroll-more-end')).toBe(true);

        box.scrollTo(70);
        fixture.detectChanges();
        expect(line.classList.contains('pmd-autoscroll-more-start')).toBe(true);
        expect(line.classList.contains('pmd-autoscroll-more-end')).toBe(true);

        box.scrollTo(140);
        fixture.detectChanges();
        expect(line.classList.contains('pmd-autoscroll-more-start')).toBe(true);
        expect(line.classList.contains('pmd-autoscroll-more-end')).toBe(false);
    });

    it('disabled writes nothing at all — the stylesheet keeps the box it had', async () => {
        await render();
        const box = stubBox(pane, 'y', 100, 300);

        fixture.componentInstance.enabled.set(false);
        fixture.detectChanges();
        vi.advanceTimersByTime(AUTO_SCROLL.dwellMs * 4);

        // No inline overflow: this is what lets the frame's scroll="child"
        // and scroll="none" rules stand (dialog-scroll-ownership.spec.ts).
        expect(pane.style.overflowY).toBe('');
        expect(pane.classList.contains('pmd-autoscroll')).toBe(false);
        expect(box.pos()).toBe(0);
        expect(paneDirective.phase()).toBe('idle');
    });
});
