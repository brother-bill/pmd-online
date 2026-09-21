import {
    DestroyRef,
    Directive,
    ElementRef,
    afterNextRender,
    booleanAttribute,
    effect,
    inject,
    input,
    signal,
    untracked,
} from '@angular/core';
import { AUTO_SCROLL } from '../config/auto-scroll.config';

/** Which way the host's text runs out of room. */
export type AutoScrollAxis = 'x' | 'y';

/**
 * The cycle, named. `idle` is "nothing overflows" (or motion is off), and
 * the other four are the loop: hold at the start, travel, hold at the end,
 * rewind. Exposed so `auto-scroll-overflow.directive.spec.ts` can assert the
 * machine rather than guess at it from scroll offsets.
 */
export type AutoScrollPhase = 'idle' | 'dwell-start' | 'scrolling' | 'dwell-end' | 'resetting';

/**
 * Text that does not fit scrolls itself, because the alternative is an
 * ellipsis and an ellipsis is a promise the UI cannot keep.
 *
 * > "We can't ellipse dialog text because it would never be entirely
 * > readable. If text is overflowing the dialog, it should autoscroll to
 * > show the rest of the content and then reset back to scroll top."
 * > — owner, 2026-09-21
 *
 * So: no `text-overflow: ellipsis` anywhere a reader is meant to read. A box
 * whose content is taller (or, for a one-line label, wider) than the box
 * dwells at the start for `AUTO_SCROLL.dwellMs`, travels at reading speed to
 * the far end, dwells there, rewinds, and repeats — and it is a REAL scroll
 * container throughout, so a reader who does not want to wait can just
 * scroll it.
 *
 * ## Why one directive rather than a scrolling text component
 *
 * Because the two shapes that overflow in this app are not the same shape.
 * A dialog body overflows DOWNWARDS and already owns a scrollbar; a cursor
 * list's row label overflows SIDEWAYS and must not, because it may not
 * change height. Doc 29's measured windows size themselves off one row's
 * height, so a row label that wrapped to two lines would desynchronise the
 * window from the rows it measured — which is exactly the argument that put
 * `white-space: nowrap` on those labels, and it is still true. The labels
 * keep their single line; what they lose is the ellipsis. `autoScrollAxis`
 * is what tells the two cases apart, and the state machine underneath is
 * identical for both.
 *
 * ## Pausing (WCAG 2.2.2, 2.3.3)
 *
 * Movement stops while the box is hovered, touched, or holds focus — and
 * "holds focus" is deliberately checked against the host's ANCESTORS as
 * well, via `:focus-within`, not just the host. A row label is not itself
 * focusable; the row button wrapping it is, and `focusin` does not reach a
 * descendant of the focused element. Without the ancestor check, a keyboard
 * reader arrowing onto a row would watch its label slide away under them,
 * with no way to stop it. A manual scroll parks the box for
 * `resumeAfterManualMs` and then picks the cycle back up from wherever the
 * reader left it.
 *
 * Under `prefers-reduced-motion: reduce` nothing moves at all. The box stays
 * scrollable and keeps its "there is more" affordance — the scrollbar for a
 * vertical box, the edge fade for a horizontal one (styles.scss,
 * `.pmd-autoscroll-*`) — which is what makes the static branch usable rather
 * than merely still.
 *
 * ## Applying it
 *
 * `PmdDialogFrameComponent` puts it on `.frame-body`, so every dialog body
 * that outgrows its frame is covered without a single dialog opting in. A
 * consumer only reaches for it directly for a box the frame cannot see: a
 * `scroll="child"` region, or a single-line label — which spells it
 * `appAutoScrollLine`, the same directive with the axis already answered.
 *
 * Overflow is set through host style bindings rather than a stylesheet on
 * purpose, the same way `PmdGridWindowDirective` does it: the literal string
 * `overflow-y: auto` never enters a dialog's source, so
 * `dialog-scroll-ownership.spec.ts`'s regex audit of who owns the scroll
 * stays honest. Binding it also means `[appAutoScrollOverflow]="false"` puts
 * the box back exactly as the stylesheet left it — which is how the frame
 * hands `scroll="child"` and `scroll="none"` back their `overflow-y: hidden`
 * instead of overriding it from an inline style that nothing can beat.
 */
