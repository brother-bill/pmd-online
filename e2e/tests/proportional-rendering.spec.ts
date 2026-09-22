import { test, expect } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import {
    boxesAgree,
    isProportional,
    parseCssPixels,
    type Box,
} from '@pmd-app/shared/lib/rendering/proportional-rendering';
import {
    MAX_UI_MAGNIFICATION,
    computeUiScaleVars,
} from '@pmd-app/shared/config/ui-scale.config';
import { APP_URL } from '../helpers/app-url';

/**
 * Proportional-rendering probe (epic: "the game renders equivalently at any
 * resolution"). Loads the game at 720p/1080p/1440p/4K and asserts that the
 * canvas box and the HUD design box scale linearly with viewport width, that
 * the two agree with each other at every size, and that --ui-scale,
 * --ui-magnification and two representative rendered labels do the piecewise
 * thing the magnification model now asks of them.
 *
 * ## Why the UI half is piecewise (2026-09-21, re-tuned 2026-09-22)
 *
 * It used to be linear all the way up, and it is linear no longer
 * (shared/config/ui-scale.config.ts — read `UI_OVERSIZE_TRACKING`'s doc
 * before touching the split below). The report that broke the linear
 * version:
 *
 * > "On my 1440p max width screen, I can only see 2 list items. I feel like
 * > font scaling is too large once reaching a lot of height."
 *
 * Linear magnification IS "the same UI, bigger" — the same rows, the same
 * columns, the same everything, on a monitor bought for more of it. The
 * first fix pinned magnification at the authored size above the design
 * canvas, and drew the opposite report a day later ("too small at 1440p"):
 * pinned means a monitor 33% wider than the canvas gets 0% more text.
 *
 * So above the design size the surplus is now SPLIT — magnification keeps
 * growing, sublinearly, and the design box grows for the rest. That is what
 * the two-sided check below asserts: growth strictly greater than 1 and
 * strictly less than the viewport's own ratio, at every sample above 1920.
 * The epic's claim is intact: what renders equivalently at any resolution is
 * the GAME, and the canvas is deliberately still uncapped and still asserted
 * linear — Phaser FIT-upscales its internal 1920x1080 render, and the
 * `max-width: 1920px` this spec was written to catch is still a bug.
 *
 * This spec HAS now been run (2026-09-11). Its first real execution found a
 * genuine defect — `line-height: normal` re-rounding to whole device pixels
 * at each distinct used font size inside a `zoom`ed CDK pane, so the dialog
 * label's height went 22/33/46/68 against viewport widths
 * 1280/1920/2560/3840 instead of 22/33/44/66. The fix is an explicit line
 * box on the dialog-heading idiom (`UI_FONT_LINE_HEIGHT`, applied to
 * `h2.title` in styles.scss); the derivation, and why it is deliberately not
 * pane-wide, are in that constant's doc comment
 * (shared/config/ui-scale.config.ts). Every quantity below now measures at a
 * 0.0000% spread.
 *
 * Fleet agent jobs are otherwise exempt from the e2e step
 * (guidelines/PROJECT.md, Definition of Done step 5) — e2e runs in CI at
 * deploy time instead. Run it by hand with:
 *
 *   cd apps/pmd-online/e2e && npx playwright test proportional-rendering.spec.ts
 *
 * The ratio/tolerance math and the box-agreement check are pulled out into
 * ../../src/app/shared/lib/rendering/proportional-rendering.ts, which DOES
 * have vitest coverage (`pnpm run test`) — including a test that replays the
 * exact numbers phaser-game.component.scss's canvas cap would produce.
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
 * rendered label heights). It was originally a reasoned upper bound; there
 * is now a real noise sample, and it says every quantity here lands at a
 * **0.0000%** spread — canvas box, HUD design box, both label heights. The
 * device-pixel snapping the 2% was reserved for turned out not to be noise
 * at all but the bug this spec found (see the header), and once a length is
 * expressed as a ratio rather than re-derived from rounded font metrics,
 * nothing in this measurement rounds.
 *
 * So 2% is now known-generous rather than merely plausible. It is left where
 * it is: one machine's run is not enough evidence to tighten a guard that
 * also has to hold on CI hardware with different text rasterization, and 2%
 * is still far below the >40% ratio collapse the 1920x1080 canvas cap
 * produces between the 1280 and 3840 samples (see the isProportional
 * canvas-width assertion below) and below the 4.5% the line-box bug
 * produced. Anything that moves these off 0% is worth reading, not
 * absorbing.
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
    await page.goto(APP_URL, { waitUntil: 'load' });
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
        const hudLabel = page.getByRole('option', { name: /^play$/i });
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

        // Measure the SETTLED dialog. `pmd-dialog-in` (styles.scss) animates
        // the container `transform: scale(0.96 -> 1)` over 140ms, and
        // toBeVisible() resolves the moment the frame has a box — i.e. part
        // way through it, at a different point at each viewport (the four
        // samples landed on 0.960-0.9998 of final size). That is a transient
        // of the measurement, not of the layout, and it moves a measured
        // height by up to 4% on its own. Awaiting the container's own
        // animations (not document.getAnimations(), which includes the
        // page's indefinite ones and never settles) removes it without
        // touching what is being asserted.
        await page.evaluate(async () => {
            const container = document.querySelector('cdk-dialog-container');
            if (!container) return;
            await Promise.all(
                container.getAnimations().map(animation => animation.finished.catch(() => undefined)),
            );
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
    test('canvas and HUD box track viewport width; UI magnification tracks it up to the ceiling', async ({
        browser,
    }) => {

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

        // --ui-scale / --ui-magnification, and the two representative labels
        // they size: one HUD (main menu "Play" option, inside
        // .overlay-wrapper), one dialog (Kecleon Shop's title, inside a CDK
        // pane scaled by --ui-magnification).
        //
        // These four are piecewise, so "proportional to viewport width" is
        // only half of what they do and the halves are asserted separately
        // (see the header). Up to the design size they track the container;
        // above it UI_OVERSIZE_TRACKING splits the surplus between them and
        // the design box, so they keep GROWING but SUBLINEARLY.
        const below = samples.filter(s => s.viewportWidth < 1920);
        const atOrAbove = samples.filter(s => s.viewportWidth >= 1920);
        expect(below.length, 'need a sub-design-size sample').toBeGreaterThan(0);
        expect(atOrAbove.length, 'need samples at and above the design size').toBeGreaterThan(1);

        // Below the ceiling: the container decides, exactly as before. With
        // one sub-1920 sample in VIEWPORTS this is the 720p:1080p pair.
        const trackingScales = [...below, atOrAbove[0]];
        const trackingWidths = trackingScales.map(s => s.viewportWidth);
        for (const [quantity, read] of [
            ['--ui-scale', (s: Sample) => s.uiScale],
            ['--ui-magnification', (s: Sample) => s.uiMagnification],
        ] as const) {
            const values = trackingScales.map(read);
            expect(
                isProportional(values, trackingWidths, SCALE_TOLERANCE),
                describe(`${quantity} (up to the design size)`, values),
            ).toBe(true);
        }
        const trackingLabels = trackingScales.map(s => s.hudLabelHeight);
        expect(
            isProportional(trackingLabels, trackingWidths, RATIO_TOLERANCE),
            describe('HUD label height (up to the design size)', trackingLabels),
        ).toBe(true);

        // Everywhere: the published properties are what the ONE model says
        // for the container that was actually measured. Asserted against
        // computeUiScaleVars() rather than against a curve restated here, so
        // this cannot drift from the model the unit spec locks — what it adds
        // is that the browser really received it, through a ResizeObserver on
        // a real 16:9 container. (The canvas box is that container: the
        // boxesAgree check below is what earns the right to use it.)
        for (const sample of samples) {
            const expected = Number.parseFloat(
                computeUiScaleVars(sample.canvas.width, sample.canvas.height)[
                    '--ui-magnification'
                ],
            );
            expect(
                Math.abs(sample.uiMagnification - expected) / expected,
                `${sample.label}: --ui-magnification is ${sample.uiMagnification}, the model says ${expected}`,
            ).toBeLessThanOrEqual(SCALE_TOLERANCE);
        }

        // Above the design size: still growing, and still sublinear. Both
        // halves matter and each one alone is a shipped bug — pinned is "too
        // small at 1440p" (2026-09-22), linear is "I can only see 2 list
        // items" (2026-09-21).
        for (const [quantity, read] of [
            ['--ui-magnification', (s: Sample) => s.uiMagnification],
            ['HUD label height', (s: Sample) => s.hudLabelHeight],
            ['dialog label height', (s: Sample) => s.dialogLabelHeight],
        ] as const) {
            const first = atOrAbove[0];
            for (const sample of atOrAbove.slice(1)) {
                const grew = read(sample) / read(first);
                const widened = sample.viewportWidth / first.viewportWidth;
                const context =
                    `${quantity} ${first.label}=${read(first)} -> ${sample.label}=${read(sample)} ` +
                    `(x${grew.toFixed(3)} against a x${widened.toFixed(3)} viewport)`;
                expect(grew, `${quantity} stopped growing past the design size: ${context}`)
                    .toBeGreaterThan(1 + RATIO_TOLERANCE);
                expect(grew, `${quantity} grew linearly past the design size: ${context}`)
                    .toBeLessThan(widened * (1 - RATIO_TOLERANCE));
            }
        }
        // ...and the ceiling is a backstop nothing here should be near: 4K
        // is the widest sample and it must still be under it.
        for (const sample of atOrAbove) {
            expect(sample.uiMagnification, `${sample.label} hit the ceiling`).toBeLessThan(
                MAX_UI_MAGNIFICATION,
            );
        }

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
