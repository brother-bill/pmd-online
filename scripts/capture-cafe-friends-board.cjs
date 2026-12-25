/**
 * The Weekly Shift's friends board, its results and the four Weekly Trial
 * badges (docs/design/previews/cafe-friends-board/), on a computer
 * (1280x720), a phone upright (390x844) and the same phone sideways.
 *
 * Boots a BUILT e2e app signed in by stub, as `capture-guild-roll.cjs` does:
 * the last-known-user hint, an `/api/auth/current-user` stub, a save that is
 * this account's, and a 503 for every `/api` path but the three below, whose
 * answers are parsed through their `@singularity/pmd-contracts` schemas. The
 * friends are made up. The shift is a real one, cooked by the crew bot, and
 * the player's own row is what it took.
 *
 * Two things in the served JavaScript are changed on the way to the page, and
 * nowhere else: a shift the bot cooked counts as the player's (it is not kept
 * otherwise), and the kitchen's clock runs SPEED times as fast.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-cafe-friends-board.cjs
 *
 * Options: --base <url> (default http://localhost:4201), --shots <dir> (the
 * single shots, not committed), --out <dir>. One picture of the computer and
 * one of both phones for each subject. Not a spec: nothing is asserted.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const C = require('@singularity/pmd-contracts');
const { bootToHub, enterNorth, requirePlayerPos, waitForPlayerControl } = require('@singularity/pmd-capture/automation');

const APP = path.resolve(__dirname, '..');

function option(name, fallback) {
    const at = process.argv.indexOf(`--${name}`);
    return at === -1 ? fallback : process.argv[at + 1];
}

const BASE = option('base', 'http://localhost:4201');
const SHOTS = path.resolve(APP, option('shots', 'node_modules/.cache/cafe-friends-board-shots'));
const OUT = path.resolve(APP, option('out', 'docs/design/previews/cafe-friends-board'));

const VIEWS = [
    { touch: {}, screens: [{ tag: 'computer', width: 1280, height: 720 }] },
    {
        touch: { isMobile: true, hasTouch: true },
        screens: [{ tag: 'phone-upright', width: 390, height: 844 }, { tag: 'phone-sideways', width: 844, height: 390 }],
    },
];
const SUBJECTS = ['board', 'results', 'badges'];
const SPEED = 4;
const WAIT_MS = 30_000;

// ─── the fixture ───

const ME = 1;
const TRIAL_BADGES = ['trial-explorer', 'trial-expert', 'trial-master', 'trial-veteran'];
const FRIENDS = [
    { userId: 11, alias: 'Marigold', aliasAvatar: 'Bellossom', takings: 1240, served: 17 },
    { userId: 12, alias: 'Brave Charizard #4821', aliasAvatar: 'Charizard', takings: 905, served: 14 },
    { userId: 13, alias: 'Old Tom', aliasAvatar: 'Slowking', takings: 410, served: 9 },
    { userId: 14, alias: 'Pip', aliasAvatar: 'Pichu', takings: 265, served: 6 },
];

const board = (key, mine) => C.CafeWeeklyBoardResponseSchema.parse({
    key,
    rows: [...FRIENDS, ...(mine ? [{ userId: ME, alias: 'Juniper', aliasAvatar: 'Eevee', ...mine }] : [])]
        .sort((a, b) => b.takings - a.takings)
        .map((row, i) => ({ ...row, rank: i + 1, you: row.userId === ME })),
});

/** The reply to one request, or null for the 503 every other path gets. */
function answer(request, state) {
    const url = new URL(request.url());
    const pathname = url.pathname.replace(/^.*?\/api(?=\/)/, '');
    if (pathname === '/auth/current-user') return { id: ME, email: 'me@example.test' };
    if (pathname === '/pmd/players/me' && request.method() === 'GET') {
        return C.MyPlayerCardSchema.parse({
            userId: ME, teamName: 'Team Juniper', alias: 'Juniper', aliasAvatar: 'Eevee', leaderSpecies: 'Bulbasaur', rankTier: 1, badges: TRIAL_BADGES,
        });
    }
    if (pathname === '/pmd/cafe/weekly/results') {
        const { weekKey, takings, served } = C.CafeWeeklyResultRequestSchema.parse(request.postDataJSON());
        state.mine = { takings, served };
        return C.CafeWeeklyBestSchema.parse({ weekKey, takings, served });
    }
    if (pathname === '/pmd/cafe/weekly/board') return board(url.searchParams.get('key'), state.mine);
    return null;
}

/** The two changes to the served JavaScript (the header). */
async function patchKitchen(context) {
    const patches = [
        [/noteAutopilot\(\)\{this\.touched=!0\}/, 'noteAutopilot(){}'],
        [/clock:\(\)=>performance\.now\(\),setup:/, `clock:()=>performance.now()*${SPEED},setup:`],
    ];
    const done = new Set();
    await context.route('**/*.js*', async route => {
        const response = await route.fetch();
        let body = await response.text();
        for (const [from, to] of patches) {
            if (!from.test(body)) continue;
            body = body.replace(from, to);
            done.add(to);
        }
        await route.fulfill({ response, body });
    });
    return () => done.size === patches.length;
}

// ─── the walk ───

async function settle(page) {
    await page.waitForFunction(() => !document.querySelector('app-pmd-dialog-frame[data-settling]'), undefined, { timeout: WAIT_MS });
    await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].map(img => img.complete || new Promise(r => { img.onload = img.onerror = r; })));
        for (let i = 0; i < 3; i++) await new Promise(r => requestAnimationFrame(r));
    });
}

