/**
 * The guild entrance's concepts in the game (doc 87 §3.5, ticket G-2, #6763:
 * painted by PixelLab into a crop of the real square, then seen "drawn in
 * place on the v5 square, day and night, at the square's real scale and
 * camera"). Each concept is a whole local v5 export that
 * `guild-entrance/pixellab_concepts.py export` wrote from PixelLab's results;
 * this script serves it to the page under `/__guild-entrance/<id>/` (a
 * `page.route`, no server) and pins it with `__pmdTestApi.useSquare('v5',
 * base)`, so the square the game builds IS the concept: its sprites sorted by
 * their foot lines, its lamps on the lamp schedule, its windows lit at dusk,
 * the walker standing in it.
 *
 *   python3 -I scripts/guild-entrance/pixellab_concepts.py export <v5-export> <work> <concepts>
 *   python3 -I scripts/square_v5_atlas.py <concepts>/A   (and B, C)
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-guild-entrance-2d.cjs http://localhost:4201 <concepts> [outDir]
 *
 * Writes, to `outDir` (default `records/review/guild-entrance-pixellab`):
 * - `concept-<id>-<day|night>-site.png`: the site at zoom 4 (13:00 and
 *   22:00), the walker at the stair head for scale;
 * - `concept-<id>-<day|night>-play.png`: the same at the square's own play
 *   zoom (`SQUARE_PLAY_ZOOM`), what a player sees walking up;
 * - `fallback-5327-<day|night>-site.png`: the shipped square, which gets the
 *   entrance's prompt at the hole and no new art (the prompt is drawn over
 *   the capture: the station is G-3's).
 * The v5 square and its sprites are not all the game's own art, so these go
 * on the pull request and in the records, not in docs/.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { recordsDir } = require('./lib/records-dir.cjs');
const { openApp, playFromMenu } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const CONCEPTS = path.resolve(process.argv[3] || 'tmp/guild-entrance');
const OUT = path.resolve(process.argv[4] || recordsDir('review', 'guild-entrance-pixellab'));
const VIEW = { width: 1920, height: 1080 };
const SITE = { x: 650, y: 488, zoom: 4 };
/** The square's camera zoom while a player walks it (HUB_DESCRIPTOR's town zoom). */
const SQUARE_PLAY_ZOOM = 3;
/** Where the walker stands for scale: on the apron, at the stair head. */
const WALKER = { x: 650, y: 482 };
const HOURS = { day: 13, night: 22 };

const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

async function settle(page) {
    for (let i = 0; i < 10; i++) await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(null))));
}

async function frame(page, x, y, zoom) {
    await page.evaluate(([cx, cy, z]) => window.__pmdTestApi.cameraFly({
        fromX: cx, fromY: cy, toX: cx, toY: cy, zoom: z, fromZoom: z, ms: 0, refollow: false,
    }), [x, y, zoom]);
}

/**
 * A fresh page standing in the square the concept pins. Fresh, because the
 * square keeps its base layer's texture under one key across entries: a
 * re-entry onto another export reused the first base.png (measured: the
 * objects changed, the ground did not), so each square is pinned before its
 * first entry.
 */
async function enter(browser, choice, base) {
    const context = await browser.newContext({ baseURL: BASE, viewport: VIEW });
    const page = await context.newPage();
    page.on('pageerror', e => console.warn('[pageerror]', e.message));
    page.on('console', m => { if (m.text().includes('SquareV5')) console.warn('[page]', m.text()); });
    await page.route('**/__guild-entrance/**', route => {
        const rel = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/__guild-entrance\//, ''));
        const file = path.join(CONCEPTS, rel);
        if (!file.startsWith(CONCEPTS) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
        const type = file.endsWith('.json') ? 'application/json' : 'image/png';
        return route.fulfill({ contentType: type, body: fs.readFileSync(file) });
    });
    await openApp(page);
    await page.evaluate(([c, b]) => window.__pmdTestApi.useSquare(c, b), [choice, base]);
    await playFromMenu(page);
    await page.addStyleTag({ content: 'body * { visibility: hidden !important; } canvas { visibility: visible !important; }' });
    await page.waitForTimeout(5000); // COMMAND: sit out the square's fade-in and the atlas mounting.
    await page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), [WALKER.x, WALKER.y]);
    await settle(page);
    return { page, context };
}

async function shoot(page, file, x, y, zoom) {
    await frame(page, x, y, zoom);
    await settle(page);
    await page.screenshot({ path: path.join(OUT, file) });
    log('wrote', file);
}

/** The entrance's walk-up prompt as the square draws prompts (gold over a dark rim), over the hole. */
async function prompt(page, text, wx, wy) {
    await page.evaluate(([t, x, y, z, s]) => {
        const label = document.createElement('div');
        label.id = 'guild-entrance-prompt';
        label.textContent = t;
        Object.assign(label.style, {
            position: 'fixed', left: `${960 + (x - s.x) * z}px`, top: `${540 + (y - s.y) * z}px`,
            transform: 'translate(-50%, -100%)', font: 'bold 36px sans-serif', color: '#ffd54f',
            textShadow: '0 0 4px #1a1208, 0 0 4px #1a1208, 2px 2px 0 #1a1208', zIndex: 99999,
        });
        label.style.setProperty('visibility', 'visible', 'important');
        document.body.appendChild(label);
    }, [text, wx, wy, SITE.zoom, SITE]);
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    for (const id of ['A', 'B', 'C']) {
        const { page, context } = await enter(browser, 'v5', `${BASE}/__guild-entrance/${id}`);
        const report = await page.evaluate(() => window.__pmdTestApi.squareV5());
        log(id, 'square', JSON.stringify(report).slice(0, 60));
        for (const [time, hour] of Object.entries(HOURS)) {
            await page.evaluate(h => window.__pmdLighting.setHour(h), hour);
            await shoot(page, `concept-${id}-${time}-site.png`, SITE.x, SITE.y, SITE.zoom);
            await shoot(page, `concept-${id}-${time}-play.png`, SITE.x + 20, SITE.y - 10, SQUARE_PLAY_ZOOM);
        }
        await context.close();
    }
    const { page, context } = await enter(browser, 'shipped');
    for (const [time, hour] of Object.entries(HOURS)) {
        await page.evaluate(h => window.__pmdLighting.setHour(h), hour);
        await frame(page, SITE.x, SITE.y, SITE.zoom);
        await settle(page);
        await prompt(page, "The Lampkeepers' Guild", 649, 440);
        await page.screenshot({ path: path.join(OUT, `fallback-5327-${time}-site.png`) });
        await page.evaluate(() => document.getElementById('guild-entrance-prompt')?.remove());
        log('wrote', `fallback-5327-${time}-site.png`);
    }
    await context.close();
    await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
