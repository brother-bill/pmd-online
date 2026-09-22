import { test, expect } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Move wheel layout guard (hold Q).
 *
 * The reported bug: the four spokes overlapped each other instead of sitting
 * cleanly at up/right/down/left, and were too small to read on a phone. The
 * cause was `min-width` with no ceiling — a long move name grew its spoke
 * until it collided with its neighbours — inside a wheel whose radius was
 * smaller than the boxes it held.
 */
async function enterDungeon(page: Page): Promise<void> {
    await page.goto(APP_URL);
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
    await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));
    await page.getByRole('option', { name: /^play$/i }).click();
    const tinyWoods = page.getByRole('button', { name: /^\s*\d*\s*tiny woods\b/i });
    await expect(async () => {
        await page.keyboard.press('Enter');
        await expect(tinyWoods).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 30_000 });
    await tinyWoods.click();
    await page.getByRole('button', { name: /enter!/i }).click();
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.dungeonState().dungeonActive === true,
        { timeout: 60_000 },
    );
    await page.waitForTimeout(1200);
}

/**
 * The wheel only opens on the player's turn (tryOpen bails otherwise, with no
 * visible feedback) — so wait for that phase before holding Q, or the test
 * races the enemy phase and sees nothing.
 */
async function openWheel(page: Page): Promise<void> {
    // Retry the whole hold: tryOpen() silently declines outside the player
    // phase, and under parallel test load the phase can flip between the
    // check and the keypress. Re-holding is harmless (it is a hold, not a
    // toggle) and makes this immune to that race.
    await expect(async () => {
        await page.keyboard.up('q').catch(() => undefined);
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.dungeonState().phase === 'player',
            { timeout: 5_000 },
        );
        await page.keyboard.down('q');
        await expect(page.locator('.wheel')).toBeVisible({ timeout: 1_500 });
    }).toPass({ timeout: 45_000 });
}

async function assetsReachable(page: Page): Promise<boolean> {
    return page.evaluate(async () => {
        try {
            const res = await fetch(
                (window as any).__pmdTestApi.assetUrl('feature/hub-world/5327.png'),
                { method: 'HEAD' },
            );
            return res.ok;
        } catch {
            return false;
        }
    });
}

/** Rendered rects of the four spokes, in real screen pixels. */
async function spokeRects(page: Page) {
    return page.evaluate(() =>
        [...document.querySelectorAll('.wheel .spoke')].map(el => {
            const r = el.getBoundingClientRect();
            const dir = [...el.classList].find(c =>
                ['up', 'right', 'down', 'left'].includes(c),
            );
            return { dir, x: r.x, y: r.y, w: r.width, h: r.height };
        }),
    );
}

