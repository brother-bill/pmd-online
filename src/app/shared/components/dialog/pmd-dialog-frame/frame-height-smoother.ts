import { Injectable, signal } from '@angular/core';
import { DIALOG_RESIZE } from '../../../config/dialog-motion.config';
import { prefersReducedMotion } from '../../../lib/motion/reduced-motion';

/**
 * Whether the frame's height is still settling, handed down to the scroll
 * regions inside it the same way `PmdDialogFrameName` is: the frame PROVIDES
 * it, and a projected `appPmdDialogScroll` reaches it through the element
 * injector.
 *
 * A region reads it to hold its scrollbar still while the frame is between
 * heights. Content that arrives in a held frame overflows it for a moment,
 * by design, and a scrollbar that appeared for those 200ms would take its
 * 18px gutter out of the body, re-wrap every line in it and vanish again —
 * a flicker of its own, and precisely the kind being removed.
 */
@Injectable()
export class PmdDialogFrameMotion {
    readonly settling = signal(false);
    /**
     * Counts the times the frame came to REST at a height: a snap, the end
     * of an ease, or a settle that found nothing to move. A list that
     * windows itself against the frame's box (`PmdIconGridDirective`,
     * `PmdItemTileFitDirective`) re-measures on every count, so the window
     * it pages by is always counted in the box the frame ended up at, not
     * in one it passed through (see `remeasureWhenLayoutSettles`).
     */
    readonly settled = signal(0);
}

/**
 * Attributes whose change can change what the frame's content measures.
 * Deliberately not `style`: the scrollbar thumb, the auto-scroll and every
 * animated sprite write inline styles every frame, and each write would be a
 * forced layout here for nothing. A style-driven size change still reaches
 * the frame through the ResizeObserver on the elements it resizes.
 */
const WATCHED_ATTRIBUTES = ['class', 'hidden', 'open'];

/**
 * The frame's height, held while its content changes and then eased — once —
 * to wherever the content settled. See the "Height changes" section of
 * `PmdDialogFrameComponent`'s doc for the why; this is the how.
 *
 * ## The one rule: the frame always carries an explicit height
 *
 * A box sized by its content cannot be animated: `height: auto` does not
 * interpolate, and by the time anything can observe the new auto height the
 * browser has laid the box out at it and is about to paint it. So once it has
 * measured itself, the frame is never auto again. It carries an inline
 * `height` equal to what auto WOULD give it, and when content changes nothing
 * moves until this class re-measures and decides.
 *
 * "What auto would give it" is measured directly — the inline height is
 * lifted, the auto height read, and the held one put back, inside one task,
 * so nothing is ever painted in between. That is what makes it safe for every
 * kind of consumer at once: a dialog that styles its own fixed height, a
 * `size="full"` one, one with a `min-height` — the measurement runs through
 * their stylesheets like any layout would, and a fixed dialog simply always
 * measures the same and never moves.
 *
 * ## When it moves
 *
 * - Content changes (a DOM mutation in the frame, or a head / foot / body
 *   child changing size — a sprite decoding, a web font landing) mark the
 *   frame settling and start a quiet timer, `DIALOG_RESIZE.settleMs`.
 * - When the content has been quiet that long (or `maxWaitMs` after the
 *   burst began), the frame measures. Taller: ease up to it. Shorter: wait
 *   out `shrinkHoldMs` of quiet first — a short panel is usually one that has
 *   not loaded yet — then ease down.
 * - A change during the ease is not acted on mid-flight; the end of the ease
 *   measures again. Measuring means lifting the height, which cancels a
 *   running transition, so a mid-flight re-measure would snap.
 * - A viewport resize re-measures at once and SNAPS: the frame's caps are in
 *   dvh, and 180ms of lag behind a window being dragged reads as broken.
 *   It snaps AGAIN two animation frames later, because the first snap is
 *   measured inside the `resize` event, before anything else has answered
 *   the new size: the UI scale (`--ui-magnification`,
 *   `--ui-dialog-zoom-inv`) is republished by the HUD overlay's
 *   ResizeObserver later in that frame, and the media-query signals
 *   (`PmdPointerMediaService`) fold or unfold rows on Angular's next render.
 *   So the first snap is the new dvh over the OLD zoom: 1920x1080 shrunk to
 *   1280x720 measured 220.8 authored px for a frame that is 331.2 at both
 *   sizes, and a shelf windowed inside that held frame counted one row of
 *   tiles where two fit (operator, 2026-11-23, the Trade Post Market).
 * - `prefers-reduced-motion`: every rule above except the ease. The frame
 *   still holds and still waits, then changes in ONE step.
 *
 * Without a layout engine (jsdom) or before it is rendered, the frame
 * measures NaN and this class does nothing at all — which keeps every spec
 * that mounts a dialog exactly as it was.
 */
