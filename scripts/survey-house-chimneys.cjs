/**
 * Look for chimneys on the camp's house models (the chimney smoke ticket,
 * 2026-11-25; the table is `src/app/features/home/config/camp-house-chimneys.config.ts`,
 * the findings `docs/handoffs/camp-3d-look/chimneys.md`). Evidence only:
 * nothing is asserted and nothing is written into the app.
 *
 * No export marks a chimney, so a person looks. For every model a camp
 * house can stand as (`house_<id>` over `HOUSES`, read here from the
 * registry's source by name), or the ids given, it fetches the tier's GLB
 * off the CDN (a fresh `?v=`), renders it in Chromium with this app's
 * three.js from five sides (front, right, left, back, top; orthographic,
 * the file's unit cube framed, a one-tenth grid on its floor) and writes
 * `<outDir>/<id>-<n>.png`.
 *
 * `--top=<id>` instead reads that model's vertices (every tier) and prints
 * its highest band: the middle of the top-most rim and the radius profile
 * under it, which is how a flue's top is read once the pictures found one.
 * The numbers are in the model's own units (the GLB scene's frame), what
 * `CAMP_HOUSE_CHIMNEYS` stores.
 *
 *   node scripts/survey-house-chimneys.cjs /tmp/chimneys [house_tent_phanpy ...] [--tier=desktop]
 *   node scripts/survey-house-chimneys.cjs --top=house_tent_phanpy
 */
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const APP = path.resolve(__dirname, '..');
const CDN = 'https://assets.tahatime.com';
const THREE_DIR = path.join(APP, 'node_modules/three');
const TIERS = ['phone', 'desktop', 'high'];
const VIEWS = [[0, 30], [90, 20], [270, 20], [180, 30], [0, 90]];

const argv = process.argv.slice(2);
const option = name => argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const positional = argv.filter(a => !a.startsWith('--'));

/** Every camp house's model id: `house_<id>` for the plain tent, the plain house, the dome, the hut, each starter tent and each hero house. */
function houseModelIds() {
    const source = fs.readFileSync(path.join(APP, 'src/app/shared/config/model-registry.ts'), 'utf8');
    return [...source.matchAll(/^ {4}'(house_(?:tent|house|dome|hut|tent_[a-z]+|h1s\d\d))':/gm)].map(match => match[1]);
}

