import { test, expect } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import {
    boxesAgree,
    isProportional,
    parseCssPixels,
    type Box,
} from '@pmd-app/shared/lib/rendering/proportional-rendering';

/**
 * Proportional-rendering probe (epic: "the game renders equivalently at any
 * resolution"). Loads the game at 720p/1080p/1440p/4K and asserts that the
 * canvas box, the HUD design box, --ui-scale, --ui-magnification, and two
 * representative rendered labels all scale linearly with viewport width —
 * and that the canvas and HUD design boxes agree with each other at every
 * size.
 *
 * *** THIS SPEC HAS NEVER BEEN RUN. ***
 * Fleet agent jobs are exempt from the e2e step (guidelines/PROJECT.md,
 * Definition of Done step 5) — e2e runs in CI at deploy time instead. Run it
 * by hand with:
 *
 *   cd apps/pmd-online/e2e && npx playwright test proportional-rendering.spec.ts
 *
 * The ratio/tolerance math and the box-agreement check are pulled out into
 * ../../src/app/shared/lib/rendering/proportional-rendering.ts, which DOES
 * have vitest coverage (`pnpm run test`) — including a test that replays the
 * exact numbers phaser-game.component.scss's canvas cap would produce, so
 * that logic is verified even though this spec itself is not.
 *
 * Rather than driving the UI by clicking through it, this reaches a
 * dialog-open state through window.__pmdTestApi (openHubStation), matching
 * hub.spec.ts's approach — no CDN-hosted game assets needed, so the probe
 * stays deterministic (no dungeon/hub Phaser scene load).
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

const VIEWPORTS = [
    { label: '720p', width: 1280, height: 720 },
    { label: '1080p', width: 1920, height: 1080 },
    { label: '1440p', width: 2560, height: 1440 },
    { label: '4K', width: 3840, height: 2160 },
] as const;

/**
 * Ratio tolerance for anything measured through real CSS layout (box sizes,
 * rendered label heights): a reasoned upper bound, not a measured one — this
 * spec has never executed in a browser (see header comment), so there is no
 * real noise sample to pick a number from. Text metrics and the CDK dialog
 * pane's `zoom` property can snap to the device pixel grid, which on a
 * few-dozen-px label is a low single-digit percent effect; 2% covers that
 * with room to spare while staying far below the >40% ratio collapse the
 * 1920x1080 canvas cap produces between the 1280 and 3840 samples (see the
 * isProportional canvas-width assertion below). If a real run shows this is
 * too loose (or too tight), correct it there — don't trust this figure
 * blindly.
 */
const RATIO_TOLERANCE = 0.02;

/**
 * --ui-scale and --ui-magnification are plain JS division
 * (ResizeObserver contentRect.width / 1920 — see computeUiScaleVars in
 * src/app/shared/config/ui-scale.config.ts, which also unit-tests their
 * parity), not CSS layout, so they should be exact to float precision. Tighter than
 * RATIO_TOLERANCE on purpose: a real proportionality break here would be a
 * logic bug, not sub-pixel noise, and this tolerance should not hide one.
 */
const SCALE_TOLERANCE = 0.005;

/**
 * Absolute-pixel tolerance for the canvas-vs-HUD-box agreement check. The
 * two boxes come from independent measurement paths — Phaser's own
 * container-size read vs. the ResizeObserver's contentRect — which can
 * differ by a rounding step to the nearest CSS pixel. 2px covers that; the
 * 1920x1080 cap this check exists to catch produces a gap of 640-1920px at
 * 1440p/4K (see the boxesAgree assertion below), so there is no realistic
 * overlap between "rounding noise" and "the bug."
 */
const BOX_AGREEMENT_TOLERANCE_PX = 2;

interface Sample {
    label: string;
    viewportWidth: number;
    canvas: Box;
    hudDesignBox: Box;
    uiScale: number;
    uiMagnification: number;
    hudLabelHeight: number;
    dialogLabelHeight: number;
}

async function waitForTestApi(page: Page): Promise<void> {
    // waitUntil: 'load', never 'networkidle' — Trystero keeps P2P/WebSocket
    // connections open indefinitely, so 'networkidle' never resolves here.
    await page.goto('/', { waitUntil: 'load' });
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15_000 });
}

/**
 * Boots the game in a fresh, isolated context at `width`x`height`, reaches a
 * hub-station dialog through the test API, and reads every quantity this
 * probe cares about. A fresh context per size (rather than
 * `page.setViewportSize` on one shared page) avoids carrying over the
 * previous size's --ui-scale/dialog state into the next measurement.
 */
