/**
 * Dungeon HUD captures (#3114, owner playtest 2026-10-27: the HUD "is very
 * old and doesn't look professional… combine the status and the B1F /
 * health/belly HUD or make them feel more like they belong"). Scene-level,
 * not a spec: boots a BUILT app, enters a pinned floor and stages the HUD's
 * states through `__pmdTestApi`, then screenshots the whole page, so the
 * chat button and dock (bottom-right, outside the HUD overlay) are in every
 * shot.
 *
 *   pnpm run e2e:build                       # debugHooks: __pmdTestApi
 *   pnpm run e2e:serve &                     # GET and HEAD only, on 4201
 *   node scripts/capture-dungeon-hud.cjs http://localhost:4201 docs/review/3114-dungeon-hud a
 *
 * (Not a bare `http-server --proxy`: it proxies the game's POSTs to itself
 * in a loop, see `scripts/e2e-serve.mjs`.)
 *
 * The third argument is the file prefix and picks the matrix:
 *   - `current`: the shipped HUD on the bright floor at 1920x1080 and
 *     2560x1440 (the baseline);
 *   - `minimap`: the map plate (#3114's minimap ticket). Both sizes over
 *     both floors with Farsight Specs held and the camera wheeled out and
 *     parked over the floor, after a Luminous Orb, so every wall is on the
 *     plate; then X-Ray Specs (their notice, and the items and foes they
 *     reveal) on both floors, and the Blinder's notice. Each also as the map
 *     element alone (`*-map.png`);
 *   - `log`: the message log in the HUD's panel family. A fuller combat log
 *     (more swings with no Poison, and a Quick Chat and a Team Talk line
 *     from the leader)
 *     over the bright and the dark floor at both sizes and on the portrait
 *     phone, each with a `-crop` of the log's corner, plus the square with
 *     the same chat lines (`hub`), whose log must not have changed;
 *   - `rail`: the right rail (#3114's rail ticket). Solo over both floors at
 *     both sizes, then two staged teammates (`stagePeer` with HP, one of
 *     them low) over both floors at both sizes, the second floor with one
 *     teammate muted from the rail's own toggle, and the party on the
 *     portrait phone. Each also as the rail element alone (`*-rail.png`).
 *     A spar is not stageable (the match is floor-sync state a second
 *     client owns), so it has no shot;
 *   - `banner`: the floor-clock banner and the job tracker in the HUD's
 *     panel family. Two accepted jobs in the dungeon (the second row is
 *     marked done in the DOM: no hook marks a job done mid-run) and the
 *     last wind warning raised for each shot, over both floors at both
 *     sizes and on the portrait phone, each with a `-top` crop of the HUD's
 *     upper band (leader strip, banner, rail and tracker), and each banner's
 *     box against the strip, map and rail logged (a warning if they meet);
 *   - `final`: the integration pass over the whole revamped HUD (doc 69).
 *     Solo, solo with an AI ally, and the ally with two staged peers, each
 *     with two to four statuses, the weather, two jobs and the last wind
 *     warning, over both floors at 1920x1080 and 2560x1440 and on the
 *     portrait phone; each shot's HUD boxes logged, with `[overlap]` /
 *     `[clipped]` lines. Then the party panel's focus walk by keyboard (F6,
 *     Tab) and by an emulated pad (R3, d-pad), a crop per focused control
 *     and a `[ring]` / `[pad]` line for a missing ring or a control the pad
 *     cannot reach; then Frosty Forest's boss greeting on a desktop (the
 *     boss camera) and on the phone (`hudFolded`). `PMD_CAPTURE_ONLY` =
 *     desktop | phone | focus | boss re-takes one part;
 *   - anything else (`a`, `b`): both sizes over the bright AND the dark floor,
 *     then the party shot and the portrait phone.
 *
 * The floors are pinned (`FLOORS`, by dungeon id and run seed) so a layout
 * and the baseline stand on the same tiles. The party shot (1920x1080, then
 * 2560x1440) adds a Partner (an AI ally), three statuses beside Poison,
 * weather, an accepted job in this dungeon and two staged teammates
 * (`stagePeer`, whose card fields are hp, maxHp, floor and rank). No assertions: run it on a build of each layout and look.
 * Playwright is a root workspace dep, required by absolute path per the
 * `verify` skill; the boot is `@singularity/pmd-capture`'s, by package
 * resolution (run `pnpm exec turbo run build
 * --filter=@singularity/pmd-capture` once in a fresh checkout). Fleet jobs
 * may run this; they may not run `playwright test`.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(
    path.resolve(__dirname, '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'),
);
const { bootToHub, enterDungeon, takeTurn } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4374';
const OUT = process.argv[3] || 'docs/review/3114-dungeon-hud';
const PREFIX = process.argv[4] || 'current';

/**
 * A pale tileset and a dark one. Frosty Forest's snow is the floor that
 * washes out a white-on-translucent HUD; Dark Crater is the near-black one.
 */
const FLOORS = {
    bright: { dungeon: 'frosty-forest', seed: 3114 },
    dark: { dungeon: 'dark-crater', seed: 3114 },
};

/**
 * The e2e suite's entry beats (`e2e/helpers/boot.ts`), not the library's
 * default: the library still spends `square.chat`, a beat nothing reads, so
 * chat's Charter row stays shut and the dungeon has no chat button to keep
 * clear of. `square.chat-intro` is the beat that row reads.
 */
