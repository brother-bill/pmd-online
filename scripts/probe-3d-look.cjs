/**
 * The 3D look probe (doc 79, parent #4819; owner 2026-11-23: placed objects
 * in the 3D room and the camp "don't feel like they're in the same
 * area/room"). Measures, one switch at a time, what each suspect does to
 * the picture. Modeled on `probe-flat-pieces-3d.cjs`. Boots a BUILT e2e app
 * (debugHooks open `__pmdTestApi` and with it the views' `camp3d` / `home3d`
 * probes), gives the save a tier-2 home on the Forest, and reads:
 *
 *  - the CAMP (the plot in 3D): three yard pieces, the leader beside the
 *    first, at day, golden hour and night;
 *  - the ROOM (the house walked in 3D): three pieces on the floor, the
 *    leader beside the first, at day and night, in the plain house and in
 *    a second home style (the dome, `setHomeHouse`);
 *  - the YARD SHELL (`Home3dScene` outdoors, the friend-plot slot's view):
 *    tried by touring plot-0's show home; the run records which view drew it;
 *
 * each at High, Low and the software row (Auto under SwiftShader). At each
 * of those it builds MASKS first: with the shadow map, the contact blobs
 * and AO off (so a hidden piece takes none of its shading on the floor with
 * it), one capture with everything, one with each piece hidden and one with
 * the actors hidden (`LookSwitches.hidePiece` / `hideSprites`); the pixels
 * that change are that piece's, or the sprite's. Then, for each time, one
 * capture as shipped and one per switch (`look-switches.ts`, `LOOK_PLAN`
 * below), each switch put back before the next.
 *
 * Per capture, per piece (sRGB as drawn, Rec. 709 luminance L 0..255, HSV
 * saturation S 0..1):
 *  - body: mean L and S over the piece's mask, two px in from its edge;
 *  - ring: mean L and S of the floor or ground half a cell outside its
 *    footprint (`cellToClient` / `plotToClient` points, 7x7 px windows, any
 *    masked pixel left out);
 *  - foot: the mean L of the piece's lowest 5 px rows over that of the
 *    floor's first 5 px rows below them, column by column (the step where
 *    the foot meets the floor; it carries the piece's own colour);
 *  - contact: those floor rows under the foot over the ring (below 1: the
 *    floor darkens where the piece stands, as a contact shadow or AO does);
 * and for the sprite: its mean L and S over its mask, against the piece
 * beside it (`sprite/model` = L sprite over L piece).
 * and for the whole frame, against the shipped capture: the share of pixels
 * the switch changed and the shift of the frame's mean L (`frameDelta`).
 * Summary numbers per capture: `spread`, the range of ln(body L / ring L)
 * over the pieces and the sprite (how differently things sit on one
 * floor), and each piece's ratio; and per switch, the change of each from
 * the shipped capture at the same view, preset and time.
 *
 *   pnpm run e2e:build && node scripts/e2e-serve.mjs &     # http://127.0.0.1:4201
 *   node scripts/probe-3d-look.cjs http://127.0.0.1:4201 docs/review/3d-look/diagnosis
 *
 * Writes `<outDir>/results.json` (after every view: a run cut short keeps
 * what it measured), the table to stdout, and JPEG pairs (shipped left,
 * switched right) `<view>-<preset>-<time>-<switch>.jpg` at High, plus each
 * view's shipped sheet per preset. Raw PNGs go to `PROBE_RAW` (default
 * `/tmp/pmd-3d-look-raw`), never committed. `PROBE_VIEWS=camp,house,dome,yard`,
 * `PROBE_PRESETS=high,low,auto` and `PROBE_PAIRS=high` narrow a run, and
 * `PROBE_MERGE=1` keeps the other views already in `results.json`.
 * `node scripts/probe-3d-look.cjs --table [results.json]` prints doc 79's
 * tables from a run; `--frames [results.json]` fills the whole-frame numbers
 * from `PROBE_RAW` for a run made before they were measured live. Not a spec: nothing is asserted.
 */
const fs = require('node:fs');
const path = require('node:path');
const APP = path.resolve(__dirname, '..');
const { chromium } = require(path.resolve(APP, '../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'));
const { PNG } = require(path.resolve(APP, '../../node_modules/.pnpm/pngjs@7.0.0/node_modules/pngjs'));
const auto = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://127.0.0.1:4201';
const OUT = path.resolve(process.argv[3] || path.join(APP, 'docs/review/3d-look/diagnosis'));
const RAW = path.resolve(process.env.PROBE_RAW || '/tmp/pmd-3d-look-raw');
/**
 * Small, because under SwiftShader (4 CPUs, 2026-11-24, fleet box) a capture
 * at High took ~3 minutes at 960×540, its GTAO, bloom and 4x MSAA paid per
 * pixel. Every change here takes effect on the next drawn frame (a switch, a
 * pin, a hide), so `SETTLE` frames after one is enough.
 */
const VIEWPORT = { width: Number(process.env.PROBE_WIDTH || 640), height: Number(process.env.PROBE_HEIGHT || 360) };
const SETTLE = Number(process.env.PROBE_SETTLE || 2);
const VIEWS = (process.env.PROBE_VIEWS || 'camp,house,dome,yard').split(',');
/** Auto under SwiftShader is the software row; Ultra is left out (it never drew in time there, doc 79 §2). */
/** Empty (`PROBE_PRESETS=`): no captures, for a bench-only run (`PROBE_BENCH`). */
const PRESETS = (process.env.PROBE_PRESETS ?? 'high,low,auto').split(',').filter(Boolean);
const PAIRS = new Set((process.env.PROBE_PAIRS || 'high').split(','));
/**
 * `PROBE_CAMP_TIMES=day,night` narrows the camp's rows (a before/after run that needs no golden hour).
 * `PROBE_ROOM_TIMES=day,dusk,night` widens the room's: `dusk` is the town's 19:00 keyframe, which only the room pins.
 */
