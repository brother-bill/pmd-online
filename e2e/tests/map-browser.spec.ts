import { test, expect } from '../helpers/fixtures';
import { hubMenuRow, openHubMenu } from '../helpers/hub-menu';
import type { Page } from '@playwright/test';

/**
 * Dev tools → Maps → Map browser (owner, 2026-10-22; reached from Settings →
 * Developer → Dev tools since 2026-11-14): a chain of previews, and Return,
 * with the save unchanged at the end.
 *
 * What only a browser shows is the seam: the developer gate read off the
 * live URL (`?dev`), the Settings button into the hub, the hub's button, the
 * dialog, the banner, each real
 * scene entry staged over real IndexedDB, and the save as the cloud would
 * see it (`exportSave`, the blob `SyncService` pushes) before and after.
 * The inventory, the routes and the restore rules are unit-pinned in
 * `map-preview-registry.spec.ts` and `map-preview.service.spec.ts`.
 *
 * `?dev` is added with `history.replaceState` rather than a reload:
 * `devFlag()` reads the live URL on every call, and a reload would cost
 * the shared page a boot. It is taken off again at the end.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via a Node-scope helper.

/**
 * Three previewable rows, and the scene each preview stands in: a camp (a
 * PlotScene over the real save), the beach cold open (a story scene) and a
 * boss arena (the browser's own MapPreviewScene). Until 2026-11-05 it was one
 * of each of six kinds; the other three (a district, a home room, a Friend
 * Area zone) are entered by their own specs, every row's route is
 * `map-preview-registry.spec.ts`, and the restore after any preview is
 * `map-preview.service.spec.ts`. Three is still a chain of previews, Browse
 * between them, then Return.
 */
const PREVIEWS: readonly { id: string; scene: string }[] = [
    { id: 'camps:snow', scene: 'PlotScene' },
    { id: 'cutscene:beach', scene: 'BeachIntroScene' },
    { id: 'boss:mt-thunder', scene: 'MapPreviewScene' },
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
    await openHubMenu(page);
    await hubMenuRow(page, 'Settings').click();
    // Settings → Developer → Dev tools, then the hub's button.
    await page.getByTestId('open-dev-tools').click();
    await expect(page.getByTestId('dev-tools-hub')).toBeVisible();
    await page.getByTestId('open-map-browser').click();
    await expect(page.locator('app-map-browser-dialog')).toBeVisible();
}

test.describe('the developer map browser', () => {
    test('previews a camp, a cutscene and a boss arena, returns, and the save is unchanged', async ({ game }) => {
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