const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];

const DESKTOP = { width: 1920, height: 1080 };
const WIDE = { width: 2560, height: 1440 };
const PHONE = { width: 390, height: 844 };

/** Two teammates for the rail: one hurt on this floor, one a floor behind. */
const PEERS = [
    { name: 'Mika', species: 'Eevee', hp: 31, maxHp: 44, floor: 1, rankTier: 3 },
    { name: 'Jo', species: 'Squirtle', hp: 9, maxHp: 40, floor: 1, rankTier: 5 },
];

/** A few rendered frames, so a signal change has reached the canvas. */
async function settle(page) {
    for (let i = 0; i < 6; i++) await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(null))));
}

async function shoot(page, name, { crop = false } = {}) {
    await settle(page);
    await page
        .locator('.dungeon-chat-open')
        .waitFor({ state: 'visible', timeout: 15_000 })
        .catch(() => console.warn(`[${name}] no chat button on screen; shot anyway`));
    const file = path.join(OUT, `${PREFIX}-${name}.png`);
    await page.screenshot({ path: file, type: 'png' });
    console.log('wrote', file);
    if (crop) await shootCorner(page, name);
}

/** The chat panel's box and 48px of floor round it, at the page's own scale. */
async function shootCorner(page, name) {
    const box = await page.locator('.chat-panel').boundingBox();
    if (!box) return console.warn(`[crop] no .chat-panel for ${name}`);
    const viewport = page.viewportSize();
    const x = Math.max(0, box.x - 48);
    const y = Math.max(0, box.y - 48);
    const clip = {
        x,
        y,
        width: Math.min(viewport.width, box.x + box.width + 48) - x,
        height: Math.min(viewport.height, box.y + box.height + 48) - y,
    };
    const file = path.join(OUT, `${PREFIX}-${name}-crop.png`);
    await page.screenshot({ path: file, type: 'png', clip });
    console.log('wrote', file);
}

/**
 * More of a log than two turns write: `swings` more, then a Quick Chat and
 * a Team Talk line from the leader (solo talks to itself, so both land in
 * the transcript as chat rows beside the combat lines). Dark Crater takes
 * none: its Flareon reaches the Lv5 leader inside six turns and one Quick
 * Attack ends the run (and the dungeon log with it).
 */
async function fillLog(page, swings = 4) {
    for (let i = 0; i < swings; i++) await takeTurn(page, () => page.keyboard.press('Space'));
    await sayLines(page);
}

/**
 * A fresh line, so the log is not mid idle fade (BALANCE.chatIdleFadeMs, 5s)
 * when a second size is shot. A Quick Chat line, not a turn: a turn on Dark
 * Crater can be the one the Flareon arrives on.
 */
async function wakeLog(page) {
    await page.waitForFunction(() => window.__pmdTestApi.chatReady(), undefined, { timeout: 15_000 });
    await page.evaluate(() => window.__pmdTestApi.sendChat('context.wait'));
}

async function sayLines(page) {
    await page.evaluate(() => window.__pmdTestApi.sendChat('context.wait'));
    await page.waitForFunction(() => window.__pmdTestApi.chatReady(), undefined, { timeout: 15_000 });
    await page.evaluate(() => window.__pmdTestApi.sendChat('Stairs are east'));
}

/** Leave whatever floor the page is on and stand in the square again. */
async function backToSquare(page) {
    const left = await page.evaluate(() => window.__pmdTestApi.leaveDungeon());
    if (!left) return;
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'HubWorldScene', undefined, {
        timeout: 60_000,
    });
    await page.waitForTimeout(2500); // COMMAND: the square's fade-in, so launchRun is accepted.
}

/**
 * Enter `floor`, wait for the HUD and the floor's title card to clear, and
 * spend two waiting turns under Poison so the HP bar is off full and the
 * status chips have something to say.
 */
async function enterFloor(page, floor, { party = false, poison = true, spare = false, peers = false } = {}) {
    if (party) {
        await page.evaluate(async dungeonId => {
            const api = window.__pmdTestApi;
            await api.acceptMission({
                id: 'capture-3114-job',
                kind: 'daily',
                type: 'find-item',
                client: 'Snover',
                dungeonId,
                targetFloor: 3,
                target: 'oran_berry',
                difficulty: 2,
                reward: { money: 100, rp: 1 },
            });
        }, floor.dungeon);
    }
    await enterDungeon(page, floor.dungeon, { seed: floor.seed });
    await page.locator('app-dungeon-status-panel').first().waitFor({ state: 'visible', timeout: 30_000 });
    await page.waitForTimeout(3500); // COMMAND: the floor card's fade, sprites and atlases arriving.
    if (spare) await spareTheLeader(page);
    if (poison) await page.evaluate(() => window.__pmdTestApi.applyStatusToPlayer('poison'));
    for (let i = 0; i < 2; i++) await takeTurn(page, () => page.keyboard.press('Space'));
    if (peers && !party) await stagePeers(page);
    if (party) {
        await page.evaluate(peers => {
            const api = window.__pmdTestApi;
            api.applyStatusToPlayer('confusion');
            api.applyStatusToPlayer('reflect');
            // The fourth: the leader panel's chips wrap, never clip, with
            // four statuses and the weather (#3150).
            api.applyStatusToPlayer('lightScreen');
            api.setWeather('hail');
            const p = api.dungeonState().player;
            peers.forEach((peer, i) =>
                api.stagePeer({
                    ...peer,
                    location: 'dungeon',
                    x: (p.position.x + 2 + i) * 24,
                    y: p.position.y * 24,
                }),
            );
        }, PEERS);
    }
    await page.waitForTimeout(1500); // COMMAND: bars' 300ms width transition and the chips' icons.
}

