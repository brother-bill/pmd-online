#!/usr/bin/env node
/**
 * Two real clients, one party, side-by-side — the multiplayer debug harness.
 *
 * Trystero is peer-to-peer with no backend, so a desync cannot be reproduced
 * from one browser and cannot be read out of a server log. It needs two live
 * clients and a way to ask each of them "what do you see right now?" at the
 * same moment. That is the whole of this script.
 *
 * It does three things nothing else does:
 *
 * 1. **Pairs two clients for you.** Separate browser contexts (separate
 *    storage, so two genuinely different saves), quiz completed on each with a
 *    different starter, then A creates a party and B joins by the share code A
 *    printed. That handshake is fiddly enough by hand that it discourages
 *    reproducing bugs at all.
 * 2. **Interleaves both netcode logs into one stream.** `mp-debug.ts` already
 *    prefixes every line `[MPSync:<tag>]` with a session-relative timestamp
 *    "so two clients' logs can be pasted side by side" — this does the pasting,
 *    tagging each line A| or B| and printing them in arrival order.
 * 3. **Diffs what the two clients believe.** `--watch` polls both through
 *    `__pmdTestApi` and prints a line ONLY when their views disagree, which is
 *    what turns "sometimes an enemy is there for me and not for him" into a
 *    timestamped record with a floor number on it.
 *
 * Usage (dev server must be up: `ng serve --port 4201`, or the e2e build
 * served on the same port: `pnpm run e2e:build`, then `pnpm run e2e:serve`.
 * Its `environment.debugHooks` opens every hook used here, and it is how the
 * lossy-channel scenarios first ran, doc 39 §9):
 *
 *   node scripts/mp-two-clients.mjs                 # headed, pair, then leave both open
 *   node scripts/mp-two-clients.mjs --watch         # + desync watcher
 *   node scripts/mp-two-clients.mjs --dungeon       # + both enter a dungeon together
 *   node scripts/mp-two-clients.mjs --dungeon --items   # + the floor-item scenario
 *   node scripts/mp-two-clients.mjs --boss          # + the boss-arena spawn scenario
 *   node scripts/mp-two-clients.mjs --headless --watch --seconds 90
 *   node scripts/mp-two-clients.mjs --dungeon --dupe-probe   # thrown-gift dupe
 *   node scripts/mp-two-clients.mjs --dungeon --revive       # co-op revive
 *   node scripts/mp-two-clients.mjs --headless --dungeon --combat  # one hit, two screens
 *   node scripts/mp-two-clients.mjs --headless --walk --intent-loss 30       # lossy upstream hop
 *   node scripts/mp-two-clients.mjs --headless --kill-host --intent-loss 20  # …and a host change in it
 *   node scripts/mp-two-clients.mjs --stadium       # + the wardrobe scenario
 *   node scripts/mp-two-clients.mjs --headless --trade         # A and B swap stacks
 *   node scripts/mp-two-clients.mjs --headless --trade-reload  # B reloads mid hand-over
 *   node scripts/mp-two-clients.mjs --headless --trade-void    # B reloads before committing
 *   node scripts/mp-two-clients.mjs --help          # this text
 *
 * Flags:
 *   --url <u>       default http://localhost:4201
 *   --headless      no windows (CI / quick capture)
 *   --watch         poll both clients and report only DISAGREEMENTS
 *   --dungeon       after pairing, take both into Tiny Woods
 *   --items         run the floor-item scenario (implies --dungeon)
 *   --stadium-dance two browser processes: party sync, lobby, hits, standings, leave, join late
 *   --stadium       run the Stadium wardrobe scenario: A equips accessories,
 *                   both walk to the dance floor, and what each client draws
 *                   on the OTHER's body is compared — equipped outside,
 *                   changed inside, and across a reload → rejoin
 *   --trade         run the player-trade scenario (doc 54): A asks B, B
 *                   accepts on the real prompt, A offers 3 Oran Berries and
 *                   B 2 Apples, both press Ready, and the probe prints both
 *                   bags and both pmdTrades ledgers
 *   --trade-reload  the same trade, with B reloaded between `give` and
 *                   `take`: B commits, its `take` is lost on the way to A
 *                   (`tradeDropIncoming`), B reloads and rejoins, and A's
 *                   resent `give` is answered from B's ledger row. Both
 *                   settle and the summed counts must be unchanged
 *   --trade-void    the same trade, with B reloaded after both Readys but
 *                   before B has seen A's `give`: B comes back holding
 *                   nothing for that trade, answers `void`, and A's escrow
 *                   is refunded
 *   --boss          run the boss-arena spawn scenario (implies --dungeon):
 *                   both jump to the arena, sit through the cutscene, and
 *                   the tiles they end up on are compared across clients
 *   --walk          keep both players stepping, so rounds turn over at
 *                   gameplay rate instead of once per 60s AFK backstop
 *                   (use with --dungeon — an idle floor barely moves)
 *   --advance <n>   every n seconds, take BOTH clients down a floor
 *                   (`__pmdTestApi.advanceFloor`) — the floor-rebuild path
 *                   the owner's "usually when entering a new floor" names
 *   --dupe-probe    (with --dungeon) run the thrown-gift duplication check
 *   --revive        (with --dungeon) run the co-op revive scenario: A goes
 *                   down away from B, B must be TOLD and must be able to
 *                   revive from the bag without walking to the body
 *   --combat        run the two-screen combat scenario (doc 55 §6.1; implies
 *                   --dungeon): both players beside one enemy, A then B
 *                   strike it with `useMove` until it faints, and again on a
 *                   second enemy with the other client landing the KO. Per
 *                   hit it prints the number each screen drew, whether each
 *                   logged it, both screens' HP / alive for the enemy, and
 *                   which client held the floor; exits 1 on any split
 *   --intent-loss <pct>  run the lossy-channel scenario (doc 39 §4 step 9;
 *                   implies --dungeon): both clients drop <pct>% of the floor
 *                   intents they send (`__pmdTestApi.setIntentLoss`), the
 *                   floor's enemies are cleared and both players walk for
 *                   --loss-seconds, then the loss is lifted and the scenario
 *                   asks whether every intent got through anyway: some were
 *                   dropped, every outbox drained, nothing was given up (at
 *                   50% or less), no desync, and both clients hash the same
 *                   state at the same seq. Exits 1 on any of those. With
 *                   --kill-host the floor host is closed halfway through the
 *                   lossy walk, while the guest still holds lost intents.
 *                   It ends the run: --watch, --reload, --revive and the
 *                   rest are not run after it. --walk is implied
 *   --loss-seconds <n>  how long --intent-loss walks under loss (default 30)
 *   --reload        reload B and report whether it rejoins on its own
 *   --kill-host     close whichever client holds the floor, and report who
 *                   takes over (use with --dungeon)
 *   --seconds <n>   exit after n seconds (default: stay open until Ctrl-C)
 *   --quiet         suppress the [MPSync] stream, keep desync reports
 *   --help, -h      print this text and exit
 *
 * This is a DEBUG harness, not a spec: it asserts nothing and fails nothing.
 * It exists so a human (or an agent) can watch two clients disagree — with
 * the exceptions below, each of which drives a scenario end to end and exits
 * non-zero on a real result:
 *
 *  - `--dupe-probe` reproduces the thrown-gift duplication (see `dupeProbe`
 *    at the bottom) and fails when it does,
 *  - `--items` drives the floor-item sequence and prints ✓/✗ per step,
 *    because "does the host see the item" is a yes/no question with a right
 *    answer and no human worth making watch for it.
 *  - `--boss` takes both into a boss arena and compares where the cutscene
 *    left them, which is the one bug a screenshot of ONE client cannot show.
 *  - `--revive` drives the co-op revive end to end (doc 10 §5): the notice,
 *    the bag picker, and the refund when the host refuses.
 *  - `--combat` asks whether two screens agree about one hit: the number,
 *    the log line, and whether the enemy is still standing (doc 55 §6.1).
 *    It reads `__pmdTestApi.combatTrace()` on both clients after every hit,
 *    and ends with the non-host throwing a Gravelerock (doc 55 ticket 8).
 *  - `--stadium` asks whether a hat is replicated at all — what one client
 *    wears against what the other one DRAWS, which is a question no single
 *    browser can answer (owner 2026-09-22).
 *  - `--intent-loss` asks whether the floor's intents still all land when
 *    the peer-to-host hop loses some of them (doc 39 §4 step 9). Unit specs
 *    prove the outbox over a fake wire; this proves it over two real
 *    clients, Trystero and the scene's own input, and is the deploy-gate
 *    check the doc names (`--walk --intent-loss 30`, `--kill-host
 *    --intent-loss 20`), run where e2e is run.
 *  - `--trade`, `--trade-reload` and `--trade-void` drive one player trade
 *    each (doc 54 §8) and check where every item ended up. "Exactly once
 *    across a reload" is a property of two saves at once, which no unit
 *    spec holds and no single browser can show.
 */

if (process.argv.includes('--help') || process.argv.includes('-h')) {
    // The header above is the help: one text, so the flags cannot drift
    // from what `--help` says about them. Printed before Playwright is
    // even resolved, so it needs no browser and no dev server.
    const { readFileSync } = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    const source = readFileSync(fileURLToPath(import.meta.url), 'utf8');
    const header = source.slice(source.indexOf('/**') + 3, source.indexOf('*/'));
    console.log(
        header
            .split('\n')
            .map(line => line.replace(/^ \* ?/, '').replace(/^ \*$/, ''))
            .join('\n')
            .trim(),
    );
    process.exit(0);
}

/**
 * Playwright is pmd-online's own devDependency, so plain resolution finds it
 * from any working directory, in its own checkout or inside singularity.
 * Imported here rather than at the top so `--help` above answers without it.
 */
const { chromium } = await import('playwright');

const argv = process.argv.slice(2);
const flag = n => argv.includes(`--${n}`);
const opt = (n, d) => {
    const i = argv.indexOf(`--${n}`);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : d;
};

const URL = opt('url', 'http://localhost:4201');
const HEADLESS = flag('headless');
const WATCH = flag('watch');
const ITEMS = flag('items');
const BOSS = flag('boss');
const STADIUM = flag('stadium');
const STADIUM_DANCE = flag('stadium-dance');
const TRADE_RELOAD = flag('trade-reload');
const TRADE_VOID = flag('trade-void');
const TRADE = flag('trade') || TRADE_RELOAD || TRADE_VOID;
const COMBAT = flag('combat');
/** `--intent-loss <pct>`: 0 is off, and so is anything that is not a percent (checked in `main`). */
const INTENT_LOSS = Number(opt('intent-loss', '0'));
const LOSS_SECONDS = Number(opt('loss-seconds', '30'));
const DUNGEON = flag('dungeon') || ITEMS || BOSS || COMBAT || INTENT_LOSS > 0;
const WALK = flag('walk');
const ADVANCE = Number(opt('advance', '0'));
const DUPE_PROBE = flag('dupe-probe');
const REVIVE = flag('revive');
const RELOAD = flag('reload');
const KILL_HOST = flag('kill-host');
const QUIET = flag('quiet');
const SECONDS = Number(opt('seconds', '0'));

const t0 = Date.now();
const stamp = () => `+${((Date.now() - t0) / 1000).toFixed(3)}s`;
const say = (who, msg) => console.log(`${who}| ${stamp()} ${msg}`);
const note = msg => console.log(`  · ${msg}`);

