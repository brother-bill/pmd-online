/**
 * The guild entrance's concepts in the game (doc 87 §3.5, ticket G-2, #6763,
 * owner 2026-12-15: "real in-game captures, not boards on grass. The v5
 * square at its real camera and zoom, day and night (lamps on), with the
 * player standing at the stairs for scale, plus a 2x nearest-neighbour crop
 * of the entrance for detail. Show the shipped square without the entrance
 * next to each, for comparison").
 *
 * Each concept is a whole local v5 export (`guild-entrance/tile_concepts.py`
 * builds them from real tiles, east of Ampharos's shop). This script serves each export to the page
 * under `/__guild-entrance/<id>/` (a `page.route`, no server) and pins it with
 * `__pmdTestApi.useSquare('v5', base)`, so the square the game builds IS the
 * concept: its sprites sorted by their foot lines, its lamps and the station
 * lights on their schedule. The camera is the square's own: the walker is
 * placed at the stairs and the play camera (zoom 3) follows it; nothing flies
 * it. `today` is the shipped v5 export, unchanged, captured at each concept's
 * spot for the comparison.
 *
 *   python3 -I scripts/guild-entrance/tile_concepts.py build <v5-export> <sources> <concepts>
 *   python3 -I scripts/square_v5_atlas.py <concepts>/H1   (and H2, today)
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-guild-entrance-2d.cjs http://localhost:4201 <concepts> [outDir]
 *
 * The night needs the concepts' station lights (the two lanterns over the
 * opening), which are G-3's code (doc 87 §3.5.5): for the captures they were
 * applied to a local build only, never committed.
 *
 * Writes, to `outDir` (default `records/review/guild-entrance-hole`), per
 * concept id and time (`day` 13:00, `night` 22:00):
 * - `<id>-<time>-play.png`: the 1920×1080 view, the player at the top of the stairs;
 * - `<id>-<time>-crop2x.png`: the entrance, cut from that view at the same
 *   world box for every id, then 2x nearest-neighbor;
 * - `today-at-<id>-<time>-*.png`: the shipped square at the same spot;
 * - `fallback-5327-<time>-play.png`: the shipped 5327 square, which gets the
 *   entrance's prompt and no new art, on the grass east of the shop's fence
 *   (the prompt is drawn over the capture: the station is G-3's).
 * The square and its sprites are not all the game's own art, so these go on
 * the pull request and in the records, not in docs/.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { recordsDir } = require('./lib/records-dir.cjs');
const { openApp, playFromMenu } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const CONCEPTS = path.resolve(process.argv[3] || 'tmp/guild-entrance');
const OUT = path.resolve(process.argv[4] || recordsDir('review', 'guild-entrance-hole'));
const VIEW = { width: 1920, height: 1080 };
/** Where the player stands for scale, per concept: at the top of the stairs, on the south rim. */
const SPOTS = { H1: { x: 868, y: 510 }, H2: { x: 868, y: 510 } };
/** The entrance's world box for the 2x crops (east of Ampharos's shop): the same for every id, so they compare. */
const CROP = { x: 780, y: 372, w: 164, h: 176 };
const HOURS = { day: 13, night: 22 };
/**
 * 5327 has forest where v5 has the open grass east of the shop, so its entrance is its own
 * station point (each square places its stations): the grass east of the shop's fence
 * (doc 87 §3.5.6). The prompt is drawn over the capture; the station is G-3's.
 */
const FALLBACK = { player: { x: 850, y: 452 }, prompt: { x: 850, y: 428 } };

const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

async function frames(page, n) {
    for (let i = 0; i < n; i++) await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(null))));
}