/** The two teammates of `PEERS`, standing beside the leader on this floor. */
async function stagePeers(page) {
    await page.evaluate(peers => {
        const api = window.__pmdTestApi;
        const p = api.dungeonState().player;
        peers.forEach((peer, i) =>
            api.stagePeer({
                ...peer,
                location: 'dungeon',
                x: (p.position.x + 2 + i) * 24,
                y: p.position.y * 24,
            }),
        );
    }, PEERS);
}

/** The whole page, then the rail element alone. */
async function shootRail(page, name) {
    await shoot(page, name);
    const file = path.join(OUT, `${PREFIX}-${name}-rail.png`);
    await page.locator('app-party-sidebar').screenshot({ path: file });
    console.log('wrote', file);
}

async function captureRail(browser) {
    const solo = await newPage(browser, DESKTOP);
    await enterFloor(solo, FLOORS.bright);
    await shootRail(solo, 'solo-1920-bright');
    await solo.setViewportSize(WIDE);
    await shootRail(solo, 'solo-2560-bright');
    await backToSquare(solo);
    await enterFloor(solo, FLOORS.dark, { poison: false });
    await shootRail(solo, 'solo-2560-dark');
    await solo.setViewportSize(DESKTOP);
    await shootRail(solo, 'solo-1920-dark');
    await solo.context().close();

    // Its own page: a third floor on one page takes the renderer down.
    const party = await newPage(browser, DESKTOP);
    await enterFloor(party, FLOORS.bright, { peers: true });
    await shootRail(party, 'party-1920-bright');
    await party.setViewportSize(WIDE);
    await shootRail(party, 'party-2560-bright');
    await backToSquare(party);
    await enterFloor(party, FLOORS.dark, { poison: false, peers: true });
    // The rail's own toggle, by its accessible name: Jo muted in chat.
    await party.getByRole('button', { name: 'Mute Jo in chat' }).click();
    await shootRail(party, 'party-2560-dark');
    await party.setViewportSize(DESKTOP);
    await shootRail(party, 'party-1920-dark');
    await party.context().close();

    const phone = await newPage(browser, PHONE, { isMobile: true, hasTouch: true });
    await enterFloor(phone, FLOORS.bright, { peers: true });
    await shootRail(phone, 'party-phone');
    await phone.context().close();
}

/** Two jobs in `dungeonId`: the tracker's pending row and (staged) its done row. */
async function acceptJobs(page, dungeonId) {
    await page.evaluate(async id => {
        const api = window.__pmdTestApi;
        const base = { kind: 'daily', difficulty: 2, reward: { money: 100, rp: 1 }, dungeonId: id };
        const results = [];
        results.push(await api.acceptMission({
            ...base,
            id: `capture-3114-find-${id}`,
            type: 'find-item',
            client: 'Snover',
            targetFloor: 3,
            target: 'oran_berry',
        }));
        results.push(await api.acceptMission({
            ...base,
            id: `capture-3114-rescue-${id}`,
            type: 'rescue',
            client: 'Caterpie',
            target: 'Caterpie',
            targetFloor: 2,
        }));
        if (results.some(r => r !== 'accepted')) throw new Error(`acceptMission: ${results.join(', ')}`);
    }, dungeonId);
}

/**
 * The tracker's done row, staged: the engine marks a job done only when its
 * item is picked up or its client reached, and the test API has no hook for
 * either. The class and the mark are what the component renders for a done
 * row (`OBJECTIVE_MARK`); the unit spec pins that it does.
 */
async function markLastJobDone(page) {
    await page.evaluate(() => {
        const rows = document.querySelectorAll('app-dungeon-mission-tracker li.objective');
        const row = rows[rows.length - 1];
        if (!row) throw new Error('no tracker row to mark done');
        row.classList.add('done');
        row.querySelector('.mark').textContent = '\u2713'; // OBJECTIVE_MARK.done
    });
}

/**
 * Put the last wind warning up (doc 30 §1.3) through the real clock: wind it
 * to one turn before the warning and take that turn. The banner holds for
 * BALANCE.floorWindBannerMs (2.6s), so this goes right before each shot.
 */
async function raiseWindWarning(page) {
    const limit = await page.evaluate(() => window.__pmdTestApi.floorClock()?.limit ?? 0);
    if (!limit) throw new Error('this floor has no turn limit, so no wind warning');
    await page.evaluate(turns => window.__pmdTestApi.setTurnsOnFloor(turns), limit - 51);
    await takeTurn(page, () => page.keyboard.press('Space'));
    await page.locator('app-dungeon-floor-banner [role="status"]').waitFor({ state: 'visible', timeout: 2_000 });
}

