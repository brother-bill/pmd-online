/**
 * House_Normal_V2 before/after captures on Luminous Spring (#2015/#2450, the
 * combined validation of #978/#980/#981). Scene-level, not a spec, in the
 * style of `capture-home-yard.cjs` (the 2026-10-07 yard handoff): boots a
 * BUILT app in a fresh browser context, gives that context's save a cabin
 * (tier 1) on the spring camp with the 2026-10-07 yard pieces, and shoots
 *
 *   - the outdoor plot, walker on the porch, at 12:00 and 23:00;
 *   - the editor's 2D yard pane at 12:00 and 23:00;
 *   - the 3D yard at 12:00 and 23:00, at the view's own opening camera
 *     (never moved; both camera states are recorded and compared);
 *   - the door: a per-frame trace of the house's day/night frames while
 *     walking in and coming back out, at each hour, plus a still of the door
 *     staged open on return and one after it has shut;
 *   - the 23:00 flicker: a per-frame trace of a few seconds of the closed
 *     door, and one crop per flicker column, composed with the ACCEPTED night
 *     sheet's twelve cells into a native-resolution contact sheet.
 *
 * Run it twice, once per build, into two prefixes:
 *
 *   # reference ("before"): the tree before #978, the legacy painting, built in a
 *   # second monorepo checkout (this app is a submodule and needs its workspace)
 *   git -C <other>/apps/pmd-online checkout --detach a62ba3d6a && (cd <other>/apps/pmd-online && pnpm run e2e:build)
 *   # final ("after"): the combined tree, with the V2 manifest entries on the CDN
 *   pnpm run e2e:build
 *   npx http-server <dist>/browser -p 4374 --silent --proxy 'http://localhost:4374?' &
 *   node scripts/capture-house-v2.cjs http://localhost:4374 docs/handoffs/house-v2/before \
 *       --build-commit a62ba3d6a --expect legacy
 *   node scripts/capture-house-v2.cjs http://localhost:4374 docs/handoffs/house-v2/after \
 *       --build-commit <final sha> --expect v2
 *
 * `--expect v2` exits 2, after writing what it saw, when the plot did not draw
 * `House_Normal_V2.None` with its night pair — so an "after" set can never be
 * the legacy painting by accident (the manifest entries not yet published, a
 * stale CDN cache). `--expect legacy` exits 2 when it DID.
 *
 * `--art accepted` serves `docs/art/house-redraw-2015/accepted/` for the four
 * V2 keys and adds the two `acceptance.json` manifest entries to the CDN's
 * `objects/manifest.json`, inside this browser context only. That is a
 * PRE-PUBLICATION preview: `provenance.json` and every file name say so, and
 * it is not evidence that the bucket carries the art. Default `--art cdn`
 * touches nothing.
 *
 * Themed houses (#2474): `--art staged` serves the V2 pair as `accepted`
 * does AND the sixteen hero houses from `docs/art/themed-house-2474/staging/
 * objects/` with their 32 manifest entries (the same pre-publication preview,
 * said so in the same places). `--starter <Species>` boots the host on that
 * starter, so its house is that line's design; `--expect hero:<Species>`
 * exits 2 unless the plot drew `House_Hero_<Species>_V1` with its night pair.
 * `--visit <house id>` adds a visitor leg after the host's: the same page
 * (still on its own starter) walks into a canned async home whose snapshot
 * names that structure, shot at 12:00 and 23:00 — the visitor draws the
 * host's design, never its own:
 *
 *   node scripts/capture-house-v2.cjs http://localhost:4374 docs/handoffs/hero-house/pikachu \
 *       --art staged --starter Pikachu --expect hero:Pikachu --visit h1s02 --build-commit <sha>
 *
 * Isolation: a fresh, non-persistent context (its own IndexedDB and storage),
 * `/api/**` answered 404 in the page so nothing reaches a backend, and the
 * save is written only through `__pmdTestApi` hooks the e2e suite already
 * uses. No source hook, test setup, guard or production state is touched.
 *
 * Writes `<prefix>-*.png` and `<prefix>-provenance.json` (inputs, build,
 * viewport, hour pins, tier, every PNG's sha256, the CDN's V2 bytes against
 * the accepted hashes, frame traces). Playwright and pngjs are root
 * workspace deps, required by absolute path per the `verify` skill; the boot
 * is `@singularity/pmd-capture`'s (`pnpm run build` in `libs/pmd-capture`).
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require(
    path.resolve(__dirname, '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'),
);
const { PNG } = require(path.resolve(__dirname, '../../../node_modules/.pnpm/pngjs@7.0.0/node_modules/pngjs'));
const { bootToHub, DEFAULT_STARTER } = require(path.resolve(__dirname, '../../../libs/pmd-capture/dist/automation'));

const ACCEPTED = path.resolve(__dirname, '../docs/art/house-redraw-2015/accepted');
const HERO_STAGED = path.resolve(__dirname, '../docs/art/themed-house-2474/staging/objects');
const CDN = 'https://assets.tahatime.com';

function parseArgs(argv) {
    const positional = [], flags = {};
    for (let i = 0; i < argv.length; i++) {
        if (argv[i].startsWith('--')) flags[argv[i].slice(2)] = argv[++i];
        else positional.push(argv[i]);
    }
    return { positional, flags };
}
const { positional, flags } = parseArgs(process.argv.slice(2));
const BASE = positional[0] || 'http://localhost:4374';
const PREFIX = positional[1] || 'house-v2';
const ART = flags.art || 'cdn';
const EXPECT = flags.expect || null;
const BUILD_COMMIT = flags['build-commit'] || null;
const STARTER = flags.starter ? { nature: DEFAULT_STARTER.nature, species: flags.starter } : DEFAULT_STARTER;
const VISIT = flags.visit || null;
if (!['cdn', 'accepted', 'staged'].includes(ART)) throw new Error(`--art ${ART}: cdn, accepted or staged`);
if (EXPECT && !['v2', 'legacy'].includes(EXPECT) && !/^hero:[A-Z][a-z]+$/.test(EXPECT)) {
    throw new Error(`--expect ${EXPECT}: v2, legacy or hero:<Species>`);
}
if (VISIT && !/^(house|h1s(0[1-9]|1[0-6]))$/.test(VISIT)) throw new Error(`--visit ${VISIT}: house or h1s01-h1s16`);
/** The hero house the run expects on its own plot, e.g. `House_Hero_Pikachu_V1`. */
const EXPECT_HERO = EXPECT?.startsWith('hero:') ? `House_Hero_${EXPECT.slice(5)}_V1` : null;
/** Every file name carries the art source when it is not the CDN's. */
const TAG = ART === 'cdn' ? '' : '-preview';

