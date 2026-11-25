/**
 * The Colosseum's 3D look probe: doc 79's method (`probe-3d-look.cjs`) on the
 * arena. Do the cards (fighters, props, the crowd) and the stone (the pit
 * floor, the stands' seat tops) read as one place, lit by one light?
 *
 * Boots a BUILT e2e app (debugHooks open `__pmdTestApi`, and with it the
 * view's `colosseum3d` probe, `colosseum-3d-probe.ts`), opens the arena in
 * 3D at a quality (`pmd:3d-quality`), plays one exhibition row
 * (`colosseumExhibition`: no Poké, no receipt) and pauses it at its bell
 * (both lines on the sand, no turn played yet), so every capture, and every
 * build, is the same frame. The HUD and the overlay (bars,
 * numbers) are hidden for every capture: they are UI, not the look.
 *
 * Masks first: with the move VFX hidden throughout, one capture with
 * everything, then one with each fighter hidden, one with the props and one
 * with the crowd (`ColosseumLookSwitches.hide`); the pixels that change are
 * that card's. Then one capture as shipped and one per switch
 * (`COLOSSEUM_LOOK_SWITCHES`), each put back before the next.
 *
 * Per capture (sRGB as drawn; L is Rec. 709 luminance 0..255, S is HSV
 * saturation 0..1, warm is mean R over mean B):
 *  - floor: the pit's tile centres, 5x5 px windows, masked pixels left out;
 *  - stands: the seat tops' tile centres, the same way;
 *  - each fighter: its mask, two px in from the edge, against the floor
 *    round its feet (`L/ring`), its foot and its contact as doc 79 reads
 *    them (contact below 1: the floor darkens where it stands);
 *  - props, crowd: their masks against the floor round the props' feet and
 *    against the stands.
 * Two summary numbers:
 *  - `spread` (doc 79's): the range of ln(L/ring) over the fighters, the
 *    props and the crowd;
 *  - `light`: against the `albedo=flat` capture (every surface as painted,
 *    unlit, no fog, no curve), each part's gain L / L(albedo), and the
 *    range of ln(gain) over floor, stands, fighters, props and crowd. Zero
 *    when every part takes the same light; albedo cancels out of it, which
 *    is why it is the "one light" number here. `warmGain` does the same
 *    for warm: how much each part's light tints it.
 *
 *   node ../../scripts/fleet-e2e-bundle.mjs pmd-online && node scripts/e2e-serve.mjs &
 *   node scripts/probe-colosseum-3d-look.cjs http://127.0.0.1:4201 docs/review/3d-look/colosseum/before
 *   node scripts/probe-colosseum-3d-look.cjs --table docs/review/3d-look/colosseum/before/results.json
 *   node scripts/probe-colosseum-3d-look.cjs --compare <before raw dir> <after raw dir> <out dir>
 *
 * `PROBE_QUALITIES=full,light` (full is High, light is Low), `PROBE_RAW`
 * (default `/tmp/pmd-colosseum-look-raw`, never committed), `PROBE_BOUT`,
 * `PROBE_SEED`. Not a spec: nothing is asserted.
 */
const fs = require('node:fs');
const path = require('node:path');
const APP = path.resolve(__dirname, '..');
const { chromium } = require(path.resolve(APP, '../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'));
const { PNG } = require(path.resolve(APP, '../../node_modules/.pnpm/pngjs@7.0.0/node_modules/pngjs'));

const VIEWPORT = { width: Number(process.env.PROBE_WIDTH || 960), height: Number(process.env.PROBE_HEIGHT || 540) };
const SETTLE = Number(process.env.PROBE_SETTLE || 3);
const QUALITIES = (process.env.PROBE_QUALITIES || 'full,light').split(',');
const BOUT = Number(process.env.PROBE_BOUT || 2);
const SEED = Number(process.env.PROBE_SEED || 20261121);
const PLAN = [
    ['albedo', 'flat'],
    ['toneCurve', 'aces'],
    ['toneCurve', 'none'],
    ['cardLight', 'unlit'],
    ['contact', 'off'],
    ['shadowMap', 'off'],
    ['fog', 'off'],
];

