/**
 * The lake's look probe (#4819, doc 79 §9): ticket 1's method
 * (`probe-3d-look.cjs`, whose measures this script requires rather than
 * copies) over Whiscash Pond's 3D view, at the four palette stops (day,
 * dawn, dusk, night) and each preset asked for. It asks whether the
 * dressing's models, the near bank, the jetty and the fisher read as one
 * place.
 *
 * Boots a BUILT e2e app (debugHooks open `__pmdTestApi`, and with it the
 * lake's `lakeside` probe) with Settings → Video pinned to the preset,
 * walks into the pond and waits for every model. Then, through the probe's
 * probe-only half (`lakeside-probe.ts`):
 *
 *  - `freeze(ms)` holds the scene's clock, so the swell, the grass, the
 *    leader's frame and the bobber stand still and two captures differ
 *    only by what was changed between them;
 *  - MASKS, with the contact blobs off: one capture with everything, one
 *    with each measured slot hidden and one with the leader hidden
 *    (`LookSwitches.hidePiece` / `hideSprites`);
 *  - per stop (`pinStop`), one capture as shipped and one per switch in
 *    `LOOK_PLAN`, each put back before the next.
 *
 * A measured piece is one piece of a dressing slot: the on-screen one
 * nearest the frame's centre. Its RING is the surface it stands on, half
 * its width plus a margin outside its footprint: the deck for the fisher's
 * things, the ground (sand or the bank's grass) for the beach and bank
 * pieces, the water for the jetty. The numbers are ticket 1's (L/ring,
 * S−ring, foot, contact, the sprite against the piece beside it, and the
 * spread over them all); the tables are its `--table`.
 *
 *   node ../../scripts/fleet-e2e-bundle.mjs pmd-online && node scripts/e2e-serve.mjs &
 *   node scripts/probe-lake-look.cjs http://127.0.0.1:4201 "$(node scripts/lib/records-dir.cjs review/3d-look/lake)"
 *
 * Writes `<outDir>/results.json`, JPEG pairs of each switch at the presets
 * in `PROBE_PAIRS` (default high). Raw PNGs
 * go to `PROBE_RAW` (default `/tmp/pmd-lake-look-raw`). `PROBE_PRESETS`
 * (default `high,low`), `PROBE_STOPS` (default all four), `PROBE_PLAN=shipped`
 * (shipped captures only), `PROBE_SWITCHES=contactShadows,spriteTint` (those
 * switches only), `PROBE_COMPARE=<an earlier PROBE_RAW>` (each
 * shipped capture paired with its twin there, before on the left:
 * `lake-<preset>-<stop>-before-after.jpg`), `PROBE_BENCH=1` (three
 * `lakeside.bench` runs a preset, the clock let go), `PROBE_WIDTH` /
 * `PROBE_HEIGHT` (960×540). `--table [results.json]` prints the tables.
 * Not a spec: nothing is asserted.
 */
const fs = require('node:fs');
const path = require('node:path');
const { recordsDir } = require('./lib/records-dir.cjs');
const APP = path.resolve(__dirname, '..');
const { chromium } = require('playwright');
const { PNG } = require('pngjs');
const auto = require('@singularity/pmd-capture/automation');
const look3d = require('./probe-3d-look.cjs');

const { round, diffMask, erode, measure, frameDelta, delta, pair } = look3d;

const BASE = process.argv[2] || 'http://127.0.0.1:4201';
const OUT = path.resolve(process.argv[3] || recordsDir('review', '3d-look', 'lake'));
const RAW = path.resolve(process.env.PROBE_RAW || '/tmp/pmd-lake-look-raw');
const VIEWPORT = { width: Number(process.env.PROBE_WIDTH || 960), height: Number(process.env.PROBE_HEIGHT || 540) };
const SETTLE = Number(process.env.PROBE_SETTLE || 2);
const PRESETS = (process.env.PROBE_PRESETS || 'high,low').split(',').filter(Boolean);
const STOPS = (process.env.PROBE_STOPS || 'day,dawn,dusk,night').split(',').filter(Boolean);
const PAIRS = new Set((process.env.PROBE_PAIRS || 'high').split(','));
const COMPARE = process.env.PROBE_COMPARE ? path.resolve(process.env.PROBE_COMPARE) : null;
const BENCH = process.env.PROBE_BENCH === '1';
/**
 * The shots: the lake as it opens (the view's own camera), and the shore at
 * the right-hand stop zoomed all the way out, a shot a player can take
 * (`FISHING_3D.camera`: stops 0, 0.35 and 0.7, distance 4 to 18), which
 * has the beach, the bank, the jetty and the fisher in one frame.
 */
