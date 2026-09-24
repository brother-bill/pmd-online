#!/usr/bin/env node
/**
 * Spinda's Café, two real clients, a two-day RUN (doc 45 §8.3, R9; §17's
 * amended R9: day 1, planning with a layout commit and a radio turn, day 2).
 *
 * The sync spec (`src/testing/restaurant-sync.spec.ts`) proves the protocol
 * in a fake room; `pnpm run measure:kitchen` counts its bytes offline. This
 * is the one place the café meets a real WebRTC link: two headless browsers
 * in one party, both at the chef's table (the probe asserts each lobby shows
 * BOTH chefs), the table host's card proposed, readied and started; a crew
 * bot on each client (`__pmdTestApi.restaurantBot` — every client runs the
 * whole deterministic crew over the same frames and presses only its own
 * chef, through the session like a key); and a tap on every RTCDataChannel
 * counting what actually left it.
 *
 * The run: day 1 is served; the host presses Continue on the results (the
 * guest's reads "Close" — only the host moves a run on); in planning the host
 * commits a re-organised room and turns the radio (`restaurantHost`, the sink
 * the planning panel uses) and both clients must show the same layout and
 * track; the host opens the doors; day 2 is served to its results.
 *
 * The card is the easy tier-0 menu (Apple Slices, Dream Juice, Sitrus
 * Sizzle) under the Relaxed patience assist, because a run's day has to be
 * WON to see the next one: the bot crew wins that card on every seed tried
 * (`restaurant-sync.spec.ts` plays the same run in a fake room), and loses the
 * Diner's default menu on some.
 *
 * …on an ideal clock. At 3–5 fps under software GL the live crews lose day 1
 * about one time in two, and a lost day ends the run. So a lost day 1 is a
 * PATH, not a failure (`continuePlantedRun`): the lost run closes as a player
 * sees it, the host's save is given the run the same crew wins on the same
 * card in the pure machine (`__pmdTestApi.restaurantPlantRun`, a fresh seed,
 * nothing eased), and the party continues it through the lobby's Continue
 * tab into day 2's planning. Nothing the game pays or judges changes; the
 * summary says which day 2 was played. `--lose-day-1` keeps both crews idle
 * on day 1 so the path runs on demand.
 *
 * Per second it prints, for each client: the machine's tick and hash, the
 * scene's `desyncs`, the intent round-trip p50/p95 (a guest's `ckIntent`
 * leaving its data channel → the `ckFrame` that carries it arriving back),
 * and bytes sent per `ck*` action — and at the end each client's `ckIntent`
 * bytes taken apart into first sends and outbox resends, by intent kind
 * (§3.7's chef upload). The two clients' hashes are ALSO compared
 * tick for tick (both pages keep the hash at every 20th tick), which is the
 * desync check that does not trust either client's own counter.
 *
 * Exits non-zero on any desync, on the two clients running different
 * machines (they never sat in one service), or on a missing payout (no
 * results dialog once the doors close). Timings are printed, never asserted.
 *
 * `--late` plays the other way in (§1.2, §3.6): over day 1's results the
 * guest RELOADS — a new peer id, its old chef gone for good — rejoins the
 * party and walks back into the café, which must find the running service
 * (the run-less `ckHello`), close the title card and spectate it with the
 * HUD's watching banner up; then the host's *Open the doors* must seat it in
 * its old chef's place, and day 2 is cooked by both as before.
 *
 * Usage (a server must be up — `ng serve --port 4201`, or the e2e build):
 *
 *   node scripts/mp-restaurant.mjs --headless
 *   node scripts/mp-restaurant.mjs --headless --json out.json   # + the samples, for the PR body
 *   node scripts/mp-restaurant.mjs --url http://localhost:4201 --seconds 300
 *   node scripts/mp-restaurant.mjs --headless --lose-day-1   # day 2 through the Continue tab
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
const LATE = flag('late');
const JSON_OUT = opt('json', '');
/** Keep both crews' hands in their pockets on day 1, so it is lost and the lost-day path runs. */
const LOSE_DAY_1 = flag('lose-day-1');

/** Hard stop for the run part, seconds (two Diner days are ~490 of service). */
const SECONDS = Number(opt('seconds', '720'));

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
 * A second loop, once a frame, keeps `restaurantState().hash` for every frame
 * it sees, so the probe can compare the two clients at the SAME frame rather
 * than at the same moment. The key is the frame seq (one per frame, the same
 * on both — a tick is not: a run's clock restarts each planning, and its
 * results frame the same tick while acks land), with the day and
 * planning/service beside it for the report; a solo service (each client's own
 * tutorial shift) is not the shared run and is not kept. It also counts
 * animation frames — the pages' paint rate, printed beside the round trip.
 */
