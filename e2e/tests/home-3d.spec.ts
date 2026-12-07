import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../helpers/fixtures';
import { openApp, playFromMenu, waitForHub } from '../helpers/boot';
import { openHubMenu, hubMenuRow } from '../helpers/hub-menu';
import { controlsUnderDock } from '../helpers/hud-dock';
import { advanceReadyLine } from '../helpers/tutorial-story';
import { leanInto, requirePlayerPos, waitForPlayerControl } from '../helpers/walk';
import { getFurnitureDef } from '../../src/app/shared/config/furniture-registry';
import { CAMP_3D } from '../../src/app/features/home/config/camp-3d.config';
import { BALANCE } from '../../src/app/shared/config/balance.config';
import { ROOM_ORIGIN } from '../../src/app/features/home/scenes/room-map';
import { cellToWorld } from '../../src/app/shared/lib/home-draw/furniture-draw';

/**
 * The home editor's 2D/3D toggle (ticket #1583) — its browser seams: the
 * real editor button, the lazy three.js chunk on a real WebGL context,
 * Phaser's loop parked under it and running again after the way back
 * (step 2), and since step 3 EDITING in 3D — a piece placed by keyboard
 * and one placed by a real pointer on the canvas (the raycaster, on a real
 * camera and a real layout), both drawn by the 2D room once Escape has
 * taken the player back to it. Since #4474 Enter over a placed piece
 * SELECTS it: its toolbar opens with focus on Move, and the real button's
 * Enter lifts it (jsdom sends no such click, so this is that seam).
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
 * twins are `features/home/view-3d/camp/` (the view, its input, its names, its chunk)
 * and `overlays/camp-3d/` (the host and the dock's toggle). Since #3531 it
 * also switches Settings → Video from High to Low through the real menu
 * and watches the open camp swap its model tier (on a software rasteriser,
 * Auto's own `software` row comes back on the reset); the presets, Auto and the
 * tier fallback are `graphics-settings.spec.ts`, `graphics-settings.service.spec.ts`,
 * `model-tiers.spec.ts` and `pmd-model-library.spec.ts`.
 *
 * Since #4606 one test is the base camp's bigger yard: the 7×7 default, a
 * 2×2 well with its ring walkable on the live plot, the 9×9 Ring yard bought
 * at Persian's counter behind its outline preview, and the 3D camp grown
 * round the pieces where they stood. It attaches the review captures
 * (2560x1440 and 390x844), which `PMD_REVIEW_DIR` writes to disk.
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

    // ── Select by keyboard (#4474): with empty hands over the chair, Enter
    // opens its toolbar with focus on Move, Enter on Move (the button's own
    // click, in a real browser) lifts it, and Escape puts it back and
    // leaves the 3D view up. The routes' matrix is `home-3d-input.matrix.spec.ts`.
    expect(await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().held)).toBeNull();
    await page.keyboard.press('Enter');
    const pieceBar = dialog.getByRole('toolbar', { name: 'Actions for Wooden Chair', exact: true });
    await expect(pieceBar).toBeVisible();
    await expect(pieceBar.getByRole('button', { name: 'Lift', exact: true })).toBeFocused();
    expect(await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().held), 'selecting is not lifting').toBeNull();
    // The chair stands as its model before it is lifted…
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.home3d.state().modelled)).toContain(chair.instanceId);
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().held)).toBe('chair_wood');
    const placing = dialog.getByRole('toolbar', { name: 'Placing Wooden Chair', exact: true });
    await expect(placing).toBeVisible();
    // …and in hand it is still that model, never its 2D picture (owner playtest 2026-11-21).
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.home3d.state().ghostKind)).toBe('model');
    // Turned in hand by the toolbar's Rotate, it stays a model.
    const heading = await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().heading);
    await placing.getByRole('button', { name: 'Rotate', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().heading)).not.toBe(heading);
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.home3d.state().ghostKind)).toBe('model');
    // Escape, focus still on the placing toolbar, puts it back where it stood, the 3D view still up.
    await page.keyboard.press('Escape');
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().held)).toBeNull();
    await expect(dialog).toBeVisible();
    await expect.poll(() => placedPiece(page, 'chair_wood')).toMatchObject({ x: 3, y: 2 });

    // ── By pointer: take the table with a click, then click the room's
    // cell (1, 3) — a real mouse on the canvas, picked by the raycaster.
    // Taking the chair shut the Bag (#4474 part 3: no Cursor tab; the
    // room is what is in front of the player), so the windowed Furniture
    // list is not rendered. Open the Bag from its button before asking for
    // a palette row, preserving the pointer placement below.
    const bag = dialog.getByRole('button', { name: 'Bag', exact: true });
    await expect(bag).toHaveAttribute('aria-expanded', 'false');
    await expect(dialog.getByRole('list', { name: 'Furniture', exact: true })).toHaveCount(0);
    await bag.click();
    await expect(bag).toHaveAttribute('aria-expanded', 'true');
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
    // The piece in hand, taken from the bag, is drawn at the cursor as the table's model, not its card.
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.home3d.state().ghost)).toBe(true);
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.home3d.state().ghostKind)).toBe('model');
    await page.mouse.click(point.x, point.y);
    await expect.poll(() => placedPiece(page, 'table')).toMatchObject({ x: 1, y: 3 });
    const table = (await placedPiece(page, 'table'))!;
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.home3d.state().instanceIds)).toContain(table.instanceId);

    // ── Escape: back to 2D, the editor still open, and the 2D room draws
    // both pieces where they were put down in 3D. Hands are empty (the
    // last table went down) and the Bag shut, so the first Escape opens
    // the Bag and the second is the way out (#4474: back puts a piece in
    // hand back first, then opens the Bag).
    expect(await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().held)).toBeNull();
    await canvas.focus();
    await page.keyboard.press('Escape');
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().bag)).toBe(true);
    await expect(dialog).toBeVisible();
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


/**
 * The decorating HUD's two buttons (owner playtest 2026-11-21: "the done
 * button should be bigger when decorating. The 2D view button should be
 * moved/tinier"), at the four shapes the ticket names. With a piece in
 * hand at the room's top-right cell, the piece toolbar is as near Done's
 * corner as it gets: Done is the surface bar's large filled button, at
 * least 48 px tall and never under the toolbar; "2D view" is a small icon
 * in the docked editor's header row with ngx-ui's tooltip, away from Done.
 * On a phone's screen there is no bar (owner 2026-12-01): Done is the filled
 * 44 px button at the end of that header row, still clear of the toolbar.
 * Then the real Done closes the editor. Its sizes in CSS are pinned by
 * `home-3d-overlay.component.spec.ts` and `ui-scale.config.spec.ts`.
 */
const DECORATING_VIEWPORTS = [
    { width: 2560, height: 1440 },
    { width: 1280, height: 720 },
    { width: 390, height: 844 },
    { width: 844, height: 390 },
] as const;
test('decorating in 3D: Done is the bar\'s large button (the sheet\'s on a phone), clear of the piece toolbar, and "2D view" a small icon with a tooltip away from it', async ({ game }, testInfo) => {
    const { page } = game;
    await game.skipWithoutAssets(['objects/Chair_Wood.None.png']);
    await standInTheCabin(page);
    await page.evaluate(() => (window as any).__pmdTestApi.addToBag('chair_wood', 1));
    expect(await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.open())).toBe(true);
    await page.getByRole('button', { name: '3D view', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Your home in 3D' });
    await expect(dialog.getByRole('img', { name: /in three dimensions/ })).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.home3d?.state().frames ?? 0)).toBeGreaterThan(1);

    // A piece in hand: the Bag shuts and the "Placing" bar stands over it.
    await dialog.getByRole('button', { name: /^Wooden Chair,/ }).focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().held)).toBe('chair_wood');
    await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.cursor(7, 0));
    const placing = dialog.getByRole('toolbar', { name: 'Placing Wooden Chair', exact: true });
    const done = dialog.getByRole('button', { name: 'Done', exact: true });
    const to2d = dialog.getByRole('button', { name: '2D view', exact: true });
    await expect(done).toHaveCount(1);
    await expect(to2d).toHaveCount(1);

    for (const viewport of DECORATING_VIEWPORTS) {
        const shape = `${viewport.width}x${viewport.height}`;
        await page.setViewportSize(viewport);
        await expect(placing, shape).toBeVisible();
        await expect(done, shape).toBeInViewport({ ratio: 1 });
        await expect(to2d, shape).toBeInViewport({ ratio: 1 });
        // Settled: two equal reads of the bar's box, which a moving bar cannot give.
        let last = '';
        await expect.poll(async () => {
            const box = JSON.stringify(await placing.boundingBox());
            const same = box === last;
            last = box;
            return same;
        }, { message: `the piece toolbar settles at ${shape}` }).toBe(true);
        const [doneBox, to2dBox, barBox] = await Promise.all([done.boundingBox(), to2d.boundingBox(), placing.boundingBox()]);
        const d = doneBox!, t = to2dBox!, b = barBox!;
        const overlaps = (p: typeof d, q: typeof d) =>
            p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height;
        // A phone's screen (either sheet) has no bar (owner 2026-12-01): Done
        // is the docked editor's, filled, at the end of its header row.
        const phone = viewport.width <= 600 || (viewport.width > viewport.height && viewport.height <= 500);
        if (phone) await expect(dialog.locator('.bar'), `no bar at ${shape}`).toBeHidden();
        else await expect(dialog.locator('.bar'), `the bar at ${shape}`).toBeVisible();
        await expect(done).toHaveAttribute('data-variant', 'primary');
        await expect(to2d).toHaveAttribute('data-variant', 'secondary');
        await expect(done).toHaveAttribute('aria-keyshortcuts', 'F');
        expect(overlaps(d, b), `Done and the piece toolbar overlap at ${shape}`).toBe(false);
        if (phone) {
            // In the sheet's header row, a finger's target.
            expect(await done.evaluate(el => !!el.closest('app-home-editor .header-row')), `Done is the sheet's at ${shape}`).toBe(true);
            expect(Math.min(d.width, d.height), `Done's target at ${shape}`).toBeGreaterThanOrEqual(44 - 0.5);
        } else {
            // Done: the big one, the ticket's 48 px phone target, and filled.
            expect(d.height, `Done's height at ${shape}`).toBeGreaterThanOrEqual(48 - 0.5);
            expect(d.height, `Done is taller than "2D view" at ${shape}`).toBeGreaterThan(t.height);
            expect(d.width * d.height, `Done is the bigger target at ${shape}`).toBeGreaterThan(2 * t.width * t.height);
            // Its keycap is the editor's own key, and it is a hint, not the name.
            await expect(done.locator('.glyph')).toHaveText('F');
            // Never under the piece toolbar: the toolbar is clamped in the room,
            // and Done is on the bar above it.
            expect(b.y, `the piece toolbar stays below the bar at ${shape}`).toBeGreaterThanOrEqual(d.y + d.height - 0.5);
        }
        // "2D view": an icon (no words drawn), at least the 24 px target,
        // and not beside Done.
        await expect(to2d).toHaveText('');
        await expect(to2d.locator('lib-icon[name="2d"] svg')).toBeVisible();
        expect(Math.min(t.width, t.height), `"2D view"'s target at ${shape}`).toBeGreaterThanOrEqual(24 - 0.5);
        const gap = Math.hypot((d.x + d.width / 2) - (t.x + t.width / 2), (d.y + d.height / 2) - (t.y + t.height / 2));
        expect(gap, `"2D view" is away from Done at ${shape}`).toBeGreaterThan(Math.min(viewport.width, viewport.height) / 4);
        await testInfo.attach(`decorating-${shape}`, { body: await page.screenshot(), contentType: 'image/png' });
    }

    // The tooltip: ngx-ui's, on hover, with the key in front of the words.
    await page.setViewportSize(DECORATING_VIEWPORTS[0]);
    await to2d.hover();
    await expect(page.locator('.cdk-overlay-container lib-tooltip-content')).toHaveText('[J] 2D view');
    // …at the HUD's magnified size, not the lib's flat 12 px (2560x1440 here).
    expect(await page.locator('.cdk-overlay-container lib-tooltip-content').evaluate(el => parseFloat(getComputedStyle(el).fontSize)))
        .toBeGreaterThanOrEqual(24);
    await testInfo.attach('decorating-tooltip', { body: await page.screenshot(), contentType: 'image/png' });

    // The real Done: the editor closes and the 3D surface goes with it.
    await done.click();
    await expect(dialog).toBeHidden();
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().open)).toBe(false);
});