const SHOTS = (process.env.PROBE_SHOTS || 'start,shore').split(',').filter(Boolean);
const SHOT_POSE = { start: null, shore: { az: 0.7, dist: 18 } };
const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];
/** The scene clock the captures are frozen at (ms): any moment, the same one every capture. */
const FROZEN_MS = 4_000;
/**
 * The lake's switches (`look-switches.ts`). Left out, with the reason: the
 * lake has no shadow map, no AO pass and no flat ambient (its fill is a
 * hemisphere), so those report `applied: false` and would only cost a
 * frame; `toneCurve=none` is the lake as shipped (no curve, doc 44 §5.3).
 */
const SWITCHES = process.env.PROBE_SWITCHES ? new Set(process.env.PROBE_SWITCHES.split(',')) : null;
const LOOK_PLAN = (process.env.PROBE_PLAN === 'shipped' ? [] : [
    ['toneCurve', 'aces'],
    ['modelMaterials', 'lambert'],
    ['contactShadows', 'off'],
    ['fog', 'off'],
    ['spriteTint', 'white'],
    ['unlit', 'lit'],
]).filter(([name]) => !SWITCHES || SWITCHES.has(name));
/**
 * What is measured: an id, the dressing slot, and the surface its ring
 * samples (`deck`, `ground` or `water`). The first is the piece beside the
 * leader, which the sprite is read against.
 */
const PIECES = [
    { id: 'tackle_box', slot: 'lake_tackle_box', on: 'deck' },
    { id: 'bait_bucket', slot: 'lake_bait_bucket', on: 'deck' },
    { id: 'lantern', slot: 'iron_lantern', on: 'deck' },
    { id: 'mooring_post', slot: 'lake_mooring_post', on: 'water' },
    { id: 'jetty', slot: 'lake_jetty', on: 'water' },
    { id: 'crate', slot: 'crate', on: 'ground' },
    { id: 'bench', slot: 'bench', on: 'ground' },
    { id: 'bush', slot: 'scenery_bush_round', on: 'ground' },
    { id: 'grass_clump', slot: 'scenery_grass_clump', on: 'ground' },
    { id: 'reeds', slot: 'lake_reeds_a', on: 'ground' },
];
/** The deck's top (`leaderAnchor`'s y) and the leader's feet. */
const DECK_Y = 0.45;
const LEADER = [0, 0.45, -2.9];

// ─── page helpers ───

const api = (page, fn, ...args) => page.evaluate(([fn, args]) => window.__pmdTestApi.lakeside[fn](...args), [fn, args]);

/**
 * Ask until the answer is true. The lake's look half answers with Promises,
 * and `waitForFunction` passes on a Promise whatever it resolves to.
 */
async function until(ask, { timeout, polling }) {
    const end = Date.now() + timeout;
    while (!(await ask())) {
        if (Date.now() > end) throw new Error(`not true within ${timeout}ms: ${ask}`);
        await new Promise(done => setTimeout(done, polling));
    }
}

async function drawn(page, count = SETTLE) {
    const from = await api(page, 'frames');
    await until(async () => (await api(page, 'frames')) > from + count, { timeout: 300_000, polling: 250 });
}

/** A call on the lake's `LookSwitches`, made once per scene. */
async function look(page, op, ...args) {
    return page.evaluate(async ([op, args]) => {
        const handle = await window.__pmdTestApi.lakeside?.look();
        if (!handle) return { error: 'no scene' };
        const held = (window.__pmdLakeLook ??= {});
        if (!held.switches || held.scene !== handle.target.scene) {
            held.switches?.restore();
            held.scene = handle.target.scene;
            held.switches = new handle.LookSwitches(handle.target);
        }
        const out = held.switches[op](...args);
        return out === undefined ? null : out;
    }, [op, args]);
}

