/**
 * Pictures of the player's Guild's corner in the Lampkeepers' hall
 * (doc 102 §4 idea 1): the banner beside the Guild Roll with four guildmates'
 * Pokémon under it, and a guildmate's player card, on a desktop, a phone
 * upright and the same phone sideways.
 *
 * Boots a BUILT e2e app signed in by stub, as `capture-guild-roll.cjs` does:
 * the last-known-user hint, a stub for each read the corner and the card make
 * (each body parsed through its `@singularity/pmd-contracts` schema first)
 * and a 404 for every other `/api` path. Every name is made up. The walker is
 * put down beside a guildmate and `[E]` is pressed, so the prompt and the
 * card are the game's own.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-guild-corner.cjs
 *
 * Options: --base <url> (default http://localhost:4201), --out <dir>
 * (default docs/design/previews/guild-corner). Not a spec: it prints what
 * each card says, and asserts nothing.
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const APP = path.resolve(__dirname, '..');

function option(name, fallback) {
    const at = process.argv.indexOf(`--${name}`);
    return at === -1 ? fallback : process.argv[at + 1];
}

const BASE = option('base', 'http://localhost:4201');
const OUT = path.resolve(APP, option('out', 'docs/design/previews/guild-corner'));
const SCREENS = [
    { tag: 'desktop', width: 1440, height: 810, touch: {} },
    { tag: 'phone-upright', width: 390, height: 844, touch: { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
    { tag: 'phone-sideways', width: 844, height: 390, touch: { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
];

// ─── the fixture: a made-up Guild of five ───

const ME = 1;
const JOINED = '2026-12-01T00:00:00.000Z';
const card = (userId, alias, teamName, leaderSpecies, rankTier, badges) =>
    ({ userId, alias, teamName, aliasAvatar: leaderSpecies, leaderSpecies, rankTier, ...(badges ? { badges } : {}) });
const PLAYERS = [
    card(ME, 'Merry Pikachu #0007', 'Team Lantern', 'Pikachu', 4),
    card(2, 'Noor', 'Team Tidepool', 'Totodile', 5, ['rescue-regular']),
    card(3, 'Kit', 'The Night Shift', 'Umbreon', 3),
    card(4, 'Brave Lucario #4821', 'Team Aura', 'Lucario', 6, ['raid-veteran']),
    card(5, 'Bo', 'Berry Patrol', 'Eevee', 2),
];
const GUILD = {
    id: 7, name: 'Wandering Moonlight Crew', tag: 'WMCW', emblem: { shape: 'shield', symbol: 'moon', primary: 'navy', secondary: 'gold' },
    memberCount: PLAYERS.length, openToNewPlayers: true, foundedAt: JOINED,
    members: PLAYERS.map((player, i) => ({ player, role: i === 0 ? 'leader' : 'member', joinedAt: JOINED })),
    stats: { membersByBadge: [], confirmedRescues: 12, raidClaims: 5 },
};

/** The reply to one GET, or null for the 404 every other path gets. */
function answer(method, pathname) {
    const C = require('@singularity/pmd-contracts');
    if (pathname === '/auth/current-user') return { id: ME, email: 'me@example.test' };
    if (method !== 'GET') return null;
    if (pathname === '/pmd/guilds/mine') {
        return C.MyGuildResponseSchema.parse({
            membership: { guild: GUILD, role: 'leader', joinedAt: JOINED, renameAvailableAt: null, applications: [] },
            invites: [], applications: [], rejoinAvailableAt: null,
        });
    }
    if (pathname === '/pmd/friends/blocks') return C.BlocksResponseSchema.parse({ blocked: [] });
    if (pathname === '/pmd/friends') return C.FriendsResponseSchema.parse({ friends: [] });
    if (pathname === '/pmd/friends/requests') return C.FriendRequestsResponseSchema.parse({ incoming: [], outgoing: [] });
    const home = PLAYERS.find(player => pathname === `/pmd/homes/${player.userId}`);
    if (home) {
        return C.VisitHomeResponseSchema.parse({
            owner: home,
            layout: {
                tier: 1, terrain: 'beau-plains', house: 'house', visibility: 'public',
                rooms: [{ id: 'main', w: 8, h: 6, placed: [] }, { id: 'yard', w: 7, h: 7, placed: [] }],
                residents: [], teamName: home.teamName, leaderSpecies: home.leaderSpecies, badge: '', rankTier: home.rankTier, updatedAt: JOINED,
            },
            updatedAt: JOINED,
        });
    }
    return null;
}

