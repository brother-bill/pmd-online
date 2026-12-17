/**
 * The guild entrance in the game (doc 87 §3.5, ticket G-2, #6763, then G-3's
 * ship, #6236). The owner, 2026-12-15: "real in-game captures, not boards on
 * grass. The v5 square at its real camera and zoom, day and night (lamps
 * on), with the player standing at the stairs for scale, plus a 2x
 * nearest-neighbour crop of the entrance for detail. Show the shipped square
 * without the entrance next to each, for comparison".
 *
 * Each id is a whole local v5 export under `<concepts>/<id>/`:
 * - `H1`, `H2`: the concepts, `tile_concepts.py build`;
 * - `ship`: the upload, `tile_concepts.py ship` (H2 with its hashed painting,
 *   the post's collider and the atlas, doc 87 §3.6);
 * - `today`: the live export, unchanged, captured at each id's spot for the
 *   comparison. With `--live` there is no local `today`: it is the live
 *   server itself (no `?square-v5-base`), for the check after the upload.
 * This script serves each local export to the page under
 * `/__guild-entrance/<id>/` (a `page.route`, no server) and pins it with
 * `__pmdTestApi.useSquare('v5', base)`, so the square the game builds IS that
 * export: its sprites sorted by their foot lines, its lamps, and the stairs'
 * two lanterns (G-3's station lights, lit: every page spends
 * `act1.alakazam-sighting`). The camera is the square's own: the walker is
 * placed at the stairs and the play camera (zoom 3) follows it.
 *
 *   python3 -I scripts/guild-entrance/tile_concepts.py ship <live-export> <sources> <concepts>/ship
 *   cp -r <live-export> <concepts>/today && python3 -I scripts/square_v5_atlas.py <concepts>/today
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-guild-entrance-2d.cjs http://localhost:4201 <concepts> [outDir] [--live]
 *
 * Writes, to `outDir` (default `records/review/guild-entrance-hole`), per
 * id and time (`day` 13:00, `night` 22:00):
 * - `<id>-<time>-play.png`: the 1920×1080 view, the player at the stair head;
 * - `<id>-<time>-crop2x.png`: the entrance, cut from that view at the same
 *   world box for every id, then 2x nearest-neighbor;
 * - `today-at-<id>-<time>-*.png`: today's square at the same spot (`today` is
 *   `live` in the names under `--live`);
 * - `compare-<id>.png`: the 1x crops side by side, today left and the id
 *   right, day above and night below;
 * - `<id>-colliders.png` and its crop, for the walk-checked id: the same
 *   view by day with Dev tools → Maps → Collider markers on (`?dev`), so the
 *   stairwell's walls, its bottom step and the banner post's box show over
 *   the drawn hole;
 * - `walk-check-<id>.json`: the walk-checked id (`ship`, or the live square
 *   under `--live`), entered dark, its beat written with
 *   `__pmdTestApi.arrange` and the square re-entered to read it: from the stair head, holding up goes
 *   down to the guild hall; a walker pushed at either side wall from the grass
 *   stays out of the hole. The run exits 1 when a check fails.
 * The square and its sprites are not all the game's own art, so these go on
 * the pull request and in the records, not in docs/. 5327's station is G-3's
 * code and proved standable by `hub-station-reach.spec.ts`; it has no stills
 * here.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { recordsDir } = require('./lib/records-dir.cjs');
const { openApp, playFromMenu, waitForPlayerControl, HUB_ENTRY_BEATS } = require('@singularity/pmd-capture/automation');

const args = process.argv.slice(2).filter(a => a !== '--live');
const LIVE = process.argv.includes('--live');
const BASE = args[0] || 'http://localhost:4201';
const CONCEPTS = path.resolve(args[1] || 'tmp/guild-entrance');
const OUT = path.resolve(args[2] || recordsDir('review', 'guild-entrance-hole'));
const VIEW = { width: 1920, height: 1080 };
/** Where the player stands for scale, per id: the stair head on the hole's south rim (`SQUARE_V5_GUILD_STAIRS` for `ship`). */
const SPOTS = { H1: { x: 868, y: 510 }, H2: { x: 868, y: 510 }, ship: { x: 868, y: 508 } };
/** The entrance's world box for the crops (east of Ampharos's shop): the same for every id, so they compare. */
const CROP = { x: 780, y: 372, w: 164, h: 176 };
const HOURS = { day: 13, night: 22 };
/** The beat that lights the stairs and opens them (`GUILD_STAIRS_BEAT`). */
const STAIRS_BEAT = 'act1.alakazam-sighting';
/** The hole (`SQUARE_V5_GUILD_HOLE`), which no walker from the grass may enter but by the bottom step. */
const HOLE = { x: 836, y: 440, w: 64, h: 64 };
/** Grass either side of the hole, level with its middle, and the way that pushes into its wall. */
const SIDES = [
    { wall: 'west', from: { x: 820, y: 476 }, key: 'ArrowRight' },
    { wall: 'east', from: { x: 916, y: 476 }, key: 'ArrowLeft' },
];
const TODAY = LIVE ? 'live' : 'today';
const CHECKED = LIVE ? TODAY : 'ship';

