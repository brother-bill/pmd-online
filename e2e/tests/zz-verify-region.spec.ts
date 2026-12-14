import { test, expect } from '../helpers/fixtures';
import { waitForFloor } from '../helpers/boot';

// TEMPORARY verify walk for #6491 (not committed).
test('Saltlight: board by keyboard, trailhead by pad, run via the square', async ({ game }) => {
    await game.skipWithoutAssets();
    const page = game.page;
    const api = () => (window as any).__pmdTestApi;
    await page.evaluate(async () => {
        const a = (window as any).__pmdTestApi;
        await a.arrange(async () => { await a.clearDungeonsThrough(4); });
    });
    // A pad the game polls: X (2) pressed while window.__padX is true.
    await page.evaluate(() => {
        (window as any).__padX = false;
        const pad = () => ({
            id: 'fake standard pad', index: 0, connected: true, mapping: 'standard', timestamp: performance.now(),
            axes: [0, 0, 0, 0],
            buttons: Array.from({ length: 17 }, (_, i) => {
                const on = i === 2 && (window as any).__padX;
                return { pressed: on, touched: on, value: on ? 1 : 0 };
            }),
        });
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad(), null, null, null] });
    });
    expect(await page.evaluate(() => (window as any).__pmdTestApi.enterRegion('SaltlightScene'))).toBe(true);
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'SaltlightScene' && (window as any).__pmdTestApi.districtStations()?.promptReady, null, { timeout: 30000 });
    const stations = await page.evaluate(() => (window as any).__pmdTestApi.districtStations().stations);
    console.log('stations', JSON.stringify(stations));
    await page.evaluate(() => (window as any).__pmdTestApi.placeWalker(100, 150));
    await page.waitForFunction(() => (window as any).__pmdTestApi.sceneTextures('Sign.None').length > 0 || true);
    console.log('all keys', JSON.stringify([...new Set(await page.evaluate(() => (window as any).__pmdTestApi.sceneTextures('')))]));
    console.log('board sprites', JSON.stringify(await page.evaluate(() => (window as any).__pmdTestApi.sceneSprites('Mission_Board'))));
    console.log('sign sprites', JSON.stringify(await page.evaluate(() => (window as any).__pmdTestApi.sceneSprites('Sign.None'))));
    console.log('painting', JSON.stringify(await page.evaluate(() => (window as any).__pmdTestApi.sceneSprites('saltlight'))));
    await page.evaluate(() => (window as any).__pmdTestApi.placeWalker(380, 250));
    await page.screenshot({ path: '/tmp/probe/props.png' });

    // Keyboard: the board.
    await page.evaluate(() => (window as any).__pmdTestApi.placeWalker(322, 160));
    await page.waitForFunction(() => (window as any).__pmdTestApi.districtStations()?.prompt === 'board');
    await page.keyboard.press('e');
    const board = page.locator('app-bulletin-board-dialog');
    await expect(board).toBeVisible();
    console.log('board title:', (await board.locator('h2').first().textContent())?.trim());
    await page.screenshot({ path: '/tmp/probe/board.png' });
    await page.keyboard.press('Escape');
    await expect(board).toHaveCount(0);

    // Pad: the trailhead.
    await page.evaluate(() => (window as any).__pmdTestApi.placeWalker(444, 204));
    await page.waitForFunction(() => (window as any).__pmdTestApi.districtStations()?.prompt === 'trailhead');
    await page.screenshot({ path: '/tmp/probe/trailhead.png' });
    await page.evaluate(() => { (window as any).__padX = true; });
    const gate = page.locator('app-set-out-dialog');
    await expect(gate).toBeVisible();
    await page.evaluate(() => { (window as any).__padX = false; });
    const places = gate.locator('.place-list button.place .name');
    await expect(places.first()).toBeVisible();
    console.log('gate places:', (await places.allTextContents()).map(t => t.trim()).join(', '));
    await page.screenshot({ path: '/tmp/probe/gate.png' });
    await gate.locator('.place-list button.place').first().click();
    await gate.locator('[data-set-out-enter]').click();
    await page.getByRole('button', { name: /enter anyway/i }).click();
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() !== 'SaltlightScene', null, { timeout: 30000 });
    console.log('scene after gate:', await page.evaluate(() => (window as any).__pmdTestApi.currentScene()));
    await waitForFloor(page);
    const run = await page.evaluate(() => (window as any).__pmdTestApi.runState());
    console.log('run dungeon:', run?.dungeonId);
});