function installTap() {
    const HEADER = 36;
    const TYPE_BYTES = 32;
    const decoder = new TextDecoder();
    const tap = {
        out: {},
        in: {},
        sentAt: new Map(),
        /**
         * Every `run:from:seq` this page put on a channel — a second send of
         * one is the outbox's resend. The run is in the key because a new
         * service (a continued run) numbers its intents from 1 again.
         */
        intentKeys: new Set(),
        /** `ckIntent` bytes by intent kind, first sends and resends apart. */
        intents: { first: {}, resend: {} },
        rtt: [],
        hashes: {},
        lastPhase: null,
        frames: 0,
    };
    window.__ckTap = tap;

    const bytesOf = data =>
        data instanceof ArrayBuffer ? new Uint8Array(data) : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : null;
    // Trystero 0.25 shares one peer connection across rooms and wraps every
    // action chunk in a ROOM frame (`shared-peer`'s wrapRoomFrame: version 1,
    // a 2-byte token length, the token); version 2 is a presence frame with
    // no action inside. The bytes counted are the whole frame — what the
    // channel carried.
    const unwrap = bytes => {
        if (bytes[0] === 1 && bytes.byteLength >= 3) {
            const header = 3 + ((bytes[1] << 8) | bytes[2]);
            return bytes.byteLength > header ? bytes.subarray(header) : null;
        }
        if (bytes[0] === 2) return null;
        return bytes;
    };
    const read = data => {
        const raw = bytesOf(data);
        const bytes = raw && unwrap(raw);
        if (!bytes || bytes.byteLength < HEADER) return null;
        const type = decoder.decode(bytes.subarray(0, TYPE_BYTES)).replace(/\0+$/, '');
        const tag = bytes[34];
        return { type, bytes, size: raw.byteLength, single: (tag & 1) === 1 && (tag & 2) === 0 && (tag & 8) === 8 };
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
                const key = p && `${p.run}:${p.from}:${p.seq}`;
                if (key) {
                    const again = tap.intentKeys.has(key);
                    count(again ? tap.intents.resend : tap.intents.first, p.i?.kind ?? '?', msg.size);
                    if (!again) {
                        tap.intentKeys.add(key);
                        tap.sentAt.set(key, performance.now());
                    }
                }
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
                                      const key = `${frame.run}:${input.c}:${input.q}`;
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
        if (state && state.phase !== 'lobby' && !state.solo) {
            tap.hashes[`${state.run?.day ?? 0}:${state.phase === 'planning' ? 'p' : 's'}:${state.frameSeq}`] = state.hash;
        }
        tap.frames += 1;
        if (state) tap.lastPhase = state.phase;
        requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
}

// ─── clients ───

async function openClient(browser, tag, starter) {
    // Small on purpose: two software-GL pages share this machine's cores, and
    // a big canvas's paint time is main-thread time the session waits behind.
    const context = await browser.newContext({ viewport: { width: 960, height: 600 } });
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
    return code;
}

/**
 * `--late`: the guest reloads over day 1's results — a new peer id — gets
 * back into the party (it rejoins by itself from the remembered code, or
 * types it), and walks into the café, where the running run must find it.
 */
async function reloadAndWalkIn(c, code) {
    const page = c.page;
    const before = c.selfId;
    // A reload's rejoin has hung here with no peer for 90 s (2 of 3 tries,
    // 2026-09-24: status 'rejoining', the host's presence never arriving) —
    // a party finding, not the café's. The café's question is what happens
    // AFTER a chef is back, so a hung rejoin is retried as another reload,
    // and each try is printed.
    for (let attempt = 1; ; attempt++) {
        await page.goto(`${URL}/?title=0`, { waitUntil: 'domcontentloaded' });
        await until(page, () => window.__pmdTestApi !== undefined, { label: `${c.tag} test api`, timeout: 90_000 });
        await page.getByRole('option', { name: /^play$/i }).click();
        await until(page, () => window.__pmdTestApi.currentScene() === 'HubWorldScene', { label: `${c.tag} hub`, timeout: 90_000 });
        // The party rejoins by itself from the code it remembers.
        const back = await until(page, () => window.__pmdTestApi.partyState()?.peers > 0, { label: `${c.tag} rejoin`, timeout: 30_000 })
            .then(() => true)
            .catch(() => false);
        const state = await page.evaluate(() => window.__pmdTestApi.partyState());
        note(`${c.tag} reload ${attempt}: ${back ? 'back in the party' : 'no peer after 30 s'} ${JSON.stringify(state)}`);
        if (back) break;
        if (attempt === 3) throw new Error(`${c.tag} never got back into party ${code} after a reload`);
    }
    await closeDialogs(c);
    c.selfId = await page.evaluate(() => window.__pmdTestApi.partyState().selfId ?? null);
    note(`${c.tag} reloaded: peer ${String(before).slice(0, 6)} → ${String(c.selfId).slice(0, 6)}`);
    await page.evaluate(() => window.__pmdTestApi.openRoad('north'));
    await until(page, () => window.__pmdTestApi.currentScene() === 'DistrictNorthScene', { label: `${c.tag} grounds`, timeout: 90_000 });
    await until(page, () => window.__pmdTestApi.districtStations()?.promptReady === true, { label: `${c.tag} grounds stations`, timeout: 60_000 });
    await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('restaurant'));
    await until(page, () => window.__pmdTestApi.restaurantState()?.watching === 'spectator', { label: `${c.tag} spectating`, timeout: 60_000 });
    const s = await page.evaluate(() => window.__pmdTestApi.restaurantState());
    const banner = await page.locator('app-restaurant-hud .banner.watching').innerText().catch(() => '(no banner)');
    const title = await page.locator('app-restaurant-title').count();
    note(`${c.tag} walked in and spectates: phase ${s.phase} day ${s.run?.day} self ${s.self} chefs ${s.chefs.length} · banner "${banner}" · title cards up: ${title}`);
    if (!/^Watching/.test(banner)) throw new Error(`${c.tag} spectates with no watching banner on the HUD`);
    if (title > 0) throw new Error(`${c.tag}'s title card stayed up over the service it walked in on`);
    await page.evaluate(() => window.__pmdTestApi.restaurantBot(true));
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
    // Walking in is the title card (§16.5), and it is modal: a player looks
    // around before they can walk up to anything. The station hook below
    // does not wait for it, so without this the card could open under
    // Spinda's pitch and sit there, doubling every button the lobby has.
    const title = page.locator('app-restaurant-title');
    await title.waitFor({ state: 'visible', timeout: 30_000 });
    await title.getByRole('button', { name: 'Look around', exact: true }).click();
    await title.waitFor({ state: 'detached', timeout: 10_000 });
    await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('chef-table'));
    await readStory(page);
    await page.getByRole('button', { name: "Let's cook" }).click();
    await until(page, () => window.__pmdTestApi.restaurantState()?.phase === 'ended', { label: `${c.tag} tutorial`, timeout: 120_000 });
    await page.getByRole('button', { name: 'Thanks, Spinda!' }).click();
    await readStory(page);
    note(`${c.tag} worked the shift`);
}

