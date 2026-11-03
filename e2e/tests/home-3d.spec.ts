import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../helpers/fixtures';
import { openApp, playFromMenu } from '../helpers/boot';
import { controlsUnderDock } from '../helpers/hud-dock';
import { advanceReadyLine } from '../helpers/tutorial-story';
import { leanInto, requirePlayerPos, waitForPlayerControl } from '../helpers/walk';
import { getFurnitureDef } from '../../src/app/shared/config/furniture-registry';

/**
 * The home editor's 2D/3D toggle (ticket #1583) — its browser seams: the
 * real editor button, the lazy three.js chunk on a real WebGL context,
 * Phaser's loop parked under it and running again after the way back
 * (step 2), and since step 3 EDITING in 3D — a piece placed by keyboard
 * and one placed by a real pointer on the canvas (the raycaster, on a real
 * camera and a real layout), both drawn by the 2D room once Escape has
 * taken the player back to it.
 *
 * Everything else is a unit spec's: where each piece stands in 3D
 * (`home-3d-layout.spec.ts`), what the room is made of
 * (`home-3d-scene.spec.ts`), the toggle's key, pad, disabled reason and
 * remembered choice (`home-editor.component.spec.ts`), the surface's chrome
 * (`home-3d-overlay.component.spec.ts`), the chunk's size and one door
 * (`home-3d-chunk.spec.ts`), the pick mapping (`home-3d-pick.spec.ts`), the
 * keyboard / pad / touch / mouse matrix (`home-3d-input.matrix.spec.ts`)
 * and the names, live region and focus return (`home-3d-a11y.spec.ts`).
 *
 * Since B3D-10 (ticket #3303) the last test walks the Forest CAMP in 3D:
 * the camp's own view, mounted in place over a simulating Phaser. Its unit
 * twins are `features/camp-3d/` (the view, its input, its names, its chunk)
 * and `overlays/camp-3d/` (the host and the dock's toggle). Since #3531 it
 * also switches Settings → Video from High to Low through the real menu
 * and watches the open camp swap its model tier; the presets, Auto and the
 * tier fallback are `graphics-settings.spec.ts`, `graphics-settings.service.spec.ts`,
 * `model-tiers.spec.ts` and `pmd-model-library.spec.ts`.
 *
 * `BALANCE.home3dEnabled` ships on since step 3; the tests still call
 * `__pmdTestApi.home3dOverlay.enable()`, which is a no-op with it on and
 * keeps them meaningful if the flag is ever turned back off.
 */

test.describe.configure({ mode: 'serial' });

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

/**
 * The canvas as the page composites it: a page screenshot clipped to its
 * box. Not `locator.screenshot()`, which first waits for the element to
 * hold still over animation frames (Playwright's stability check) and then
 * for a frame to capture. Each of those is one whole camp frame, and on
 * CI's software rasteriser a camp frame is seconds: build-sites 41593141075's
 * first element screenshot did not come back in the poll's ten seconds, so
 * the poll never saw a colour count at all.
 */
async function canvasShot(page: Page, canvas: Locator): Promise<Buffer> {
    const box = await canvas.boundingBox();
    if (!box) throw new Error('the canvas has no box');
    return page.screenshot({ clip: box });
}

