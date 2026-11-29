/**
 * The furniture facing audit's contact sheet (owner playtest 2026-11-29:
 * the rocking horse faced right in 3D and up in 2D at the same rotation).
 * One row an item, one column a rotation; each cell is the item's 3D model
 * seen straight down (the camera's side at the bottom) and from the room's
 * camera side, beside the 2D picture the room draws at that rotation. The
 * arrow under the top-down model is the way the audit says the model faces
 * (`furniture-facing.ts`): the eye check is that the model's front, the
 * arrow and the 2D picture agree. Evidence only: nothing is asserted.
 *
 * The model is the desktop file off the CDN, turned as `home3dStandModel`
 * turns it (its fit row's yaw, then the heading). The 2D picture is the
 * sheet frame `propDrawBox` draws (mirrored where it mirrors); a box view,
 * whose turned top is composed at run time, is captioned instead.
 *
 * Runs in a page on a BUILT app's origin (the e2e configuration), for the
 * Draco decoder and the Basis transcoder it serves; three itself is this
 * app's `node_modules/three`, routed in.
 *
 *   pnpm run audit:furniture-facing -- --sheet /tmp/facing-sheet.json <id...>
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-furniture-facing-sheet.cjs http://localhost:4201 /tmp/facing-sheet.json [out.png]
 *
 * Writes `out.png` (default `records/review/furniture-facing/contact-sheet.png`).
 */
const fs = require('node:fs');
const path = require('node:path');
const { recordsDir } = require('./lib/records-dir.cjs');
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4201';
const SHEET = JSON.parse(fs.readFileSync(path.resolve(process.argv[3] || '/tmp/facing-sheet.json'), 'utf8'));
const OUT = path.resolve(process.argv[4] || path.join(recordsDir('review', 'furniture-facing'), 'contact-sheet.png'));
const CDN = 'https://assets.tahatime.com';
const THREE_DIR = path.resolve(__dirname, '../node_modules/three');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(__dirname, '../src/testing/fixtures/objects-manifest.json'), 'utf8'));
const CELL = 128;

const log = (...args) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...args);

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<script type="importmap">{"imports":{"three":"/__facing/three/build/three.module.js","three/addons/":"/__facing/three/examples/jsm/"}}</script>
</head><body style="margin:0">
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
const WAY = { S: [0, 1], N: [0, -1], E: [1, 0], W: [-1, 0] };
function shoot(root, yaw, way, pitch) {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x2b2d38);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x50505a, 1.8));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(2, 6, 4);
    scene.add(sun);
    const turn = new THREE.Group();
    turn.rotation.y = yaw;
    const model = root.clone(true);
    turn.add(model);
    scene.add(turn);
    turn.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(turn);
    const c = box.getCenter(new THREE.Vector3());
    turn.position.set(-c.x, -box.min.y, -c.z);
    turn.updateMatrixWorld(true);
    const size = box.getSize(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z) * 0.62 + 0.05;
    if (way && WAY[way]) {
        const [dx, dz] = WAY[way];
        const arrow = new THREE.ArrowHelper(new THREE.Vector3(dx, 0, dz), new THREE.Vector3(0, 0.001, 0), r * 0.95, 0xff4040, r * 0.3, r * 0.22);
        scene.add(arrow);
    }
    const camera = new THREE.OrthographicCamera(-r, r, r, -r, 0.01, 100);
    const dir = new THREE.Vector3(0, Math.sin(pitch), Math.cos(pitch));
    const target = new THREE.Vector3(0, pitch > 1.5 ? 0 : size.y / 2, 0);
    camera.position.copy(target).addScaledVector(dir, 30);
    // Straight down, the camera's side (+Z) at the bottom of the picture.
    if (pitch > 1.5) camera.up.set(0, 0, -1);
    camera.lookAt(target);
    renderer.render(scene, camera);
    model.traverse(o => { if (o.isMesh) o.geometry = null; });
    return renderer.domElement.toDataURL('image/png');
}
window.__done = 0;
window.__shots = [];
window.__start = async rows => {
    for (const row of rows) {
        let root = null, error = null;
        try { root = (await gltf.loadAsync('${CDN}/' + row.file)).scene; } catch (e) { error = String(e); }
        const cells = row.rots.map(rot => root ? {
            top: shoot(root, rot.yaw, rot.model === 'any' ? null : rot.model, Math.PI / 2),
            side: shoot(root, rot.yaw, null, THREE.MathUtils.degToRad(30)),
        } : { top: '', side: '' });
        window.__shots.push({ id: row.id, cells, error });
        window.__done++;
    }
};
</script></body></html>`;

/** The 2D picture of one rotation as a CSS-cropped, pixelated, maybe mirrored image. */
function picture(art) {
    if (!art) return '<div style="width:96px;height:96px;display:flex;align-items:center;justify-content:center;color:#aaa;font-size:11px;text-align:center">box view<br>(top turned)</div>';
    const sheet = MANIFEST.sheets.find(s => s.key === art.sheet);
    if (!sheet) return `<div style="color:#f66">no sheet ${art.sheet}</div>`;
    const scale = 96 / Math.max(sheet.frame_width, sheet.frame_height);
    const w = sheet.frame_width * scale, h = sheet.frame_height * scale;
    return `<div style="width:96px;height:96px;display:flex;align-items:flex-end;justify-content:center"><div style="width:${w}px;height:${h}px;`
        + `background:url(${CDN}/objects/${sheet.image}) -${art.frame * sheet.frame_width * scale}px 0/${sheet.width * scale}px ${sheet.height * scale}px no-repeat;`
        + `image-rendering:pixelated;${art.flipX ? 'transform:scaleX(-1);' : ''}"></div></div>`;
}

