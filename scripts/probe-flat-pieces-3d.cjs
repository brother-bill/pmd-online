/**
 * The flat pieces' light probe (#4720 fault 1, owner 2026-11-23: "the flat
 * rugs and other pieces didn't seem to match the lighting/color of the
 * surroundings"). Boots a BUILT e2e app, gives the save a tier-2 home and
 * then, in two views:
 *
 *  - the CAMP (the plot opens in 3D): `picnic_blanket` and `fiber_mat` (the
 *    yard refuses `rug_round`: it is indoors-only) laid in the yard through the editor's own store, read at day, golden and
 *    night, at every preset (Auto is the software row under SwiftShader);
 *  - the ROOM (the house's 3D editor): `rug_round` on the floor and
 *    `painting_large` on the back wall, at every preset.
 *
 * Each read is one screenshot. The DECAL is the mean luminance (Rec. 709,
 * sRGB as drawn) over the middle of the piece's footprint; the GROUND the
 * mean over a ring half a cell outside it. The ratio decal / ground is
 * printed per piece, time and preset, and `vs ref` is that ratio over the
 * piece's own ratio at its reference (the camp at day on High, the room on
 * High). A picture lit as its ground is lit holds `vs ref` near 1 at every
 * time and preset; one that keeps its own light drifts off it at night or
 * where the ground's shadow or shade changes.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/probe-flat-pieces-3d.cjs http://localhost:4201 <outDir> [label]
 *
 * Writes `<outDir>/<label>-ratios.json`, the table to stdout, and the
 * stills (`<label>-camp-day.png`, `<label>-camp-night.png`,
 * `<label>-room.png`, all at High) for `docs/review/flat-pieces-3d/`.
 * Not a spec: nothing is asserted (the rules are the unit specs').
 */
const fs = require('node:fs');
const path = require('node:path');
const APP = path.resolve(__dirname, '..');
const { chromium } = require(path.resolve(APP, '../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'));
const { PNG } = require(path.resolve(APP, '../../node_modules/.pnpm/pngjs@7.0.0/node_modules/pngjs'));
const auto = require(path.resolve(APP, '../../libs/pmd-capture/dist/automation/index.js'));

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = process.argv[3] || '.';
const LABEL = process.argv[4] || 'probe';
const VIEWPORT = { width: 1600, height: 900 };
/** Auto first: under SwiftShader it is the software row. */
const PRESETS = (process.env.PROBE_PRESETS || 'auto,low,medium,high,ultra').split(',');
/**
 * Which views to read (`camp,room`). Under SwiftShader a read at High takes
 * minutes, and Ultra never drew its 12 frames inside the 5-minute wait on the
 * fleet box (2026-11-23), so a run can be split: `PROBE_PRESETS=auto,low,medium,high`,
 * `PROBE_VIEWS=room`. The room is reached through the plot either way.
 */
const VIEWS = (process.env.PROBE_VIEWS || 'camp,room').split(',');
const TIMES = ['day', 'golden', 'night'];
/** The yard's pieces (a tier-2 yard is 7×7; the house stands at its top) and the room's. */
// `rug_round` is refused outdoors (`outdoors-only`), so the yard's second rug is the one other outdoor rug row.
const YARD = [['picnic_blanket', 1, 5, 2, 2], ['fiber_mat', 4, 5, 1, 1]];
const ROOM = [['rug_round', 3, 4, 2, 2], ['painting_large', 6, 0, 2, 1]];

/** The ratios so far, written after every read: a run cut short keeps what it measured. */
function save(results) {
    fs.writeFileSync(path.join(OUT, `${LABEL}-ratios.json`), JSON.stringify({ base: BASE, date: new Date().toISOString(), ...results }, null, 1));
}

const luminance = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Mean luminance of a (2k+1)² window at each client point, over a decoded screenshot. */
function meanAt(png, points, k = 3) {
    let sum = 0;
    let n = 0;
    for (const p of points) {
        if (!p) continue;
        const cx = Math.round(p.x);
        const cy = Math.round(p.y);
        for (let y = cy - k; y <= cy + k; y++) for (let x = cx - k; x <= cx + k; x++) {
            if (x < 0 || y < 0 || x >= png.width || y >= png.height) continue;
            const i = (y * png.width + x) * 4;
            sum += luminance(png.data[i], png.data[i + 1], png.data[i + 2]);
            n++;
        }
    }
    return n ? sum / n : NaN;
}