test('a fresh renderer preference survives reload and opens a real 3D canvas on house entry', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets();
    // The shared fixture deliberately chose 2D. Only this fresh-device test
    // clears that choice; removing storage alone would leave its live signal.
    expect(await page.evaluate(() => (window as any).__pmdTestApi.homeRendererPreference.state()))
        .toEqual({ choice: '2d', renderer: '2d' });
    await page.evaluate(() => (window as any).__pmdTestApi.homeRendererPreference.clear());
    expect(await page.evaluate(() => (window as any).__pmdTestApi.homeRendererPreference.state()))
        .toEqual({ choice: null, renderer: '3d' });
    expect(await page.evaluate(() => localStorage.getItem('pmd:home-renderer'))).toBeNull();

    // A real reload must reconstruct the default, without the fixture's reset
    // writing 2D again. openApp owns the boot and waits for the debug API.
    await openApp(page);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.homeRendererPreference.state()))
        .toEqual({ choice: null, renderer: '3d' });
    expect(await page.evaluate(() => localStorage.getItem('pmd:home-renderer'))).toBeNull();
    await playFromMenu(page);

    // The production device gate decides capability: no WebGL stub, forced
    // feature flag, editor open or V press may manufacture this canvas.
    await page.evaluate(() => (window as any).__pmdTestApi.setHomeTier(1));
    await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'PlotScene' && !!(window as any).__pmdTestApi.playerPos(),
        undefined,
        { timeout: 60_000 },
    );
    await expect(async () => {
        expect(await page.evaluate(() => (window as any).__pmdTestApi.openPlotHouse())).toBe(true);
    }).toPass({ timeout: 60_000 });
    const canvas = page.locator('app-home-3d-walk-host canvas');
    await expect(canvas).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.home3d?.state().frames ?? 0)).toBeGreaterThan(1);
    await expect.poll(async () => distinctColours(page, await canvas.screenshot()), {
        message: 'automatic house entry draws a non-blank WebGL canvas',
    }).toBeGreaterThan(32);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('HomeRoomScene');
    expect(await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().open)).toBe(false);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.phaserLoop().running)).toBe(true);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.homeRendererPreference.state()))
        .toEqual({ choice: null, renderer: '3d' });
    expect(await page.evaluate(() => localStorage.getItem('pmd:home-renderer'))).toBeNull();
});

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

    // Three kinds of piece: a chair card, a table box and a wall decal.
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
    await editorTo2d(page);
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

    // The room keeps simulating live actors while the editor draws.
    expect(await page.evaluate(() => (window as any).__pmdTestApi.phaserLoop().running)).toBe(true);

    // The furniture count, from the live renderer: every placed piece, by kind.
    const state = await page.evaluate(() => (window as any).__pmdTestApi.home3d.state());
    expect(state.furniture).toBe(placed);
    expect(state.cards).toBe(1);
    expect(state.boxes).toBe(1);
    expect(state.wallDecals).toBe(1);
    // The stage camera (doc 56 §4): the editor opens straight on, on the
    // room's centre line — a fixed yaw, and a room that fits needs no follow.
    expect(state.camera.x).toBeCloseTo(0, 3);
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

/** Start the existing editor checks in 2D even on a device whose default is 3D. */
async function editorTo2d(page: Page): Promise<void> {
    // Reading the toggle after rendering lets the editor's automatic preference
    // effect run before choosing its corresponding visible control.
    await expect(page.getByRole('button', { name: '3D view', exact: true }).first()).toBeAttached();
    if (await page.evaluate(() => (window as any).__pmdTestApi.home3dOverlay.isOpen())) {
        await page.locator('app-home-3d-overlay').getByRole('button', { name: '2D view', exact: true }).click();
        await expect(page.locator('app-home-3d-overlay')).toBeHidden();
    }
}

/** Stand in the tier-1 cabin (8 x 6) with the editor open, nothing placed yet. */
async function standInTheCabin(page: Page): Promise<void> {
    await page.evaluate(() => (window as any).__pmdTestApi.setHomeTier(1));
    await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'PlotScene' && !!(window as any).__pmdTestApi.playerPos(),
        undefined,
        { timeout: 60_000 },
    );
    await expect(async () => {
        expect(await page.evaluate(() => (window as any).__pmdTestApi.openPlotHouse())).toBe(true);
    }).toPass({ timeout: 60_000 });
    await page.evaluate(() => (window as any).__pmdTestApi.home3dOverlay.enable());
    await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.open());
    await editorTo2d(page);
    await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.close());
}

/** The placed piece of `furnitureId`, as the store holds it, or null. */
async function placedPiece(page: Page, furnitureId: string): Promise<{ instanceId: string; x: number; y: number } | null> {
    return page.evaluate(
        id => (window as any).__pmdTestApi.homeEditor.state().placed.find((p: any) => p.furnitureId === id) ?? null,
        furnitureId,
    );
}