/** The HUD's upper band: from the top to 48px under the lower of the tracker and the banner. */
async function shootTop(page, name) {
    const bottoms = await page.evaluate(() =>
        ['app-dungeon-mission-tracker', 'app-dungeon-floor-banner [role="status"]', 'app-dungeon-minimap'].map(
            sel => document.querySelector(sel)?.getBoundingClientRect().bottom ?? 0,
        ),
    );
    const viewport = page.viewportSize();
    const height = Math.min(viewport.height, Math.max(...bottoms) + 48);
    const file = path.join(OUT, `${PREFIX}-${name}-top.png`);
    await page.screenshot({ path: file, type: 'png', clip: { x: 0, y: 0, width: viewport.width, height } });
    console.log('wrote', file);
}

/** One shot of the banner mode: the warning up, the whole page, then its top band. */
async function shootBanner(page, name) {
    await raiseWindWarning(page);
    // `PMD_CAPTURE_BANNER_TEXT` swaps the line for a probe of the slot's
    // wrap (the longest banner, say), with the `-probe` suffix on the files.
    if (process.env.PMD_CAPTURE_BANNER_TEXT) {
        await page.evaluate(text => {
            document.querySelector('app-dungeon-floor-banner [role="status"]').textContent = text;
        }, process.env.PMD_CAPTURE_BANNER_TEXT);
        name = `${name}-probe`;
    }
    await settle(page);
    // Measured first: the banner holds for 2.6s, and the shots take most of it.
    const geometry = await page.evaluate(() => {
        const box = sel => {
            const r = document.querySelector(sel)?.getBoundingClientRect();
            return r && { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) };
        };
        return {
            banner: box('app-dungeon-floor-banner [role="status"]'),
            leader: box('app-dungeon-status-panel'),
            rail: box('.rail-region'),
            map: box('app-dungeon-minimap'),
            tracker: box('app-dungeon-mission-tracker .tracker'),
        };
    });
    const file = path.join(OUT, `${PREFIX}-${name}.png`);
    await page.screenshot({ path: file, type: 'png' });
    console.log('wrote', file);
    await shootTop(page, name);
    const overlaps = (a, b) => a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    if (!geometry.banner) console.warn(`[${name}] the banner was gone before it was measured`);
    for (const other of ['leader', 'rail', 'map']) {
        if (overlaps(geometry.banner, geometry[other])) console.warn(`[${name}] the banner overlaps the ${other}`);
    }
    console.log(name, JSON.stringify(geometry));
}

async function captureBanner(browser) {
    const page = await newPage(browser, DESKTOP);
    // Both floors' jobs up front: leaving a floor parks the run as an
    // expedition, and a parked expedition freezes the mission ledger.
    for (const floor of Object.values(FLOORS)) await acceptJobs(page, floor.dungeon);
    for (const [name, floor] of Object.entries(FLOORS)) {
        await enterFloor(page, floor, { poison: name === 'bright', spare: name === 'dark' });
        await markLastJobDone(page);
        await page.setViewportSize(DESKTOP);
        await shootBanner(page, `1920-${name}`);
        await page.setViewportSize(WIDE);
        await shootBanner(page, `2560-${name}`);
        await page.setViewportSize(DESKTOP);
        await backToSquare(page);
    }
    await page.context().close();

    const phone = await newPage(browser, PHONE, { isMobile: true, hasTouch: true });
    await acceptJobs(phone, FLOORS.bright.dungeon);
    await enterFloor(phone, FLOORS.bright);
    await markLastJobDone(phone);
    await shootBanner(phone, 'phone');
    await phone.context().close();
}

/**
 * Farsight Specs' wheel, a step out from the floor's own zoom: the most the
 * shot can take before the void round a small floor shows behind the map.
 */
const MINIMAP_ZOOM_STEP = 0.8;

/** Hand the save's leader a held item; the next floor's leader holds it. */
async function holdItem(page, itemId) {
    await page.evaluate(async id => {
        const api = window.__pmdTestApi;
        const leader = await api.saveLeader();
        if (!leader) throw new Error('no save leader to hand the item to');
        await api.updateRosterEntry(leader.id, { heldItem: id });
    }, itemId);
}

/**
 * Take off the floor every wild Pokemon within reach of the leader, and
 * keep the rest for the map's foe markers: Dark Crater's Flareon ended a
 * Lv 5 run in one Quick Attack while the capture spent its turns.
 */
async function spareTheLeader(page) {
    await page.evaluate(() => {
        const api = window.__pmdTestApi;
        const state = api.dungeonState();
        const at = state.player.position;
        const far = state.enemies.filter(e => Math.max(Math.abs(e.x - at.x), Math.abs(e.y - at.y)) > 6);
        api.clearEnemies(far.map(e => e.id));
    });
}

/**
 * Break a Luminous Orb through the real item path (into the RUN bag, then
 * the revive hook, the test API's one `useItem`, naming no teammate), so
 * every tile is explored and every wall is on the plate.
 */
async function revealFloor(page) {
    await page.evaluate(() => {
        const api = window.__pmdTestApi;
        api.grantRunItems('luminous_orb', 1);
        api.reviveTeammate(undefined, 'luminous_orb');
    });
    await page.waitForTimeout(1500); // COMMAND: the orb's turn and its message.
}

/**
 * Wheel out (Farsight Specs) and park the camera inside the floor's bounds,
 * nearest the leader: the pinned bright floor starts the leader at its left
 * edge, which otherwise leaves the map over the void rather than the snow.
 */
