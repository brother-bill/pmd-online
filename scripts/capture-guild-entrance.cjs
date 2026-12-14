/**
 * The guild entrance's concept captures (doc 87 §3.5, ticket G-2): where the
 * hole is, three 3D blockouts of the entrance, and each one composited onto
 * the square at day and night and into the guild hall. Evidence for the
 * owner's design gate; nothing is asserted and no game code changes.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &        # debugHooks: __pmdTestApi, __pmdLighting
 *   pnpm --filter @singularity/pmd-capture run build  # once, in a fresh checkout
 *   node scripts/capture-guild-entrance.cjs http://localhost:4201 [recordsDir] [docsDir]
 *
 * 1. **The square.** Boots a guest into the square with `?dev`, pins each
 *    square in turn (`useSquare('v5' | 'shipped')`), and shoots the whole
 *    square and the site (the red dome west of Ampharos's desk) at 13:00
 *    and 22:00 (`__pmdLighting.setHour`). Then it switches Dev tools → Maps
 *    → Collider markers on and clicks the hole, the counter in front of it
 *    and Ampharos's desk on both squares, and keeps the click logger's lines
 *    (`click-log.txt`). These show art the game does not own (the square
 *    is Red Rescue Team's layout, the Pokémon are SpriteCollab's), so they go
 *    to `recordsDir` (default `records/review/guild-entrance`), never docs/.
 * 2. **The blockouts.** `guild-entrance/entrance-blockouts.mjs` in a blank
 *    page, under the camp's own light rig and post chain (`StageLightRig`
 *    over `campStageRows(CAMP_3D.look.times)`, `createStagePost` with
 *    `CAMP_3D.post`), bundled from the app's source with esbuild, so the
 *    blockouts are lit as the camp is. For each concept:
 *    - `concept-<id>-model-<day|night>.jpg`: the 3D model on its own ground
 *      (a stand-in dome, a 1 L post as the ruler), from the stage-set
 *      camera's pitch (`STAGE_SET_CAMERA.pitch`). Owned: written to `docsDir`
 *      (default `docs/design/87-guild-redesign/entrance`).
 *    - `concept-<id>-hall-eye.jpg`: standing on the hall's floor, looking
 *      up the stairs' foot. Owned: `docsDir`.
 *    - `concept-<id>-v5-<day|night>.png`: rendered through the painting's
 *      own projection (`squareCamera`) at one texel a painting pixel,
 *      enlarged 4x without smoothing and laid over the site capture, with
 *      the lamps' glow added at night. `recordsDir`.
 *    - `concept-<id>-hall.png`: the stairs' foot in the hall's ladder alcove,
 *      over the hall's painting (Explorers of Sky's). `recordsDir`.
 *    And `fallback-5327-<day|night>.png`: the shipped square, which gets the
 *    entrance's prompt and no new art. `recordsDir`.
 *
 * `--skip-square` reuses the captures already in `recordsDir`.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { recordsDir } = require('./lib/records-dir.cjs');

const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const flags = new Set(process.argv.slice(2).filter(a => a.startsWith('--')));
const BASE = args[0] || 'http://localhost:4201';
const RECORDS = path.resolve(args[1] || recordsDir('review', 'guild-entrance'));
const DOCS = path.resolve(args[2] || path.join(__dirname, '../docs/design/87-guild-redesign/entrance'));
const APP = path.resolve(__dirname, '..');
const CDN = 'https://assets.tahatime.com';
const HALL_IMAGE = 'feature/zone/eos/g01p03a-png-878/frame0.png';

/** The site's capture: world px at its middle, and the zoom (4 screen px a painting px). */
const SITE = { x: 672, y: 470, zoom: 4 };
const VIEW = { w: 1920, h: 1080 };
/** The window the blockouts are rendered over, painting px (x, and screen y = z - height). */
const WINDOW = { x0: 552, x1: 792, sy0: 352, sy1: 600 };
const HOURS = { day: 13, night: 22 };
/** World px the click logger is aimed at: the arch, the counter in front of it, the gap, Ampharos's desk. */
const CLICKS = [[648, 456], [648, 500], [702, 470], [760, 479]];