const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

async function frames(page, n) {
    for (let i = 0; i < n; i++) await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(null))));
}

/**
 * A fresh page standing in the square `base` pins (fresh: the square keeps its base texture
 * across entries), or the live square when `base` is null. `dev` opens the Dev tools gate with
 * the collider markers on. `lit` spends the stairs' beat before Play.
 */
async function enter(browser, base, { dev = false, lit = true } = {}) {
    const context = await browser.newContext({ baseURL: BASE, viewport: VIEW });
    const page = await context.newPage();
    page.on('pageerror', e => console.warn('[pageerror]', e.message));
    await page.route('**/__guild-entrance/**', route => {
        const rel = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/__guild-entrance\//, ''));
        const file = path.join(CONCEPTS, rel);
        if (!file.startsWith(CONCEPTS) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
        return route.fulfill({ contentType: file.endsWith('.json') ? 'application/json' : 'image/png', body: fs.readFileSync(file) });
    });
    if (dev) await context.addInitScript(() => localStorage.setItem('pmd.devTools.toggles.v1', JSON.stringify({ colliderMarkers: true })));
    await openApp(page, dev ? { dev: '1' } : {});
    await page.evaluate(b => window.__pmdTestApi.useSquare('v5', b ?? undefined), base);
    await playFromMenu(page, { beats: lit ? [...HUB_ENTRY_BEATS, STAIRS_BEAT] : HUB_ENTRY_BEATS });
    await page.addStyleTag({ content: 'body * { visibility: hidden !important; } canvas { visibility: visible !important; }' });
    await page.waitForTimeout(5000); // COMMAND: sit out the square's fade-in and the atlas mounting.
    return { page, context };
}

const baseFor = id => (id === 'live' ? null : `${BASE}/__guild-entrance/${id}`);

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

/** Scale `png` (base64) by `k`, nearest neighbor, in the page; base64 back. */
async function scaled(page, png, w, h, k) {
    return page.evaluate(async ([b64, cw, ch, kk]) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = cw * kk;
        c.height = ch * kk;
        const g = c.getContext('2d');
        g.imageSmoothingEnabled = false;
        g.drawImage(img, 0, 0, cw * kk, ch * kk);
        return c.toDataURL('image/png').split(',')[1];
    }, [png, w, h, k]);
}

/** The view, and the entrance's world box cut from it and doubled (nearest neighbor). Returns the 1x crop. */
async function shoot(page, frame, name) {
    await page.screenshot({ path: path.join(OUT, `${name}-play.png`) });
    const s = (VIEW.width / frame.width) * frame.zoom;
    const clip = {
        x: Math.round((CROP.x - frame.worldView.x) * s),
        y: Math.round((CROP.y - frame.worldView.y) * s),
        width: Math.round(CROP.w * s),
        height: Math.round(CROP.h * s),
    };
    const crop = (await page.screenshot({ clip })).toString('base64');
    fs.writeFileSync(path.join(OUT, `${name}-crop2x.png`), Buffer.from(await scaled(page, crop, clip.width, clip.height, 2), 'base64'));
    log('wrote', name);
    return { png: crop, w: clip.width, h: clip.height };
}

/** Today left, the id right; day above, night below; 8 px apart. */
async function compare(page, crops, id) {
    const sheet = await page.evaluate(async rows => {
        const load = async b64 => {
            const img = new Image();
            img.src = `data:image/png;base64,${b64}`;
            await img.decode();
            return img;
        };
        const gap = 8;
        const w = rows[0][0].w;
        const h = rows[0][0].h;
        const c = document.createElement('canvas');
        c.width = 2 * w + gap;
        c.height = rows.length * h + (rows.length - 1) * gap;
        const g = c.getContext('2d');
        g.fillStyle = '#202020';
        g.fillRect(0, 0, c.width, c.height);
        for (const [r, row] of rows.entries()) {
            for (const [i, cell] of row.entries()) g.drawImage(await load(cell.png), i * (w + gap), r * (h + gap));
        }
        return c.toDataURL('image/png').split(',')[1];
    }, Object.keys(HOURS).map(time => [crops[`${TODAY}-${time}`], crops[`${id}-${time}`]]));
    fs.writeFileSync(path.join(OUT, `compare-${id}.png`), Buffer.from(sheet, 'base64'));
    log('wrote', `compare-${id}`);
}