/** Wait for a predicate evaluated in the page, without Playwright's assertion noise. */
async function until(page, fn, { timeout = 60_000, label = 'condition' } = {}) {
    const deadline = Date.now() + timeout;
    for (;;) {
        if (await page.evaluate(fn).catch(() => false)) return true;
        if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`);
        await new Promise(r => setTimeout(r, 250));
    }
}

/** `e2e/helpers/boot.ts`'s `HUB_ENTRY_BEATS`: what a save needs for Play to land in the square. */
const HUB_ENTRY_BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];

async function openClient(browser, tag, starter) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    page.on('console', m => {
        const text = m.text();
        if (text.includes('[MPSync')) {
            if (!QUIET) say(tag, text);
        } else if (m.type() === 'error') {
            // EVERY console.error, not just ones whose text says "error":
            // `EntityGrid`'s refusal to stack two entities on one tile reads
            // "enemy-0 cannot step onto peer-… at 9,18", and that line is the
            // whole story when a replicated enemy step goes missing. It was
            // filtered out by a keyword match and cost a repro run to notice.
            say(tag, `!! ${text.slice(0, 200)}`);
        }
    });
    page.on('pageerror', e => say(tag, `!! pageerror ${String(e).slice(0, 200)}`));

    // The boss scenario presses G, a Dev tools hotkey that is off until its
    // switch is on (`pmd.devTools.toggles.v1`, `dev-tool-toggles.ts`), so the
    // switch is stored before the page boots. The flag itself is `?debug`
    // (an alias of `?dev`).
    if (!STADIUM_DANCE) {
        await context.addInitScript(() => {
            localStorage.setItem('pmd.devTools.toggles.v1', JSON.stringify({ floorSkipKeys: true }));
        });
    }
    // Dance uses the normal dev / environment.debugHooks gate, never ?debug.
    await page.goto(`${URL}/?${STADIUM_DANCE ? '' : 'debug=1&'}title=0`, { waitUntil: 'domcontentloaded' });
    await until(page, () => window.__pmdTestApi !== undefined, {
        label: `${tag} test api`,
        timeout: 90_000,
    });
    await page.evaluate(() => {
        window.__mpDebug = true;
    });
    await page.evaluate(s => window.__pmdTestApi.completeQuiz('Docile', s), starter);
    // A save with only the quiz done plays into the quiz's result and the
    // beach, not the square (2026-12-19: every scenario timed out on "A hub"
    // until this). Spend the beats the e2e boot spends, `HUB_ENTRY_BEATS` in
    // `e2e/helpers/boot.ts` (a TS file this script cannot import; keep the
    // two lists equal).
    for (const beat of HUB_ENTRY_BEATS) {
        await page.evaluate(name => window.__pmdTestApi.markStoryBeat(name), beat);
    }
    await page.getByRole('option', { name: /^play$/i }).click();
    await until(page, () => window.__pmdTestApi.currentScene() === 'HubWorldScene', {
        label: `${tag} hub`,
        timeout: 90_000,
    });
    note(`${tag} is in the hub as ${starter}`);
    return { tag, context, page };
}

/** Open the Play-together dialog on its party tab. */
async function openPartyDialog(page) {
    await page.evaluate(() => window.__pmdTestApi.openHubStation('party'));
    const partyTab = page.getByRole('tab', { name: /party/i });
    if (await partyTab.count()) await partyTab.first().click().catch(() => {});
}

/**
 * The floor-item scenario (owner report 2026-09-21, ticket #462).
 *
 * "Multiplayer - items not sharing, dropping items not synced… Player who
 * is not host is able to pick up items host snatches even though host
 * can't… I think snatching should be the way it works."
 *
 * The ruling is SNATCH: the first player to claim a floor item gets it and
 * everyone else sees it vanish, no matter who is host. The old bug was that
 * the rule ran in exactly ONE direction, so every step below is run from
 * both sides — that symmetry IS the test:
 *
 *   1. host picks first  → the guest loses the item and cannot take it
 *   2. guest picks first → the HOST loses the item and cannot take it
 *   3. host drops        → the guest sees it on that tile
 *   4. guest drops       → the host sees it on that tile
 *   5. drop, then snatch → the dropped item is claimable like any other,
 *                          and vanishes for the client that lost the race
 *
 * Items are laid down with `placeFloorItem`, which replicates NOTHING: it
 * stands in for the seeded spawn both clients already agree on, so what is
 * under test is the claim, not the placement. Pickups go through
 * `takeFloorItem`, which is the real tile handler — same `ITEM_PICKED_UP`,
 * same claim intent as walking onto the tile.
 */
async function runItemScenario(host, guest) {
    const failures = [];
    const check = (label, ok, detail = '') => {
        console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? ` — ${detail}` : ''}`);
        if (!ok) failures.push(label);
    };

    // The leader's TILE — `playerPos()` is world pixels, which is not what
    // a tile-keyed item ledger is addressed by.
    const pos = c =>
        c.page.evaluate(() => window.__pmdTestApi.dungeonState().player?.position ?? null);
    // `floorItems()` answers `{ items, claimed }` — the claim set is what
    // the dupe probe compares; this scenario only asks what is still on the
    // board, so it unwraps to the list.
    const floorItems = c => c.page.evaluate(() => window.__pmdTestApi.floorItems().items);
    /** Lay `itemKey` on an ABSOLUTE tile (the api takes leader-relative). */
    const placeAt = async (c, itemKey, at) => {
        const me = await pos(c);
        return c.page.evaluate(
            ([k, dx, dy]) => window.__pmdTestApi.placeFloorItem(k, dx, dy),
            [itemKey, at.x - me.x, at.y - me.y],
        );
    };
    /** Take from an ABSOLUTE tile, through the real pickup + claim. */
    const takeAt = async (c, at) => {
        const me = await pos(c);
        return c.page.evaluate(
            ([dx, dy]) => window.__pmdTestApi.takeFloorItem(dx, dy),
            [at.x - me.x, at.y - me.y],
        );
    };
    const hasItemAt = async (c, at) =>
        (await floorItems(c)).some(i => i.x === at.x && i.y === at.y);
    const messages = c =>
        c.page.evaluate(() => (window.__pmdTestApi.dungeonState().messages ?? []).join(' | '));

    /**
     * Claims and drops cross the wire as intents and come back as ordered
     * events, so nothing here is synchronous. Poll rather than sleep: a
     * fixed wait is either a flake or a tax, and this harness runs on a box
     * whose spare CPU is not a constant.
     */
    const settles = async (fn, timeout = 8_000) => {
        const deadline = Date.now() + timeout;
        for (;;) {
            if (await fn()) return true;
            if (Date.now() > deadline) return false;
            await new Promise(r => setTimeout(r, 200));
        }
    };

    console.log('\n  ── floor items: snatch arbitration ──\n');

    // ── 1 & 2: one item, one tile, the race run from each side ──────────
    for (const [first, second] of [[host, guest], [guest, host]]) {
        const label = first === host ? 'host picks first' : 'peer picks first';
        // A tile both clients agree about: the FIRST client's own feet.
        const at = await pos(first);
        await placeAt(first, 'oran_berry', at);
        await placeAt(second, 'oran_berry', at);
        check(
            `${label}: both clients start with an item on ${at.x},${at.y}`,
            (await hasItemAt(first, at)) && (await hasItemAt(second, at)),
        );

        const taken = await takeAt(first, at);
        check(`${label}: the first client gets it`, taken === 'oran_berry', String(taken));

        // THE regression. Before the ledger a claim's verdict reached only
        // the winner, so the other client kept the item — and could take it.
        check(
            `${label}: it vanishes for the other client`,
            await settles(async () => !(await hasItemAt(second, at))),
        );
        const second_take = await takeAt(second, at);
        check(`${label}: the other client cannot take it`, second_take === null,
            String(second_take));
    }

    // ── 3, 4 & 5: a drop, from each side, then a race for the drop ──────
    for (const dropper of [host, guest]) {
        const other = dropper === host ? guest : host;
        const label = dropper === host ? 'host drops' : 'peer drops';
        await dropper.page.evaluate(() => window.__pmdTestApi.addToRunInventory('apple_red', 1));
        const before = new Set((await floorItems(other)).map(i => `${i.x},${i.y}`));
        check(
            `${label}: the drop goes through locally`,
            (await dropper.page.evaluate(() => window.__pmdTestApi.dropFloorItem('apple_red'))) === true,
        );

        // "it's not appearing for other players to see. Player host doesn't
        // see it." Both halves of that, one loop.
        let at = null;
        const appeared = await settles(async () => {
            const fresh = (await floorItems(other)).filter(
                i => i.itemKey === 'apple_red' && !before.has(`${i.x},${i.y}`),
            );
            at = fresh[0] ?? null;
            return at !== null;
        });
        check(`${label}: the other client materializes it`, appeared,
            at ? `${at.x},${at.y}` : 'never appeared');
        if (!appeared) continue;

        // A dropped item is a REAL item: snatchable like any other, by
        // whoever claims it first — here, the client that did not drop it.
        const grabbed = await takeAt(other, at);
        check(`${label}: the other client can snatch the drop`, grabbed === 'apple_red',
            String(grabbed));
        check(
            `${label}: the snatched drop vanishes for the dropper`,
            await settles(async () => !(await hasItemAt(dropper, at))),
        );
        check(`${label}: the dropper cannot take it back`, (await takeAt(dropper, at)) === null);
    }

    note(`host log: ${await messages(host)}`);
    note(`guest log: ${await messages(guest)}`);
    return failures;
}

/** Two real clients through the service entry points; no synthetic wire packets or clock pins. */
async function runStadiumDanceScenario(a, b) {
    const state = c => c.page.evaluate(() => window.__pmdTestApi.rhythmSession());
    const lobby = c => c.page.evaluate(() => window.__pmdTestApi.rhythmLobby());
    const close = async () => {
        await Promise.all([a, b].map(c => c.page.evaluate(() => window.__pmdTestApi.rhythmClose())));
        // Departures/end packets (or stale-run expiry) must settle before the next discovery.
        for (const c of [a, b]) await wait(c,
            () => window.__pmdTestApi.rhythmLobby().roomRun === null, 'previous run no longer advertised');
    };
    const assert = (label, ok) => {
        if (!ok) throw new Error(`Stadium dance: ${label}`);
        console.log(`  ✓ ${label}`);
    };
    const wait = (c, fn, label) => until(c.page, fn, { label: `${c.tag}: ${label}`, timeout: 90_000 });
    const running = c => wait(c, () => window.__pmdTestApi.rhythmSession().phase === 'playing', 'song running');
    const sameTimeline = async label => {
        // Include evaluation latency and two rendered frames: songMs is the audio/overlay clock,
        // not a fabricated session anchor. Server sample errors add; fallback RTT is bounded.
        const before = performance.now();
        const [sa, sb, ca, cb] = await Promise.all([
            state(a), state(b),
            a.page.evaluate(() => window.__pmdTestApi.serverClockState()),
            b.page.evaluate(() => window.__pmdTestApi.serverClockState()),
        ]);
        const clockError = ca.trusted && cb.trusted
            ? ((ca.rttMs ?? 0) + (cb.rttMs ?? 0)) / 2
            : sa.clockMaxRttMs / 2;
        const tolerance = clockError + performance.now() - before + 100;
        assert(`${label}: same runId`, !!sa.activeRun && sa.activeRun.runId === sb.activeRun?.runId);
        assert(`${label}: song positions within clock error (${Math.round(tolerance)}ms)`,
            Math.abs(sa.songMs - sb.songMs) <= tolerance);
        return sa.activeRun.runId;
    };
    // Run the real lane press on animation frames, recording the chart indices actually
    // pressed locally. All promises are awaited; no bot survives a scenario or a failure.
    const play = (c, stopAtMs = Infinity) => c.page.evaluate(async stopAt => {
        const api = window.__pmdTestApi;
        const pressed = new Set();
        const deadline = performance.now() + 90_000;
        while (api.rhythmSession().phase !== 'results' && api.rhythmSession().songMs < stopAt) {
            if (performance.now() > deadline) throw new Error('rhythm autoplay never completed');
            for (const n of api.rhythmNotes().notes) {
                if (n.progress >= 1 && !pressed.has(n.index)) {
                    pressed.add(n.index);
                    api.rhythmPress(n.lane);
                }
            }
            await new Promise(resolve => requestAnimationFrame(resolve));
        }
        return [...pressed];
    }, stopAtMs);
    const open = async () => {
        await a.page.evaluate(() => window.__pmdTestApi.rhythmOpenLobby());
        await wait(b, () => window.__pmdTestApi.rhythmLobby().roomRun?.phase === 'lobby' &&
            !!document.querySelector('.floor-notice')?.textContent?.trim(), 'lobby notice');
        await b.page.evaluate(() => window.__pmdTestApi.rhythmOpenLobby());
        for (const c of [a, b]) await wait(c,
            () => window.__pmdTestApi.rhythmLobby().lobby?.members.length === 2, 'two lobby members');
        assert('B saw A’s notice and joined the same lobby',
            (await lobby(a)).lobby.runId === (await lobby(b)).lobby.runId);
    };
    const ready = () => Promise.all([a, b].map(c => c.page.evaluate(() => window.__pmdTestApi.rhythmSetReady(true))));

    for (const c of [a, b]) {
        if (await c.page.evaluate(() => window.__pmdTestApi.currentScene()) !== 'ClubScene') {
            await c.page.evaluate(() => window.__pmdTestApi.openRoad('north'));
            await wait(c, () => window.__pmdTestApi.currentScene() === 'DistrictNorthScene', 'Guild Grounds');
            await c.page.evaluate(() => window.__pmdTestApi.openDistrictStation('stadium'));
            await wait(c, () => window.__pmdTestApi.currentScene() === 'ClubScene', 'club');
        }
    }
    // Both must enter before either can see a ghost with the club location.
    for (const c of [a, b]) await wait(c,
        () => window.__pmdTestApi.worldGhosts().length === 1, 'party mate on floor');
    console.log('\n  ── Stadium: dancing together ──\n');
    // #598's original party path, before using any lobby API.
    await a.page.evaluate(() => window.__pmdTestApi.rhythmStart());
    await b.page.evaluate(() => window.__pmdTestApi.rhythmStart());
    await Promise.all([running(a), running(b)]);
    await sameTimeline('pre-lobby party path');
    await close();

    await open();
    await ready(); // No host Start: prove all-ready auto-start.
    await Promise.all([running(a), running(b)]);
    const runId = await sameTimeline('all-ready auto-start');
    const pressed = await Promise.all([play(a, 8_000), play(b, 8_000)]);
    for (const [watcher, dancer, indices] of [[a, b, pressed[1]], [b, a, pressed[0]]]) {
        const self = (await state(dancer)).participants.find(row => row.self);
        await wait(watcher, () => window.__pmdTestApi.rhythmPeerHits().some(row =>
            row.hits.some(hit => hit.judgement !== 'miss')), 'relayed hits');
        const relayed = await watcher.page.evaluate(() => window.__pmdTestApi.rhythmPeerHits());
        const hits = relayed.find(row => row.peerId === self.peerId)?.hits ?? [];
        assert(`${watcher.tag} sees ${dancer.tag}’s hits at locally pressed note indices`,
            hits.some(hit => hit.judgement !== 'miss' && indices.includes(hit.note)) &&
            hits.every(hit => hit.judgement === 'miss' || indices.includes(hit.note)));
    }
    await Promise.all([play(a), play(b)]);
    for (const [watcher, dancer] of [[a, b], [b, a]]) {
        const final = (await state(dancer)).participants.find(row => row.self);
        assert(`${dancer.tag} finished the entire shared song`, final?.status === 'finished');
        await wait(watcher, () => window.__pmdTestApi.rhythmSession().participants.some(row =>
            !row.self && row.status === 'finished') &&
            !!document.querySelector('app-rhythm-standings tr:not(.self)[data-state="finished"]'), 'peer final standings');
        const remote = (await state(watcher)).participants.find(row => row.peerId === final.peerId);
        const visible = await watcher.page.evaluate(() => {
            const row = document.querySelector('app-rhythm-standings tbody tr:not(.self)');
            return [...(row?.querySelectorAll('td.num') ?? [])].map(cell => Number(cell.textContent.trim()));
        });
        assert(`${watcher.tag} has ${dancer.tag}’s matching final standings row`,
            remote.score === final.score && remote.judged === final.judged &&
            visible[1] === final.score && visible[3] === final.maxCombo &&
            (await state(watcher)).resultRunId === runId);
    }
    await close();

    await open();
    await ready();
    await Promise.all([running(a), running(b)]);
    const leaveRunId = await sameTimeline('departure run');
    await Promise.all([play(a, 8_000), play(b, 8_000)]);
    const beforeLeave = await state(a);
    await b.page.evaluate(() => window.__pmdTestApi.rhythmQuit());
    await wait(a, () => window.__pmdTestApi.rhythmSession().participants.some(row =>
        !row.self && row.status === 'left'), 'B marked left');
    await play(a, 12_000);
    const afterLeave = await state(a);
    assert('B leaves mid-song; A retains the run and advances without restarting',
        afterLeave.activeRun.runId === leaveRunId && afterLeave.songMs > beforeLeave.songMs &&
        afterLeave.phase === 'playing');
    await close();

    await open();
    await a.page.evaluate(() => window.__pmdTestApi.rhythmSetReady(true));
    assert('B remains not ready', (await lobby(b)).lobby.members.find(row => row.self)?.ready === false);
    assert('host can start while B waits', await a.page.evaluate(() => window.__pmdTestApi.rhythmStartLobby()));
    await running(a);
    await wait(b, () => window.__pmdTestApi.rhythmLobby().syncStatus.kind === 'lobby-started' &&
        window.__pmdTestApi.rhythmLobby().lobby?.playing === false &&
        !window.__pmdTestApi.rhythmNotes().running &&
        !!document.querySelector('app-rhythm-lobby-panel button.action'), 'join-late offer');
    assert('B is offered Join the song, without being forced to start',
        await b.page.getByRole('button', { name: /join the song/i }).isVisible());
    await close();
}

/**
 * The Stadium wardrobe scenario (owner report 2026-09-22).
 *
 * "Wardrobe items aren't reflected in the Stadium dance floor. Is it
 * replicated to other players for them to see too? We need that multiplayer
 * feature working. Don't we have a peer multiplayer test script that might
 * help us with this?" — this is that script, and this is that scenario.
 *
 * The question has two halves and they fail separately, which is why every
 * step below asks BOTH clients:
 *
 *  - **Do I see it on me?** `sceneSprites('accessory:')` is the rig's own
 *    images in the live scene (`PokemonAccessoryRig` names every one of them
 *    `accessory:<id>`), with the properties that decide whether a player
 *    actually saw it — `visible`, `alpha`, and the depth it sorted to.
 *  - **Do they see it on me?** `worldGhosts()` is what the OTHER client's
 *    dance floor is drawing, `accessories` being the ids that client's driver
 *    accepted rather than the string that arrived on the wire.
 *
 * Three cases, and the ORDER is the argument. Walking in from the Guild
 * Grounds is the one path that worked before this pass, because the district
 * wrote `accessories` on its way out and presence is a merge — so it is the
 * weakest check here, and the two after it are the ones that were broken:
 *
 *  1. equip outside → walk in: both clients agree on the hat.
 *  2. equip INSIDE the club: the club has to broadcast its own wardrobe, or
 *     the change reaches nobody (it used to update the local driver only).
 *  3. reload → rejoin → walk back in: a client that never touched a district
 *     after the refresh still has to arrive dressed.
 *
 * `equipAccessories` is used rather than `previewAccessories` on purpose: a
 * preview is a scene-local push at one driver, saves nothing and broadcasts
 * nothing, so a scenario built on it would pass with the feature entirely
 * unbuilt.
 */