const TIMES = {
    camp: (process.env.PROBE_CAMP_TIMES || 'day,golden,night').split(','),
    room: (process.env.PROBE_ROOM_TIMES || 'day,night').split(','),
    yard: ['day', 'night'],
};
/**
 * One capture per entry: the switch and the state it is flipped to (`LOOK_SWITCHES`).
 * `PROBE_PLAN=shipped` takes none: the shipped captures only (a before/after run).
 */
const LOOK_PLAN = process.env.PROBE_PLAN === 'shipped' ? [] : [
    ['toneCurve', 'aces'],
    ['toneCurve', 'none'],
    ['modelMaterials', 'lambert'],
    ['modelMaterials', 'dielectric'],
    ['shadowMap', 'off'],
    ['contactShadows', 'off'],
    ['ambientOcclusion', 'off'],
    ['ambientFill', 'hemisphere'],
    ['fog', 'off'],
    ['spriteTint', 'white'],
    ['unlit', 'lit'],
];
/** Pieces: id, cell x, cell y, footprint w, h. The leader stands at `walker` (cells), beside the first. */
/** The yard's pieces on its last row, clear of the doorstep and the camp's fire; the leader west of the barrel, past the door's prompt radius (3.5 cells). */
const YARD = { pieces: [['barrel', 1, 6, 1, 1], ['crate', 3, 6, 1, 1], ['logs_small', 6, 6, 1, 1]], walker: [-0.2, 6.6] };
/**
 * `PROBE_ROOM_EXTRA=barrel:1:2;lamp:6:5` adds room pieces (`id:x:y`, `;` between) after the three. In the
 * tier-2 house (12×8) the window's sun patch lies on cell column 1, rows 2 to 4, so `barrel:1:2` stands one
 * on its back half with the patch in front of it in view; `lamp:6:5` is a lamp clear of the chest.
 */
const ROOM_EXTRA = (process.env.PROBE_ROOM_EXTRA || '').split(';').filter(Boolean).map(entry => {
    const [id, x, y] = entry.split(':');
    return [id, Number(x), Number(y), 1, 1];
});
const ROOM = { pieces: [['crate', 2, 3, 1, 1], ['plant_leafy', 5, 3, 1, 1], ['chest_open', 8, 3, 1, 1], ...ROOM_EXTRA], walker: [3.0, 4.0] };
const CELL = 16;
/**
 * `PROBE_COMPARE=<raw dir>`: an earlier run's `PROBE_RAW` (the build before a
 * change). Each shipped capture that has a twin of the same name there is
 * written as a pair, the earlier on the left and this run's on the right:
 * `<view>-<preset>-<time>-before-after.jpg`.
 */
/** `PROBE_BENCH=low,medium`: the presets to bench the camp and the room at after each one's captures, three runs of `PROBE_BENCH_MS` each. */
const BENCH = (process.env.PROBE_BENCH || '').split(',').filter(Boolean);
const BENCH_MS = Number(process.env.PROBE_BENCH_MS || 3000);
const COMPARE = process.env.PROBE_COMPARE ? path.resolve(process.env.PROBE_COMPARE) : null;

const luminance = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const saturation = (r, g, b) => {
    const max = Math.max(r, g, b);
    return max > 0 ? (max - Math.min(r, g, b)) / max : 0;
};
const round = (v, d = 3) => (Number.isFinite(v) ? +v.toFixed(d) : null);

// ─── page helpers ───

async function frames(page, view) {
    return page.evaluate(v => window.__pmdTestApi[v]?.state()?.frames ?? 0, view);
}

async function drawn(page, view, count) {
    await page.waitForFunction(v => !!window.__pmdTestApi[v], view, { timeout: 120_000 }).catch(async error => {
        const state = await page.evaluate(() => ({
            scene: window.__pmdTestApi.currentScene(),
            camp: window.__pmdTestApi.campRendererPreference.state(),
            home: window.__pmdTestApi.homeRendererPreference.state(),
        })).catch(() => null);
        await page.screenshot({ path: path.join(RAW, `lost-${view}-${Date.now()}.png`) }).catch(() => undefined);
        console.log('view lost:', view, JSON.stringify(state));
        throw error;
    });
    const from = await frames(page, view);
    await page.waitForFunction(([v, n, c]) => (window.__pmdTestApi[v]?.state()?.frames ?? 0) > n + c, [view, from, count], { timeout: 300_000 });
}

/** A call on this view's `LookSwitches`, made once per scene from the probe's `look()` (its probe-only module, a dynamic import). */
async function look(page, view, op, ...args) {
    return page.evaluate(async ([v, op, args]) => {
        const handle = await window.__pmdTestApi[v]?.look();
        if (!handle) return { error: 'no scene' };
        const held = (window.__pmdLook ??= {});
        if (!held[v] || held[v].scene !== handle.target.scene) {
            held[v]?.switches.restore();
            held[v] = { scene: handle.target.scene, switches: new handle.LookSwitches(handle.target) };
        }
        const out = held[v].switches[op](...args);
        return out === undefined ? null : out;
    }, [view, op, args]);
}

async function pinPreset(page, view, preset) {
    await page.waitForFunction(v => !!window.__pmdTestApi[v], view, { timeout: 120_000 });
    await page.evaluate(([v, p]) => window.__pmdTestApi[v].setPreset(p), [view, preset]);
    if (view === 'camp3d') {
        await page.waitForFunction(p => {
            const state = window.__pmdTestApi.camp3d?.state();
            return !!state && (p === 'auto' ? state.graphics.mode === 'auto' : state.graphics.preset === p) && state.frames > 2;
        }, preset, { timeout: 300_000 });
    }
    await drawn(page, view, 6);
    const state = await page.evaluate(v => window.__pmdTestApi[v].state(), view);
    return view === 'camp3d'
        ? { preset: state.graphics.preset, mode: state.graphics.mode, gpu: state.gpu, settings: state.graphics.settings }
        : { graphics: state.graphics, quality: state.quality };
}

