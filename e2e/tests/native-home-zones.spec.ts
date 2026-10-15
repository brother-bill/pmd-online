import { test, expect } from '../helpers/fixtures';
import { waitForPlayerControl, walkIntoExit } from '../helpers/walk';
import EN from '../../public/i18n/en.json';

const zones = ['safari', 'beau-plains', 'darkness-ridge', 'dragon-cave', 'energetic-forest', 'mt-cleft', 'mt-deepgreen', 'mt-discipline', 'overgrown-forest', 'peanut-swamp', 'rub-a-dub-river', 'scorched-plains', 'transform-forest', 'turtleshell-pond', 'frigid-cavern', 'poison-swamp', 'flyaway-forest', 'sky-blue-plains', 'boulder-cave', 'magnetic-quarry'] as const;
// Read only the saved IndexedDB snapshot; entering the plot must consume this choice.
function hasSavedTerrain(value: unknown, terrain: string): boolean {
    if (!value || typeof value !== 'object') return false;
    const object = value as Record<string, unknown>;
    return (object['terrain'] === terrain && Array.isArray(object['rooms'])) ||
        Object.values(object).some(child => hasSavedTerrain(child, terrain));
}

test.describe.configure({ mode: 'serial' });
for (const [index, zone] of zones.entries()) {
    test(`${zone}: Ground picker saves, native home lights by day and night, east road reaches town`, async ({ game }) => {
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
        expect(hasSavedTerrain(await page.context().storageState({ indexedDB: true }), zone)).toBe(true);
        await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
        await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
        await waitForPlayerControl(page);
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.plotBase()))
            .toMatchObject({ terrain: zone, house: 'house', houseDrawn: true });
        await expect.poll(() => page.evaluate(key => (window as any).__pmdTestApi.sceneSprites(key), `plot-${zone}-below`))
            .toContainEqual(expect.objectContaining({ texture: `plot-${zone}-below`, scaleX: 1, scaleY: 1, visible: true, alpha: 1 }));
        expect(await page.evaluate(() => (window as any).__pmdTestApi.cameraZoom())).toBe(4);
        if (zone === 'rub-a-dub-river') {
            await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.sceneSprites('district-ground:')))
                .toContainEqual(expect.objectContaining({ visible: true, alpha: 1 }));
        }
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.cameraEffects()))
            .toMatchObject({ fading: false, alpha: 1 });
        const luminance = async (hour: number): Promise<number> => {
            const before = await page.evaluate(h => {
                (window as any).__pmdLighting.setHour(h);
                return (window as any).__pmdTestApi.phaserLoop().frame;
            }, hour);
            await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.phaserLoop().frame))
                .toBeGreaterThan(before + 1);
            // The renderer samples its real clock on update. Poll actual canvas
            // pixels below rather than claiming the override proves a repaint.
            const png = await page.locator('canvas').screenshot();
            return page.evaluate(async data => {
                const image = new Image();
                image.src = `data:image/png;base64,${data}`;
                await image.decode();
                const canvas = document.createElement('canvas');
                canvas.width = image.width; canvas.height = image.height;
                const context = canvas.getContext('2d')!;
                context.drawImage(image, 0, 0);
                const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
                let sum = 0;
                for (let offset = 0; offset < rgba.length; offset += 4) {
                    sum += rgba[offset] * 0.2126 + rgba[offset + 1] * 0.7152 + rgba[offset + 2] * 0.0722;
                }
                return sum / (canvas.width * canvas.height);
            }, png.toString('base64'));
        };
        let day = 0;
        await expect.poll(async () => day = await luminance(12)).toBeGreaterThan(0);
        await test.info().attach(`${zone} day`, { body: await page.screenshot(), contentType: 'image/png' });
        await expect.poll(() => luminance(0), 'the mounted native painting visibly darkens at night').toBeLessThan(day * 0.8);
        await test.info().attach(`${zone} night`, { body: await page.screenshot(), contentType: 'image/png' });
        await page.evaluate(() => (window as any).__pmdLighting.clear());
        await walkIntoExit(page, 'ArrowRight', 'HubWorldScene');
        await waitForPlayerControl(page);
    });
}