async function shoot(page, screens, subject) {
    for (const screen of screens) {
        await page.setViewportSize({ width: screen.width, height: screen.height });
        await page.waitForFunction(width => innerWidth === width, screen.width);
        await settle(page);
        await page.screenshot({ path: path.join(SHOTS, `${subject}-${screen.tag}.png`) });
    }
    await page.setViewportSize({ width: screens[0].width, height: screens[0].height });
}

async function capture(browser, { touch, screens }) {
    const say = what => console.log(`[${screens[0].tag}] ${what}`);
    const state = { mine: null };
    const context = await browser.newContext({ baseURL: BASE, viewport: screens[0], locale: 'en-US', timezoneId: 'UTC', ...touch });
    await context.addInitScript(id => {
        localStorage.setItem('pmd-auth-last-user', JSON.stringify({ id }));
        localStorage.setItem('pmd.sync.owner', JSON.stringify({ userId: id }));
    }, ME);
    const patched = await patchKitchen(context);
    await context.route('**/api/**', route => {
        const body = answer(route.request(), state);
        return route.fulfill({ status: body ? 200 : 503, contentType: 'application/json', body: JSON.stringify(body ?? {}) });
    });
    const page = await context.newPage();
    // Every other route is a 503, so the game says it can't reach the servers: not this picture's news.
    await page.addInitScript(() => addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style');
        style.textContent = 'app-connection-banner { display: none !important }';
        document.head.append(style);
    }));
    page.on('pageerror', error => console.log('pageerror', error.message));
    await bootToHub(page, {});
    // The café is open and its lesson is worked, so the title card has the Weekly Shift.
    await page.evaluate(async () => {
        const api = window.__pmdTestApi;
        await api.arrange(async () => {
            for (const beat of ['act1.awakening', 'square.restaurant']) await api.markStoryBeat(beat);
            const blob = await api.exportSave();
            const townRecords = {
                id: 'main', pendingRegistrations: [], pendingAcquisitions: [], pendingReleases: [], pendingRunReports: [],
                pendingPrizes: [], collectedIds: [], attestation: null, updatedAt: new Date().toISOString(),
                ...blob.townRecords?.[0],
            };
            townRecords.restaurant = { v: 1, xp: 0, dishes: [], blueprints: [], best: {}, paidServices: [], ...townRecords.restaurant, tutorialDone: true };
            await api.importSave({ ...blob, townRecords: [townRecords] });
        });
    });
    await waitForPlayerControl(page, WAIT_MS);

    // A new save's notice of its first recipes, answered before the picture.
    await page.getByRole('button', { name: 'OK', exact: true }).click({ timeout: WAIT_MS });

    // The player's own card, from the town menu, with the badges.
    await page.waitForFunction(() => window.__pmdTestApi.hubMenu().canOpen, undefined, { timeout: WAIT_MS });
    await page.keyboard.press('Escape');
    await page.getByTestId('hub-menu-friends').click({ timeout: WAIT_MS });
    await page.getByTestId('hub-menu-own-card').click({ timeout: WAIT_MS });
    await page.locator('app-player-badges li').nth(TRIAL_BADGES.length - 1).waitFor({ timeout: WAIT_MS });
    await page.mouse.move(0, 0);
    await shoot(page, screens, 'badges');
    say('badges');
    await page.keyboard.press('Escape');

    await enterNorth(page);
    await requirePlayerPos(page, 'the Guild Grounds');
    await waitForPlayerControl(page, WAIT_MS);
    await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('restaurant'));
    await page.locator('app-restaurant-title .menu button[data-choice=weekly]').click({ timeout: WAIT_MS });
    await page.locator('app-weekly-shift-dialog button.start').click({ timeout: WAIT_MS });
    await page.waitForFunction(() => window.__pmdTestApi.restaurantState()?.phase !== 'lobby', undefined, { timeout: WAIT_MS });
    await page.evaluate(() => window.__pmdTestApi.restaurantBot(true));
    if (!patched()) throw new Error('the served JavaScript has not got what patchKitchen changes');
    say('the shift is on');
    const results = page.locator('app-restaurant-results');
    await results.waitFor({ timeout: 180_000 });
    await results.getByText('Your best is on the friends board.').waitFor({ timeout: WAIT_MS });
    await page.mouse.move(0, 0);
    await shoot(page, screens, 'results');
    say(`results ${JSON.stringify(state.mine)}`);
    await results.locator('button.board').click();
    await page.locator('app-weekly-board-dialog tr.you').waitFor({ timeout: WAIT_MS });
    await page.mouse.move(0, 0);
    await shoot(page, screens, 'board');
    say('board');
    await context.close();
}

/** Both phones of a subject side by side, at 1:1. */
async function phones(browser) {
    const page = await browser.newPage({ viewport: { width: 390 + 844 + 48, height: 876 } });
    for (const subject of SUBJECTS) {
        const image = tag => `<img src="data:image/png;base64,${fs.readFileSync(path.join(SHOTS, `${subject}-${tag}.png`)).toString('base64')}">`;
        await page.setContent(`<style>body { margin: 0; padding: 16px; background: #fff; display: flex; gap: 16px; align-items: flex-start } img { display: block }</style>${image('phone-upright')}${image('phone-sideways')}`);
        await page.screenshot({ path: path.join(OUT, `${subject}-phone.png`) });
        fs.copyFileSync(path.join(SHOTS, `${subject}-computer.png`), path.join(OUT, `${subject}-computer.png`));
    }
}

async function main() {
    fs.mkdirSync(SHOTS, { recursive: true });
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        const walks = await Promise.allSettled(VIEWS.map(view => capture(browser, view)));
        for (const walk of walks) if (walk.status === 'rejected') throw walk.reason;
        await phones(browser);
    } finally {
        await browser.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
