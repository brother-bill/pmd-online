/**
 * Pictures of the three repairs of doc 102 §3 in the game: the square's one
 * line about a player who asks to join, and the leader's Rename and Edit on
 * their Guild's card, on a desktop, a phone upright and the same phone
 * sideways. One sheet a screen.
 *
 * Boots a BUILT e2e app signed in by stub, as `capture-guild-corner.cjs`
 * does, and answers the two writes too, so what the card says afterward is
 * what was sent. Every name is made up.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-guild-repairs.cjs
 *
 * Options: --base <url> (default http://localhost:4201), --shots <dir> (the
 * single shots, not committed), --out <dir> (the sheets). Not a spec: it
 * prints the lines and what was sent, and asserts nothing.
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const APP = path.resolve(__dirname, '..');
const EN = require(path.resolve(APP, 'public/i18n/en.json')).story.guild_roll;

function option(name, fallback) {
    const at = process.argv.indexOf(`--${name}`);
    return at === -1 ? fallback : process.argv[at + 1];
}

const BASE = option('base', 'http://localhost:4201');
const SHOTS = path.resolve(APP, option('shots', 'node_modules/.cache/guild-repairs-shots'));
const OUT = path.resolve(APP, option('out', 'docs/design/previews/guild-repairs'));
const PHONE = { isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const SCREENS = [
    { tag: 'desktop', width: 1440, height: 810, touch: {}, cell: 720, columns: 2 },
    { tag: 'phone-upright', width: 390, height: 844, touch: PHONE, cell: 390, columns: 5 },
    { tag: 'phone-sideways', width: 844, height: 390, touch: PHONE, cell: 720, columns: 2 },
];
const SHOT_WORDS = {
    line: 'Entering the square: said once',
    card: "The leader's own card",
    rename: 'Rename',
    edit: 'Edit',
    'edit-foot': 'Edit, scrolled to its end',
};

const ME = 1;
const JOINED = '2026-12-01T00:00:00.000Z';
const card = (userId, alias, teamName, leaderSpecies, rankTier) => ({ userId, alias, teamName, aliasAvatar: leaderSpecies, leaderSpecies, rankTier });
const PLAYERS = [
    card(ME, 'Merry Pikachu #0007', 'Team Lantern', 'Pikachu', 4),
    card(2, 'Noor', 'Team Tidepool', 'Totodile', 5),
    card(3, 'Kit', 'The Night Shift', 'Umbreon', 3),
];
const newGuild = () => ({
    id: 7, name: 'Wandering Moonlight Crew', tag: 'WMCW', emblem: { shape: 'shield', symbol: 'moon', primary: 'navy', secondary: 'gold' },
    memberCount: PLAYERS.length, openToNewPlayers: true, foundedAt: JOINED,
    members: PLAYERS.map((player, i) => ({ player, role: i === 0 ? 'leader' : 'member', joinedAt: JOINED })),
    stats: { membersByBadge: [], confirmedRescues: 12, raidClaims: 5 },
});

/** The reply to one request over `guild`, or null for the 404 every other path gets. */
function answer(guild, method, pathname, body) {
    const C = require('@singularity/pmd-contracts');
    if (pathname === '/auth/current-user') return { id: ME, email: 'me@example.test' };
    if (method === 'PUT' && pathname === '/pmd/guilds/mine/name') return Object.assign(guild, C.RenameGuildRequestSchema.parse(body));
    if (method === 'PATCH' && pathname === '/pmd/guilds/mine/settings') return Object.assign(guild, body);
    if (method !== 'GET') return null;
    if (pathname === '/pmd/guilds/mine') {
        const { members: _members, stats: _stats, ...summary } = guild;
        const asks = { id: 31, kind: 'application', guild: summary, player: card(20, 'Brave Lucario #4821', 'Team Aura', 'Lucario', 6), createdAt: JOINED };
        return C.MyGuildResponseSchema.parse({
            membership: { guild, role: 'leader', joinedAt: JOINED, renameAvailableAt: null, applications: [asks] },
            invites: [], applications: [], rejoinAvailableAt: null,
        });
    }
    if (pathname === `/pmd/guilds/${guild.id}`) return C.GuildCardSchema.parse(guild);
    if (pathname === '/pmd/friends/blocks') return C.BlocksResponseSchema.parse({ blocked: [] });
    if (pathname === '/pmd/friends') return C.FriendsResponseSchema.parse({ friends: [] });
    if (pathname === '/pmd/friends/requests') return C.FriendRequestsResponseSchema.parse({ incoming: [], outgoing: [] });
    return null;
}