/** One capture; the view's outline rings hidden first (UI, not the look: `LookSwitches.hideOutlines`). */
async function shoot(page, file, view) {
    if (view && (await look(page, view, 'hideOutlines'))) await drawn(page, view, SETTLE);
    const buffer = await page.screenshot({ timeout: 280_000 });
    fs.writeFileSync(file, buffer);
    return PNG.sync.read(buffer);
}

async function place(page, pieces, room) {
    return page.evaluate(async ([pieces, room]) => {
        const api = window.__pmdTestApi;
        const editor = api.homeEditor;
        const out = [];
        for (const [id, x, y] of pieces) {
            await api.addToBag(id, 1);
            if (!(await editor.open())) return ['editor refused to open'];
            for (let i = 0; i < 4 && editor.state().roomId !== room; i++) editor.room(i);
            editor.select(id);
            editor.cursor(x, y);
            const placed = await editor.place();
            out.push(`${id}@${x},${y} → ${placed ? 'placed' : editor.state().announcement}`);
        }
        return out;
    }, [pieces, room]);
}

/** Instance ids of the placed pieces, in `pieces` order: the editor's room, by item and cell. */
async function instanceIds(page, pieces, room) {
    return page.evaluate(async ([pieces, room]) => {
        const editor = window.__pmdTestApi.homeEditor;
        if (!editor.state().open && !(await editor.open())) return pieces.map(() => null);
        for (let i = 0; i < 4 && editor.state().roomId !== room; i++) editor.room(i);
        const placed = editor.state().placed;
        return pieces.map(([id, x, y]) => placed.find(p => p.furnitureId === id && p.x === x && p.y === y)?.instanceId ?? null);
    }, [pieces, room]);
}

// ─── image measures ───

function diffMask(a, b, box) {
    const mask = new Uint8Array(a.width * a.height);
    let n = 0;
    for (let y = Math.max(0, box.y0); y < Math.min(a.height, box.y1); y++) {
        for (let x = Math.max(0, box.x0); x < Math.min(a.width, box.x1); x++) {
            const i = (y * a.width + x) * 4;
            const d = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]));
            if (d > 14) {
                mask[y * a.width + x] = 1;
                n++;
            }
        }
    }
    return { mask, n, width: a.width, height: a.height };
}

function erode(m, r = 2) {
    const out = new Uint8Array(m.mask.length);
    for (let y = r; y < m.height - r; y++) {
        for (let x = r; x < m.width - r; x++) {
            let all = 1;
            for (let dy = -r; dy <= r && all; dy++) for (let dx = -r; dx <= r; dx++) if (!m.mask[(y + dy) * m.width + x + dx]) { all = 0; break; }
            out[y * m.width + x] = all;
        }
    }
    return { ...m, mask: out };
}

function meanOver(png, mask) {
    let l = 0, s = 0, n = 0;
    for (let p = 0; p < mask.length; p++) {
        if (!mask[p]) continue;
        const i = p * 4;
        l += luminance(png.data[i], png.data[i + 1], png.data[i + 2]);
        s += saturation(png.data[i], png.data[i + 1], png.data[i + 2]);
        n++;
    }
    return n ? { L: l / n, S: s / n, n } : { L: NaN, S: NaN, n: 0 };
}

function ringOver(png, points, any, k = 3) {
    let l = 0, s = 0, n = 0;
    for (const p of points) {
        if (!p) continue;
        const cx = Math.round(p.x), cy = Math.round(p.y);
        for (let y = cy - k; y <= cy + k; y++) for (let x = cx - k; x <= cx + k; x++) {
            if (x < 0 || y < 0 || x >= png.width || y >= png.height || any[y * png.width + x]) continue;
            const i = (y * png.width + x) * 4;
            l += luminance(png.data[i], png.data[i + 1], png.data[i + 2]);
            s += saturation(png.data[i], png.data[i + 1], png.data[i + 2]);
            n++;
        }
    }
    return n ? { L: l / n, S: s / n, n } : { L: NaN, S: NaN, n: 0 };
}

/**
 * The step at the foot, column by column: the piece's lowest 5 px rows
 * (`inside`) and the floor's first 5 px below them (`outside`), as mean L.
 */
function footStep(png, m, any) {
    let inside = 0, ni = 0, outside = 0, no = 0;
    for (let x = 0; x < m.width; x++) {
        let yb = -1;
        for (let y = m.height - 1; y >= 0; y--) if (m.mask[y * m.width + x]) { yb = y; break; }
        if (yb < 0) continue;
        for (let y = yb - 6; y <= yb - 2; y++) {
            if (y < 0 || !m.mask[y * m.width + x]) continue;
            const i = (y * m.width + x) * 4;
            inside += luminance(png.data[i], png.data[i + 1], png.data[i + 2]);
            ni++;
        }
        for (let y = yb + 3; y <= yb + 7; y++) {
            if (y >= m.height || any[y * m.width + x]) continue;
            const i = (y * m.width + x) * 4;
            outside += luminance(png.data[i], png.data[i + 1], png.data[i + 2]);
            no++;
        }
    }
    return { inside: ni ? inside / ni : NaN, outside: no ? outside / no : NaN };
}

