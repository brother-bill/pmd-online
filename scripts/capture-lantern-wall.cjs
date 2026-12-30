/**
 * The lantern wall on the Landing, looked at in the running game (doc 92
 * §2.1): one boot of a BUILT app, the wall up with the player's own lantern
 * on it, shot with the WHOLE map in view and close up with the leader beside
 * it, by day, dusk, night and dawn.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-lantern-wall.cjs http://localhost:4201 <outDir> [flags]
 *
 * The crescent's sheet is answered from `docs/reference/lantern-wall/staging/`.
 * Flags: `--drawn` refuses it, so the wall drawn in code stands; `--canvas`
 * boots the Canvas renderer ("Play with simple graphics"); `--daytime` turns
 * Always daytime on; `--still` asks for reduced motion; `--touch` is a touch
 * screen; `--none` is the same
 * map before the first festival, to compare everything else with.
 * `--square` shoots the whole square at the same hours instead, to hold the
 * two nights side by side; `--hours=dusk,night` shoots only those, and
 * `--quick` goes straight to the pictures.
 *
 * It opens the panel first, by key, by a click on the moon from across the
 * path (a tap with `--touch`) and by the pad, and throws when one does not
 * answer.
 *
 * Writes `landing-<hour>.png` and `close-<hour>.png`, or `square-<hour>.png`.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { openApp, playFromMenu, enterSouth, HUB_ENTRY_BEATS } = require('@singularity/pmd-capture/automation');

const [BASE = 'http://localhost:4201', OUT_ARG = 'tmp/lantern-wall'] = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
const wanted = process.argv.find(arg => arg.startsWith('--hours='))?.slice(8).split(',');
const flag = name => process.argv.includes(`--${name}`);
const OUT = path.resolve(OUT_ARG);
const STAGING = path.resolve(__dirname, '../docs/reference/lantern-wall/staging');
const WALL_KEY = ':lantern-wall';
/** The map, at 2 screen px to a map px in a 16:9 view that holds all of it. */
const MAP = { w: 504, h: 576 };
const VIEW = { width: 2048, height: MAP.h * 2 };
/** The camera's zoom is over a 1080 px high view, whatever the canvas's own size. */
const WHOLE = 1080 / MAP.h;
/** `LANTERN_WALL_POINT`, where the leader walks up to it, and beside it for the close-up. */
const WALL = { x: 126, y: 428, front: { x: 126, y: 403 }, beside: { x: 157, y: 407 } };
const AWAY = { x: 300, y: 300 };
/** The square (`square-v5.json`), and the view that holds it. */
const SQUARE = { w: 944, h: 704 };
const HOURS = { day: 13, dusk: 18.4, night: 22, dawn: 5.8 };
const CLOSE = { w: 150, h: 108, dx: 10, dy: -20, scale: 8 };
const BEATS = [...HUB_ENTRY_BEATS, 'act2.sea-sound', ...(flag('none') ? [] : ['act2.jirachi-day-4', 'act2.jirachi-day-7'])];

const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);
const frames = (page, n) => page.evaluate(async k => {
    for (let i = 0; i < k; i++) await new Promise(r => requestAnimationFrame(() => r(null)));
}, n);
const place = (page, { x, y }) => page.evaluate(([px, py]) => window.__pmdTestApi.placeWalker(px, py), [x, y]);
const offered = page => page.waitForFunction(key => window.__pmdTestApi.districtStations()?.prompt?.endsWith(key), WALL_KEY, { timeout: 15000 });

async function view(page, at, zoom) {
    await page.evaluate(([x, y, z]) => window.__pmdTestApi.cameraFly({
        fromX: x, fromY: y, toX: x, toY: y, zoom: z, fromZoom: z, ms: 0, refollow: false,
    }), [at.x, at.y, zoom]);
    await frames(page, 4);
}
async function shoot(page, file, at, zoom, clip) {
    await view(page, at, zoom);
    clip = { w: Math.min(clip.w, VIEW.width), h: Math.min(clip.h, VIEW.height) };
    const size = { x: Math.round((VIEW.width - clip.w) / 2), y: Math.round((VIEW.height - clip.h) / 2), width: clip.w, height: clip.h };
    await page.screenshot({ path: path.join(OUT, `${file}.png`), clip: size });
    log('wrote', `${file}.png`);
}

