import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/fixtures';

/**
 * The home editor's 2D/3D toggle (ticket #1583, step 2) — its one browser
 * seam: the real editor button, the lazy three.js chunk on a real WebGL
 * context, Phaser's loop parked under it, and the same loop running again
 * after the way back.
 *
 * Everything else is a unit spec's: where each piece stands in 3D
 * (`home-3d-layout.spec.ts`), what the room is made of
 * (`home-3d-scene.spec.ts`), the toggle's key, pad, disabled reason and
 * remembered choice (`home-editor.component.spec.ts`), the surface's chrome
 * (`home-3d-overlay.component.spec.ts`) and the chunk's size and one door
 * (`home-3d-chunk.spec.ts`).
 *
 * `BALANCE.home3dEnabled` ships off; `__pmdTestApi.home3dOverlay.enable()`
 * turns it on for this page, and `resetGame` turns it off again.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

/** Grant a piece and place it in the cabin, through the editor's own store. */
async function place(page: Page, furnitureId: string, x: number, y: number): Promise<{ placed: boolean; announcement: string | null }> {
    return page.evaluate(
        async ({ furnitureId, x, y }) => {
            const api = (window as any).__pmdTestApi;
            await api.addToBag(furnitureId, 1);
            const editor = api.homeEditor;
            if (!(await editor.open())) return { placed: false, announcement: 'editor refused to open' };
            editor.room(0);
            editor.select(furnitureId);
            editor.cursor(x, y);
            const placed = await editor.place();
            const announcement = editor.state().announcement;
            editor.close();
            return { placed, announcement };
        },
        { furnitureId, x, y },
    );
}

/** The non-blank test: how many distinct colours the canvas shows. A flat clear is one. */
async function distinctColours(page: Page, shot: Buffer): Promise<number> {
    return page.evaluate(async b64 => {
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const target = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = target.getContext('2d')!;
        context.drawImage(bitmap, 0, 0);
        const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
        const colours = new Set<number>();
        for (let i = 0; i < pixels.length; i += 4) colours.add((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]);
        return colours.size;
    }, shot.toString('base64'));
}

test('the editor shows the room in 3D and comes back to 2D with Phaser awake', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets(['objects/Chair_Wood.None.png', 'objects/Table_Wood.None.png', 'objects/Clock_Wall.None.png']);

    // A cabin (tier 0 is a tent, which has no grid) on the plot.
    await page.evaluate(() => (window as any).__pmdTestApi.setHomeTier(1));
    await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'PlotScene' && !!(window as any).__pmdTestApi.playerPos(),
        undefined,
        { timeout: 60_000 },
    );

    // Three kinds of piece: two cards (one a surface host) and a wall decal.
    for (const [id, x, y] of [['chair_wood', 1, 2], ['table', 4, 2], ['clock', 2, 0]] as const) {
        const result = await place(page, id, x, y);
        expect(result.placed, `${id} was refused: ${result.announcement}`).toBe(true);
    }

    await expect(async () => {
        expect(await page.evaluate(() => (window as any).__pmdTestApi.openPlotHouse())).toBe(true);
    }).toPass({ timeout: 60_000 });
    expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('HomeRoomScene');

    await page.evaluate(() => (window as any).__pmdTestApi.home3dOverlay.enable());
    expect(await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.open())).toBe(true);
    const placed = await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().placed.length);
    expect(placed).toBe(3);

    // The editor's own button: native, named, not pressed in 2D.
    const toggle = page.getByRole('button', { name: '3D view', exact: true });
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(toggle).toBeEnabled();
    await toggle.click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('pmd:home-renderer'))).toBe('3d');

    const dialog = page.getByRole('dialog', { name: 'Your home in 3D' });
    await expect(dialog).toBeVisible();
    const canvas = dialog.getByRole('img', { name: /in three dimensions/ });
    await expect(canvas).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.home3d?.state().frames ?? 0)).toBeGreaterThan(1);

    // Phaser is parked while three.js draws.
    expect(await page.evaluate(() => (window as any).__pmdTestApi.phaserLoop().running)).toBe(false);

    // The furniture count, from the live renderer: every placed piece, by kind.
    const state = await page.evaluate(() => (window as any).__pmdTestApi.home3d.state());
    expect(state.furniture).toBe(placed);
    expect(state.cards).toBe(2);
    expect(state.wallDecals).toBe(1);
    // The canvas's name is the room, not the camera.
    await expect(canvas).toHaveAccessibleName(/Main Room in three dimensions, 8 by 6 squares\. Furniture: .*Table/);

    // Non-blank: the textures land on a real context.
    await expect.poll(async () => distinctColours(page, await canvas.screenshot()), {
        message: 'the WebGL canvas is not a flat clear',
    }).toBeGreaterThan(32);
    const bench = await page.evaluate(async () => (window as any).__pmdTestApi.home3d.bench(300));
    expect(bench.frames).toBeGreaterThan(0);
    expect(bench.drawCalls).toBeGreaterThan(0);

    // Back to 2D through the 3D chrome's mirror, remembered on the device.
    const frameBefore = await page.evaluate(() => (window as any).__pmdTestApi.phaserLoop().frame);
    await dialog.getByRole('button', { name: '2D view' }).click();
    await expect(dialog).toBeHidden();
    expect(await page.evaluate(() => (window as any).__pmdTestApi.home3dOverlay.isOpen())).toBe(false);
    expect(await page.evaluate(() => localStorage.getItem('pmd:home-renderer'))).toBe('2d');
    expect(await page.evaluate(() => (window as any).__pmdTestApi.home3d ?? null)).toBeNull();

    // …and Phaser is awake: running, and its frame counter moving again.
    expect(await page.evaluate(() => (window as any).__pmdTestApi.phaserLoop().running)).toBe(true);
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.phaserLoop().frame)).toBeGreaterThan(frameBefore);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('HomeRoomScene');
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
});