export class FrameHeightSmoother {
    /** The height the frame is held at, in its own CSS px; null = not holding. */
    private held: number | null = null;
    /** A height change is in flight (the ease). */
    private moving = false;
    /** Something changed that has not been measured yet. */
    private dirty = false;

    private quiet: ReturnType<typeof setTimeout> | undefined;
    private deadline: ReturnType<typeof setTimeout> | undefined;
    private motionEnd: ReturnType<typeof setTimeout> | undefined;
    /** The second snap after a viewport resize, two animation frames on. */
    private viewportFrames: number[] = [];

    private readonly view: Window | null;
    private readonly resize: ResizeObserver | null;
    private readonly mutate: MutationObserver | null;
    /** What the ResizeObserver is watching, and the height it last saw. */
    private readonly watched = new Map<Element, number | null>();

    private readonly settling: PmdDialogFrameMotion['settling'];
    private readonly settled: PmdDialogFrameMotion['settled'];

    constructor(
        private readonly host: HTMLElement,
        motion: PmdDialogFrameMotion,
    ) {
        this.settling = motion.settling;
        this.settled = motion.settled;
        this.view = host.ownerDocument.defaultView;
        this.resize =
            typeof ResizeObserver === 'undefined'
                ? null
                : new ResizeObserver(entries => this.onResize(entries));
        this.mutate =
            typeof MutationObserver === 'undefined'
                ? null
                : new MutationObserver(() => {
                      this.watchChildren();
                      this.changed();
                  });
    }

    /** Take the first measurement and start watching. Call once rendered. */
    start(): void {
        this.hold();
        this.watchChildren();
        this.mutate?.observe(this.host, {
            subtree: true,
            childList: true,
            characterData: true,
            attributes: true,
            attributeFilter: WATCHED_ATTRIBUTES,
        });
        this.view?.addEventListener('resize', this.onViewport);
    }

    destroy(): void {
        this.clearTimers();
        this.cancelViewportFrames();
        this.resize?.disconnect();
        this.mutate?.disconnect();
        this.view?.removeEventListener('resize', this.onViewport);
        this.watched.clear();
    }

    // ─── triggers ───

    /** Content changed: hold, and measure once it has been quiet. */
    private changed(): void {
        if (this.held === null) return;
        this.dirty = true;
        this.settling.set(true);
        // The end of the ease measures; see "When it moves".
        if (this.moving) return;
        this.schedule();
    }

    private schedule(): void {
        clearTimeout(this.quiet);
        this.quiet = setTimeout(() => this.settle(false), DIALOG_RESIZE.settleMs);
        this.deadline ??= setTimeout(() => this.settle(false), DIALOG_RESIZE.maxWaitMs);
    }

    /**
     * Heights only, and never an element's FIRST report: observing an element
     * delivers its current size at once, and a panel that just mounted has
     * already been reported by the MutationObserver that saw it arrive.
     */
    private onResize(entries: readonly ResizeObserverEntry[]): void {
        let moved = false;
        for (const entry of entries) {
            if (!this.watched.has(entry.target)) continue;
            const last = this.watched.get(entry.target);
            const height = entry.contentRect.height;
            this.watched.set(entry.target, height);
            if (last != null && Math.abs(last - height) > DIALOG_RESIZE.epsilonPx) moved = true;
        }
        if (moved) this.changed();
    }

    /**
     * The frame took another shape (a phone's filled screen to its own size,
     * or back): that is a new box, not new content, so it is measured at once
     * like a turned phone, never held at the old height and eased.
     */
    refit(): void {
        this.onViewport();
    }

    private readonly onViewport = (): void => {
        this.snapToViewport();
        // Again once the rest of the page has answered the new size (see
        // "When it moves"): a requestAnimationFrame asked for inside the
        // resize event runs in that same frame, BEFORE its ResizeObservers,
        // so the first frame is still too early and the second one is not.
        this.cancelViewportFrames();
        const view = this.view;
        if (!view || typeof view.requestAnimationFrame !== 'function') return;
        this.viewportFrames = [
            view.requestAnimationFrame(() => {
                this.viewportFrames = [
                    view.requestAnimationFrame(() => {
                        this.viewportFrames = [];
                        this.snapToViewport();
                    }),
                ];
            }),
        ];
    };

    /** Measure now and snap there, without a transition. */
    private snapToViewport(): void {
        if (this.held === null) {
            this.hold();
            this.rested();
            return;
        }
        this.clearTimers();
        this.moving = false;
        const natural = this.natural();
        if (Number.isFinite(natural)) this.moveTo(natural, false);
        else this.release();
    }

    private cancelViewportFrames(): void {
        const view = this.view;
        if (view && typeof view.cancelAnimationFrame === 'function') {
            for (const id of this.viewportFrames) view.cancelAnimationFrame(id);
        }
        this.viewportFrames = [];
    }