function ringCells(x, y, w, h) {
    const ring = [];
    for (const f of [0.25, 0.5, 0.75]) ring.push([x + f * w, y - 0.5], [x + f * w, y + h + 0.5], [x - 0.5, y + f * h], [x + w + 0.5, y + f * h]);
    return ring;
}

/** One capture's numbers: each piece against its ring, its foot, and the sprite against the piece beside it. */
function measure(png, masks) {
    const pieces = {};
    const lnRatios = [];
    for (const piece of masks.pieces) {
        if (!piece.mask) { pieces[piece.id] = null; continue; }
        const body = meanOver(png, piece.body.mask);
        const ring = ringOver(png, piece.ring, masks.any);
        const foot = footStep(png, piece.mask, masks.any);
        const ratio = body.L / ring.L;
        if (Number.isFinite(ratio)) lnRatios.push(Math.log(ratio));
        pieces[piece.id] = {
            L: round(body.L, 1), S: round(body.S), ringL: round(ring.L, 1), ringS: round(ring.S),
            ratio: round(ratio), dS: round(body.S - ring.S),
            // The foot over the floor under it, and that floor over the ring: what grounds the piece, apart from its own colour.
            foot: round(foot.inside / foot.outside), contact: round(foot.outside / ring.L),
        };
    }
    let sprite = null;
    if (masks.sprite) {
        const body = meanOver(png, masks.sprite.body.mask);
        const beside = pieces[masks.pieces[0]?.id];
        const ring = masks.pieces[0]?.mask ? ringOver(png, masks.pieces[0].ring, masks.any) : null;
        const ratio = ring ? body.L / ring.L : NaN;
        if (Number.isFinite(ratio)) lnRatios.push(Math.log(ratio));
        sprite = { L: round(body.L, 1), S: round(body.S), ratio: round(ratio), vsModel: beside ? round(body.L / beside.L) : null };
    }
    const spread = lnRatios.length > 1 ? Math.max(...lnRatios) - Math.min(...lnRatios) : NaN;
    return { pieces, sprite, spread: round(spread) };
}

/**
 * What a switch did to the whole frame, beside the sampled pieces: the share
 * of pixels it changed (any channel by more than 14 of 255) and the shift of
 * the frame's mean L. It catches what lies off every sample point (the
 * room's window patch, the door's spill, the fog on the far trees).
 */
function frameDelta(a, b) {
    let changed = 0, la = 0, lb = 0;
    const n = a.width * a.height;
    for (let p = 0; p < n; p++) {
        const i = p * 4;
        const d = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]));
        if (d > 14) changed++;
        la += luminance(a.data[i], a.data[i + 1], a.data[i + 2]);
        lb += luminance(b.data[i], b.data[i + 1], b.data[i + 2]);
    }
    return { changed: round(changed / n), dL: round((lb - la) / n, 1) };
}

// ─── the run ───

/**
 * One view at one preset: masks, then for each time a shipped capture and
 * one per switch. `view` is 'camp3d' or 'home3d'; `toClient(cx, cy)` maps a
 * cell (fractional) to client px; `walkerCell` the leader's cell.
 */
