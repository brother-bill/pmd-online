import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';

/**
 * The square's water moves.
 *
 * On square v5 (every player's square since 2026-10-23) the river is the
 * contract's own `water` animation: its baked frames over the river's rect,
 * cycling on the ground band. On the shipped square (`5327.png`, where an
 * entry lands when v5 does not arrive) it is W6's shimmer read off the
 * painting, with the bridge re-laid over it. One test walks both: the
 * fallback first (pinned with `useSquare('shipped')`), then the default.
 */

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



/** The river layer and the bridge slice re-laid over it. */
async function riverSprites(page: Page): Promise<SpriteSnap[]> {
    return page.evaluate(() =>
        (window as any).__pmdTestApi.sceneSprites('HubWorldScene:water'),
    );
}

interface V4Report {
    layout: string;
    anims: { anims: { id: string; kind: string; frame: number; frames: number; depth: number }[] } | null;
}

const v4Report = (page: Page): Promise<V4Report | null> => page.evaluate(() => (window as any).__pmdTestApi.squareV4());

test.describe('the square river (W6; v5 2026-10-23)', () => {
    // The layer is not built at all under the opt-out — the painting IS the
    // still frame — so say out loud which side of it this test is on rather
    // than inherit it. `contextOptions`, not a top-level key: Playwright
    // promotes `colorScheme` to a test option and leaves `reducedMotion` on
    // the browser context.
    test.use({ contextOptions: { reducedMotion: 'no-preference' } });

    test('the water runs: v5 by its own animation, the fallback square by its shimmer under the bridge', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await page.evaluate(() => (window as any).__pmdTestApi.useSquare('shipped'));
        expect(await page.evaluate(() => (window as any).__pmdTestApi.reenterScene())).toBe(true);
        try {
            await shippedRiver(page);
        } finally {
            await page.evaluate(() => (window as any).__pmdTestApi.useSquare(null));
            expect(await page.evaluate(() => (window as any).__pmdTestApi.reenterScene())).toBe(true);
        }

        // v5: the contract's water, cycling its frames on the ground band.
        await expect(async () => {
            const report = await v4Report(page);
            expect(report?.layout).toBe('v5');
            const water = report?.anims?.anims.find(anim => anim.kind === 'water');
            expect(water, 'the river animation is not mounted yet').toBeTruthy();
            expect(water!.frames).toBeGreaterThan(1);
            // On the ground band (the animation layer), under every patch laid over it.
            expect(water!.depth).toBeGreaterThanOrEqual(WATER_DEPTH);
            expect(water!.depth).toBeLessThan(PATCH_DEPTH);
        }).toPass({ timeout: 30_000 });
        const first = (await v4Report(page))!.anims!.anims.find(anim => anim.kind === 'water')!.frame;
        await expect
            .poll(async () => (await v4Report(page))?.anims?.anims.find(anim => anim.kind === 'water')?.frame, {
                message: 'the river is mounted but not running',
                timeout: 30_000,
            })
            .not.toBe(first);
        // …and none of 5327.png's shimmer left behind on it.
        expect((await riverSprites(page)).filter(sprite => sprite.name === 'HubWorldScene:water')).toEqual([]);
    });
});

/** 5327.png's river: W6's shimmer over the mask's bounds, the bridge re-laid above it. */
async function shippedRiver(page: Page): Promise<void> {
    {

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
        // Cut from the square's own painting, `belowTextureKey(HUB_DESCRIPTOR)` (#1887).
        expect(bridge!.texture).toBe('HubWorldScene-below');
        expect(bridge!.visible).toBe(true);
        expect(bridge!.depth).toBe(PATCH_DEPTH);
        expect(bridge!.depth!).toBeGreaterThan(waterBefore.depth!);
        // Over the crossing: the gap the obstacle layer leaves between the
        // river's two reaches (x 128…167, y 296…335).
        expect(bridge!.x).toBeLessThanOrEqual(128);
        expect(bridge!.y).toBeLessThanOrEqual(296);
        expect(bridge!.x + bridge!.w!).toBeGreaterThanOrEqual(168);
        expect(bridge!.y + bridge!.h!).toBeGreaterThanOrEqual(336);
    }
}