test('places a piece by keyboard and by pointer in 3D, and the 2D room draws the same placement', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets(['objects/Chair_Wood.None.png', 'objects/Table_Wood.None.png']);
    await standInTheCabin(page);
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        await api.addToBag('chair_wood', 1);
        await api.addToBag('table', 1);
    });
    expect(await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.open())).toBe(true);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().placed.length)).toBe(0);

    await page.getByRole('button', { name: '3D view', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Your home in 3D' });
    const canvas = dialog.getByRole('img', { name: /in three dimensions/ });
    await expect(canvas).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.home3d?.state().frames ?? 0)).toBeGreaterThan(1);

    // ── By keyboard: take the chair from the docked palette with Enter, aim
    // with an arrow, put it down with Enter. The editor's own keys, in 3D.
    const chairRow = dialog.getByRole('button', { name: /^Wooden Chair,/ });
    await chairRow.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().held)).toBe('chair_wood');
    // A known start, so the arrow's cell is known.
    await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.cursor(2, 2));
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect.poll(() => placedPiece(page, 'chair_wood')).toMatchObject({ x: 3, y: 2 });
    // The live region said so, in words.
    await expect(dialog.getByRole('status').filter({ hasText: /Wooden Chair/ })).toBeVisible();
    // …and the live renderer drew it, without reopening.
    const chair = (await placedPiece(page, 'chair_wood'))!;
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.home3d.state().instanceIds)).toContain(chair.instanceId);

    // ── By pointer: take the table with a click, then click the room's
    // cell (1, 3) — a real mouse on the canvas, picked by the raycaster.
    // Taking the chair carried us to Cursor; the windowed Furniture list
    // is no longer rendered. Return through the editor's own tab before
    // asking for a palette row, preserving the pointer placement below.
    await expect(dialog.getByRole('tab', { name: 'Cursor', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(dialog.getByRole('tabpanel', { name: 'Cursor', exact: true })).toBeVisible();
    await expect(dialog.getByRole('list', { name: 'Furniture', exact: true })).toHaveCount(0);
    await dialog.getByRole('tab', { name: 'Furniture', exact: true }).click();
    await expect(dialog.getByRole('tab', { name: 'Furniture', exact: true })).toHaveAttribute('aria-selected', 'true');
    const furniture = dialog.getByRole('tabpanel', { name: 'Furniture', exact: true });
    await expect(furniture.getByRole('list', { name: 'Furniture', exact: true })).toBeVisible();
    await furniture.getByRole('button', { name: /^Table,/ }).click();
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().held)).toBe('table');
    const point = await page.evaluate(() => (window as any).__pmdTestApi.home3d.cellToClient(1, 3));
    expect(point, 'the 3D view could not project a cell').not.toBeNull();
    // Nothing (the docked editor, a camera button) is over that point.
    expect(
        await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName ?? null, point),
        'the cell is covered at this viewport',
    ).toBe('CANVAS');
    await page.mouse.move(point.x, point.y);
    // The piece in hand is drawn as a ghost card at the cursor.
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.home3d.state().ghost)).toBe(true);
    await page.mouse.click(point.x, point.y);
    await expect.poll(() => placedPiece(page, 'table')).toMatchObject({ x: 1, y: 3 });
    const table = (await placedPiece(page, 'table'))!;
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.home3d.state().instanceIds)).toContain(table.instanceId);

    // ── Escape: back to 2D, the editor still open, and the 2D room draws
    // both pieces where they were put down in 3D.
    await canvas.focus();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    const after = await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state());
    expect(after.open).toBe(true);
    expect(after.placed.map((p: any) => [p.furnitureId, p.x, p.y])).toEqual(
        expect.arrayContaining([['chair_wood', 3, 2], ['table', 1, 3]]),
    );
    expect(await page.evaluate(() => (window as any).__pmdTestApi.phaserLoop().running)).toBe(true);
    await expect(async () => {
        for (const id of ['chair_wood', 'table']) {
            const sprites = await page.evaluate(key => (window as any).__pmdTestApi.sceneSprites(key), `furniture-${id}`);
            expect(sprites.length, `the 2D room does not draw the ${id}`).toBe(1);
            expect(sprites[0].visible).toBe(true);
        }
    }).toPass({ timeout: 30_000 });
    await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.close());
});