async function frameOnFloor(page) {
    const frame = await page.evaluate(async step => {
        const api = window.__pmdTestApi;
        const before = api.cameraFrame();
        const zoom = before.zoom * step;
        const at = api.dungeonState().player.position;
        const viewW = before.width / zoom;
        const viewH = before.height / zoom;
        const fit = (want, lo, size, view) =>
            size <= view ? lo + size / 2 : Math.min(Math.max(want, lo + view / 2), lo + size - view / 2);
        // The dungeon camera has no bounds set; the floor's size is the
        // minimap's, at its 6 px a tile, and a tile is 24 world px.
        const map = document.querySelector('app-dungeon-minimap canvas');
        const floorW = (map.width / 6) * 24;
        const floorH = (map.height / 6) * 24;
        const x = fit((at.x + 0.5) * 24, 0, floorW, viewW);
        const y = fit((at.y + 0.5) * 24, 0, floorH, viewH);
        await api.cameraFly({ fromX: x, fromY: y, toX: x, toY: y, zoom, ms: 0, refollow: false });
        return api.cameraFrame();
    }, MINIMAP_ZOOM_STEP);
    console.log('camera', JSON.stringify({ zoom: frame.zoom, view: frame.worldView }));
}

/** The whole page, then the map element alone at device pixels. */
async function shootMap(page, name) {
    await shoot(page, name);
    await page.locator('app-dungeon-minimap').screenshot({ path: path.join(OUT, `${PREFIX}-${name}-map.png`) });
}

async function captureMinimap(browser) {
    // `PMD_CAPTURE_ONLY=xray` re-takes the second half alone.
    if (process.env.PMD_CAPTURE_ONLY !== 'xray') await captureMinimapFarsight(browser);
    await captureMinimapNotices(browser);
}

async function captureMinimapFarsight(browser) {
    const page = await newPage(browser, DESKTOP);
    await holdItem(page, 'farsight_specs');
    for (const [name, floor] of Object.entries(FLOORS)) {
        await enterFloor(page, floor, { spare: true });
        await revealFloor(page);
        await frameOnFloor(page);
        await page.setViewportSize(DESKTOP);
        await shootMap(page, `1920-${name}`);
        await page.setViewportSize(WIDE);
        await shootMap(page, `2560-${name}`);
        await page.setViewportSize(DESKTOP);
        await backToSquare(page);
    }

    await page.context().close();
}

/**
 * X-Ray Specs: their notice, and the items and foes they reveal on ground
 * not yet walked; then the Blinder's notice over the empty plate. Its own
 * page: a third floor on one page takes the renderer down.
 */
async function captureMinimapNotices(browser) {
    const page = await newPage(browser, DESKTOP);
    await holdItem(page, 'xray_specs');
    for (const [name, floor] of Object.entries(FLOORS)) {
        await enterFloor(page, floor, { spare: true });
        await frameOnFloor(page);
        await shootMap(page, `xray-1920-${name}`);
        if (name === 'bright') {
            await page.evaluate(() => window.__pmdTestApi.applyStatusToPlayer('blinker'));
            await shootMap(page, `blinker-1920-${name}`);
        }
        await backToSquare(page);
    }
    await page.context().close();
}

// ─── `final`: the integration pass over the whole revamped HUD ───

/**
 * The three teams of the final matrix, each with its own statuses beside
 * Poison (two, three, four) so the conditions row is seen at every count.
 */
const TEAMS = {
    solo: { ally: false, peers: false, statuses: ['poison', 'confusion'] },
    ally: { ally: true, peers: false, statuses: ['poison', 'confusion', 'reflect'] },
    party: { ally: true, peers: true, statuses: ['poison', 'confusion', 'reflect', 'lightScreen'] },
};

/** The statuses, a weather if the floor rolled none, and (for a party) the two teammates. */
async function stageTeam(page, team) {
    await page.evaluate(
        ({ statuses, peers }) => {
            const api = window.__pmdTestApi;
            for (const status of statuses) api.applyStatusToPlayer(status);
            if (!api.dungeonState().weather || api.dungeonState().weather === 'clear') api.setWeather('hail');
            const p = api.dungeonState().player;
            (peers ?? []).forEach((peer, i) =>
                api.stagePeer({ ...peer, location: 'dungeon', x: (p.position.x + 2 + i) * 24, y: p.position.y * 24 }),
            );
        },
        { statuses: team.statuses, peers: team.peers ? PEERS : null },
    );
    await page.waitForTimeout(1500); // COMMAND: bars' width transition and the chips' icons.
}

/**
 * The boxes of every HUD piece and of the chat button, and which pairs
 * meet. Logged beside each shot, so a review can read an overlap rather
 * than eyeball one; `[overlap]` lines are what the review chases.
 */