async function glb(id, tier) {
    const response = await fetch(`${CDN}/models/${id}.${tier}.glb?v=${Date.now().toString(36)}`);
    if (!response.ok) throw new Error(`${id}.${tier}.glb: HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
}

/** Every vertex of a GLB, in its scene's frame (node transforms applied: translation, rotation, scale). */
function vertices(bytes) {
    const jsonLength = bytes.readUInt32LE(12);
    const gltf = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString());
    const bin = 20 + jsonLength + 8;
    const out = [];
    const apply = (node, p) => {
        let [x, y, z] = p;
        const [sx, sy, sz] = node.scale ?? [1, 1, 1];
        x *= sx; y *= sy; z *= sz;
        const [qx, qy, qz, qw] = node.rotation ?? [0, 0, 0, 1];
        const ix = qw * x + qy * z - qz * y, iy = qw * y + qz * x - qx * z, iz = qw * z + qx * y - qy * x, iw = -qx * x - qy * y - qz * z;
        x = ix * qw + iw * -qx + iy * -qz - iz * -qy;
        y = iy * qw + iw * -qy + iz * -qx - ix * -qz;
        z = iz * qw + iw * -qz + ix * -qy - iy * -qx;
        const [tx, ty, tz] = node.translation ?? [0, 0, 0];
        return [x + tx, y + ty, z + tz];
    };
    const visit = (index, chain) => {
        const node = gltf.nodes[index];
        if (node.matrix) throw new Error('a node with a matrix: extend vertices()');
        const nodes = [node, ...chain];
        if (node.mesh !== undefined) {
            for (const primitive of gltf.meshes[node.mesh].primitives) {
                const accessor = gltf.accessors[primitive.attributes.POSITION];
                const view = gltf.bufferViews[accessor.bufferView];
                const start = bin + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
                const stride = view.byteStride ?? 12;
                for (let i = 0; i < accessor.count; i++) {
                    let p = [0, 4, 8].map(o => bytes.readFloatLE(start + i * stride + o));
                    for (const n of nodes) p = apply(n, p);
                    out.push(p);
                }
            }
        }
        for (const child of node.children ?? []) visit(child, nodes);
    };
    for (const root of gltf.scenes[gltf.scene ?? 0].nodes) visit(root, []);
    return out;
}

async function top(id) {
    for (const tier of TIERS) {
        const points = vertices(await glb(id, tier));
        const maxY = Math.max(...points.map(p => p[1]));
        const band = points.filter(p => p[1] > maxY - 0.012);
        const span = axis => [Math.min(...band.map(p => p[axis])), Math.max(...band.map(p => p[axis]))];
        const [x0, x1] = span(0);
        const [z0, z1] = span(2);
        const cx = (x0 + x1) / 2;
        const cz = (z0 + z1) / 2;
        console.log(`${id}.${tier}: ${points.length} vertices, top band ${band.length} at y ${maxY.toFixed(3)}, middle x ${cx.toFixed(3)} z ${cz.toFixed(3)}`);
        for (let y = maxY; y > maxY - 0.12; y -= 0.01) {
            const ring = points.filter(p => p[1] <= y && p[1] > y - 0.01 && Math.hypot(p[0] - cx, p[2] - cz) < 0.12);
            if (!ring.length) continue;
            const radii = ring.map(p => Math.hypot(p[0] - cx, p[2] - cz));
            console.log(`  y ${y.toFixed(3)}: ${ring.length} vertices, radius ${Math.min(...radii).toFixed(3)} to ${Math.max(...radii).toFixed(3)}`);
        }
    }
}

const PAGE = `<!doctype html><html><head><script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script></head><body style="margin:0">
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(512, 512);
document.body.appendChild(renderer.domElement);
window.shoot = async (id, views) => {
    const gltf = await new GLTFLoader().loadAsync('/glb/' + id);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x8899aa);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2.5));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(1, 2, 3);
    scene.add(sun, gltf.scene);
    const grid = new THREE.GridHelper(1, 10, 0xff0000, 0x333333);
    grid.position.y = -0.5;
    scene.add(grid, new THREE.AxesHelper(0.6));
    return views.map(([azimuth, elevation]) => {
        const camera = new THREE.OrthographicCamera(-0.62, 0.62, 0.62, -0.62, 0.01, 10);
        const a = azimuth * Math.PI / 180, e = elevation * Math.PI / 180;
        camera.position.set(Math.sin(a) * Math.cos(e) * 3, Math.sin(e) * 3, Math.cos(a) * Math.cos(e) * 3);
        if (elevation === 90) camera.up.set(0, 0, -1);
        camera.lookAt(0, 0, 0);
        renderer.render(scene, camera);
        return renderer.domElement.toDataURL('image/png');
    });
};
window.ready = true;
</script></body></html>`;

async function shoot(outDir, ids, tier) {
    const { chromium } = require(path.resolve(APP, '../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'));
    const files = new Map();
    const server = http.createServer((req, res) => {
        const url = decodeURIComponent(req.url.split('?')[0]);
        if (url === '/') {
            res.setHeader('content-type', 'text/html');
            return res.end(PAGE);
        }
        if (url.startsWith('/glb/') && files.has(url.slice(5))) return res.end(files.get(url.slice(5)));
        const file = url.startsWith('/three/') ? path.join(THREE_DIR, url.slice(7)) : null;
        if (!file || !file.startsWith(THREE_DIR) || !fs.existsSync(file)) {
            res.statusCode = 404;
            return res.end();
        }
        res.setHeader('content-type', 'text/javascript');
        fs.createReadStream(file).pipe(res);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    try {
        const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
        await page.goto(`http://127.0.0.1:${server.address().port}/`);
        await page.waitForFunction(() => window.ready);
        fs.mkdirSync(outDir, { recursive: true });
        for (const id of ids) {
            files.set(id, await glb(id, tier));
            const shots = await page.evaluate(([file, views]) => window.shoot(file, views), [id, VIEWS]);
            shots.forEach((shot, n) => fs.writeFileSync(path.join(outDir, `${id}-${n}.png`), Buffer.from(shot.split(',')[1], 'base64')));
            console.log(`${id}: ${shots.length} views`);
        }
    } finally {
        await browser.close();
        server.close();
    }
}

async function main() {
    const topId = option('top');
    if (topId) return top(topId);
    const [outDir, ...ids] = positional;
    if (!outDir) throw new Error('usage: survey-house-chimneys.cjs <outDir> [ids...] [--tier=desktop] | --top=<id>');
    await shoot(path.resolve(outDir), ids.length ? ids : houseModelIds(), option('tier') ?? 'desktop');
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
