import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../helpers/fixtures';
import { waitForPlayerControl } from '../helpers/walk';

/**
 * The camp in 3D by default (owner 2026-11-05: "If specs detected are
 * enough, we should always default to the 3d view"), and what came with it:
 *
 * - a capable device with nothing chosen arrives in 3D, the curtain lifting
 *   onto the camp's first 3D frame with its house already standing (never
 *   the 2D house first), and a device without WebGL2 keeps the 2D camp;
 * - the road sign takes the camp's light, so it darkens with the night;
 * - a friend plot's show home is toured in the camp's own theme.
 *
 * Snow throughout: it is the camp the owner saw the bright sign on. The
 * shared fixture stores 2D for every test (`resetGame`), so a test that is
 * about the default clears that choice first, as a fresh device has none.
 */
test.describe.configure({ mode: 'serial' });

const SNOW = /Snowfield in three dimensions/;

/** Arrive on the Snow camp from wherever the reset left us. */
async function arriveOnSnow(page: Page): Promise<void> {
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        api.pickTerrain('snow');
        await api.setHomeTier(1);
        await api.openPlot();
    });
    await page.waitForFunction(
        // The walker too: the scene is current and the base picked while the road's loading cover is still up.
        () => (window as any).__pmdTestApi.currentScene() === 'PlotScene' && (window as any).__pmdTestApi.plotBase()?.terrain === 'snow' && !!(window as any).__pmdTestApi.playerPos(),
        undefined,
        { timeout: 60_000 },
    );
    await waitForPlayerControl(page);
}

/** The camp's 3D canvas drawing past its first frame. */
async function campDrawing(page: Page): Promise<Locator> {
    const canvas = page.locator('app-camp-3d-walk-host').getByRole('img', { name: SNOW });
    await expect(canvas).toBeVisible({ timeout: 30_000 });
    await page.waitForFunction(() => ((window as any).__pmdTestApi.camp3d?.state()?.frames ?? 0) > 1, undefined, { timeout: 30_000 });
    return canvas;
}

/** Wait for `count` more frames of the camp, in the page. */
async function framesPass(page: Page, count: number): Promise<void> {
    const from = await page.evaluate(() => (window as any).__pmdTestApi.camp3d.state().frames as number);
    await page.waitForFunction(target => (window as any).__pmdTestApi.camp3d?.state()?.frames >= target, from + count, { timeout: 30_000 });
}

/** Mean luminance (0..255) of a square of the page around a point, from a clipped screenshot. */
async function meanLuminance(page: Page, at: { x: number; y: number }, half = 6): Promise<number> {
    const shot = await page.screenshot({ clip: { x: at.x - half, y: at.y - half, width: half * 2, height: half * 2 } });
    return page.evaluate(async b64 => {
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const target = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = target.getContext('2d')!;
        context.drawImage(bitmap, 0, 0);
        const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
        let sum = 0;
        for (let i = 0; i < pixels.length; i += 4) sum += 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
        return sum / (pixels.length / 4);
    }, shot.toString('base64'));
}

test('a capable device with nothing chosen arrives on the camp in 3D, its house standing when the curtain lifts', async ({ game }, testInfo) => {
    const { page } = game;
    await game.skipWithoutAssets();
    await page.evaluate(() => (window as any).__pmdTestApi.campRendererPreference.clear());
    expect(await page.evaluate(() => (window as any).__pmdTestApi.campRendererPreference.state())).toMatchObject({ renderer: '3d' });
    expect(await page.evaluate(() => localStorage.getItem('pmd:camp-renderer-v2'))).toBeNull();

    // Every animation frame from the press to the camp: what the curtain
    // showed and what was under it. The moment it first stops covering the
    // camp is the moment that counts.
    await page.evaluate(() => {
        const w = window as any;
        w.__arrival = { covered: false, lifted: null as unknown };
        const tick = () => {
            const api = w.__pmdTestApi;
            const curtain = document.querySelector('app-scene-loading-curtain .curtain');
            const covering = !!curtain && !curtain.classList.contains('revealing');
            // Only after the curtain came down for this arrival: the reset
            // may leave us standing on a plot already.
            if (covering) w.__arrival.covered = true;
            if (w.__arrival.covered && api?.currentScene?.() === 'PlotScene' && !covering) {
                const state = api.camp3d?.state?.() ?? null;
                w.__arrival.lifted = {
                    canvas3d: !!document.querySelector('app-camp-3d-walk-host canvas'),
                    frames: state?.frames ?? 0,
                    house: state?.counts?.house ?? null,
                    houseHeld: state?.counts?.houseHeld ?? null,
                };
                return;
            }
            requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    });
    await arriveOnSnow(page);
    await campDrawing(page);
    await page.waitForFunction(() => (window as any).__arrival.lifted !== null, undefined, { timeout: 30_000 });
    const lifted = await page.evaluate(() => (window as any).__arrival.lifted);
    expect(lifted, 'what the curtain lifted onto').toEqual({ canvas3d: true, frames: expect.any(Number), house: true, houseHeld: false });
    expect(lifted.frames).toBeGreaterThan(0);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.campRendererPreference.state())).toMatchObject({ renderer: '3d', open: true });
    // Nothing stored: the default is not a choice, so it can move with the device.
    expect(await page.evaluate(() => localStorage.getItem('pmd:camp-renderer-v2'))).toBeNull();
    await page.screenshot({ path: testInfo.outputPath('arrival-snow-3d.png') });
});