async function runStadiumScenario(a, b) {
    const failures = [];
    const check = (label, ok, detail = '') => {
        console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? ` — ${detail}` : ''}`);
        if (!ok) failures.push(label);
    };

    /** Equip for real — the save the wardrobe dialog writes. */
    const equip = (c, ids) =>
        c.page.evaluate(list => window.__pmdTestApi.equipAccessories(list), ids);
    /** This client's own rig images, as the player would see them. */
    const worn = c => c.page.evaluate(() => window.__pmdTestApi.sceneSprites('accessory:'));
    /** What this client draws for everybody ELSE on its dance floor. */
    const ghosts = c => c.page.evaluate(() => window.__pmdTestApi.worldGhosts());
    const scene = c => c.page.evaluate(() => window.__pmdTestApi.currentScene());

    /**
     * Presence is a 50ms position tick and a 3s heartbeat, and a wardrobe save
     * is broadcast the moment it lands — but a ghost is also a CDN sprite
     * fetch. Poll; a fixed sleep here is either a flake or a tax.
     */
    const settles = async (fn, timeout = 20_000) => {
        const deadline = Date.now() + timeout;
        for (;;) {
            if (await fn().catch(() => false)) return true;
            if (Date.now() > deadline) return false;
            await new Promise(r => setTimeout(r, 250));
        }
    };
    /** Does `watcher` draw exactly `ids` on the one ghost it can see? */
    const seesAccessories = (watcher, ids) => async () => {
        const seen = await ghosts(watcher);
        return seen.length === 1 && seen[0].accessories?.join(',') === ids.join(',');
    };

    /** Square → Guild Grounds → the Stadium, by the doors, on both clients. */
    const walkIn = async c => {
        await until(c.page, () => window.__pmdTestApi.currentScene() === 'HubWorldScene', {
            label: `${c.tag} square`,
            timeout: 90_000,
        });
        await c.page.evaluate(() => window.__pmdTestApi.openRoad('north'));
        await until(
            c.page,
            () => window.__pmdTestApi.currentScene() === 'DistrictNorthScene',
            { label: `${c.tag} Guild Grounds`, timeout: 90_000 },
        );
        await c.page.evaluate(() => window.__pmdTestApi.openDistrictStation('stadium'));
        await until(c.page, () => window.__pmdTestApi.currentScene() === 'ClubScene', {
            label: `${c.tag} dance floor`,
            timeout: 90_000,
        });
    };

    console.log('\n  ── the Stadium: is a hat replicated to the other player? ──\n');

    // ── 1: equipped outside, worn inside, seen by the other client ──────────
    const HAT = ['straw-hat', 'gold-pendant'];
    const accepted = await equip(a, HAT);
    check('A equips a hat and a pendant', accepted.join(',') === HAT.join(','), String(accepted));

    await walkIn(a);
    await walkIn(b);
    check('both clients are on the dance floor', (await scene(a)) === 'ClubScene' && (await scene(b)) === 'ClubScene',
        `A=${await scene(a)} B=${await scene(b)}`);

    // On A's own body: the rig exists, and it is drawable. Named images, not
    // a count — B is on this floor too, and a room where the OTHER player's
    // hat is the one being counted would pass with A's missing.
    const aWorn = await worn(a);
    check(
        'A is wearing both accessories in the room',
        HAT.every(id => aWorn.some(s => s.name === `accessory:${id}`)),
        aWorn.map(s => s.name).join(' ') || 'nothing',
    );
    check(
        'and they are actually drawn (visible, not transparent)',
        aWorn.length > 0 && aWorn.every(s => s.visible && s.alpha > 0),
        aWorn.map(s => `${s.name} vis=${s.visible} a=${s.alpha} d=${s.depth}`).join(' | '),
    );

    // THE question. Before this pass B saw them only because the Guild
    // Grounds had broadcast the field on the way through.
    check('B sees them on A', await settles(seesAccessories(b, HAT)),
        JSON.stringify(await ghosts(b)));

    // A hat belongs to ONE body: it must sort within a hair of its wearer, or
    // it draws over whoever is dancing between them (the club's y-sort band is
    // ~25.3–25.7 for the whole floor).
    // `sceneSprites` matches a SUBSTRING, and the shadow is named
    // `club-avatar-shadow` — and is added first, so a bare [0] is the shadow.
    const aBody = (
        await a.page.evaluate(() => window.__pmdTestApi.sceneSprites('club-avatar'))
    ).find(s => s.name === 'club-avatar');
    check(
        'the accessories sort with the body, not across the room',
        !!aBody && aWorn.every(s => Math.abs(s.depth - aBody.depth) < 0.01),
        aBody ? `body ${aBody.depth} vs ${aWorn.map(s => s.depth).join(', ')}` : 'no avatar',
    );

    // ── 2: the wardrobe CHANGES while the club is live ──────────────────────
    const SWAP = ['ribbon-hat'];
    await equip(a, SWAP);
    check('A swaps hats without leaving the dance floor',
        await settles(async () => (await worn(a)).length === SWAP.length));
    // The gap this scenario exists for: the club's bind used to update its own
    // driver and never touch presence, so this change reached nobody.
    check('B sees the swap', await settles(seesAccessories(b, SWAP)),
        JSON.stringify(await ghosts(b)));

    // ── 3: A reloads and comes back ─────────────────────────────────────────
    //
    // A refresh drops every scene A was in, so nothing it did outdoors is
    // standing any more: whatever B sees after this, the club said.
    note('reloading A inside the club…');
    await a.page.reload({ waitUntil: 'domcontentloaded' });
    await until(a.page, () => window.__pmdTestApi !== undefined, {
        label: 'A test api after reload',
        timeout: 90_000,
    });
    await a.page.evaluate(() => {
        window.__mpDebug = true;
    });
    await a.page.getByRole('option', { name: /^play$/i }).click();
    const rejoined = await settles(
        () => a.page.evaluate(() => window.__pmdTestApi.partyState().rejoin.status === 'rejoined'),
        90_000,
    );
    check('A rejoins its party on its own', rejoined);
    await walkIn(a);
    check('B still sees the hat on the dancer who reloaded',
        await settles(seesAccessories(b, SWAP)), JSON.stringify(await ghosts(b)));
    // …and the other direction, which has never been asserted anywhere: B is
    // wearing nothing, and A must draw exactly that rather than a stale hat.
    check('A sees B, bare-headed', await settles(seesAccessories(a, [])),
        JSON.stringify(await ghosts(a)));

    return failures;
}

/**
 * The player-trade scenarios (doc 54 §8, TR-6).
 *
 * Every one is the same trade, and the flag decides where a reload lands:
 *
 *  - `swap`: nobody reloads. A asks, B accepts on the real prompt (the
 *    `alertdialog`'s Look button), A offers 3 Oran Berries and B 2 Apples,
 *    B presses Ready and then A, which is what starts A's escrow.
 *  - `reload` (`--trade-reload`): B commits, but its `take` never reaches
 *    A (A drops incoming `take` with `tradeDropIncoming`, the stand-in for a
 *    message lost to the reload). So A sits escrowed and B sits committed,
 *    and THEN B reloads. Without the drop the window between `give` and
 *    `take` is a few milliseconds, and a probe that tried to reload into it
 *    would usually test the swap instead and say nothing. B must come back,
 *    rebuild its trade from its `pmdTrades` row, and answer A's resent
 *    `give` with the same `take`; both settle, nothing doubles.
 *  - `void` (`--trade-void`): both press Ready, A escrows, and B reloads
 *    before it has seen A's `give` (B drops incoming `give` until the reload
 *    clears it). B has no row and no live trade for that id, so it answers
 *    `void`, and A refunds its escrow. "Before Ready" in the ticket reads
 *    as before B's side of the hand-over: a reload before B's own Ready
 *    would only cancel a trade nothing had moved in, and A would hold no
 *    escrow to refund.
 *
 * Items are SET, not added (`seedBag`), so the totals are known whatever
 * the quiz handed out, and the check that matters is arithmetic: per item,
 * A's bag + B's bag + any escrow still open is the same at the end as at
 * the start.
 */
async function runTradeScenario(a, b, mode) {
    const failures = [];
    const check = (label, ok, detail = '') => {
        console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? ` — ${detail}` : ''}`);
        if (!ok) failures.push(label);
    };

    const GIVE = 'oran_berry';
    const TAKE = 'apple_red';
    const ITEMS = [GIVE, TAKE];
    const state = c => c.page.evaluate(() => window.__pmdTestApi.tradeState());
    const bag = c => c.page.evaluate(() => window.__pmdTestApi.getBag());
    const rowOf = async (c, id) => (await state(c)).ledger.find(r => r.id === id) ?? null;
    /** Per traded item: loose and stuck copies in the bag, plus what an open escrow holds. */
    const holdings = async c => {
        const [rows, s] = await Promise.all([bag(c), state(c)]);
        const held = Object.fromEntries(ITEMS.map(id => [id, rows.find(r => r.itemId === id)?.qty ?? 0]));
        for (const row of s.ledger) {
            if (row.role !== 'requester' || !['escrowing', 'escrowed'].includes(row.phase)) continue;
            for (const [id, qty] of row.out) if (id in held) held[id] += qty;
        }
        return held;
    };
    const totals = async () => {
        const [ha, hb] = await Promise.all([holdings(a), holdings(b)]);
        return Object.fromEntries(ITEMS.map(id => [id, ha[id] + hb[id]]));
    };
    /**
     * A trade crosses the wire as messages and lands as database writes,
     * and a resend after a rejoin waits on `orphanResendMs` (30s) when the
     * join-time one is missed. Poll; a fixed sleep is a flake or a tax.
     */
    const settles = async (fn, timeout = 20_000) => {
        const deadline = Date.now() + timeout;
        for (;;) {
            if (await fn().catch(() => false)) return true;
            if (Date.now() > deadline) return false;
            await new Promise(r => setTimeout(r, 250));
        }
    };
    const phaseIs = (c, phases) => async () => phases.includes((await state(c)).live?.phase);
    const rowIs = (c, id, phases) => async () => phases.includes((await rowOf(c, id))?.phase);
    const printBoth = async label => {
        for (const c of [a, b]) {
            const [rows, s] = await Promise.all([bag(c), state(c)]);
            note(`${c.tag} bag ${label}: ${rows.map(r => `${r.itemId}×${r.qty}`).join(' ') || 'empty'}`);
            note(
                `${c.tag} ledger ${label}: ` +
                    (s.ledger
                        .map(r => `${r.id.slice(0, 4)} ${r.role} ${r.phase} out=${JSON.stringify(r.out)} in=${JSON.stringify(r.in)}`)
                        .join(' | ') || 'empty'),
            );
        }
    };

    console.log(`\n  ── player trade: ${mode} ──\n`);

    // ── setup: known stacks on both sides ───────────────────────────────────
    await a.page.evaluate(rows => window.__pmdTestApi.seedBag(rows), [[GIVE, 5], [TAKE, 0]]);
    await b.page.evaluate(rows => window.__pmdTestApi.seedBag(rows), [[GIVE, 0], [TAKE, 4]]);
    const before = await totals();
    note(`totals before: ${JSON.stringify(before)}`);

    // ── ask, and accept on the real prompt ──────────────────────────────────
    const peers = (await state(a)).peers;
    check('A sees exactly one party member to trade with', peers.length === 1, JSON.stringify(peers));
    if (peers.length !== 1) return failures;
    const asked = await a.page.evaluate(name => window.__pmdTestApi.tradeAsk(name), peers[0].name);
    check(`A asks ${peers[0].name} to trade`, asked === 'asked', asked);
    if (asked !== 'asked') return failures;
    const id = (await state(a)).live?.id;

    check('B is asked', await settles(phaseIs(b, ['asked'])), JSON.stringify((await state(b)).live));
    await b.page.locator('[role=alertdialog] button.look').click();
    check('B accepts on the prompt and both tables are open',
        (await settles(phaseIs(a, ['open']))) && (await settles(phaseIs(b, ['open']))));

    // ── offers ──────────────────────────────────────────────────────────────
    await a.page.evaluate(rows => window.__pmdTestApi.tradeOffer(rows), [[GIVE, 3]]);
    await b.page.evaluate(rows => window.__pmdTestApi.tradeOffer(rows), [[TAKE, 2]]);
    const sees = (c, rows) => async () => JSON.stringify((await state(c)).live?.theirs) === JSON.stringify(rows);
    check('each side sees the other\'s offer',
        (await settles(sees(a, [[TAKE, 2]]))) && (await settles(sees(b, [[GIVE, 3]]))));

    // ── the hold that puts the reload where the flag says ──────────────────
    if (mode === 'reload') await a.page.evaluate(() => window.__pmdTestApi.tradeDropIncoming(['take']));
    if (mode === 'void') await b.page.evaluate(() => window.__pmdTestApi.tradeDropIncoming(['give']));

    // ── Ready: B first, so A's own Ready is the second and starts the escrow
    await b.page.evaluate(() => window.__pmdTestApi.tradeReady());
    check('A sees B Ready', await settles(async () => (await state(a)).live?.theirReady === true));
    await a.page.evaluate(() => window.__pmdTestApi.tradeReady());

    if (mode === 'swap') {
        check('A settles (done)', await settles(rowIs(a, id, ['done'])), JSON.stringify(await rowOf(a, id)));
        check('B settles (done)', await settles(rowIs(b, id, ['done'])), JSON.stringify(await rowOf(b, id)));
    } else {
        check('A escrows its side', await settles(rowIs(a, id, ['escrowed'])), JSON.stringify(await rowOf(a, id)));
        if (mode === 'reload') {
            check('B commits, and its take is lost on the way',
                await settles(rowIs(b, id, ['committed'])), JSON.stringify(await rowOf(b, id)));
            check('A is still escrowed when B reloads', (await rowOf(a, id))?.phase === 'escrowed');
        } else {
            check('B has not committed when it reloads', (await rowOf(b, id)) === null,
                JSON.stringify(await rowOf(b, id)));
        }
        await printBoth('before B reloads');
        note('reloading B…');
        await b.page.reload({ waitUntil: 'domcontentloaded' });
        // The old page is gone, so nothing it sent can still be on its way;
        // the next `take` is the reloaded B answering from its row.
        if (mode === 'reload') await a.page.evaluate(() => window.__pmdTestApi.tradeDropIncoming([]));
        check('B rejoins its party on its own', await rejoinAfterReload(b));
        if (mode === 'reload') {
            check('A settles from the reloaded B\'s take (done)',
                await settles(rowIs(a, id, ['done']), 90_000), JSON.stringify(await rowOf(a, id)));
            // `fin` is sent once per `take`; a lost one leaves B's row at
            // `committed`, which is settled for B (doc 54 §3.4).
            check('B is settled (committed or done)',
                await settles(rowIs(b, id, ['committed', 'done'])), JSON.stringify(await rowOf(b, id)));
        } else {
            check('A\'s escrow is refunded on B\'s void',
                await settles(rowIs(a, id, ['refunded']), 90_000), JSON.stringify(await rowOf(a, id)));
            check('B holds no row for the trade', (await rowOf(b, id)) === null,
                JSON.stringify(await rowOf(b, id)));
        }
    }

    // ── where everything ended up ───────────────────────────────────────────
    await printBoth('after');
    const after = await totals();
    note(`totals after: ${JSON.stringify(after)}`);
    check('per item, the summed counts are unchanged',
        ITEMS.every(item => after[item] === before[item]),
        `${JSON.stringify(before)} → ${JSON.stringify(after)}`);
    const [ha, hb] = await Promise.all([holdings(a), holdings(b)]);
    const swapped = mode !== 'void';
    const want = swapped
        ? { a: { [GIVE]: 2, [TAKE]: 2 }, b: { [GIVE]: 3, [TAKE]: 2 } }
        : { a: { [GIVE]: 5, [TAKE]: 0 }, b: { [GIVE]: 0, [TAKE]: 4 } };
    check(swapped ? 'each side holds what it traded for' : 'both bags are back where they started',
        JSON.stringify(ha) === JSON.stringify(want.a) && JSON.stringify(hb) === JSON.stringify(want.b),
        `A ${JSON.stringify(ha)} B ${JSON.stringify(hb)}`);
    return failures;
}