const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

async function settle(page) {
    for (let i = 0; i < 8; i++) await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(null))));
}

async function frame(page, x, y, zoom) {
    await page.evaluate(([cx, cy, z]) => window.__pmdTestApi.cameraFly({
        fromX: cx, fromY: cy, toX: cx, toY: cy, zoom: z, fromZoom: z, ms: 0, refollow: false,
    }), [x, y, zoom]);
}

async function pinSquare(page, choice) {
    await page.evaluate(c => window.__pmdTestApi.useSquare(c), choice);
    const stalled = new Promise((_, reject) => setTimeout(() => reject(new Error('reenterScene did not settle in 60s')), 60000));
    await Promise.race([page.evaluate(() => window.__pmdTestApi.reenterScene()), stalled]);
    await page.waitForTimeout(5000); // COMMAND: sit out the square's fade-in and the v5 atlas mounting.
}

async function captureSquares(browser) {
    const { bootToHub } = require('@singularity/pmd-capture/automation');
    const context = await browser.newContext({ baseURL: BASE, viewport: { width: VIEW.w, height: VIEW.h } });
    const page = await context.newPage();
    const clicks = [];
    page.on('console', m => { if (m.text().includes('dev] click')) clicks.push(m.text()); });
    page.on('pageerror', e => console.warn('[pageerror]', e.message));
    await bootToHub(page, { params: { dev: '1' } });
    const hud = await page.addStyleTag({ content: 'body * { visibility: hidden !important; } canvas { visibility: visible !important; }' });
    for (const square of ['v5', 'shipped']) {
        await pinSquare(page, square);
        for (const [time, hour] of Object.entries(HOURS)) {
            await page.evaluate(h => window.__pmdLighting.setHour(h), hour);
            await frame(page, 472, 352, 1.5);
            await settle(page);
            await page.screenshot({ path: path.join(RECORDS, `square-${square}-${time}-full.png`) });
            await frame(page, SITE.x, SITE.y, SITE.zoom);
            await settle(page);
            await page.screenshot({ path: path.join(RECORDS, `square-${square}-${time}-site.png`) });
            log('captured', square, time);
        }
    }
    // The click logger: Dev tools → Maps → Collider markers, applied on the next map entry.
    // Measured 2026-12-14: with the markers on, re-entering the square in headless Chromium
    // (software GL) has lost the page ("Target page, context or browser has been closed"), so
    // this step is fenced: what it logged is kept, and its failure is written into the log.
    page.on('crash', () => clicks.push('(the page crashed)'));
    try {
        await hud.evaluate(node => node.remove());
        await page.keyboard.press('F3');
        const toggle = page.getByRole('checkbox', { name: /Collider markers/ });
        await toggle.first().check({ timeout: 15000 });
        await page.keyboard.press('Escape');
        await page.keyboard.press('Escape');
        await page.addStyleTag({ content: 'body * { visibility: hidden !important; } canvas { visibility: visible !important; }' });
        for (const square of ['v5', 'shipped']) {
            await pinSquare(page, square);
            await page.evaluate(() => window.__pmdLighting.setHour(13));
            await frame(page, SITE.x, SITE.y, SITE.zoom);
            await settle(page);
            await page.screenshot({ path: path.join(RECORDS, `square-${square}-markers.png`) });
            for (const [wx, wy] of CLICKS) {
                clicks.push(`${square}: aimed at (${wx},${wy})`);
                await page.mouse.click(VIEW.w / 2 + (wx - SITE.x) * SITE.zoom, VIEW.h / 2 + (wy - SITE.y) * SITE.zoom);
                await settle(page);
            }
        }
    } catch (error) {
        clicks.push(`(the click logger step stopped: ${String(error.message).split('\n')[0]})`);
    }
    fs.writeFileSync(path.join(RECORDS, 'click-log.txt'), clicks.join('\n') + '\n');
    log('click log', clicks.length, 'lines');
    await context.close();
}