/** Each way a player opens the panel: the leader starts where it says, `press` acts, and the dialog must come. */
async function answers(page, how, from, press) {
    await place(page, from);
    await frames(page, 5);
    await press();
    const dialog = page.locator('app-lantern-dialog');
    await dialog.waitFor({ timeout: 15000 });
    log(`opened by ${how}`);
    return dialog;
}
async function close(page, dialog) {
    if (await dialog.count()) await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached', timeout: 10000 });
    await frames(page, 10);
}
/** A pad with nothing held but what `window.__pad` says. */
const fakePad = () => {
    window.__pad = [];
    navigator.getGamepads = () => [window.__padOn ? {
        id: 'Xbox 360 Controller (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: performance.now(), axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: window.__pad.includes(i), touched: false, value: window.__pad.includes(i) ? 1 : 0 })),
    } : null, null, null, null];
};

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    try {
        const context = await browser.newContext({ baseURL: BASE, viewport: VIEW, hasTouch: flag('touch'), reducedMotion: flag('still') ? 'reduce' : 'no-preference' });
        const page = await context.newPage();
        page.on('pageerror', e => console.warn('[pageerror]', e.message));
        await page.addInitScript(fakePad);
        if (flag('canvas')) await page.addInitScript(() => sessionStorage.setItem('pmd-simple-graphics-once', '1'));
        if (flag('daytime')) await page.addInitScript(() => localStorage.setItem('pmd:ui-settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('pmd:ui-settings') ?? '{}'), alwaysDaytime: true })));
        await page.route('**/feature/lantern-wall/*.png', route => (flag('drawn') ? route.fulfill({ status: 404 }) : route.fulfill({
            path: path.join(STAGING, new URL(route.request().url()).pathname.replace(/^.*(?=\/feature\/)/, '')),
            headers: { 'access-control-allow-origin': '*' },
        })));
        await openApp(page, {});
        await playFromMenu(page, { beats: BEATS });
        if (!flag('square')) await enterSouth(page);
        log('renderer', await page.evaluate(() => document.querySelector('canvas')?.getContext('2d') ? 'canvas' : 'webgl'));
        await page.waitForTimeout(2500); // COMMAND: sit out the fade-in.
        if (!flag('none') && !flag('quick') && !flag('square')) {
            const dialog = await answers(page, 'E', WALL.front, async () => {
                await offered(page);
                // Held over a few frames: Phaser forgets a key that goes down and up inside one.
                await page.keyboard.down('e');
                await frames(page, 3);
                await page.keyboard.up('e');
            });
            // The player's own lantern, written at the wall: the picker's first word.
            await dialog.getByRole('button').first().click();
            for (let i = 0; i < 2; i++) {
                await dialog.getByRole('option').first().click();
                await frames(page, 6);
            }
            await close(page, dialog);
            // The moon's upper horn, from across the path; the leader walks there by itself.
            await view(page, { x: MAP.w / 2, y: MAP.h / 2 }, WHOLE);
            const horn = { x: VIEW.width / 2 + (WALL.x - 6 - MAP.w / 2) * 2, y: VIEW.height / 2 + (WALL.y - 47 - MAP.h / 2) * 2 };
            if (!flag('drawn')) await close(page, await answers(page, flag('touch') ? 'a tap on the moon' : 'a click on the moon', { x: 210, y: 380 },
                () => (flag('touch') ? page.touchscreen.tap(horn.x, horn.y) : page.mouse.click(horn.x, horn.y))));
            await close(page, await answers(page, 'the pad', WALL.front, async () => {
                await page.evaluate(() => {
                    window.__padOn = true;
                    window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: navigator.getGamepads()[0] }));
                });
                await offered(page);
                await page.evaluate(() => (window.__pad = [2]));
                await frames(page, 6);
                await page.evaluate(() => (window.__pad = []));
            }));
            await page.evaluate(() => (window.__padOn = false));
        }
        await page.addStyleTag({ content: 'body * { visibility: hidden !important; } canvas { visibility: visible !important; }' });
        for (const [hour, at] of Object.entries(HOURS)) {
            if (wanted && !wanted.includes(hour)) continue;
            await page.evaluate(h => window.__pmdLighting.setHour(h), at);
            if (flag('square')) {
                await page.waitForTimeout(2500); // COMMAND: its lamps and windows come on one after another.
                const scale = VIEW.height / SQUARE.h;
                await shoot(page, `square-${hour}`, { x: SQUARE.w / 2, y: SQUARE.h / 2 }, 1080 / SQUARE.h, { w: Math.floor(SQUARE.w * scale), h: VIEW.height });
                continue;
            }
            await place(page, AWAY);
            await page.waitForTimeout(2500); // COMMAND: the lanterns come on one after another over a second.
            await shoot(page, `landing-${hour}`, { x: MAP.w / 2, y: MAP.h / 2 }, WHOLE, { w: MAP.w * 2, h: MAP.h * 2 });
            await place(page, WALL.beside);
            await frames(page, 30);
            await shoot(page, `close-${hour}`, { x: WALL.x + CLOSE.dx, y: WALL.y + CLOSE.dy }, WHOLE * CLOSE.scale / 2, { w: CLOSE.w * CLOSE.scale, h: CLOSE.h * CLOSE.scale });
        }
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exit(1); });