/** Where each client stands at the chef's table (`restaurantState().lobby`). */
const lobbyOf = c => c.page.evaluate(() => window.__pmdTestApi.restaurantState()?.lobby ?? null);

const dialog = c => c.page.getByRole('dialog');
const btn = (c, name) => dialog(c).getByRole('button', { name, exact: true });

/**
 * Both at the chef's table: Cook together on each (joining seats you), then
 * BOTH lobbies must show both chefs — the merge that failed before R6b.
 * Returns [host, guest]: the table host is the lower peer id.
 */
async function sitTogether(a, b) {
    for (const c of [a, b]) {
        await c.page.evaluate(() => void window.__pmdTestApi.openDistrictStation('chef-table'));
        await btn(c, 'Cook together').click();
    }
    for (const c of [a, b]) {
        await until(c.page, () => (window.__pmdTestApi.restaurantState()?.lobby?.seats.length ?? 0) === 2, {
            label: `${c.tag}'s lobby shows two chefs`,
            timeout: 30_000,
        });
    }
    const [la, lb] = [await lobbyOf(a), await lobbyOf(b)];
    note(`both lobbies show two chefs: A ${JSON.stringify(la.seats)} host ${la.host.slice(0, 6)} · B ${JSON.stringify(lb.seats)} host ${lb.host.slice(0, 6)}`);
    if (la.host !== lb.host || JSON.stringify(la.seats) !== JSON.stringify(lb.seats)) {
        throw new Error('the two lobbies disagree on the table');
    }
    const [host, guest] = la.host === a.selfId ? [a, b] : [b, a];
    note(`${host.tag} hosts the table`);
    return [host, guest];
}