/** The camp's look, bundled from the app's own source (three left to the page's import map). */
async function bundleLook() {
    const esbuild = require(require.resolve('esbuild', { paths: [require.resolve('@angular/build')] }));
    const contents = [
        "export { StageLightRig } from './src/app/shared/lib/three/stage-look';",
        "export { createStagePost } from './src/app/shared/lib/three/stage-post';",
        "export { campStageRows } from './src/app/features/home/view-3d/camp/camp-3d-look';",
        "export { CAMP_3D } from './src/app/features/home/config/camp-3d.config';",
        "export { CAMP_TIMES, campTimeBlend } from './src/app/features/home/view-3d/camp/camp-time-of-day';",
        "export { STAGE_SET_CAMERA } from './src/app/shared/config/stage-set-camera.config';",
    ].join('\n');
    const result = await esbuild.build({
        stdin: { contents, resolveDir: APP, loader: 'ts', sourcefile: 'guild-entrance-look.ts' },
        bundle: true,
        format: 'esm',
        write: false,
        platform: 'browser',
        target: 'es2022',
        external: ['three', 'three/*'],
        tsconfig: path.join(APP, 'tsconfig.app.json'),
        logLevel: 'warning',
    });
    return result.outputFiles[0].text;
}

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
</head><body style="margin:0;background:#000">
<script type="module">
import * as THREE from 'three';
import * as LOOK from '/look.js';
import { buildConcept, buildHallFlight, squareCamera, addContext, PX } from '/entrance-blockouts.mjs';

const { StageLightRig, createStagePost, campStageRows, CAMP_3D, CAMP_TIMES, campTimeBlend, STAGE_SET_CAMERA } = LOOK;

function renderer(w, h, opts = {}) {
    const r = new THREE.WebGLRenderer({ antialias: !!opts.antialias, alpha: true, preserveDrawingBuffer: true });
    r.setPixelRatio(1);
    r.setSize(w, h);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    return r;
}

/** The camp's rig at one time of day, its shadow box round \`target\` (world units). */
function light(scene, time, target, halfExtent) {
    const rig = new StageLightRig(scene, campStageRows(CAMP_3D.look.times), {
        order: CAMP_TIMES,
        initial: campTimeBlend(time),
        shadow: { ...CAMP_3D.look.shadow, halfExtent, near: 1, far: 120 },
    });
    rig.setShadowMap(2048);
    rig.follow(target, CAMP_3D.look.sunDistance);
    return rig;
}

/** Night: each lamp a point light; day: the lamps' glass unlit. */
function lamps(scene, built, time, scale = 1) {
    built.model.traverse(o => {
        if (o.material?.userData?.lamp || o.material?.emissiveIntensity > 0) {
            if (time !== 'night') o.material.emissiveIntensity = 0.12;
        }
    });
    if (time !== 'night') return;
    for (const l of built.lights) {
        const p = new THREE.PointLight(l.color, 0.5 * l.strength * scale, l.radius * PX * 1.8, 1.6);
        p.position.set(l.x, l.y, l.z);
        scene.add(p);
    }
}

/** How much of the camp's night light the square's night keeps (matched by eye to the 22:00 capture). */
const SQUARE_NIGHT_SHARE = 0.4;

function canvasOf(r) {
    return r.domElement.toDataURL('image/png');
}

function loadImage(src) {
    return new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = src; });
}

/** A concept through the painting's projection, 1 texel a painting px, over a transparent clear. */
function square(id, time, win) {
    const built = buildConcept(id);
    const scene = new THREE.Scene();
    scene.add(built.group);
    const w = win.x1 - win.x0, h = win.sy1 - win.sy0;
    const r = renderer(w, h);
    const rig = light(scene, time, new THREE.Vector3(648 * PX, 0, 520 * PX), 8);
    rig.applyTo(r);
    if (time === 'night') {
        // The square's night is the painting under its light map, darker than the camp's moonlit
        // floor: the rig's fill and moon at the share of the painted night's ambient.
        rig.fill.intensity *= SQUARE_NIGHT_SHARE;
        rig.key.intensity *= SQUARE_NIGHT_SHARE;
    }
    lamps(scene, built, time, 0.6);
    r.setClearColor(0x000000, 0);
    r.render(scene, squareCamera(win.x0, win.x1, win.sy0, win.sy1));
    const lights = built.lights.map(l => ({ x: l.x / PX, sy: (l.z - l.y) / PX, radius: l.radius, color: l.color, strength: l.strength }));
    const out = { png: canvasOf(r), lights };
    r.dispose();
    r.forceContextLoss();
    return out;
}