/**
 * A phone held upright (owner 2026-11-30, an iPhone 13 Pro: 390x844 CSS px),
 * with the touch screen emulated in place (`Emulation.setTouchEmulationEnabled`,
 * what Playwright's `hasTouch` sends), so the page hears `(hover: none) and
 * (pointer: coarse)` as a phone does. Decorating in 3D, the camera toolbar
 * is ONE row of icon buttons, Recenter without its words, and the decorate
 * browser is the bottom sheet: full width, 45 to 55% of the screen's height,
 * under the room, its tiles a finger's (64 px) and the one under a tap the
 * one it hits; a taken piece folds it to its peek and the Bag button brings
 * it back. Walking the house after Done, the row holds Residents, Decorate
 * and "2D view" too, and the HUD dock leaves its own out. The arithmetic
 * (320/390/430 widths, 44 px boxes, the sheet's rules) is
 * `view-3d-camera-tools.component.spec.ts` and `home-3d-overlay.component.spec.ts`;
 * this is the layout a real browser draws. Two pictures: decorating, then
 * walking.
 */
test('a phone held upright: the 3D toolbar is one row of icons and the decorate browser is the bottom half', async ({ game }, testInfo) => {
    const { page } = game;
    await game.skipWithoutAssets(['objects/Chair_Wood.None.png']);
    const restore = page.viewportSize();
    const phone = { width: 390, height: 844 };
    await page.setViewportSize(phone);
    const cdp = await page.context().newCDPSession(page);
    try {
        await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
        expect(await page.evaluate(() => matchMedia('(hover: none) and (pointer: coarse)').matches)).toBe(true);
        await standInTheCabin(page);
        await page.evaluate(() => (window as any).__pmdTestApi.addToBag('chair_wood', 1));
        expect(await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.open())).toBe(true);
        await page.getByRole('button', { name: '3D view', exact: true }).click();
        const dialog = page.getByRole('dialog', { name: 'Your home in 3D' });
        await expect(dialog.getByRole('img', { name: /in three dimensions/ })).toBeVisible({ timeout: 30_000 });
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.home3d?.state().frames ?? 0)).toBeGreaterThan(1);

        /** The toolbar's box and its buttons' boxes, one read. */
        const toolbar = (scope: string) => page.evaluate(selector => {
            const host = document.querySelector(selector)!;
            const rect = (el: Element) => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
            return {
                box: rect(host),
                buttons: [...host.querySelectorAll('button[data-command]')].map(button => ({
                    command: (button as HTMLElement).dataset['command']!,
                    text: (button as HTMLElement).innerText.trim(),
                    name: button.getAttribute('aria-label'),
                    ...rect(button),
                })),
            };
        }, `${scope} app-view-3d-camera-tools`);
        const oneRow = (bar: Awaited<ReturnType<typeof toolbar>>, where: string) => {
            // One row: as tall as one 44 px button and its frame, every button on the same line.
            expect(bar.box.h, `the toolbar is one row ${where}`).toBeLessThanOrEqual(44 + 8 + 1);
            expect(new Set(bar.buttons.map(button => Math.round(button.y))).size, `every button on one line ${where}`).toBe(1);
            expect(bar.box.x + bar.box.w, `the toolbar stays on screen ${where}`).toBeLessThanOrEqual(phone.width + 0.5);
            for (const button of bar.buttons) {
                expect(Math.min(button.w, button.h), `${button.command} is a 44 px target ${where}`).toBeGreaterThanOrEqual(44 - 0.5);
                expect(button.text, `${button.command} draws no words ${where}`).toBe('');
            }
            const recentre = bar.buttons.find(button => button.command === 'recentre');
            expect(recentre?.name, `Recenter keeps its name ${where}`).toBe('Recenter camera');
        };

        // ── Decorating: the room's row, and the sheet under the room.
        const decorating = await toolbar('app-home-3d-overlay');
        oneRow(decorating, 'decorating');
        expect(decorating.buttons.map(button => button.command)).toEqual(['zoomIn', 'zoomOut', 'recentre']);
        await expect(dialog.getByRole('group', { name: 'Zoom', exact: true })).toHaveCount(1);
        const sheet = dialog.locator('app-home-editor .palette-frame');
        const canvas = dialog.locator('app-home-3d-view canvas');
        const [sheetBox, canvasBox] = [(await sheet.boundingBox())!, (await canvas.boundingBox())!];
        const share = sheetBox.height / phone.height;
        expect(share, `the sheet is ${Math.round(share * 100)}% of the screen's height`).toBeGreaterThanOrEqual(0.45);
        expect(share).toBeLessThanOrEqual(0.55);
        expect(sheetBox.width, 'the sheet is full width').toBeGreaterThanOrEqual(phone.width - 1);
        expect(sheetBox.y + sheetBox.height, 'the sheet ends on the screen').toBeLessThanOrEqual(phone.height + 0.5);
        expect(canvasBox.y + canvasBox.height, 'the room is above the sheet, never under it').toBeLessThanOrEqual(sheetBox.y + 1);
        // Its tiles: a finger's size, and the one under a tap is what the tap hits.
        const tile = dialog.getByRole('button', { name: /^Wooden Chair,/ });
        const tileBox = (await tile.boundingBox())!;
        expect(tileBox.height, 'a tile is at least 64 px tall').toBeGreaterThanOrEqual(64 - 0.5);
        expect(tileBox.width, 'a tile is at least 64 px wide').toBeGreaterThanOrEqual(64);
        const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('.row-button')?.getAttribute('aria-label') ?? null,
            { x: tileBox.x + tileBox.width / 2, y: tileBox.y + tileBox.height / 2 });
        expect(hit).toMatch(/^Wooden Chair,/);
        await testInfo.attach('phone-portrait-decorating', { body: await page.screenshot(), contentType: 'image/png' });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: tileBox.x + tileBox.width / 2, y: tileBox.y + tileBox.height / 2 }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().held)).toBe('chair_wood');
        // A piece in hand folds the sheet to its peek; the Bag button opens it again.
        const bag = dialog.getByRole('button', { name: 'Bag', exact: true });
        await expect(bag).toHaveAttribute('aria-expanded', 'false');
        await expect.poll(async () => (await sheet.boundingBox())!.height).toBeLessThan(phone.height * 0.2);
        await bag.click();
        await expect(bag).toHaveAttribute('aria-expanded', 'true');
        await expect.poll(async () => (await sheet.boundingBox())!.height / phone.height).toBeGreaterThanOrEqual(0.45);
        await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.putAway());

        // ── Done: the house walked in 3D, its row holding the dock's three.
        await dialog.getByRole('button', { name: 'Done', exact: true }).click();
        await expect(dialog).toBeHidden();
        const walkRow = page.locator('app-home-3d-walk-host app-view-3d-camera-tools');
        await expect(walkRow).toBeVisible({ timeout: 30_000 });
        await expect(walkRow.getByRole('button', { name: 'Residents', exact: true })).toBeVisible();
        const walking = await toolbar('app-home-3d-walk-host');
        oneRow(walking, 'walking');
        expect(walking.buttons.map(button => button.command)).toEqual(['zoomIn', 'zoomOut', 'recentre', 'residents', 'decorate', 'to2d']);
        const dock = page.locator('app-hud-dock');
        for (const name of [/Residents/, /Decorate/, /2D view/]) await expect(dock.getByRole('button', { name })).toHaveCount(0);
        await testInfo.attach('phone-portrait-walking', { body: await page.screenshot(), contentType: 'image/png' });
        // The row's Residents opens the dialog over everything, as the dock's did.
        await walkRow.getByRole('button', { name: 'Residents', exact: true }).click();
        const residents = page.getByRole('dialog', { name: 'Residents' });
        await expect(residents).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(residents).toBeHidden();
    } finally {
        await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
        await cdp.detach();
        if (restore) await page.setViewportSize(restore);
    }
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
 * The Yard is edited over its 3D camp (doc 77 §2.1, A5, owner 2026-11-20):
 * the docked editor's full view mounts the camp view in editor mode in place
 * of the room view, and the flat 3D yard is gone. On the Forest camp, one
 * entry: the room switch to the Yard in 2D, "3D view", the camp drawn beside
 * the usable editor as the phone turns (portrait, then landscape, the
 * resize a player makes), a piece placed by the editor's own keys and one by
 * a real pointer on the camp canvas (the camp's yard pick on a real camera),
 * then Escape back to the 2D editor, still on the Yard, which draws both.
 * The swap, the deadline and the no-camp case are unit specs
 * (`home-3d-overlay.component.spec.ts`, `home-editor.component.spec.ts`),
 * and the camp's editor layer is `camp-3d-editor-mode.spec.ts`.
 */
const YARD_VIEWPORTS = [{ width: 390, height: 844 }, { width: 844, height: 390 }] as const;
test(`the yard is edited over the 3D camp, beside the usable editor at ${YARD_VIEWPORTS.map(v => `${v.width}x${v.height}`).join(' and ')}`, async ({ game }, testInfo) => {
    const { page } = game;
    await page.setViewportSize(YARD_VIEWPORTS[0]);
    await game.skipWithoutAssets(['objects/House_Normal.None.png', 'objects/Pot.Flip.png', 'objects/Fence.Flip.png']);
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        api.pickTerrain('forest');
        await api.setHomeTier(1);
        await api.addToBag('pot', 1);
        await api.addToBag('fence', 1);
        await api.openPlot();
    });
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene' && (window as any).__pmdTestApi.plotBase()?.houseDrawn);
    await waitForPlayerControl(page);
    // The entry hook returns false during the real scene handoff. Call
    // once, then observe its actual destination rather than retrying it.
    await page.evaluate(() => (window as any).__pmdTestApi.openPlotHouse());
    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'HomeRoomScene' && (window as any).__pmdTestApi.homeInteract()?.inside);
    await waitForPlayerControl(page);
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.cameraEffects())).toMatchObject({ fading: false, alpha: 1 });
    await page.evaluate(() => (window as any).__pmdTestApi.home3dOverlay.enable());
    expect(await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.open())).toBe(true);
    await editorTo2d(page);
    await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.room(1));
    expect(await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().roomId)).toBe('yard');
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
    // The Forest is a pilot camp, so the Yard has its 3D view.
    await page.getByRole('button', { name: '3D view', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Your home in 3D' });
    const canvas = dialog.getByRole('img', { name: /in three dimensions/ });
    const palette = dialog.locator('app-home-editor .palette-frame');
    await expect(canvas).toBeVisible({ timeout: 30_000 });
    await expect(palette).toBeVisible();
    const camp3dState = () => page.evaluate(() => (window as any).__pmdTestApi.camp3d?.state() ?? null);
    // The camp view, in editor mode, and no room view: one context at a time.
    await expect.poll(async () => (await camp3dState())?.frames ?? 0, { timeout: 30_000 }).toBeGreaterThan(1);
    expect((await camp3dState())?.editing).toBe(true);
    expect((await camp3dState())?.terrain).toBe('forest');
    await expect(dialog.locator('app-camp-3d-view')).toHaveCount(1);
    await expect(dialog.locator('app-home-3d-view')).toHaveCount(0);
    // The camp's stop turns are its camera's, beside the zoom.
    await expect(dialog.getByRole('button', { name: 'Turn camera left', exact: true })).toBeVisible();
    const frames = async () => (await camp3dState())?.frames ?? 0;
    for (const viewport of YARD_VIEWPORTS) {
        await page.setViewportSize(viewport);
        const last = await frames();
        await dialog.getByRole('button', { name: 'Zoom in', exact: true }).press('Enter');
        await expect.poll(frames).toBeGreaterThan(last + 2);
        const bounds = await page.evaluate(() => {
            const host = document.querySelector('app-home-3d-overlay')!;
            const box = (selector: string) => { const b = host.querySelector(selector)!.getBoundingClientRect(); return { x: b.x, y: b.y, right: b.right, bottom: b.bottom, w: b.width, h: b.height }; };
            return { canvas: box('app-camp-3d-view canvas'), palette: box('.palette-frame'), tools: box('app-camp-3d-view .stage-corner') };
        });
        const a = bounds.canvas, b = bounds.palette;
        expect(a.w).toBeGreaterThan(viewport.width < 600 ? viewport.width - 4 : viewport.width / 2);
        expect(a.h).toBeGreaterThan(120);
        // On portrait the actual editor is BELOW the full-width camp; on its
        // side a phone has no room for a sheet, so the open Bag is the whole
        // screen (VIEW_3D_SHEET_FULL_QUERY, owner 2026-12-01).
        const bag = dialog.getByRole('button', { name: 'Bag', exact: true });
        if (viewport.width < 600) {
            expect(b.y).toBeGreaterThanOrEqual(a.bottom - 1);
        } else {
            expect(b.w).toBeGreaterThanOrEqual(viewport.width - 1);
            expect(b.h).toBeGreaterThanOrEqual(viewport.height - 1);
            // The camp is drawn behind it: shut the Bag to look.
            await bag.click();
            await expect(bag).toHaveAttribute('aria-expanded', 'false');
        }
        expect(b.right).toBeLessThanOrEqual(viewport.width + 1);
        expect(b.bottom).toBeLessThanOrEqual(viewport.height + 1);
        const shot = await canvasShot(page, canvas);
        expect(await distinctColours(page, shot)).toBeGreaterThan(32);
        await testInfo.attach(`${viewport.width}-camp-yard`, { body: shot, contentType: 'image/png' });
        await expect(dialog.getByRole('button', { name: '2D view', exact: true })).toBeInViewport();
        // Done: the docked editor's on a phone's screen, where the surface has no bar (owner 2026-12-01).
        await expect(dialog.getByRole('button', { name: 'Done', exact: true })).toBeInViewport();
        if (viewport.width >= 600) {
            await bag.click();
            await expect(bag).toHaveAttribute('aria-expanded', 'true');
        }
    }

    // ── By keyboard, landscape: take the pot from the docked palette with
    // Enter, aim with an arrow, put it down with Enter. Two rows below the
    // door, clear of its column (the door is mid-yard at tier 1,
    // `yardRadiusByTier`): the ground the 5×5 yard's bottom row was (#4606).
    await dialog.getByRole('button', { name: /^Clay Pot,/ }).focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().held)).toBe('pot');
    await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.cursor(1, 5));
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect.poll(() => placedPiece(page, 'pot')).toMatchObject({ x: 2, y: 5 });
    // The camp's cursor follows the store's.
    await expect.poll(async () => (await camp3dState())?.editor?.cursor).toMatchObject({ x: 2, y: 5 });

    // ── By pointer: take the fence post with a click, then click the yard's
    // cell (4, 5) on the camp canvas, picked by the camp's yard pick.
    // Taking the pot folded the Bag (#4474 part 3), and with the pot down a
    // phone's sheet comes back by itself (owner 2026-12-01).
    await expect(dialog.getByRole('button', { name: 'Bag', exact: true })).toHaveAttribute('aria-expanded', 'true');
    await dialog.getByRole('tab', { name: 'Furniture', exact: true }).click();
    const furniture = dialog.getByRole('tabpanel', { name: 'Furniture', exact: true });
    await furniture.getByRole('button', { name: /^Fence Post,/ }).click();
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().held)).toBe('fence');
    // The point is read through the camera as it drew last, so it waits for
    // that camera to be at rest: the keyboard's cursor above, the zoom and
    // the turn of the phone all ease it. At rest is two reads a drawn frame
    // apart that agree to a thousandth of a world unit (a cell is half of
    // one). From the hover on, the camera holds still for the pointer's
    // cursor (`HomeEditorStore.cursorByPointer`), so the ghost is the cell
    // the click lands on.
    let lastRead: { frames: number; camera: { x: number; y: number; z: number } } | null = null;
    await expect.poll(async () => {
        const read = await camp3dState();
        const before = lastRead;
        if (!read?.camera || (before && read.frames <= before.frames)) return false;
        lastRead = read;
        if (!before) return false;
        const { x, y, z } = read.camera;
        return Math.abs(x - before.camera.x) + Math.abs(y - before.camera.y) + Math.abs(z - before.camera.z) < 1e-3;
    }, { message: 'the camp camera comes to rest', timeout: 30_000 }).toBe(true);
    const point = await page.evaluate(() => (window as any).__pmdTestApi.camp3d.cellToClient(4, 5));
    expect(point, 'the camp could not project a yard cell').not.toBeNull();
    expect(
        await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName ?? null, point),
        'the cell is covered at this viewport',
    ).toBe('CANVAS');
    await page.mouse.move(point.x, point.y);
    // The piece in hand is drawn at the cursor as the fence's model, as the camp stands it.
    await expect.poll(async () => (await camp3dState())?.editor?.drawn?.ghost).toBe(true);
    await expect.poll(async () => (await camp3dState())?.editor?.drawn?.ghostKind).toBe('model');
    // The ghost stands on the cell under the pointer, and the camera holds
    // still for it: what a click lands on is what the player sees.
    await expect.poll(async () => (await camp3dState())?.editor?.cursor).toMatchObject({ x: 4, y: 5 });
    await page.mouse.click(point.x, point.y);
    await expect.poll(() => placedPiece(page, 'fence')).toMatchObject({ x: 4, y: 5 });

    // ── Escape: back to the 2D editor, still open on the Yard, which draws
    // both pieces where they were put down over the camp; the camp is gone.
    // Hands are empty and the Bag back by itself (a phone's sheet), so one
    // Escape from the open Bag is the way out (#4474).
    expect(await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().held)).toBeNull();
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state().bag)).toBe(true);
    await canvas.focus();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    const after = await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.state());
    expect(after.open).toBe(true);
    expect(after.roomId).toBe('yard');
    expect(after.placed.map((p: any) => [p.furnitureId, p.x, p.y])).toEqual(
        expect.arrayContaining([['pot', 2, 5], ['fence', 4, 5]]),
    );
    expect(await page.evaluate(() => (window as any).__pmdTestApi.camp3d ?? null)).toBeNull();
    expect(await page.evaluate(() => (window as any).__pmdTestApi.phaserLoop().running)).toBe(true);
    await expect(async () => {
        for (const id of ['pot', 'fence']) {
            const sprites = await page.evaluate(key => (window as any).__pmdTestApi.sceneSprites(key), `furniture-${id}`);
            expect(sprites.length, `the 2D yard does not draw the ${id}`).toBe(1);
            expect(sprites[0].visible).toBe(true);
        }
    }).toPass({ timeout: 30_000 });
    await page.evaluate(() => (window as any).__pmdTestApi.homeEditor.close());
});


