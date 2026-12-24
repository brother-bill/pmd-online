/**
 * The café's tick budget and wire, measured (doc 45 §3.2, §3.7, R9).
 *
 * Doc 45 §3.2 claims one `stepKitchen` for four chefs and a full room is "a
 * few hundred integer ops — well under 0.1 ms, against 50 ms available", and
 * §3.7 ESTIMATES the bytes a service puts on the wire. Neither is asserted
 * in a spec — the house rule is that no spec asserts wall-clock — so this
 * prints them instead, offline, in a second:
 *
 * 1. **The tick.** The golden's four-chef Diner service (the same seed,
 *    menu and `KitchenBot`), start to finish, with every `stepKitchen` and
 *    every `kitchenHash` timed on its own. The bot's planning is NOT in the
 *    number: in the game a person presses the buttons.
 * 2. **The wire.** The same service played by four real `KitchenSession`s —
 *    host tick loop, a frame every tick, the hash every 20, a keyframe every
 *    200, outboxes and watermarks — over the sync spec's in-memory room
 *    (`restaurant-sync.harness.ts`), lossless, a FIXED one-way latency (a
 *    data channel is ordered: the harness's latency spread would reorder
 *    frames and bill the gap-filling `ckHist` a real link never sends). Each chef's
 *    client runs a `KitchenBot` for its own chef only and submits through
 *    its own session, the way a key press does. The room counts the JSON
 *    each action carries, which is what Trystero puts in a data channel
 *    after its 36-byte frame header (version, kind, a 32-byte action id, the
 *    metadata's length — `@trystero-p2p/core`'s `action-wire`) and before SCTP/DTLS's
 *    own framing.
 *
 * `scripts/mp-restaurant.mjs` is the online twin of (2): two real browsers
 * over WebRTC, counting what actually left each data channel.
 *
 * Run:
 *   pnpm run measure:kitchen
 *   pnpm run measure:kitchen -- --json
 *   pnpm run measure:kitchen -- --runs 5        # repeat the tick timing, report the best run
 *   pnpm run measure:kitchen -- --latency 150   # one-way ms in the wire run (default 60)
 */
import { performance } from 'node:perf_hooks';
import { BALANCE } from '../src/app/shared/config/balance.config.ts';
import { KitchenBot } from '../src/app/features/restaurant/lib/kitchen/kitchen-bot.ts';
import type { KitchenSetup, KitchenState } from '../src/app/features/restaurant/lib/kitchen/kitchen-machine.ts';
import { initKitchen, kitchenHash, stepKitchen } from '../src/app/features/restaurant/lib/kitchen/kitchen-machine.ts';
import type { KitchenIntent } from '../src/app/features/restaurant/lib/kitchen/kitchen-protocol.ts';
import { FakeKitchenRoom, SyncRig } from '../src/testing/restaurant-sync.harness.ts';
import type { ChefDriver } from '../src/testing/restaurant-sync.harness.ts';

const args = process.argv.slice(2);
const flag = (name: string, fallback: number): number => {
    const at = args.indexOf(`--${name}`);
    if (at < 0) return fallback;
    const value = Number(args[at + 1]);
    return Number.isFinite(value) && value > 0 ? value : fallback;
};
const asJson = args.includes('--json');
const runs = flag('runs', 3);
const latencyMs = flag('latency', 60);

const R = BALANCE.restaurant;
const TICK_MS = 1000 / R.tickHz;

/** `kitchen-golden.spec.ts`'s service: four chefs, the Diner (six two-seat tables — twelve customers seated at once). */
const SETUP: KitchenSetup = {
    seed: 45_2026_0923,
    blueprintId: 'diner',
    menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle'],
    chefs: [
        { peer: 'aaa', species: 'Pikachu' },
        { peer: 'bbb', species: 'Chikorita' },
        { peer: 'ccc', species: 'Totodile' },
        { peer: 'ddd', species: 'Cyndaquil' },
    ],
    special: 'oran_stew',
    species: ['Fomantis', 'Wingull', 'Wurmple', 'Cutiefly', 'Wooloo', 'Pansage'],
};