test('walks with real arrow keys in 3D, collides with a placed table and crafts with E', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets();
    await standInTheCabin(page);
    const result = await place(page, 'crafting_table', 3, 3);
    expect(result.placed, result.announcement ?? 'Crafting Table placement').toBe(true);
    // Read the room's configured binding, so remaps and future defaults
    // exercise the same real keyboard path. No editor or modal is opened.
    const viewKey = await page.evaluate(() =>
        (window as any).__pmdTestApi.inputBindings()['home.view-3d'].keys[0],
    );
    expect(viewKey).toBeTruthy();
    await page.keyboard.press(viewKey);
    const host = page.locator('app-home-3d-walk-host');
    await expect(host.locator('canvas')).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.home3d?.state().frames ?? 0)).toBeGreaterThan(1);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().open)).toBe(false);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.phaserLoop().running)).toBe(true);
    const from = await requirePlayerPos(page, 'room door');
    // The Crafting Table occupies row 3 just north of the door. Holding Up
    // walks toward it until Arcade physics stops the leader on its front.
    const stopped = await leanInto(page, 'ArrowUp', 'walk into the Crafting Table');
    expect(stopped.y).toBeLessThan(from.y);
    expect(stopped.x).toBe(from.x);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.homeInteract())).toMatchObject({
        furnitureId: 'crafting_table', verb: 'craft', adjacent: true,
    });
    const again = await leanInto(page, 'ArrowUp', 'the table still blocks the leader');
    expect(again).toEqual(stopped);
    await page.keyboard.press('e');
    await expect(page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: /Craft/ }) })).toBeVisible();
});


/*
 * Portrait, then landscape, on ONE entry: the phone turns with the 3D view
 * open, which is also the resize a player makes. Two tests until 2026-10-18,
 * each paying a warm reset, the plot and the house for the same dialog.
 */
