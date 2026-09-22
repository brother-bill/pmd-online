import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Mobile dialog fit (portrait + landscape).
 *
 * The reported bug: in PORTRAIT every hub dialog ran off the right edge of
 * the screen with no way to scroll to the cut-off content, while landscape
 * looked fine. Cause: dialogs set a fixed px width and the pane multiplies it
 * by `zoom: --ui-magnification`, which is floored at 1.3 (MIN_UI_MAGNIFICATION,
 * shared/config/ui-scale.config.ts) for readability — so a 440px dialog
 * rendered at 572 CSS px into a 390px-wide screen. Landscape only "worked"
 * because that viewport is 844px wide.
 */
const PORTRAIT = { width: 390, height: 844 };
const LANDSCAPE = { width: 844, height: 390 };

/**
 * A real phone context, not just a small window. The floor is no longer
 * touch-gated — it is one floor on --ui-magnification for every device — but
 * these still run with touch emulation on, because a phone viewport is where
 * the fit scale actually falls under it and where the 440px-into-390px
 * overflow this file guards against reproduces.
 */
test.use({ hasTouch: true, isMobile: true });

async function bootToHub(page: Page): Promise<void> {
    await page.goto(APP_URL);
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
    await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));
    await page.getByRole('option', { name: /^play$/i }).click();
    await page.waitForTimeout(1500);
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

/** Rendered rect of the open dialog frame, in real screen pixels. */
async function frameRect(page: Page) {
    return page.evaluate(() => {
        const el = document.querySelector('app-pmd-dialog-frame');
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
    });
}

const STATIONS = ['shop', 'storage', 'bank'] as const;

for (const [label, viewport] of [
    ['portrait', PORTRAIT],
    ['landscape', LANDSCAPE],
] as const) {
    test.describe(`hub dialogs fit the screen (${label})`, () => {
        test(`every station dialog stays inside the viewport (${label})`, async ({ page }) => {
            test.setTimeout(150_000);
            await page.setViewportSize(viewport);
            await bootToHub(page);
            test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

            for (const station of STATIONS) {
                await page.evaluate(s => (window as any).__pmdTestApi.openHubStation(s), station);
                await expect(page.locator('app-pmd-dialog-frame')).toBeVisible({
                    timeout: 15_000,
                });
                const rect = (await frameRect(page))!;

                expect(rect, `${station}: no frame`).not.toBeNull();
                // The whole panel must be on screen — this is the bug.
                expect(rect.x, `${station} runs off the left`).toBeGreaterThanOrEqual(-1);
                expect(
                    rect.x + rect.w,
                    `${station} runs off the right (${Math.round(rect.x + rect.w)}px > ${viewport.width}px)`,
                ).toBeLessThanOrEqual(viewport.width + 1);
                expect(rect.y, `${station} runs off the top`).toBeGreaterThanOrEqual(-1);
                expect(rect.y + rect.h, `${station} runs off the bottom`).toBeLessThanOrEqual(
                    viewport.height + 1,
                );

                // Close it before opening the next one.
                await page.keyboard.press('Escape');
                await expect(page.locator('app-pmd-dialog-frame')).toHaveCount(0, {
                    timeout: 10_000,
                });
            }
        });
    });
}

/**
 * Portrait HUD legibility.
 *
 * The HUD is a design-space box (authored at 1920x1080) scaled to fit its
 * container. On a portrait phone the container is the canvas — a 390x180
 * strip, because the game world is 2.16:1 — so the raw fit scale was 0.167
 * and every element rendered at a sixth of its authored size: the status
 * panel came out 38x28, the minimap 56x33, the party rail 28x15. A 12px
 * label (x3 --ui-font-scale = 36 design px) landed at SIX real pixels.
 *
 * Magnification is now floored (MIN_UI_MAGNIFICATION, from which --ui-scale
 * derives) and the design box is sized to the container, so panels are
 * legible AND right/bottom anchors resolve to the real screen edges instead
 * of the edge of an oversized box.
 */
test.describe('portrait HUD fits and stays legible', () => {
    test.use({ hasTouch: true, isMobile: true });

    test('panels are readable and none escape the screen', async ({ page }) => {
        test.setTimeout(150_000);
        await page.setViewportSize(PORTRAIT);
        await page.goto(APP_URL);
        await page.waitForSelector('app-root');
        await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
        await page.evaluate(() =>
            (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'),
        );
        await page.getByRole('option', { name: /^play$/i }).click();
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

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
        await page.waitForTimeout(1500);

        const panels = await page.evaluate(() =>
            ['app-dungeon-status-panel', 'app-dungeon-minimap', 'app-party-sidebar'].map(sel => {
                const el = document.querySelector(sel);
                if (!el) return { sel, missing: true } as const;
                const r = el.getBoundingClientRect();
                return { sel, x: r.x, y: r.y, w: r.width, h: r.height };
            }),
        );

        for (const p of panels) {
            expect('missing' in p, `${p.sel} not rendered`).toBe(false);
            const box = p as { sel: string; x: number; y: number; w: number; h: number };
            // Legibility: these were 38x28 / 56x33 / 28x15 before the floor.
            expect(box.w, `${box.sel} too narrow to read`).toBeGreaterThan(60);
            expect(box.h, `${box.sel} too short to read`).toBeGreaterThan(18);
            // ...and still fully on screen. The right rail in particular used
            // to anchor to a 1920-wide box that overflowed the phone.
            expect(box.x, `${box.sel} off the left`).toBeGreaterThanOrEqual(0);
            expect(
                box.x + box.w,
                `${box.sel} off the right (${Math.round(box.x + box.w)} > ${PORTRAIT.width})`,
            ).toBeLessThanOrEqual(PORTRAIT.width);
            expect(box.y, `${box.sel} off the top`).toBeGreaterThanOrEqual(0);
        }
    });
});
