import type { EnvironmentProviders } from '@angular/core';
import { DestroyRef, inject, provideEnvironmentInitializer } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { BALANCE } from '../config/balance.config';
import { acceptsTypedText } from '../lib/input/typed-text';

/** The part of `VisualViewport` this reads: its pinch-zoom scale. */
export interface ZoomViewport {
    readonly scale: number;
}

/** Scale growth under this is rounding, not a zoom. */
const ZOOM_EPSILON = 0.01;

/**
 * Puts the page back at scale 1 when a text field the player tapped zoomed
 * it in (Discord #bugs, 2026-12-10, iPhone 16: the Report box and a Filter
 * field zoomed the game, and nothing but a new tab got it back, since the
 * canvas and its overlays block the pinch that would undo it).
 *
 * styles.scss floors every text field at 16px on a touch screen, which is
 * what stops iOS zooming in the first place. This is the second half, for a
 * field that zooms anyway: the scale is read when a text field takes focus,
 * and when it loses focus with the page zoomed further than that, the
 * viewport meta gets `maximum-scale=1` (WebKit snaps back to scale 1 when
 * the meta changes) and is put back after `BALANCE.focusZoomResetMs`.
 *
 * A zoom the player made before tapping the field is left alone, and the
 * meta never keeps the cap, so a deliberate pinch keeps working.
 *
 * Returns the uninstaller.
 */
export function installFocusZoomReset(
    doc: Document,
    viewport: ZoomViewport | null | undefined = doc.defaultView?.visualViewport,
    delayMs: number = BALANCE.focusZoomResetMs,
): () => void {
    const meta = doc.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (!viewport || !meta) return () => undefined;

    let scaleAtFocus = viewport.scale;
    let restoreTimer: ReturnType<typeof setTimeout> | undefined;
    let original = meta.content;

    const restore = () => {
        if (restoreTimer === undefined) return;
        clearTimeout(restoreTimer);
        restoreTimer = undefined;
        meta.content = original;
    };

    const onFocusIn = (event: FocusEvent) => {
        if (acceptsTypedText(event.target)) scaleAtFocus = viewport.scale;
    };

    const onFocusOut = (event: FocusEvent) => {
        if (!acceptsTypedText(event.target)) return;
        if (viewport.scale <= scaleAtFocus + ZOOM_EPSILON) return;
        if (restoreTimer !== undefined) return;
        original = meta.content;
        meta.content = `${original}, maximum-scale=1`;
        restoreTimer = setTimeout(restore, delayMs);
    };

    doc.addEventListener('focusin', onFocusIn);
    doc.addEventListener('focusout', onFocusOut);
    return () => {
        doc.removeEventListener('focusin', onFocusIn);
        doc.removeEventListener('focusout', onFocusOut);
        restore();
    };
}

/** `installFocusZoomReset` on the app's document, for the app's lifetime. */
export function provideFocusZoomReset(): EnvironmentProviders {
    return provideEnvironmentInitializer(() => {
        const uninstall = installFocusZoomReset(inject(DOCUMENT));
        inject(DestroyRef).onDestroy(uninstall);
    });
}