/**
 * Reload → Play → back in the party, the way `--reload` does it, for a
 * scenario that needs the client back rather than a report on whether it
 * came. Answers whether the rejoin happened.
 */
async function rejoinAfterReload(c) {
    await until(c.page, () => window.__pmdTestApi !== undefined, {
        label: `${c.tag} test api after reload`,
        timeout: 90_000,
    });
    await c.page.evaluate(() => {
        window.__mpDebug = true;
    });
    await c.page.getByRole('option', { name: /^play$/i }).click();
    try {
        await until(c.page, () => window.__pmdTestApi.partyState().rejoin.status === 'rejoined', {
            label: `${c.tag} rejoins its party`,
            timeout: 90_000,
        });
        return true;
    } catch (e) {
        note(`${c.tag}: ${e.message}`);
        return false;
    }
}

/**
 * The boss-arena spawn scenario (owner report 2026-09-21).
 *
 * "When we load into a boss cutscene, after the scene ends and the fight
 * begins, it spawns all players on the same tile, so they start teleporting
 * people elsewhere in the room."
 *
 * The arena hands out one `playerSpawn`, and the intro cutscene walks the
 * LOCAL player to the middle of the room — which is every client, for its
 * own player. So the fight opened with the whole party claiming one tile,
 * `EntityGrid` refusing the stack, and the losers being shoved somewhere
 * else ("A teammate got there first!").
 *
 * Both clients jump to the arena with the `G` debug hotkey (`?debug` and
 * the hub's floor-skip switch, the same key a human uses to skip the
 * grind), click the cutscene through, and
 * then answer the three questions the report is made of: are they on
 * different tiles, do the two clients AGREE about which tiles, and did
 * anyone get displaced getting there.
 */
async function runBossScenario(a, b) {
    const failures = [];
    const check = (label, ok, detail = '') => {
        console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? ` — ${detail}` : ''}`);
        if (!ok) failures.push(label);
    };
    const tile = c =>
        c.page.evaluate(() => window.__pmdTestApi.dungeonState().player?.position ?? null);
    const key = p => (p ? `${p.x},${p.y}` : 'nowhere');
    const state = c =>
        c.page.evaluate(() => ({
            onBossFloor: window.__pmdTestApi.runState().onBossFloor,
            enemies: window.__pmdTestApi.dungeonState().bossCount,
            ready: window.__pmdTestApi.playerPromptReady(),
            mirrors: window.__pmdTestApi.peerMirrors(),
            selfId: window.__pmdTestApi.partyState().selfId,
            messages: window.__pmdTestApi.dungeonState().messages ?? [],
        }));

    console.log('\n  ── boss arena: one tile each ──\n');

    for (const c of [a, b]) {
        // Phaser's keyboard is on window; a focused chat box would eat the G.
        await c.page.evaluate(() => document.activeElement?.blur?.());
        await c.page.keyboard.press('g');
    }
    for (const c of [a, b]) {
        await until(c.page, () => window.__pmdTestApi.runState().onBossFloor === true, {
            label: `${c.tag} boss floor`,
            timeout: 60_000,
        }).catch(e => note(`${c.tag}: ${e.message}`));
    }

    // Click the cutscene through on both clients until the guardian is
    // actually spawned — the intro ends by swapping the lone stand-in for
    // the real fight, so `enemyCount` is the handover, not a timer.
    const deadline = Date.now() + 180_000;
    for (;;) {
        const [sa, sb] = [await state(a), await state(b)];
        if (sa.enemies > 0 && sb.enemies > 0 && sa.ready && sb.ready) break;
        if (Date.now() > deadline) {
            note('the cutscene never handed over — is a choice box waiting?');
            break;
        }
        for (const c of [a, b]) {
            // Only ever click the box itself: the story dialog advances on
            // click, and a stray Enter in the dungeon opens the chat.
            const box = c.page.locator('[role=dialog]').first();
            if (await box.isVisible().catch(() => false)) {
                await box.click({ timeout: 1_000 }).catch(() => {});
            }
        }
        await new Promise(r => setTimeout(r, 350));
    }

    const [sa, sb] = [await state(a), await state(b)];
    const [ta, tb] = [await tile(a), await tile(b)];
    check('both clients are in the arena', sa.onBossFloor && sb.onBossFloor);
    check('the boss is up on both', sa.enemies > 0 && sb.enemies > 0,
        `A:${sa.enemies} B:${sb.enemies}`);

    // THE regression: one spawn tile for the whole party.
    check('the two players are on different tiles', !!ta && !!tb && key(ta) !== key(tb),
        `A:${key(ta)} B:${key(tb)}`);

    // Distinct on each screen is not enough — both screens have to agree,
    // or the host is resolving the fight against a teammate who isn't there.
    const mirrorOf = (s, peerSelfId) =>
        s.mirrors.find(m => m.id === `peer-${peerSelfId}`) ?? null;
    const aSeesB = mirrorOf(sa, sb.selfId);
    const bSeesA = mirrorOf(sb, sa.selfId);
    check('A sees B where B says it is', !!aSeesB && key(aSeesB) === key(tb),
        `A sees ${key(aSeesB)}, B is on ${key(tb)}`);
    check('B sees A where A says it is', !!bSeesA && key(bSeesA) === key(ta),
        `B sees ${key(bSeesA)}, A is on ${key(ta)}`);

    // The symptom the owner actually watched happen.
    for (const [c, s] of [[a, sa], [b, sb]]) {
        const shoved = s.messages.filter(m => /got there first|swapped places/i.test(m));
        check(`${c.tag} was never displaced`, shoved.length === 0, shoved.join(' | '));
    }

    note(`A log: ${sa.messages.join(' | ')}`);
    note(`B log: ${sb.messages.join(' | ')}`);
    return failures;
}

/**
 * The two-screen combat scenario (doc 55 §6.1).
 *
 * "I did 112 damage to a wingull as groudon, but on my friend's host screen
 * I did 23 damage. The wingull died on my screen, but survived in my
 * friend's screen. That should never happen." — owner, 2026-10-05.
 *
 * One hit is three facts on every screen: the number drawn over the enemy,
 * the line in the combat log, and whether the enemy is still standing. Each
 * client can only report its own, so this reads `__pmdTestApi.combatTrace()`
 * on both after every hit and says where they part.
 *
 * Both players stand beside one enemy (the floor host stages it there with
 * `stageEnemy`, which replicates as an ordinary enemy move; everything else
 * is cleared). A strikes, then B, with `useMove` through the real action
 * path, until it faints. Then the same on a second enemy, with the OTHER
 * client landing the KO, because which side kills is what decides which
 * screen keeps a body at 0 HP (doc 55 §1.3).
 *
 * "Settled" is the hit's own events, not the next round: the observer
 * passes its turn only after both screens are read, so a body the next
 * enemy-phase sweep would quietly clear is still there to be seen. What the
 * screens say once that round has run is printed too, for the record.
 *
 * Every wait is on state (a label, a log line, the floor seq, a prompt),
 * never on a timer.
 */
async function runCombatScenario(a, b) {
    const failures = [];
    const clients = [a, b];
    const otherOf = c => (c === a ? b : a);
    const trace = page => page.evaluate(() => window.__pmdTestApi.combatTrace());
    const both = async () => ({ A: await trace(a.page), B: await trace(b.page) });
    const self = page =>
        page.evaluate(() => {
            const p = window.__pmdTestApi.dungeonState().player;
            return p
                ? { x: p.position.x, y: p.position.y, hp: p.stats.hp, dir: p.direction, moves: p.moves }
                : null;
        });
    const enemiesOn = page => page.evaluate(() => window.__pmdTestApi.dungeonEnemies());
    const cheb = (p, q) => Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y));
    /** One screen's word on an enemy: null (gone), or its HP and whether it lives. */
    const stateOf = (t, id) => {
        const e = t.enemies.find(x => x.id === id);
        return e ? { hp: e.hp, alive: e.alive } : null;
    };
    const showState = st =>
        st ? (st.alive ? `${st.hp} HP` : `body standing at ${st.hp} HP`) : 'gone';
    const sameState = (x, y) =>
        (x === null && y === null) || (!!x && !!y && x.hp === y.hp && x.alive === y.alive);
    const labelsOn = (t, id) => t.labels.filter(l => l.entityId === id).map(l => l.damage);
    // `angleToDir8`'s octants (grid-util.ts), keyed by the step's sign.
    const FACING = {
        '1,0': 'right', '1,1': 'down-right', '0,1': 'down', '-1,1': 'down-left',
        '-1,0': 'left', '-1,-1': 'up-left', '0,-1': 'up', '1,-1': 'up-right',
    };

    console.log('\n  ── combat: one hit, two screens ──\n');

    const host = (await a.page.evaluate(() => window.__pmdTestApi.isFloorHost())) ? a : b;
    if (!(await host.page.evaluate(() => window.__pmdTestApi.isFloorHost()))) {
        throw new Error('neither client holds the floor — nobody can stage the enemy');
    }
    note(`floor host: ${host.tag} (the crown is over ${host.tag}'s name)`);

    // A damaging move each. The first move of a starter can be Growl, and a
    // status move draws no number, which would read as a hit nobody saw.
    const BASIC = ['Scratch', 'Pound', 'Tackle', 'Ember', 'Bubble', 'Water Gun', 'Peck', 'Quick Attack'];
    const move = {};
    for (const c of clients) {
        const moves = (await self(c.page))?.moves ?? [];
        move[c.tag] = moves.find(m => BASIC.includes(m)) ?? moves[0];
        note(`${c.tag} knows ${moves.join(', ')} — striking with ${move[c.tag]}`);
    }

    // The enemies to fight: the ones furthest from the party, so the reserve
    // is least likely to wander into the first fight. Everything else goes.
    const party = await Promise.all(clients.map(c => self(c.page)));
    const roster = (await enemiesOn(host.page))
        .map(e => ({ ...e, far: Math.min(...party.map(p => cheb(p, e))) }))
        .sort((x, y) => y.far - x.far)
        .slice(0, 3);
    if (roster.length < 2) throw new Error(`the floor has ${roster.length} enemy(ies); the scenario needs 2`);
    const keep = roster.map(e => e.id);
    for (const c of clients) {
        await c.page.evaluate(ids => window.__pmdTestApi.clearEnemies(ids), keep);
    }
    for (const c of clients) {
        await untilView(
            c.page,
            t => t.enemies.length === keep.length && t.enemies.every(e => keep.includes(e.id)),
            `${c.tag} to hold exactly ${keep.join(', ')}`,
            10_000,
            trace,
        );
    }
    note(`fighting ${roster.map(e => `${e.species} (${e.id})`).join(', ')}; the rest are cleared`);

    /** Tiles beside BOTH players that a swing from each can reach, straight lines first. */
    const besideBoth = async () => {
        const [pa, pb] = [await self(a.page), await self(b.page)];
        return host.page.evaluate(([pa, pb]) => {
            const api = window.__pmdTestApi;
            const wall = (x, y) => (api.tileAt(x, y)?.type ?? 0) === 0;
            // A diagonal swing is blocked by a wall on either corner.
            const swingable = (p, t) =>
                p.x === t.x || p.y === t.y || (!wall(t.x, p.y) && !wall(p.x, t.y));
            const out = [];
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const t = { x: pa.x + dx, y: pa.y + dy };
                    if (Math.max(Math.abs(t.x - pb.x), Math.abs(t.y - pb.y)) !== 1) continue;
                    if ((dx === 0 && dy === 0) || (t.x === pb.x && t.y === pb.y)) continue;
                    if (!api.tileAt(t.x, t.y)?.walkableForLeader) continue;
                    if (!swingable(pa, t) || !swingable(pb, t)) continue;
                    out.push({ ...t, straight: [pa, pb].filter(p => p.x === t.x || p.y === t.y).length });
                }
            }
            return out.sort((u, v) => v.straight - u.straight);
        }, [pa, pb]);
    };

    /** Put `enemy` beside both players, and wait until both screens have it there. */
    const stage = async enemy => {
        for (let attempt = 0; attempt < 3; attempt++) {
            const spots = await besideBoth();
            if (!spots.length) {
                // Too far apart to share a neighbour: B walks up to A.
                const pa = await self(a.page);
                const next = await b.page.evaluate(pa => {
                    const api = window.__pmdTestApi;
                    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                        if (api.tileAt(pa.x + dx, pa.y + dy)?.walkableForLeader) {
                            return { x: pa.x + dx, y: pa.y + dy };
                        }
                    }
                    return null;
                }, pa);
                if (!next) break;
                note(`B walks up beside A (${next.x},${next.y})`);
                await walkOnto(b, next, a);
                continue;
            }
            for (const t of spots) {
                const placed = await host.page.evaluate(
                    ([id, x, y]) => window.__pmdTestApi.stageEnemy(id, x, y),
                    [enemy.id, t.x, t.y],
                );
                if (!placed) continue;
                for (const c of clients) {
                    await untilView(
                        c.page,
                        list => list.some(e => e.id === enemy.id && e.x === t.x && e.y === t.y),
                        `${c.tag} to see ${enemy.id} on ${t.x},${t.y}`,
                        15_000,
                        enemiesOn,
                    );
                }
                return t;
            }
        }
        throw new Error(`could not stand ${enemy.id} beside both players`);
    };

    /** Where `enemy` is on the host's screen, or null once it is gone. */
    const whereIs = async enemy =>
        (await enemiesOn(host.page)).find(e => e.id === enemy.id) ?? null;

    /** Turn `c` to face `at`, with the rotation key a player uses (Z). */
    const face = async (c, at) => {
        const p = await self(c.page);
        const want = FACING[`${Math.sign(at.x - p.x)},${Math.sign(at.y - p.y)}`];
        await c.page.evaluate(() => document.activeElement?.blur?.());
        await c.page.keyboard.down('z');
        await c.page.keyboard.up('z');
        await untilView(c.page, v => v?.dir === want, `${c.tag} to face ${want}`, 5_000, self).catch(
            () => note(`${c.tag} did not turn to face ${want}; swinging anyway`),
        );
    };

    const prompt = c =>
        until(c.page, () => window.__pmdTestApi.playerPromptReady(), {
            label: `${c.tag} at the action prompt`,
            timeout: 45_000,
        });

    const hits = [];
    /**
     * One strike by `attacker` on `enemy`, read on both screens. With
     * `throwKey` it is that item, thrown from the bag through the real action
     * path instead (doc 55 ticket 8: resolved on the floor host too).
     */
    const strike = async (attacker, enemy, throwKey) => {
        const observer = otherOf(attacker);
        // Both at the round's prompt: the attacker to swing, the observer so
        // that ITS wait, after the read, is what closes the round.
        for (const c of clients) await prompt(c);
        const me = await self(attacker.page);
        if (!me || me.hp <= 0) throw new Error(`${attacker.tag} is down; the fight cannot go on`);
        let at = await whereIs(enemy);
        if (!at) throw new Error(`${enemy.id} is gone on the host before ${attacker.tag} swung`);
        const [pa, pb] = [await self(a.page), await self(b.page)];
        if (cheb(at, pa) !== 1 || cheb(at, pb) !== 1) at = await stage(enemy);

        const n = hits.length + 1;
        const before = await both();
        const hostNow = (await a.page.evaluate(() => window.__pmdTestApi.isFloorHost())) ? 'A' : 'B';
        const mpFrom = await attacker.page.evaluate(() => {
            const log = window.__pmdTestApi.mpLog();
            return log.length ? log[log.length - 1].t : -1;
        });
        const count = { A: labelsOn(before.A, enemy.id).length, B: labelsOn(before.B, enemy.id).length };
        const drawn = (t, tag) => labelsOn(t, enemy.id).slice(count[tag]);
        const said = (t, tag) => t.log.slice(before[tag].log.length).filter(l => l.includes(enemy.species));

        await face(attacker, at);
        if (throwKey) {
            await attacker.page.evaluate(key => {
                window.__pmdTestApi.addToRunInventory(key, 1);
                window.__pmdTestApi.throwAt(key);
            }, throwKey);
        } else {
            await attacker.page.evaluate(m => window.__pmdTestApi.useMove(m), move[attacker.tag]);
        }

        // The attacker's own screen resolves the swing first: a number, a
        // miss, or the body going.
        const mine = await untilView(
            attacker.page,
            t =>
                drawn(t, attacker.tag).length > 0 ||
                said(t, attacker.tag).some(l => /missed/.test(l)) ||
                !stateOf(t, enemy.id)?.alive,
            `${attacker.tag}'s swing to resolve`,
            15_000,
            trace,
        ).catch(() => null);
        const expected = mine ? drawn(mine, attacker.tag).length : 0;
        // The observer's number, when one is coming. A screen that never
        // draws it is a finding, so this one is allowed to time out.
        if (expected > 0) {
            await untilView(
                observer.page,
                t => drawn(t, observer.tag).length >= expected,
                `${observer.tag} to draw ${attacker.tag}'s number`,
                8_000,
                trace,
            ).catch(() => {});
        }
        // Both floors through the same ordered event, with nothing mid-replay.
        await untilView(
            a.page,
            ([x, y]) => x.seq >= 0 && x.seq === y.seq && !x.replaying && !y.replaying,
            'both floors at one seq',
            10_000,
            () =>
                Promise.all(clients.map(c => c.page.evaluate(() => window.__pmdTestApi.roundState()))),
        ).catch(() => note(`hit ${n}: the two floors never reached one seq`));
        // …and the two screens' word on the enemy, given a moment to agree.
        const agreed = await untilView(
            a.page,
            v => sameState(stateOf(v.A, enemy.id), stateOf(v.B, enemy.id)),
            'both screens to agree on the enemy',
            5_000,
            both,
        ).catch(() => null);
        const after = agreed ?? (await both());
        const intent = await attacker.page.evaluate(
            from =>
                window.__pmdTestApi
                    .mpLog()
                    // `attack` from the floor host (and under an older one),
                    // `strike` from a non-host on a host-combat floor (doc 55 §4.4),
                    // `throwItem` for a thrown item
                    .filter(e => e.t > from && e.kind === 'intent-out' && / (attack|strike|throwItem)\b/.test(e.detail ?? ''))
                    .map(e => {
                        const kind = / strike\b/.test(e.detail) ? 'strike' : / throwItem\b/.test(e.detail) ? 'throwItem' : 'attack';
                        return `${kind} ${/\(self-host\)/.test(e.detail) ? '(self-host)' : '→host'}`;
                    })[0] ?? null,
            mpFrom,
        );

        const view = {};
        for (const c of clients) {
            view[c.tag] = {
                drew: drawn(after[c.tag], c.tag),
                said: said(after[c.tag], c.tag),
                state: stateOf(after[c.tag], enemy.id),
            };
        }
        const killed = !view[attacker.tag].state?.alive;
        const record = { n, attacker: attacker.tag, enemy, host: hostNow, intent, view, killed, problems: [] };
        hits.push(record);

        // ── the verdict on this hit ─────────────────────────────────────
        const sameNumbers = JSON.stringify(view.A.drew) === JSON.stringify(view.B.drew);
        if (!sameNumbers) record.problems.push(`numbers A [${view.A.drew}] vs B [${view.B.drew}]`);
        const logged = c => {
            const lines = view[c.tag].said;
            const struck = view[attacker.tag].drew.length > 0;
            const hitLine = lines.some(l => (struck ? /took \d+ damage/ : /missed/).test(l));
            const faintLine = !killed || lines.some(l => /fainted|defeated/.test(l));
            return hitLine && faintLine;
        };
        for (const c of clients) {
            if (!logged(c)) {
                record.problems.push(`${c.tag} logged no ${killed ? 'hit/faint' : 'hit'} line`);
            }
        }
        if (!sameState(view.A.state, view.B.state)) {
            record.problems.push(`enemy A ${showState(view.A.state)} vs B ${showState(view.B.state)}`);
        }

        const mark = ok => (ok ? '✓' : '✗');
        console.log(
            `  hit ${n}  ${attacker.tag}${throwKey ? ` throws ${throwKey}` : ''} → ${enemy.species} (${enemy.id})  ·  floor host ${hostNow}` +
                `  ·  ${attacker.tag}'s intent ${intent ?? '(none logged)'}${killed ? '  ·  KO' : ''}`,
        );
        console.log(
            `    ${mark(sameNumbers)} number  A drew [${view.A.drew.join(', ')}]  ·  B drew [${view.B.drew.join(', ')}]`,
        );
        for (const c of clients) {
            const lines = view[c.tag].said;
            console.log(
                `    ${mark(logged(c))} ${c.tag} log  ${lines.length ? lines.map(l => `"${l}"`).join(' ') : '—'}`,
            );
        }
        console.log(
            `    ${mark(sameState(view.A.state, view.B.state))} enemy   A ${showState(view.A.state)}  ·  B ${showState(view.B.state)}`,
        );
        for (const p of record.problems) failures.push(`hit ${n} (${attacker.tag} → ${enemy.id}): ${p}`);

        // Close the round. The enemy phase runs now, sweep and all.
        await observer.page.evaluate(() => window.__pmdTestApi.waitTurn());
        if (killed) {
            for (const c of clients) await prompt(c).catch(e => note(`${c.tag}: ${e.message}`));
            const settled = await both();
            console.log(
                `      after the round: A ${showState(stateOf(settled.A, enemy.id))}  ·  B ${showState(stateOf(settled.B, enemy.id))}`,
            );
        }
        return record;
    };

    // ── the fights ───────────────────────────────────────────────────────
    //
    // The first enemy: A, then B, until it falls. Each after that has a
    // designated killer, the client that has not landed a KO yet: the other
    // one keeps swinging only while the enemy has more HP than half again
    // its hardest hit so far (a crit is 1.5×), and otherwise passes the
    // swing over.
    const hardest = { A: 0, B: 0 };
    const koBy = { A: 0, B: 0 };
    for (const [index, enemy] of roster.entries()) {
        if (koBy.A && koBy.B) break;
        const killer = index === 0 ? null : koBy.A ? b : a;
        console.log(
            `\n  ${enemy.species} (${enemy.id})${killer ? `, ${killer.tag} to land the KO` : ', A then B'}\n`,
        );
        await stage(enemy);
        for (let turn = 0; turn < 16; turn++) {
            const hp = (await whereIs(enemy))?.hp ?? 0;
            if (hp <= 0) break;
            let attacker = turn % 2 === 0 ? a : b;
            if (killer && attacker !== killer) {
                const reach = hardest[attacker.tag] ? Math.ceil(hardest[attacker.tag] * 1.5) + 1 : Infinity;
                if (hp <= reach) attacker = killer;
            }
            const record = await strike(attacker, enemy);
            hardest[attacker.tag] = Math.max(hardest[attacker.tag], ...record.view[attacker.tag].drew, 0);
            if (record.killed) {
                koBy[attacker.tag]++;
                break;
            }
        }
    }

    // ── a thrown item (doc 55 ticket 8) ──────────────────────────────────
    //
    // The non-host throws a Gravelerock at an enemy left standing: the floor
    // host resolves it from the thrower's sheet, and both screens must draw
    // the one number its `itemUsed` carries.
    const thrower = otherOf(host);
    const standing = [];
    for (const enemy of roster) if (await whereIs(enemy)) standing.push(enemy);
    if (standing.length) {
        const target = standing[0];
        console.log(`\n  ${target.species} (${target.id}), ${thrower.tag} throws a Gravelerock\n`);
        await stage(target);
        const record = await strike(thrower, target, 'gravelerock');
        if (!record.view[thrower.tag].drew.length && record.view[thrower.tag].state?.alive) {
            failures.push(`${thrower.tag}'s Gravelerock drew no number on its own screen`);
        }
    } else {
        note('no enemy left standing for the throw step; it was skipped');
    }

    // ── the verdict ──────────────────────────────────────────────────────
    console.log('\n  ── verdict ──\n');
    note(`${hits.length} hit(s); KOs landed — A: ${koBy.A}, B: ${koBy.B}; floor host ${host.tag}`);
    if (!koBy.A || !koBy.B) {
        failures.push(`the scenario never had ${!koBy.A ? 'A' : 'B'} land a KO, so half of it is unmeasured`);
    }
    const split = hits.filter(h => h.problems.length);
    note(`${split.length} of ${hits.length} hit(s) split the two screens`);
    return failures;
}