/** Lay a render over a capture: enlarged without smoothing, plus the lamps' glow at night. */
async function composite({ capture, render, win, site, view, time, lights, label }) {
    const base = await loadImage(capture);
    const c = document.createElement('canvas');
    c.width = base.width; c.height = base.height;
    const g = c.getContext('2d');
    g.drawImage(base, 0, 0);
    const toScreen = (x, sy) => [view.w / 2 + (x - site.x) * site.zoom, view.h / 2 + (sy - site.y) * site.zoom];
    if (render) {
        const img = await loadImage(render);
        g.imageSmoothingEnabled = false;
        const [sx, sy] = toScreen(win.x0, win.sy0);
        g.drawImage(img, sx, sy, (win.x1 - win.x0) * site.zoom, (win.sy1 - win.sy0) * site.zoom);
    }
    if (time === 'night') {
        g.globalCompositeOperation = 'lighter';
        for (const l of lights) {
            const [x, y] = toScreen(l.x, l.sy);
            const rad = l.radius * site.zoom * 0.75;
            const col = new THREE.Color(l.color);
            const rgb = [col.r, col.g, col.b].map(v => Math.round(v * 255)).join(',');
            const grad = g.createRadialGradient(x, y, 0, x, y, rad);
            grad.addColorStop(0, 'rgba(' + rgb + ',' + (0.32 * l.strength) + ')');
            grad.addColorStop(0.45, 'rgba(' + rgb + ',' + (0.12 * l.strength) + ')');
            grad.addColorStop(1, 'rgba(' + rgb + ',0)');
            g.fillStyle = grad;
            g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
        }
        g.globalCompositeOperation = 'source-over';
    }
    if (label) {
        const [x, y] = toScreen(label.x, label.y);
        g.font = 'bold ' + (12 * site.zoom * 0.75) + 'px sans-serif';
        g.textAlign = 'center';
        g.lineWidth = 8; g.strokeStyle = '#1a1208'; g.strokeText(label.text, x, y);
        g.fillStyle = '#ffd54f'; g.fillText(label.text, x, y);
    }
    return c.toDataURL('image/png');
}

/** The 3D model on its own ground, from the stage-set camera's pitch, through the camp's post chain. */
async function model(id, time, w, h) {
    const built = buildConcept(id);
    addContext(built, { x: built.stairFoot.x - 46, z: 546 });
    const scene = new THREE.Scene();
    scene.add(built.group);
    scene.background = new THREE.Color(CAMP_3D.look.times[time].horizon);
    const target = new THREE.Vector3(650 * PX, 0.4, 500 * PX);
    const r = renderer(w, h, { antialias: true });
    const rig = light(scene, time, target, 8);
    rig.applyTo(r);
    lamps(scene, built, time);
    const camera = new THREE.PerspectiveCamera(26, w / h, 0.1, 200);
    const pitch = STAGE_SET_CAMERA.pitch, az = -0.4, dist = 19;
    camera.position.set(target.x + dist * Math.sin(pitch) * Math.sin(az), target.y + dist * Math.cos(pitch), target.z + dist * Math.sin(pitch) * Math.cos(az));
    camera.lookAt(target);
    const glows = [];
    built.model.traverse(o => { if (o.material?.emissiveIntensity > 0.5) glows.push(o); });
    const post = await createStagePost(r, scene, camera, { numbers: CAMP_3D.post, hiddenFromAo: () => glows });
    if (post) {
        post.setSize(w, h, 1);
        post.setEffects({ ambientOcclusion: true, bloom: true });
        post.render(0);
    } else r.render(scene, camera);
    const png = canvasOf(r);
    post?.dispose();
    r.dispose();
    r.forceContextLoss();
    return png;
}

