#!/usr/bin/env node
/**
 * Spinda's Café, two real clients, a two-day run (doc 45 §8.3, R9, §17 "Amends R9").
 *
 * The sync spec (`src/testing/restaurant-sync.spec.ts`) proves the protocol
 * in a fake room; `pnpm run measure:kitchen` counts its bytes offline. This
 * is the one place the café meets a real WebRTC link: two headless browsers
 * in one party, both at the chef's table, a bot on each pressing through
 * `__pmdTestApi.restaurantIntent` (the path a key takes), and a tap on every
 * RTCDataChannel counting what actually left it.
 *
 * Per second it prints, for each client: the machine's tick and hash, the
 * scene's `desyncs`, the intent round-trip p50/p95 (a guest's `ckIntent`
 * leaving its data channel → the `ckFrame` that carries it arriving back),
 * and bytes sent per `ck*` action. The two clients' hashes are ALSO compared
 * tick for tick (both pages keep the hash at every 20th tick), which is the
 * desync check that does not trust either client's own counter.
 *
 * The run: day 1 is dealt at the shared table and played by both bots;
 * then a PLANNING phase in which the host turns the radio and commits a layout
 * (the run golden's: a counter moved into the pass's gap) through
 * `__pmdTestApi.restaurantHostInput` — the planning panel's own sink — and
 * opens the doors; then day 2. The bots mash buttons, so day 1 is usually
 * LOST, which ends a run (the lost-day rule, §13.1): the probe then has
 * both clients plant a won day 1 (`restaurantPlantCheckpoint` — the run golden's card,
 * cooked offline by `KitchenBot`) and the table continues it through the
 * lobby's real *Continue* tab, so planning and day 2 still happen over the
 * wire. The summary says which path it took. Hashes are compared across all
 * three stages, keyed by run and tick.
 *
 * Exits non-zero on any desync, on the two clients running different
 * machines (they never sat in one service), on a missing payout (no
 * results dialog once a day's doors close), or on a day 2 that never came.
 * Timings are printed, never asserted.
 *
 * Usage (a server must be up — `ng serve --port 4201`, or the e2e build):
 *
 *   node scripts/mp-restaurant.mjs --headless
 *   node scripts/mp-restaurant.mjs --headless --json out.json   # + the samples, for the PR body
 *   node scripts/mp-restaurant.mjs --url http://localhost:4201 --seconds 300
 *   MP_ERR_LEN=3000 node scripts/mp-restaurant.mjs …   # whole page-error stacks (default: 200 chars)
 *
 * For a readable stack, serve an unminified e2e build: `ng build --configuration
 * e2e --optimization=false --output-path ../../dist/apps/pmd-online-e2e-debug`.
 *
 * Built on `mp-two-clients.mjs`'s findings: WebRTC takes ~6 s to connect;
 * never `bringToFront` (it is what throttles the OTHER tab); and Chromium
 * throttles a background tab's timers to ~1 Hz, which stalls a host tab, so
 * the no-throttling flags below are not optional (doc 45 §3.2).
 *
 * Both saves are fresh, so each client first works Spinda's one-minute
 * tutorial shift (the kitchen's gate, §5.3) — in parallel, through the real
 * dialogs. That is a minute of the probe's runtime and it is the honest way
 * in: there is no hook that skips it.
 */

import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';

/** Playwright lives in the superproject's pnpm store — `mp-two-clients.mjs`'s lookup. */
const { chromium } = await (async () => {
    const require = createRequire(import.meta.url);
    const { existsSync, readdirSync } = await import('node:fs');
    const { join, dirname } = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const candidates = ['playwright', '@playwright/test'];
    let dir = dirname(fileURLToPath(import.meta.url));
    for (let up = 0; up < 6; up++) {
        const store = join(dir, 'node_modules', '.pnpm');
        if (existsSync(store)) {
            for (const entry of readdirSync(store)) {
                if (/^playwright@/.test(entry)) candidates.push(join(store, entry, 'node_modules', 'playwright'));
            }
        }
        dir = dirname(dir);
    }
    for (const id of candidates) {
        try {
            const mod = require(id);
            if (mod?.chromium) return mod;
        } catch {
            /* next */
        }
    }
    throw new Error('playwright not found — install it, or run this from inside the monorepo checkout');
})();

