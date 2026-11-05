import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';
import { waitForPlayerControl, walkIntoExit } from '../helpers/walk';
import { closeDialog } from '../helpers/close-dialog';
import EN from '../../public/i18n/en.json';

/**
 * A save from before only the seven camps were offered (owner 2026-11-05).
 *
 * Until then a base could stand on any home-zone map, and the plot grant
 * put new saves on the partner's friend area, so saves out there still say
 * a zone. Such a save must not be stranded and must not lose its yard: it
 * arrives on the camp nearest the zone, and that first arrival offers ONE
 * free Change of Ground. Leaving the picker keeps the camp it stood on, and
 * the next arrival offers nothing.
 *
 * Unit specs pin the rule per zone (`home-terrain.service.spec.ts`: nearest
 * camp, stale, settled once, layout untouched) and the plot's ask
 * (`plot-ground-offer.spec.ts`). Only a browser shows the seam: the real
 * save in IndexedDB, the plot loading the camp's map rather than the zone's,
 * the picker opening by itself after the arrival on the real fade, and the
 * save as it is after it closes.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

interface SavedRoom { id: string; placed: unknown[] }
interface SavedHome { terrain?: string; rooms?: SavedRoom[]; tier?: number }

/**
 * The layout did not move: every room but the yard is exactly as it was, and
 * every piece that stood in the yard still stands where it stood. The new
 * camp may ADD its own flower beds to free cells on the first arrival
 * (`seedCampFlowers`, once per camp, as any Change of Ground does), so the
 * yard is held to a superset rather than an equal.
 */
function expectLayoutKept(after: SavedHome | undefined, before: SavedHome): void {
    const others = (home: SavedHome | undefined) => (home?.rooms ?? []).filter(room => room.id !== 'yard');
    const yard = (home: SavedHome | undefined) => (home?.rooms ?? []).find(room => room.id === 'yard');
    expect(others(after)).toEqual(others(before));
    expect(yard(after)?.placed).toEqual(expect.arrayContaining(yard(before)!.placed));
}

/** The saved home, read from Playwright's real IndexedDB snapshot. */
function savedHome(value: unknown): SavedHome | undefined {
    if (!value || typeof value !== 'object') return undefined;
    const object = value as Record<string, unknown>;
    if (object['id'] === 'main' && Array.isArray(object['rooms']) && typeof object['terrain'] === 'string') {
        return Object.fromEntries(Object.entries(object).filter(([key]) => !key.startsWith('_'))) as SavedHome;
    }
    for (const child of Object.values(object)) {
        const found = savedHome(child);
        if (found) return found;
    }
    return undefined;
}

async function readSave(page: Page): Promise<SavedHome | undefined> {
    return savedHome(await page.context().storageState({ indexedDB: true }));
}

/** The plot's arrival is over: faded in, and its home story no longer pending. */
async function arrivalSettled(page: Page): Promise<void> {
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.cameraEffects()))
        .toMatchObject({ fading: false, alpha: 1 });
    await expect.poll(() => page.evaluate(() => {
        const scenes = (window as any).__pmdTestApi.resetLifecycleState() as { key: string; pending: string[] }[];
        return scenes.filter(scene => scene.key === 'PlotScene').flatMap(scene => scene.pending);
    })).toEqual([]);
}