const YARD_VIEWPORTS = [{ width: 390, height: 844 }, { width: 844, height: 390 }] as const;
test(`native yard stays beside the usable editor at ${YARD_VIEWPORTS.map(v => `${v.width}x${v.height}`).join(' and ')}`, async ({ game }, testInfo) => {
    const { page } = game;
    await page.setViewportSize(YARD_VIEWPORTS[0]);
    await game.skipWithoutAssets(['objects/House_Normal.None.png']);
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        await api.setHomeTier(1); await api.openPlot();
    });
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene' && (window as any).__pmdTestApi.plotBase()?.houseDrawn);
    await waitForPlayerControl(page);
    // The entry hook returns false during the real scene handoff. Call
    // once, then observe its actual destination rather than retrying it.
    await page.evaluate(() => (window as any).__pmdTestApi.openPlotHouse());
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'HomeRoomScene' && (window as any).__pmdTestApi.homeInteract()?.inside);
    await waitForPlayerControl(page);
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.cameraEffects())).toMatchObject({ fading: false, alpha: 1 });
    expect(await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.open())).toBe(true);
    await editorTo2d(page);
    await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.room(1));
    // #1189: the HUD dock floats over the canvas's bottom-right, above the
    // editor's footer, and at 390x844 its Chat pill took "3D view"'s click.
    // Nothing the editor draws may be under it, either way the phone is
    // held; the turn back to portrait last, where the click below happens.
    await expect(page.locator('app-hud-dock').getByRole('button').first(), 'the dock holds the Chat pill here').toBeVisible();
    for (const viewport of [...YARD_VIEWPORTS].reverse()) {
        await page.setViewportSize(viewport);
        await expect.poll(() => controlsUnderDock(page), {
            message: `nothing under the HUD dock at ${viewport.width}x${viewport.height}`,
        }).toEqual([]);
    }
    await page.getByRole('button', { name: '3D view', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Your home in 3D' });
    const canvas = dialog.getByRole('img', { name: /in three dimensions/ });
    const palette = dialog.locator('app-home-editor .palette-frame');
    await expect(canvas).toBeVisible(); await expect(palette).toBeVisible();
    const frame = () => page.evaluate(() => (window as any).__pmdTestApi.home3d.state().frames);
    // The camera only zooms (owner playtest 2026-10-27): no look or Plan/Stage button is offered.
    for (const gone of ['Look left', 'Look right', 'Plan view', 'Stage view']) {
        await expect(dialog.getByRole('button', { name: gone, exact: true })).toHaveCount(0);
    }
    for (const viewport of YARD_VIEWPORTS) {
        await page.setViewportSize(viewport);
        for (const name of ['Zoom out', 'Zoom in']) {
            const last = await frame();
            await dialog.getByRole('button', { name, exact: true }).press('Enter');
            await page.waitForFunction(last => (window as any).__pmdTestApi.home3d.state().frames > last + 20, last);
            const bounds = await page.evaluate(() => {
                const host = document.querySelector('app-home-3d-overlay')!;
                const box = (selector: string) => { const b = host.querySelector(selector)!.getBoundingClientRect(); return { x: b.x, y: b.y, right: b.right, bottom: b.bottom, w: b.width, h: b.height }; };
                return { canvas: box('canvas'), palette: box('.palette-frame'), tools: box('.stage-tools') };
            });
            const a = bounds.canvas, b = bounds.palette;
            expect(a.w).toBeGreaterThan(viewport.width < 600 ? viewport.width - 4 : viewport.width / 2);
            expect(a.h).toBeGreaterThan(120);
            // On portrait the actual editor is BELOW the full-width scene;
            // landscape retains its right dock, with the measured free frame.
            if (viewport.width < 600) expect(b.y).toBeGreaterThanOrEqual(a.bottom - 1);
            expect(bounds.tools.bottom).toBeLessThanOrEqual(a.y + 1);
            expect(b.right).toBeLessThanOrEqual(viewport.width + 1);
            expect(b.bottom).toBeLessThanOrEqual(viewport.height + 1);
            const shot = await canvas.screenshot();
            expect(await distinctColours(page, shot)).toBeGreaterThan(32);
            await testInfo.attach(`${viewport.width}-${name}`, { body: shot, contentType: 'image/png' });
        }
        await expect(dialog.getByRole('button', { name: '2D view', exact: true })).toBeInViewport();
        await expect(palette.getByRole('button', { name: 'Done', exact: true })).toBeInViewport();
    }
    await dialog.getByRole('button', { name: '2D view', exact: true }).press('Enter');
    await expect(dialog).toBeHidden();
    expect(await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().roomId)).toBe('yard');
});


/**
 * Put a Crafting Table in the YARD (`homeEditor.room(1)`) through the
 * editor's own store: the first cell, right of the door and below its row,
 * that the yard accepts. Returns that cell, or why none was taken.
 *
 * The nearest cells come first, and a cell whose footprint would hang off
 * the grid is never offered: at tier 1 the yard is 5x5 with the door in the
 * middle (`yardRadiusByTier`), so a two-wide table two cells right of the
 * door is out of bounds and every candidate the search used to start from
 * was. One cell right is also off the doorway's column, which is what keeps
 * the table solid on the pilot camp (a box on the door's column cuts the
 * route out of the house, and `plotPropColliders` leaves it walk-through).
 */
