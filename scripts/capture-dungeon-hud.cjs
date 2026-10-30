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
 *   npx http-server ../../dist/apps/pmd-online-e2e/browser -p 4374 --silent \
 *       --proxy 'http://localhost:4374?' &
 *   node scripts/capture-dungeon-hud.cjs http://localhost:4374 docs/review/3114-dungeon-hud a
 *
 * The third argument is the file prefix and picks the matrix:
 *   - `current`: the shipped HUD on the bright floor at 1920x1080 and
 *     2560x1440 (the baseline);
 *   - `log`: the message log in the HUD's panel family. A fuller combat log
 *     (more swings with no Poison, and a Quick Chat and a Team Talk line
 *     from the leader)
 *     over the bright and the dark floor at both sizes and on the portrait
 *     phone, each with a `-crop` of the log's corner, plus the square with
 *     the same chat lines (`hub`), whose log must not have changed;
 *   - anything else (`a`, `b`): both sizes over the bright AND the dark floor,
 *     then the party shot and the portrait phone.
 *
 * The floors are pinned (`FLOORS`, by dungeon id and run seed) so a layout
 * and the baseline stand on the same tiles. The party shot (1920x1080, then
 * 2560x1440) adds a Partner (an AI ally), three statuses beside Poison,
 * weather, an accepted job in this dungeon and two staged teammates
 * (`stagePeer`, whose card fields are hp, maxHp, floor and rank). No assertions: run it on a build of each layout and look.
 * Playwright is a root workspace dep, required by absolute path per the
 * `verify` skill; the boot is `@singularity/pmd-capture`'s (run `pnpm run
 * build` in `libs/pmd-capture` once in a fresh checkout). Fleet jobs may run
 * this; they may not run `playwright test`.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(
    path.resolve(__dirname, '../../../node_modules/.pnpm/playwright@1.60.0/node_modules/playwright'),
);
const { bootToHub, enterDungeon, takeTurn } = require(
    path.resolve(__dirname, '../../../libs/pmd-capture/dist/automation'),
);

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
    await page.locator('.dungeon-chat-open').waitFor({ state: 'visible', timeout: 15_000 });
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
async function enterFloor(page, floor, { party = false, poison = true } = {}) {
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
    if (poison) await page.evaluate(() => window.__pmdTestApi.applyStatusToPlayer('poison'));
    for (let i = 0; i < 2; i++) await takeTurn(page, () => page.keyboard.press('Space'));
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

async function newPage(browser, viewport, extra = {}) {
    const context = await browser.newContext({ baseURL: BASE, viewport, ...extra });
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