const luminance = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const saturation = (r, g, b) => {
    const max = Math.max(r, g, b);
    return max > 0 ? (max - Math.min(r, g, b)) / max : 0;
};
const round = (v, d = 3) => (Number.isFinite(v) ? +v.toFixed(d) : null);

// ─── page helpers ───

async function frames(page) {
    return page.evaluate(() => window.__pmdTestApi.colosseum3d?.state()?.frames ?? 0);
}

async function drawn(page, count = SETTLE) {
    const from = await frames(page);
    await page.waitForFunction(([n, c]) => (window.__pmdTestApi.colosseum3d?.state()?.frames ?? 0) > n + c, [from, count], { timeout: 240_000 });
}

/** A call on the view's `ColosseumLookSwitches` (made once per scene). */
async function look(page, op, ...args) {
    return page.evaluate(async ([op, args]) => {
        const handle = await window.__pmdTestApi.colosseum3d?.look();
        if (!handle) return { error: 'no scene' };
        window.__pmdColosseumLook ??= handle.switches;
        const out = window.__pmdColosseumLook[op](...args);
        return out === undefined ? null : out;
    }, [op, args]);
}

async function shoot(page, file) {
    const buffer = await page.screenshot({ timeout: 200_000 });
    fs.writeFileSync(file, buffer);
    return PNG.sync.read(buffer);
}

// ─── image measures ───

function diffMask(a, b, box) {
    const mask = new Uint8Array(a.width * a.height);
    let n = 0;
    const x0 = Math.max(0, box?.x0 ?? 0), x1 = Math.min(a.width, box?.x1 ?? a.width);
    const y0 = Math.max(0, box?.y0 ?? 0), y1 = Math.min(a.height, box?.y1 ?? a.height);
    for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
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
    let n = 0;
    for (let y = r; y < m.height - r; y++) {
        for (let x = r; x < m.width - r; x++) {
            let all = 1;
            for (let dy = -r; dy <= r && all; dy++) for (let dx = -r; dx <= r; dx++) if (!m.mask[(y + dy) * m.width + x + dx]) { all = 0; break; }
            out[y * m.width + x] = all;
            n += all;
        }
    }
    return { ...m, mask: out, n };
}

function stats(png, accept) {
    let l = 0, s = 0, r = 0, b = 0, n = 0;
    accept((x, y) => {
        const i = (y * png.width + x) * 4;
        const R = png.data[i], G = png.data[i + 1], B = png.data[i + 2];
        l += luminance(R, G, B);
        s += saturation(R, G, B);
        r += R;
        b += B;
        n++;
    });
    return n ? { L: l / n, S: s / n, warm: r / Math.max(1, b), n } : { L: NaN, S: NaN, warm: NaN, n: 0 };
}

function meanOver(png, mask) {
    return stats(png, visit => {
        for (let p = 0; p < mask.length; p++) if (mask[p]) visit(p % png.width, Math.floor(p / png.width));
    });
}

function windows(png, points, any, k = 2) {
    return stats(png, visit => {
        for (const p of points) {
            if (!p) continue;
            const cx = Math.round(p.x), cy = Math.round(p.y);
            for (let y = cy - k; y <= cy + k; y++) for (let x = cx - k; x <= cx + k; x++) {
                if (x < 0 || y < 0 || x >= png.width || y >= png.height || any[y * png.width + x]) continue;
                visit(x, y);
            }
        }
    });
}

/** doc 79's foot and contact: the card's lowest rows over the floor's first rows below them, and that floor over the ring. */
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
        for (let y = yb + 2; y <= yb + 6; y++) {
            if (y >= m.height || any[y * m.width + x]) continue;
            const i = (y * m.width + x) * 4;
            outside += luminance(png.data[i], png.data[i + 1], png.data[i + 2]);
            no++;
        }
    }
    return { inside: ni ? inside / ni : NaN, outside: no ? outside / no : NaN };
}

function part(png, body, ring, any, mask) {
    const b = meanOver(png, body.mask);
    const r = windows(png, ring, any);
    const out = { L: round(b.L, 1), S: round(b.S), warm: round(b.warm), ringL: round(r.L, 1), ratio: round(b.L / r.L), dS: round(b.S - r.S) };
    if (mask) {
        const foot = footStep(png, mask, any);
        out.foot = round(foot.inside / foot.outside);
        out.contact = round(foot.outside / r.L);
    }
    return out;
}

