#!/usr/bin/env node
/**
 * Every way the square can stay black with the HUD up, on one emulated
 * phone: 423x710 CSS px at DPR 1.7, touch, software WebGL.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve      # in another shell
 *   node scripts/probe-black-town.cjs [case ...]  # all of them by default
 *
 * Each case is a cold page with one thing wrong (a request that hangs or is
 * blocked, a small GPU limit, a lost context) and a fresh save walked into
 * the square. It prints the share of the canvas that is near black with the
 * HUD hidden, when the square came up (`upAfterMs`), the loading card's words
 * and what the page reported. It asserts nothing. One browser, `PROBE_PAGES`
 * pages at a time (2).
 * `PROBE_SHOTS=<dir>` also saves each case's picture, HUD included.
 */
const { chromium } = require('@playwright/test');
const { existsSync, mkdirSync } = require('node:fs');
const { createServer } = require('node:http');
const { join } = require('node:path');

const URL_ = process.env.PROBE_URL ?? 'http://localhost:4201/?title=0';
const SHOTS = process.env.PROBE_SHOTS;
const PHONE = { width: 423, height: 710 };
const DPR = 1.7;
/** Past the curtain's 30 s limit, so a picture that is only slow is not called black. */
const LONG_MS = 36_000;

const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];
const hang = () => new Promise(() => {});
const V5 = '**/feature/hub-world/square-v5/**';
const PAINTING = /square-v5\/base-[^/]*\.png/;
const PLAIN_MAP = /feature\/hub-world\/5327\.png/;

/**
 * Answers a request with its real bytes, a slice a second, whole after
 * `seconds`. Each request starts from the first byte, as the CDN's does. The
 * drip is a server of its own: a fulfilled route answers all at once.
 */
let drip;
async function trickle(route, seconds) {
    drip ??= new Promise(resolve => {
        const server = createServer(async (req, res) => {
            const ask = new URL(req.url, 'http://drip');
            const body = Buffer.from(await (await fetch(ask.searchParams.get('from'))).arrayBuffer());
            const slices = Number(ask.searchParams.get('seconds'));
            res.writeHead(200, { 'content-type': 'image/png', 'content-length': body.length, 'access-control-allow-origin': '*' });
            const size = Math.ceil(body.length / slices);
            let sent = 0;
            const timer = setInterval(() => {
                res.write(body.subarray(sent, sent += size));
                if (sent >= body.length) { clearInterval(timer); res.end(); }
            }, 1000);
            res.on('close', () => clearInterval(timer));
        });
        server.unref();
        server.listen(0, '127.0.0.1', () => resolve(server.address().port));
    });
    const query = new URLSearchParams({ from: route.request().url(), seconds: String(seconds) });
    await route.continue({ url: `http://127.0.0.1:${await drip}/?${query}` });
}

/** A GPU with `limit` px textures: a bigger upload is refused with no throw, as WebGL does. */
function smallGpu(limit) {
    for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
        const getParameter = proto.getParameter;
        proto.getParameter = function (name) {
            return name === 3379 ? limit : getParameter.call(this, name);
        };
        const texImage2D = proto.texImage2D;
        proto.texImage2D = function (...args) {
            const source = args.length <= 6 ? args[5] : { width: args[3], height: args[4] };
            if ((source?.width ?? 0) > limit || (source?.height ?? 0) > limit) {
                (window.__refused ??= []).push(`${source.width}x${source.height}`);
                return undefined;
            }
            return texImage2D.apply(this, args);
        };
    }
}

/** A GPU that can be told to drop every draw in silence; with `heals`, a context built afresh draws again. */
function droppingGpu(heals) {
    for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
        for (const name of ['drawElements', 'drawArrays']) {
            const draw = proto[name];
            proto[name] = function (...args) { if (!window.__dropDraws) draw.apply(this, args); };
        }
    }
    if (heals) window.addEventListener('webglcontextrestored', () => { window.__dropDraws = false; }, true);
}
const dropDraws = page => page.evaluate(() => { window.__dropDraws = true; });

const loseContext = (page, restoreMs) => page.evaluate(ms => {
    const gl = document.querySelector('#game-container canvas').getContext('webgl');
    const ext = gl.getExtension('WEBGL_lose_context');
    ext.loseContext();
    if (ms !== null) setTimeout(() => ext.restoreContext(), ms);
}, restoreMs);

/** A throw inside Phaser's own frame, which ends its loop for good. */
const stopLoop = page => page.evaluate(() => {
    const gl = document.querySelector('#game-container canvas').getContext('webgl');
    gl.clear = () => { delete gl.clear; throw new Error('probe: thrown in the frame'); };
});

