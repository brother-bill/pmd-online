/**
 * Shared plumbing for the title-intro capture (see README.md in this folder):
 * finding Playwright, serving the built app, booting a client to the square,
 * and rendering a page frame by frame into a constant-frame-rate clip.
 *
 * Nothing in here knows what a beat is — `capture.mjs` owns the beats.
 */

import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = dirname(fileURLToPath(import.meta.url));
/** `apps/pmd-online` — wherever this checkout is. */
export const APP_DIR = resolve(HERE, '..', '..');
/**
 * `apps/pmd-online` in the TOP-LEVEL checkout. An automated agent job runs in a git
 * worktree under `.claude/worktrees/<job>/`, which is deleted afterwards, so
 * outputs (and the unpacked ffmpeg) live in the checkout the worktree hangs
 * off. Outside a worktree this is just `APP_DIR`.
 */
export const TOP_APP_DIR = APP_DIR.replace(/\/\.claude\/worktrees\/[^/]+\//, '/');

/**
 * Playwright lives in the superproject's pnpm store, not under this app —
 * the same walk `mp-two-clients.mjs` does, so this runs from any cwd.
 */
export async function loadChromium() {
    const require = createRequire(import.meta.url);
    const candidates = ['playwright', '@playwright/test'];
    let dir = HERE;
    for (let up = 0; up < 7; up++) {
        const store = join(dir, 'node_modules', '.pnpm');
        if (existsSync(store)) {
            for (const entry of readdirSync(store)) {
                if (/^playwright@/.test(entry)) {
                    candidates.push(join(store, entry, 'node_modules', 'playwright'));
                }
            }
        }
        dir = dirname(dir);
    }
    for (const id of candidates) {
        try {
            const mod = require(id);
            if (mod?.chromium) return mod.chromium;
        } catch {
            /* next candidate */
        }
    }
    throw new Error('playwright not found — run this from inside the monorepo checkout');
}

/** ffmpeg: `$FFMPEG`, then the copy the README tells you to unpack, then PATH. */
export function ffmpegBin(name = 'ffmpeg') {
    const env = process.env[name.toUpperCase()];
    if (env) return env;
    const local = join(TOP_APP_DIR, 'local-assets', 'tools', name);
    return existsSync(local) ? local : name;
}

export function run(cmd, args, { quiet = true } = {}) {
    return new Promise((ok, fail) => {
        const child = spawn(cmd, args, { stdio: quiet ? ['ignore', 'ignore', 'pipe'] : 'inherit' });
        let err = '';
        child.stderr?.on('data', d => (err += d));
        child.on('error', fail);
        child.on('close', code =>
            code === 0 ? ok() : fail(new Error(`${cmd} exited ${code}\n${err.slice(-2000)}`)),
        );
    });
}

/**
 * One headless Chromium, sized for this box. The container has an 8 GB
 * memory cap shared with other jobs, and a 1080p software-GL renderer is
 * the heaviest thing in it: beats run ONE browser at a time, and
 * `/dev/shm` (64 MB in a container) is not used for renderer IPC.
 */
export function launchBrowser(chromium, { headed = false } = {}) {
    return chromium.launch({
        headless: !headed,
        args: [
            '--autoplay-policy=no-user-gesture-required',
            '--mute-audio',
            '--disable-dev-shm-usage',
            '--window-size=1920,1080',
        ],
    });
}

// ─── the app ─────────────────────────────────────────────────────────────

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.ttf': 'font/ttf',
    '.webmanifest': 'application/manifest+json',
    '.mp3': 'audio/mpeg',
    '.ogg': 'audio/ogg',
    '.wasm': 'application/wasm',
};

/**
 * Serve a built app with an SPA fallback, on an ephemeral port. The e2e
 * build (`pnpm run e2e:build`) is the one to serve: it is optimised, and it
 * carries `environment.debugHooks`, so `__pmdTestApi` is there WITHOUT
 * the dev flag (`?dev` / `?debug`), whose Dev tools could paint district
 * collider markers into the film if their switch were on.
 */
