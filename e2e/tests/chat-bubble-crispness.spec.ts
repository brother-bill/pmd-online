import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Chat bubbles: crisp, and there at all when you are alone (W7a).
 *
 * The owner's 2026-09-15 playtest, in full: *"The chat bubbles I am seeing are
 * a little blurry. And also, you should be able to create chat bubbles even if
 * you are alone and not in a party. Team Talk can just include talking to
 * yourself. Makes the world feel more lively when playing alone."*
 *
 * Both halves are one probe because they are one act: stand in the square with
 * nobody, type a line, and look at what floats over your Pokemon.
 *
 * **What "crisp" is measured as.** Canvas text has no computed style to read,
 * so the measurement comes through `__pmdTestApi.chatBubbles()`, which reports
 * each live bubble's raster numbers. The invariant is
 * `rasterGlyphPx === canvasGlyphPx`: 16 × the Text's `resolution` (the texels
 * the glyph box occupies in the text texture) against `sizeWorldPx × zoom`
 * (the pixels it covers on the game's fixed 1920x1080 backing store). Equal
 * means one texel per canvas pixel, which with `pixelArt: true`'s NEAREST
 * filtering is the difference between a pixel-exact glyph and one with rows
 * dropped. Note there is NO `devicePixelRatio` term — Phaser's ScaleManager
 * never reads it, and multiplying by it is what the old callers did wrong;
 * `worldTextRaster()` in `shared/lib/canvas-text/canvas-text.ts` has the
 * argument, and `canvas-text.spec.ts` pins the arithmetic.
 *
 * **Every send closes the composer (#201, 2026-09-21)**, so the panel is not
 * somewhere this file can stand between assertions: the tail used to click
 * `.chat-panel summary` after the last send and went red the day that landed.
 * `openComposer` / `sayOutLoud` below carry the rest of the rule.
 *
 * **Why both zoom 3 and zoom 4.** The square rasterises at its own camera
 * zoom, and a district runs at 3 while the square runs at 4 — 3 is the case
 * the old `Math.round(zoom × 0.5 × dpr)` got wrong (1.5 rounded to 2, so
 * NEAREST threw away every fourth texel row). `tuneCamera` drives the square's
 * camera to each so both are measured against a real rendered bubble rather
 * than a second map's loading time.
 *
 * Canvas + CDN test (the square has to actually load), so it skips itself
 * when the asset host is unreachable, like dungeon-run.spec.ts. Fleet agent
 * jobs are exempt from the e2e SUITE (guidelines/PROJECT.md); this file is
 * the one probe W7a asks to be run by hand:
 *
 *   cd apps/pmd-online/e2e && npx playwright test chat-bubble-crispness.spec.ts
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** 1:1 with the game's own backing store, so a screenshot is not resampled. */
const VIEWPORT = { width: 1920, height: 1080 };

/** The square's own zoom, and the districts'. */
const ZOOMS = [4, 3] as const;

/** Where the hub hangs a bubble: the ghost name-label line, `sprite.y - 26`. */
const BUBBLE_Y_OFFSET = 26;

interface BubbleMetrics {
    zoom: number;
    resolution: number;
    textWorldPx: number;
    rasterGlyphPx: number;
    canvasGlyphPx: number;
    boxW: number;
    boxH: number;
    nineSlice: boolean;
    x: number;
    y: number;
}

interface BubbleReadout {
    speakerId: string;
    text: string;
    metrics: BubbleMetrics | null;
}

async function waitForTestApi(page: Page): Promise<void> {
    // waitUntil: 'load', never 'networkidle' — Trystero keeps P2P/WebSocket
    // connections open indefinitely, so 'networkidle' never resolves here.
    await page.goto(APP_URL, { waitUntil: 'load' });
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15_000 });
}

async function assetsReachable(page: Page): Promise<boolean> {
    return page.evaluate(async () => {
        try {
            const url = (window as any).__pmdTestApi.assetUrl('feature/hub-world/5327.png');
            const res = await fetch(url, { method: 'HEAD' });
            return res.ok;
        } catch {
            return false;
        }
    });
}

async function enterSquare(page: Page): Promise<void> {
    await waitForTestApi(page);
    await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));
    // Hub ENTRY cutscenes own the input while they run and would eat the
    // keyboard shortcuts under test; spend them first (hub-station-reach's
    // approach).
    await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('square.pond'));
    await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('act1.awakening'));

    await page.getByRole('option', { name: /^play$/i }).click();
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
        { timeout: 90_000 },
    );
    // The square's setup is long and asynchronous and the bubble manager is
    // built near the END of it — `chatBubbleCount()` reads null until then,
    // and the scene's CHAT_BUBBLE handler drops anything sent before it
    // exists. Waiting for the manager rather than for a timeout is the
    // difference between this probe testing the bubble and testing the
    // machine's speed.
    await expect
        .poll(() => page.evaluate(() => (window as any).__pmdTestApi.chatBubbleCount()), {
            message: 'the square never built its bubble layer',
            timeout: 60_000,
        })
        .not.toBeNull();
}