async function runPreset(page, label, view, preset, times, layout, ids, toClient) {
    const presetInfo = await pinPreset(page, view, preset);
    console.log(label, preset, '→', JSON.stringify(presetInfo).slice(0, 200));
    const tag = `${label}-${preset}`;
    await page.evaluate(([v, t]) => window.__pmdTestApi[v].setTimeOfDay(t), [view, times[0]]);
    await drawn(page, view, SETTLE);

    // The masks, with nothing that a hidden piece takes onto the floor with it.
    for (const name of ['shadowMap', 'contactShadows', 'ambientOcclusion']) await look(page, view, 'set', name, 'off');
    await drawn(page, view, SETTLE);
    const all = await shoot(page, path.join(RAW, `${tag}-mask-all.png`), view);
    const cellPx = await (async () => {
        const a = await toClient(layout.pieces[0][1] + 0.5, layout.pieces[0][2] + 0.5);
        const b = await toClient(layout.pieces[0][1] + 1.5, layout.pieces[0][2] + 0.5);
        return a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 40;
    })();
    const masks = { pieces: [], sprite: null, any: new Uint8Array(all.width * all.height), cellPx };
    for (let i = 0; i < layout.pieces.length; i++) {
        const [id, x, y, w, h] = layout.pieces[i];
        const at = await toClient(x + w / 2, y + h / 2);
        const entry = { id, at, mask: null, body: null, ring: [] };
        masks.pieces.push(entry);
        if (!ids[i] || !at) continue;
        const hidden = await look(page, view, 'hidePiece', ids[i]);
        await drawn(page, view, SETTLE);
        const without = await shoot(page, path.join(RAW, `${tag}-mask-${id}.png`), view);
        // The next hide's own wait covers this show.
        await look(page, view, 'show');
        if (!hidden) continue;
        const box = { x0: Math.round(at.x - 2.5 * cellPx), x1: Math.round(at.x + 2.5 * cellPx), y0: Math.round(at.y - 5 * cellPx), y1: Math.round(at.y + 1.5 * cellPx) };
        entry.mask = diffMask(all, without, box);
        entry.body = erode(entry.mask);
        for (const [cx, cy] of ringCells(x, y, w, h)) entry.ring.push(await toClient(cx, cy));
        for (let p = 0; p < entry.mask.mask.length; p++) if (entry.mask.mask[p]) masks.any[p] = 1;
    }
    const walkerAt = await toClient(layout.walker[0] + 0.5, layout.walker[1] + 0.5);
    if (walkerAt && (await look(page, view, 'hideSprites'))) {
        await drawn(page, view, SETTLE);
        const without = await shoot(page, path.join(RAW, `${tag}-mask-sprites.png`), view);
        await look(page, view, 'show');
        const box = { x0: Math.round(walkerAt.x - 2 * cellPx), x1: Math.round(walkerAt.x + 2 * cellPx), y0: Math.round(walkerAt.y - 4 * cellPx), y1: Math.round(walkerAt.y + 1 * cellPx) };
        const mask = diffMask(all, without, box);
        if (mask.n > 20) {
            masks.sprite = { mask, body: erode(mask) };
            for (let p = 0; p < mask.mask.length; p++) if (mask.mask[p]) masks.any[p] = 1;
        }
    }
    await look(page, view, 'restore');
    await drawn(page, view, SETTLE);
    const maskSizes = { pieces: Object.fromEntries(masks.pieces.map(p => [p.id, p.mask?.n ?? 0])), sprite: masks.sprite?.mask.n ?? 0, cellPx: round(cellPx, 1) };
    console.log(' masks', JSON.stringify(maskSizes));

    const out = { preset: presetInfo, masks: maskSizes, times: {} };
    for (const time of times) {
        await page.evaluate(([v, t]) => window.__pmdTestApi[v].setTimeOfDay(t), [view, time]);
        await drawn(page, view, SETTLE);
        const shipFile = path.join(RAW, `${tag}-${time}-shipped.png`);
        const shippedPng = await shoot(page, shipFile, view);
        const earlier = COMPARE && path.join(COMPARE, path.basename(shipFile));
        if (earlier && fs.existsSync(earlier)) await pair(page, earlier, shipFile, path.join(OUT, `${tag}-${time}-before-after.jpg`), `${label} · ${preset} · ${time}`, 'after (right)');
        const shipped = measure(shippedPng, masks);
        const row = { shipped, switches: {} };
        out.times[time] = row;
        console.log(` ${time} shipped spread=${shipped.spread}`, JSON.stringify(shipped.pieces), 'sprite', JSON.stringify(shipped.sprite));
        for (const [name, state] of LOOK_PLAN) {
            const report = await look(page, view, 'set', name, state);
            if (!report || report.error || !report.applied) {
                row.switches[`${name}=${state}`] = { applied: false, note: report?.note ?? report?.error ?? 'no report' };
                continue;
            }
            await drawn(page, view, SETTLE);
            const file = path.join(RAW, `${tag}-${time}-${name}-${state}.png`);
            const png = await shoot(page, file, view);
            const numbers = measure(png, masks);
            // Back to shipped; the next switch's own wait covers it.
            await look(page, view, 'set', name, 'shipped');
            row.switches[`${name}=${state}`] = { applied: true, touched: report.touched, note: report.note, ...numbers, delta: delta(shipped, numbers), frame: frameDelta(shippedPng, png) };
            console.log(`  ${name}=${state} spread=${numbers.spread} Δ=${JSON.stringify(row.switches[`${name}=${state}`].delta)}`);
            if (PAIRS.has(preset)) await pair(page, shipFile, file, path.join(OUT, `${tag}-${time}-${name}-${state}.jpg`), `${label} · ${preset} · ${time}`, `${name} = ${state}`);
        }
    }
    await look(page, view, 'restore');
    return out;
}

/** How a switch moved the numbers from the shipped capture: spread, each piece's ratio and foot, the sprite's. */
function delta(a, b) {
    const d = { spread: round(b.spread - a.spread) };
    const ratios = [], feet = [];
    for (const id of Object.keys(a.pieces)) {
        const p = a.pieces[id], q = b.pieces[id];
        if (!p || !q) continue;
        ratios.push(Math.abs(Math.log(q.ratio / p.ratio)));
        if (Number.isFinite(p.foot) && Number.isFinite(q.foot)) feet.push(Math.abs(Math.log(q.foot / p.foot)));
        d[id] = { ratio: round(q.ratio - p.ratio), dS: round(q.dS - p.dS), foot: round(q.foot - p.foot), contact: round(q.contact - p.contact) };
    }
    d.meanAbsLnRatio = ratios.length ? round(ratios.reduce((s, v) => s + v, 0) / ratios.length) : null;
    d.meanAbsLnFoot = feet.length ? round(feet.reduce((s, v) => s + v, 0) / feet.length) : null;
    if (a.sprite && b.sprite) d.sprite = { vsModel: round(b.sprite.vsModel - a.sprite.vsModel), ratio: round(b.sprite.ratio - a.sprite.ratio), S: round(b.sprite.S - a.sprite.S) };
    return d;
}

let sheetPage = null;
/** Two captures side by side, labelled, as one JPEG: the committed pair. */
async function pair(page, leftFile, rightFile, outFile, title, flip) {
    sheetPage ??= await page.context().browser().newPage();
    const left = fs.readFileSync(leftFile).toString('base64');
    const right = fs.readFileSync(rightFile).toString('base64');
    const jpeg = await sheetPage.evaluate(async ([l, r, title, flip]) => {
        const load = src => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = src; });
        const [a, b] = await Promise.all([load(`data:image/png;base64,${l}`), load(`data:image/png;base64,${r}`)]);
        const w = a.width, h = a.height, bar = 26;
        const canvas = Object.assign(document.createElement('canvas'), { width: w * 2 + 4, height: h + bar });
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#111';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(a, 0, bar, w, h);
        ctx.drawImage(b, w + 4, bar, w, h);
        ctx.fillStyle = '#eee';
        ctx.font = '15px sans-serif';
        ctx.fillText(`${title} — shipped`, 8, 18);
        ctx.fillText(flip, w + 12, 18);
        return canvas.toDataURL('image/jpeg', 0.8).split(',')[1];
    }, [left, right, title, flip]);
    fs.writeFileSync(outFile, Buffer.from(jpeg, 'base64'));
}

