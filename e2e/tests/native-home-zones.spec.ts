import { test, expect } from '../helpers/fixtures';
import { waitForPlayerControl, walkIntoExit } from '../helpers/walk';
import EN from '../../public/i18n/en.json';
import { closeDialog } from '../helpers/close-dialog';

/**
 * The twenty native home zones (doc 33 §3) as a player gets one, and as the
 * plot draws each of them.
 *
 * ONE zone takes the whole journey: Wares' Ground tab, the terrain picker by
 * keyboard, the choice in the saved IndexedDB, arrival on the plot, the
 * painting by day and by night on the real canvas, and the east road home.
 * Rub-a-Dub River, because it also carries the `district-ground:` sprite.
 * The picker is two lists (#2613): Left to the habitats, down to Rivers,
 * Right into its grounds, down to the zone, Enter. Each move is read back
 * from the focused row, so a habitat or ground added ahead of the river
 * changes how many presses it takes, never whether the walk arrives.
 *
 * The other nineteen are a SWEEP on the same page: `pickTerrain` (the
 * picker's own write, skipping the deed and the counter), arrive, and read
 * the base and its painting off the display list. That is the part only a
 * browser can say per zone — the CDN painting standing in a live PlotScene.
 * What the journey also proved per zone, and why it is no longer repeated:
 *
 *   - picker habitats, names and keys: `terrain-picker-dialog.component.spec.ts`
 *     (every ground exactly once under its first zone tag, translated in
 *     en/es/ja and selectable; open on the current ground, Left/Right,
 *     Home/End and Enter);
 *   - the choice persists: `home-terrain.service.spec.ts`, per zone;
 *   - zoom 4: `terrain-descriptor.spec.ts`, per zone;
 *   - a hub exit reachable from the spawn, by holding the road-home key:
 *     `terrain-station-reach.spec.ts` on `src/testing/station-reach.ts`;
 *   - the night grade on the mounted painting: `plot-lighting.spec.ts`
 *     ("a native home-zone plot after dark"), per zone. The grade does not
 *     vary by terrain, so one canvas-luminance proof (the journey) is enough.
 *
 * The sweep enters the plot ONCE per test and then switches ground in place:
 * `pickTerrain` while standing on the plot moves `terrains.def()`, the yard
 * watcher (`PlotScene.watchYard`) sees the wrong ground on screen, and
 * `restageForTerrain` restarts the scene on the new one. So a zone costs a
 * CDN painting and a plot restage, not a reset, the square, the friend-plot
 * signs and show homes, and a plot build — which is what put sweep 1 of 2
 * (ten zones a reset each) over the 90s budget. Each part is still at most
 * `SWEEP_PART` zones, so a slow runner has room: one reset and one entry
 * from the square per test, then a restage per zone. Ten since 2026-10-18,
 * not five: CI run 39088928612 spent ~62s on the four parts of five, most
 * of it the reset and the plot entry each part pays, so two parts of ten
 * restage the same nineteen for half the entries, well inside 90s each.
 */
const zones = ['safari', 'beau-plains', 'darkness-ridge', 'dragon-cave', 'energetic-forest', 'mt-cleft', 'mt-deepgreen', 'mt-discipline', 'overgrown-forest', 'peanut-swamp', 'rub-a-dub-river', 'scorched-plains', 'transform-forest', 'turtleshell-pond', 'frigid-cavern', 'poison-swamp', 'flyaway-forest', 'sky-blue-plains', 'boulder-cave', 'magnetic-quarry'] as const;
// Read only the saved IndexedDB snapshot; entering the plot must consume this choice.
function hasSavedTerrain(value: unknown, terrain: string): boolean {
    if (!value || typeof value !== 'object') return false;
    const object = value as Record<string, unknown>;
    return (object['terrain'] === terrain && Array.isArray(object['rooms'])) ||
        Object.values(object).some(child => hasSavedTerrain(child, terrain));
}

const JOURNEY = 'rub-a-dub-river';
const SWEEP = zones.filter(zone => zone !== JOURNEY);
const SWEEP_PART = 10;
const PARTS = Array.from({ length: Math.ceil(SWEEP.length / SWEEP_PART) }, (_, part) =>
    SWEEP.slice(part * SWEEP_PART, (part + 1) * SWEEP_PART));