export async function serveStatic(root) {
    if (!existsSync(join(root, 'index.html'))) {
        throw new Error(`${root} has no index.html — run \`pnpm run e2e:build\` first`);
    }
    const server = createServer((req, res) => {
        const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
        let file = resolve(root, `.${path}`);
        if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) {
            file = join(root, 'index.html');
        }
        res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
        res.end(readFileSync(file));
    });
    await new Promise(ok => server.listen(0, '127.0.0.1', ok));
    return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

// ─── waiting ─────────────────────────────────────────────────────────────

export const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Poll a predicate in the page until it holds. */
export async function until(page, fn, { timeout = 60_000, label = 'condition', arg } = {}) {
    const deadline = Date.now() + timeout;
    for (;;) {
        if (await page.evaluate(fn, arg).catch(() => false)) return true;
        if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`);
        await sleep(200);
    }
}

/** Two animation frames — "the canvas has drawn what I just set". */
export const nextFrames = (page, n = 2) =>
    page.evaluate(
        count =>
            new Promise(ok => {
                let left = count;
                const tick = () => (--left <= 0 ? ok(true) : requestAnimationFrame(tick));
                requestAnimationFrame(tick);
            }),
        n,
    );

// ─── clients ─────────────────────────────────────────────────────────────

/** The hub's own entry cutscenes — spent before Play, as `e2e/helpers/boot.ts` does. */
const ENTRY_BEATS = ['square.pond', 'act1.awakening'];

/**
 * A fresh context booted to the square: quiz spent with `starter`, the team
 * called `name` (which is what floats over a peer's head), entry beats spent.
 */
export async function openClient(
    browser,
    url,
    { starter, name, width = 1920, height = 1080, dpr = 1, log, initScript, beats = [] },
) {
    const context = await browser.newContext({
        viewport: { width, height },
        deviceScaleFactor: dpr,
    });
    await context.addInitScript({ content: VIRTUAL_CLOCK });
    if (initScript) await context.addInitScript(initScript);
    const page = await context.newPage();
    page.on('pageerror', e => log?.(`!! ${String(e).slice(0, 160)}`));
    await page.goto(`${url}/?title=0`, { waitUntil: 'load' });
    await until(page, () => !!window.__pmdTestApi, { label: 'test api', timeout: 90_000 });
    await page.evaluate(([n, s]) => window.__pmdTestApi.completeQuiz(n, s), ['Docile', starter]);
    if (name) await page.evaluate(n => window.__pmdTestApi.setTeamName(n), name);
    for (const beat of [...ENTRY_BEATS, ...beats]) {
        await page.evaluate(b => window.__pmdTestApi.markStoryBeat(b), beat);
    }
    await page.getByRole('option', { name: /^play$/i }).click();
    await waitForSquare(page);
    return { context, page, name, starter };
}

/** The square, staged: scene up, walker owns input, chat layer built. */
export async function waitForSquare(page, timeout = 120_000) {
    await until(page, () => window.__pmdTestApi.currentScene() === 'HubWorldScene', {
        label: 'the square',
        timeout,
    });
    await until(page, () => window.__pmdTestApi.hubStations()?.stations?.length > 0, {
        label: 'square stations',
        timeout,
    });
    await until(page, () => window.__pmdTestApi.chatBubbleCount() !== null, {
        label: 'square chat layer',
        timeout,
    });
}

/** Shut every dialog the page has open. */
export async function closeDialogs(page) {
    for (let i = 0; i < 8; i++) {
        if ((await page.locator('[role=dialog]').count()) === 0) return;
        await page.evaluate(() => document.activeElement?.blur?.());
        await page.keyboard.press('Escape').catch(() => {});
        await sleep(300);
    }
}

/**
 * Hide the Angular HUD for a clean plate. A style tag, not an API: nothing in
 * the game should grow a "hide the HUD" switch for the benefit of a trailer.
 * `overlays` also hides the CDK layer (dialogs, toasts) — only for shots
 * where no dialog belongs on screen (the sky, the flip-book). `hud: false`
 * keeps the design-space layer (it is where the fishing overlay draws) and
 * hides only the chat pill.
 */
export async function setHudHidden(page, hidden, { overlays = false, hud = true } = {}) {
    await page.evaluate(
        ([h, o, u]) => {
            document.getElementById('title-capture-hide-hud')?.remove();
            if (!h) return;
            const tag = document.createElement('style');
            tag.id = 'title-capture-hide-hud';
            const sel = [
                'app-chat-widget',
                // the slow-link banner (a capture box is always slow): never in a shot
                'app-connection-banner',
                'lib-connection-health-banner',
                ...(u ? ['.overlay-wrapper'] : []),
                ...(o ? ['app-toast-host', '.cdk-overlay-container'] : []),
            ];
            tag.textContent = `${sel.join(', ')} { visibility: hidden !important; }`;
            document.head.appendChild(tag);
        },
        [hidden, overlays, hud],
    );
}

/**
 * Place a shot's pieces through the open home editor: `{ id, x, y, rot }`,
 * `rot` the quarter turns to give the piece before it is set down. Returns
 * the pieces the editor refused (off the room, on another piece, on the
 * door's path), so a staging run can say so instead of filming a gap.
 */
export async function placePieces(page, pieces, log, label = 'stage') {
    const refused = [];
    for (const piece of pieces) {
        const placed = await page.evaluate(
            async ([id, x, y, rot]) => {
                const e = window.__pmdTestApi.homeEditor;
                e.select(id);
                for (let i = 0; i < rot; i++) e.rotate();
                e.cursor(x, y);
                return e.place();
            },
            [piece.id, piece.x, piece.y, piece.rot ?? 0],
        );
        if (!placed) {
            refused.push(piece);
            log?.(`   ${label}: could not place ${piece.id} at ${piece.x},${piece.y}`);
            await page.evaluate(() => window.__pmdTestApi.homeEditor.select(null));
        }
        await sleep(150);
    }
    return refused;
}

/**
 * Walk the player on film: `[{ key, seconds }]`, each key held for its
 * seconds of film (`key: null` stands still), so a shot reads as someone
 * playing rather than a still room (owner 2026-11-23).
 */
export async function walkOnFilm(page, film, steps) {
    for (const step of steps) {
        if (step.key) await page.keyboard.down(step.key);
        await film.seconds(step.seconds);
        if (step.key) await page.keyboard.up(step.key);
    }
}

// ─── recording ───────────────────────────────────────────────────────────

/** The page-side clock `startFilm` steps (virtual-clock.js). */
export const VIRTUAL_CLOCK = readFileSync(join(HERE, 'virtual-clock.js'), 'utf8');

/**
 * Render a shot frame by frame on a frozen clock (see virtual-clock.js for
 * why this box cannot record in real time).
 *
 *   const film = await startFilm(page, { fps: 30, companions: [b, c] });
 *   await film.frames(15);                        // half a second
 *   await film.during(() => page.evaluate(...));  // step until it settles
 *   const stats = await film.end('/out/hub.mp4');
 *
 * `companions` are other pages stepped in lockstep without being shot — the
 * multiplayer beat's other players, so every client's game time moves at the
 * same rate and a ghost walks at walking speed on film.
 */
export async function startFilm(page, { fps = 30, companions = [], quality = 92 } = {}) {
    const all = [page, ...companions];
    const cdp = await page.context().newCDPSession(page);
    // Frames go straight to disk: a 1080p JPEG is ~300 KB and a beat can
    // run to a few hundred of them.
    const frameDir = mkdtempSync(join(tmpdir(), 'title-capture-'));
    const shots = { length: 0 };
    const gameFps = [];
    const started = Date.now();
    await Promise.all(all.map(p => p.evaluate(() => window.__tcClock.freeze())));
    const step = 1000 / fps;

    /** Frames where the game's loop did not step exactly one film frame. */
    const offBeat = [];

    async function frame() {
        const [delta] = await Promise.all(
            all.map((p, i) =>
                p.evaluate(
                    ([ms, main]) => {
                        window.__tcClock.advance(ms);
                        return main ? (window.__pmdTestApi.frameStats()?.rawDelta ?? null) : null;
                    },
                    [step, i === 0],
                ),
            ),
        );
        // The first step after a freeze measures from the last REAL frame.
        if (shots.length > 0 && delta !== null && Math.abs(delta - step) > 1.5) {
            offBeat.push({ frame: shots.length, delta });
        }
        const { data } = await cdp.send('Page.captureScreenshot', {
            format: 'jpeg',
            quality,
            optimizeForSpeed: true,
        });
        writeFileSync(join(frameDir, `f${String(shots.length).padStart(5, '0')}.jpg`), Buffer.from(data, 'base64'));
        shots.length++;
        if (shots.length % 15 === 0) {
            const v = await page.evaluate(() => window.__pmdTestApi.frameStats()?.fps ?? null);
            if (v !== null) gameFps.push(v);
        }
    }

    const film = {
        fps,
        get count() {
            return shots.length;
        },
        async frames(n) {
            for (let i = 0; i < n; i++) await frame();
        },
        seconds: s => film.frames(Math.round(s * fps)),
        /**
         * Start `action` (which may wait on game time, e.g. a camera flight)
         * and keep stepping until it settles or `maxSeconds` of FILM pass.
         */
        async during(action, { maxSeconds = 30, minSeconds = 0 } = {}) {
            let settled = false;
            let value;
            let error;
            // Call it NOW, not in a microtask: its first page.evaluate has to
            // reach the page before the first frame's advance does.
            const p = Promise.resolve(action())
                .then(v => (value = v), e => (error = e))
                .finally(() => (settled = true));
            const first = shots.length;
            while ((!settled || shots.length - first < minSeconds * fps) &&
                shots.length - first < maxSeconds * fps) {
                await frame();
                // Let a page.evaluate round trip resolve between frames.
                await new Promise(r => setImmediate(r));
            }
            if (!settled) await Promise.race([p, sleep(0)]);
            if (error) throw error;
            return value;
        },
        /** Step (without shooting) until `fn` holds in the page. */
        async settle(fn, { maxFrames = 600, arg } = {}) {
            for (let i = 0; i < maxFrames; i++) {
                if (await page.evaluate(fn, arg).catch(() => false)) return true;
                await Promise.all(all.map(p => p.evaluate(ms => window.__tcClock.advance(ms), step)));
            }
            return false;
        },
        /** Resume real time without encoding (to set up between two shots). */
        async pause() {
            await Promise.all(all.map(p => p.evaluate(() => window.__tcClock.thaw())));
        },
        async resume() {
            await Promise.all(all.map(p => p.evaluate(() => window.__tcClock.freeze())));
        },
        /** Thaw every page and encode what was shot. */
        async end(outFile) {
            await Promise.all(all.map(p => p.evaluate(() => window.__tcClock.thaw()).catch(() => {})));
            await cdp.detach().catch(() => {});
            await encodeFrames(frameDir, outFile, fps);
            const sorted = [...gameFps].sort((a, b) => a - b);
            return {
                frames: shots.length,
                seconds: shots.length / fps,
                wallSeconds: (Date.now() - started) / 1000,
                // Phaser's own EMA — it lags any change by seconds, so it
                // is logged, never judged. `offBeat` is the judged number.
                gameFpsEma: sorted[Math.floor(sorted.length / 2)] ?? null,
                offBeat,
            };
        },
    };
    return film;
}

/** A directory of numbered JPEGs at a fixed rate → an H.264 intermediate (and the dir is removed). */
export async function encodeFrames(frameDir, outFile, fps) {
    if (!existsSync(join(frameDir, 'f00000.jpg'))) throw new Error(`no frames for ${outFile}`);
    mkdirSync(dirname(outFile), { recursive: true });
    try {
        await run(ffmpegBin(), [
            '-y', '-framerate', String(fps), '-i', join(frameDir, 'f%05d.jpg'),
            '-vf', 'scale=1920:1080:flags=neighbor,format=yuv420p',
            '-c:v', 'libx264', '-preset', 'medium', '-crf', '12', '-r', String(fps), '-an', outFile,
        ]);
    } finally {
        rmSync(frameDir, { recursive: true, force: true });
    }
}