/** Cell-space sample points: inside the footprint (a 3×3 lattice over its middle) and a ring half a cell out. */
function samplePoints(x, y, w, h) {
    const inside = [];
    for (const fy of [0.3, 0.5, 0.7]) for (const fx of [0.3, 0.5, 0.7]) inside.push([x + fx * w, y + fy * h]);
    const ring = [];
    for (const f of [0.25, 0.5, 0.75]) {
        ring.push([x + f * w, y - 0.5], [x + f * w, y + h + 0.5], [x - 0.5, y + f * h], [x + w + 0.5, y + f * h]);
    }
    return { inside, ring };
}

async function frames(page, view) {
    return page.evaluate(v => window.__pmdTestApi[v]?.state()?.frames ?? 0, view);
}

async function drawn(page, view, count) {
    await page.waitForFunction(v => !!window.__pmdTestApi[v], view, { timeout: 120_000 });
    const from = await frames(page, view);
    await page.waitForFunction(([v, n, c]) => (window.__pmdTestApi[v]?.state()?.frames ?? 0) > n + c, [view, from, count], { timeout: 300_000 });
}

/** Pin a preset and wait for the view to draw at it: the probe may be re-installed meanwhile. */
async function pinPreset(page, view, preset) {
    await page.waitForFunction(v => !!window.__pmdTestApi[v], view, { timeout: 120_000 });
    await page.evaluate(([v, p]) => window.__pmdTestApi[v].setPreset(p), [view, preset]);
    if (view === 'camp3d') {
        await page.waitForFunction(p => {
            const state = window.__pmdTestApi.camp3d?.state();
            return !!state && (p === 'auto' ? state.graphics.mode === 'auto' : state.graphics.preset === p) && state.frames > 2;
        }, preset, { timeout: 300_000 });
    }
    await drawn(page, view, 12);
    const state = await page.evaluate(v => window.__pmdTestApi[v].state(), view);
    return view === 'camp3d' ? state.graphics.preset : JSON.stringify(state.graphics);
}

