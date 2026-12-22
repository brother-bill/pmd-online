/**
 * The square's lantern wall, looked at (doc 92 §2.1; owner 2026-12-22): one
 * boot of a BUILT app a look, standing in the real square with the wall up
 * and the player's own lantern on it, shot by day, dusk and night at the
 * square's normal zoom (3), close up by day and night, and once with its
 * walk-up label.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-lantern-wall.cjs http://localhost:4201 <outDir> [moon|drawn]
 *
 * `moon` (the default) is the wall, its sheet answered from
 * `docs/reference/lantern-wall/staging/`; `drawn` is what stands while the
 * sheet is not here (the request is refused). `moon` also shoots the sway,
 * `moon-sway-<nn>.png`.
 *
 * Writes `<look>-<day|dusk|night|label>.png` and `<look>-close-<day|night>.png`.
 * No assertions.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { openApp, playFromMenu, HUB_ENTRY_BEATS } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = path.resolve(process.argv[3] || 'tmp/lantern-wall');
const LOOK = process.argv[4] || 'moon';
const WALL_KEY = ':lantern-wall';
const VIEW = { width: 1920, height: 1080 };
/** The wall's feet line (`LANTERN_WALL_POINT`), and where the leader stands: beside it for scale, out of the prompt's reach. */
const WALL = { x: 461, y: 376 };
const LEADER = { x: 524, y: 340 };
const STAGING = path.resolve(__dirname, '../docs/reference/lantern-wall/staging');
const HOURS = { day: 13, dusk: 17.6, night: 22 };
/** About one swing of a lantern (`BALANCE.lanternWall.sway`). */
const SWAY_FRAMES = 16;
/** World boxes: the normal-zoom still and the close-up. */
const BOX = { w: 200, h: 130, dy: -22 };
const CLOSE = { w: 68, h: 78, dy: -29 };

const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);
const frames = (page, n) => page.evaluate(async k => {
    for (let i = 0; i < k; i++) await new Promise(r => requestAnimationFrame(() => r(null)));
}, n);

async function shoot(page, box, zoom, file) {
    const [cx, cy] = [WALL.x, WALL.y + box.dy];
    await page.evaluate(([x, y, z]) => window.__pmdTestApi.cameraFly({
        fromX: x, fromY: y, toX: x, toY: y, zoom: z, fromZoom: z, ms: 0, refollow: false,
    }), [cx, cy, zoom]);
    await frames(page, 4);
    const clip = {
        x: Math.round(VIEW.width / 2 - (box.w / 2) * zoom),
        y: Math.round(VIEW.height / 2 - (box.h / 2) * zoom),
        width: box.w * zoom,
        height: box.h * zoom,
    };
    await page.screenshot({ path: path.join(OUT, `${file}.png`), clip });
    log('wrote', `${file}.png`);
}

/** Write the player's own lantern at the wall, as a player does: walk up, E, the picker's first word. */
async function writeOwn(page) {
    const dialog = page.locator('app-lantern-dialog');
    // The wall first: an E with nothing in reach opens the player's own card, which then holds every press.
    await page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), [WALL.x, WALL.y - 22]);
    await page.waitForFunction(([key, x, y]) => {
        const prompt = window.__pmdTestApi.hubStations()?.prompt;
        if (prompt?.endsWith(key)) return true;
        window.__pmdTestApi.placeWalker(x, y);
        return false;
    }, [WALL_KEY, WALL.x, WALL.y - 22], { timeout: 60000 });
    // Held over a few frames: Phaser forgets a key that goes down and up inside one.
    await page.keyboard.down('e');
    await frames(page, 3);
    await page.keyboard.up('e');
    await dialog.waitFor({ timeout: 20000 }).catch(() => undefined);
    if (!(await dialog.isVisible())) {
        await page.screenshot({ path: path.join(OUT, 'stuck.png') });
        throw new Error(`the wall's panel did not open; the page is in ${path.join(OUT, 'stuck.png')}`);
    }
    await dialog.getByRole('button').first().click();
    for (let i = 0; i < 2; i++) {
        await dialog.getByRole('option').first().click();
        await frames(page, 6);
    }
    if (await dialog.count()) await dialog.getByRole('button').last().click();
    await dialog.waitFor({ state: 'detached' });
    log('own lantern written');
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    try {
        const context = await browser.newContext({ baseURL: BASE, viewport: VIEW });
        const page = await context.newPage();
        page.on('pageerror', e => console.warn('[pageerror]', e.message));
        await page.route('**/feature/lantern-wall/*.png', route => LOOK === 'drawn' ? route.abort() : route.fulfill({
            path: path.join(STAGING, new URL(route.request().url()).pathname.replace(/^.*(?=\/feature\/)/, '')),
            headers: { 'access-control-allow-origin': '*' },
        }));
        await openApp(page, {});
        await playFromMenu(page, { beats: [...HUB_ENTRY_BEATS, 'act2.jirachi-day-4'] });
        log('in the square');
        await page.waitForTimeout(3000); // COMMAND: sit out the square's fade-in.
        await writeOwn(page);
        await page.addStyleTag({ content: 'body * { visibility: hidden !important; } canvas { visibility: visible !important; }' });
        await page.evaluate(() => window.__pmdLighting.setHour(13));
        await shoot(page, BOX, 3, `${LOOK}-label`);
        await page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), [LEADER.x, LEADER.y]);
        for (const [name, hour] of Object.entries(HOURS)) {
            await page.evaluate(h => window.__pmdLighting.setHour(h), hour);
            // COMMAND: the lamps come on one after another over a second.
            await page.waitForTimeout(2500);
            await shoot(page, BOX, 3, `${LOOK}-${name}`);
            if (name !== 'dusk') await shoot(page, CLOSE, 8, `${LOOK}-close-${name}`);
        }
        if (LOOK === 'moon') for (let i = 0; i < SWAY_FRAMES; i++) {
            await shoot(page, CLOSE, 4, `moon-sway-${String(i).padStart(2, '0')}`);
            await page.waitForTimeout(200); // COMMAND: let the lanterns swing on.
        }
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exit(1); });
