import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/fixtures';
import { openApp, playFromMenu, waitForHub } from '../helpers/boot';
import { CDN_ORIGIN } from '../helpers/asset-mirror-core';
import { processAssetMirror } from '../helpers/asset-mirror';
import { waitForPlayerControl } from '../helpers/walk';
import { PACKS_AS_SHIPPED_KEY } from '../../src/app/core/services/dev-state/dev-tool-toggles';
import { CRAFTING_TABLE_PIECE } from '../../src/app/shared/config/crafting-table-piece';

/**
 * The Crafting Table where homes are of the art packs' pieces (owner
 * 2026-12-27): a player who had two old ones puts one out in the yard and one
 * indoors from the same furniture list, and crafts at each with the interact
 * key. It is the one spec with the packs on: the suite's build has none, so
 * this page switches them on as the shipped build has them
 * (`PACKS_AS_SHIPPED_KEY`, read as the app starts) and has their files from
 * the CDN through the suite's own mirror.
 *
 * What is a unit spec's: what an old table becomes (`crafting-table.spec.ts`),
 * a click on it (`plot.scene.spec.ts`, `camp-yard.spec.ts`,
 * `pack-room-editor.spec.ts`), a visit, and the shelf that sells it.
 */

/** Where a build with no address of its own asks for the packs (`PACKS_URL`). */
const PACKS_HERE = 'http://localhost:8098/';
const PIECE = `[data-piece="${CRAFTING_TABLE_PIECE.name}"]`;

/** Out of the furniture list into the place on show, down where it is held, and kept. */
async function putOut(page: Page, left: number): Promise<void> {
    await page.locator('app-pack-room-dialog').getByRole('tab', { name: 'Furniture', exact: true }).click();
    const piece = page.locator(PIECE);
    await expect(piece).toContainText('Crafting Table');
    await expect(piece).toContainText(`${left} left`);
    await piece.click();
    await expect(page.getByTestId('pack-room-chosen')).toContainText('Crafting Table');
    await page.getByTestId('pack-room-walk').press('Enter');
    const save = page.locator('app-pack-room-dialog .top [data-act="save"]');
    await save.click();
    await expect(page.getByTestId('pack-room-unsaved')).toHaveText('Everything is saved');
}

/** The Crafting window opens on its woodwork, and closes again. */
async function craftsHere(page: Page): Promise<void> {
    const crafting = page.locator('app-crafting-dialog');
    await expect(crafting.getByRole('tab', { name: 'Woodwork' })).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Escape');
    await expect(crafting).toHaveCount(0);
}

test('two old Crafting Tables go in the yard and indoors from one list, and each is crafted at with the interact key', async ({ game }) => {
    // Two boots, and two 3D places drawn in software.
    test.slow();
    const { page } = game;
    await game.skipWithoutAssets();
    const mirror = processAssetMirror();
    test.skip(!mirror, 'the packs are read through the mirror');
    await page.route(`${PACKS_HERE}**`, route => mirror!.handle(route, `${CDN_ORIGIN}/packs/v1/${new URL(route.request().url()).pathname.slice(1)}`));
    try {
        const key = await page.evaluate(async packs => {
            const api = (window as any).__pmdTestApi;
            api.pickTerrain('forest');
            await api.setHomeTier(1);
            for (let i = 0; i < 2; i++) await api.addToBag('crafting_table', 1);
            localStorage.setItem(packs, '1');
            return api.inputBindings()['home.interact'].keys[0] as string;
        }, PACKS_AS_SHIPPED_KEY);
        await openApp(page);
        await page.evaluate(() => {
            const api = (window as any).__pmdTestApi;
            api.campRendererPreference.clear();
            api.homeRendererPreference.clear();
        });
        await playFromMenu(page);
        await waitForHub(page);
        await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
        await page.waitForFunction(() => {
            const api = (window as any).__pmdTestApi;
            return api.currentScene() === 'PlotScene' && api.campRendererPreference.state().open && (api.camp3d?.state().frames ?? 0) > 1;
        }, undefined, { timeout: 60_000 });
        await waitForPlayerControl(page);

        // The yard, by its own key.
        await page.keyboard.press('f');
        await expect(page.getByTestId('home-finish')).toBeVisible({ timeout: 30_000 });
        await expect(page.locator('app-room-cover[data-covering]')).toHaveCount(0, { timeout: 30_000 });
        await putOut(page, 2);
        await page.getByTestId('home-finish').click();
        await expect(page.locator('app-pack-room-dialog')).toHaveCount(0, { timeout: 30_000 });
        await waitForPlayerControl(page);
        // Stand by it, wherever it was put down: it is used from nearly a cell off, so every other cell will do.
        await expect.poll(() => page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            const { yardOrigin } = api.homeInteract();
            const frame = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
            for (let i = 0; i < 16; i++) {
                api.placeWalker(yardOrigin.x + ((i % 4) * 2 + 0.5) * 16, yardOrigin.y + (Math.floor(i / 4) * 2 + 0.5) * 16);
                await frame();
                if (api.homeInteract().verb === 'craft') return 'craft';
            }
            return null;
        }), { timeout: 45_000 }).toBe('craft');
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.homeInteract().swallowed)).toBe(false);
        await page.keyboard.press(key);
        await craftsHere(page);

        // Indoors, through the door.
        await page.evaluate(() => (window as any).__pmdTestApi.openDistrictStation('door'));
        const walk = page.getByTestId('pack-room-walk');
        await expect(page.locator('[data-stay="decorate"]:not([aria-disabled])')).toBeVisible({ timeout: 30_000 });
        await expect(page.locator('app-room-cover[data-covering]')).toHaveCount(0, { timeout: 30_000 });
        await walk.press('f');
        await putOut(page, 1);
        // While it is decorated the same key only moves furniture.
        await walk.press(key);
        await expect(page.locator('app-crafting-dialog')).toHaveCount(0);
        await page.getByTestId('home-finish').click();
        // It was put down before whoever lives here, who has only to turn to it.
        await expect(walk).toHaveText('Craft', { timeout: 15_000 });
        await walk.press(key);
        await craftsHere(page);
        // The room has its keys back.
        await expect(walk).toBeFocused();
    } finally {
        // The page is every test's: the packs go again with the next start.
        await page.evaluate(packs => localStorage.removeItem(packs), PACKS_AS_SHIPPED_KEY);
        await page.unroute(`${PACKS_HERE}**`);
        await openApp(page);
    }
});