/**
 * Put a Crafting Table in the YARD (`homeEditor.room(1)`) through the
 * editor's own store: the first cell, right of the door and below its row,
 * that the yard accepts. Returns that cell, or why none was taken.
 *
 * The nearest cells come first, and a cell whose footprint would hang off
 * the grid is never offered: at tier 1 the yard is 7x7 with the door in the
 * middle (`yardRadiusByTier`, #4606), so a two-wide table three cells right
 * of the door is out of bounds, as two cells right was on the 5x5 yard every
 * candidate the search used to start from was. One cell right is also off the doorway's column, which is what keeps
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

/**
 * The draw rate a camp test holds the open camp to once its drawing is
 * proven (`__pmdTestApi.camp3d.pace`, `Camp3dScene.pace`). CI draws it on
 * SwiftShader (`--disable-gpu`), which renders as fast as the CPUs let it
 * and so takes both of the 2-CPU CI runner's whatever the camp's rate. Phaser's
 * frames, every key press and every round trip were what was left. That
 * made a walk's length the runner's load: build-sites 42007713370 timed the
 * Forest journey out at 180s still in its last click, and its re-run passed.
 * Two frames a second leaves the CPUs to the simulation and the test, and
 * still draws the walker, the prompt chip and the canvas's name, which are
 * written after each drawn frame. Phaser's loop is its own, so the walker
 * steps at the display's rate either way. Auto judges no paced frame.
 */
const CAMP_PACE_FPS = 2;

/** Phaser frames a held key must have been down before a still walker counts as blocked. */
const BLOCKED_AFTER_FRAMES = 6;
/** …and the frames in a row its whole-pixel position must not change. */
const BLOCKED_STILL_FRAMES = 3;
/** The runaway bound: a walker this long without stopping never met the collider. */
const BLOCKED_MAX_FRAMES = 240;

/**
 * Hold `key` down until a collider stops the walker, and return where it
 * parked: `leanInto`'s question in ONE in-page wait. Beside an open camp
 * drawing flat out on a software rasteriser a CDP round trip took ~0.8s, so
 * `leanInto`'s four to twelve bursts of key down, 220ms, key up and
 * frame-apart reads cost 7–24s a lean (two leans into the house were 43–50s
 * of the Forest journey under `taskset -c 0,1`, and the CI run that timed
 * it out at 180s was in its next lean). The camp tests now pace the camp
 * (`CAMP_PACE_FPS`) before they walk, and this still presses once and
 * lets go when the page has seen the walker's whole-pixel position hold for
 * `BLOCKED_STILL_FRAMES` Phaser frames, after it has been held for at least
 * `BLOCKED_AFTER_FRAMES` (a walker that has not set off yet is not one
 * against a wall). Bounded by frames, never by a clock.
 */
async function holdUntilBlocked(page: Page, key: string, label: string): Promise<{ x: number; y: number }> {
    // A fresh count, and a walker to count: one round trip, not two.
    const ready = await page.evaluate(() => {
        delete (window as any).__campBlocked;
        return (window as any).__pmdTestApi.playerPos() !== null;
    });
    if (!ready) await requirePlayerPos(page, label);
    await page.keyboard.down(key);
    let held: { frames: number; still: number; x: number; y: number } | undefined;
    try {
        const handle = await page.waitForFunction(({ after, still, max }) => {
            const api = (window as any).__pmdTestApi;
            const loop = api.phaserLoop();
            const at = api.playerPos();
            if (!loop || !at) return false;
            const w = window as any;
            const s = w.__campBlocked ??= { frame: loop.frame, x: at.x, y: at.y, frames: 0, still: 0 };
            if (loop.frame === s.frame) return false;
            s.frames += loop.frame - s.frame;
            s.frame = loop.frame;
            if (at.x === s.x && at.y === s.y) s.still++;
            else Object.assign(s, { x: at.x, y: at.y, still: 0 });
            const done = (s.frames >= after && s.still >= still) || s.frames >= max;
            return done ? { frames: s.frames, still: s.still, x: s.x, y: s.y } : false;
        }, { after: BLOCKED_AFTER_FRAMES, still: BLOCKED_STILL_FRAMES, max: BLOCKED_MAX_FRAMES }, { polling: 'raf' });
        held = (await handle.jsonValue()) as { frames: number; still: number; x: number; y: number };
    } finally {
        await page.keyboard.up(key);
    }
    if (held.still < BLOCKED_STILL_FRAMES) {
        throw new Error(`${label}: holding ${key} for ${held.frames} Phaser frames met no collider (last at ${held.x},${held.y})`);
    }
    // Where it stood still, key down, against the collider: letting go of
    // Up there moves it nowhere, so this is also where it rests.
    return { x: held.x, y: held.y };
}