    /** The frame is at rest: tell whatever windows itself against its box. */
    private rested(): void {
        this.settled.update(count => count + 1);
    }

    // ─── decisions ───

    /** Measure, then grow now, shrink after the hold, or stand still. */
    private settle(afterHold: boolean): void {
        this.clearTimers();
        const natural = this.natural();
        if (!Number.isFinite(natural) || this.held === null) {
            this.release();
            return;
        }
        if (Math.abs(natural - this.held) <= DIALOG_RESIZE.epsilonPx) {
            this.dirty = false;
            this.settling.set(false);
            this.rested();
            return;
        }
        if (natural < this.held && !afterHold) {
            // Counted from the last change, like the quiet timer: a change
            // during the hold lands in `changed()`, which starts over.
            this.quiet = setTimeout(
                () => this.settle(true),
                DIALOG_RESIZE.shrinkHoldMs - DIALOG_RESIZE.settleMs,
            );
            return;
        }
        this.moveTo(natural, true);
    }

    private moveTo(height: number, animate: boolean): void {
        const ease = animate && !prefersReducedMotion();
        const style = this.host.style;
        style.transition = ease
            ? `height ${DIALOG_RESIZE.durationMs}ms ${DIALOG_RESIZE.easing}`
            : 'none';
        style.height = `${height}px`;
        this.held = height;
        this.dirty = false;
        if (!ease) {
            this.settling.set(false);
            this.rested();
            return;
        }
        this.moving = true;
        this.motionEnd = setTimeout(() => {
            this.moving = false;
            this.motionEnd = undefined;
            // Anything that changed during the ease — including the stretch
            // of a flex-grown child the ease itself resized — is measured
            // now, from rest.
            if (this.dirty) this.schedule();
            else {
                this.settling.set(false);
                this.rested();
            }
        }, DIALOG_RESIZE.durationMs);
    }

    /** First measurement: hold at exactly what auto gives, with no ease. */
    private hold(): void {
        const natural = this.natural();
        if (!Number.isFinite(natural)) return;
        this.held = natural;
        this.host.style.height = `${natural}px`;
    }

    /** Give the frame back to its stylesheet — it can no longer be measured. */
    private release(): void {
        this.clearTimers();
        this.held = null;
        this.moving = false;
        this.dirty = false;
        this.host.style.height = '';
        this.host.style.transition = '';
        this.settling.set(false);
        this.rested();
    }

    // ─── measurement ───

    /**
     * The border-box height the frame's stylesheet and content give it with
     * the inline height lifted — in the frame's OWN CSS px, which is what
     * `getComputedStyle` reports inside a zoomed pane and what an inline
     * height is read as, so the pane zoom never enters the arithmetic.
     * NaN when there is no layout to ask (jsdom, a detached or hidden frame).
     */
    private natural(): number {
        const host = this.host;
        if (!this.view || !host.isConnected || host.getClientRects().length === 0) return NaN;
        const style = host.style;
        const height = style.height;
        const transition = style.transition;
        style.transition = 'none';
        style.height = '';
        const natural = this.read();
        style.height = height;
        // Flushed with the held height back in place, so a transition set
        // next starts FROM it rather than from auto (which does not
        // interpolate, and would make the next ease a snap).
        this.read();
        style.transition = transition;
        return natural;
    }

    private read(): number {
        return parseFloat(this.view?.getComputedStyle(this.host).height ?? '');
    }

    /**
     * The elements whose size tracks the content even while the frame is
     * held: the two chrome regions (content-sized by construction) and the
     * body's direct children — the panels a tab switch swaps.
     */
    private watchChildren(): void {
        const resize = this.resize;
        if (!resize) return;
        const host = this.host;
        // The frame's own regions sit in its column (`.frame-column`, no box
        // of its own off a phone), never in a projected frame inside it.
        const column = host.querySelector(':scope > .frame-column-shell > .frame-column');
        const body = column?.querySelector(':scope > .frame-body-shell > .frame-body') ?? null;
        const next = new Set<Element>(
            [
                column?.querySelector(':scope > .frame-head') ?? null,
                column?.querySelector(':scope > .frame-foot') ?? null,
                ...(body ? Array.from(body.children) : []),
            ].filter((el): el is Element => el !== null),
        );
        for (const el of this.watched.keys()) {
            if (next.has(el)) continue;
            resize.unobserve(el);
            this.watched.delete(el);
        }
        for (const el of next) {
            if (this.watched.has(el)) continue;
            this.watched.set(el, null);
            resize.observe(el);
        }
    }

    private clearTimers(): void {
        clearTimeout(this.quiet);
        clearTimeout(this.deadline);
        clearTimeout(this.motionEnd);
        this.quiet = undefined;
        this.deadline = undefined;
        this.motionEnd = undefined;
    }
}
