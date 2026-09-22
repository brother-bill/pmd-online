import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Animated objects e2e (design doc 30 §3.2, ticket A6).
 *
 * The unit specs prove the registry, the manifest and the table all agree,
 * and that the phase offset is a start delay rather than a start frame. What
 * none of them can prove is the part the owner asked for — "they are
 * animated" — because that is a property of a real Phaser clock running
 * against a real atlas fetched from the CDN. So this walks into a house with
 * a bed of flowers in it, reads the display list twice, and checks the
 * frames MOVED.
 *
 * Two assertions, and the second is the one with teeth:
 *  1. the flower sprites are drawn from the sheet atlas and are playing;
 *  2. between two reads a second apart, the frame index changed — and the
 *     three adjacent flowers are NOT all showing the same frame, which is
 *     what "a field of flowers does not sway in lockstep" means.
 *
 * Requires the asset CDN (the atlas), and skips itself when it is
 * unreachable, like the rest of the canvas suite.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

interface SpriteSnap {
    texture?: string;
    frame?: string;
    visible?: boolean;
    alpha?: number;
    // The census FLATTENS the animation component — `animPlaying`/`animKey`,
    // not a nested `anims.currentAnim` (see `sceneSprites` in
    // test-api.service.ts, and the same two fields in `status-badges` and
    // `asset-gallery`). Reading the Phaser-shaped path here got `undefined`
    // and `toMatch(undefined)` throws a TypeError rather than failing an
    // assertion, which is why this read as "the flowers never played".
    animPlaying?: boolean;
    animKey?: string;
}

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto(APP_URL);
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
}

async function assetsReachable(page: Page): Promise<boolean> {
    return page.evaluate(async () => {
        try {
            const url = (window as any).__pmdTestApi.assetUrl('objects/Flowers_Town_3.Flip.png');
            const res = await fetch(url, { method: 'HEAD' });
            return res.ok;
        } catch {
            return false;
        }
    });
}

/** Every live sprite drawn from an animated `objects/` strip. */
async function flowerSprites(page: Page): Promise<SpriteSnap[]> {
    return page.evaluate(() =>
        (window as any).__pmdTestApi.sceneSprites('sheet:objects:Flowers_'),
    );
}

test.describe('animated objects (doc 30 §3.2)', () => {
    test('a bed of flowers on the plot plays, and not in lockstep', async ({ page }) => {
        test.setTimeout(180_000); // hub staging + the plot scene + atlas loads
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

        // Chansey's model home is the one with the flower bed in it, and a
        // model home needs no peer and no network (doc 22 §6.3).
        const visit = await page.evaluate(() =>
            (window as any).__pmdTestApi.visitHome('model:chansey'),
        );
        // An authored home resolves with no network at all (source 'local').
        expect(visit.status).toBe('ready');
        expect(visit.source).toBe('local');

        // Down the west road and through the door — neither walk is the
        // thing under test, and both are canvas input on a busy runner.
        await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.currentScene() === 'PlotScene',
            { timeout: 60_000 },
        );
        await expect(async () => {
            const opened = await page.evaluate(() =>
                (window as any).__pmdTestApi.openPlotHouse(),
            );
            expect(opened).toBe(true);
        }).toPass({ timeout: 60_000 });

        // The atlas is fetched lazily on entry, so the sprites appear a
        // moment after the room does — and they appear in two passes: the
        // set draws what it has (the still twin, a different texture) and
        // redraws once the strip lands.
        //
        // One poll for the whole shape, not a gate followed by a straight
        // read: "at least three sprites exist" can be true of a bed that is
        // still being rebuilt, and asserting on THAT snapshot is the
        // read-too-soon-after-a-mount that fails under `--workers=4` and
        // passes alone. Same shape as `animated-swatches.spec.ts`, which is
        // where #102 first wrote it down.
        await expect(async () => {
            const sprites = await flowerSprites(page);
            expect(sprites.length, 'the flower bed is not drawn yet').toBeGreaterThanOrEqual(3);
            for (const sprite of sprites) {
                expect(sprite.visible, sprite.texture).toBe(true);
                expect(sprite.alpha, sprite.texture).toBeGreaterThan(0);
                // Drawn from the namespaced sheet atlas, never the bare
                // texture the dungeon queues for still props.
                expect(sprite.texture).toMatch(/^sheet:objects:Flowers_/);
                expect(sprite.animPlaying, sprite.texture).toBe(true);
                expect(sprite.animKey, sprite.texture).toMatch(
                    /^sheet:objects:Flowers_.*r-1$/,
                );
            }
        }).toPass({ timeout: 60_000 });

        const first = await flowerSprites(page);

        // The frames moved. Poll rather than sleep-and-read once: the phase
        // offset means a given flower holds frame 0 for up to one cycle
        // before it starts, and the slowest strip here cycles in a second.
        await expect(async () => {
            const now = await flowerSprites(page);
            const moved = now.some((sprite, i) => sprite.frame !== first[i]?.frame);
            expect(moved, 'no flower changed frame').toBe(true);
        }).toPass({ timeout: 30_000 });

        // …and the three adjacent Flowers_Town_3 are not all on the same
        // frame, which is the whole point of the per-instance phase.
        await expect(async () => {
            const bed = (await flowerSprites(page)).filter(s =>
                s.texture?.includes('Flowers_Town_3'),
            );
            expect(bed.length).toBeGreaterThanOrEqual(3);
            expect(new Set(bed.map(s => s.frame)).size, 'the bed sways in lockstep').toBeGreaterThan(
                1,
            );
        }).toPass({ timeout: 30_000 });
    });
});
