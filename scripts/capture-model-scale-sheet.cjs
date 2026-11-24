/**
 * The scale standard's review sheet (part of #4859; the standard is
 * `docs/design/80-3d-scale-standard.md`, the numbers
 * `docs/review/3d-look/scale/README.md`): every 3D model the camp and the
 * room draw, at the size its view stands it, between a Pikachu (the leader,
 * the ruler) and a Dragonite (the tall Pokémon), outliers first. Evidence
 * only: nothing is asserted.
 *
 * Each cell is the model's desktop file off the CDN, turned by its fit row's
 * yaw and scaled on each axis to its audited drawn box
 * (`pnpm run audit:model-scale -- --sheet`, which `model-scale.spec.ts`
 * holds to each view's own stand), on a ground with a one-cell grid. The two
 * Pokémon are their Idle sheets' first down frame as billboards at one texel
 * to `HOME_3D.worldPerTexel` (1/32 world unit), as both views draw a sprite,
 * their opaque feet on the ground (`sprite-pose-bodies.json`). The green
 * band behind the model is its class's height band; the line in it is the
 * class's target. The camera is orthographic and fixed (pitch 15°, turned
 * 25°), so every cell measures alike. No material grade is applied: the
 * sheet is about size, not color.
 *
 * Runs in a page on a BUILT app's origin (the e2e configuration), for the
 * Draco decoder and the Basis transcoder it serves; three itself is this
 * app's `node_modules/three`, routed in.
 *
 *   pnpm run audit:model-scale -- --sheet /tmp/model-scale-sheet.json
 *   node ../../scripts/fleet-e2e-bundle.mjs pmd-online && pnpm run e2e:serve &
 *   node scripts/capture-model-scale-sheet.cjs http://localhost:4201 /tmp/model-scale-sheet.json [outDir]
 *
 * Writes `<outDir>/sheet-NN.jpg` (default `docs/review/3d-look/scale`), 24
 * cells each, 6 × 4, in the sheet file's order (outliers first).
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(path.resolve(__dirname, '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'));

const BASE = process.argv[2] || 'http://localhost:4201';
const SHEET = JSON.parse(fs.readFileSync(path.resolve(process.argv[3] || '/tmp/model-scale-sheet.json'), 'utf8'));
const OUT = path.resolve(process.argv[4] || path.join(__dirname, '../docs/review/3d-look/scale'));
const CDN = 'https://assets.tahatime.com';
const THREE_DIR = path.resolve(__dirname, '../node_modules/three');
const BODIES = JSON.parse(fs.readFileSync(path.join(__dirname, '../src/testing/fixtures/sprite-pose-bodies.json'), 'utf8')).sprites;
const PER_SHEET = 24;
const COLS = 6;
const CELL = 300;
const WORLD_PER_TEXEL = 0.5 / 16;

const log = (...args) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...args);

/** A sprite's Idle frame size, off its AnimData.xml. */
async function idleFrame(dex) {
    const xml = await (await fetch(`${CDN}/sprites/${dex}/0000/AnimData.xml`)).text();
    const anim = xml.split('<Anim>').find(block => /<Name>Idle<\/Name>/.test(block));
    const w = Number(anim.match(/<FrameWidth>(\d+)<\/FrameWidth>/)[1]);
    const h = Number(anim.match(/<FrameHeight>(\d+)<\/FrameHeight>/)[1]);
    return { url: `${CDN}/sprites/${dex}/0000/Idle-Anim.png`, w, h, down: BODIES[dex].idleDown.down };
}

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<script type="importmap">{"imports":{"three":"/__scale-sheet/three/build/three.module.js","three/addons/":"/__scale-sheet/three/examples/jsm/"}}</script>
</head><body style="margin:0;background:#20202a">
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(${CELL}, ${CELL});
renderer.setPixelRatio(1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
const gltf = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('/draco/'));
gltf.setKTX2Loader(new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer));
const texLoader = new THREE.TextureLoader();
texLoader.setCrossOrigin('anonymous');
async function spriteCard(frame) {
    const tex = await texLoader.loadAsync(frame.url);
    tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; tex.colorSpace = THREE.SRGBColorSpace;
    const img = tex.image;
    // The first column of the first (down-facing) row.
    tex.repeat.set(frame.w / img.width, frame.h / img.height);
    tex.offset.set(0, 1 - frame.h / img.height);
    const w = frame.w * ${WORLD_PER_TEXEL}, h = frame.h * ${WORLD_PER_TEXEL};
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.5 }));
    // The opaque feet (\`down\` texels under the frame's middle) on the ground.
    mesh.userData.lift = frame.down * ${WORLD_PER_TEXEL};
    mesh.userData.w = w;
    return mesh;
}
window.__sheet = { done: 0, cells: [] };
window.__start = async (sheet, frames) => {
    const pika = await spriteCard(frames.leader);
    const tall = await spriteCard(frames.tall);
    const pitch = THREE.MathUtils.degToRad(15), turn = THREE.MathUtils.degToRad(25);
    for (const cell of sheet.cells) {
        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0x2b2d38);
        scene.add(new THREE.HemisphereLight(0xffffff, 0x50505a, 1.6));
        const sun = new THREE.DirectionalLight(0xffffff, 1.6);
        sun.position.set(3, 6, 4);
        scene.add(sun);
        let error = null;
        const holder = new THREE.Group();
        try {
            const root = (await gltf.loadAsync('${CDN}/' + cell.file)).scene;
            const yaw = new THREE.Group();
            yaw.rotation.y = cell.sheet.yaw;
            yaw.add(root);
            holder.add(yaw);
            holder.scale.set(cell.sheet.sx, cell.sheet.sy, cell.sheet.sz);
        } catch (e) { error = String(e); }
        scene.add(holder);
        holder.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(holder);
        if (!box.isEmpty()) {
            const c = box.getCenter(new THREE.Vector3());
            holder.position.set(-c.x, -box.min.y, -c.z);
        }
        const w = cell.drawn.w, d = cell.drawn.d, h = cell.drawn.h;
        const gap = 0.2;
        const left = pika.clone(), right = tall.clone();
        left.position.set(-(w / 2 + gap + pika.userData.w / 2), 0, d / 2 + 0.05);
        right.position.set(w / 2 + gap + tall.userData.w / 2, 0, d / 2 + 0.05);
        for (const card of [left, right]) { card.position.y = card.userData.lift; card.rotation.y = turn; scene.add(card); }
        // The class's band and target, behind the model.
        const span = Math.max(w, 0.5) + 0.3;
        const bandLo = cell.band.min * ${SHEET.leader.world}, bandHi = Math.min(cell.band.max, 6) * ${SHEET.leader.world};
        const band = new THREE.Mesh(new THREE.PlaneGeometry(span, Math.max(bandHi - bandLo, 0.001)), new THREE.MeshBasicMaterial({ color: 0x4caf50, transparent: true, opacity: 0.22, depthWrite: false }));
        band.position.set(0, (bandLo + bandHi) / 2, -d / 2 - 0.02);
        scene.add(band);
        // The ground, a cell grid on it.
        const extent = Math.max(w + pika.userData.w + tall.userData.w + 2 * gap + 0.6, d + 0.6, 2);
        const ground = new THREE.Mesh(new THREE.PlaneGeometry(extent, Math.max(d + 1, 1.5)), new THREE.MeshLambertMaterial({ color: 0x6d6f62 }));
        ground.rotation.x = -Math.PI / 2;
        ground.position.y = -0.001;
        scene.add(ground);
        const grid = new THREE.GridHelper(Math.ceil(extent / 0.5) * 0.5, Math.ceil(extent / 0.5), 0x8a8c80, 0x8a8c80);
        grid.position.y = 0.001;
        scene.add(grid);
        // A fixed orthographic camera, framed on everything standing.
        const all = new THREE.Box3().setFromObject(holder);
        all.expandByObject(left); all.expandByObject(right); all.expandByObject(band);
        const centre = all.getCenter(new THREE.Vector3());
        const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 100);
        const dir = new THREE.Vector3(Math.sin(turn) * Math.cos(pitch), Math.sin(pitch), Math.cos(turn) * Math.cos(pitch));
        camera.position.copy(centre).addScaledVector(dir, 30);
        camera.lookAt(centre);
        camera.updateMatrixWorld(true);
        const inv = camera.matrixWorldInverse;
        let r = 0;
        for (const x of [all.min.x, all.max.x]) for (const y of [all.min.y, all.max.y]) for (const z of [all.min.z, all.max.z]) {
            const p = new THREE.Vector3(x, y, z).applyMatrix4(inv);
            r = Math.max(r, Math.abs(p.x), Math.abs(p.y));
        }
        r *= 1.08;
        Object.assign(camera, { left: -r, right: r, top: r, bottom: -r });
        camera.updateProjectionMatrix();
        renderer.render(scene, camera);
        window.__sheet.cells.push({ key: cell.key, png: renderer.domElement.toDataURL('image/png'), error });
        holder.traverse(o => { o.geometry?.dispose?.(); });
        window.__sheet.done++;
    }
};
</script></body></html>`;

function caption(cell) {
    const out = cell.misses.length ? (cell.exception ? 'excused' : 'OUT') : 'in band';
    const color = cell.misses.length ? (cell.exception ? '#e0b040' : '#ff6060') : '#8fd18f';
    return `<b>${cell.key}</b>${cell.modelId !== cell.key ? ` <span style="color:#aaa">${cell.modelId}</span>` : ''}<br>` +
        `${cell.cls} · ${cell.views.join('/')} · <b>${cell.toLeader.toFixed(2)} L</b> (band ${cell.band.min.toFixed(2)}–${cell.band.max.toFixed(2)})<br>` +
        `<span style="color:${color}">${out}</span> · ${cell.drawn.w.toFixed(2)} × ${cell.drawn.d.toFixed(2)} × ${cell.drawn.h.toFixed(2)} w`;
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const frames = { leader: await idleFrame(SHEET.leader.dex), tall: await idleFrame(SHEET.tall.dex) };
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const page = await browser.newPage({ baseURL: BASE, viewport: { width: 800, height: 600 } });
    page.on('pageerror', error => log('pageerror', error.message));
    await page.route('**/__scale-sheet/index.html', route => route.fulfill({ body: PAGE, contentType: 'text/html' }));
    await page.route('**/__scale-sheet/three/**', route => {
        const rel = new URL(route.request().url()).pathname.replace('/__scale-sheet/three/', '');
        route.fulfill({ path: path.join(THREE_DIR, rel), contentType: 'text/javascript' });
    });
    await page.goto('/__scale-sheet/index.html');
    await page.waitForFunction(() => typeof window.__start === 'function', undefined, { timeout: 60_000 });
    const total = SHEET.cells.length;
    const run = page.evaluate(({ sheet, frames }) => window.__start(sheet, frames), { sheet: SHEET, frames });
    let last = -1;
    for (;;) {
        const done = await page.evaluate(() => window.__sheet.done);
        if (done !== last && done % 20 === 0) log(`${done} / ${total}`);
        last = done;
        if (done >= total) break;
        await page.waitForFunction(n => window.__sheet.done > n, done, { timeout: 300_000 });
    }
    await run;
    const shots = await page.evaluate(() => window.__sheet.cells);
    const byKey = new Map(shots.map(shot => [shot.key, shot]));
    for (const shot of shots) if (shot.error) log(`${shot.key}: ${shot.error}`);
    const sheetPage = await browser.newPage({ viewport: { width: COLS * (CELL + 8) + 8, height: 600 } });
    for (let s = 0; s * PER_SHEET < total; s++) {
        const chunk = SHEET.cells.slice(s * PER_SHEET, (s + 1) * PER_SHEET);
        const html = `<html><body style="margin:0;background:#16161d;color:#eee;font:12px/1.35 sans-serif">
<div style="padding:6px 8px;font-size:14px">Scale review ${s + 1} of ${Math.ceil(total / PER_SHEET)}: each model as its view stands it, between Pikachu (1 L, ${SHEET.leader.world.toFixed(3)} world) and ${SHEET.tall.name} (${(SHEET.tall.world / SHEET.leader.world).toFixed(2)} L). Green: the class's height band. Grid: one cell (0.5 world). Outliers first.</div>
<div style="display:grid;grid-template-columns:repeat(${COLS}, ${CELL}px);gap:8px;padding:0 8px 8px">${chunk.map(cell => `
<div style="background:#22232c"><img src="${byKey.get(cell.key)?.png ?? ''}" width="${CELL}" height="${CELL}" style="display:block"><div style="padding:4px 6px;height:52px;overflow:hidden">${caption(cell)}</div></div>`).join('')}</div></body></html>`;
        await sheetPage.setContent(html, { waitUntil: 'load' });
        const file = path.join(OUT, `sheet-${String(s + 1).padStart(2, '0')}.jpg`);
        await sheetPage.screenshot({ path: file, fullPage: true, type: 'jpeg', quality: 80 });
        log('wrote', file);
    }
    await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