async function blockMaps(ctx) {
    await ctx.route(V5, r => r.abort('blockedbyclient'));
    await ctx.route(/\/maps\/[^/]*\.json/, r => r.abort('blockedbyclient'));
}

/** What the report would say while the card is up (with PROBE_REPORT=1), then the link back and Try again. */
async function tryAgain(page) {
    const again = page.getByRole('button', { name: 'Try again' });
    await again.waitFor({ timeout: 45_000 });
    if (process.env.PROBE_REPORT) {
        await page.keyboard.press('F8');
        const rows = page.locator('app-issue-report-dialog .preview');
        await rows.getByText('state/picture').first().waitFor({ timeout: 10_000 });
        console.log((await rows.innerText()).split('\n').filter(line => /state\/|"browser"|"version"/.test(line)).join('\n'));
        await page.keyboard.press('Escape');
    }
    await page.context().unrouteAll({ behavior: 'ignoreErrors' });
    await again.click();
}

async function campAndBack(page) {
    const on = key => page.waitForFunction(k => window.__pmdTestApi.currentScene() === k, key, { timeout: 30_000 });
    await page.evaluate(() => window.__pmdTestApi.openRoad('plot'));
    await on('PlotScene');
    await new Promise(r => setTimeout(r, 6000));
    await page.evaluate(() => window.__pmdTestApi.returnToSquare());
    await on('HubWorldScene');
}

/** `route`: before the page loads. `init`: in the page first. `after`: once the square is up. `waitMs`: before the picture is read. */
const CASES = {
    baseline: {},
    'version.json blocked': { route: ctx => ctx.route('**/version.json*', r => r.abort('blockedbyclient')) },
    'square manifest hangs': { route: ctx => ctx.route('**/square-v5/manifest.json*', hang), waitMs: LONG_MS },
    'square contract hangs': { route: ctx => ctx.route(/square-v5\/square-v5[^/]*\.json/, hang), waitMs: LONG_MS },
    'square painting hangs': { route: ctx => ctx.route(PAINTING, hang), waitMs: LONG_MS },
    // Longer than one file's 20 s request bound, and never a second of silence.
    'square painting trickles': { route: ctx => ctx.route(PAINTING, r => trickle(r, 23)), waitMs: LONG_MS },
    'plain map trickles': {
        route: async ctx => { await ctx.route(V5, r => r.abort('blockedbyclient')); await ctx.route(PLAIN_MAP, r => trickle(r, 23)); },
        waitMs: LONG_MS,
    },
    'painting and plain map hang': {
        route: async ctx => { await ctx.route(PAINTING, hang); await ctx.route(PLAIN_MAP, hang); },
        waitMs: LONG_MS,
    },
    'square houses hang': { route: ctx => ctx.route(/square-v5\/(atlas\/[^/]*|objects\/.*)\.png/, hang), waitMs: LONG_MS },
    'new square blocked': { route: ctx => ctx.route(V5, r => r.abort('blockedbyclient')) },
    'every square map blocked': {
        route: ctx => blockMaps(ctx),
    },
    'sprites blocked': { route: ctx => ctx.route('**/sprites/**', r => r.abort('blockedbyclient')) },
    'sprites hang': { route: ctx => ctx.route('**/sprites/**', hang), waitMs: LONG_MS },
    'CDN blocked': { route: ctx => ctx.route('**/assets-local/**', r => r.abort('blockedbyclient')) },
    'texture limit 2048': { init: [smallGpu, 2048] },
    'texture limit 1024': { init: [smallGpu, 1024] },
    // The link comes back and the player presses Try again on the card.
    'Try again after a blocked map': { route: ctx => blockMaps(ctx), after: tryAgain, waitMs: 8000 },
    'Try again after a hung preload': { route: ctx => ctx.route('**/objects/manifest.json*', hang), after: tryAgain, waitMs: 8000 },
    'context lost, back in 1 s': { after: page => loseContext(page, 1000), waitMs: 5000 },
    'preload hangs': { route: ctx => ctx.route('**/objects/manifest.json*', hang), waitMs: LONG_MS },
    'context lost while staging': { early: page => loseContext(page, 1500) },
    'first arrival, its story unseen': { beats: ['act1.awakening', 'act1.tutorial'] },
    'leader with no sheet': { starter: ['Hardy', 'Trumbeak'] },
    'to the camp and back': { after: campAndBack, waitMs: 6000 },
    // The session knows the new square is missing by the second entry.
    'new square blocked, to the camp and back': { route: ctx => ctx.route(V5, r => r.abort('blockedbyclient')), after: campAndBack, waitMs: 6000 },
    // The watch reads the GPU every 30 s once it has seen a picture, so each of these waits that out.
    'draws dropped until rebuilt': { init: [droppingGpu, true], after: dropDraws, waitMs: 42_000 },
    'draws dropped for good': { init: [droppingGpu, false], after: dropDraws, waitMs: 50_000 },
    // Not black but frozen: the card comes up over the square with Reload.
    'loop stopped': { after: stopLoop, waitMs: 9_000 },
    'context lost for good': { after: page => loseContext(page, null), waitMs: 13_000 },
};