function overlaps(
    a: { x: number; y: number; w: number; h: number },
    b: { x: number; y: number; w: number; h: number },
): boolean {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

test.describe('move wheel layout', () => {
    test('spokes sit in four directions without overlapping', async ({ page }) => {
        await enterDungeon(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await openWheel(page);
        const rects = await spokeRects(page);
        await page.keyboard.up('q');

        expect(rects).toHaveLength(4);

        // No pair may intersect — this is the actual reported bug.
        for (let i = 0; i < rects.length; i++) {
            for (let j = i + 1; j < rects.length; j++) {
                expect(
                    overlaps(rects[i], rects[j]),
                    `${rects[i].dir} overlaps ${rects[j].dir}`,
                ).toBe(false);
            }
        }

        // ...and they must actually be arranged as a compass, not stacked.
        const by = Object.fromEntries(rects.map(r => [r.dir!, r]));
        const cx = (r: { x: number; w: number }) => r.x + r.w / 2;
        const cy = (r: { y: number; h: number }) => r.y + r.h / 2;
        expect(cy(by['up'])).toBeLessThan(cy(by['down']));
        expect(cx(by['left'])).toBeLessThan(cx(by['right']));
    });

    test('fills the screen and stays on it at phone size', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await enterDungeon(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await openWheel(page);
        const wheel = await page.locator('.wheel').boundingBox();
        const nameSize = await page.evaluate(() => {
            const el = document.querySelector('.wheel .spoke .move');
            return el ? parseFloat(getComputedStyle(el).fontSize) : 0;
        });
        const rects = await spokeRects(page);
        await page.keyboard.up('q');

        // The wheel renders OUTSIDE the HUD's design box now, so it is sized
        // against the real viewport — no longer capped by the 390x180 canvas
        // strip that portrait gives the HUD.
        const viewport = page.viewportSize()!;
        const shortEdge = Math.min(viewport.width, viewport.height);
        expect(wheel!.width).toBeGreaterThan(shortEdge * 0.7);
        // 14px x MIN_UI_MAGNIFICATION (1.3) = 18.2px is what the model
        // guarantees here — a portrait phone's raw fit sits under the floor,
        // so this is the floor's own number, measured. It read 12px before
        // the wheel was converted (`clamp(12px, 2.2vmin, 19px)` on a 390px
        // viewport resolves to the clamp's minimum).
        expect(nameSize).toBeGreaterThanOrEqual(16);
        for (let i = 0; i < rects.length; i++) {
            for (let j = i + 1; j < rects.length; j++) {
                expect(overlaps(rects[i], rects[j])).toBe(false);
            }
        }
        for (const r of rects) {
            expect(r.x, `${r.dir} clipped left`).toBeGreaterThanOrEqual(0);
            expect(r.y, `${r.dir} clipped top`).toBeGreaterThanOrEqual(0);
            expect(r.x + r.w, `${r.dir} clipped right`).toBeLessThanOrEqual(viewport.width);
            expect(r.y + r.h, `${r.dir} clipped bottom`).toBeLessThanOrEqual(viewport.height);
        }
    });
});

/**
 * The size probe: the wheel fills the game screen and its text is magnified
 * by the one model.
 *
 * The owner's 2026-09-21 report, in full: "the UI for the move wheel (when
 * holding LT with controller or keyboard equivalent). The squares and text
 * don't scale well at all. They are very tiny on my screen. They should use
 * the entire available screen space which is the whole game screen to display
 * and have the font size large enough for the text."
 *
 * What was measured wrong, and what this file now pins:
 *
 * - **The box.** `width: min(86vmin, 620px)` — a square that stopped growing
 *   at 620px, so on anything above ~720p the compass shrank as a share of the
 *   screen the bigger the screen got. It is now 100% of the backdrop (the
 *   viewport minus a safe-area gutter), which is a superset of the canvas box
 *   on every layout, so `wheel >= canvas` is the check that catches a
 *   re-capped wheel.
 * - **The text.** `clamp(12px, 2.2vmin, 19px)` — capped at 19px, and blind to
 *   the player's UI-size setting either way, because `--ui-font-scale`
 *   resolves to the `:root` 1 for an overlay SIBLING (ui-scale.config.ts).
 *   One magnified font-size (`14px x --ui-magnification`) drives every length
 *   in the component now, so a label's computed size is the thing to measure
 *   and the setting is the thing it must track.
 *
 * Two passes rather than one: a size that ignores the setting scores a ratio
 * of 1.0 here, which is the regression itself, and the 2x pass is also the
 * top of the preference range (WCAG 2.2 SC 1.4.4's 200%) — the size at which
 * "it fills the screen" and "nothing is clipped off it" are hardest to hold
 * at once. The bottom of the range is the legibility floor and is measured by
 * the phone test above, which runs at it.
 */

/** The laptop the Done criteria name, and a 16:10 one — so the canvas is
 *  genuinely letterboxed inside the viewport and `wheel vs canvas` is a real
 *  comparison rather than a tautology. */
const PROBE_VIEWPORT = { width: 1280, height: 800 };

/** Default, and the top of UI_SCALE_PREF_STEPS. */
const PROBE_PREFS = [1, 2] as const;

/** The cap this bug was: a wheel that never grew past 620 CSS px. */
const OLD_CAP_PX = 620;

interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

interface WheelMeasurement {
    magnification: number;
    wheel: Rect;
    canvas: Rect;
    moveFontPx: number;
    keyFontPx: number;
    ppFontPx: number;
    hintFontPx: number;
    spokes: (Rect & { dir?: string })[];
}

/**
 * One full pass at `scalePref`: boot with the preference already stored (so
 * the model publishes from it on the first measurement), enter a dungeon,
 * hold the wheel open and measure it. Null means the asset CDN is
 * unreachable and the caller should skip.
 */
async function measureWheel(
    browser: Browser,
    scalePref: number,
): Promise<WheelMeasurement | null> {
    const context = await browser.newContext({ viewport: PROBE_VIEWPORT });
    try {
        const page = await context.newPage();
        // UiSettingsService's own storage shape (versioned, clamped on read).
        await page.addInitScript(
            pref => localStorage.setItem('pmd:ui-settings', JSON.stringify({ v: 1, scale: pref })),
            scalePref,
        );
        await enterDungeon(page);
        if (!(await assetsReachable(page))) return null;
        await openWheel(page);

        const measurement = await page.evaluate(() => {
            const rect = (el: Element | null): Rect => {
                const r = el?.getBoundingClientRect();
                return { x: r?.x ?? 0, y: r?.y ?? 0, w: r?.width ?? 0, h: r?.height ?? 0 };
            };
            const fontPx = (selector: string): number => {
                const el = document.querySelector(selector);
                return el ? Number.parseFloat(getComputedStyle(el).fontSize) : 0;
            };
            return {
                magnification: Number.parseFloat(
                    getComputedStyle(document.documentElement).getPropertyValue(
                        '--ui-magnification',
                    ),
                ),
                wheel: rect(document.querySelector('.wheel')),
                canvas: rect(document.querySelector('#game-container canvas')),
                moveFontPx: fontPx('.wheel .spoke .move'),
                keyFontPx: fontPx('.wheel .spoke .key'),
                ppFontPx: fontPx('.wheel .spoke .pp'),
                hintFontPx: fontPx('.wheel .hint'),
                spokes: [...document.querySelectorAll('.wheel .spoke')].map(el => ({
                    ...rect(el),
                    dir: [...el.classList].find(c =>
                        ['up', 'right', 'down', 'left'].includes(c),
                    ),
                })),
            };
        });
        await page.keyboard.up('q');
        return measurement;
    } finally {
        await context.close();
    }
}

test.describe('move wheel size', () => {
    test('fills the game screen and magnifies its text with the setting', async ({ browser }) => {
        // Over the 90s default, and structurally so: `measureWheel` opens a
        // fresh context per magnification preference, so this test boots the
        // app once for every entry in PROBE_PREFS.
        test.slow();

        const passes: Record<number, WheelMeasurement> = {};
        for (const pref of PROBE_PREFS) {
            const measured = await measureWheel(browser, pref);
            test.skip(measured === null, 'game asset CDN unreachable here');
            passes[pref] = measured!;
        }

        console.log(
            `move wheel at ${PROBE_VIEWPORT.width}x${PROBE_VIEWPORT.height}:\n` +
                PROBE_PREFS.map(pref => {
                    const m = passes[pref];
                    return (
                        `  ${pref}x  magnification=${m.magnification}  ` +
                        `wheel=${m.wheel.w.toFixed(0)}x${m.wheel.h.toFixed(0)}  ` +
                        `canvas=${m.canvas.w.toFixed(0)}x${m.canvas.h.toFixed(0)}  ` +
                        `move=${m.moveFontPx.toFixed(1)}px  key=${m.keyFontPx.toFixed(1)}px  ` +
                        `pp=${m.ppFontPx.toFixed(1)}px  hint=${m.hintFontPx.toFixed(1)}px`
                    );
                }).join('\n'),
        );

        for (const pref of PROBE_PREFS) {
            const { wheel, canvas, moveFontPx, spokes, magnification } = passes[pref];
            const label = `${pref}x magnification`;

            expect(magnification, `${label}: the model never published one`).toBeGreaterThan(0);
            expect(canvas.w, `${label}: no canvas to compare against`).toBeGreaterThan(0);

            // ── the box: the game screen, not a 620px square ──────────────
            expect(wheel.w, `${label}: wheel narrower than the canvas`).toBeGreaterThanOrEqual(
                canvas.w * 0.9,
            );
            expect(wheel.h, `${label}: wheel shorter than the canvas`).toBeGreaterThanOrEqual(
                canvas.h * 0.9,
            );
            expect(wheel.w, `${label}: the old ${OLD_CAP_PX}px cap is back`).toBeGreaterThan(
                OLD_CAP_PX,
            );
            // ...and still ON the screen, at both magnifications.
            expect(wheel.x).toBeGreaterThanOrEqual(0);
            expect(wheel.y).toBeGreaterThanOrEqual(0);
            expect(wheel.x + wheel.w).toBeLessThanOrEqual(PROBE_VIEWPORT.width);
            expect(wheel.y + wheel.h).toBeLessThanOrEqual(PROBE_VIEWPORT.height);

            // ── the text: readable, and every spoke still clear ───────────
            // 24px is not a design token; it is the smallest the model can
            // put a 14px label at on this viewport (fit 0.667 x 3 = 2.0
            // magnification -> 28px) with room for rounding. A label that
            // stops tracking lands at 19px or below, which is the bug.
            expect(moveFontPx, `${label}: move name too small to read`).toBeGreaterThanOrEqual(24);
            expect(spokes).toHaveLength(4);
            for (const s of spokes) {
                expect(s.x, `${label}: ${s.dir} clipped left`).toBeGreaterThanOrEqual(0);
                expect(s.y, `${label}: ${s.dir} clipped top`).toBeGreaterThanOrEqual(0);
                expect(s.x + s.w, `${label}: ${s.dir} clipped right`).toBeLessThanOrEqual(
                    PROBE_VIEWPORT.width,
                );
                expect(s.y + s.h, `${label}: ${s.dir} clipped bottom`).toBeLessThanOrEqual(
                    PROBE_VIEWPORT.height,
                );
            }
            for (let i = 0; i < spokes.length; i++) {
                for (let j = i + 1; j < spokes.length; j++) {
                    expect(
                        overlaps(spokes[i], spokes[j]),
                        `${label}: ${spokes[i].dir} overlaps ${spokes[j].dir}`,
                    ).toBe(false);
                }
            }
            // The spokes must reach the edges of the box — that is what
            // "uses the whole screen" means geometrically. Opposite centres
            // more than half the box apart on their own axis.
            const by = Object.fromEntries(spokes.map(s => [s.dir!, s]));
            expect(
                (by['down'].y + by['down'].h / 2) - (by['up'].y + by['up'].h / 2),
                `${label}: the compass is not using the height`,
            ).toBeGreaterThan(wheel.h * 0.5);
            expect(
                (by['right'].x + by['right'].w / 2) - (by['left'].x + by['left'].w / 2),
                `${label}: the compass is not using the width`,
            ).toBeGreaterThan(wheel.w * 0.5);
        }

        // ── the regression itself: a size that ignores the setting ────────
        // Every length is an `em` multiple of one magnified font-size, so
        // 2x the preference is 2x the text. The old vmin clamps scored 1.0.
        for (const key of ['moveFontPx', 'keyFontPx', 'ppFontPx', 'hintFontPx'] as const) {
            const ratio = passes[2][key] / passes[1][key];
            expect(
                ratio,
                `${key} did not follow the UI-scale setting ` +
                    `(${passes[1][key]}px -> ${passes[2][key]}px)`,
            ).toBeGreaterThan(1.9);
            expect(ratio).toBeLessThan(2.1);
        }
    });
});

/**
 * The leader's move slots arrive with the first entity sync, a tick or two
 * after `dungeonActive` flips. Reading PP before then yields undefined.
 */
async function waitForMoveSlots(page: Page): Promise<number> {
    await page.waitForFunction(
        () =>
            ((window as any).__pmdTestApi.dungeonState().player?.moveSlots?.[0]?.currentPp ??
                0) > 0,
        { timeout: 30_000 },
    );
    return page.evaluate(
        () => (window as any).__pmdTestApi.dungeonState().player.moveSlots[0].currentPp as number,
    );
}

/**
 * Open the wheel by TAPPING the L pill, retrying the whole gesture.
 * tryOpen() declines outside the player phase and says nothing, so under
 * parallel load the tap can land on an enemy turn and simply do nothing.
 */
async function tapOpenWheel(page: Page): Promise<void> {
    const lPill = page
        .locator('app-touch-controls .shoulder-l, app-touch-controls .pill.shoulder-l')
        .first();
    await expect(async () => {
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.dungeonState().phase === 'player',
            { timeout: 5_000 },
        );
        await lPill.tap();
        await expect(page.locator('.wheel')).toBeVisible({ timeout: 1_500 });
    }).toPass({ timeout: 45_000 });
}

/**
 * Touch casting.
 *
 * On a phone the wheel used to be unusable: it only closed on a direction
 * from the stick or d-pad, so casting meant holding one finger on the L/R
 * pill while a second worked the stick. The wheel now latches open on touch
 * and each spoke is a direct tap target — one finger, on the move you want.
 */
test.describe('move wheel on touch', () => {
    test.use({ hasTouch: true, isMobile: true });

    test('tapping the L pill then a spoke casts that move', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await enterDungeon(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await page.waitForFunction(
            () => (window as any).__pmdTestApi.dungeonState().phase === 'player',
            { timeout: 20_000 },
        );

        const ppBefore = await waitForMoveSlots(page);

        // Tap (not hold) the L pill — on touch this LATCHES the wheel open.
        await tapOpenWheel(page);

        // It must stay open after the finger lifts — that is the latch.
        await page.waitForTimeout(400);
        await expect(page.locator('.wheel')).toBeVisible();

        // Every spoke must be fully on screen — a magnified wheel used to
        // push the top/bottom ones outside the clipped overlay box.
        const rects = await spokeRects(page);
        const vp = page.viewportSize()!;
        for (const r of rects) {
            expect(r.x, `${r.dir} clipped left`).toBeGreaterThanOrEqual(0);
            expect(r.y, `${r.dir} clipped top`).toBeGreaterThanOrEqual(0);
            expect(r.x + r.w, `${r.dir} clipped right`).toBeLessThanOrEqual(vp.width);
            expect(r.y + r.h, `${r.dir} clipped bottom`).toBeLessThanOrEqual(vp.height);
        }

        // One finger, straight onto the move.
        await page.locator('.wheel .spoke.up').tap();

        // The wheel closes and the move actually fired (PP spent).
        await expect(page.locator('.wheel')).toHaveCount(0, { timeout: 5_000 });
        await expect
            .poll(
                () =>
                    page.evaluate(
                        () =>
                            (window as any).__pmdTestApi.dungeonState().player?.moveSlots?.[0]
                                ?.currentPp,
                    ),
                { timeout: 15_000 },
            )
            .toBeLessThan(ppBefore);
    });

    test('tapping outside the spokes cancels without casting', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await enterDungeon(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await page.waitForFunction(
            () => (window as any).__pmdTestApi.dungeonState().phase === 'player',
            { timeout: 20_000 },
        );
        const ppBefore = await waitForMoveSlots(page);

        await tapOpenWheel(page);

        // A CORNER of the backdrop. It used to be (195, 60) — dead centre,
        // near the top — which stopped being backdrop the moment the wheel
        // grew to fill the screen and the 'up' spoke moved to the top edge.
        // The corners are the part of a compass no spoke can ever reach.
        await page.locator('.wheel-backdrop').tap({ position: { x: 8, y: 8 } });
        await expect(page.locator('.wheel')).toHaveCount(0, { timeout: 5_000 });

        const ppAfter = await page.evaluate(
            () => (window as any).__pmdTestApi.dungeonState().player?.moveSlots?.[0]?.currentPp,
        );
        expect(ppAfter).toBe(ppBefore);
    });
});