/**
 * Open the composer the way a player does, and wait for the FIELD rather
 * than for the panel.
 *
 * In the square the two are the same element tree — `@if (!panelOpen())`
 * renders the pill INSTEAD of `.chat-panel` — so there is nothing here to
 * poll for a half-open panel. What there is, is the reverse of the rule
 * below: `openPanel()` is what mounts `.talk-input` at all.
 */
async function openComposer(page: Page): Promise<void> {
    if (await page.locator('.chat-panel').isVisible()) return;
    await page.keyboard.press('y');
    await expect(page.locator('.chat-panel'), 'Y opens the composer').toBeVisible();
}

/**
 * Type a line into the widget's Team Talk field the way a player does — and
 * leave the composer CLOSED behind it, which is what sending now does.
 *
 * Owner, 2026-09-21 (#201): "once you send the input, it should close the
 * text input and go back to the very transparent background view." So the
 * panel is not a place a probe can stand: every send takes it down, and the
 * caller re-opens it (`openComposer`) for anything it wants to read out of
 * the DOM afterwards. The close itself is asserted in the test body, AFTER
 * the bubble read — see `readBubbles` for why nothing goes in front of that.
 */
async function sayOutLoud(page: Page, line: string): Promise<void> {
    await openComposer(page);
    const input = page.locator('.talk-input');
    await expect(input, 'solo Team Talk must be a real field (W7a)').toBeEnabled();
    await input.fill(line);
    await input.press('Enter');
}

/**
 * Read the live bubbles FIRST and on a tight interval: a bubble is
 * deliberately short-lived (`chatBubbleMinMs` 2500 + 40ms/char) and it expires
 * on the SCENE's clock. Put any other assertion in front of it — even one
 * auto-retrying DOM check — and the measurement becomes a race that loses on a
 * busy box, which is how chat-widget-scale.spec first ran red.
 */
async function readBubbles(page: Page): Promise<BubbleReadout[]> {
    let latest: BubbleReadout[] = [];
    await expect
        .poll(
            async () => {
                latest = await page.evaluate(
                    () => (window as any).__pmdTestApi.chatBubbles() as BubbleReadout[],
                );
                return latest.length;
            },
            {
                message: 'a solo line must bubble over your own Pokemon',
                intervals: [50, 50, 100, 100, 250],
                timeout: 5_000,
            },
        )
        .toBeGreaterThan(0);
    return latest;
}