async function hudGeometry(page, name) {
    const geometry = await page.evaluate(() => {
        const pieces = {
            party: '#dhud-side-panel',
            tab: '.side-collapse',
            pill: 'app-dungeon-floor-pill',
            banner: 'app-dungeon-floor-banner [role="status"]',
            map: 'app-dungeon-minimap',
            requests: 'app-dungeon-mission-tracker',
            toolbar: 'app-dungeon-hud-toolbar',
            bar: '.bottom-bar',
            log: '.chat-panel',
            chat: '.dungeon-chat-open',
        };
        const out = {};
        for (const [key, sel] of Object.entries(pieces)) {
            const el = document.querySelector(sel);
            if (!el) continue;
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            const hidden = el.closest('.folded') || getComputedStyle(el).visibility === 'hidden';
            out[key] = { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), hidden: !!hidden };
        }
        return out;
    });
    const meet = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
    const keys = Object.keys(geometry).filter(k => !geometry[k].hidden);
    for (let i = 0; i < keys.length; i++) {
        for (let j = i + 1; j < keys.length; j++) {
            const [a, b] = [keys[i], keys[j]];
            // The tab sits flush on the panel's edge by design.
            if ((a === 'party' && b === 'tab') || (a === 'tab' && b === 'party')) continue;
            if (meet(geometry[a], geometry[b])) console.warn(`[overlap] ${name}: ${a} meets ${b}`);
        }
    }
    const viewport = page.viewportSize();
    for (const key of keys) {
        const g = geometry[key];
        if (g.l < 0 || g.t < 0 || g.r > viewport.width || g.b > viewport.height) {
            console.warn(`[clipped] ${name}: ${key} leaves the viewport ${JSON.stringify(g)}`);
        }
    }
    console.log('geometry', name, JSON.stringify(geometry));
}

/** One shot of the matrix: the warning raised, the page, its geometry. */
async function shootFinal(page, name, { warning = true } = {}) {
    if (warning) await raiseWindWarning(page).catch(e => console.warn(`[${name}] no wind warning: ${e.message}`));
    await settle(page);
    const file = path.join(OUT, `${PREFIX}-${name}.png`);
    await page.screenshot({ path: file, type: 'png' });
    console.log('wrote', file);
    await hudGeometry(page, name);
}

/** One team over both floors, at the sizes `views` lists (the first is the page's own). */
async function captureFinalTeam(browser, teamName, views) {
    const team = TEAMS[teamName];
    const [first, ...rest] = views;
    const open = async () => {
        const fresh = await newPage(browser, first.size, first.extra);
        if (team.ally) await fresh.evaluate(() => window.__pmdTestApi.recruitPartner('Snorunt'));
        // Both floors' jobs up front (a parked expedition refuses a new job).
        for (const floor of Object.values(FLOORS)) await acceptJobs(fresh, floor.dungeon);
        return fresh;
    };
    let page = await open();
    for (const [floorName, floor] of Object.entries(FLOORS)) {
        // Staged teammates outlive the floor, and the next floor would sync
        // with them and wait on their turn clocks: a party gets a page a floor.
        if (team.peers && floorName !== 'bright') {
            await page.context().close();
            page = await open();
        }
        await enterFloor(page, floor, { poison: false, spare: true });
        await stageTeam(page, team);
        const order = floorName === 'bright' ? [first, ...rest] : [...rest].reverse().concat(first);
        for (const view of order) {
            if (view.extra) {
                if (view !== order[0]) continue; // a phone is its own context
            } else {
                await page.setViewportSize(view.size);
            }
            await shootFinal(page, `${view.label}-${floorName}-${teamName}`);
        }
        await backToSquare(page);
    }
    await page.context().close();
}

/**
 * A pad, for the focus walk: `navigator.getGamepads` answers one standard
 * pad whose buttons `window.__capturePad.tap(i)` presses for a few frames.
 */
const FAKE_PAD = () => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
    let stamp = 0;
    const pad = () => ({
        id: 'Capture pad (STANDARD GAMEPAD Vendor: 045e Product: 02ea)',
        index: 0,
        connected: true,
        mapping: 'standard',
        timestamp: ++stamp,
        axes: [0, 0, 0, 0],
        buttons: buttons.map(b => ({ ...b })),
        vibrationActuator: null,
        hapticActuators: [],
    });
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad(), null, null, null], configurable: true });
    window.__capturePad = {
        connect() {
            const event = new Event('gamepadconnected');
            Object.defineProperty(event, 'gamepad', { value: pad() });
            window.dispatchEvent(event);
        },
        async tap(i) {
            const frame = () => new Promise(r => requestAnimationFrame(() => r(null)));
            buttons[i] = { pressed: true, touched: true, value: 1 };
            for (let n = 0; n < 4; n++) await frame();
            buttons[i] = { pressed: false, touched: false, value: 0 };
            for (let n = 0; n < 4; n++) await frame();
        },
    };
};

