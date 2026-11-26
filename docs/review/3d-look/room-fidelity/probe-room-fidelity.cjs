/* global window, document, console, process, require, __dirname, setTimeout, Image, Buffer */
/**
 * The room fidelity pass's probe (#4819, the room's fidelity ticket):
 * captures and a material audit of the 3D room in every home style that has
 * a room (the house, the stone dome, the tree hut), the friend-plot slot's
 * view (the yard shell, or whichever view draws it) and the lot it stands
 * on, at High and Low. Evidence only: nothing is asserted.
 *
 * It lives beside its captures rather than in `scripts/` because the look
 * probe there (`scripts/probe-3d-look.cjs`) is another lane's this week. It
 * reuses that probe's image measures (`require`, read-only).
 *
 *   pnpm run e2e:build && node scripts/e2e-serve.mjs &     # http://127.0.0.1:4201
 *   node docs/review/3d-look/room-fidelity/probe-room-fidelity.cjs http://127.0.0.1:4201 <label>
 *
 * Writes, under this folder: `<label>/results.json` (per view, preset and
 * time: the open floor, the back wall's and left wall's faces, and
 * each piece's L and S, plus the texel density and saturation of every
 * textured mesh the room draws), and `<label>/<view>-<preset>-<time>.jpg`.
 * Raw PNGs go to `PROBE_RAW` (default `/tmp/pmd-room-fidelity-raw/<label>`).
 * `PROBE_COMPARE=<raw dir of an earlier label>` also writes
 * `<view>-<preset>-<time>-before-after.jpg` pairs into this run's folder.
 * `PROBE_VIEWS=house,dome,hut,yardbox,lot` and `PROBE_PRESETS=high,low` narrow a
 * run; `PROBE_BENCH=low,medium` benches the house room at each.
 */
const fs = require('node:fs');
const path = require('node:path');
const APP = path.resolve(__dirname, '../../../..');
const { chromium } = require(path.resolve(APP, '../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'));
const { PNG } = require(path.resolve(APP, '../../node_modules/.pnpm/pngjs@7.0.0/node_modules/pngjs'));
const auto = require('@singularity/pmd-capture/automation');
const { luminance, saturation, round, diffMask, erode, meanOver, pair } = require(path.resolve(APP, 'scripts/probe-3d-look.cjs'));

const BASE = process.argv[2] || 'http://127.0.0.1:4201';
const LABEL = process.argv[3] || 'before';
const OUT = path.join(__dirname, LABEL);
const RAW = path.resolve(process.env.PROBE_RAW || path.join('/tmp/pmd-room-fidelity-raw', LABEL));
const COMPARE = process.env.PROBE_COMPARE ? path.resolve(process.env.PROBE_COMPARE) : null;
const VIEWPORT = { width: Number(process.env.PROBE_WIDTH || 960), height: Number(process.env.PROBE_HEIGHT || 540) };
const VIEWS = (process.env.PROBE_VIEWS || 'house,dome,hut,lot').split(',').filter(Boolean);
const PRESETS = (process.env.PROBE_PRESETS ?? 'high,low').split(',').filter(Boolean);
const TIMES = (process.env.PROBE_TIMES || 'day,night').split(',').filter(Boolean);
const BENCH = (process.env.PROBE_BENCH || '').split(',').filter(Boolean);
const CELL = 16;
const SETTLE = 3;
/** The three room styles, at the tier each first stands (`houseForTier`). */
const STYLES = { house: { tier: 2, house: 'house' }, dome: { tier: 2, house: 'dome' }, hut: { tier: 3, house: 'hut' } };
/** Pieces: id, cell x, cell y. A crate, a plant and an open chest on the back half, a barrel in the window's patch, a lamp. */
const PIECES = [['crate', 2, 3], ['plant_leafy', 5, 3], ['chest_open', 8, 3], ['barrel', 1, 2], ['lamp', 6, 5]];
const WALKER = [3.0, 4.0];

const sleep = ms => new Promise(done => setTimeout(done, ms));

async function frames(page) {
    return page.evaluate(() => window.__pmdTestApi.home3d?.state()?.frames ?? 0);
}

async function drawn(page, count = SETTLE) {
    await page.waitForFunction(() => !!window.__pmdTestApi.home3d, undefined, { timeout: 120_000 });
    const from = await frames(page);
    await page.waitForFunction(([n, c]) => (window.__pmdTestApi.home3d?.state()?.frames ?? 0) > n + c, [from, count], { timeout: 300_000 });
}