test('walks the Forest camp in 3D: J, the house collider by arrow keys, E at a yard table, a pickup, and back to 2D', async ({ game }, testInfo) => {
    // One journey through the camp's surfaces (2D, 3D, house, craft, pickup,
    // back; Settings → Video is the next test) on CI's software GL, where the
    // open camp, drawing flat out, takes both CPUs. It ran under a 180s
    // timeout, the suite's one, after `leanInto`'s bursts took it to 138s
    // under `taskset -c 0,1` (the 2-CPU CI runner runs this file ~2.2x
    // slower: build-sites 41867545624 and 42007713370 timed it out). Since
    // then the walks are in-page waits (`holdUntilBlocked`), the camp is paced
    // (`CAMP_PACE_FPS`) from the moment its drawing is proven to the way
    // back, except for the bench, and each leg starts where it is about
    // (`placeWalker` inside `arrange`) rather than walking there: 19.7s
    // under `taskset -c 0,1` on 2026-12-04, about 43s at CI's rate, so the
    // suite's 90s holds it. Keep its round trips few anyway.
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
    // Auto on a software rasteriser is its own row, `software` (below Low,
    // never a choice), before it draws at all (`guessGraphicsPreset`), and
    // final at once (`noteSoftwareRenderer`). At Full, CI's `--disable-gpu` SwiftShader drew
    // the camp's first frame (3.43M triangles, a shadow map, the AO pass)
    // and no second one in ten seconds (build-sites 41583704764).
    // One read for the four facts: beside the camp on a software rasteriser
    // every round trip is ~0.8s.
    const opened = await page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        return {
            drawn: api.camp3d?.state() ?? null,
            prefs: api.campRendererPreference.state(),
            stored: localStorage.getItem('pmd:camp-renderer-v2'),
            phaserRunning: api.phaserLoop().running,
        };
    });
    const drawn = opened.drawn;
    if (/swiftshader|llvmpipe|software/i.test(drawn?.gpu ?? '')) {
        expect(drawn?.graphics, `Auto on ${drawn?.gpu}`).toMatchObject({ mode: 'auto', preset: 'software' });
    }
    expect(opened.prefs).toMatchObject({ renderer: '3d', open: true });
    expect(opened.stored).toBe('3d');
    // Phaser keeps stepping (the walker lives there) behind its hidden canvas.
    expect(opened.phaserRunning).toBe(true);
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

    // ── Drawing is proven: from here the camp is paced (`CAMP_PACE_FPS`),
    // so the walk's frames and round trips are not the rasteriser's.
    // ── The camera's stop turn, on its real keys, and the walker's keys
    // turning with it (doc 77 §6, W1): the turn lands on the next stop's
    // azimuth, which the plot hands the walker as its input yaw.
    const { turnRight, turnLeft, stop, yaw, paced } = await page.evaluate(fps => {
        const api = (window as any).__pmdTestApi;
        const bindings = api.inputBindings();
        const state = api.camp3d.state();
        return {
            turnRight: bindings['camp3d.camera-turn-right'].keys[0] as string,
            turnLeft: bindings['camp3d.camera-turn-left'].keys[0] as string,
            stop: state.stop as number,
            yaw: state.inputYaw as number,
            paced: api.camp3d.pace(fps) as boolean,
        };
    }, CAMP_PACE_FPS);
    expect(paced, 'the camp takes the pace').toBe(true);
    expect(yaw, 'the camp opens on its middle stop, keys grid-aligned').toBe(0);
    /**
     * One in-page wait for the camera on stop `want` with its turn landed:
     * the yaw the plot hands the walker is that stop's azimuth exactly
     * (the turn ends on it, never short of it).
     */
    const cameraAt = async (want: number, label: string): Promise<void> => {
        const az = CAMP_3D.camera.stops[want];
        await page.waitForFunction(({ want, az }) => {
            const state = (window as any).__pmdTestApi.camp3d.state();
            return state.stop === want && state.inputYaw === az;
        }, { want, az }, { polling: 'raf', timeout: 15_000 }).catch(async error => {
            throw new Error(`${label}: wanted stop ${want} at yaw ${az}, ${JSON.stringify(await camp3dState())}\n${String(error)}`);
        });
    };
    await page.keyboard.press(turnRight);
    await cameraAt(stop + 1, 'the camera turned right');
    // ── …and back. Up walks away from the lens since #1539, so with the
    // camera turned Up heads north-west and slides off the house's wall
    // round its corner (nightly 44584593750: stopped at y 104, the door's
    // line at 204). The collider is what this walk is about, so it walks
    // with the camera square on, where Up is straight at the house.
    await page.keyboard.press(turnLeft);
    await cameraAt(stop, 'the camera turned back');

    // ── Real arrow keys into the house's foot: beside the doorway gap, Up
    // stops on the house, and stays stopped. The 2D walker is the one
    // simulation; the 3D view draws it.
    // The leg starts beside the door (`placeWalker`, inside `arrange` so the
    // walker lands between two Phaser frames); the walk into the wall is the
    // subject.
    const { door, placed: besideDoor, at } = await page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        return api.arrange(async () => {
            const door = api.plotBase().door as { x: number; y: number };
            const placed = api.placeWalker(door.x - 18, door.y + 24) as boolean;
            return { door, placed, at: api.playerPos() as { x: number; y: number } | null };
        });
    });
    expect(besideDoor).toBe(true);
    const beside = at ?? await requirePlayerPos(page, 'beside the door');
    const stopped = await holdUntilBlocked(page, 'ArrowUp', 'walk into the house');
    expect(stopped.y).toBeLessThan(beside.y);
    expect(stopped.y).toBeGreaterThan(door.y - 16);
    expect(await holdUntilBlocked(page, 'ArrowUp', 'the house still holds')).toEqual(stopped);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('PlotScene');

    // ── E at the yard's Crafting Table: the leg starts a few steps below
    // it (`placeWalker` in `arrange`), Up walks the walker against it and
    // leaves it facing the table, then the real key.
    expect(await page.evaluate(cell => {
        const api = (window as any).__pmdTestApi;
        return api.arrange(async () => {
            const origin = api.plotBase().yard.origin;
            return api.placeWalker(origin.x + cell.x * 16 + 8, origin.y + (cell.y + 3) * 16 + 8) as boolean;
        });
    }, tableCell)).toBe(true);
    await holdUntilBlocked(page, 'ArrowUp', 'walk up to the Crafting Table');
    // The 2D scene's interaction, and the prompt it raised as the 3D view's
    // chip, in one in-page wait: an `expect.poll` a fact pays its backoff
    // and a ~0.8s round trip per read.
    const interact = await page.waitForFunction(() => {
        const api = (window as any).__pmdTestApi;
        const interaction = api.homeInteract();
        const prompt = api.camp3d.state().prompt;
        return interaction?.verb === 'craft' && prompt !== null ? { interaction, prompt } : false;
    }, undefined, { polling: 'raf', timeout: 30_000 }).then(async handle => (await handle.jsonValue()) as { interaction: unknown; prompt: string | null }).catch(async error => {
        throw new Error(`no craft prompt at the table: ${JSON.stringify(await page.evaluate(() => ({
            interaction: (window as any).__pmdTestApi.homeInteract(),
            prompt: (window as any).__pmdTestApi.camp3d.state().prompt,
        })))}\n${String(error)}`);
    });
    expect(interact.interaction).toMatchObject({
        // Pressed against the table, the walker's centre may already be in the
        // table's row, so `adjacent` is either; the verb is what matters.
        where: 'yard', furnitureId: 'crafting_table', verb: 'craft', swallowed: false,
    });
    // The prompt the 2D scene raised is the 3D view's chip and the canvas's name.
    expect(interact.prompt).not.toBeNull();
    await expect(canvas).toHaveAccessibleName(/Current prompt: (?!none)/);
    await page.keyboard.press('e');
    const crafting = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: /Craft/ }) });
    await expect(crafting).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(crafting).toBeHidden();

    // ── One ground pickup, through the scene's real press: gone from the
    // camp, and its line read.
    const { pickups, taken } = await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        const pickups = api.campPickups();
        return { pickups, taken: pickups.length > 0 ? await api.takeCampPickup(pickups[0].id) : null };
    });
    expect(pickups.length, 'the Forest lays ground pickups').toBeGreaterThan(0);
    expect(taken).toMatchObject({ ok: true });
    await advanceReadyLine(page);
    expect((await page.evaluate(() => (window as any).__pmdTestApi.campPickups())).map((p: any) => p.id)).not.toContain(pickups[0].id);

    // The bench, for the PR: the camp at today's quality with Phaser
    // stepping headless beside it, unpaced for its second, then paced again
    // for the click.
    const bench = await page.evaluate(async fps => {
        const camp = (window as any).__pmdTestApi.camp3d;
        camp.pace(0);
        try {
            return await camp.bench(1000);
        } finally {
            camp.pace(fps);
        }
    }, CAMP_PACE_FPS);
    expect(bench.frames).toBeGreaterThan(0);
    expect(bench.drawCalls).toBeGreaterThan(0);
    testInfo.annotations.push({ type: 'camp3d-bench', description: JSON.stringify(bench) });

    // ── "2D view": back to the painted camp, remembered, Phaser awake.
    const frameBefore = await page.evaluate(() => (window as any).__pmdTestApi.phaserLoop().frame);
    await dock.getByRole('button', { name: '2D view', exact: true }).click();
    await expect(canvas).toBeHidden();
    expect(await page.evaluate(() => (window as any).__pmdTestApi.camp3d ?? null)).toBeNull();
    expect(await prefs()).toMatchObject({ renderer: '2d', open: false, offered: true });
    expect(await page.evaluate(() => localStorage.getItem('pmd:camp-renderer-v2'))).toBe('2d');
    expect(await page.evaluate(() => (window as any).__pmdTestApi.phaserLoop().running)).toBe(true);
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.phaserLoop().frame)).toBeGreaterThan(frameBefore);
    expect(await page.evaluate(() => document.querySelector<HTMLCanvasElement>('#game-container > canvas')?.style.visibility ?? '')).not.toBe('hidden');
    await expect(dock.getByRole('button', { name: '3D view (preview)', exact: true })).toBeVisible();
});

/**
 * Open a pilot camp (tier 1, the Forest unless told) and its 3D view by its
 * real key, and wait for a second drawn frame: the start of a camp test
 * whose subject is past the opening, which the Forest journey above asserts.
 */
async function openCamp3d(page: Page, terrain = 'forest', name = /Forest Clearing in three dimensions/): Promise<{ gpu: string | null }> {
    await page.evaluate(async terrain => {
        const api = (window as any).__pmdTestApi;
        api.pickTerrain(terrain);
        await api.setHomeTier(1);
        await api.openPlot();
    }, terrain);
    await page.waitForFunction(
        terrain => (window as any).__pmdTestApi.currentScene() === 'PlotScene' && (window as any).__pmdTestApi.plotBase()?.houseDrawn
            && (window as any).__pmdTestApi.plotBase()?.terrain === terrain,
        terrain,
        { timeout: 60_000 },
    );
    await waitForPlayerControl(page);
    return openCampView(page, name);
}