/** With `PROBE_MERGE=1`, an earlier run's `results.json` is kept under this run's, view by view and preset by preset: a run cut short is finished in parts. */
const EARLIER = process.env.PROBE_MERGE === '1' && fs.existsSync(path.join(OUT, 'results.json'))
    ? JSON.parse(fs.readFileSync(path.join(OUT, 'results.json'), 'utf8'))
    : {};

async function saveResults(results) {
    const merged = { ...EARLIER };
    for (const [label, view] of Object.entries(results)) {
        const before = EARLIER[label];
        // A view read again keeps the presets this run did not read.
        merged[label] = before?.presets && view?.presets ? { ...before, ...view, presets: { ...before.presets, ...view.presets } } : view;
    }
    fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ ...merged, base: BASE, date: new Date().toISOString(), viewport: VIEWPORT, plan: LOOK_PLAN }, null, 1));
}

async function campClient(page, origin) {
    return (cx, cy) => page.evaluate(([x, y]) => window.__pmdTestApi.camp3d.plotToClient(x, y), [origin.x + cx * CELL, origin.y + cy * CELL]);
}

function roomClient(page) {
    return (cx, cy) => page.evaluate(([x, y]) => {
        // `cellToClient` takes a cell and answers its centre: a fractional cell is read between centres.
        const api = window.__pmdTestApi.home3d;
        const x0 = Math.floor(x - 0.5), y0 = Math.floor(y - 0.5);
        const a = api.cellToClient(x0, y0), b = api.cellToClient(x0 + 1, y0), c = api.cellToClient(x0, y0 + 1), d = api.cellToClient(x0 + 1, y0 + 1);
        if (!a || !b || !c || !d) return null;
        const fx = x - 0.5 - x0, fy = y - 0.5 - y0;
        const top = { x: a.x + (b.x - a.x) * fx, y: a.y + (b.y - a.y) * fx };
        const bottom = { x: c.x + (d.x - c.x) * fx, y: c.y + (d.y - c.y) * fx };
        return { x: top.x + (bottom.x - top.x) * fy, y: top.y + (bottom.y - top.y) * fy };
    }, [cx, cy]);
}

async function openPlotCamp(page) {
    await page.evaluate(async () => {
        const api = window.__pmdTestApi;
        await api.openPlot();
    });
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'PlotScene', undefined, { timeout: 90_000 });
    await page.waitForFunction(() => (window.__pmdTestApi.camp3d?.state()?.frames ?? 0) > 2, undefined, { timeout: 300_000 });
}

/** Into the house from the plot, and the room walked in 3D (the editor closed, so no cursor is drawn). */
async function enterRoom(page) {
    for (let i = 0; i < 60; i++) {
        if (await page.evaluate(() => window.__pmdTestApi.openPlotHouse())) break;
        await page.waitForTimeout(1000); // a command: ask again in a second, the plot may still be arriving
    }
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'HomeRoomScene', undefined, { timeout: 90_000 });
    await page.evaluate(() => window.__pmdTestApi.homeRendererPreference.clear());
}

async function roomView(page, results, label) {
    await enterRoom(page);
    const placed = await place(page, ROOM.pieces, 'main');
    console.log(label, 'room:', placed);
    const ids = await instanceIds(page, ROOM.pieces, 'main');
    await page.evaluate(() => window.__pmdTestApi.homeEditor.close());
    // Walking: the leader beside the first piece.
    await page.waitForFunction(() => (window.__pmdTestApi.home3d?.state()?.frames ?? 0) > 2 && !window.__pmdTestApi.home3d.state().ghost, undefined, { timeout: 300_000 });
    await page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), [(ROOM.walker[0] + 0.5) * CELL, (ROOM.walker[1] + 0.5) * CELL]);
    await drawn(page, 'home3d', 10);
    const state = await page.evaluate(() => window.__pmdTestApi.home3d.state());
    const view = { ids, modelled: state.modelled, lighting: state.lighting, roomId: state.roomId, presets: {} };
    results[label] = view;
    for (const preset of PRESETS) {
        view.presets[preset] = await runPreset(page, label, 'home3d', preset, TIMES.room, ROOM, ids, roomClient(page));
        await saveResults(results);
    }
    // `PROBE_BENCH=low,medium`: the room's frame rate at each preset (`home3d.bench`), Phaser parked, on this box.
    for (const preset of BENCH) {
        await pinPreset(page, 'home3d', preset);
        await page.evaluate(() => window.__pmdTestApi.home3d.setTimeOfDay('day'));
        await drawn(page, 'home3d', SETTLE);
        const runs = [];
        for (let i = 0; i < 3; i++) runs.push(await page.evaluate(ms => window.__pmdTestApi.home3d.bench(ms, true), BENCH_MS));
        (view.bench ??= {})[preset] = runs;
        console.log(label, 'bench', preset, JSON.stringify(runs));
        await saveResults(results);
    }
    await page.evaluate(() => window.__pmdTestApi.home3d.setTimeOfDay(null));
}

/**
 * `--table <results.json>`: the doc's tables from a run, as Markdown. Per
 * view, preset and time, the shipped numbers; per switch, its mean effect
 * over every capture it applied to (|Δ spread|, mean |Δ ln ratio| over the
 * pieces, the sprite's Δ against the model) and the captures it did not.
 */
