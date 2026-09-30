#!/usr/bin/env node
/* global process, URL, performance, WebSocket, setTimeout, clearTimeout, console -- a Node script; docs/audit gets no Node globals from the lint config */
/**
 * Probe the Nostr relays Trystero uses for party SIGNALING — and only that.
 *
 * A party's traffic has two legs that fail differently (doc 10 §2.4):
 *
 * - **Signaling**: finding the room and swapping SDP offers/answers. Trystero
 *   does this over public Nostr relays (WebSocket). It is on the clock only
 *   while two players are pairing; once the WebRTC data channel is open, not
 *   one game message goes through a relay.
 * - **The data channel**: every presence heartbeat, intent and floor event
 *   after that, peer to peer (or via TURN, which we do not configure yet).
 *
 * This script measures the first leg from wherever it runs. For each relay it
 * opens two sockets and does what Trystero does: one subscribes to a topic,
 * the other publishes a signed ephemeral event (kind 20000-29999) on it. It
 * records:
 *
 * - `open`   — DNS + TCP + TLS + WebSocket upgrade, per socket
 * - `echo`   — publish on B → delivered on A (one trip through the relay,
 *              both ends here, so ~ one round trip to the relay)
 * - `ok`     — whether the relay ACCEPTED the event (NIP-01 `OK`). A relay
 *              that answers TLS but rejects ephemeral kinds, or wants auth or
 *              proof of work, cannot pair anyone, and only this step shows it.
 *
 * Nothing about the network path is printed: no IP, no port.
 *
 * Usage (from apps/pmd-online):
 *
 *   node docs/audit/probe-signaling-relays.mjs                 # the relays the app pins
 *   node docs/audit/probe-signaling-relays.mjs --all           # every Trystero default
 *   node docs/audit/probe-signaling-relays.mjs --relays wss://a,wss://b
 *   node docs/audit/probe-signaling-relays.mjs --trials 5 --json
 */
import { createEvent, defaultRelayUrls } from 'trystero';
import { readFileSync } from 'node:fs';
import { connect as tlsConnect } from 'node:tls';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const flag = name => args.includes(name);
const opt = (name, fallback) => {
    const i = args.indexOf(name);
    return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const TRIALS = Number(opt('--trials', '3'));
const TIMEOUT_MS = Number(opt('--timeout', '8000'));

/** The app's pinned list, read from source so the probe cannot drift from it. */
function pinnedRelays() {
    const file = fileURLToPath(
        new URL('../../src/app/shared/config/signaling.config.ts', import.meta.url),
    );
    const block = readFileSync(file, 'utf8').match(
        /export const PARTY_SIGNALING_RELAYS[^=]*=\s*\[([\s\S]*?)\]/,
    );
    if (!block) throw new Error('PARTY_SIGNALING_RELAYS not found in signaling.config.ts');
    return [...block[1].matchAll(/'(wss:\/\/[^']+)'/g)].map(m => m[1]);
}

const relays = opt('--relays', '')
    ? opt('--relays', '').split(',')
    : flag('--all')
      ? [...new Set([...pinnedRelays(), ...defaultRelayUrls])]
      : pinnedRelays();

const median = xs => {
    const s = xs.filter(x => typeof x === 'number').sort((a, b) => a - b);
    return s.length ? s[Math.floor(s.length / 2)] : null;
};
const kindFor = topic =>
    (topic.split('').reduce((a, c) => a + c.charCodeAt(0), 0) % 1e4) + 2e4;

/** Opens a socket; resolves with its open time, rejects with a sanitized reason. */
function open(url) {
    const started = performance.now();
    const socket = new WebSocket(url);
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            socket.close();
            reject(new Error('open timeout'));
        }, TIMEOUT_MS);
        socket.onopen = () => {
            clearTimeout(timer);
            resolve({ socket, openMs: Math.round(performance.now() - started) });
        };
        socket.onerror = event => {
            clearTimeout(timer);
            // Node's undici puts the TLS alert in `event.error.cause`; keep
            // the reason, drop anything that looks like an address.
            const cause = event?.error?.cause?.code ?? event?.error?.cause?.message
                ?? event?.error?.message ?? event?.message ?? 'socket error';
            reject(new Error(String(cause).replace(/\d+\.\d+\.\d+\.\d+(:\d+)?/g, '<addr>')));
        };
    });
}

