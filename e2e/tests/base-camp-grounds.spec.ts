import { test, expect } from '../helpers/fixtures';
import { waitForPlayerControl, walkIntoExit } from '../helpers/walk';
import EN from '../../public/i18n/en.json';
import { closeDialog } from '../helpers/close-dialog';
import { routeWaresStock } from '../helpers/wares-stock';

/**
 * The seven camps (doc 33 §3) as a player picks one, and as the plot draws
 * each of them. Owner 2026-11-05: a base stands only on the seven camps, the
 * ground the 3D camp view is built for. Until then this file walked the
 * twenty native home zones; those maps are Friend Areas now (doc 65), and
 * `native-home-pond-ambience.spec.ts` walks two of them in the zone scene.
 *
 * ONE camp takes the whole journey: Wares' Ground tab, the terrain picker by
 * keyboard (one list, exactly seven rows), the choice in the saved
 * IndexedDB, arrival on the plot, the painting by day and by night on the
 * real canvas, and the east road home. Luminous Spring, because it is one
 * of the two wet camps and the furthest row a press at a time. Each move is
 * read back from the focused row, so a camp reordered ahead of it changes
 * how many presses it takes, never whether the walk arrives.
 *
 * The other six are a SWEEP on the same page: `pickTerrain` (the picker's
 * own write, skipping the deed and the counter) while standing on the plot
 * moves `terrains.def()`, the yard watcher (`PlotScene.watchYard`) sees the
 * wrong ground on screen, and `restageForTerrain` restarts the scene on the
 * new one, so a camp costs a CDN painting and a plot restage, not a reset.
 * What the journey also proved per camp, and why it is not repeated:
 *
 *   - picker rows, names and keys: `terrain-picker-dialog.component.spec.ts`
 *     (exactly the seven, translated in en/es/ja and selectable; open on the
 *     current ground, arrows, Home/End and Enter);
 *   - the choice persists: `home-terrain.service.spec.ts`, per camp;
 *   - a hub exit reachable from the spawn: `terrain-station-reach.spec.ts`;
 *   - the night grade: `plot-lighting.spec.ts`, per terrain.
 */
const JOURNEY = 'spring';
const SWEEP = ['forest', 'cliff', 'cavestop', 'snow', 'canyon', 'garden'] as const;
// Read only the saved IndexedDB snapshot; entering the plot must consume this choice.
function hasSavedTerrain(value: unknown, terrain: string): boolean {
    if (!value || typeof value !== 'object') return false;
    const object = value as Record<string, unknown>;
    return (object['terrain'] === terrain && Array.isArray(object['rooms'])) ||
        Object.values(object).some(child => hasSavedTerrain(child, terrain));
}

