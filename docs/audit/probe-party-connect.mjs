#!/usr/bin/env node
/* global process, URL, console, setTimeout, clearTimeout, Buffer, window -- a Node script (window is only read inside page.evaluate); docs/audit gets no Node globals from the lint config */
/**
 * Two real browsers pair through real Trystero and real relays, timed
 * (design doc 49 §4), in Chromium, WebKit or one of each (#1406).
 *
 * `probe-signaling-relays.mjs` checks the relays one at a time from Node.
 * This probe runs the whole join: two pages each call `joinRoom` with a relay
 * list and a room id, and it measures:
 *
 * - `relayMs`: `joinRoom` until the first relay socket is open
 * - `joinMs`: `joinRoom` until `onPeerJoin`, which is time-to-connect
 * - `route`: the selected ICE pair, reduced by the app's own
 *   `summarizeLinkStats`
 * - `pingMs`: five data-channel round trips after connecting (median), and
 *   whether EACH side had its pings answered (`bidirectional`)
 *
 * Every page builds its connections through the app's own observer
 * (`observePeerConnections`, `observed-peer-connection.ts`, the ticket-1
 * diagnostics the party room uses as Trystero's `rtcPolyfill`), so every row
 * also says, per side: how many connections started PAIRING, how many
 * connected or failed, the candidate types gathered by the pool and by the
 * pairing connections, the remote types the checks saw, and a bounded
 * timeline of ICE transitions relative to `joinRoom`. From those a row gets a
 * `diagnosis` per side:
 *
 *   paired              onPeerJoin fired and pings were answered
 *   no-signalling       no relay socket ever opened
 *   no-pairing          sockets open, but no connection ever left `new`:
 *                       nobody met (a different room, or no peer)
 *   ice-failed          SDP was exchanged and ICE or the connection reported
 *                       `failed`, or Trystero's `onJoinError` said it could
 *                       not connect after exchanging SDP
 *   pairing-incomplete  a connection started pairing and neither connected
 *                       nor failed inside the timeout
 *
 * Only enums, counts and millisecond offsets leave a page: no SDP, candidate
 * string, address, port, relay URL, room id or peer id.
 *
 * Scenarios:
 *   pinned     cold join: two fresh pages on PARTY_SIGNALING_RELAYS
 *   dead-first both on [strfry.openhoofd.nl, ...pinned]: a dead relay FIRST
 *              in the list must not delay or block pairing
 *   all-dead   both on known-broken relays only: must NOT pair, and must
 *              give up cleanly (the failure a player sees as "no one joins")
 *   mismatch   (#1406) the same relays, DIFFERENT room ids, as two players
 *              holding different codes would be: must not pair, and the
 *              diagnosis must read `no-pairing`, not a network failure
 *   signalling-blocked  (#1406) B's context closes every WebSocket it opens
 *              (a network that blocks the relays): must not pair, and B
 *              must read `no-signalling`
 *   ice-blocked  (#1406) a controlled ICE failure with signalling intact: B
 *              is given `iceTransportPolicy: 'relay'` and no TURN server, so
 *              it can gather nothing. SDP still crosses; ICE cannot connect.
 *              Must not pair, and must read `ice-failed` or
 *              `pairing-incomplete`, never `no-pairing`. TEST-ONLY: the app
 *              never sets an ICE policy.
 *   reload     (doc 52 §3.2) A and B pair on the pinned relays; B's page
 *              RELOADS (a new document, so a new selfId) and joins again.
 *              B leaves on pagehide, as the app now does. Measures
 *              `rejoinMs` (the new B's join until it pairs with A) and
 *              `goodbyeMs` (the reload until A drops the old id). Chromium
 *              also fires beforeunload, where Trystero leaves on its own, so
 *              `goodbyeMs` here is the best case; iOS Safari is why the app
 *              does it on pagehide.
 *   same-id-retry  (doc 52 §3.2 cause 2) the old rejoin loop: A and B pair,
 *              then B leaves and re-joins the same room from the SAME page
 *              (same selfId) 1 s later. Measures `rejoinMs` for that second
 *              join, which is the hazard the one-window rejoin removed.
 *              Measure-only (asExpected '-'): on 2026-09-30, 5 of 9 runs
 *              went half-open, A seeing the id back within ~20 ms and B
 *              never pairing inside the 30 s timeout.
 *
 * With a local TURN server (`--coturn`, or `--turn-urls` + `--turn-secret`):
 *   turn-default       both sides get TURN credentials, default ICE policy:
 *                      reports whether relay candidates were GATHERED and
 *                      which pair was SELECTED (on one box, never the relay)
 *   turn-forced-relay  the same with `iceTransportPolicy: 'relay'` on both
 *                      sides, a TEST-ONLY diagnostic that proves the relay
 *                      path works end to end; production never sets it
 *   turn-late          the app's late-credential path: A joins with NO
 *                      turnConfig (TurnCredentialsService answered null at
 *                      its 1.5 s bound), then 2 s later replaces
 *                      `config.turnConfig` the way `applyTurnCredentials()`
 *                      does; B joins after that. Both forced-relay, so the
 *                      row shows whether the connection A actually used had
 *                      TURN. `aOffered` says whether A's POOLED offer was
 *                      the one used (Trystero: the lower selfId offers).
 *                      Measure-only.
 *   --coturn-no-stun   start the local coturn with `--no-stun`. On one box a
 *                      local STUN answer is a LAN address, which hands every
 *                      engine a working srflx pair and hides whether ICE
 *                      would have fallen back to the relay.
 *
 * Browsers (#1406):
 *   --browsers chromium          both pages Chromium (the default)
 *   --browsers webkit            both pages WebKit
 *   --browsers chromium,webkit   A Chromium, B WebKit (mixed)
 *   --mdns default               (the default) each engine's NORMAL host
 *                                candidate handling: mDNS names, as players
 *                                have them
 *   --mdns disabled              LEGACY Chromium comparison only:
 *                                `--disable-features=WebRtcHideLocalIpsWithMdns`,
 *                                which this probe always passed before #1406.
 *                                Rows say so in their `mdns` column.
 *   --processes shared           (the default, as before #1406) both pages
 *                                are contexts of ONE browser per engine, so
 *                                they share its network service, and with it
 *                                Chromium's mDNS responder
 *   --processes separate         A and B each get their own browser process:
 *                                the nearer stand-in for two devices
 *   --webkit-executable <path>   a WebKit launcher to use instead of
 *                                Playwright's (also `PMD_WEBKIT_EXECUTABLE`),
 *                                for a box whose host libraries Playwright's
 *                                check refuses; skips that check.
 *
 * Both pages share one machine, so the route is LAN-local (`direct-lan`,
 * or now and then `direct-nat` when ICE nominates a STUN pair first). What
 * this measures is SIGNALING, the handshake and each ENGINE's behaviour, not
 * a real route, and not an iPhone on a carrier NAT. A real route has to be
 * measured by two real players with the diagnostics hook (doc 49 §3).
 *
 * Usage (from apps/pmd-online):
 *   node docs/audit/probe-party-connect.mjs                  # every scenario, 3 runs
 *   node docs/audit/probe-party-connect.mjs --runs 5 --only pinned,dead-first --json
 *   node docs/audit/probe-party-connect.mjs --browsers webkit --only pinned,mismatch --out r.json
 *   node docs/audit/probe-party-connect.mjs --coturn /path/to/turnserver --only turn-default,turn-forced-relay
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
 * `--coturn <turnserver>` starts exactly that, on a free port with a random
 * secret that lives only as long as the probe.
 */