function table(file) {
    const results = JSON.parse(fs.readFileSync(file, 'utf8'));
    const fmt = v => (v === null || v === undefined || Number.isNaN(v) ? '–' : typeof v === 'number' ? v.toFixed(3).replace(/\.?0+$/, '') : String(v));
    const lines = [];
    const effect = {};
    for (const [label, view] of Object.entries(results)) {
        if (!view?.presets) continue;
        lines.push(`\n#### ${label}: as shipped\n`);
        const ids = Object.keys(Object.values(Object.values(view.presets)[0]?.times ?? {})[0]?.shipped.pieces ?? {});
        lines.push(`| preset | time | spread | ${ids.map(id => `${id} L/ring · S−ring · foot · contact`).join(' | ')} | sprite L/ring · vs model |`);
        lines.push(`|---|---|---|${ids.map(() => '---').join('|')}|---|`);
        for (const [preset, run] of Object.entries(view.presets)) {
            for (const [time, row] of Object.entries(run.times)) {
                const sh = row.shipped;
                const cells = ids.map(id => {
                    const p = sh.pieces[id];
                    return p ? `${fmt(p.ratio)} · ${fmt(p.dS)} · ${fmt(p.foot)} · ${fmt(p.contact)}` : '–';
                });
                lines.push(`| ${preset} | ${time} | ${fmt(sh.spread)} | ${cells.join(' | ')} | ${sh.sprite ? `${fmt(sh.sprite.ratio)} · ${fmt(sh.sprite.vsModel)}` : '–'} |`);
                for (const [key, sw] of Object.entries(row.switches)) {
                    const e = (effect[`${label}|${key}`] ??= { label, key, n: 0, spread: 0, ratio: 0, sprite: 0, spriteN: 0, contact: 0, contactN: 0, signedSpread: 0, changed: 0, dL: 0, frameN: 0, skipped: new Set() });
                    if (!sw.applied) { e.skipped.add(`${preset}: ${sw.note}`); continue; }
                    e.n++;
                    e.spread += Math.abs(sw.delta.spread ?? 0);
                    e.signedSpread += sw.delta.spread ?? 0;
                    e.ratio += sw.delta.meanAbsLnRatio ?? 0;
                    if (sw.delta.sprite && Number.isFinite(sw.delta.sprite.vsModel)) { e.sprite += Math.abs(sw.delta.sprite.vsModel); e.spriteN++; }
                    if (sw.frame) { e.changed += sw.frame.changed; e.dL += sw.frame.dL; e.frameN++; }
                    for (const id of ids) {
                        const c = sw.delta[id]?.contact;
                        if (Number.isFinite(c)) { e.contact += Math.abs(c); e.contactN++; }
                    }
                }
            }
        }
    }
    lines.push('\n#### Each switch, mean over the captures it applied to\n');
    lines.push('| view | switch | captures | mean Δ spread (signed) | mean \\|Δ spread\\| | mean \\|Δ ln L/ring\\| | mean \\|Δ contact\\| | mean \\|Δ sprite vs model\\| | frame changed | frame Δ L | not applied |');
    lines.push('|---|---|---|---|---|---|---|---|---|---|---|');
    for (const e of Object.values(effect)) {
        const m = (v, n) => (n ? v / n : NaN);
        lines.push(`| ${e.label} | ${e.key} | ${e.n} | ${fmt(m(e.signedSpread, e.n))} | ${fmt(m(e.spread, e.n))} | ${fmt(m(e.ratio, e.n))} | ${fmt(m(e.contact, e.contactN))} | ${fmt(m(e.sprite, e.spriteN))} | ${fmt(m(e.changed, e.frameN))} | ${fmt(m(e.dL, e.frameN))} | ${[...e.skipped].join('; ') || '–'} |`);
    }
    console.log(lines.join('\n'));
}

/** `--frames <results.json>`: fill `frame` (`frameDelta`) from the raw captures in `PROBE_RAW`, for a run made before it was measured live. */
function framesPass(file) {
    const results = JSON.parse(fs.readFileSync(file, 'utf8'));
    let filled = 0;
    for (const [label, view] of Object.entries(results)) {
        if (!view?.presets) continue;
        for (const [preset, run] of Object.entries(view.presets)) {
            for (const [time, row] of Object.entries(run.times)) {
                const shippedFile = path.join(RAW, `${label}-${preset}-${time}-shipped.png`);
                if (!fs.existsSync(shippedFile)) continue;
                const shipped = PNG.sync.read(fs.readFileSync(shippedFile));
                for (const [key, sw] of Object.entries(row.switches)) {
                    const flipped = path.join(RAW, `${label}-${preset}-${time}-${key.replace('=', '-')}.png`);
                    if (!sw.applied || sw.frame || !fs.existsSync(flipped)) continue;
                    sw.frame = frameDelta(shipped, PNG.sync.read(fs.readFileSync(flipped)));
                    filled++;
                }
            }
        }
    }
    fs.writeFileSync(file, JSON.stringify(results, null, 1));
    console.log(`filled ${filled} frame deltas`);
}

if (require.main === module && process.argv[2] === '--frames') {
    framesPass(process.argv[3] || path.join(APP, 'docs/review/3d-look/diagnosis/results.json'));
    process.exit(0);
}

if (require.main === module && process.argv[2] === '--table') {
    table(process.argv[3] || path.join(APP, 'docs/review/3d-look/diagnosis/results.json'));
    process.exit(0);
}

module.exports = { luminance, saturation, round, diffMask, erode, meanOver, ringOver, footStep, measure, frameDelta, delta, pair, table };

