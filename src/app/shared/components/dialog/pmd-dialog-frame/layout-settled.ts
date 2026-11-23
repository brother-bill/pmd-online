import { DOCUMENT } from '@angular/common';
import { DestroyRef, afterRenderEffect, inject, untracked } from '@angular/core';
import { PmdDialogFrameMotion } from './frame-height-smoother';

/**
 * Calls `measure` again once the layout around the caller has SETTLED, for a
 * directive that windows a list against its own box (`PmdIconGridDirective`,
 * `PmdItemTileFitDirective`). Call it in the directive's injection context.
 *
 * A ResizeObserver is not enough for them on its own. Its callback reads the
 * live layout, and when the window changes size that layout is not yet the
 * one the page ends at: the HUD overlay republishes the UI scale from its own
 * ResizeObserver in the same frame, the media-query signals fold or unfold
 * rows on Angular's next render (the Trade Post's subtitle and search hint at
 * 800px or less), and the dialog frame snaps its held height in the `resize`
 * event and again after both (`FrameHeightSmoother`). A shelf counted in one
 * of those passing boxes kept that count: the Trade Post Market, opened at
 * 1920x1080 and shrunk to 1280x720, stayed at one row of tiles ("Page 1 / 2")
 * with a second row's worth of room under it, where a Market opened at
 * 1280x720 shows both rows (operator, 2026-11-23). So the directive measures
 * again:
 *
 * - whenever the enclosing dialog frame comes to rest at a height
 *   (`PmdDialogFrameMotion.settled`: a snap, the end of an ease, or a settle
 *   that found nothing to move), after the render that follows it;
 * - two animation frames after every `resize` of the window, inside a frame
 *   or not. A frame asked for inside the resize event runs in that same
 *   frame, before its ResizeObservers, so the second one is the first that
 *   sees the republished UI scale.
 *
 * `measure` must be idempotent and cheap: it reads the box and changes its
 * signals only when the count changed, which is what both directives do.
 */
export function remeasureWhenLayoutSettles(measure: () => void): void {
    const view = inject(DOCUMENT).defaultView;
    const motion = inject(PmdDialogFrameMotion, { optional: true });

    if (motion) {
        afterRenderEffect(() => {
            // Read for the dependency; the first run (count 0) is the first
            // render, which the caller measures already.
            if (motion.settled() === 0) return;
            untracked(measure);
        });
    }

    if (!view || typeof view.requestAnimationFrame !== 'function') return;
    let frames: number[] = [];
    const cancel = () => {
        if (typeof view.cancelAnimationFrame === 'function') {
            for (const id of frames) view.cancelAnimationFrame(id);
        }
        frames = [];
    };
    const onResize = () => {
        cancel();
        frames = [
            view.requestAnimationFrame(() => {
                frames = [
                    view.requestAnimationFrame(() => {
                        frames = [];
                        measure();
                    }),
                ];
            }),
        ];
    };
    view.addEventListener('resize', onResize);
    inject(DestroyRef).onDestroy(() => {
        cancel();
        view.removeEventListener('resize', onResize);
    });
}
