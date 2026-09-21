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
 * Usage (dev server must be up: `ng serve --port 4201`):
 *
 *   node scripts/mp-two-clients.mjs                 # headed, pair, then leave both open
 *   node scripts/mp-two-clients.mjs --watch         # + desync watcher
 *   node scripts/mp-two-clients.mjs --dungeon       # + both enter a dungeon together
 *   node scripts/mp-two-clients.mjs --headless --watch --seconds 90
 *
 * Flags:
 *   --url <u>       default http://localhost:4201
 *   --headless      no windows (CI / quick capture)
 *   --watch         poll both clients and report only DISAGREEMENTS
 *   --dungeon       after pairing, take both into Tiny Woods
 *   --walk          keep both players stepping, so rounds turn over at
 *                   gameplay rate instead of once per 60s AFK backstop
 *                   (use with --dungeon — an idle floor barely moves)
 *   --advance <n>   every n seconds, take BOTH clients down a floor
 *                   (`__pmdTestApi.advanceFloor`) — the floor-rebuild path
 *                   the owner's "usually when entering a new floor" names
 *   --reload        reload B and report whether it rejoins on its own
 *   --kill-host     close whichever client holds the floor, and report who
 *                   takes over (use with --dungeon)
 *   --seconds <n>   exit after n seconds (default: stay open until Ctrl-C)
 *   --quiet         suppress the [MPSync] stream, keep desync reports
 *
 * This is a DEBUG harness, not a spec: it asserts nothing and fails nothing.
 * It exists so a human (or an agent) can watch two clients disagree.
 */

import { createRequire } from 'node:module';

/**
 * Playwright is hoisted to the SUPERPROJECT's node_modules (pmd-online is a
 * submodule and has none of its own), so a bare `import 'playwright'` resolves
 * only when node happens to be run from the right directory. Try the normal
 * resolution first, then the monorepo root, so this runs from anywhere.
 */
const { chromium } = await (async () => {
    const require = createRequire(import.meta.url);
    const { existsSync, readdirSync } = await import('node:fs');
    const { join, dirname } = await import('node:path');
    const { fileURLToPath } = await import('node:url');

    const candidates = ['playwright', '@playwright/test'];

    // pnpm does not hoist, so the package usually exists only inside
    // `<root>/node_modules/.pnpm/playwright@<version>/node_modules/playwright`.
    // Walk up for a `.pnpm` store and take whatever version is installed,
    // rather than pinning one here that a bump would silently break.
    let dir = dirname(fileURLToPath(import.meta.url));
    for (let up = 0; up < 6; up++) {
        const store = join(dir, 'node_modules', '.pnpm');
        if (existsSync(store)) {
            for (const entry of readdirSync(store)) {
                if (/^playwright@/.test(entry)) {
                    candidates.push(join(store, entry, 'node_modules', 'playwright'));
                }
            }
        }
        dir = dirname(dir);
    }

    for (const id of candidates) {
        try {
            const mod = require(id);
            if (mod?.chromium) return mod;
        } catch {
            /* try the next candidate */
        }
    }
    throw new Error(
        'playwright not found — install it, or run this from inside the monorepo checkout',
    );
})();

const argv = process.argv.slice(2);
const flag = n => argv.includes(`--${n}`);
const opt = (n, d) => {
    const i = argv.indexOf(`--${n}`);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : d;
};

const URL = opt('url', 'http://localhost:4201');
const HEADLESS = flag('headless');
const WATCH = flag('watch');
const DUNGEON = flag('dungeon');
const WALK = flag('walk');
const ADVANCE = Number(opt('advance', '0'));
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

    // ?debug turns on mp-debug's logging and the test API in one go.
    await page.goto(`${URL}/?debug=1`, { waitUntil: 'domcontentloaded' });
    await until(page, () => window.__pmdTestApi !== undefined, {
        label: `${tag} test api`,
        timeout: 90_000,
    });
    await page.evaluate(() => {
        window.__mpDebug = true;
    });
    await page.evaluate(s => window.__pmdTestApi.completeQuiz('Docile', s), starter);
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

