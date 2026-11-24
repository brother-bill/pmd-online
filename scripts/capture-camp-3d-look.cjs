/**
 * The 3D camps' look review (#4818, owner 2026-11-23): the same shots of
 * every camp, before and after each look ticket, so the owner compares
 * pictures and not descriptions. Evidence only: nothing is asserted and
 * nothing the game draws changes. The review's index is
 * `docs/handoffs/camp-3d-look/README.md`.
 *
 * Boots a BUILT app with the High video preset (`pmd:graphics`) and the camp
 * renderer in 3D (`pmd:camp-renderer-v2`), with reduced motion so the frames
 * repeat exactly. Per terrain it picks the camp (`pickTerrain`), opens the
 * plot (a new player's yard: no tier, no pieces), waits for the camp to
 * draw, the house model to stand, the lawn to grow and the wild flowers to
 * settle, hides the HUD chrome, then shoots the camera's start distance at
 * day and at golden hour (`camp3d.setTimeOfDay`). `--far` adds both times
 * again at the farthest zoom, reached by mouse-wheel steps until the
 * camera's distance stops growing.
 *
 *   node ../../scripts/fleet-e2e-bundle.mjs pmd-online   # or: pnpm run e2e:build
 *   pnpm run e2e:serve &                                  # http://localhost:4201
 *   node scripts/capture-camp-3d-look.cjs http://localhost:4201 <outDir> [terrain...] [--gpu] [--far]
 *
 * Terrains default to all seven (forest cliff cavestop snow canyon spring
 * garden); one boot serves them all, and a run can be split by terrain to
 * keep each call short. `--gpu` drops the SwiftShader flags for an operator
 * on a real GPU (run headed or with a GPU-backed headless Chromium).
 *
 * Writes `<outDir>/camp-3d-<terrain>-<day|golden>-<start|far>.jpg`
 * (1920x1080, JPEG quality 90) and prints each shot's counts (grass, wild
 * flowers, foliage) beside its file, plus `<outDir>/counts.json`, merged
 * with what an earlier run left there.
 */
const fs = require('node:fs');
const path = require('node:path');
const APP = path.resolve(__dirname, '..');
const { chromium } = require(path.resolve(APP, '../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'));
const auto = require(path.resolve(APP, '../../libs/pmd-capture/dist/automation/index.js'));

const ALL_TERRAINS = ['forest', 'cliff', 'cavestop', 'snow', 'canyon', 'spring', 'garden'];
const TIMES = ['day', 'golden'];
const SWIFTSHADER = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

const argv = process.argv.slice(2);
const flags = new Set(argv.filter(a => a.startsWith('--')));
const positional = argv.filter(a => !a.startsWith('--'));
const BASE = positional[0] || 'http://localhost:4201';
const OUT = path.resolve(positional[1] || '.');
const TERRAINS = positional.length > 2 ? positional.slice(2) : ALL_TERRAINS;
const GPU = flags.has('--gpu');
const FAR = flags.has('--far');
for (const flag of flags) if (flag !== '--gpu' && flag !== '--far') throw new Error(`unknown flag ${flag}`);
for (const t of TERRAINS) if (!ALL_TERRAINS.includes(t)) throw new Error(`unknown terrain ${t} (one of ${ALL_TERRAINS.join(', ')})`);

/** The video preset a player with a GPU gets from Auto, and the camp in 3D. */
const INIT = `try {
    localStorage.setItem('pmd:graphics', JSON.stringify({ v: 1, mode: 'high' }));
    localStorage.setItem('pmd:camp-renderer-v2', '3d');
} catch {}`;

/** The chrome over the camp's canvas: the walk host's buttons, the view's chips and notices, the HUD, chat and banners. */
const HIDE_CHROME = [
    'app-camp-3d-walk-host > *:not(app-camp-3d-view)',
    'app-camp-3d-view .stage-corner, app-camp-3d-view .sign-chip, app-camp-3d-view .name-chip',
    'app-camp-3d-view .prompt-chip, app-camp-3d-view .graphics-notice, app-camp-3d-view .chat-chip',
    'app-toast-host, app-hud-dock, app-chat-widget, app-connection-banner, lib-connection-health-banner',
    '.overlay-wrapper, .cdk-overlay-container',
].join(', ') + ' { visibility: hidden !important; }';