async function measureAtSize(
    browser: Browser,
    width: number,
    height: number,
    label: string,
): Promise<Sample> {
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    try {
        await waitForTestApi(page);

        // The main menu overlay is up as soon as the app boots — no quiz,
        // roster, or CDN-hosted sprite/tileset assets required, which keeps
        // this deterministic. It renders inside .overlay-wrapper, the same
        // design-scaled box the real HUD (status panel, hub menu, ...) uses,
        // so "Play" is a faithful stand-in for "a representative HUD label."
        const hudLabel = page.getByRole('option', { name: /^play/i });
        await expect(hudLabel, `${label}: main menu never appeared`).toBeVisible({
            timeout: 15_000,
        });

        // base-ui-overlay.component.ts sets --ui-scale/--ui-box-w/-h from a
        // ResizeObserver callback that fires asynchronously after
        // ngAfterViewInit — wait for it to have actually run once, rather
        // than assuming it landed before "Play" became visible.
        await page.waitForFunction(
            () => getComputedStyle(document.documentElement).getPropertyValue('--ui-scale') !== '',
            { timeout: 15_000 },
        );

        const boxes = await page.evaluate(() => {
            const canvas = document.querySelector('#game-container canvas');
            const overlay = document.querySelector('.overlay-wrapper');
            if (!canvas || !overlay) return null;
            const canvasRect = canvas.getBoundingClientRect();
            const overlayRect = overlay.getBoundingClientRect();
            const root = getComputedStyle(document.documentElement);
            return {
                canvas: { width: canvasRect.width, height: canvasRect.height },
                hudDesignBox: { width: overlayRect.width, height: overlayRect.height },
                uiScale: root.getPropertyValue('--ui-scale'),
                uiMagnification: root.getPropertyValue('--ui-magnification'),
            };
        });
        if (!boxes) throw new Error(`${label}: #game-container canvas or .overlay-wrapper missing`);

        const hudLabelHeight = await hudLabel.evaluate(el => el.getBoundingClientRect().height);

        // Reach a dialog-open state through the test API (doc 11 §1 hook),
        // same approach as hub.spec.ts — no walk-up, no click-through.
        await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('shop'));
        const dialogTitle = page.getByRole('dialog', { name: 'Kecleon Shop' }).locator('.title');
        await expect(dialogTitle, `${label}: shop dialog title never rendered`).toBeVisible({
            timeout: 15_000,
        });
        const dialogLabelHeight = await dialogTitle.evaluate(el => el.getBoundingClientRect().height);

        return {
            label,
            viewportWidth: width,
            canvas: boxes.canvas,
            hudDesignBox: boxes.hudDesignBox,
            uiScale: parseCssPixels(boxes.uiScale),
            uiMagnification: parseCssPixels(boxes.uiMagnification),
            hudLabelHeight,
            dialogLabelHeight,
        };
    } finally {
        await context.close();
    }
}

test.describe('proportional rendering across resolutions', () => {
    test('canvas, HUD scale, and representative labels stay proportional to viewport width', async ({
        browser,
    }) => {
        test.setTimeout(120_000);

        const samples: Sample[] = [];
        for (const vp of VIEWPORTS) {
            samples.push(await measureAtSize(browser, vp.width, vp.height, vp.label));
        }

        const widths = samples.map(s => s.viewportWidth);
        const describe = (quantity: string, values: number[]) =>
            `${quantity} did not scale proportionally with viewport width.\n` +
            samples.map((s, i) => `  ${s.label} (${s.viewportWidth}px): ${values[i]}`).join('\n');

        // Canvas box. phaser-game.component.scss's `#game-container canvas`
        // rule once read `max-width: 1920px; max-height: 1080px;` — pinning
        // the canvas to a fixed size while the HUD (below) kept scaling with
        // the viewport. If that pair of lines is reinstated, canvas.width
        // stops growing past 1920 at 1440p/4K while viewportWidth keeps
        // growing, and this fails directly.
        const canvasWidths = samples.map(s => s.canvas.width);
        const canvasHeights = samples.map(s => s.canvas.height);
        expect(isProportional(canvasWidths, widths, RATIO_TOLERANCE), describe('canvas width', canvasWidths)).toBe(
            true,
        );
        expect(
            isProportional(canvasHeights, widths, RATIO_TOLERANCE),
            describe('canvas height', canvasHeights),
        ).toBe(true);

        // HUD design box (.overlay-wrapper, sized from --ui-box-w/h).
        const hudWidths = samples.map(s => s.hudDesignBox.width);
        const hudHeights = samples.map(s => s.hudDesignBox.height);
        expect(isProportional(hudWidths, widths, RATIO_TOLERANCE), describe('HUD design box width', hudWidths)).toBe(
            true,
        );
        expect(
            isProportional(hudHeights, widths, RATIO_TOLERANCE),
            describe('HUD design box height', hudHeights),
        ).toBe(true);

        // --ui-scale / --ui-magnification: see SCALE_TOLERANCE for why this is
        // tighter than the CSS-layout-derived checks above.
        const scales = samples.map(s => s.uiScale);
        const zooms = samples.map(s => s.uiMagnification);
        expect(isProportional(scales, widths, SCALE_TOLERANCE), describe('--ui-scale', scales)).toBe(true);
        expect(isProportional(zooms, widths, SCALE_TOLERANCE), describe('--ui-magnification', zooms)).toBe(true);

        // Representative labels: one HUD (main menu "Play" option, inside
        // .overlay-wrapper), one dialog (Kecleon Shop's title, inside a CDK
        // pane scaled by --ui-magnification).
        const hudLabelHeights = samples.map(s => s.hudLabelHeight);
        const dialogLabelHeights = samples.map(s => s.dialogLabelHeight);
        expect(
            isProportional(hudLabelHeights, widths, RATIO_TOLERANCE),
            describe('HUD label height', hudLabelHeights),
        ).toBe(true);
        expect(
            isProportional(dialogLabelHeights, widths, RATIO_TOLERANCE),
            describe('dialog label height', dialogLabelHeights),
        ).toBe(true);

        // Canvas and HUD design box must agree at every size — this is the
        // direct symptom of the 1920x1080 cap: the canvas box stays pinned
        // while the HUD design box keeps filling the (already-16:9)
        // container, so the two diverge by hundreds to low-thousands of px
        // at 1440p/4K.
        for (const s of samples) {
            expect(
                boxesAgree(s.canvas, s.hudDesignBox, BOX_AGREEMENT_TOLERANCE_PX),
                `${s.label}: canvas ${JSON.stringify(s.canvas)} vs HUD design box ${JSON.stringify(
                    s.hudDesignBox,
                )}`,
            ).toBe(true);
        }
    });
});