const argv = process.argv.slice(2);
const flag = n => argv.includes(`--${n}`);
const opt = (n, d) => {
    const i = argv.indexOf(`--${n}`);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : d;
};
const URL = opt('url', 'http://localhost:4201');
const HEADLESS = flag('headless');
const JSON_OUT = opt('json', '');
/** Hard stop for the service part, seconds (a Diner service is 243). */
const SECONDS = Number(opt('seconds', '330'));

const t0 = Date.now();
const stamp = () => `+${((Date.now() - t0) / 1000).toFixed(1)}s`;
const note = msg => console.log(`  · ${stamp()} ${msg}`);
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Poll a page predicate without Playwright's assertion noise. */
async function until(page, fn, { timeout = 60_000, label = 'condition', arg } = {}) {
    const deadline = Date.now() + timeout;
    for (;;) {
        if (await page.evaluate(fn, arg).catch(() => false)) return;
        if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`);
        await sleep(250);
    }
}

// ─── the in-page tap ───

/**
 * Runs in every page before the app does. Wraps RTCDataChannel's `send` and
 * `onmessage` to read Trystero's chunk header (a 32-byte NUL-padded action
 * id, 2 nonce bytes, a tag, a progress byte — `@trystero-p2p/core`'s
 * `action-wire`), tallies bytes per action in each direction, and pairs a
 * guest's `ckIntent {from, seq}` with the first `ckFrame` input `{c, q}`
 * that carries it back: that is the intent round trip.
 *
 * A second loop, once a frame, keeps `restaurantState().hash` at every 20th
 * tick — the ticks the host's frames carry a hash on — so the probe can
 * compare the two clients at the SAME tick rather than at the same moment.
 */
function installTap() {
    const HEADER = 36;
    const TYPE_BYTES = 32;
    const decoder = new TextDecoder();
    const tap = {
        out: {},
        in: {},
        sentAt: new Map(),
        rtt: [],
        hashes: {},
        lastPhase: null,
    };
    window.__ckTap = tap;

    const bytesOf = data =>
        data instanceof ArrayBuffer ? new Uint8Array(data) : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : null;
    const read = data => {
        const bytes = bytesOf(data);
        if (!bytes || bytes.byteLength < HEADER) return null;
        const type = decoder.decode(bytes.subarray(0, TYPE_BYTES)).replace(/\0+$/, '');
        const tag = bytes[34];
        return { type, bytes, size: bytes.byteLength, single: (tag & 1) === 1 && (tag & 2) === 0 && (tag & 8) === 8 };
    };
    const json = msg => {
        try {
            return JSON.parse(decoder.decode(msg.bytes.subarray(HEADER)));
        } catch {
            return null;
        }
    };
    const count = (book, type, size) => {
        const row = (book[type] ??= { bytes: 0, messages: 0 });
        row.bytes += size;
        row.messages += 1;
    };

    const send = RTCDataChannel.prototype.send;
    RTCDataChannel.prototype.send = function (data) {
        const msg = read(data);
        if (msg) {
            count(tap.out, msg.type, msg.size);
            if (msg.type === 'ckIntent' && msg.single) {
                const p = json(msg);
                const key = p && `${p.from}:${p.seq}`;
                if (key && !tap.sentAt.has(key)) tap.sentAt.set(key, performance.now());
            }
        }
        return send.call(this, data);
    };

    const onmessage = Object.getOwnPropertyDescriptor(RTCDataChannel.prototype, 'onmessage');
    Object.defineProperty(RTCDataChannel.prototype, 'onmessage', {
        configurable: true,
        enumerable: onmessage.enumerable,
        get() {
            return onmessage.get.call(this);
        },
        set(handler) {
            const wrapped =
                typeof handler === 'function'
                    ? function (event) {
                          const msg = read(event.data);
                          if (msg) {
                              count(tap.in, msg.type, msg.size);
                              if (msg.type === 'ckFrame' && msg.single && tap.sentAt.size > 0) {
                                  const frame = json(msg);
                                  for (const input of frame?.in ?? []) {
                                      const key = `${input.c}:${input.q}`;
                                      const at = tap.sentAt.get(key);
                                      if (at === undefined) continue;
                                      tap.rtt.push(performance.now() - at);
                                      tap.sentAt.delete(key);
                                  }
                              }
                          }
                          return handler.call(this, event);
                      }
                    : handler;
            onmessage.set.call(this, wrapped);
        },
    });

    const watch = () => {
        const state = window.__pmdTestApi?.restaurantState?.();
        // Keyed by run too: a continued run starts its tick count again.
        if (state && state.phase !== 'lobby' && state.tick % 20 === 0) tap.hashes[`${state.run?.id ?? 'svc'}:${state.tick}`] = state.hash;
        if (state) tap.lastPhase = state.phase;
        requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
}

// ─── the in-page bot ───

/**
 * A chef that walks and presses through `restaurantIntent` — the path a key
 * takes. It reads only what `restaurantState()` gives (its own chef's cell
 * and hands), so it plays nothing well: it is there to put a steady, varied
 * stream of every intent kind on a REAL link — direction changes, presses
 * at the station in front, work holds — which is what the round trip and
 * the byte counts need. Seeded per client; no `Math.random`.
 */
function startBot(seed) {
    let a = seed >>> 0;
    const rng = () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const api = () => window.__pmdTestApi;
    const U = 256;
    const W = 24; // the Diner's width in cells
    const STEP = [[0, 0], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
    let lastTick = -1;
    const bot = { presses: 0, moves: 0, stopped: false };
    window.__ckBot = bot;
    const loop = () => {
        if (bot.stopped) return;
        const state = api()?.restaurantState?.();
        if (state && (state.phase === 'service' || state.phase === 'lastOrders') && state.tick !== lastTick) {
            lastTick = state.tick;
            const me = state.chefs.findIndex(chef => chef.peer === window.__ckSelf) ;
            const chef = state.chefs[me >= 0 ? me : 0];
            const roll = rng();
            if (roll < 0.04) {
                const d = Math.floor(rng() * 9);
                if (api().restaurantIntent({ kind: 'mv', d, x: chef.x, y: chef.y })) bot.moves += 1;
            } else if (roll < 0.07) {
                const [dx, dy] = STEP[chef.face] ?? STEP[5];
                const cx = Math.max(0, Math.min(W - 1, Math.floor(chef.x / U) + dx));
                const cy = Math.max(0, Math.floor(chef.y / U) + dy);
                if (api().restaurantIntent({ kind: 'ia', c: cy * W + cx })) bot.presses += 1;
            } else if (roll < 0.075) {
                const [dx, dy] = STEP[chef.face] ?? STEP[5];
                const c = (Math.floor(chef.y / U) + dy) * W + Math.floor(chef.x / U) + dx;
                api().restaurantIntent({ kind: 'wk', on: rng() < 0.5 ? 1 : 0, c: Math.max(0, c) });
            }
        }
        requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
}

// ─── clients ───

async function openClient(browser, tag, starter) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await context.addInitScript(installTap);
    const page = await context.newPage();
    page.on('pageerror', e => note(`${tag} !! pageerror ${String(e).slice(0, 200)}`));
    page.on('console', m => {
        // A dead Nostr relay in Trystero's list is noise, not a finding.
        if (m.type() === 'error' && !/WebSocket connection to 'wss:/.test(m.text())) note(`${tag} !! ${m.text().slice(0, process.env.MP_ERR_LEN ? Number(process.env.MP_ERR_LEN) : 200)}`);
    });
    await page.goto(`${URL}/?title=0`, { waitUntil: 'domcontentloaded' });
    await until(page, () => window.__pmdTestApi !== undefined, { label: `${tag} test api`, timeout: 90_000 });
    await page.evaluate(s => window.__pmdTestApi.completeQuiz('Docile', s), starter);
    await page.getByRole('option', { name: /^play$/i }).click();
    await until(page, () => window.__pmdTestApi.currentScene() === 'HubWorldScene', { label: `${tag} hub`, timeout: 90_000 });
    note(`${tag} is in the square as ${starter}`);
    return { tag, context, page };
}

async function closeDialogs(c) {
    for (let i = 0; i < 6; i++) {
        if ((await c.page.locator('[role=dialog]').count()) === 0) return;
        await c.page.evaluate(() => document.activeElement?.blur?.());
        await c.page.keyboard.press('Escape').catch(() => {});
        await sleep(400);
    }
}

async function pair(a, b) {
    const openParty = async page => {
        await page.evaluate(() => window.__pmdTestApi.openHubStation('party'));
        const tab = page.getByRole('tab', { name: /party/i });
        if (await tab.count()) await tab.first().click().catch(() => {});
    };
    await openParty(a.page);
    await a.page.getByRole('button', { name: /create a party/i }).click();
    await until(a.page, () => !!document.querySelector('.code')?.textContent?.trim(), { label: 'A share code' });
    const code = (await a.page.locator('.code').first().innerText()).trim();
    note(`A created party ${code}`);
    await openParty(b.page);
    await b.page.getByLabel(/party code/i).fill(code);
    await b.page.getByRole('button', { name: /^join$/i }).click();
    for (const [c, other] of [[a, 'B'], [b, 'A']]) {
        await until(c.page, () => (window.__pmdTestApi.hubGhosts() ?? []).length > 0, { label: `${c.tag} sees ${other}`, timeout: 90_000 });
    }
    note('paired — each client sees the other in the square');
    for (const c of [a, b]) await closeDialogs(c);
    for (const c of [a, b]) c.selfId = await c.page.evaluate(() => window.__pmdTestApi.partyState().selfId ?? null);
}

/** Press Enter through a story box until it stays gone. */
async function readStory(page) {
    const box = page.locator('app-story-text-dialog');
    await box.waitFor({ state: 'visible', timeout: 30_000 });
    for (let i = 0; i < 20 && (await box.isVisible().catch(() => false)); i++) {
        await page.keyboard.press('Enter');
        await sleep(500);
    }
}

/** Grounds → the café, and Spinda's tutorial shift worked (both walk-ups are hers until it is). */
async function intoTheKitchen(c) {
    const page = c.page;
    await page.evaluate(() => {
        window.__pmdTestApi.markStoryBeat('act1.awakening');
        window.__pmdTestApi.markStoryBeat('square.restaurant');
    });
    await page.evaluate(() => window.__pmdTestApi.openRoad('north'));
    await until(page, () => window.__pmdTestApi.currentScene() === 'DistrictNorthScene', { label: `${c.tag} grounds`, timeout: 90_000 });
    await until(page, () => window.__pmdTestApi.districtStations()?.promptReady === true, { label: `${c.tag} grounds stations`, timeout: 60_000 });
    await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('restaurant'));
    await until(page, () => window.__pmdTestApi.restaurantState()?.phase === 'lobby', { label: `${c.tag} café`, timeout: 90_000 });
    note(`${c.tag} is in the café; working Spinda's shift`);
    await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('chef-table'));
    await readStory(page);
    await page.getByRole('button', { name: "Let's cook" }).click();
    await until(page, () => window.__pmdTestApi.restaurantState()?.phase === 'ended', { label: `${c.tag} tutorial`, timeout: 120_000 });
    await page.getByRole('button', { name: 'Thanks, Spinda!' }).click();
    await readStory(page);
    note(`${c.tag} worked the shift`);
}

