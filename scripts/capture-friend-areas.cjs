/**
 * Every Friend Area at noon and at midnight, on a desktop and on a phone,
 * with each area's frame times (parent #4613: "check the result on screen...
 * attach the screenshots... measure and state fps"). The review that reads
 * them is docs/review/friend-area-lighting/README.md.
 *
 * For each of the 57 `FRIEND_AREA_SLUGS` (read from camps.config.ts) it
 * walks in with `__pmdTestApi.enterZone(slug)`, waits for the ambience to
 * report `ready` (or `failed`, which is recorded), for the camera's reveal
 * and for the night's lamps to load, then pins the New York civil hour with
 * `window.__pmdLighting.setHour` (12, then 0) and at each hour:
 *
 * - shoots the page (`<out>/<size>/<slug>-noon.jpg`, `-midnight.jpg`);
 * - samples `requestAnimationFrame` frame times in the page (a warm-up, then
 *   `--frames` deltas) and records p50, p95, max, mean fps and how many
 *   frames took over 20 ms;
 * - copies the night's own report (`__pmdTestApi.zoneNight()`: mood,
 *   ambient, presence, lit lights, lava, lamp states) and the ambience's
 *   diagnostics (state, issues, regions, textures).
 *
 * Two sizes, each in its OWN browser: a 2560×1440 desktop at DPR 1, and a
 * 390×844 touch phone at DPR 3. The phone's browser is launched with
 * `--force-device-scale-factor=3`, because a context's `deviceScaleFactor`
 * alone moves `devicePixelRatio` but leaves the canvas's device box at CSS
 * px in chrome-headless-shell (`e2e/tests/ui-scale-probe.spec.ts`, R22). The
 * JSON records the canvas's device box so a reader can check it.
 *
 * Results go to `<out>/frame-times.json` (rewritten after every area, so a
 * crash keeps what was measured) and `<out>/frame-times.md` (the fps table
 * by biome, to paste into the README). The JSON also records the browser,
 * the WebGL renderer string and the CPU count: headless Chromium on a Linux
 * box usually renders with SwiftShader (software), so its fps is a floor
 * for that box, not a phone's. `--headed` runs a windowed browser on the
 * machine's GPU.
 *
 * It launches Chromium, so it cannot run in an automated agent job
 * (config/fleet-e2e-guard.mjs's reason holds for any browser). From
 * apps/pmd-online, in the operator's shell:
 *
 *   (cd ../.. && pnpm exec turbo run build --filter=@singularity/pmd-capture)
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-friend-areas.cjs
 *
 * Options: --base <url> (default http://localhost:4201), --out <dir>
 * (default docs/review/friend-area-lighting), --sizes desktop,phone,
 * --only <slug,slug> (a subset, in the given order), --frames <n> (default
 * 240 sampled frames a shot), --headed, --png (lossless shots; the default
 * JPEG keeps 228 shots near 60 MB), --hud (keep the DOM HUD; by default only
 * the canvas is shown, as capture-town-lighting.cjs does). Reads the live
 * CDN. Not a spec: nothing is asserted; a failure is recorded and the walk
 * goes on to the next area.
 */
const path = require('node:path');
const fs = require('node:fs');

const APP = path.resolve(__dirname, '..');
const ROOT = path.resolve(APP, '../..');
const { chromium } = require(path.resolve(ROOT, 'node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'));
const auto = require(path.resolve(ROOT, 'libs/pmd-capture/dist/automation/index.js'));

// ─── arguments ───

function option(name, fallback) {
    const at = process.argv.indexOf(`--${name}`);
    if (at === -1) return fallback;
    const value = process.argv[at + 1];
    if (!value || value.startsWith('--')) {
        console.error(`--${name} needs a value`);
        process.exit(2);
    }
    return value;
}
const flag = name => process.argv.includes(`--${name}`);

const BASE = option('base', 'http://localhost:4201');
const OUT = path.resolve(APP, option('out', 'docs/review/friend-area-lighting'));
const FRAMES = Number(option('frames', '240'));
const WARMUP_FRAMES = 30;
const SLOW_FRAME_MS = 20;
const HEADED = flag('headed');
const PNG = flag('png');
const HUD = flag('hud');
if (!Number.isInteger(FRAMES) || FRAMES < 10) {
    console.error('--frames is a whole number of at least 10');
    process.exit(2);
}