(async () => {
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const page = await browser.newPage({ baseURL: BASE, viewport: { width: 400, height: 300 } });
    page.on('pageerror', error => log('pageerror', error.message));
    await page.route('**/__facing/index.html', route => route.fulfill({ body: PAGE, contentType: 'text/html' }));
    await page.route('**/__facing/three/**', route => {
        const rel = new URL(route.request().url()).pathname.replace('/__facing/three/', '');
        route.fulfill({ path: path.join(THREE_DIR, rel), contentType: 'text/javascript' });
    });
    await page.goto('/__facing/index.html');
    await page.waitForFunction(() => typeof window.__start === 'function', undefined, { timeout: 60_000 });
    const rows = SHEET.rows;
    const run = page.evaluate(r => window.__start(r), rows);
    await page.waitForFunction(n => window.__done >= n, rows.length, { timeout: 600_000, polling: 500 });
    await run;
    const shots = await page.evaluate(() => window.__shots);
    for (const shot of shots) if (shot.error) log(`${shot.id}: ${shot.error}`);
    const byId = new Map(shots.map(shot => [shot.id, shot]));
    const cols = Math.max(...rows.map(row => row.rots.length));
    const cellHtml = (row, rot, shot) => `<td style="padding:4px 6px;vertical-align:top;border-left:1px solid #333">
<div style="display:flex;gap:2px;align-items:flex-end"><img src="${shot.top}" width="${CELL}" height="${CELL}"><img src="${shot.side}" width="${CELL}" height="${CELL}">${picture(rot.art)}</div>
<div style="font-size:11px;color:#ccc">rot ${rot.rot}: 3D ${rot.model} · 2D ${rot.drawn ?? rot.picture}${rot.verdict === 'match' ? '' : ` · ${rot.verdict}`}</div></td>`;
    const html = `<html><body style="margin:0;background:#16161d;color:#eee;font:12px/1.35 sans-serif">
<div style="padding:6px 8px;font-size:14px">Furniture facing, the items this change touched. Each cell: the 3D model straight down (camera side at the bottom; red arrow: the way the data says it faces), the model from the room's camera side, then the 2D picture at that rotation.</div>
<table style="border-collapse:collapse">${rows.map(row => `<tr style="border-top:1px solid #333"><td style="padding:4px 8px;vertical-align:top;width:120px"><b>${row.id}</b><br><span style="color:#aaa">file front ${row.front}</span></td>${row.rots.map((rot, i) => cellHtml(row, rot, byId.get(row.id).cells[i])).join('')}${'<td></td>'.repeat(cols - row.rots.length)}</tr>`).join('')}</table></body></html>`;
    const sheetPage = await browser.newPage({ viewport: { width: 160 + cols * (CELL * 2 + 110), height: 600 } });
    await sheetPage.setContent(html, { waitUntil: 'networkidle' });
    await sheetPage.screenshot({ path: OUT, fullPage: true });
    log('wrote', OUT);
    await browser.close();
})().catch(error => { console.error(error); process.exit(1); });