async function look(page, op, ...args) {
    return page.evaluate(async ([op, args]) => {
        const handle = await window.__pmdTestApi.home3d?.look();
        if (!handle) return { error: 'no scene' };
        const held = (window.__pmdRoomLook ??= {});
        if (!held.switches || held.scene !== handle.target.scene) {
            held.switches?.restore();
            held.scene = handle.target.scene;
            held.switches = new handle.LookSwitches(handle.target);
        }
        const out = held.switches[op](...args);
        return out === undefined ? null : out;
    }, [op, args]);
}

async function shoot(page, file) {
    if (await look(page, 'hideOutlines')) await drawn(page);
    const buffer = await page.screenshot({ timeout: 280_000 });
    fs.writeFileSync(file, buffer);
    return PNG.sync.read(buffer);
}

function roomClient(page) {
    return (cx, cy) => page.evaluate(([x, y]) => {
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

/** Mean L and S of a set of client-px windows, masked pixels left out. */
function sample(png, points, any, k = 4) {
    let l = 0, s = 0, n = 0;
    const ls = [];
    for (const p of points) {
        if (!p) continue;
        const cx = Math.round(p.x), cy = Math.round(p.y);
        for (let y = cy - k; y <= cy + k; y++) for (let x = cx - k; x <= cx + k; x++) {
            if (x < 0 || y < 0 || x >= png.width || y >= png.height || (any && any[y * png.width + x])) continue;
            const i = (y * png.width + x) * 4;
            const L = luminance(png.data[i], png.data[i + 1], png.data[i + 2]);
            l += L;
            ls.push(L);
            s += saturation(png.data[i], png.data[i + 1], png.data[i + 2]);
            n++;
        }
    }
    if (!n) return null;
    const mean = l / n;
    const sd = Math.sqrt(ls.reduce((acc, v) => acc + (v - mean) ** 2, 0) / n);
    return { L: round(mean, 1), S: round(s / n), sdL: round(sd, 1), n };
}

/**
 * The material audit: every textured mesh in the scene, its texture's size,
 * its texel density (texels per world unit, from its triangles' world and UV
 * areas) and the mean HSV saturation and Rec. 709 L of its picture.
 */
async function audit(page) {
    return page.evaluate(async () => {
        const handle = await window.__pmdTestApi.home3d?.look();
        const scene = handle?.target.scene;
        if (!scene) return null;
        const rows = [];
        const imageStats = (image, region) => {
            try {
                const w = image.width, h = image.height;
                if (!w || !h) return null;
                const canvas = document.createElement('canvas');
                const sx = region ? region[0] : 0, sy = region ? region[1] : 0, sw = region ? region[2] : w, sh = region ? region[3] : h;
                canvas.width = Math.min(256, sw);
                canvas.height = Math.min(256, sh);
                const ctx = canvas.getContext('2d');
                ctx.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
                const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
                let s = 0, l = 0, n = 0;
                for (let i = 0; i < d.length; i += 4) {
                    if (d[i + 3] < 128) continue;
                    const r = d[i], g = d[i + 1], b = d[i + 2];
                    const max = Math.max(r, g, b);
                    s += max ? (max - Math.min(r, g, b)) / max : 0;
                    l += 0.2126 * r + 0.7152 * g + 0.0722 * b;
                    n++;
                }
                return n ? { S: +(s / n).toFixed(3), L: +(l / n).toFixed(1) } : null;
            } catch { return null; }
        };
        scene.traverse(o => {
            if (!o.isMesh || !o.visible) return;
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            const geo = o.geometry;
            const pos = geo.getAttribute('position');
            const uv = geo.getAttribute('uv');
            if (!pos || !uv) return;
            o.updateWorldMatrix(true, false);
            const groups = geo.groups.length ? geo.groups : [{ start: 0, count: geo.index ? geo.index.count : pos.count, materialIndex: 0 }];
            for (const g of groups) {
                const m = mats[g.materialIndex ?? 0];
                const map = m?.map;
                if (!map?.image?.width) continue;
                let world = 0, uvArea = 0;
                const idx = i => (geo.index ? geo.index.getX(i) : i);
                const a = o.position.clone(), b = a.clone(), c = a.clone();
                for (let t = g.start; t + 2 < Math.min(g.start + g.count, geo.index ? geo.index.count : pos.count); t += 3) {
                    const [i0, i1, i2] = [idx(t), idx(t + 1), idx(t + 2)];
                    a.fromBufferAttribute(pos, i0).applyMatrix4(o.matrixWorld);
                    b.fromBufferAttribute(pos, i1).applyMatrix4(o.matrixWorld);
                    c.fromBufferAttribute(pos, i2).applyMatrix4(o.matrixWorld);
                    world += b.clone().sub(a).cross(c.clone().sub(a)).length() / 2;
                    const u0 = uv.getX(i0), v0 = uv.getY(i0), u1 = uv.getX(i1), v1 = uv.getY(i1), u2 = uv.getX(i2), v2 = uv.getY(i2);
                    uvArea += Math.abs((u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0)) / 2;
                }
                if (!(world > 0)) continue;
                const rx = Math.abs(map.repeat.x), ry = Math.abs(map.repeat.y);
                const texels = uvArea * rx * ry * map.image.width * map.image.height;
                let owner = null;
                for (let p = o; p && !owner; p = p.parent) if (p.name && p !== o && p !== scene) owner = p.name;
                rows.push({
                    mesh: o.name || o.parent?.name || o.type,
                    parent: owner,
                    material: m.type,
                    texture: `${map.image.width}x${map.image.height}`,
                    worldArea: +world.toFixed(4),
                    texelsPerUnit: +Math.sqrt(texels / world).toFixed(1),
                    magFilter: map.magFilter,
                    image: imageStats(map.image, null),
                });
            }
        });
        return rows;
    });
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

async function instanceIds(page, pieces, room) {
    return page.evaluate(async ([pieces, room]) => {
        const editor = window.__pmdTestApi.homeEditor;
        if (!editor.state().open && !(await editor.open())) return pieces.map(() => null);
        for (let i = 0; i < 4 && editor.state().roomId !== room; i++) editor.room(i);
        const placed = editor.state().placed;
        return pieces.map(([id, x, y]) => placed.find(p => p.furnitureId === id && p.x === x && p.y === y)?.instanceId ?? null);
    }, [pieces, room]);
}

async function clearRoom(page) {
    await page.evaluate(async () => {
        const e = window.__pmdTestApi.homeEditor;
        if (!e.state().open) await e.open();
        e.room(0);
        for (let guard = 0; guard < 4; guard++) {
            const placed = e.state().placed;
            if (!placed.length) break;
            for (const p of [...placed].reverse()) {
                e.cursor(p.x, p.y);
                if (await e.lift()) await e.putAway();
            }
        }
    });
}

async function openPlotCamp(page) {
    await page.evaluate(async () => { await window.__pmdTestApi.openPlot(); });
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'PlotScene', undefined, { timeout: 90_000 });
    await page.waitForFunction(() => (window.__pmdTestApi.camp3d?.state()?.frames ?? 0) > 2, undefined, { timeout: 300_000 });
}

async function enterRoom(page) {
    for (let i = 0; i < 60; i++) {
        if (await page.evaluate(() => window.__pmdTestApi.openPlotHouse())) break;
        await sleep(1000); // a command: ask again in a second, the plot may still be arriving
    }
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'HomeRoomScene', undefined, { timeout: 90_000 });
    await page.evaluate(() => window.__pmdTestApi.homeRendererPreference.clear());
}

async function pinPreset(page, preset) {
    await page.evaluate(p => window.__pmdTestApi.home3d.setPreset(p), preset);
    await drawn(page, 6);
    const state = await page.evaluate(() => window.__pmdTestApi.home3d.state());
    return { graphics: state.graphics, quality: state.quality };
}

async function roomView(page, results, label) {
    await enterRoom(page);
    await clearRoom(page);
    const placed = await place(page, PIECES, 'main');
    console.log(label, 'room:', placed);
    const ids = await instanceIds(page, PIECES, 'main');
    await page.evaluate(() => window.__pmdTestApi.homeEditor.close());
    await page.waitForFunction(() => (window.__pmdTestApi.home3d?.state()?.frames ?? 0) > 2 && !window.__pmdTestApi.home3d.state().ghost, undefined, { timeout: 300_000 });
    await page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), [(WALKER[0] + 0.5) * CELL, (WALKER[1] + 0.5) * CELL]);
    await drawn(page, 10);
    const state = await page.evaluate(() => window.__pmdTestApi.home3d.state());
    const view = { ids, placed, modelled: state.modelled, size: state.size, presets: {} };
    results[label] = view;
    const toClient = roomClient(page);
    for (const preset of PRESETS) {
        const info = await pinPreset(page, preset);
        const run = { preset: info, times: {} };
        view.presets[preset] = run;
        // Masks at the first time, with what a hidden piece takes onto the floor switched off.
        await page.evaluate(t => window.__pmdTestApi.home3d.setTimeOfDay(t), TIMES[0]);
        for (const name of ['shadowMap', 'contactShadows', 'ambientOcclusion']) await look(page, 'set', name, 'off');
        await drawn(page);
        const all = await shoot(page, path.join(RAW, `${label}-${preset}-mask-all.png`));
        const any = new Uint8Array(all.width * all.height);
        const masks = [];
        for (let i = 0; i < PIECES.length; i++) {
            const [id, x, y] = PIECES[i];
            const at = await toClient(x + 0.5, y + 0.5);
            if (!ids[i] || !at || !(await look(page, 'hidePiece', ids[i]))) { masks.push(null); continue; }
            await drawn(page);
            const without = await shoot(page, path.join(RAW, `${label}-${preset}-mask-${id}.png`));
            await look(page, 'show');
            const a = await toClient(x + 0.5, y + 0.5), b = await toClient(x + 1.5, y + 0.5);
            const px = a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 40;
            const m = diffMask(all, without, { x0: Math.round(at.x - 2.5 * px), x1: Math.round(at.x + 2.5 * px), y0: Math.round(at.y - 5 * px), y1: Math.round(at.y + 1.5 * px) });
            masks.push({ id, mask: m, body: erode(m) });
            for (let p = 0; p < m.mask.length; p++) if (m.mask[p]) any[p] = 1;
        }
        await look(page, 'restore');
        // Sample points: the open floor (cells clear of every piece), and the two standing walls' faces. A floor point
        // just behind a wall projects onto that wall's face (the wall hides it): a third and two thirds of a cell behind
        // the back wall land low and high on its face, and the same behind the left wall, in the room's front half (clear
        // of the window).
        const floorCells = [];
        for (const [cx, cy] of [[3.5, 1.5], [6.5, 1.5], [9.5, 1.5], [4.5, 6.5], [8.5, 6.5], [10.5, 4.5], [3.5, 5.5], [9.5, 6.5]]) floorCells.push(await toClient(cx, cy));
        const size = view.size ?? { w: 12, h: 8 };
        const backPts = [];
        for (const f of [0.2, 0.4, 0.6, 0.8]) for (const d of [0.3, 0.7]) backPts.push(await toClient(f * size.w, -d));
        const leftPts = [];
        for (const f of [0.75, 0.9]) for (const d of [0.3, 0.7]) leftPts.push(await toClient(-d, f * size.h));
        for (const time of TIMES) {
            await page.evaluate(t => window.__pmdTestApi.home3d.setTimeOfDay(t), time);
            await drawn(page);
            const file = path.join(RAW, `${label}-${preset}-${time}.png`);
            const png = await shoot(page, file);
            const row = {
                floor: sample(png, floorCells, any),
                back: sample(png, backPts, any, 3),
                left: sample(png, leftPts, any, 3),
                pieces: {},
            };
            for (const m of masks) {
                if (!m) continue;
                const body = meanOver(png, m.body.mask);
                row.pieces[m.id] = { L: round(body.L, 1), S: round(body.S), n: body.n };
            }
            run.times[time] = row;
            console.log(` ${label} ${preset} ${time}`, JSON.stringify({ floor: row.floor, back: row.back, left: row.left }), JSON.stringify(row.pieces));
            await jpeg(page, file, path.join(OUT, `${label}-${preset}-${time}.jpg`));
            const earlier = COMPARE && path.join(COMPARE, path.basename(file));
            if (earlier && fs.existsSync(earlier)) await pair(page, earlier, file, path.join(OUT, `${label}-${preset}-${time}-before-after.jpg`), `${label} · ${preset} · ${time} · before`, 'after (right)');
        }
        if (preset === PRESETS[0]) view.audit = await audit(page);
        save(results);
    }
    for (const preset of BENCH) {
        await pinPreset(page, preset);
        await page.evaluate(() => window.__pmdTestApi.home3d.setTimeOfDay('day'));
        await drawn(page);
        const runs = [];
        for (let i = 0; i < 3; i++) runs.push(await page.evaluate(ms => window.__pmdTestApi.home3d.bench(ms, true), 3000));
        (view.bench ??= {})[preset] = runs;
        console.log(label, 'bench', preset, JSON.stringify(runs));
        save(results);
    }
    await page.evaluate(() => window.__pmdTestApi.home3d.setTimeOfDay(null));
}