import { chromium, webkit } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createHmac, randomBytes } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { networkInterfaces, platform, release, tmpdir } from 'node:os';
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
const COTURN = opt('--coturn', '');
let TURN_URLS = opt('--turn-urls', '').split(',').filter(Boolean);
let TURN_SECRET = opt('--turn-secret', '');
let TURN_LOG = opt('--turn-log', '');
const SIZES = opt('--sizes', '1,2,4').split(',').map(Number);
const HOLD_MS = Number(opt('--hold', '90000'));
const ENGINES = opt('--browsers', 'chromium').split(',').filter(Boolean);
const MDNS = opt('--mdns', 'default');
const WEBKIT_EXECUTABLE = opt('--webkit-executable', process.env.PMD_WEBKIT_EXECUTABLE ?? '');
const OUT = opt('--out', '');
const PROCESSES = opt('--processes', 'shared');
const LAUNCHERS = { chromium, webkit };
if (ENGINES.length < 1 || ENGINES.length > 2 || ENGINES.some(e => !LAUNCHERS[e])) {
    throw new Error('--browsers takes chromium, webkit, or two of them as A,B');
}
if (!['default', 'disabled'].includes(MDNS)) throw new Error('--mdns takes default or disabled');
if (!['shared', 'separate'].includes(PROCESSES)) throw new Error('--processes takes shared or separate');
if (MDNS === 'disabled' && ENGINES.some(e => e !== 'chromium')) {
    throw new Error('--mdns disabled is the legacy CHROMIUM comparison; WebKit has no such switch');
}
const ENGINE_A = ENGINES[0];
const ENGINE_B = ENGINES[1] ?? ENGINES[0];
/** How every row names its host-candidate handling. */
const MDNS_LABEL = MDNS === 'default' ? 'default' : 'disabled (legacy Chromium comparison)';