/** Set by --watch; prints how much of the run was actually comparable. */
let reportWatch = () => {};

async function main() {
    if (STADIUM_DANCE && process.env.FLEET_AGENT_JOB) {
        throw new Error('--stadium-dance launches browsers: run it outside a fleet container');
    }
    const launchOptions = {
        headless: HEADLESS,
        args: [
            '--autoplay-policy=no-user-gesture-required',
            '--disable-background-timer-throttling',
            '--disable-backgrounding-occluded-windows',
            '--disable-renderer-backgrounding',
        ],
    };
    if (argv.includes('--intent-loss') && !(INTENT_LOSS > 0 && INTENT_LOSS <= 100)) {
        throw new Error(`--intent-loss wants a percent above 0 and at most 100, not "${opt('intent-loss', '')}"`);
    }
    if (!(LOSS_SECONDS > 0)) throw new Error(`--loss-seconds wants a number of seconds above 0`);
    const browser = await chromium.launch(launchOptions);
    const secondBrowser = STADIUM_DANCE ? await chromium.launch(launchOptions) : browser;

    note(`dev server: ${URL}`);
    const a = await openClient(browser, 'A', 'Charmander');
    const b = await openClient(secondBrowser, 'B', 'Piplup');

    // ── pair them ──────────────────────────────────────────────────────────
    await openPartyDialog(a.page);
    await a.page.getByRole('button', { name: /create a party/i }).click();
    await until(a.page, () => !!document.querySelector('.code')?.textContent?.trim(), {
        label: 'A share code',
    });
    const code = (await a.page.locator('.code').first().innerText()).trim();
    note(`A created party ${code}`);

    await openPartyDialog(b.page);
    await b.page.getByLabel(/party code/i).fill(code);
    await b.page.getByRole('button', { name: /^join$/i }).click();
    note(`B joining ${code}…`);

    // Presence is the real proof they are talking, not the dialog closing.
    await until(
        a.page,
        () => (window.__pmdTestApi.hubGhosts() ?? []).length > 0,
        { label: 'A sees B', timeout: 90_000 },
    );
    await until(
        b.page,
        () => (window.__pmdTestApi.hubGhosts() ?? []).length > 0,
        { label: 'B sees A', timeout: 90_000 },
    );
    note('paired — each client can see the other as a hub ghost');

    // Close everything both clients have open. One Escape is not enough: B
    // still has the join dialog up, and a dialog left open swallows the Enter
    // that opens the dungeon select.
    for (const c of [a, b]) {
        for (let i = 0; i < 6; i++) {
            if ((await c.page.locator('[role=dialog]').count()) === 0) break;
            await c.page.evaluate(() => document.activeElement?.blur?.());
            await c.page.keyboard.press('Escape').catch(() => {});
            await new Promise(r => setTimeout(r, 400));
        }
        const left = await c.page.locator('[role=dialog]').count();
        if (left) note(`${c.tag}: ${left} dialog(s) still open`);
    }

    // ── the Stadium ────────────────────────────────────────────────────────
    //
    // Before the dungeon block on purpose: this one is about the TOWN, and a
    // party that has gone underground cannot walk to the dance floor.
    if (STADIUM_DANCE) {
        try {
            await runStadiumDanceScenario(a, b);
            console.log('\n  all Stadium dance steps passed\n');
        } finally {
            await Promise.all([browser.close(), secondBrowser.close()]);
        }
        return;
    }
    if (STADIUM) {
        const failures = await runStadiumScenario(a, b);
        if (failures.length) {
            console.log(`\n  ${failures.length} Stadium wardrobe step(s) FAILED\n`);
            for (const f of failures) console.log(`      ${f}`);
            await browser.close();
            process.exit(1);
        }
        console.log('\n  all Stadium wardrobe steps passed\n');
        // The scenario is the whole run only when nothing else was asked for
        // (the `--items` rule, and its reason).
        if (
            !WATCH && SECONDS === 0 && !DUNGEON && !TRADE &&
            !RELOAD && !KILL_HOST && !DUPE_PROBE && !REVIVE && !WALK && ADVANCE <= 0
        ) {
            await browser.close();
            return;
        }
    }

    // ── player trade ───────────────────────────────────────────────────────
    //
    // In town, like the Stadium: a trade is refused inside a dungeon run
    // (doc 54 §1.3). One scenario a run; `--trade-reload` and `--trade-void`
    // each imply `--trade`.
    if (TRADE) {
        const mode = TRADE_RELOAD ? 'reload' : TRADE_VOID ? 'void' : 'swap';
        if (TRADE_RELOAD && TRADE_VOID) note('--trade-reload and --trade-void both given; running --trade-reload');
        const failures = await runTradeScenario(a, b, mode);
        if (failures.length) {
            console.log(`\n  ${failures.length} trade step(s) FAILED\n`);
            for (const f of failures) console.log(`      ${f}`);
            await browser.close();
            process.exit(1);
        }
        console.log('\n  all trade steps passed\n');
        if (
            !WATCH && SECONDS === 0 && !DUNGEON &&
            !RELOAD && !KILL_HOST && !DUPE_PROBE && !REVIVE && !WALK && ADVANCE <= 0
        ) {
            await browser.close();
            return;
        }
    }

    if (DUNGEON) {
        note('taking both into Tiny Woods…');
        // Both clients pin the SAME run seed. Floor layout, enemy species and
        // spawn positions all derive from it, so with one seed the two floors
        // must be identical — which is what makes "he sees an enemy I don't"
        // a desync rather than two different random floors.
        const SEED = Number(opt('seed', '20260802'));
        // Use the same launchRun seam as the browser suite. The old probe
        // expected a Tiny Woods button before opening its world-map node,
        // then silently skipped entry and reported a hub run as a dungeon run.
        // Pin the seed before launchRun (startRun beforehand is overwritten).
        // One player starts the expedition; B follows the real runStart
        // broadcast. Independently launching both clients races two runs.
        const launched = await a.page.evaluate(seed => {
            const api = window.__pmdTestApi;
            api.pinNextRunSeed(seed);
            return api.enterDungeon('tiny-woods');
        }, SEED);
        if (!launched) throw new Error('A: dungeon launch refused');
        for (const c of [a, b]) {
            await until(
                c.page,
                () =>
                    window.__pmdTestApi.dungeonState().dungeonActive === true &&
                    !!window.__pmdTestApi.dungeonState().player &&
                    window.__pmdTestApi.playerPromptReady(),
                { label: `${c.tag} dungeon`, timeout: 90_000 },
            );
        }
        note(`both entered on seed ${SEED}`);
        const hostA = await a.page.evaluate(() => window.__pmdTestApi.isFloorHost());
        const hostB = await b.page.evaluate(() => window.__pmdTestApi.isFloorHost());
        note(`floor host — A:${hostA} B:${hostB}`);

        if (ITEMS) {
            const host = hostA ? a : b;
            const guest = hostA ? b : a;
            const failures = await runItemScenario(host, guest);
            if (failures.length) {
                console.log(`\n  ${failures.length} item step(s) FAILED\n`);
                await browser.close();
                process.exit(1);
            }
            console.log('\n  all item steps passed\n');
            // The scenario is the whole run only when nothing else was
            // asked for. Every other flag drives the SAME pair afterwards,
            // so returning here would silently skip it.
            if (
                !WATCH && SECONDS === 0 && !BOSS && !COMBAT &&
                !RELOAD && !KILL_HOST && !DUPE_PROBE && !REVIVE && !WALK && ADVANCE <= 0
            ) {
                await browser.close();
                return;
            }
        }

        if (COMBAT) {
            // Before --boss: it needs an ordinary floor with wild Pokémon on
            // it, and it leaves one (it clears all but the ones it fights).
            const failures = await runCombatScenario(a, b);
            if (failures.length) {
                console.log(`\n  ✗ ${failures.length} combat disagreement(s)\n`);
                for (const f of failures) console.log(`      ${f}`);
                await browser.close();
                process.exit(1);
            }
            console.log('\n  ✓ both screens agreed on every hit\n');
            if (
                !WATCH && SECONDS === 0 && !BOSS &&
                !RELOAD && !KILL_HOST && !DUPE_PROBE && !REVIVE && !WALK && ADVANCE <= 0
            ) {
                await browser.close();
                return;
            }
        }

        if (BOSS) {
            // Runs last of the two scenarios on purpose: it ends the party
            // on a boss floor there is no walking off.
            const failures = await runBossScenario(a, b);
            if (failures.length) {
                console.log(`\n  ${failures.length} boss-spawn step(s) FAILED\n`);
                await browser.close();
                process.exit(1);
            }
            console.log('\n  all boss-spawn steps passed\n');
            if (
                !WATCH && SECONDS === 0 && INTENT_LOSS <= 0 &&
                !RELOAD && !KILL_HOST && !DUPE_PROBE && !REVIVE && !WALK && ADVANCE <= 0
            ) {
                await browser.close();
                return;
            }
        }

        if (INTENT_LOSS > 0) {
            // A whole run, like --revive: it walks, kills the host when asked
            // and lifts the loss itself, so nothing below has a party to use.
            const failures = await runIntentLossScenario(a, b, INTENT_LOSS);
            await browser.close();
            if (failures.length) {
                console.log(`\n  ✗ ${failures.length} lossy-channel step(s) FAILED\n`);
                for (const f of failures) console.log(`      ${f}`);
                process.exit(1);
            }
            console.log(`\n  ✓ every floor intent landed through ${INTENT_LOSS}% loss\n`);
            return;
        }
    }

    // ── reload → rejoin ────────────────────────────────────────────────────
    //
    // The thing a refresh used to be: a permanent exit. Nothing here types a
    // code — if B comes back into the party, it did it off what it remembered.
    if (RELOAD) {
        const before = await a.page.evaluate(() => window.__pmdTestApi.partyState());
        note(`reloading B (party ${before.code}, A sees ${before.peers} peer(s))…`);
        await b.page.reload({ waitUntil: 'domcontentloaded' });
        await until(b.page, () => window.__pmdTestApi !== undefined, {
            label: 'B test api after reload',
            timeout: 90_000,
        });
        await b.page.evaluate(() => {
            window.__mpDebug = true;
        });
        // Press Play. The rejoin runs on hub entry, not on the title card —
        // presence would otherwise claim B is standing in the square while
        // the main menu is still up.
        await b.page.getByRole('option', { name: /^play$/i }).click();
        await until(b.page, () => window.__pmdTestApi.currentScene() === 'HubWorldScene', {
            label: 'B hub after reload',
            timeout: 90_000,
        });
        try {
            await until(
                b.page,
                () => window.__pmdTestApi.partyState().rejoin.status === 'rejoined',
                { label: 'B rejoins its party', timeout: 60_000 },
            );
            const after = await b.page.evaluate(() => window.__pmdTestApi.partyState());
            note(
                after.code === before.code
                    ? `B rejoined ${after.code} on its own (new peer id ${after.selfId.slice(0, 6)})`
                    : `B joined ${after.code}, which is NOT ${before.code}`,
            );
        } catch (e) {
            const after = await b.page.evaluate(() => window.__pmdTestApi.partyState());
            note(`B did not rejoin: ${e.message} (status ${after.rejoin.status})`);
        }
        // Both directions, because one-sided presence is the failure this
        // whole feature is about.
        for (const [who, page] of [
            ['A', a.page],
            ['B', b.page],
        ]) {
            await until(page, () => window.__pmdTestApi.partyState().peers > 0, {
                label: `${who} sees the other again`,
                timeout: 60_000,
            }).catch(e => note(`${who}: ${e.message}`));
        }
        if (DUNGEON) {
            await until(
                b.page,
                () => window.__pmdTestApi.dungeonState().dungeonActive === true,
                { label: 'B follows the party back underground', timeout: 120_000 },
            ).catch(e => note(`B: ${e.message}`));
            const state = await b.page.evaluate(() => window.__pmdTestApi.dungeonState());
            note(`B is on B${state.floorNumber}F with ${(state.enemies ?? []).length} enemies`);
        }
    }

    // ── host migration ─────────────────────────────────────────────────────
    //
    // With no migration, the host leaving strands everyone else on a floor
    // with no authority — a split-brain the state hash structurally cannot
    // see. Exactly one survivor has to take over, off its own election.
    if (KILL_HOST) {
        const claims = await Promise.all(
            [a, b].map(c => c.page.evaluate(() => window.__pmdTestApi.isFloorHost())),
        );
        const hostIndex = claims.findIndex(Boolean);
        if (hostIndex < 0) {
            note('nobody claims the floor host — nothing to kill');
        } else {
            const host = [a, b][hostIndex];
            const survivor = [a, b][1 - hostIndex];
            note(`killing the floor host (${host.tag})…`);
            await host.context.close();
            await until(survivor.page, () => window.__pmdTestApi.isFloorHost() === true, {
                label: `${survivor.tag} takes over the floor`,
                timeout: 60_000,
            }).catch(e => note(`${survivor.tag}: ${e.message}`));
            const round = await survivor.page.evaluate(
                () => window.__pmdTestApi.roundState().round,
            );
            note(`${survivor.tag} is host now, at round ${round}`);
        }
    }

    // ── keep the floor busy ────────────────────────────────────────────────
    //
    // An idle party is a terrible test bed: nobody spends their allowance, so
    // the round only turns over on the host's 60s AFK backstop and the enemy
    // phase runs about five times in five minutes. Stepping both players puts
    // the round back on gameplay cadence (~1/s), which is the rate the enemy
    // replication actually has to keep up with.
    if (WALK) {
        note('walking both players (rounds turn over on actions, not the AFK timer)…');
        const KEYS = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'];
        let step = 0;
        const walk = async () => {
            // Opposite phases, so the two are not forever stepping in lockstep
            // into each other and trading `occupied` rejections.
            const ka = KEYS[step % KEYS.length];
            const kb = KEYS[(step + 2) % KEYS.length];
            step++;
            await Promise.all([
                a.page.keyboard.press(ka).catch(() => {}),
                b.page.keyboard.press(kb).catch(() => {}),
            ]);
        };
        setInterval(walk, 700).unref();
    }

    if (ADVANCE > 0) {
        note(`taking both clients down a floor every ${ADVANCE}s`);
        setInterval(() => {
            void Promise.all(
                [a, b].map(c =>
                    c.page.evaluate(() => window.__pmdTestApi.advanceFloor()).catch(() => {}),
                ),
            ).then(() => note(`floor advance requested on both clients ${stamp()}`));
        }, ADVANCE * 1000).unref();
    }

    // ── the desync watcher ─────────────────────────────────────────────────
    if (WATCH) {
        note('watching for disagreements (only differences are printed)…');
        const snap = page =>
            page
                .evaluate(() => {
                    const api = window.__pmdTestApi;
                    const d = api.dungeonState?.() ?? {};
                    const r = api.roundState?.() ?? {};
                    return {
                        scene: api.currentScene?.() ?? null,
                        floor: d.floorNumber ?? null,
                        active: !!d.dungeonActive,
                        host: api.isFloorHost?.() ?? null,
                        round: r.round ?? null,
                        // How far into the host's ordered stream this client
                        // has applied, and whether a replay is still running.
                        seq: r.seq ?? null,
                        replaying: r.replaying === true,
                        // Sorted so a pure ordering difference never reads as a desync.
                        delivery: r.delivery ?? null,
                        sharedEnemies: r.sharedEnemies ?? {},
                        enemies: (r.liveEnemies ?? d.enemies ?? [])
                            .map(e => `${e.id}@${e.x},${e.y}:${e.hp}`)
                            .sort(),
                        ghosts: (api.hubGhosts?.() ?? []).length,
                        // Doc 55 §4.9: where each teammate is DRAWN, against
                        // where that teammate says it stands.
                        selfId: api.partyState?.().selfId ?? null,
                        // The walker's own SPRITE, in tiles (24px, centred):
                        // drawn against drawn. The store's player entity lags
                        // a floor rebuild and read two players on one tile.
                        self: (() => {
                            const px = api.playerPos?.();
                            return px ? { x: px.x / 24 - 0.5, y: px.y / 24 - 0.5 } : null;
                        })(),
                        dungeonGhosts: api.dungeonGhosts?.() ?? [],
                    };
                })
                .catch(() => null);

        // Every replicated thing on a floor is a function of the events up to
        // the applied seq, so two clients AT THE SAME SEQ must agree and two
        // clients at different seqs have no reason to: the host applies its
        // own enemy batch the instant it broadcasts, and the peer applies it
        // one delivery later. Diffing across that window reports the network
        // as a bug — loudly and constantly enough to bury a real one. So the
        // comparison waits for the streams to line up, and `skipped` is what
        // keeps that from being an excuse: a client that is PERSISTENTLY
        // behind never lines up, and the summary says so.
        let last = '';
        let compared = 0;
        let skipped = 0;
        let maxLag = 0;
        // Ghost drawn tile vs the teammate's own, in tiles (Chebyshev). The
        // step queue snaps past `BALANCE.ghostStepSnapTiles` (4), so anything
        // wider is a ghost that lost its stream AND its presence back-stop.
        const GHOST_BOUND = 4;
        let ghostSamples = 0;
        let ghostWorst = 0;
        let ghostOver = 0;
        const ghostGap = (watcher, walker) => {
            const ghost = watcher.dungeonGhosts.find(g => g.peerId === walker.selfId);
            if (!ghost || !walker.self) return null;
            return Math.max(Math.abs(ghost.tileX - walker.self.x), Math.abs(ghost.tileY - walker.self.y));
        };
        const tick = async () => {
            const [sa, sb] = await Promise.all([snap(a.page), snap(b.page)]);
            if (!sa || !sb) return;
            const diffs = [];
            if (sa.scene !== sb.scene) diffs.push(`scene A=${sa.scene} B=${sb.scene}`);
            if (sa.host && sb.host) diffs.push(`BOTH claim floor host`);
            if (sa.floor === sb.floor && sa.active && sb.active) {
                for (const [watcher, walker, tag] of [[sa, sb, 'A draws B'], [sb, sa, 'B draws A']]) {
                    const gap = ghostGap(watcher, walker);
                    if (gap === null) continue;
                    ghostSamples++;
                    ghostWorst = Math.max(ghostWorst, gap);
                    if (gap > GHOST_BOUND) {
                        ghostOver++;
                        const g = watcher.dungeonGhosts.find(x => x.peerId === walker.selfId);
                        diffs.push(
                            `${tag} ${gap.toFixed(2)} tiles off (bound ${GHOST_BOUND}): drawn ` +
                                `${g.tileX.toFixed(2)},${g.tileY.toFixed(2)} → ${g.tail.x},${g.tail.y} ` +
                                `(${g.behind} behind), walker at ${walker.self.x.toFixed(2)},${walker.self.y.toFixed(2)}`,
                        );
                    }
                }
            }
            // seq -1 = not on a synced floor at all (mid rebuild): the two
            // enemy lists belong to different floors and diffing them is
            // meaningless, not a finding.
            if (sa.seq < 0 || sb.seq < 0 || sa.seq !== sb.seq || sa.replaying || sb.replaying) {
                // Not comparable yet — one of them is mid-stream.
                skipped++;
                maxLag = Math.max(maxLag, Math.abs((sa.seq ?? 0) - (sb.seq ?? 0)));
            } else {
                compared++;
                if (sa.floor !== sb.floor) diffs.push(`floor A=${sa.floor} B=${sb.floor}`);
                if (sa.round !== sb.round) diffs.push(`round A=${sa.round} B=${sb.round}`);
                const onlyA = sa.enemies.filter(e => !sb.enemies.includes(e));
                const onlyB = sb.enemies.filter(e => !sa.enemies.includes(e));
                if (onlyA.length) diffs.push(`enemies only A sees: ${onlyA.join(' ')}`);
                if (onlyB.length) diffs.push(`enemies only B sees: ${onlyB.join(' ')}`);
            }
            if (!diffs.length) return;
            const line = diffs.join(' | ');
            if (line === last) return; // don't spam a standing disagreement
            last = line;
            console.log(`\n  ✗ DESYNC ${stamp()}  seq ${sa.seq}  ${line}\n`);
            console.log(JSON.stringify({ a: { delivery: sa.delivery, shared: sa.sharedEnemies }, b: { delivery: sb.delivery, shared: sb.sharedEnemies } }));
        };
        // `unref` so the watcher never outlives the run: a bare setInterval
        // keeps node's event loop alive, so `--watch --seconds n` hung forever
        // after the browser had already closed.
        setInterval(tick, 1000).unref();
        reportWatch = () =>
            note(
                `watcher: ${compared} comparable tick(s), ${skipped} skipped ` +
                    `(streams apart; worst seq gap ${maxLag}); ghosts: ${ghostSamples} sample(s), ` +
                    `worst ${ghostWorst.toFixed(2)} tiles, ${ghostOver} past the ${GHOST_BOUND}-tile bound`,
            );
    }

    if (REVIVE) {
        if (!DUNGEON) {
            note('--revive needs --dungeon (somebody has to fall on a shared floor)');
        } else {
            const failures = await runReviveScenario(a, b);
            await browser.close();
            if (failures.length) {
                console.log(`\n  ${failures.length} revive step(s) FAILED\n`);
                for (const f of failures) console.log(`      ${f}`);
                process.exit(1);
            }
            console.log('\n  all revive steps passed\n');
            return;
        }
    }

    if (DUPE_PROBE) {
        if (!DUNGEON) {
            note('--dupe-probe needs --dungeon (it throws an item on a shared floor)');
        } else {
            const failures = await dupeProbe(a, b);
            await browser.close();
            if (failures.length) {
                console.log(`\n  ✗ ITEM DUPLICATION (${failures.length})`);
                for (const f of failures) console.log(`      ${f}`);
                process.exit(1);
            }
            console.log('\n  ✓ no duplication: every thrown item was claimed exactly once\n');
            return;
        }
    }

    if (SECONDS > 0) {
        note(`exiting in ${SECONDS}s`);
        await new Promise(r => setTimeout(r, SECONDS * 1000));
        reportWatch();
        await browser.close();
        return;
    }
    note('both clients are open — play them against each other. Ctrl-C to stop.');
    await new Promise(() => {});
}