function percentile(sorted: readonly number[], p: number): number {
    if (sorted.length === 0) return 0;
    return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

function summarise(samples: number[]) {
    const sorted = [...samples].sort((a, b) => a - b);
    const mean = samples.reduce((sum, v) => sum + v, 0) / Math.max(1, samples.length);
    return {
        n: samples.length,
        meanUs: mean * 1000,
        p50Us: percentile(sorted, 50) * 1000,
        p95Us: percentile(sorted, 95) * 1000,
        p99Us: percentile(sorted, 99) * 1000,
        maxUs: (sorted[sorted.length - 1] ?? 0) * 1000,
    };
}

const members = (state: KitchenState) => state.customers.reduce((sum, group) => sum + group.members.length, 0);

// ─── 1. the tick ───

interface TickRun {
    step: ReturnType<typeof summarise>;
    hash: ReturnType<typeof summarise>;
    ticks: number;
    peakCustomers: number;
    peakSeated: number;
    served: number;
    lost: number;
    finalHash: number;
}

function measureTick(): TickRun {
    let s = initKitchen(SETUP);
    const bot = new KitchenBot();
    const step: number[] = [];
    const hash: number[] = [];
    let peakCustomers = 0;
    let peakSeated = 0;
    while (s.phase !== 'ended') {
        const frame = bot.plan(s);
        const t0 = performance.now();
        s = stepKitchen(s, frame);
        const t1 = performance.now();
        kitchenHash(s);
        const t2 = performance.now();
        step.push(t1 - t0);
        hash.push(t2 - t1);
        peakCustomers = Math.max(peakCustomers, members(s));
        peakSeated = Math.max(
            peakSeated,
            s.customers.filter(g => g.table >= 0 && g.phase !== 'queue' && g.phase !== 'walking').reduce((n, g) => n + g.members.length, 0),
        );
    }
    return {
        step: summarise(step),
        hash: summarise(hash),
        ticks: s.tick,
        peakCustomers,
        peakSeated,
        served: s.score.served,
        lost: s.score.lost,
        finalHash: kitchenHash(s),
    };
}

// ─── 2. the wire ───

/**
 * One chef's client: a bot that plays only `me`, pressing through the
 * session. It waits for its last press to be acked before deciding again —
 * its view is an RTT behind, and a second press before the first shows up
 * would put down what the first picked up (the sync harness's
 * `fetchSomething` rule). `mv` goes through `move`, which sends only a
 * change, exactly as the scene's stick does.
 */
function botChef(me: number): ChefDriver {
    const bot = new KitchenBot([me]);
    return session => {
        const state = session.current();
        if (!state || session.me !== me || session.pending > 0) return;
        for (const input of bot.plan(state)) {
            if (!('i' in input)) continue;
            const intent: KitchenIntent = input.i;
            if (intent.kind === 'mv') session.move(intent.d);
            else session.submit(intent);
        }
    };
}

interface WireRun {
    seconds: number;
    ticks: number;
    served: number;
    lost: number;
    hashesAgree: boolean;
    desyncs: number;
    perAction: Record<string, { bytes: number; messages: number; perSecond: number; avg: number }>;
    hostUpPerLink: number;
    chefUp: number;
}

function measureWire(): WireRun {
    const room = new FakeKitchenRoom({ seed: 9, latencyMs: [latencyMs, latencyMs] });
    const messages = new Map<string, number>();
    const post = room.post.bind(room);
    room.post = (from, message, to) => {
        messages.set(message.a, (messages.get(message.a) ?? 0) + 1);
        post(from, message, to);
    };
    const rig = new SyncRig(room, 10);
    const ids = SETUP.chefs.map(chef => chef.peer);
    ids.forEach((id, c) => rig.add(id, { setup: SETUP, hostId: ids[0] }, botChef(c)));
    // Not `pending === 0`: a press made in the service's last tick is never
    // acked (the host stops framing at `ended`), and waiting for it would
    // bill idle seconds to every rate below.
    const done = () => ids.every(id => rig.session(id).current()?.phase === 'ended');
    const serviceMs = (SETUP.serviceSeconds ?? 240) * 1000 + 60_000;
    rig.runUntil(done, serviceMs + 60_000);

    const stats = ids.map(id => rig.session(id).stats());
    const seconds = room.now / 1000;
    const perAction: WireRun['perAction'] = {};
    for (const [action, bytes] of [...room.bytes.entries()].sort()) {
        const count = messages.get(action) ?? 0;
        perAction[action] = { bytes, messages: count, perSecond: bytes / seconds, avg: bytes / Math.max(1, count) };
    }
    // Host → each guest: every broadcast reaches each link once (frames, keyframes).
    const hostUpPerLink = ((room.bytes.get('ckFrame') ?? 0) + (room.bytes.get('ckSnap') ?? 0)) / seconds;
    const chefUp = (room.bytes.get('ckIntent') ?? 0) / (ids.length - 1) / seconds;
    const final = rig.session(ids[0]).current()!;
    return {
        seconds,
        ticks: final.tick,
        served: final.score.served,
        lost: final.score.lost,
        hashesAgree: new Set(stats.map(s => s.hash)).size === 1,
        desyncs: stats.reduce((sum, s) => sum + s.desyncs, 0),
        perAction,
        hostUpPerLink,
        chefUp,
    };
}

// ─── report ───

const tickRuns = Array.from({ length: runs }, measureTick);
// The best run by mean: the others paid for JIT warm-up or a busy box.
const best = tickRuns.reduce((a, b) => (b.step.meanUs < a.step.meanUs ? b : a));
const wire = measureWire();

if (asJson) {
    console.log(JSON.stringify({ tick: best, tickRuns: tickRuns.map(r => r.step.meanUs), wire }, null, 2));
} else {
    const us = (v: number) => `${v.toFixed(1).padStart(7)} µs`;
    const kb = (v: number) => `${(v / 1024).toFixed(2)} KB/s`;
    console.log('\nThe kitchen tick (doc 45 §3.2) — four chefs, the Diner, KitchenBot playing\n');
    console.log(`  ${best.ticks} ticks, peak ${best.peakCustomers} customers in the room (${best.peakSeated} seated), served ${best.served}, lost ${best.lost}`);
    console.log(`  best of ${runs} runs (means: ${tickRuns.map(r => r.step.meanUs.toFixed(1)).join(', ')} µs)\n`);
    console.log('              mean       p50       p95       p99       max');
    for (const [label, row] of [['stepKitchen', best.step], ['kitchenHash', best.hash]] as const) {
        console.log(`  ${label.padEnd(11)}${us(row.meanUs)}${us(row.p50Us)}${us(row.p95Us)}${us(row.p99Us)}${us(row.maxUs)}`);
    }
    console.log(`\n  budget: ${TICK_MS} ms a tick — the p99 step is ${((best.step.p99Us / 1000 / TICK_MS) * 100).toFixed(3)}% of it`);

    console.log(`\nThe wire (doc 45 §3.7) — four KitchenSessions, lossless ordered in-memory room, ${latencyMs} ms one way\n`);
    console.log(`  ${wire.seconds.toFixed(0)} s, ${wire.ticks} ticks, served ${wire.served}, lost ${wire.lost}, hashes agree: ${wire.hashesAgree}, desyncs ${wire.desyncs}\n`);
    console.log('  action       messages      bytes   avg B/msg     per s (all links)');
    for (const [action, row] of Object.entries(wire.perAction)) {
        console.log(
            `  ${action.padEnd(11)}${String(row.messages).padStart(10)}${String(row.bytes).padStart(11)}${row.avg.toFixed(0).padStart(12)}${kb(row.perSecond).padStart(20)}`,
        );
    }
    console.log(`\n  host → each guest (frames + keyframes): ${kb(wire.hostUpPerLink)} of JSON`);
    console.log(`  each chef → host (intents):             ${kb(wire.chefUp)} of JSON`);
    console.log('  (payload only: add Trystero\'s 36 B chunk header and SCTP/DTLS framing per message)\n');
}
