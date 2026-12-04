#!/usr/bin/env node
/* global process, URL, WebSocket, setTimeout, clearTimeout, console -- a Node script; docs/audit gets no Node globals from the lint config */
/**
 * What the pinned Nostr signaling relays do with an event stamped by a
 * device whose clock is off (doc 52 §8, the 2026-12-04 report of a player
 * 47 minutes slow who could not join any party).
 *
 * Trystero's Nostr strategy stamps every event it publishes with the
 * SENDER's clock (`created_at`) and asks for events at or after the
 * SUBSCRIBER's clock (`since`). For each relay and each skew this opens two
 * sockets, as `probe-signaling-relays.mjs` does. Socket A holds two
 * subscriptions on one topic:
 *
 * - `exact`: `since` = now on a correct clock, which is what a normal
 *   player's Trystero asks for;
 * - `wide`: `since` = now minus two hours, the "widen `since`" alternative.
 *
 * Socket B publishes one signed ephemeral event whose `created_at` is
 * skewed, through Trystero's own `createEvent` (the clock is skewed with the
 * patched `setSignalingClock`, patches/@trystero-p2p__nostr@0.26.0.patch).
 * It records whether the relay accepted it (NIP-01 `OK`, with the reason
 * when refused) and which subscription it reached.
 *
 * Nothing about the network path is printed: no IP, no port.
 *
 * Usage (from apps/pmd-online):
 *
 *   node docs/audit/probe-signaling-skew.mjs
 *   node docs/audit/probe-signaling-skew.mjs --skews -2820,0,2820 --json
 */
import { createEvent, setSignalingClock } from 'trystero';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
    const i = args.indexOf(name);
    return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const TIMEOUT_MS = Number(opt('--timeout', '6000'));
/** Seconds of skew, the sender's clock minus the true time. -2820 is 47 minutes slow. */
const SKEWS = opt('--skews', '-2820,-300,-90,0,90,300,2820').split(',').map(Number);
const WIDE_S = 2 * 60 * 60;

function pinnedRelays() {
    const file = fileURLToPath(
        new URL('../../src/app/features/multiplayer/config/signaling.config.ts', import.meta.url),
    );
    const block = readFileSync(file, 'utf8').match(
        /export const PARTY_SIGNALING_RELAYS[^=]*=\s*\[([\s\S]*?)\]/,
    );
    if (!block) throw new Error('PARTY_SIGNALING_RELAYS not found in signaling.config.ts');
    return [...block[1].matchAll(/'(wss:\/\/[^']+)'/g)].map(m => m[1]);
}
const relays = opt('--relays', '') ? opt('--relays', '').split(',') : pinnedRelays();

const kindFor = topic =>
    (topic.split('').reduce((a, c) => a + c.charCodeAt(0), 0) % 1e4) + 2e4;

function open(url) {
    const socket = new WebSocket(url);
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            socket.close();
            reject(new Error('open timeout'));
        }, TIMEOUT_MS);
        socket.onopen = () => {
            clearTimeout(timer);
            resolve(socket);
        };
        socket.onerror = () => {
            clearTimeout(timer);
            reject(new Error('socket error'));
        };
    });
}

async function trial(url, skewS) {
    const topic = `pmd-skew-${Math.random().toString(36).slice(2)}`;
    const opened = await Promise.allSettled([open(url), open(url)]);
    if (opened.some(o => o.status === 'rejected')) {
        for (const o of opened) if (o.status === 'fulfilled') o.value.close();
        return { error: 'open failed' };
    }
    const [a, b] = opened.map(o => o.value);
    const exact = `e${Math.random().toString(36).slice(2, 10)}`;
    const wide = `w${Math.random().toString(36).slice(2, 10)}`;
    const result = { ok: null, reason: '', exact: false, wide: false };
    try {
        const nowS = Math.floor(Date.now() / 1000);
        await new Promise(resolve => {
            let eose = 0;
            const cap = setTimeout(resolve, 1500);
            a.onmessage = e => {
                const [type] = JSON.parse(String(e.data));
                if (type === 'EOSE' && ++eose === 2) {
                    clearTimeout(cap);
                    resolve();
                }
            };
            a.send(JSON.stringify(['REQ', exact, { kinds: [kindFor(topic)], since: nowS, '#x': [topic] }]));
            a.send(JSON.stringify(['REQ', wide, { kinds: [kindFor(topic)], since: nowS - WIDE_S, '#x': [topic] }]));
        });
        setSignalingClock(() => Date.now() + skewS * 1000);
        let event;
        try {
            event = await createEvent(topic, JSON.stringify({ probe: true }));
        } finally {
            setSignalingClock(null);
        }
        await new Promise(resolve => {
            const timer = setTimeout(resolve, TIMEOUT_MS);
            const settle = () => {
                if (result.ok === false || (result.ok && result.exact && result.wide)) {
                    clearTimeout(timer);
                    // A refused event is never delivered; an accepted one
                    // gets a moment for the second subscription.
                    setTimeout(resolve, result.ok === false ? 0 : 300);
                }
            };
            a.onmessage = e => {
                const [type, id] = JSON.parse(String(e.data));
                if (type !== 'EVENT') return;
                if (id === exact) result.exact = true;
                if (id === wide) result.wide = true;
                settle();
            };
            b.onmessage = e => {
                const [type, , accepted, reason] = JSON.parse(String(e.data));
                if (type === 'OK') {
                    result.ok = Boolean(accepted);
                    if (!accepted) result.reason = String(reason ?? '').slice(0, 60);
                    settle();
                }
            };
            b.send(event);
        });
    } finally {
        a.close();
        b.close();
    }
    return result;
}

const rows = [];
for (const url of relays) {
    for (const skewS of SKEWS) {
        const r = await trial(url, skewS);
        rows.push({
            relay: url,
            skewS,
            accepted: r.error ? r.error : r.ok === null ? 'no answer' : r.ok ? 'yes' : 'NO',
            exact: r.error ? '' : r.exact ? 'yes' : 'no',
            wide: r.error ? '' : r.wide ? 'yes' : 'no',
            reason: r.reason ?? '',
        });
    }
}
if (args.includes('--json')) {
    console.log(JSON.stringify(rows, null, 2));
} else {
    console.log('signaling skew probe — sender skew in seconds; exact = since now, wide = since now-2h\n');
    console.table(rows);
}
process.exit(0);