/** The save this run stands on — recorded verbatim in the provenance. */
const FIXTURE = {
    starter: STARTER,
    terrain: 'spring',
    homeTier: 1,
    yard: [['pot', 1, 1], ['sign', 4, 4], ['hedge', 1, 3]],
    cabin: [['chair_wood', 2, 2]],
};
const VIEWPORT = { width: 1280, height: 960 };
const HOURS = { noon: 12, night: 23 };
/** The house's sprites: the V2 and hero day/night sheets and the legacy painting alike. */
const HOUSE = 'House_';

const written = [];
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');

function out(name) {
    const file = `${PREFIX}${TAG}-${name}`;
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    return file;
}

function record(file, extra = {}) {
    const bytes = fs.readFileSync(file);
    const png = PNG.sync.read(bytes);
    written.push({ file, sha256: sha256(bytes), width: png.width, height: png.height, ...extra });
    console.log('wrote', file);
}

/** Rendered frames: the lighting tick runs in postupdate. */
async function settle(page, frames = 8) {
    for (let i = 0; i < frames; i++) await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(null))));
}

async function scene(page) {
    return page.evaluate(() => window.__pmdTestApi.currentScene());
}

async function waitForScene(page, key) {
    await page.waitForFunction(
        k => window.__pmdTestApi.currentScene() === k && !!window.__pmdTestApi.playerPos(),
        key,
        { timeout: 60_000 },
    );
}

