/**
 * The lantern wall's crescent moon in the real square, on the south road: one
 * boot of a BUILT app, the wall up with the player's own lantern on it, shot
 * close up and with the WHOLE square in view, by day and by night.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-lantern-crescent.cjs http://localhost:4201 <outDir>
 *
 * The sheet is answered from `docs/reference/lantern-wall/staging/`. It
 * also walks the leader up from the road, waits for the wall's own prompt and
 * opens the panel with E, and throws when either does not come.
 *
 * Writes `close-<day|night>.png` and `south-road-<day|night>.png`.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { openApp, playFromMenu, HUB_ENTRY_BEATS } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = path.resolve(process.argv[3] || 'tmp/lantern-crescent');
const WALL_KEY = ':lantern-wall';
/** The map, and a 16:9 view that holds all of it at 2 screen px to a map px. */
const MAP = { w: 944, h: 704 };
const VIEW = { width: 2504, height: 1408 };
/** The camera's zoom is over a 1080 px high view, whatever the canvas's own size. */
const WHOLE = 1080 / MAP.h;
/** `LANTERN_WALL_POINT`, and where on the road the leader walks up to it from. */
const WALL = { x: 552, y: 598, from: { x: 512, y: 590 } };
const HOURS = { day: 13, night: 22 };
/** Beats of a save well into Act 2, so the Old Well stands in its corner too. */
const BEATS = [...HUB_ENTRY_BEATS, 'act2.team-alakazam', 'act2.jirachi-day-4', 'act2.jirachi-day-7'];
/** The close-up: map px around the wall, at this many screen px each. */
const CLOSE = { w: 150, h: 96, dy: -26, scale: 8 };
const PNG_STAGING = path.resolve(__dirname, '../docs/reference/lantern-wall/staging');

const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);
const frames = (page, n) => page.evaluate(async k => {
    for (let i = 0; i < k; i++) await new Promise(r => requestAnimationFrame(() => r(null)));
}, n);
const place = (page, { x, y }) => page.evaluate(([px, py]) => window.__pmdTestApi.placeWalker(px, py), [x, y]);

async function shoot(page, file, at, zoom, clip) {
    await page.evaluate(([x, y, z]) => window.__pmdTestApi.cameraFly({
        fromX: x, fromY: y, toX: x, toY: y, zoom: z, fromZoom: z, ms: 0, refollow: false,
    }), [at.x, at.y, zoom]);
    await frames(page, 4);
    const size = { x: Math.round((VIEW.width - clip.w) / 2), y: Math.round((VIEW.height - clip.h) / 2), width: clip.w, height: clip.h };
    await page.screenshot({ path: path.join(OUT, `${file}.png`), clip: size });
    log('wrote', `${file}.png`);
}

/** Walk up and press E, as a player does: the wall's prompt, then its panel. */
async function openPanel(page, from) {
    await place(page, from);
    await page.waitForFunction(([key, x, y]) => {
        if (window.__pmdTestApi.hubStations()?.prompt?.endsWith(key)) return true;
        window.__pmdTestApi.placeWalker(x, y);
        return false;
    }, [WALL_KEY, from.x, from.y], { timeout: 15000 });
    // Held over a few frames: Phaser forgets a key that goes down and up inside one.
    await page.keyboard.down('e');
    await frames(page, 3);
    await page.keyboard.up('e');
    const dialog = page.locator('app-lantern-dialog');
    await dialog.waitFor({ timeout: 15000 });
    return dialog;
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    try {
        const page = await (await browser.newContext({ baseURL: BASE, viewport: VIEW })).newPage();
        page.on('pageerror', e => console.warn('[pageerror]', e.message));
        await page.route('**/feature/lantern-wall/*.png', route => route.fulfill({
            path: path.join(PNG_STAGING, new URL(route.request().url()).pathname.replace(/^.*(?=\/feature\/)/, '')),
            headers: { 'access-control-allow-origin': '*' },
        }));
        await openApp(page, {});
        await playFromMenu(page, { beats: BEATS });
        log('in the square');
        await page.waitForTimeout(3000); // COMMAND: sit out the square's fade-in.
        // The player's own lantern, written at the wall: the picker's first word.
        const dialog = await openPanel(page, WALL.from);
        await dialog.getByRole('button').first().click();
        for (let i = 0; i < 2; i++) {
            await dialog.getByRole('option').first().click();
            await frames(page, 6);
        }
        if (await dialog.count()) await dialog.getByRole('button').last().click();
        await dialog.waitFor({ state: 'detached' });
        log('prompt and panel answered; own lantern written');
        await page.addStyleTag({ content: 'body * { visibility: hidden !important; } canvas { visibility: visible !important; }' });
        for (const [hour, at] of Object.entries(HOURS)) {
            await page.evaluate(h => window.__pmdLighting.setHour(h), at);
            // On the crossroads: the same spot in both pictures, out of every prompt's reach.
            await place(page, { x: 504, y: 318 });
            await page.waitForTimeout(2500); // COMMAND: the lamps come on one after another over a second.
            await shoot(page, `south-road-${hour}`, { x: MAP.w / 2, y: MAP.h / 2 }, WHOLE, { w: MAP.w * 2, h: MAP.h * 2 });
            // On the road for scale, out of the wall's own reach.
            await place(page, { x: WALL.x - 48, y: WALL.y - 54 });
            await frames(page, 30);
            await shoot(page, `close-${hour}`, { x: WALL.x - 8, y: WALL.y + CLOSE.dy }, WHOLE * CLOSE.scale / 2, { w: CLOSE.w * CLOSE.scale, h: CLOSE.h * CLOSE.scale });
        }
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exit(1); });