test.describe.configure({ mode: 'serial' });
test(`${JOURNEY}: Ground picker saves, native home lights by day and night, east road reaches town`, async ({ game }) => {
    const zone = JOURNEY;
    const { page } = game;
    await game.skipWithoutAssets([`feature/zone/${zone}.png`, 'objects/House_Normal.None.png']);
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
    expect(await page.evaluate(() => (window as any).__pmdTestApi.openDistrictStation('wareshop'))).toBe(true);
    const wares = page.locator('app-kecleon-shop-dialog');
    await wares.getByRole('tab', { name: 'Ground', exact: true }).click();
    await wares.getByRole('button', { name: /^Change of Ground,/ }).click();
    await wares.locator('.panel-actions button').click();
    const picker = page.locator('app-terrain-picker-dialog');
    await expect(picker).toBeVisible();
    // Opens with the current ground (the default camp) focused.
    await expect(picker.locator('ul.rows button.card:focus')).toHaveAttribute('aria-current', 'true');
    const terrain = EN.story.home.terrain[zone];
    // Down a list until the focused row reads `name`. Each press waits for
    // the focus to arrive one row on, so a press never races the render.
    const walkTo = async (list: string, row: string, name: string) => {
        const focused = picker.locator(`${list} li:has(${row}:focus)`);
        await expect(focused).toHaveCount(1);
        const total = Number(await focused.getAttribute('aria-setsize'));
        let at = Number(await focused.getAttribute('aria-posinset'));
        while (!(await focused.innerText()).includes(name)) {
            expect(at, `${name} in ${list}`).toBeLessThan(total);
            await page.keyboard.press('ArrowDown');
            await expect(focused).toHaveAttribute('aria-posinset', String(++at));
        }
    };
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Home');
    await expect(picker.locator('ul.habitats li:has(button.habitat:focus)')).toHaveAttribute('aria-posinset', '1');
    await walkTo('ul.habitats', 'button.habitat', EN.story.home.terrain.habitats.river);
    await page.keyboard.press('ArrowRight');
    await walkTo('ul.rows', 'button.card', terrain.name);
    await page.keyboard.press('Enter');
    await expect(picker).toBeHidden();
    await closeDialog(wares);
    expect(hasSavedTerrain(await page.context().storageState({ indexedDB: true }), zone)).toBe(true);
    await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
    await waitForPlayerControl(page);
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.plotBase()))
        .toMatchObject({ terrain: zone, house: 'house', houseDrawn: true });
    await expect.poll(() => page.evaluate(key => (window as any).__pmdTestApi.sceneSprites(key), `plot-${zone}-below`))
        .toContainEqual(expect.objectContaining({ texture: `plot-${zone}-below`, scaleX: 1, scaleY: 1, visible: true, alpha: 1 }));
    expect(await page.evaluate(() => (window as any).__pmdTestApi.cameraZoom())).toBe(4);
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.sceneSprites('district-ground:')))
        .toContainEqual(expect.objectContaining({ visible: true, alpha: 1 }));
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

for (const [part, sweep] of PARTS.entries()) {
    test(`native home zones, sweep ${part + 1} of ${PARTS.length}: ${sweep[0]} to ${sweep[sweep.length - 1]} stand their painting under the house`, async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets([...sweep.map(zone => `feature/zone/${zone}.png`), 'objects/House_Normal.None.png']);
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
        }, sweep[0]);
        await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
        for (const [step, zone] of sweep.entries()) {
            // Already on the plot: the pick restages it on the new ground.
            if (step > 0) await page.evaluate(id => (window as any).__pmdTestApi.pickTerrain(id), zone);
            // The restart clears the structure before it resolves the camp, so
            // this zone's terrain with a house drawn is the NEW staging.
            await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.plotBase()), zone)
                .toMatchObject({ terrain: zone, house: 'house', houseDrawn: true });
            await waitForPlayerControl(page);
            await expect.poll(() => page.evaluate(key => (window as any).__pmdTestApi.sceneSprites(key), `plot-${zone}-below`), zone)
                .toContainEqual(expect.objectContaining({ texture: `plot-${zone}-below`, scaleX: 1, scaleY: 1, visible: true, alpha: 1 }));
        }
    });
}
