/**
 * Pictures of joining a Guild without asking (doc 87 §6.5) in the game: the
 * leader's checkbox on the Edit page, and a Guild's card with its line and
 * Join, before the press, for a player already waiting, and after joining.
 * One sheet a screen in English, and one of the phone upright in Spanish and
 * Japanese.
 *
 * Boots a BUILT e2e app signed in by stub, as `capture-guild-repairs.cjs`
 * does. The stub joins the player as api-time does, so what the game says
 * after Join comes from the standing it read. Every name is made up.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-guild-join.cjs
 *
 * Options: --base <url> (default http://localhost:4201), --shots <dir> (the
 * single shots, not committed), --out <dir> (the sheets). Not a spec: it
 * prints what was sent and said, and asserts nothing.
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
const SHOTS = path.resolve(APP, option('shots', 'node_modules/.cache/guild-join-shots'));
const OUT = path.resolve(APP, option('out', 'docs/design/previews/guild-join'));
const PHONE = { isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const UPRIGHT = { width: 390, height: 844, touch: PHONE };
const SCREENS = [
    { tag: 'desktop', lang: 'en', width: 1440, height: 810, touch: {} },
    { tag: 'phone-upright', lang: 'en', ...UPRIGHT },
    { tag: 'phone-sideways', lang: 'en', width: 844, height: 390, touch: PHONE },
    { tag: 'phone-upright-es', lang: 'es', ...UPRIGHT },
    { tag: 'phone-upright-ja', lang: 'ja', ...UPRIGHT },
];
const SHOT_WORDS = {
    edit: "The leader's Edit page, at its end",
    card: 'A Guild anyone may join',
    waiting: 'The same, for a player already waiting',
    joined: 'After pressing Join',
};
const SHEETS = [
    { name: 'desktop', tags: ['desktop'], cell: 720, columns: 2 },
    { name: 'phone-upright', tags: ['phone-upright'], cell: 390, columns: 4 },
    { name: 'phone-sideways', tags: ['phone-sideways'], cell: 720, columns: 2 },
    { name: 'phone-upright-es-ja', tags: ['phone-upright-es', 'phone-upright-ja'], cell: 390, columns: 4 },
];

const ME = 1;
const SINCE = '2026-12-01T00:00:00.000Z';
const card = (userId, alias, teamName, leaderSpecies, rankTier) => ({ userId, alias, teamName, aliasAvatar: leaderSpecies, leaderSpecies, rankTier });
const MYSELF = card(ME, 'Merry Pikachu #0007', 'Team Lantern', 'Pikachu', 4);
const NOOR = card(2, 'Noor', 'Team Tidepool', 'Totodile', 5);
const KIT = card(3, 'Kit', 'The Night Shift', 'Umbreon', 3);

/** The Guild with `players`, its leader first. */
const guildOf = (players, joinWithoutAsking) => ({
    id: 7, name: 'Wandering Moonlight Crew', tag: 'WMCW', emblem: { shape: 'shield', symbol: 'moon', primary: 'navy', secondary: 'gold' },
    memberCount: players.length, openToNewPlayers: true, joinWithoutAsking, foundedAt: SINCE,
    members: players.map((player, i) => ({ player, role: i === 0 ? 'leader' : 'member', joinedAt: SINCE })),
    stats: { membersByBadge: [], confirmedRescues: 12, raidClaims: 5 },
});
const summaryOf = ({ members: _members, stats: _stats, ...summary }) => summary;

/** Who the player is to the Guild; the shots move it. */
const STANDINGS = {
    leader: { guild: guildOf([MYSELF, NOOR, KIT], false), role: 'leader' },
    stranger: { guild: guildOf([NOOR, KIT], true) },
    waiting: { guild: guildOf([NOOR, KIT], true), applied: true },
    member: { guild: guildOf([NOOR, KIT, MYSELF], true), role: 'member' },
};

/** The reply to one request, or null for the 404 every other path gets. */
function answer({ guild, role, applied }, method, pathname) {
    if (method !== 'GET') return null;
    if (pathname === '/auth/current-user') return { id: ME, email: 'me@example.test' };
    if (pathname === '/pmd/guilds/mine') {
        return {
            membership: role ? { guild, role, joinedAt: SINCE, renameAvailableAt: null, applications: [] } : null,
            invites: [],
            applications: applied ? [{ id: 31, kind: 'application', guild: summaryOf(guild), player: MYSELF, createdAt: SINCE }] : [],
            rejoinAvailableAt: null,
        };
    }
    if (pathname === '/pmd/guilds') return { items: [summaryOf(guild)], nextCursor: null, hasMore: false };
    if (pathname === `/pmd/guilds/${guild.id}`) return guild;
    if (pathname === '/pmd/friends/blocks') return { blocked: [] };
    if (pathname === '/pmd/friends') return { friends: [] };
    if (pathname === '/pmd/friends/requests') return { incoming: [], outgoing: [] };
    return null;
}

/** The boot presses Play by its English name, so the language changes over the save it made. */
async function switchLanguage(page, auto, lang) {
    await page.evaluate(language => {
        const saved = JSON.parse(localStorage.getItem('pmd:ui-settings') || '{}');
        localStorage.setItem('pmd:ui-settings', JSON.stringify({ ...saved, language }));
    }, lang);
    await page.reload();
    await page.getByRole('option').first().tap({ timeout: 60_000 });
    await auto.waitForHub(page);
}

