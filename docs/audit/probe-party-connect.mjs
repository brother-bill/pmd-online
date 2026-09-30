#!/usr/bin/env node
/* global process, URL, console, window, setTimeout -- a Node script (window is only read inside page.evaluate); docs/audit gets no Node globals from the lint config */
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
 *   node docs/audit/probe-party-connect.mjs --runs 5 --only pinned,dead-first --json
 *
 * TURN allocations (doc 52 §2.3, `--allocations`). How many relay
 * allocations one client holds on coturn, idle and in a 2- and 4-player
 * party, which is what `user-quota` must be sized from. Each page joins one
 * room on the pinned relays with its OWN TURN REST username (minted here
 * exactly as api-time mints it: `<expiry>:<id>`, base64 HMAC-SHA1), passed
 * as `turnConfig` the way the game passes it. The probe reads the live
 * allocations per username from coturn's log (`ALLOCATE processed, success`
 * minus `delete:`) every 5 s over `--hold` ms, next to what the page itself
 * holds: open `RTCPeerConnection`s (through Trystero's `rtcPolyfill`) and
 * the relay candidates they gathered.
 *
 *   node docs/audit/probe-party-connect.mjs --allocations \
 *     --turn-urls 'turn:<ip>:3478?transport=udp,turn:<ip>:3478?transport=tcp' \
 *     --turn-secret <static-auth-secret> --turn-log <coturn stdout log> \
 *     [--sizes 1,2,4] [--hold 90000] [--json]
 *
 * against a coturn run with `use-auth-secret`, `static-auth-secret`,
 * `log-file=stdout`, `verbose`, `user-quota=0`, `total-quota=0` (so the
 * quota being sized is not the one doing the counting) and a `relay-ip` /
 * `listening-ip` Chromium will use: a non-loopback address of this box.
 */
import { chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';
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
const ALLOCATIONS = args.includes('--allocations');
const TURN_URLS = opt('--turn-urls', '').split(',').filter(Boolean);
const TURN_SECRET = opt('--turn-secret', '');
const TURN_LOG = opt('--turn-log', '');
const SIZES = opt('--sizes', '1,2,4').split(',').map(Number);
const HOLD_MS = Number(opt('--hold', '90000'));
if (ALLOCATIONS && (!TURN_URLS.length || !TURN_SECRET || !TURN_LOG)) {
    throw new Error('--allocations needs --turn-urls, --turn-secret and --turn-log');
}

const appRoot = fileURLToPath(new URL('../../', import.meta.url));
const configSource = readFileSync(join(appRoot, 'src/app/shared/config/signaling.config.ts'), 'utf8');
const listOf = name => {
    const block = configSource.match(new RegExp(`export const ${name}[^=]*=\\s*\\[([\\s\\S]*?)\\]`));
    if (!block) throw new Error(`${name} not found in signaling.config.ts`);
    return [...block[1].matchAll(/'(wss:\/\/[^']+)'/g)].map(m => m[1]);
};
const PINNED = listOf('PARTY_SIGNALING_RELAYS');
const BROKEN = listOf('KNOWN_BROKEN_SIGNALING_RELAYS');

const SCENARIOS = [
    { name: 'pinned', a: PINNED, b: PINNED, expectPair: true },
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
// --allocations: join, stay, and let Node sample. Every RTCPeerConnection
// Trystero builds goes through this subclass, so the page can say how many
// are open and how many relay candidates they gathered.
const pcs = new Set();
class CountedPeerConnection extends RTCPeerConnection {
    constructor(config) {
        super(config);
        this.relayCandidates = 0;
        this.addEventListener('icecandidate', e => {
            if (e.candidate && e.candidate.type === 'relay') this.relayCandidates++;
        });
        pcs.add(this);
    }
}
let heldRoom = null;
window.holdRoom = ({ relays, roomId, turnConfig }) => {
    heldRoom = joinRoom(
        { appId: 'pmd-online-probe', relayConfig: { urls: relays }, turnConfig, rtcPolyfill: CountedPeerConnection },
        roomId,
    );
};
window.pcStats = () => {
    const open = [...pcs].filter(pc => pc.signalingState !== 'closed');
    return {
        created: pcs.size,
        open: open.length,
        connected: open.filter(pc => pc.connectionState === 'connected').length,
        withRelay: open.filter(pc => pc.relayCandidates > 0).length,
        relayCandidates: open.reduce((n, pc) => n + pc.relayCandidates, 0),
        peers: heldRoom ? Object.keys(heldRoom.getPeers()).length : 0,
    };
};
window.leaveHeld = async () => {
    await heldRoom?.leave();
    heldRoom = null;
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

/** The TURN REST scheme api-time uses (doc 52 §2.4). */
function mintTurn(id) {
    const username = `${Math.floor(Date.now() / 1000) + 3600}:${id}`;
    const credential = createHmac('sha1', TURN_SECRET).update(username).digest('base64');
    return { urls: TURN_URLS, username, credential };
}

/** Live allocations per username, from coturn's verbose log. */
function liveAllocations() {
    const live = new Map();
    for (const line of readFileSync(TURN_LOG, 'utf8').split('\n')) {
        const made = line.match(/session (\d+): realm <[^>]*> user <([^>]+)>: incoming packet ALLOCATE processed, success/);
        if (made) {
            if (!live.has(made[2])) live.set(made[2], new Set());
            live.get(made[2]).add(made[1]);
            continue;
        }
        const gone = line.match(/session (\d+): delete: realm=<[^>]*>, username=<([^>]+)>/);
        if (gone) live.get(gone[2])?.delete(gone[1]);
    }
    return username => live.get(username)?.size ?? 0;
}

async function measureAllocations() {
    const rows = [];
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    for (const size of SIZES) {
        const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const roomId = `probe-turn-${size}-${runId}`;
        const clients = await Promise.all(Array.from({ length: size }, () => page()));
        const turns = clients.map((_, i) => mintTurn(`probe-${runId}-p${i + 1}`));
        await Promise.all(
            clients.map((c, i) =>
                c.page.evaluate(opts => window.holdRoom(opts), { relays: PINNED, roomId, turnConfig: [turns[i]] }),
            ),
        );
        const started = Date.now();
        const peak = clients.map(() => ({ coturn: 0, open: 0, withRelay: 0, relayCandidates: 0 }));
        let pairedAtMs = size === 1 ? 0 : null;
        let last = [];
        while (Date.now() - started < HOLD_MS) {
            await sleep(5000);
            const count = liveAllocations();
            last = await Promise.all(
                clients.map(async (c, i) => ({ ...(await c.page.evaluate(() => window.pcStats())), coturn: count(turns[i].username) })),
            );
            last.forEach((s, i) => {
                for (const key of Object.keys(peak[i])) peak[i][key] = Math.max(peak[i][key], s[key]);
            });
            if (pairedAtMs === null && last.every(s => s.peers === size - 1)) pairedAtMs = Date.now() - started;
        }
        await Promise.all(clients.map(c => c.page.evaluate(() => window.leaveHeld())));
        await sleep(3000);
        const afterLeave = liveAllocations();
        clients.forEach((_, i) => {
            rows.push({
                party: size,
                client: i + 1,
                pairedAtMs,
                peers: last[i].peers,
                coturnPeak: peak[i].coturn,
                coturnEnd: last[i].coturn,
                coturnAfterLeave: afterLeave(turns[i].username),
                pcOpenPeak: peak[i].open,
                pcWithRelayPeak: peak[i].withRelay,
                relayCandsPeak: peak[i].relayCandidates,
                pcCreated: last[i].created,
            });
        });
        await Promise.all(clients.map(c => c.context.close()));
    }
    return rows;
}

if (ALLOCATIONS) {
    const rows = await measureAllocations();
    await browser.close();
    server.close();
    if (args.includes('--json')) {
        console.log(JSON.stringify({ measuredAt: new Date().toISOString(), holdMs: HOLD_MS, turnUrls: TURN_URLS.length, rows }, null, 2));
    } else {
        console.log(`TURN allocation probe — hold ${HOLD_MS} ms, ${TURN_URLS.length} TURN URL(s) per client\n`);
        console.table(rows);
    }
    process.exit(0);
}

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