/**
 * On a camp already standing (player in control), open its 3D view by the
 * real key and wait for a second drawn frame: `openCamp3d`'s second half,
 * for a test that arranged its own plot.
 */
async function openCampView(page: Page, name = /Forest Clearing in three dimensions/): Promise<{ gpu: string | null }> {
    // J is taken once the camp OFFERS 3D, as the journey checks first.
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.campRendererPreference.state().offered)).toBe(true);
    await expect(page.locator('app-hud-dock').getByRole('button', { name: '3D view (preview)', exact: true })).toBeVisible();
    const viewKey = await page.evaluate(() => (window as any).__pmdTestApi.inputBindings()['home.view-3d'].keys[0]);
    await page.keyboard.press(viewKey);
    const canvas = page.locator('app-camp-3d-walk-host').getByRole('img', { name });
    await expect(canvas).toBeVisible({ timeout: 30_000 });
    return page.waitForFunction(() => {
        const state = (window as any).__pmdTestApi.camp3d?.state();
        return state && state.frames > 1 ? { gpu: state.gpu ?? null } : false;
    }, undefined, { polling: 'raf', timeout: 30_000 }).then(async handle => (await handle.jsonValue()) as { gpu: string | null });
}

/**
 * J again, after a pickup's line: back to the painted camp, stored, the
 * view closed. The six camp walks end here.
 *
 * `advanceReadyLine` returns once the last line is acknowledged, which is
 * when the managed story box goes idle, not when it closes:
 * `StorySayService` schedules that close (`setTimeout(0)`, then the CDK's
 * detach). Until it lands the box is an open dialog, and two things follow.
 * J does nothing (`PlotScene.toggle3dView` gives way to `isUiCaptured`), and
 * the CDK hides the dialog's siblings from the accessibility tree, the 3D
 * canvas with them, so `getByRole('img')` finds nothing and `toBeHidden()`
 * passes at once. A J pressed in that window was lost while the assertion
 * after it passed. Whether the press landed there was the runner's load:
 * e2e nightly 43611612381 read `{ renderer: '3d', open: true }` after the
 * Spring's J, and two deploy runs passed the same commit.
 *
 * So the key waits for the walker's input to be the player's, and the
 * canvas is proved visible to the role query just before it, so the
 * `toBeHidden()` after the press is the view closing and nothing else.
 */
async function campTo2dByKey(page: Page, canvas: Locator): Promise<void> {
    await waitForPlayerControl(page);
    await expect(canvas).toBeVisible();
    const viewKey = await page.evaluate(() => (window as any).__pmdTestApi.inputBindings()['home.view-3d'].keys[0]);
    await page.keyboard.press(viewKey);
    await expect(canvas).toBeHidden();
    expect(await page.evaluate(() => (window as any).__pmdTestApi.campRendererPreference.state())).toMatchObject({ renderer: '2d', open: false });
}

test('Settings → Video swaps the open camp\'s model tier live, then Reset to Auto', async ({ game }) => {
    // Its own test since 2026-11-04: inside the journey above, even with
    // that journey's round trips cut, the two ran ~80s under `taskset -c 0,1`,
    // ~175s of its 180s on the CI runner (build-sites 41867545624 timed out). This
    // half takes ~30s; the warm reset between them is a few seconds and no
    // page boot.
    const { page } = game;
    await game.skipWithoutAssets();
    const drawn = await openCamp3d(page);

    // ── Settings → Video (#3531), through the real menu: High, then Low,
    // and the open camp swaps its model tier live, desktop to phone. Then
    // Reset to Auto, so the device is left as the reset found it.
    const graphics = () => page.evaluate(() => {
        const state = (window as any).__pmdTestApi.camp3d.state();
        return { preset: state.graphics.preset, tier: state.graphics.settings?.modelTier, libraryTier: state.models?.tier };
    });
    // Escape toggles the menu, so it is opened on the menu's own state
    // (`openHubMenu`), never pressed again because a slow frame had not
    // painted it within a second. Inside Settings the controls are driven
    // by keyboard, as a pad or keyboard player drives them: beside the open
    // camp a click's actionability checks cost ~3.5s each, a key press ~1s.
    await openHubMenu(page);
    await hubMenuRow(page, 'Settings').click();
    // Settings reopens on the tab it was left on this session: Video's tab.
    await page.getByRole('dialog', { name: 'Settings' }).getByRole('tab', { name: 'Video', exact: true }).press('Enter');
    const quality = page.getByRole('radiogroup', { name: 'Quality' });
    // High builds the desktop model library, which on a software rasteriser
    // (CI's --disable-gpu) blocks the page for minutes under four workers —
    // build-sites 41612399282 and 41617192317 timed out there, the second
    // unable even to click Low afterwards. Auto never picks High on software
    // GL, so a player there never sees that build; check High with a GPU only.
    const software = /swiftshader|llvmpipe|software/i.test(drawn.gpu ?? '');
    // The software row is Auto's verdict, never a choice: the player's are Low to Ultra.
    await expect(quality.getByRole('radio')).toHaveCount(5);
    if (!software) {
        await quality.getByRole('radio', { name: 'High', exact: true }).check();
        await expect.poll(graphics).toEqual({ preset: 'high', tier: 'desktop', libraryTier: 'desktop' });
    }
    await quality.getByRole('radio', { name: 'Low', exact: true }).press('Space');
    await expect.poll(graphics).toEqual({ preset: 'low', tier: 'phone', libraryTier: 'phone' });
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem('pmd:graphics') ?? '{}'))).toMatchObject({ mode: 'low' });
    await page.getByRole('button', { name: 'Reset to Auto', exact: true }).press('Enter');
    await expect(quality.getByRole('radio', { name: 'Auto', exact: true })).toBeChecked();
    // Auto again on a software rasteriser is its row again, live in the open camp.
    if (software) await expect.poll(graphics).toEqual({ preset: 'software', tier: 'phone', libraryTier: 'phone' });
    // Settings closes from its header X since the Close-only footers went (#3392).
    await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Close', exact: true }).press('Enter');
    await expect(quality).toBeHidden();
});

/**
 * The two sizes the review captures are taken at (#4606): the owner's
 * desktop and a phone held upright.
 */
const YARD_REVIEW_VIEWPORTS = [
    { name: '2560x1440', width: 2560, height: 1440 },
    { name: '390x844', width: 390, height: 844 },
] as const;

/**
 * Attach a capture to the report and, with `PMD_REVIEW_DIR` set, write it
 * there too (`gate-event-panel.spec.ts`'s convention): how the operator's
 * local run fills `records/review/yard-plots/`. A green CI run uploads no
 * report, only a failed one's evidence.
 */
async function reviewCapture(name: string, body: Buffer): Promise<void> {
    await test.info().attach(name, { body, contentType: 'image/png' });
    const dir = process.env['PMD_REVIEW_DIR'];
    if (dir) {
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, `${name}.png`), body);
    }
}

/** The twelve cells round a 2×2 piece whose top-left is (x, y): its ring, corners included. */
function ringAround(x: number, y: number): { x: number; y: number }[] {
    const ring: { x: number; y: number }[] = [];
    for (let dy = -1; dy <= 2; dy++) {
        for (let dx = -1; dx <= 2; dx++) {
            if (dx >= 0 && dx <= 1 && dy >= 0 && dy <= 1) continue;
            ring.push({ x: x + dx, y: y + dy });
        }
    }
    return ring;
}

/** The yard cells a 2×2 piece whose top-left is (x, y) covers. */
function footprintOf2x2(x: number, y: number): { x: number; y: number }[] {
    return [{ x, y }, { x: x + 1, y }, { x, y: y + 1 }, { x: x + 1, y: y + 1 }];
}

/** `__pmdTestApi.plotYardWalkable`: one verdict a cell, against the live plot's colliders. */
async function yardWalkable(page: Page, cells: readonly { x: number; y: number }[]): Promise<boolean[] | null> {
    return page.evaluate(list => (window as any).__pmdTestApi.plotYardWalkable(list), cells);
}

/**
 * The open camp at each review size: a frame drawn at that size (two past
 * the resize, since the camp is paced), not blank, captured.
 */
async function captureCamp(page: Page, canvas: Locator, label: string): Promise<void> {
    const frames = () => page.evaluate(() => (window as any).__pmdTestApi.camp3d?.state().frames ?? 0);
    for (const viewport of YARD_REVIEW_VIEWPORTS) {
        await page.setViewportSize(viewport);
        const from = await frames();
        await expect.poll(frames, { message: `the camp draws at ${viewport.name}`, timeout: 30_000 }).toBeGreaterThan(from + 1);
        const shot = await canvasShot(page, canvas);
        expect(await distinctColours(page, shot), `the camp at ${viewport.name} is not blank`).toBeGreaterThan(32);
        await reviewCapture(`yard-plots-camp-${label}-${viewport.name}`, shot);
    }
}

/**
 * The base camp's bigger yard and its first upgrade (#4606), one journey:
 * the default yard is 7×7, a 2×2 well goes down in it with every cell round
 * it walkable, the leader buys the 9×9 Ring yard at Persian's counter with
 * its outline preview on screen first, and back at the camp in 3D the yard
 * is 9×9 with the well and a pot standing where they stood.
 *
 * Browser-only for the seams: the ring is judged against the colliders the
 * live plot built (`__pmdTestApi.plotYardWalkable`), the preview is the
 * counter's real layout at two real viewports, and "where it stood" is read
 * off the yard the 3D camp was built from (`camp3d.state().facts`: its
 * layout and grid origin, which `camp3dYardPieces` stands each piece by). The rest is unit specs': the 7×7 default and the
 * well's ring on every camp (`terrain-station-reach.spec.ts`), the purchase
 * and its recovery (`yard-purchase.recovery.spec.ts`), the counter's row,
 * diagram and refusals (`persian-bank-dialog.component.spec.ts`,
 * `yard-plot-preview.spec.ts`), and the grown yard's pieces and spots
 * (`home-growth.spec.ts`, `camp-3d-props.spec.ts`).
 *
 * It attaches the review captures: the camp before and after, and the
 * preview, each at 2560x1440 and 390x844 (`PMD_REVIEW_DIR` writes them out).
 */