const appRoot = fileURLToPath(new URL('../../', import.meta.url));
const configSource = readFileSync(join(appRoot, 'src/app/features/multiplayer/config/signaling.config.ts'), 'utf8');
const listOf = name => {
    const block = configSource.match(new RegExp(`export const ${name}[^=]*=\\s*\\[([\\s\\S]*?)\\]`));
    if (!block) throw new Error(`${name} not found in signaling.config.ts`);
    return [...block[1].matchAll(/'(wss:\/\/[^']+)'/g)].map(m => m[1]);
};
const PINNED = listOf('PARTY_SIGNALING_RELAYS');
const BROKEN = listOf('KNOWN_BROKEN_SIGNALING_RELAYS');
const FORCED_RELAY = { iceTransportPolicy: 'relay' };

// ─── a local coturn, for the TURN scenarios (`--coturn`) ───

/** The first non-loopback IPv4 of this box: what coturn listens and relays on. */
function boxAddress() {
    for (const list of Object.values(networkInterfaces())) {
        for (const nic of list ?? []) if (nic.family === 'IPv4' && !nic.internal) return nic.address;
    }
    throw new Error('--coturn needs a non-loopback IPv4 address on this box');
}

let coturn = null;
if (COTURN) {
    const ip = boxAddress();
    const port = 30000 + Math.floor(Math.random() * 20000);
    TURN_SECRET = randomBytes(24).toString('hex');
    TURN_LOG = join(tmpdir(), `probe-coturn-${process.pid}.log`);
    TURN_URLS = [`turn:${ip}:${port}?transport=udp`, `turn:${ip}:${port}?transport=tcp`];
    const log = [];
    coturn = spawn(COTURN, [
        '-n', '--no-cli', '--no-tls', '--no-dtls', '--fingerprint', ...(args.includes('--coturn-no-stun') ? ['--no-stun'] : []), '--realm=probe.invalid',
        `--listening-ip=${ip}`, `--relay-ip=${ip}`, `--listening-port=${port}`,
        '--min-port=49160', '--max-port=49400',
        '--use-auth-secret', `--static-auth-secret=${TURN_SECRET}`,
        '--user-quota=0', '--total-quota=0', '--log-file=stdout', '--verbose', '--simple-log',
        `--pidfile=${join(tmpdir(), `probe-coturn-${process.pid}.pid`)}`, `--userdb=${join(tmpdir(), `probe-coturn-${process.pid}.db`)}`,
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    coturn.stdout.on('data', chunk => {
        log.push(chunk);
        writeFileSync(TURN_LOG, Buffer.concat(log));
    });
    await new Promise((resolve, reject) => {
        // A coturn that never came up is killed here, or it outlives the probe.
        const timer = setTimeout(() => {
            coturn.kill('SIGKILL');
            rmSync(TURN_LOG, { force: true });
            reject(new Error('coturn did not start within 10s'));
        }, 10_000);
        const check = () => {
            if (/turn server id=\d+ created/.test(Buffer.concat(log).toString())) {
                clearTimeout(timer);
                resolve();
            } else setTimeout(check, 100);
        };
        coturn.once('exit', code => reject(new Error(`coturn exited (${code})`)));
        check();
    });
}
if (ALLOCATIONS && (!TURN_URLS.length || !TURN_SECRET || !TURN_LOG)) {
    throw new Error('--allocations needs --coturn, or --turn-urls, --turn-secret and --turn-log');
}
const HAS_TURN = TURN_URLS.length > 0 && TURN_SECRET !== '';

const SCENARIOS = [
    { name: 'pinned', a: PINNED, b: PINNED, expectPair: true },
    { name: 'dead-first', a: ['wss://strfry.openhoofd.nl', ...PINNED], b: ['wss://strfry.openhoofd.nl', ...PINNED], expectPair: true },
    { name: 'all-dead', a: BROKEN, b: BROKEN, expectPair: false },
    { name: 'mismatch', a: PINNED, b: PINNED, otherRoom: true, expectPair: false },
    { name: 'signalling-blocked', a: PINNED, b: PINNED, blockB: true, expectPair: false },
    { name: 'ice-blocked', a: PINNED, b: PINNED, rtcB: FORCED_RELAY, expectPair: false },
    // Measure-only: Trystero's TEST-ONLY mDNS-to-loopback rewrite on both
    // sides. Pairing here and not in `pinned` says this box cannot resolve
    // the engine's `.local` host names; it says nothing about a phone.
    { name: 'mdns-loopback', a: PINNED, b: PINNED, mdnsLoopback: true, measureOnly: true },
    { name: 'reload', kind: 'reload', a: PINNED, b: PINNED, expectPair: true },
    // Measured, not asserted: it demonstrates a hazard, and whether a run
    // trips it is a coin flip.
    { name: 'same-id-retry', kind: 'same-id-retry', a: PINNED, b: PINNED, measureOnly: true },
    ...(HAS_TURN
        ? [
              { name: 'turn-default', a: PINNED, b: PINNED, turn: true, expectPair: true },
              { name: 'turn-forced-relay', a: PINNED, b: PINNED, turn: true, rtcA: FORCED_RELAY, rtcB: FORCED_RELAY, expectPair: true },
              { name: 'turn-late', a: PINNED, b: PINNED, turn: true, lateTurnA: true, rtcA: FORCED_RELAY, rtcB: FORCED_RELAY, measureOnly: true },
          ]
        : []),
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
import { joinRoom, getRelaySockets, selfId } from 'trystero';
import { summarizeLinkStats, joinFailureCategory } from '/diag.js';
import { observePeerConnections, emptyCandidateCounts } from '/observer.js';
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Every connection this page builds goes through the app's own observer
// (ticket 1). Its snapshots are enums and counts by construction; the probe
// keeps them, a bounded report list, and the pool's gathered types.
let t0 = performance.now();
const at = () => Math.round(performance.now() - t0);
const watched = [];
const reports = [];
const poolGathered = emptyCandidateCounts();
// Counts of the remote candidates Trystero handed each connection, by type,
// with mDNS (\`.local\`) hosts apart, and how many the browser refused. Read
// from the candidate's \`typ\` token and whether its address ends in \`.local\`;
// the candidate string itself never leaves this function.
const remoteApplied = { host: 0, hostMdns: 0, srflx: 0, prflx: 0, relay: 0, refused: 0 };
class CountedRemote extends RTCPeerConnection {
    async addIceCandidate(candidate) {
        const line = typeof candidate?.candidate === 'string' ? candidate.candidate : '';
        const type = line.match(/ typ (host|srflx|prflx|relay)/)?.[1];
        if (type === 'host' && /\\.local /.test(line)) remoteApplied.hostMdns++;
        else if (type) remoteApplied[type]++;
        try {
            return await super.addIceCandidate(candidate);
        } catch (error) {
            remoteApplied.refused++;
            throw error;
        }
    }
}
const Observed = observePeerConnections(CountedRemote, {
    watch: (pc, snapshot) => { snapshot.pc = 'pc' + (watched.length + 1); watched.push({ pc, snapshot, born: at() }); },
    gathered: counts => { for (const k of Object.keys(poolGathered)) poolGathered[k] += counts[k]; },
    report: (pc, r) => { if (reports.length < 64) reports.push({ t: at(), pc: watched.find(w => w.pc === pc)?.snapshot.pc ?? '?', kind: r.kind, detail: r.detail }); },
});
// Transitions carry Date.now(); WebKit's timeOrigin drifts from it, so offsets
// are taken against a Date.now() read at the same moment as t0.
let wall0 = Date.now();
const wallToRel = wall => Math.round(wall - wall0);
window.observed = () => {
    const pairing = watched.filter(w => w.snapshot.pairing);
    const sum = side => pairing.reduce((acc, w) => { for (const k of Object.keys(acc)) acc[k] += w.snapshot[side][k]; return acc; }, emptyCandidateCounts());
    const firstPairing = pairing.map(w => w.snapshot.transitions.find(t => (t.kind === 'ice' || t.kind === 'connection') && t.state !== 'new')).filter(Boolean).map(t => wallToRel(t.at));
    return {
        created: watched.length,
        pairing: pairing.length,
        connected: pairing.filter(w => w.snapshot.connection === 'connected' || w.snapshot.ice === 'connected' || w.snapshot.ice === 'completed').length,
        failed: pairing.filter(w => w.snapshot.connection === 'failed' || w.snapshot.ice === 'failed').length,
        firstPairingMs: firstPairing.length ? Math.min(...firstPairing) : null,
        poolGathered: { ...poolGathered },
        pairingLocal: sum('local'),
        pairingRemote: sum('remote'),
        timeline: pairing.slice(0, 4).map(w => ({ pc: w.snapshot.pc, transitions: w.snapshot.transitions.filter(t => t.kind !== 'signalling').slice(0, 12).map(t => ({ t: wallToRel(t.at), kind: t.kind, state: t.state })) })),
        reports: reports.slice(0, 32),
        remoteApplied: { ...remoteApplied },
    };
};
window.runPeer = async ({ relays, roomId, timeoutMs, turnConfig, rtcConfig, lateTurn, mdnsLoopback }) => {
    t0 = performance.now();
    wall0 = Date.now();
    const config = { appId: 'pmd-online-probe', relayConfig: { urls: relays }, rtcPolyfill: Observed };
    if (turnConfig && !lateTurn) config.turnConfig = turnConfig;
    if (rtcConfig) config.rtcConfig = rtcConfig;
    // Trystero's own TEST-ONLY switch: rewrite every \`.local\` host candidate
    // to 127.0.0.1, so two pages on one box pair without resolving mDNS.
    if (mdnsLoopback) config._test_only_mdnsHostFallbackToLoopback = true;
    const joinErrors = [];
    const room = joinRoom(config, roomId, { onJoinError: d => joinErrors.push({ t: at(), category: joinFailureCategory(d.error) }) });
    // applyTurnCredentials(): a late set replaces the SAME config object.
    if (lateTurn) setTimeout(() => { config.turnConfig = turnConfig; }, lateTurn.afterMs);
    const ping = room.makeAction('ping');
    const pong = room.makeAction('pong');
    const pending = new Map();
    ping.onMessage = (id, { peerId }) => void pong.send(id, { target: peerId });
    pong.onMessage = id => pending.get(id)?.();
    let relayMs = null;
    const watchRelays = (async () => {
        while (relayMs === null && performance.now() - t0 < timeoutMs) {
            if (Object.values(getRelaySockets()).some(s => s.readyState === 1)) relayMs = at();
            else await sleep(20);
        }
    })();
    const peerId = await new Promise(resolve => {
        room.onPeerJoin = id => resolve(id);
        setTimeout(() => resolve(null), timeoutMs);
    });
    const joinMs = peerId ? at() : null;
    await watchRelays;
    let link = null;
    const pings = [];
    let answered = 0;
    if (peerId) {
        for (let i = 0; i < 20 && (!link || link.route === 'unknown'); i++) {
            link = summarizeLinkStats(await room.getPeers()[peerId].getStats());
            if (link.route === 'unknown') await sleep(100);
        }
        for (let i = 0; i < 5; i++) {
            const id = Math.random().toString(36).slice(2);
            const sent = performance.now();
            let ok = false;
            const replied = new Promise(r => pending.set(id, () => { ok = true; r(); }));
            void ping.send(id, { target: peerId });
            await Promise.race([replied, sleep(3000)]);
            if (ok) { answered++; pings.push(Math.round(performance.now() - sent)); }
        }
    }
    const sockets = Object.values(getRelaySockets());
    const openRelays = sockets.filter(s => s.readyState === 1).length;
    // Stay in the room long enough for the far side to finish ITS pings.
    await sleep(3000);
    const observed = window.observed();
    void room.leave();
    return {
        relayMs, joinMs, route: link?.route ?? null, localCandidate: link?.localCandidate ?? null,
        remoteCandidate: link?.remoteCandidate ?? null, relayProtocol: link?.relayProtocol ?? null,
        iceRttMs: link?.iceRttMs ?? null, pings, answered, openRelays, socketCount: sockets.length,
        joinErrors: joinErrors.slice(0, 4), observed, lowSelfId: selfId,
    };
};
// A room held across evaluate calls, for the reload scenarios and for
// --allocations. Events carry Date.now() so Node can line them up with a
// reload it performed. Given a turnConfig, every RTCPeerConnection Trystero
// builds goes through a counting subclass, so the page can say how many are
// open and how many relay candidates they gathered.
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
let held = null;
const heldEvents = [];
window.holdRoom = ({ relays, roomId, turnConfig }) => {
    const config = { appId: 'pmd-online-probe', relayConfig: { urls: relays } };
    held = joinRoom(turnConfig ? { ...config, turnConfig, rtcPolyfill: CountedPeerConnection } : { ...config, rtcPolyfill: Observed }, roomId);
    held.onPeerJoin = id => heldEvents.push({ kind: 'join', id, at: Date.now() });
    held.onPeerLeave = id => heldEvents.push({ kind: 'leave', id, at: Date.now() });
    return selfId;
};
window.heldEvents = () => heldEvents.slice();
window.pcStats = () => {
    const open = [...pcs].filter(pc => pc.signalingState !== 'closed');
    return {
        created: pcs.size,
        open: open.length,
        connected: open.filter(pc => pc.connectionState === 'connected').length,
        withRelay: open.filter(pc => pc.relayCandidates > 0).length,
        relayCandidates: open.reduce((n, pc) => n + pc.relayCandidates, 0),
        peers: held ? Object.keys(held.getPeers()).length : 0,
    };
};
window.leaveHeld = async () => {
    const room = held;
    held = null;
    await room?.leave();
};
// PartyRejoinService's goodbye: leave the room on pagehide.
window.goodbyeOnPagehide = () => addEventListener('pagehide', () => void held?.leave(), { once: true });
window.waitPeer = async ({ since, timeoutMs }) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const join = heldEvents.find(e => e.kind === 'join' && e.at >= since);
        if (join) return join.at;
        await sleep(20);
    }
    return null;
};
window.ready = true;
</script>`;

const strip = path => stripTypeScriptTypes(readFileSync(join(appRoot, path), 'utf8'));
const diagSource = strip('src/app/features/multiplayer/lib/connection-diagnostics.ts');
const balanceSource = strip('src/app/shared/config/balance.config.ts');
const observerSource = strip('src/app/features/multiplayer/lib/observed-peer-connection.ts')
    .replace(/from '\.\/connection-diagnostics'/, "from '/diag.js'")
    // Any depth: the feature folders moved it (src/app/shared/config since
    // the restructure), and a stale path left the page never ready.
    .replace(/from '(?:\.\.\/)+(?:shared\/)?config\/balance\.config'/, "from '/balance.js'");
const SCRIPTS = { '/diag.js': diagSource, '/balance.js': balanceSource, '/observer.js': observerSource };

const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/') {
        res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
        return;
    }
    if (SCRIPTS[url.pathname] !== undefined) {
        res.writeHead(200, { 'content-type': 'text/javascript' }).end(SCRIPTS[url.pathname]);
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

// mDNS is each engine's own default unless `--mdns disabled` asks for the
// legacy Chromium comparison: that flag makes Chromium publish raw host
// addresses, which two pages on one headless box can then pair over without
// resolving a `.local` name. It is NOT how a player's browser behaves.
async function launch(engine) {
    if (engine === 'chromium') {
        return chromium.launch(MDNS === 'disabled' ? { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] } : {});
    }
    if (WEBKIT_EXECUTABLE) process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = '1';
    return webkit.launch(WEBKIT_EXECUTABLE ? { executablePath: WEBKIT_EXECUTABLE } : {});
}
const browsers = {};
for (const engine of new Set([ENGINE_A, ENGINE_B])) browsers[engine] = await launch(engine);
// `--processes separate`: B's engine gets a second browser of its own.
const browsersB = PROCESSES === 'separate' ? { [ENGINE_B]: await launch(ENGINE_B) } : browsers;

async function page(engine, { blockSignalling = false, side = 'a' } = {}) {
    const context = await (side === 'b' ? browsersB : browsers)[engine].newContext();
    // Every WebSocket this context opens is closed on the spot: the page's
    // own server is plain HTTP, so only the signalling relays are cut.
    if (blockSignalling) await context.routeWebSocket(() => true, socket => socket.close());
    const p = await context.newPage();
    await p.goto(origin);
    await p.waitForFunction(() => window.ready === true);
    return { context, page: p };
}

const median = xs => {
    const s = xs.filter(x => typeof x === 'number').sort((x, y) => x - y);
    return s.length ? s[Math.floor(s.length / 2)] : null;
};

const sleep = ms => new Promise(r => setTimeout(r, ms));
const hold = (p, relays, roomId) => p.page.evaluate(opts => window.holdRoom(opts), { relays, roomId });
const waitPeer = (p, since) =>
    p.page.evaluate(opts => window.waitPeer(opts), { since, timeoutMs: CONNECT_TIMEOUT_MS });

/** One side's verdict, from what its own page observed (see the header). */
function diagnose(side) {
    if (side.joinMs !== null && side.answered > 0) return 'paired';
    if (side.relayMs === null) return 'no-signalling';
    // Trystero's own "could not connect after exchanging SDP" outranks the
    // observer: a connection with no candidate on one side never leaves
    // `new`, so it is never counted as pairing, yet SDP did cross.
    if (side.observed.failed > 0 || side.joinErrors.some(e => e.category === 'pairing')) return 'ice-failed';
    if (side.observed.pairing === 0) return 'no-pairing';
    return 'pairing-incomplete';
}

/** What a row keeps of one side: enums, counts and offsets only. */
function sideSummary(side) {
    const o = side.observed;
    return {
        diagnosis: diagnose(side),
        relayMs: side.relayMs,
        joinMs: side.joinMs,
        openRelays: `${side.openRelays}/${side.socketCount}`,
        pingsAnswered: side.answered,
        route: side.route,
        selectedPair: side.localCandidate ? `${side.localCandidate}->${side.remoteCandidate}` : null,
        relayProtocol: side.relayProtocol,
        joinErrors: side.joinErrors,
        connections: { created: o.created, pairing: o.pairing, connected: o.connected, failed: o.failed },
        firstPairingMs: o.firstPairingMs,
        poolGathered: o.poolGathered,
        pairingLocal: o.pairingLocal,
        pairingRemote: o.pairingRemote,
        remoteApplied: o.remoteApplied,
        timeline: o.timeline,
        reports: o.reports,
    };
}

/**
 * B pairs with A, then comes back as a new join: after a real page reload
 * (`reload`), or after leaving and re-joining from the same page with the
 * same selfId (`same-id-retry`, the loop doc 52 §3.2 cause 2 removed).
 */
async function rejoinRun(scenario, roomId) {
    const [a, b] = await Promise.all([page(ENGINE_A), page(ENGINE_B, { side: 'b' })]);
    try {
        await hold(a, scenario.a, roomId);
        const firstStart = Date.now();
        const oldId = await hold(b, scenario.b, roomId);
        const firstAt = await waitPeer(b, firstStart);
        if (firstAt === null) return { paired: false, rejoined: false };
        // Both ends have to have activated the link before B goes.
        await waitPeer(a, firstStart);

        const goneAt = Date.now();
        if (scenario.kind === 'reload') {
            await b.page.evaluate(() => window.goodbyeOnPagehide());
            await b.page.reload();
            await b.page.waitForFunction(() => window.ready === true);
        } else {
            await b.page.evaluate(() => window.leaveHeld());
            await sleep(1_000); // the old loop's first backoff
        }
        const againStart = Date.now();
        const newId = await hold(b, scenario.b, roomId);
        const againAt = await waitPeer(b, againStart);
        // Give A a moment to report the old id's departure if it has not yet.
        await sleep(500);
        const events = await a.page.evaluate(() => window.heldEvents());
        const oldLeave = events.find(e => e.kind === 'leave' && e.id === oldId && e.at >= goneAt);
        const newJoin = events.find(e => e.kind === 'join' && e.id === newId && e.at >= againStart);
        const [obsA, obsB] = await Promise.all([a.page.evaluate(() => window.observed()), b.page.evaluate(() => window.observed())]);
        return {
            paired: true,
            joinMs: firstAt - firstStart,
            rejoined: againAt !== null,
            rejoinMs: againAt === null ? null : againAt - againStart,
            aSawRejoinMs: newJoin ? newJoin.at - againStart : null,
            goodbyeMs: oldLeave ? oldLeave.at - goneAt : null,
            sameId: newId === oldId,
            connections: {
                a: { created: obsA.created, pairing: obsA.pairing, connected: obsA.connected, failed: obsA.failed },
                b: { created: obsB.created, pairing: obsB.pairing, connected: obsB.connected, failed: obsB.failed },
            },
        };
    } finally {
        await Promise.all([a.context.close(), b.context.close()]);
    }
}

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
    for (const size of SIZES) {
        const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const roomId = `probe-turn-${size}-${runId}`;
        const clients = await Promise.all(Array.from({ length: size }, () => page(ENGINE_A)));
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

async function closeAll() {
    await Promise.all([...new Set([...Object.values(browsers), ...Object.values(browsersB)])].map(b => b.close()));
    server.close();
    if (coturn && coturn.exitCode === null) {
        await new Promise(resolve => {
            coturn.once('exit', resolve);
            coturn.kill('SIGTERM');
        });
    }
    // The log holds TURN usernames; nothing of this run's coturn outlives it.
    if (COTURN) for (const ext of ['log', 'pid', 'db']) rmSync(join(tmpdir(), `probe-coturn-${process.pid}.${ext}`), { force: true });
}

/** Versions a reader needs to reproduce a row, and nothing about the box's network. */
function environment() {
    const pkgVersion = (dir) => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version;
    let commit = null;
    try {
        commit = execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { cwd: appRoot }).toString().trim();
    } catch {
        // Not a checkout: leave it null rather than guess.
    }
    return {
        commit,
        node: process.version,
        os: `${platform()} ${release()}`,
        playwright: pkgVersion(dirname(require.resolve('@playwright/test/package.json'))),
        trystero: pkgVersion(trysteroDir),
        trysteroCore: pkgVersion(coreDir),
        browsers: Object.fromEntries(Object.entries(browsers).map(([engine, b]) => [engine, b.version()])),
        webkitLauncher: WEBKIT_EXECUTABLE ? 'custom (host libraries extracted locally)' : 'playwright',
        coturn: COTURN ? 'local, test secret, this run only' : TURN_URLS.length ? 'external (--turn-urls)' : null,
    };
}

function emit(payload, table) {
    const json = JSON.stringify(payload, null, 2);
    if (OUT) writeFileSync(OUT, `${json}\n`);
    if (args.includes('--json')) console.log(json);
    else table();
}

if (ALLOCATIONS) {
    const rows = await measureAllocations();
    const env = environment();
    await closeAll();
    emit({ measuredAt: new Date().toISOString(), environment: env, holdMs: HOLD_MS, turnUrls: TURN_URLS.length, rows }, () => {
        console.log(`TURN allocation probe — hold ${HOLD_MS} ms, ${TURN_URLS.length} TURN URL(s) per client\n`);
        console.table(rows);
    });
    process.exit(0);
}

const results = [];
for (const scenario of SCENARIOS) {
    for (let run = 0; run < RUNS; run++) {
        const roomId = `probe-${scenario.name}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const base = { scenario: scenario.name, run: run + 1, engines: `${ENGINE_A}/${ENGINE_B}`, mdns: MDNS_LABEL, processes: PROCESSES };
        if (scenario.kind) {
            const r = await rejoinRun(scenario, roomId);
            results.push({
                ...base,
                paired: r.paired,
                asExpected: scenario.measureOnly ? '-' : r.paired && r.rejoined,
                joinMs: r.joinMs ?? null,
                rejoinMs: r.rejoinMs ?? null,
                aSawRejoinMs: r.aSawRejoinMs ?? null,
                goodbyeMs: r.goodbyeMs ?? null,
                sameId: r.sameId ?? null,
                connections: r.connections ?? null,
            });
            continue;
        }
        const [a, b] = await Promise.all([page(ENGINE_A), page(ENGINE_B, { blockSignalling: scenario.blockB, side: 'b' })]);
        const turnA = scenario.turn ? [mintTurn(`probe-${run}-a`)] : undefined;
        const turnB = scenario.turn ? [mintTurn(`probe-${run}-b`)] : undefined;
        const optsA = { relays: scenario.a, roomId, timeoutMs: CONNECT_TIMEOUT_MS, turnConfig: turnA, rtcConfig: scenario.rtcA,
            lateTurn: scenario.lateTurnA ? { afterMs: 2000 } : undefined, mdnsLoopback: scenario.mdnsLoopback };
        const optsB = { relays: scenario.b, roomId: scenario.otherRoom ? `${roomId}-other` : roomId, timeoutMs: CONNECT_TIMEOUT_MS,
            turnConfig: turnB, rtcConfig: scenario.rtcB, mdnsLoopback: scenario.mdnsLoopback };
        const runA = a.page.evaluate(opts => window.runPeer(opts), optsA);
        // turn-late: B arrives only after A's late set has replaced its config.
        if (scenario.lateTurnA) await sleep(3000);
        const [ra, rb] = await Promise.all([runA, b.page.evaluate(opts => window.runPeer(opts), optsB)]);
        await Promise.all([a.context.close(), b.context.close()]);
        const paired = ra.joinMs !== null && rb.joinMs !== null;
        const sa = sideSummary(ra);
        const sb = sideSummary(rb);
        results.push({
            ...base,
            paired,
            bidirectional: ra.answered > 0 && rb.answered > 0,
            asExpected: scenario.measureOnly ? '-' : paired === scenario.expectPair,
            diagnosis: `${sa.diagnosis} / ${sb.diagnosis}`,
            relayMs: Math.max(ra.relayMs ?? -1, rb.relayMs ?? -1),
            joinMs: paired ? Math.max(ra.joinMs, rb.joinMs) : null,
            route: ra.route,
            selectedPair: sa.selectedPair,
            iceRttMs: ra.iceRttMs,
            pingMs: median(ra.pings),
            openRelays: `${sa.openRelays} + ${sb.openRelays}`,
            ...(scenario.lateTurnA ? { aOffered: ra.lowSelfId < rb.lowSelfId } : {}),
            a: sa,
            b: sb,
        });
    }
}
const env = environment();
await closeAll();

emit({ measuredAt: new Date().toISOString(), environment: env, runs: RUNS, timeoutMs: CONNECT_TIMEOUT_MS, results }, () => {
    console.log(`party connect probe — ${ENGINE_A}/${ENGINE_B}, mDNS ${MDNS_LABEL}, ${PROCESSES} browser processes, ${RUNS} run(s) per scenario (both pages on this machine)\n`);
    // eslint-disable-next-line no-unused-vars -- the per-side detail is for --json/--out
    console.table(results.map(({ a, b, connections, ...row }) => row));
});
process.exitCode = results.every(r => r.asExpected !== false) ? 0 : 1;