// ── the co-op revive scenario ───────────────────────────────────────────────
/**
 * "team mate is down notice, or being able to interact with their corpse that
 * we can walk past to give a reviver seed. Or if it's simpler, just throw the
 * reviver seed at the corpse, or use and choose a teammate." — owner,
 * 2026-09-21.
 *
 * Before this, a teammate could only be revived by STEPPING ONTO THE EXACT
 * TILE they fell on while carrying a seed, and nothing told anybody a player
 * had gone down at all (`onPeerFainted` had no subscriber). The owner died out
 * of their friend's sight and was never asked to help — which is precisely
 * what this drives: A falls AWAY from B, and B has to learn about it and be
 * able to act on it from where it is standing.
 *
 * Five questions, in the order a rescue happens (doc 10 §5):
 *
 *   1. A goes down through the real faint path, out of reach of B
 *   2. B is TOLD — the log line, and the body on B's marker list
 *   3. B revives from the BAG, at range, and the seed is spent
 *   4. A is back on its feet and knows who did it
 *   5. a second seed on a standing teammate is REFUSED and refunded
 *
 * Not covered here, on purpose: throwing the seed at the body. Arranging a
 * clean line of fire between two live clients is its own fight, and the
 * flight-path half is pinned by `item-use-handler.spec.ts`
 * ("a seed thrown onto the body revives instead of landing as loot").
 */