/**
 * Both at the chef's table: sit, the table host proposes (joining the table
 * already may have), both ready, the host starts. The table host is the
 * lower peer id (doc 26 §2) — whichever client that is — and it hosts the
 * kitchen too (§3.8), so every host step after this goes through it.
 * `resume`: the host picks its newest checkpoint on the Continue tab first,
 * so the table deals that run at its planning. Returns `{ host, guest }`.
 */
async function sitAndStart(a, b, { resume = false } = {}) {
    const btn = (c, name) => c.page.getByRole('dialog').getByRole('button', { name, exact: true });
    for (const c of [a, b]) {
        await c.page.evaluate(() => void window.__pmdTestApi.openDistrictStation('chef-table'));
        await btn(c, 'Cook together').click();
        // Joining an open table seats you when a seat is free; Sit is only
        // there when it did not.
        const sit = btn(c, 'Sit');
        if (await sit.waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false)) await sit.click();
    }
    const seated = () => document.querySelector('[role=dialog]')?.textContent?.includes('Chefs 2') === true;
    for (const c of [a, b]) await until(c.page, seated, { label: `${c.tag} sees both chefs seated`, timeout: 30_000 });
    const hostsTable = c => c.page.evaluate(() => document.querySelector('[role=dialog]')?.textContent?.includes('You (host)') === true);
    const host = (await hostsTable(a)) ? a : (await hostsTable(b)) ? b : null;
    if (!host) throw new Error('neither client hosts the table');
    const guest = host === a ? b : a;
    note(`${host.tag} hosts the table (and so the kitchen)`);
    if (resume) {
        await host.page.getByRole('dialog').getByRole('tab', { name: 'Continue' }).click();
        await host.page.getByRole('dialog').getByRole('button', { name: /^Continue — Day \d+/ }).first().click();
        note(`${host.tag} picked its checkpoint on the Continue tab`);
    }
    if (await btn(host, 'Propose').isVisible().catch(() => false)) await btn(host, 'Propose').click();
    note(`${host.tag} proposed the card`);
    for (const c of [a, b]) {
        // A re-proposed card un-readies everyone: wait for Ready to be offered again.
        await btn(c, 'Ready').waitFor({ state: 'visible', timeout: 30_000 });
        await btn(c, 'Ready').click();
    }
    await until(
        host.page,
        () => [...document.querySelectorAll('[role=dialog] button')].some(el => el.textContent?.trim() === 'Start' && el.getAttribute('aria-disabled') !== 'true'),
        { label: 'Start enabled', timeout: 30_000 },
    );
    await btn(host, 'Start').click();
    note(`${host.tag} started the ${resume ? 'continued run' : 'service'}`);
    const phases = resume ? ['planning'] : ['countdown', 'service'];
    for (const c of [a, b]) {
        await until(c.page, want => want.includes(window.__pmdTestApi.restaurantState()?.phase), {
            label: `${c.tag} ${phases.join('/')}`,
            timeout: 90_000,
            arg: phases,
        });
    }
    return { host, guest };
}