test('an old save on a home zone lands on the nearest camp with its yard, and is offered one free Change of Ground', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets([
        'feature/district/cliff.png', 'feature/district/forest.png', 'objects/House_Normal.None.png',
    ]);
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        // With Phaser's loop asleep (`arrange`): a cabin on a camp.
        await api.arrange(async () => {
            await api.setHomeTier(1);
            await api.markStoryBeat('square.plot');
            await api.markStoryBeat('home.arrival');
            await api.pickTerrain('forest');
        });
    });
    // A yard with something in it, planted the way the F3 menu plants it.
    await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
    await arrivalSettled(page);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.plantStarterGarden()))
        .toMatchObject({ planted: expect.any(Number) });
    await waitForPlayerControl(page);
    await walkIntoExit(page, 'ArrowRight', 'HubWorldScene');
    await waitForPlayerControl(page);
    // Then the save's ground written raw, the way an older build left it.
    await page.evaluate(() => (window as any).__pmdTestApi.seedSavedTerrain('mt-cleft'));
    await expect.poll(async () => (await readSave(page))?.terrain).toBe('mt-cleft');
    const before = (await readSave(page))!;
    expect(before.rooms?.find(room => room.id === 'yard')?.placed.length).toBeGreaterThan(0);
    const money = await page.evaluate(async () => (await (window as any).__pmdTestApi.getProfile()).money);

    await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
    // Mt. Cleft is a mountain: the base stands on the Cliff Camp's map.
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.plotBase()))
        .toMatchObject({ terrain: 'cliff', house: 'house', houseDrawn: true });
    await expect.poll(() => page.evaluate(key => (window as any).__pmdTestApi.sceneSprites(key), 'plot-cliff-below'))
        .toContainEqual(expect.objectContaining({ texture: 'plot-cliff-below', visible: true, alpha: 1 }));
    expect(await page.evaluate(key => (window as any).__pmdTestApi.sceneSprites(key), 'plot-mt-cleft-below')).toEqual([]);

    // The free re-pick opens by itself after the arrival, on the camp it stands on.
    const picker = page.locator('app-terrain-picker-dialog');
    await expect(picker).toBeVisible();
    await expect(picker.getByRole('note')).toHaveText(
        EN.story.home.terrain.intro.moved.replace('{{camp}}', EN.story.home.terrain.cliff.name),
    );
    const focused = picker.locator('ul.rows li:has(button.card:focus)');
    await expect(focused).toHaveAttribute('aria-setsize', '7');
    await expect(focused.locator('button.card')).toHaveAttribute('aria-current', 'true');
    expect(await focused.innerText()).toContain(EN.story.home.terrain.cliff.name);
    // The move kept the layout: nothing in the yard was moved or lost.
    expectLayoutKept(await readSave(page), before);

    // Leave it where it is: the camp it stood on is written in the zone's place.
    await closeDialog(picker);
    await expect.poll(async () => (await readSave(page))?.terrain).toBe('cliff');
    const after = (await readSave(page))!;
    expectLayoutKept(after, before);
    expect(after.tier).toBe(1);
    expect(await page.evaluate(async () => (await (window as any).__pmdTestApi.getProfile()).money)).toBe(money);
    await arrivalSettled(page);

    // Out and back in: the offer was made once, and is not made again.
    await waitForPlayerControl(page);
    await walkIntoExit(page, 'ArrowRight', 'HubWorldScene');
    await waitForPlayerControl(page);
    await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.plotBase()))
        .toMatchObject({ terrain: 'cliff', houseDrawn: true });
    await arrivalSettled(page);
    await expect(picker).toHaveCount(0);
    expect((await readSave(page))?.terrain).toBe('cliff');
});

/** Each yard piece by identity and cell: what a re-entry must not change. */
function yardPieces(home: SavedHome | undefined): unknown[] {
    const placed = (home?.rooms ?? []).find(room => room.id === 'yard')?.placed ?? [];
    return (placed as { instanceId: string; furnitureId: string; x: number; y: number }[])
        .map(({ instanceId, furnitureId, x, y }) => ({ instanceId, furnitureId, x, y }))
        .sort((a, b) => a.instanceId.localeCompare(b.instanceId));
}

test('the starter garden is all still there after leaving and coming back twice', async ({ game }) => {
    // Until 2026-11-05 the debug planting laid 2×2 beds one cell apart: the
    // write took them, and the first re-entry's reconcile evicted every
    // other one (4 beds became 2).
    const { page } = game;
    await game.skipWithoutAssets(['feature/district/forest.png', 'objects/House_Normal.None.png']);
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        await api.arrange(async () => {
            await api.setHomeTier(1);
            await api.markStoryBeat('square.plot');
            await api.markStoryBeat('home.arrival');
            await api.pickTerrain('forest');
        });
    });
    await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
    await arrivalSettled(page);
    const seeded = yardPieces(await readSave(page)).length;
    const { planted } = await page.evaluate(() => (window as any).__pmdTestApi.plantStarterGarden());
    expect(planted).toBeGreaterThan(1);
    await expect.poll(async () => yardPieces(await readSave(page)).length).toBe(seeded + planted);
    const garden = yardPieces(await readSave(page));

    for (let visit = 0; visit < 2; visit++) {
        await waitForPlayerControl(page);
        await walkIntoExit(page, 'ArrowRight', 'HubWorldScene');
        await waitForPlayerControl(page);
        await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
        await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
        await arrivalSettled(page);
        expect(yardPieces(await readSave(page))).toEqual(garden);
    }
});