let sheet = null;
async function jpeg(page, png, out) {
    sheet ??= await page.context().browser().newPage();
    const b64 = fs.readFileSync(png).toString('base64');
    const data = await sheet.evaluate(async src => {
        const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
        const c = Object.assign(document.createElement('canvas'), { width: im.width, height: im.height });
        c.getContext('2d').drawImage(im, 0, 0);
        return c.toDataURL('image/jpeg', 0.85).split(',')[1];
    }, `data:image/png;base64,${b64}`);
    fs.writeFileSync(out, Buffer.from(data, 'base64'));
}

function save(results) {
    fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ ...results, base: BASE, label: LABEL, date: new Date().toISOString(), viewport: VIEWPORT }, null, 1));
}

/** The friend-plot slot's tour on the Forest's plot-0: which view draws it, and what it shows at each preset. */
async function lotView(page, results) {
    const tour = { drawnBy: null, note: null, shots: [] };
    results.lot = tour;
    try {
        await openPlotCamp(page);
        // The camp's one road sign, walked up to as a player does (`camp-3d-default.spec.ts`): Friend plots, the first slot, Tour.
        const sign = await page.evaluate(() => window.__pmdTestApi.plotBase()?.anchors?.sign ?? null);
        if (!sign) throw new Error('the camp has no road sign');
        await page.evaluate(({ x, y }) => window.__pmdTestApi.placeWalker(x, y + 20), sign);
        const interact = await page.evaluate(() => window.__pmdTestApi.inputBindings()['home.interact'].keys[0]);
        await page.keyboard.press('ArrowUp');
        const choices = page.locator('.choice-list');
        const plotsRow = choices.getByRole('button', { name: 'Friend plots', exact: true });
        for (let i = 0; i < 15 && !(await plotsRow.isVisible()); i++) {
            await page.keyboard.press(interact);
            await sleep(1500); // a command: press again
        }
        await plotsRow.focus();
        await page.keyboard.press('Enter');
        const slotRow = choices.getByRole('button', { name: 'For sale: plot 1', exact: true });
        await slotRow.waitFor({ timeout: 15_000 });
        await slotRow.focus();
        await page.keyboard.press('Enter');
        const dialog = page.locator('app-friend-plot-sign-dialog');
        await dialog.waitFor({ timeout: 15_000 });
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
        const view = tour.drawnBy.home3d ? 'home3d' : 'camp3d';
        for (const preset of PRESETS) {
            await page.evaluate(([v, p]) => window.__pmdTestApi[v].setPreset(p), [view, preset]);
            const from = await page.evaluate(v => window.__pmdTestApi[v].state().frames, view);
            await page.waitForFunction(([v, n]) => window.__pmdTestApi[v].state().frames > n + 6, [view, from], { timeout: 300_000 });
            for (const time of TIMES) {
                await page.evaluate(([v, t]) => window.__pmdTestApi[v].setTimeOfDay(t === 'day' ? 'day' : 'night'), [view, time]);
                const f2 = await page.evaluate(v => window.__pmdTestApi[v].state().frames, view);
                await page.waitForFunction(([v, n, c]) => window.__pmdTestApi[v].state().frames > n + c, [view, f2, SETTLE], { timeout: 300_000 });
                const file = path.join(RAW, `lot-${preset}-${time}.png`);
                fs.writeFileSync(file, await page.screenshot({ timeout: 280_000 }));
                await jpeg(page, file, path.join(OUT, `lot-${preset}-${time}.jpg`));
                const earlier = COMPARE && path.join(COMPARE, path.basename(file));
                if (earlier && fs.existsSync(earlier)) await pair(page, earlier, file, path.join(OUT, `lot-${preset}-${time}-before-after.jpg`), `lot · ${preset} · ${time} · before`, 'after (right)');
                tour.shots.push(path.basename(file));
            }
        }
        await page.evaluate(v => window.__pmdTestApi[v].setTimeOfDay(null), view);
    } catch (error) {
        tour.note = String(error).slice(0, 300);
    }
    console.log('lot tour:', JSON.stringify(tour));
    save(results);
}