test('the 7×7 default yard takes a 2×2 well with a walkable ring; Persian sells the 9×9 behind its outline; the 3D camp keeps every piece where it stood', async ({ game }) => {
    // ×3 (270s), not the 90s: the camp opens in 3D twice on CI's software
    // rasteriser, where a frame at 2560x1440 is seconds, for four captures,
    // and the walk to Persian's counter and back is two road transitions.
    // The camp is paced (`CAMP_PACE_FPS`) once its drawing is proven.
    test.slow();
    const { page } = game;
    await game.skipWithoutAssets(['objects/House_Normal.None.png', 'objects/Well_Stone.None.png', 'objects/Pot.Flip.png']);
    const price = BALANCE.yardPlots.ring.price;

    // ── Arranged, loop asleep: the Forest, the cabin deed (tier 1), the
    // Ring yard's price banked in Persian's vault by the bank's own Deposit,
    // and a well and a pot in the bag.
    const arranged = await page.evaluate(price => {
        const api = (window as any).__pmdTestApi;
        return api.arrange(async () => {
            await api.pickTerrain('forest');
            await api.setHomeTier(1);
            await api.earnMoney(price);
            const deposited = await api.depositMoney(price);
            await api.addToBag('well', 1);
            await api.addToBag('pot', 1);
            return { deposited, bankMoney: (await api.getProfile()).bankMoney };
        });
    }, price);
    expect(arranged).toEqual({ deposited: true, bankMoney: price });
    await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
    const onForestPlot = () => page.waitForFunction(() => {
        const api = (window as any).__pmdTestApi;
        const base = api.currentScene() === 'PlotScene' ? api.plotBase() : null;
        return base?.houseDrawn && base.terrain === 'forest';
    }, undefined, { timeout: 60_000 });
    await onForestPlot();
    await waitForPlayerControl(page);

    // ── The default yard: 7×7, its middle cell the door's (`yardRadiusByTier`).
    const yard7 = await page.evaluate(() => (window as any).__pmdTestApi.plotBase());
    expect([yard7.yard.w, yard7.yard.h]).toEqual([7, 7]);
    expect(yard7.yard.origin.x + 3 * 16 + 8).toBe(yard7.door.x);
    expect(yard7.yard.origin.y + 3 * 16 + 8).toBe(yard7.door.y);

    // ── A 2×2 well at (0, 5), the cell `terrain-station-reach.spec.ts`
    // finds on the Forest, and a pot right of the door's column, clear of
    // the well's ring, both through the editor's own store.
    const WELL = { x: 0, y: 5 };
    const placed = await page.evaluate(async ({ well, potCells }) => {
        const api = (window as any).__pmdTestApi;
        const editor = api.homeEditor;
        if (!(await editor.open())) return 'the editor refused to open';
        editor.room(1);
        editor.select('well');
        editor.cursor(well.x, well.y);
        if (!(await editor.place())) {
            const refusal = `the well was refused: ${editor.state().announcement}`;
            editor.close();
            return refusal;
        }
        let refusal = 'no free cell for the pot';
        for (const cell of potCells) {
            editor.select('pot');
            editor.cursor(cell.x, cell.y);
            if (await editor.place()) {
                refusal = '';
                break;
            }
            refusal = editor.state().announcement ?? refusal;
        }
        const pieces = (editor.state().placed as any[]).map(p => ({ instanceId: p.instanceId as string, furnitureId: p.furnitureId as string, x: p.x as number, y: p.y as number }));
        editor.close();
        return refusal || pieces;
    }, { well: WELL, potCells: [{ x: 5, y: 5 }, { x: 5, y: 4 }, { x: 4, y: 5 }, { x: 6, y: 5 }, { x: 5, y: 6 }] });
    expect(typeof placed === 'string' ? placed : null, 'the well and the pot went down').toBeNull();
    const pieces = placed as { instanceId: string; furnitureId: string; x: number; y: number }[];
    expect(pieces.map(p => p.furnitureId)).toEqual(expect.arrayContaining(['pot', 'well']));
    expect(pieces.find(p => p.furnitureId === 'well')).toMatchObject(WELL);

    // ── The well stands solid on its four cells once the plot has stood
    // its box, and every cell round it, the corners and the ground past
    // the yard's edge included, is walkable from where the walker stands.
    await expect.poll(() => yardWalkable(page, footprintOf2x2(WELL.x, WELL.y)), {
        message: 'the well stands solid', timeout: 15_000,
    }).toEqual([false, false, false, false]);
    const ring7 = ringAround(WELL.x, WELL.y);
    expect(await yardWalkable(page, ring7), `the ring round the well: ${JSON.stringify(ring7)}`).toEqual(ring7.map(() => true));

    // ── The camp in 3D, before: a 7×7 yard, both pieces standing.
    await openCampView(page);
    const camp3dState = () => page.evaluate(() => (window as any).__pmdTestApi.camp3d?.state() ?? null);
    expect(await page.evaluate(fps => (window as any).__pmdTestApi.camp3d.pace(fps), CAMP_PACE_FPS), 'the camp takes the pace').toBe(true);
    /** The yard the camp was built from, and its grid's top-left (`camp3d.state().facts`). */
    const campYard = async (): Promise<{ layout: any; origin: { x: number; y: number } }> => {
        const facts = (await camp3dState())?.facts;
        if (!facts?.yard) throw new Error(`the camp reports no yard: ${JSON.stringify(facts)}`);
        return { layout: facts.yard, origin: facts.yardOrigin };
    };
    const before = await campYard();
    expect([before.layout.w, before.layout.h]).toEqual([7, 7]);
    const standing = (yard: any) => (yard.layout.placed as any[]).map(p => [p.instanceId, p.x, p.y]).sort();
    expect(standing(before)).toEqual(pieces.map(p => [p.instanceId, p.x, p.y]).sort());
    /** Where the camp stands each piece, plot px: its grid's top-left plus its cell (`camp3dYardPieces` lays it there). */
    const spots = (yard: any) => new Map((yard.layout.placed as any[]).map(p => [p.instanceId as string, { x: yard.origin.x + p.x * 16, y: yard.origin.y + p.y * 16 }]));
    const canvas = page.locator('app-camp-3d-walk-host').getByRole('img', { name: /Forest Clearing in three dimensions/ });
    await captureCamp(page, canvas, 'before');
    await campTo2dByKey(page, canvas);

    // ── The road home, then Persian's counter on the square: the station's
    // real handler (`openDistrictStation`), the walk-up skipped.
    await page.evaluate(() => (window as any).__pmdTestApi.openDistrictStation('exit:hub'));
    await waitForHub(page);
    await page.evaluate(() => (window as any).__pmdTestApi.openDistrictStation('bank'));
    const bank = page.getByRole('dialog', { name: 'Persian Bank' });
    await expect(bank).toBeVisible();
    const yardRow = bank.getByRole('region', { name: 'Yard upgrades' });
    const preview = yardRow.getByRole('img', { name: /Your yard now: 7 by 7 cells \(49 cells\)\. After this upgrade: 9 by 9 cells \(81 cells\)/ });
    const buy = yardRow.getByRole('button', { name: /^Buy the Ring yard upgrade, 9 by 9 cells \(81 cells\), for / });
    // The outline is on screen BEFORE the buy, at both sizes, with its sizes
    // written out under it (color is never the only cue).
    for (const viewport of YARD_REVIEW_VIEWPORTS) {
        await page.setViewportSize(viewport);
        await preview.scrollIntoViewIfNeeded();
        await expect(preview, `the outline preview at ${viewport.name}`).toBeInViewport();
        await expect(yardRow.getByText('Now: 7 by 7 (49 cells)', { exact: true })).toBeVisible();
        await expect(yardRow.getByText('After: 9 by 9 (81 cells)', { exact: true })).toBeVisible();
        await expect(buy).toBeVisible();
        await reviewCapture(`yard-plots-preview-${viewport.name}`, await page.screenshot());
    }
    await buy.scrollIntoViewIfNeeded();
    await buy.click();
    await expect(bank.getByText(/Your yard is 9 by 9 cells now/)).toBeVisible();
    // Paid from the vault, all of it.
    expect((await page.evaluate(() => (window as any).__pmdTestApi.getProfile())).bankMoney).toBe(0);
    await bank.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(bank).toBeHidden();

    // ── Back at the camp: the yard is 9×9 round the same door, a cell more
    // on every side, and in 2D the well's ring is still open.
    await page.evaluate(() => (window as any).__pmdTestApi.openPlot());
    await onForestPlot();
    await waitForPlayerControl(page);
    const yard9 = await page.evaluate(() => (window as any).__pmdTestApi.plotBase());
    expect([yard9.yard.w, yard9.yard.h]).toEqual([9, 9]);
    expect(yard9.door).toEqual(yard7.door);
    expect(yard9.yard.origin).toEqual({ x: yard7.yard.origin.x - 16, y: yard7.yard.origin.y - 16 });
    expect(yard9.yard.placed).toBe(pieces.length);
    const ring9 = ringAround(WELL.x + 1, WELL.y + 1);
    await expect.poll(() => yardWalkable(page, footprintOf2x2(WELL.x + 1, WELL.y + 1)), {
        message: 'the well still stands solid', timeout: 15_000,
    }).toEqual([false, false, false, false]);
    expect(await yardWalkable(page, ring9), 'the ring round the well on the 9×9 yard').toEqual(ring9.map(() => true));

    // ── …and in 3D: a 9×9 yard, every piece a cell right and down on the
    // grown grid and standing on the very spot the camp stood it on before.
    await openCampView(page);
    expect(await page.evaluate(fps => (window as any).__pmdTestApi.camp3d.pace(fps), CAMP_PACE_FPS)).toBe(true);
    const after = await campYard();
    expect([after.layout.w, after.layout.h]).toEqual([9, 9]);
    expect(after.origin).toEqual(yard9.yard.origin);
    expect(standing(after)).toEqual(pieces.map(p => [p.instanceId, p.x + 1, p.y + 1]).sort());
    expect(spots(after), 'every piece stands on the spot it stood on').toEqual(spots(before));
    await captureCamp(page, canvas, 'after');
    await campTo2dByKey(page, canvas);
});

test('walks the Cave Stop in 3D: its own biome drawn, its house solid by arrow keys, a pickup, and back to 2D', async ({ game }) => {
    // The second camp in the pilot (doc 67 §14): the same one simulation on
    // other ground. The Forest journey above holds the view's own surfaces
    // (the dock, the stored choice, the turn, the craft prompt); this holds
    // what is the Cave Stop's: its heightmap and biome draw, the house's
    // boxes it took with the pilot stop the real walker, and its pickups.
    const { page } = game;
    await game.skipWithoutAssets();
    await openCamp3d(page, 'cavestop', /Cave Rest Stop in three dimensions/);
    const canvas = page.locator('app-camp-3d-walk-host').getByRole('img', { name: /Cave Rest Stop in three dimensions/ });
    await expect.poll(async () => distinctColours(page, await canvasShot(page, canvas)), {
        message: 'the Cave Stop draws a non-blank WebGL canvas',
        // A software rasteriser draws the camp in seconds a frame (the Forest journey's reason).
        timeout: 30_000,
    }).toBeGreaterThan(32);
    // Drawing is proven: the walk runs on a paced camp (`CAMP_PACE_FPS`, the Forest journey's reason).
    expect(await page.evaluate(fps => {
        const camp = (window as any).__pmdTestApi.camp3d;
        return { terrain: camp.state().terrain, paced: camp.pace(fps) };
    }, CAMP_PACE_FPS)).toEqual({ terrain: 'cavestop', paced: true });

    // ── Real arrow keys into the house's foot, beside the doorway gap.
    const { door, placed, at } = await page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const door = api.plotBase().door as { x: number; y: number };
        const placed = api.placeWalker(door.x - 18, door.y + 24) as boolean;
        return { door, placed, at: api.playerPos() as { x: number; y: number } | null };
    });
    expect(placed).toBe(true);
    const beside = at ?? await requirePlayerPos(page, 'beside the Cave Stop door');
    const stopped = await holdUntilBlocked(page, 'ArrowUp', 'walk into the Cave Stop house');
    expect(stopped.y).toBeLessThan(beside.y);
    expect(stopped.y).toBeGreaterThan(door.y - 16);

    // ── One of its own ground pickups, through the scene's real press.
    const { pickups, taken } = await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        const pickups = api.campPickups();
        return { pickups, taken: pickups.length > 0 ? await api.takeCampPickup(pickups[0].id) : null };
    });
    expect(pickups.map((p: any) => p.id)).toEqual(['fallen-branch', 'twig-pile', 'tall-grass']);
    expect(taken).toMatchObject({ ok: true });
    await advanceReadyLine(page);

    // ── J again: the painted camp, Phaser awake.
    await campTo2dByKey(page, canvas);
});