/** The canvas's box in the page: every capture is clipped to it, and every client point is made relative to it. */
async function canvasBox(page) {
    return page.evaluate(() => {
        const r = document.querySelector('app-lakeside-view canvas').getBoundingClientRect();
        return { x: r.left, y: r.top, width: r.width, height: r.height };
    });
}

async function shoot(page, file, clip) {
    const buffer = await page.screenshot({ timeout: 280_000, clip });
    fs.writeFileSync(file, buffer);
    return PNG.sync.read(buffer);
}

async function toCanvas(page, clip, x, y, z) {
    const p = await api(page, 'toClient', x, y, z);
    return p ? { x: p.x - clip.x, y: p.y - clip.y } : null;
}

/** The piece of `slot` to measure: the one with the most of its box on the canvas (the nearest, usually), and that box. */
async function pickPiece(page, clip, slot) {
    const pieces = await api(page, 'pieces', slot);
    let best = null;
    for (const piece of pieces) {
        const box = await pieceBox(page, clip, piece);
        if (!box) continue;
        const w = Math.min(clip.width, box.x1) - Math.max(0, box.x0);
        const h = Math.min(clip.height, box.y1) - Math.max(0, box.y0);
        if (w <= 4 || h <= 4) continue;
        const area = w * h;
        if (!best || area > best.area) best = { piece, box, area };
    }
    return best;
}

/** The piece's box on the canvas: its footprint's corners at its base and its top, a few px out. */
async function pieceBox(page, clip, piece) {
    const xs = [], ys = [];
    for (const dx of [-1, 1]) for (const dz of [-1, 1]) for (const y of [piece.y, piece.y + piece.height]) {
        const p = await toCanvas(page, clip, piece.x + dx * piece.radius, y, piece.z + dz * piece.radius);
        if (p) { xs.push(p.x); ys.push(p.y); }
    }
    if (!xs.length) return null;
    const pad = 6;
    return { x0: Math.floor(Math.min(...xs)) - pad, x1: Math.ceil(Math.max(...xs)) + pad, y0: Math.floor(Math.min(...ys)) - pad, y1: Math.ceil(Math.max(...ys)) + pad };
}

/** The ring: points on the surface the piece stands on, outside its footprint. */
async function ringPoints(page, clip, piece, on) {
    const out = [];
    if (piece.slot === 'lake_jetty' || on === 'water' && piece.radius > 2) {
        // The jetty: the water either side of the deck, along its lake half.
        for (const x of [-1.4, 1.4]) for (const z of [-3.2, -2, -0.8]) out.push(await toCanvas(page, clip, x, 0, z));
        return out;
    }
    const r = piece.radius + (on === 'deck' ? 0.12 : 0.35);
    for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const x = piece.x + r * Math.cos(a), z = piece.z + r * Math.sin(a);
        // The deck is 1.6 wide: a ring point off it is not the deck.
        if (on === 'deck' && Math.abs(x) > 0.76) continue;
        const y = on === 'deck' ? DECK_Y : on === 'water' ? 0 : Math.max(0, await api(page, 'ground', x, z));
        out.push(await toCanvas(page, clip, x, y, z));
    }
    return out;
}

async function openLake(page, preset) {
    await auto.bootToHub(page, { beats: BEATS });
    await page.evaluate(() => window.__pmdTestApi.openHubStation('pond'));
    await page.waitForSelector('app-lakeside-view canvas', { timeout: 120_000 });
    await page.waitForFunction(() => Boolean(window.__pmdTestApi.lakeside), null, { timeout: 120_000 });
    await page.waitForFunction(p => window.__pmdTestApi.lakeside.graphics().preset === p, preset, { timeout: 60_000 });
    await api(page, 'modelsSettled');
    // The leader is on the deck, or the lake has none to show.
    await until(() => page.evaluate(() => window.__pmdTestApi.lakeside.look().then(l => !!l && l.target.sprites().length > 0)), { timeout: 60_000, polling: 500 }).catch(() => console.log(' no leader drawn'));
    await api(page, 'freeze', FROZEN_MS);
    await drawn(page, 6);
}

