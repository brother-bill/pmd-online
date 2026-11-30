import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect, test } from '../helpers/fixtures';
import { FLASH_LIMITS, flashAfterDark, recordFrames, type ShareBox } from '../helpers/frame-flash';
import { playerPos, waitForPlayerControl, walkIntoExit } from '../helpers/walk';

/**
 * The camp in 3D by default (owner 2026-11-05: "If specs detected are
 * enough, we should always default to the 3d view"), and what came with it:
 *
 * - a capable device with nothing chosen arrives in 3D, the curtain lifting
 *   onto the camp's first 3D frame with its house already standing (never
 *   the 2D house first), and a device without WebGL2 keeps the 2D camp;
 * - the road sign takes the camp's light, so it darkens with the night;
 * - a friend plot's show home is toured in the camp's own theme, reached
 *   the way a player does: the road sign, its Friend plots row, the slot's
 *   row, Tour (owner 2026-11-24: the slots are rows of the road sign's menu,
 *   not signposts of their own);
 * - the road home fades to black and STAYS black until the square comes
 *   up, in 3D and in 2D (owner playtest 2026-11-21: the 3D camp flashed
 *   back in full for a frame after the fade). Every frame on screen is
 *   recorded (`helpers/frame-flash.ts`, CDP's screencast) and none after
 *   the first black one may show a picture; in 3D the view's shade is
 *   also logged on every write, which no dropped frame can hide.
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

/** Walk out of the camp by its road home, onto the square. */
async function leaveForTheSquare(page: Page): Promise<void> {
    const base = await page.evaluate(() => (window as any).__pmdTestApi.plotBase());
    const hub: { x: number; y: number; w: number } = base.exits.hub;
    const at = (await playerPos(page)) ?? base.spawn;
    await walkIntoExit(page, hub.x + hub.w / 2 > at.x ? 'ArrowRight' : 'ArrowLeft', 'HubWorldScene');
    await waitForPlayerControl(page);
}

/**
 * Has this worker already arrived on the camp in 3D with its house's model
 * let in (`firstArrival`)? Module state on purpose: it is the worker's disk
 * mirror and the page's loaded chunks it stands for, not the save.
 */
let houseBroughtIn = false;

/**
 * A first arrival on the Snow camp in 3D, from the square: it waits for the
 * house's model to stand, then walks home by the road. After it the model's
 * file is on this worker's disk mirror (`asset-mirror-core.ts`), and the 3D
 * view's chunks are loaded in the page.
 */
async function firstArrival(page: Page): Promise<void> {
    await page.evaluate(() => (window as any).__pmdTestApi.campRendererPreference.clear());
    await arriveOnSnow(page);
    await campDrawing(page);
    await page.waitForFunction(() => {
        const counts = (window as any).__pmdTestApi.camp3d?.state()?.counts;
        return !!counts?.house && !counts.houseHeld;
    }, undefined, { timeout: 60_000 });
    await leaveForTheSquare(page);
    houseBroughtIn = true;
}

// The first arrival is a test of its own, not the curtain test's first
// half. Together the two arrivals and the walk between them needed more
// than one 90s test clock on a busy box (2026-11-30: fourteen busy loops
// and a unit run beside the suite on its four CPUs, each CDP round trip
// about a second). The cold first arrival took ~55s of that, the walk
// home ~10s and the arrival under test ~25s, every wait answering on its
// state and the curtain lifting onto the house, and the test still ran
// out of time on its last read.
test('a capable device with nothing chosen arrives on the camp in 3D, and the default is not stored as a choice', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets();
    await firstArrival(page);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.campRendererPreference.state())).toMatchObject({ renderer: '3d' });
    expect(await page.evaluate(() => localStorage.getItem('pmd:camp-renderer-v2'))).toBeNull();
});

