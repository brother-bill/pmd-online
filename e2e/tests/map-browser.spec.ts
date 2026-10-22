import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';

/**
 * Settings → Developer → Map browser (owner, 2026-10-22): one preview of
 * each kind of map, and Return, with the save unchanged at the end.
 *
 * What only a browser shows is the seam: the developer gate read off the
 * live URL (`?dev`), the Settings row, the dialog, the banner, each real
 * scene entry staged over real IndexedDB, and the save as the cloud would
 * see it (`exportSave`, the blob `SyncService` pushes) before and after.
 * The inventory, the routes and the restore rules are unit-pinned in
 * `map-preview-registry.spec.ts` and `map-preview.service.spec.ts`.
 *
 * `?dev` is added with `history.replaceState` rather than a reload:
 * `devQuery()` reads the live URL on every call, and a reload would cost
 * the shared page a boot. It is taken off again at the end.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via a Node-scope helper.

/** One previewable row per kind, and the scene its preview stands in. */
const PREVIEWS: readonly { id: string; scene: string }[] = [
    { id: 'town:guild-grounds', scene: 'DistrictNorthScene' },
    { id: 'camps:snow', scene: 'PlotScene' },
    { id: 'interiors:home-room', scene: 'HomeRoomScene' },
    { id: 'cutscene:beach', scene: 'BeachIntroScene' },
    { id: 'boss:mt-thunder', scene: 'MapPreviewScene' },
    { id: 'other:waterfall-lake', scene: 'ZoneScene' },
];

function exportSave(page: Page): Promise<Record<string, unknown>> {
    return page.evaluate(async () => {
        const { savedAt: _savedAt, ...content } = await (window as any).__pmdTestApi.exportSave();
        return content;
    });
}

function currentScene(page: Page): Promise<string | null> {
    return page.evaluate(() => (window as any).__pmdTestApi.currentScene());
}

async function setDevQuery(page: Page, on: boolean): Promise<void> {
    await page.evaluate(value => {
        const url = new URL(window.location.href);
        if (value) url.searchParams.set('dev', '');
        else url.searchParams.delete('dev');
        history.replaceState(history.state, '', url);
    }, on);
}

async function openSettingsMapBrowser(page: Page): Promise<void> {
    const settings = page.locator('app-hub-menu button.menu-item', { hasText: /^\s*Settings\s*$/ });
    await expect(async () => {
        if (!(await settings.isVisible())) await page.keyboard.press('Tab');
        await expect(settings).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 30_000 });
    await settings.click();
    await page.getByTestId('open-map-browser').click();
    await expect(page.locator('app-map-browser-dialog')).toBeVisible();
}

test.describe('the developer map browser', () => {
    test('previews one map of each kind, returns, and the save is unchanged', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await setDevQuery(page, true);
        try {
            const before = await exportSave(page);
            const beats = await page.evaluate(() => (window as any).__pmdTestApi.getStoryRecord());

            await openSettingsMapBrowser(page);
            for (const [index, { id, scene }] of PREVIEWS.entries()) {
                if (index > 0) {
                    await page.getByTestId('map-preview-browse').click();
                    await expect(page.locator('app-map-browser-dialog')).toBeVisible();
                }
                const dialog = page.locator('app-map-browser-dialog');
                await dialog.getByTestId('map-browser-search').fill('');
                await dialog.locator(`[data-map-id="${id}"]`).click();
                await expect(page.locator('app-map-browser-dialog')).toHaveCount(0);
                await expect.poll(() => currentScene(page), { message: id, timeout: 60_000 }).toBe(scene);
                await expect(page.getByTestId('map-preview-banner')).toBeVisible();
            }

            await page.getByTestId('map-preview-return').click();
            await expect.poll(() => currentScene(page), { timeout: 60_000 }).toBe('HubWorldScene');
            await expect(page.getByTestId('map-preview-banner')).toHaveCount(0);

            expect(await exportSave(page)).toEqual(before);
            expect(await page.evaluate(() => (window as any).__pmdTestApi.getStoryRecord())).toEqual(beats);
        } finally {
            await setDevQuery(page, false);
        }
    });
});