function measure(png, masks, points) {
    const floor = windows(png, points.floor, masks.any);
    const stands = windows(png, points.stands, masks.any);
    const fighters = {};
    const ln = [];
    for (const f of masks.fighters) {
        const p = part(png, f.body, f.ring, masks.any, f.mask);
        fighters[f.id] = p;
        if (Number.isFinite(p.ratio)) ln.push(Math.log(p.ratio));
    }
    const props = masks.props ? part(png, masks.props.body, masks.props.ring, masks.any) : null;
    if (props && Number.isFinite(props.ratio)) ln.push(Math.log(props.ratio));
    let crowd = null;
    if (masks.crowd) {
        const b = meanOver(png, masks.crowd.body.mask);
        crowd = { L: round(b.L, 1), S: round(b.S), warm: round(b.warm), ringL: round(stands.L, 1), ratio: round(b.L / stands.L), dS: round(b.S - stands.S) };
        if (Number.isFinite(crowd.ratio)) ln.push(Math.log(crowd.ratio));
    }
    return {
        floor: { L: round(floor.L, 1), S: round(floor.S), warm: round(floor.warm) },
        stands: { L: round(stands.L, 1), S: round(stands.S), warm: round(stands.warm) },
        fighters,
        props,
        crowd,
        spread: round(ln.length > 1 ? Math.max(...ln) - Math.min(...ln) : NaN),
    };
}

/** Each part's gain over its albedo capture (L and warm), and the range of their logs: the "one light" numbers. */
function lightOf(m, albedo) {
    if (!albedo) return null;
    const parts = { floor: [m.floor, albedo.floor], stands: [m.stands, albedo.stands] };
    const fl = Object.keys(m.fighters).map(id => [m.fighters[id], albedo.fighters[id]]).filter(([a, b]) => a && b);
    if (fl.length) {
        const mean = (list, key) => list.reduce((s, v) => s + v[key], 0) / list.length;
        parts.fighters = [{ L: mean(fl.map(p => p[0]), 'L'), warm: mean(fl.map(p => p[0]), 'warm') }, { L: mean(fl.map(p => p[1]), 'L'), warm: mean(fl.map(p => p[1]), 'warm') }];
    }
    if (m.props && albedo.props) parts.props = [m.props, albedo.props];
    if (m.crowd && albedo.crowd) parts.crowd = [m.crowd, albedo.crowd];
    const gain = {}, warmGain = {};
    for (const [name, [a, b]] of Object.entries(parts)) {
        gain[name] = round(a.L / b.L);
        warmGain[name] = round(a.warm / b.warm);
    }
    const range = values => {
        const logs = Object.values(values).filter(Number.isFinite).map(Math.log);
        return round(logs.length > 1 ? Math.max(...logs) - Math.min(...logs) : NaN);
    };
    return { gain, warmGain, spread: range(gain), warmSpread: range(warmGain) };
}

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

let sheetPage = null;
/** Two captures side by side, labeled, as one JPEG. */
async function pair(browser, leftFile, rightFile, outFile, leftLabel, rightLabel) {
    sheetPage ??= await browser.newPage();
    const left = fs.readFileSync(leftFile).toString('base64');
    const right = fs.readFileSync(rightFile).toString('base64');
    const jpeg = await sheetPage.evaluate(async ([l, r, a, b]) => {
        const load = src => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = src; });
        const [x, y] = await Promise.all([load(`data:image/png;base64,${l}`), load(`data:image/png;base64,${r}`)]);
        const w = x.width, h = x.height, bar = 26;
        const canvas = Object.assign(document.createElement('canvas'), { width: w * 2 + 4, height: h + bar });
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#111';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(x, 0, bar, w, h);
        ctx.drawImage(y, w + 4, bar, w, h);
        ctx.fillStyle = '#eee';
        ctx.font = '15px sans-serif';
        ctx.fillText(a, 8, 18);
        ctx.fillText(b, w + 12, 18);
        return canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
    }, [left, right, leftLabel, rightLabel]);
    fs.writeFileSync(outFile, Buffer.from(jpeg, 'base64'));
}