const LONG = 300_000;
/** How long a camp other than the Snow waits for its first wild flower before shooting without. */
const FLOWER_WAIT = 120_000;
/** Drawn frames after the light is pinned, before the shot. */
const SHOT_FRAMES = 4;
/** A pace that holds the camp still for the length of a shot (one frame per ~16 minutes). */
const HOLD_FPS = 0.001;
const log = (...parts) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...parts);

const frames = page => page.evaluate(() => window.__pmdTestApi.camp3d?.state()?.frames ?? 0);
/** `count` more frames drawn by the camp. */
async function drawn(page, count) {
    const from = await frames(page);
    await page.waitForFunction(([n, c]) => (window.__pmdTestApi.camp3d?.state()?.frames ?? 0) >= n + c, [from, count], { timeout: LONG });
}

const counts = page => page.evaluate(() => {
    const s = window.__pmdTestApi.camp3d?.state();
    return s ? { counts: s.counts, dist: s.dist, terrain: s.terrain, timeOfDay: s.timeOfDay, gpu: s.gpu, quality: s.quality, preset: s.graphics?.preset } : null;
});

/** Wait until `read` gives the same answer `times` polls running, `gapFrames` drawn frames apart. */
async function settled(page, label, read, { times = 3, gapFrames = 2, maxPolls = 60 } = {}) {
    let last;
    let same = 0;
    for (let i = 0; i < maxPolls; i++) {
        const now = JSON.stringify(await read());
        same = now === last ? same + 1 : 0;
        last = now;
        if (same >= times - 1) return JSON.parse(now);
        await drawn(page, gapFrames);
    }
    log(`   ${label} never settled; shooting with ${last}`);
    return last ? JSON.parse(last) : null;
}

async function shoot(page, terrain, time, distance, results) {
    const t0 = Date.now();
    await page.evaluate(t => window.__pmdTestApi.camp3d.setTimeOfDay(t), time);
    await drawn(page, SHOT_FRAMES);
    // Hold the camp still for the shot (`camp3d.pace`): the cap lets one more frame through and
    // then holds for ~16 minutes. Drawing on, a software rasterizer at ~10 s a frame kept the
    // compositor busy and one screenshot took four minutes; held, it is a second or two.
    await page.evaluate(fps => window.__pmdTestApi.camp3d.pace(fps), HOLD_FPS);
    await drawn(page, 1);
    const state = await counts(page);
    const file = path.join(OUT, `camp-3d-${terrain}-${time}-${distance}.jpg`);
    try {
        await page.screenshot({ path: file, type: 'jpeg', quality: 90, timeout: LONG });
    } finally {
        await page.evaluate(() => window.__pmdTestApi.camp3d.pace(0));
    }
    const c = state?.counts ?? {};
    const row = { file: path.basename(file), terrain, time, distance, dist: state?.dist, grass: c.grass, groundCover: c.groundCover, wildFlowers: c.wildFlowers, foliage: c.foliage, gpu: state?.gpu, preset: state?.preset };
    results[row.file] = row;
    log(`wrote ${row.file}  grass=${row.grass} groundCover=${row.groundCover} wildFlowers=${row.wildFlowers} foliage=${JSON.stringify(row.foliage)} dist=${Number(row.dist).toFixed(2)} (${Math.round((Date.now() - t0) / 1000)}s)`);
}

