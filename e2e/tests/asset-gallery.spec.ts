import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * The hub asset gallery (design doc 30 §4, ticket A4).
 *
 * The unit specs prove the rows are built from the manifests and that a
 * verdict round-trips. Neither can prove the thing the gallery exists for —
 * that selecting a row makes the art MOVE in the square — because that needs
 * a real Phaser clock, a real atlas off the CDN, and the hub's own
 * `PLAY_PARTICLE` / `PLAY_BEAM` subscriptions (new here: the square had
 * neither before this ticket).
 *
 * So each test opens F3 → gallery, plays one asset, and reads the display
 * list twice: the sprite must carry an animation key, and its frame index
 * must have ADVANCED between the two reads. "A sprite exists" is not the
 * assertion; "the owner would see it animating" is.
 *
 * Two categories rather than one, because they reach the scene by different
 * routes: an `icon/` strip is drawn by the stage itself, a `beam/` is
 * composed by `BeamRenderer` from an event the hub now subscribes to.
 *
 * Requires the asset CDN, and skips per-category when a manifest is not
 * published yet (`beam/` was still pending upload when doc 30 was written).
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** The subset of `__pmdTestApi.sceneSprites()` this spec reads. */
interface SpriteSnap {
    texture?: string;
    frame?: string;
    visible?: boolean;
    alpha?: number;
    animPlaying?: boolean;
    animKey?: string;
}

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto(APP_URL);
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
}

async function reachable(page: Page, path: string): Promise<boolean> {
    return page.evaluate(async (rel: string) => {
        try {
            const res = await fetch((window as any).__pmdTestApi.assetUrl(rel), { method: 'HEAD' });
            return res.ok;
        } catch {
            return false;
        }
    }, path);
}

/** Quiz → Play → the square, the same way the other hub specs get there. */
async function enterHub(page: Page): Promise<void> {
    await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));
    await page.getByRole('option', { name: /^play$/i }).click();
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'HubWorldScene',
        { timeout: 90_000 },
    );
}

async function sprites(page: Page, substr: string): Promise<SpriteSnap[]> {
    return page.evaluate((needle: string) => {
        return (window as any).__pmdTestApi.sceneSprites(needle);
    }, substr);
}

/**
 * Poll until at least one sprite matching `substr` is playing an animation,
 * then until one of them has changed frame. Polling rather than
 * sleep-and-read: the atlas is fetched lazily on the first play, and the
 * slowest strip here takes a couple of seconds to cycle at 12 fps.
 */
async function expectFramesAdvancing(page: Page, substr: string): Promise<void> {
    await expect(async () => {
        const now = await sprites(page, substr);
        expect(now.length, `no sprite matched ${substr}`).toBeGreaterThan(0);
        for (const sprite of now) {
            expect(sprite.visible, sprite.texture).toBe(true);
            expect(sprite.alpha, sprite.texture).toBeGreaterThan(0);
            expect(sprite.animKey, `${sprite.texture} has no animation`).toBeTruthy();
        }
    }).toPass({ timeout: 60_000 });

    const first = await sprites(page, substr);
    await expect(async () => {
        const now = await sprites(page, substr);
        const moved = now.some((sprite, i) => sprite.frame !== first[i]?.frame);
        expect(moved, `${substr} never changed frame`).toBe(true);
    }).toPass({ timeout: 30_000 });
}

test.describe('asset gallery (doc 30 §4)', () => {
    test('plays an icon strip in the square, and the frames advance', async ({ page }) => {
        test.setTimeout(180_000); // quiz + hub staging + a lazy atlas fetch
        await waitForTestApi(page);
        test.skip(!(await reachable(page, 'icon/manifest.json')), 'icon/ manifest unreachable');

        await enterHub(page);

        // Open the panel the way F3 does, and check it actually rendered:
        // the gallery is DOM chrome over a Phaser preview, and half of it
        // failing silently is exactly what this asserts against.
        await page.evaluate(() => (window as any).__pmdTestApi.gallery.open('icons'));
        await expect(page.locator('app-debug-asset-gallery')).toBeVisible();
        await expect(page.getByRole('region', { name: 'Asset gallery' })).toBeVisible();

        // The hub registered a stage, and the tab's rows came off the live
        // manifest with the doc's own example key in them.
        await expect(async () => {
            const state = await page.evaluate(() =>
                (window as any).__pmdTestApi.gallery.state(),
            );
            expect(state.hasStage, 'no preview stage registered by the hub').toBe(true);
        }).toPass({ timeout: 30_000 });

        const keys: string[] = await page.evaluate(() =>
            (window as any).__pmdTestApi.gallery
                .list('icons')
                .map((row: { key: string }) => row.key),
        );
        expect(keys).toContain('Sleep.None');

        // The PANEL shows those rows too, not just the hook. The catalogue
        // is a snapshot, and a snapshot taken while the square was still
        // staging used to stick at six empty tabs — the counts and the
        // rendered rows are what caught it.
        await expect(page.locator('app-debug-asset-gallery li .row').first()).toBeVisible();
        await expect(page.getByRole('tab', { name: /^Icons \(0\)$/ })).toHaveCount(0);
        await expect(page.getByRole('tab', { name: /^Particles \(0\)$/ })).toHaveCount(0);

        const played = await page.evaluate(() =>
            (window as any).__pmdTestApi.gallery.play('icons', 'Sleep.None'),
        );
        expect(played, 'Sleep.None did not play').toBe(true);

        await expectFramesAdvancing(page, 'sheet:icon:Sleep.None');
    });

    test('composes a beam along the stage line, and the frames advance', async ({ page }) => {
        test.setTimeout(180_000);
        await waitForTestApi(page);
        test.skip(
            !(await reachable(page, 'beam/manifest.json')),
            'beam/ manifest not published yet',
        );

        await enterHub(page);
        await page.evaluate(() => (window as any).__pmdTestApi.gallery.open('beams'));
        await expect(page.locator('app-debug-asset-gallery')).toBeVisible();

        await expect(async () => {
            const state = await page.evaluate(() =>
                (window as any).__pmdTestApi.gallery.state(),
            );
            expect(state.hasStage).toBe(true);
        }).toPass({ timeout: 30_000 });

        const played = await page.evaluate(() =>
            (window as any).__pmdTestApi.gallery.play('beams', 'Lightning'),
        );
        expect(played, 'Lightning did not play').toBe(true);

        // The beam is drawn from the layer atlases (`Lightning.Head` /
        // `.Body`), namespaced under the beam category — never a bare key.
        await expectFramesAdvancing(page, 'sheet:beam:Lightning');

        // …and it went out over the same channel a move uses, which is the
        // point of the hub subscribing rather than the panel drawing.
        const log: { event?: string; key?: string }[] = await page.evaluate(() =>
            (window as any).__pmdTestApi.particleLog(),
        );
        expect(log.some(entry => entry.event === 'beam' && entry.key === 'Lightning')).toBe(true);
    });
});
