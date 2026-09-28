import { test, expect } from '../helpers/fixtures';

/**
 * Whiscash Pond's lake (doc 44, F3D-7) — the ONE browser test the lake has.
 *
 * Everything the lake decides is a unit spec already: the reel machine, the
 * camera across the three input worlds, the clock, the capability gate, the
 * chunk's size, the view's and the overlay's DOM wiring. What none of them
 * can say is the SEAM: that the `@defer` chunk really arrives, that three.js
 * really gets a WebGL2 context on a real canvas and draws the lake into it,
 * and that a Cast from the button reaches `FishingService` and comes back out
 * as the words a screen reader hears. So this asserts exactly that and
 * nothing the engine owns:
 *
 * 1. the pond (warped to — the walk is `landing-round-trip`'s subject) opens
 *    in full view, covering the viewport, and mounts a canvas named for the
 *    scene — at rest, with no line out (owner playtest 2026-09-27);
 * 2. the lake is DRAWING — the bench hook counts frames, which a lake whose
 *    context failed never does (it shows the interrupted card instead) — and
 *    the canvas has PIXELS, read from Playwright's own screenshot of the
 *    element, i.e. what the compositor shows, not a `readPixels` the page
 *    could fake. A black clear or a single flat fill fails the colour count;
 * 3. the player's Cast lands in the pond log (`role="log"`, polite) and the
 *    canvas's name moves to the phase line (§3.4).
 *
 * No wait here is on a timer: each is a poll on a state the page publishes.
 * `resetGame` closes the pond afterwards, which reels the line in and wakes
 * Phaser (the view parks it while the lake draws).
 */

/**
 * Distinct colours a drawn lake shows at minimum. The sky gradient alone is
 * hundreds; a flat clear is one, and the pond's dark stage behind a canvas
 * that never drew is one too.
 */
const MIN_DISTINCT_COLOURS = 64;

test('the pond opens the lake in full view, at rest, and a Cast is announced', async ({ game }) => {
    await game.skipWithoutAssets();
    const { page } = game;

    await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('pond'));
    const pond = page.getByRole('dialog', { name: 'Whiscash Pond' });
    await expect(pond).toBeVisible();

    // Offered only on a WebGL2 device (§8.4). Headless Chromium is one —
    // SwiftShader under CI — so a missing lake here is a failed gate, not a skip.
    const lake = pond.getByRole('img', { name: /wooden jetty/i });
    await expect(lake).toBeVisible({ timeout: 30_000 });

    // Full view: the surface covers the viewport, and the lake most of it.
    // The surface is the dialog itself (`FullViewComponent`'s root, as in
    // `cafe-3d`), never `app-pond-overlay`: that host is display: contents,
    // which has no box, so measuring it reads null.
    const viewport = page.viewportSize()!;
    const surface = (await pond.boundingBox())!;
    expect(surface.width).toBeGreaterThan(viewport.width * 0.99);
    expect(surface.height).toBeGreaterThan(viewport.height * 0.99);
    expect((await lake.boundingBox())!.width).toBeGreaterThan(viewport.width * 0.95);

    // Nothing casts on its own: the lake is at rest with Cast offered.
    const cast = pond.getByRole('button', { name: 'Cast', exact: true });
    await expect(cast).toBeVisible();
    await expect(lake).toHaveAccessibleName(/ready to cast/i);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.fishingState().active)).toBe(false);

    // The renderer is up once its hook is (installed after the first render),
    // and the lake has drawn once a bench window has counted a frame.
    await expect
        .poll(() =>
            page.evaluate(async () => (await (window as any).__pmdTestApi.lakeside?.bench(250))?.frames ?? 0),
        )
        .toBeGreaterThan(0);

    const shot = await lake.screenshot();
    const pixels = await page.evaluate(async b64 => {
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(bitmap, 0, 0);
        const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
        const colours = new Set<number>();
        for (let i = 0; i < data.length; i += 4) {
            colours.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
        }
        return { width: bitmap.width, height: bitmap.height, distinct: colours.size };
    }, shot.toString('base64'));
    expect(pixels.width, 'the canvas has a size').toBeGreaterThan(0);
    expect(pixels.distinct, 'the lake drew more than a flat fill').toBeGreaterThanOrEqual(MIN_DISTINCT_COLOURS);

    // The player's Cast.
    await cast.click();
    await expect(pond.getByRole('log', { name: 'Pond log' })).toContainText('You cast the line out over the pond');
    await expect(lake).toHaveAccessibleName(/bobber|line flies/i);

    // A panel opens over the lake with the line still out.
    await pond.getByRole('button', { name: 'Log', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Log' })).toBeVisible();
    expect(await page.evaluate(() => (window as any).__pmdTestApi.fishingState().active)).toBe(true);
});