@Directive({
    // Two spellings, one directive. `appAutoScrollLine` is the same thing
    // with `autoScrollAxis="x"` already answered — it is the case that
    // repeats thirty-odd times across the dialogs (every list row label that
    // used to ellipse), and "line" says what that element IS rather than
    // making each of them restate the axis.
    selector: '[appAutoScrollOverflow], [appAutoScrollLine]',
    standalone: true,
    exportAs: 'appAutoScrollOverflow',
    host: {
        '[class.pmd-autoscroll]': 'enabled()',
        '[class.pmd-autoscroll-x]': "enabled() && autoScrollAxis() === 'x'",
        '[class.pmd-autoscroll-y]': "enabled() && autoScrollAxis() === 'y'",
        '[class.pmd-autoscroll-more-start]': 'moreStart()',
        '[class.pmd-autoscroll-more-end]': 'moreEnd()',
        '[style.overflow-x]': "enabled() && autoScrollAxis() === 'x' ? 'auto' : null",
        // A single-line label must not also grow a vertical bar when its
        // glyphs overshoot the line box; a vertical box leaves its other
        // axis to the stylesheet (the frame body pans horizontally).
        '[style.overflow-y]': "!enabled() ? null : autoScrollAxis() === 'y' ? 'auto' : 'hidden'",
        '(pointerenter)': 'setHovered(true)',
        '(pointerleave)': 'setHovered(false)',
        '(focusin)': 'setFocused(true)',
        '(focusout)': 'setFocused(false)',
        '(touchstart)': 'setTouching(true)',
        '(touchend)': 'setTouching(false)',
        '(touchcancel)': 'setTouching(false)',
        '(scroll)': 'onScroll()',
    },
})
export class AutoScrollOverflowDirective {
    /**
     * Off turns the directive into nothing at all — no classes, no inline
     * overflow, no timers. The frame binds its scroll mode to this, because
     * "the body is not the scroller" and "the body should auto-scroll" are
     * the same question asked twice.
     */
    readonly enabled = input(true, {
        alias: 'appAutoScrollOverflow',
        transform: booleanAttribute,
    });

    private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

    /**
     * `'y'` for a body or a description pane, `'x'` for a one-line label.
     * The default is read off which spelling the consumer used — HTML
     * attribute lookups are case-insensitive, so the template's
     * `appAutoScrollLine` is findable as the DOM's `appautoscrollline`.
     */
    readonly autoScrollAxis = input<AutoScrollAxis>(
        this.el.hasAttribute('appAutoScrollLine') ? 'x' : 'y',
    );

    /** Where the cycle is. Read by the spec; also useful from `?debug`. */
    readonly phase = signal<AutoScrollPhase>('idle');

    /** True while the content is genuinely bigger than the box. */
    readonly overflowing = signal(false);

    /** Edge fades: is there content behind us / ahead of us? */
    protected readonly moreStart = signal(false);
    protected readonly moreEnd = signal(false);

    private hovered = false;
    private touching = false;
    private focused = false;
    private manual = false;

    private frame = 0;
    /** Timestamp of the previous frame; 0 means "the next one is the first". */
    private lastTs = 0;
    /** Timestamp the current phase began; NaN until its first frame. */
    private phaseStart = Number.NaN;
    /** The offset WE last wrote, so a reader's scroll is distinguishable. */
    private expected = 0;
    private manualTimer: ReturnType<typeof setTimeout> | undefined;

    private readonly motion =
        typeof matchMedia === 'undefined'
            ? null
            : matchMedia('(prefers-reduced-motion: reduce)');

    constructor() {
        const onMotionChange = () => this.remeasure();
        this.motion?.addEventListener('change', onMotionChange);

        // A box changes size when the pane zoom does (ResizeObserver) and
        // changes CONTENT without changing size when its row is rebound to a
        // different Pokémon (MutationObserver) — a label is `flex: 1 1 auto`
        // in a fixed row, so the second case never resizes anything and a
        // resize-only watcher would keep the first item's measurement
        // forever.
        const resize =
            typeof ResizeObserver === 'undefined'
                ? null
                : new ResizeObserver(() => this.remeasure());
        const mutate =
            typeof MutationObserver === 'undefined'
                ? null
                : new MutationObserver(() => this.remeasure());

        afterNextRender(() => {
            resize?.observe(this.el);
            mutate?.observe(this.el, {
                characterData: true,
                childList: true,
                subtree: true,
            });
            this.remeasure();
        });

        // `enabled`/`axis` are bindings (the frame's scroll mode is a
        // signal), so the machine has to follow them rather than read them
        // once at construction.
        effect(() => {
            this.enabled();
            this.autoScrollAxis();
            untracked(() => this.remeasure());
        });

        inject(DestroyRef).onDestroy(() => {
            this.motion?.removeEventListener('change', onMotionChange);
            resize?.disconnect();
            mutate?.disconnect();
            clearTimeout(this.manualTimer);
            this.stop();
        });
    }

    /**
     * Re-read the box and start or stop the cycle to match. Called by the
     * observers above; public because jsdom has no layout engine, so the
     * spec stubs the geometry and rings this bell itself.
     */
    remeasure(): void {
        const limit = this.limit();
        const overflows = this.enabled() && limit > AUTO_SCROLL.overflowEpsilonPx;
        this.overflowing.set(overflows);
        this.updateEdges();

        if (!overflows || this.motion?.matches) {
            this.setPhase('idle');
            this.stop();
            return;
        }
        if (this.phase() === 'idle') this.setPhase('dwell-start');
        this.run();
    }

    // ─── The cycle ───

    private run(): void {
        if (this.frame || this.paused() || this.phase() === 'idle') return;
        this.lastTs = 0;
        this.frame = requestAnimationFrame(this.tick);
    }

    private stop(): void {
        if (!this.frame) return;
        cancelAnimationFrame(this.frame);
        this.frame = 0;
    }