// ─── reporting ───

const pct = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : NaN);
const kb = n => `${(n / 1024).toFixed(2)}K`;

async function sample(c) {
    return c.page.evaluate(() => {
        const tap = window.__ckTap;
        const state = window.__pmdTestApi.restaurantState();
        const rtt = [...tap.rtt].sort((x, y) => x - y);
        const ck = book => Object.fromEntries(Object.entries(book).filter(([type]) => type.startsWith('ck')));
        return {
            phase: state?.phase ?? null,
            tick: state?.tick ?? 0,
            hash: state?.hash ?? 0,
            desyncs: state?.desyncs ?? 0,
            isHost: state?.isHost ?? false,
            solo: state?.solo ?? null,
            chefs: state?.chefs?.length ?? 0,
            run: state?.run ?? null,
            rttN: rtt.length,
            rtt: rtt,
            out: ck(tap.out),
            in: ck(tap.in),
            hashes: tap.hashes,
            bot: window.__ckBot ?? null,
        };
    });
}

function line(tag, s, prev, dt) {
    const sorted = s.rtt;
    const rate = (book, before) =>
        Object.entries(book)
            .map(([type, row]) => `${type.slice(2)} ${kb((row.bytes - (before?.[type]?.bytes ?? 0)) / dt)}`)
            .join(' ');
    return (
        `${tag} d${s.run?.day ?? '-'} t=${String(s.tick).padStart(5)} ${s.phase?.padEnd(10)} hash=${String(s.hash).padStart(10)} ` +
        `desyncs=${s.desyncs} host=${s.isHost ? 'y' : 'n'}${s.solo ? ' SOLO' : ''} rtt p50/p95=${pct(sorted, 50).toFixed(0)}/${pct(sorted, 95).toFixed(0)}ms (n=${s.rttN}) ` +
        `out/s: ${rate(s.out, prev?.out) || '—'}`
    );
}