async function setHour(page, hour) {
    await page.evaluate(h => window.__pmdLighting.setHour(h), hour);
    await settle(page);
}

/** The house's sprites as the census reports them (texture, frame, rect, camera). */
async function houseSprites(page) {
    return page.evaluate(h => window.__pmdTestApi.sceneSprites(h), HOUSE);
}

/** Place pieces in one room, through the editor's own store (as `capture-home-yard.cjs`). */
async function place(page, roomId, pieces) {
    return page.evaluate(async ({ roomId, pieces }) => {
        const api = window.__pmdTestApi;
        const editor = api.homeEditor;
        const result = [];
        for (const [id, x, y] of pieces) {
            await api.addToBag(id, 1);
            if (!(await editor.open())) return ['editor refused to open'];
            for (let i = 0; i < 4 && editor.state().roomId !== roomId; i++) editor.room(i);
            editor.select(id);
            editor.cursor(x, y);
            const placed = await editor.place();
            result.push(`${id}@${x},${y} → ${placed ? 'placed' : editor.state().announcement}`);
            editor.close();
        }
        return result;
    }, { roomId, pieces });
}

async function showRoom(page, roomId) {
    await page.evaluate(id => {
        const editor = window.__pmdTestApi.homeEditor;
        for (let i = 0; i < 4 && editor.state().roomId !== id; i++) editor.room(i);
    }, roomId);
}

const HIDE_DOM = 'body * { visibility: hidden !important; } canvas { visibility: visible !important; }';

/** The canvas alone, DOM hidden — the 2026-10-07 shots' convention. */
async function shoot(page, name, extra) {
    await settle(page);
    const style = await page.addStyleTag({ content: HIDE_DOM });
    await settle(page);
    const file = out(name);
    await page.screenshot({ path: file });
    await style.evaluate(node => node.remove());
    record(file, { ...extra, house: await houseSprites(page) });
    return file;
}

/**
 * Record every rendered frame's house sprites, from now until `stop()`.
 * Runs in the page on rAF, so a 240ms door swing is sampled frame by frame
 * where a screenshot loop would miss it. Survives the scene changing under it.
 */