    private readonly tick = (ts: number): void => {
        this.frame = 0;
        if (this.paused() || !this.enabled()) return;

        const limit = this.limit();
        if (limit <= AUTO_SCROLL.overflowEpsilonPx) {
            // The box grew, or the text shrank, between frames.
            this.overflowing.set(false);
            this.setPhase('idle');
            this.updateEdges();
            return;
        }

        const dt = this.lastTs === 0 ? 0 : Math.max(0, ts - this.lastTs);
        this.lastTs = ts;
        if (!Number.isFinite(this.phaseStart)) this.phaseStart = ts;
        const elapsed = ts - this.phaseStart;

        switch (this.phase()) {
            case 'dwell-start':
                if (elapsed >= AUTO_SCROLL.dwellMs) this.setPhase('scrolling');
                break;
            case 'scrolling': {
                const next = Math.min(
                    limit,
                    this.position() + (AUTO_SCROLL.speedPxPerSecond * dt) / 1000,
                );
                if (next >= limit - 0.5) {
                    // Land ON the end, not a frame's worth short of it: the
                    // last line has to be fully in the box during the dwell,
                    // and "close enough" here is a clipped final line.
                    this.write(limit);
                    this.setPhase('dwell-end');
                } else {
                    this.write(next);
                }
                break;
            }
            case 'dwell-end':
                if (elapsed >= AUTO_SCROLL.dwellMs) this.setPhase('resetting');
                break;
            case 'resetting': {
                const next = Math.max(
                    0,
                    this.position() - (AUTO_SCROLL.resetPxPerSecond * dt) / 1000,
                );
                this.write(next);
                if (next <= 0.5) {
                    this.write(0);
                    this.setPhase('dwell-start');
                }
                break;
            }
            case 'idle':
                this.setPhase('dwell-start');
                break;
        }

        this.updateEdges();
        this.frame = requestAnimationFrame(this.tick);
    };

    /** Entering a phase restarts its clock; the next frame stamps it. */
    private setPhase(phase: AutoScrollPhase): void {
        if (this.phase() === phase) return;
        this.phase.set(phase);
        this.phaseStart = Number.NaN;
    }

    // ─── Pausing ───

    private paused(): boolean {
        return this.hovered || this.touching || this.manual || this.focusWithin();
    }

    /**
     * Focus anywhere in the host's SUBTREE or above it. `focusin` covers the
     * subtree; the `closest` covers the ancestor case a row label lives in,
     * where the focused element is the button this label is inside. Wrapped
     * because `:focus-within` is a selector a non-browser matcher (jsdom's
     * nwsapi) may not know — an unknown pseudo throws rather than missing.
     */
    private focusWithin(): boolean {
        if (this.focused) return true;
        try {
            return this.el.closest(':focus-within') !== null;
        } catch {
            return false;
        }
    }

    protected setHovered(hovered: boolean): void {
        this.hovered = hovered;
        this.settle();
    }

    protected setFocused(focused: boolean): void {
        this.focused = focused;
        this.settle();
    }

    protected setTouching(touching: boolean): void {
        this.touching = touching;
        this.settle();
    }

    /** Freeze, or pick the current phase back up with a fresh dwell. */
    private settle(): void {
        if (this.paused()) {
            this.stop();
            return;
        }
        this.phaseStart = Number.NaN;
        this.run();
    }

    /**
     * A scroll we did not write is the reader taking over. Told apart by
     * position rather than by a "we are writing" flag: scroll events are
     * delivered after the fact, so a flag cleared on the same line as the
     * write is always already false by the time the event lands.
     */
    protected onScroll(): void {
        const pos = this.position();
        this.updateEdges();
        if (Math.abs(pos - this.expected) <= 1) return;

        this.expected = pos;
        this.manual = true;
        this.stop();
        clearTimeout(this.manualTimer);
        this.manualTimer = setTimeout(() => {
            this.manual = false;
            this.settle();
        }, AUTO_SCROLL.resumeAfterManualMs);
    }

    // ─── The box ───

    /** How far the content can travel: 0 when it fits. */
    private limit(): number {
        return this.autoScrollAxis() === 'y'
            ? this.el.scrollHeight - this.el.clientHeight
            : this.el.scrollWidth - this.el.clientWidth;
    }

    private position(): number {
        return this.autoScrollAxis() === 'y' ? this.el.scrollTop : this.el.scrollLeft;
    }

    private write(offset: number): void {
        if (this.autoScrollAxis() === 'y') this.el.scrollTop = offset;
        else this.el.scrollLeft = offset;
        // Read back rather than trusting the write: the browser clamps and
        // rounds, and `expected` only earns its keep if it is what the next
        // scroll event will actually report.
        this.expected = this.position();
    }

    private updateEdges(): void {
        const limit = this.limit();
        const live = this.enabled() && limit > AUTO_SCROLL.overflowEpsilonPx;
        const pos = this.position();
        this.moreStart.set(live && pos > AUTO_SCROLL.overflowEpsilonPx);
        this.moreEnd.set(live && pos < limit - AUTO_SCROLL.overflowEpsilonPx);
    }
}