/** Ticks both clients hashed, and the ones where they disagree. */
function compareHashes(a, b) {
    const shared = Object.keys(a.hashes).filter(t => t in b.hashes);
    const differ = shared.filter(t => a.hashes[t] !== b.hashes[t]);
    return { shared: shared.length, differ };
}

// ─── the run ───

/** The Diner with a counter moved into the pass's gap — the run golden's layout commit (kitchen-run.golden.spec.ts). */
const MOVED = {
    rows: [
        '########################',
        '#CCCCCCSSZJPPBBYCCCCCCK#',
        '#.....................R#',
        '#.....................X#',
        '#......................#',
        '#.PPPPPPPPP...PPPPPPPPP#',
        '#......................#',
        '#.sTs.sTs.sTs..........#',
        '#.,,,,,,,,,,,,,,,,,,,,,D',
        '#.sTs.sTs.sTs..........#',
        '#.....................M#',
        '########################',
    ],
    vessels: { '7,1': 'pot', '8,1': 'pan', '9,1': 'pot' },
};

const stateOf = c => c.page.evaluate(() => window.__pmdTestApi.restaurantState());

/** Once a second, both clients, until `done` or `seconds`; each line is kept with its stage. */
async function report(a, b, stage, samples, { seconds, done }) {
    let prev = {};
    let last = Date.now();
    const deadline = Date.now() + seconds * 1000;
    for (;;) {
        await sleep(1000);
        const now = Date.now();
        const dt = (now - last) / 1000;
        last = now;
        const sa = await sample(a);
        const sb = await sample(b);
        console.log(line('A', sa, prev.a, dt));
        console.log(line('B', sb, prev.b, dt));
        samples.push({ at: (now - t0) / 1000, stage, a: { ...sa, rtt: undefined, hashes: undefined }, b: { ...sb, rtt: undefined, hashes: undefined } });
        prev = { a: sa, b: sb };
        if (done(sa, sb)) return true;
        if (now > deadline) return false;
    }
}