/** Standing on the hall's floor, looking up at the stairs' foot. */
async function eye(id, time, w, h) {
    const built = buildHallFlight(id);
    const scene = new THREE.Scene();
    scene.add(built.group);
    scene.background = new THREE.Color(0x1a1420);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 10), new THREE.MeshStandardMaterial({ color: 0x9cbf5a, roughness: 1, metalness: 0 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(331 * PX, -0.01, 210 * PX);
    floor.receiveShadow = true;
    scene.add(floor);
    const back = new THREE.Mesh(new THREE.BoxGeometry(14, 4, 0.4), new THREE.MeshStandardMaterial({ color: 0xb8683a, roughness: 1, metalness: 0 }));
    back.position.set(331 * PX, 2, 94 * PX);
    scene.add(back);
    for (const side of [-1, 1]) {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(5.6, 4, 0.4), new THREE.MeshStandardMaterial({ color: 0xc0703c, roughness: 1, metalness: 0 }));
        wall.position.set(331 * PX + side * 3.4, 2, 104 * PX);
        scene.add(wall);
    }
    const r = renderer(w, h, { antialias: true });
    const target = new THREE.Vector3(331 * PX, 1.4, 140 * PX);
    const rig = light(scene, time === 'night' ? 'night' : 'golden', target, 6);
    rig.key.intensity *= 0.35;
    rig.applyTo(r);
    lamps(scene, built, 'night', 1.3);
    const camera = new THREE.PerspectiveCamera(48, w / h, 0.05, 100);
    camera.position.set(331 * PX + 0.5, 0.75, 262 * PX);
    camera.lookAt(target);
    const glows = [];
    built.model.traverse(o => { if (o.material?.emissiveIntensity > 0.5) glows.push(o); });
    const post = await createStagePost(r, scene, camera, { numbers: CAMP_3D.post, hiddenFromAo: () => glows });
    if (post) {
        post.setSize(w, h, 1);
        post.setEffects({ ambientOcclusion: true, bloom: true });
        post.render(0);
    } else r.render(scene, camera);
    const png = canvasOf(r);
    post?.dispose();
    r.dispose();
    r.forceContextLoss();
    return png;
}

/** The stairs' foot over the hall's painting, in the painting's own projection, 3x. */
async function hall(id, hallUrl) {
    const built = buildHallFlight(id);
    const scene = new THREE.Scene();
    scene.add(built.group);
    const win = { x0: 290, x1: 372, sy0: 10, sy1: 200 };
    const r = renderer(win.x1 - win.x0, win.sy1 - win.sy0);
    const rig = light(scene, 'golden', new THREE.Vector3(331 * PX, 0, 150 * PX), 6);
    rig.key.intensity *= 0.5;
    rig.applyTo(r);
    lamps(scene, built, 'night', 0.8);
    r.setClearColor(0, 0);
    r.render(scene, squareCamera(win.x0, win.x1, win.sy0, win.sy1));
    const render = canvasOf(r);
    r.dispose();
    r.forceContextLoss();
    const hallImg = await loadImage(hallUrl);
    const zoom = 3;
    const site = { x: hallImg.width / 2, y: hallImg.height / 2, zoom };
    const view = { w: hallImg.width * zoom, h: hallImg.height * zoom };
    const c = document.createElement('canvas');
    c.width = view.w; c.height = view.h;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(hallImg, 0, 0, view.w, view.h);
    const capture = c.toDataURL('image/png');
    const lights = built.lights.map(l => ({ x: l.x / PX, sy: (l.z - l.y) / PX, radius: l.radius, color: l.color, strength: l.strength * 0.7 }));
    return composite({ capture, render, win, site, view, time: 'night', lights });
}