async function runReviveScenario(a, b) {
    const failures = [];
    const check = (label, ok, detail = '') => {
        console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? ` — ${detail}` : ''}`);
        if (!ok) failures.push(`${label}${detail ? ` — ${detail}` : ''}`);
    };
    const view = c =>
        c.page.evaluate(() => ({
            selfId: window.__pmdTestApi.partyState().selfId,
            hp: window.__pmdTestApi.dungeonState().player?.stats?.hp ?? null,
            maxHp: window.__pmdTestApi.dungeonState().player?.stats?.maxHp ?? null,
            at: window.__pmdTestApi.dungeonState().player?.position ?? null,
            bag: window.__pmdTestApi.dungeonState().inventory ?? [],
            downed: window.__pmdTestApi.downedTeammates(),
            messages: window.__pmdTestApi.dungeonState().messages ?? [],
        }));
    const seeds = v => v.bag.reduce((n, i) => (i.itemKey === 'reviver_seed' ? n + i.count : n), 0);
    const said = (v, re) => v.messages.some(m => re.test(m));
    /** Poll, never sleep: every step here is an intent and an ordered event. */
    const settles = async (c, fn, label, timeout = 15_000) => {
        const deadline = Date.now() + timeout;
        for (;;) {
            const v = await view(c);
            if (fn(v)) return v;
            if (Date.now() > deadline) {
                note(`timed out waiting for ${label}`);
                return null;
            }
            await new Promise(r => setTimeout(r, 250));
        }
    };

    console.log('\n  ── co-op revive: the notice, the bag, the refund ──\n');

    // Enemies out of it: what is under test is the rescue, not whether the
    // round gate let somebody act this second.
    for (const c of [a, b]) {
        await c.page.evaluate(() => window.__pmdTestApi.clearEnemies());
    }

    // Step B away so nothing here can be the old walk-onto-the-tile path.
    // Four steps is beyond any plausible "interact with the body" range and
    // still inside one room, so B never needs the corridor.
    for (let i = 0; i < 4; i++) {
        await b.page.evaluate(() => document.activeElement?.blur?.());
        await b.page.keyboard.press('ArrowLeft');
        await new Promise(r => setTimeout(r, 300));
    }

    const before = { a: await view(a), b: await view(b) };
    const apart =
        before.a.at && before.b.at
            ? Math.max(
                Math.abs(before.a.at.x - before.b.at.x),
                Math.abs(before.a.at.y - before.b.at.y),
            )
            : 0;
    check('the two players are not on the same tile', apart > 0,
        `${apart} tiles apart (A ${before.a.at?.x},${before.a.at?.y} · B ${before.b.at?.x},${before.b.at?.y})`);

    // ── 1: A falls, through the real faint path ─────────────────────────
    const seedsA = seeds(before.a);
    if (seedsA > 0) note(`A is carrying ${seedsA} Reviver Seed(s) — its own will intercept first`);
    const down = await a.page.evaluate(() => window.__pmdTestApi.downSelf());
    check('A went down', down === true, `downSelf() said ${down}`);

    // ── 2: B is TOLD, and can see WHERE ─────────────────────────────────
    const told = await settles(
        b,
        v => v.downed.some(p => p.peerId === before.a.selfId),
        "B's marker list to carry A",
    );
    check('B was told a teammate is down', !!told,
        told ? told.messages.filter(m => /went down/i.test(m)).join(' | ') : 'no marker');
    check('B was told in the LOG too', !!told && said(told, /went down/i));
    const body = told?.downed.find(p => p.peerId === before.a.selfId);
    check("the marker is on the body's tile", !!body && !!before.a.at &&
        body.x === before.a.at.x && body.y === before.a.at.y,
        `marker ${body?.x},${body?.y} · A fell on ${before.a.at?.x},${before.a.at?.y}`);

    // ── 3: B revives from the bag, from where it stands ─────────────────
    await b.page.evaluate(() => window.__pmdTestApi.addToRunInventory('reviver_seed', 1));
    const armed = await view(b);
    check('B has a seed to spend', seeds(armed) > 0, `${seeds(armed)} in the bag`);
    await b.page.evaluate(
        peerId => window.__pmdTestApi.reviveTeammate(peerId),
        before.a.selfId,
    );

    // ── 4: A is up, and the seed is gone ────────────────────────────────
    const up = await settles(a, v => (v.hp ?? 0) > 0, 'A to stand back up', 20_000);
    check('A is back on its feet', !!up, up ? `${up.hp}/${up.maxHp} HP` : 'still down');
    check('A knows who revived it', !!up && said(up, /revived you/i),
        up?.messages.join(' | '));
    const spent = await settles(b, v => seeds(v) === seeds(armed) - 1, "B's seed to be spent");
    check('B paid exactly one seed', !!spent, `${seeds(spent ?? armed)} left`);
    const cleared = await settles(
        b,
        v => !v.downed.some(p => p.peerId === before.a.selfId),
        "B's marker to clear",
    );
    check('the marker is gone now that A is up', !!cleared);

    // ── 5: a refused revive hands the seed back ─────────────────────────
    //
    // The owner's Q3 answer: a seed that bought nothing is not gone. A is
    // standing, so there is nothing to revive and this must come back.
    await b.page.evaluate(() => window.__pmdTestApi.addToRunInventory('reviver_seed', 1));
    const armedAgain = await view(b);
    await b.page.evaluate(
        peerId => window.__pmdTestApi.reviveTeammate(peerId),
        before.a.selfId,
    );
    const refunded = await settles(
        b,
        v => said(v, /wasn.t needed|too full/i),
        "B's refund line",
    );
    check('a revive nobody needed is refused out loud', !!refunded,
        refunded?.messages.slice(-3).join(' | '));
    check('and the seed is still in the bag', !!refunded && seeds(refunded) === seeds(armedAgain),
        `${seeds(refunded ?? armedAgain)} vs ${seeds(armedAgain)}`);

    note(`A log: ${(await view(a)).messages.join(' | ')}`);
    note(`B log: ${(await view(b)).messages.join(' | ')}`);
    return failures;
}

// ── the thrown-gift duplication probe ──────────────────────────────────────
/**
 * "I threw an item at the wall for a friend to pick up. They picked up the
 * item, but then I was also able to pick up the item for myself." — owner,
 * 2026-09-21.
 *
 * The invariant this checks is an ARITHMETIC one, not a visual one: the two
 * bags together hold the same number of that item before and after the whole
 * throw-and-catch, whichever client threw and whichever picked up. That is
 * the only statement a duplication bug cannot satisfy, and it needs two live
 * clients because bags are client-authoritative and floor items are
 * per-client — only the claim ledger is shared, so one browser can never see
 * the second copy.
 *
 * Deliberately NOT asserted: any wall-clock timing. Every wait here is on
 * state (a tile reached, a floor item appearing, a claim landing).
 */
// An Oran Berry, not a Gravelerock: ammunition is "throw-only" and AIMS —
// `itemThrowPath` re-points it at the nearest foe inside a cone, so the
// direction the probe picked is not the direction it flies, and the first
// run of this probe watched a carefully aimed rock curve into Piplup. A
// berry follows facing, which is also what "I threw an item at the wall for
// a friend to pick up" actually describes.
const PROBE_ITEM = 'oran_berry';

/** One client's view: its bag count of PROBE_ITEM, its floor, its claims. */
function viewOf(page) {
    return page.evaluate(key => {
        const api = window.__pmdTestApi;
        const state = api.dungeonState();
        const floor = api.floorItems();
        return {
            bag: (api.runBagStacks() ?? [])
                .filter(s => s.itemKey === key)
                .reduce((n, s) => n + s.count, 0),
            at: state.player ? { x: state.player.position.x, y: state.player.position.y } : null,
            items: floor.items.filter(i => i.itemKey === key),
            claimed: floor.claimed,
            log: state.messages,
        };
    }, PROBE_ITEM);
}

/**
 * Wait until `fn(view)` holds on this client, then return that view. `read`
 * is what a view IS: the dupe probe's bag-and-floor by default, and the
 * combat scenario passes its own.
 */
async function untilView(page, fn, label, timeout = 30_000, read = viewOf) {
    const deadline = Date.now() + timeout;
    for (;;) {
        const view = await read(page);
        if (fn(view)) return view;
        if (Date.now() > deadline) {
            throw new Error(`timed out waiting for ${label} — saw ${JSON.stringify(view)}`);
        }
        await new Promise(r => setTimeout(r, 250));
    }
}

/**
 * Shortest 4-neighbour route from the leader to `target`, computed IN the
 * page (one round trip instead of one per tile) over the engine's own
 * walkability. Returns the arrow presses, or null when nothing connects.
 */
function routeTo(page, target, blocked = []) {
    return page.evaluate(({ t, blocked }) => {
        const api = window.__pmdTestApi;
        const closed = new Set(blocked.map(p => `${p.x},${p.y}`));
        const start = api.dungeonState().player?.position;
        if (!start) return null;
        const STEPS = [
            { key: 'ArrowUp', dx: 0, dy: -1 },
            { key: 'ArrowRight', dx: 1, dy: 0 },
            { key: 'ArrowDown', dx: 0, dy: 1 },
            { key: 'ArrowLeft', dx: -1, dy: 0 },
        ];
        const k = p => `${p.x},${p.y}`;
        // A teammate's tile is walkable and still refuses the step, so the
        // route goes around them from the start — except at the destination,
        // where stepping into them is the PMD swap and is allowed.
        for (const mirror of api.peerMirrors?.() ?? []) closed.add(k(mirror));
        const cameFrom = new Map([[k(start), null]]);
        const queue = [start];
        // Bounded: a floor is at most a few thousand tiles, and an unbounded
        // flood over a walkability call is the one way this could hang.
        for (let visited = 0; queue.length && visited < 4000; visited++) {
            const cur = queue.shift();
            if (cur.x === t.x && cur.y === t.y) {
                const path = [];
                for (let node = k(cur); cameFrom.get(node); node = cameFrom.get(node).from) {
                    path.unshift(cameFrom.get(node));
                }
                return path.map(s => ({ key: s.key, x: s.x, y: s.y }));
            }
            for (const step of STEPS) {
                const next = { x: cur.x + step.dx, y: cur.y + step.dy };
                if (cameFrom.has(k(next))) continue;
                // Walkability comes from the engine; OCCUPANCY does not —
                // a teammate's tile is walkable and still refuses the step
                // (the host rejects a same-tile race). `blocked` is where
                // the walk has already been turned back, fed in by the
                // caller so the next route goes around rather than
                // hammering the same tile.
                if (closed.has(k(next)) && !(next.x === t.x && next.y === t.y)) continue;
                if (!api.tileAt(next.x, next.y)?.walkableForLeader) continue;
                cameFrom.set(k(next), { from: k(cur), key: step.key, x: next.x, y: next.y });
                queue.push(next);
            }
        }
        return null;
    }, { t: target, blocked });
}

/**
 * Get a client off the tile it is standing on, onto any open neighbour that
 * is not in `keepOff`. Returns whether it actually moved.
 *
 * Two players in a one-tile-wide corridor is not a routing problem — there
 * is no route — so the probe does what the second player would: it takes a
 * step back.
 */
async function stepAside(client, keepOff, idle) {
    const options = await client.page.evaluate(keep => {
        const api = window.__pmdTestApi;
        const from = api.dungeonState().player?.position;
        if (!from) return [];
        const closed = new Set(keep.map(p => `${p.x},${p.y}`));
        return [
            { key: 'ArrowUp', dx: 0, dy: -1 },
            { key: 'ArrowRight', dx: 1, dy: 0 },
            { key: 'ArrowDown', dx: 0, dy: 1 },
            { key: 'ArrowLeft', dx: -1, dy: 0 },
        ]
            .map(d => ({ key: d.key, x: from.x + d.dx, y: from.y + d.dy }))
            .filter(t => !closed.has(`${t.x},${t.y}`))
            .filter(t => api.tileAt(t.x, t.y)?.walkableForLeader);
    }, keepOff);

    for (const option of options) {
        for (let attempt = 0; attempt < 4; attempt++) {
            if (idle) {
                await idle.page.evaluate(() => window.__pmdTestApi.waitTurn()).catch(() => {});
            }
            await client.page.keyboard.press(option.key);
            const moved = await client.page
                .waitForFunction(
                    t => {
                        const p = window.__pmdTestApi.dungeonState().player?.position;
                        return !!p && p.x === t.x && p.y === t.y;
                    },
                    { x: option.x, y: option.y },
                    { timeout: 2_500 },
                )
                .then(() => true)
                .catch(() => false);
            if (moved) return true;
        }
    }
    return false;
}

/**
 * Walk one client onto `target`, one committed tile at a time.
 *
 * Two things make a dungeon walk different from the hub's pixel walk:
 *
 * - a press that lands mid-round is DROPPED by design (see
 *   `turn-pacing-probe.spec.ts`), so each tile is pressed until the leader
 *   is standing on it rather than once-and-hope;
 * - the other player is a solid object the pathfinder cannot see. A step
 *   into an occupied tile is refused by the host, so a tile the walk gets
 *   turned back from is added to `blocked` and the route is recomputed
 *   AROUND it. The destination is exempt: stepping into a teammate there is
 *   the PMD swap, which is allowed.
 */
async function walkOnto(client, target, idle) {
    // The keyboard has to belong to the walker: a dialog left open by the
    // pairing flow (or focus parked in the chat composer) swallows every
    // arrow, and that is indistinguishable from a wall.
    await client.page.evaluate(() => document.activeElement?.blur?.());
    for (let i = 0; i < 6; i++) {
        if ((await client.page.locator('[role=dialog]').count()) === 0) break;
        await client.page.keyboard.press('Escape').catch(() => {});
        await new Promise(r => setTimeout(r, 300));
    }

    const blocked = [];
    for (let reroute = 0; reroute < 6; reroute++) {
        const route = await routeTo(client.page, target, blocked);
        if (!route) throw new Error(`${client.tag}: no route to ${target.x},${target.y}`);
        let stuckAt = null;
        for (const step of route) {
            let arrived = false;
            for (let attempt = 0; attempt < 6 && !arrived; attempt++) {
                // Round lockstep (doc 10 §3): while anyone is engaged the
                // round waits for EVERY engaged peer, so the walker's next
                // step is gated on the other client spending its action. The
                // AFK backstop would do it in 60s; the idle client passes its
                // turn instead, which is what a second player would do.
                if (idle) {
                    await idle.page
                        .evaluate(() => window.__pmdTestApi.waitTurn())
                        .catch(() => {});
                }
                await client.page.keyboard.press(step.key);
                arrived = await client.page
                    .waitForFunction(
                        t => {
                            const p = window.__pmdTestApi.dungeonState().player?.position;
                            return !!p && p.x === t.x && p.y === t.y;
                        },
                        { x: step.x, y: step.y },
                        { timeout: 2_500 },
                    )
                    .then(() => true)
                    .catch(() => false);
            }
            if (!arrived) {
                stuckAt = step;
                break;
            }
        }
        if (!stuckAt) return;
        // The commonest blocker IS the other client, and in a corridor there
        // is no way around them — so ask them to move rather than declaring
        // the tile a wall. Only then is it treated as one.
        const idleAt = idle ? (await viewOf(idle.page)).at : null;
        if (idleAt && idleAt.x === stuckAt.x && idleAt.y === stuckAt.y) {
            note(`${client.tag}: ${idle.tag} is on ${stuckAt.x},${stuckAt.y} — asking it to move`);
            if (await stepAside(idle, [target], client)) continue;
        }
        note(`${client.tag}: ${stuckAt.x},${stuckAt.y} would not take a step — re-routing`);
        blocked.push({ x: stuckAt.x, y: stuckAt.y });
    }

    // A stuck walk in a dungeon has three honest causes and they look
    // identical from outside: a wall, someone standing there, and the
    // keyboard belonging to something else. Name all three.
    const why = await client.page.evaluate(t => {
        const api = window.__pmdTestApi;
        const state = api.dungeonState();
        return {
            at: state.player?.position ?? null,
            phase: state.phase,
            myTurn: api.roundState?.()?.myTurn ?? null,
            round: api.roundState?.()?.round ?? null,
            dialogs: api.hasOpenDialogs?.() ?? null,
            focus: document.activeElement?.tagName ?? null,
            targetWalkable: api.tileAt(t.x, t.y)?.walkableForLeader ?? null,
        };
    }, target);
    throw new Error(
        `${client.tag}: never reached ${target.x},${target.y} — ${JSON.stringify(why)}`,
    );
}

/**
 * One throw-and-catch. `thrower` puts the item on the floor, `first` picks it
 * up, and then `second` walks over the same tile — which must come away with
 * nothing. Returns the failures it found (empty = clean).
 */
async function throwAndCatch({ thrower, first, second, label }) {
    const failures = [];
    const before = {
        [thrower.tag]: (await viewOf(thrower.page)).bag,
        [first.tag]: (await viewOf(first.page)).bag,
        [second.tag]: (await viewOf(second.page)).bag,
    };
    const total = (await viewOf(first.page)).bag + (await viewOf(second.page)).bag;
    note(`${label}: bags before — ${JSON.stringify(before)} (total ${total})`);

    // Throw at the WALL, not at the teammate: a thrown item that strikes a
    // peer bounces off and is consumed (friendly-fire policy, doc 06 §3.6),
    // so it never reaches the floor and there is nothing to claim twice.
    // Aim down the clearest line that the other player is not standing in.
    const other = thrower.tag === first.tag ? second : first;
    const aim = await thrower.page.evaluate(range => {
        const api = window.__pmdTestApi;
        const state = api.dungeonState();
        const from = state.player?.position;
        if (!from) return null;
        // Read the occupied tiles from the THROWER'S OWN simulation: the
        // flight stops at the first entity it meets, and the teammate is a
        // `RemotePeerEntity` that `dungeonState()` deliberately omits.
        // Reading the other browser's position instead is not the same
        // answer — the mirror follows presence, so it lags by a tick, and a
        // rock thrown down a "clear" line still bounced off Piplup.
        const occupied = new Set(
            [
                ...(state.allies ?? []),
                ...(state.enemies ?? []),
                ...(api.peerMirrors?.() ?? []),
            ].map(e => `${e.x},${e.y}`),
        );
        const DIRS = [
            { name: 'right', dx: 1, dy: 0 },
            { name: 'left', dx: -1, dy: 0 },
            { name: 'up', dx: 0, dy: -1 },
            { name: 'down', dx: 0, dy: 1 },
        ];
        const open = DIRS.map(d => {
            let reach = 0;
            let clear = true;
            for (let step = 1; step <= range; step++) {
                const at = { x: from.x + d.dx * step, y: from.y + d.dy * step };
                if (!api.tileAt(at.x, at.y)?.walkableForLeader) break;
                if (occupied.has(`${at.x},${at.y}`)) {
                    clear = false;
                    break;
                }
                reach = step;
            }
            return { ...d, reach, clear };
        }).filter(d => d.reach > 0 && d.clear);
        // The longest clear line: the item lands furthest from the thrower,
        // which is what "threw it at the wall for a friend" looks like.
        open.sort((x, y) => y.reach - x.reach);
        return { pick: open[0]?.name ?? null, from, occupied: [...occupied], open };
    }, 10);
    note(
        `${label}: ${thrower.tag} at ${aim.from?.x},${aim.from?.y} sees occupied ` +
            `[${aim.occupied.join(' ')}] → aiming ${aim.pick}`,
    );
    const direction = aim.pick;
    if (!direction) throw new Error(`${thrower.tag}: no clear line to throw down`);

    await thrower.page.evaluate(
        ([key, dir]) => window.__pmdTestApi.throwItem(key, dir),
        [PROBE_ITEM, direction],
    );
    const thrown = await untilView(
        thrower.page,
        v => v.items.length > 0,
        `${thrower.tag}'s thrown ${PROBE_ITEM} to land`,
    );
    const tile = thrown.items[0];
    note(`${label}: ${thrower.tag} threw ${direction} onto ${tile.x},${tile.y}`);

    // …and it has to exist on the OTHER client too, or nobody could catch it
    await untilView(
        other.page,
        v => v.items.some(i => i.x === tile.x && i.y === tile.y),
        `${other.tag} to see the thrown item at ${tile.x},${tile.y}`,
    );

    // The catch.
    await walkOnto(first, tile, second);
    const won = await untilView(
        first.page,
        v => v.claimed.includes(`${tile.x},${tile.y}`),
        `${first.tag}'s claim on ${tile.x},${tile.y}`,
    );
    note(`${label}: ${first.tag} picked it up — bag ${won.bag}`);

    // The tile must now be spent on the LOSER's floor too. This is the half
    // that was missing: the item sat there, pickable, on the thrower's own
    // client, and its bag write was local and final.
    const loserBefore = await viewOf(second.page);
    if (loserBefore.items.some(i => i.x === tile.x && i.y === tile.y)) {
        failures.push(
            `${second.tag} still shows a ${PROBE_ITEM} at ${tile.x},${tile.y} after ` +
                `${first.tag} claimed it`,
        );
    }

    // Walk the loser over it anyway — a refused claim must leave its bag
    // alone. Its baseline is read HERE, after the throw: the thrower is one
    // of these two, and before the throw it was still holding the item.
    const loserBaseline = loserBefore.bag;
    await walkOnto(second, tile, first);
    await new Promise(r => setTimeout(r, 1500)); // let any claim round-trip land
    const after = {
        [first.tag]: (await viewOf(first.page)).bag,
        [second.tag]: (await viewOf(second.page)).bag,
    };
    const totalAfter = after[first.tag] + after[second.tag];
    note(`${label}: bags after — ${JSON.stringify(after)} (total ${totalAfter})`);
    if (totalAfter !== total) {
        failures.push(
            `${label}: net ${PROBE_ITEM} across both bags went ${total} → ${totalAfter} ` +
                `(${JSON.stringify(after)})`,
        );
    }
    if (after[second.tag] !== loserBaseline) {
        failures.push(
            `${label}: ${second.tag} went from ${loserBaseline} to ${after[second.tag]} ` +
                `${PROBE_ITEM} by walking over a tile ${first.tag} had already claimed`,
        );
    }
    return failures;
}