// ─── the run ───

async function openArena(browser, base, quality) {
    const page = await browser.newPage({ baseURL: base, viewport: VIEWPORT });
    page.on('pageerror', error => console.log('pageerror', error.message));
    await page.route('**/api/**', route => route.fulfill({ status: 503, body: '' }));
    await page.addInitScript(q => {
        try {
            localStorage.setItem('pmd:3d-quality', q);
            localStorage.removeItem('pmd:colosseum-renderer');
        } catch {}
    }, quality);
    const auto = await import('@singularity/pmd-capture/automation');
    await auto.bootToHub(page, { beats: [...(auto.HUB_ENTRY_BEATS ?? []), 'act1.awakening', 'act1.lugia', 'square.dojo'] });
    await page.evaluate(async () => {
        const api = window.__pmdTestApi;
        await api.earnMoney(1000);
        api.colosseumGate(true);
        api.colosseumRendererPreference.clear();
    });
    await page.evaluate(() => window.__pmdTestApi.openRoad('north'));
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'DistrictNorthScene' && !!window.__pmdTestApi.playerPos(), undefined, { timeout: 120_000 });
    await page.waitForTimeout(2500); // a command: let the district settle before the warp, as the title capture does
    void page.evaluate(() => window.__pmdTestApi.openDistrictStation('colosseum')).catch(() => undefined);
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'ColosseumScene', undefined, { timeout: 120_000 });
    await page.getByTestId('colosseum-3d-canvas').waitFor({ state: 'visible', timeout: 120_000 });
    await page.waitForFunction(() => (window.__pmdTestApi.colosseum3d?.state()?.frames ?? 0) > 5, undefined, { timeout: 240_000 });
    // The exhibition resolves when its bout ends. It is paused at its bell: the walk-on done,
    // both lines on the sand, the first turn not yet played. The presenter's `play` is wrapped
    // once to pause the scene (its own `setPaused`, what P calls) as it starts, so the first turn
    // waits at its edge whatever the box's frame rate or the CDN's load times: every run, and
    // every build, captures the same frame. (A pause a set time into the bout did not: on the
    // scene's clock or the wall's, the walk-on starts a varying time after the sprites load.)
    await look(page, 'states');
    await page.evaluate(([b, s]) => {
        const phaser = window.__pmdColosseumLook.view.deps.source.scene;
        const proto = Object.getPrototypeOf(phaser.presenter);
        const play = proto.play;
        proto.play = function (...args) {
            proto.play = play;
            phaser.setPaused(true);
            return play.apply(this, args);
        };
        void window.__pmdTestApi.colosseumExhibition(b, s).catch(() => undefined);
    }, [BOUT, SEED]);
    await page.getByTestId('colosseum-paused').waitFor({ state: 'visible', timeout: 60_000 });
    // Every 2D fighter has its 3D card before anything is captured (the sheets may still be loading).
    await page.waitForFunction(() => {
        const view = window.__pmdColosseumLook.view;
        const shown = view.deps.source.scene.children.list.filter(o => o.type === 'Sprite' && o.visible && o.alpha > 0.01 && o.name?.startsWith('colosseum-')).length;
        return [...view.cards.values()].filter(card => card.mesh.name === 'fighter' && card.mesh.visible).length >= shown;
    }, undefined, { timeout: 240_000 });
    await page.addStyleTag({ content: '.overlay-wrapper, app-chat-widget, app-connection-banner, lib-connection-health-banner, app-colosseum-3d-view canvas.overlay, app-touch-deck { visibility: hidden !important; }' });
    // The camera settles on the paused frame (its ease is 0.45 s; a SwiftShader frame is up to 0.1 s of it).
    await drawn(page, 24);
    return page;
}