// ─── the run ───

async function runPreset(page, shot, preset) {
    await api(page, 'pose', SHOT_POSE[shot]);
    const clip = await canvasBox(page);
    const tag = `lake-${shot}-${preset}`;
    await api(page, 'pinStop', STOPS[0]);
    await look(page, 'set', 'contactShadows', 'off');
    await drawn(page);
    const all = await shoot(page, path.join(RAW, `${tag}-mask-all.png`), clip);
    const masks = { pieces: [], sprite: null, any: new Uint8Array(all.width * all.height) };
    const chosen = {};
    for (const spec of PIECES) {
        const entry = { id: spec.id, mask: null, body: null, ring: [] };
        masks.pieces.push(entry);
        const pick = await pickPiece(page, clip, spec.slot);
        if (!pick) continue;
        const piece = { ...pick.piece, slot: spec.slot };
        const box = pick.box;
        const hidden = await look(page, 'hidePiece', spec.slot);
        await drawn(page);
        const without = await shoot(page, path.join(RAW, `${tag}-mask-${spec.id}.png`), clip);
        await look(page, 'show');
        if (!hidden) continue;
        entry.mask = diffMask(all, without, box);
        if (entry.mask.n < 12) { entry.mask = null; continue; }
        entry.body = erode(entry.mask);
        entry.ring = await ringPoints(page, clip, piece, spec.on);
        // The jetty is the deck the fisher's things stand on: its pixels are their ring, never left out of it.
        if (spec.slot !== 'lake_jetty') for (let p = 0; p < entry.mask.mask.length; p++) if (entry.mask.mask[p]) masks.any[p] = 1;
        chosen[spec.id] = { x: round(piece.x, 2), z: round(piece.z, 2), model: piece.model, px: entry.mask.n };
    }
    if (await look(page, 'hideSprites')) {
        await drawn(page);
        const without = await shoot(page, path.join(RAW, `${tag}-mask-sprites.png`), clip);
        await look(page, 'show');
        const foot = await toCanvas(page, clip, ...LEADER);
        const head = await toCanvas(page, clip, LEADER[0], LEADER[1] + 1.4, LEADER[2]);
        if (foot && head) {
            const half = Math.abs(foot.y - head.y);
            const mask = diffMask(all, without, { x0: Math.round(foot.x - half), x1: Math.round(foot.x + half), y0: Math.round(head.y - 4), y1: Math.round(foot.y + 6) });
            if (mask.n > 20) {
                masks.sprite = { mask, body: erode(mask) };
                for (let p = 0; p < mask.mask.length; p++) if (mask.mask[p]) masks.any[p] = 1;
            }
        }
    }
    await look(page, 'restore');
    await drawn(page);
    const maskSizes = { pieces: chosen, sprite: masks.sprite?.mask.n ?? 0 };
    console.log(' masks', JSON.stringify(maskSizes));

    const state = await api(page, 'graphics');
    const out = { preset: { preset: state.preset, mode: state.mode, water: state.drawn?.water, scenery: state.drawn?.scenery, tier: state.drawn?.models?.tier }, masks: maskSizes, times: {} };
    for (const stop of STOPS) {
        await api(page, 'pinStop', stop);
        await drawn(page);
        const shipFile = path.join(RAW, `${tag}-${stop}-shipped.png`);
        const shippedPng = await shoot(page, shipFile, clip);
        const earlier = COMPARE && path.join(COMPARE, path.basename(shipFile));
        if (earlier && fs.existsSync(earlier)) await pair(page, earlier, shipFile, path.join(OUT, `${tag}-${stop}-before-after.jpg`), `lake ${shot} · ${preset} · ${stop} · before`, 'after (right)');
        const shipped = measure(shippedPng, masks);
        const row = { shipped, switches: {} };
        out.times[stop] = row;
        console.log(` ${stop} shipped spread=${shipped.spread}`, JSON.stringify(shipped.pieces), 'sprite', JSON.stringify(shipped.sprite));
        for (const [name, value] of LOOK_PLAN) {
            const report = await look(page, 'set', name, value);
            if (!report || report.error || !report.applied) {
                row.switches[`${name}=${value}`] = { applied: false, note: report?.note ?? report?.error ?? 'no report' };
                continue;
            }
            await drawn(page);
            const file = path.join(RAW, `${tag}-${stop}-${name}-${value}.png`);
            const png = await shoot(page, file, clip);
            const numbers = measure(png, masks);
            await look(page, 'set', name, 'shipped');
            row.switches[`${name}=${value}`] = { applied: true, touched: report.touched, note: report.note, ...numbers, delta: delta(shipped, numbers), frame: frameDelta(shippedPng, png) };
            console.log(`  ${name}=${value} spread=${numbers.spread} Δ=${JSON.stringify(row.switches[`${name}=${value}`].delta)}`);
            if (PAIRS.has(preset)) await pair(page, shipFile, file, path.join(OUT, `${tag}-${stop}-${name}-${value}.jpg`), `lake ${shot} · ${preset} · ${stop}`, `${name} = ${value}`);
        }
    }
    await look(page, 'restore');
    if (BENCH && shot === SHOTS[0]) {
        await api(page, 'freeze', null);
        await api(page, 'pinStop', 'day');
        const runs = [];
        for (let i = 0; i < 3; i++) runs.push(await api(page, 'bench', 3000));
        out.bench = runs;
        console.log(' bench', JSON.stringify(runs));
        await api(page, 'freeze', FROZEN_MS);
    }
    return out;
}