async function placeInYard(page: Page, furnitureId: string): Promise<{ x: number; y: number } | string> {
    const footprint = getFurnitureDef(furnitureId)?.footprint ?? { w: 1, h: 1 };
    return page.evaluate(async ({ id, footprint }) => {
        const api = (window as any).__pmdTestApi;
        await api.addToBag(id, 1);
        const editor = api.homeEditor;
        if (!(await editor.open())) return 'editor refused to open';
        editor.room(1);
        const base = api.plotBase();
        const door = { x: Math.floor((base.door.x - base.yard.origin.x) / 16), y: Math.floor((base.door.y - base.yard.origin.y) / 16) };
        let refusal = 'no free yard cell right of the door';
        for (const [dx, dy] of [[1, 1], [1, 2], [2, 1], [2, 2], [3, 2], [2, 3]]) {
            const cell = { x: door.x + dx, y: door.y + dy };
            if (cell.x + footprint.w > base.yard.w || cell.y + footprint.h > base.yard.h) continue;
            editor.select(id);
            editor.cursor(cell.x, cell.y);
            if (await editor.place()) {
                editor.close();
                return cell;
            }
            refusal = editor.state().announcement ?? refusal;
        }
        editor.close();
        return refusal;
    }, { id: furnitureId, footprint });
}

