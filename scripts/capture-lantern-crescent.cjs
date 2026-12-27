/**
 * The lantern wall's crescent moon in the real square, in each of the places
 * it could stand (owner, 2026-12-22): one boot of a BUILT app, the wall up
 * with the player's own lantern on it, shot close up in today's place and
 * with the WHOLE square in view in every place, by day and by night.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-lantern-crescent.cjs http://localhost:4201 <outDir>
 *
 * The sheet is answered from `docs/reference/lantern-wall/staging/`. At every
 * place it also walks the leader up, waits for the wall's own prompt and
 * opens the panel with E, and throws when either does not come.
 *
 * Writes `close-<day|night>.png` and `<place>-<day|night>.png`.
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
/** `LANTERN_WALL_PLACES`, and where the leader walks up to it from. */
const PLACES = {
    plaza: { x: 461, y: 376, from: { x: 461, y: 350 } },
    'south-road': { x: 552, y: 598, from: { x: 512, y: 590 } },
    'bank-corner': { x: 583, y: 292, from: { x: 583, y: 304 } },
};
const HOURS = { day: 13, night: 22 };
/** Beats of a save well into Act 2, so the Old Well stands in its corner too. */
const BEATS = [...HUB_ENTRY_BEATS, 'act2.team-alakazam', 'act2.jirachi-day-4', 'act2.jirachi-day-7'];
/** The close-up: map px around the wall in the plaza, at this many screen px each. */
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
        const dialog = await openPanel(page, PLACES.plaza.from);
        await dialog.getByRole('button').first().click();
        for (let i = 0; i < 2; i++) {
            await dialog.getByRole('option').first().click();
            await frames(page, 6);
        }
        if (await dialog.count()) await dialog.getByRole('button').last().click();
        await dialog.waitFor({ state: 'detached' });
        log('own lantern written');
        const places = Object.entries(PLACES);
        for (const [name, at] of places) {
            if (!(await page.evaluate(id => window.__pmdTestApi.lanternWallPlace(id), name))) throw new Error('not in the square');
            const panel = await openPanel(page, at.from);
            log(name, 'prompt and panel answer');
            await page.keyboard.press('Escape');
            await panel.waitFor({ state: 'detached' });
        }
        await page.addStyleTag({ content: 'body * { visibility: hidden !important; } canvas { visibility: visible !important; }' });
        for (const [hour, at] of Object.entries(HOURS)) {
            await page.evaluate(h => window.__pmdLighting.setHour(h), at);
            for (const [name, spot] of places) {
                await page.evaluate(id => window.__pmdTestApi.lanternWallPlace(id), name);
                // On the crossroads: the same spot in every picture, out of every prompt's reach.
                await place(page, { x: 504, y: 318 });
                await page.waitForTimeout(2500); // COMMAND: the lamps come on one after another over a second.
                await shoot(page, `${name}-${hour}`, { x: MAP.w / 2, y: MAP.h / 2 }, WHOLE, { w: MAP.w * 2, h: MAP.h * 2 });
                if (name !== 'plaza') continue;
                await place(page, { x: spot.x + 63, y: spot.y - 36 }); // Beside it for scale, out of the prompt's reach.
                await frames(page, 30);
                await shoot(page, `close-${hour}`, { x: spot.x + 8, y: spot.y + CLOSE.dy }, WHOLE * CLOSE.scale / 2, { w: CLOSE.w * CLOSE.scale, h: CLOSE.h * CLOSE.scale });
            }
        }
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exit(1); });