/** What has focus, and whether the game ring is painted on it. */
async function focusReport(page) {
    return page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return null;
        const style = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        const name = el.getAttribute('aria-label') || el.textContent.trim().replace(/\s+/g, ' ').slice(0, 40);
        return {
            name,
            cls: el.className && typeof el.className === 'string' ? el.className.split(' ').slice(0, 3).join(' ') : '',
            group: el.closest('[data-hud-group]')?.getAttribute('data-hud-group') ?? null,
            ring: style.boxShadow !== 'none' || (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0),
            boxShadow: style.boxShadow.slice(0, 80),
            outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`,
            box: { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
        };
    });
}

/** The party panel and its tab, with 24px round it, at the page's scale. */
async function shootPanel(page, name) {
    const box = await page.locator('.side-wrap').boundingBox();
    if (!box) return console.warn(`[focus] no party panel for ${name}`);
    const clip = { x: Math.max(0, box.x - 24), y: Math.max(0, box.y - 24), width: box.width + 48, height: box.height + 48 };
    const file = path.join(OUT, `${PREFIX}-${name}.png`);
    await page.screenshot({ path: file, type: 'png', clip });
    console.log('wrote', file);
}

/**
 * The focus walk over the party panel's buttons: F6 to the party group,
 * then Tab through it (keyboard), then the same by pad (R3 steps the
 * groups, the d-pad moves within one). Each step logs the focused control
 * and whether a ring is painted, with a crop of the panel.
 */
async function walkPartyFocus(page, label) {
    await page.evaluate(() => window.__capturePad.connect());
    const toParty = async step => {
        for (let i = 0; i < 8; i++) {
            const at = await focusReport(page);
            if (at?.group === 'party') return at;
            await step();
        }
        return focusReport(page);
    };
    // Keyboard.
    const seen = [];
    let at = await toParty(() => page.keyboard.press('F6'));
    for (let i = 0; at && at.group === 'party' && i < 8; i++) {
        if (seen.includes(at.name + at.box.t)) break;
        seen.push(at.name + at.box.t);
        console.log(`focus ${label} key#${i}`, JSON.stringify(at));
        if (!at.ring) console.warn(`[ring] ${label}: no ring on "${at.name}" by keyboard`);
        await shootPanel(page, `${label}-focus-key-${i}`);
        await page.keyboard.press('Tab');
        await settle(page);
        at = await focusReport(page);
    }
    console.log(`focus ${label} keyboard left the party group on`, JSON.stringify(at));
    await page.keyboard.press('Escape');
    await settle(page);
    // Pad.
    const R3 = 11, DOWN = 13, RIGHT = 15, B = 1;
    at = await toParty(() => page.evaluate(i => window.__capturePad.tap(i), R3));
    const padSeen = [];
    for (let i = 0; at && at.group === 'party' && i < 8; i++) {
        if (padSeen.includes(at.name + at.box.t)) break;
        padSeen.push(at.name + at.box.t);
        console.log(`focus ${label} pad#${i}`, JSON.stringify(at));
        if (!at.ring) console.warn(`[ring] ${label}: no ring on "${at.name}" by pad`);
        await shootPanel(page, `${label}-focus-pad-${i}`);
        await page.evaluate(i => window.__capturePad.tap(i), DOWN);
        await settle(page);
        let next = await focusReport(page);
        if (next && next.name + next.box.t === at.name + at.box.t) {
            await page.evaluate(i => window.__capturePad.tap(i), RIGHT);
            await settle(page);
            next = await focusReport(page);
        }
        at = next;
    }
    console.log(`focus ${label} pad reached ${padSeen.length} control(s) of the party group; keyboard ${seen.length}`);
    if (padSeen.length < seen.length) {
        console.warn(`[pad] ${label}: the pad reached ${padSeen.length} of the ${seen.length} party controls the keyboard did`);
    }
    await page.evaluate(i => window.__capturePad.tap(i), B);
    await settle(page);
}

/** Solo and the party, by keyboard and pad, at 1920x1080 on the bright floor. */
async function captureFinalFocus(browser) {
    for (const teamName of ['solo', 'party']) {
        const page = await newPage(browser, DESKTOP, {}, { pad: true });
        const team = TEAMS[teamName];
        if (team.ally) await page.evaluate(() => window.__pmdTestApi.recruitPartner('Snorunt'));
        await acceptJobs(page, FLOORS.bright.dungeon);
        await enterFloor(page, FLOORS.bright, { poison: false, spare: true });
        await stageTeam(page, team);
        await walkPartyFocus(page, `1920-${teamName}`);
        // The tab folds the panel: the collapsed column's own ring.
        await page.locator('.side-collapse').click();
        await settle(page);
        await page.waitForTimeout(400); // COMMAND: the panel's width transition.
        await walkPartyFocus(page, `1920-${teamName}-collapsed`);
        await page.locator('.side-collapse').click();
        await page.context().close();
    }
}

/**
 * A boss floor (Frosty Forest's Articuno, the e2e's seed): its greeting is
 * a scene, so the boss camera frames around the HUD's covers on a desktop,
 * and on a phone the HUD folds (`hudFolded`) for it.
 */
async function enterBossGreeting(page) {
    await page.evaluate(async () => {
        const api = window.__pmdTestApi;
        await api.arrange(async () => {
            await api.setStoryFlag('team-alakazam-intro');
            await api.markCleared('tiny-woods');
        });
        api.pinNextRunSeed(2960);
    });
    await enterDungeon(page, 'frosty-forest');
    const jumped = await page.evaluate(() => window.__pmdTestApi.jumpToFloor(99));
    if (!jumped) throw new Error('could not enter the boss floor');
    await page.waitForFunction(() => window.__pmdTestApi.bossEncounter()?.dungeonId === 'frosty-forest', undefined, {
        timeout: 60_000,
    });
    await page.locator('app-story-text-dialog').waitFor({ state: 'visible', timeout: 60_000 });
    await page.waitForTimeout(2500); // COMMAND: the camera's ease onto the speaker.
}