let decodePng;
function darkShare(buffer) {
    const { rgba } = decodePng(buffer);
    let dark = 0;
    for (let i = 0; i < rgba.length; i += 4) if (rgba[i] + rgba[i + 1] + rgba[i + 2] < 24) dark++;
    return dark / (rgba.length / 4);
}

const ONLY_CANVAS = `#game-container > *:not(canvas), app-phaser-game > *:not(#game-container),
    app-root > *:not(app-phaser-game):not(router-outlet), .cdk-overlay-container, #boot-splash { visibility: hidden !important; }`;

async function run(browser, name) {
    const spec = CASES[name];
    const context = await browser.newContext({
        viewport: PHONE, deviceScaleFactor: DPR, hasTouch: true, isMobile: true, serviceWorkers: 'block',
    });
    const errors = [];
    try {
        if (spec.route) await spec.route(context);
        if (spec.init) await context.addInitScript(spec.init[0], spec.init[1]);
        const page = await context.newPage();
        page.on('pageerror', e => errors.push(`pageerror ${e.message.slice(0, 140)}`));
        await page.goto(URL_, { waitUntil: 'commit' });
        await page.waitForFunction(() => !!window.__pmdTestApi, undefined, { timeout: 60_000 });
        await page.evaluate(async ([starter, beats]) => {
            await window.__pmdTestApi.completeQuiz(...starter);
            for (const beat of beats) await window.__pmdTestApi.markStoryBeat(beat);
        }, [spec.starter ?? ['Hardy', 'Charmander'], spec.beats ?? BEATS]);
        await page.getByRole('option', { name: /^play$/i }).click({ timeout: 90_000 });
        await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'HubWorldScene', undefined, { timeout: 60_000 });
        const since = Date.now();
        if (spec.early) await spec.early(page);
        const up = () => page.evaluate(() => window.__pmdTestApi.chatBubbleCount?.() ?? null);
        if (!spec.waitMs || spec.after) {
            for (const end = Date.now() + 28_000; Date.now() < end && (await up()) === null;) await new Promise(r => setTimeout(r, 250));
            await new Promise(r => setTimeout(r, 1500));
        }
        if (spec.after) await spec.after(page);
        let upAfterMs = (await up()) === null ? null : Date.now() - since;
        for (const end = Date.now() + (spec.waitMs ?? 0); Date.now() < end;) {
            await new Promise(r => setTimeout(r, Math.min(250, Math.max(0, end - Date.now()))));
            if (upAfterMs === null && !spec.after && (await up()) !== null) upAfterMs = Date.now() - since;
        }
        const box = await page.locator('#game-container').boundingBox();
        const dark = darkShare(await page.screenshot({ clip: box, style: ONLY_CANVAS, animations: 'allow' }));
        if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name.replace(/\W+/g, '-')}.png`) });
        const state = await page.evaluate(() => {
            const text = s => [...document.querySelectorAll(s)].map(e => e.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | ');
            return {
                card: text('app-scene-loading-curtain'), page: text('app-render-failure-page').slice(0, 60),
                hud: !!document.querySelector('app-ui-overlay'), built: window.__pmdTestApi.chatBubbleCount?.() !== null,
                refused: [...new Set(window.__refused ?? [])].slice(0, 4),
            };
        });
        console.log(JSON.stringify({ case: name, black: `${Math.round(dark * 100)}%`, afterMs: Date.now() - since, upAfterMs, ...state, errors: errors.slice(0, 3) }));
    } catch (error) {
        console.log(JSON.stringify({ case: name, failed: String(error.message).split('\n')[0], errors: errors.slice(0, 3) }));
    } finally {
        await context.close();
    }
}

(async () => {
    ({ decodePng } = await import('../e2e/helpers/png.ts'));
    if (SHOTS && !existsSync(SHOTS)) mkdirSync(SHOTS, { recursive: true });
    const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(CASES);
    const browser = await chromium.launch({ args: [`--force-device-scale-factor=${DPR}`, '--use-angle=swiftshader'] });
    const queue = [...names];
    await Promise.all(Array.from({ length: Number(process.env.PROBE_PAGES ?? 2) }, async () => {
        for (let name = queue.shift(); name; name = queue.shift()) await run(browser, name);
    }));
    await browser.close();
})();
