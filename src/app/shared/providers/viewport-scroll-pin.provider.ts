import type { EnvironmentProviders } from '@angular/core';
import { DestroyRef, inject, provideEnvironmentInitializer } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { BALANCE } from '../config/balance.config';
import { acceptsTypedText } from '../lib/input/typed-text';

/** The part of `VisualViewport` this reads. */
export interface PinViewport extends Pick<EventTarget, 'addEventListener' | 'removeEventListener'> {
    readonly height: number;
    readonly scale: number;
    readonly offsetTop: number;
    readonly offsetLeft: number;
}

/** The part of `Window` this reads and moves. */
export interface PinWindow extends Pick<EventTarget, 'addEventListener' | 'removeEventListener'> {
    readonly scrollX: number;
    readonly scrollY: number;
    scrollTo(x: number, y: number): void;
    readonly visualViewport?: PinViewport | null;
}

/** Scale growth under this is rounding, not a pinch. */
const ZOOM_EPSILON = 0.01;

/**
 * Holds the page at scroll 0 (in-game report, 2026-12-19, iPhone in Safari:
 * "Misclick chat, the whole screen messes up").
 *
 * The game is a fixed viewport, never a scrolling document (styles.scss puts
 * `overflow: hidden` on html and body, and every list scrolls in its own
 * box). iOS scrolls the page anyway to keep a focused text field above the
 * on-screen keyboard, and when the keyboard goes away it can leave the page
 * scrolled: the canvas, the touch deck and every fixed overlay sit shifted
 * up with a gap under them, and `overflow: hidden` means the player has no
 * way to scroll it back. A tap on the resting chat field opens the composer
 * with focus in it, so a misclick was enough.
 *
 * So the page goes back to 0 whenever it moved, except while a text field
 * has focus with the keyboard up (iOS is holding the field in view then, and
 * pinning would put it under the keyboard): on a page scroll, on a visual
 * viewport resize or scroll (the keyboard closing), and once more
 * `BALANCE.viewportScrollPin.settleMs` after a text field lets go, when the
 * keyboard's closing animation has ended. A pinch zoom is left alone: that
 * is the player's, or `provideFocusZoomReset`'s.
 *
 * Returns the uninstaller.
 */
export function installViewportScrollPin(
    doc: Document,
    win: PinWindow | null | undefined = doc.defaultView,
    tuning: { readonly settleMs: number; readonly keyboardMinPx: number } = BALANCE.viewportScrollPin,
): () => void {
    if (!win) return () => undefined;
    const viewport = win.visualViewport ?? null;
    let settleTimer: ReturnType<typeof setTimeout> | undefined;

    /** A soft keyboard (or a select's picker) covers part of the page. */
    const keyboardUp = (): boolean => {
        // Without a visual viewport there is no telling, so a focused field
        // is taken to have one up: leaving a scroll beats hiding the field.
        if (!viewport) return true;
        return viewport.height < doc.documentElement.clientHeight - tuning.keyboardMinPx;
    };

    const pin = (): void => {
        if (viewport && viewport.scale > 1 + ZOOM_EPSILON) return;
        if (acceptsTypedText(doc.activeElement) && keyboardUp()) return;
        const moved =
            win.scrollX !== 0 ||
            win.scrollY !== 0 ||
            (viewport !== null && (viewport.offsetTop !== 0 || viewport.offsetLeft !== 0));
        if (moved) win.scrollTo(0, 0);
    };

    const onFocusOut = (event: Event): void => {
        if (!acceptsTypedText(event.target)) return;
        clearTimeout(settleTimer);
        settleTimer = setTimeout(() => {
            settleTimer = undefined;
            pin();
        }, tuning.settleMs);
    };

    const passive: AddEventListenerOptions = { passive: true };
    win.addEventListener('scroll', pin, passive);
    viewport?.addEventListener('resize', pin, passive);
    viewport?.addEventListener('scroll', pin, passive);
    doc.addEventListener('focusout', onFocusOut);
    return () => {
        win.removeEventListener('scroll', pin, passive);
        viewport?.removeEventListener('resize', pin, passive);
        viewport?.removeEventListener('scroll', pin, passive);
        doc.removeEventListener('focusout', onFocusOut);
        clearTimeout(settleTimer);
        settleTimer = undefined;
    };
}

/** `installViewportScrollPin` on the app's window, for the app's lifetime. */
export function provideViewportScrollPin(): EnvironmentProviders {
    return provideEnvironmentInitializer(() => {
        const uninstall = installViewportScrollPin(inject(DOCUMENT));
        inject(DestroyRef).onDestroy(uninstall);
    });
}