async function captureFinalBoss(browser) {
    const page = await newPage(browser, DESKTOP);
    await enterBossGreeting(page);
    await shootFinal(page, '1920-boss', { warning: false });
    const frame = await page.evaluate(() => window.__pmdTestApi.cameraFrame());
    console.log('boss camera 1920', JSON.stringify(frame));
    await page.setViewportSize(WIDE);
    await page.waitForTimeout(1500); // COMMAND: the camera re-frames for the new canvas.
    await shootFinal(page, '2560-boss', { warning: false });
    console.log('boss camera 2560', JSON.stringify(await page.evaluate(() => window.__pmdTestApi.cameraFrame())));
    await page.context().close();

    const phone = await newPage(browser, PHONE, { isMobile: true, hasTouch: true });
    await enterBossGreeting(phone);
    const folded = await phone.evaluate(() =>
        ['.party-region', '.map-slot', '.requests-slot', '.bar-slot'].map(sel => {
            const el = document.querySelector(sel);
            return el ? `${sel}:${el.classList.contains('folded') ? 'folded' : 'OPEN'}:${getComputedStyle(el).opacity}` : `${sel}:none`;
        }),
    );
    console.log('phone boss fold', folded.join(' '));
    if (folded.some(f => f.includes('OPEN'))) console.warn('[fold] the phone HUD is not folded for the boss greeting');
    await shootFinal(phone, 'phone-boss-folded', { warning: false });
    await phone.context().close();
}

async function captureFinal(browser) {
    const only = process.env.PMD_CAPTURE_ONLY;
    const desk = [
        { label: '1920', size: DESKTOP },
        { label: '2560', size: WIDE },
    ];
    const phone = [{ label: 'phone', size: PHONE, extra: { isMobile: true, hasTouch: true } }];
    if (!only || only === 'desktop') {
        for (const team of Object.keys(TEAMS)) await captureFinalTeam(browser, team, desk);
    }
    if (!only || only === 'phone') {
        for (const team of Object.keys(TEAMS)) await captureFinalTeam(browser, team, phone);
    }
    if (!only || only === 'focus') await captureFinalFocus(browser);
    if (!only || only === 'boss') await captureFinalBoss(browser);
}

async function newPage(browser, viewport, extra = {}, { pad = false } = {}) {
    const context = await browser.newContext({ baseURL: BASE, viewport, ...extra });
    if (pad) await context.addInitScript(FAKE_PAD);
    const page = await context.newPage();
    page.on('pageerror', error => console.warn('[pageerror]', error.message));
    page.on('crash', () => console.warn('[crash] the renderer died'));
    await bootToHub(page, { beats: BEATS });
    await page.waitForTimeout(2500); // COMMAND: the square's fade-in.
    return page;
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    if (PREFIX === 'final') {
        await captureFinal(browser);
        await browser.close();
        return;
    }
    if (PREFIX === 'banner') {
        await captureBanner(browser);
        await browser.close();
        return;
    }
    if (PREFIX === 'minimap' || PREFIX === 'rail') {
        await (PREFIX === 'rail' ? captureRail(browser) : captureMinimap(browser));
        await browser.close();
        return;
    }
    const page = await newPage(browser, DESKTOP);

    // The log mode's six swings under Poison can faint the leader, which
    // ends the run and the dungeon log with it.
    await enterFloor(page, FLOORS.bright, { poison: PREFIX !== 'log' });
    if (PREFIX !== 'log') {
        await shoot(page, '1920-bright');
        await page.setViewportSize(WIDE);
        await shoot(page, '2560-bright');
    } else {
        await page.setViewportSize(WIDE);
    }

    if (PREFIX === 'log') {
        await fillLog(page);
        await shoot(page, '2560-bright', { crop: true });
        await page.setViewportSize(DESKTOP);
        await wakeLog(page);
        await shoot(page, '1920-bright', { crop: true });

        await backToSquare(page);
        await enterFloor(page, FLOORS.dark, { poison: false });
        await fillLog(page, 0);
        await shoot(page, '1920-dark', { crop: true });
        await page.setViewportSize(WIDE);
        await wakeLog(page);
        await shoot(page, '2560-dark', { crop: true });

        await page.setViewportSize(DESKTOP);
        await backToSquare(page);
        // The square may greet the return with a prompt; it is not the subject.
        const later = page.getByRole('button', { name: 'Later' });
        if (await later.isVisible()) await later.click();
        await sayLines(page);
        await page.waitForTimeout(1000); // COMMAND: the lines' bubbles and the log's arrival.
        await shoot(page, 'hub', { crop: true });
        await page.context().close();

        const phone = await newPage(browser, PHONE, { isMobile: true, hasTouch: true });
        await enterFloor(phone, FLOORS.bright, { poison: false });
        await fillLog(phone);
        await shoot(phone, 'phone', { crop: true });
    } else if (PREFIX !== 'current') {
        await backToSquare(page);
        await enterFloor(page, FLOORS.dark);
        await shoot(page, '2560-dark');
        await page.setViewportSize(DESKTOP);
        await shoot(page, '1920-dark');

        await page.context().close();

        // Its own page: a third floor on one page took the renderer down
        // ("Target page, context or browser has been closed") twice.
        const party = await newPage(browser, DESKTOP);
        await party.evaluate(() => window.__pmdTestApi.recruitPartner('Snorunt'));
        await enterFloor(party, FLOORS.bright, { party: true });
        await shoot(party, 'party');
        await party.setViewportSize(WIDE);
        await shoot(party, 'party-2560');
        await party.context().close();

        // Cold: isMobile and hasTouch are context options (ui-scale-probe).
        const phone = await newPage(browser, PHONE, { isMobile: true, hasTouch: true });
        await enterFloor(phone, FLOORS.bright);
        await shoot(phone, 'phone');
    }
    await browser.close();
})().catch(error => {
    console.error(error);
    process.exit(1);
});