async function shoot(browser, screen) {
    const guild = newGuild();
    const context = await browser.newContext({
        baseURL: BASE, viewport: { width: screen.width, height: screen.height }, locale: 'en-US', timezoneId: 'UTC', ...screen.touch,
    });
    await context.addInitScript(id => localStorage.setItem('pmd-auth-last-user', JSON.stringify({ id })), ME);
    await context.route('**/api/**', route => {
        const request = route.request();
        const pathname = new URL(request.url()).pathname.replace(/^.*?\/api(?=\/)/, '');
        const guildWrite = request.method() !== 'GET' && pathname.startsWith('/pmd/guilds/');
        if (guildWrite) console.log(screen.tag, request.method(), pathname, request.postData());
        const body = answer(guild, request.method(), pathname, guildWrite ? request.postDataJSON() : null);
        return route.fulfill({ status: body ? 200 : 404, contentType: 'application/json', body: JSON.stringify(body ?? {}) });
    });
    const auto = require('@singularity/pmd-capture/automation');
    const page = await context.newPage();
    page.on('pageerror', error => console.log(screen.tag, 'pageerror', error.message));
    const shot = async name => {
        await page.mouse.move(0, 0);
        await page.evaluate(() => document.fonts.ready.then(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))));
        await page.screenshot({ path: path.join(SHOTS, `${screen.tag}-${name}.png`) });
    };
    await auto.bootToHub(page, { beats: [...auto.HUB_ENTRY_BEATS, 'act1.lugia', 'act1.alakazam-sighting'] });

    // The first entry's notice is the recipes this save's beats teach, and the
    // Guild's line keeps while it is up. The next entry says it; the one after does not.
    const notice = page.locator('.screen-notice .text');
    const nextEntry = async () => {
        await page.locator('.screen-notice .dismiss').click();
        await notice.waitFor({ state: 'detached' });
        await page.evaluate(() => window.__pmdTestApi.reenterScene());
        await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.promptReady === true, undefined, { timeout: 30_000 });
    };
    await notice.waitFor({ timeout: 30_000 });
    await nextEntry();
    await notice.waitFor({ timeout: 30_000 });
    console.log(screen.tag, 'line:', await notice.innerText());
    await page.waitForTimeout(1_000);
    await shot('line');
    await nextEntry();
    await page.waitForTimeout(2_500);
    console.log(screen.tag, 'said again:', await notice.isVisible());

    await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('stairs'));
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'GuildHallScene', undefined, { timeout: 30_000 });
    await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.promptReady === true, undefined, { timeout: 30_000 });
    await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('guildRoll'));
    const dialog = page.getByRole('dialog', { name: EN.title });
    const press = async name => {
        await dialog.getByRole('button', { name, exact: true }).click();
        await page.waitForTimeout(400);
    };
    await press(EN['open-yours']);
    await dialog.locator('.lib-game-btn.edit').waitFor({ timeout: 15_000 });
    await page.waitForTimeout(800);
    await shot('card');

    await press(EN.rename.open);
    await dialog.locator('input.field').fill('Moonlight Couriers');
    await shot('rename');
    await press(EN.save);
    console.log(screen.tag, 'renamed:', await dialog.locator('.notice').innerText(), '|', await dialog.locator('.view-title').innerText());

    await press(EN.edit.open);
    await shot('edit');
    await dialog.locator('input[type=radio][value=star]').first().check({ force: true });
    await dialog.locator('input[type=checkbox]').scrollIntoViewIfNeeded();
    await page.evaluate(() => document.querySelectorAll('app-guild-roll-dialog :is(.frame-column, .frame-body)').forEach(el => el.scrollTo(0, el.scrollHeight)));
    await shot('edit-foot');
    await press(EN.save);
    console.log(screen.tag, 'edited:', await dialog.locator('.notice').innerText());
    await context.close();
}

/** Every shot of one screen, side by side under its words. */
async function sheet(browser, screen) {
    const cells = Object.entries(SHOT_WORDS).map(([name, words]) => {
        const image = fs.readFileSync(path.join(SHOTS, `${screen.tag}-${name}.png`)).toString('base64');
        return `<figure><figcaption>${words}</figcaption><img src="data:image/png;base64,${image}"></figure>`;
    });
    const page = await browser.newPage({ viewport: { width: screen.columns * (screen.cell + 16) + 16, height: 400 } });
    await page.setContent(`<style>
        body { margin: 0; padding: 16px; background: #fff; color: #111; font: 15px/1.35 'DejaVu Sans', sans-serif }
        main { display: grid; grid-template-columns: repeat(${screen.columns}, ${screen.cell}px); gap: 16px }
        figure { margin: 0 } figcaption { margin-bottom: 6px } img { display: block; width: 100% }
    </style><main>${cells.join('')}</main>`);
    await page.screenshot({ path: path.join(OUT, `${screen.tag}.png`), fullPage: true });
    await page.close();
}

(async () => {
    fs.mkdirSync(SHOTS, { recursive: true });
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        await Promise.all(SCREENS.map(screen => shoot(browser, screen)));
        for (const screen of SCREENS) await sheet(browser, screen);
    } finally {
        await browser.close();
    }
})().catch(error => {
    console.error(error);
    process.exit(1);
});
