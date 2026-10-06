/**
 * Town lighting captures (owner playtest 2026-10-06: "weird grey sharp
 * octagonal shadow" on every square building, and no light from the Dance
 * Stadium). Scene-level, not a spec: boots a BUILT app, walks into the square,
 * pins the civil hour with `window.__pmdLighting.setHour(h)` and frames the
 * whole map with `__pmdTestApi.cameraFly`, then does the same on the Guild
 * Grounds, where the Stadium, the guild's tree house and Voltorb's dome are.
 *
 *   pnpm run e2e:build                       # debugHooks: __pmdTestApi + __pmdLighting
 *   npx http-server ../../dist/apps/pmd-online-e2e/browser -p 4374 --silent \
 *       --proxy 'http://localhost:4374?' &
 *   node scripts/capture-town-lighting.cjs http://localhost:4374 docs/handoffs/<prefix>
 *
 * Writes `<prefix>-square-<hour>.jpg`, `<prefix>-north-<hour>.jpg` and
 * close-ups of the Stadium. No assertions: run it before and after a lighting
 * change and look. Playwright is a root workspace dep, required by absolute
 * path per the `verify` skill; the boot is `@singularity/pmd-capture`'s (run
 * `pnpm run build` in `libs/pmd-capture` once in a fresh checkout).
 */
const path = require('node:path');
const { chromium } = require(
    path.resolve(__dirname, '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'),
);
const { bootToHub, enterNorth } = require(path.resolve(__dirname, '../../../libs/pmd-capture/dist/automation'));

const BASE = process.argv[2] || 'http://localhost:4374';
const PREFIX = process.argv[3] || 'town-lighting';
const SQUARE_HOURS = [16, 17.5, 19, 19.5, 21, 23];
const NORTH_HOURS = [16, 17.5, 19.5, 23];

/** Two rendered frames: the lighting tick runs in postupdate. */
async function settle(page) {
    for (let i = 0; i < 6; i++) await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(null))));
}

async function frame(page, x, y, zoom) {
    await page.evaluate(([cx, cy, z]) => window.__pmdTestApi.cameraFly({
        fromX: cx, fromY: cy, toX: cx, toY: cy, zoom: z, fromZoom: z, ms: 0, refollow: false,
    }), [x, y, zoom]);
}

async function shoot(page, file) {
    await settle(page);
    await page.screenshot({ path: file, type: 'jpeg', quality: 86 });
    console.log('wrote', file);
}

(async () => {
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    const context = await browser.newContext({ baseURL: BASE, viewport: { width: 1920, height: 1080 } });
    const page = await context.newPage();
    page.on('pageerror', error => console.warn('[pageerror]', error.message));
    await bootToHub(page);
    // The DOM HUD sits over the canvas; the captures are of the world.
    await page.addStyleTag({ content: 'body * { visibility: hidden !important; } canvas { visibility: visible !important; }' });
    await page.waitForTimeout(4000); // COMMAND: sit out the square's camera fade-in.

    // The whole square (944x704) inside the 1920x1080 backing store.
    for (const hour of SQUARE_HOURS) {
        await page.evaluate(h => window.__pmdLighting.setHour(h), hour);
        await frame(page, 472, 352, 1.5);
        await shoot(page, `${PREFIX}-square-${String(hour).replace('.', '_')}.jpg`);
    }

    await page.evaluate(() => window.__pmdLighting.clear());
    await enterNorth(page);
    await page.waitForTimeout(4000); // COMMAND: the fade-in, and the marquee, café and set dressing mounting.
    for (const hour of NORTH_HOURS) {
        await page.evaluate(h => window.__pmdLighting.setHour(h), hour);
        await frame(page, 456, 348, 1.5);
        await shoot(page, `${PREFIX}-north-${String(hour).replace('.', '_')}.jpg`);
    }
    // The Stadium's door, close.
    for (const hour of [19.5, 23]) {
        await page.evaluate(h => window.__pmdLighting.setHour(h), hour);
        await frame(page, 110, 500, 4);
        await shoot(page, `${PREFIX}-stadium-${String(hour).replace('.', '_')}.jpg`);
    }
    await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