const EARLIER = fs.existsSync(path.join(OUT, 'results.json')) && process.env.PROBE_MERGE === '1'
    ? JSON.parse(fs.readFileSync(path.join(OUT, 'results.json'), 'utf8'))
    : {};

function saveResults(results) {
    const merged = { ...EARLIER };
    for (const [label, view] of Object.entries(results)) {
        merged[label] = { ...view, presets: { ...(EARLIER[label]?.presets ?? {}), ...view.presets } };
    }
    fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ ...merged, base: BASE, date: new Date().toISOString(), viewport: VIEWPORT, plan: LOOK_PLAN, stops: STOPS }, null, 1));
}

if (require.main === module && process.argv[2] === '--table') {
    look3d.table(process.argv[3] || recordsDir('review', '3d-look', 'lake', 'results.json'));
} else if (require.main === module) (async () => {
    fs.mkdirSync(OUT, { recursive: true });
    fs.mkdirSync(RAW, { recursive: true });
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--mute-audio'] });
    const results = Object.fromEntries(SHOTS.map(shot => [`lake-${shot}`, { pose: SHOT_POSE[shot], presets: {} }]));
    try {
        for (const preset of PRESETS) {
            const context = await browser.newContext({ baseURL: BASE, viewport: VIEWPORT });
            // The store's own shape (`GraphicsSettingsService`, version 1): the preset pinned, never Auto.
            await context.addInitScript(mode => {
                localStorage.setItem('pmd:graphics', JSON.stringify({ v: 1, mode, limits: { devicePixelRatioCap: 2, fpsCap: 0 } }));
                const style = () => {
                    const tag = document.createElement('style');
                    // The lake's HUD is HTML over the canvas: hidden, so the captures are the canvas.
                    tag.textContent = 'app-lakeside-view .stage > :not(canvas), lib-connection-health-banner, app-connection-banner { visibility: hidden !important; }';
                    document.head.appendChild(tag);
                };
                if (document.head) style(); else document.addEventListener('DOMContentLoaded', style);
            }, preset);
            await context.route('**/api/**', route => route.fulfill({ status: 503, body: '' }));
            const page = await context.newPage();
            page.on('pageerror', error => console.log('pageerror', error.message));
            page.on('crash', () => console.log('renderer crashed'));
            console.log('preset', preset);
            await openLake(page, preset);
            for (const shot of SHOTS) {
                console.log(' shot', shot);
                results[`lake-${shot}`].presets[preset] = await runPreset(page, shot, preset);
                saveResults(results);
            }
            await context.close();
        }
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exit(1); });