/** The results' primary button (Plan day N / Continue for the host, Close for a guest). */
async function closeResults(c) {
    const button = c.page.locator('app-restaurant-results button.pmd-button').first();
    await button.waitFor({ state: 'visible', timeout: 30_000 });
    await button.click();
}

/** A lost run: the run summary (it has no Escape), then whatever else is up — the title card. */
async function clearRunOver(c) {
    const summary = c.page.locator('app-restaurant-summary button.pmd-button').first();
    if (await summary.waitFor({ state: 'visible', timeout: 15_000 }).then(() => true, () => false)) await summary.click();
    await sleep(500);
    await closeDialogs(c);
}

/** The host's planning (§13.3), through the planning panel's own sink: a radio turn and a layout commit. */
async function plan(hostClient, guest) {
    const [a, b] = [hostClient, guest];
    const host = async input => {
        const ok = await a.page.evaluate(i => window.__pmdTestApi.restaurantHostInput(i), input);
        if (!ok) throw new Error(`${a.tag}'s host input was refused: ${JSON.stringify(input).slice(0, 80)}`);
    };
    const before = await stateOf(a);
    const at = (before.run.radioAt + 2) % 10;
    await host({ kind: 'radio', at });
    for (const c of [a, b]) {
        await until(c.page, want => window.__pmdTestApi.restaurantState()?.run?.radioAt === want, { label: `${c.tag} radio`, arg: at, timeout: 15_000 });
    }
    note(`${a.tag} turned the radio to ${at}; both clients hear it`);
    const hashBefore = (await stateOf(b)).hash;
    await host({ kind: 'layout', rows: MOVED.rows, vessels: MOVED.vessels });
    // The machine validates the commit: a room that changed is one that took it.
    await sleep(1500);
    const [ha, hb] = [(await stateOf(a)).hash, (await stateOf(b)).hash];
    note(`${a.tag} committed a layout (counter into the pass's gap); hash ${hashBefore} → ${a.tag} ${ha} / ${b.tag} ${hb} (planning ticks on: compare the shared-tick table)`);
    const roster = before.chefs.map(chef => ({ peer: chef.peer, species: chef.species }));
    await host({ kind: 'open', roster });
    note(`${a.tag} opened the doors`);
}