const pos = page => page.evaluate(() => window.__pmdTestApi.playerPos());
const scene = page => page.evaluate(() => window.__pmdTestApi.currentScene());

/** Hold `key` for `n` frames: a COMMAND, counted in the game's own frames. */
async function hold(page, key, n) {
    await page.keyboard.down(key);
    try {
        await frames(page, n);
    } finally {
        await page.keyboard.up(key);
    }
}

/**
 * The stairs on a lit square: pushed at either side wall from the grass, the walker stays out
 * of the hole (its feet, the sprite's point, never inside it); from the stair head, holding up
 * walks onto the bottom step and down into the guild hall.
 */
async function walkCheck(page) {
    const report = { id: CHECKED, beat: STAIRS_BEAT, sides: [], down: null, ok: true };
    // The square reads the beat at entry (`guildStairsLit`; only Team Alakazam's own ending lights a
    // standing square), so the arranged beat is followed by a re-entry that reads it.
    await page.evaluate(beat => window.__pmdTestApi.arrange(async () => window.__pmdTestApi.markStoryBeat(beat)), STAIRS_BEAT);
    await page.evaluate(() => window.__pmdTestApi.reenterScene());
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'HubWorldScene');
    await waitForPlayerControl(page);
    for (const side of SIDES) {
        await page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), [side.from.x, side.from.y]);
        await frames(page, 10);
        const start = await pos(page);
        await hold(page, side.key, 90);
        await frames(page, 10);
        const end = await pos(page);
        const inHole = end.x >= HOLE.x && end.x < HOLE.x + HOLE.w && end.y >= HOLE.y && end.y < HOLE.y + HOLE.h;
        const moved = Math.abs(end.x - start.x);
        const row = { ...side, start, end, moved, inHole, ok: !inHole && moved > 0 };
        report.sides.push(row);
        report.ok &&= row.ok;
        log(`${side.wall} wall: ${JSON.stringify(start)} -> ${JSON.stringify(end)}${row.ok ? '' : ' FAILED'}`);
    }
    await stand(page, SPOTS.ship);
    const head = await pos(page);
    await page.keyboard.down('ArrowUp');
    let reached = null;
    try {
        await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'GuildHallScene', undefined, { timeout: 20_000 });
        reached = 'GuildHallScene';
    } catch {
        reached = await scene(page);
    } finally {
        await page.keyboard.up('ArrowUp');
    }
    report.down = { from: head, scene: reached, ok: reached === 'GuildHallScene' };
    report.ok &&= report.down.ok;
    log(`down the stairs from ${JSON.stringify(head)}: ${reached}${report.down.ok ? '' : ' FAILED'}`);
    fs.writeFileSync(path.join(OUT, `walk-check-${CHECKED}.json`), `${JSON.stringify(report, null, 1)}\n`);
    return report.ok;
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    const ids = Object.keys(SPOTS).filter(id => fs.existsSync(path.join(CONCEPTS, id, 'square-v5.json')));
    if (!LIVE && !fs.existsSync(path.join(CONCEPTS, 'today', 'square-v5.json'))) throw new Error(`no ${CONCEPTS}/today (or pass --live)`);
    const crops = {};
    for (const id of [TODAY, ...ids]) {
        const { page, context } = await enter(browser, baseFor(id));
        for (const [time, hour] of Object.entries(HOURS)) {
            await page.evaluate(h => window.__pmdLighting.setHour(h), hour);
            for (const spotId of id === TODAY ? ids : [id]) {
                const frame = await stand(page, SPOTS[spotId]);
                await frames(page, 30);
                const crop = await shoot(page, frame, id === TODAY ? `${TODAY}-at-${spotId}-${time}` : `${id}-${time}`);
                if (id === TODAY && spotId === 'ship') crops[`${TODAY}-${time}`] = crop;
                if (id === 'ship') crops[`ship-${time}`] = crop;
            }
        }
        if (id === 'ship' && crops[`${TODAY}-day`]) await compare(page, crops, 'ship');
        await context.close();
    }
    if (!ids.includes('ship') && !LIVE) throw new Error(`no ${CONCEPTS}/ship to check`);
    const { page: dev, context: devContext } = await enter(browser, baseFor(CHECKED), { dev: true });
    await dev.evaluate(h => window.__pmdLighting.setHour(h), HOURS.day);
    await shoot(dev, await stand(dev, SPOTS.ship), `${CHECKED}-colliders`);
    await devContext.close();
    // The walk check's page enters with the stairs dark and lights them on the standing square.
    const { page, context } = await enter(browser, baseFor(CHECKED), { lit: false });
    const ok = await walkCheck(page);
    await context.close();
    await browser.close();
    if (!ok) process.exit(1);
})().catch(error => { console.error(error); process.exit(1); });