/** A fresh page standing in the square the export pins (fresh: the square keeps its base texture across entries). */
async function enter(browser, choice, base) {
    const context = await browser.newContext({ baseURL: BASE, viewport: VIEW });
    const page = await context.newPage();
    page.on('pageerror', e => console.warn('[pageerror]', e.message));
    await page.route('**/__guild-entrance/**', route => {
        const rel = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/__guild-entrance\//, ''));
        const file = path.join(CONCEPTS, rel);
        if (!file.startsWith(CONCEPTS) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
        return route.fulfill({ contentType: file.endsWith('.json') ? 'application/json' : 'image/png', body: fs.readFileSync(file) });
    });
    await openApp(page);
    await page.evaluate(([c, b]) => window.__pmdTestApi.useSquare(c, b), [choice, base]);
    await playFromMenu(page);
    await page.addStyleTag({ content: 'body * { visibility: hidden !important; } canvas { visibility: visible !important; }' });
    await page.waitForTimeout(5000); // COMMAND: sit out the square's fade-in and the atlas mounting.
    return { page, context };
}

/** Stand the player at the spot and let the square's own camera settle on them. */
async function stand(page, spot) {
    await page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), [spot.x, spot.y]);
    let last = '';
    for (let i = 0; i < 40; i++) {
        await frames(page, 6);
        const f = await page.evaluate(() => window.__pmdTestApi.cameraFrame());
        const key = `${Math.round(f.worldView.x * 10)},${Math.round(f.worldView.y * 10)}`;
        if (key === last) return f;
        last = key;
    }
    return page.evaluate(() => window.__pmdTestApi.cameraFrame());
}

/** The view, and the entrance's world box cut from it and doubled (nearest neighbor). */
async function shoot(page, frame, name) {
    const file = path.join(OUT, `${name}-play.png`);
    await page.screenshot({ path: file });
    const s = (VIEW.width / frame.width) * frame.zoom;
    const clip = {
        x: Math.round((CROP.x - frame.worldView.x) * s),
        y: Math.round((CROP.y - frame.worldView.y) * s),
        width: Math.round(CROP.w * s),
        height: Math.round(CROP.h * s),
    };
    const crop = await page.screenshot({ clip });
    await page.evaluate(async ([b64, w, h]) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = w * 2;
        c.height = h * 2;
        const g = c.getContext('2d');
        g.imageSmoothingEnabled = false;
        g.drawImage(img, 0, 0, w * 2, h * 2);
        window.__guildCrop = c.toDataURL('image/png');
    }, [crop.toString('base64'), clip.width, clip.height]);
    const url = await page.evaluate(() => window.__guildCrop);
    fs.writeFileSync(path.join(OUT, `${name}-crop2x.png`), Buffer.from(url.split(',')[1], 'base64'));
    log('wrote', name);
}

/** The entrance's walk-up prompt as the square draws prompts (gold over a dark rim), over the hole. */
async function prompt(page, frame, text, wx, wy) {
    const s = (VIEW.width / frame.width) * frame.zoom;
    await page.evaluate(([t, x, y]) => {
        const label = document.createElement('div');
        label.id = 'guild-entrance-prompt';
        label.textContent = t;
        Object.assign(label.style, {
            position: 'fixed', left: `${x}px`, top: `${y}px`, transform: 'translate(-50%, -100%)',
            font: 'bold 28px sans-serif', whiteSpace: 'nowrap', color: '#ffd54f', textShadow: '0 0 4px #1a1208, 0 0 4px #1a1208, 2px 2px 0 #1a1208', zIndex: 99999,
        });
        label.style.setProperty('visibility', 'visible', 'important');
        document.body.appendChild(label);
    }, [text, (wx - frame.worldView.x) * s, (wy - frame.worldView.y) * s]);
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    const ids = Object.keys(SPOTS).filter(id => fs.existsSync(path.join(CONCEPTS, id, 'square-v5.json')));
    for (const id of ['today', ...ids]) {
        const { page, context } = await enter(browser, 'v5', `${BASE}/__guild-entrance/${id}`);
        for (const [time, hour] of Object.entries(HOURS)) {
            await page.evaluate(h => window.__pmdLighting.setHour(h), hour);
            for (const spotId of id === 'today' ? ids : [id]) {
                const frame = await stand(page, SPOTS[spotId]);
                await frames(page, 30);
                await shoot(page, frame, id === 'today' ? `today-at-${spotId}-${time}` : `${id}-${time}`);
            }
        }
        await context.close();
    }
    const { page, context } = await enter(browser, 'shipped');
    for (const [time, hour] of Object.entries(HOURS)) {
        await page.evaluate(h => window.__pmdLighting.setHour(h), hour);
        const frame = await stand(page, FALLBACK.player);
        await frames(page, 30);
        await prompt(page, frame, "The Lampkeepers' Guild", FALLBACK.prompt.x, FALLBACK.prompt.y);
        await shoot(page, frame, `fallback-5327-${time}`);
        await page.evaluate(() => document.getElementById('guild-entrance-prompt')?.remove());
    }
    await context.close();
    await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