const SIZES = {
    desktop: { tag: '2560x1440', viewport: { width: 2560, height: 1440 }, dpr: 1, touch: false },
    // A phone held upright: a touch context, as ui-scale-probe's phone, at a real DPR 3.
    phone: { tag: '390x844', viewport: { width: 390, height: 844 }, dpr: 3, touch: true },
};
const sizeNames = option('sizes', 'desktop,phone').split(',').filter(Boolean);
for (const name of sizeNames) {
    if (!SIZES[name]) {
        console.error(`--sizes takes desktop and/or phone, not ${name}`);
        process.exit(2);
    }
}

const HOURS = [{ label: 'noon', hour: 12 }, { label: 'midnight', hour: 0 }];

// ─── the areas, from the app's own tables ───

/** `FRIEND_AREA_SLUGS` is `Object.keys(FRIEND_AREA_PRICE_TIER)`: the keys of that object, in order. */
function friendAreaSlugs() {
    const source = fs.readFileSync(path.join(APP, 'src/app/shared/lib/camp-housing/camps.config.ts'), 'utf8');
    const start = source.indexOf('export const FRIEND_AREA_PRICE_TIER');
    const end = source.indexOf('} as const', start);
    if (start < 0 || end < 0) throw new Error('FRIEND_AREA_PRICE_TIER not found in camps.config.ts');
    return [...source.slice(start, end).matchAll(/^\s*'?([a-z0-9-]+)'?: '[a-z]+',/gm)].map(match => match[1]);
}

/** Name and first tag (the biome the README groups by) of each registry row. */
function registryRows() {
    const source = fs.readFileSync(path.join(APP, 'src/app/shared/config/zones/zone-registry.generated.ts'), 'utf8');
    const rows = new Map();
    for (const line of source.split('\n')) {
        const slug = /\bslug: '([^']+)'/.exec(line)?.[1];
        if (!slug) continue;
        const tags = /\btags: \[([^\]]*)\]/.exec(line)?.[1] ?? '';
        rows.set(slug, {
            name: /\bname: '((?:[^'\\]|\\.)*)'/.exec(line)?.[1] ?? slug,
            biome: /'([a-z-]+)'/.exec(tags)?.[1] ?? 'other',
        });
    }
    return rows;
}

const ALL = friendAreaSlugs();
if (ALL.length !== 57) console.warn(`[capture] expected 57 Friend Areas, read ${ALL.length} from camps.config.ts`);
const only = option('only', '').split(',').filter(Boolean);
for (const slug of only) {
    if (!ALL.includes(slug)) {
        console.error(`--only: ${slug} is not a Friend Area`);
        process.exit(2);
    }
}
const SLUGS = only.length ? only : ALL;
const ROWS = registryRows();

// ─── in the page ───

/** The zone is up: the ambience settled, the night stood, the camera revealed. */
async function waitForArea(page, slug) {
    await page.waitForFunction(s => {
        const api = window.__pmdTestApi;
        const ambience = api.zoneAmbience();
        const effects = api.cameraEffects();
        return ambience?.slug === s && ['ready', 'failed'].includes(ambience.ambience?.state) &&
            api.zoneNight() !== null && effects?.alpha === 1 && !effects.fading;
    }, slug, { timeout: 90_000 });
}

/** The pinned hour reached the night, and every lamp has drawn or given up. */
async function waitForHour(page, hour) {
    await page.waitForFunction(h => {
        const night = window.__pmdTestApi.zoneNight();
        if (!night) return false;
        const settled = night.report.lamps.every(lamp => lamp.state !== 'loading');
        return settled && (h === 12 ? night.report.presence === 0 : night.report.presence > 0.99);
    }, hour, { timeout: 60_000 });
}

