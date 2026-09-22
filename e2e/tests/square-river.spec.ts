import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/** The square's water changes shimmer frames at a fixed position and keeps the bridge above it. */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

interface SpriteSnap {
    texture?: string;
    frame?: string | number;
    name?: string;
    x: number;
    y: number;
    w?: number;
    h?: number;
    depth?: number;
    alpha?: number;
    visible?: boolean;
    originX?: number;
    originY?: number;
    tilePositionX?: number;
    tilePositionY?: number;
}

/**
 * The mask's own bounds over the shipped painting, measured offline: the
 * river's lit surface runs from (47,1) to (271,702) of a 944×704 map. The
 * layer is sized to THAT, so a layer the size of the map would mean the
 * mask came back empty and something drew the bounding box instead.
 */
const RIVER_BOUNDS = { x: 47, y: 1, w: 225, h: 702 };

/** `DISTRICT_DEPTHS.animLayer` and `.patch` — the water and the bridge. */
const WATER_DEPTH = 2;
const PATCH_DEPTH = 3;

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto(APP_URL);
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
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

/** The river layer and the bridge slice re-laid over it. */
async function riverSprites(page: Page): Promise<SpriteSnap[]> {
    return page.evaluate(() =>
        (window as any).__pmdTestApi.sceneSprites('HubWorldScene:water'),
    );
}

test.describe('the square river (W6)', () => {
    // The layer is not built at all under the opt-out — the painting IS the
    // still frame — so say out loud which side of it this test is on rather
    // than inherit it. `contextOptions`, not a top-level key: Playwright
    // promotes `colorScheme` to a test option and leaves `reducedMotion` on
    // the browser context.
    test.use({ contextOptions: { reducedMotion: 'no-preference' } });

    test('the water runs, under the bridge and over nothing else', async ({ page }) => {
        test.setTimeout(180_000); // hub staging + the painting fetch
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await page.evaluate(() =>
            (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'),
        );
        await page.getByRole('option', { name: /^play$/i }).click();
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
            { timeout: 90_000 },
        );

        // The painting is re-read for its pixels after the scene stages, so
        // the river appears a moment after the square does. One poll for the
        // whole shape rather than a gate and then a read: a half-built layer
        // is a real intermediate state and asserting on THAT snapshot is the
        // read-too-soon-after-a-mount that only fails under `--workers=4`.
        await expect(async () => {
            const sprites = await riverSprites(page);
            const water = sprites.find(sprite => sprite.name === 'HubWorldScene:water');
            expect(water, 'the river layer is not mounted yet').toBeTruthy();
            expect(water!.visible).toBe(true);
            expect(water!.alpha).toBeGreaterThan(0);
            // A cached atlas cut from the painting the map itself is drawn from.
            expect(water!.texture).toBe('district:HubWorldScene:water-shimmer');
            expect(water!.depth).toBe(WATER_DEPTH);
            // Top-left anchored on the mask's bounds, at native size: no
            // scaling stands between the painting's pixels and the water's.
            expect({ originX: water!.originX, originY: water!.originY }).toEqual({
                originX: 0,
                originY: 0,
            });
            expect({
                x: water!.x,
                y: water!.y,
                w: water!.w,
                h: water!.h,
            }).toEqual(RIVER_BOUNDS);
        }).toPass({ timeout: 90_000 });

        const before = await riverSprites(page);
        const waterBefore = before.find(sprite => sprite.name === 'HubWorldScene:water')!;

        // The glints change brightness while the surface stays at its painted coordinates.
        await expect(async () => {
            const now = await riverSprites(page);
            const water = now.find(sprite => sprite.name === 'HubWorldScene:water')!;
            expect(water.frame, 'the river is mounted but not shimmering').not.toBe(waterBefore.frame);
            expect({ x: water.x, y: water.y }).toEqual({ x: waterBefore.x, y: waterBefore.y });
            expect(water.tilePositionX).toBeUndefined();
            expect(water.tilePositionY).toBeUndefined();
        }).toPass({ timeout: 30_000 });

        // The bridge, and the shadow it throws on the water, re-laid ABOVE
        // the moving surface — by depth, not by the colour window happening
        // to spare them.
        const bridge = before.find(sprite => sprite.name === 'HubWorldScene:water-above-0');
        expect(bridge, 'the bridge slice is not over the water').toBeTruthy();
        expect(bridge!.texture).toBe('tiles');
        expect(bridge!.visible).toBe(true);
        expect(bridge!.depth).toBe(PATCH_DEPTH);
        expect(bridge!.depth!).toBeGreaterThan(waterBefore.depth!);
        // Over the crossing: the gap the obstacle layer leaves between the
        // river's two reaches (x 128…167, y 296…335).
        expect(bridge!.x).toBeLessThanOrEqual(128);
        expect(bridge!.y).toBeLessThanOrEqual(296);
        expect(bridge!.x + bridge!.w!).toBeGreaterThanOrEqual(168);
        expect(bridge!.y + bridge!.h!).toBeGreaterThanOrEqual(336);
    });
});