test.describe('chat bubbles — alone in the square, and crisp', () => {
    test('a solo line floats over your Pokemon, pixel-exact at zoom 4 and 3', async ({
        page,
    }) => {
        test.setTimeout(240_000);
        await page.setViewportSize(VIEWPORT);
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'asset CDN unreachable — canvas test skipped');
        await enterSquare(page);

        // No party anywhere in this test: `isActive()` is false the whole way
        // through, which is the point of it (doc 23 §7, owner 2026-09-15).
        expect(
            await page.evaluate(() => (window as any).__pmdTestApi.chatLog().length),
            'a fresh session starts with an empty log',
        ).toBe(0);

        const measured: Record<number, BubbleMetrics> = {};
        for (const zoom of ZOOMS) {
            // The square rasterises bubbles at its CAMERA's zoom, so driving
            // the camera is what puts a real bubble on a real district zoom.
            await page.evaluate(
                z => (window as any).__pmdTestApi.tuneCamera({ zoom: z }),
                zoom,
            );

            const line = `is anybody out there at ${zoom}x`;
            await sayOutLoud(page, line);
            const bubbles = await readBubbles(page);

            // ── it is YOUR bubble, over YOUR Pokemon ───────────────────
            const self = bubbles.find(b => b.speakerId === 'self');
            expect(self, `zoom ${zoom}: the bubble belongs to the local player`).toBeTruthy();
            expect(self!.text).toBe(line);
            const metrics = self!.metrics!;
            expect(metrics, `zoom ${zoom}: no metrics on the bubble`).toBeTruthy();

            const player = await page.evaluate(
                () => (window as any).__pmdTestApi.playerPos() as { x: number; y: number },
            );
            expect(metrics.x, `zoom ${zoom}: bubble is not over the leader`).toBe(player.x);
            expect(metrics.y).toBe(player.y - BUBBLE_Y_OFFSET);

            // ── and it is CRISP ────────────────────────────────────────
            expect(metrics.zoom, `zoom ${zoom}: rastered for the wrong camera`).toBeCloseTo(
                zoom,
                6,
            );
            // The whole rule: one raster texel per canvas pixel.
            expect(
                metrics.rasterGlyphPx,
                `zoom ${zoom}: ${metrics.rasterGlyphPx} texels stretched over ` +
                    `${metrics.canvasGlyphPx} canvas px — NEAREST will drop rows`,
            ).toBeCloseTo(metrics.canvasGlyphPx, 6);
            // ...which only holds if the resolution came out whole: Phaser
            // truncates `canvas.width = w * resolution` and frame.setSize()
            // does not, so a fraction leaves the quad sampling off the edge.
            expect(Number.isInteger(metrics.resolution)).toBe(true);
            expect(metrics.resolution).toBeGreaterThanOrEqual(1);
            // Whole-pixel frame and anchor (the other two blur sources).
            expect(Number.isInteger(metrics.boxW)).toBe(true);
            expect(metrics.boxW % 2, 'an odd box width centres on a half pixel').toBe(0);
            expect(Number.isInteger(metrics.boxH)).toBe(true);
            expect(Number.isInteger(metrics.x)).toBe(true);
            expect(Number.isInteger(metrics.y)).toBe(true);

            measured[zoom] = metrics;

            // The owner's own check is a look at it. Screenshot while the
            // bubble is still alive — it expires on the scene's clock.
            await page.screenshot({
                path: `test-results/chat-bubble-zoom-${zoom}.png`,
                clip: { x: 0, y: 0, width: VIEWPORT.width, height: VIEWPORT.height },
            });

            // The throttle is 1000ms and it applies solo too; wait it out
            // rather than have the next send silently refuse.
            await page.waitForTimeout(1200);
        }

        console.log(
            'chat bubble raster:\n' +
                ZOOMS.map(z => {
                    const m = measured[z];
                    return (
                        `  zoom ${z}  resolution=${m.resolution}  ` +
                        `text=${m.textWorldPx.toFixed(2)}px  ` +
                        `raster=${m.rasterGlyphPx}  canvas=${m.canvasGlyphPx.toFixed(2)}  ` +
                        `box=${m.boxW}x${m.boxH}`
                    );
                }).join('\n'),
        );

        // The regression in one line. Zoom 3 used to keep the requested world
        // size of 8 and round its resolution 1.5 UP to 2 — a 32-texel raster
        // stretched over 8 x 3 = 24 canvas px, so NEAREST dropped a row in
        // four. The fix moves the other length: the raster stays whole (both
        // zooms land on 2) and the WORLD size gives, 8px at zoom 4 and 32/3 at
        // zoom 3, so the canvas footprint matches the raster at both.
        expect(measured[4].textWorldPx, 'the square keeps its size').toBeCloseTo(8, 6);
        expect(
            measured[3].textWorldPx,
            'a district zoom must move the world size, not the raster',
        ).toBeCloseTo(32 / 3, 6);
        expect(measured[3].textWorldPx).toBeGreaterThan(measured[4].textWorldPx);
        for (const zoom of ZOOMS) {
            expect(measured[zoom].canvasGlyphPx, `zoom ${zoom}`).toBeCloseTo(
                measured[zoom].rasterGlyphPx,
                6,
            );
        }

        // ── and the local-only half of doc 23 §7 ──────────────────────
        const log = await page.evaluate(
            () =>
                (window as any).__pmdTestApi.chatLog() as {
                    peerId: string;
                    kind: string;
                    text: string;
                }[],
        );
        expect(log, 'every solo line is also a log line').toHaveLength(ZOOMS.length);
        expect(log.every(e => e.peerId === 'self' && e.kind === 't')).toBe(true);

        // Sending put the composer away — the other half of #201, and the
        // reason the solo-face assertions below re-open it rather than
        // assuming the panel they typed into is still there.
        await expect(
            page.locator('.chat-panel'),
            'a sent line closes the composer (#201)',
        ).toBeHidden();
        // What it went back TO, which the line above does not pin down: out
        // here the template renders the pill INSTEAD of the panel
        // (`!panelOpen() && !dungeonActive()`), so the transparent resting log
        // is a dungeon-only state and there is no help disclosure on screen
        // to click until `openComposer` puts one back.
        await expect(
            page.locator('.chat-pill'),
            'resting in the square is the pill, not a faded panel',
        ).toBeVisible();
        await openComposer(page);

        // Nothing left this machine, because there was never a party to leave
        // it for: the panel is still wearing its solo face (the Start Party
        // button and the "talking to yourself" line only render with no
        // session) after both sends.
        await page.locator('.chat-panel summary').click();
        await expect(page.locator('.chat-panel .start-party')).toBeVisible();
        await expect(page.locator(`#${await page
            .locator('.talk-input')
            .getAttribute('aria-describedby')}`)).toHaveText(/talking to yourself/i);
    });
});
