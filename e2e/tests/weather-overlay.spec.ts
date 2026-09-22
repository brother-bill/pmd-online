import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * Weather overlays, end to end (design doc 17, tickets A3 and A7).
 *
 * The unit spec drives `WeatherOverlayLayer` against a scene double, so it
 * proves the mounting rules and nothing about the art. This proves the part
 * a double cannot: that `bg/manifest.json` really lists `Fog.1`, that its
 * atlas loads and mounts into a live dungeon under the sheet loader's
 * namespace, and that changing the sky swaps the layer rather than stacking
 * a second one on top.
 *
 * Since A7 the overlays go through `SheetLoaderService` like every other
 * sheet category, and that loader is 404-tolerant by design: a key the
 * manifest does not list is a floor with no weather on it and no error
 * anywhere — the exact failure this catches.
 *
 * No wall-clock assertions: every wait is a poll on state, and the one
 * crossfade window that matters is bounded by its own knob.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

interface SpriteSnap {
    /** For a TileSprite this is the SOURCE art, not its own UUID canvas. */
    texture?: string;
    frame?: string;
    name?: string;
    visible?: boolean;
    alpha?: number;
    depth?: number;
    w?: number;
    h?: number;
}

/** Above entities (10) and effects (10.5), below throws (10 000). */
const OVERLAY_DEPTH = 2000;

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto(APP_URL);
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
}

async function assetsReachable(page: Page): Promise<boolean> {
    return page.evaluate(async () => {
        try {
            const url = (window as any).__pmdTestApi.assetUrl('bg/manifest.json');
            const res = await fetch(url, { method: 'HEAD' });
            return res.ok;
        } catch {
            return false;
        }
    });
}

/**
 * Every live weather layer on the display list.
 *
 * Matched on `weather:` — the NAME the layer sets on itself. A TileSprite
 * renders through a canvas texture it creates for itself, so its
 * `texture.key` is a UUID; the census reports the source art (Phaser's
 * `displayTexture`) as `texture` and matches names too, which is what makes
 * this findable at all.
 */
async function overlays(page: Page): Promise<SpriteSnap[]> {
    return page.evaluate(() => (window as any).__pmdTestApi.sceneSprites('weather:'));
}

async function setWeather(page: Page, weather: string): Promise<void> {
    await page.evaluate(w => (window as any).__pmdTestApi.setWeather(w), weather);
}

/**
 * Poll until the only weather art on screen is `texture`, faded in. The
 * vignette is excluded from the count — fog draws two objects, and which
 * ones are up is asserted separately.
 */
async function expectOverlay(page: Page, texture: string): Promise<SpriteSnap> {
    let found: SpriteSnap | undefined;
    await expect(async () => {
        const live = (await overlays(page)).filter(o => o.texture !== 'weather:vignette');
        const match = live.find(o => o.texture === texture);
        expect(
            match,
            `no "${texture}" layer (saw ${live.map(o => o.texture).join()})`,
        ).toBeDefined();
        // The fade is 800ms; poll past it rather than sleeping through it.
        expect(match!.alpha ?? 0).toBeGreaterThan(0);
        // …and the last sky's layer is gone once its own fade finished.
        expect(live).toHaveLength(1);
        found = match;
    }).toPass({ timeout: 30_000 });
    return found!;
}

test.describe('weather overlays (doc 17)', () => {
    test('forcing a sky mounts its bg/ layer, and changing it swaps the layer', async ({
        page,
    }) => {
        // Over the 90s default: the quiz, hub staging, a dungeon tileset and
        // its sprites, and then a run — four real asset phases in one test.
        test.slow();
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        await page.evaluate(() =>
            (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'),
        );
        await page.getByRole('option', { name: /^play$/i }).click();

        // The hub binds Enter → dungeon select; scene creation is async, so
        // keep knocking until the dialog answers.
        const tinyWoods = page.getByRole('button', { name: /^\s*\d*\s*tiny woods\b/i });
        await expect(async () => {
            await page.keyboard.press('Enter');
            await expect(tinyWoods).toBeVisible({ timeout: 1000 });
        }).toPass({ timeout: 30_000 });
        await tinyWoods.click();
        await page.getByRole('button', { name: /enter!/i }).click();

        await page.waitForFunction(
            () => {
                const api = (window as any).__pmdTestApi;
                return api.dungeonState().dungeonActive && api.dungeonState().player !== null;
            },
            { timeout: 60_000 },
        );

        // Tiny Woods is a forest — its pool never rolls fog, so whatever is
        // (or is not) up when the floor builds is not what we are reading.
        await page.evaluate(() => (window as any).__pmdTestApi.clearWeather());

        // ── Fog: the sky the ticket names ──
        await setWeather(page, 'fog');
        expect(await page.evaluate(() => (window as any).__pmdTestApi.dungeonState().weather)).toBe(
            'fog',
        );

        const fog = await expectOverlay(page, 'sheet:bg:Fog.1');
        expect(fog.visible).toBe(true);
        expect(fog.name).toBe('weather:sheet:bg:Fog.1');
        expect(fog.depth).toBe(OVERLAY_DEPTH);
        // Camera-sized, not tile-sized: it covers the screen at any zoom.
        expect(fog.w ?? 0).toBeGreaterThan(200);
        expect(fog.h ?? 0).toBeGreaterThan(200);

        // Fog is the one sky that also darkens the screen edges. The
        // vignette is generated into the texture registry, not fetched.
        const vignette = await page.evaluate(() =>
            (window as any).__pmdTestApi.sceneSprites('weather:vignette'),
        );
        expect(vignette, 'fog draws no vignette').toHaveLength(1);
        expect(vignette[0].depth).toBe(OVERLAY_DEPTH + 1);
        // Fitted to the VISIBLE area — camera width over the live zoom, and
        // the overlay is exactly twice the camera wide. Left at the
        // gradient's own 256px it would be a dark disc mid-screen.
        const zoom = vignette[0].camScroll.zoom;
        expect(Math.round(vignette[0].w)).toBe(Math.round(fog.w! / 2 / zoom));

        // ── A change crossfades to ONE new layer, art and all ──
        // Snow is the 16-frame strip: it exercises the atlas-frame path,
        // which a single-image sky never touches.
        await setWeather(page, 'snow');
        const snow = await expectOverlay(page, 'sheet:bg:Snow.16');
        expect(snow.visible).toBe(true);
        // An atlas frame from the manifest's own naming — a whole-strip
        // mount (the pre-A7 failure mode) would report `__BASE` instead.
        expect(snow.frame).toMatch(/^Snow\.16_000_\d{3}\.png$/);
        // …and it ADVANCES: the layer cycles the strip off the scene delta,
        // because a TileSprite has no animation component to do it.
        await expect(async () => {
            const now = (await overlays(page)).find(o => o.texture === 'sheet:bg:Snow.16');
            expect(now?.frame, 'the snow strip never advanced a frame').not.toBe(snow.frame);
        }).toPass({ timeout: 30_000 });
        // The vignette went with the fog.
        await expect(async () => {
            const left = await page.evaluate(() =>
                (window as any).__pmdTestApi.sceneSprites('weather:vignette'),
            );
            expect(left).toHaveLength(0);
        }).toPass({ timeout: 30_000 });

        // ── Clearing takes it down ──
        await page.evaluate(() => (window as any).__pmdTestApi.clearWeather());
        await expect(async () => {
            expect(await overlays(page)).toHaveLength(0);
        }).toPass({ timeout: 30_000 });
    });
});