/** Both ready on the card the host proposed; the crews go on (or off); the host starts. */
async function readyAndStart(host, guest, { bots = true } = {}) {
    for (const c of [host, guest]) {
        await btn(c, 'Ready').waitFor({ state: 'visible', timeout: 30_000 });
        await btn(c, 'Ready').click();
    }
    await until(
        host.page,
        () => [...document.querySelectorAll('[role=dialog] button')].some(el => el.textContent?.trim() === 'Start' && el.getAttribute('aria-disabled') !== 'true'),
        { label: 'Start enabled', timeout: 30_000 },
    );
    // The crews start together: both bots on before the doors open.
    for (const c of [host, guest]) await c.page.evaluate(on => window.__pmdTestApi.restaurantBot(on), bots);
    await btn(host, 'Start').click();
    note(`${host.tag} started the run`);
}

/**
 * A fresh run: the table host picks the card and proposes it; both ready; the
 * host starts, and day 1's doors open. Returns [host, guest].
 */
async function sitAndStart(a, b, { bots = true } = {}) {
    const [host, guest] = await sitTogether(a, b);
    // The card: Relaxed patience, and Dream Juice in for Oran Stew.
    await dialog(host).getByRole('tab', { name: 'Blueprint' }).click();
    for (let i = 0; i < 4; i++) {
        const patience = dialog(host).getByRole('button', { name: /^Customer patience:/ });
        if (/Relaxed/.test((await patience.getAttribute('aria-label')) ?? '')) break;
        await patience.click();
    }
    await dialog(host).getByRole('tab', { name: 'Menu' }).click();
    await dialog(host).getByRole('button', { name: /Dream Juice/ }).click();
    await dialog(host).getByRole('button', { name: /Oran Stew/ }).click();
    await btn(host, 'Propose').click();
    await until(host.page, () => window.__pmdTestApi.restaurantState()?.lobby?.proposed === true, { label: 'card proposed' });
    note(`${host.tag} proposed the card (Apple Slices, Dream Juice, Sitrus Sizzle; Relaxed patience)`);
    await readyAndStart(host, guest, { bots });
    for (const c of [host, guest]) {
        await until(c.page, () => ['countdown', 'service'].includes(window.__pmdTestApi.restaurantState()?.phase), {
            label: `${c.tag} service`,
            timeout: 60_000,
        });
    }
    for (const c of [host, guest]) await dayCardClosesAtService(c, 1);
    return [host, guest];
}

/**
 * A party's day card is read during the countdown and closes itself when the
 * doors open: nobody's key holds a party's countdown, so a card left up sat
 * over the room, and over that chef's input, for the whole day.
 */
async function dayCardClosesAtService(c, day) {
    await until(c.page, () => window.__pmdTestApi.restaurantState()?.phase !== 'countdown', {
        label: `${c.tag} day ${day} doors open`,
        timeout: 30_000,
    });
    await c.page.locator('app-restaurant-day-card').waitFor({ state: 'detached', timeout: 5_000 });
    note(`${c.tag} day ${day} card closed with the countdown`);
}

/** The day's results are up on a client (`disableClose`, so Escape leaves it). */
const resultsUp = c => c.page.locator('app-restaurant-results').count().then(n => n > 0);

/** Press the results' first button: the host's "Plan day N", the guest's "Close". */
async function continueFromResults(c) {
    const results = c.page.locator('app-restaurant-results');
    await results.waitFor({ state: 'visible', timeout: 60_000 });
    const button = results.locator('button[cdkfocusinitial]').first();
    const label = (await button.innerText()).trim();
    await button.click();
    return label;
}

/**
 * Day 1 was lost — at 3–5 fps under software GL the crew bots lose it about
 * one day in two, and a lost day ends the run (§13.1), so there is no day 2
 * to plan. The way on changes nothing the game pays or judges: the lost run
 * closes as a player sees it (results, the run summary, the title card), the
 * host's save is given a run the SAME crew won on an ideal clock
 * (`restaurantPlantRun`: day 1 of this card and these two chefs, re-cooked
 * in the pure machine on a fresh seed — no easier card, no softer rule), and
 * the party continues it through the lobby's Continue tab, which is the
 * path a player's saved run takes. Both clients land in day 2's planning,
 * where `planDay2` picks up. Returns the planted run.
 */