async function runQuality(browser, base, quality, out, raw) {
    const page = await openArena(browser, base, quality);
    const tag = `colosseum-${quality}`;
    const state = await page.evaluate(() => window.__pmdTestApi.colosseum3d.state());
    console.log(tag, JSON.stringify(state));
    // Hidden for every capture: the move VFX (a paused flash is not the look) and the
    // side rings with their glow (UI: a team's marker, drawn over the feet the contact is read at).
    await page.evaluate(() => {
        const view = window.__pmdColosseumLook.view;
        view.rings.mesh.name = 'side-ring';
        view.glows.mesh.name = 'side-ring';
    });
    await look(page, 'hide', 'particle');
    await look(page, 'hide', 'side-ring');
    await drawn(page);
    const all = await shoot(page, path.join(raw, `${tag}-mask-all.png`));
    const points = await page.evaluate(() => {
        const rect = document.querySelector('[data-testid=colosseum-3d-canvas]').getBoundingClientRect();
        return window.__pmdColosseumLook.points({ left: rect.left, top: rect.top, width: rect.width, height: rect.height });
    });
    const masks = { fighters: [], props: null, crowd: null, any: new Uint8Array(all.width * all.height) };
    const add = m => {
        for (let p = 0; p < m.mask.length; p++) if (m.mask[p]) masks.any[p] = 1;
    };
    for (const f of points.fighters) {
        if (!(await look(page, 'hide', `fighter:${f.id}`))) continue;
        await drawn(page);
        const without = await shoot(page, path.join(raw, `${tag}-mask-fighter-${f.id}.png`));
        await look(page, 'show', `fighter:${f.id}`);
        const t = f.tilePx;
        const mask = diffMask(all, without, { x0: Math.round(f.feet.x - 1.6 * t), x1: Math.round(f.feet.x + 1.6 * t), y0: Math.round(f.feet.y - 3.5 * t), y1: Math.round(f.feet.y + 0.6 * t) });
        if (mask.n < 20) continue;
        masks.fighters.push({ id: f.id, mask, body: erode(mask), ring: f.ring });
        add(mask);
    }
    for (const kind of ['prop', 'crowd']) {
        if (!(await look(page, 'hide', kind))) continue;
        await drawn(page);
        const without = await shoot(page, path.join(raw, `${tag}-mask-${kind}.png`));
        await look(page, 'show', kind);
        const mask = diffMask(all, without);
        if (mask.n < 20) continue;
        const entry = { mask, body: erode(mask, kind === 'crowd' ? 1 : 2), ring: kind === 'prop' ? points.props.flatMap(p => p.ring) : points.stands };
        masks[kind === 'prop' ? 'props' : 'crowd'] = entry;
        add(mask);
    }
    await drawn(page);
    const sizes = { fighters: Object.fromEntries(masks.fighters.map(f => [f.id, f.mask.n])), props: masks.props?.mask.n ?? 0, crowd: masks.crowd?.mask.n ?? 0, floorPoints: points.floor.length, standPoints: points.stands.length };
    console.log(' masks', JSON.stringify(sizes));

    const shipFile = path.join(raw, `${tag}-shipped.png`);
    const shippedPng = await shoot(page, shipFile);
    const shipped = measure(shippedPng, masks, points);
    const row = { state, masks: sizes, shipped, switches: {} };
    for (const [name, value] of PLAN) {
        const report = await look(page, 'set', name, value);
        const key = `${name}=${value}`;
        if (!report || report.error || !report.applied) {
            row.switches[key] = { applied: false, note: report?.note ?? report?.error ?? 'no report' };
            console.log(`  ${key}: not applied (${row.switches[key].note})`);
            continue;
        }
        await drawn(page);
        const file = path.join(raw, `${tag}-${name}-${value}.png`);
        const png = await shoot(page, file);
        await look(page, 'set', name, 'shipped');
        row.switches[key] = { applied: true, note: report.note, ...measure(png, masks, points), frame: frameDelta(shippedPng, png) };
        console.log(`  ${key}: spread ${row.switches[key].spread} frame ${JSON.stringify(row.switches[key].frame)}`);
        if (quality === 'full') await pair(browser, shipFile, file, path.join(out, `${tag}-${name}-${value}.jpg`), `Colosseum · ${quality} · shipped`, key);
        await drawn(page);
    }
    const albedo = row.switches['albedo=flat']?.applied ? row.switches['albedo=flat'] : null;
    row.shipped.light = lightOf(row.shipped, albedo);
    for (const sw of Object.values(row.switches)) if (sw.applied) sw.light = lightOf(sw, albedo);
    console.log(' shipped', JSON.stringify(row.shipped));
    fs.copyFileSync(shipFile, path.join(out, `${tag}-shipped.png`));
    await look(page, 'restore');
    await page.close();
    return row;
}