test('walks the Forest camp in 3D: J, the house collider by arrow keys, E at a yard table, a pickup, and back to 2D', async ({ game }, testInfo) => {
    // One journey through every camp surface (2D, 3D, house, craft, pickup,
    // settings, back) on CI's software GL: ~80s alone, so 90s left no room
    // for four workers' load. The steps keep their own short waits.
    test.setTimeout(180_000);
    const { page } = game;
    await game.skipWithoutAssets();
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        api.pickTerrain('forest');
        await api.setHomeTier(1);
        await api.openPlot();
    });
    await page.waitForFunction(
        () => (window as any).__pmdTestApi.currentScene() === 'PlotScene' && (window as any).__pmdTestApi.plotBase()?.houseDrawn,
        undefined,
        { timeout: 60_000 },
    );
    await waitForPlayerControl(page);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.plotBase().terrain)).toBe('forest');
    const table = await placeInYard(page, 'crafting_table');
    expect(typeof table === 'string' ? table : null, 'the Crafting Table found a yard cell').toBeNull();
    const tableCell = table as { x: number; y: number };

    // ── In 2D the camp is OFFERED in 3D: the dock's preview button, and
    // nothing stored yet (the reset chose 2D for this device).
    const prefs = () => page.evaluate(() => (window as any).__pmdTestApi.campRendererPreference.state());
    await expect.poll(prefs).toMatchObject({ renderer: '2d', offered: true, open: false });
    const dock = page.locator('app-hud-dock');
    await expect(dock.getByRole('button', { name: '3D view (preview)', exact: true })).toBeVisible();

    // ── J: the configured binding, through the plot scene's real keyboard.
    const viewKey = await page.evaluate(() => (window as any).__pmdTestApi.inputBindings()['home.view-3d'].keys[0]);
    await page.keyboard.press(viewKey);
    const host = page.locator('app-camp-3d-walk-host');
    const canvas = host.getByRole('img', { name: /Forest Clearing in three dimensions/ });
    await expect(canvas).toBeVisible({ timeout: 30_000 });
    const camp3dState = () => page.evaluate(() => (window as any).__pmdTestApi.camp3d?.state() ?? null);
    await expect.poll(async () => (await camp3dState())?.frames ?? 0).toBeGreaterThan(1).catch(async error => {
        // Which it was: no probe (the mount never finished), an interrupted
        // view, or a renderer drawing too slowly, and at what quality.
        throw new Error(`the camp drew no second frame: ${JSON.stringify(await camp3dState())}\n${String(error)}`);
    });
    // Auto on a software rasteriser is Low before it draws at all
    // (`guessGraphicsPreset`), which the probe reports as Light. At Full, CI's `--disable-gpu` SwiftShader drew
    // the camp's first frame (3.43M triangles, a shadow map, the AO pass)
    // and no second one in ten seconds (build-sites 41583704764).
    const drawn = await camp3dState();
    if (/swiftshader|llvmpipe|software/i.test(drawn?.gpu ?? '')) expect(drawn?.quality, `Auto on ${drawn?.gpu}`).toBe('light');
    expect(await prefs()).toMatchObject({ renderer: '3d', open: true });
    expect(await page.evaluate(() => localStorage.getItem('pmd:camp-renderer'))).toBe('3d');
    // Phaser keeps stepping (the walker lives there) behind its hidden canvas.
    expect(await page.evaluate(() => (window as any).__pmdTestApi.phaserLoop().running)).toBe(true);
    const shotFrom = { at: Date.now(), frames: drawn?.frames ?? 0 };
    await expect.poll(async () => distinctColours(page, await canvasShot(page, canvas)), {
        message: 'the camp draws a non-blank WebGL canvas',
        // The canvas's own wait above is 30s for the same reason: the camp
        // on a software rasteriser draws in seconds a frame, not ms.
        timeout: 30_000,
    }).toBeGreaterThan(32).catch(async error => {
        // Blank, or slow? How many frames the camp drew while we waited says which.
        const now = await camp3dState();
        throw new Error(`the camp drew ${(now?.frames ?? 0) - shotFrom.frames} frames in ${Date.now() - shotFrom.at}ms of screenshots: ${JSON.stringify(now)}\n${String(error)}`);
    });
    await expect(dock.getByRole('button', { name: '2D view', exact: true })).toBeVisible();

    // ── The camera's stop turn, on its real key.
    const turnKey = await page.evaluate(() => (window as any).__pmdTestApi.inputBindings()['camp3d.camera-turn-right'].keys[0]);
    const stop = await page.evaluate(() => (window as any).__pmdTestApi.camp3d.state().stop);
    await page.keyboard.press(turnKey);
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.camp3d.state().stop)).toBe(stop + 1);

    // ── Real arrow keys into the house's foot: beside the doorway gap, Up
    // stops on the house, and stays stopped. The 2D walker is the one
    // simulation; the 3D view draws it.
    const door = await page.evaluate(() => (window as any).__pmdTestApi.plotBase().door);
    expect(await page.evaluate(({ x, y }) => (window as any).__pmdTestApi.placeWalker(x, y), { x: door.x - 18, y: door.y + 24 })).toBe(true);
    const beside = await requirePlayerPos(page, 'beside the door');
    const stopped = await leanInto(page, 'ArrowUp', 'walk into the house');
    expect(stopped.y).toBeLessThan(beside.y);
    expect(stopped.y).toBeGreaterThan(door.y - 16);
    expect(await leanInto(page, 'ArrowUp', 'the house still holds')).toEqual(stopped);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('PlotScene');

    // ── E at the yard's Crafting Table: walk up to it, then the real key.
    const origin = await page.evaluate(() => (window as any).__pmdTestApi.plotBase().yard.origin);
    const below = { x: origin.x + tableCell.x * 16 + 8, y: origin.y + (tableCell.y + 3) * 16 + 8 };
    expect(await page.evaluate(({ x, y }) => (window as any).__pmdTestApi.placeWalker(x, y), below)).toBe(true);
    await leanInto(page, 'ArrowUp', 'walk up to the Crafting Table');
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.homeInteract())).toMatchObject({
        // Pressed against the table, the walker's centre may already be in the
        // table's row, so `adjacent` is either; the verb is what matters.
        where: 'yard', furnitureId: 'crafting_table', verb: 'craft', swallowed: false,
    });
    // The prompt the 2D scene raised is the 3D view's chip and the canvas's name.
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.camp3d.state().prompt)).not.toBeNull();
    await expect(canvas).toHaveAccessibleName(/Current prompt: (?!none)/);
    await page.keyboard.press('e');
    const crafting = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: /Craft/ }) });
    await expect(crafting).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(crafting).toBeHidden();

    // ── One ground pickup, through the scene's real press: gone from the
    // camp, and its line read.
    const pickups = await page.evaluate(() => (window as any).__pmdTestApi.campPickups());
    expect(pickups.length, 'the Forest lays ground pickups').toBeGreaterThan(0);
    const taken = await page.evaluate(id => (window as any).__pmdTestApi.takeCampPickup(id), pickups[0].id);
    expect(taken).toMatchObject({ ok: true });
    await advanceReadyLine(page);
    expect((await page.evaluate(() => (window as any).__pmdTestApi.campPickups())).map((p: any) => p.id)).not.toContain(pickups[0].id);

    // The bench, for the PR: the camp at today's quality with Phaser
    // stepping headless beside it.
    const bench = await page.evaluate(async () => (window as any).__pmdTestApi.camp3d.bench(1000));
    expect(bench.frames).toBeGreaterThan(0);
    expect(bench.drawCalls).toBeGreaterThan(0);
    testInfo.annotations.push({ type: 'camp3d-bench', description: JSON.stringify(bench) });

    // ── Settings → Video (#3531), through the real menu: High, then Low,
    // and the open camp swaps its model tier live, desktop to phone. Then
    // Reset to Auto, so the device is left as the reset found it.
    const graphics = () => page.evaluate(() => {
        const state = (window as any).__pmdTestApi.camp3d.state();
        return { preset: state.graphics.preset, tier: state.graphics.settings?.modelTier, libraryTier: state.models?.tier };
    });
    const settingsRow = page.locator('app-hub-menu button.menu-item', { hasText: /^\s*Settings\s*$/ });
    await expect(async () => {
        if (!(await settingsRow.isVisible())) await page.keyboard.press('Tab');
        await expect(settingsRow).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 30_000 });
    await settingsRow.click();
    const quality = page.getByRole('radiogroup', { name: 'Quality' });
    await quality.getByRole('radio', { name: 'High', exact: true }).check();
    // On a software rasteriser (CI's --disable-gpu) building the desktop
    // model library at High takes minutes under four workers (build-sites
    // 41612399282 spent the test's whole 180s here), and Auto never picks
    // High there for a player. So there the choice is checked, not the build.
    const software = /swiftshader|llvmpipe|software/i.test(drawn?.gpu ?? '');
    if (software) {
        await expect.poll(async () => { const g = await graphics(); return { preset: g.preset, tier: g.tier }; })
            .toEqual({ preset: 'high', tier: 'desktop' });
    } else {
        await expect.poll(graphics).toEqual({ preset: 'high', tier: 'desktop', libraryTier: 'desktop' });
    }
    await quality.getByRole('radio', { name: 'Low', exact: true }).check();
    await expect.poll(graphics).toEqual({ preset: 'low', tier: 'phone', libraryTier: 'phone' });
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem('pmd:graphics') ?? '{}'))).toMatchObject({ mode: 'low' });
    await page.getByRole('button', { name: 'Reset to Auto', exact: true }).click();
    await expect(quality.getByRole('radio', { name: 'Auto', exact: true })).toBeChecked();
    // Settings closes from its header X since the Close-only footers went (#3392).
    await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Close', exact: true }).click();
    await expect(quality).toBeHidden();

    // ── "2D view": back to the painted camp, remembered, Phaser awake.
    const frameBefore = await page.evaluate(() => (window as any).__pmdTestApi.phaserLoop().frame);
    await dock.getByRole('button', { name: '2D view', exact: true }).click();
    await expect(canvas).toBeHidden();
    expect(await page.evaluate(() => (window as any).__pmdTestApi.camp3d ?? null)).toBeNull();
    expect(await prefs()).toMatchObject({ renderer: '2d', open: false, offered: true });
    expect(await page.evaluate(() => localStorage.getItem('pmd:camp-renderer'))).toBe('2d');
    expect(await page.evaluate(() => (window as any).__pmdTestApi.phaserLoop().running)).toBe(true);
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.phaserLoop().frame)).toBeGreaterThan(frameBefore);
    expect(await page.evaluate(() => document.querySelector<HTMLCanvasElement>('#game-container > canvas')?.style.visibility ?? '')).not.toBe('hidden');
    await expect(dock.getByRole('button', { name: '3D view (preview)', exact: true })).toBeVisible();
});