test('walks the Spring in 3D: its pool drawn past the north wall, the walker stopped short of the water, a pickup, and back to 2D', async ({ game }) => {
    // The third camp in the pilot (doc 67 §14.3): the first with water
    // inside the camp. The pool is a picture of the 2D map's own water,
    // behind the wall along its shore, so the real arrow keys walking north
    // up the strip stop on that wall, short of the water, in both views.
    const { page } = game;
    await game.skipWithoutAssets();
    await openCamp3d(page, 'spring', /Luminous Spring in three dimensions/);
    const canvas = page.locator('app-camp-3d-walk-host').getByRole('img', { name: /Luminous Spring in three dimensions/ });
    await expect.poll(async () => distinctColours(page, await canvasShot(page, canvas)), {
        message: 'the Spring draws a non-blank WebGL canvas',
        // A software rasteriser draws the camp in seconds a frame (the Forest journey's reason).
        timeout: 30_000,
    }).toBeGreaterThan(32);
    // Drawing is proven: the walk runs on a paced camp (`CAMP_PACE_FPS`, the Forest journey's reason).
    expect(await page.evaluate(fps => {
        const camp = (window as any).__pmdTestApi.camp3d;
        return { terrain: camp.state().terrain, paced: camp.pace(fps) };
    }, CAMP_PACE_FPS)).toEqual({ terrain: 'spring', paced: true });

    // ── Real arrow keys north up the strip, into the wall along the pool's shore.
    const { placed, at } = await page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const placed = api.placeWalker(264, 372) as boolean;
        return { placed, at: api.playerPos() as { x: number; y: number } | null };
    });
    expect(placed).toBe(true);
    const start = at ?? await requirePlayerPos(page, 'on the Spring strip');
    const stopped = await holdUntilBlocked(page, 'ArrowUp', 'walk north to the Spring pool');
    expect(stopped.y).toBeLessThan(start.y);
    // The wall's foot is y 312 (spring.json's `Spring` box); the water's edge is north of it.
    expect(stopped.y).toBeGreaterThanOrEqual(312);

    // ── One of its own ground pickups, through the scene's real press.
    const { pickups, taken } = await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        const pickups = api.campPickups();
        return { pickups, taken: pickups.length > 0 ? await api.takeCampPickup(pickups[0].id) : null };
    });
    expect(pickups.map((p: any) => p.id)).toEqual(['fallen-branch', 'tall-grass']);
    expect(taken).toMatchObject({ ok: true });
    await advanceReadyLine(page);

    // ── J again: the painted camp, Phaser awake.
    await campTo2dByKey(page, canvas);
});

test('walks the Snow in 3D: a snow lump stops the walker on its rock, a pickup, and back to 2D', async ({ game }) => {
    // The fourth camp in the pilot (doc 67 §14.5): a snowfield whose seven
    // painted snow lumps are the 2D map's own boxes, each with a rock drawn
    // on it in 3D, so the real arrow keys walking north into one stop at
    // its foot in both views, never on an invisible wall.
    const { page } = game;
    await game.skipWithoutAssets();
    await openCamp3d(page, 'snow', /Snowfield in three dimensions/);
    const canvas = page.locator('app-camp-3d-walk-host').getByRole('img', { name: /Snowfield in three dimensions/ });
    await expect.poll(async () => distinctColours(page, await canvasShot(page, canvas)), {
        message: 'the Snow draws a non-blank WebGL canvas',
        // A software rasteriser draws the camp in seconds a frame (the Forest journey's reason).
        timeout: 30_000,
    }).toBeGreaterThan(32);
    // Drawing is proven: the walk runs on a paced camp (`CAMP_PACE_FPS`, the Forest journey's reason).
    expect(await page.evaluate(fps => {
        const camp = (window as any).__pmdTestApi.camp3d;
        return { terrain: camp.state().terrain, paced: camp.pace(fps) };
    }, CAMP_PACE_FPS)).toEqual({ terrain: 'snow', paced: true });

    // ── Real arrow keys north into the west lump (snow.json's box at 168..184 × 240..256).
    const { placed, at } = await page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const placed = api.placeWalker(176, 300) as boolean;
        return { placed, at: api.playerPos() as { x: number; y: number } | null };
    });
    expect(placed).toBe(true);
    const start = at ?? await requirePlayerPos(page, 'below the west snow lump');
    const stopped = await holdUntilBlocked(page, 'ArrowUp', 'walk north into the west snow lump');
    expect(stopped.y).toBeLessThan(start.y);
    // Stopped by the lump's box, at its foot: not short of it, not through it.
    expect(stopped.y).toBeGreaterThanOrEqual(256);
    expect(stopped.y).toBeLessThan(280);

    // ── One of its own ground pickups, through the scene's real press.
    const { pickups, taken } = await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        const pickups = api.campPickups();
        return { pickups, taken: pickups.length > 0 ? await api.takeCampPickup(pickups[0].id) : null };
    });
    expect(pickups.map((p: any) => p.id)).toEqual(['fallen-branch', 'twig-pile']);
    expect(taken).toMatchObject({ ok: true });
    await advanceReadyLine(page);

    // ── J again: the painted camp, Phaser awake.
    await campTo2dByKey(page, canvas);
});

test('walks the Garden in 3D: the hedge wall stops the walker at its foot, a pickup, and back to 2D', async ({ game }) => {
    // The fifth camp in the pilot (doc 67 §14.6): one path between two
    // hedges. The hedge rows are the 2D map's own wall boxes drawn as bushes
    // on every setting, so the real arrow keys walking west off the path
    // stop at the hedge in both views, never on an invisible wall.
    const { page } = game;
    await game.skipWithoutAssets();
    await openCamp3d(page, 'garden', /Gracidea Garden in three dimensions/);
    const canvas = page.locator('app-camp-3d-walk-host').getByRole('img', { name: /Gracidea Garden in three dimensions/ });
    await expect.poll(async () => distinctColours(page, await canvasShot(page, canvas)), {
        message: 'the Garden draws a non-blank WebGL canvas',
        // A software rasteriser draws the camp in seconds a frame (the Forest journey's reason).
        timeout: 30_000,
    }).toBeGreaterThan(32);
    // Drawing is proven: the walk runs on a paced camp (`CAMP_PACE_FPS`, the Forest journey's reason).
    expect(await page.evaluate(fps => {
        const camp = (window as any).__pmdTestApi.camp3d;
        return { terrain: camp.state().terrain, paced: camp.pace(fps) };
    }, CAMP_PACE_FPS)).toEqual({ terrain: 'garden', paced: true });

    // ── Real arrow keys west into the path's west hedge (garden.json's wall boxes end at x 160 there).
    const { placed, at } = await page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const placed = api.placeWalker(204, 320) as boolean;
        return { placed, at: api.playerPos() as { x: number; y: number } | null };
    });
    expect(placed).toBe(true);
    const start = at ?? await requirePlayerPos(page, 'on the Garden path');
    const stopped = await holdUntilBlocked(page, 'ArrowLeft', 'walk west into the path\'s hedge');
    expect(stopped.x).toBeLessThan(start.x);
    // Stopped by the hedge's box, at its foot: not short of it, not through it.
    expect(stopped.x).toBeGreaterThanOrEqual(160);
    expect(stopped.x).toBeLessThan(184);

    // ── One of its own ground pickups, through the scene's real press.
    const { pickups, taken } = await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        const pickups = api.campPickups();
        return { pickups, taken: pickups.length > 0 ? await api.takeCampPickup(pickups[0].id) : null };
    });
    expect(pickups.map((p: any) => p.id)).toEqual(['fallen-branch', 'tall-grass']);
    expect(taken).toMatchObject({ ok: true });
    await advanceReadyLine(page);

    // ── J again: the painted camp, Phaser awake.
    await campTo2dByKey(page, canvas);
});

test('walks the Cliff in 3D: the lip stops the walker over the drop, a pickup, and back to 2D', async ({ game }) => {
    // The sixth camp in the pilot (doc 67 §14.7): a ledge over a sea of
    // cloud. The 2D map's lip boxes follow the painting's grass edge, and
    // the 3D ground falls away past them, so the real arrow keys walking
    // south stop on the grass at the edge in both views, never on the face.
    const { page } = game;
    await game.skipWithoutAssets();
    await openCamp3d(page, 'cliff', /Cliff Camp in three dimensions/);
    const canvas = page.locator('app-camp-3d-walk-host').getByRole('img', { name: /Cliff Camp in three dimensions/ });
    await expect.poll(async () => distinctColours(page, await canvasShot(page, canvas)), {
        message: 'the Cliff draws a non-blank WebGL canvas',
        // A software rasteriser draws the camp in seconds a frame (the Forest journey's reason).
        timeout: 30_000,
    }).toBeGreaterThan(32);
    // Drawing is proven: the walk runs on a paced camp (`CAMP_PACE_FPS`, the Forest journey's reason).
    expect(await page.evaluate(fps => {
        const camp = (window as any).__pmdTestApi.camp3d;
        return { terrain: camp.state().terrain, paced: camp.pace(fps) };
    }, CAMP_PACE_FPS)).toEqual({ terrain: 'cliff', paced: true });

    // ── Real arrow keys south to the lip (cliff.json's lip box at 212..320 starts at y 340).
    const { placed, at } = await page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const placed = api.placeWalker(300, 290) as boolean;
        return { placed, at: api.playerPos() as { x: number; y: number } | null };
    });
    expect(placed).toBe(true);
    const start = at ?? await requirePlayerPos(page, 'on the Cliff ledge');
    const stopped = await holdUntilBlocked(page, 'ArrowDown', 'walk south to the cliff\'s lip');
    expect(stopped.y).toBeGreaterThan(start.y);
    // Stopped by the lip's box, on the grass: not short of it, not over it.
    expect(stopped.y).toBeGreaterThanOrEqual(320);
    expect(stopped.y).toBeLessThan(340);

    // ── One of its own ground pickups, through the scene's real press.
    const { pickups, taken } = await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        const pickups = api.campPickups();
        return { pickups, taken: pickups.length > 0 ? await api.takeCampPickup(pickups[0].id) : null };
    });
    expect(pickups.map((p: any) => p.id)).toEqual(['fallen-branch', 'tall-grass']);
    expect(taken).toMatchObject({ ok: true });
    await advanceReadyLine(page);

    // ── J again: the painted camp, Phaser awake.
    await campTo2dByKey(page, canvas);
});