test.describe.configure({ mode: 'serial' });
test(`${JOURNEY}: the Ground picker offers the seven camps and saves one, which lights by day and night, and the east road reaches town`, async ({ game }) => {
    const zone = JOURNEY;
    const { page } = game;
    await game.skipWithoutAssets([`feature/district/${zone}.png`, 'objects/House_Normal.None.png']);
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        // With Phaser's loop asleep (`arrange`), not on the standing square.
        await api.arrange(async () => {
            await api.setHomeTier(1);
            await api.earnMoney(50_000);
            await api.markStoryBeat('square.plot');
            await api.markStoryBeat('home.arrival');
        });
    });
    // The Ground shelf is on sale only while Sudowoodo's counter is open,
    // and it is open only with api-time's day stock (#4598). His dialog
    // alone: his stall is on the base since 2026-11-21 (`wares-shelves.spec.ts`
    // walks up to it), and this journey stands in the square.
    await routeWaresStock(page);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('wareshop'))).toBe(true);
    const wares = page.locator('app-kecleon-shop-dialog');
    await wares.getByRole('tab', { name: 'Ground', exact: true }).click();
    await wares.getByRole('button', { name: /^Change of Ground,/ }).click();
    await wares.locator('.panel-actions button').click();
    const picker = page.locator('app-terrain-picker-dialog');
    await expect(picker).toBeVisible();
    // Opens with the current ground (the default camp) focused.
    await expect(picker.locator('ul.rows button.card:focus')).toHaveAttribute('aria-current', 'true');
    const terrain = EN.story.home.terrain[zone];
    // One list, and exactly the seven camps on it.
    await expect(picker.locator('ul')).toHaveCount(1);
    const focused = picker.locator('ul.rows li:has(button.card:focus)');
    await expect(focused).toHaveCount(1);
    await expect(focused).toHaveAttribute('aria-setsize', '7');
    await expect(focused).toHaveAttribute('aria-posinset', '1');
    expect(await focused.innerText()).toContain(EN.story.home.terrain.forest.name);
    // Down the list until the focused row reads the camp. Each press waits
    // for the focus to arrive one row on, so a press never races the render.
    let at = 1;
    while (!(await focused.innerText()).includes(terrain.name)) {
        expect(at, `${terrain.name} in the camps`).toBeLessThan(7);
        await page.keyboard.press('ArrowDown');
        await expect(focused).toHaveAttribute('aria-posinset', String(++at));
    }
    await page.keyboard.press('Enter');
    await expect(picker).toBeHidden();
    await closeDialog(wares);
    expect(hasSavedTerrain(await page.context().storageState({ indexedDB: true }), zone)).toBe(true);
    await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
    await waitForPlayerControl(page);
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.plotBase()))
        .toMatchObject({ terrain: zone, house: 'house', houseDrawn: true, water: true });
    await expect.poll(() => page.evaluate(key => (window as any).__pmdTestApi.sceneSprites(key), `plot-${zone}-below`))
        .toContainEqual(expect.objectContaining({ texture: `plot-${zone}-below`, scaleX: 1, scaleY: 1, visible: true, alpha: 1 }));
    expect(await page.evaluate(() => (window as any).__pmdTestApi.cameraZoom())).toBe(3);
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
    // The day baseline is a SETTLED reading: two samples in a row that agree.
    // The first frame after the override can still be the arrival's last
    // dark frame, and a baseline taken from it fails the night comparison
    // for a reason that has nothing to do with the lighting.
    let day = 0;
    await expect.poll(async () => {
        const previous = day;
        day = await luminance(12);
        return day > 0 && Math.abs(day - previous) < 1;
    }, 'the day painting settles').toBe(true);
    await test.info().attach(`${zone} day`, { body: await page.screenshot(), contentType: 'image/png' });
    await expect.poll(() => luminance(0), 'the mounted camp painting visibly darkens at night').toBeLessThan(day * 0.8);
    await test.info().attach(`${zone} night`, { body: await page.screenshot(), contentType: 'image/png' });
    await page.evaluate(() => (window as any).__pmdLighting.clear());
    await walkIntoExit(page, 'ArrowRight', 'HubWorldScene');
    await waitForPlayerControl(page);
});

test(`the other six camps stand their painting under the house: ${SWEEP.join(', ')}`, async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets([...SWEEP.map(camp => `feature/district/${camp}.png`), 'objects/House_Normal.None.png']);
    await page.evaluate(async first => {
        const api = (window as any).__pmdTestApi;
        // The writes with Phaser's loop asleep (`arrange`); the walk to the plot after.
        await api.arrange(async () => {
            await api.setHomeTier(1);
            await api.markStoryBeat('square.plot');
            await api.markStoryBeat('home.arrival');
            await api.pickTerrain(first);
        });
        await api.openPlot();
    }, SWEEP[0]);
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
    for (const [step, camp] of SWEEP.entries()) {
        // Already on the plot: the pick restages it on the new ground.
        if (step > 0) await page.evaluate(id => (window as any).__pmdTestApi.pickTerrain(id), camp);
        // The restart clears the structure before it resolves the camp, so
        // this camp's terrain with a house drawn is the NEW staging.
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.plotBase()), camp)
            .toMatchObject({ terrain: camp, house: 'house', houseDrawn: true });
        await waitForPlayerControl(page);
        await expect.poll(() => page.evaluate(key => (window as any).__pmdTestApi.sceneSprites(key), `plot-${camp}-below`), camp)
            .toContainEqual(expect.objectContaining({ texture: `plot-${camp}-below`, scaleX: 1, scaleY: 1, visible: true, alpha: 1 }));
    }
});
