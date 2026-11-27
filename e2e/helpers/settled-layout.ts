import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { boxesAgree, parseCssPixels } from '@pmd-app/shared/lib/rendering/proportional-rendering';
import { computeUiScaleVars } from '@pmd-app/shared/config/ui-scale.config';

// NOTE: page.evaluate callbacks serialize into the browser — everything they
// use is defined inside them, never in Node scope.

/** The layout facts a resize settles, in real CSS px. */
export const READ_LAYOUT = () => {
    const rect = (selector: string) => {
        const el = document.querySelector(selector);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { width: r.width, height: r.height };
    };
    const root = getComputedStyle(document.documentElement);
    const widget = document.querySelector('app-chat-widget');
    return {
        canvas: rect('#game-container canvas'),
        overlay: rect('.overlay-wrapper'),
        uiScale: root.getPropertyValue('--ui-scale'),
        uiMagnification: root.getPropertyValue('--ui-magnification'),
        chatFontPx: widget ? Number.parseFloat(getComputedStyle(widget).fontSize) : null,
    };
};

export type Layout = ReturnType<typeof READ_LAYOUT>;

/** How far a published property may sit from the model: float noise only. */
export const SCALE_TOLERANCE = 0.005;

/** Canvas vs design box: two measurement paths, one CSS px of rounding each. */
export const BOX_TOLERANCE_PX = 2;

/**
 * Wait until the page has published the model for the container it actually
 * has — after a boot or a resize, the ResizeObserver lands a frame or more
 * after the layout does — and hand back that settled layout.
 *
 * Settled includes the design box having followed the canvas. The model's
 * magnification alone cannot tell: from 1920x947 (a 2190-wide game) to
 * 2560x1440 it is the same number before and after, and for about a frame
 * the canvas is already 2560x1440 while the design box is still the old
 * game's 2920x1440 (nightly run 40990525072 measured exactly that frame).
 *
 * Anything measured after `page.setViewportSize` waits on this first: a
 * dialog's pane is zoomed by `--ui-magnification`, so until it is published
 * for the new window the pane is still the old window's size. Under load the
 * canvas can trail the window by several frames (Phaser resizes it on its
 * own step); gate-event-panel measured Enter at y 862 in a 720-high window
 * on that stale zoom (Build Site Images run 45897801567, four workers).
 */
export async function settledLayout(page: Page, viewport: { width: number }): Promise<Layout> {
    let layout = await page.evaluate(READ_LAYOUT);
    await expect
        .poll(
            async () => {
                layout = await page.evaluate(READ_LAYOUT);
                if (!layout.canvas || !layout.uiMagnification) return 'nothing published yet';
                if (Math.abs(layout.canvas.width - viewport.width) > BOX_TOLERANCE_PX) {
                    return `canvas still ${layout.canvas.width}px wide`;
                }
                if (!layout.overlay || !boxesAgree(layout.canvas, layout.overlay, BOX_TOLERANCE_PX)) {
                    return `design box ${JSON.stringify(layout.overlay)} has not followed canvas ${JSON.stringify(layout.canvas)}`;
                }
                const model = computeUiScaleVars(layout.canvas.width, layout.canvas.height);
                const expected = Number.parseFloat(model['--ui-magnification']);
                const published = parseCssPixels(layout.uiMagnification);
                return Math.abs(published - expected) / expected <= SCALE_TOLERANCE
                    ? 'settled'
                    : `--ui-magnification ${published}, model ${expected}`;
            },
            { message: 'the page never published the model for its container', timeout: 15_000 },
        )
        .toBe('settled');
    return layout;
}