async function camp(page, terrain, results) {
    log(`${terrain}: opening the camp`);
    // The first camp is picked on the square and the plot opened; every later one is picked ON the
    // plot, which restages the yard on the new ground in place (`PlotScene.restageForTerrain`).
    const onPlot = (await page.evaluate(() => window.__pmdTestApi.currentScene())) === 'PlotScene';
    await page.evaluate(t => window.__pmdTestApi.pickTerrain(t), terrain);
    if (!onPlot) {
        await page.evaluate(() => window.__pmdTestApi.openPlot());
        await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'PlotScene', undefined, { timeout: 90_000 });
    }
    await page.waitForFunction(t => {
        const s = window.__pmdTestApi.camp3d?.state();
        return !!s && s.terrain === t && s.frames > 3;
    }, terrain, { timeout: LONG });
    await page.waitForFunction(() => window.__pmdTestApi.camp3d.state().counts?.houseHeld === false, undefined, { timeout: LONG });
    // The lawn (none on the Snow, whose ground grows no grass) and the wild flowers, whose files stream in.
    if (terrain !== 'snow') {
        await page.waitForFunction(() => (window.__pmdTestApi.camp3d.state().counts?.grass ?? 0) > 0, undefined, { timeout: LONG })
            .catch(() => log(`   ${terrain}: no grass after ${LONG / 1000}s`));
        // Their files can land after the lawn: a settle read before them counted 0 on the Garden.
        await page.waitForFunction(() => (window.__pmdTestApi.camp3d.state().counts?.wildFlowers ?? 0) > 0, undefined, { timeout: FLOWER_WAIT })
            .catch(() => log(`   ${terrain}: no wild flowers after ${FLOWER_WAIT / 1000}s`));
    }
    const ready = await settled(page, `${terrain} counts`, () => page.evaluate(() => {
        const c = window.__pmdTestApi.camp3d.state().counts;
        return { grass: c.grass, wildFlowers: c.wildFlowers, foliage: c.foliage, houseHeld: c.houseHeld, models: c.models };
    }));
    log(`   ${terrain}: settled ${JSON.stringify(ready)}`);
    await page.evaluate(css => {
        document.getElementById('camp-look-hide-chrome')?.remove();
        const tag = document.createElement('style');
        tag.id = 'camp-look-hide-chrome';
        tag.textContent = css;
        document.head.appendChild(tag);
    }, HIDE_CHROME);
    for (const time of TIMES) await shoot(page, terrain, time, 'start', results);
    if (FAR) {
        // Wheel away from the middle of the canvas until the distance stops growing (the clamp).
        await page.mouse.move(960, 540);
        let dist = (await counts(page)).dist;
        for (let i = 0; i < 40; i++) {
            await page.mouse.wheel(0, 240);
            await drawn(page, 2);
            const next = (await counts(page)).dist;
            if (!(next > dist + 1e-3)) break;
            dist = next;
        }
        await drawn(page, 6);
        for (const time of TIMES) await shoot(page, terrain, time, 'far', results);
    }
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const started = Date.now();
    const browser = await chromium.launch({ args: [...(GPU ? [] : SWIFTSHADER), '--disable-dev-shm-usage', '--mute-audio'] });
    const context = await browser.newContext({ baseURL: BASE, viewport: { width: 1920, height: 1080 }, reducedMotion: 'reduce' });
    await context.addInitScript({ content: INIT });
    const page = await context.newPage();
    page.on('pageerror', error => log('pageerror', error.message));
    // A shader that fails to compile is three's console error, not a page error: say so beside the shot.
    page.on('console', message => {
        // The e2e server answers every POST 405 by design (an /api call nobody stubs): not news.
        if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) log('console error', message.text().slice(0, 4000));
    });
    log(`booting ${BASE} (${GPU ? 'GPU' : 'SwiftShader'}), terrains ${TERRAINS.join(' ')}${FAR ? ', with far shots' : ''}`);
    await auto.bootToHub(page);
    const countsFile = path.join(OUT, 'counts.json');
    const results = fs.existsSync(countsFile) ? JSON.parse(fs.readFileSync(countsFile, 'utf8')) : {};
    for (const terrain of TERRAINS) {
        await camp(page, terrain, results);
        fs.writeFileSync(countsFile, JSON.stringify(results, null, 2) + '\n');
    }
    await browser.close();
    log(`done in ${Math.round((Date.now() - started) / 1000)}s`);
})().catch(error => { console.error(error); process.exit(1); });