window.__entrance = { square, composite, model, eye, hall };
window.__ready = true;
</script></body></html>`;

function writeDataUrl(file, dataUrl) {
    fs.writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
    log('wrote', path.relative(process.cwd(), file));
}

/** A PNG data URL to JPEG through the page (the owned views are photos, not pixel art). */
async function asJpeg(page, dataUrl) {
    return page.evaluate(async src => {
        const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = src; });
        const c = document.createElement('canvas');
        c.width = img.width; c.height = img.height;
        c.getContext('2d').drawImage(img, 0, 0);
        return c.toDataURL('image/jpeg', 0.86);
    }, dataUrl);
}

async function renderConcepts(browser) {
    const look = await bundleLook();
    const context = await browser.newContext({ viewport: { width: 800, height: 600 } });
    const page = await context.newPage();
    page.on('pageerror', e => console.warn('[pageerror]', e.message));
    page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.warn('[page]', m.text()); });
    const origin = 'http://guild-entrance.local';
    await page.route(`${origin}/**`, async route => {
        const url = new URL(route.request().url());
        if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: PAGE });
        if (url.pathname === '/look.js') return route.fulfill({ contentType: 'text/javascript', body: look });
        if (url.pathname === '/entrance-blockouts.mjs') {
            return route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(__dirname, 'guild-entrance/entrance-blockouts.mjs')) });
        }
        if (url.pathname.startsWith('/three/')) {
            const file = path.join(APP, 'node_modules', url.pathname);
            return route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(file) });
        }
        if (url.pathname.startsWith('/records/')) {
            return route.fulfill({ contentType: 'image/png', body: fs.readFileSync(path.join(RECORDS, url.pathname.slice('/records/'.length))) });
        }
        if (url.pathname === '/hall.png') {
            const res = await fetch(`${CDN}/${HALL_IMAGE}`);
            return route.fulfill({ contentType: 'image/png', body: Buffer.from(await res.arrayBuffer()) });
        }
        return route.fulfill({ status: 404, body: '' });
    });
    await page.goto(`${origin}/`);
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
    const site = SITE;
    const view = VIEW;
    for (const id of ['A', 'B', 'C']) {
        for (const time of ['day', 'night']) {
            const { png, lights } = await page.evaluate(([i, t, w]) => window.__entrance.square(i, t, w), [id, time, WINDOW]);
            const out = await page.evaluate(
                o => window.__entrance.composite(o),
                { capture: `${origin}/records/square-v5-${time}-site.png`, render: png, win: WINDOW, site, view, time, lights },
            );
            writeDataUrl(path.join(RECORDS, `concept-${id}-v5-${time}.png`), out);
            const modelPng = await page.evaluate(([i, t]) => window.__entrance.model(i, t, 1280, 800), [id, time]);
            writeDataUrl(path.join(DOCS, `concept-${id}-model-${time}.jpg`), await asJpeg(page, modelPng));
        }
        const eyePng = await page.evaluate(i => window.__entrance.eye(i, 'night', 1280, 800), id);
        writeDataUrl(path.join(DOCS, `concept-${id}-hall-eye.jpg`), await asJpeg(page, eyePng));
        const hallPng = await page.evaluate(([i, u]) => window.__entrance.hall(i, u), [id, `${origin}/hall.png`]);
        writeDataUrl(path.join(RECORDS, `concept-${id}-hall.png`), hallPng);
    }
    // The shipped square: the entrance's prompt at the hole, and no new art.
    for (const time of ['day', 'night']) {
        const out = await page.evaluate(
            o => window.__entrance.composite(o),
            { capture: `${origin}/records/square-shipped-${time}-site.png`, render: null, win: WINDOW, site, view, time: 'day', lights: [], label: { x: 648, y: 438, text: "The Lampkeepers' Guild" } },
        );
        writeDataUrl(path.join(RECORDS, `fallback-5327-${time}.png`), out);
    }
    await context.close();
}

(async () => {
    fs.mkdirSync(RECORDS, { recursive: true });
    fs.mkdirSync(DOCS, { recursive: true });
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    if (!flags.has('--skip-square')) await captureSquares(browser);
    await renderConcepts(browser);
    await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