async function shoot(browser, screen) {
    const words = require(path.resolve(APP, `public/i18n/${screen.lang}.json`)).story.guild_roll;
    let standing = STANDINGS.leader;
    const context = await browser.newContext({
        baseURL: BASE, viewport: { width: screen.width, height: screen.height }, locale: 'en-US', timezoneId: 'UTC', ...screen.touch,
    });
    await context.addInitScript(id => localStorage.setItem('pmd-auth-last-user', JSON.stringify({ id })), ME);
    await context.route('**/api/**', route => {
        const request = route.request();
        const pathname = new URL(request.url()).pathname.replace(/^.*?\/api(?=\/)/, '');
        if (request.method() !== 'GET' && pathname.startsWith('/pmd/guilds/')) {
            console.log(screen.tag, request.method(), pathname, request.postData() ?? '');
            if (pathname.endsWith('/applications')) standing = STANDINGS.member;
            return route.fulfill({ status: 204 });
        }
        const body = answer(standing, request.method(), pathname);
        return route.fulfill({ status: body ? 200 : 404, contentType: 'application/json', body: JSON.stringify(body ?? {}) });
    });
    const auto = require('@singularity/pmd-capture/automation');
    const page = await context.newPage();
    page.on('pageerror', error => console.log(screen.tag, 'pageerror', error.message));
    const dialog = page.locator('app-guild-roll-dialog');
    const shot = async name => {
        await page.mouse.move(0, 0);
        await page.evaluate(() => document.fonts.ready.then(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))));
        await page.screenshot({ path: path.join(SHOTS, `${screen.tag}-${name}.png`) });
    };
    const toEnd = () => page.evaluate(() =>
        document.querySelectorAll('app-guild-roll-dialog :is(.frame-column, .frame-body)').forEach(el => el.scrollTo(0, el.scrollHeight)));
    const open = async () => {
        await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('guildRoll'));
        await dialog.locator('.roll-row').waitFor({ timeout: 30_000 });
    };
    const close = async () => {
        await page.keyboard.press('Escape');
        if (await dialog.locator('.roll-view').isVisible().catch(() => false)) await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'detached', timeout: 15_000 });
    };

    await auto.bootToHub(page, { beats: [...auto.HUB_ENTRY_BEATS, 'act1.lugia', 'act1.alakazam-sighting'] });
    if (screen.lang !== 'en') await switchLanguage(page, auto, screen.lang);
    await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.promptReady === true, undefined, { timeout: 30_000 });
    await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('stairs'));
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'GuildHallScene', undefined, { timeout: 30_000 });
    await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.promptReady === true, undefined, { timeout: 30_000 });

    await open();
    await dialog.locator('.open-yours').click();
    await dialog.locator('.lib-game-btn.edit').click();
    const box = dialog.locator('.join-freely input[type=checkbox]');
    await box.focus();
    await page.keyboard.press('Space');
    console.log(screen.tag, 'Space checks it:', await box.isChecked());
    await toEnd();
    await shot('edit');
    await dialog.locator('button.submit').click();
    await dialog.locator('.lib-game-btn.edit').waitFor();
    await close();

    for (const [name, who] of [['card', 'stranger'], ['waiting', 'waiting']]) {
        standing = STANDINGS[who];
        await open();
        await dialog.locator('.roll-row').click();
        await dialog.locator('.apply').waitFor();
        console.log(screen.tag, name, await dialog.locator('.join-freely').innerText(), '|', await dialog.locator('.apply').innerText());
        if (name === 'waiting') await toEnd();
        await shot(name);
        if (name === 'card') await close();
    }
    await dialog.locator('.apply')[screen.touch.hasTouch ? 'tap' : 'click']();
    await dialog.locator('.leave').waitFor();
    console.log(screen.tag, 'said:', await dialog.locator('.notice').innerText(), '| expected', words.invites.joined);
    await page.evaluate(() =>
        document.querySelectorAll('app-guild-roll-dialog :is(.frame-column, .frame-body)').forEach(el => el.scrollTo(0, 0)));
    await shot('joined');
    await context.close();
}

/** Every shot of the sheet's screens, side by side under its words. */
async function sheet(browser, { name, tags, cell, columns }) {
    const cells = tags.flatMap(tag => Object.entries(SHOT_WORDS).map(([shot, words]) => {
        const image = fs.readFileSync(path.join(SHOTS, `${tag}-${shot}.png`)).toString('base64');
        return `<figure><figcaption>${words}</figcaption><img src="data:image/png;base64,${image}"></figure>`;
    }));
    const page = await browser.newPage({ viewport: { width: columns * (cell + 16) + 16, height: 400 } });
    await page.setContent(`<style>
        body { margin: 0; padding: 16px; background: #fff; color: #111; font: 15px/1.35 'DejaVu Sans', sans-serif }
        main { display: grid; grid-template-columns: repeat(${columns}, ${cell}px); gap: 16px }
        figure { margin: 0 } figcaption { margin-bottom: 6px } img { display: block; width: 100% }
    </style><main>${cells.join('')}</main>`);
    await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
    await page.close();
}

(async () => {
    fs.mkdirSync(SHOTS, { recursive: true });
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        // Three at a time: each is a whole game on a software renderer.
        for (let i = 0; i < SCREENS.length; i += 3) await Promise.all(SCREENS.slice(i, i + 3).map(screen => shoot(browser, screen)));
        await Promise.all(SHEETS.map(each => sheet(browser, each)));
    } finally {
        await browser.close();
    }
})().catch(error => {
    console.error(error);
    process.exit(1);
});