/** Run as a script; `probe-lake-look.cjs` requires it for the measures above. */
if (require.main === module) (async () => {
    fs.mkdirSync(OUT, { recursive: true });
    fs.mkdirSync(RAW, { recursive: true });
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--mute-audio'] });
    const page = await browser.newPage({ baseURL: BASE, viewport: VIEWPORT });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    page.on('pageerror', error => console.log('pageerror', error.message));
    page.on('console', message => {
        if (message.type() === 'error' && !/Failed to load resource|api\//.test(message.text())) console.log('console error', message.text().slice(0, 300));
    });
    // The probe needs nothing of api-time; the outage banner it then raises, and the views' HTML chips (a prompt, a name),
    // are HTML over the canvas, so they are hidden: the captures are the canvas.
    await page.route('**/api/**', route => route.fulfill({ status: 503, body: '' }));
    await page.addInitScript(() => {
        const style = () => {
            const tag = document.createElement('style');
            tag.textContent = 'lib-connection-health-banner, app-connection-banner, app-view-3d-label, .chat-chip, .emote-chip { display: none !important; }';
            document.head.appendChild(tag);
        };
        if (document.head) style(); else document.addEventListener('DOMContentLoaded', style);
    });
    await auto.bootToHub(page);
    const results = {};

    await page.evaluate(async () => {
        const api = window.__pmdTestApi;
        api.pickTerrain('forest');
        await api.setHomeTier(2);
        await api.campRendererPreference.clear();
    });
    await openPlotCamp(page);
    console.log('yard:', await place(page, YARD.pieces, 'yard'));
    const yardIds = await instanceIds(page, YARD.pieces, 'yard');
    await page.evaluate(() => window.__pmdTestApi.homeEditor.close());
    const base = await page.evaluate(() => window.__pmdTestApi.plotBase());
    const origin = base?.yard?.origin;
    if (!origin) throw new Error('no yard origin');

    if (VIEWS.includes('camp')) {
        await page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), [origin.x + (YARD.walker[0] + 0.5) * CELL, origin.y + (YARD.walker[1] + 0.5) * CELL]);
        await drawn(page, 'camp3d', 10);
        const state = await page.evaluate(() => window.__pmdTestApi.camp3d.state());
        const camp = { ids: yardIds, models: state.models, counts: state.counts, presets: {} };
        results.camp = camp;
        for (const preset of PRESETS) {
            camp.presets[preset] = await runPreset(page, 'camp', 'camp3d', preset, TIMES.camp, YARD, yardIds, await campClient(page, origin));
            await saveResults(results);
        }
        // `PROBE_BENCH=low,medium`: the camp's frame rate at each preset too (`camp3d.bench`), Phaser parked, on this box.
        for (const preset of BENCH) {
            await pinPreset(page, 'camp3d', preset);
            await page.evaluate(() => window.__pmdTestApi.camp3d.setTimeOfDay('day'));
            await drawn(page, 'camp3d', SETTLE);
            const runs = [];
            for (let i = 0; i < 3; i++) runs.push(await page.evaluate(ms => window.__pmdTestApi.camp3d.bench(ms, true), BENCH_MS));
            (camp.bench ??= {})[preset] = runs;
            console.log('camp bench', preset, JSON.stringify(runs));
            await saveResults(results);
        }
        await page.evaluate(() => window.__pmdTestApi.camp3d.setTimeOfDay(null));
    }

    if (VIEWS.includes('yard')) {
        // The room's yard shell is the friend-plot slot's view: tour plot-0's show home and see which view draws it.
        const tour = { drawnBy: null, note: null };
        results.yard = tour;
        try {
            const plot = base.anchors?.['plot-0'];
            if (!plot) throw new Error('the Forest has no plot-0 sign');
            await page.evaluate(({ x, y }) => window.__pmdTestApi.placeWalker(x, y + 20), plot);
            const interact = await page.evaluate(() => window.__pmdTestApi.inputBindings()['home.interact'].keys[0]);
            await page.keyboard.press('ArrowUp');
            const dialog = page.locator('app-friend-plot-sign-dialog');
            for (let i = 0; i < 15 && !(await dialog.isVisible()); i++) {
                await page.keyboard.press(interact);
                await page.waitForTimeout(1000); // a command: press again in a second
            }
            await dialog.getByRole('button', { name: 'Tour the show home', exact: true }).click({ timeout: 10_000 });
            await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'HomeRoomScene', undefined, { timeout: 60_000 });
            await page.waitForFunction(() => !!window.__pmdTestApi.home3d || !!window.__pmdTestApi.camp3d, undefined, { timeout: 120_000 });
            await page.waitForFunction(() => !document.querySelector('app-scene-loading-curtain .curtain'), undefined, { timeout: 60_000 });
            tour.drawnBy = await page.evaluate(() => ({
                home3d: !!window.__pmdTestApi.home3d,
                outdoorsRoom: window.__pmdTestApi.home3d?.state().lighting?.outdoors ?? null,
                camp3d: !!window.__pmdTestApi.camp3d,
                campTerrain: window.__pmdTestApi.camp3d?.state().terrain ?? null,
            }));
            await shoot(page, path.join(RAW, 'yard-tour.png'));
            fs.copyFileSync(path.join(RAW, 'yard-tour.png'), path.join(RAW, 'yard-tour-kept.png'));
            await pair(page, path.join(RAW, 'yard-tour.png'), path.join(RAW, 'yard-tour.png'), path.join(OUT, 'yard-tour.jpg'), 'friend-plot slot tour (Forest plot-0)', `drawn by ${tour.drawnBy.home3d ? 'home3d' : 'camp3d'}`);
        } catch (error) {
            tour.note = String(error).slice(0, 300);
        }
        console.log('yard tour:', JSON.stringify(tour));
        await saveResults(results);
        // Back to the hub with the save as it stands: a reload, as the front door does.
        await auto.bootToHub(page);
        await openPlotCamp(page);
    }

    if (VIEWS.includes('house')) await roomView(page, results, 'house');
    if (VIEWS.includes('dome')) {
        // The second style: the dome stands from tier 2 (`houseForTier`); back out to the plot and in again.
        console.log('dome:', await page.evaluate(() => window.__pmdTestApi.setHomeHouse('dome')));
        await auto.bootToHub(page);
        await openPlotCamp(page);
        await roomView(page, results, 'dome');
    }

    await saveResults(results);
    await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
