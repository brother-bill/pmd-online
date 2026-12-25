/**
 * Pictures of the member list on the player's own Guild's card, with when
 * each member was last online beside their team name (doc 102 §4), on a
 * desktop and a phone upright: as the leader, whose rows carry buttons, and
 * as a member.
 *
 * Boots a BUILT e2e app signed in by stub, as `capture-guild-corner.cjs`
 * does. Every name is made up, and the times count back from now.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &
 *   node scripts/capture-guild-last-online.cjs
 *
 * Options: --base <url> (default http://localhost:4201), --lang <en|es|ja>,
 * --out <dir> (default docs/design/previews/guild-last-online). Not a spec:
 * it prints each row and whether anything is cut off, and asserts nothing.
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
const LANG = option('lang', 'en');
const TEXT = require(path.resolve(APP, `public/i18n/${LANG}.json`)).story.guild_roll;
const OUT = path.resolve(APP, option('out', 'docs/design/previews/guild-last-online'));
const SCREENS = [
    { tag: 'desktop', width: 1440, height: 810, touch: {} },
    { tag: 'phone-upright', width: 390, height: 844, touch: { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
];

const JOINED = '2026-12-01T00:00:00.000Z';
const HOUR = 3_600_000;
/** The server's own rounding: down to the hour. */
const hoursAgo = hours => new Date(Math.floor((Date.now() - hours * HOUR) / HOUR) * HOUR).toISOString();
const member = (userId, role, alias, teamName, leaderSpecies, rankTier, lastOnlineAt) =>
    ({ player: { userId, alias, teamName, aliasAvatar: leaderSpecies, leaderSpecies, rankTier }, role, joinedAt: JOINED, ...(lastOnlineAt ? { lastOnlineAt } : {}) });
const MEMBERS = [
    member(1, 'leader', 'Merry Pikachu #0007', 'Lantern', 'Pikachu', 4, hoursAgo(0)),
    member(2, 'officer', 'Noor', 'Tidepool', 'Totodile', 5, hoursAgo(3)),
    member(3, 'member', 'Kit', 'The Night Shift', 'Umbreon', 3, hoursAgo(24)),
    member(4, 'member', 'Brave Lucario #4821', 'Wandering Moonlight Couriers', 'Lucario', 6, hoursAgo(5 * 24)),
    member(5, 'member', 'Bo', '', 'Eevee', 2, hoursAgo(1)),
    member(6, 'member', 'Gentle Snorlax #1143', 'Berry Patrol', 'Snorlax', 2),
];
const GUILD = {
    id: 7, name: 'Wandering Moonlight Crew', tag: 'WMCW', emblem: { shape: 'shield', symbol: 'moon', primary: 'navy', secondary: 'gold' },
    memberCount: MEMBERS.length, openToNewPlayers: true, foundedAt: JOINED, members: MEMBERS,
    stats: { membersByBadge: [], confirmedRescues: 12, raidClaims: 5 },
};

/** The reply to one request by account `me`, or null for the 404 every other path gets. */
function answer(me, method, pathname) {
    const C = require('@singularity/pmd-contracts');
    if (pathname === '/auth/current-user') return { id: me, email: 'me@example.test' };
    if (method !== 'GET') return null;
    if (pathname === '/pmd/guilds/mine') {
        const role = MEMBERS.find(row => row.player.userId === me).role;
        const body = C.MyGuildResponseSchema.parse({
            membership: { guild: GUILD, role, joinedAt: JOINED, renameAvailableAt: null, applications: [] },
            invites: [], applications: [], rejoinAvailableAt: null,
        });
        // The pinned contract may be older than the times (`guild-last-online.contract.ts`) and drop them.
        body.membership.guild.members = MEMBERS;
        return body;
    }
    if (pathname === `/pmd/guilds/${GUILD.id}`) return C.GuildCardSchema.parse(GUILD);
    if (pathname === '/pmd/friends/blocks') return C.BlocksResponseSchema.parse({ blocked: [] });
    if (pathname === '/pmd/friends') return C.FriendsResponseSchema.parse({ friends: [] });
    if (pathname === '/pmd/friends/requests') return C.FriendRequestsResponseSchema.parse({ incoming: [], outgoing: [] });
    return null;
}

/** Each row's words, and any text wider than its box or past the dialog's edge. */
function readRows(list) {
    const edge = list.closest('app-pmd-dialog-frame').getBoundingClientRect();
    return [...list.querySelectorAll('.member')].map(row => {
        const cut = [...row.querySelectorAll('.member-name, .member-role, .member-team, .member-seen')].filter(span => {
            const box = span.getBoundingClientRect();
            return span.scrollWidth > span.clientWidth + 1 && getComputedStyle(span).display !== 'inline' || box.right > edge.right || box.left < edge.left;
        });
        return `${row.innerText.replace(/\s+/g, ' ')}${cut.length ? '  CUT OFF' : ''}`;
    });
}

async function shoot(browser, screen, view) {
    const context = await browser.newContext({
        baseURL: BASE, viewport: { width: screen.width, height: screen.height }, locale: 'en-US', timezoneId: 'UTC', ...screen.touch,
    });
    await context.addInitScript(id => localStorage.setItem('pmd-auth-last-user', JSON.stringify({ id })), view.me);
    await context.route('**/api/**', route => {
        const request = route.request();
        const body = answer(view.me, request.method(), new URL(request.url()).pathname.replace(/^.*?\/api(?=\/)/, ''));
        return route.fulfill({ status: body ? 200 : 404, contentType: 'application/json', body: JSON.stringify(body ?? {}) });
    });
    const auto = require('@singularity/pmd-capture/automation');
    const page = await context.newPage();
    page.on('pageerror', error => console.log(screen.tag, 'pageerror', error.message));
    await auto.bootToHub(page, { beats: [...auto.HUB_ENTRY_BEATS, 'act1.lugia', 'act1.alakazam-sighting'] });
    if (LANG !== 'en') {
        // The boot helper reads the menu in English, so the language is picked after the first boot.
        await page.evaluate(language => {
            localStorage.setItem('pmd:ui-settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('pmd:ui-settings') ?? '{"v":1,"scale":1}'), language }));
        }, LANG);
        await auto.openApp(page);
        await page.getByRole('option').first().click();
        await auto.waitForHub(page);
    }
    await page.waitForFunction(() => window.__pmdTestApi.districtStations()?.promptReady === true, undefined, { timeout: 30_000 });
    await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('stairs'));
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'GuildHallScene' && window.__pmdTestApi.districtStations()?.promptReady === true, undefined, { timeout: 30_000 });
    await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('guildRoll'));
    const dialog = page.getByRole('dialog', { name: TEXT.title });
    await dialog.getByRole('button', { name: TEXT['open-yours'], exact: true }).click();
    const roster = dialog.locator('.roster');
    await roster.waitFor({ timeout: 15_000 });
    await page.mouse.move(0, 0);
    await dialog.locator('app-guild-roster').evaluate(list => list.scrollIntoView({ block: 'start' }));
    await page.evaluate(() => document.fonts.ready.then(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))));
    await page.screenshot({ path: path.join(OUT, `${screen.tag}-${view.tag}.png`) });
    console.log(`${screen.tag} ${view.tag}\n  ${(await roster.evaluate(readRows)).join('\n  ')}`);
    await context.close();
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    try {
        for (const screen of SCREENS) {
            await Promise.all([{ tag: 'leader', me: 1 }, { tag: 'member', me: 6 }].map(view => shoot(browser, screen, view)));
        }
    } finally {
        await browser.close();
    }
})().catch(error => {
    console.error(error);
    process.exit(1);
});
