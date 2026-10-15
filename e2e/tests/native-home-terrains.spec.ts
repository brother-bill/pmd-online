import { test, expect } from '../helpers/fixtures';
import { openApp } from '../helpers/boot';
import { waitForPlayerControl, walkIntoExit } from '../helpers/walk';
import EN from '../../public/i18n/en.json';

const zones = ['safari', 'beau-plains', 'darkness-ridge', 'dragon-cave', 'energetic-forest', 'mt-cleft', 'mt-deepgreen', 'mt-discipline', 'overgrown-forest', 'peanut-swamp', 'rub-a-dub-river', 'scorched-plains', 'transform-forest', 'turtleshell-pond'] as const;
test.describe.configure({ mode: 'serial' });
for (const [index, zone] of zones.entries()) {
    test(`${zone}: real Ground picker persists into a native plot and the east road returns to town`, async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets([`feature/zone/${zone}.png`, 'objects/House_Normal.None.png']);
        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.setHomeTier(1);
            await api.earnMoney(50_000);
            await api.markStoryBeat('square.plot');
            await api.markStoryBeat('home.arrival');
        });
        expect(await page.evaluate(() => (window as any).__pmdTestApi.openDistrictStation('wareshop'))).toBe(true);
        const wares = page.locator('app-kecleon-shop-dialog');
        await wares.getByRole('tab', { name: 'Ground', exact: true }).click();
        await wares.locator('.grid [role="gridcell"] button.icon').click();
        await wares.locator('.panel-actions button').click();
        const picker = page.locator('app-terrain-picker-dialog');
        await expect(picker).toBeVisible();
        await picker.locator('ul.rows').press('Home');
        for (let step = 0; step < 7 + index; step++) await picker.locator('ul.rows').press('ArrowDown');
        const selected = picker.locator('button.card[tabindex="0"]');
        const terrain = EN.story.home.terrain[zone];
        await expect(selected.locator('.card-name')).toContainText(terrain.name);
        await selected.press('Enter');
        await expect(picker).toBeHidden();
        await wares.getByRole('button', { name: 'Leave', exact: true }).click();
        // Reload from actual IndexedDB, then enter through Play's real destination.
        await openApp(page);
        await page.getByRole('option', { name: /^play$/i }).press('Enter');
        await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
        await waitForPlayerControl(page);
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.plotBase()))
            .toMatchObject({ terrain: zone, house: 'house', houseDrawn: true });
        await expect.poll(() => page.evaluate(key => (window as any).__pmdTestApi.sceneSprites(key), `plot-${zone}-below`))
            .toContainEqual(expect.objectContaining({ texture: `plot-${zone}-below`, scaleX: 1, scaleY: 1, visible: true, alpha: 1 }));
        await test.info().attach(`${zone} native home`, { body: await page.screenshot(), contentType: 'image/png' });
        await walkIntoExit(page, 'ArrowRight', 'HubWorldScene');
        await waitForPlayerControl(page);
    });
}