async function continuePlantedRun(host, guest) {
    await Promise.all(
        [host, guest].map(async c => {
            const label = await continueFromResults(c);
            const summary = c.page.locator('app-restaurant-summary');
            await summary.waitFor({ state: 'visible', timeout: 30_000 });
            await summary.locator('button[cdkfocusinitial]').first().click();
            const title = c.page.locator('app-restaurant-title');
            await title.waitFor({ state: 'visible', timeout: 30_000 });
            await title.getByRole('button', { name: 'Look around', exact: true }).click();
            await title.waitFor({ state: 'detached', timeout: 10_000 });
            note(`${c.tag} closed the lost run ("${label}", the summary, the title card)`);
        }),
    );
    const planted = await host.page.evaluate(() => window.__pmdTestApi.restaurantPlantRun());
    if (!planted) throw new Error('no seed tried gave the crew a won day 1 to plant — nothing to continue');
    note(`${host.tag}'s save holds a won run to continue: ${planted.runId}, day ${planted.day}`);

    const [again] = await sitTogether(host, guest);
    if (again !== host) throw new Error(`the table changed hosts between runs (${host.tag} → ${again.tag})`);
    await dialog(host).getByRole('tab', { name: 'Continue', exact: true }).click();
    await dialog(host).getByRole('button', { name: new RegExp(`Continue — Day ${planted.day}`) }).click();
    await btn(host, 'Propose').click();
    await until(host.page, () => window.__pmdTestApi.restaurantState()?.lobby?.proposed === true, { label: 'continue proposed' });
    note(`${host.tag} proposed continuing ${planted.runId} at day ${planted.day}`);
    await readyAndStart(host, guest);
    return planted;
}

/**
 * Between the days (§13.3): the host commits a re-organised room and turns
 * the radio through the planning panel's own sink, both clients must show
 * both, and the host opens the doors.
 */
async function planDay2(host, guest) {
    for (const c of [host, guest]) {
        await until(c.page, () => {
            const s = window.__pmdTestApi.restaurantState();
            return s?.phase === 'planning' && s.run?.day === 2;
        }, { label: `${c.tag} planning day 2`, timeout: 60_000 });
    }
    note('both clients are in planning for day 2');
    const before = await host.page.evaluate(() => window.__pmdTestApi.restaurantState());
    // The kitchen's middle counter row opened up — `kitchen-run.spec.ts`'s valid move.
    const layout = { rows: [...before.layout.rows], vessels: { ...before.layout.vessels } };
    layout.rows[5] = '#.PPPPPPPPP...PPPPPPPPP#';
    const layoutSent = await host.page.evaluate(l => window.__pmdTestApi.restaurantHost({ kind: 'layout', ...l }), layout);
    const at = (before.radioAt + 3) % 10;
    const radioSent = await host.page.evaluate(n => window.__pmdTestApi.restaurantHost({ kind: 'radio', at: n }), at);
    const guestRefused = !(await guest.page.evaluate(() => window.__pmdTestApi.restaurantHost({ kind: 'radio', at: 0 })));
    note(`host inputs sent: layout ${layoutSent}, radio ${radioSent} (→ ${at}); a guest's refused: ${guestRefused}`);
    for (const c of [host, guest]) {
        await until(
            c.page,
            ([r, n]) => {
                const s = window.__pmdTestApi.restaurantState();
                return s?.radioAt === n && JSON.stringify(s.layout?.rows) === JSON.stringify(r);
            },
            { label: `${c.tag} shows the new layout and the radio's track`, arg: [layout.rows, at], timeout: 10_000 },
        );
    }
    note('both clients show the committed layout and the radio on the same track');
    // Hashes THROUGH planning: stay until both clients have kept a planning
    // tick in common (frames flow at 20 Hz here too, §16.6).
    const plannedTicks = async c => c.page.evaluate(() => Object.keys(window.__ckTap.hashes).filter(k => k.startsWith('2:p:')));
    for (let i = 0; i < 40; i++) {
        const [pa, pb] = [await plannedTicks(host), await plannedTicks(guest)];
        if (pa.filter(k => pb.includes(k)).length >= 20) break;
        await sleep(250);
    }
    const opened = await host.page.evaluate(() => {
        const s = window.__pmdTestApi.restaurantState();
        return window.__pmdTestApi.restaurantHost({ kind: 'open', roster: s.chefs.map(chef => ({ peer: chef.peer, species: chef.species })) });
    });
    note(`host opened the doors for day 2: ${opened}`);
    if (LATE) {
        await until(guest.page, () => window.__pmdTestApi.restaurantState()?.self >= 0 && window.__pmdTestApi.restaurantState()?.watching === null, {
            label: `${guest.tag} seated for day 2`,
            timeout: 30_000,
        });
        const seated = await guest.page.evaluate(() => window.__pmdTestApi.restaurantState());
        note(`${guest.tag} is seated for day 2: self ${seated.self}, roster ${JSON.stringify(seated.chefs.map(chef => chef.peer.slice(0, 6)))}`);
    }
    for (const c of [host, guest]) {
        await until(c.page, () => ['countdown', 'service'].includes(window.__pmdTestApi.restaurantState()?.phase), {
            label: `${c.tag} day 2 service`,
            timeout: 30_000,
        });
    }
    for (const c of [host, guest]) await dayCardClosesAtService(c, 2);
    return { guestRefused };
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
            day: state?.run?.day ?? 0,
            runStatus: state?.run?.status ?? null,
            served: state?.served ?? 0,
            rttMs: state?.rttMs ?? null,
            syncTrouble: state?.syncTrouble ?? false,
            self: state?.self ?? -1,
            bot: state?.bot ?? null,
            parked: (state?.chefs ?? []).map(chef => chef.parked),
            tick: state?.tick ?? 0,
            hash: state?.hash ?? 0,
            desyncs: state?.desyncs ?? 0,
            isHost: state?.isHost ?? false,
            chefs: state?.chefs?.length ?? 0,
            rttN: rtt.length,
            rtt: rtt,
            out: ck(tap.out),
            in: ck(tap.in),
            hashes: tap.hashes,
            intents: tap.intents,
            frames: tap.frames,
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
        `${tag} d${s.day} t=${String(s.tick).padStart(5)} ${s.phase?.padEnd(10)} hash=${String(s.hash).padStart(10)} served=${s.served} ` +
        `fps=${prev ? Math.round((s.frames - prev.frames) / dt) : '-'} ` +
        `desyncs=${s.desyncs} host=${s.isHost ? 'y' : 'n'} bot=${s.bot ? `${s.bot.attached ? 'on' : 'off'}/${s.bot.pressed} [${(s.bot.crew ?? []).join(' | ')}]` : '-'} rtt p50/p95=${pct(sorted, 50).toFixed(0)}/${pct(sorted, 95).toFixed(0)}ms (n=${s.rttN}) ` +
        `out/s: ${rate(s.out, prev?.out) || '—'}`
    );
}