async function startTrace(page) {
    await page.evaluate(h => {
        const samples = [];
        const t0 = performance.now();
        let on = true;
        const step = () => {
            if (!on) return;
            const api = window.__pmdTestApi;
            samples.push({
                t: Math.round(performance.now() - t0),
                scene: api.currentScene(),
                sprites: api.sceneSprites(h)
                    .filter(s => s.visible !== false)
                    .map(s => ({ texture: s.texture, frame: s.frame, alpha: s.alpha })),
            });
            requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
        window.__houseTrace = { stop: () => { on = false; return samples; } };
    }, HOUSE);
}

async function stopTrace(page) {
    const samples = await page.evaluate(() => window.__houseTrace.stop());
    return compressTrace(samples);
}

/** Collapse consecutive identical samples into runs: `{ from, to, frames, scene, sprites }`. */
function compressTrace(samples) {
    const runs = [];
    for (const s of samples) {
        const key = JSON.stringify([s.scene, s.sprites]);
        const last = runs[runs.length - 1];
        if (last && last.key === key) { last.to = s.t; last.frames++; continue; }
        runs.push({ key, from: s.t, to: s.t, frames: 1, scene: s.scene, sprites: s.sprites });
    }
    return runs.map(({ key, ...run }) => run);
}

/** `<key>_<row>_<col>.png` → { key, row, col }, or null for any other frame. */
function cellOf(frame) {
    const m = /^(.*)_(\d{3})_(\d{3})\.png$/.exec(frame ?? '');
    return m ? { key: m[1], row: Number(m[2]), col: Number(m[3]) } : null;
}

/**
 * The day sprite's on-screen rect in CSS px, from the census (world rect,
 * origin, camera) and the canvas's own box. `native` is device px per
 * native sheet pixel — what the crop is divided by to get back to 112².
 */
async function houseRect(page) {
    const day = (await houseSprites(page)).find(s => s.texture && !s.texture.endsWith('.Night') && s.visible !== false);
    // The legacy painting reports no cell; it is cropped all the same, as one column.
    if (!day || !day.camScroll) return null;
    const box = await page.evaluate(() => {
        const canvas = document.querySelector('canvas');
        const r = canvas.getBoundingClientRect();
        return { left: r.left, top: r.top, css: r.width / canvas.width, dpr: window.devicePixelRatio };
    });
    const { zoom, x: sx, y: sy } = day.camScroll;
    const left = day.x - (day.originX ?? 0.5) * day.w, top = day.y - (day.originY ?? 1) * day.h;
    const k = zoom * box.css;
    return {
        x: Math.round(box.left + (left - sx) * k), y: Math.round(box.top + (top - sy) * k),
        width: Math.round(day.w * k), height: Math.round(day.h * k),
        native: k * Math.abs(day.scaleX || 1) * box.dpr,
        sprite: day,
    };
}

/** Nearest-neighbour resample of a decoded PNG to `w`×`h`. */
function resample(src, w, h) {
    const dst = new PNG({ width: w, height: h });
    for (let y = 0; y < h; y++) {
        const sy = Math.min(src.height - 1, Math.floor(y * src.height / h));
        for (let x = 0; x < w; x++) {
            const sx = Math.min(src.width - 1, Math.floor(x * src.width / w));
            src.data.copy(dst.data, (y * w + x) * 4, (sy * src.width + sx) * 4, (sy * src.width + sx) * 4 + 4);
        }
    }
    return dst;
}

/**
 * The contact sheet, at native resolution (one sheet pixel = one PNG pixel):
 * the accepted night sheet's twelve cells (3 door rows × 4 flicker columns,
 * straight off `accepted/House_Normal_V2.Night.png`) above a fourth row of the
 * in-game 23:00 closed-door crops, one per column, resampled from device px
 * back to 112². 4 px gutters, 50% grey, so transparent texels read as grey.
 */
function contactSheet(file, crops) {
    const sheetBytes = fs.readFileSync(path.join(ACCEPTED, 'House_Normal_V2.Night.png'));
    const sheet = PNG.sync.read(sheetBytes);
    const cell = 112, gap = 4, cols = 4, rows = 3 + (crops.length ? 1 : 0);
    const W = cols * cell + (cols + 1) * gap, H = rows * cell + (rows + 1) * gap;
    const dst = new PNG({ width: W, height: H });
    for (let i = 0; i < dst.data.length; i += 4) dst.data.writeUInt32BE(0x808080ff, i);
    const blit = (src, sx, sy, dx, dy) => {
        for (let y = 0; y < cell; y++) {
            for (let x = 0; x < cell; x++) {
                const si = ((sy + y) * src.width + sx + x) * 4, di = ((dy + y) * W + dx + x) * 4;
                const a = src.data[si + 3] / 255;
                for (let c = 0; c < 3; c++) dst.data[di + c] = Math.round(src.data[si + c] * a + dst.data[di + c] * (1 - a));
            }
        }
    };
    for (let r = 0; r < 3; r++) {
        for (let c = 0; c < cols; c++) blit(sheet, c * cell, r * cell, gap + c * (cell + gap), gap + r * (cell + gap));
    }
    crops.forEach((crop, c) => {
        const png = resample(PNG.sync.read(fs.readFileSync(crop.file)), cell, cell);
        blit(png, 0, 0, gap + c * (cell + gap), gap + 3 * (cell + gap));
    });
    fs.writeFileSync(file, PNG.sync.write(dst));
    record(file, {
        layout: 'rows 1-3: accepted Night sheet (closed, ajar, open) x flicker columns 0-3; row 4: in-game 23:00 closed door, columns 0-3',
        acceptedNightSha256: sha256(sheetBytes),
        crops: crops.map(c => c.file),
    });
}

/** Enter through the door with a frame trace running; resolves on the room. */
async function walkIn(page) {
    await startTrace(page);
    for (let i = 0; i < 30 && (await scene(page)) !== 'HomeRoomScene'; i++) {
        await page.evaluate(() => window.__pmdTestApi.openPlotHouse());
        if ((await scene(page)) === 'HomeRoomScene') break;
        await page.waitForTimeout(1000); // COMMAND: the door's swing and fade before asking again.
    }
    await waitForScene(page, 'HomeRoomScene');
    return stopTrace(page);
}

/**
 * Leave by the room's own door: the walker is respawned on it, so the
 * interact key (once nothing swallows it) is `openRoomDoor` → `leaveInterior`
 * at tier 1. The trace covers the plot's reveal with the door open and the
 * swing shut that follows the fade-in.
 */
async function walkOut(page, file) {
    await page.waitForFunction(() => {
        const s = window.__pmdTestApi.homeInteract();
        return s?.inside && !s.swallowed;
    }, undefined, { timeout: 30_000 });
    await startTrace(page);
    for (let i = 0; i < 10 && (await scene(page)) === 'HomeRoomScene'; i++) {
        // A focused button keeps its own keys (the plot's keydown skips them).
        await page.evaluate(() => document.activeElement?.blur?.());
        await page.keyboard.press('e');
        if ((await scene(page)) !== 'HomeRoomScene') break;
        await page.waitForTimeout(700); // COMMAND: the room door guard (400ms) and the fade, before pressing again.
    }
    await waitForScene(page, 'PlotScene');
    // The reveal: the door is staged open until the camera's fade-in completes.
    const revealed = await shoot(page, `${file}-open.png`);
    await page.waitForTimeout(1500); // COMMAND: the fade-in (homeRoomFadeMs) plus the 240ms swing shut.
    const shut = await shoot(page, `${file}-shut.png`);
    return { trace: await stopTrace(page), stills: [revealed, shut] };
}

/** Rows and columns the trace's day frames went through, in order, deduplicated. */
function doorRows(trace) {
    const rows = [];
    for (const run of trace) {
        for (const s of run.sprites) {
            const cell = cellOf(s.frame);
            if (cell && !cell.key.endsWith('.Night') && rows[rows.length - 1] !== cell.row) rows.push(cell.row);
        }
    }
    return rows;
}

async function cdnArt(page) {
    // From inside the page, so a `--art accepted` route answers it exactly as the game sees it.
    return page.evaluate(async ({ cdn, keys }) => {
        const digest = async buf => [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))]
            .map(b => b.toString(16).padStart(2, '0')).join('');
        const result = {};
        const manifest = await fetch(`${cdn}/objects/manifest.json`, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null);
        result.manifestEntries = (manifest?.sheets ?? []).filter(s => keys.includes(s.key));
        for (const key of keys) {
            for (const ext of ['png', 'json']) {
                const r = await fetch(`${cdn}/objects/${key}.${ext}`, { cache: 'no-store' }).catch(() => null);
                result[`${key}.${ext}`] = r?.ok ? { status: r.status, sha256: await digest(await r.arrayBuffer()) } : { status: r?.status ?? 'error' };
            }
        }
        return result;
    }, { cdn: CDN, keys: ['House_Normal_V2.None', 'House_Normal_V2.Night',
        ...(EXPECT_HERO ? [`${EXPECT_HERO}.None`, `${EXPECT_HERO}.Night`] : [])] });
}