/** The editor's yard box: the yard edited over its camp (doc 77 A5), drawn by the camp's view in editor mode. */
async function yardBox(page, results) {
    const box = { drawnBy: null, note: null, shots: [] };
    results.yardBox = box;
    try {
        await page.evaluate(async () => { await window.__pmdTestApi.setHomeTier(2); });
        await openPlotCamp(page);
        box.opened = await page.evaluate(async () => {
            const e = window.__pmdTestApi.homeEditor;
            const opened = await e.open();
            for (let i = 0; i < 4 && e.state().roomId !== 'yard'; i++) e.room(i);
            return { opened, room: e.state().roomId, announcement: e.state().announcement ?? null };
        });
        await page.waitForFunction(() => (window.__pmdTestApi.camp3d?.state()?.frames ?? 0) > 2, undefined, { timeout: 300_000 });
        box.drawnBy = await page.evaluate(() => ({ camp3d: !!window.__pmdTestApi.camp3d, home3d: !!window.__pmdTestApi.home3d }));
        for (const preset of PRESETS) {
            await page.evaluate(p => window.__pmdTestApi.camp3d.setPreset(p), preset);
            const from = await page.evaluate(() => window.__pmdTestApi.camp3d.state().frames);
            await page.waitForFunction(n => window.__pmdTestApi.camp3d.state().frames > n + 6, from, { timeout: 300_000 });
            await page.evaluate(() => window.__pmdTestApi.camp3d.setTimeOfDay('day'));
            const f2 = await page.evaluate(() => window.__pmdTestApi.camp3d.state().frames);
            await page.waitForFunction(([n, c]) => window.__pmdTestApi.camp3d.state().frames > n + c, [f2, SETTLE], { timeout: 300_000 });
            const file = path.join(RAW, `yardbox-${preset}-day.png`);
            fs.writeFileSync(file, await page.screenshot({ timeout: 280_000 }));
            await jpeg(page, file, path.join(OUT, `yardbox-${preset}-day.jpg`));
            box.shots.push(path.basename(file));
        }
        await page.evaluate(() => window.__pmdTestApi.camp3d.setTimeOfDay(null));
        await page.evaluate(() => window.__pmdTestApi.homeEditor.close());
    } catch (error) {
        box.note = String(error).slice(0, 300);
    }
    console.log('yard box:', JSON.stringify(box));
    save(results);
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    fs.mkdirSync(RAW, { recursive: true });
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--mute-audio'] });
    const page = await browser.newPage({ baseURL: BASE, viewport: VIEWPORT });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    page.on('pageerror', error => console.log('pageerror', error.message));
    await page.route('**/api/**', route => route.fulfill({ status: 503, body: '' }));
    await page.addInitScript(() => {
        const style = () => {
            const tag = document.createElement('style');
            tag.textContent = 'lib-connection-health-banner, app-connection-banner, app-view-3d-label, .chat-chip, .emote-chip, app-view-3d-camera-tools, app-view-3d-toggle, app-hud-dock { display: none !important; }';
            document.head.appendChild(tag);
        };
        if (document.head) style(); else document.addEventListener('DOMContentLoaded', style);
    });
    await auto.bootToHub(page);
    const results = {};
    await page.evaluate(async () => {
        const api = window.__pmdTestApi;
        api.pickTerrain('forest');
        await api.campRendererPreference.clear();
    });
    for (const style of Object.keys(STYLES).filter(s => VIEWS.includes(s))) {
        const { tier, house } = STYLES[style];
        const stood = await page.evaluate(async ([tier, house]) => {
            await window.__pmdTestApi.setHomeTier(tier);
            return window.__pmdTestApi.setHomeHouse(house);
        }, [tier, house]);
        console.log(style, 'stands', JSON.stringify(stood));
        await auto.bootToHub(page);
        await openPlotCamp(page);
        await roomView(page, results, style);
    }
    if (VIEWS.includes('yardbox')) {
        await auto.bootToHub(page);
        await yardBox(page, results);
    }
    if (VIEWS.includes('lot')) {
        await auto.bootToHub(page);
        await lotView(page, results);
    }
    save(results);
    await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
