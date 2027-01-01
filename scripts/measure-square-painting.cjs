#!/usr/bin/env node
/**
 * How long a phone on a slow link waits for the square's painting, and the
 * longest it goes without hearing a byte of it. This is the measurement
 * `BALANCE.squareV5QuietLimitMs` rests on.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve      # in another shell
 *   node scripts/measure-square-painting.cjs [profile ...]
 *
 * Each run is a cold page on an emulated phone (4x slower CPU, software
 * WebGL). The link is throttled from the press on Play, or, for a link too
 * slow to bring the square's contract inside its own limit (that phone is on
 * the plain map before the painting is asked for), from the painting's
 * request. `RUNS` pages per profile (3), `PROBE_PAGES` at a time (4). Times
 * are from the painting being asked for, in seconds. It asserts nothing.
 */
const { chromium } = require('@playwright/test');

const URL_ = process.env.PROBE_URL ?? 'http://localhost:4201/?title=0';
const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];
const PAINTING = /square-v5\/base-[^/]*\.png/;
/** Chrome DevTools' own presets, then two links worse than any of them: kbit/s and round trip in ms. */
const PROFILES = {
    'slow 4G': { kbps: 1440, rttMs: 563 },
    '3G': { kbps: 400, rttMs: 2000 },
    'weak 3G': { kbps: 200, rttMs: 2000, fromPainting: true },
    '2G': { kbps: 100, rttMs: 2500, fromPainting: true },
};

async function run(browser, name) {
    const { kbps, rttMs, fromPainting } = PROFILES[name];
    const context = await browser.newContext({ viewport: { width: 423, height: 710 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    try {
        const page = await context.newPage();
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.enable');
        const tries = [];
        const byId = new Map();
        cdp.on('Network.requestWillBeSent', e => {
            if (!PAINTING.test(e.request.url)) return;
            const row = { at: e.timestamp, heard: [], end: null, failed: null };
            tries.push(row);
            byId.set(e.requestId, row);
        });
        const hear = e => byId.get(e.requestId)?.heard.push(e.timestamp);
        cdp.on('Network.responseReceived', hear);
        cdp.on('Network.dataReceived', hear);
        cdp.on('Network.loadingFinished', e => { const row = byId.get(e.requestId); if (row) row.end = e.timestamp; });
        cdp.on('Network.loadingFailed', e => { const row = byId.get(e.requestId); if (row) row.failed = `${e.errorText} at ${(e.timestamp - row.at).toFixed(1)} s`; });
        await page.goto(URL_, { waitUntil: 'commit' });
        await page.waitForFunction(() => !!window.__pmdTestApi, undefined, { timeout: 60_000 });
        await page.evaluate(async beats => {
            await window.__pmdTestApi.completeQuiz('Hardy', 'Charmander');
            for (const beat of beats) await window.__pmdTestApi.markStoryBeat(beat);
        }, BEATS);
        const play = page.getByRole('option', { name: /^play$/i });
        await play.waitFor({ timeout: 90_000 });
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
        const bytes = (kbps * 1000) / 8;
        const throttle = () => cdp.send('Network.emulateNetworkConditions', { offline: false, latency: rttMs, downloadThroughput: bytes, uploadThroughput: bytes });
        if (fromPainting) await page.route(PAINTING, async route => { await throttle(); await route.continue(); });
        else await throttle();
        const pressed = Date.now();
        await play.click({ timeout: 30_000 });
        const settled = () => tries.length > 0 && (tries.at(-1).end || tries.length > 2 && tries.at(-1).failed);
        for (const end = Date.now() + 50_000; Date.now() < end && !settled();) await new Promise(r => setTimeout(r, 250));
        return tries.length
            ? tries.map(t => {
                const marks = [t.at, ...t.heard, ...(t.end ? [t.end] : [])];
                const gaps = marks.slice(1).map((m, i) => m - marks[i]);
                const s = v => (v === undefined || v === null ? null : Number(v.toFixed(2)));
                return { firstByte: s(t.heard[0] && t.heard[0] - t.at), longestQuiet: s(Math.max(0, ...gaps)), whole: s(t.end && t.end - t.at), failed: t.failed };
            })
            : `never asked for in ${Math.round((Date.now() - pressed) / 1000)} s`;
    } catch (error) {
        return `failed: ${String(error.message).split('\n')[0]}`;
    } finally {
        await context.close();
    }
}

(async () => {
    const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(PROFILES);
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader'] });
    const queue = names.flatMap(name => Array.from({ length: Number(process.env.RUNS ?? 3) }, () => name));
    await Promise.all(Array.from({ length: Number(process.env.PROBE_PAGES ?? 4) }, async () => {
        for (let name = queue.shift(); name; name = queue.shift()) console.log(JSON.stringify({ profile: name, tries: await run(browser, name) }));
    }));
    await browser.close();
})();
