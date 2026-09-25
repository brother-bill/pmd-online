#!/usr/bin/env node
/* global process, URL, console, window -- a Node script (window is only read inside page.evaluate); docs/audit gets no Node globals from the lint config */
/**
 * Two real browsers pair through real Trystero and real relays, timed
 * (design doc 49 §4).
 *
 * `probe-signaling-relays.mjs` checks the relays one at a time from Node.
 * This probe runs the whole join: two Chromium pages each call `joinRoom`
 * with a relay list and a fresh room id, and it measures:
 *
 * - `relayMs`: `joinRoom` until the first relay socket is open
 * - `joinMs`: `joinRoom` until `onPeerJoin`, which is time-to-connect
 * - `route`: the selected ICE pair, reduced by the app's own
 *   `summarizeLinkStats`
 * - `pingMs`: five data-channel round trips after connecting (median)
 *
 * Scenarios:
 *   pinned     both sides on PARTY_SIGNALING_RELAYS (this build)
 *   legacy     both sides on LEGACY_DERIVED_RELAYS (every earlier build)
 *   mixed      one side each (a party that straddles the update)
 *   dead-first both on [strfry.openhoofd.nl, ...pinned]: a dead relay FIRST
 *              in the list must not delay or block pairing
 *   all-dead   both on known-broken relays only: must NOT pair, and must
 *              give up cleanly (the failure a player sees as "no one joins")
 *
 * Both pages share one machine, so the route is LAN-local (`direct-lan`,
 * or now and then `direct-nat` when ICE nominates a STUN pair first). What
 * this measures is SIGNALING and handshake time, not a real route. A
 * real NA-to-EU route has to be measured by two real players with the
 * diagnostics hook (doc 49 §3).
 *
 * Usage (from apps/pmd-online):
 *   node docs/audit/probe-party-connect.mjs                  # every scenario, 3 runs
 *   node docs/audit/probe-party-connect.mjs --runs 5 --only pinned,mixed --json
 */
import { chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
    const i = args.indexOf(name);
    return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const RUNS = Number(opt('--runs', '3'));
const CONNECT_TIMEOUT_MS = Number(opt('--timeout', '30000'));
const ONLY = opt('--only', '').split(',').filter(Boolean);

const appRoot = fileURLToPath(new URL('../../', import.meta.url));
const configSource = readFileSync(join(appRoot, 'src/app/shared/config/signaling.config.ts'), 'utf8');
const listOf = name => {
    const block = configSource.match(new RegExp(`export const ${name}[^=]*=\\s*\\[([\\s\\S]*?)\\]`));
    if (!block) throw new Error(`${name} not found in signaling.config.ts`);
    return [...block[1].matchAll(/'(wss:\/\/[^']+)'/g)].map(m => m[1]);
};
const PINNED = listOf('PARTY_SIGNALING_RELAYS');
const LEGACY = listOf('LEGACY_DERIVED_RELAYS');
const BROKEN = listOf('KNOWN_BROKEN_SIGNALING_RELAYS');

const SCENARIOS = [
    { name: 'pinned', a: PINNED, b: PINNED, expectPair: true },
    { name: 'legacy', a: LEGACY, b: LEGACY, expectPair: true },
    { name: 'mixed', a: LEGACY, b: PINNED, expectPair: true },
    { name: 'dead-first', a: ['wss://strfry.openhoofd.nl', ...PINNED], b: ['wss://strfry.openhoofd.nl', ...PINNED], expectPair: true },
    { name: 'all-dead', a: BROKEN, b: BROKEN, expectPair: false },
].filter(s => !ONLY.length || ONLY.includes(s.name));

// Serve Trystero's ESM straight from node_modules behind an import map. The
// pages run exactly the code the app ships, with no bundler in between.
const require = createRequire(join(appRoot, 'package.json'));
const pkgDir = (name, from) =>
    dirname(require.resolve(`${name}/package.json`, from ? { paths: [from] } : undefined));
const trysteroDir = pkgDir('trystero');
const nostrDir = pkgDir('@trystero-p2p/nostr', trysteroDir);
const coreDir = pkgDir('@trystero-p2p/core', nostrDir);
const nobleDir = pkgDir('@noble/secp256k1', nostrDir);
const MOUNTS = { trystero: trysteroDir, nostr: nostrDir, core: coreDir, noble: nobleDir };

const PAGE = `<!doctype html><meta charset="utf-8">
<script type="importmap">${JSON.stringify({
    imports: {
        trystero: '/m/trystero/dist/index.mjs',
        '@trystero-p2p/nostr': '/m/nostr/dist/index.mjs',
        '@trystero-p2p/core': '/m/core/dist/index.mjs',
        '@noble/secp256k1': '/m/noble/index.js',
    },
})}</script>
<script type="module">
import { joinRoom, getRelaySockets } from 'trystero';
import { summarizeLinkStats } from '/diag.js';
const sleep = ms => new Promise(r => setTimeout(r, ms));
window.runPeer = async ({ relays, roomId, timeoutMs }) => {
    const t0 = performance.now();
    const room = joinRoom({ appId: 'pmd-online-probe', relayConfig: { urls: relays } }, roomId);
    const ping = room.makeAction('ping');
    const pong = room.makeAction('pong');
    const pending = new Map();
    ping.onMessage = (id, { peerId }) => void pong.send(id, { target: peerId });
    pong.onMessage = id => pending.get(id)?.();
    let relayMs = null;
    const watchRelays = (async () => {
        while (relayMs === null && performance.now() - t0 < timeoutMs) {
            if (Object.values(getRelaySockets()).some(s => s.readyState === 1)) relayMs = Math.round(performance.now() - t0);
            else await sleep(20);
        }
    })();
    const peerId = await new Promise(resolve => {
        room.onPeerJoin = id => resolve(id);
        setTimeout(() => resolve(null), timeoutMs);
    });
    const joinMs = peerId ? Math.round(performance.now() - t0) : null;
    await watchRelays;
    let link = null;
    const pings = [];
    if (peerId) {
        for (let i = 0; i < 20 && (!link || link.route === 'unknown'); i++) {
            link = summarizeLinkStats(await room.getPeers()[peerId].getStats());
            if (link.route === 'unknown') await sleep(100);
        }
        for (let i = 0; i < 5; i++) {
            const id = Math.random().toString(36).slice(2);
            const sent = performance.now();
            const answered = new Promise(r => pending.set(id, r));
            void ping.send(id, { target: peerId });
            await Promise.race([answered, sleep(3000)]);
            pings.push(Math.round(performance.now() - sent));
        }
    }
    const openRelays = Object.values(getRelaySockets()).filter(s => s.readyState === 1).length;
    // Stay in the room long enough for the far side to finish ITS pings.
    await sleep(3000);
    void room.leave();
    return { relayMs, joinMs, route: link?.route ?? null, iceRttMs: link?.iceRttMs ?? null, pings, openRelays };
};
window.ready = true;
</script>`;

const diagSource = stripTypeScriptTypes(
    readFileSync(join(appRoot, 'src/app/shared/lib/multiplayer/connection-diagnostics.ts'), 'utf8'),
);

const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/') {
        res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
        return;
    }
    if (url.pathname === '/diag.js') {
        res.writeHead(200, { 'content-type': 'text/javascript' }).end(diagSource);
        return;
    }
    const [, m, mount, ...rest] = url.pathname.split('/');
    const root = m === 'm' ? MOUNTS[mount] : undefined;
    const file = root && normalize(join(root, ...rest));
    if (!file || !file.startsWith(root)) {
        res.writeHead(404).end();
        return;
    }
    try {
        res.writeHead(200, { 'content-type': 'text/javascript' }).end(readFileSync(file));
    } catch {
        res.writeHead(404).end();
    }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}/`;

// Without this flag Chromium hides host candidates behind mDNS names, which
// two pages on one headless box cannot resolve, and ICE falls back to
// hairpinning through STUN, which measures this box's NAT and not the game.
const browser = await chromium.launch({ args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });

async function page() {
    const context = await browser.newContext();
    const p = await context.newPage();
    await p.goto(origin);
    await p.waitForFunction(() => window.ready === true);
    return { context, page: p };
}

const median = xs => {
    const s = xs.filter(x => typeof x === 'number').sort((x, y) => x - y);
    return s.length ? s[Math.floor(s.length / 2)] : null;
};

const results = [];
for (const scenario of SCENARIOS) {
    for (let run = 0; run < RUNS; run++) {
        const roomId = `probe-${scenario.name}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const [a, b] = await Promise.all([page(), page()]);
        const [ra, rb] = await Promise.all([
            a.page.evaluate(opts => window.runPeer(opts), { relays: scenario.a, roomId, timeoutMs: CONNECT_TIMEOUT_MS }),
            b.page.evaluate(opts => window.runPeer(opts), { relays: scenario.b, roomId, timeoutMs: CONNECT_TIMEOUT_MS }),
        ]);
        await Promise.all([a.context.close(), b.context.close()]);
        const paired = ra.joinMs !== null && rb.joinMs !== null;
        results.push({
            scenario: scenario.name,
            run: run + 1,
            paired,
            asExpected: paired === scenario.expectPair,
            relayMs: Math.max(ra.relayMs ?? -1, rb.relayMs ?? -1),
            joinMs: paired ? Math.max(ra.joinMs, rb.joinMs) : null,
            route: ra.route,
            iceRttMs: ra.iceRttMs,
            pingMs: median(ra.pings),
            openRelays: `${ra.openRelays}/${scenario.a.length} + ${rb.openRelays}/${scenario.b.length}`,
        });
    }
}
await browser.close();
server.close();

if (args.includes('--json')) {
    console.log(JSON.stringify({ measuredAt: new Date().toISOString(), runs: RUNS, results }, null, 2));
} else {
    console.log(`party connect probe — ${RUNS} run(s) per scenario (both pages on this machine)\n`);
    console.table(results);
}
process.exitCode = results.every(r => r.asExpected) ? 0 : 1;