// ─── the walk ───

/** A step beside the corner's first spot (`GUILD_CORNER_SPOTS`), in reach of whoever stands on it. */
const BESIDE_FIRST_SPOT = { x: 380, y: 250 };

async function shoot(browser, screen) {
    const context = await browser.newContext({
        baseURL: BASE, viewport: { width: screen.width, height: screen.height }, locale: 'en-US', timezoneId: 'UTC', ...screen.touch,
    });
    await context.addInitScript(id => localStorage.setItem('pmd-auth-last-user', JSON.stringify({ id })), ME);
    await context.route('**/api/**', route => {
        const request = route.request();
        const body = answer(request.method(), new URL(request.url()).pathname.replace(/^.*?\/api(?=\/)/, ''));
        return route.fulfill({ status: body ? 200 : 404, contentType: 'application/json', body: JSON.stringify(body ?? {}) });
    });
    const auto = require('@singularity/pmd-capture/automation');
    const page = await context.newPage();
    page.on('pageerror', error => console.log(screen.tag, 'pageerror', error.message));
    await auto.bootToHub(page, { beats: [...auto.HUB_ENTRY_BEATS, 'act1.lugia', 'act1.alakazam-sighting'] });
    await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.promptReady === true, undefined, { timeout: 30_000 });
    await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('stairs'));
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'GuildHallScene', undefined, { timeout: 30_000 });
    await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.promptReady === true, undefined, { timeout: 30_000 });
    await page.mouse.move(0, 0);
    await page.evaluate(at => window.__pmdTestApi.placeWalker(at.x, at.y), BESIDE_FIRST_SPOT);
    const prompt = () => window.__pmdTestApi.districtStations()?.prompt;
    await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.prompt?.includes(':guildmate-'), undefined, { timeout: 30_000 });
    const key = await page.evaluate(prompt);
    // The other three sheets, the banner's art and the camera's follow (a lerp) come to rest for the picture.
    await page.waitForTimeout(2_500);
    await page.screenshot({ path: path.join(OUT, `${screen.tag}-corner.png`) });
    // A phone's card opens by touch: a key press would put the touch deck away.
    if (screen.tag === 'desktop') await page.keyboard.press('e');
    else await page.evaluate(at => void window.__pmdTestApi.openDistrictStation(at), key);
    const visit = page.locator('app-player-card button.visit-home, .player-card button.visit-home');
    await visit.waitFor({ timeout: 15_000 });
    await page.waitForFunction(() => document.querySelector('.player-card .figure-art.sized, .player-card .portrait.sized'), undefined, { timeout: 15_000 });
    console.log(screen.tag, key, await page.evaluate(() => document.querySelector('.player-card').innerText.replace(/\s+/g, ' ')));
    await page.screenshot({ path: path.join(OUT, `${screen.tag}-card.png`) });
    if (screen.tag === 'desktop') {
        await visit.click();
        await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'PlotScene', undefined, { timeout: 30_000 });
        console.log('desktop: Visit home walked to', await page.evaluate(() => window.__pmdTestApi.currentScene()));
    }
    await context.close();
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        await Promise.all(SCREENS.map(screen => shoot(browser, screen)));
    } finally {
        await browser.close();
    }
})().catch(error => {
    console.error(error);
    process.exit(1);
});