test('a device without WebGL2 keeps the 2D camp, with no 3D view offered', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets();
    await page.evaluate(() => (window as any).__pmdTestApi.campRendererPreference.clear());
    // The device check makes a trial WebGL2 context on every attach
    // (`webgl2Capable`): refuse that one kind, in this page only, and put it
    // back after, so the shared page stays a capable device.
    await page.evaluate(() => {
        const w = window as any;
        const own = HTMLCanvasElement.prototype.getContext;
        w.__ownGetContext = own;
        HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
            return kind === 'webgl2' ? null : (own as any).call(this, kind, ...rest);
        } as typeof own;
    });
    try {
        await arriveOnSnow(page);
        await page.waitForFunction(() => (window as any).__pmdTestApi.plotBase()?.houseDrawn, undefined, { timeout: 30_000 });
        expect(await page.evaluate(() => (window as any).__pmdTestApi.campRendererPreference.state()))
            .toMatchObject({ renderer: '3d', offered: false, open: false });
        await expect(page.locator('app-camp-3d-walk-host canvas')).toHaveCount(0);
        await expect(page.locator('app-hud-dock').getByRole('button', { name: '3D view (preview)', exact: true })).toHaveCount(0);
    } finally {
        await page.evaluate(() => {
            const w = window as any;
            if (w.__ownGetContext) HTMLCanvasElement.prototype.getContext = w.__ownGetContext;
            delete w.__ownGetContext;
        });
    }
});

test('the road sign is lit by the camp: it darkens at night like the snow round it', async ({ game }, testInfo) => {
    const { page } = game;
    await game.skipWithoutAssets();
    await page.evaluate(() => (window as any).__pmdTestApi.campRendererPreference.clear());
    await arriveOnSnow(page);
    // Stand near the sign, so the camera that follows the walker frames it, but out of
    // reach: within reach the sign wears the interact outline, which no light dims.
    const sign = await page.evaluate(() => (window as any).__pmdTestApi.plotBase().anchors.sign as { x: number; y: number });
    expect(await page.evaluate(({ x, y }) => (window as any).__pmdTestApi.placeWalker(x, y - 88), sign)).toBe(true);
    const canvas = await campDrawing(page);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.camp3d.state().counts.signLit)).toBe(true);
    // And every yard piece standing as its placeholder takes the light too (owner 2026-11-10, the wood stack).
    expect(await page.evaluate(() => (window as any).__pmdTestApi.camp3d.state().counts.unlitPieces)).toBe(0);

    const box = (await canvas.boundingBox())!;
    const look = async (time: 'day' | 'night') => {
        await page.evaluate(t => (window as any).__pmdTestApi.camp3d.setTimeOfDay(t), time);
        await framesPass(page, 3);
        const at = await page.evaluate(() => (window as any).__pmdTestApi.camp3d.state().signOnCanvas as { x: number; y: number } | null);
        expect(at, `the sign on screen by ${time}`).not.toBeNull();
        await page.screenshot({ path: testInfo.outputPath(`sign-snow-${time}.png`) });
        return meanLuminance(page, { x: box.x + at!.x, y: box.y + at!.y });
    };
    const day = await look('day');
    const night = await look('night');
    testInfo.annotations.push({ type: 'sign-luminance', description: JSON.stringify({ day, night }) });
    expect(night, `the sign by night (${night.toFixed(1)}) against by day (${day.toFixed(1)})`).toBeLessThan(day * 0.6);
    await page.evaluate(() => (window as any).__pmdTestApi.camp3d.setTimeOfDay(null));
});

test('a friend plot\'s show home is toured in the camp\'s own 3D theme', async ({ game }, testInfo) => {
    const { page } = game;
    await game.skipWithoutAssets();
    await page.evaluate(() => (window as any).__pmdTestApi.campRendererPreference.clear());
    await arriveOnSnow(page);
    await campDrawing(page);
    // Walk up to the first slot's sign, as the player does: stand below it
    // and face it, then the real interact key.
    const plot = await page.evaluate(() => (window as any).__pmdTestApi.plotBase().anchors['plot-0'] as { x: number; y: number });
    expect(plot, 'the Snow has a friend-plot sign').toBeTruthy();
    expect(await page.evaluate(({ x, y }) => (window as any).__pmdTestApi.placeWalker(x, y + 20), plot)).toBe(true);
    const interact = await page.evaluate(() => (window as any).__pmdTestApi.inputBindings()['home.interact'].keys[0] as string);
    await page.keyboard.press('ArrowUp');
    const dialog = page.locator('app-friend-plot-sign-dialog');
    await expect(async () => {
        await page.keyboard.press(interact);
        await expect(dialog).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await dialog.getByRole('button', { name: 'Tour the show home', exact: true }).click();

    await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'HomeRoomScene', undefined, { timeout: 60_000 });
    await campDrawing(page);
    // The arrival's curtain lifts once the slot's view has drawn with its models in.
    await page.waitForFunction(() => !document.querySelector('app-scene-loading-curtain .curtain'), undefined, { timeout: 30_000 });
    const toured = await page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const state = api.camp3d.state();
        return {
            terrain: state.terrain,
            house: state.counts.house,
            houseHeld: state.counts.houseHeld,
            sign: state.counts.sign,
            snowflakes: state.counts.snowflakes > 0,
            plainView: !!document.querySelector('app-home-3d-walk-host canvas'),
        };
    });
    expect(toured).toEqual({ terrain: 'snow', house: true, houseHeld: false, sign: true, snowflakes: expect.any(Boolean), plainView: false });
    await page.screenshot({ path: testInfo.outputPath('tour-snow-show-home.png') });
});