/**
 * Node's WebSocket reports every failed upgrade as "non-101 status code",
 * whether TLS failed or the HTTP status was wrong. A bare TLS handshake with
 * the same SNI names the TLS alert (for example `unrecognized name`) or
 * shows TLS is fine and the failure is above it.
 */
function tlsReason(url) {
    const { hostname } = new URL(url);
    return new Promise(resolve => {
        const socket = tlsConnect({ host: hostname, port: 443, servername: hostname, timeout: TIMEOUT_MS });
        socket.once('secureConnect', () => {
            socket.destroy();
            resolve('TLS ok; WebSocket upgrade refused');
        });
        socket.once('timeout', () => {
            socket.destroy();
            resolve('TLS timeout');
        });
        socket.once('error', error => {
            const alert = /routines::(.+)$/.exec(error.message)?.[1];
            resolve(`TLS: ${alert ?? error.code ?? 'error'}`);
        });
    });
}

async function trial(url) {
    const topic = `pmd-probe-${Math.random().toString(36).slice(2)}`;
    // allSettled, not all: when one socket fails and the other opened (a
    // rate-limited relay.damus.io refuses some upgrades), the open one has to
    // be closed here, or it holds the process open after the table prints.
    const opened = await Promise.allSettled([open(url), open(url)]);
    const failed = opened.find(o => o.status === 'rejected');
    if (failed) {
        for (const o of opened) if (o.status === 'fulfilled') o.value.socket.close();
        const reason = /non-101|network error/.test(failed.reason.message) ? await tlsReason(url) : failed.reason.message;
        return { error: reason };
    }
    const [a, b] = opened.map(o => o.value);
    const subId = Math.random().toString(36).slice(2);
    const result = { openMs: Math.max(a.openMs, b.openMs), echoMs: null, ok: null, note: '' };
    try {
        await new Promise(resolve => {
            // EOSE says the subscription is live. Not every relay sends it,
            // so a short cap stands in for it rather than failing the relay.
            const cap = setTimeout(resolve, 1500);
            a.socket.onmessage = e => {
                const [type, id] = JSON.parse(String(e.data));
                if (type === 'EOSE' && id === subId) {
                    clearTimeout(cap);
                    resolve();
                }
            };
            a.socket.send(JSON.stringify([
                'REQ', subId,
                { kinds: [kindFor(topic)], since: Math.floor(Date.now() / 1000), '#x': [topic] },
            ]));
        });
        const event = await createEvent(topic, JSON.stringify({ probe: true }));
        await new Promise(resolve => {
            const sentAt = performance.now();
            const timer = setTimeout(() => {
                result.note ||= 'no delivery';
                resolve();
            }, TIMEOUT_MS);
            const settle = () => {
                if (result.echoMs !== null && result.ok !== null) {
                    clearTimeout(timer);
                    resolve();
                }
            };
            a.socket.onmessage = e => {
                const [type, id] = JSON.parse(String(e.data));
                if (type === 'EVENT' && id === subId) {
                    result.echoMs = Math.round(performance.now() - sentAt);
                    settle();
                }
            };
            b.socket.onmessage = e => {
                const [type, , accepted, reason] = JSON.parse(String(e.data));
                if (type === 'OK') {
                    result.ok = Boolean(accepted);
                    if (!accepted) result.note = String(reason ?? '').slice(0, 60);
                    settle();
                } else if (type === 'NOTICE' || type === 'AUTH') {
                    result.note = `${type}`;
                }
            };
            b.socket.send(event);
        });
    } finally {
        a.socket.close();
        b.socket.close();
    }
    return result;
}

const rows = [];
for (const url of relays) {
    const trials = [];
    for (let i = 0; i < TRIALS; i++) trials.push(await trial(url));
    const errors = trials.filter(t => t.error).map(t => t.error);
    const good = trials.filter(t => !t.error);
    rows.push({
        relay: url,
        delivered: `${good.filter(t => t.echoMs !== null).length}/${TRIALS}`,
        openMs: median(good.map(t => t.openMs)),
        echoMs: median(good.map(t => t.echoMs)),
        accepted: good.some(t => t.ok === true) ? 'yes' : good.some(t => t.ok === false) ? 'NO' : '-',
        note: errors[0] ?? good.find(t => t.note)?.note ?? '',
    });
}

if (flag('--json')) {
    console.log(JSON.stringify({ measuredAt: new Date().toISOString(), trials: TRIALS, rows }, null, 2));
} else {
    console.log(`signaling relay probe — ${TRIALS} trial(s) each, medians in ms\n`);
    console.table(rows);
}