// ─── main ───

async function main() {
    const browser = await chromium.launch({
        headless: HEADLESS,
        args: [
            '--autoplay-policy=no-user-gesture-required',
            // A hidden host tab stalls the room (doc 45 §3.2): two headless
            // pages are two background tabs as far as the throttler knows.
            '--disable-background-timer-throttling',
            '--disable-renderer-backgrounding',
            '--disable-backgrounding-occluded-windows',
        ],
    });
    const failures = [];
    const samples = [];
    const stages = [];
    try {
        note(`server: ${URL}`);
        const a = await openClient(browser, 'A', 'Charmander');
        const b = await openClient(browser, 'B', 'Piplup');
        await pair(a, b);
        await Promise.all([intoTheKitchen(a), intoTheKitchen(b)]);

        // ── day 1 ──
        let { host, guest } = await sitAndStart(a, b);
        for (const [c, seed] of [[a, 101], [b, 202]]) {
            await c.page.evaluate(([self, s, bot]) => {
                window.__ckSelf = self;
                // eslint-disable-next-line no-new-func
                new Function('seed', `(${bot})(seed)`)(s);
            }, [c.selfId, seed, startBot.toString()]);
        }
        note('both bots pressing; per-second report follows\n');
        const shut = (sa, sb) => [sa, sb].every(s => s.phase === 'ended' || s.phase === 'over');
        if (!(await report(a, b, 'day 1', samples, { seconds: SECONDS, done: shut }))) failures.push('day 1 never closed');
        const day1 = await sample(a);
        stages.push({ stage: 'day 1', a: day1, b: await sample(b) });
        for (const c of [a, b]) {
            if ((await c.page.locator('app-restaurant-results').count()) === 0) failures.push(`${c.tag}: no results dialog once day 1 closed — no payout`);
        }

        // ── between the days ──
        // A day's result is settled at `ended`: a lost day already says so.
        let path;
        if (day1.run?.status === 'on') {
            path = 'the same run: day 1 was won, so the host planned day 2';
            await closeResults(host);
            await closeResults(guest);
            for (const c of [a, b]) {
                await until(c.page, () => window.__pmdTestApi.restaurantState()?.phase === 'planning', { label: `${c.tag} planning`, timeout: 30_000 });
            }
        } else {
            path = "a continued run: the bots lost day 1 (they mash buttons), so a won day 1 (the run golden's card) was planted and the table continued it";
            note(`day 1 was ${day1.run?.status ?? 'not a run'} — the run is over; continuing a won day 1 instead`);
            for (const c of [a, b]) {
                await closeResults(c);
                await clearRunOver(c);
            }
            // On both saves: whichever client hosts the table continues its own.
            for (const c of [a, b]) {
                const runId = await c.page.evaluate(() => window.__pmdTestApi.restaurantPlantCheckpoint());
                if (!runId) throw new Error(`${c.tag} could not plant a checkpoint`);
                note(`${c.tag} planted checkpoint ${runId}`);
            }
            ({ host, guest } = await sitAndStart(a, b, { resume: true }));
        }
        note(`planning: ${path}`);
        const planFrom = samples.length;
        await plan(host, guest);
        await report(a, b, 'planning', samples, { seconds: 30, done: (sa, sb) => [sa, sb].every(s => s.phase === 'countdown' || s.phase === 'service') });
        stages.push({ stage: 'planning', a: await sample(a), b: await sample(b), from: planFrom });

        // ── day 2 ──
        if (!(await report(a, b, 'day 2', samples, { seconds: SECONDS, done: shut }))) failures.push('day 2 never closed');
        const [fa, fb] = [await sample(a), await sample(b)];
        stages.push({ stage: 'day 2', a: fa, b: fb });
        for (const c of [a, b]) {
            if ((await c.page.locator('app-restaurant-results').count()) === 0) failures.push(`${c.tag}: no results dialog once day 2 closed — no payout`);
        }
        if (fa.run?.day !== 2 && fb.run?.day !== 2) failures.push(`day 2 was not day 2 (A day ${fa.run?.day}, B day ${fb.run?.day})`);

        const cmp = compareHashes(fa, fb);
        console.log('\n  ── summary ──');
        console.log(`  path to day 2: ${path}`);
        console.log(`  hashes compared at ${cmp.shared} shared ticks (day 1, planning and day 2); ${cmp.differ.length} disagree${cmp.differ.length ? ` (first at ${cmp.differ[0]})` : ''}`);
        console.log(`  desyncs counted by the scenes: A=${fa.desyncs} B=${fb.desyncs}`);
        console.log(`  chefs in each machine: A=${fa.chefs} B=${fb.chefs}; hosts: A=${fa.isHost} B=${fb.isHost}`);
        const all = [...fa.rtt, ...fb.rtt].sort((x, y) => x - y);
        console.log(`  intent round trip (guest ckIntent → ckFrame back): p50 ${pct(all, 50).toFixed(0)} ms, p95 ${pct(all, 95).toFixed(0)} ms, n=${all.length}`);
        const secs = samples.length || 1;
        for (const [tag, s] of [['A', fa], ['B', fb]]) {
            for (const [dir, book] of [['sent', s.out], ['received', s.in]]) {
                const rows = Object.entries(book).map(([type, row]) => `${type} ${row.messages} msgs ${kb(row.bytes)} (${kb(row.bytes / secs)}/s, ${Math.round(row.bytes / row.messages)} B/msg)`);
                console.log(`  ${tag} ${dir}: ${rows.join(' · ') || 'nothing on ck*'}`);
            }
        }

        if (cmp.differ.length) failures.push(`the clients disagree at ${cmp.differ.length} hashed ticks`);
        if (cmp.shared === 0) failures.push('the clients never hashed a tick in common — they were not in one service');
        if (fa.desyncs || fb.desyncs) failures.push(`the scenes counted desyncs (A=${fa.desyncs} B=${fb.desyncs})`);
        if (fa.chefs < 2 || fb.chefs < 2) failures.push(`a machine does not seat both chefs (A=${fa.chefs} B=${fb.chefs})`);
        if (fa.isHost === fb.isHost) failures.push(`both clients say host=${fa.isHost} — one machine, one host`);
        if (fa.solo || fb.solo) failures.push(`a client ran the service solo (A=${fa.solo} B=${fb.solo}) — the table's start never reached the synced session`);
        if (all.length === 0) failures.push('no ckIntent ever came back in a ckFrame — the service never crossed the wire');
        if (JSON_OUT) {
            writeFileSync(JSON_OUT, JSON.stringify({ path, samples, stages, final: { a: fa, b: fb }, hashes: cmp }, null, 2));
            note(`samples written to ${JSON_OUT}`);
        }
    } catch (error) {
        failures.push(String(error?.message ?? error));
        // Where each client stood when it broke: the scene, the machine, and
        // whatever dialog was up with its buttons — the first thing to read.
        for (const page of browser.contexts().flatMap(context => context.pages())) {
            const where = await page
                .evaluate(() => ({
                    scene: window.__pmdTestApi?.currentScene?.(),
                    cafe: window.__pmdTestApi?.restaurantState?.()?.phase ?? null,
                    run: window.__pmdTestApi?.restaurantState?.()?.run ?? null,
                    dialog: [...document.querySelectorAll('[role=dialog]')].map(d =>
                        (d.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 300),
                    ),
                    buttons: [...document.querySelectorAll('[role=dialog] button')].map(
                        b => `${b.textContent?.trim()}${b.getAttribute('aria-disabled') === 'true' ? '(disabled)' : ''}`,
                    ),
                }))
                .catch(() => null);
            console.log(`  at failure: ${JSON.stringify(where)}`);
        }
    } finally {
        await browser.close();
    }
    if (failures.length) {
        console.log(`\n  ✗ ${failures.length} failure(s):`);
        for (const f of failures) console.log(`      ${f}`);
        process.exit(1);
    }
    console.log('\n  ✓ a two-day run, two clients: planning between the days, no desync, both paid');
}

await main();