/** `frames` requestAnimationFrame deltas after a warm-up; whatever arrived if the page stalls past `limitMs`. */
function sampleFrames(page, frames) {
    return page.evaluate(([n, warmup, limitMs]) => new Promise(resolve => {
        const deltas = [];
        let last = null;
        let skip = warmup;
        const timer = setTimeout(() => resolve({ deltas, timedOut: true }), limitMs);
        const step = now => {
            if (last !== null) {
                if (skip > 0) skip--;
                else deltas.push(now - last);
            }
            last = now;
            if (deltas.length >= n) { clearTimeout(timer); resolve({ deltas, timedOut: false }); }
            else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
    }), [frames, WARMUP_FRAMES, 60_000]);
}

function frameStats({ deltas, timedOut }) {
    if (!deltas.length) return { frames: 0, timedOut };
    const sorted = [...deltas].sort((a, b) => a - b);
    const rank = p => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
    const mean = deltas.reduce((total, d) => total + d, 0) / deltas.length;
    const round = ms => Math.round(ms * 100) / 100;
    return {
        frames: deltas.length, timedOut,
        p50Ms: round(rank(0.5)), p95Ms: round(rank(0.95)), maxMs: round(sorted[sorted.length - 1]),
        meanFps: Math.round((1000 / mean) * 10) / 10,
        over20Ms: deltas.filter(d => d > SLOW_FRAME_MS).length,
    };
}

/** What the shot shows, from the game's own reports. */
async function facts(page) {
    return page.evaluate(() => {
        const api = window.__pmdTestApi;
        const ambience = api.zoneAmbience();
        const night = api.zoneNight();
        const hex = n => `#${(n >>> 0).toString(16).padStart(6, '0')}`;
        return {
            ambience: ambience?.ambience && {
                state: ambience.ambience.state, issues: ambience.ambience.issues,
                regionCount: ambience.ambience.regionCount, textureCount: ambience.ambience.textureCount,
                particleCount: ambience.ambience.particleCount,
            },
            night: night && {
                mood: night.report.mood, ambient: hex(night.report.ambient), presence: night.report.presence,
                lights: night.report.lights.length, lit: night.report.lights.filter(light => light.level > 0).length,
                lava: night.report.lava.length,
                lamps: night.report.lamps.map(lamp => ({ id: lamp.id, state: lamp.state, lit: lamp.lit })),
                lightMap: { mode: night.report.lightMap.mode, visible: night.report.lightMap.visible },
            },
        };
    });
}

/** The browser, its renderer and the canvas's device box: what the frame times were measured on. */
async function environment(page) {
    return page.evaluate(() => {
        const gl = document.createElement('canvas').getContext('webgl');
        const info = gl?.getExtension('WEBGL_debug_renderer_info');
        const canvas = document.querySelector('canvas');
        const box = canvas?.getBoundingClientRect();
        return {
            userAgent: navigator.userAgent,
            hardwareConcurrency: navigator.hardwareConcurrency,
            devicePixelRatio: window.devicePixelRatio,
            webglRenderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl?.getParameter(gl.RENDERER) ?? null,
            canvas: canvas && box ? {
                css: { width: Math.round(box.width), height: Math.round(box.height) },
                backingStore: { width: canvas.width, height: canvas.height },
            } : null,
        };
    });
}

// ─── the walk ───

const results = { generatedAt: new Date().toISOString(), base: BASE, frames: FRAMES, slowFrameMs: SLOW_FRAME_MS, headed: HEADED, sizes: {}, areas: [] };

function writeResults() {
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, 'frame-times.json'), `${JSON.stringify(results, null, 2)}\n`);
    const cell = stats => stats?.frames ? `${stats.p50Ms} / ${stats.p95Ms} / ${stats.over20Ms}` : '—';
    const lines = [
        '# Friend Area frame times',
        '',
        `Generated by \`scripts/capture-friend-areas.cjs\` at ${results.generatedAt}. Each cell is`,
        `p50 ms / p95 ms / frames over ${SLOW_FRAME_MS} ms, of ${FRAMES} requestAnimationFrame frames.`,
        '',
    ];
    for (const [name, env] of Object.entries(results.sizes)) {
        lines.push(`- ${name}: ${env.webglRenderer ?? 'no WebGL'}, ${env.hardwareConcurrency} CPUs, DPR ${env.devicePixelRatio}, canvas ${env.canvas ? `${env.canvas.backingStore.width}×${env.canvas.backingStore.height}` : '?'}`);
    }
    lines.push('');
    const columns = sizeNames.flatMap(size => HOURS.map(hour => `${SIZES[size].tag} ${hour.label}`));
    const biomes = [...new Set(SLUGS.map(slug => ROWS.get(slug)?.biome ?? 'other'))];
    for (const biome of biomes) {
        lines.push(`## ${biome}`, '', `| Area | ${columns.join(' | ')} |`, `|---|${columns.map(() => '---').join('|')}|`);
        for (const slug of SLUGS.filter(s => (ROWS.get(s)?.biome ?? 'other') === biome)) {
            const cells = sizeNames.flatMap(size => HOURS.map(hour =>
                cell(results.areas.find(a => a.slug === slug && a.size === SIZES[size].tag && a.hour === hour.hour)?.frameTimes)));
            lines.push(`| ${ROWS.get(slug)?.name ?? slug} | ${cells.join(' | ')} |`);
        }
        lines.push('');
    }
    fs.writeFileSync(path.join(OUT, 'frame-times.md'), lines.join('\n'));
}