async function shoot(page, file) {
    const buffer = await page.screenshot({ timeout: 280_000 });
    if (file) fs.writeFileSync(file, buffer);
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

/** One read of every piece: its decal and ring luminance and their ratio. */
async function read(page, pieces, toClient, file) {
    const png = await shoot(page, file);
    const out = {};
    for (const [id, x, y, w, h] of pieces) {
        const { inside, ring } = samplePoints(x, y, w, h);
        const inPts = [];
        for (const [cx, cy] of inside) inPts.push(await toClient(cx, cy));
        const ringPts = [];
        for (const [cx, cy] of ring) ringPts.push(await toClient(cx, cy));
        const decal = meanAt(png, inPts);
        const ground = meanAt(png, ringPts);
        out[id] = { decal: +decal.toFixed(1), ground: +ground.toFixed(1), ratio: +(decal / ground).toFixed(3) };
    }
    return out;
}

function table(title, rows, refKey) {
    console.log(`\n${title}`);
    console.log('piece            | when         | decal | ground | ratio | vs ref');
    for (const [key, pieces] of Object.entries(rows)) {
        for (const [id, r] of Object.entries(pieces)) {
            const ref = rows[refKey]?.[id]?.ratio;
            console.log(`${id.padEnd(16)} | ${key.padEnd(12)} | ${String(r.decal).padStart(5)} | ${String(r.ground).padStart(6)} | ${r.ratio.toFixed(3)} | ${ref ? (r.ratio / ref).toFixed(3) : '-'}`);
        }
    }
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--mute-audio'] });
    const page = await browser.newPage({ baseURL: BASE, viewport: VIEWPORT });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    page.on('pageerror', error => console.log('pageerror', error.message));
    await auto.bootToHub(page);

    // ── The camp ──
    await page.evaluate(async () => {
        const api = window.__pmdTestApi;
        api.pickTerrain('forest');
        await api.setHomeTier(2);
        await api.openPlot();
    });
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'PlotScene', undefined, { timeout: 90_000 });
    await page.waitForFunction(() => (window.__pmdTestApi.camp3d?.state()?.frames ?? 0) > 2, undefined, { timeout: 300_000 });
    console.log('yard:', await place(page, YARD, 'yard'));
    await page.evaluate(() => window.__pmdTestApi.homeEditor.close());
    const base = await page.evaluate(() => window.__pmdTestApi.plotBase());
    const origin = base?.yard?.origin;
    if (!origin) throw new Error('no yard origin');
    // The leader in the gap between the two pieces' columns, south of both, so its card hides neither ring.
    await page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), [origin.x + 3.5 * 16, origin.y + 7.6 * 16]);
    await drawn(page, 'camp3d', 10);
    await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height / 2);
    for (let i = 0; i < 3; i++) {
        await page.mouse.wheel(0, -240);
        await drawn(page, 'camp3d', 2);
    }
    const campClient = (cx, cy) => page.evaluate(([x, y]) => window.__pmdTestApi.camp3d.plotToClient(x, y), [origin.x + cx * 16, origin.y + cy * 16]);
    const camp = {};
    for (const preset of VIEWS.includes('camp') ? PRESETS : []) {
        console.log('camp preset', preset, '→', await pinPreset(page, 'camp3d', preset));
        for (const time of TIMES) {
            await page.evaluate(t => window.__pmdTestApi.camp3d.setTimeOfDay(t), time);
            await drawn(page, 'camp3d', 12);
            const still = preset === 'high' && time !== 'golden' ? path.join(OUT, `${LABEL}-camp-${time}.png`) : null;
            camp[`${time}/${preset}`] = await read(page, YARD, campClient, still);
            console.log('camp', time, preset, JSON.stringify(camp[`${time}/${preset}`]));
            save({ camp });
        }
    }
    await page.evaluate(() => window.__pmdTestApi.camp3d.setTimeOfDay(null));

    // ── The room ──
    for (let i = 0; i < 60; i++) {
        if (await page.evaluate(() => window.__pmdTestApi.openPlotHouse())) break;
        await page.waitForTimeout(1000); // a command: ask again in a second, the plot may still be arriving
    }
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'HomeRoomScene', undefined, { timeout: 90_000 });
    await page.evaluate(() => window.__pmdTestApi.homeRendererPreference.clear());
    console.log('room:', await place(page, ROOM, 'main'));
    await page.waitForFunction(() => window.__pmdTestApi.home3dOverlay.isOpen(), undefined, { timeout: 60_000 });
    // The cursor off both pieces, so its fill and outline are not drawn over them.
    await page.evaluate(() => window.__pmdTestApi.homeEditor.cursor(10, 7));
    // `PROBE_ROOM_WALKER=x,y` (room px) stands the leader elsewhere: by default it stands beside the rug, whose shadow the rug now takes.
    if (process.env.PROBE_ROOM_WALKER) {
        const [wx, wy] = process.env.PROBE_ROOM_WALKER.split(',').map(Number);
        console.log('room walker moved:', await page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), [wx, wy]));
    }
    await drawn(page, 'home3d', 10);
    const roomClient = (cx, cy) => page.evaluate(([x, y]) => {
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
    const room = {};
    for (const preset of VIEWS.includes('room') ? PRESETS : []) {
        console.log('room preset', preset, '→', await pinPreset(page, 'home3d', preset));
        const still = preset === 'high' ? path.join(OUT, `${LABEL}-room.png`) : null;
        // The painting's "ground" is the wall face round it, read on the floor grid's row 0 (the wall row).
        room[preset] = await read(page, ROOM.slice(0, 1), roomClient, still);
        save({ camp, room });
        console.log('room', preset, JSON.stringify(room[preset]));
    }

    save({ camp, room });
    table('CAMP (time/preset; ref day/high)', camp, 'day/high');
    table('ROOM (preset; ref high)', room, 'high');
    await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
