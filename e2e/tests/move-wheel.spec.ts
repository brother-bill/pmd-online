import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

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
    await page.goto('/');
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
    await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));
    await page.getByRole('option', { name: /^play/i }).click();
    const tinyWoods = page.getByRole('button', { name: /tiny woods/i });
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
        test.setTimeout(120_000);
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

    test('is large enough to read on a phone-sized viewport', async ({ page }) => {
        test.setTimeout(120_000);
        await page.setViewportSize({ width: 390, height: 844 }); // iPhone-ish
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

        const viewport = page.viewportSize()!;
        // The wheel should dominate the canvas rather than being a small
        // island in the middle of it.
        expect(wheel!.width).toBeGreaterThan(viewport.width * 0.55);
        // Move names must be genuinely readable, not sub-10px.
        expect(nameSize).toBeGreaterThan(11);
        // Still no collisions at phone scale.
        for (let i = 0; i < rects.length; i++) {
            for (let j = i + 1; j < rects.length; j++) {
                expect(overlaps(rects[i], rects[j])).toBe(false);
            }
        }

        // ...and nothing is scaled off the edge of the screen. The HUD lives
        // in a 1920x1080 design box that letterboxes on a portrait phone, so
        // magnifying the wheel past that box is exactly how a spoke ends up
        // clipped — assert every one is fully on screen.
        for (const r of rects) {
            expect(r.x, `${r.dir} clipped left`).toBeGreaterThanOrEqual(0);
            expect(r.y, `${r.dir} clipped top`).toBeGreaterThanOrEqual(0);
            expect(r.x + r.w, `${r.dir} clipped right`).toBeLessThanOrEqual(viewport.width);
            expect(r.y + r.h, `${r.dir} clipped bottom`).toBeLessThanOrEqual(viewport.height);
        }
    });
});
