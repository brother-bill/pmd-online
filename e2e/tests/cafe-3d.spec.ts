import { expect, test } from '../helpers/fixtures';
import { enterNorth } from '../helpers/boot';
import { waitForPlayerControl } from '../helpers/walk';

/**
 * Café 3D's one browser seam (doc 48): real second door, lazy WebGL canvas,
 * kitchen movement and interaction. Rules stay in the scoped unit specs.
 *
 * The café is a full-view overlay over the canvas, not a dialog (owner
 * playtest 2026-09-27), and its lobby, day card and results are panels over
 * the kitchen, each still a `dialog` by role and name. Interpolation is the
 * unit spec's (`cafe-3d-interpolation.spec.ts`).
 */
test('the 3D door draws the kitchen, moves one cell and picks up an ingredient', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets([
        'feature/district/north.png',
        'tilesets/TinyWoods/dungeon-atlas.png',
        'tilesets/TinyWoods/dungeon-atlas.json',
    ]);
    await page.evaluate(() => (window as any).__pmdTestApi.markStoryBeat('square.restaurant'));
    await enterNorth(page);
    await waitForPlayerControl(page, 30_000);
    await page.evaluate(() => { void (window as any).__pmdTestApi.openDistrictStation('restaurant-3d'); });
    await expect.poll(() => page.evaluate(() => localStorage.getItem('pmd:cafe-renderer'))).toBe('3d');

    const lobby = page.getByRole('dialog', { name: "Chef's table" });
    await expect(lobby).toBeVisible();
    await lobby.getByRole('button', { name: 'Solo', exact: true }).click();
    await expect(lobby).toBeHidden();

    const dialog = page.getByRole('dialog', { name: "Spinda's Café in 3D" });
    await expect(dialog.getByRole('heading', { name: "Spinda's Café in 3D" })).toBeVisible();
    // Full view: the surface covers the viewport, not a pane in the middle of it.
    expect(await page.evaluate(() => (window as any).__pmdTestApi.cafe3dOverlay.isOpen())).toBe(true);
    const viewport = page.viewportSize()!;
    const surface = await dialog.boundingBox();
    expect(surface!.width).toBeGreaterThanOrEqual(viewport.width - 1);
    expect(surface!.height).toBeGreaterThanOrEqual(viewport.height - 1);
    const canvas = dialog.getByRole('img', { name: /three-dimensional kitchen/i });
    await expect(canvas).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.cafe3d?.state().frames ?? 0)).toBeGreaterThan(0);
    const dayCard = page.getByRole('dialog', { name: /Day 1 — Opening Day/ });
    await expect(dayCard).toBeVisible();
    await dayCard.getByRole('button', { name: "Let's cook!", exact: true }).click();
    await expect(dayCard).toBeHidden();

    const quality = dialog.getByRole('group', { name: 'Detail' });
    await quality.getByRole('button', { name: 'Light', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.cafe3d.state().quality)).toBe('light');
    await quality.getByRole('button', { name: 'Full', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.cafe3d.state().quality)).toBe('full');
    const bench = await page.evaluate(async () => (window as any).__pmdTestApi.cafe3d.bench(500));
    expect(bench.frames, 'the live renderer produced benchmark frames').toBeGreaterThan(0);
    expect(bench.bufferPx.width).toBeGreaterThan(0);
    expect(bench.drawCalls).toBeGreaterThan(0);
    expect(bench.triangles).toBeGreaterThan(0);

    const distinct = await canvas.screenshot().then(shot => page.evaluate(async b64 => {
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const target = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = target.getContext('2d')!;
        context.drawImage(bitmap, 0, 0);
        const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
        const colours = new Set<number>();
        for (let i = 0; i < pixels.length; i += 4) colours.add((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]);
        return colours.size;
    }, shot.toString('base64')));
    expect(distinct, 'the WebGL canvas is not a flat clear').toBeGreaterThan(32);

    await canvas.focus();
    const start = await page.evaluate(() => (window as any).__pmdTestApi.cafe3d.state().cell);
    // Step left onto the column of the third stocked crate. The crate directly
    // above the spawn is deliberately empty for the default three-dish menu.
    await page.keyboard.down('ArrowLeft');
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.cafe3d.state().cell)).not.toBe(start);
    await page.keyboard.up('ArrowLeft');
    const moved = await page.evaluate(() => (window as any).__pmdTestApi.cafe3d.state().cell);
    expect(moved).not.toBe(start);

    // Continue to the crate row, where the machine's own collision stops us,
    // then Enter sends the existing `ia` intent (Space is the Work action).
    await page.keyboard.down('ArrowUp');
    let previous: { tick: number; x: number; y: number } | undefined;
    await expect.poll(async () => {
        const current = await page.evaluate(() => {
            const state = (window as any).__pmdTestApi.cafe3d.state();
            return { tick: state.tick as number, x: state.x as number, y: state.y as number };
        });
        if (!previous || current.tick === previous.tick) {
            previous = current;
            return false;
        }
        const stopped = current.x === previous.x && current.y === previous.y;
        previous = current;
        return stopped;
    }).toBe(true);
    await page.keyboard.up('ArrowUp');
    let released: { tick: number; x: number; y: number; face: number } | undefined;
    await expect.poll(async () => {
        const current = await page.evaluate(() => {
            const state = (window as any).__pmdTestApi.cafe3d.state();
            return { tick: state.tick as number, x: state.x as number, y: state.y as number, face: state.face as number };
        });
        if (!released || current.tick === released.tick) {
            released = current;
            return false;
        }
        const settled = current.x === released.x && current.y === released.y && current.face === released.face;
        released = current;
        return settled;
    }).toBe(true);
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.cafe3d.state().held)).toBeGreaterThanOrEqual(0);
    await expect(canvas).toHaveAccessibleName(/holding an ingredient/i);

    const capture = async (name: string, azimuth: number, night: boolean) => {
        const before = await page.evaluate(() => (window as any).__pmdTestApi.cafe3d.state().frames);
        await page.evaluate(([az, dark]) => (window as any).__pmdTestApi.cafe3d.view(az, dark), [azimuth, night] as const);
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.cafe3d.state().frames)).toBeGreaterThan(before + 1);
        await canvas.screenshot({ path: `../docs/handoffs/${name}.png` });
    };
    await capture('2026-09-25-cafe3d-front-day', 0.35, false);
    await capture('2026-09-25-cafe3d-side-day', 1.75, false);
    await capture('2026-09-25-cafe3d-front-night', 0.35, true);
    await capture('2026-09-25-cafe3d-side-night', 1.75, true);

    // The full view is magnified: its bar must keep the exit on screen.
    const leave = dialog.getByRole('button', { name: 'Leave café', exact: true });
    await expect(leave).toBeInViewport();
    await leave.click();
    await expect(dialog).toBeHidden();
    expect(await page.evaluate(() => (window as any).__pmdTestApi.cafe3dOverlay.isOpen())).toBe(false);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('DistrictNorthScene');

    // Context loss must close the renderer cleanly and wake Phaser. Reopen it
    // twice to catch lifecycle leaks that only appear after remounting.
    for (let cycle = 0; cycle < 2; cycle++) {
        await page.evaluate(() => { void (window as any).__pmdTestApi.openDistrictStation('restaurant-3d'); });
        const nextLobby = page.getByRole('dialog', { name: "Chef's table" });
        await expect(nextLobby).toBeVisible();
        await nextLobby.getByRole('button', { name: 'Solo', exact: true }).click();
        await expect(nextLobby).toBeHidden();
        const nextDay = page.getByRole('dialog', { name: /Day 1 — Opening Day/ });
        await expect(nextDay).toBeVisible();
        await nextDay.getByRole('button', { name: "Let's cook!", exact: true }).click();
        await expect(nextDay).toBeHidden();
        const nextDialog = page.getByRole('dialog', { name: "Spinda's Café in 3D" });
        const nextCanvas = nextDialog.getByRole('img', { name: /three-dimensional kitchen/i });
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.cafe3d?.state().frames ?? 0)).toBeGreaterThan(0);
        const cycleBench = await page.evaluate(async () => (window as any).__pmdTestApi.cafe3d.bench(250));
        expect(cycleBench.frames).toBeGreaterThan(0);
        const prevented = await nextCanvas.evaluate(element => {
            const event = new Event('webglcontextlost', { cancelable: true });
            element.dispatchEvent(event);
            return event.defaultPrevented;
        });
        expect(prevented, 'the scene owns and prevents the context-loss event').toBe(true);
        const fallback = nextDialog.locator('.interrupted');
        await expect(fallback).toBeVisible();
        await fallback.getByRole('button', { name: 'Leave café', exact: true }).click();
        await expect(nextDialog).toBeHidden();
        expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('DistrictNorthScene');
    }
});
