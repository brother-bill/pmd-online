import { Component, type Type, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { By } from '@angular/platform-browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TranslationService } from '@singularity/ngx-utils';
import { enInstant } from '../../../../../testing/en-pack';

import { PmdDialogFrameComponent } from './pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from './pmd-dialog-scroll.directive';
import { PmdDialogFrameMotion } from './frame-height-smoother';
import { DIALOG_RESIZE } from '../../../config/dialog-motion.config';

/**
 * The owner, 2026-09-29: "All dialogs in pmd online are a little jarring
 * when switching tabs/content takes up different space when items are
 * loading in. It makes the dialog container flicker as it expands to fit the
 * content."
 *
 * jsdom has no layout, so this spec supplies the one number the frame asks
 * layout for — the height its content would give it — through a fake
 * `getComputedStyle`: the frame's inline height when it has one, otherwise
 * `natural`, which each test moves the way content arriving would. A fake
 * ResizeObserver stands in for a panel changing size without a DOM mutation
 * (a sprite decoding). What is asserted is the sequence of heights the frame
 * was HELD at — i.e. every height a paint could have shown.
 */

/** A ResizeObserver the spec drives: `resize(el, h)` reports a new size. */
class FakeResizeObserver {
    static readonly live = new Set<FakeResizeObserver>();
    readonly observed = new Set<Element>();

    constructor(private readonly callback: ResizeObserverCallback) {
        FakeResizeObserver.live.add(this);
    }

    observe(el: Element): void {
        this.observed.add(el);
    }

    unobserve(el: Element): void {
        this.observed.delete(el);
    }

    disconnect(): void {
        this.observed.clear();
        FakeResizeObserver.live.delete(this);
    }

    static resize(el: Element, height: number): void {
        for (const observer of [...FakeResizeObserver.live]) {
            if (!observer.observed.has(el)) continue;
            const entry = { target: el, contentRect: { height } } as unknown as ResizeObserverEntry;
            observer.callback([entry], observer as unknown as ResizeObserver);
        }
    }
}

@Component({
    standalone: true,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame label="Kangaskhan Storage">
            @if (tab() === 'party') {
                <div class="panel party">party</div>
            } @else {
                <div class="panel vault">
                    @if (loading()) {
                        <p>Loading…</p>
                    } @else {
                        <p>row</p>
                        <p>row</p>
                    }
                </div>
            }
        </app-pmd-dialog-frame>
    `,
})
class TabbedDialogComponent {
    readonly tab = signal<'party' | 'vault'>('party');
    readonly loading = signal(false);
}

/** A dialog whose frame the CONSUMER sizes — the table dialog's shape. */
@Component({
    standalone: true,
    imports: [PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame label="Play Yard">
            <p>{{ line() }}</p>
        </app-pmd-dialog-frame>
    `,
})
class FixedDialogComponent {
    readonly line = signal('one');
}

/** Fills the screen or keeps its own size, as the café's planning panel does when an edit starts on a phone. */
@Component({
    imports: [PmdDialogFrameComponent],
    template: `<app-pmd-dialog-frame title="Planning" [size]="size()"><p>rows</p></app-pmd-dialog-frame>`,
})
class ReshapedDialogComponent {
    readonly size = signal<'auto' | 'screen'>('screen');
}

describe('PmdDialogFrameComponent — height changes are held, then eased once', () => {
    /** What the frame's content would make it, in its own CSS px. */
    let natural = 400;
    let reduceMotion = false;
    let realMatchMedia: typeof globalThis.matchMedia;

    beforeEach(() => {
        natural = 400;
        reduceMotion = false;
        vi.stubGlobal('ResizeObserver', FakeResizeObserver);
        realMatchMedia = globalThis.matchMedia;
        globalThis.matchMedia = ((query: string) =>
            ({
                media: query,
                get matches() {
                    return reduceMotion && query.includes('reduce');
                },
                addEventListener: () => undefined,
                removeEventListener: () => undefined,
            }) as unknown as MediaQueryList) as typeof globalThis.matchMedia;

        const isFrame = (el: Element) => el.tagName === 'APP-PMD-DIALOG-FRAME';
        const realStyle = window.getComputedStyle.bind(window);
        vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) =>
            isFrame(el)
                ? ({
                      height: (el as HTMLElement).style.height || `${natural}px`,
                  } as CSSStyleDeclaration)
                : realStyle(el, pseudo),
        );
        const realRects = Element.prototype.getClientRects;
        vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
            return isFrame(this) ? ([{}] as unknown as DOMRectList) : realRects.call(this);
        });

        TestBed.configureTestingModule({
            providers: [
                { provide: DialogRef, useValue: {} },
                // The frame's header X is named through it.
                { provide: TranslationService, useValue: { instant: enInstant } },
            ],
        });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
        FakeResizeObserver.live.clear();
        globalThis.matchMedia = realMatchMedia;
    });

    /** Mount, let the frame take its first measurement, then fake the clock. */
    function mount<T>(type: Type<T>) {
        const fixture = TestBed.createComponent(type);
        fixture.detectChanges();
        TestBed.tick();
        vi.useFakeTimers();
        const frame = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
            'app-pmd-dialog-frame',
        )!;
        const held: string[] = [frame.style.height];
        /** Record the held height if it moved — one sample per paint. */
        const sample = () => {
            if (held[held.length - 1] !== frame.style.height) held.push(frame.style.height);
        };
        /** Render a state change and let the MutationObserver see it. */
        const render = async () => {
            fixture.detectChanges();
            await Promise.resolve();
            await Promise.resolve();
            sample();
        };
        /** Advance the clock a frame at a time, sampling every frame. */
        const wait = (ms: number) => {
            for (let t = 0; t < ms; t += 16) {
                vi.advanceTimersByTime(Math.min(16, ms - t));
                sample();
            }
        };
        return { fixture, frame, held, render, wait };
    }

    it('holds the frame at its measured height from the first render', () => {
        const { frame } = mount(TabbedDialogComponent);
        expect(frame.style.height).toBe('400px');
        // The first measurement is not a change: nothing to ease from.
        expect(frame.style.transition).toBe('');
    });

    it('never collapses on a tab switch: old panel out, empty panel in, rows loaded — one move', async () => {
        const { fixture, frame, held, render, wait } = mount(TabbedDialogComponent);
        const host = fixture.componentInstance;

        // The old panel is destroyed and the new one mounts still loading.
        natural = 120;
        host.loading.set(true);
        host.tab.set('vault');
        await render();
        wait(40);
        // The store answers a couple of frames later.
        natural = 380;
        host.loading.set(false);
        await render();

        wait(DIALOG_RESIZE.shrinkHoldMs + DIALOG_RESIZE.durationMs + 100);
        // 400 → 380 and nothing between: never the empty panel's 120, never
        // anything smaller than either end.
        expect(held).toEqual(['400px', '380px']);
        expect(frame.style.transition).toBe(
            `height ${DIALOG_RESIZE.durationMs}ms ${DIALOG_RESIZE.easing}`,
        );
    });

    it('does not shrink to a loading panel that fills in within the hold', async () => {
        const { fixture, held, render, wait } = mount(TabbedDialogComponent);
        const host = fixture.componentInstance;

        natural = 90;
        host.loading.set(true);
        host.tab.set('vault');
        await render();
        // Longer than the grow delay, shorter than the shrink hold.
        wait(DIALOG_RESIZE.shrinkHoldMs - 100);
        expect(held).toEqual(['400px']);

        natural = 400;
        host.loading.set(false);
        await render();
        wait(DIALOG_RESIZE.shrinkHoldMs + DIALOG_RESIZE.durationMs);
        expect(held).toEqual(['400px']);
    });

    it('takes a panel that grows in steps (a sprite decoding, then another) as ONE eased move', async () => {
        const { fixture, frame, held, wait } = mount(TabbedDialogComponent);
        const panel = fixture.debugElement.query(By.css('.panel')).nativeElement as HTMLElement;
        const motion = fixture.debugElement
            .query(By.directive(PmdDialogFrameComponent))
            .injector.get(PmdDialogFrameMotion);

        // The panel's first report is its mount, not a change.
        FakeResizeObserver.resize(panel, 200);
        wait(DIALOG_RESIZE.maxWaitMs);
        expect(held).toEqual(['400px']);
        expect(motion.settling()).toBe(false);

        // Heights the observer sees, 20ms apart — a burst.
        const steps: [number, number][] = [
            [260, 460],
            [320, 520],
        ];
        for (const [panelHeight, frameHeight] of steps) {
            natural = frameHeight;
            FakeResizeObserver.resize(panel, panelHeight);
            wait(20);
        }
        wait(DIALOG_RESIZE.settleMs + DIALOG_RESIZE.durationMs + 50);
        expect(held).toEqual(['400px', '520px']);
        expect(frame.style.transition).toBe(
            `height ${DIALOG_RESIZE.durationMs}ms ${DIALOG_RESIZE.easing}`,
        );
    });

    it('under prefers-reduced-motion: the same hold, then one change with no transition', async () => {
        reduceMotion = true;
        const { fixture, frame, held, render, wait } = mount(TabbedDialogComponent);
        const host = fixture.componentInstance;

        natural = 60;
        host.tab.set('vault');
        host.loading.set(true);
        await render();
        wait(30);
        natural = 520;
        host.loading.set(false);
        await render();
        wait(DIALOG_RESIZE.settleMs - 20);
        // Still held: the content has not been quiet long enough.
        expect(held).toEqual(['400px']);

        wait(DIALOG_RESIZE.maxWaitMs);
        expect(held).toEqual(['400px', '520px']);
        expect(frame.style.transition).toBe('none');
    });

    it('a dialog that sizes its own frame measures the same every time and never moves', async () => {
        natural = 560;
        const { fixture, frame, held, render, wait } = mount(FixedDialogComponent);
        fixture.componentInstance.line.set('two');
        await render();
        wait(DIALOG_RESIZE.shrinkHoldMs + DIALOG_RESIZE.durationMs);
        expect(held).toEqual(['560px']);
        expect(frame.style.transition).toBe('');
    });

    it('snaps when it stops filling the screen: the old shape is not held over what it uncovers', () => {
        natural = 844;
        const { fixture, frame, held } = mount(ReshapedDialogComponent);
        expect(held).toEqual(['844px']);
        natural = 250;
        (fixture.componentInstance as ReshapedDialogComponent).size.set('auto');
        fixture.detectChanges();
        TestBed.tick();
        expect(frame.style.height).toBe('250px');
        expect(frame.style.transition).toBe('none');
    });

    it('snaps, without a transition, when the viewport resizes', () => {
        const { frame, held } = mount(FixedDialogComponent);
        natural = 300;
        window.dispatchEvent(new Event('resize'));
        expect(held.concat(frame.style.height)).toEqual(['400px', '300px']);
        expect(frame.style.transition).toBe('none');
    });

    it('snaps AGAIN two frames after a viewport resize, once the UI scale is republished', () => {
        // The resize event comes before the HUD overlay's ResizeObserver
        // republishes --ui-magnification and --ui-dialog-zoom-inv, so the
        // first snap is the new dvh over the old zoom: 1920x1080 shrunk to
        // 1280x720 measured 220.8 for a frame that is 331.2 at both sizes
        // (the Trade Post, operator 2026-11-23).
        const { fixture, frame, held } = mount(FixedDialogComponent);
        // After mount: its fake timers install a requestAnimationFrame of their own.
        const due: FrameRequestCallback[] = [];
        const realRaf = window.requestAnimationFrame;
        const realCancel = window.cancelAnimationFrame;
        window.requestAnimationFrame = (callback: FrameRequestCallback) => due.push(callback);
        window.cancelAnimationFrame = () => undefined;
        const runFrame = () => {
            for (const callback of due.splice(0)) callback(0);
        };
        try {
            const motion = fixture.debugElement
                .query(By.directive(PmdDialogFrameComponent))
                .injector.get(PmdDialogFrameMotion);
            const rests = motion.settled();

            natural = 220.8;
            window.dispatchEvent(new Event('resize'));
            expect(frame.style.height).toBe('220.8px');
            expect(motion.settled()).toBe(rests + 1);

            // The overlay republishes the scale later in that frame.
            natural = 331.2;
            runFrame();
            expect(frame.style.height).toBe('220.8px');
            runFrame();
            expect(held.concat(frame.style.height)).toEqual(['400px', '331.2px']);
            expect(frame.style.transition).toBe('none');
            expect(motion.settled()).toBe(rests + 2);
        } finally {
            window.requestAnimationFrame = realRaf;
            window.cancelAnimationFrame = realCancel;
        }
    });

    it('counts a rest after an eased move and after a settle that found nothing to move', async () => {
        const { fixture, render, wait } = mount(TabbedDialogComponent);
        const motion = fixture.debugElement
            .query(By.directive(PmdDialogFrameComponent))
            .injector.get(PmdDialogFrameMotion);
        const rests = motion.settled();

        // Content that changes at the same height: no move, still a rest
        // (a window inside may have been counted mid-change).
        fixture.componentInstance.tab.set('vault');
        await render();
        wait(DIALOG_RESIZE.maxWaitMs);
        expect(motion.settled()).toBe(rests + 1);

        // A taller panel: one eased move, one rest at its end.
        natural = 520;
        fixture.componentInstance.loading.set(true);
        await render();
        wait(DIALOG_RESIZE.maxWaitMs);
        expect(motion.settled()).toBe(rests + 1);
        wait(DIALOG_RESIZE.durationMs + 20);
        expect(motion.settled()).toBe(rests + 2);
        expect(motion.settling()).toBe(false);
    });

    it('holds the scrollbar where it was while the frame settles, then re-reads it', async () => {
        const { fixture, render, wait } = mount(TabbedDialogComponent);
        const body = fixture.debugElement.query(By.css('.frame-body'));
        const region = body.injector.get(PmdDialogScrollDirective);
        const el = body.nativeElement as HTMLElement;
        const geometry = (scrollHeight: number, clientHeight: number) => {
            Object.defineProperty(el, 'scrollHeight', { configurable: true, value: scrollHeight });
            Object.defineProperty(el, 'clientHeight', { configurable: true, value: clientHeight });
        };

        // New rows arrive in the held frame and overflow it for a moment.
        natural = 900;
        fixture.componentInstance.tab.set('vault');
        await render();
        geometry(900, 380);
        region.remeasure();
        fixture.detectChanges();
        expect(region.overflowing()).toBe(false);
        expect(fixture.nativeElement.querySelector('.pmd-scrollbar')).toBeNull();

        // Settled — and at a height that genuinely overflows (the cap): now
        // the bar is real.
        wait(DIALOG_RESIZE.maxWaitMs + DIALOG_RESIZE.durationMs + DIALOG_RESIZE.maxWaitMs);
        fixture.detectChanges();
        expect(region.overflowing()).toBe(true);
    });

    it('leaves a frame outside a CDK dialog to its stylesheet (the home editor palette)', () => {
        TestBed.overrideProvider(DialogRef, { useValue: null });
        const { frame } = mount(TabbedDialogComponent);
        expect(frame.style.height).toBe('');
    });
});