/** Ticks both clients hashed, and the ones where they disagree. */
function compareHashes(a, b) {
    const shared = Object.keys(a.hashes).filter(t => t in b.hashes);
    const differ = shared.filter(t => a.hashes[t] !== b.hashes[t]);
    return { shared: shared.length, differ };
}

// ─── main ───

async function main() {
    // ONE Chrome per client. Two pages in one browser share one GPU process,
    // and under software GL that process was the whole machine's bottleneck:
    // 270% CPU, both pages painting at 4-5 fps with their main threads parked
    // on it, and the round trip measured was a paint, not the link.
    const launch = () =>
        chromium.launch({
            headless: HEADLESS,
            args: [
                '--autoplay-policy=no-user-gesture-required',
                // A hidden host tab stalls the room (doc 45 §3.2): two headless
                // pages are two background tabs as far as the throttler knows.
                '--disable-background-timer-throttling',
                '--disable-renderer-backgrounding',
                '--disable-backgrounding-occluded-windows',
                // Phaser's canvas renderer, not WebGL. A headless box has no
                // GPU, so WebGL is SwiftShader on the CPU: measured 2026-09-24,
                // one page painted the café at 10-12 fps and two at 4-5, and
                // the room ran in 250 ms lurches — the host closed five ticks
                // per paint, a guest's presses arrived five at a time, and the
                // round trip printed was the paint (p50 ~420 ms, p95 ~800).
                // Canvas paints the same café at 60 fps here, which is what
                // a player's machine does, so the link is what gets measured.
                '--disable-webgl',
            ],
        });
    const browsers = [await launch(), await launch()];
    const failures = [];
    const samples = [];
    try {
        note(`server: ${URL}`);
        const a = await openClient(browsers[0], 'A', 'Charmander');
        const b = await openClient(browsers[1], 'B', 'Piplup');
        const code = await pair(a, b);
        await Promise.all([intoTheKitchen(a), intoTheKitchen(b)]);
        const [host, guest] = await sitAndStart(a, b, { bots: !LOSE_DAY_1 });
        note(`${LOSE_DAY_1 ? 'both crews idle on day 1 (--lose-day-1)' : 'both crews cooking'}; per-second report follows\n`);

        let prev = {};
        // Service seconds only — the whole-run rates below also divide by an
        // idle lost day, a lobby and planning, which is not §3.7's number.
        const SERVING = ['service', 'lastOrders'];
        const inService = { secs: 0, a: {}, b: {} };
        const deadline = Date.now() + SECONDS * 1000;
        let last = Date.now();
        const report = async () => {
            await sleep(1000);
            const now = Date.now();
            const dt = (now - last) / 1000;
            last = now;
            const sa = await sample(a);
            const sb = await sample(b);
            console.log(line('A', sa, prev.a, dt));
            console.log(line('B', sb, prev.b, dt));
            if (prev.a && [prev.a, prev.b, sa, sb].every(x => SERVING.includes(x.phase))) {
                inService.secs += dt;
                for (const [key, now_, then] of [['a', sa, prev.a], ['b', sb, prev.b]]) {
                    for (const [type, row] of Object.entries(now_.out)) {
                        const acc = (inService[key][type] ??= { bytes: 0, messages: 0 });
                        acc.bytes += row.bytes - (then.out[type]?.bytes ?? 0);
                        acc.messages += row.messages - (then.out[type]?.messages ?? 0);
                    }
                }
            }
            samples.push({
                at: (now - t0) / 1000,
                a: { ...sa, rtt: undefined, hashes: undefined, intents: undefined },
                b: { ...sb, rtt: undefined, hashes: undefined, intents: undefined },
            });
            prev = { a: sa, b: sb };
            if (now > deadline) throw new Error(`the run did not finish inside --seconds ${SECONDS}`);
            return [sa, sb];
        };
        const dayOver = (day, [sa, sb]) =>
            [sa, sb].every(x => (x.phase === 'ended' || x.phase === 'over') && x.day === day);

        // ── day 1 ──
        while (!dayOver(1, await report()));
        const d1 = await sample(host);
        note(`day 1 closed: ${d1.runStatus}, ${d1.served} served`);
        let planted = null;
        if (d1.runStatus === 'on') {
            if (LATE) await reloadAndWalkIn(guest, code);
            const [hostLabel, guestLabel] = await Promise.all([
                continueFromResults(host),
                LATE ? Promise.resolve('nothing: it spectates') : continueFromResults(guest),
            ]);
            note(`results: ${host.tag} pressed "${hostLabel}", ${guest.tag} pressed "${guestLabel}"`);
        } else {
            planted = await continuePlantedRun(host, guest);
        }

        // ── planning ──
        const planned = await planDay2(host, guest);
        if (!planned.guestRefused) failures.push("a guest's host input was accepted — only the host frames");
        for (const c of [host, guest]) await closeDialogs(c);

        // ── day 2 ──
        while (!dayOver(2, await report()));
        note('day 2 closed');

        const [fa, fb] = [await sample(a), await sample(b)];
        const cmp = compareHashes(fa, fb);
        console.log('\n  ── summary ──');
        console.log(
            planted
                ? `  day 1 was lost live (${d1.served} served); day 2 is ${planted.runId}'s, continued from the host's save`
                : `  day 1 was won live (${d1.served} served); day 2 is the same run's`,
        );
        console.log(`  hashes compared at ${cmp.shared} shared ticks; ${cmp.differ.length} disagree${cmp.differ.length ? ` (first at tick ${cmp.differ[0]})` : ''}`);
        console.log(`  desyncs counted by the scenes: A=${fa.desyncs} B=${fb.desyncs}`);
        console.log(`  chefs in each machine: A=${fa.chefs} B=${fb.chefs}; hosts: A=${fa.isHost} B=${fb.isHost}`);
        const all = [...fa.rtt, ...fb.rtt].sort((x, y) => x - y);
        console.log(`  intent round trip (guest ckIntent → ckFrame back): p50 ${pct(all, 50).toFixed(0)} ms, p95 ${pct(all, 95).toFixed(0)} ms, n=${all.length}`);
        const secs = samples.length || 1;
        const perService = (book, type) => {
            const row = book[type] ?? { bytes: 0, messages: 0 };
            return `${type} ${kb(row.bytes / (inService.secs || 1))}/s (${(row.messages / (inService.secs || 1)).toFixed(1)} msgs/s)`;
        };
        console.log(
            `  during service (${inService.secs.toFixed(0)} s): ${host.tag} host sends ${perService(inService[host === a ? 'a' : 'b'], 'ckFrame')}; ` +
                `${guest.tag} guest sends ${perService(inService[guest === a ? 'a' : 'b'], 'ckIntent')}`,
        );
        for (const [tag, s] of [['A', fa], ['B', fb]]) {
            for (const [dir, book] of [['sent', s.out], ['received', s.in]]) {
                const rows = Object.entries(book).map(([type, row]) => `${type} ${row.messages} msgs ${kb(row.bytes)} (${kb(row.bytes / secs)}/s, ${Math.round(row.bytes / row.messages)} B/msg)`);
                console.log(`  ${tag} ${dir}: ${rows.join(' · ') || 'nothing on ck*'}`);
            }
            // The `ckIntent` line above, taken apart: what the chef pressed
            // (first sends) and what the outbox sent again because no frame
            // had acked it inside `outboxIntervalMs` (§3.4) — by intent kind.
            for (const [what, book] of [['first sends', s.intents.first], ['resends', s.intents.resend]]) {
                const rows = Object.entries(book)
                    .sort(([, x], [, y]) => y.bytes - x.bytes)
                    .map(([kind, row]) => `${kind} ${row.messages} (${kb(row.bytes / secs)}/s)`);
                const total = Object.values(book).reduce((sum, row) => ({ bytes: sum.bytes + row.bytes, messages: sum.messages + row.messages }), { bytes: 0, messages: 0 });
                if (total.messages) console.log(`  ${tag} ckIntent ${what}: ${total.messages} msgs ${kb(total.bytes / secs)}/s — ${rows.join(' · ')}`);
            }
        }

        if (cmp.differ.length) failures.push(`the clients disagree at ${cmp.differ.length} hashed ticks`);
        if (cmp.shared === 0) failures.push('the clients never hashed a tick in common — they were not in one service');
        if (fa.desyncs || fb.desyncs) failures.push(`the scenes counted desyncs (A=${fa.desyncs} B=${fb.desyncs})`);
        if (fa.chefs < 2 || fb.chefs < 2) failures.push(`a machine does not seat both chefs (A=${fa.chefs} B=${fb.chefs})`);
        if (fa.isHost === fb.isHost) failures.push(`both clients say host=${fa.isHost} — one machine, one host`);
        if (all.length === 0) failures.push('no ckIntent ever came back in a ckFrame — the service never crossed the wire');
        if (fa.day !== 2 || fb.day !== 2) failures.push(`the run did not reach day 2 on both (A=${fa.day} B=${fb.day})`);
        const planningTicks = Object.keys(fa.hashes).filter(k => k.startsWith('2:p:') && k in fb.hashes).length;
        console.log(`  planning ticks hashed on both: ${planningTicks}`);
        if (planningTicks === 0) failures.push('no planning tick was hashed on both clients');
        for (const c of [a, b]) {
            await until(c.page, () => document.querySelector('app-restaurant-results') !== null, { label: `${c.tag} day 2 results`, timeout: 30_000 }).catch(() => undefined);
            if (!(await resultsUp(c))) failures.push(`${c.tag}: no results dialog once day 2's doors closed — no payout`);
        }
        if (JSON_OUT) {
            writeFileSync(JSON_OUT, JSON.stringify({ samples, final: { a: fa, b: fb }, hashes: cmp, inService, planted }, null, 2));
            note(`samples written to ${JSON_OUT}`);
        }
    } catch (error) {
        failures.push(String(error?.message ?? error));
        // Where each client stood when it broke: the scene, the machine, and
        // whatever dialog was up with its buttons — the first thing to read.
        for (const page of browsers.flatMap(browser => browser.contexts()).flatMap(context => context.pages())) {
            const where = await page
                .evaluate(() => ({
                    scene: window.__pmdTestApi?.currentScene?.(),
                    cafe: window.__pmdTestApi?.restaurantState?.()?.phase ?? null,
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
        await Promise.all(browsers.map(browser => browser.close()));
    }
    if (failures.length) {
        console.log(`\n  ✗ ${failures.length} failure(s):`);
        for (const f of failures) console.log(`      ${f}`);
        process.exit(1);
    }
    console.log('\n  ✓ a two-day run, two clients, one layout and one radio between, no desync, both paid');
}

await main();