/** `--table <results.json>`: the shipped numbers and each switch's, as Markdown. */
function table(file) {
    const results = JSON.parse(fs.readFileSync(file, 'utf8'));
    const fmt = v => (v === null || v === undefined || Number.isNaN(v) ? '–' : typeof v === 'number' ? v.toFixed(3).replace(/\.?0+$/, '') : String(v));
    const lines = [];
    for (const [quality, row] of Object.entries(results.qualities ?? {})) {
        lines.push(`\n#### ${quality}\n`);
        lines.push('| capture | light spread | warm spread | gain floor · stands · fighters · props · crowd | spread (L/ring) | fighters L/ring (mean) · contact (mean) | props L/ring | crowd L/stands | floor L | stands L | frame changed · Δ L |');
        lines.push('|---|---|---|---|---|---|---|---|---|---|---|');
        const rowOf = (name, m) => {
            if (!m.applied && name !== 'shipped') return `| ${name} | not applied: ${m.note} |||||||||`;
            const f = Object.values(m.fighters ?? {});
            const mean = key => (f.length ? f.reduce((s, v) => s + (v[key] ?? 0), 0) / f.length : NaN);
            const g = m.light?.gain ?? {};
            return `| ${name} | ${fmt(m.light?.spread)} | ${fmt(m.light?.warmSpread)} | ${['floor', 'stands', 'fighters', 'props', 'crowd'].map(k => fmt(g[k])).join(' · ')} | ${fmt(m.spread)} | ${fmt(mean('ratio'))} · ${fmt(mean('contact'))} | ${fmt(m.props?.ratio)} | ${fmt(m.crowd?.ratio)} | ${fmt(m.floor?.L)} | ${fmt(m.stands?.L)} | ${m.frame ? `${fmt(m.frame.changed)} · ${fmt(m.frame.dL)}` : '–'} |`;
        };
        lines.push(rowOf('shipped', row.shipped));
        for (const [name, sw] of Object.entries(row.switches)) lines.push(rowOf(name, sw));
    }
    console.log(lines.join('\n'));
}

/** `--compare <before raw> <after raw> <out>`: each quality's shipped capture, before beside after. */
async function compare(beforeDir, afterDir, outDir) {
    const browser = await chromium.launch();
    fs.mkdirSync(outDir, { recursive: true });
    for (const quality of QUALITIES) {
        const a = path.join(beforeDir, `colosseum-${quality}-shipped.png`);
        const b = path.join(afterDir, `colosseum-${quality}-shipped.png`);
        if (!fs.existsSync(a) || !fs.existsSync(b)) continue;
        await pair(browser, a, b, path.join(outDir, `colosseum-${quality}-before-after.jpg`), `before · ${quality}`, `after · ${quality}`);
    }
    await browser.close();
}

if (process.argv[2] === '--table') {
    table(process.argv[3]);
    process.exit(0);
}

(async () => {
    if (process.argv[2] === '--compare') {
        await compare(process.argv[3], process.argv[4], process.argv[5]);
        return;
    }
    const base = process.argv[2] || 'http://127.0.0.1:4201';
    const out = path.resolve(process.argv[3] || path.join(APP, 'docs/review/3d-look/colosseum'));
    const raw = path.resolve(process.env.PROBE_RAW || '/tmp/pmd-colosseum-look-raw');
    fs.mkdirSync(out, { recursive: true });
    fs.mkdirSync(raw, { recursive: true });
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--mute-audio'] });
    const results = { base, date: new Date().toISOString(), viewport: VIEWPORT, bout: BOUT, seed: SEED, plan: PLAN, qualities: {} };
    for (const quality of QUALITIES) {
        results.qualities[quality] = await runQuality(browser, base, quality, out, raw);
        fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 1));
    }
    await browser.close();
})().catch(error => {
    console.error(error);
    process.exit(1);
});