async function walk(sizeName) {
    const size = SIZES[sizeName];
    const browser = await chromium.launch({
        headless: !HEADED,
        args: ['--mute-audio', '--disable-dev-shm-usage', `--force-device-scale-factor=${size.dpr}`],
    });
    try {
        const context = await browser.newContext({
            baseURL: BASE, viewport: size.viewport, deviceScaleFactor: size.dpr,
            isMobile: size.touch, hasTouch: size.touch, locale: 'en-US',
        });
        // No account: every API call answers as an outage would, so nothing waits on a server.
        await context.route('**/api/**', route => route.fulfill({ status: 503, body: '' }));
        const page = await context.newPage();
        page.on('pageerror', error => console.warn(`[pageerror ${size.tag}]`, error.message));
        await auto.bootToHub(page);
        if (!HUD) await page.addStyleTag({ content: 'body * { visibility: hidden !important; } canvas { visibility: visible !important; }' });
        results.sizes[size.tag] = await environment(page);
        fs.mkdirSync(path.join(OUT, size.tag), { recursive: true });

        for (const slug of SLUGS) {
            const row = ROWS.get(slug) ?? { name: slug, biome: 'other' };
            try {
                const entered = await page.evaluate(s => window.__pmdTestApi.enterZone(s), slug);
                if (!entered) throw new Error('enterZone refused');
                await waitForArea(page, slug);
                for (const { label, hour } of HOURS) {
                    await page.evaluate(h => window.__pmdLighting.setHour(h), hour);
                    await waitForHour(page, hour);
                    // Two drawn frames on the new hour before the shot.
                    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
                    const file = path.join(OUT, size.tag, `${slug}-${label}.${PNG ? 'png' : 'jpg'}`);
                    await page.screenshot(PNG ? { path: file } : { path: file, type: 'jpeg', quality: 88 });
                    const frameTimes = frameStats(await sampleFrames(page, FRAMES));
                    results.areas.push({
                        slug, name: row.name, biome: row.biome, size: size.tag, hour,
                        screenshot: path.relative(OUT, file), frameTimes, ...(await facts(page)),
                    });
                    console.log(`${size.tag} ${slug} ${label}: p50 ${frameTimes.p50Ms} ms, p95 ${frameTimes.p95Ms} ms, ${frameTimes.over20Ms} over ${SLOW_FRAME_MS} ms`);
                }
            } catch (error) {
                console.warn(`${size.tag} ${slug}: ${error.message.split('\n')[0]}`);
                results.areas.push({ slug, name: row.name, biome: row.biome, size: size.tag, error: error.message.split('\n')[0] });
            }
            writeResults();
        }
        await page.evaluate(() => window.__pmdLighting.clear());
    } finally {
        await browser.close();
    }
}

(async () => {
    for (const size of sizeNames) await walk(size);
    writeResults();
    const failed = results.areas.filter(area => area.error);
    console.log(`wrote ${path.relative(APP, path.join(OUT, 'frame-times.json'))} (${results.areas.length - failed.length} shots, ${failed.length} failures)`);
    if (failed.length) process.exitCode = 1;
})().catch(error => { console.error(error); process.exit(1); });