function acceptedHashes() {
    const hashes = {};
    for (const name of fs.readdirSync(ACCEPTED).sort()) hashes[name] = sha256(fs.readFileSync(path.join(ACCEPTED, name)));
    return hashes;
}

function git(args) {
    try { return execFileSync('git', args, { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' }).trim(); } catch { return null; }
}

/** Serve `dir/<name>` for every request whose URL matches `pattern` (group 0 is the file name). */
async function routeFiles(context, pattern, dir) {
    await context.route(new RegExp(`/objects/(${pattern.source})(\\?.*)?$`), route => {
        const name = pattern.exec(route.request().url())[0];
        route.fulfill({
            status: 200, body: fs.readFileSync(path.join(dir, name)),
            contentType: name.endsWith('.png') ? 'image/png' : 'application/json',
            headers: { 'access-control-allow-origin': '*' },
        });
    });
}

/**
 * `--art accepted`: the four V2 keys from the committed directory, the
 * manifest plus the two entries. `--art staged` adds the hero houses' 64
 * staged files and 32 entries (#2474).
 */
async function routeAcceptedArt(context) {
    const acceptance = JSON.parse(fs.readFileSync(path.join(ACCEPTED, 'acceptance.json'), 'utf8'));
    const entries = [...acceptance.manifestEntries];
    await routeFiles(context, /House_Normal_V2\.(None|Night)\.(png|json)/, ACCEPTED);
    if (ART === 'staged') {
        entries.push(...JSON.parse(fs.readFileSync(path.join(HERO_STAGED, 'manifest-entries.json'), 'utf8')));
        await routeFiles(context, /House_Hero_[A-Za-z]+_V1\.(None|Night)\.(png|json)/, HERO_STAGED);
    }
    await context.route(/\/objects\/manifest\.json(\?.*)?$/, async route => {
        const response = await route.fetch();
        const manifest = await response.json();
        const keys = new Set(entries.map(e => e.key));
        manifest.sheets = [...manifest.sheets.filter(s => !keys.has(s.key)), ...entries];
        route.fulfill({ response, json: manifest });
    });
}

/** The canned async home `--visit` walks into: a tier-1 host on the cliff, standing `house`. */
const VISIT_USER = '4242';
function visitResponse(house) {
    const updatedAt = '2026-11-10T00:00:00.000Z';
    return {
        owner: { userId: Number(VISIT_USER), teamName: 'Hero Host', alias: 'Host #4242', aliasAvatar: 'Squirtle', leaderSpecies: 'Squirtle', rankTier: 1 },
        layout: {
            tier: 1, terrain: 'cliff', house,
            rooms: [{ id: 'main', w: 8, h: 6, placed: [] }, { id: 'yard', w: 5, h: 5, placed: [] }],
            residents: [], teamName: 'Hero Host', leaderSpecies: 'Squirtle', rankTier: 1,
            visibility: 'public', updatedAt,
        },
        updatedAt,
    };
}

/** Walk into the canned home through the scene, as `visitHome` probes do, and wait for its plot. */
async function visitCanned(page) {
    await page.waitForFunction(async user => {
        const state = await window.__pmdTestApi.visitHome(`async:${user}`);
        return state.status === 'ready';
    }, VISIT_USER, { timeout: 60_000, polling: 1000 });
    await waitForScene(page, 'PlotScene');
    await page.waitForTimeout(2000); // COMMAND: the host's ground and house landing.
}

(async () => {
    const startedAt = new Date().toISOString();
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader'] });
    // Non-persistent: its own IndexedDB and storage, gone with the context.
    const context = await browser.newContext({ baseURL: BASE, viewport: VIEWPORT, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
    await context.route(/\/api\//, route => route.fulfill({ status: 404, body: '' }));
    if (ART !== 'cdn') await routeAcceptedArt(context);
    if (VISIT) {
        await context.route(new RegExp(`/api/pmd/homes/${VISIT_USER}(\\?.*)?$`), route => route.fulfill({ json: visitResponse(VISIT) }));
    }
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', error => { pageErrors.push(error.message); console.warn('[pageerror]', error.message); });

    const index = await (await context.request.get('/')).text();
    const bundles = [...index.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m => m[1]);
    const build = {
        commit: BUILD_COMMIT,
        indexSha256: sha256(Buffer.from(index)),
        bundles: await Promise.all(bundles.map(async src => ({ src, sha256: sha256(await (await context.request.get(src)).body()) }))),
        version: await context.request.get('/version.json').then(r => r.ok() ? r.json() : null).catch(() => null),
    };

    await bootToHub(page, { starter: STARTER });
    const reducedMotion = await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
    await page.evaluate(async ({ tier, terrain }) => {
        const api = window.__pmdTestApi;
        await api.setHomeTier(tier);
        await api.pickTerrain(terrain);
    }, { tier: FIXTURE.homeTier, terrain: FIXTURE.terrain });
    await setHour(page, HOURS.noon);
    await page.evaluate(() => window.__pmdTestApi.openPlot());
    await waitForScene(page, 'PlotScene');
    const placed = { yard: await place(page, 'yard', FIXTURE.yard), cabin: await place(page, 'main', FIXTURE.cabin) };
    const base = await page.evaluate(() => window.__pmdTestApi.plotBase());
    const cdn = await cdnArt(page);

    const door = {};
    const views = {};

    // ── Cycle 1, noon: walk in, both yard views at both hours, walk out ─────
    door.noonIn = await walkIn(page);
    await page.waitForTimeout(2000); // COMMAND: the room's fade-in and its swatch atlases.
    await page.evaluate(() => window.__pmdTestApi.homeEditor.open());
    await showRoom(page, 'yard');
    await page.waitForTimeout(1500); // COMMAND: a restage onto the yard's grid.
    for (const [label, hour] of Object.entries(HOURS)) {
        await setHour(page, hour);
        await page.waitForTimeout(600); // COMMAND: the yard pane's lighting repaint.
        await shoot(page, `2d-yard-${label}.png`, { hour });
    }
    await page.evaluate(() => window.__pmdTestApi.home3dOverlay.enable());
    views.camera3d = {};
    for (const [label, hour] of Object.entries(HOURS)) {
        // Each hour opens the view afresh, so both shots stand on its opening camera.
        await setHour(page, hour);
        await page.getByRole('button', { name: '3D view', exact: true }).click();
        await page.waitForFunction(() => (window.__pmdTestApi.home3d?.state().frames ?? 0) > 30, undefined, { timeout: 60_000 });
        await page.waitForTimeout(2000); // COMMAND: the CDN pictures landing on their planes.
        const dialog = page.getByRole('dialog', { name: 'Your home in 3D' });
        const file = out(`3d-yard-${label}.png`);
        await dialog.screenshot({ path: file });
        const state = await page.evaluate(() => window.__pmdTestApi.home3d.state());
        views.camera3d[label] = state.camera;
        record(file, { hour, camera: state.camera, lighting: state.lighting });
        await page.keyboard.press('Escape'); // back to the 2D editor
        await page.waitForFunction(() => !window.__pmdTestApi.home3dOverlay.isOpen(), undefined, { timeout: 30_000 });
    }
    views.cameraUnchanged = JSON.stringify(views.camera3d.noon) === JSON.stringify(views.camera3d.night);
    await page.evaluate(() => window.__pmdTestApi.homeEditor.close());
    await setHour(page, HOURS.noon);
    door.noonOut = await walkOut(page, 'door-return-noon');
    await shoot(page, 'plot-noon.png', { hour: HOURS.noon });

    // ── Cycle 2, 23:00: walk in and straight back out ───────────────────────
    await setHour(page, HOURS.night);
    door.nightIn = await walkIn(page);
    door.nightOut = await walkOut(page, 'door-return-night');
    await shoot(page, 'plot-night.png', { hour: HOURS.night });

    // ── 23:00 flicker: a trace, then one crop per column ────────────────────
    await startTrace(page);
    await page.waitForTimeout(4000); // COMMAND: eight flicker steps at flickerFps 2.
    const flickerTrace = await stopTrace(page);
    const rect = await houseRect(page);
    const crops = [];
    if (rect) {
        const authored = cellOf(rect.sprite.frame);
        const columns = authored ? 4 : 1;
        for (let col = 0; col < columns; col++) {
            if (authored) {
                const want = `_000_${String(col).padStart(3, '0')}.png`;
                await page.waitForFunction(
                    ({ h, want }) => window.__pmdTestApi.sceneSprites(h).some(s => s.texture && !s.texture.endsWith('.Night') && s.frame?.endsWith(want)),
                    { h: HOUSE, want }, { timeout: 10_000 },
                );
            }
            const file = out(`flicker-night-col${col}.png`);
            const style = await page.addStyleTag({ content: HIDE_DOM });
            await page.screenshot({ path: file, clip: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } });
            await style.evaluate(node => node.remove());
            record(file, { hour: HOURS.night, column: col, clip: { ...rect, sprite: undefined }, house: await houseSprites(page) });
            crops.push({ file });
        }
    }
    contactSheet(out('night-phases-contact-sheet.png'), crops);

    // ── Visitor leg (#2474): the host's structure, never this page's own ────
    const visit = {};
    if (VISIT) {
        await setHour(page, HOURS.noon);
        await visitCanned(page);
        for (const [label, hour] of Object.entries(HOURS)) {
            await setHour(page, hour);
            await shoot(page, `visit-plot-${label}.png`, { hour, visiting: VISIT });
            visit[label] = (await houseSprites(page)).map(s => s.texture);
        }
        await page.evaluate(() => window.__pmdTestApi.leaveHomeVisit());
        await waitForScene(page, 'PlotScene');
    }

    // ── Verdicts the handoff reads ──────────────────────────────────────────
    const plotHouse = (written.find(w => w.file.endsWith('plot-night.png'))?.house ?? []).map(s => s.texture);
    const drewV2 = plotHouse.includes('House_Normal_V2.None') && plotHouse.includes('House_Normal_V2.Night');
    const drewHero = !!EXPECT_HERO && plotHouse.includes(`${EXPECT_HERO}.None`) && plotHouse.includes(`${EXPECT_HERO}.Night`);
    const flickerColumns = [...new Set(flickerTrace.flatMap(r => r.sprites.map(s => cellOf(s.frame)?.col)).filter(c => c !== undefined))];
    const nightTwinsMatch = flickerTrace.every(run => {
        const day = run.sprites.map(s => cellOf(s.frame)).find(c => c && !c.key.endsWith('.Night'));
        const night = run.sprites.map(s => cellOf(s.frame)).find(c => c && c.key.endsWith('.Night'));
        return !day || !night || (day.row === night.row && day.col === night.col);
    });
    const verdict = {
        drewV2,
        drewHero,
        starter: STARTER.species,
        visit: VISIT ? { house: VISIT, drew: visit } : null,
        doorRows: Object.fromEntries(Object.entries(door).map(([k, v]) => [k, doorRows(v.trace ?? v)])),
        flickerColumnsSeen: flickerColumns.sort(),
        nightTwinsMatch,
        cameraUnchanged: views.cameraUnchanged,
        contactSheetNative: rect?.native ?? null,
        pageErrors: pageErrors.length,
    };

    const provenance = {
        script: 'scripts/capture-house-v2.cjs',
        scriptCommit: git(['rev-parse', 'HEAD']),
        scriptTreeDirty: (git(['status', '--porcelain']) ?? '') !== '',
        startedAt, finishedAt: new Date().toISOString(),
        base: BASE, art: ART, expect: EXPECT,
        artNote: {
            cdn: 'CDN as served',
            accepted: 'PRE-PUBLICATION PREVIEW: V2 sheets and manifest entries served from docs/art/house-redraw-2015/accepted/ in this context only — not CDN evidence',
            staged: 'PRE-PUBLICATION PREVIEW: V2 sheets from docs/art/house-redraw-2015/accepted/ and hero house sheets and entries from docs/art/themed-house-2474/staging/objects/ in this context only — not CDN evidence',
        }[ART],
        build,
        browser: { name: 'chromium', version: browser.version(), swiftshader: true },
        viewport: VIEWPORT, deviceScaleFactor: 1, reducedMotion,
        timeOverride: { hook: '__pmdLighting.setHour (New York civil hour)', hours: HOURS },
        fixture: { ...FIXTURE, placed, base },
        accepted: acceptedHashes(),
        cdn,
        verdict,
        door, flickerTrace, views,
        pageErrors,
        files: written,
    };
    const provenanceFile = out('provenance.json');
    fs.writeFileSync(provenanceFile, `${JSON.stringify(provenance, null, 2)}\n`);
    console.log('wrote', provenanceFile);
    console.log('verdict', JSON.stringify(verdict));
    await browser.close();
    if ((EXPECT === 'v2' && !drewV2) || (EXPECT === 'legacy' && drewV2) || (EXPECT_HERO && !drewHero)) {
        console.error(`--expect ${EXPECT}, but the plot drew: ${plotHouse.join(', ') || 'nothing'}`);
        process.exit(2);
    }
})().catch(error => { console.error(error); process.exit(1); });