test('walks the Canyon in 3D: the bridge\'s rails hold the walker on its deck, a pickup, and back to 2D', async ({ game }) => {
    // The seventh camp (doc 67 §14.8): a river cut through the floor under a
    // plank bridge. The 2D map's rail boxes run along the deck's edges, so
    // the real arrow keys walking south on the bridge stop on the planks,
    // never over the water, in both views.
    const { page } = game;
    await game.skipWithoutAssets();
    await openCamp3d(page, 'canyon', /Canyon Camp in three dimensions/);
    const canvas = page.locator('app-camp-3d-walk-host').getByRole('img', { name: /Canyon Camp in three dimensions/ });
    await expect.poll(async () => distinctColours(page, await canvasShot(page, canvas)), {
        message: 'the Canyon draws a non-blank WebGL canvas',
        timeout: 30_000,
    }).toBeGreaterThan(32);
    // Drawing is proven: the walk runs on a paced camp (`CAMP_PACE_FPS`, the Forest journey's reason).
    expect(await page.evaluate(fps => {
        const camp = (window as any).__pmdTestApi.camp3d;
        return { terrain: camp.state().terrain, paced: camp.pace(fps) };
    }, CAMP_PACE_FPS)).toEqual({ terrain: 'canyon', paced: true });

    // ── Real arrow keys south across the deck (canyon.json's south rail box starts at y 418).
    const { placed, at } = await page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const placed = api.placeWalker(672, 396) as boolean;
        return { placed, at: api.playerPos() as { x: number; y: number } | null };
    });
    expect(placed).toBe(true);
    const start = at ?? await requirePlayerPos(page, 'on the Canyon bridge');
    const stopped = await holdUntilBlocked(page, 'ArrowDown', 'walk south along the bridge\'s deck');
    expect(stopped.y).toBeGreaterThan(start.y);
    // Stopped by the rail, on the planks: the river below never reached.
    expect(stopped.y).toBeGreaterThanOrEqual(400);
    expect(stopped.y).toBeLessThan(418);
    expect(Math.abs(stopped.x - 672)).toBeLessThan(4);

    // ── One of its own ground pickups, through the scene's real press.
    const { pickups, taken } = await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        const pickups = api.campPickups();
        return { pickups, taken: pickups.length > 0 ? await api.takeCampPickup(pickups[0].id) : null };
    });
    expect(pickups.map((p: any) => p.id)).toEqual(['fallen-branch', 'twig-pile', 'tall-grass']);
    expect(taken).toMatchObject({ ok: true });
    await advanceReadyLine(page);

    // ── J again: the painted camp, Phaser awake.
    await campTo2dByKey(page, canvas);
});

/*
 * Click to walk in 3D (owner 2026-11-21: "Using left/right mouse click in 3D
 * mode should also move my character in 3D space"): real mouse clicks on the
 * room's and the camp's walk canvases, each turned into a point by the
 * view's own raycast and walked by the plot's `ClickWalk`, and a held right
 * button turning the leader without a step. What a click MEANS (the ground
 * under a heightfield, a piece or the door walked up to and used, a drag
 * that is no click, the gates) is unit specs': `camp-3d-walk-pick.spec.ts`,
 * `camp-3d-props.spec.ts`, `walk-3d-click.spec.ts`, `plot.scene.spec.ts`
 * ("taps in 3D walk mode"), `camp-3d-input.spec.ts` and
 * `home-3d-input.matrix.spec.ts`. This is the seam: the browser's own
 * pointer events on a real WebGL canvas, through a real camera.
 */

/** Phaser frames a click walk may take before the wait gives up and says where the walker got to. */
const CLICK_WALK_MAX_FRAMES = 600;

/**
 * A real left click at `client`, then the walker at rest: one in-page wait,
 * bounded by Phaser frames, never a clock. Rest is the whole-pixel position
 * holding for `BLOCKED_STILL_FRAMES` frames once it has moved past
 * `movedPx` from where it stood (a walk that has not set off is not one that
 * arrived). Returns where it rested.
 */
async function clickAndRest(page: Page, client: { x: number; y: number }, movedPx: number, label: string): Promise<{ x: number; y: number }> {
    const from = await page.evaluate(() => {
        delete (window as any).__clickWalk;
        return (window as any).__pmdTestApi.playerPos() as { x: number; y: number } | null;
    }) ?? await requirePlayerPos(page, label);
    await page.mouse.click(client.x, client.y);
    const handle = await page.waitForFunction(({ from, movedPx, still, max }) => {
        const api = (window as any).__pmdTestApi;
        const loop = api.phaserLoop();
        const at = api.playerPos();
        if (!loop || !at) return false;
        const w = window as any;
        const s = w.__clickWalk ??= { frame: loop.frame, frames: 0, still: 0, x: at.x, y: at.y };
        if (loop.frame === s.frame) return false;
        s.frames += loop.frame - s.frame;
        s.frame = loop.frame;
        if (at.x === s.x && at.y === s.y) s.still++;
        else Object.assign(s, { x: at.x, y: at.y, still: 0 });
        const moved = Math.hypot(at.x - from.x, at.y - from.y) >= movedPx;
        return (moved && s.still >= still) || s.frames >= max ? { x: at.x, y: at.y, moved, frames: s.frames } : false;
    }, { from, movedPx, still: BLOCKED_STILL_FRAMES, max: CLICK_WALK_MAX_FRAMES }, { polling: 'raf' });
    const rested = (await handle.jsonValue()) as { x: number; y: number; moved: boolean; frames: number };
    if (!rested.moved) throw new Error(`${label}: the click at ${client.x},${client.y} walked the leader nowhere in ${rested.frames} frames (still at ${rested.x},${rested.y})`);
    return { x: rested.x, y: rested.y };
}

/**
 * Hold the right button at `client` until the leader faces `facing`, and let
 * go: the dungeon's held right button, on a 3D canvas. The caller checks the
 * leader took no step.
 */
async function holdRightToFace(page: Page, client: { x: number; y: number }, facing: string): Promise<void> {
    await page.mouse.move(client.x, client.y);
    await page.mouse.down({ button: 'right' });
    try {
        await page.waitForFunction(want => (window as any).__pmdTestApi.playerFacing() === want, facing, { polling: 'raf', timeout: 15_000 });
    } finally {
        await page.mouse.up({ button: 'right' });
    }
}

/** The view's camera as it last drew, settled: equal over two drawn frames (the follow has caught the walker up). */
async function cameraSettled(page: Page, probe: 'home3d' | 'camp3d'): Promise<void> {
    await page.evaluate(() => { delete (window as any).__cameraSettle; });
    await page.waitForFunction(probe => {
        const state = (window as any).__pmdTestApi[probe]?.state();
        const camera = state?.camera;
        if (!camera) return false;
        const w = window as any;
        const s = w.__cameraSettle ??= { frames: state.frames, camera, still: 0 };
        if (state.frames === s.frames) return false;
        const same = Math.hypot(camera.x - s.camera.x, camera.y - s.camera.y, camera.z - s.camera.z) < 1e-3;
        Object.assign(s, { frames: state.frames, camera, still: same ? s.still + 1 : 0 });
        return s.still >= 2;
    }, probe, { polling: 'raf', timeout: 30_000 });
}

test('walks the 3D room by real mouse clicks, faces a held right button, and still walks by the arrow keys', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets();
    await standInTheCabin(page);
    const viewKey = await page.evaluate(() => (window as any).__pmdTestApi.inputBindings()['home.view-3d'].keys[0]);
    await page.keyboard.press(viewKey);
    const host = page.locator('app-home-3d-walk-host');
    await expect(host.locator('canvas')).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.home3d?.state().frames ?? 0)).toBeGreaterThan(1);
    const { size, placed, editing } = await page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        return { size: api.home3d.state().size, placed: api.home3d.state().placed, editing: api.homeEditor.state().open };
    });
    expect(editing).toBe(false);
    expect(placed, 'an empty room: nothing stands between the clicks').toBe(0);
    // The door is the bottom edge's middle (`roomDoor`); the leader stands on it.
    const door = { x: Math.floor((size.w - 1) / 2), y: size.h - 1 };
    const up = { x: door.x, y: door.y - 2 };
    const left = { x: door.x - 2, y: door.y - 2 };
    const cellOnScreen = async (cell: { x: number; y: number }) => {
        await cameraSettled(page, 'home3d');
        const at = await page.evaluate(({ x, y }) => (window as any).__pmdTestApi.home3d.cellToClient(x, y), cell);
        expect(at, `cell ${cell.x},${cell.y} on screen`).not.toBeNull();
        return at as { x: number; y: number };
    };

    // Where a click on a cell's centre ends the walk: that centre, scene px.
    const centreOf = (cell: { x: number; y: number }) => cellToWorld(ROOM_ORIGIN, cell.x + 0.5, cell.y + 0.5);

    // ── A click two cells up the room: the leader walks there.
    const from = await requirePlayerPos(page, 'the room door');
    const first = await clickAndRest(page, await cellOnScreen(up), 16, 'click two cells up');
    expect(first.y).toBeLessThan(from.y);
    expect(Math.abs(first.x - centreOf(up).x), `click two cells up stops at ${JSON.stringify(first)}`).toBeLessThanOrEqual(3);
    expect(Math.abs(first.y - centreOf(up).y), `click two cells up stops at ${JSON.stringify(first)}`).toBeLessThanOrEqual(3);
    // ── Two cells left of that, exactly: the click's floor point is where the walk ends.
    const second = await clickAndRest(page, await cellOnScreen(left), 24, 'click two cells left');
    expect(Math.abs(second.x - centreOf(left).x), `click two cells left stops at ${JSON.stringify(second)}`).toBeLessThanOrEqual(3);
    expect(Math.abs(second.y - centreOf(left).y), `click two cells left stops at ${JSON.stringify(second)}`).toBeLessThanOrEqual(3);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.playerFacing())).toBe('left');

    // ── The right button held over the cell it came from: the leader turns
    // right and takes no step, and the canvas shows no menu.
    await holdRightToFace(page, await cellOnScreen(up), 'right');
    expect(await page.evaluate(() => (window as any).__pmdTestApi.playerPos())).toEqual(second);

    // ── The arrow keys still walk the leader in 3D after the clicks.
    const stopped = await leanInto(page, 'ArrowUp', 'walk up to the back wall after the clicks');
    expect(stopped.y).toBeLessThan(second.y);
    expect(stopped.x).toBe(second.x);
});

test('walks the 3D camp by real mouse clicks and faces a held right button', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets();
    await openCamp3d(page);
    const canvas = page.locator('app-camp-3d-walk-host').getByRole('img', { name: /Forest Clearing in three dimensions/ });
    // The walk runs on a paced camp (`CAMP_PACE_FPS`, the Forest journey's reason).
    const { paced, door } = await page.evaluate(fps => {
        const api = (window as any).__pmdTestApi;
        return { paced: api.camp3d.pace(fps) as boolean, door: api.plotBase().door as { x: number; y: number } };
    }, CAMP_PACE_FPS);
    expect(paced).toBe(true);
    // On the path below the door, clear of the porch and the campfire (two cells right, three down),
    // and far enough down it that neither click lands in reach of a walk-up (the door, the campfire):
    // a click there walks to the walk-up, not to the spot (measured 2026-11-21 at 16/48 and 40/72).
    const near = { x: door.x, y: door.y + 56 };
    const far = { x: door.x, y: door.y + 88 };
    expect(await page.evaluate(({ x, y }) => (window as any).__pmdTestApi.placeWalker(x, y), near)).toBe(true);
    const groundOnScreen = async (point: { x: number; y: number }) => {
        await cameraSettled(page, 'camp3d');
        const at = await page.evaluate(({ x, y }) => (window as any).__pmdTestApi.camp3d.plotToClient(x, y), point);
        expect(at, `plot ${point.x},${point.y} on screen`).not.toBeNull();
        return at as { x: number; y: number };
    };

    // ── A click two cells down the path: the leader walks onto that spot.
    const down = await clickAndRest(page, await groundOnScreen(far), 16, 'click two cells down the path');
    expect(Math.abs(down.x - far.x)).toBeLessThanOrEqual(3);
    expect(Math.abs(down.y - far.y)).toBeLessThanOrEqual(3);
    // ── And back up it.
    const back = await clickAndRest(page, await groundOnScreen(near), 16, 'click back up the path');
    expect(Math.abs(back.x - near.x)).toBeLessThanOrEqual(3);
    expect(Math.abs(back.y - near.y)).toBeLessThanOrEqual(3);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.playerFacing())).toBe('up');

    // ── The right button held down the path: the leader turns to face it, no step.
    await holdRightToFace(page, await groundOnScreen(far), 'down');
    expect(await page.evaluate(() => (window as any).__pmdTestApi.playerPos())).toEqual(back);

    await campTo2dByKey(page, canvas);
});
