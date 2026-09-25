import { test, expect } from '../helpers/fixtures';

/**
 * The Lakeside 3D tab (doc 44, F3D-7) — the ONE browser test the lake has.
 *
 * Everything the lake decides is a unit spec already: the reel machine and
 * its parity with the 2D pond, the camera across the three input worlds, the
 * clock, the capability gate, the chunk's size, the view's DOM wiring. What
 * none of them can say is the SEAM: that the `@defer` chunk really arrives,
 * that three.js really gets a WebGL2 context on a real canvas and draws the
 * lake into it, and that a cast from the button reaches `FishingService` and
 * comes back out as the words a screen reader hears. So this asserts exactly
 * that and nothing the engine owns:
 *
 * 1. the pond (warped to — the walk is `landing-round-trip`'s subject) offers
 *    the tab, and the tab mounts a canvas named for the scene;
 * 2. the lake is DRAWING — the bench hook counts frames, which a lake whose
 *    context failed never does (it shows the interrupted card instead) — and
 *    the canvas has PIXELS, read from Playwright's own screenshot of the
 *    element, i.e. what the compositor shows, not a `readPixels` the page
 *    could fake. A black clear or a single flat fill fails the colour count;
 * 3. Cast lands in the pond log (`role="log"`, polite) and the canvas's name
 *    moves to the phase line (§3.4).
 *
 * No wait here is on a timer: each is a poll on a state the page publishes.
 * `resetGame` closes the dialog afterwards, which reels the line in and wakes
 * Phaser (the view parks it while the lake draws).
 */

/**
 * Distinct colours a drawn lake shows at minimum. The sky gradient alone is
 * hundreds; a flat clear is one, and the dialog's dark stage behind a canvas
 * that never drew is one too.
 */
const MIN_DISTINCT_COLOURS = 64;

test('the Lakeside 3D tab draws the lake and a cast is announced', async ({ game }) => {
    await game.skipWithoutAssets();
    const { page } = game;

    await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('pond'));
    const pond = page.getByRole('dialog', { name: 'Whiscash Pond' });
    await expect(pond).toBeVisible();

    // Offered only on a WebGL2 device (§8.4). Headless Chromium is one —
    // SwiftShader under CI — so a missing tab here is a failed gate, not a skip.
    await pond.getByRole('tab', { name: 'Lakeside 3D' }).click();
    const lake = pond.getByRole('img', { name: /wooden jetty/i });
    await expect(lake).toBeVisible({ timeout: 30_000 });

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

    await pond.getByRole('button', { name: 'Cast', exact: true }).click();
    await expect(pond.getByRole('log', { name: 'Pond log' })).toContainText('You cast the line out over the pond');
    await expect(lake).toHaveAccessibleName(/bobber is floating/i);

    // Full screen (owner, 2026-09-24): the stage fills the screen and the
    // canvas redraws at the new size; the pond behind it is still open after.
    const before = await lake.boundingBox();
    await pond.getByRole('button', { name: 'Full screen', exact: true }).click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement?.className ?? '')).toContain('stage');
    const viewport = page.viewportSize()!;
    await expect
        .poll(async () => (await lake.boundingBox())?.width ?? 0, { message: 'the canvas grows to the screen' })
        .toBeGreaterThan(viewport.width * 0.95);
    expect((await lake.boundingBox())!.width).toBeGreaterThan(before!.width);
    await pond.getByRole('button', { name: 'Exit full screen', exact: true }).click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
    await expect(pond).toBeVisible();
});