test('a capable device with nothing chosen arrives on the camp in 3D, its house standing when the curtain lifts', async ({ game }, testInfo) => {
    const { page } = game;
    await game.skipWithoutAssets();
    // The curtain holds for the house's model with no limit of its own
    // (`Camp3dWalkService.holdFirstFrame`'s `required`), within the curtain's
    // own time limit (`HOME_3D_WALK.campDoorHoldMs`). Until Build Site Images
    // run 45897801567 it lifted at 2.5s or at the door's 6s, and under load
    // it lifted onto a camp with the house still held out. The CDN's first
    // fetch of the file on a CI runner is still not this test's subject
    // (nightly run 45476858159), so the test before this one arrives first,
    // with its house's model let in, and walks home. Run on its own (a
    // `--grep`), this test makes that arrival itself. The arrival under test
    // is a fresh view, which fetches and builds the model again and has to
    // hold the curtain until it stands.
    if (!houseBroughtIn) await firstArrival(page);
    await page.evaluate(() => (window as any).__pmdTestApi.campRendererPreference.clear());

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
    // The camp stands one signpost: no slot has a walk-up of its own.
    const anchors = await page.evaluate(() => Object.keys((window as any).__pmdTestApi.plotBase().anchors) as string[]);
    expect(anchors.filter(key => key.startsWith('plot-'))).toEqual([]);
    // Walk up to the road sign, as the player does: stand below it and face
    // it, then the real interact key, and pick the rows by keyboard.
    const sign = await page.evaluate(() => (window as any).__pmdTestApi.plotBase().anchors.sign as { x: number; y: number });
    expect(await page.evaluate(({ x, y }) => (window as any).__pmdTestApi.placeWalker(x, y + 20), sign)).toBe(true);
    const interact = await page.evaluate(() => (window as any).__pmdTestApi.inputBindings()['home.interact'].keys[0] as string);
    await page.keyboard.press('ArrowUp');
    const choices = page.locator('.choice-list');
    const plotsRow = choices.getByRole('button', { name: 'Friend plots', exact: true });
    await expect(async () => {
        await page.keyboard.press(interact);
        await expect(plotsRow).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await plotsRow.focus();
    await page.keyboard.press('Enter');
    const slotRow = choices.getByRole('button', { name: 'For sale: plot 1', exact: true });
    await expect(slotRow).toBeVisible({ timeout: 15_000 });
    await expect(choices.getByRole('button', { name: 'Back', exact: true })).toBeVisible();
    await slotRow.focus();
    await page.keyboard.press('Enter');
    const dialog = page.locator('app-friend-plot-sign-dialog');
    await expect(dialog).toBeVisible({ timeout: 15_000 });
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

/** Where a road-home recording is judged: the half of the screen away from the road, off the HUD and the card's title. */
function awayFromTheRoad(toward: 'ArrowRight' | 'ArrowLeft'): ShareBox {
    return toward === 'ArrowRight'
        ? { x0: 0.04, y0: 0.35, x1: 0.3, y1: 0.65 }
        : { x0: 0.7, y0: 0.35, x1: 0.96, y1: 0.65 };
}

/**
 * Walk out of the camp by the road home with every frame on screen
 * recorded, from the first step until the square's curtain starts to lift
 * (the square fading in is meant to light up). Returns the frames' bright
 * shares in that span and, in 3D, every opacity the view's shade was
 * written with (a MutationObserver, so no dropped frame can hide one).
 */
async function leaveByTheRoadRecorded(page: Page, testInfo: TestInfo, label: string) {
    const base = await page.evaluate(() => (window as any).__pmdTestApi.plotBase());
    const hub: { x: number; y: number; w: number; h: number } = base.exits.hub;
    expect(hub, 'the camp declares a way home').toBeTruthy();
    const at = (await playerPos(page)) ?? base.spawn;
    const toward = hub.x + hub.w / 2 > at.x ? 'ArrowRight' : 'ArrowLeft';
    // The curtain lifting onto the square is the end of the span: only once
    // it came down for the handoff, so an arrival's leftover card cannot end it.
    await page.evaluate(() => {
        const w = window as any;
        const watch = { covered: false, revealAt: 0, shades: [] as string[], stop: () => undefined as void };
        w.__roadHome = watch;
        const shade = document.querySelector<HTMLElement>('app-camp-3d-view .screen-shade');
        if (shade) {
            const read = () => { watch.shades.push(shade.style.opacity || '0'); };
            read();
            const observer = new MutationObserver(read);
            observer.observe(shade, { attributes: true, attributeFilter: ['style'] });
            watch.stop = () => observer.disconnect();
        }
        const tick = () => {
            const curtain = document.querySelector('app-scene-loading-curtain .curtain');
            const lifting = !curtain || curtain.classList.contains('revealing');
            if (!lifting) watch.covered = true;
            if (watch.covered && lifting && w.__pmdTestApi.currentScene() === 'HubWorldScene') {
                watch.revealAt = Date.now();
                watch.stop();
                return;
            }
            requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    });
    const recording = await recordFrames(page, awayFromTheRoad(toward));
    let frames;
    try {
        await walkIntoExit(page, toward, 'HubWorldScene');
        await page.waitForFunction(() => (window as any).__roadHome.revealAt > 0, undefined, { timeout: 60_000 });
    } finally {
        frames = await recording.stop();
    }
    const { revealAt, shades } = await page.evaluate(() => {
        const watch = (window as any).__roadHome;
        delete (window as any).__roadHome;
        return { revealAt: watch.revealAt as number, shades: watch.shades as string[] };
    });
    const span = frames.samples.filter(sample => sample.at < revealAt);
    const verdict = flashAfterDark(span);
    const attach = async (name: string, index: number | null) => {
        if (index === null) return;
        const png = frames.pngs[frames.samples.indexOf(span[index])];
        if (png) await testInfo.attach(`${label} ${name}`, { body: png, contentType: 'image/png' });
    };
    await attach('first black frame', verdict.firstDark);
    await attach('lit frame after the black', verdict.flash);
    testInfo.annotations.push({
        type: `${label} road-home frames`,
        description: JSON.stringify({ frames: span.length, firstDark: verdict.firstDark, flash: verdict.flash, bright: span.map(sample => +sample.bright.toFixed(3)) }),
    });
    return { span, verdict, shades };
}

/** The camp's painting by day, so the recorder would see the camp if it came back. */
async function campByDay(page: Page): Promise<void> {
    await page.evaluate(() => (window as any).__pmdLighting.setHour(12));
}

test.describe('the road home holds black from the fade to the square (owner playtest 2026-11-21)', () => {
    test.afterEach(async ({ game }) => {
        await game.page.evaluate(() => {
            (window as any).__pmdLighting?.clear();
            (window as any).__pmdTestApi.camp3d?.setTimeOfDay(null);
        });
    });

    test('in 3D: no frame shows the camp after the fade reached black, and the shade never lifts', async ({ game }, testInfo) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await page.evaluate(() => (window as any).__pmdTestApi.campRendererPreference.clear());
        await arriveOnSnow(page);
        await campDrawing(page);
        await campByDay(page);
        await page.evaluate(() => (window as any).__pmdTestApi.camp3d.setTimeOfDay('day'));
        await framesPass(page, 3);
        await page.waitForFunction(() => !document.querySelector('app-scene-loading-curtain .curtain'), undefined, { timeout: 30_000 });

        const { span, verdict, shades } = await leaveByTheRoadRecorded(page, testInfo, '3d');
        // The view's own cover: it reached black, and nothing wrote it lighter after.
        const black = shades.indexOf('1');
        expect(black, `the shade reached black: ${shades.join(' ')}`).toBeGreaterThanOrEqual(0);
        expect(shades.slice(black).filter(opacity => Number(opacity) < 1), `the shade after black: ${shades.join(' ')}`).toEqual([]);
        // What reached the screen.
        expect(span.length, 'frames recorded from the walk to the square').toBeGreaterThan(3);
        expect(verdict.firstDark, 'the road faded to black').not.toBeNull();
        expect(Math.max(...span.slice(0, verdict.firstDark!).map(sample => sample.bright)), 'the camp was on screen before the black')
            .toBeGreaterThan(FLASH_LIMITS.brightShare);
        expect(verdict.flash, 'a frame lit up again after the black').toBeNull();
        await waitForPlayerControl(page);
    });

    test('in 2D: no frame shows the camp after the fade reached black', async ({ game }, testInfo) => {
        const { page } = game;
        await game.skipWithoutAssets();
        // The reset stores 2D, which is this test's renderer.
        await arriveOnSnow(page);
        expect(await page.evaluate(() => (window as any).__pmdTestApi.campRendererPreference.state())).toMatchObject({ open: false });
        await page.waitForFunction(() => (window as any).__pmdTestApi.plotBase()?.houseDrawn, undefined, { timeout: 30_000 });
        await campByDay(page);
        await page.waitForFunction(() => !document.querySelector('app-scene-loading-curtain .curtain'), undefined, { timeout: 30_000 });
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.cameraEffects())).toMatchObject({ fading: false, alpha: 1 });

        const { span, verdict } = await leaveByTheRoadRecorded(page, testInfo, '2d');
        expect(span.length, 'frames recorded from the walk to the square').toBeGreaterThan(3);
        expect(verdict.firstDark, 'the road faded to black').not.toBeNull();
        expect(Math.max(...span.slice(0, verdict.firstDark!).map(sample => sample.bright)), 'the camp was on screen before the black')
            .toBeGreaterThan(FLASH_LIMITS.brightShare);
        expect(verdict.flash, 'a frame lit up again after the black').toBeNull();
        await waitForPlayerControl(page);
    });
});