// ── the lossy-channel scenario ──────────────────────────────────────────────
/**
 * Doc 39 §4 step 9: a lossy upstream hop under a real party. Every floor
 * intent a non-host sends is numbered and kept in its outbox until the
 * host's `intentsSeen` watermark passes it, and resent every 2s until then
 * (give-up after 10 tries, then a snapshot). The unit specs prove that over
 * a fake wire; this drops a share of the real sends on the real transport
 * (`__pmdTestApi.setIntentLoss`, after the outbox has counted the try, as a
 * lost packet would be) and asks whether the floor still ends up agreed.
 *
 * Why the verdict reads the OUTBOX and not only the hash: a lost intent is
 * an event that was never issued, so the 5s state hash cannot see one (doc
 * 39 §1.3). Two clients can agree perfectly while a step is missing. So:
 *
 *   1. some intents were actually dropped (or the run proved nothing)
 *   2. after the loss is lifted, every live client's outbox drains
 *   3. no intent was given up (at 50% loss or less, ten lost tries in a
 *      row is about one in 100,000 at 30%: a give-up there is a bug)
 *   4. no client is in a desync, or still recovering from a give-up
 *   5. both clients, once at the same seq, hash the same state, watermarks
 *      included (`roundState().fingerprint`)
 *
 * With --kill-host, the floor host's context is closed halfway through the
 * lossy walk. The survivor takes the floor with lost intents still in its
 * outbox, and runs them as host (doc 39 §2.7), so 2–4 are asked of it alone.
 *
 * Enemies are cleared first: what is under test is delivery, and a walk
 * that a fight KOs, or a round gate holds shut, sends nothing to lose.
 */
async function runIntentLossScenario(a, b, percent) {
    const failures = [];
    const check = (label, ok, detail = '') => {
        console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? ` — ${detail}` : ''}`);
        if (!ok) failures.push(label);
    };
    const view = c =>
        c.page.evaluate(() => {
            const api = window.__pmdTestApi;
            const r = api.roundState();
            return {
                host: api.isFloorHost(),
                loss: api.intentLoss(),
                delivery: r.delivery,
                fingerprint: r.fingerprint,
                desync: r.desync,
                recovering: r.intentRecovering,
                replaying: r.replaying,
            };
        });
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const describe = v =>
        `dropped ${v.loss.dropped}/${v.loss.sent}, resent ${v.delivery.resends}, ` +
        `pending ${v.delivery.pending}, gave up ${v.delivery.giveUps}`;

    console.log(`\n  ── lossy channel: ${percent}% of floor intents dropped for ${LOSS_SECONDS}s ──\n`);

    for (const c of [a, b]) {
        await c.page.evaluate(() => window.__pmdTestApi.clearEnemies());
    }
    // Both, not only the guest: a host drops nothing while it hosts (its own
    // intents never touch the wire), and with --kill-host the guest becomes it.
    for (const c of [a, b]) {
        const set = await c.page.evaluate(p => window.__pmdTestApi.setIntentLoss(p), percent);
        note(`${c.tag}: dropping ${set.percent}% of its floor intents`);
    }

    let live = [a, b];
    const KEYS = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'];
    let step = 0;
    let walking = true;
    // Opposite phases, as --walk does, so the two never trade `occupied`.
    const walker = (async () => {
        while (walking) {
            const k = step++;
            await Promise.all(
                live.map((c, i) => c.page.keyboard.press(KEYS[(k + i * 2) % KEYS.length]).catch(() => {})),
            );
            await sleep(700);
        }
    })();

    let worstPending = 0;
    const lossyUntil = Date.now() + LOSS_SECONDS * 1000;
    const killAt = KILL_HOST ? Date.now() + (LOSS_SECONDS * 1000) / 2 : Infinity;
    let killed = false;
    while (Date.now() < lossyUntil) {
        await sleep(1000);
        for (const c of live) {
            const v = await view(c).catch(() => null);
            if (v) worstPending = Math.max(worstPending, v.delivery.pending);
        }
        if (!killed && Date.now() >= killAt) {
            killed = true;
            const views = await Promise.all(live.map(view));
            const hostIndex = views.findIndex(v => v.host);
            if (hostIndex < 0) {
                check('somebody holds the floor to kill', false, 'neither client claims it');
                continue;
            }
            const host = live[hostIndex];
            const survivor = live[1 - hostIndex];
            const held = views[1 - hostIndex];
            note(`killing the floor host (${host.tag}); ${survivor.tag} holds ${held.delivery.pending} unacked intent(s), ${describe(held)}`);
            live = [survivor];
            await host.context.close();
            const took = await until(survivor.page, () => window.__pmdTestApi.isFloorHost() === true, {
                label: `${survivor.tag} takes over the floor`,
                timeout: 60_000,
            }).catch(() => false);
            check(`${survivor.tag} took over the floor`, took === true);
        }
    }
    walking = false;
    await walker;

    // ── lift the loss, and let the resends finish ───────────────────────
    for (const c of live) await c.page.evaluate(() => window.__pmdTestApi.setIntentLoss(0));
    note('loss lifted; waiting for every outbox to drain…');
    // Ten tries two seconds apart is the outbox's whole budget, and a give-up's
    // snapshot round trip after it: anything still pending past that is stuck.
    const drainBy = Date.now() + 45_000;
    let views = [];
    for (;;) {
        views = await Promise.all(live.map(view));
        if (views.every(v => v.delivery.pending === 0 && !v.recovering)) break;
        if (Date.now() > drainBy) break;
        await sleep(500);
    }

    const dropped = views.reduce((sum, v) => sum + v.loss.dropped, 0);
    for (const [i, c] of live.entries()) note(`${c.tag}: ${describe(views[i])}`);
    note(`worst outbox depth while lossy: ${worstPending}`);
    check('intents were dropped, so the run tested something', dropped > 0,
        `${dropped} dropped in all`);
    for (const [i, c] of live.entries()) {
        const v = views[i];
        check(`${c.tag}'s outbox drained`, v.delivery.pending === 0 && !v.recovering,
            `${v.delivery.pending} pending${v.recovering ? ', still recovering from a give-up' : ''}`);
        if (percent <= 50) {
            check(`${c.tag} gave up nothing`, v.delivery.giveUps === 0, `${v.delivery.giveUps} give-up(s)`);
        } else if (v.delivery.giveUps > 0) {
            note(`${c.tag}: ${v.delivery.giveUps} give-up(s), expected at ${percent}% loss`);
        }
        check(`${c.tag} is not in a desync`, v.desync === null, v.desync ?? '');
    }

    // ── both clients agree, at one seq ──────────────────────────────────
    if (live.length === 2) {
        const agreeBy = Date.now() + 20_000;
        let pair = views;
        for (;;) {
            const [fa, fb] = pair.map(v => v.fingerprint);
            const level = fa && fb && fa.seq === fb.seq && !pair[0].replaying && !pair[1].replaying;
            if (level || Date.now() > agreeBy) break;
            await sleep(250);
            pair = await Promise.all(live.map(view));
        }
        const [fa, fb] = pair.map(v => v.fingerprint);
        check('both clients reached the same seq', !!fa && !!fb && fa.seq === fb.seq,
            `A ${fa?.seq ?? 'off floor'} · B ${fb?.seq ?? 'off floor'}`);
        if (fa && fb && fa.seq === fb.seq) {
            check('…and hash the same state there, watermarks included', fa.hash === fb.hash,
                `A ${fa.hash} · B ${fb.hash}; seen A ${JSON.stringify(fa.intentSeen)} · B ${JSON.stringify(fb.intentSeen)}`);
        }
    }
    return failures;
}

async function dupeProbe(a, b) {
    note('dupe probe: clearing the floor so turn lockstep is not the variable');
    for (const c of [a, b]) {
        await c.page.evaluate(() => window.__pmdTestApi.clearEnemies());
    }
    // Exactly one of the item enters the world, into A's bag. Nothing below
    // mints another, so "two bags hold one rock" is checkable arithmetic.
    await a.page.evaluate(key => window.__pmdTestApi.addToRunInventory(key, 1), PROBE_ITEM);

    const failures = [];
    // A throws, B catches, A must not be able to take it as well — the
    // owner's report, verbatim.
    failures.push(...(await throwAndCatch({
        thrower: a, first: b, second: a, label: 'A throws → B catches',
    })));
    // …and the reverse: the thrower picks its own gift back up, and the peer
    // it was meant for comes away with nothing.
    failures.push(...(await throwAndCatch({
        thrower: b, first: b, second: a, label: 'B throws → B takes it back',
    })));
    return failures;
}

main().catch(e => {
    console.error(`\nharness failed: ${e.message}\n`);
    process.exit(1);
});