/** Set by --watch; prints how much of the run was actually comparable. */
let reportWatch = () => {};

async function main() {
    const browser = await chromium.launch({
        headless: HEADLESS,
        args: ['--autoplay-policy=no-user-gesture-required'],
    });

    note(`dev server: ${URL}`);
    const a = await openClient(browser, 'A', 'Charmander');
    const b = await openClient(browser, 'B', 'Piplup');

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

    if (DUNGEON) {
        note('taking both into Tiny Woods…');
        // Both clients pin the SAME run seed. Floor layout, enemy species and
        // spawn positions all derive from it, so with one seed the two floors
        // must be identical — which is what makes "he sees an enemy I don't"
        // a desync rather than two different random floors.
        const SEED = Number(opt('seed', '20260802'));
        for (const c of [a, b]) {
            const tinyWoods = c.page.getByRole('button', { name: /tiny woods/i });
            let opened = false;
            for (let tries = 0; tries < 20 && !opened; tries++) {
                // The hub binds Enter to the dungeon select, but so does the
                // CHAT composer — and in a party chat is live, so a blind
                // Enter can land in the message box instead and never open
                // anything. Drop focus first, and back out of whatever the
                // previous press opened, before trying again.
                await c.page.evaluate(() => document.activeElement?.blur?.());
                await c.page.keyboard.press('Enter');
                await new Promise(r => setTimeout(r, 800));
                if (await tinyWoods.isVisible().catch(() => false)) {
                    opened = true;
                    break;
                }
                await c.page.keyboard.press('Escape');
                await new Promise(r => setTimeout(r, 400));
            }
            if (!opened) {
                note(`${c.tag}: could not open the dungeon select — skipping its entry`);
                continue;
            }
            await tinyWoods.click();
            await c.page.evaluate(s => window.__pmdTestApi.startRun('tiny-woods', s), SEED);
            await c.page.getByRole('button', { name: /enter!/i }).click();
        }
        for (const c of [a, b]) {
            await until(
                c.page,
                () =>
                    window.__pmdTestApi.dungeonState().dungeonActive === true &&
                    !!window.__pmdTestApi.dungeonState().player,
                { label: `${c.tag} dungeon`, timeout: 90_000 },
            ).catch(e => note(`${c.tag}: ${e.message}`));
        }
        note(`both entered on seed ${SEED}`);
        const hostA = await a.page.evaluate(() => window.__pmdTestApi.isFloorHost());
        const hostB = await b.page.evaluate(() => window.__pmdTestApi.isFloorHost());
        note(`floor host — A:${hostA} B:${hostB}`);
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
                        enemies: (d.enemies ?? [])
                            .map(e => `${e.id}@${e.x},${e.y}:${e.hp}`)
                            .sort(),
                        ghosts: (api.hubGhosts?.() ?? []).length,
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
        const tick = async () => {
            const [sa, sb] = await Promise.all([snap(a.page), snap(b.page)]);
            if (!sa || !sb) return;
            const diffs = [];
            if (sa.scene !== sb.scene) diffs.push(`scene A=${sa.scene} B=${sb.scene}`);
            if (sa.host && sb.host) diffs.push(`BOTH claim floor host`);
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
        };
        // `unref` so the watcher never outlives the run: a bare setInterval
        // keeps node's event loop alive, so `--watch --seconds n` hung forever
        // after the browser had already closed.
        setInterval(tick, 1000).unref();
        reportWatch = () =>
            note(
                `watcher: ${compared} comparable tick(s), ${skipped} skipped ` +
                    `(streams apart; worst seq gap ${maxLag})`,
            );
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

main().catch(e => {
    console.error(`\nharness failed: ${e.message}\n`);
    process.exit(1);
});
